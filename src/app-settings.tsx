import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import enUS from 'antd/locale/en_US';
import { getPreset, preset, PureGlobal } from '@kne/live-package';
import { useGlobalContext } from '@kne/global-context';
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
}

export interface SettingsState {
  defaultMode: Mode;
  locale: Locale;
  themeColor: string;
  remotes: Record<string, RemoteConfig>;
  moduleUrls: Record<string, string>;
  builtinLibs: { lodash: boolean; dayjs: boolean };
  customLibs: LibScriptConfig[];
}

export const THEME_PRESETS = [
  { label: '默认蓝', value: '#1677ff' },
  { label: '紫罗兰', value: '#722ed1' },
  { label: '青碧', value: '#13c2c2' },
  { label: '翠绿', value: '#52c41a' },
  { label: '暖橙', value: '#fa8c16' },
  { label: '绯红', value: '#f5222d' },
];

export const DEFAULT_SETTINGS: SettingsState = {
  defaultMode: 'trusted',
  locale: 'zh-CN',
  themeColor: '#1677ff',
  remotes: {},
  moduleUrls: {},
  builtinLibs: { lodash: true, dayjs: true },
  customLibs: [],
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
  const remotes: Record<string, RemoteConfig> = {};
  if (isRecord(raw.remotes)) {
    Object.entries(raw.remotes).forEach(([key, value]) => {
      if (isRecord(value)) {
        const item: RemoteConfig = {};
        ['url', 'tpl', 'defaultVersion', 'configUrl'].forEach(field => {
          if (typeof value[field] === 'string') item[field as keyof RemoteConfig] = value[field] as string;
        });
        remotes[key] = item;
      }
    });
  }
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
  const customLibs: LibScriptConfig[] = Array.isArray(raw.customLibs)
    ? raw.customLibs.filter((item): item is LibScriptConfig =>
        isRecord(item) && typeof item.name === 'string' && typeof item.url === 'string'
          && Boolean(item.name.trim() && item.url.trim()))
        .map(item => ({
          name: item.name.trim(),
          url: item.url.trim(),
          global: typeof item.global === 'string' ? item.global.trim() : undefined,
        }))
    : [];
  return {
    defaultMode: isMode(raw.defaultMode) ? raw.defaultMode : DEFAULT_SETTINGS.defaultMode,
    locale: isLocale(raw.locale) ? raw.locale : DEFAULT_SETTINGS.locale,
    themeColor: isColor(raw.themeColor) ? raw.themeColor : DEFAULT_SETTINGS.themeColor,
    remotes,
    moduleUrls,
    builtinLibs,
    customLibs,
  };
}

function readStored(): SettingsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? normalizeSettings(JSON.parse(raw)) : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

const DEFAULT_LIBS: Record<string, unknown> = { ...(getPreset().libs || {}) };
const loadedLibScripts = new Map<string, Promise<unknown>>();

function loadLibScript(lib: LibScriptConfig): Promise<unknown> {
  if (!loadedLibScripts.has(lib.url)) {
    loadedLibScripts.set(lib.url, new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = lib.url;
      script.async = true;
      script.onload = () => resolve((window as unknown as Record<string, unknown>)[lib.global || lib.name]);
      script.onerror = () => reject(new Error(`lib 脚本加载失败: ${lib.name}`));
      document.head.appendChild(script);
    }));
  }
  return loadedLibScripts.get(lib.url)!;
}

/** 把设置页的远程组件与 libs 配置写入 @kne/live-package 的全局 preset */
export function applyPreset(settings: SettingsState): Promise<void> {
  const current = getPreset();
  const libs: Record<string, unknown> = {};
  if (settings.builtinLibs.lodash && DEFAULT_LIBS.lodash) libs.lodash = DEFAULT_LIBS.lodash;
  if (settings.builtinLibs.dayjs && DEFAULT_LIBS.dayjs) libs.dayjs = DEFAULT_LIBS.dayjs;

  // 先清空再合并，支持在设置页删除 remote / lib
  Object.keys(current.libs || {}).forEach(key => { delete current.libs[key]; });
  Object.keys(current.remotes || {}).forEach(key => { delete current.remotes[key]; });
  preset({
    libs,
    remotes: settings.remotes,
    loadModule: async (token: string) => {
      const url = settings.moduleUrls[token];
      if (!url) throw new Error(`未找到模块 ${token}，请在设置页配置模块映射`);
      const mod = await import(/* @vite-ignore */ url);
      return mod && Object.prototype.hasOwnProperty.call(mod, 'default') ? mod.default : mod;
    },
  });

  return Promise.all(settings.customLibs.map(async lib => {
    if (libs[lib.name] != null) return;
    try {
      const value = await loadLibScript(lib);
      if (value != null) preset({ libs: { [lib.name]: value } });
    } catch (err) {
      console.error(`[live-studio] load lib failed: ${lib.name}`, err);
    }
  })).then(() => undefined);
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
  const [settings, setSettings] = useState<SettingsState>(() => {
    const stored = readStored();
    return initial ? normalizeSettings({ ...stored, ...initial }) : stored;
  });

  useEffect(() => {
    if (!initial) return;
    setSettings(prev => normalizeSettings({ ...prev, ...initial }));
  }, [initial?.locale, initial?.themeColor, initial?.defaultMode, initial?.remotes, initial?.moduleUrls, initial?.builtinLibs, initial?.customLibs]);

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
  const resetSettings = useCallback(() => setSettings({ ...DEFAULT_SETTINGS }), []);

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
          theme={{ token: { colorPrimary: settings.themeColor } }}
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
