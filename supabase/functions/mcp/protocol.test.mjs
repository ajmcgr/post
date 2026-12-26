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

test('Growth write tools require scope, exact draft contents and explicit confirmation', async () => {
  const calls = [];
  const writer = { ...backend, canWrite: true, write: async (...args) => { calls.push(args); return { status: 'queued' }; } };
  const list = await handleMcpRequest(request('tools/list'), writer);
  assert.deepEqual(list.result.tools.map((tool) => tool.name), ['list_social_connections', 'list_posts', 'create_draft', 'publish_draft']);
  const draft = { draft_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', content: 'Hello', platforms: ['linkedin'] };
  const publish = (args) => request('tools/call', { name: 'publish_draft', arguments: args });
  for (const args of [draft, { ...draft, confirmed: true, platforms: ['instagram'] }, { ...draft, confirmed: true, user_id: draft.draft_id }]) {
    assert.equal((await handleMcpRequest(publish(args), writer)).error.code, -32602);
  }
  assert.equal((await handleMcpRequest(publish({ ...draft, confirmed: true }), backend)).error.code, -32602);
  assert.equal(calls.length, 0);
  const reply = await handleMcpRequest(publish({ ...draft, confirmed: true }), writer);
  assert.equal(JSON.parse(reply.result.content[0].text).status, 'queued');
  assert.equal(calls.length, 1);
});
