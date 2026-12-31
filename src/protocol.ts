// 宿主与沙箱 iframe 之间的 postMessage 白名单协议
// 沙箱使用 sandbox="allow-scripts"（无 allow-same-origin），origin 为 null，
// 因此无法访问宿主 DOM / window.tiny，只能通过此通道请求受限操作。

export const CHANNEL = 'live-studio-sandbox';

// 隐藏导出窗口（export.html）与宿主窗口之间通过 BroadcastChannel 通信：
// 宿主把导出 HTML 与目标路径发给隐藏窗口，由该窗口按内容实际尺寸渲染并调用原生 printToPDF
export const EXPORT_WINDOW_CHANNEL = 'live-studio-export-window';
export const EXPORT_WINDOW_ID = 'live-studio-export';

export type ExportWindowRequest = {
  type: 'render';
  id: number;
  html: string;
  path: string;
};

export type ExportWindowMessage =
  | { type: 'ready' }
  | { type: 'result'; id: number; ok: boolean; error?: string };

export type SettingsPayload = {
  locale: 'zh-CN' | 'en-US';
  themeColor: string;
  remotes: string;
  moduleUrls: string;
  builtinLibs: string;
  customLibs: string;
  sites: string;
};

export type HistoryScope = { siteHost?: string; fileId?: string };
export type HistoryRecord = {
  afterId?: string;
  action?: string;
  label?: string;
  path?: string;
  content?: string;
};
export type HistoryMethod = 'list' | 'get' | 'append' | 'remove' | 'clear';

export type HostMessage =
  | { channel: typeof CHANNEL; type: 'loaded'; content: string; name: string; path: string | null }
  | { channel: typeof CHANNEL; type: 'editor-mode'; editing: boolean }
  | { channel: typeof CHANNEL; type: 'request-value'; requestId: number }
  | { channel: typeof CHANNEL; type: 'history-response'; requestId: number; ok: boolean; result?: unknown; error?: string }
  | { channel: typeof CHANNEL; type: 'preview-content'; content: string }
  | { channel: typeof CHANNEL; type: 'saved'; content: string }
  | { channel: typeof CHANNEL; type: 'clipboard-response'; requestId: number; ok: boolean; text?: string; error?: string }
  | { channel: typeof CHANNEL; type: 'export-request'; requestId: number; format: 'html' | 'png' | 'measure'; title?: string; width?: number; height?: number; background?: string }
  | ({ channel: typeof CHANNEL; type: 'settings' } & SettingsPayload);

export type SandboxMessage =
  | { channel: typeof CHANNEL; type: 'ready'; tinyPresent: boolean }
  | { channel: typeof CHANNEL; type: 'value'; requestId: number; content: string }
  | { channel: typeof CHANNEL; type: 'shortcut'; action: 'save' | 'finish' }
  | { channel: typeof CHANNEL; type: 'dirty'; dirty: boolean }
  | {
      channel: typeof CHANNEL;
      type: 'history-request';
      requestId: number;
      method: HistoryMethod;
      scope: HistoryScope;
      id?: string;
      record?: HistoryRecord;
    }
  | { channel: typeof CHANNEL; type: 'clipboard-read'; requestId: number }
  | { channel: typeof CHANNEL; type: 'clipboard-write'; requestId: number; text: string }
  | {
      channel: typeof CHANNEL;
      type: 'export-response';
      requestId: number;
      ok: boolean;
      format?: 'html' | 'png';
      content?: string;
      base64?: string;
      width?: number;
      height?: number;
      error?: string;
    };

const HISTORY_METHODS: HistoryMethod[] = ['list', 'get', 'append', 'remove', 'clear'];
const MAX_HISTORY_PAYLOAD = 8 * 1024 * 1024;
const MAX_CLIPBOARD_TEXT = 16 * 1024 * 1024;

function isHistoryRecord(value: unknown): value is HistoryRecord {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  const strings = ['afterId', 'action', 'label', 'path', 'content'];
  // 编辑器在基线快照等场景会把 afterId 传 null，需与 undefined 一并视为可空字符串字段
  if (!strings.every(key => rec[key] == null || typeof rec[key] === 'string')) return false;
  try {
    return JSON.stringify(rec).length <= MAX_HISTORY_PAYLOAD;
  } catch {
    return false;
  }
}

