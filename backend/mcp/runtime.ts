// Live Studio 本地 MCP 运行时：基于 tjs.serve 在 127.0.0.1 暴露 MCP 端点，并维护 token、开关与当前文档
import { createMcpHttpHandler } from './server.ts';
import { createTools } from './tools.ts';
import type { ActiveDocument, ToolContext, ToolFs } from './tools.ts';

const MCP_HOST = '127.0.0.1';
const MCP_PREFERRED_PORT = 4319;
const MCP_PORT_RANGE = 20;
const MCP_CONFIG_FILE = 'mcp.json';
const MCP_BRIDGE_FILE = 'live-studio-mcp.mjs';
const MAX_ACTIVE_DOCUMENT_LENGTH = 16 * 1024 * 1024;

export interface McpInfo {
  running: boolean;
  enabled: boolean;
  url: string;
  token: string;
  port: number | null;
  bridgePath?: string;
  error?: string;
}

export interface McpHooks {
  openInStudio: (path: string) => void;
  version?: string;
}

let currentInfo: McpInfo = { running: false, enabled: true, url: '', token: '', port: null };
let activeDocument: ActiveDocument | null = null;
let server: ReturnType<typeof tjs.serve> | null = null;
let startPromise: Promise<McpInfo> | null = null;

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const generateToken = (): string => {
  const bytes = new Uint8Array(24);
  const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (input: Uint8Array) => Uint8Array } }).crypto;
  if (cryptoObj?.getRandomValues) {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes)
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
};

const readStoredConfig = async (app: TinyApp): Promise<{ token: string; enabled: boolean }> => {
  try {
    const paths = await app.paths();
    const dataDir = paths?.data;
    if (!dataDir) throw new Error('app data dir unavailable');
    const raw = await tjs.readFile(`${dataDir}/${MCP_CONFIG_FILE}`);
    const parsed = JSON.parse(new TextDecoder().decode(raw));
    return {
      token: typeof parsed?.token === 'string' && parsed.token.length >= 16 ? parsed.token : generateToken(),
      enabled: parsed?.enabled !== false
    };
  } catch {
    // 首次启动或文件损坏时生成新 token，默认启用
    return { token: generateToken(), enabled: true };
  }
};

const writeConfig = async (app: TinyApp, info: McpInfo): Promise<void> => {
  try {
    const paths = await app.paths();
    const dataDir = paths?.data;
    if (!dataDir) return;
    await tjs.makeDir(dataDir, { recursive: true });
    await tjs.writeFile(
      `${dataDir}/${MCP_CONFIG_FILE}`,
      JSON.stringify(
        {
          token: info.token,
          enabled: info.enabled,
          port: info.port,
          url: info.url,
          bridgePath: info.bridgePath,
          updatedAt: Date.now()
        },
        null,
        2
      )
    );
  } catch (error) {
    console.error('[mcp] write config file failed:', errorMessage(error));
  }
};

// 把随应用打包的 stdio 桥接脚本复制到应用数据目录，安装后的用户也能拿到稳定、可读的脚本路径
const ensureBridgePath = async (app: TinyApp): Promise<string> => {
  let resourcesDir = '';
  let dataDir = '';
  try {
    const paths = await app.paths();
    resourcesDir = paths?.resources || '';
    dataDir = paths?.data || '';
  } catch {
    // paths 不可用时退回空路径
  }
  if (dataDir) {
    const target = `${dataDir}/${MCP_BRIDGE_FILE}`;
    if (resourcesDir) {
      try {
        const source = await tjs.readFile(`${resourcesDir}/${MCP_BRIDGE_FILE}`);
        await tjs.makeDir(dataDir, { recursive: true });
        await tjs.writeFile(target, source);
        return target;
      } catch {
        // 读取打包资源失败时尝试复用已复制的文件
      }
    }
    try {
      await tjs.stat(target);
      return target;
    } catch {
      // 尚未复制过
    }
  }
  return resourcesDir ? `${resourcesDir}/${MCP_BRIDGE_FILE}` : '';
};

const createToolContext = (app: TinyApp, hooks: McpHooks): ToolContext => {
  const fs: ToolFs = {
    readFile: async path => tjs.readFile(path),
    writeFile: async (path, bytes) => tjs.writeFile(path, bytes),
    stat: async path => {
      const result = await tjs.stat(path);
      return { isDirectory: result.isDirectory, isFile: result.isFile, size: result.size };
    },
    makeDir: async (path, recursive) => tjs.makeDir(path, { recursive }),
    readDir: async path => {
      const handle = await tjs.readDir(path);
      const entries: Array<{ name: string; isDirectory: boolean }> = [];
      try {
        for await (const entry of handle) {
          entries.push({ name: entry.name, isDirectory: entry.isDirectory });
        }
      } finally {
        try {
          await handle.close();
        } catch {
          // 目录句柄已关闭时忽略
        }
      }
      return entries;
    }
  };

  return {
    fs,
    getDataDir: async () => {
      const paths = await app.paths();
      return paths?.data || '';
    },
    getHomeDir: () => tjs.homeDir || tjs.env?.HOME || tjs.env?.USERPROFILE || '',
    getActiveDocument: () => activeDocument,
    openInStudio: path => hooks.openInStudio(path),
    version: hooks.version || '0.0.0'
  };
};

