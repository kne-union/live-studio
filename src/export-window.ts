// 隐藏导出窗口：由宿主用 tiny.win.open({ show: false, size: '内容宽x内容高' }) 打开，
// 页面尺寸与导出内容实际尺寸一致，原生 printToPDF 输出单页矢量 PDF 时不会出现空白，
// 同时主窗口保持原样（不隐藏界面、不覆盖遮罩），导出过程无闪烁。
import {
  EXPORT_WINDOW_CHANNEL,
  type ExportWindowMessage,
  type ExportWindowRequest,
} from './protocol';

const PRINT_READY_DELAY = 80;
// 隐藏窗口不参与绘制，字体 / 图片可能迟迟不 ready，等待需要设置上限避免导出卡住
const ASSET_WAIT_TIMEOUT = 1200;

const channel = new BroadcastChannel(EXPORT_WINDOW_CHANNEL);

function post(message: ExportWindowMessage) {
  channel.postMessage(message);
}

function nextFrame(): Promise<void> {
  return new Promise(resolve => window.requestAnimationFrame(() => resolve()));
}

function withTimeout(promise: Promise<unknown>, ms: number): Promise<void> {
  return Promise.race([
    promise.then(() => undefined, () => undefined),
    new Promise<void>(resolve => window.setTimeout(resolve, ms)),
  ]);
}

/** 把导出 HTML 文档写入当前窗口：替换样式与 body 内容，保持页面尺寸为窗口尺寸 */
function applyDocument(html: string) {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  document.documentElement.lang = parsed.documentElement.lang || 'zh-CN';
  const title = parsed.querySelector('title')?.textContent;
  if (title) document.title = title;

  document.head.querySelectorAll('style[data-live-export]').forEach(node => node.remove());
  parsed.head.querySelectorAll('style').forEach(style => {
    const node = document.createElement('style');
    node.setAttribute('data-live-export', '');
    node.textContent = style.textContent;
    document.head.appendChild(node);
  });

  document.body.innerHTML = parsed.body.innerHTML;
}

async function waitForAssets() {
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  if (fonts?.ready) await withTimeout(fonts.ready, ASSET_WAIT_TIMEOUT);
  const images = Array.from(document.images || []);
  await withTimeout(Promise.all(images.map(img => (img.complete ? Promise.resolve() : new Promise<void>(resolve => {
    img.addEventListener('load', () => resolve(), { once: true });
    img.addEventListener('error', () => resolve(), { once: true });
  })))), ASSET_WAIT_TIMEOUT);
  await withTimeout(nextFrame(), 300);
  await withTimeout(nextFrame(), 300);
  await new Promise(resolve => window.setTimeout(resolve, PRINT_READY_DELAY));
}

async function handleRender(request: ExportWindowRequest) {
  const { id, html, path } = request;
  try {
    applyDocument(html);
    await waitForAssets();
    const printer = window.tiny?.win?.printToPDF;
    if (typeof printer !== 'function') throw new Error('printToPDF unavailable');
    await printer.call(window.tiny.win, path);
    post({ type: 'result', id, ok: true });
  } catch (err) {
    post({ type: 'result', id, ok: false, error: String(err) });
  }
}

channel.addEventListener('message', (event: MessageEvent<ExportWindowRequest>) => {
  const data = event.data;
  if (!data || data.type !== 'render' || typeof data.html !== 'string' || typeof data.path !== 'string') return;
  void handleRender(data);
});

post({ type: 'ready' });