export function isSandboxMessage(value: unknown): value is SandboxMessage {
  if (!value || typeof value !== 'object') return false;
  const msg = value as Record<string, unknown>;
  if (msg.channel !== CHANNEL) return false;
  if (msg.type === 'ready') return typeof msg.tinyPresent === 'boolean';
  if (msg.type === 'value') return typeof msg.requestId === 'number' && typeof msg.content === 'string';
  if (msg.type === 'shortcut') return msg.action === 'save' || msg.action === 'finish';
  if (msg.type === 'dirty') return typeof msg.dirty === 'boolean';
  if (msg.type === 'clipboard-read') return typeof msg.requestId === 'number';
  if (msg.type === 'clipboard-write') {
    return typeof msg.requestId === 'number' && typeof msg.text === 'string' && msg.text.length <= MAX_CLIPBOARD_TEXT;
  }
  if (msg.type === 'export-response') {
    return typeof msg.requestId === 'number'
      && typeof msg.ok === 'boolean'
      && (msg.format === undefined || msg.format === 'html' || msg.format === 'png')
      && (msg.content === undefined || typeof msg.content === 'string')
      && (msg.base64 === undefined || typeof msg.base64 === 'string')
      && (msg.width === undefined || typeof msg.width === 'number')
      && (msg.height === undefined || typeof msg.height === 'number')
      && (msg.error === undefined || typeof msg.error === 'string');
  }
  if (msg.type === 'history-request') {
    return typeof msg.requestId === 'number'
      && HISTORY_METHODS.includes(msg.method as HistoryMethod)
      && Boolean(msg.scope && typeof msg.scope === 'object' && !Array.isArray(msg.scope))
      && (msg.id === undefined || typeof msg.id === 'string')
      && (msg.record === undefined || isHistoryRecord(msg.record));
  }
  return false;
}

const isJsonText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 100_000 && (() => {
    try { JSON.parse(value); return true; } catch { return false; }
  })();

export function isHostMessage(value: unknown): value is HostMessage {
  if (!value || typeof value !== 'object') return false;
  const msg = value as Record<string, unknown>;
  if (msg.channel !== CHANNEL) return false;
  if (msg.type === 'loaded') {
    return typeof msg.content === 'string' && typeof msg.name === 'string'
      && (msg.path === null || typeof msg.path === 'string');
  }
  if (msg.type === 'editor-mode') return typeof msg.editing === 'boolean';
  if (msg.type === 'clipboard-response') {
    return typeof msg.requestId === 'number'
      && typeof msg.ok === 'boolean'
      && (msg.text === undefined || typeof msg.text === 'string')
      && (msg.error === undefined || typeof msg.error === 'string');
  }
  if (msg.type === 'preview-content') return typeof msg.content === 'string';
  if (msg.type === 'saved') return typeof msg.content === 'string';
  if (msg.type === 'export-request') {
    const validSize = (value: unknown) =>
      value === undefined || (typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 10000);
    const validBackground = (value: unknown) =>
      value === undefined
      || value === 'transparent'
      || (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value));
    return typeof msg.requestId === 'number'
      && (msg.format === 'html' || msg.format === 'png' || msg.format === 'measure')
      && (msg.title === undefined || typeof msg.title === 'string')
      && validSize(msg.width)
      && validSize(msg.height)
      && validBackground(msg.background);
  }
  if (msg.type === 'request-value') return typeof msg.requestId === 'number';
  if (msg.type === 'history-response') {
    return typeof msg.requestId === 'number'
      && typeof msg.ok === 'boolean'
      && (msg.error === undefined || typeof msg.error === 'string');
  }
  if (msg.type === 'settings') {
    return (msg.locale === 'zh-CN' || msg.locale === 'en-US')
      && typeof msg.themeColor === 'string'
      && /^#[0-9a-fA-F]{6}$/.test(msg.themeColor)
      && isJsonText(msg.remotes)
      && isJsonText(msg.moduleUrls)
      && isJsonText(msg.builtinLibs)
      && isJsonText(msg.customLibs)
      && isJsonText(msg.sites);
  }
  return false;
}
