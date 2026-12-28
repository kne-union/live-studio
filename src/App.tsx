import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import LiveComponentEditor from '@kne/live-component-editor';
import { createEmptyPackage, encodeLiveStorage } from '@kne/live-package';
import '@kne/live-package/dist/index.css';
import '@kne/live-component-editor/dist/index.css';
import { useAppSettings, type Mode, type SettingsState } from './app-settings';
import SettingsPage from './settings-page';
import { CHANNEL, isSandboxMessage, type HostMessage, type SettingsPayload } from './protocol';
import './App.css';

const PREFIX = 'LIVEPKG1:';

type OpenedFile = { path: string; name: string; base64: string };
type SavedFile = { path: string; name: string } | null;

const TEXT = {
  'zh-CN': {
    trusted: '可信模式',
    sandbox: 'iframe 安全模式',
    trustedBadge: '可信运行环境',
    sandboxReady: '沙箱隔离',
    sandboxStarting: '沙箱启动中',
    new: '新建',
    open: '打开 .live',
    save: '保存',
    saveAs: '另存为',
    settings: '设置',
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
    switchedSandbox: '已切换到 iframe 安全模式',
  },
  'en-US': {
    trusted: 'Trusted',
    sandbox: 'Sandbox iframe',
    trustedBadge: 'Trusted runtime',
    sandboxReady: 'Sandbox isolated',
    sandboxStarting: 'Starting sandbox',
    new: 'New',
    open: 'Open .live',
    save: 'Save',
    saveAs: 'Save as',
    settings: 'Settings',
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
    switchedSandbox: 'Switched to sandbox iframe mode',
  },
} as const;

function toSettingsPayload(state: SettingsState): SettingsPayload {
  return {
    locale: state.locale,
    themeColor: state.themeColor,
    remotes: JSON.stringify(state.remotes),
    moduleUrls: JSON.stringify(state.moduleUrls),
    builtinLibs: JSON.stringify(state.builtinLibs),
    customLibs: JSON.stringify(state.customLibs),
  };
}

