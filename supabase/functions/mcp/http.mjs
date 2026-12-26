import { handleMcpRequest, supportedVersions, ToolError } from './protocol.mjs';

const tokenPattern = /^post_mcp_[A-Za-z0-9_-]{43}$/;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const origins = new Set(['https://trypost.ai', 'https://trypost.lovable.app']);

class InvalidRequest extends Error {}
class Unauthorized extends Error {}
class ConnectionLimit extends Error {}
class UpgradeRequired extends Error {}

async function readJson(req, maxBytes) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type') ?? '') ||
      !req.body || Number(req.headers.get('content-length')) > maxBytes) throw new InvalidRequest();
  const reader = req.body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let offset = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (offset + value.length > maxBytes) {
      await reader.cancel();
      throw new InvalidRequest();
    }
    bytes.set(value, offset);
    offset += value.length;
  }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, offset))); }
  catch { throw new InvalidRequest(); }
}

const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const generateToken = () => 'post_mcp_' + base64url(crypto.getRandomValues(new Uint8Array(32)));
const hashToken = async (token) => Array.from(
  new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))),
  (value) => value.toString(16).padStart(2, '0'),
).join('');

export function createPostMcpHandler({ url, anonKey, serviceKey, request = fetch }) {
  async function rpc(name, args) {
    const response = await request(`${url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(8000),
    });
    const data = await response.json();
    if (response.ok) return data;
    if (data?.code === '28000') throw new Unauthorized();
    if (name === 'post_mcp_manage_scoped' && data?.code === '22023') throw new ConnectionLimit();
    if (name === 'post_mcp_manage_scoped' && data?.code === '42501') throw new UpgradeRequired();
    if (name === 'post_mcp_write' && data?.code === '42501') throw new ToolError('Growth write access or an owned MCP draft is required.');
    if (name === 'post_mcp_write' && data?.code === '22023') throw new ToolError('Draft validation failed. Check the exact text, draft status and connected destinations.');
    throw new Error('Post database request failed');
  }

  async function getSession(token) {
    const segments = token.split('.');
    if (segments.length !== 3) throw new Unauthorized();
    const response = await request(`${url}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 401 || response.status === 403) throw new Unauthorized();
    if (!response.ok) throw new Error('Post Auth unavailable');
    const user = await response.json();
    let claims;
    try { claims = JSON.parse(atob(segments[1].replace(/-/g, '+').replace(/_/g, '/'))); }
    catch { throw new Unauthorized(); }
    if (!claims || claims.role !== 'authenticated' || claims.client_id || claims.is_anonymous ||
        user.is_anonymous || user.id !== claims.sub || !uuidPattern.test(user.id ?? '') ||
        !uuidPattern.test(claims.session_id ?? '')) throw new Unauthorized();
    return { owner_id: user.id, session_id: claims.session_id };
  }

  return async (req) => {
    const origin = req.headers.get('origin');
    const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' });
    const json = (status, data) => {
      const responseHeaders = new Headers(headers);
      responseHeaders.set('Content-Type', 'application/json');
      return new Response(JSON.stringify(data), { status, headers: responseHeaders });
    };
    if (origin && !origins.has(origin)) return json(403, { error: 'Origin not allowed' });
    if (origin) headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Headers', 'authorization, apikey, content-type, x-client-info, mcp-protocol-version');
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (req.method !== 'POST') {
      headers.set('Allow', 'POST, OPTIONS');
      return json(405, { error: 'Use POST' });
    }
    const path = new URL(req.url).pathname.replace(/\/$/, '');
    const manage = path.endsWith('/mcp/connections');
    if (!manage && !path.endsWith('/mcp')) return json(404, { error: 'Not found' });
    const token = req.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_.-]{1,8192})$/i)?.[1];
    if (!url || !anonKey || !serviceKey) return json(503, { error: 'Post MCP is unavailable' });
    try {
      if (!token || (manage ? tokenPattern.test(token) : !tokenPattern.test(token))) throw new Unauthorized();
      if (manage) {
        const session = await getSession(token);
        const body = await readJson(req, 2048);
        if (!body || typeof body !== 'object' || Array.isArray(body) ||
            Object.keys(body).some((key) => !['action', 'name', 'id', 'write'].includes(key)) ||
            !['list', 'create', 'revoke'].includes(body.action)) throw new InvalidRequest();
        if ('write' in body && (body.action !== 'create' || typeof body.write !== 'boolean')) throw new InvalidRequest();
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (body.action === 'create' && (!name || name.length > 80 || name.includes('\0'))) throw new InvalidRequest();
        if (body.action === 'revoke' && (typeof body.id !== 'string' || !uuidPattern.test(body.id))) throw new InvalidRequest();
        const credential = body.action === 'create' ? generateToken() : null;
        const data = await rpc('post_mcp_manage_scoped', {
          ...session,
          action: body.action,
          connection_name: credential ? name : null,
          secret_hash: credential ? await hashToken(credential) : null,
          connection_id: body.action === 'revoke' ? body.id : null,
          grant_write: body.write === true,
        });
        if (credential) return json(200, { connection: data, token: credential });
        if (body.action === 'list') return json(200, data);
        return data.revoked ? json(200, data) : json(404, { error: 'Connection not found' });
      }

      const version = req.headers.get('mcp-protocol-version');
      if (version && !supportedVersions.includes(version)) throw new InvalidRequest();
      const secretHash = await hashToken(token);
      const read = (operation, rowLimit = null) => rpc('post_mcp_read', {
        secret_hash: secretHash, operation, row_limit: rowLimit,
      });
      await read('authenticate');
      const message = await readJson(req, 16_384);
      const write = (operation, args = {}) => rpc('post_mcp_write', {
        secret_hash: secretHash, operation, request_uuid: args.request_id ?? null,
        draft_uuid: args.draft_id ?? null, post_content: args.content ?? null,
        target_platforms: args.platforms ?? null, confirmed: args.confirmed === true,
      });
      const checksWrite = message?.method === 'tools/list' ||
        (message?.method === 'tools/call' && ['create_draft', 'publish_draft'].includes(message.params?.name));
      const canWrite = checksWrite && (await write('capabilities')).can_write === true;
      const response = await handleMcpRequest(message, {
        canWrite, write,
        listPosts: (limit) => read('list_posts', limit),
        listSocialConnections: () => read('list_social_connections'),
      });
      return response === null ? new Response(null, { status: 202, headers }) : json(200, response);
    } catch (error) {
      if (error instanceof Unauthorized) {
        if (!manage) headers.set('WWW-Authenticate', 'Bearer realm="Post MCP"');
        return json(401, { error: manage ? 'Sign in to Post again' : 'A valid Post MCP token is required' });
      }
      if (error instanceof InvalidRequest) return json(400, { error: 'Invalid request' });
      if (error instanceof ConnectionLimit) return json(409, { error: 'Revoke an existing connection before creating another' });
      if (error instanceof UpgradeRequired) return json(403, { error: 'MCP write connections require an active Growth subscription' });
      return json(503, { error: 'Post MCP is temporarily unavailable' });
    }
  };
}
