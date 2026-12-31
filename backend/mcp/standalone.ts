// Live Studio 独立 MCP 入口：打包为 resources/live-studio-mcp.mjs，随应用分发
// 默认 stdio 模式：
//   - 若 Live Studio 正在运行且应用内 MCP 服务可达，则转发到应用内服务（共享当前文档、窗口打开能力）
//   - 否则（应用未打开 / 端点不可达）直接在本地执行全部工具（读写、创建、校验 .live 包）
// 也支持 `--http` 独立启动本地 HTTP MCP 端点（供 Streamable HTTP 客户端在应用未打开时使用）
import process from 'node:process';
import readline from 'node:readline';
import http from 'node:http';
import path from 'node:path';
import { promises as fsPromises } from 'node:fs';
import { homedir } from 'node:os';
import { spawn } from 'node:child_process';
import { createMcpHttpHandler, createRpcHandler } from './server.ts';
import { createTools } from './tools.ts';
import type { ToolContext, ToolFs } from './tools.ts';

declare const __LIVE_STUDIO_VERSION__: string;

const APP_ID = 'io.live.studio';
const DEFAULT_PORT = 4319;
const PORT_RANGE = 20;
const PROBE_TIMEOUT = 1200;
const MCP_CONFIG_FILE = 'mcp.json';
const ACTIVE_DOCUMENT_FILE = 'active-document.json';

type ActiveDocument = { name: string; path: string | null; content: string };
type ActiveDocumentFile = { pid?: number; name?: string; path?: string | null; content?: string };

type StoredConfig = {
  token?: string;
  enabled?: boolean;
  port?: number;
  url?: string;
  pid?: number | null;
};

type Mode = 'auto' | 'local' | 'remote';

const log = (message: string) => {
  process.stderr.write(`[live-studio-mcp] ${message}\n`);
};

const getDataDir = (): string => {
  const override = process.env.LIVE_STUDIO_DATA_DIR;
  if (override) return override;
  const home = homedir();
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', APP_ID);
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), APP_ID);
  }
  return path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'), APP_ID);
};

const readMcpConfig = async (): Promise<StoredConfig | null> => {
  try {
    const raw = await fsPromises.readFile(path.join(getDataDir(), MCP_CONFIG_FILE), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as StoredConfig) : null;
  } catch {
    return null;
  }
};

const writeMcpConfig = async (patch: Partial<StoredConfig>): Promise<void> => {
  try {
    const dir = getDataDir();
    await fsPromises.mkdir(dir, { recursive: true });
    const existing = (await readMcpConfig()) || {};
    await fsPromises.writeFile(path.join(dir, MCP_CONFIG_FILE), JSON.stringify({ ...existing, ...patch, updatedAt: Date.now() }, null, 2));
  } catch (error) {
    log(`write mcp.json failed: ${error instanceof Error ? error.message : String(error)}`);
  }
};

const nodeFs: ToolFs = {
  readFile: async filePath => new Uint8Array(await fsPromises.readFile(filePath)),
  writeFile: async (filePath, bytes) => {
    await fsPromises.writeFile(filePath, bytes);
  },
  stat: async filePath => {
    const result = await fsPromises.stat(filePath);
    return { isDirectory: result.isDirectory(), isFile: result.isFile(), size: result.size };
  },
  makeDir: async (dirPath, recursive) => {
    await fsPromises.mkdir(dirPath, { recursive });
  },
  readDir: async dirPath => {
    const entries = await fsPromises.readdir(dirPath, { withFileTypes: true });
    return entries.map(entry => ({ name: entry.name, isDirectory: entry.isDirectory() }));
  }
};

const openWithSystem = (target: string): Promise<void> =>
  new Promise((resolve, reject) => {
    let command: string;
    let args: string[];
    if (process.platform === 'darwin') {
      command = 'open';
      args = [target];
    } else if (process.platform === 'win32') {
      command = 'cmd';
      args = ['/c', 'start', '', target];
    } else {
      command = 'xdg-open';
      args = [target];
    }
    try {
      const child = spawn(command, args, { detached: true, stdio: 'ignore' });
      child.once('error', reject);
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    } catch (error) {
      reject(error);
    }
  });

const isProcessAlive = (pid: number): boolean => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as { code?: string }).code;
    // EPERM 表示进程存在但无权发信号，仍视为存活
    return code === 'EPERM';
  }
};

// 独立服务读取 Live Studio 应用写入的活动文档快照；应用已退出（pid 不存在）时视为无文档
let activeDocumentCache: ActiveDocument | null = null;

const refreshActiveDocument = async (): Promise<void> => {
  try {
    const raw = await fsPromises.readFile(path.join(getDataDir(), ACTIVE_DOCUMENT_FILE), 'utf8');
    const parsed = JSON.parse(raw) as ActiveDocumentFile | null;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.content !== 'string') {
      activeDocumentCache = null;
      return;
    }
    if (typeof parsed.pid === 'number' && !isProcessAlive(parsed.pid)) {
      activeDocumentCache = null;
      return;
    }
    activeDocumentCache = {
      name: typeof parsed.name === 'string' && parsed.name ? parsed.name : '未命名.live',
      path: typeof parsed.path === 'string' && parsed.path ? parsed.path : null,
      content: parsed.content
    };
  } catch {
    activeDocumentCache = null;
  }
};

