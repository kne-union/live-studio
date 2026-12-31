import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { ConfigProvider, theme as antdTheme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import enUS from 'antd/locale/en_US';
import { getPreset, preset, PureGlobal } from '@kne/live-package';
import { useGlobalContext } from '@kne/global-context';
import { normalizeSites, type StudioSite } from './site-auth';
import './i18n';

export type Locale = 'zh-CN' | 'en-US';
export type Mode = 'trusted' | 'sandbox';

export interface RemoteConfig {
  url?: string;
  tpl?: string;
  defaultVersion?: string;
  configUrl?: string;
}

export interface LibScriptConfig {
  name: string;
  url: string;
  global?: string;
  source?: 'npm' | 'url';
  version?: string;
  file?: string;
}

export interface SettingsState {
  settingsVersion?: number;
  defaultMode: Mode;
  locale: Locale;
  themeColor: string;
  remotes: Record<string, RemoteConfig>;
  moduleUrls: Record<string, string>;
  builtinLibs: { lodash: boolean; dayjs: boolean };
  customLibs: LibScriptConfig[];
  cdnTemplate: string;
  sites: StudioSite[];
}

export const LEAPIN_CDN_TEMPLATE = 'https://cdn.leapin-ai.com/components/{name}/{version}/{file}';
export const DEFAULT_CDN_TEMPLATE = LEAPIN_CDN_TEMPLATE;
export const CDN_PRESETS = [
  { label: 'LeapIn', value: LEAPIN_CDN_TEMPLATE },
  { label: 'jsDelivr', value: 'https://cdn.jsdelivr.net/npm/{name}@{version}/{file}' },
  { label: 'unpkg', value: 'https://unpkg.com/{name}@{version}/{file}' },
  { label: 'esm.sh', value: 'https://esm.sh/{name}@{version}' },
];

/** 常见 npm 包的全局变量名，用于加载 UMD 脚本后定位导出对象 */
const GLOBAL_HINTS: Record<string, string[]> = {
  lodash: ['_', 'lodash'],
  dayjs: ['dayjs'],
  axios: ['axios'],
  react: ['React'],
  'react-dom': ['ReactDOM'],
  moment: ['moment'],
  jquery: ['jQuery', '$'],
  antd: ['antd'],
  echarts: ['echarts'],
  d3: ['d3'],
  marked: ['marked'],
  dompurify: ['DOMPurify'],
};

export function resolveLibUrl(
  lib: Pick<LibScriptConfig, 'name' | 'url' | 'version' | 'file' | 'source'>,
  cdnTemplate = DEFAULT_CDN_TEMPLATE,
): string {
  const direct = (lib.url || '').trim();
  if (lib.source === 'url' || (!lib.source && /^https?:\/\//.test(direct))) return direct;
  const name = lib.name.trim();
  const version = (lib.version || 'latest').trim();
  const shortName = name.split('/').pop() || name;
  const file = (lib.file || `dist/${shortName}.min.js`).trim();
  return cdnTemplate
    .replace('{name}', name)
    .replace('{version}', version)
    .replace('{file}', file);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

/** 规范化 preset 中的 remotes 配置 */
function normalizeRemoteConfigs(input: unknown): Record<string, RemoteConfig> {
  if (!isPlainRecord(input)) return {};
  const result: Record<string, RemoteConfig> = {};
  Object.entries(input).forEach(([key, value]) => {
    if (!isPlainRecord(value)) return;
    const item: RemoteConfig = {};
    (['url', 'tpl', 'defaultVersion', 'configUrl'] as const).forEach(field => {
      if (typeof value[field] === 'string') item[field] = value[field] as string;
    });
    result[key] = item;
  });
  return result;
}

/**
 * KNE 组件注册表默认 preset，与宿主应用 remoteLoaderPreset 保持一致。
 * 在入口同步注册到 @kne/live-package，供 .live 包清单校验与设置页默认项展示。
 */
const KNE_REMOTE_REGISTRY = {
  url: 'https://cdn.leapin-ai.com',
  tpl: '{{url}}/components/@kne-components/{{remote}}/{{version}}/build',
};

const DEFAULT_PRESET_REMOTES: Record<string, RemoteConfig> = {
  default: { ...KNE_REMOTE_REGISTRY, defaultVersion: '0.7.20' },
  'components-core': { ...KNE_REMOTE_REGISTRY, defaultVersion: '0.7.20' },
  'components-iconfont': { ...KNE_REMOTE_REGISTRY, defaultVersion: '0.2.1' },
  'components-thirdparty': { ...KNE_REMOTE_REGISTRY, defaultVersion: 'latest' },
};
preset({ remotes: DEFAULT_PRESET_REMOTES });

/**
 * 启动时捕获运行时通过 preset({ remotes }) 注册进来的默认远程组件。
 * 这些默认项在设置页里展示默认地址、允许修改，但不允许删除。
 */
const presetDefaultRemotes: Record<string, RemoteConfig> = {};
let presetCaptured = false;

/** 仅在首次读取设置 / 应用 preset 前捕获一次，避免把用户自定义项误判为默认 */
function capturePresetRemotes(): void {
  if (presetCaptured) return;
  presetCaptured = true;
  Object.assign(presetDefaultRemotes, normalizeRemoteConfigs(getPreset().remotes));
}

export function getPresetDefaultRemotes(): Record<string, RemoteConfig> {
  capturePresetRemotes();
  return { ...presetDefaultRemotes };
}

export function isPresetRemote(name: string): boolean {
  capturePresetRemotes();
  return Object.prototype.hasOwnProperty.call(presetDefaultRemotes, name);
}

export const THEME_PRESETS = [
  { label: '默认蓝', value: '#1677ff' },
  { label: '紫罗兰', value: '#722ed1' },
  { label: '青碧', value: '#13c2c2' },
  { label: '翠绿', value: '#52c41a' },
  { label: '暖橙', value: '#fa8c16' },
  { label: '绯红', value: '#f5222d' },
];

/** 根据系统当前语言推断默认界面语言：仅支持中文与英文，其余或获取失败时默认英语 */
export function detectSystemLocale(): Locale {
  try {
    if (typeof navigator === 'undefined') return 'en-US';
    const candidates = [
      ...(Array.isArray(navigator.languages) ? navigator.languages : []),
      navigator.language,
    ];
    for (const raw of candidates) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      const lang = raw.trim().toLowerCase().replace('_', '-');
      if (lang === 'zh' || lang.startsWith('zh-')) return 'zh-CN';
      if (lang === 'en' || lang.startsWith('en-')) return 'en-US';
    }
  } catch {
    // 忽略环境读取失败
  }
  return 'en-US';
}

export const DEFAULT_SETTINGS: SettingsState = {
  settingsVersion: 1,
  defaultMode: 'sandbox',
  locale: detectSystemLocale(),
  themeColor: '#1677ff',
  remotes: {},
  moduleUrls: {},
  builtinLibs: { lodash: true, dayjs: true },
  customLibs: [],
  cdnTemplate: DEFAULT_CDN_TEMPLATE,
  sites: [],
};

const STORAGE_KEY = 'live-studio.settings';
const isLocale = (value: unknown): value is Locale => value === 'zh-CN' || value === 'en-US';
const isMode = (value: unknown): value is Mode => value === 'trusted' || value === 'sandbox';
const isColor = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));

function normalizeSettings(raw: unknown): SettingsState {
  if (!isRecord(raw)) return { ...DEFAULT_SETTINGS };
  capturePresetRemotes();
  // preset 默认项始终存在，用户保存的修改覆盖默认地址；不能通过 localStorage 删除默认项
  const storedRemotes = normalizeRemoteConfigs(raw.remotes);
  // 旧版本默认注册表（uc.fatalent.cn）自动迁移到 Leapin CDN
  Object.entries(storedRemotes).forEach(([key, config]) => {
    if (presetDefaultRemotes[key] && config.url === 'https://uc.fatalent.cn') {
      delete storedRemotes[key];
    }
    // 清理已移除的旧默认项（仅当地址仍是默认值，不动用户自定义修改）
    if (key === 'components-app-manager' && (
      config.url === 'https://uc.fatalent.cn'
      || (config.url === 'https://cdn.leapin-ai.com' && config.defaultVersion === '0.1.12')
    )) {
      delete storedRemotes[key];
    }
  });
  const remotes: Record<string, RemoteConfig> = {
    ...presetDefaultRemotes,
    ...storedRemotes,
  };
  const moduleUrls: Record<string, string> = {};
  if (isRecord(raw.moduleUrls)) {
    Object.entries(raw.moduleUrls).forEach(([key, value]) => {
      if (typeof value === 'string' && value.trim()) moduleUrls[key] = value.trim();
    });
  }
  const builtinLibs = isRecord(raw.builtinLibs)
    ? {
        lodash: raw.builtinLibs.lodash !== false,
        dayjs: raw.builtinLibs.dayjs !== false,
      }
    : { ...DEFAULT_SETTINGS.builtinLibs };
  // 旧版本默认使用 jsDelivr，升级后自动迁移到 Leapin；用户显式选过其他 CDN 则保留
  const rawCdn = typeof raw.cdnTemplate === 'string' && raw.cdnTemplate.includes('{name}')
    ? raw.cdnTemplate.trim()
    : DEFAULT_CDN_TEMPLATE;
  const cdnTemplate = rawCdn === 'https://cdn.jsdelivr.net/npm/{name}@{version}/{file}'
    ? DEFAULT_CDN_TEMPLATE
    : rawCdn;
  const customLibs: LibScriptConfig[] = Array.isArray(raw.customLibs)
    ? raw.customLibs.filter((item): item is LibScriptConfig =>
        isRecord(item) && typeof item.name === 'string' && typeof item.url === 'string'
          && Boolean(item.name.trim() && item.url.trim()))
        .map(item => ({
          name: item.name.trim(),
          url: item.url.trim(),
          global: typeof item.global === 'string' ? item.global.trim() : undefined,
          source: item.source === 'npm' || item.source === 'url' ? item.source : undefined,
          version: typeof item.version === 'string' ? item.version.trim() : undefined,
          file: typeof item.file === 'string' ? item.file.trim() : undefined,
        }))
    : [];
  return {
    settingsVersion: 1,
    defaultMode: isMode(raw.defaultMode) ? raw.defaultMode : DEFAULT_SETTINGS.defaultMode,
    locale: isLocale(raw.locale) ? raw.locale : DEFAULT_SETTINGS.locale,
    themeColor: isColor(raw.themeColor) ? raw.themeColor : DEFAULT_SETTINGS.themeColor,
    remotes,
    moduleUrls,
    builtinLibs,
    customLibs,
    cdnTemplate,
    sites: normalizeSites(raw.sites),
  };
}

function readStored(): SettingsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeSettings({});
    const parsed = JSON.parse(raw);
    // 旧版本默认可信模式，升级后首次读取强制切到安全模式；之后用户的选择会带上 settingsVersion 正常持久化
    if (!isRecord(parsed) || parsed.settingsVersion !== 1) {
      return normalizeSettings({ ...(isRecord(parsed) ? parsed : {}), defaultMode: DEFAULT_SETTINGS.defaultMode });
    }
    return normalizeSettings(parsed);
  } catch {
    return normalizeSettings({});
  }
}

