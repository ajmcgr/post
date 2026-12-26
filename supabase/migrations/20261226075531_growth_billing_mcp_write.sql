set local lock_timeout = '5s';

alter table public.subscriptions drop constraint subscriptions_plan_check;
alter table public.subscriptions add constraint subscriptions_plan_check
  check (plan in ('free', 'pro', 'growth', 'business'));

create or replace function public.current_plan_for_user(target_user_id uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select plan from public.subscriptions
    where user_id = target_user_id and status in ('active', 'trialing', 'past_due')
    limit 1
  ), 'free');
$$;
revoke all on function public.current_plan_for_user(uuid) from public, anon, authenticated;

create or replace function public.enforce_social_account_limit()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  active_plan text;
  account_limit integer;
  connected_count integer;
begin
  if new.is_connected is not true then return new; end if;
  active_plan := public.current_plan_for_user(new.user_id);
  account_limit := case active_plan when 'free' then 2 when 'pro' then 7 when 'growth' then 7 else null end;
  if account_limit is null then return new; end if;
  select count(*) into connected_count from public.oauth_connections
  where user_id = new.user_id and is_connected is true and platform is distinct from new.platform;
  if connected_count >= account_limit then
    raise exception 'Your % plan supports up to % connected social platforms.', active_plan, account_limit using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_social_account_limit() from public, anon, authenticated;

create or replace function public.enforce_media_publishing_plan()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(jsonb_array_length(new.media), 0) > 0
     and public.current_plan_for_user(new.user_id) not in ('pro', 'growth', 'business') then
    raise exception 'Image and video publishing requires the Pro plan.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_media_publishing_plan() from public, anon, authenticated;

alter table post_mcp_private.connections add column write_enabled boolean not null default false;

create table post_mcp_private.draft_requests (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  post_id uuid unique references public.posts(id) on delete set null,
  queued_at timestamptz,
  primary key (user_id, request_id)
);
alter table post_mcp_private.draft_requests enable row level security;

create function post_mcp_private.has_growth_write(owner_id uuid)
returns boolean language sql stable set search_path = ''
as $$
  select exists (
    select from public.subscriptions where user_id = owner_id
      and plan = 'growth' and status in ('active', 'trialing')
  );
$$;

