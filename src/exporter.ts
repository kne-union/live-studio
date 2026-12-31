// 组件导出：把当前渲染结果快照为自包含 HTML / 高清 PNG / 矢量 PDF
// 导出基于渲染后的 DOM（所见即所得），不依赖远程组件与网络；
// 默认按当前窗口下内容的实际宽高输出，也支持自定义宽高；
// 安全模式（opaque origin iframe）由沙箱内调用同样的逻辑，再把结果回传宿主保存。

import { toPng } from 'html-to-image';
import {
  EXPORT_WINDOW_CHANNEL,
  EXPORT_WINDOW_ID,
  type ExportWindowMessage,
  type ExportWindowRequest,
} from './protocol';

export type ExportFormat = 'html' | 'pdf' | 'png';
export type ExportCaptureFormat = 'html' | 'png';

/** 用户可指定的导出宽高（CSS 像素），省略表示按内容实际尺寸自动计算 */
export type ExportSize = { width?: number; height?: number };
export type ExportDimensions = { width: number; height: number };

export type ExportCapturePayload =
  | { format: 'html'; content: string; width: number; height: number }
  | { format: 'png'; base64: string; width: number; height: number };

export type ExportPayload =
  | ExportCapturePayload
  | { format: 'measure'; width: number; height: number };

/** 导出宽高的合理范围（CSS 像素） */
export const EXPORT_MIN_SIZE = 1;
export const EXPORT_MAX_SIZE = 10000;
const EXPORT_PIXEL_RATIO = 2;

/** 导出统一字体栈：html-to-image 会把计算样式（含 width / font-family）复制到克隆节点，
 * 若字体栈依赖浏览器默认字体，SVG foreignObject 内可能回退到另一字体导致文字宽度变化而异常换行 */
const EXPORT_FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif";

const EXPORT_OVERRIDE_CSS = `
html, body { margin: 0 !important; padding: 0 !important; height: auto !important; overflow: visible !important; background: #fff !important; }
body { font-family: ${EXPORT_FONT_FAMILY}; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
.live-export-root { box-sizing: border-box; margin: 0 auto; background: #fff; font-family: ${EXPORT_FONT_FAMILY}; }
div:has(> [data-live-root]) { display: flex; flex-direction: column; }
div:has(> [data-live-root]) > [data-live-root] { flex: 1 1 auto; }
[data-live-root] { min-height: 100%; align-content: start; align-content: safe center; }
[data-live-root] > * { margin-left: auto !important; margin-right: auto !important; }
`;

/** 规范化用户输入的导出尺寸：非法或超出范围时返回 undefined（走自动） */
export function normalizeExportSize(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const rounded = Math.round(value);
  if (rounded < EXPORT_MIN_SIZE || rounded > EXPORT_MAX_SIZE) return undefined;
  return rounded;
}

/** 收集当前文档的全部样式表，拼成可内联的 CSS 文本（跨域样式表无法读取时跳过） */
export function collectDocumentCss(doc: Document = document): string {
  const chunks: string[] = [];
  const seen = new Set<string>();
  for (const sheet of Array.from(doc.styleSheets)) {
    let text = '';
    try {
      const rules = sheet.cssRules;
      if (!rules || !rules.length) continue;
      for (const rule of Array.from(rules)) text += `${rule.cssText}\n`;
    } catch {
      // 跨域样式表无法读取 cssRules，导出时跳过（页面样式均为本地内联，通常不会命中）
      continue;
    }
    if (!text.trim() || seen.has(text)) continue;
    seen.add(text);
    const media = sheet.media?.mediaText;
    if (media && media !== 'all' && media !== 'screen') {
      chunks.push(`@media ${media} {\n${text}\n}`);
    } else {
      chunks.push(text);
    }
  }
  return chunks.join('\n');
}