export default function App() {
  const { settings, locale, themeColor, defaultMode } = useAppSettings();
  const text = TEXT[locale];
  const trustedEditorRef = useRef<{ getValue: () => string } | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const waitersRef = useRef<Map<number, (content: string) => void>>(new Map());
  const reqIdRef = useRef(0);
  const modeRef = useRef<Mode>(defaultMode);
  const docContentRef = useRef('');
  const docMetaRef = useRef<{ name: string; path: string | null }>({ name: '未命名.live', path: null });
  const sandboxUrlRef = useRef<string | null>(null);
  const sandboxReadyRef = useRef(false);
  const settingsRef = useRef<SettingsPayload>(toSettingsPayload(settings));
  settingsRef.current = toSettingsPayload(settings);

  const [view, setView] = useState<'workspace' | 'settings'>('workspace');
  const [mode, setMode] = useState<Mode>(defaultMode);
  const [trustedDocValue, setTrustedDocValue] = useState<string | undefined>(undefined);
  const [trustedDocKey, setTrustedDocKey] = useState(0);
  const [sandboxUrl, setSandboxUrl] = useState<string | null>(null);
  const [sandboxReady, setSandboxReady] = useState(false);
  const [filePath, setFilePath] = useState<string | null>(null);
  const [fileName, setFileName] = useState('未命名.live');
  const [status, setStatus] = useState<string>(text.ready);
  const [busy, setBusy] = useState(false);

  const api = () => (typeof window.tiny === 'undefined' ? null : window.tiny.api ?? null);

  const post = useCallback((msg: HostMessage) => {
    iframeRef.current?.contentWindow?.postMessage(msg, '*');
  }, []);

  const sendSettings = useCallback((payload: SettingsPayload) => {
    post({ channel: CHANNEL, type: 'settings', ...payload });
  }, [post]);

  useEffect(() => {
    sendSettings(settingsRef.current);
  }, [locale, themeColor, settings.remotes, settings.moduleUrls, settings.builtinLibs, settings.customLibs, sendSettings]);

  const deliver = useCallback((content: string, path: string | null, name: string) => {
    docContentRef.current = content;
    docMetaRef.current = { name, path };
    setFilePath(path);
    setFileName(name);
    setStatus(`${text.opened} ${name}`);
    if (modeRef.current === 'trusted') {
      setTrustedDocValue(content);
      setTrustedDocKey(key => key + 1);
    } else if (sandboxReadyRef.current) {
      post({ channel: CHANNEL, type: 'loaded', content, name, path });
    }
  }, [post, text.opened]);

  const openFromResult = useCallback((result: OpenedFile) => {
    deliver(PREFIX + result.base64, result.path, result.name);
  }, [deliver]);

  const handleNew = useCallback(async () => {
    setBusy(true);
    try {
      const content = await encodeLiveStorage(createEmptyPackage());
      deliver(content, null, '未命名.live');
    } catch (err) {
      setStatus(`${text.newFailed}：${String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [deliver, text.newFailed]);

  const handleOpen = useCallback(async () => {
    const tinyApi = api();
    if (!tinyApi) return setStatus(text.apiUnavailable);
    setBusy(true);
    try {
      const result: OpenedFile | null = await tinyApi.call('openLiveFile');
      if (result) openFromResult(result);
      else setStatus(text.cancelledOpen);
    } catch (err) {
      setStatus(`${text.openFailed}：${String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [openFromResult, text.apiUnavailable, text.cancelledOpen, text.openFailed]);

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

  const readCurrentContent = useCallback(async () => {
    if (modeRef.current === 'trusted') {
      return trustedEditorRef.current?.getValue() ?? docContentRef.current;
    }
    return requestValue();
  }, [requestValue]);

  const handleSave = useCallback(async (saveAs: boolean) => {
    const tinyApi = api();
    if (!tinyApi) return setStatus(text.apiUnavailable);
    setBusy(true);
    try {
      const content = await readCurrentContent();
      docContentRef.current = content;
      if (!content || !content.startsWith(PREFIX)) {
        return setStatus(text.notPackage);
      }
      const base64 = content.slice(PREFIX.length);
      const saved: SavedFile = saveAs || !filePath
        ? await tinyApi.call('saveLiveFile', { base64, name: fileName })
        : await tinyApi.call('writeLiveFile', { path: filePath, base64 });
      if (saved) {
        setFilePath(saved.path);
        setFileName(saved.name);
        docMetaRef.current = { name: saved.name, path: saved.path };
        setStatus(`${text.opened} ${saved.name}`);
      } else {
        setStatus(text.cancelledSave);
      }
    } catch (err) {
      setStatus(`${text.saveFailed}：${String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [filePath, fileName, readCurrentContent, text.apiUnavailable, text.cancelledSave, text.notPackage, text.opened, text.saveFailed]);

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
      setStatus(`${text.associatedOpened} ${paths.length} 个 .live 文件`);
    } catch (err) {
      setStatus(`${text.associatedFailed}：${String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [openFromResult, text.associatedFailed, text.associatedOpened]);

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
    if (next === modeRef.current) return;
    setBusy(true);
    try {
      const content = await readCurrentContent();
      docContentRef.current = content;
      if (next === 'sandbox') await ensureSandboxUrl();
      sandboxReadyRef.current = false;
      setSandboxReady(false);
      modeRef.current = next;
      setMode(next);
      if (next === 'trusted') {
        setTrustedDocValue(content);
        setTrustedDocKey(key => key + 1);
        setStatus(text.switchedTrusted);
      } else {
        setStatus(text.switchedSandbox);
      }
    } catch (err) {
      setStatus(`${text.switchFailed}：${String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [ensureSandboxUrl, readCurrentContent, text.switchedSandbox, text.switchedTrusted, text.switchFailed]);

  // 设置页修改默认模式时立即按新模式进入
  useEffect(() => {
    modeRef.current = defaultMode;
    setMode(defaultMode);
    if (defaultMode === 'sandbox') {
      void ensureSandboxUrl().catch(err => window.tiny?.log(`[sandbox] init failed: ${String(err)}`));
    }
  }, [defaultMode, ensureSandboxUrl]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow || !isSandboxMessage(event.data)) return;
      const msg = event.data;
      if (msg.type === 'ready') {
        sandboxReadyRef.current = true;
        setSandboxReady(true);
        sendSettings(settingsRef.current);
        void window.tiny?.log(`[sandbox] ready tinyPresent=${msg.tinyPresent}`);
        const { name, path } = docMetaRef.current;
        if (docContentRef.current) {
          post({ channel: CHANNEL, type: 'loaded', content: docContentRef.current, name, path });
        }
      } else if (msg.type === 'value') {
        waitersRef.current.get(msg.requestId)?.(msg.content);
        waitersRef.current.delete(msg.requestId);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [post, sendSettings]);

  useEffect(() => {
    if (!docContentRef.current) void handleNew();
    // 预热沙箱静态服务，切换到 iframe 安全模式时可立即加载
    void ensureSandboxUrl().catch(err => window.tiny?.log(`[sandbox] init failed: ${String(err)}`));
    const tinyApi = api();
    if (!tinyApi) return;
    const off = tinyApi.on?.('files-opened', () => { void loadPendingFiles(); });
    void loadPendingFiles();
    return () => off?.();
  }, [ensureSandboxUrl, handleNew, loadPendingFiles]);

  return (
    <div className="studio" style={{ '--theme-color': themeColor } as CSSProperties}>
      <header className="toolbar">
        <span className="brand">Live Studio</span>
        <div className="mode-switch">
          <button
            type="button"
            className={mode === 'trusted' ? 'active' : ''}
            disabled={busy}
            onClick={() => void switchMode('trusted')}
          >
            {text.trusted}
          </button>
          <button
            type="button"
            className={mode === 'sandbox' ? 'active' : ''}
            disabled={busy}
            onClick={() => void switchMode('sandbox')}
          >
            {text.sandbox}
          </button>
        </div>
        <span className={`mode-badge ${mode === 'sandbox' && sandboxReady ? 'ready' : ''}`}>
          {mode === 'trusted' ? text.trustedBadge : sandboxReady ? text.sandboxReady : text.sandboxStarting}
        </span>
        <span className="file-name" title={filePath || ''}>{fileName}</span>
        <div className="actions">
          <button type="button" disabled={busy} onClick={() => void handleNew()}>{text.new}</button>
          <button type="button" disabled={busy} onClick={() => void handleOpen()}>{text.open}</button>
          <button type="button" disabled={busy} onClick={() => void handleSave(false)}>{text.save}</button>
          <button type="button" disabled={busy} onClick={() => void handleSave(true)}>{text.saveAs}</button>
          <button type="button" className="settings-button" onClick={() => setView(view === 'settings' ? 'workspace' : 'settings')}>
            {text.settings}
          </button>
        </div>
        <span className="status">{status}</span>
      </header>
      <main className="workspace">
        {view === 'settings' ? (
          <SettingsPage onBack={() => setView('workspace')} />
        ) : mode === 'trusted' ? (
          <LiveComponentEditor
            key={trustedDocKey}
            ref={trustedEditorRef}
            defaultValue={trustedDocValue}
            defaultMod="mix"
            className="editor-host"
          />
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
    </div>
  );
}
