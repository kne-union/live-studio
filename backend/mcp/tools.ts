// Live Studio 本地 MCP 工具实现：读写/创建/校验 .live 包，并可与当前窗口文档联动
import { LIVE_GUIDE } from './guide.ts';
import { LIVE_SPEC_VERSION, LIVE_STORAGE_PREFIX } from './constants.ts';
import { isDataUrl } from './assets.ts';
import {
  createEmptyManifest,
  decodeLivePackageBytes,
  decodeLivePackageText,
  normalizeManifest,
  stringifyManifest,
  syncManifestFile
} from './package.ts';
import type { LiveManifest, LivePackage } from './package.ts';
import { validateLivePackage } from './validate.ts';
import { packLiveZip } from './zip.ts';

export interface ActiveDocument {
  name: string;
  path: string | null;
  content: string;
}

export interface ToolFs {
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, bytes: Uint8Array): Promise<void>;
  stat(path: string): Promise<{ isDirectory: boolean; isFile: boolean; size: number }>;
  makeDir(path: string, recursive: boolean): Promise<void>;
  readDir(path: string): Promise<Array<{ name: string; isDirectory: boolean }>>;
}

export interface ToolContext {
  fs: ToolFs;
  getDataDir(): Promise<string>;
  getHomeDir(): string;
  getActiveDocument(): ActiveDocument | null;
  openInStudio(path: string): void | Promise<void>;
  version: string;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, any>, ctx: ToolContext) => Promise<unknown> | unknown;
}

const isRecord = (value: unknown): value is Record<string, any> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));

const normalizeSlashes = (value: string): string => value.replace(/\\/g, '/');

const isAbsolutePath = (value: string): boolean => value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value);

const dirOf = (value: string): string => {
  const normalized = normalizeSlashes(value);
  const index = normalized.lastIndexOf('/');
  if (index < 0) return '.';
  return index === 0 ? '/' : normalized.slice(0, index);
};

export const expandPath = (raw: string, ctx: ToolContext): string => {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (value === '~') return normalizeSlashes(ctx.getHomeDir());
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return `${normalizeSlashes(ctx.getHomeDir())}/${value.slice(2)}`;
  }
  return normalizeSlashes(value);
};

const resolvePackagePath = async (rawPath: unknown, ctx: ToolContext, defaultName?: string): Promise<string> => {
  let target = typeof rawPath === 'string' ? expandPath(rawPath, ctx) : '';
  if (!target) {
    if (!defaultName) throw new Error('缺少 path 参数');
    const dataDir = normalizeSlashes(await ctx.getDataDir());
    target = `${dataDir}/packages/${defaultName}.live`;
  }
  if (!isAbsolutePath(target)) {
    const active = ctx.getActiveDocument();
    const base = active?.path ? dirOf(expandPath(active.path, ctx)) : normalizeSlashes(await ctx.getDataDir());
    target = `${base}/${target}`;
  }
  if (!target.toLowerCase().endsWith('.live')) {
    target = `${target}.live`;
  }
  return normalizeSlashes(target);
};

const ensureParentDir = async (target: string, ctx: ToolContext): Promise<void> => {
  const parent = dirOf(target);
  if (parent && parent !== '/' && parent !== '.') {
    await ctx.fs.makeDir(parent, true);
  }
};

