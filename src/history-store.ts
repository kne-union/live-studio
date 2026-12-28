// 对接 @kne/live-component-editor 的 history 自定义存储接口：
// 宿主通过 tiny.api 读写本机应用数据目录；沙箱页经白名单 postMessage 代理到宿主。
// 编辑器默认 draftId 每次挂载都会变化，这里统一重映射到当前打开的 .live 文档标识，
// 使同一文件的历史记录在本机持久保留、重新打开后仍可恢复。

import { CHANNEL, type HistoryMethod, type HistoryRecord, type HistoryScope, type HostMessage, type SandboxMessage } from './protocol';

export type { HistoryRecord, HistoryScope };

export interface HistorySummary {
  id: string;
  createdAt: number;
  action: string;
  label: string;
  path: string;
}

export interface HistoryEntry extends HistorySummary {
  content: string;
}

export interface EditorHistoryStore {
  list(scope: HistoryScope): Promise<{ entries: HistorySummary[] }>;
  get(scope: HistoryScope, id: string): Promise<HistoryEntry | null>;
  append(scope: HistoryScope, record: HistoryRecord): Promise<HistorySummary>;
  remove(scope: HistoryScope, id: string): Promise<void>;
  clear(scope: HistoryScope): Promise<void>;
}

const MAX_ENTRIES = 50;
const MAX_BYTES = 8 * 1024 * 1024;
const LOCAL_PREFIX = 'live-studio:history:';
const API_METHOD: Record<HistoryMethod, string> = {
  list: 'historyList',
  get: 'historyGet',
  append: 'historyAppend',
  remove: 'historyRemove',
  clear: 'historyClear',
};

function summaryOf(entry: HistoryEntry): HistorySummary {
  return {
    id: entry.id,
    createdAt: entry.createdAt,
    action: entry.action,
    label: entry.label,
    path: entry.path || '',
  };
}

function docScope(getDocKey: () => string): HistoryScope {
  return { siteHost: 'local', fileId: getDocKey() || 'session' };
}

/** 浏览器直接打开 dev 页面（无 tiny.api）时的 localStorage 降级存储 */
function createLocalFallback(getDocKey: () => string): EditorHistoryStore {
  const key = () => LOCAL_PREFIX + (getDocKey() || 'session');
  const read = (): HistoryEntry[] => {
    try {
      const parsed = JSON.parse(localStorage.getItem(key()) || 'null');
      if (parsed && Array.isArray(parsed.entries)) return parsed.entries;
    } catch {
      // 损坏的历史按空记录处理
    }
    return [];
  };
  const write = (entries: HistoryEntry[]) => {
    let next = entries.slice(-MAX_ENTRIES);
    while (next.length > 1 && JSON.stringify(next).length > MAX_BYTES) {
      next = next.slice(1);
    }
    while (next.length) {
      try {
        localStorage.setItem(key(), JSON.stringify({ entries: next }));
        return;
      } catch {
        next = next.slice(1);
      }
    }
    localStorage.removeItem(key());
  };
  return {
    async list() {
      return { entries: read().map(summaryOf) };
    },
    async get(_scope, id) {
      return read().find(entry => entry.id === id) || null;
    },
    async append(_scope, record) {
      const current = read();
      const afterIndex = record.afterId
        ? current.findIndex(entry => entry.id === record.afterId)
        : current.length - 1;
      const kept = afterIndex >= 0 ? current.slice(0, afterIndex + 1) : [];
      const entry: HistoryEntry = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        createdAt: Date.now(),
        action: record.action || 'edit',
        label: record.label || '',
        path: record.path || '',
        content: record.content || '',
      };
      write(kept.concat(entry));
      return summaryOf(entry);
    },
    async remove(_scope, id) {
      write(read().filter(entry => entry.id !== id));
    },
    async clear() {
      localStorage.removeItem(key());
    },
  };
}

/** 清理编辑器传入的可空字段（如基线快照时 afterId: null），避免消息协议校验拒绝 */
function cleanRecord(record?: HistoryRecord): HistoryRecord | undefined {
  if (!record) return undefined;
  const result: HistoryRecord = {};
  (['afterId', 'action', 'label', 'path', 'content'] as const).forEach(key => {
    const value = record[key];
    if (typeof value === 'string') result[key] = value;
  });
  return result;
}

/** 宿主可信模式：直接调用 tinyjs 后端，历史记录保存到本机应用数据目录 */
export function createNativeHistoryStore(getDocKey: () => string): EditorHistoryStore {
  const fallback = createLocalFallback(getDocKey);
  const call = async (method: HistoryMethod, params: Record<string, unknown>) => {
    const tinyApi = typeof window !== 'undefined' ? window.tiny?.api : null;
    if (!tinyApi) {
      switch (method) {
        case 'list': return fallback.list(docScope(getDocKey));
        case 'get': return fallback.get(docScope(getDocKey), String(params.id || ''));
        case 'append': return fallback.append(docScope(getDocKey), cleanRecord(params.record as HistoryRecord) || {});
        case 'remove': return fallback.remove(docScope(getDocKey), String(params.id || ''));
        case 'clear': return fallback.clear(docScope(getDocKey));
      }
    }
    const safeParams = params.record ? { ...params, record: cleanRecord(params.record as HistoryRecord) } : params;
    return tinyApi.call(API_METHOD[method], { scope: docScope(getDocKey), ...safeParams });
  };
  return {
    list: () => call('list', {}),
    get: (_scope, id) => call('get', { id }),
    append: (_scope, record) => call('append', { record, maxEntries: MAX_ENTRIES, maxBytes: MAX_BYTES }),
    remove: (_scope, id) => call('remove', { id }).then(() => undefined),
    clear: () => call('clear', {}).then(() => undefined),
  };
}

export interface ProxyHistoryStore extends EditorHistoryStore {
  handleResponse(msg: Extract<HostMessage, { type: 'history-response' }>): void;
}

/** 沙箱安全模式：仅通过白名单 postMessage 委托宿主读写本机历史，不接触 tiny.api */
export function createProxyHistoryStore(
  getDocKey: () => string,
  post: (msg: SandboxMessage) => void,
): ProxyHistoryStore {
  const waiters = new Map<number, { resolve: (value: unknown) => void; reject: (err: Error) => void; timer: number }>();
  let seq = 0;
  const request = (method: HistoryMethod, params?: { id?: string; record?: HistoryRecord }) => new Promise<unknown>((resolve, reject) => {
    const requestId = ++seq;
    const timer = window.setTimeout(() => {
      waiters.delete(requestId);
      reject(new Error('History request timeout'));
    }, 10000);
    waiters.set(requestId, { resolve, reject, timer });
    post({
      channel: CHANNEL,
      type: 'history-request',
      requestId,
      method,
      scope: docScope(getDocKey),
      ...params,
      ...(params?.record ? { record: cleanRecord(params.record) } : {}),
    });
  });
  return {
    list: () => request('list') as Promise<{ entries: HistorySummary[] }>,
    get: (_scope, id) => request('get', { id }) as Promise<HistoryEntry | null>,
    append: (_scope, record) => request('append', { record }) as Promise<HistorySummary>,
    remove: (_scope, id) => request('remove', { id }).then(() => undefined),
    clear: () => request('clear').then(() => undefined),
    handleResponse(msg) {
      const waiter = waiters.get(msg.requestId);
      if (!waiter) return;
      waiters.delete(msg.requestId);
      window.clearTimeout(waiter.timer);
      if (msg.ok) waiter.resolve(msg.result);
      else waiter.reject(new Error(msg.error || 'History request failed'));
    },
  };
}
