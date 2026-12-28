// macOS 桌面端后端：本地 .live 文件读写、原生文件对话框、文件关联与沙箱静态服务
// 宿主页面只通过 tiny.api.call 访问，权限由 tinyjs.json 的 api gate 控制

const ALLOWED_ORIGINS = ['http://127.0.0.1:5173', 'app://localhost'];
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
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
};

// 冷启动时页面可能还没加载，先缓存 OS 传入的 .live 文件，页面就绪后主动拉取
const pendingFiles: string[] = [];
let sandboxUrl: string | null = null;

function assertTrusted(meta: TinyApiMeta) {
  if (meta.window !== 'main' || !ALLOWED_ORIGINS.includes(meta.origin)) {
    throw new Error('forbidden origin');
  }
}

function isLivePath(path: unknown): path is string {
  return typeof path === 'string' && path.toLowerCase().endsWith('.live');
}

function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? B64[c & 63] : '=';
  }
  return out;
}

function fromBase64(text: string): Uint8Array {
  const clean = String(text || '').replace(/\s/g, '');
  const size = Math.floor(clean.length / 4) * 4;
  const out = new Uint8Array(Math.max(0, (size / 4) * 3 - (clean[size - 2] === '=' ? 1 : 0) - (clean[size - 1] === '=' ? 1 : 0)));
  let pos = 0;
  for (let i = 0; i < size; i += 4) {
    const a = B64.indexOf(clean[i]);
    const b = B64.indexOf(clean[i + 1]);
    const c = clean[i + 2] === '=' ? -1 : B64.indexOf(clean[i + 2]);
    const d = clean[i + 3] === '=' ? -1 : B64.indexOf(clean[i + 3]);
    if (a < 0 || b < 0) throw new Error('invalid base64');
    if (pos < out.length) out[pos++] = (a << 2) | (b >> 4);
    if (c >= 0 && pos < out.length) out[pos++] = ((b & 15) << 4) | (c >> 2);
    if (d >= 0 && pos < out.length) out[pos++] = ((c & 3) << 6) | d;
  }
  return out;
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || 'untitled.live';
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
  }
};
