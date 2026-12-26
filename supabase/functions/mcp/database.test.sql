begin;
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create table auth.users (id uuid primary key, banned_until timestamptz, deleted_at timestamptz, is_anonymous boolean);
create table auth.sessions (id uuid primary key, user_id uuid, not_after timestamptz, oauth_client_id uuid);
create table public.posts (id uuid primary key default gen_random_uuid(), user_id uuid, content text, platforms text[], status text, created_at timestamptz, scheduled_at timestamptz, results jsonb, media jsonb);
create table public.oauth_connections (id uuid default gen_random_uuid(), user_id uuid, platform text, platform_username text, is_connected boolean, updated_at timestamptz, access_token text);
create table public.subscriptions (user_id uuid primary key, plan text not null check (plan in ('free', 'pro', 'business')), status text not null);
\ir ../../migrations/20261224092149_post_read_only_mcp.sql
\ir ../../migrations/20261226075531_growth_billing_mcp_write.sql

create trigger enforce_media_publishing_plan_trigger
  before insert or update of media on public.posts
  for each row execute function public.enforce_media_publishing_plan();

do $$
declare
  owner_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  owner_session uuid := gen_random_uuid();
  other_session uuid := gen_random_uuid();
  credential text := repeat('a', 64);
  connection_id uuid;
  result jsonb;
begin
  insert into auth.users(id) values (owner_id), (other_id);
  insert into auth.sessions(id, user_id) values (owner_session, owner_id), (other_session, other_id);
  insert into public.posts(user_id, content, results) values (owner_id, 'owned post', '{"secret":true}'), (other_id, 'other post', null);
  insert into public.oauth_connections(user_id, platform_username, is_connected, access_token)
    values (owner_id, 'owned account', true, 'provider secret'), (other_id, 'other account', true, null);
  if has_function_privilege('anon', 'public.post_mcp_read(text,text,integer)', 'execute')
     or has_function_privilege('authenticated', 'public.post_mcp_manage(uuid,uuid,text,text,text,uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.post_mcp_manage(uuid,uuid,text,text,text,uuid)', 'execute') then
    raise exception 'unexpected RPC grants';
  end if;
  result := public.post_mcp_manage(owner_id, owner_session, 'create', 'Client', credential, null);
  connection_id := (result->>'id')::uuid;
  if result ? 'token_hash' or connection_id is null then raise exception 'unexpected connection payload'; end if;
  result := public.post_mcp_read(credential, 'list_posts', 20);
  if jsonb_array_length(result->'posts') <> 1 or result->'posts'->0->>'content' <> 'owned post'
     or (result->'posts'->0) ? 'results' then raise exception 'unexpected post access'; end if;
  result := public.post_mcp_read(credential, 'list_social_connections', null);
  if jsonb_array_length(result->'connections') <> 1 or result->'connections'->0->>'platform_username' <> 'owned account'
     or (result->'connections'->0) ? 'access_token' then raise exception 'unexpected social access'; end if;
  if public.post_mcp_manage(other_id, other_session, 'revoke', null, null, connection_id) <> '{"revoked": false}' then
    raise exception 'foreign revoke succeeded';
  end if;
  if public.post_mcp_manage(other_id, other_session, 'list', null, null, null) <> '[]' then
    raise exception 'foreign list leaked connections';
  end if;
  begin
    perform public.post_mcp_manage(owner_id, other_session, 'list', null, null, null);
    raise exception 'foreign session accepted';
  exception when sqlstate '28000' then null;
  end;
  update post_mcp_private.connections set expires_at = now() - interval '1 minute' where id = connection_id;
  begin
    perform public.post_mcp_read(credential, 'authenticate', null);
    raise exception 'expired token accepted';
  exception when sqlstate '28000' then null;
  end;
  if public.post_mcp_manage(owner_id, owner_session, 'revoke', null, null, connection_id) <> '{"revoked": true}' then
    raise exception 'owner revoke failed';
  end if;
  begin
    perform public.post_mcp_read(credential, 'authenticate', null);
    raise exception 'revoked token accepted';
  exception when sqlstate '28000' then null;
  end;
end;
$$;

do $$
declare
  owner_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  owner_session uuid := gen_random_uuid();
  other_session uuid := gen_random_uuid();
  scoped_token text := repeat('b', 64);
  readonly_token text := repeat('c', 64);
  other_token text := repeat('d', 64);
  requested_id uuid := gen_random_uuid();
  chosen_platforms text[] := array['linkedin'];
  draft_id uuid;
  result jsonb;