const DEFAULT_LIBS: Record<string, unknown> = { ...(getPreset().libs || {}) };
const loadedLibScripts = new Map<string, Promise<unknown>>();

function readGlobalPath(root: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>(
    (obj, key) => (obj && typeof obj === 'object' ? (obj as Record<string, unknown>)[key] : undefined),
    root,
  );
}

function injectScript(url: string, candidates: string[]): Promise<unknown> {
  if (!loadedLibScripts.has(url)) {
    loadedLibScripts.set(url, new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = url;
      script.async = true;
      script.onload = () => {
        const win = window as unknown as Record<string, unknown>;
        const found = candidates.map(key => readGlobalPath(win, key)).find(value => value !== undefined);
        if (found !== undefined) resolve(found);
        else reject(new Error(`脚本已加载但未找到全局变量（${candidates.join(' / ')}），可手动填写 global`));
      };
      script.onerror = () => reject(new Error(`脚本加载失败：${url}`));
      document.head.appendChild(script);
    }).catch(err => {
      loadedLibScripts.delete(url);
      throw err;
    }));
  }
  return loadedLibScripts.get(url)!;
}

/** 按 npm 包名或脚本 URL 加载库，返回可注册到 preset libs 的对象 */
export async function loadLibScript(lib: LibScriptConfig): Promise<unknown> {
  const candidates = Array.from(new Set([
    ...(lib.global ? [lib.global] : []),
    ...(GLOBAL_HINTS[lib.name] || []),
    lib.name,
  ]));
  const esmOnly = !lib.global && /esm\.sh|\.mjs(\?|$)/.test(lib.url);
  if (!esmOnly) {
    try {
      return await injectScript(lib.url, candidates);
    } catch (err) {
      // 未指定 global 且脚本方式失败时，再尝试以 ESM 模块加载
      if (lib.global) throw err;
    }
  }
  const mod = await import(/* @vite-ignore */ lib.url);
  return mod && Object.prototype.hasOwnProperty.call(mod, 'default') ? mod.default : mod;
}

