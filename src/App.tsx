import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  EditOutlined,
  ExportOutlined,
  FileAddOutlined,
  FolderOpenOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
  SaveOutlined,
  SettingOutlined,
  SwapOutlined,
  ThunderboltOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import LiveComponentEditor from '@kne/live-component-editor';
import { renderKneModal } from './kne-render-modal';
import LiveComponentView from '@kne/live-component-view';
import { encodeLiveStorage } from '@kne/live-package';
import { createStarterPackage } from './starter-package';
import { useAppSettings, type Mode, type SettingsState } from './app-settings';
import SettingsPage, { type SettingsPageHandle } from './settings-page';
import { CHANNEL, isSandboxMessage, type HostMessage, type SettingsPayload } from './protocol';
import { createNativeHistoryStore } from './history-store';
import { installSiteFetchInterceptor } from './site-auth';
import { readNativeClipboardText, writeNativeClipboardText } from './clipboard-bridge';
import {
  captureExport,
  findLiveRoot,
  measureExportSize,
  normalizeExportSize,
  printExportHtmlToPdf,
  renderExportPdfFromPng,
  type ExportCaptureFormat,
  type ExportFormat,
  type ExportPayload,
  type ExportSize,
} from './exporter';
import './App.css';

const PREFIX = 'LIVEPKG1:';

type WorkspaceMode = 'view' | 'edit';
type OpenedFile = { path: string; name: string; base64: string };
type SavedFile = { path: string; name: string } | null;

const TEXT = {
  'zh-CN': {
    trusted: '可信模式',
    sandbox: '安全模式',
    trustedBadge: '可信运行环境',
    sandboxReady: '安全隔离',
    sandboxStarting: '安全模式启动中',
    enterEdit: '编辑',
    finishTitle: '保存并退出编辑 (⌘↵ / Ctrl+Enter)',
    viewMode: '查看模式',
    editMode: '编辑模式',
    new: '新建',
    open: '打开 .live',
    save: '保存',
    saveTitle: '保存 (⌘S / Ctrl+S)',
    saveAs: '另存为',
    saved: '已保存',
    dirty: '未保存更改',
    settings: '设置',
    back: '返回工作台',
    resetSettings: '恢复默认设置',
    saveSettings: '保存设置',
    ready: '就绪',
    opened: '已打开',
    cancelledOpen: '已取消打开',
    cancelledSave: '已取消保存',
    newFailed: '新建失败',
    openFailed: '打开失败',
    saveFailed: '保存失败',
    switchFailed: '切换失败',
    notPackage: '当前不是 .live 包，请新建 .live 包后再保存',
    apiUnavailable: 'tiny.api 不可用',
    associatedOpened: '已从文件关联打开',
    associatedFailed: '打开关联文件失败',
    switchedTrusted: '已切换到可信模式',
    switchedSandbox: '已切换到安全模式',
    export: '导出',
    exportHtml: '导出 HTML',
    exportHtmlDesc: '静态网页，可直接打开或嵌入',
    exportPdf: '导出 PDF',
    exportPdfDesc: '矢量文档，适合打印与分享',
    exportPng: '导出 PNG',
    exportPngDesc: '2 倍高清图片，可自定义宽高',
    exporting: '正在导出…',
    exported: '已导出',
    cancelledExport: '已取消导出',
    exportFailed: '导出失败',
    exportEmpty: '当前没有可导出的内容',
    exportSize: 'PNG 尺寸',
    exportWidth: '宽度',
    exportHeight: '高度',
    exportAuto: '自动',
    exportActual: '内容实际尺寸',
    exportBg: 'PNG 背景',
    exportBgEnable: '使用背景色',
    exportBgColor: '背景色',
    exportTransparent: '透明',
  },
  'en-US': {
    trusted: 'Trusted',
    sandbox: 'Safe mode',
    trustedBadge: 'Trusted runtime',
    sandboxReady: 'Sandbox isolated',
    sandboxStarting: 'Starting safe mode',
    enterEdit: 'Edit',
    finishTitle: 'Save and exit edit mode (⌘↵ / Ctrl+Enter)',
    viewMode: 'View mode',
    editMode: 'Edit mode',
    new: 'New',
    open: 'Open .live',
    save: 'Save',
    saveTitle: 'Save (⌘S / Ctrl+S)',
    saveAs: 'Save as',
    saved: 'Saved',
    dirty: 'Unsaved changes',
    settings: 'Settings',
    back: 'Back to workspace',
    resetSettings: 'Reset settings',
    saveSettings: 'Save settings',
    ready: 'Ready',
    opened: 'Opened',
    cancelledOpen: 'Open cancelled',
    cancelledSave: 'Save cancelled',
    newFailed: 'New failed',
    openFailed: 'Open failed',
    saveFailed: 'Save failed',
    switchFailed: 'Switch failed',
    notPackage: 'Not a .live package. Create a .live package first.',
    apiUnavailable: 'tiny.api unavailable',
    associatedOpened: 'Opened via file association',
    associatedFailed: 'Failed to open associated file',
    switchedTrusted: 'Switched to trusted mode',
    switchedSandbox: 'Switched to safe mode',
    export: 'Export',
    exportHtml: 'Export HTML',
    exportHtmlDesc: 'Static page, open or embed anywhere',
    exportPdf: 'Export PDF',
    exportPdfDesc: 'Vector document for printing and sharing',
    exportPng: 'Export PNG',
    exportPngDesc: '2x high-resolution image, custom size',
    exporting: 'Exporting…',
    exported: 'Exported',
    cancelledExport: 'Export cancelled',
    exportFailed: 'Export failed',
    exportEmpty: 'Nothing to export',
    exportSize: 'PNG size',
    exportWidth: 'Width',
    exportHeight: 'Height',
    exportAuto: 'Auto',
    exportActual: 'Content size',
    exportBg: 'PNG background',
    exportBgEnable: 'Fill background',
    exportBgColor: 'Background color',
    exportTransparent: 'Transparent',
  },
} as const;

