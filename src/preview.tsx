import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import LiveComponentEditor from '@kne/live-component-editor';
import { renderKneModal } from './kne-render-modal';
import LiveComponentView from '@kne/live-component-view';
import './kne-styles';
import './preview.css';
import { AppSettingsProvider, detectSystemLocale, type SettingsState } from './app-settings';
import { CHANNEL, isHostMessage, type SandboxMessage } from './protocol';
import { installSiteFetchInterceptor } from './site-auth';
import { createProxyHistoryStore } from './history-store';
import { captureExport, findLiveRoot, measureExportSize } from './exporter';
import './sandbox-clipboard';

// 沙箱运行在 opaque origin（sandbox="allow-scripts"），先剥离 tinyjs 注入的桥接对象，
// 这样用户预览代码既拿不到 window.tiny，也无法通过同源访问宿主。
const tinyPresent = (() => {
  const w = window as unknown as Record<string, unknown>;
  let present = false;
  try {
    present = typeof w.tiny !== 'undefined';
    delete w.tiny;
    Object.defineProperty(w, 'tiny', {
      value: undefined,
      writable: false,
      configurable: false,
      enumerable: false,
    });
  } catch {
    present = typeof (window as unknown as Record<string, unknown>).tiny !== 'undefined';
  }
  return present;
})();

function post(msg: SandboxMessage) {
  window.parent.postMessage(msg, '*');
}

function SandboxApp() {
  const editorRef = useRef<{ getValue: () => string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [editorOpened, setEditorOpened] = useState(false);
  const [docKey, setDocKey] = useState(0);
  const [defaultValue, setDefaultValue] = useState<string | undefined>(undefined);
  const [viewContent, setViewContent] = useState('');
  const [viewKey, setViewKey] = useState(0);
  const [initial, setInitial] = useState<Partial<SettingsState> | undefined>();
  const docKeyRef = useRef('draft:未命名.live');
  const editingRef = useRef(false);
  const baselineRef = useRef('');
  const localeRef = useRef<'zh-CN' | 'en-US'>(detectSystemLocale());
  localeRef.current = initial?.locale || detectSystemLocale();
  const historyStore = useMemo(() => createProxyHistoryStore(() => docKeyRef.current, post), []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || !isHostMessage(event.data)) return;
      const msg = event.data;
      if (msg.type === 'loaded') {
        docKeyRef.current = msg.path || `draft:${msg.name}`;
        setDefaultValue(msg.content);
        setViewContent(msg.content);
        setDocKey(key => key + 1);
        setViewKey(key => key + 1);
      } else if (msg.type === 'saved') {
        baselineRef.current = msg.content;
      } else if (msg.type === 'preview-content') {
        setViewContent(msg.content);
        setViewKey(key => key + 1);
      } else if (msg.type === 'editor-mode') {
        editingRef.current = msg.editing;
        setEditing(msg.editing);
        if (msg.editing) setEditorOpened(true);
      } else if (msg.type === 'settings') {
        setInitial({
          locale: msg.locale,
          themeColor: msg.themeColor,
          remotes: JSON.parse(msg.remotes),
          moduleUrls: JSON.parse(msg.moduleUrls),
          builtinLibs: JSON.parse(msg.builtinLibs),
          customLibs: JSON.parse(msg.customLibs),
          sites: JSON.parse(msg.sites),
        });
      } else if (msg.type === 'request-value') {
        const value = editingRef.current ? editorRef.current?.getValue() : undefined;
        post({
          channel: CHANNEL,
          type: 'value',
          requestId: msg.requestId,
          content: value ?? viewContent,
        });
      } else if (msg.type === 'history-response') {
        historyStore.handleResponse(msg);
      } else if (msg.type === 'export-request') {
        // 沙箱内无法访问宿主能力：在当前文档内生成 HTML / PNG 快照或测量内容尺寸后回传宿主
        if (msg.format === 'measure') {
          const root = findLiveRoot(editingRef.current);
          if (!root) {
            post({ channel: CHANNEL, type: 'export-response', requestId: msg.requestId, ok: false, error: 'no rendered content' });
          } else {
            const size = measureExportSize(root);
            post({
              channel: CHANNEL,
              type: 'export-response',
              requestId: msg.requestId,
              ok: true,
              width: size.width,
              height: size.height,
            });
          }
          return;
        }
        const format = msg.format;
        const run = async () => {
          const root = findLiveRoot(editingRef.current);
          if (!root) throw new Error('no rendered content');
          return captureExport(root, format, {
            title: msg.title || 'Live Component',
            lang: localeRef.current,
            size: { width: msg.width, height: msg.height },
            background: msg.background,
          });
        };
        void run().then(
          payload => post({
            channel: CHANNEL,
            type: 'export-response',
            requestId: msg.requestId,
            ok: true,
            format: payload.format,
            content: payload.format === 'html' ? payload.content : undefined,
            base64: payload.format === 'png' ? payload.base64 : undefined,
            width: payload.width,
            height: payload.height,
          }),
          err => post({ channel: CHANNEL, type: 'export-response', requestId: msg.requestId, ok: false, error: String(err) }),
        );
      }
    };
    window.addEventListener('message', onMessage);
    post({ channel: CHANNEL, type: 'ready', tinyPresent });

    return () => window.removeEventListener('message', onMessage);
  }, [historyStore, viewContent]);

  const sites = initial?.sites || [];
  useEffect(() => installSiteFetchInterceptor(() => sites), [sites]);
  const editorSites = useMemo(
    () => sites.map(({ host, name, capabilities }) => ({
      host,
      name,
      capabilities: capabilities ? ({ ...capabilities } as Record<string, unknown>) : undefined,
    })),
    [sites],
  );

  // 沙箱 iframe 内的快捷键不会冒泡到宿主，捕获后由宿主统一执行保存/完成
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 's') {
        event.preventDefault();
        post({ channel: CHANNEL, type: 'shortcut', action: 'save' });
      } else if (key === 'enter') {
        event.preventDefault();
        post({ channel: CHANNEL, type: 'shortcut', action: 'finish' });
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return (
    <AppSettingsProvider initial={initial}>
      <div className="sandbox-root">
        {editorOpened && defaultValue !== undefined && (
          <LiveComponentEditor
            key={docKey}
            ref={editorRef}
            defaultValue={defaultValue}
            defaultMod="mix"
            history={historyStore}
            sites={editorSites.length ? editorSites : undefined}
            siteActionsOpen={false}
            onChange={content => post({ channel: CHANNEL, type: 'dirty', dirty: content !== baselineRef.current })}
            renderModal={renderKneModal}
            className={`editor-host${editing ? '' : ' is-hidden'}`}
          />
        )}
        {!editing && (
          <div className="viewer-host">
            <LiveComponentView key={viewKey} content={viewContent} />
          </div>
        )}
      </div>
    </AppSettingsProvider>
  );
}

createRoot(document.getElementById('root')!).render(<SandboxApp />);