const createLocalContext = (): ToolContext => ({
  fs: nodeFs,
  getDataDir: async () => getDataDir(),
  getHomeDir: () => homedir(),
  getActiveDocument: () => activeDocumentCache,
  openInStudio: target => openWithSystem(target),
  version: __LIVE_STUDIO_VERSION__
});

const tools = createTools();
const localHandler = createRpcHandler({
  token: '',
  version: __LIVE_STUDIO_VERSION__,
  tools,
  context: createLocalContext()
});

const DISABLED_MESSAGE = 'Live Studio 本地 MCP 服务已在设置中关闭（Settings → MCP），请打开应用中的开关后重试。';

const disabledResponse = (message: unknown): Record<string, unknown> | null => {
  if (!message || typeof message !== 'object' || !('id' in message)) return null;
  const id = (message as { id?: unknown }).id;
  if (id === undefined || id === null) return null;
  return { jsonrpc: '2.0', id, error: { code: -32000, message: DISABLED_MESSAGE } };
};

const handleLocal = async (text: string): Promise<string> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  }
  const config = await readMcpConfig();
  if (config?.enabled === false) {
    if (Array.isArray(parsed)) {
      const responses = parsed.map(disabledResponse).filter(Boolean);
      return responses.length ? JSON.stringify(responses) : '';
    }
    const response = disabledResponse(parsed);
    return response ? JSON.stringify(response) : '';
  }
  await refreshActiveDocument();
  if (Array.isArray(parsed)) {
    const responses: unknown[] = [];
    for (const item of parsed) {
      const response = await localHandler(item);
      if (response) responses.push(response);
    }
    return responses.length ? JSON.stringify(responses) : '';
  }
  const response = await localHandler(parsed);
  return response ? JSON.stringify(response) : '';
};

const postRemote = async (url: string, token: string, body: string, signal?: AbortSignal): Promise<Response> =>
  fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body,
    signal
  });

// 探测应用内 MCP 服务是否可用：发一个 initialize 请求，成功返回 true
const probeRemote = async (url: string, token: string): Promise<boolean> => {
  try {
    const response = await postRemote(
      url,
      token,
      JSON.stringify({ jsonrpc: '2.0', id: 'probe', method: 'initialize', params: {} }),
      AbortSignal.timeout(PROBE_TIMEOUT)
    );
    if (!response.ok) return false;
    const payload = (await response.json()) as { result?: unknown };
    return Boolean(payload && payload.result);
  } catch {
    return false;
  }
};

type ResolvedTarget = { mode: 'local' } | { mode: 'remote'; url: string; token: string };

const resolveTarget = async (explicitUrl?: string, explicitToken?: string): Promise<ResolvedTarget> => {
  const config = await readMcpConfig();
  if (config?.enabled === false) return { mode: 'local' };
  const url = explicitUrl || config?.url || `http://127.0.0.1:${config?.port || DEFAULT_PORT}/mcp`;
  const token = explicitToken || config?.token || '';
  if (await probeRemote(url, token)) {
    return { mode: 'remote', url, token };
  }
  return { mode: 'local' };
};

const isNetworkError = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error);
  return /fetch failed|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|socket|network/i.test(message);
};

const runStdio = async (mode: Mode, explicitUrl?: string, explicitToken?: string) => {
  let target: ResolvedTarget | null = null;
  if (mode === 'local') {
    target = { mode: 'local' };
  } else {
    target = await resolveTarget(explicitUrl, explicitToken);
    if (mode === 'auto' && target.mode === 'remote') {
      log(`forwarding to ${target.url}`);
    } else if (target.mode === 'local') {
      log('Live Studio is not running or endpoint unreachable; running tools locally');
    }
  }

  const forward = async (text: string): Promise<string> => {
    const current = target;
    if (current && current.mode === 'remote') {
      try {
        const response = await postRemote(current.url, current.token, text);
        const body = await response.text();
        if (response.ok) {
          return body;
        }
        // 401/403 等鉴权错误直接返回，不静默回退
        if (body) return body;
        return JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32000, message: `HTTP ${response.status}` } });
      } catch (error) {
        if (!isNetworkError(error)) throw error;
        // 应用中途关闭时自动回退到本地执行
        log('endpoint unreachable, falling back to local tools');
        target = { mode: 'local' };
      }
    }
    return handleLocal(text);
  };

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  let chain = Promise.resolve();
  rl.on('line', line => {
    const text = line.trim();
    if (!text) return;
    chain = chain
      .then(async () => {
        const output = await forward(text);
        if (output) process.stdout.write(output.endsWith('\n') ? output : `${output}\n`);
      })
      .catch(error => {
        log(`handle message failed: ${error instanceof Error ? error.message : String(error)}`);
      });
  });
  rl.on('close', () => {
    chain.finally(() => process.exit(0));
  });
};

