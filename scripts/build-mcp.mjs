// 把 backend/mcp/standalone.ts 打包成单文件 resources/live-studio-mcp.mjs
// 该脚本随应用分发并复制到应用数据目录，既作为 stdio 桥接也内嵌本地工具实现
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));

await build({
  entryPoints: [resolve(root, 'backend/mcp/standalone.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node18',
  outfile: resolve(root, 'resources/live-studio-mcp.mjs'),
  banner: { js: '#!/usr/bin/env node' },
  define: { __LIVE_STUDIO_VERSION__: JSON.stringify(pkg.version) },
  logLevel: 'info'
});
