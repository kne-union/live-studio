// 宿主与沙箱 iframe 之间的 postMessage 白名单协议
// 沙箱使用 sandbox="allow-scripts"（无 allow-same-origin），origin 为 null，
// 因此无法访问宿主 DOM / window.tiny，只能通过此通道请求受限操作。

export const CHANNEL = 'live-studio-sandbox';

export type SettingsPayload = {
  locale: 'zh-CN' | 'en-US';
  themeColor: string;
  remotes: string;
  moduleUrls: string;
  builtinLibs: string;
  customLibs: string;
};

export type HostMessage =
  | { channel: typeof CHANNEL; type: 'loaded'; content: string; name: string; path: string | null }
  | { channel: typeof CHANNEL; type: 'request-value'; requestId: number }
  | ({ channel: typeof CHANNEL; type: 'settings' } & SettingsPayload);

export type SandboxMessage =
  | { channel: typeof CHANNEL; type: 'ready'; tinyPresent: boolean }
  | { channel: typeof CHANNEL; type: 'value'; requestId: number; content: string };

export function isSandboxMessage(value: unknown): value is SandboxMessage {
  if (!value || typeof value !== 'object') return false;
  const msg = value as Record<string, unknown>;
  if (msg.channel !== CHANNEL) return false;
  if (msg.type === 'ready') return typeof msg.tinyPresent === 'boolean';
  if (msg.type === 'value') return typeof msg.requestId === 'number' && typeof msg.content === 'string';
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
  if (msg.type === 'request-value') return typeof msg.requestId === 'number';
  if (msg.type === 'settings') {
    return (msg.locale === 'zh-CN' || msg.locale === 'en-US')
      && typeof msg.themeColor === 'string'
      && /^#[0-9a-fA-F]{6}$/.test(msg.themeColor)
      && isJsonText(msg.remotes)
      && isJsonText(msg.moduleUrls)
      && isJsonText(msg.builtinLibs)
      && isJsonText(msg.customLibs);
  }
  return false;
}
