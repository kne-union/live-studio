// .live 包清单规范化、路径规则与编解码（对应 @kne/live-package/src/defaults|parse|path.js）
import { LIVE_SPEC_VERSION, LIVE_STORAGE_PREFIX } from './constants.ts';
import { decodeLiveStorage, encodeLiveStorage, isZipBytes, unpackLiveZip } from './zip.ts';

export interface ComponentDefinition {
  entry: string;
  scope: Record<string, string>;
  libs: Array<Record<string, unknown>>;
  dependencies: Record<string, string>;
  components: Record<string, ComponentDefinition>;
  styles: string[];
  styleDependencies: string[];
  props: {
    schema: Record<string, unknown>;
    defaults: Record<string, unknown>;
  };
}

export interface LiveManifest extends ComponentDefinition {
  specVersion: string;
  name: string;
  displayName: string;
  version: string;
  description: string;
  remotes: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface LivePackage {
  manifest: LiveManifest;
  files: Record<string, string>;
}

/** RFC 1.0.0 §3.3：相对包根、/ 分隔、无绝对路径、无空段/./.. 段、无反斜杠 */
export const normalizePackagePath = (value: unknown): string | null => {
  if (typeof value !== 'string' || !value || value.startsWith('/') || value.includes('\\')) {
    return null;
  }
  return value.split('/').some(segment => segment === '' || segment === '.' || segment === '..') ? null : value;
};

export const createEmptyComponentDefinition = (entry = 'src/index.jsx'): ComponentDefinition => ({
  entry,
  scope: {},
  libs: [],
  dependencies: {},
  components: {},
  styles: [],
  styleDependencies: [],
  props: {
    schema: { type: 'object', properties: {} },
    defaults: {}
  }
});

export const normalizeComponentDefinition = (value: unknown): ComponentDefinition => {
  const source = value && typeof value === 'object' ? (value as Record<string, any>) : {};
  return {
    entry: String(source.entry || ''),
    scope: source.scope && typeof source.scope === 'object' ? source.scope : {},
    libs: Array.isArray(source.libs) ? source.libs : [],
    dependencies: source.dependencies && typeof source.dependencies === 'object' ? source.dependencies : {},
    components: source.components && typeof source.components === 'object' ? source.components : {},
    styles: Array.isArray(source.styles) ? source.styles : [],
    styleDependencies: Array.isArray(source.styleDependencies) ? source.styleDependencies : [],
    props: {
      schema: source.props?.schema && typeof source.props.schema === 'object' ? source.props.schema : { type: 'object', properties: {} },
      defaults: source.props?.defaults && typeof source.props.defaults === 'object' ? source.props.defaults : {}
    }
  };
};

export const normalizeManifest = (value: unknown): LiveManifest => {
  const source = value && typeof value === 'object' ? (value as Record<string, any>) : {};
  return Object.assign(
    {
      specVersion: source.specVersion || '',
      name: source.name || '',
      displayName: source.displayName || '',
      version: source.version || '',
      description: source.description || '',
      remotes: Array.isArray(source.remotes) ? source.remotes : []
    },
    normalizeComponentDefinition(source)
  ) as LiveManifest;
};

export const stringifyManifest = (manifest: unknown): string => `${JSON.stringify(manifest, null, 2)}\n`;

export const createEmptyManifest = (): LiveManifest =>
  Object.assign(
    {
      specVersion: LIVE_SPEC_VERSION,
      name: 'LiveComponent',
      displayName: 'Live Component',
      version: '1.0.0',
      description: '',
      remotes: []
    },
    createEmptyComponentDefinition()
  ) as LiveManifest;

/** 把清单同步回 files['manifest.json']，返回新对象 */
export const syncManifestFile = (pkg: LivePackage): LivePackage => {
  const manifest = normalizeManifest(pkg.manifest);
  return {
    manifest,
    files: Object.assign({}, pkg.files, { 'manifest.json': stringifyManifest(manifest) })
  };
};

export const packageFromFiles = (files: Record<string, string>): LivePackage => {
  const manifestText = files['manifest.json'];
  if (!manifestText) {
    throw new Error('包内缺少 manifest.json');
  }
  let manifest: unknown;
  try {
    manifest = JSON.parse(manifestText);
  } catch {
    throw new Error('manifest.json 无法解析');
  }
  return {
    manifest: normalizeManifest(manifest),
    files: Object.assign({}, files)
  };
};

export const decodeLivePackageText = async (text: string): Promise<LivePackage> => {
  const raw = String(text || '').trim();
  if (!raw.startsWith(LIVE_STORAGE_PREFIX)) {
    throw new Error('不是有效的 LIVEPKG1 存储内容');
  }
  return packageFromFiles(await decodeLiveStorage(raw));
};

export const decodeLivePackageBytes = async (bytes: Uint8Array): Promise<LivePackage> => {
  if (!isZipBytes(bytes)) {
    throw new Error('不是有效的 .live ZIP 包');
  }
  return packageFromFiles(await unpackLiveZip(bytes));
};

export const encodeLivePackage = (pkg: LivePackage): string => {
  const synced = syncManifestFile(pkg);
  return encodeLiveStorage(synced.files);
};
