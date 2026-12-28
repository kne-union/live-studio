// 修复 @kne/live-package@0.3.x 构建产物中 `var style$1 = {};` 的空 CSS Modules 映射。
// 该映射用于 .live 包内「参数 / 模块 / 引用」面板，类名与 @kne/live-component-editor
// 的 dist/index.css 完全一致；从编辑器 dist 提取对应类名回填，恢复官方表格样式。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const editorJs = path.join(root, 'node_modules/@kne/live-component-editor/dist/index.js');
const packageJs = path.join(root, 'node_modules/@kne/live-package/dist/index.js');
const packageModernJs = path.join(root, 'node_modules/@kne/live-package/dist/index.modern.js');

const editorSource = fs.readFileSync(editorJs, 'utf8');
const styleMatch = editorSource.match(/var style = (\{[^;]+\});/);
if (!styleMatch) {
  console.warn('[patch-live-package] editor style map not found, skipped');
  process.exit(0);
}
const editorStyle = JSON.parse(styleMatch[1]);
const packageSource = fs.readFileSync(packageJs, 'utf8');
const usedKeys = [...new Set([...packageSource.matchAll(/style\$1\['([^']+)'\]/g)].map(m => m[1]))];
const restored = Object.fromEntries(
  usedKeys.filter(key => typeof editorStyle[key] === 'string').map(key => [key, editorStyle[key]]),
);
const replacement = `var style$1 = ${JSON.stringify(restored)};`;

for (const file of [packageJs, packageModernJs]) {
  if (!fs.existsSync(file)) continue;
  const source = fs.readFileSync(file, 'utf8');
  if (!source.includes('var style$1 = {};')) continue;
  fs.writeFileSync(file, source.replace('var style$1 = {};', replacement));
  console.log(`[patch-live-package] restored ${Object.keys(restored).length} class names in ${path.relative(root, file)}`);
}
