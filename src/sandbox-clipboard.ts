// 安全模式沙箱 iframe 的剪贴板桥接：
// 沙箱（sandbox="allow-scripts"，opaque origin）既没有 window.tiny，也没有可用的
// navigator.clipboard；这里通过 postMessage 让宿主代为读写原生剪贴板。
import { CHANNEL, isHostMessage, type SandboxMessage } from './protocol';

type Pending = {
  resolve: (text: string) => void;
  reject: (error: Error) => void;
  timer: number;
};

const pending = new Map<number, Pending>();
let seq = 0;
const REQUEST_TIMEOUT = 5000;

const request = (build: (requestId: number) => SandboxMessage): Promise<string> => new Promise((resolve, reject) => {
  const requestId = ++seq;
  const timer = window.setTimeout(() => {
    pending.delete(requestId);
    reject(new Error('clipboard request timeout'));
  }, REQUEST_TIMEOUT);
  pending.set(requestId, { resolve, reject, timer });
  try {
    window.parent.postMessage(build(requestId), '*');
  } catch (error) {
    window.clearTimeout(timer);
    pending.delete(requestId);
    reject(error instanceof Error ? error : new Error(String(error)));
  }
});

window.addEventListener('message', event => {
  if (event.source !== window.parent || !isHostMessage(event.data)) return;
  const msg = event.data;
  if (msg.type !== 'clipboard-response') return;
  const entry = pending.get(msg.requestId);
  if (!entry) return;
  pending.delete(msg.requestId);
  window.clearTimeout(entry.timer);
  if (msg.ok) entry.resolve(msg.text ?? '');
  else entry.reject(new Error(msg.error || 'clipboard request failed'));
});

const readText = (): Promise<string> => request(requestId => ({ channel: CHANNEL, type: 'clipboard-read', requestId }));
const writeText = (text: string): Promise<void> =>
  request(requestId => ({ channel: CHANNEL, type: 'clipboard-write', requestId, text: String(text) })).then(() => undefined);

const patch = (target: object | undefined, key: string, value: unknown): boolean => {
  if (!target) return false;
  try {
    Object.defineProperty(target, key, { value, configurable: true, writable: true });
    return true;
  } catch {
    return false;
  }
};

if (typeof navigator !== 'undefined') {
  const existing = navigator.clipboard;
  if (!(existing && patch(existing, 'readText', readText) && patch(existing, 'writeText', writeText))) {
    patch(navigator, 'clipboard', { readText, writeText });
  }
}
