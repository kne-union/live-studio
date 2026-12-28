import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  CheckOutlined,
  EditOutlined,
  ExportOutlined,
  FileAddOutlined,
  FolderOpenOutlined,
  SafetyCertificateOutlined,
  SaveOutlined,
  SettingOutlined,
  ThunderboltOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import LiveComponentEditor from '@kne/live-component-editor';
import LiveComponentView from '@kne/live-component-view';
import { createEmptyPackage, encodeLiveStorage } from '@kne/live-package';
import '@kne/live-package/dist/index.css';
import '@kne/live-component-editor/dist/index.css';
import { useAppSettings, type Mode, type SettingsState } from './app-settings';
import SettingsPage, { type SettingsPageHandle } from './settings-page';
import { CHANNEL, isSandboxMessage, type HostMessage, type SettingsPayload } from './protocol';
import { createNativeHistoryStore } from './history-store';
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
    exitEdit: '完成',
    viewMode: '查看模式',
    editMode: '编辑模式',
    new: '新建',
    open: '打开 .live',
    save: '保存',
    saveAs: '另存为',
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
  },
  'en-US': {
    trusted: 'Trusted',
    sandbox: 'Safe mode',
    trustedBadge: 'Trusted runtime',
    sandboxReady: 'Sandbox isolated',
    sandboxStarting: 'Starting safe mode',
    enterEdit: 'Edit',
    exitEdit: 'Done',
    viewMode: 'View mode',
    editMode: 'Edit mode',
    new: 'New',
    open: 'Open .live',
    save: 'Save',
    saveAs: 'Save as',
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
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
    </button>
  );
}

