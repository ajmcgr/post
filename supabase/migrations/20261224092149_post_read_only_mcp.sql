create schema post_mcp_private;
revoke all on schema post_mcp_private from public, anon, authenticated;

create table post_mcp_private.connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days')
);
create index on post_mcp_private.connections (user_id);
alter table post_mcp_private.connections enable row level security;

create function public.post_mcp_manage(
  owner_id uuid, session_id uuid, action text,
  connection_name text, secret_hash text, connection_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not exists (
    select 1 from auth.sessions s join auth.users u on u.id = s.user_id
    where s.id = session_id and s.user_id = owner_id and s.oauth_client_id is null
      and (s.not_after is null or s.not_after > now())
      and (u.banned_until is null or u.banned_until <= now())
      and u.deleted_at is null and not coalesce(u.is_anonymous, false)
  ) then
    raise sqlstate '28000' using message = 'Active Post session required';
  end if;

  case action
    when 'list' then
      select coalesce(jsonb_agg(to_jsonb(item) order by item.created_at desc), '[]'::jsonb)
        into result
      from (
        select id, name, created_at, expires_at from post_mcp_private.connections
        where user_id = owner_id and expires_at > now()
      ) item;
      return result;
    when 'create' then
      perform pg_advisory_xact_lock(hashtextextended('post-mcp:' || owner_id::text, 0));
      delete from post_mcp_private.connections where user_id = owner_id and expires_at <= now();
      if (select count(*) from post_mcp_private.connections where user_id = owner_id) >= 10 then
        raise sqlstate '22023' using message = 'Connection limit reached';
      end if;
      insert into post_mcp_private.connections as c (user_id, name, token_hash)
      values (owner_id, connection_name, secret_hash)
      returning jsonb_build_object('id', c.id, 'name', c.name,
        'created_at', c.created_at, 'expires_at', c.expires_at) into result;
      return result;
    when 'revoke' then
      delete from post_mcp_private.connections where id = connection_id and user_id = owner_id;
      return jsonb_build_object('revoked', found);
    else
      raise sqlstate '22023' using message = 'Unsupported action';
  end case;
end;
$$;

create function public.post_mcp_read(secret_hash text, operation text, row_limit integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owner_id uuid;
  result jsonb;
begin
  select c.user_id into owner_id
  from post_mcp_private.connections c join auth.users u on u.id = c.user_id
  where c.token_hash = secret_hash and c.expires_at > now()
    and (u.banned_until is null or u.banned_until <= now())
    and u.deleted_at is null and not coalesce(u.is_anonymous, false);
  if not found then
    raise sqlstate '28000' using message = 'Invalid MCP connection';
  end if;
  case operation
    when 'authenticate' then
      return '{"connected":true}'::jsonb;
    when 'list_posts' then
      select coalesce(jsonb_agg(to_jsonb(item) order by item.created_at desc nulls last, item.id desc), '[]'::jsonb)
        into result
      from (
        select id, left(content, 10000) as content, platforms, status, created_at, scheduled_at
        from public.posts where user_id = owner_id
        order by created_at desc nulls last, id desc limit least(greatest(coalesce(row_limit, 20), 1), 50)
      ) item;
      return jsonb_build_object('posts', result);
    when 'list_social_connections' then
      select coalesce(jsonb_agg(to_jsonb(item) order by item.updated_at desc nulls last, item.id desc), '[]'::jsonb)
        into result
      from (
        select id, platform, platform_username, is_connected, updated_at
        from public.oauth_connections where user_id = owner_id and is_connected is true
        order by updated_at desc nulls last, id desc limit 50
      ) item;
      return jsonb_build_object('connections', result);
    else
      raise sqlstate '22023' using message = 'Unsupported operation';
  end case;
end;
$$;

revoke all on function public.post_mcp_manage(uuid, uuid, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.post_mcp_read(text, text, integer) from public, anon, authenticated;
grant execute on function public.post_mcp_manage(uuid, uuid, text, text, text, uuid) to service_role;
grant execute on function public.post_mcp_read(text, text, integer) to service_role;

notify pgrst, 'reload schema';