/** 克隆 DOM 时同步表单控件的当前值（outerHTML 不会保留 value / checked / selected 状态） */
function syncFormState(source: Element, clone: Element): void {
  const srcFields = source.querySelectorAll('input, textarea, select');
  const dstFields = clone.querySelectorAll('input, textarea, select');
  srcFields.forEach((field, index) => {
    const target = dstFields[index];
    if (!target) return;
    if (field instanceof HTMLInputElement && target instanceof HTMLInputElement) {
      if (field.type === 'checkbox' || field.type === 'radio') {
        if (field.checked) target.setAttribute('checked', '');
        else target.removeAttribute('checked');
      } else if (field.type !== 'file' && field.type !== 'password') {
        target.setAttribute('value', field.value);
      }
    } else if (field instanceof HTMLTextAreaElement && target instanceof HTMLTextAreaElement) {
      target.textContent = field.value;
    } else if (field instanceof HTMLSelectElement && target instanceof HTMLSelectElement) {
      Array.from(target.options).forEach((option, optionIndex) => {
        if (field.options[optionIndex]?.selected) option.setAttribute('selected', '');
        else option.removeAttribute('selected');
      });
    }
  });
}

/** 当前工作区可见的组件渲染根节点：查看模式取 .viewer-host，编辑模式取 .editor-host */
export function findLiveRoot(editing: boolean): Element | null {
  const scope = editing ? '.editor-host' : '.viewer-host';
  const host = document.querySelector(scope);
  if (!host) return null;
  return host.querySelector('[data-live-root]') || host.firstElementChild;
}

/** 根节点自身是否绘制了背景或边框（有则需要把根节点范围计入内容尺寸） */
function hasOwnBox(style: CSSStyleDeclaration): boolean {
  const bgColor = style.backgroundColor;
  const hasBg = (Boolean(bgColor) && bgColor !== 'transparent' && bgColor !== 'rgba(0, 0, 0, 0)')
    || (Boolean(style.backgroundImage) && style.backgroundImage !== 'none');
  const hasBorder = (['Top', 'Right', 'Bottom', 'Left'] as const).some(side => {
    const width = parseFloat(style[`border${side}Width`]);
    const borderStyle = style[`border${side}Style`];
    return width > 0 && borderStyle !== 'none' && borderStyle !== 'hidden';
  });
  return hasBg || hasBorder;
}

/** 测量当前窗口布局下组件内容的实际宽高（内容元素外接矩形，不含宿主空白区域） */
export function measureExportSize(root: Element): ExportDimensions {
  const rootRect = root.getBoundingClientRect();
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  let found = false;
  const consider = (rect: DOMRect) => {
    if (rect.width <= 0 || rect.height <= 0) return;
    left = Math.min(left, rect.left);
    top = Math.min(top, rect.top);
    right = Math.max(right, rect.right);
    bottom = Math.max(bottom, rect.bottom);
    found = true;
  };
  root.querySelectorAll('*').forEach(el => {
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEMPLATE' || tag === 'LINK') return;
    consider(el.getBoundingClientRect());
  });
  const style = window.getComputedStyle(root);
  if (!found || hasOwnBox(style)) consider(rootRect);
  if (!found) {
    return {
      width: Math.max(1, Math.round(rootRect.width)),
      height: Math.max(1, Math.round(rootRect.height)),
    };
  }
  let width = right - left;
  let height = bottom - top;
  // 根节点裁剪溢出时，内容不会超出根节点范围
  if (style.overflow === 'hidden' || style.overflowX === 'hidden' || style.overflowY === 'hidden') {
    if (rootRect.width > 0) width = Math.min(width, rootRect.width);
    if (rootRect.height > 0) height = Math.min(height, rootRect.height);
  }
  return {
    width: Math.max(1, Math.ceil(width)),
    height: Math.max(1, Math.ceil(height)),
  };
}

export type ExportContainer = {
  container: HTMLDivElement;
  width: number;
  height: number;
  fixedHeight: boolean;
  cleanup: () => void;
};

export type ExportContainerOptions = {
  /** 容器背景色；PNG 截图默认透明，HTML / PDF 导出走 EXPORT_OVERRIDE_CSS 的白底 */
  background?: string;
};

