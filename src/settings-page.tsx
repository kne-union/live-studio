import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Alert, Button, Form, Input, Modal, Segmented, Select, Switch, Tag, Typography } from 'antd';
import {
  ApiOutlined,
  AppstoreOutlined,
  BgColorsOutlined,
  CheckCircleFilled,
  CloudServerOutlined,
  CloseCircleFilled,
  DeleteOutlined,
  EditOutlined,
  GlobalOutlined,
  FunctionOutlined,
  ImportOutlined,
  PlusOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { preset } from '@kne/live-package';
import {
  applyPreset,
  CDN_PRESETS,
  DEFAULT_CDN_TEMPLATE,
  THEME_PRESETS,
  getPresetDefaultRemotes,
  isPresetRemote,
  loadLibScript,
  resolveLibUrl,
  useAppSettings,
  type LibLoadResults,
  type LibScriptConfig,
  type Mode,
  type RemoteConfig,
} from './app-settings';
import { normalizeHost, testSiteConnection, type SiteCapabilities, type SiteTestResult, type StudioSite } from './site-auth';
import type { Rule } from 'antd/es/form';
import type { TextAreaRef } from 'antd/es/input/TextArea';
import './settings-page.css';

const { Text, Paragraph } = Typography;

const TEXT = {
  'zh-CN': {
    title: '设置',
    save: '保存设置',
    reset: '恢复默认',
    saved: '设置已保存',
    savedHint: '远程组件与工具库配置已立即生效',
    resetDone: '已恢复默认设置',
    general: '常规',
    remotes: '远程组件',
    libs: '工具库',
    defaultMode: '默认运行模式',
    defaultModeHint: '启动时进入的环境；顶栏仍可临时切换',
    trusted: '可信模式',
    sandbox: '安全模式',
    language: '界面语言',
    themeColor: '主题色',
    remoteEmpty: '尚未配置远程组件',
    remoteEmptyHint: '添加后可供 .live 包清单校验',
    addRemote: '添加远程组件',
    editRemote: '编辑远程组件',
    remotePreset: '默认',
    remotePresetHint: 'preset 注册的默认远程组件，可修改地址但不能删除',
    remoteRestore: '恢复默认地址',
    remoteDefaultUrl: '默认地址',
    remoteName: '名称',
    remoteNameHint: 'remote 名，唯一标识；默认远程组件不能改名',
    remoteUrl: '入口地址（url）',
    remoteTpl: '模板地址（tpl）',
    remoteVersion: '默认版本（defaultVersion）',
    remoteConfigUrl: '配置文件地址（configUrl）',
    cdnTemplate: 'npm CDN 模板',
    cdnTemplateHint: '默认 LeapIn CDN；支持 {name} / {version} / {file} 占位符，添加 npm 包时按此模板解析脚本地址（公共 npm 包可切换 jsDelivr / unpkg）',
    builtinLibs: '内置工具库',
    customLibs: '自定义脚本库',
    customLibsHint: '添加后自动加载并注册到 preset.libs，.live 内部可直接调用',
    libEmpty: '尚未添加自定义脚本库',
    addLib: '添加脚本库',
    editLib: '编辑脚本库',
    libSource: '来源',
    libSourceNpm: 'npm 包',
    libSourceUrl: '脚本 URL',
    libName: '注册名称',
    libNameHint: '注册到 preset.libs 的键名，如 lodash',
    libPackage: 'npm 包名',
    libPackageHint: '如 lodash、dayjs、axios；支持 @scope/pkg',
    libVersion: '版本',
    libFile: '脚本路径',
    libFileHint: '留空自动推断 dist/<包名>.min.js',
    libUrl: '脚本地址',
    libGlobal: '全局变量名',
    libGlobalHint: '可选；留空自动探测常见全局变量，或回退 ESM 导入',
    resolvedUrl: '解析地址',
    submitAndLoad: '加载并保存',
    loadOk: '已加载并注册',
    loadFailed: '加载失败',
    reload: '重新加载',
    confirmDelete: '确认删除',
    deleteRemoteConfirm: '删除该远程组件配置？',
    deleteLibConfirm: '删除该脚本库配置？',
    nameRequired: '请输入名称',
    nameDuplicate: '该名称已存在',
    urlRequired: '请输入脚本地址',
    packageRequired: '请输入 npm 包名',
    pasteRemoteJson: '从剪贴板粘贴 JSON',
    pasteRemoteJsonHint: '粘贴 remotes JSON，自动识别并填充表单（支持多项批量导入）',
    readClipboard: '读取剪贴板',
    clipboardEmpty: '剪贴板为空，请直接粘贴 JSON',
    clipboardDenied: '无法直接读取剪贴板，请按 ⌘V 粘贴到下方输入框',
    jsonInvalid: 'JSON 解析失败或缺少远程组件配置',
    jsonDetected: '识别到远程组件',
    jsonImport: '批量导入',
    jsonImported: '已从 JSON 导入远程组件',
    sites: '站点',
    sitesEmpty: '尚未配置站点',
    sitesEmptyHint: '添加站点后可在编辑页读取文件、使用 AI（若站点支持）',
    addSite: '添加站点',
    editSite: '编辑站点',
    siteName: '站点名称',
    siteHost: '站点地址（URL）',
    siteAppId: 'appId（可选，站点需要签名认证时填写）',
    siteSecretKey: 'secretKey（可选，站点需要签名认证时填写）',
    siteCredentialHint: '凭据保存在本机设置中，仅用于为 live-studio 生成签名头',
    siteTest: '测试',
    siteTesting: '测试中…',
    siteTestOk: '站点已连通，支持以下功能：',
    siteTestUnauthorized: '鉴权失败：请检查 appId / secretKey（{msg}）',
    siteTestForbidden: '站点已关闭或无权访问（{msg}）',
    siteTestFail: '测试失败（{msg}）',
    siteCapAi: 'AI 生成',
    siteCapFileTree: '文件树',
    siteCapFileWrite: '文件写入',
    siteCapContentShare: '内容分享',
    siteCapHistory: '历史记录',
    hostRequired: '请输入站点地址',
    hostInvalid: '请输入有效的 http(s) 地址',
    siteDuplicate: '该站点地址已存在',
    deleteSiteConfirm: '删除该站点配置？',
  },
  'en-US': {
    title: 'Settings',
    save: 'Save settings',
    reset: 'Reset to defaults',
    saved: 'Settings saved',
    savedHint: 'Remote components and libraries are applied immediately',
    resetDone: 'Restored default settings',
    general: 'General',
    remotes: 'Remote components',
    libs: 'Libraries',
    defaultMode: 'Default runtime mode',
    defaultModeHint: 'Environment used on launch; the toolbar can still switch temporarily',
    trusted: 'Trusted',
    sandbox: 'Safe mode',
    language: 'Language',
    themeColor: 'Theme color',
    remoteEmpty: 'No remote components configured',
    remoteEmptyHint: 'Added remotes are used for .live manifest validation',
    addRemote: 'Add remote',
    editRemote: 'Edit remote',
    remotePreset: 'Default',
    remotePresetHint: 'Registered by preset; address can be edited but the entry cannot be deleted',
    remoteRestore: 'Restore default URL',
    remoteDefaultUrl: 'Default URL',
    remoteName: 'Name',
    remoteNameHint: 'Unique remote identifier; default remotes cannot be renamed',
    remoteUrl: 'Entry URL (url)',
    remoteTpl: 'Template URL (tpl)',
    remoteVersion: 'Default version (defaultVersion)',
    remoteConfigUrl: 'Config URL (configUrl)',
    cdnTemplate: 'npm CDN template',
    cdnTemplateHint: 'LeapIn CDN by default; supports {name} / {version} / {file} (switch to jsDelivr / unpkg for public npm packages)',
    builtinLibs: 'Built-in libraries',
    customLibs: 'Custom script libraries',
    customLibsHint: 'Loaded and registered into preset.libs so .live code can call them directly',
    libEmpty: 'No custom libraries added',
    addLib: 'Add library',
    editLib: 'Edit library',
    libSource: 'Source',
    libSourceNpm: 'npm package',
    libSourceUrl: 'Script URL',
    libName: 'Registered name',
    libNameHint: 'Key in preset.libs, e.g. lodash',
    libPackage: 'npm package',
    libPackageHint: 'e.g. lodash, dayjs, axios; @scope/pkg supported',
    libVersion: 'Version',
    libFile: 'Script path',
    libFileHint: 'Defaults to dist/<package>.min.js',
    libUrl: 'Script URL',
    libGlobal: 'Global variable',
    libGlobalHint: 'Optional; auto-detected for common packages, or falls back to ESM import',
    resolvedUrl: 'Resolved URL',
    submitAndLoad: 'Load & save',
    loadOk: 'Loaded and registered',
    loadFailed: 'Load failed',
    reload: 'Reload',
    confirmDelete: 'Confirm delete',
    deleteRemoteConfirm: 'Delete this remote component configuration?',
    deleteLibConfirm: 'Delete this library configuration?',
    nameRequired: 'Name is required',
    nameDuplicate: 'Name already exists',
    urlRequired: 'Script URL is required',
    packageRequired: 'npm package is required',
    pasteRemoteJson: 'Paste remotes JSON',
    pasteRemoteJsonHint: 'Paste remotes JSON to auto-fill the form (multiple entries supported)',
    readClipboard: 'Read clipboard',
    clipboardEmpty: 'Clipboard is empty; paste JSON below',
    clipboardDenied: 'Clipboard access unavailable; press ⌘V into the box below',
    jsonInvalid: 'Invalid JSON or no remote config found',
    jsonDetected: 'Detected remotes',
    jsonImport: 'Import all',
    jsonImported: 'Remotes imported from JSON',
    sites: 'Sites',
    sitesEmpty: 'No sites configured',
    sitesEmptyHint: 'Add a site to browse files and use AI (if supported by the site)',
    addSite: 'Add site',
    editSite: 'Edit site',
    siteName: 'Site name',
    siteHost: 'Site URL',
    siteAppId: 'appId (optional, required when the site uses signature auth)',
    siteSecretKey: 'secretKey (optional, required when the site uses signature auth)',
    siteCredentialHint: 'Credentials are stored in local settings and only used by live-studio to sign requests',
    siteTest: 'Test',
    siteTesting: 'Testing…',
    siteTestOk: 'Site reachable with the following capabilities:',
    siteTestUnauthorized: 'Authentication failed: check appId / secretKey ({msg})',
    siteTestForbidden: 'Site closed or access denied ({msg})',
    siteTestFail: 'Test failed ({msg})',
    siteCapAi: 'AI generation',
    siteCapFileTree: 'File tree',
    siteCapFileWrite: 'File write',
    siteCapContentShare: 'Content share',
    siteCapHistory: 'History',
    hostRequired: 'Site URL is required',
    hostInvalid: 'Enter a valid http(s) URL',
    siteDuplicate: 'Site URL already exists',
    deleteSiteConfirm: 'Delete this site configuration?',
  },
} as const;

export interface SettingsPageHandle {
  save: () => void;
  reset: () => void;
}

type SettingsTab = 'general' | 'remotes' | 'libs' | 'sites';
type SiteForm = { name: string; host: string; appId?: string; secretKey?: string };
type RemoteForm = { name: string; url?: string; tpl?: string; defaultVersion?: string; configUrl?: string };
type LibForm = {
  source: 'npm' | 'url';
  name: string;
  packageName?: string;
  version?: string;
  file?: string;
  url?: string;
  global?: string;
};

function toRemoteForm(name: string, config: RemoteConfig): RemoteForm {
  return { name, ...config };
}

function isSameRemoteConfig(a: RemoteConfig, b: RemoteConfig): boolean {
  return (['url', 'tpl', 'defaultVersion', 'configUrl'] as const)
    .every(key => (a[key] || '') === (b[key] || ''));
}

function remoteAddress(config: RemoteConfig): string {
  if (config.url && config.tpl) {
    const address = config.tpl.replace('{{url}}', config.url);
    return config.defaultVersion ? `${address}（${config.defaultVersion}）` : address;
  }
  return config.url || config.tpl || config.configUrl || config.defaultVersion || '—';
}

const REMOTE_FIELDS = ['url', 'tpl', 'defaultVersion', 'configUrl'] as const;
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));

