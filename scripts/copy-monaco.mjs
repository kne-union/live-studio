import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 把 Monaco 的 AMD 运行资源随前端一起打包进应用，避免运行时依赖外部 CDN
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = path.join(root, 'node_modules', 'monaco-editor', 'min');
const dst = path.join(root, 'dist', 'monaco', 'min');

if (!fs.existsSync(src)) {
  throw new Error('monaco-editor/min not found; run npm ci first');
}

fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
console.log(`[monaco] bundled ${path.relative(root, dst)}`);