export default function App() {
  const { settings, locale, themeColor, defaultMode } = useAppSettings();
  const text = TEXT[locale];
  const trustedEditorRef = useRef<{ getValue: () => string } | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const settingsPageRef = useRef<SettingsPageHandle | null>(null);
  const waitersRef = useRef<Map<number, (content: string) => void>>(new Map());
  const reqIdRef = useRef(0);
  const modeRef = useRef<Mode>(defaultMode);
  const workspaceModeRef = useRef<WorkspaceMode>('view');
  const docContentRef = useRef('');
  const docMetaRef = useRef<{ name: string; path: string | null }>({ name: '未命名.live', path: null });
  const docKeyRef = useRef('draft:未命名.live');
  const sandboxUrlRef = useRef<string | null>(null);
  const sandboxReadyRef = useRef(false);
  const settingsRef = useRef<SettingsPayload>(toSettingsPayload(settings));
  settingsRef.current = toSettingsPayload(settings);
  // 编辑器历史记录按当前 .live 文件标识存入本机应用数据目录
  const historyStore = useMemo(() => createNativeHistoryStore(() => docKeyRef.current), []);

  const [view, setView] = useState<'workspace' | 'settings'>('workspace');
  const [mode, setMode] = useState<Mode>(defaultMode);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('view');
  const [trustedDocValue, setTrustedDocValue] = useState<string | undefined>(undefined);
  const [trustedDocKey, setTrustedDocKey] = useState(0);
  const [viewContent, setViewContent] = useState('');
  const [viewDocKey, setViewDocKey] = useState(0);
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

  const syncSandbox = useCallback((editing: boolean, content?: string) => {
    if (!sandboxReadyRef.current) return;
    const { name, path } = docMetaRef.current;
    post({ channel: CHANNEL, type: 'editor-mode', editing });
    if (content !== undefined) {
      post({ channel: CHANNEL, type: 'loaded', content, name, path });
    }
  }, [post]);

  useEffect(() => {
    sendSettings(settingsRef.current);
  }, [locale, themeColor, settings.remotes, settings.moduleUrls, settings.builtinLibs, settings.customLibs, sendSettings]);

  /** viewFirst=true 时打开即进入只读查看模式；新建空包直接进入编辑模式 */
  const deliver = useCallback((content: string, path: string | null, name: string, viewFirst = true) => {
    docContentRef.current = content;
    docMetaRef.current = { name, path };
    docKeyRef.current = path || `draft:${name}`;
    setFilePath(path);
    setFileName(name);
    setStatus(`${text.opened} ${name}`);
    setViewContent(content);
    setViewDocKey(key => key + 1);
    const next: WorkspaceMode = viewFirst ? 'view' : 'edit';
    workspaceModeRef.current = next;
    setWorkspaceMode(next);
    if (next === 'edit') {
      setTrustedDocValue(content);
      setTrustedDocKey(key => key + 1);
    }
    syncSandbox(next === 'edit', content);
  }, [syncSandbox, text.opened]);

  const openFromResult = useCallback((result: OpenedFile) => {
    deliver(PREFIX + result.base64, result.path, result.name, true);
  }, [deliver]);

  const handleNew = useCallback(async () => {
    setBusy(true);
    try {
      const content = await encodeLiveStorage(createEmptyPackage());
      deliver(content, null, '未命名.live', false);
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
    if (workspaceModeRef.current === 'view') return docContentRef.current;
    if (modeRef.current === 'trusted') {
      return trustedEditorRef.current?.getValue() ?? docContentRef.current;
    }
    return requestValue();
  }, [requestValue]);

  const enterEdit = useCallback(() => {
    if (workspaceModeRef.current === 'edit') return;
    const content = docContentRef.current;
    workspaceModeRef.current = 'edit';
    setWorkspaceMode('edit');
    setTrustedDocValue(content);
    setTrustedDocKey(key => key + 1);
    syncSandbox(true, content);
    setStatus(text.editMode);
  }, [syncSandbox, text.editMode]);

  const exitEdit = useCallback(async () => {
    if (workspaceModeRef.current === 'view') return;
    setBusy(true);
    try {
      const content = await readCurrentContent();
      docContentRef.current = content;
      setViewContent(content);
      setViewDocKey(key => key + 1);
      workspaceModeRef.current = 'view';
      setWorkspaceMode('view');
      syncSandbox(false);
      setStatus(text.viewMode);
    } catch (err) {
      setStatus(`${text.switchFailed}：${String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [readCurrentContent, syncSandbox, text.switchFailed, text.viewMode]);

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
        docKeyRef.current = saved.path || `draft:${saved.name}`;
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
      setViewContent(content);
      if (next === 'sandbox') await ensureSandboxUrl();
      sandboxReadyRef.current = false;
      setSandboxReady(false);
      modeRef.current = next;
      setMode(next);
      if (next === 'trusted') {
        if (workspaceModeRef.current === 'edit') {
          setTrustedDocValue(content);
          setTrustedDocKey(key => key + 1);
        }
        setStatus(text.switchedTrusted);
      } else {
        setStatus(text.switchedSandbox);
      }
    } catch (err) {
      setStatus(`${text.switchFailed}：${String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [ensureSandboxUrl, readCurrentContent, text.switchFailed, text.switchedSandbox, text.switchedTrusted]);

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
        post({ channel: CHANNEL, type: 'editor-mode', editing: workspaceModeRef.current === 'edit' });
        const { name, path } = docMetaRef.current;
        if (docContentRef.current) {
          post({ channel: CHANNEL, type: 'loaded', content: docContentRef.current, name, path });
        }
      } else if (msg.type === 'value') {
        waitersRef.current.get(msg.requestId)?.(msg.content);
        waitersRef.current.delete(msg.requestId);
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
  }, [historyStore, post, sendSettings]);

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

  return (
    <div className="studio" style={{ '--theme-color': themeColor } as CSSProperties}>
      <header className="toolbar" data-tiny-drag>
        <div className="toolbar-identity">
          <span className="app-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <defs>
                <linearGradient id="ls-icon" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
                  <stop stopColor="var(--theme-color, #1677ff)" />
                  <stop offset="1" stopColor="#ffffff" stopOpacity="0.55" />
                </linearGradient>
              </defs>
              <rect x="1" y="1" width="22" height="22" rx="6" fill="url(#ls-icon)" />
              <rect x="1" y="1" width="22" height="22" rx="6" stroke="rgba(255,255,255,0.55)" />
              <path d="M8 16V8h4.2a2.8 2.8 0 0 1 0 5.6H8m4.2 0L16 16" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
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
              <ToolButton label={text.new} icon={<FileAddOutlined />} disabled={busy} onClick={() => void handleNew()} />
              <ToolButton label={text.open} icon={<FolderOpenOutlined />} disabled={busy} onClick={() => void handleOpen()} />
              <span className="toolbar-divider" />
              <ToolButton
                label={workspaceMode === 'view' ? text.enterEdit : text.exitEdit}
                icon={workspaceMode === 'view' ? <EditOutlined /> : <CheckOutlined />}
                active={workspaceMode === 'edit'}
                disabled={busy}
                onClick={() => void (workspaceMode === 'view' ? enterEdit() : exitEdit())}
              />
              {workspaceMode === 'edit' && (
                <>
                  <ToolButton label={text.save} icon={<SaveOutlined />} disabled={busy} onClick={() => void handleSave(false)} />
                  <ToolButton label={text.saveAs} icon={<ExportOutlined />} disabled={busy} onClick={() => void handleSave(true)} />
                </>
              )}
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
          workspaceMode === 'edit' ? (
            <LiveComponentEditor
              key={trustedDocKey}
              ref={trustedEditorRef}
              defaultValue={trustedDocValue}
              defaultMod="mix"
              history={historyStore}
              className="editor-host"
            />
          ) : (
            <div className="viewer-host">
              <LiveComponentView key={viewDocKey} content={viewContent} />
            </div>
          )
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
          <span className={`status-dot${busy ? ' is-busy' : ''}`} />
          <span className="status-text" title={status}>{status}</span>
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