/** 解析剪贴板复制的 remotes JSON：支持单个配置、remotes 映射、数组或含 remotes 字段的对象 */
function parseRemoteJson(text: string): Record<string, RemoteConfig> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('empty');
  let raw: unknown;
  try {
    raw = JSON.parse(trimmed);
  } catch {
    const objStart = trimmed.indexOf('{');
    const objEnd = trimmed.lastIndexOf('}');
    const arrStart = trimmed.indexOf('[');
    const arrEnd = trimmed.lastIndexOf(']');
    if (arrStart >= 0 && arrEnd > arrStart && (objStart < 0 || arrStart < objStart)) {
      raw = JSON.parse(trimmed.slice(arrStart, arrEnd + 1));
    } else if (objStart >= 0 && objEnd > objStart) {
      raw = JSON.parse(trimmed.slice(objStart, objEnd + 1));
    } else {
      throw new Error('invalid');
    }
  }
  const pickConfig = (value: unknown): RemoteConfig | null => {
    if (!isPlainObject(value)) return null;
    const cfg: RemoteConfig = {};
    REMOTE_FIELDS.forEach(key => {
      const item = value[key];
      if (typeof item === 'string' && item.trim()) cfg[key] = item.trim();
    });
    return Object.keys(cfg).length ? cfg : null;
  };
  const result: Record<string, RemoteConfig> = {};
  const add = (name: string, value: unknown) => {
    const cfg = pickConfig(value);
    const key = name.trim();
    if (cfg && key) result[key] = cfg;
  };
  if (Array.isArray(raw)) {
    raw.forEach(item => {
      if (isPlainObject(item)) add(String(item.name || item.remote || ''), item);
    });
  } else if (isPlainObject(raw)) {
    if (isPlainObject(raw.remotes)) {
      Object.entries(raw.remotes).forEach(([key, value]) => add(key, value));
    } else if (REMOTE_FIELDS.some(key => typeof raw[key] === 'string')) {
      add(String(raw.name || raw.remote || ''), raw);
    } else {
      Object.entries(raw).forEach(([key, value]) => {
        if (isPlainObject(value)) add(key, value);
      });
    }
  }
  if (!Object.keys(result).length) throw new Error('no remotes');
  return result;
}

