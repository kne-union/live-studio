import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

/** dev 模式直接从 node_modules 提供本地 Monaco 资源，与生产包的 /monaco/min/vs 路径一致 */
function localMonacoPlugin() {
  const base = path.join(rootDir, 'node_modules', 'monaco-editor', 'min');
  const types: Record<string, string> = {
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.ttf': 'font/ttf',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
  };
  return {
    name: 'local-monaco',
    configureServer(server: { middlewares: { use: (route: string, fn: (req: any, res: any, next: () => void) => void) => void } }) {
      server.middlewares.use('/monaco/min', (req, res, next) => {
        const rel = decodeURIComponent((req.url || '').split('?')[0]).replace(/^\/+/, '');
        const full = path.resolve(base, rel);
        if (!rel || rel.includes('..') || !full.startsWith(base + path.sep) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
          next();
          return;
        }
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Content-Type', types[path.extname(full)] || 'application/octet-stream');
        fs.createReadStream(full).pipe(res);
      });
    },
  };
}

/**
 * Vite 8 (Rolldown) 为 CJS 依赖生成的 require 兼容层会检测全局 `typeof require`；
 * Monaco 的 AMD loader.js 会定义全局 `window.require`。在 WebKit 下，这两者互相触发
 * 形成无限递归（RangeError: Maximum call stack size exceeded），导致安全模式代码编辑器
 * 一直停在 Loading。把兼容层里的全局 require 检测固定为 false，使其始终走内置 fallback，
 * 不影响 Monaco 通过 window.require 正常初始化。
 */
function monacoRequireShimFix() {
  // 生产构建（压缩后）是 `typeof require < "u"`，dev 预构建产物（rolldown-runtime）是
  // `typeof require !== "undefined"`，两种写法都要固定为 false，否则 dev 模式下安全模式
  // 编辑器仍会在 WebKit 下卡在 Loading（而本机 dev 服务可达时，安装版应用也会优先加载
  // dev 沙箱页，导致应用内同样复现）。
  const replaceShim = (code: string) =>
    code
      .replace(/typeof require\s*<\s*(["'`])u\1/g, 'false')
      .replace(/typeof require\s*!==?\s*(["'`])undefined\1/g, 'false');
  return {
    name: 'monaco-require-shim-fix',
    enforce: 'pre' as const,
    transform(code: string, id: string) {
      if (!id.includes('rolldown-runtime') || !code.includes('typeof require')) return null;
      return { code: replaceShim(code), map: null };
    },
    generateBundle(_options: unknown, bundle: Record<string, any>) {
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk') {
          item.code = replaceShim(item.code);
        }
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), localMonacoPlugin(), monacoRequireShimFix()],
  server: {
    // 沙箱 iframe 为 opaque origin（ Origin: null ），dev 模式需允许其加载本地模块
    cors: true,
  },
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        preview: fileURLToPath(new URL('./preview.html', import.meta.url)),
        export: fileURLToPath(new URL('./export.html', import.meta.url)),
      },
    },
  },
});
