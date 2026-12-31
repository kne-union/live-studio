// macOS 桌面端后端：本地 .live 文件读写、原生文件对话框、文件关联、沙箱静态服务与本地 MCP 服务
// 宿主页面只通过 tiny.api.call 访问，权限由 tinyjs.json 的 api gate 控制

import { fromBase64, toBase64 } from './base64.ts';
import { clearActiveDocumentFile, getActiveDocument, initMcp, refreshMcpInfo, setActiveDocument, setMcpEnabled } from './mcp/runtime.ts';

const ALLOWED_ORIGINS = ['http://127.0.0.1:5173', 'app://localhost'];
const DEV_SANDBOX_URL = 'http://127.0.0.1:5173/preview.html';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

// 冷启动时页面可能还没加载，先缓存 OS 传入的 .live 文件，页面就绪后主动拉取
const pendingFiles: string[] = [];
let sandboxUrl: string | null = null;

// 历史记录保存在本机应用数据目录，与编辑器 history 自定义存储接口一一对应
const HISTORY_MAX_ENTRIES = 50;
const HISTORY_MAX_BYTES = 8 * 1024 * 1024;

type HistoryScope = { siteHost?: string; fileId?: string };
type HistoryRecord = {
  afterId?: string;
  action?: string;
  label?: string;
  path?: string;
  content?: string;
};
type HistoryEntry = {
  id: string;
  createdAt: number;
  action: string;
  label: string;
  path: string;
  content: string;
};

function summaryOf(entry: HistoryEntry) {
  return {
    id: entry.id,
    createdAt: entry.createdAt,
    action: entry.action,
    label: entry.label,
    path: entry.path || '',
  };
}

function historyFile(scope: HistoryScope | undefined): string {
  const key = `${scope?.siteHost || 'draft'}:${scope?.fileId || 'session'}`;
  const safe = key.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80);
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash ^ key.charCodeAt(i)) * 16777619) | 0;
  }
  return `${safe}-${(hash >>> 0).toString(16)}.json`;
}

async function historyDir(app: TinyApp): Promise<string> {
  const paths = await app.paths();
  const data = paths && paths.data;
  if (!data) throw new Error('app data path unavailable');
  return data + '/history';
}

async function readHistory(app: TinyApp, scope?: HistoryScope): Promise<{ entries: HistoryEntry[] }> {
  try {
    const dir = await historyDir(app);
    const bytes = await tjs.readFile(dir + '/' + historyFile(scope));
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    if (parsed && Array.isArray(parsed.entries)) return parsed;
  } catch {
    // 首次访问或文件损坏时按空记录处理
  }
  return { entries: [] };
}

function trimHistoryEntries(entries: HistoryEntry[], maxEntries: number, maxBytes: number): HistoryEntry[] {
  let next = entries.slice(-Math.max(1, Math.min(maxEntries, HISTORY_MAX_ENTRIES)));
  const limit = Math.max(1024, Math.min(maxBytes, HISTORY_MAX_BYTES));
  while (next.length > 1 && JSON.stringify(next).length > limit) {
    next = next.slice(1);
  }
  return next;
}

async function writeHistory(
  app: TinyApp,
  scope: HistoryScope | undefined,
  entries: HistoryEntry[],
  maxEntries = HISTORY_MAX_ENTRIES,
  maxBytes = HISTORY_MAX_BYTES,
): Promise<HistoryEntry[]> {
  const dir = await historyDir(app);
  await tjs.makeDir(dir, { recursive: true });
  const file = dir + '/' + historyFile(scope);
  if (!entries.length) {
    await tjs.writeFile(file, JSON.stringify({ entries: [] }));
    return [];
  }
  let next = trimHistoryEntries(entries, maxEntries, maxBytes);
  while (next.length) {
    try {
      await tjs.writeFile(file, JSON.stringify({ entries: next }));
      return next;
    } catch (error) {
      if (next.length === 1) throw error;
      next = next.slice(1);
    }
  }
  return [];
}