function toLibForm(lib: LibScriptConfig): LibForm {
  return {
    source: lib.source === 'url' ? 'url' : 'npm',
    name: lib.name,
    packageName: lib.source === 'url' ? undefined : lib.name,
    url: lib.url,
    version: lib.version,
    file: lib.file,
    global: lib.global,
  };
}

function libFromForm(form: LibForm, cdnTemplate: string): LibScriptConfig {
  const name = form.name.trim();
  const packageName = (form.packageName || name).trim();
  const url = form.source === 'url'
    ? (form.url || '').trim()
    : resolveLibUrl({ name: packageName, url: '', version: form.version, file: form.file, source: 'npm' }, cdnTemplate);
  return {
    name,
    url,
    source: form.source,
    version: form.source === 'npm' ? (form.version || 'latest').trim() : undefined,
    file: form.source === 'npm' ? form.file?.trim() : undefined,
    global: form.global?.trim() || undefined,
  };
}

const CAPABILITY_ITEMS = [
  ['ai', 'siteCapAi'],
  ['fileTree', 'siteCapFileTree'],
  ['fileWrite', 'siteCapFileWrite'],
  ['contentShare', 'siteCapContentShare'],
  ['history', 'siteCapHistory'],
] as const;

function CapabilityTags({ capabilities, labels }: { capabilities?: SiteCapabilities; labels: Record<string, string> }) {
  if (!capabilities) return null;
  const tags = CAPABILITY_ITEMS.filter(([key]) => capabilities[key] === true).map(([key, labelKey]) => (
    <Tag key={key} color="green">{labels[labelKey]}</Tag>
  ));
  return tags.length ? <div className="setting-cap-tags">{tags}</div> : null;
}