/** 把渲染根克隆到离屏容器（默认透明背景，可指定宽高），供 HTML 序列化与 PNG 截图共用 */
export function createExportContainer(
  root: Element,
  size: ExportSize = {},
  options: ExportContainerOptions = {}
): ExportContainer {
  const measured = measureExportSize(root);
  const width = normalizeExportSize(size.width) ?? measured.width;
  const fixedHeight = normalizeExportSize(size.height);
  const container = document.createElement('div');
  container.className = 'live-export-root';
  container.setAttribute('data-live-export-root', '');
  container.style.cssText = [
    'position: fixed',
    'left: -20000px',
    'top: 0',
    'z-index: -1',
    'box-sizing: border-box',
    'display: flow-root',
    `width: ${width}px`,
    fixedHeight !== undefined ? `height: ${fixedHeight}px` : '',
    fixedHeight !== undefined ? 'overflow: hidden' : '',
    `background: ${options.background ?? 'transparent'}`,
    `font-family: ${EXPORT_FONT_FAMILY}`,
    '-webkit-text-size-adjust: 100%',
    'text-size-adjust: 100%',
  ].filter(Boolean).join(';');
  const clone = root.cloneNode(true) as Element;
  syncFormState(root, clone);
  container.appendChild(clone);
  document.body.appendChild(container);
  const rect = container.getBoundingClientRect();
  const height = fixedHeight ?? Math.max(1, Math.ceil(Math.max(rect.height, container.scrollHeight)));
  return {
    container,
    width: Math.max(1, Math.round(rect.width)),
    height,
    fixedHeight: fixedHeight !== undefined,
    cleanup: () => container.remove(),
  };
}

