import test from 'node:test';
import assert from 'node:assert/strict';
import { createPostMcpHandler } from './http.mjs';

const owner = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const session = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const webToken = `header.${Buffer.from(JSON.stringify({ sub: owner, session_id: session, role: 'authenticated' })).toString('base64url')}.signature`;
const mcpToken = 'post_mcp_' + 'a'.repeat(43);
const url = 'https://example.test';
const configuration = { url, anonKey: 'anon', serviceKey: 'service' };
const rpcRequest = { jsonrpc: '2.0', id: 1, method: 'tools/list' };

function send(handler, token, body, path = '/functions/v1/mcp', headers = {}) {
  return handler(new Request(url + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...headers },
    body: JSON.stringify(body),
  }));
}

test('requires the correct credential type and rejects unexpected origins', async () => {
  const handler = createPostMcpHandler({ ...configuration, request: async () => assert.fail('no upstream requests expected') });
  assert.equal((await send(handler, null, rpcRequest)).status, 401);
  assert.equal((await send(handler, webToken, rpcRequest)).status, 401);
  assert.equal((await send(handler, mcpToken, { action: 'list' }, '/functions/v1/mcp/connections')).status, 401);
  assert.equal((await send(handler, mcpToken, rpcRequest, undefined, { Origin: 'https://unknown.test' })).status, 403);
});

test('issues a token once, only after verifying the user, and stores its hash', async () => {
  const calls = [];
  const handler = createPostMcpHandler({ ...configuration, request: async (target, options) => {
    calls.push([target, options]);
    return Response.json(target.endsWith('/user') ? { id: owner } : { name: 'Client' });
  } });
  const response = await send(handler, webToken, { action: 'create', name: 'Client' }, '/functions/v1/mcp/connections');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { token } = await response.json();
  assert.match(token, /^post_mcp_[A-Za-z0-9_-]{43}$/);
  assert.equal(calls[0][1].headers.Authorization, `Bearer ${webToken}`);
  const data = JSON.parse(calls[1][1].body);
  assert.equal(data.owner_id, owner);
  assert.equal(data.session_id, session);
  assert.match(data.secret_hash, /^[0-9a-f]{64}$/);
  assert.ok(!calls[1][1].body.includes(token));
});

test('revalidates the credential for discovery and calls, without accepting ownership hints', async () => {
  const calls = [];
  let valid = true;
  const handler = createPostMcpHandler({ ...configuration, request: async (_target, options) => {
    const args = JSON.parse(options.body);
    calls.push(args);
    return valid ? Response.json({ posts: [] }) : Response.json({ code: '28000' }, { status: 401 });
  } });
  const call = { ...rpcRequest, method: 'tools/call', params: { name: 'list_posts', arguments: { limit: 3 } } };
  assert.equal((await send(handler, mcpToken, call)).status, 200);
  assert.deepEqual(calls.map(({ operation, row_limit }) => [operation, row_limit]), [['authenticate', null], ['list_posts', 3]]);
  assert.ok(calls.every((args) => !('owner_id' in args) && !JSON.stringify(args).includes(mcpToken)));
  valid = false;
  assert.equal((await send(handler, mcpToken, rpcRequest)).status, 401);
});

test('only forwards a Growth publish for a write-scoped token with confirmation', async () => {
  let writeScope = false;
  const operations = [];
  const handler = createPostMcpHandler({ ...configuration, request: async (_target, options) => {
    const args = JSON.parse(options.body);
    operations.push(args.operation);
    switch (args.operation) {
      case 'authenticate': return Response.json({ connected: true });
      case 'capabilities': return Response.json({ can_write: writeScope });
      case 'publish_draft':
        assert.equal(args.confirmed, true);
        assert.equal(args.post_content, 'Approved text');
        assert.deepEqual(args.target_platforms, ['linkedin']);
        return Response.json({ status: 'queued' });
      default: return Response.json({ error: 'unexpected operation' }, { status: 500 });
    }
  } });
  const args = { draft_id: owner, content: 'Approved text', platforms: ['linkedin'], confirmed: true };
  const call = { ...rpcRequest, method: 'tools/call', params: { name: 'publish_draft', arguments: args } };
  assert.equal((await (await send(handler, mcpToken, call)).json()).error.code, -32602);
  assert.ok(!operations.includes('publish_draft'));
  writeScope = true;
  const response = await (await send(handler, mcpToken, call)).json();
  assert.equal(JSON.parse(response.result.content[0].text).status, 'queued');
  assert.deepEqual(operations.slice(-3), ['authenticate', 'capabilities', 'publish_draft']);
});
