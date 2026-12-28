declare module '@kne/live-component-editor' {
  import type { ComponentType, Ref } from 'react';
  interface LiveComponentEditorProps {
    defaultValue?: string;
    defaultMod?: 'editor' | 'mix' | 'preview';
    height?: number;
    className?: string;
    style?: Record<string, unknown>;
    readOnly?: boolean;
    onChange?: (value: string) => void;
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
