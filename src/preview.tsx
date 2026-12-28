import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import LiveComponentEditor from '@kne/live-component-editor';
import '@kne/live-package/dist/index.css';
import '@kne/live-component-editor/dist/index.css';
import './preview.css';
import { AppSettingsProvider, type SettingsState } from './app-settings';
import { CHANNEL, isHostMessage, type SandboxMessage } from './protocol';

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
  const [docKey, setDocKey] = useState(0);
  const [defaultValue, setDefaultValue] = useState<string | undefined>(undefined);
  const [initial, setInitial] = useState<Partial<SettingsState> | undefined>();

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || !isHostMessage(event.data)) return;
      const msg = event.data;
      if (msg.type === 'loaded') {
        setDefaultValue(msg.content);
        setDocKey(key => key + 1);
      } else if (msg.type === 'settings') {
        setInitial({
          locale: msg.locale,
          themeColor: msg.themeColor,
          remotes: JSON.parse(msg.remotes),
          moduleUrls: JSON.parse(msg.moduleUrls),
          builtinLibs: JSON.parse(msg.builtinLibs),
          customLibs: JSON.parse(msg.customLibs),
        });
      } else if (msg.type === 'request-value') {
        post({
          channel: CHANNEL,
          type: 'value',
          requestId: msg.requestId,
          content: editorRef.current?.getValue() ?? '',
        });
      }
    };
    window.addEventListener('message', onMessage);
    post({ channel: CHANNEL, type: 'ready', tinyPresent });

    return () => window.removeEventListener('message', onMessage);
  }, []);

  return (
    <AppSettingsProvider initial={initial}>
      <div className="sandbox-root">
        <LiveComponentEditor
          key={docKey}
          ref={editorRef}
          defaultValue={defaultValue}
          defaultMod="mix"
          className="editor-host"
        />
      </div>
    </AppSettingsProvider>
  );
}

createRoot(document.getElementById('root')!).render(<SandboxApp />);