begin
  insert into auth.users(id) values (owner_id), (other_id);
  insert into auth.sessions(id,user_id) values (owner_session,owner_id), (other_session,other_id);
  insert into public.subscriptions values (owner_id,'pro','active'), (other_id,'growth','active');
  if has_function_privilege('authenticated', 'public.post_mcp_write(text,text,uuid,uuid,text,text[],boolean)', 'execute')
    or has_function_privilege('anon', 'public.post_mcp_manage_scoped(uuid,uuid,text,text,text,uuid,boolean)', 'execute') then
    raise exception 'privileged MCP RPC exposed';
  end if;
  begin
    perform public.post_mcp_manage_scoped(owner_id,owner_session,'create','Client',scoped_token,null,true);
    raise exception 'Pro issued a Growth token';
  exception when insufficient_privilege then null;
  end;
  update public.subscriptions set plan='growth' where user_id=owner_id;
  insert into public.posts(user_id, content, media) values (owner_id, 'Media post', '[{}]');
  begin
    insert into public.posts(user_id, content, media) values (gen_random_uuid(), 'Free media post', '[{}]');
    raise exception using errcode = 'XX000', message = 'free plan accepted media';
  exception when sqlstate 'P0001' then null;
  end;
  perform public.post_mcp_manage_scoped(owner_id,owner_session,'create','Writer',scoped_token,null,true);
  perform public.post_mcp_manage_scoped(owner_id,owner_session,'create','Reader',readonly_token,null,false);
  perform public.post_mcp_manage_scoped(other_id,other_session,'create','Other',other_token,null,true);
  result := public.post_mcp_manage_scoped(owner_id,owner_session,'list',null,null,null,false);
  if not (result->>'can_write')::boolean or jsonb_array_length(result->'connections') <> 2
     or not (result->'connections' @> '[{"write_enabled":true}]') or result::text like '%token_hash%' then
    raise exception 'unexpected scoped connection list';
  end if;
  begin
    perform public.post_mcp_write(readonly_token,'create_draft',requested_id,null,'Post text',chosen_platforms,false);
    raise exception 'read-only token wrote a draft';
  exception when insufficient_privilege then null;
  end;
  result := public.post_mcp_write(scoped_token,'create_draft',requested_id,null,'Post text',chosen_platforms,false);
  draft_id := (result->>'id')::uuid;
  if result->>'status' <> 'draft' or draft_id is null or
     public.post_mcp_write(scoped_token,'create_draft',requested_id,null,'Post text',chosen_platforms,false)->>'id' <> draft_id::text then
    raise exception 'draft retry duplicated the request';
  end if;
  begin
    perform public.post_mcp_write(other_token,'publish_draft',null,draft_id,'Post text',chosen_platforms,true);
    raise exception 'foreign draft could be published';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.post_mcp_write(scoped_token,'publish_draft',null,draft_id,'Post text',chosen_platforms,false);
    raise exception 'unconfirmed publish accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.post_mcp_write(scoped_token,'publish_draft',null,draft_id,'Post text',chosen_platforms,true);
    raise exception 'publish accepted a disconnected destination';
  exception when invalid_parameter_value then null;
  end;
  insert into public.oauth_connections(user_id,platform,is_connected) values (owner_id,'linkedin',true);
  begin
    perform public.post_mcp_write(scoped_token,'publish_draft',null,draft_id,'Changed text',chosen_platforms,true);
    raise exception 'stale draft approval accepted';
  exception when invalid_parameter_value then null;
  end;
  result := public.post_mcp_write(scoped_token,'publish_draft',null,draft_id,'Post text',chosen_platforms,true);
  if result->>'status' <> 'queued' or result->>'scheduled_at' is null or
     public.post_mcp_write(scoped_token,'publish_draft',null,draft_id,'Post text',chosen_platforms,true)->>'already_submitted' <> 'true' then
    raise exception 'publish not queued idempotently';
  end if;
  update public.subscriptions set status='past_due' where user_id=owner_id;
  if (public.post_mcp_write(scoped_token,'capabilities',null,null,null,null,false)->>'can_write')::boolean then
    raise exception 'past-due account retained write access';
  end if;
  begin
    perform public.post_mcp_write(scoped_token,'create_draft',gen_random_uuid(),null,'New text',chosen_platforms,false);
    raise exception 'past-due account could create a draft';
  exception when insufficient_privilege then null;
  end;
  if public.post_mcp_read(scoped_token,'authenticate',null)->>'connected' <> 'true' then
    raise exception 'past-due account lost read access';
  end if;
end;
$$;
rollback;