const EXPORT_ITEMS = [
  { format: 'html', titleKey: 'exportHtml', descKey: 'exportHtmlDesc' },
  { format: 'pdf', titleKey: 'exportPdf', descKey: 'exportPdfDesc' },
] as const;

const PNG_ITEM = { format: 'png', titleKey: 'exportPng', descKey: 'exportPngDesc' } as const;

type ExportWaiter = {
  resolve: (payload: ExportPayload) => void;
  reject: (error: Error) => void;
};

function toSettingsPayload(state: SettingsState): SettingsPayload {
  return {
    locale: state.locale,
    themeColor: state.themeColor,
    remotes: JSON.stringify(state.remotes),
    moduleUrls: JSON.stringify(state.moduleUrls),
    builtinLibs: JSON.stringify(state.builtinLibs),
    customLibs: JSON.stringify(state.customLibs),
    sites: JSON.stringify(state.sites),
  };
}

type ToolButtonProps = {
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  active?: boolean;
  primary?: boolean;
  onClick: () => void;
};

function ToolButton({ label, icon, disabled, active, primary, onClick }: ToolButtonProps) {
  return (
    <button
      type="button"
      className={`tool-btn${active ? ' is-active' : ''}${primary ? ' is-primary' : ''}`}
      data-tip={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
    </button>
  );
}

export default function App() {
  const { settings, locale, themeColor, defaultMode, setDefaultMode } = useAppSettings();
  const text = TEXT[locale];
  const trustedEditorRef = useRef<{ getValue: () => string } | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const settingsPageRef = useRef<SettingsPageHandle | null>(null);
  const waitersRef = useRef<Map<number, (content: string) => void>>(new Map());
  const reqIdRef = useRef(0);
  const exportWaitersRef = useRef<Map<number, ExportWaiter>>(new Map());
  const exportReqIdRef = useRef(0);
  const modeRef = useRef<Mode>(defaultMode);
  const workspaceModeRef = useRef<WorkspaceMode>('view');
  const docContentRef = useRef('');
  const savedContentRef = useRef('');
  const docMetaRef = useRef<{ name: string; path: string | null }>({ name: '未命名.live', path: null });
  const docKeyRef = useRef('draft:未命名.live');
  const sandboxUrlRef = useRef<string | null>(null);
  const sandboxReadyRef = useRef(false);
  const settingsRef = useRef<SettingsPayload>(toSettingsPayload(settings));
  settingsRef.current = toSettingsPayload(settings);
  // 编辑器历史记录按当前 .live 文件标识存入本机应用数据目录
  const historyStore = useMemo(() => createNativeHistoryStore(() => docKeyRef.current), []);
  // 签名头由 live-studio 生成并注入到站点请求
  const sitesRef = useRef(settings.sites);
  sitesRef.current = settings.sites;
  useEffect(() => installSiteFetchInterceptor(() => sitesRef.current), []);
  const editorSites = useMemo(
    () => settings.sites.map(({ host, name, capabilities }) => ({
      host,
      name,
      capabilities: capabilities ? ({ ...capabilities } as Record<string, unknown>) : undefined,
    })),
    [settings.sites],
  );

  const [view, setView] = useState<'workspace' | 'settings'>('workspace');
  const viewRef = useRef<'workspace' | 'settings'>('workspace');
  viewRef.current = view;
  const [mode, setMode] = useState<Mode>(defaultMode);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('view');
  const [trustedDocValue, setTrustedDocValue] = useState<string | undefined>(undefined);
  const [trustedDocKey, setTrustedDocKey] = useState(0);
  const [editorOpened, setEditorOpened] = useState(false);
  const [viewContent, setViewContent] = useState('');
  const [viewDocKey, setViewDocKey] = useState(0);
  const [sandboxUrl, setSandboxUrl] = useState<string | null>(null);
  const [sandboxReady, setSandboxReady] = useState(false);
  const [filePath, setFilePath] = useState<string | null>(null);
  const [fileName, setFileName] = useState('未命名.live');
  const [status, setStatus] = useState<string>(text.ready);
  const [statusSticky, setStatusSticky] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportSize, setExportSize] = useState({ width: '', height: '' });
  const [exportBg, setExportBg] = useState({ enabled: false, color: '#ffffff' });
  const [exportMeasure, setExportMeasure] = useState<{ width: number; height: number } | null>(null);
  const busyRef = useRef(false);
  const statusTimerRef = useRef<number | null>(null);
  const activeSyncTimerRef = useRef<number | null>(null);

  const api = () => (typeof window.tiny === 'undefined' ? null : window.tiny.api ?? null);

  /** 把当前文档同步给后端，供本地 MCP 的 live_get_active_document 读取 */
  const syncActiveDocument = useCallback((content?: string) => {
    const tinyApi = api();
    if (!tinyApi) return;
    const value = content ?? docContentRef.current;
    if (!value) return;
    const { name, path } = docMetaRef.current;
    void tinyApi.call('setActiveDocument', { name, path, content: value }).catch(() => {});
  }, []);

  /** 编辑过程中防抖同步，避免每次按键都跨桥传输整包内容 */
  const scheduleActiveSync = useCallback((content: string) => {
    if (activeSyncTimerRef.current !== null) window.clearTimeout(activeSyncTimerRef.current);
    activeSyncTimerRef.current = window.setTimeout(() => {
      activeSyncTimerRef.current = null;
      syncActiveDocument(content);
    }, 400);
  }, [syncActiveDocument]);

  /** 操作反馈只短暂显示，避免「已保存」等提示永久停留造成状态误导 */
  const flashStatus = useCallback((message: string, duration = 2400) => {
    if (statusTimerRef.current !== null) window.clearTimeout(statusTimerRef.current);
    setStatusSticky(false);
    setStatus(message);
    statusTimerRef.current = window.setTimeout(() => {
      statusTimerRef.current = null;
      setStatus(text.ready);
    }, duration);
  }, [text.ready]);

  /** 错误提示需要停留到下一次有效操作，避免被「未保存更改」立即覆盖 */
  const showError = useCallback((message: string) => {
    if (statusTimerRef.current !== null) window.clearTimeout(statusTimerRef.current);
    statusTimerRef.current = null;
    setStatusSticky(true);
    setStatus(message);
  }, []);

  const markDirty = useCallback((content: string) => {
    const next = content !== savedContentRef.current;
    setDirty(next);
    if (next) setStatusSticky(false);
    scheduleActiveSync(content);
  }, [scheduleActiveSync]);

  useEffect(() => () => {
    if (statusTimerRef.current !== null) window.clearTimeout(statusTimerRef.current);
    if (activeSyncTimerRef.current !== null) window.clearTimeout(activeSyncTimerRef.current);
  }, []);

  const post = useCallback((msg: HostMessage) => {
    iframeRef.current?.contentWindow?.postMessage(msg, '*');
  }, []);

  const sendSettings = useCallback((payload: SettingsPayload) => {
    post({ channel: CHANNEL, type: 'settings', ...payload });
  }, [post]);

  const syncSandbox = useCallback((editing: boolean, content?: string) => {
    if (!sandboxReadyRef.current) return;
    const { name, path } = docMetaRef.current;
    post({ channel: CHANNEL, type: 'editor-mode', editing });
    if (content !== undefined) {
      post({ channel: CHANNEL, type: 'loaded', content, name, path });
    }
  }, [post]);

  /** 保存或退出编辑后同步最新内容到预览，避免安全模式预览仍显示旧包 */
  const syncPreviewContent = useCallback((content: string) => {
    setViewContent(content);
    setViewDocKey(key => key + 1);
    if (modeRef.current === 'sandbox' && sandboxReadyRef.current) {
      post({ channel: CHANNEL, type: 'preview-content', content });
    }
  }, [post]);

  useEffect(() => {
    sendSettings(settingsRef.current);
  }, [locale, themeColor, settings.remotes, settings.moduleUrls, settings.builtinLibs, settings.customLibs, sendSettings]);

  /** viewFirst=true 时打开即进入只读查看模式；新建空包直接进入编辑模式 */
  const deliver = useCallback((content: string, path: string | null, name: string, viewFirst = true) => {
    docContentRef.current = content;
    savedContentRef.current = content;
    setDirty(false);
    docMetaRef.current = { name, path };
    docKeyRef.current = path || `draft:${name}`;
    setFilePath(path);
    setFileName(name);
    flashStatus(`${text.opened} ${name}`);
    setViewContent(content);
    setViewDocKey(key => key + 1);
    const next: WorkspaceMode = viewFirst ? 'view' : 'edit';
    workspaceModeRef.current = next;
    setWorkspaceMode(next);
    if (next === 'edit') {
      setTrustedDocValue(content);
      setTrustedDocKey(key => key + 1);
      setEditorOpened(true);
    }
    syncSandbox(next === 'edit', content);
    syncActiveDocument(content);
  }, [flashStatus, syncActiveDocument, syncSandbox, text.opened]);

  const openFromResult = useCallback((result: OpenedFile) => {
    deliver(PREFIX + result.base64, result.path, result.name, true);
  }, [deliver]);

  const handleNew = useCallback(async () => {
    setBusy(true);
    try {
      const content = await encodeLiveStorage(createStarterPackage(locale));
      deliver(content, null, locale === 'en-US' ? 'Untitled.live' : '未命名.live', false);
    } catch (err) {
      showError(`${text.newFailed}：${String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [deliver, locale, showError, text.newFailed]);

  const handleOpen = useCallback(async () => {
    const tinyApi = api();
    if (!tinyApi) return showError(text.apiUnavailable);
    setBusy(true);
    try {
      const result: OpenedFile | null = await tinyApi.call('openLiveFile');
      if (result) openFromResult(result);
      else flashStatus(text.cancelledOpen);
    } catch (err) {
      showError(`${text.openFailed}：${String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [flashStatus, openFromResult, showError, text.apiUnavailable, text.cancelledOpen, text.openFailed]);

  const requestValue = useCallback(() => new Promise<string>((resolve, reject) => {
    const requestId = ++reqIdRef.current;
    const timer = setTimeout(() => {
      waitersRef.current.delete(requestId);
      reject(new Error('Sandbox response timeout'));
    }, 5000);
    waitersRef.current.set(requestId, content => {
      clearTimeout(timer);
      resolve(content);
    });
    post({ channel: CHANNEL, type: 'request-value', requestId });
  }), [post]);

  /** 安全模式下由沙箱 iframe 生成导出快照或测量内容尺寸，宿主通过消息通道接收结果 */
  const requestSandboxExport = useCallback(
    (format: ExportCaptureFormat | 'measure', title: string, size: ExportSize = {}, background?: string) => new Promise<ExportPayload>((resolve, reject) => {
      const requestId = ++exportReqIdRef.current;
      const timer = window.setTimeout(() => {
        exportWaitersRef.current.delete(requestId);
        reject(new Error('Sandbox export timeout'));
      }, 30000);
      exportWaitersRef.current.set(requestId, {
        resolve: payload => {
          window.clearTimeout(timer);
          resolve(payload);
        },
        reject: error => {
          window.clearTimeout(timer);
          reject(error);
        },
      });
      post({
        channel: CHANNEL,
        type: 'export-request',
        requestId,
        format,
        title,
        width: normalizeExportSize(size.width),
        height: normalizeExportSize(size.height),
        background,
      });
    }),
    [post]
  );

  const readCurrentContent = useCallback(async () => {    if (workspaceModeRef.current === 'view') return docContentRef.current;
    if (modeRef.current === 'trusted') {
      return trustedEditorRef.current?.getValue() ?? docContentRef.current;
    }
    // 沙箱未就绪（尚未加载完成或当前在设置页被卸载）时没有可响应的 iframe，直接回退到已保存内容
    if (!sandboxReadyRef.current) return docContentRef.current;
    return requestValue();
  }, [requestValue]);

  const enterEdit = useCallback(() => {
    if (workspaceModeRef.current === 'edit') return;
    const content = docContentRef.current;
    workspaceModeRef.current = 'edit';
    setWorkspaceMode('edit');
    setTrustedDocValue(content);
    setEditorOpened(true);
    // 仅切换编辑态，不重发 loaded，避免重建编辑器导致活动文件回到 manifest.json
    syncSandbox(true);
  }, [syncSandbox]);

  const performSave = useCallback(async (content: string, saveAs: boolean): Promise<boolean> => {
    const tinyApi = api();
    if (!tinyApi) {
      showError(text.apiUnavailable);
      return false;
    }
    if (!content || !content.startsWith(PREFIX)) {
      showError(text.notPackage);
      return false;
    }
    const base64 = content.slice(PREFIX.length);
    const saved: SavedFile = saveAs || !filePath
      ? await tinyApi.call('saveLiveFile', { base64, name: fileName })
      : await tinyApi.call('writeLiveFile', { path: filePath, base64 });
    if (!saved) {
      flashStatus(text.cancelledSave);
      return false;
    }
    docContentRef.current = content;
    savedContentRef.current = content;
    setDirty(false);
    setFilePath(saved.path);
    setFileName(saved.name);
    docMetaRef.current = { name: saved.name, path: saved.path };
    docKeyRef.current = saved.path || `draft:${saved.name}`;
    syncActiveDocument(content);
    syncPreviewContent(content);
    post({ channel: CHANNEL, type: 'saved', content });
    flashStatus(`${text.saved} ${saved.name}`);
    return true;
  }, [filePath, fileName, flashStatus, post, showError, syncActiveDocument, syncPreviewContent, text.apiUnavailable, text.cancelledSave, text.notPackage, text.saved]);

  const performExitEdit = useCallback((content: string) => {
    docContentRef.current = content;
    syncActiveDocument(content);
    syncPreviewContent(content);
    workspaceModeRef.current = 'view';
    setWorkspaceMode('view');
    syncSandbox(false);
  }, [syncActiveDocument, syncPreviewContent, syncSandbox]);

  const handleSave = useCallback(async (saveAs: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const content = await readCurrentContent();
      await performSave(content, saveAs);
    } catch (err) {
      showError(`${text.saveFailed}：${String(err)}`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [performSave, readCurrentContent, showError, text.saveFailed]);

  /** 顶栏「勾」/ ⌘↵：有改动先保存，成功后再退出编辑回到预览 */
  const handleFinish = useCallback(async () => {
    if (workspaceModeRef.current === 'view' || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const content = await readCurrentContent();
      if (content !== docContentRef.current) {
        const ok = await performSave(content, false);
        if (!ok) return;
      }
      performExitEdit(content);
    } catch (err) {
      showError(`${text.saveFailed}：${String(err)}`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [performExitEdit, performSave, readCurrentContent, showError, text.saveFailed]);

  /** 导出当前渲染结果为 HTML / PDF / PNG；查看与编辑模式共用 */
  const handleExport = useCallback(async (format: ExportFormat) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setExportOpen(false);
    flashStatus(text.exporting, 15000);
    try {
      const tinyApi = api();
      if (!tinyApi) throw new Error(text.apiUnavailable);
      const rawName = docMetaRef.current.name || 'live-component';
      const title = rawName.replace(/\.live$/i, '') || 'live-component';
      const editing = workspaceModeRef.current === 'edit';
      // 只有 PNG 支持自定义尺寸；HTML 与 PDF 始终按内容实际尺寸导出
      const pngSize: ExportSize = {
        width: normalizeExportSize(Number(exportSize.width)),
        height: normalizeExportSize(Number(exportSize.height)),
      };
      const capture = async (kind: ExportCaptureFormat, size: ExportSize = {}, background?: string): Promise<ExportPayload> => {
        if (modeRef.current === 'trusted') {
          const root = findLiveRoot(editing);
          if (!root) throw new Error(text.exportEmpty);
          return captureExport(root, kind, { title, lang: locale, size, background });
        }
        if (!sandboxReadyRef.current) throw new Error(text.exportEmpty);
        return requestSandboxExport(kind, title, size, background);
      };
      if (format === 'html') {
        const payload = await capture('html');
        const saved = await tinyApi.call('saveExportFile', {
          name: `${title}.html`,
          ext: 'html',
          content: payload.format === 'html' ? payload.content : '',
        });
        if (!saved) return flashStatus(text.cancelledExport);
        flashStatus(`${text.exported} ${saved.name}`);
        return;
      }
      if (format === 'png') {
        // 默认透明背景；勾选「使用背景色」时按所选颜色填充
        const pngBackground = exportBg.enabled ? exportBg.color : 'transparent';
        const payload = await capture('png', pngSize, pngBackground);
        const saved = await tinyApi.call('saveExportFile', {
          name: `${title}.png`,
          ext: 'png',
          base64: payload.format === 'png' ? payload.base64 : '',
        });
        if (!saved) return flashStatus(text.cancelledExport);
        flashStatus(`${text.exported} ${saved.name}`);
        return;
      }
      // PDF：交给隐藏导出窗口（尺寸 = 内容实际尺寸）调用原生 printToPDF 输出矢量 PDF；
      // 隐藏窗口不可用或失败时回退为 PNG 嵌入单页 PDF
      const htmlPayload = await capture('html');
      const html = htmlPayload.format === 'html' ? htmlPayload.content : '';
      const path: string | null = await tinyApi.call('pickExportPath', { name: `${title}.pdf`, ext: 'pdf' });
      if (!path) return flashStatus(text.cancelledExport);
      try {
        await printExportHtmlToPdf(html, path, { width: htmlPayload.width, height: htmlPayload.height });
        flashStatus(`${text.exported} ${path.split(/[\\/]/).pop() || `${title}.pdf`}`);
      } catch (printErr) {
        window.tiny?.log(`[export] printToPDF failed, fallback to raster pdf: ${String(printErr)}`);
        const pngPayload = await capture('png');
        const base64 = pngPayload.format === 'png' ? pngPayload.base64 : '';
        const pdfBase64 = await renderExportPdfFromPng(base64, pngPayload.width, pngPayload.height);
        const saved = await tinyApi.call('saveExportFile', {
          name: `${title}.pdf`,
          ext: 'pdf',
          base64: pdfBase64,
          path,
        });
        if (!saved) return flashStatus(text.cancelledExport);
        flashStatus(`${text.exported} ${saved.name}`);
      }
    } catch (err) {
      showError(`${text.exportFailed}：${String(err)}`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [exportBg, exportSize, flashStatus, locale, requestSandboxExport, showError, text]);

  /** 打开导出菜单时测量当前窗口下内容的实际宽高，作为导出尺寸的默认值展示 */
  const measureExportForMenu = useCallback(async () => {
    try {
      if (modeRef.current === 'trusted') {
        const root = findLiveRoot(workspaceModeRef.current === 'edit');
        setExportMeasure(root ? measureExportSize(root) : null);
        return;
      }
      if (!sandboxReadyRef.current) {
        setExportMeasure(null);
        return;
      }
      const payload = await requestSandboxExport('measure', '');
      setExportMeasure(payload.format === 'measure' ? { width: payload.width, height: payload.height } : null);
    } catch {
      setExportMeasure(null);
    }
  }, [requestSandboxExport]);

  const loadPendingFiles = useCallback(async () => {
    const tinyApi = api();
    if (!tinyApi) return;
    try {
      const paths: string[] = await tinyApi.call('takeOpenedFiles');
      if (!paths || !paths.length) return;
      setBusy(true);
      for (const path of paths) {
        const result: OpenedFile | null = await tinyApi.call('readLiveFile', { path });
        if (result) openFromResult(result);
      }
      flashStatus(`${text.associatedOpened} ${paths.length} 个 .live 文件`);
    } catch (err) {
      showError(`${text.associatedFailed}：${String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [flashStatus, openFromResult, showError, text.associatedFailed, text.associatedOpened]);

  const ensureSandboxUrl = useCallback(async () => {
    if (sandboxUrlRef.current) return sandboxUrlRef.current;
    const tinyApi = api();
    if (!tinyApi) throw new Error('tiny.api unavailable');
    const url: string = await tinyApi.call('getSandboxUrl');
    sandboxUrlRef.current = url;
    setSandboxUrl(url);
    return url;
  }, []);

  const switchMode = useCallback(async (next: Mode) => {
    if (next === modeRef.current || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      // 设置页展示时编辑器 / 沙箱 iframe 已卸载，直接切换模式，避免等待无响应的内容读取
      const inSettingsView = viewRef.current === 'settings';
      const content = inSettingsView ? docContentRef.current : await readCurrentContent();
      if (!inSettingsView) {
        docContentRef.current = content;
        syncPreviewContent(content);
      }
      if (next === 'sandbox') await ensureSandboxUrl();
      sandboxReadyRef.current = false;
      setSandboxReady(false);
      modeRef.current = next;
      setMode(next);
      // 顶栏切换同时更新「默认运行模式」，避免设置页显示与当前模式不一致
      setDefaultMode(next);
      if (next === 'trusted') {
        if (workspaceModeRef.current === 'edit') {
          setTrustedDocValue(content);
          setEditorOpened(true);
        }
        flashStatus(text.switchedTrusted);
      } else {
        flashStatus(text.switchedSandbox);
      }
    } catch (err) {
      showError(`${text.switchFailed}：${String(err)}`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [ensureSandboxUrl, flashStatus, readCurrentContent, setDefaultMode, showError, syncPreviewContent, text.switchFailed, text.switchedSandbox, text.switchedTrusted]);

  // 设置页修改默认模式时立即按新模式进入；与当前模式一致时跳过（避免顶栏切换后被重复覆盖）
  useEffect(() => {
    if (defaultMode === modeRef.current) return;
    modeRef.current = defaultMode;
    setMode(defaultMode);
    if (defaultMode === 'sandbox') {
      void ensureSandboxUrl().catch(err => window.tiny?.log(`[sandbox] init failed: ${String(err)}`));
    }
  }, [defaultMode, ensureSandboxUrl]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (!isSandboxMessage(event.data)) {
        if ((event.data as { type?: string } | null)?.type === 'history-request') {
          void window.tiny?.log('[history] rejected invalid sandbox history-request');
        }
        return;
      }
      const msg = event.data;
      if (msg.type === 'ready') {
        sandboxReadyRef.current = true;
        setSandboxReady(true);
        sendSettings(settingsRef.current);
        void window.tiny?.log(`[sandbox] ready tinyPresent=${msg.tinyPresent}`);
        post({ channel: CHANNEL, type: 'editor-mode', editing: workspaceModeRef.current === 'edit' });
        const { name, path } = docMetaRef.current;
        if (docContentRef.current) {
          post({ channel: CHANNEL, type: 'loaded', content: docContentRef.current, name, path });
          post({ channel: CHANNEL, type: 'saved', content: savedContentRef.current });
        }
      } else if (msg.type === 'value') {
        waitersRef.current.get(msg.requestId)?.(msg.content);
        waitersRef.current.delete(msg.requestId);
      } else if (msg.type === 'dirty') {
        setDirty(msg.dirty);
        if (msg.dirty) setStatusSticky(false);
      } else if (msg.type === 'shortcut') {
        if (msg.action === 'save') void handleSave(false);
        else void handleFinish();
      } else if (msg.type === 'clipboard-read') {
        void readNativeClipboardText().then(
          text => post({ channel: CHANNEL, type: 'clipboard-response', requestId: msg.requestId, ok: true, text }),
          err => post({ channel: CHANNEL, type: 'clipboard-response', requestId: msg.requestId, ok: false, error: String(err) }),
        );
      } else if (msg.type === 'clipboard-write') {
        void writeNativeClipboardText(msg.text).then(
          () => post({ channel: CHANNEL, type: 'clipboard-response', requestId: msg.requestId, ok: true }),
          err => post({ channel: CHANNEL, type: 'clipboard-response', requestId: msg.requestId, ok: false, error: String(err) }),
        );
      } else if (msg.type === 'export-response') {
        const waiter = exportWaitersRef.current.get(msg.requestId);
        if (!waiter) return;
        exportWaitersRef.current.delete(msg.requestId);
        const width = msg.width ?? 1;
        const height = msg.height ?? 1;
        if (msg.ok && msg.format === 'html' && typeof msg.content === 'string') {
          waiter.resolve({ format: 'html', content: msg.content, width, height });
        } else if (msg.ok && msg.format === 'png' && typeof msg.base64 === 'string') {
          waiter.resolve({ format: 'png', base64: msg.base64, width, height });
        } else if (msg.ok && msg.format === undefined && msg.width !== undefined && msg.height !== undefined) {
          waiter.resolve({ format: 'measure', width: msg.width, height: msg.height });
        } else {
          waiter.reject(new Error(msg.error || 'sandbox export failed'));
        }
      } else if (msg.type === 'history-request') {
        const run = async () => {
          switch (msg.method) {
            case 'list': return historyStore.list(msg.scope);
            case 'get': return historyStore.get(msg.scope, msg.id || '');
            case 'append': return historyStore.append(msg.scope, msg.record || {});
            case 'remove': return historyStore.remove(msg.scope, msg.id || '');
            case 'clear': return historyStore.clear(msg.scope);
          }
        };
        void run().then(
          result => post({ channel: CHANNEL, type: 'history-response', requestId: msg.requestId, ok: true, result }),
          err => post({ channel: CHANNEL, type: 'history-response', requestId: msg.requestId, ok: false, error: String(err) }),
        );
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [handleFinish, handleSave, historyStore, post, sendSettings]);

  // 宿主快捷键：⌘S / Ctrl+S 保存，⌘↵ / Ctrl+Enter 保存并完成编辑
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 's') {
        event.preventDefault();
        void handleSave(false);
      } else if (key === 'enter') {
        event.preventDefault();
        void handleFinish();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [handleFinish, handleSave]);

  // 导出菜单：点击菜单外区域或按 Esc 关闭
  useEffect(() => {
    if (!exportOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.('.export-menu-anchor')) return;
      setExportOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExportOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [exportOpen]);

  useEffect(() => {
    if (!docContentRef.current) void handleNew();
    // 预热沙箱静态服务，切换到安全模式时可立即加载
    void ensureSandboxUrl().catch(err => window.tiny?.log(`[sandbox] init failed: ${String(err)}`));
    const tinyApi = api();
    if (!tinyApi) return;
    const off = tinyApi.on?.('files-opened', () => { void loadPendingFiles(); });
    void loadPendingFiles();
    return () => off?.();
  }, [ensureSandboxUrl, handleNew, loadPendingFiles]);

  const inSettings = view === 'settings';

  useEffect(() => {
    if (inSettings) setExportOpen(false);
  }, [inSettings]);

  return (
    <div className="studio" style={{ '--theme-color': themeColor } as CSSProperties}>
      <header className="toolbar" data-tiny-drag>
        <div className="toolbar-identity">
          <span className="app-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <rect x="1" y="1" width="22" height="22" rx="6" fill="#1d1d1f" stroke="rgba(128,128,128,0.35)" />
              <path d="M14 5.4h1.7l-2 5h4.5L10.9 18.6l1.6-6.2H8.4L14 5.4z" fill="#22c3e6" />
            </svg>
          </span>
          <span className="doc-title" title={filePath || fileName}>{fileName}</span>
        </div>

        <div className="toolbar-center" data-tiny-nodrag>
          <div className="mode-segment" role="group" aria-label={text.trusted}>
            <ToolButton
              label={text.trusted}
              icon={<ThunderboltOutlined />}
              active={mode === 'trusted'}
              disabled={busy}
              onClick={() => void switchMode('trusted')}
            />
            <ToolButton
              label={text.sandbox}
              icon={<SafetyCertificateOutlined />}
              active={mode === 'sandbox'}
              disabled={busy}
              onClick={() => void switchMode('sandbox')}
            />
          </div>
        </div>

        <div className="toolbar-actions" data-tiny-nodrag>
          {inSettings ? (
            <>
              <ToolButton label={text.resetSettings} icon={<UndoOutlined />} onClick={() => settingsPageRef.current?.reset()} />
              <ToolButton label={text.saveSettings} icon={<SaveOutlined />} primary onClick={() => settingsPageRef.current?.save()} />
            </>
          ) : (
            <>
              <ToolButton label={text.new} icon={<PlusOutlined />} disabled={busy} onClick={() => void handleNew()} />
              <ToolButton label={text.open} icon={<FolderOpenOutlined />} disabled={busy} onClick={() => void handleOpen()} />
              <span className="toolbar-divider" />
              {workspaceMode === 'view' && (
                <ToolButton
                  label={text.enterEdit}
                  icon={<EditOutlined />}
                  disabled={busy}
                  onClick={() => void enterEdit()}
                />
              )}
              {workspaceMode === 'edit' && (
                <>
                  <ToolButton label={text.saveTitle} icon={<SaveOutlined />} disabled={busy} onClick={() => void handleSave(false)} />
                  <ToolButton label={text.saveAs} icon={<FileAddOutlined />} disabled={busy} onClick={() => void handleSave(true)} />
                  <ToolButton
                    label={text.finishTitle}
                    icon={<SwapOutlined />}
                    disabled={busy}
                    onClick={() => void handleFinish()}
                  />
                </>
              )}
              <div className={`export-menu-anchor${exportOpen ? ' is-open' : ''}`}>
                <ToolButton
                  label={text.export}
                  icon={<ExportOutlined />}
                  disabled={busy || (mode === 'sandbox' && !sandboxReady)}
                  active={exportOpen}
                  onClick={() => {
                    setExportOpen(open => {
                      const next = !open;
                      if (next) void measureExportForMenu();
                      return next;
                    });
                  }}
                />
                {exportOpen && (
                  <div className="export-menu" role="menu" aria-label={text.export}>
                    {EXPORT_ITEMS.map(item => (
                      <button
                        key={item.format}
                        type="button"
                        role="menuitem"
                        className="export-menu-item"
                        onClick={() => void handleExport(item.format)}
                      >
                        <span className="export-menu-item-main">
                          <span className="export-menu-item-title">{text[item.titleKey]}</span>
                          <span className="export-menu-item-desc">{text[item.descKey]}</span>
                        </span>
                        <span className="export-menu-item-ext">.{item.format}</span>
                      </button>
                    ))}
                    <div className="export-png-group">
                      <button
                        type="button"
                        role="menuitem"
                        className="export-menu-item"
                        onClick={() => void handleExport(PNG_ITEM.format)}
                      >
                        <span className="export-menu-item-main">
                          <span className="export-menu-item-title">{text[PNG_ITEM.titleKey]}</span>
                          <span className="export-menu-item-desc">{text[PNG_ITEM.descKey]}</span>
                        </span>
                        <span className="export-menu-item-ext">.{PNG_ITEM.format}</span>
                      </button>
                      <div className="export-size">
                        <div className="export-size-head">
                          <span className="export-size-title">{text.exportSize}</span>
                          <span className="export-size-actual">
                            {exportMeasure
                              ? `${text.exportActual} ${exportMeasure.width} × ${exportMeasure.height}`
                              : text.exportAuto}
                          </span>
                        </div>
                        <div className="export-size-fields">
                          <label className="export-size-field">
                            <span>{text.exportWidth}</span>
                            <input
                              type="number"
                              min={1}
                              max={10000}
                              inputMode="numeric"
                              value={exportSize.width}
                              placeholder={exportMeasure ? String(exportMeasure.width) : text.exportAuto}
                              onChange={event => setExportSize(prev => ({ ...prev, width: event.target.value }))}
                            />
                          </label>
                          <span className="export-size-times" aria-hidden="true">×</span>
                          <label className="export-size-field">
                            <span>{text.exportHeight}</span>
                            <input
                              type="number"
                              min={1}
                              max={10000}
                              inputMode="numeric"
                              value={exportSize.height}
                              placeholder={exportMeasure ? String(exportMeasure.height) : text.exportAuto}
                              onChange={event => setExportSize(prev => ({ ...prev, height: event.target.value }))}
                            />
                          </label>
                        </div>
                      </div>
                      <div className="export-bg">
                        <div className="export-bg-head">
                          <span className="export-size-title">{text.exportBg}</span>
                          <span className="export-size-actual">
                            {exportBg.enabled ? exportBg.color.toUpperCase() : text.exportTransparent}
                          </span>
                        </div>
                        <div className="export-bg-row">
                          <label className="export-bg-check">
                            <input
                              type="checkbox"
                              checked={exportBg.enabled}
                              onChange={event => setExportBg(prev => ({ ...prev, enabled: event.target.checked }))}
                            />
                            <span>{text.exportBgEnable}</span>
                          </label>
                          <input
                            type="color"
                            className="export-bg-picker"
                            value={exportBg.color}
                            disabled={!exportBg.enabled}
                            aria-label={text.exportBgColor}
                            title={text.exportBgColor}
                            onChange={event => setExportBg(prev => ({ ...prev, color: event.target.value }))}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
          <span className="toolbar-divider" />
          <ToolButton
            label={inSettings ? text.back : text.settings}
            icon={<SettingOutlined />}
            active={inSettings}
            onClick={() => setView(inSettings ? 'workspace' : 'settings')}
          />
        </div>
      </header>

      <main className={`workspace${inSettings ? ' is-settings' : ''}${view === 'workspace' && workspaceMode === 'view' ? ' is-view' : ''}`}>
        {inSettings ? (
          <SettingsPage ref={settingsPageRef} />
        ) : mode === 'trusted' ? (
          <>
            {editorOpened && trustedDocValue !== undefined && (
              <LiveComponentEditor
                key={trustedDocKey}
                ref={trustedEditorRef}
                defaultValue={trustedDocValue}
                defaultMod="mix"
                history={historyStore}
                sites={editorSites.length ? editorSites : undefined}
                siteActionsOpen={false}
                onChange={markDirty}
                renderModal={renderKneModal}
                className={`editor-host${workspaceMode === 'edit' ? '' : ' is-hidden'}`}
              />
            )}
            {workspaceMode === 'view' && (
              <div className="viewer-host">
                <LiveComponentView key={viewDocKey} content={viewContent} />
              </div>
            )}
          </>
        ) : (
          sandboxUrl ? (
            <iframe
              ref={iframeRef}
              className="sandbox-frame"
              src={sandboxUrl}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              title="Live Studio Sandbox"
            />
          ) : null
        )}
      </main>

      <footer className="statusbar">
        <span className="status-item">
          <span className={`status-dot${busy || (dirty && !statusSticky) ? ' is-busy' : ''}`} />
          <span className="status-text" title={statusSticky ? status : dirty ? text.dirty : status}>
            {statusSticky ? status : dirty ? text.dirty : status}
          </span>
        </span>
        <span className="status-right">
          <span className={`status-badge ${mode === 'sandbox' && sandboxReady ? 'ready' : ''}`}>
            <span className="badge-dot" />
            {mode === 'trusted' ? text.trustedBadge : sandboxReady ? text.sandboxReady : text.sandboxStarting}
          </span>
          {!inSettings && <span className="status-mode">{workspaceMode === 'edit' ? text.editMode : text.viewMode}</span>}
        </span>
      </footer>
    </div>
  );
}