export type LibLoadResults = Record<string, { ok: boolean; error?: string }>;

/** 把设置页的远程组件与 libs 配置写入 @kne/live-package 的全局 preset */
export async function applyPreset(settings: SettingsState): Promise<LibLoadResults> {
  const current = getPreset();
  const libs: Record<string, unknown> = {};
  if (settings.builtinLibs.lodash && DEFAULT_LIBS.lodash) libs.lodash = DEFAULT_LIBS.lodash;
  if (settings.builtinLibs.dayjs && DEFAULT_LIBS.dayjs) libs.dayjs = DEFAULT_LIBS.dayjs;

  capturePresetRemotes();
  // 只清理用户自定义的 remote，保留 preset 注册的默认 remote
  Object.keys(current.libs || {}).forEach(key => { delete current.libs[key]; });
  Object.keys(current.remotes || {}).forEach(key => {
    if (!Object.prototype.hasOwnProperty.call(presetDefaultRemotes, key)) delete current.remotes[key];
  });
  preset({
    libs,
    remotes: { ...presetDefaultRemotes, ...settings.remotes },
    loadModule: async (token: string) => {
      const url = settings.moduleUrls[token];
      if (!url) throw new Error(`未找到模块 ${token}`);
      const mod = await import(/* @vite-ignore */ url);
      return mod && Object.prototype.hasOwnProperty.call(mod, 'default') ? mod.default : mod;
    },
  });

  const results: LibLoadResults = {};
  await Promise.all(settings.customLibs.map(async lib => {
    if (libs[lib.name] != null) {
      results[lib.name] = { ok: true };
      return;
    }
    try {
      const value = await loadLibScript(lib);
      if (value != null) {
        preset({ libs: { [lib.name]: value } });
        results[lib.name] = { ok: true };
      } else {
        results[lib.name] = { ok: false, error: '脚本未返回可用导出' };
      }
    } catch (err) {
      results[lib.name] = { ok: false, error: String(err) };
      console.error(`[live-studio] load lib failed: ${lib.name}`, err);
    }
  }));
  return results;
}

