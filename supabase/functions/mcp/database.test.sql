begin;
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create table auth.users (id uuid primary key, banned_until timestamptz, deleted_at timestamptz, is_anonymous boolean);
create table auth.sessions (id uuid primary key, user_id uuid, not_after timestamptz, oauth_client_id uuid);
create table public.posts (id uuid default gen_random_uuid(), user_id uuid, content text, platforms text[], status text, created_at timestamptz, scheduled_at timestamptz, results jsonb);
create table public.oauth_connections (id uuid default gen_random_uuid(), user_id uuid, platform text, platform_username text, is_connected boolean, updated_at timestamptz, access_token text);

\ir ../../migrations/20261224092149_post_read_only_mcp.sql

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
rollback;
