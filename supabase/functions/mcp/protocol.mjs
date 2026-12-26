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

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const platforms = { twitter: 280, threads: 500, linkedin: 2200, facebook: 2200 };
const textPost = {
  content: { type: 'string', minLength: 1, maxLength: 2200 },
  platforms: { type: 'array', items: { type: 'string', enum: Object.keys(platforms) }, minItems: 1, maxItems: 4, uniqueItems: true },
};
const writeTools = [
  {
    name: 'create_draft',
    description: 'Save a text draft without publishing it. Reuse the request_id when retrying the same request.',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: { type: 'object', properties: { request_id: { type: 'string', format: 'uuid' }, ...textPost }, required: ['request_id', 'content', 'platforms'], additionalProperties: false },
  },
  {
    name: 'publish_draft',
    description: 'Queue a text draft created via MCP for publishing. First show the exact draft text and destinations to the user and obtain their explicit approval. Pass the approved snapshot unchanged and set confirmed to true only after approval. A queued result is not a published result.',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    inputSchema: { type: 'object', properties: { draft_id: { type: 'string', format: 'uuid' }, ...textPost, confirmed: { type: 'boolean', const: true } }, required: ['draft_id', 'content', 'platforms', 'confirmed'], additionalProperties: false },
  },
];

export class ToolError extends Error {}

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
  const availableTools = backend.canWrite ? [...tools, ...writeTools] : tools;
  if (message.method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: availableTools } };
  if (message.method !== 'tools/call') return error(id, -32601, 'Method not found');

  const params = message.params;
  const tool = availableTools.find((candidate) => candidate.name === params?.name);
  if (!params || typeof params !== 'object' || Array.isArray(params) || !tool) {
    return error(id, -32602, 'Invalid tool');
  }
  const args = params.arguments ?? {};
  if (!args || typeof args !== 'object' || Array.isArray(args)) return error(id, -32602, 'Invalid arguments');
  const keys = Object.keys(args);
  const isWrite = writeTools.includes(tool);
  if (isWrite && (keys.some((key) => !Object.hasOwn(tool.inputSchema.properties, key)) ||
      typeof args.content !== 'string' || !args.content.trim() || args.content.includes('\0') ||
      args.content.length > 2200 || !Array.isArray(args.platforms) ||
      args.platforms.length < 1 || args.platforms.length > 4 || new Set(args.platforms).size !== args.platforms.length ||
      args.platforms.some((platform) => typeof platform !== 'string' || !Object.hasOwn(platforms, platform) || args.content.length > platforms[platform]) ||
      (tool.name === 'create_draft'
        ? typeof args.request_id !== 'string' || !uuid.test(args.request_id)
        : typeof args.draft_id !== 'string' || !uuid.test(args.draft_id) || args.confirmed !== true))) {
    return error(id, -32602, 'Invalid draft arguments or missing confirmation');
  }
  if (params.name === 'list_social_connections' && keys.length !== 0) return error(id, -32602, 'Invalid arguments');
  if (params.name === 'list_posts' && (keys.some((key) => key !== 'limit') || (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 50)))) {
    return error(id, -32602, 'Invalid arguments');
  }

  try {
    const result = isWrite ? await backend.write(tool.name, args) : params.name === 'list_posts'
      ? await backend.listPosts(args.limit ?? 20)
      : await backend.listSocialConnections();
    return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(result) }] } };
  } catch (failure) {
    return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: failure instanceof ToolError ? failure.message : isWrite ? 'Unable to change draft.' : 'Unable to retrieve data.' }] } };
  }
}