/** 把导出容器序列化为自包含 HTML 文档（样式全部内联，可直接打开或嵌入） */
export function serializeExportHtml(
  container: HTMLElement,
  options: { title: string; lang?: string; doc?: Document; width: number; height: number; fixedHeight?: boolean }
): string {
  const doc = options.doc || document;
  const css = collectDocumentCss(doc);
  const lang = options.lang || 'zh-CN';
  const title = options.title.replace(/[<>&]/g, '');
  const rootStyle = `width:${options.width}px${options.fixedHeight ? `;height:${options.height}px` : ''}`;
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
${css}
${EXPORT_OVERRIDE_CSS}
</style>
</head>
<body>
<div class="live-export-root" style="${rootStyle}">${container.innerHTML}</div>
</body>
</html>`;
}

/** 使用 html-to-image 生成 2 倍像素比透明背景 PNG，返回 base64（不含 data URL 前缀） */
export async function renderExportPng(container: HTMLElement): Promise<string> {
  const dataUrl = await toPng(container, {
    pixelRatio: EXPORT_PIXEL_RATIO,
    style: { position: 'static', left: 'auto', top: 'auto', margin: '0' },
  });
  const comma = dataUrl.indexOf(',');
  if (comma < 0) throw new Error('invalid png data');
  return dataUrl.slice(comma + 1);
}

/** 在渲染侧抓取导出数据：HTML 文本或 PNG base64；PNG 可通过 background 指定背景色（默认透明） */
export async function captureExport(
  root: Element,
  format: ExportCaptureFormat,
  options: { title: string; lang?: string; size?: ExportSize; background?: string }
): Promise<ExportCapturePayload> {
  // PNG 默认透明背景，可选背景色；HTML 序列化由 EXPORT_OVERRIDE_CSS 提供白底
  const { container, width, height, fixedHeight, cleanup } = createExportContainer(root, options.size, {
    background: format === 'png' ? options.background ?? 'transparent' : '#fff',
  });
  try {
    if (format === 'html') {
      return {
        format: 'html',
        content: serializeExportHtml(container, {
          title: options.title,
          lang: options.lang,
          width,
          height,
          fixedHeight,
        }),
        width,
        height,
      };
    }
    const base64 = await renderExportPng(container);
    return { format: 'png', base64, width, height };
  } finally {
    cleanup();
  }
}

/** 把 PNG 嵌入单页 PDF（原生 printToPDF 不可用时的回退方案） */
export async function renderExportPdfFromPng(base64: string, width: number, height: number): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const orientation = width >= height ? 'landscape' : 'portrait';
  const pdf = new jsPDF({
    orientation,
    unit: 'px',
    format: [width, height],
    compress: true,
    hotfixes: ['px_scaling'],
  });
  // 导出的 PNG 默认透明背景，PDF 页面补一层白底，避免部分阅读器显示为黑底
  pdf.setFillColor(255, 255, 255);
  pdf.rect(0, 0, width, height, 'F');
  pdf.addImage(`data:image/png;base64,${base64}`, 'PNG', 0, 0, width, height);
  const dataUri = pdf.output('datauristring');
  const comma = dataUri.indexOf(',');
  if (comma < 0) throw new Error('invalid pdf data');
  return dataUri.slice(comma + 1);
}

export type PrintPdfOptions = {
  /** 导出内容的实际宽高（CSS 像素），隐藏导出窗口按此尺寸创建，PDF 页面即内容尺寸 */
  width: number;
  height: number;
  /** 等待隐藏窗口就绪 / 输出 PDF 的超时时间 */
  timeoutMs?: number;
};

/**
 * 用隐藏窗口把导出 HTML 输出为矢量 PDF：
 * 宿主打开一个 show: false 的隐藏窗口，页面尺寸精确等于内容实际宽高，
 * 把导出 HTML 交给该窗口渲染后调用其原生 printToPDF。
 * 这样 PDF 页面尺寸 = 内容尺寸（无大片空白），且主窗口界面全程不被隐藏或遮挡（无闪烁）。
 */
export async function printExportHtmlToPdf(html: string, path: string, options: PrintPdfOptions): Promise<void> {
  const tiny = typeof window === 'undefined' ? undefined : window.tiny;
  if (!tiny?.win || typeof tiny.win.open !== 'function' || typeof tiny.win.close !== 'function') {
    throw new Error('printToPDF window unavailable');
  }
  const width = Math.max(1, Math.round(options.width));
  const height = Math.max(1, Math.round(options.height));
  const timeoutMs = options.timeoutMs ?? 20000;
  const requestId = Date.now() + Math.random();
  const channel = new BroadcastChannel(EXPORT_WINDOW_CHANNEL);
  const cleanupWindow = async () => {
    try {
      await tiny.win.close(EXPORT_WINDOW_ID);
    } catch {
      // 窗口可能已被关闭，忽略
    }
  };
  try {
    // 清掉可能残留的旧导出窗口，确保新窗口拿到本次请求
    await cleanupWindow();
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        channel.removeEventListener('message', onReady);
        reject(new Error('export window ready timeout'));
      }, 15000);
      const onReady = (event: MessageEvent<ExportWindowMessage>) => {
        if (event.data?.type !== 'ready') return;
        window.clearTimeout(timer);
        channel.removeEventListener('message', onReady);
        resolve();
      };
      channel.addEventListener('message', onReady);
      tiny.win.open(EXPORT_WINDOW_ID, {
        page: 'export.html',
        size: `${width}x${height}`,
        show: false,
        chrome: { frame: false, menu: false },
        parent: true,
      }).catch(err => {
        window.clearTimeout(timer);
        channel.removeEventListener('message', onReady);
        reject(err);
      });
    });
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        channel.removeEventListener('message', onResult);
        reject(new Error('export print timeout'));
      }, timeoutMs);
      const onResult = (event: MessageEvent<ExportWindowMessage>) => {
        const data = event.data;
        if (!data || data.type !== 'result' || data.id !== requestId) return;
        window.clearTimeout(timer);
        channel.removeEventListener('message', onResult);
        if (data.ok) resolve();
        else reject(new Error(data.error || 'printToPDF failed'));
      };
      channel.addEventListener('message', onResult);
      channel.postMessage({ type: 'render', id: requestId, html, path } satisfies ExportWindowRequest);
    });
  } finally {
    channel.close();
    await cleanupWindow();
  }
}
