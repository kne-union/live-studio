// 本地 MCP 服务端协议实现（JSON-RPC 2.0 + Streamable HTTP 单端点 POST /mcp）
import type { McpTool, ToolContext } from './tools.ts';

export interface McpServerOptions {
  token: string;
  version: string;
  tools: McpTool[];
  context: ToolContext;
  serverName?: string;
}

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

const jsonResponse = (payload: unknown, status = 200): Response =>
  new Response(JSON.stringify(payload), { status, headers: JSON_HEADERS });

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const isRecord = (value: unknown): value is Record<string, any> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));

const rpcError = (id: unknown, code: number, message: string, data?: unknown) => ({
  jsonrpc: '2.0',
  id: id === undefined ? null : id,
  error: { code, message, ...(data === undefined ? {} : { data }) }
});

const rpcResult = (id: unknown, result: unknown) => ({ jsonrpc: '2.0', id, result });

export const createRpcHandler = (options: McpServerOptions) => {
  const { tools, context, version } = options;
  const serverName = options.serverName || 'live-studio';

  const callTool = async (id: unknown, params: unknown) => {
    const name = isRecord(params) ? params.name : undefined;
    const tool = tools.find(item => item.name === name);
    if (!tool) {
      return rpcError(id, -32602, `Unknown tool: ${String(name)}`);
    }
    const args = isRecord(params) && isRecord(params.arguments) ? params.arguments : {};
    try {
      const result = await tool.handler(args, context);
      const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
      return rpcResult(id, { content: [{ type: 'text', text }], isError: false });
    } catch (error) {
      return rpcResult(id, { content: [{ type: 'text', text: errorMessage(error) }], isError: true });
    }
  };

  return async (message: unknown): Promise<Record<string, unknown> | null> => {
    if (!isRecord(message)) {
      return rpcError(null, -32600, 'Invalid Request');
    }
    const hasId = Object.prototype.hasOwnProperty.call(message, 'id');
    const id = message.id;
    if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return hasId ? rpcError(id, -32600, 'Invalid Request') : null;
    }
    const method = message.method;
    const params = message.params;

    if (!hasId) {
      // 通知（notifications/initialized、notifications/cancelled 等）无需响应
      return null;
    }

    switch (method) {
      case 'initialize': {
        const requested = isRecord(params) && typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
        const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : SUPPORTED_PROTOCOL_VERSIONS[0];
        return rpcResult(id, {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: serverName, title: 'Live Studio', version },
          instructions:
            'Live Studio 本地 MCP 服务：可读取、创建、校验与更新 .live 组件包，并在 Live Studio 窗口中打开或读取当前文档。生成或编辑组件前先调用 live_get_guide 了解包格式。'
        });
      }
      case 'ping':
        return rpcResult(id, {});
      case 'tools/list':
        return rpcResult(id, {
          tools: tools.map(tool => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema
          }))
        });
      case 'tools/call':
        return callTool(id, params);
      default:
        return rpcError(id, -32601, `Method not found: ${method}`);
    }
  };
};

const isAuthorized = (header: string | null, token: string): boolean => {
  if (!token || !header) return false;
  const prefix = 'Bearer ';
  if (!header.startsWith(prefix)) return false;
  return header.slice(prefix.length).trim() === token;
};

// 浏览器页面发起的跨域请求会带 Origin；拒绝非本机来源以防远程页面 / DNS rebinding 探测本地服务
const isAllowedOrigin = (origin: string | null): boolean => {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]';
  } catch {
    return false;
  }
};

export const createMcpHttpHandler = (options: McpServerOptions) => {
  const handleRpc = createRpcHandler(options);

  return async (request: Request): Promise<Response> => {
    let url: URL;
    try {
      url = new URL(request.url, 'http://127.0.0.1');
    } catch {
      return jsonResponse({ error: 'bad request' }, 400);
    }
    if (url.pathname !== '/mcp') {
      return jsonResponse({ error: 'not found', hint: 'MCP endpoint is POST /mcp' }, 404);
    }
    // 仅允许本机来源（含无 Origin 的非浏览器客户端），拒绝远程页面访问
    if (!isAllowedOrigin(request.headers.get('origin'))) {
      return jsonResponse({ error: 'origin not allowed' }, 403);
    }
    if (!isAuthorized(request.headers.get('authorization'), options.token)) {
      return jsonResponse({ error: 'unauthorized', hint: 'Authorization: Bearer <token>' }, 401);
    }
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    }

    let payload: unknown;
    try {
      payload = JSON.parse(await request.text());
    } catch {
      return jsonResponse(rpcError(null, -32700, 'Parse error'), 400);
    }

    if (Array.isArray(payload)) {
      const responses: Array<Record<string, unknown> | null> = [];
      for (const item of payload) {
        responses.push(await handleRpc(item));
      }
      const filtered = responses.filter(Boolean);
      if (!filtered.length) {
        return new Response(null, { status: 202 });
      }
      return jsonResponse(filtered);
    }

    const response = await handleRpc(payload);
    if (!response) {
      return new Response(null, { status: 202 });
    }
    return jsonResponse(response);
  };
};
