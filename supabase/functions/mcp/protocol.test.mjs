import test from 'node:test';
import assert from 'node:assert/strict';
import { handleMcpRequest } from './protocol.mjs';

const backend = {
  listPosts: async (limit) => ({ posts: [], limit }),
  listSocialConnections: async () => ({ connections: [] }),
};
const request = (method, params) => ({ jsonrpc: '2.0', id: 1, method, params });

test('advertises only read-only tools', async () => {
  const response = await handleMcpRequest(request('tools/list'), backend);
  assert.deepEqual(response.result.tools.map((tool) => tool.name), ['list_social_connections', 'list_posts']);
});

test('validates limits and rejects extra arguments', async () => {
  for (const args of [{ limit: 51 }, { limit: 0 }, { user_id: 'another-user' }]) {
    const response = await handleMcpRequest(request('tools/call', { name: 'list_posts', arguments: args }), backend);
    assert.equal(response.error.code, -32602);
  }
  const response = await handleMcpRequest(request('tools/call', { name: 'list_posts', arguments: { limit: 5 } }), backend);
  assert.deepEqual(JSON.parse(response.result.content[0].text), { posts: [], limit: 5 });
});

test('does not leak backend errors', async () => {
  const response = await handleMcpRequest(request('tools/call', { name: 'list_posts' }), {
    ...backend, listPosts: async () => { throw new Error('sensitive backend detail'); },
  });
  assert.equal(response.result.isError, true);
  assert.doesNotMatch(JSON.stringify(response), /sensitive backend detail/);
});

test('ignores notifications and rejects malformed requests', async () => {
  assert.equal(await handleMcpRequest({ jsonrpc: '2.0', method: 'notifications/initialized' }, backend), null);
  assert.equal((await handleMcpRequest([], backend)).error.code, -32600);
});
