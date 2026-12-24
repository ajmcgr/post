export const supportedVersions = ['2025-06-18', '2025-03-26'];

const tools = [
  {
    name: 'list_social_connections',
    description: 'List the connected social accounts belonging to the authorized Post user. Provider credentials are never returned.',
    annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_posts',
    description: 'List the authorized Post user’s posts, newest first.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } },
      additionalProperties: false,
    },
  },
];

const error = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

export async function handleMcpRequest(message, backend) {
  if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return error(null, -32600, 'Invalid Request');
  }
  const id = message.id;
  if (id === undefined) return null;
  if (typeof id !== 'string' && typeof id !== 'number' && id !== null) return error(null, -32600, 'Invalid Request');

  if (message.method === 'initialize') {
    const requested = message.params?.protocolVersion;
    const protocolVersion = supportedVersions.includes(requested) ? requested : supportedVersions[0];
    return { jsonrpc: '2.0', id, result: { protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'post', version: '0.1.0' } } };
  }
  if (message.method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (message.method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools } };
  if (message.method !== 'tools/call') return error(id, -32601, 'Method not found');

  const params = message.params;
  if (!params || typeof params !== 'object' || Array.isArray(params) || !tools.some((tool) => tool.name === params.name)) {
    return error(id, -32602, 'Invalid tool');
  }
  const args = params.arguments ?? {};
  if (!args || typeof args !== 'object' || Array.isArray(args)) return error(id, -32602, 'Invalid arguments');
  const keys = Object.keys(args);
  if (params.name === 'list_social_connections' && keys.length !== 0) return error(id, -32602, 'Invalid arguments');
  if (params.name === 'list_posts' && (keys.some((key) => key !== 'limit') || (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 50)))) {
    return error(id, -32602, 'Invalid arguments');
  }

  try {
    const result = params.name === 'list_posts'
      ? await backend.listPosts(args.limit ?? 20)
      : await backend.listSocialConnections();
    return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(result) }] } };
  } catch {
    return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: 'Unable to retrieve data.' }] } };
  }
}
