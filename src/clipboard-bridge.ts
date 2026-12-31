// 宿主页面的剪贴板桥接：
// tinyjs 应用内 WebView 的 navigator.clipboard 可能被拒绝，改走 tiny.clipboard（原生剪贴板）；
// 安全模式沙箱 iframe 无法访问 tiny，另由 sandbox-clipboard.ts 通过 postMessage 转到这里。

type TinyClipboardLike = {
  read?: () => Promise<{ kind?: string; text?: string | null }>;
  write?: (data: { text?: string }) => Promise<void>;
};

const getTinyClipboard = (): TinyClipboardLike | undefined =>
  (window as unknown as { tiny?: { clipboard?: TinyClipboardLike } }).tiny?.clipboard;

const originalClipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
const originalReadText = originalClipboard?.readText ? originalClipboard.readText.bind(originalClipboard) : undefined;
const originalWriteText = originalClipboard?.writeText ? originalClipboard.writeText.bind(originalClipboard) : undefined;

export const readNativeClipboardText = async (): Promise<string> => {
  const tinyClipboard = getTinyClipboard();
  if (tinyClipboard?.read) {
    try {
      const data = await tinyClipboard.read();
      if (data && typeof data.text === 'string') return data.text;
      if (data?.kind === 'empty') return '';
    } catch {
      // tiny 不可用时回退到浏览器实现
    }
  }
  if (originalReadText) return originalReadText();
  throw new Error('clipboard unavailable');
};

export const writeNativeClipboardText = async (text: string): Promise<void> => {
  const tinyClipboard = getTinyClipboard();
  if (tinyClipboard?.write) {
    try {
      await tinyClipboard.write({ text });
      return;
    } catch {
      // tiny 不可用时回退到浏览器实现
    }
  }
  if (originalWriteText) {
    await originalWriteText(text);
    return;
  }
  throw new Error('clipboard unavailable');
};

let patched = false;

const patch = (target: object | undefined, key: string, value: unknown): boolean => {
  if (!target) return false;
  try {
    Object.defineProperty(target, key, { value, configurable: true, writable: true });
    return true;
  } catch {
    return false;
  }
};

const installClipboardBridge = (): boolean => {
  if (patched || typeof window === 'undefined' || typeof navigator === 'undefined') return patched;
  const bridge = { readText: readNativeClipboardText, writeText: writeNativeClipboardText };
  if (originalClipboard && patch(originalClipboard, 'readText', bridge.readText) && patch(originalClipboard, 'writeText', bridge.writeText)) {
    patched = true;
    return true;
  }
  // 某些 WebView 的 navigator.clipboard 不存在或不可改写，直接替换整个对象
  patched = patch(navigator, 'clipboard', bridge);
  return patched;
};

installClipboardBridge();