const SettingsPage = forwardRef<SettingsPageHandle>(function SettingsPage(_props, ref) {
  const { settings, locale, setLocale, setThemeColor, setDefaultMode, updateSettings, resetSettings } = useAppSettings();
  const t = TEXT[locale];

  const [tab, setTab] = useState<SettingsTab>('general');
  const [notice, setNotice] = useState('');
  const [libStatus, setLibStatus] = useState<LibLoadResults>({});
  const [remoteModal, setRemoteModal] = useState<{ open: boolean; original?: string; form?: RemoteForm }>({ open: false });
  const [remoteJsonText, setRemoteJsonText] = useState('');
  const [remoteJsonError, setRemoteJsonError] = useState('');
  const [remoteJsonParsed, setRemoteJsonParsed] = useState<Record<string, RemoteConfig>>({});
  const remoteJsonRef = useRef<TextAreaRef | null>(null);
  const [libModal, setLibModal] = useState<{ open: boolean; original?: string; form?: LibForm }>({ open: false });
  const [libSubmitting, setLibSubmitting] = useState(false);
  const [libError, setLibError] = useState('');
  const [remoteForm] = Form.useForm<RemoteForm>();
  const [libForm] = Form.useForm<LibForm>();
  const [siteModal, setSiteModal] = useState<{ open: boolean; original?: string }>({ open: false });
  const [siteForm] = Form.useForm<SiteForm>();
  const [siteTesting, setSiteTesting] = useState(false);
  const [siteTestResult, setSiteTestResult] = useState<SiteTestResult | null>(null);

  useEffect(() => {
    void applyPreset(settings).then(setLibStatus);
  }, [settings.remotes, settings.builtinLibs, settings.customLibs]);

  const save = () => setNotice(t.saved);
  const reset = () => {
    resetSettings();
    setNotice(t.resetDone);
  };
  useImperativeHandle(ref, () => ({ save, reset }));

  const remoteEntries = Object.entries(settings.remotes);
  const presetRemotes = getPresetDefaultRemotes();
  const libEntries = settings.customLibs;
  const libSource = Form.useWatch('source', libForm);
  const libPackageName = Form.useWatch('packageName', libForm);
  const libVersion = Form.useWatch('version', libForm);
  const libFile = Form.useWatch('file', libForm);
  const libUrl = Form.useWatch('url', libForm);
  const resolvedPreview = libModal.open
    ? (libSource === 'url'
        ? (libUrl || '')
        : resolveLibUrl(
            { name: (libPackageName || 'package').trim(), url: '', version: libVersion, file: libFile, source: 'npm' },
            settings.cdnTemplate,
          ))
    : '';

  const openRemoteModal = (name?: string) => {
    const form = name ? toRemoteForm(name, settings.remotes[name]) : { name: '' };
    setRemoteModal({ open: true, original: name, form });
    remoteForm.setFieldsValue(form);
    setRemoteJsonText('');
    setRemoteJsonError('');
    setRemoteJsonParsed({});
  };

  const applyRemoteJsonText = (text: string) => {
    setRemoteJsonText(text);
    setRemoteJsonError('');
    if (!text.trim()) {
      setRemoteJsonParsed({});
      return;
    }
    try {
      const parsed = parseRemoteJson(text);
      setRemoteJsonParsed(parsed);
      const entries = Object.entries(parsed);
      if (entries.length === 1) {
        const [name, config] = entries[0];
        remoteForm.setFieldsValue({ name, ...config });
      }
    } catch {
      setRemoteJsonParsed({});
      setRemoteJsonError(t.jsonInvalid);
    }
  };

  const readClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) throw new Error('unsupported');
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setRemoteJsonError(t.clipboardEmpty);
        setRemoteJsonParsed({});
        remoteJsonRef.current?.focus();
        return;
      }
      applyRemoteJsonText(text);
    } catch {
      setRemoteJsonError(t.clipboardDenied);
      remoteJsonRef.current?.focus();
    }
  };

  const importRemoteJson = () => {
    const entries = Object.entries(remoteJsonParsed);
    if (!entries.length) return;
    const next = { ...settings.remotes };
    entries.forEach(([name, config]) => {
      // 默认预设项不可覆盖，已在列表中自带
      if (isPresetRemote(name)) return;
      next[name] = config;
    });
    updateSettings({ remotes: next });
    setRemoteModal({ open: false });
    setNotice(t.jsonImported);
  };

  const submitRemote = async () => {
    const values = await remoteForm.validateFields();
    const name = remoteModal.original && isPresetRemote(remoteModal.original)
      ? remoteModal.original
      : values.name.trim();
    const config: RemoteConfig = {};
    const defaultConfig = name ? presetRemotes[name] : undefined;
    (['url', 'tpl', 'defaultVersion', 'configUrl'] as const).forEach(key => {
      const value = values[key]?.trim();
      // 默认项地址不能清空，留空时回退到 preset 注册的地址
      if (value) config[key] = value;
      else if (defaultConfig?.[key]) config[key] = defaultConfig[key];
    });
    const next = { ...settings.remotes };
    if (remoteModal.original && remoteModal.original !== name) delete next[remoteModal.original];
    next[name] = config;
    updateSettings({ remotes: next });
    setRemoteModal({ open: false });
    setNotice(t.saved);
  };

  const deleteRemote = (name: string) => {
    if (isPresetRemote(name)) return;
    if (!window.confirm(t.deleteRemoteConfirm)) return;
    const next = { ...settings.remotes };
    delete next[name];
    updateSettings({ remotes: next });
    setNotice('');
  };

  const restoreRemote = (name: string) => {
    const defaults = getPresetDefaultRemotes();
    if (!defaults[name]) return;
    updateSettings({ remotes: { ...settings.remotes, [name]: { ...defaults[name] } } });
    setNotice(t.saved);
  };

  const openLibModal = (original?: string) => {
    const form: LibForm = original
      ? toLibForm(settings.customLibs.find(item => item.name === original)!)
      : { source: 'npm', name: '', packageName: '', version: '', file: '', global: '' };
    setLibModal({ open: true, original, form });
    setLibError('');
    libForm.setFieldsValue(form);
  };

  const submitLib = async () => {
    const values = await libForm.validateFields();
    const lib = libFromForm(values, settings.cdnTemplate);
    setLibSubmitting(true);
    setLibError('');
    try {
      const loaded = await loadLibScript(lib);
      if (loaded == null) throw new Error('脚本未返回可用导出');
      preset({ libs: { [lib.name]: loaded } });
      const next = settings.customLibs.filter(item => item.name !== libModal.original && item.name !== lib.name);
      next.push(lib);
      updateSettings({ customLibs: next });
      setLibStatus(prev => ({ ...prev, [lib.name]: { ok: true } }));
      setLibModal({ open: false });
      setNotice(t.saved);
    } catch (err) {
      setLibError(`${t.loadFailed}：${String(err)}`);
    } finally {
      setLibSubmitting(false);
    }
  };

  const deleteLib = (name: string) => {
    if (!window.confirm(t.deleteLibConfirm)) return;
    updateSettings({ customLibs: settings.customLibs.filter(item => item.name !== name) });
    setLibStatus(prev => {
      const next = { ...prev };
      delete next[name];
      return next;
    });
    setNotice('');
  };

  const reloadLib = async (lib: LibScriptConfig) => {
    try {
      const loaded = await loadLibScript(lib);
      if (loaded == null) throw new Error('脚本未返回可用导出');
      setLibStatus(prev => ({ ...prev, [lib.name]: { ok: true } }));
      setNotice('');
    } catch (err) {
      setLibStatus(prev => ({ ...prev, [lib.name]: { ok: false, error: String(err) } }));
    }
  };

  const uniqueNameRule = (kind: 'remote' | 'lib', original?: string): Rule => ({
    validator: async (_rule, value) => {
      const name = String(value || '').trim();
      if (!name) throw new Error(t.nameRequired);
      if (kind === 'remote' && original && isPresetRemote(original) && name !== original) {
        throw new Error(t.remotePresetHint);
      }
      const exists = kind === 'remote'
        ? Object.prototype.hasOwnProperty.call(settings.remotes, name) && name !== original
        : settings.customLibs.some(item => item.name === name) && name !== original;
      if (exists) throw new Error(t.nameDuplicate);
    },
  });

  const openSiteModal = (original?: StudioSite) => {
    setSiteTestResult(null);
    setSiteModal({ open: true, original: original?.id });
    siteForm.setFieldsValue({
      name: original?.name || '',
      host: original?.host || '',
      appId: original?.appId || '',
      secretKey: original?.secretKey || '',
    });
  };

  const readSiteForm = async (): Promise<StudioSite> => {
    const values = await siteForm.validateFields();
    return {
      id: siteModal.original || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `site-${Date.now()}`),
      name: values.name.trim(),
      host: normalizeHost(values.host),
      appId: values.appId?.trim() || undefined,
      secretKey: values.secretKey || undefined,
    };
  };

  const handleTestSite = async () => {
    setSiteTesting(true);
    setSiteTestResult(null);
    try {
      const site = await readSiteForm();
      setSiteTestResult(await testSiteConnection(site));
    } catch (err) {
      setSiteTestResult({ ok: false, reason: 'error', message: String(err) });
    } finally {
      setSiteTesting(false);
    }
  };

  const submitSite = async () => {
    const site = await readSiteForm();
    if (settings.sites.some(item => item.host === site.host && item.id !== siteModal.original)) {
      setSiteTestResult({ ok: false, reason: 'error', message: t.siteDuplicate });
      return;
    }
    const original = settings.sites.find(item => item.id === siteModal.original);
    const capabilities = siteTestResult?.ok ? siteTestResult.capabilities : original?.capabilities;
    const next: StudioSite = capabilities ? { ...site, capabilities } : site;
    const sites = siteModal.original
      ? settings.sites.map(item => (item.id === siteModal.original ? next : item))
      : [...settings.sites, next];
    updateSettings({ sites });
    setSiteModal({ open: false });
    setNotice(t.saved);
  };

  const deleteSite = (id: string) => {
    if (!window.confirm(t.deleteSiteConfirm)) return;
    updateSettings({ sites: settings.sites.filter(item => item.id !== id) });
    setNotice('');
  };

  const renderSiteTestResult = (result: SiteTestResult) => {
    if (result.ok) {
      return (
        <>
          <Alert type="success" showIcon message={t.siteTestOk} />
          <CapabilityTags capabilities={result.capabilities} labels={t} />
        </>
      );
    }
    const msg = result.message || '';
    const message = result.reason === 'unauthorized'
      ? t.siteTestUnauthorized.replace('{msg}', msg)
      : result.reason === 'forbidden'
        ? t.siteTestForbidden.replace('{msg}', msg)
        : t.siteTestFail.replace('{msg}', msg);
    return <Alert type="error" showIcon message={message} />;
  };

  return (
    <div className="settings-page">
      <aside className="settings-sidebar" data-tiny-nodrag>
        <div className="settings-sidebar-title">{t.title}</div>
        <nav className="settings-nav">
          <button type="button" className={tab === 'general' ? 'active' : ''} onClick={() => setTab('general')}>
            <AppstoreOutlined style={{ color: '#0a84ff' }} />
            <span>{t.general}</span>
          </button>
          <button type="button" className={tab === 'remotes' ? 'active' : ''} onClick={() => setTab('remotes')}>
            <ApiOutlined style={{ color: '#ff9f0a' }} />
            <span>{t.remotes}</span>
          </button>
          <button type="button" className={tab === 'libs' ? 'active' : ''} onClick={() => setTab('libs')}>
            <FunctionOutlined style={{ color: '#30d158' }} />
            <span>{t.libs}</span>
          </button>
          <button type="button" className={tab === 'sites' ? 'active' : ''} onClick={() => setTab('sites')}>
            <CloudServerOutlined style={{ color: '#af52de' }} />
            <span>{t.sites}</span>
          </button>
        </nav>
      </aside>

      <div className="settings-content">
        {tab === 'general' && (
          <div className="settings-section">
            <div className="settings-group">
              <div className="settings-group-title">{t.general}</div>
              <div className="setting-row">
                <div className="setting-meta">
                  <Text strong>{t.defaultMode}</Text>
                  <Paragraph type="secondary" className="setting-hint">{t.defaultModeHint}</Paragraph>
                </div>
                <Segmented
                  value={settings.defaultMode}
                  onChange={value => { setDefaultMode(value as Mode); setNotice(''); }}
                  options={[
                    { label: t.trusted, value: 'trusted' },
                    { label: t.sandbox, value: 'sandbox' },
                  ]}
                />
              </div>
              <div className="setting-row">
                <div className="setting-meta">
                  <Text strong><GlobalOutlined className="setting-row-icon" />{t.language}</Text>
                </div>
                <Select
                  value={locale}
                  onChange={value => { setLocale(value); setNotice(''); }}
                  style={{ width: 160 }}
                  options={[
                    { label: '中文', value: 'zh-CN' },
                    { label: 'English', value: 'en-US' },
                  ]}
                />
              </div>
              <div className="setting-row">
                <div className="setting-meta">
                  <Text strong><BgColorsOutlined className="setting-row-icon" />{t.themeColor}</Text>
                </div>
                <div className="theme-swatches">
                  {THEME_PRESETS.map(item => (
                    <button
                      key={item.value}
                      type="button"
                      className={`swatch ${settings.themeColor.toLowerCase() === item.value.toLowerCase() ? 'active' : ''}`}
                      style={{ backgroundColor: item.value }}
                      title={item.label}
                      aria-label={item.label}
                      onClick={() => { setThemeColor(item.value); setNotice(''); }}
                    />
                  ))}
                  <input
                    type="color"
                    className="color-picker"
                    value={settings.themeColor}
                    aria-label={t.themeColor}
                    onChange={e => { setThemeColor(e.target.value); setNotice(''); }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'remotes' && (
          <div className="settings-section">
            <div className="settings-group">
              <div className="settings-group-title">{t.remotes}</div>
              {remoteEntries.length === 0 ? (
                <div className="setting-empty">
                  <Text strong>{t.remoteEmpty}</Text>
                  <Text type="secondary">{t.remoteEmptyHint}</Text>
                </div>
              ) : remoteEntries.map(([name, config]) => {
                const defaultConfig = presetRemotes[name];
                const isPreset = Boolean(defaultConfig);
                const modified = isPreset && !isSameRemoteConfig(config, defaultConfig);
                return (
                  <div className="setting-row" key={name}>
                    <div className="setting-meta">
                      <div className="setting-title-line">
                        <Text strong>{name}</Text>
                        {isPreset && <Tag className="remote-preset-tag" title={t.remotePresetHint}>{t.remotePreset}</Tag>}
                      </div>
                      <Text type="secondary" className="setting-hint" ellipsis title={remoteAddress(config)}>
                        {remoteAddress(config)}
                      </Text>
                      {modified && (
                        <Text type="secondary" className="setting-hint" ellipsis title={remoteAddress(defaultConfig)}>
                          {t.remoteDefaultUrl}：{remoteAddress(defaultConfig)}
                        </Text>
                      )}
                    </div>
                    <div className="setting-row-actions">
                      {modified && (
                        <Button size="small" type="text" aria-label={t.remoteRestore} title={t.remoteRestore} icon={<ReloadOutlined />} onClick={() => restoreRemote(name)} />
                      )}
                      <Button size="small" type="text" aria-label={t.editRemote} title={t.editRemote} icon={<EditOutlined />} onClick={() => openRemoteModal(name)} />
                      {isPreset ? (
                        <Button size="small" type="text" disabled aria-label={t.remotePresetHint} title={t.remotePresetHint} icon={<DeleteOutlined />} />
                      ) : (
                        <Button size="small" type="text" danger aria-label={t.confirmDelete} title={t.confirmDelete} icon={<DeleteOutlined />} onClick={() => deleteRemote(name)} />
                      )}
                    </div>
                  </div>
                );
              })}
              <div className="setting-row is-footer">
                <Button type="dashed" icon={<PlusOutlined />} onClick={() => openRemoteModal()}>{t.addRemote}</Button>
              </div>
            </div>
            <Alert type="info" showIcon message={t.savedHint} />
          </div>
        )}

        {tab === 'libs' && (
          <div className="settings-section">
            <div className="settings-group">
              <div className="settings-group-title">{t.builtinLibs}</div>
              <div className="setting-row">
                <div className="setting-meta">
                  <Text strong>lodash</Text>
                </div>
                <Switch
                  size="small"
                  checked={settings.builtinLibs.lodash}
                  onChange={checked => updateSettings({ builtinLibs: { ...settings.builtinLibs, lodash: checked } })}
                />
              </div>
              <div className="setting-row">
                <div className="setting-meta">
                  <Text strong>dayjs</Text>
                </div>
                <Switch
                  size="small"
                  checked={settings.builtinLibs.dayjs}
                  onChange={checked => updateSettings({ builtinLibs: { ...settings.builtinLibs, dayjs: checked } })}
                />
              </div>
            </div>

            <div className="settings-group">
              <div className="settings-group-title">{t.cdnTemplate}</div>
              <div className="setting-row is-stack">
                <Paragraph type="secondary" className="setting-hint">{t.cdnTemplateHint}</Paragraph>
                <div className="cdn-controls">
                  <Select
                    value={CDN_PRESETS.some(item => item.value === settings.cdnTemplate) ? settings.cdnTemplate : undefined}
                    placeholder="自定义 CDN"
                    options={CDN_PRESETS.map(item => ({ label: item.label, value: item.value }))}
                    onChange={value => updateSettings({ cdnTemplate: value || DEFAULT_CDN_TEMPLATE })}
                  />
                  <Input
                    value={settings.cdnTemplate}
                    spellCheck={false}
                    onChange={e => updateSettings({ cdnTemplate: e.target.value })}
                  />
                </div>
              </div>
            </div>

            <div className="settings-group">
              <div className="settings-group-title">{t.customLibs}</div>
              <div className="setting-row is-stack setting-row-note">
                <Text type="secondary" className="setting-hint">{t.customLibsHint}</Text>
              </div>
              {libEntries.length === 0 ? (
                <div className="setting-empty">
                  <Text strong>{t.libEmpty}</Text>
                </div>
              ) : libEntries.map(lib => {
                const status = libStatus[lib.name];
                return (
                  <div className="setting-row" key={lib.name}>
                    <div className="setting-meta">
                      <Text strong>{lib.name}</Text>
                      <Text type="secondary" className="setting-hint" ellipsis title={lib.url}>{lib.url}</Text>
                      {status && !status.ok && <Text type="danger" className="setting-hint">{status.error}</Text>}
                    </div>
                    <div className="setting-row-actions">
                      {status?.ok && <CheckCircleFilled className="lib-status-ok" title={t.loadOk} />}
                      {status && !status.ok && <CloseCircleFilled className="lib-status-fail" title={t.loadFailed} />}
                      <Button size="small" type="text" aria-label={t.reload} title={t.reload} icon={<ReloadOutlined />} onClick={() => void reloadLib(lib)} />
                      <Button size="small" type="text" aria-label={t.editLib} title={t.editLib} icon={<EditOutlined />} onClick={() => openLibModal(lib.name)} />
                      <Button size="small" type="text" danger aria-label={t.confirmDelete} title={t.confirmDelete} icon={<DeleteOutlined />} onClick={() => deleteLib(lib.name)} />
                    </div>
                  </div>
                );
              })}
              <div className="setting-row is-footer">
                <Button type="dashed" icon={<PlusOutlined />} onClick={() => openLibModal()}>{t.addLib}</Button>
              </div>
            </div>
          </div>
        )}

        {tab === 'sites' && (
          <div className="settings-section">
            <div className="settings-group">
              <div className="settings-group-title">{t.sites}</div>
              {settings.sites.length === 0 ? (
                <div className="setting-empty">
                  <Text strong>{t.sitesEmpty}</Text>
                  <Text type="secondary">{t.sitesEmptyHint}</Text>
                </div>
              ) : settings.sites.map(site => (
                <div className="setting-row" key={site.id}>
                  <div className="setting-meta">
                    <div className="setting-title-line">
                      <Text strong>{site.name}</Text>
                      {site.appId && <Tag>{site.appId}</Tag>}
                    </div>
                    <Text type="secondary" className="setting-hint" ellipsis title={site.host}>{site.host}</Text>
                    <CapabilityTags capabilities={site.capabilities} labels={t} />
                  </div>
                  <div className="setting-row-actions">
                    <Button size="small" type="text" aria-label={t.editSite} title={t.editSite} icon={<EditOutlined />} onClick={() => openSiteModal(site)} />
                    <Button size="small" type="text" danger aria-label={t.confirmDelete} title={t.confirmDelete} icon={<DeleteOutlined />} onClick={() => deleteSite(site.id)} />
                  </div>
                </div>
              ))}
              <div className="setting-row is-footer">
                <Button type="dashed" icon={<PlusOutlined />} onClick={() => openSiteModal()}>{t.addSite}</Button>
              </div>
            </div>
            <Alert type="info" showIcon message={t.siteCredentialHint} />
          </div>
        )}

        {notice && <div className="settings-notice"><SafetyCertificateOutlined />{notice}</div>}
      </div>

      <Modal
        open={remoteModal.open}
        title={remoteModal.original ? t.editRemote : t.addRemote}
        okText={t.save}
        onOk={() => void submitRemote()}
        onCancel={() => setRemoteModal({ open: false })}
        destroyOnHidden
      >
        {remoteModal.original && isPresetRemote(remoteModal.original) && (
          <Alert type="info" showIcon message={t.remotePresetHint} className="settings-modal-alert" />
        )}
        {!remoteModal.original && (
          <div className="settings-json-import">
            <div className="settings-json-import-head">
              <Button size="small" icon={<ImportOutlined />} onClick={() => void readClipboard()}>
                {t.readClipboard}
              </Button>
              {Object.keys(remoteJsonParsed).length > 1 && (
                <Button size="small" type="primary" onClick={importRemoteJson}>
                  {t.jsonImport}
                </Button>
              )}
            </div>
            <Input.TextArea
              ref={remoteJsonRef}
              rows={3}
              value={remoteJsonText}
              placeholder={t.pasteRemoteJsonHint}
              onChange={e => applyRemoteJsonText(e.target.value)}
              className="setting-json"
            />
            {remoteJsonError && <Text type="danger" className="setting-hint">{remoteJsonError}</Text>}
            {Object.keys(remoteJsonParsed).length > 0 && (
              <Text type="secondary" className="setting-hint">
                {t.jsonDetected}：{Object.keys(remoteJsonParsed).join('、')}
              </Text>
            )}
          </div>
        )}
        <Form form={remoteForm} layout="vertical" className="settings-modal-form">
          <Form.Item name="name" label={t.remoteName} extra={t.remoteNameHint} rules={[uniqueNameRule('remote', remoteModal.original)]}>
            <Input placeholder="components-core" disabled={Boolean(remoteModal.original && isPresetRemote(remoteModal.original))} />
          </Form.Item>
          <Form.Item name="url" label={t.remoteUrl}>
            <Input placeholder={remoteModal.original ? presetRemotes[remoteModal.original]?.url || 'https://...' : 'https://...'} />
          </Form.Item>
          <Form.Item name="tpl" label={t.remoteTpl}>
            <Input placeholder="https://..." />
          </Form.Item>
          <Form.Item name="defaultVersion" label={t.remoteVersion}>
            <Input />
          </Form.Item>
          <Form.Item name="configUrl" label={t.remoteConfigUrl}>
            <Input placeholder="https://..." />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={libModal.open}
        title={libModal.original ? t.editLib : t.addLib}
        okText={t.submitAndLoad}
        confirmLoading={libSubmitting}
        onOk={() => void submitLib()}
        onCancel={() => setLibModal({ open: false })}
        destroyOnHidden
      >
        <Form form={libForm} layout="vertical" className="settings-modal-form" initialValues={{ source: 'npm' }}>
          <Form.Item name="source" label={t.libSource}>
            <Segmented
              options={[
                { label: t.libSourceNpm, value: 'npm' },
                { label: t.libSourceUrl, value: 'url' },
              ]}
            />
          </Form.Item>
          <Form.Item name="name" label={t.libName} extra={t.libNameHint} rules={[uniqueNameRule('lib', libModal.original)]}>
            <Input placeholder="lodash" />
          </Form.Item>
          {(libSource ?? 'npm') === 'npm' ? (
            <>
              <Form.Item name="packageName" label={t.libPackage} extra={t.libPackageHint} rules={[{ validator: async (_: unknown, value: string) => {
                if (!(value || '').trim() && !(libForm.getFieldValue('name') || '').trim()) throw new Error(t.packageRequired);
              } }]}>
                <Input placeholder="lodash / @scope/pkg" />
              </Form.Item>
              <div className="form-inline">
                <Form.Item name="version" label={t.libVersion}>
                  <Input placeholder="latest" />
                </Form.Item>
                <Form.Item name="file" label={t.libFile} extra={t.libFileHint}>
                  <Input placeholder="dist/lodash.min.js" />
                </Form.Item>
              </div>
            </>
          ) : (
            <Form.Item name="url" label={t.libUrl} rules={[{ required: true, message: t.urlRequired }]}>
              <Input placeholder="https://cdn.jsdelivr.net/npm/..." />
            </Form.Item>
          )}
          <Form.Item name="global" label={t.libGlobal} extra={t.libGlobalHint}>
            <Input placeholder="_" />
          </Form.Item>
          {resolvedPreview && (
            <div className="resolved-url">
              <Text type="secondary">{t.resolvedUrl}：</Text>
              <Text code>{resolvedPreview}</Text>
            </div>
          )}
          {libError && <Alert type="error" showIcon message={libError} />}
        </Form>
      </Modal>

      <Modal
        open={siteModal.open}
        title={siteModal.original ? t.editSite : t.addSite}
        okText={t.save}
        onOk={() => void submitSite()}
        onCancel={() => setSiteModal({ open: false })}
        destroyOnHidden
      >
        <Form
          form={siteForm}
          layout="vertical"
          className="settings-modal-form"
          onValuesChange={() => setSiteTestResult(null)}
        >
          <Form.Item name="name" label={t.siteName} rules={[{ required: true, message: t.nameRequired }]}>
            <Input placeholder="Demo" />
          </Form.Item>
          <Form.Item
            name="host"
            label={t.siteHost}
            rules={[
              { required: true, message: t.hostRequired },
              { pattern: /^https?:\/\/.+/i, message: t.hostInvalid },
            ]}
          >
            <Input placeholder="https://api.example.com/api/v1/live-components-site/ABC" />
          </Form.Item>
          <Form.Item name="appId" label={t.siteAppId}>
            <Input autoComplete="off" />
          </Form.Item>
          <Form.Item name="secretKey" label={t.siteSecretKey}>
            <Input.Password autoComplete="off" />
          </Form.Item>
          <div className="settings-modal-actions">
            <Button loading={siteTesting} onClick={() => void handleTestSite()}>{siteTesting ? t.siteTesting : t.siteTest}</Button>
          </div>
          {siteTestResult && (
            <div className="settings-modal-test-result">
              {renderSiteTestResult(siteTestResult)}
            </div>
          )}
        </Form>
      </Modal>
    </div>
  );
});

export default SettingsPage;