const generateToken = (): string => {
  const bytes = new Uint8Array(24);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes)
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
};

const isPortFree = (port: number): Promise<boolean> =>
  new Promise(resolve => {
    const tester = http.createServer();
    tester.once('error', () => resolve(false));
    tester.listen(port, '127.0.0.1', () => {
      tester.close(() => resolve(true));
    });
  });

const runHttp = async (requestedPort?: number) => {
  const config = await readMcpConfig();
  if (config?.enabled === false) {
    log('MCP is disabled in Live Studio settings (Settings -> MCP); turn it on first.');
    process.exit(0);
  }
  // 已有实例在运行时直接退出，避免重复监听
  if (config?.url && (await probeRemote(config.url, config.token || ''))) {
    log(`an MCP endpoint is already running at ${config.url}; exiting`);
    process.exit(0);
  }
  let token = config?.token && config.token.length >= 16 ? config.token : generateToken();
  if (!config?.token || config.token !== token) {
    await writeMcpConfig({ token, enabled: config?.enabled !== false });
  }
  // 优先使用默认端口 4319，保证客户端配置的端点稳定；被占用时再顺延
  const preferredPort = requestedPort || DEFAULT_PORT;
  let port = 0;
  for (let i = 0; i < PORT_RANGE; i += 1) {
    const candidate = preferredPort + i;
    if (await isPortFree(candidate)) {
      port = candidate;
      break;
    }
  }
  if (!port) {
    log(`no free port in range ${preferredPort}-${preferredPort + PORT_RANGE - 1}`);
    process.exit(1);
  }
  const handler = createMcpHttpHandler({
    token,
    version: __LIVE_STUDIO_VERSION__,
    tools,
    context: createLocalContext()
  });
  const server = http.createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const headers = new Headers();
      Object.entries(req.headers).forEach(([key, value]) => {
        if (typeof value === 'string') headers.set(key, value);
        else if (Array.isArray(value)) headers.set(key, value.join(', '));
      });
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const request = new Request(`http://127.0.0.1${req.url || '/'}`, {
        method: req.method,
        headers,
        body: hasBody ? Buffer.concat(chunks) : undefined
      });
      await refreshActiveDocument();
      const response = await handler(request);
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
  const url = `http://127.0.0.1:${port}/mcp`;
  await writeMcpConfig({ token, port, url, enabled: config?.enabled !== false, pid: process.pid });
  process.stdout.write(`Live Studio MCP HTTP server listening on ${url}\n`);
  process.stdout.write(`Authorization: Bearer ${token}\n`);

  // 用户在设置页关闭开关（mcp.json enabled=false）时优雅退出，让出端口
  const watchTimer = setInterval(async () => {
    const latest = await readMcpConfig();
    if (latest?.enabled === false) {
      clearInterval(watchTimer);
      log('MCP disabled in settings; shutting down');
      server.close();
      await writeMcpConfig({ pid: null });
      process.exit(0);
    }
  }, 1500);
};

const printHelp = () => {
  process.stdout.write(
    'Live Studio MCP (standalone)\n\n' +
      'Usage:\n' +
      '  node live-studio-mcp.mjs                 stdio mode (works with or without Live Studio running)\n' +
      '  node live-studio-mcp.mjs --local         stdio mode, always run tools locally\n' +
      '  node live-studio-mcp.mjs --http [port]   run a standalone HTTP MCP endpoint (default port 4319)\n\n' +
      'Options:\n' +
      '  --url <url>     forward to a specific HTTP MCP endpoint\n' +
      '  --token <token> bearer token for the endpoint\n' +
      '  --local         do not forward; run tools in this process\n\n' +
      'Env:\n' +
      '  LIVE_STUDIO_MCP_URL    endpoint to forward to (optional)\n' +
      '  LIVE_STUDIO_MCP_TOKEN  bearer token for the endpoint (optional)\n' +
      '  LIVE_STUDIO_DATA_DIR   override app data directory\n'
  );
};

const main = async () => {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    printHelp();
    return;
  }
  const readArg = (name: string): string | undefined => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };

  if (args.includes('--http') || args.includes('serve')) {
    const httpIndex = args.indexOf('--http');
    const portArg = httpIndex >= 0 ? args[httpIndex + 1] : undefined;
    const requestedPort = portArg && /^\d+$/.test(portArg) ? Number(portArg) : undefined;
    await runHttp(requestedPort);
    return;
  }

  const explicitUrl = readArg('--url') || process.env.LIVE_STUDIO_MCP_URL;
  const explicitToken = readArg('--token') || process.env.LIVE_STUDIO_MCP_TOKEN;
  const mode: Mode = args.includes('--local') ? 'local' : 'auto';
  await runStdio(mode, explicitUrl, explicitToken);
};

void main().catch(error => {
  log(`fatal: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
