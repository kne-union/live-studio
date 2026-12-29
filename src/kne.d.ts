declare module '@kne/live-component-view' {
  import type { ComponentType } from 'react';
  interface LiveComponentViewProps {
    content?: string;
    pkg?: Record<string, unknown>;
    file?: Blob | ArrayBuffer;
    props?: Record<string, unknown>;
    libs?: Record<string, unknown>;
    className?: string;
    style?: Record<string, unknown>;
  }
  const LiveComponentView: ComponentType<LiveComponentViewProps>;
  export default LiveComponentView;
}

declare module '@kne/live-component-editor' {
  import type { ComponentType, ReactNode, Ref } from 'react';
  interface LiveComponentEditorProps {
    defaultValue?: string;
    defaultMod?: 'editor' | 'mix' | 'preview';
    height?: number;
    className?: string;
    style?: Record<string, unknown>;
    readOnly?: boolean;
    history?: boolean | object;
    sites?: Array<{ host: string; name: string; capabilities?: Record<string, unknown> }>;
    getSignatureHeaders?: (host: string) => Promise<Record<string, string>> | Record<string, string>;
    siteActionsOpen?: boolean;
    onSiteCapabilities?: (host: string, capabilities: Record<string, unknown>) => void;
    onChange?: (value: string) => void;
    renderModal?: (props: any) => ReactNode;
  }
  interface LiveComponentEditorHandle {
    getValue: () => string;
  }
  const LiveComponentEditor: ComponentType<LiveComponentEditorProps & { ref?: Ref<LiveComponentEditorHandle> }>;
  export default LiveComponentEditor;
}

declare module '@kne/runtime-compiler/jsx' {
  export function compileJsx(
    source: string,
    options?: Record<string, unknown>
  ): Promise<{ code: string; map?: string }>;
}

declare module '@kne/live-package' {
  import type { ReactNode } from 'react';
  export function createEmptyPackage(): { manifest: Record<string, unknown>; files: Record<string, string> };
  export function encodeLiveStorage(pkg: { manifest: Record<string, unknown>; files: Record<string, string> }): Promise<string>;
  export function preset(config?: Record<string, unknown>): Record<string, any>;
  export function getPreset(): Record<string, any>;
  export function PureGlobal(props: {
    preset?: Record<string, unknown>;
    themeToken?: Record<string, unknown>;
    initValue?: Record<string, unknown>;
    children?: ReactNode;
  }): ReactNode;
}

declare module '@kne/global-context' {
  export function useGlobalContext(): {
    global: Record<string, unknown>;
    setGlobal: (updater: (global: Record<string, unknown>) => Record<string, unknown>) => void;
    setGlobalValue: (key: string, value: unknown) => void;
  };
}