const parseManifestArg = (value: unknown): Record<string, any> | null => {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (!isRecord(parsed)) throw new Error('manifest 必须是 JSON 对象');
      return parsed;
    } catch (error) {
      throw new Error(`manifest 解析失败: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (!isRecord(value)) throw new Error('manifest 必须是对象或 JSON 字符串');
  return value;
};

const parseFilesArg = (value: unknown): Record<string, string> => {
  if (!isRecord(value)) throw new Error('files 必须是 { 包内路径: 内容 } 对象');
  const result: Record<string, string> = {};
  Object.keys(value).forEach(key => {
    const content = value[key];
    if (typeof content !== 'string') {
      throw new Error(`files["${key}"] 必须是字符串（文本内容或 data URL）`);
    }
    result[key] = content;
  });
  return result;
};

const deriveName = (rawPath: string): string => {
  const base = normalizeSlashes(rawPath).split('/').pop() || '';
  const stem = base.replace(/\.live$/i, '');
  const pascal = stem
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map(word => word[0].toUpperCase() + word.slice(1))
    .join('');
  return /^[A-Z][A-Za-z0-9]*$/.test(pascal) ? pascal : '';
};

const inferEntry = (files: Record<string, string>): string => {
  if (Object.prototype.hasOwnProperty.call(files, 'src/index.jsx')) return 'src/index.jsx';
  if (Object.prototype.hasOwnProperty.call(files, 'src/index.js')) return 'src/index.js';
  const keys = Object.keys(files).sort();
  return (
    keys.find(key => /^src\/[^/]+\.(jsx|js)$/.test(key)) ||
    keys.find(key => /\.(jsx|js)$/.test(key)) ||
    ''
  );
};

const readPackageAt = async (target: string, ctx: ToolContext): Promise<LivePackage> => {
  const bytes = await ctx.fs.readFile(target);
  return decodeLivePackageBytes(bytes);
};

const writePackageAt = async (target: string, pkg: LivePackage, ctx: ToolContext): Promise<void> => {
  const synced = syncManifestFile(pkg);
  await ensureParentDir(target, ctx);
  await ctx.fs.writeFile(target, packLiveZip(synced.files));
};

const splitFilesForOutput = (files: Record<string, string>, includeAssets: boolean) => {
  const textFiles: Record<string, string> = {};
  const binaryFiles: Array<{ path: string; mime: string }> = [];
  Object.keys(files)
    .sort()
    .forEach(key => {
      if (key === 'manifest.json') return;
      const value = files[key];
      if (!includeAssets && isDataUrl(value)) {
        const match = /^data:([^;,]+)/.exec(value);
        binaryFiles.push({ path: key, mime: match ? match[1] : 'application/octet-stream' });
        return;
      }
      textFiles[key] = value;
    });
  return { textFiles, binaryFiles };
};

const createPackageTool = async (args: Record<string, any>, ctx: ToolContext) => {
  const inputFiles = parseFilesArg(args.files);
  const files: Record<string, string> = { ...inputFiles };

  let manifestInput = parseManifestArg(args.manifest);
  if (!manifestInput && typeof files['manifest.json'] === 'string') {
    try {
      manifestInput = JSON.parse(files['manifest.json']);
    } catch {
      throw new Error('files["manifest.json"] 无法解析为 JSON');
    }
  }
  delete files['manifest.json'];

  const explicitName = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : '';
  const nameFromPath = typeof args.path === 'string' && args.path ? deriveName(args.path) : '';
  const fallbackName = explicitName || nameFromPath || 'LiveComponent';

  const base = normalizeManifest(manifestInput || {});
  const manifest: Record<string, any> = { ...base };
  manifest.specVersion = manifest.specVersion || LIVE_SPEC_VERSION;
  manifest.name = manifest.name || fallbackName;
  manifest.displayName =
    manifest.displayName ||
    (typeof args.display_name === 'string' && args.display_name.trim() ? args.display_name.trim() : '') ||
    manifest.name;
  manifest.version = manifest.version || (typeof args.version === 'string' && args.version.trim() ? args.version.trim() : '1.0.0');
  manifest.description = manifest.description || (typeof args.description === 'string' ? args.description : '');
  if ((!Array.isArray(manifest.remotes) || !manifest.remotes.length) && Array.isArray(args.remotes)) {
    manifest.remotes = args.remotes;
  }
  if (!manifest.entry) {
    manifest.entry = inferEntry(files);
  }

  const normalized = normalizeManifest(manifest);
  const pkg: LivePackage = {
    manifest: normalized,
    files: { ...files, 'manifest.json': stringifyManifest(normalized) }
  };
  const validation = validateLivePackage(pkg);
  if (!validation.ok) {
    return {
      ok: false,
      written: false,
      errors: validation.errors,
      manifest: normalized,
      message: '校验未通过，未写入文件；请按 errors 修正后重试'
    };
  }

  const target = await resolvePackagePath(args.path, ctx, normalized.name);
  await writePackageAt(target, pkg, ctx);
  if (args.open_in_studio === true) {
    await ctx.openInStudio(target);
  }
  return {
    ok: true,
    written: true,
    path: target,
    manifest: normalized,
    files: Object.keys(pkg.files).sort(),
    validation: { ok: true, errors: [] }
  };
};

const updatePackageTool = async (args: Record<string, any>, ctx: ToolContext) => {
  if (typeof args.path !== 'string' || !args.path.trim()) {
    throw new Error('缺少 path 参数');
  }
  const target = await resolvePackagePath(args.path, ctx);
  const existing = await readPackageAt(target, ctx);
  const files: Record<string, string> = { ...existing.files };
  let manifest = existing.manifest;

  const manifestPatch = parseManifestArg(args.manifest);
  if (manifestPatch) {
    manifest = normalizeManifest({ ...manifest, ...manifestPatch });
  }
  if (args.files !== undefined) {
    const incoming = parseFilesArg(args.files);
    if (typeof incoming['manifest.json'] === 'string') {
      const parsed = parseManifestArg(incoming['manifest.json']);
      if (parsed) manifest = normalizeManifest(parsed);
      delete incoming['manifest.json'];
    }
    Object.assign(files, incoming);
  }
  if (Array.isArray(args.remove_files)) {
    args.remove_files.forEach((item: unknown) => {
      const key = String(item);
      if (key !== 'manifest.json') delete files[key];
    });
  }

  const next: LivePackage = {
    manifest: normalizeManifest(manifest),
    files: { ...files, 'manifest.json': stringifyManifest(normalizeManifest(manifest)) }
  };
  const validation = validateLivePackage(next);
  if (!validation.ok) {
    return {
      ok: false,
      written: false,
      path: target,
      errors: validation.errors,
      message: '校验未通过，未写入文件；请按 errors 修正后重试'
    };
  }

  await writePackageAt(target, next, ctx);
  if (args.open_in_studio === true) {
    await ctx.openInStudio(target);
  }
  return {
    ok: true,
    written: true,
    path: target,
    manifest: validation.manifest,
    files: Object.keys(next.files).sort(),
    validation: { ok: true, errors: [] }
  };
};

const readPackageTool = async (args: Record<string, any>, ctx: ToolContext) => {
  if (typeof args.path !== 'string' || !args.path.trim()) {
    throw new Error('缺少 path 参数');
  }
  const target = await resolvePackagePath(args.path, ctx);
  const pkg = await readPackageAt(target, ctx);
  const validation = validateLivePackage(pkg);
  const includeAssets = args.include_assets !== false;
  const { textFiles, binaryFiles } = splitFilesForOutput(pkg.files, includeAssets);
  return {
    path: target,
    manifest: pkg.manifest,
    files: textFiles,
    ...(includeAssets ? {} : { binary_files: binaryFiles }),
    validation: { ok: validation.ok, errors: validation.errors }
  };
};

const validatePackageTool = async (args: Record<string, any>, ctx: ToolContext) => {
  if (typeof args.path === 'string' && args.path.trim()) {
    const target = await resolvePackagePath(args.path, ctx);
    const pkg = await readPackageAt(target, ctx);
    const validation = validateLivePackage(pkg);
    return { path: target, ok: validation.ok, errors: validation.errors, manifest: validation.manifest };
  }
  if (args.manifest === undefined && args.files === undefined) {
    throw new Error('需要提供 path，或内联的 manifest / files');
  }
  const files = args.files !== undefined ? parseFilesArg(args.files) : {};
  let manifestInput = parseManifestArg(args.manifest);
  if (!manifestInput && typeof files['manifest.json'] === 'string') {
    try {
      manifestInput = JSON.parse(files['manifest.json']);
    } catch {
      throw new Error('files["manifest.json"] 无法解析为 JSON');
    }
  }
  delete files['manifest.json'];
  const manifest = normalizeManifest(manifestInput || createEmptyManifest());
  const pkg: LivePackage = {
    manifest,
    files: { ...files, 'manifest.json': stringifyManifest(manifest) }
  };
  const validation = validateLivePackage(pkg);
  return { ok: validation.ok, errors: validation.errors, manifest: validation.manifest };
};

const listPackagesTool = async (args: Record<string, any>, ctx: ToolContext) => {
  const active = ctx.getActiveDocument();
  let directory = typeof args.directory === 'string' && args.directory.trim()
    ? expandPath(args.directory, ctx)
    : active?.path
      ? dirOf(expandPath(active.path, ctx))
      : normalizeSlashes(await ctx.getDataDir());
  if (!isAbsolutePath(directory)) {
    directory = `${normalizeSlashes(await ctx.getDataDir())}/${directory}`;
  }
  directory = normalizeSlashes(directory).replace(/\/+$/, '') || '/';
  const recursive = args.recursive === true;
  const packages: Array<{ path: string; name: string; size: number }> = [];
  const maxCount = 200;

  const walk = async (current: string, depth: number): Promise<void> => {
    if (packages.length >= maxCount) return;
    let entries: Array<{ name: string; isDirectory: boolean }>;
    try {
      entries = await ctx.fs.readDir(current);
    } catch {
      return;
    }
    const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of sorted) {
      if (packages.length >= maxCount) return;
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = `${current}/${entry.name}`;
      if (entry.isDirectory) {
        if (recursive && depth < 4) await walk(full, depth + 1);
        continue;
      }
      if (!entry.name.toLowerCase().endsWith('.live')) continue;
      let size = 0;
      try {
        size = (await ctx.fs.stat(full)).size;
      } catch {
        // 忽略单个文件 stat 失败
      }
      packages.push({ path: full, name: entry.name, size });
    }
  };

  await walk(directory, 0);
  return { directory, count: packages.length, packages };
};

const openInStudioTool = async (args: Record<string, any>, ctx: ToolContext) => {
  if (typeof args.path !== 'string' || !args.path.trim()) {
    throw new Error('缺少 path 参数');
  }
  const target = await resolvePackagePath(args.path, ctx);
  const stat = await ctx.fs.stat(target);
  if (!stat.isFile) throw new Error(`文件不存在: ${target}`);
  await ctx.openInStudio(target);
  return { ok: true, path: target, message: '已在 Live Studio 窗口中打开' };
};

const getActiveDocumentTool = async (args: Record<string, any>, ctx: ToolContext) => {
  const doc = ctx.getActiveDocument();
  if (!doc || !doc.content) {
    return { open: false, message: 'Live Studio 当前没有打开的文档' };
  }
  if (!doc.content.startsWith(LIVE_STORAGE_PREFIX)) {
    return {
      open: true,
      name: doc.name,
      path: doc.path,
      valid: false,
      message: '当前文档不是 LIVEPKG1 编码的 .live 包'
    };
  }
  try {
    const pkg = await decodeLivePackageText(doc.content);
    const validation = validateLivePackage(pkg);
    const includeAssets = args.include_assets !== false;
    const { textFiles, binaryFiles } = splitFilesForOutput(pkg.files, includeAssets);
    return {
      open: true,
      name: doc.name,
      path: doc.path,
      manifest: pkg.manifest,
      files: textFiles,
      ...(includeAssets ? {} : { binary_files: binaryFiles }),
      validation: { ok: validation.ok, errors: validation.errors }
    };
  } catch (error) {
    return {
      open: true,
      name: doc.name,
      path: doc.path,
      valid: false,
      message: error instanceof Error ? error.message : String(error)
    };
  }
};

export const createTools = (): McpTool[] => [
  {
    name: 'live_get_guide',
    description:
      '获取 .live 组件包规范与编写指南（manifest 结构、JSX 约束、样式、props、assets、完整示例）。生成或编辑 Live 组件前先调用一次。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    handler: () => LIVE_GUIDE
  },
  {
    name: 'live_list_packages',
    description: '列出目录下的 .live 组件包文件。默认列出当前打开文档所在目录（否则为应用数据目录）。',
    inputSchema: {
      type: 'object',
      properties: {
        directory: { type: 'string', description: '目录路径（支持 ~ 开头）；省略时使用当前文档目录或应用数据目录' },
        recursive: { type: 'boolean', description: '是否递归子目录（最多 4 层），默认 false' }
      },
      additionalProperties: false
    },
    handler: listPackagesTool
  },
  {
    name: 'live_read_package',
    description: '读取并解码 .live 组件包，返回 manifest、包内文件与校验结果。二进制资源以 data URL 返回；include_assets=false 时改为在 binary_files 列出路径与 mime。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '.live 文件路径（支持 ~ 开头）' },
        include_assets: { type: 'boolean', description: '是否返回二进制资源的 data URL，默认 true' }
      },
      required: ['path'],
      additionalProperties: false
    },
    handler: readPackageTool
  },
  {
    name: 'live_create_package',
    description:
      '创建新的 .live 组件包。files 为 { 包内路径: 文本内容或 data URL }；manifest 可省略（自动生成默认清单，入口默认 src/index.jsx 或首个 .jsx/.js 文件）。校验通过才写盘，失败时返回 errors 且不写文件。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '目标 .live 文件路径（可省略 .live 后缀；相对路径基于当前文档目录或应用数据目录；省略时写入应用数据目录 packages/<Name>.live）' },
        files: { type: 'object', additionalProperties: { type: 'string' }, description: '包内文件映射：文本内容或 data URL' },
        manifest: { type: 'object', description: '完整或部分 manifest 对象（与 files 中的 manifest.json 二选一）' },
        name: { type: 'string', description: '组件标识，需匹配 ^[A-Z][A-Za-z0-9]*$（manifest 未给出时使用）' },
        display_name: { type: 'string', description: '展示名（manifest 未给出时使用）' },
        version: { type: 'string', description: '组件版本（manifest 未给出时使用，默认 1.0.0）' },
        description: { type: 'string', description: '组件说明（manifest 未给出时使用）' },
        remotes: { type: 'array', items: { type: 'object' }, description: 'remotes 注册表（manifest 未给出时使用）' },
        open_in_studio: { type: 'boolean', description: '写入后是否在 Live Studio 窗口中打开，默认 false' }
      },
      required: ['files'],
      additionalProperties: false
    },
    handler: createPackageTool
  },
  {
    name: 'live_update_package',
    description:
      '更新已有 .live 组件包：写入/替换 files 中的文件（值为文本或 data URL）、用 remove_files 删除文件、用 manifest 浅合并顶层字段。校验通过才写回，失败时返回 errors 且不修改文件。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '目标 .live 文件路径' },
        files: { type: 'object', additionalProperties: { type: 'string' }, description: '要写入/覆盖的包内文件；若含 manifest.json 则按完整清单替换' },
        remove_files: { type: 'array', items: { type: 'string' }, description: '要删除的包内文件路径列表' },
        manifest: { type: 'object', description: '要合并到现有 manifest 的顶层字段（如 entry/props/components/styles/libs/scope）' },
        open_in_studio: { type: 'boolean', description: '写入后是否在 Live Studio 窗口中打开，默认 false' }
      },
      required: ['path'],
      additionalProperties: false
    },
    handler: updatePackageTool
  },
  {
    name: 'live_validate_package',
    description: '校验 .live 包（给定 path，或内联 manifest + files），返回 ok 与 errors 列表，不写文件。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '要校验的 .live 文件路径' },
        manifest: { type: 'object', description: '内联 manifest' },
        files: { type: 'object', additionalProperties: { type: 'string' }, description: '内联文件映射' }
      },
      additionalProperties: false
    },
    handler: validatePackageTool
  },
  {
    name: 'live_open_in_studio',
    description: '在 Live Studio 窗口中打开指定 .live 文件（会替换窗口当前文档）。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '.live 文件路径' }
      },
      required: ['path'],
      additionalProperties: false
    },
    handler: openInStudioTool
  },
  {
    name: 'live_get_active_document',
    description: '读取 Live Studio 当前打开/编辑中的文档内容（含已同步的未保存修改），返回解码后的 manifest、文件与校验结果。',
    inputSchema: {
      type: 'object',
      properties: {
        include_assets: { type: 'boolean', description: '是否返回二进制资源的 data URL，默认 true' }
      },
      additionalProperties: false
    },
    handler: getActiveDocumentTool
  }
];