// tjs.serve 在端口被占用时不会抛错（仍返回配置端口但实际未监听），因此先用 tjs.listen 探测
const isPortFree = async (port: number): Promise<boolean> => {
  try {
    const listener = await tjs.listen('tcp', MCP_HOST, port);
    await listener.close();
    return true;
  } catch {
    return false;
  }
};

const doStart = async (app: TinyApp, hooks: McpHooks): Promise<McpInfo> => {
  if (server && currentInfo.running) return { ...currentInfo };
  const { token } = await readStoredConfig(app);
  const handler = createMcpHttpHandler({
    token,
    version: hooks.version || '0.0.0',
    tools: createTools(),
    context: createToolContext(app, hooks)
  });

  let port = 0;
  for (let i = 0; i < MCP_PORT_RANGE; i += 1) {
    const candidate = MCP_PREFERRED_PORT + i;
    if (await isPortFree(candidate)) {
      port = candidate;
      break;
    }
  }

  let created: ReturnType<typeof tjs.serve> | null = null;
  let lastError: unknown = null;
  try {
    created = tjs.serve({ listenIp: MCP_HOST, port, fetch: handler });
  } catch (error) {
    lastError = error;
  }
  if (!created) {
    currentInfo = {
      running: false,
      enabled: true,
      url: '',
      token,
      port: null,
      bridgePath: currentInfo.bridgePath,
      error: errorMessage(lastError)
    };
    console.error('[mcp] failed to start local MCP server:', currentInfo.error);
    await writeConfig(app, currentInfo);
    return { ...currentInfo };
  }

  server = created;
  const boundPort = created.port;
  const bridgePath = await ensureBridgePath(app);
  currentInfo = {
    running: true,
    enabled: true,
    url: `http://${MCP_HOST}:${boundPort}/mcp`,
    token,
    port: boundPort,
    bridgePath: bridgePath || undefined
  };
  console.log(`[mcp] local MCP server listening on ${currentInfo.url}`);
  await writeConfig(app, currentInfo);
  return { ...currentInfo };
};

export const startMcp = async (app: TinyApp, hooks: McpHooks): Promise<McpInfo> => {
  if (startPromise) return startPromise;
  startPromise = doStart(app, hooks);
  try {
    return await startPromise;
  } finally {
    startPromise = null;
  }
};

export const stopMcp = async (app: TinyApp): Promise<McpInfo> => {
  const { token } = await readStoredConfig(app);
  const activeServer = server;
  server = null;
  if (activeServer) {
    try {
      await activeServer.close();
    } catch (error) {
      console.error('[mcp] close server failed:', errorMessage(error));
    }
  }
  currentInfo = {
    running: false,
    enabled: false,
    url: '',
    token: currentInfo.token || token,
    port: null,
    bridgePath: currentInfo.bridgePath
  };
  console.log('[mcp] local MCP server stopped');
  await writeConfig(app, currentInfo);
  return { ...currentInfo };
};

export const setMcpEnabled = async (enabled: boolean, app: TinyApp, hooks: McpHooks): Promise<McpInfo> => {
  if (!enabled) return stopMcp(app);
  return startMcp(app, hooks);
};

// 应用启动时调用：按持久化的开关状态决定是否启动
export const initMcp = async (app: TinyApp, hooks: McpHooks): Promise<McpInfo> => {
  const config = await readStoredConfig(app);
  if (!config.enabled) {
    currentInfo = { running: false, enabled: false, url: '', token: config.token, port: null };
    return { ...currentInfo };
  }
  return startMcp(app, hooks);
};

export const getMcpInfo = (): McpInfo => ({ ...currentInfo });

export const setActiveDocument = (doc: unknown): boolean => {
  if (doc === null || doc === undefined) {
    activeDocument = null;
    return true;
  }
  if (typeof doc !== 'object') return false;
  const input = doc as Record<string, unknown>;
  const content = typeof input.content === 'string' ? input.content : '';
  if (content.length > MAX_ACTIVE_DOCUMENT_LENGTH) {
    return false;
  }
  activeDocument = {
    name: typeof input.name === 'string' ? input.name : '未命名.live',
    path: typeof input.path === 'string' && input.path ? input.path : null,
    content
  };
  return true;
};

export const getActiveDocument = (): ActiveDocument | null => activeDocument;