function assertTrusted(meta: TinyApiMeta) {
  if (meta.window !== 'main' || !ALLOWED_ORIGINS.includes(meta.origin)) {
    throw new Error('forbidden origin');
  }
}

function isLivePath(path: unknown): path is string {
  return typeof path === 'string' && path.toLowerCase().endsWith('.live');
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || 'untitled.live';
}

const EXPORT_EXTS = ['html', 'pdf', 'png'];

// 导出文件名只保留安全字符，并确保带正确扩展名（对话框可能不会自动补全）
function sanitizeExportName(name: unknown, ext: string): string {
  const raw = typeof name === 'string' && name.trim() ? name.trim() : 'export';
  const base = raw.replace(/\.live$/i, '').replace(/[\\/:*?"<>|]/g, '_').trim() || 'export';
  return base.toLowerCase().endsWith(`.${ext}`) ? base : `${base}.${ext}`;
}

function isExportPath(path: unknown, ext: string): path is string {
  return typeof path === 'string' && path.toLowerCase().endsWith(`.${ext}`);
}

async function canUseDevServer(): Promise<boolean> {
  try {
    const res = await fetch(DEV_SANDBOX_URL, { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

// 沙箱页为 opaque origin，app://localhost 会拒绝其静态资源请求；
// 因此单独在 127.0.0.1 随机端口提供只读前端静态文件（带 ACAO: *），
// 不含任何 tinyjs 后端能力，仅供 sandbox="allow-scripts" iframe 加载。
async function findFrontendDir(app: TinyApp): Promise<string | null> {
  const paths = await app.paths();
  const bases = [tjs.cwd || '', paths.resources || ''].filter(Boolean);
  const candidates: string[] = [];
  for (const base of bases) {
    candidates.push(
      base + '/dist/frontend',
      base + '/frontend',
      base + '/dist',
      base + '/src/frontend',
    );
    let parent = base;
    for (let i = 0; i < 5; i++) {
      candidates.push(parent + '/app/frontend', parent + '/frontend');
      const slash = parent.lastIndexOf('/');
      if (slash <= 0) break;
      parent = parent.slice(0, slash);
    }
  }
  for (const dir of candidates) {
    try {
      await tjs.stat(dir + '/preview.html');
      return dir;
    } catch {
      // 候选路径不存在，继续
    }
  }
  console.log(`[sandbox] frontend dir not found; paths=${JSON.stringify(paths)} cwd=${tjs.cwd}`);
  return null;
}

async function ensureSandboxUrl(app: TinyApp): Promise<string> {
  if (sandboxUrl) return sandboxUrl;
  if (await canUseDevServer()) {
    sandboxUrl = DEV_SANDBOX_URL;
    return sandboxUrl;
  }
  const dir = await findFrontendDir(app);
  if (!dir) throw new Error('frontend dir not found for sandbox');
  const server = tjs.serve({
    listenIp: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' };
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('', { status: 405, headers });
      }
      const rel = decodeURIComponent(new URL(request.url).pathname).replace(/^\/+/, '');
      if (!rel || rel.includes('..') || rel.includes('\\')) {
        return new Response('', { status: 403, headers });
      }
      const ext = rel.slice(rel.lastIndexOf('.'));
      try {
        const bytes = await tjs.readFile(dir + '/' + rel);
        return new Response(request.method === 'HEAD' ? null : bytes, {
          headers: { ...headers, 'Content-Type': MIME[ext] || 'application/octet-stream' },
        });
      } catch {
        return new Response('', { status: 404, headers });
      }
    },
  });
  sandboxUrl = `http://127.0.0.1:${server.port}/preview.html`;
  console.log(`[sandbox] static server: ${sandboxUrl} (${dir})`);
  return sandboxUrl;
}

const mcpHooks = async (app: TinyApp) => {
  const info = await app.info().catch(() => null);
  return {
    openInStudio: (path: string) => onOpenFiles([path], app),
    version: info?.version || '0.0.0'
  };
};

// 应用启动后按用户开关拉起本地 MCP 服务（失败不影响主窗口使用）
export async function init(app: TinyApp) {
  try {
    await initMcp(app, await mcpHooks(app));
  } catch (error) {
    console.error('[mcp] init failed', error);
  }
}

// 应用退出时清理活动文档快照（独立 MCP 服务继续运行，但不再暴露已关闭的文档）
export async function onQuit(app: TinyApp) {
  try {
    await clearActiveDocumentFile(app);
  } catch {
    // 忽略清理失败
  }
}

// 双击 .live、拖到 Dock 图标、命令行传参都会进入这里
export function onOpenFiles(paths: string[], app: TinyApp) {
  const live = paths.filter(isLivePath);
  if (!live.length) return;
  pendingFiles.push(...live);
  console.log(`[files] onOpenFiles: ${live.join(', ')}`);
  app.push('files-opened', { paths: live });
}

export const api: Record<string, TinyApiHandler> = {
  reportProbe: async ({ msg }: { msg: string }, _app: TinyApp, meta) => {
    assertTrusted(meta);
    console.log(`[probe] ${msg}`);
    return true;
  },

  getSandboxUrl: async (_params, app: TinyApp, meta) => {
    assertTrusted(meta);
    return ensureSandboxUrl(app);
  },

  takeOpenedFiles: async (_params, _app: TinyApp, meta) => {
    assertTrusted(meta);
    return pendingFiles.splice(0);
  },

  readLiveFile: async ({ path }: { path: string }, _app: TinyApp, meta) => {
    assertTrusted(meta);
    if (!isLivePath(path)) throw new Error('invalid file path');
    const bytes = await tjs.readFile(path);
    console.log(`[files] readLiveFile: ${path} (${bytes.length} bytes)`);
    return { path, name: baseName(path), base64: toBase64(bytes) };
  },

  openLiveFile: async (_params, app: TinyApp, meta) => {
    assertTrusted(meta);
    const path = await app.dialog.openFile({ types: ['live'] });
    if (!isLivePath(path)) return null;
    const bytes = await tjs.readFile(path);
    return { path, name: baseName(path), base64: toBase64(bytes) };
  },

  saveLiveFile: async ({ base64, name }: { base64: string; name?: string }, app: TinyApp, meta) => {
    assertTrusted(meta);
    const path = await app.dialog.saveFile({
      types: ['live'],
      name: name && name.endsWith('.live') ? name : name || 'untitled.live'
    });
    if (!isLivePath(path)) return null;
    await tjs.writeFile(path, fromBase64(base64));
    return { path, name: baseName(path) };
  },

  writeLiveFile: async ({ path, base64 }: { path: string; base64: string }, _app: TinyApp, meta) => {
    assertTrusted(meta);
    if (!isLivePath(path)) throw new Error('invalid file path');
    await tjs.writeFile(path, fromBase64(base64));
    return { path, name: baseName(path) };
  },

  historyList: async ({ scope }: { scope?: HistoryScope }, app: TinyApp, meta) => {
    assertTrusted(meta);
    const { entries } = await readHistory(app, scope);
    return { entries: entries.map(summaryOf) };
  },

  historyGet: async ({ scope, id }: { scope?: HistoryScope; id: string }, app: TinyApp, meta) => {
    assertTrusted(meta);
    const { entries } = await readHistory(app, scope);
    return entries.find(entry => entry.id === id) || null;
  },

  historyAppend: async (
    { scope, record, maxEntries, maxBytes }: { scope?: HistoryScope; record: HistoryRecord; maxEntries?: number; maxBytes?: number },
    app: TinyApp,
    meta,
  ) => {
    assertTrusted(meta);
    const { entries } = await readHistory(app, scope);
    const afterIndex = record.afterId
      ? entries.findIndex(entry => entry.id === record.afterId)
      : entries.length - 1;
    const kept = afterIndex >= 0 ? entries.slice(0, afterIndex + 1) : [];
    const entry: HistoryEntry = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: Date.now(),
      action: record.action || 'edit',
      label: record.label || '',
      path: record.path || '',
      content: record.content || '',
    };
    await writeHistory(app, scope, kept.concat(entry), maxEntries, maxBytes);
    return summaryOf(entry);
  },

  historyRemove: async ({ scope, id }: { scope?: HistoryScope; id: string }, app: TinyApp, meta) => {
    assertTrusted(meta);
    const { entries } = await readHistory(app, scope);
    await writeHistory(app, scope, entries.filter(entry => entry.id !== id));
    return true;
  },

  historyClear: async ({ scope }: { scope?: HistoryScope }, app: TinyApp, meta) => {
    assertTrusted(meta);
    await writeHistory(app, scope, []);
    return true;
  },

  getMcpInfo: async (_params, app: TinyApp, meta) => {
    assertTrusted(meta);
    return refreshMcpInfo(app);
  },

  setMcpEnabled: async ({ enabled }: { enabled?: boolean }, app: TinyApp, meta) => {
    assertTrusted(meta);
    if (typeof enabled !== 'boolean') throw new Error('invalid enabled flag');
    return setMcpEnabled(enabled, app, await mcpHooks(app));
  },

  setActiveDocument: async (
    { name, path, content }: { name?: string; path?: string | null; content?: string },
    app: TinyApp,
    meta
  ) => {
    assertTrusted(meta);
    if (content !== undefined && content !== null && typeof content !== 'string') {
      throw new Error('invalid document content');
    }
    return setActiveDocument({ name, path, content }, app);
  },

  getActiveDocument: async (_params, _app: TinyApp, meta) => {
    assertTrusted(meta);
    return getActiveDocument();
  },

  saveExportFile: async (
    { name, ext, content, base64, path: providedPath }: { name?: string; ext?: string; content?: string; base64?: string; path?: string },
    app: TinyApp,
    meta
  ) => {
    assertTrusted(meta);
    const type = typeof ext === 'string' ? ext.toLowerCase() : '';
    if (!EXPORT_EXTS.includes(type)) throw new Error('invalid export type');
    const hasContent = typeof content === 'string';
    const hasBase64 = typeof base64 === 'string';
    if (hasContent === hasBase64) throw new Error('invalid export payload');
    let path: string | null = null;
    if (typeof providedPath === 'string' && providedPath) {
      if (!isExportPath(providedPath, type)) throw new Error('invalid export path');
      path = providedPath;
    } else {
      path = await app.dialog.saveFile({ types: [type], name: sanitizeExportName(name, type) });
    }
    if (!path) return null;
    if (!isExportPath(path, type)) throw new Error('invalid export path');
    const bytes = hasContent ? new TextEncoder().encode(content) : fromBase64(base64 as string);
    await tjs.writeFile(path, bytes);
    return { path, name: baseName(path) };
  },

  pickExportPath: async ({ name, ext }: { name?: string; ext?: string }, app: TinyApp, meta) => {
    assertTrusted(meta);
    const type = typeof ext === 'string' ? ext.toLowerCase() : '';
    if (!EXPORT_EXTS.includes(type)) throw new Error('invalid export type');
    const path = await app.dialog.saveFile({ types: [type], name: sanitizeExportName(name, type) });
    if (!path) return null;
    if (!isExportPath(path, type)) throw new Error('invalid export path');
    return path;
  },

  exportPdf: async ({ path }: { path?: string }, app: TinyApp, meta) => {
    assertTrusted(meta);
    if (!isExportPath(path, 'pdf')) throw new Error('invalid export path');
    const target = app as TinyApp & { printToPDF?: (file: string) => Promise<{ path: string }> };
    if (typeof target.printToPDF !== 'function') throw new Error('printToPDF unavailable');
    await target.printToPDF(path);
    return { path, name: baseName(path) };
  }
};