export interface AppSettings {
  settings: SettingsState;
  locale: Locale;
  themeColor: string;
  defaultMode: Mode;
  setLocale: (locale: Locale) => void;
  setThemeColor: (color: string) => void;
  setDefaultMode: (mode: Mode) => void;
  updateSettings: (patch: Partial<SettingsState>) => void;
  resetSettings: () => void;
}

const SettingsContext = createContext<AppSettings | null>(null);

/** 把宿主状态同步进 PureGlobal 的 Global 上下文，驱动 @kne/react-intl 的语言切换 */
function GlobalBridge({
  locale,
  themeColor,
  children,
}: {
  locale: Locale;
  themeColor: string;
  children: ReactNode;
}) {
  const { setGlobalValue } = useGlobalContext();

  useEffect(() => {
    setGlobalValue('locale', locale);
    try {
      document.documentElement.lang = locale;
    } catch {
      // 忽略文档不可用
    }
  }, [locale, setGlobalValue]);

  useEffect(() => {
    setGlobalValue('themeColor', themeColor);
  }, [themeColor, setGlobalValue]);

  return <>{children}</>;
}

/**
 * 应用最外层 PureGlobal：同时承担 @kne/global-context 的全局状态
 * （locale / themeColor 供 @kne/react-intl 与各业务包读取）与 antd 主题配置。
 * initial 用于沙箱 iframe（opaque origin 无法访问 localStorage），由宿主同步。
 */
