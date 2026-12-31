// 把 navigator.clipboard 接到 tiny.clipboard（原生剪贴板），
// 让设置页与 @kne/live-component-editor 的「从剪贴板导入 / 复制」在 tinyjs 应用内可用。

type TinyClipboardLike = {
  read?: () => Promise<{ kind?: string; text?: string | null }>;
  write?: (data: { text?: string }) => Promise<void>;
};

let patched = false;

const installClipboardBridge = (): boolean => {
  if (patched || typeof window === 'undefined') return patched;
  const tinyClipboard = (window.tiny as { clipboard?: TinyClipboardLike } | undefined)?.clipboard;
  if (!tinyClipboard?.read || !tinyClipboard?.write) return false;

  const nativeClipboard = navigator.clipboard;
  const nativeReadText = nativeClipboard?.readText ? nativeClipboard.readText.bind(nativeClipboard) : undefined;
  const nativeWriteText = nativeClipboard?.writeText ? nativeClipboard.writeText.bind(nativeClipboard) : undefined;

  const readText = async (): Promise<string> => {
    try {
      const data = await tinyClipboard.read!();
      if (data && typeof data.text === 'string') return data.text;
      if (data?.kind === 'empty') return '';
    } catch (error) {
      if (!nativeReadText) throw error;
    }
    if (nativeReadText) return nativeReadText();
    return '';
  };

  const writeText = async (text: string): Promise<void> => {
    try {
      await tinyClipboard.write!({ text });
    } catch (error) {
      if (!nativeWriteText) throw error;
      await nativeWriteText(text);
    }
  };

  const patch = (target: object | undefined, key: string, value: unknown): boolean => {
    if (!target) return false;
    try {
      Object.defineProperty(target, key, { value, configurable: true, writable: true });
      return true;
    } catch {
      return false;
    }
  };

  if (nativeClipboard && patch(nativeClipboard, 'readText', readText) && patch(nativeClipboard, 'writeText', writeText)) {
    patched = true;
    return true;
  }
  // 某些 WebView 的 navigator.clipboard 不可改写，直接替换整个对象
  patched = patch(navigator, 'clipboard', { readText, writeText });
  return patched;
};

if (!installClipboardBridge()) {
  // window.tiny 可能在页面脚本之后才注入，短暂重试
  const timer = window.setInterval(() => {
    if (installClipboardBridge()) window.clearInterval(timer);
  }, 100);
  window.setTimeout(() => window.clearInterval(timer), 3000);
}