create function public.post_mcp_manage_scoped(
  owner_id uuid, session_id uuid, action text, connection_name text,
  secret_hash text, connection_id uuid, grant_write boolean
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  result jsonb;
  can_write boolean;
begin
  result := public.post_mcp_manage(owner_id, session_id, action, connection_name, secret_hash, connection_id);
  can_write := post_mcp_private.has_growth_write(owner_id);
  if action = 'create' then
    if grant_write and not can_write then raise sqlstate '42501'; end if;
    if grant_write then
      update post_mcp_private.connections set write_enabled = true
      where user_id = owner_id and id = (result->>'id')::uuid;
    end if;
    return result || jsonb_build_object('write_enabled', coalesce(grant_write, false));
  elsif action = 'list' then
    select coalesce(jsonb_agg(item.value || jsonb_build_object('write_enabled', c.write_enabled) order by item.ordinality), '[]'::jsonb)
      into result
    from jsonb_array_elements(result) with ordinality item
    join post_mcp_private.connections c on c.id = (item.value->>'id')::uuid and c.user_id = owner_id;
    return jsonb_build_object('connections', result, 'can_write', can_write);
  end if;
  return result;
end;
$$;

create function public.post_mcp_write(
  secret_hash text, operation text, request_uuid uuid, draft_uuid uuid,
  post_content text, target_platforms text[], confirmed boolean
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid;
  scoped boolean;
  can_write boolean;
  receipt post_mcp_private.draft_requests%rowtype;
  saved_post public.posts%rowtype;
begin
  select c.user_id, c.write_enabled into owner_id, scoped
  from post_mcp_private.connections c join auth.users u on u.id = c.user_id
  where c.token_hash = secret_hash and c.expires_at > now()
    and (u.banned_until is null or u.banned_until <= now())
    and u.deleted_at is null and not coalesce(u.is_anonymous, false);
  if not found then raise sqlstate '28000'; end if;
  can_write := scoped and post_mcp_private.has_growth_write(owner_id);
  if operation = 'capabilities' then return jsonb_build_object('can_write', can_write); end if;
  if not can_write then raise sqlstate '42501'; end if;

  if post_content is null or char_length(post_content) > 2200 or btrim(post_content) = ''
     or target_platforms is null or cardinality(target_platforms) not between 1 and 4
     or exists (
       select from unnest(target_platforms) as platform(name)
       where name is null or name not in ('twitter', 'linkedin', 'threads', 'facebook')
          or char_length(post_content) > case name when 'twitter' then 280 when 'threads' then 500 else 2200 end
     ) or cardinality(target_platforms) <> (select count(distinct name) from unnest(target_platforms) as platform(name))
  then raise sqlstate '22023'; end if;

  if operation = 'create_draft' and request_uuid is not null then
    insert into post_mcp_private.draft_requests (user_id, request_id)
    values (owner_id, request_uuid) on conflict do nothing;
    if found then
      insert into public.posts (user_id, content, platforms, status)
      values (owner_id, post_content, target_platforms, 'draft') returning * into saved_post;
      update post_mcp_private.draft_requests set post_id = saved_post.id
      where user_id = owner_id and request_id = request_uuid;
    else
      select p.* into saved_post from post_mcp_private.draft_requests r
      join public.posts p on p.id = r.post_id and p.user_id = owner_id
      where r.user_id = owner_id and r.request_id = request_uuid;
      if not found or saved_post.content is distinct from post_content
        or saved_post.platforms is distinct from target_platforms then raise sqlstate '22023'; end if;
    end if;
  elsif operation = 'publish_draft' and confirmed is true and draft_uuid is not null then
    select * into receipt from post_mcp_private.draft_requests
    where user_id = owner_id and post_id = draft_uuid for update;
    if not found then raise sqlstate '42501'; end if;

    select * into saved_post from public.posts
    where id = draft_uuid and user_id = owner_id for update;
    if not found or saved_post.content is distinct from post_content
       or saved_post.platforms is distinct from target_platforms
       or coalesce(jsonb_array_length(saved_post.media), 0) <> 0 then raise sqlstate '22023'; end if;
    if receipt.queued_at is not null then
      return jsonb_build_object('id', saved_post.id, 'status', saved_post.status, 'already_submitted', true);
    end if;
    if saved_post.status is distinct from 'draft' or exists (
      select from unnest(target_platforms) as target(name)
      where not exists (
        select from public.oauth_connections c
        where c.user_id = owner_id and c.is_connected is true and c.platform = target.name
      )
    ) then raise sqlstate '22023'; end if;

    update public.posts set status = 'queued', scheduled_at = now()
    where id = draft_uuid and user_id = owner_id returning * into saved_post;
    update post_mcp_private.draft_requests set queued_at = now()
    where user_id = owner_id and post_id = draft_uuid;
  else
    raise sqlstate '22023';
  end if;

  return jsonb_build_object('id', saved_post.id, 'status', saved_post.status,
    'content', saved_post.content, 'platforms', saved_post.platforms, 'scheduled_at', saved_post.scheduled_at);
end;
$$;

revoke all on function public.post_mcp_manage_scoped(uuid, uuid, text, text, text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.post_mcp_write(text, text, uuid, uuid, text, text[], boolean) from public, anon, authenticated;
grant execute on function public.post_mcp_manage_scoped(uuid, uuid, text, text, text, uuid, boolean) to service_role;
grant execute on function public.post_mcp_write(text, text, uuid, uuid, text, text[], boolean) to service_role;
notify pgrst, 'reload schema';