export function AppSettingsProvider({
  children,
  initial,
}: {
  children: ReactNode;
  initial?: Partial<SettingsState>;
}) {
  const controlled = Boolean(initial);
  const [systemDark, setSystemDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches,
  );

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return;
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  const [settings, setSettings] = useState<SettingsState>(() => {
    const stored = readStored();
    return initial ? normalizeSettings({ ...stored, ...initial }) : stored;
  });

  useEffect(() => {
    if (!initial) return;
    setSettings(prev => normalizeSettings({ ...prev, ...initial }));
  }, [initial?.locale, initial?.themeColor, initial?.defaultMode, initial?.remotes, initial?.moduleUrls, initial?.builtinLibs, initial?.customLibs, initial?.sites]);

  useEffect(() => {
    void applyPreset(settings);
  }, [settings.remotes, settings.moduleUrls, settings.builtinLibs, settings.customLibs]);

  const updateSettings = useCallback((patch: Partial<SettingsState>) => {
    setSettings(prev => normalizeSettings({ ...prev, ...patch }));
  }, []);

  const setLocale = useCallback((locale: Locale) => updateSettings({ locale }), [updateSettings]);
  const setThemeColor = useCallback((themeColor: string) => {
    if (isColor(themeColor)) updateSettings({ themeColor });
  }, [updateSettings]);
  const setDefaultMode = useCallback((defaultMode: Mode) => updateSettings({ defaultMode }), [updateSettings]);
  const resetSettings = useCallback(() => setSettings(normalizeSettings({ ...DEFAULT_SETTINGS })), []);

  useEffect(() => {
    if (controlled) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // 忽略存储不可用
    }
  }, [controlled, settings]);

  const value = useMemo<AppSettings>(
    () => ({
      settings,
      locale: settings.locale,
      themeColor: settings.themeColor,
      defaultMode: settings.defaultMode,
      setLocale,
      setThemeColor,
      setDefaultMode,
      updateSettings,
      resetSettings,
    }),
    [settings, setLocale, setThemeColor, setDefaultMode, updateSettings, resetSettings],
  );

  return (
    <PureGlobal
      preset={{ apis: { localeMessage: { strategy: 'off' } } }}
      initValue={{ locale: settings.locale, themeColor: settings.themeColor }}
      themeToken={{ colorPrimary: settings.themeColor }}
    >
      <GlobalBridge locale={settings.locale} themeColor={settings.themeColor}>
        <ConfigProvider
          locale={settings.locale === 'zh-CN' ? zhCN : enUS}
          theme={{
            algorithm: systemDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
            token: { colorPrimary: settings.themeColor, borderRadius: 8 },
            cssVar: {},
          }}
        >
          <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
        </ConfigProvider>
      </GlobalBridge>
    </PureGlobal>
  );
}

export function useAppSettings(): AppSettings {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useAppSettings must be used inside AppSettingsProvider');
  return ctx;
}
