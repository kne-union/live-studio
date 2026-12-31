/** live-studio 站点配置与签名认证（密钥与签名头生成均留在本层，不进入 editor 层） */

export interface SiteCapabilities {
  ai?: boolean;
  fileTree?: boolean;
  fileWrite?: boolean;
  contentShare?: boolean;
  history?: boolean;
  auth?: Record<string, unknown>;
}

export interface StudioSite {
  id: string;
  name: string;
  host: string;
  appId?: string;
  secretKey?: string;
  capabilities?: SiteCapabilities;
}

export type SiteTestResult = {
  ok: boolean;
  reason?: 'unauthorized' | 'forbidden' | 'invalid' | 'error';
  status?: number;
  message?: string;
  info?: { name?: string; status?: string; defaultPermission?: string };
  capabilities?: SiteCapabilities;
};

const SIGNATURE_EXPIRE_SECONDS = 180; // 与 @kne/fastify-signature 默认有效期一致
const CAPABILITY_KEYS = ['ai', 'fileTree', 'fileWrite', 'contentShare', 'history'] as const;
const SIGNATURE_HEADER_NAMES = [
  'x-openapi-appid',
  'x-openapi-timestamp',
  'x-openapi-expire',
  'x-openapi-signature',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export function normalizeHost(value: unknown): string {
  return String(value ?? '').trim().replace(/\/+$/, '');
}

function normalizeCapabilities(value: unknown): SiteCapabilities {
  if (!isRecord(value)) return {};
  const result: SiteCapabilities = {};
  CAPABILITY_KEYS.forEach(key => {
    if (typeof value[key] === 'boolean') result[key] = value[key] as boolean;
  });
  if (isRecord(value.auth)) result.auth = value.auth;
  return result;
}

export function normalizeSites(raw: unknown): StudioSite[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isRecord)
    .map((item, index) => {
      const host = normalizeHost(item.host);
      if (!host) return null;
      const site: StudioSite = {
        id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `site-${index}-${host}`,
        name: String(item.name ?? '').trim() || host,
        host,
      };
      if (typeof item.appId === 'string' && item.appId.trim()) site.appId = item.appId.trim();
      if (typeof item.secretKey === 'string' && item.secretKey) site.secretKey = item.secretKey;
      const capabilities = normalizeCapabilities(item.capabilities);
      if (Object.keys(capabilities).length) site.capabilities = capabilities;
      return site;
    })
    .filter((item): item is StudioSite => Boolean(item))
    .filter((item, index, list) => list.findIndex(other => other.host === item.host) === index);
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}

/** 按 @kne/fastify-signature 规则现签 x-openapi-* 请求头 */
export async function createSignatureHeaders(
  site: Pick<StudioSite, 'appId' | 'secretKey'>,
  expireInSeconds = SIGNATURE_EXPIRE_SECONDS,
): Promise<Record<string, string>> {
  if (!site?.appId || !site?.secretKey) return {};
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('当前环境不支持 Web Crypto，无法生成签名');
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const expire = timestamp + expireInSeconds;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(String(site.secretKey)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = toHex(
    await crypto.subtle.sign('HMAC', key, encoder.encode(`${site.appId}|${timestamp}|${expire}`)),
  );
  return {
    'x-openapi-appid': String(site.appId),
    'x-openapi-timestamp': String(timestamp),
    'x-openapi-expire': String(expire),
    'x-openapi-signature': signature,
  };
}

/** 匹配 URL 归属的站点（最长 host 前缀优先） */
export function findSiteForUrl(url: string, sites: StudioSite[]): StudioSite | null {
  let absolute: string;
  try {
    absolute = new URL(url, typeof window !== 'undefined' ? window.location.href : 'http://localhost').href;
  } catch {
    return null;
  }
  let matched: StudioSite | null = null;
  sites.forEach(site => {
    if (!site.host || !/^https?:\/\//i.test(site.host)) return;
    if (absolute === site.host || absolute.startsWith(`${site.host}/`)) {
      if (!matched || site.host.length > matched.host.length) matched = site;
    }
  });
  return matched;
}

/** 移除可能被序列化到 URL 查询串里的 x-openapi-* 参数，签名头只走请求头 */
function stripSignatureQueryParams(url: string): string {
  try {
    const parsed = new URL(url, window.location.href);
    SIGNATURE_HEADER_NAMES.forEach(name => parsed.searchParams.delete(name));
    return parsed.href;
  } catch {
    return url;
  }
}

/** 用 fetch + ReadableStream 模拟 EventSource，以支持自定义签名头 */
function createSignedEventSource(url: string, site: StudioSite, nativeFetch: typeof window.fetch): EventSource {
  const CONNECTING = 0;
  const OPEN = 1;
  const CLOSED = 2;
  let readyState = CONNECTING;
  let closed = false;
  const controller = new AbortController();
  const listeners = new Map<string, Set<(event: any) => void>>();
  const source: any = {
    CONNECTING,
    OPEN,
    CLOSED,
    withCredentials: false,
    onopen: null,
    onmessage: null,
    onerror: null,
    get readyState() {
      return readyState;
    },
    addEventListener(type: string, listener: (event: any) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: (event: any) => void) {
      listeners.get(type)?.delete(listener);
    },
    close() {
      closed = true;
      readyState = CLOSED;
      controller.abort();
    }
  };
  const emit = (type: 'open' | 'message' | 'error', event: any) => {
    const handler = source[`on${type}`];
    if (typeof handler === 'function') handler.call(source, event);
    listeners.get(type)?.forEach(listener => listener(event));
  };
  (async () => {
    try {
      const signature = await createSignatureHeaders(site);
      const response = await nativeFetch(stripSignatureQueryParams(url), {
        headers: { ...signature, Accept: 'text/event-stream' },
        signal: controller.signal
      });
      if (!response.ok) {
        throw new Error(`SSE request failed: ${response.status}`);
      }
      if (closed) return;
      readyState = OPEN;
      emit('open', { type: 'open' });
      const reader = response.body?.getReader();
      if (!reader) {
        readyState = CLOSED;
        emit('error', { message: 'SSE response body unavailable' });
        return;
      }
      const decoder = new TextDecoder();
      let buffer = '';
      const emitFrame = (frame: string) => {
        const data = frame
          .split('\n')
          .filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).replace(/^ /, ''))
          .join('\n');
        if (data) emit('message', { data });
      };
      while (!closed) {
        const { done, value } = await reader.read();
        if (done) {
          // 刷新末尾不足一帧的残留数据（通常包含 done 事件），避免丢失
          emitFrame(buffer);
          break;
        }
        buffer += decoder.decode(value, { stream: true }).replace(/\r/g, '');
        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';
        frames.forEach(emitFrame);
      }
      if (!closed) {
        // 正常结束不触发 error：EventSource 客户端会把 CLOSED+error 当作连接失败
        readyState = CLOSED;
      }
    } catch (error) {
      if (closed) return;
      readyState = CLOSED;
      console.error('[live-studio] sign site SSE failed', error);
      emit('error', { message: error instanceof Error ? error.message : String(error) });
    }
  })();
  return source as EventSource;
}

/**
 * 安装全局站点鉴权拦截器：给已配置站点的请求注入 x-openapi-* 签名头。
 * 同时接管 fetch 与 EventSource（AI SSE 使用原生 EventSource，无法自定义请求头），
 * 使编辑器及所有站点请求无需感知签名逻辑。
 */
export function installSiteFetchInterceptor(getSites: () => StudioSite[]): () => void {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return () => {};
  const originalFetch = window.fetch.bind(window);
  const wrappedFetch: typeof window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const site = findSiteForUrl(url, getSites());
    if (!site) return originalFetch(input, init);
    try {
      const headers = new Headers(
        init?.headers || (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined),
      );
      const hasSignature = SIGNATURE_HEADER_NAMES.some(name => headers.has(name));
      if (!hasSignature) {
        const signature = await createSignatureHeaders(site);
        Object.entries(signature).forEach(([name, value]) => headers.set(name, value));
      }
      return originalFetch(input, { ...(init || {}), headers });
    } catch (error) {
      // 签名失败必须 fail-closed：回退发送未签名请求会绕过 entryRequireSignature
      console.error('[live-studio] sign site request failed', error);
      throw error;
    }
  };
  window.fetch = wrappedFetch;

  const NativeEventSource = window.EventSource;
  let restoreEventSource = () => {};
  if (typeof NativeEventSource === 'function') {
    const WrappedEventSource = function (url: string | URL, init?: EventSourceInit) {
      const site = findSiteForUrl(String(url), getSites());
      return site ? createSignedEventSource(String(url), site, originalFetch) : new NativeEventSource(url, init);
    } as unknown as typeof window.EventSource;
    Object.defineProperties(WrappedEventSource, {
      CONNECTING: { value: NativeEventSource.CONNECTING },
      OPEN: { value: NativeEventSource.OPEN },
      CLOSED: { value: NativeEventSource.CLOSED }
    });
    window.EventSource = WrappedEventSource;
    restoreEventSource = () => {
      if (window.EventSource === WrappedEventSource) window.EventSource = NativeEventSource;
    };
  }

  return () => {
    restoreEventSource();
    if (window.fetch === wrappedFetch) window.fetch = originalFetch;
  };
}

export function resolveSiteCapabilities(site: Pick<StudioSite, 'capabilities'> | null, info?: unknown): SiteCapabilities {
  const infoRecord = isRecord(info) ? info : {};
  const payload = isRecord(infoRecord.data) ? infoRecord.data : infoRecord;
  const result: SiteCapabilities = normalizeCapabilities(payload.capabilities);
  if (typeof payload.aiEnabled === 'boolean' && typeof result.ai !== 'boolean') {
    result.ai = payload.aiEnabled;
  }
  return { ...normalizeCapabilities(site?.capabilities), ...result };
}

function unwrapData(payload: unknown): unknown {
  if (isRecord(payload) && 'data' in payload) return payload.data;
  return payload;
}

async function requestJson(url: string, headers: Record<string, string>): Promise<{ status: number; data: unknown }> {
  const response = await fetch(url, { headers });
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // 忽略非 JSON 响应
  }
  if (!response.ok) {
    const err = isRecord(body) ? (body.message || body.msg || body.error) : undefined;
    const error = new Error(String(err || `Request failed: ${response.status}`)) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return { status: response.status, data: unwrapData(body) };
}

/** 测试站点连通性并探测支持的能力（/info + /getFolderTree） */
export async function testSiteConnection(site: StudioSite): Promise<SiteTestResult> {
  const host = normalizeHost(site.host);
  if (!host) return { ok: false, reason: 'error', message: '站点地址不能为空' };
  try {
    const headers = await createSignatureHeaders(site);
    const infoRes = await requestJson(`${host}/info`, headers);
    const info = isRecord(infoRes.data) ? infoRes.data : {};
    const treeRes = await requestJson(`${host}/getFolderTree`, headers);
    const tree = Array.isArray(treeRes.data) ? treeRes.data : null;
    if (!tree) return { ok: false, reason: 'invalid', status: treeRes.status, message: '文件树格式无效' };
    const capabilities = resolveSiteCapabilities(site, info);
    if (tree.length && typeof capabilities.fileWrite !== 'boolean') {
      const hasWritable = (nodes: unknown[]): boolean => nodes.some(node =>
        isRecord(node) && (node.permission === 'rw' || (Array.isArray(node.children) && hasWritable(node.children))),
      );
      capabilities.fileWrite = hasWritable(tree);
    }
    return {
      ok: true,
      status: infoRes.status,
      info: {
        name: typeof info.name === 'string' ? info.name : undefined,
        status: typeof info.status === 'string' ? info.status : undefined,
        defaultPermission: typeof info.defaultPermission === 'string' ? info.defaultPermission : undefined,
      },
      capabilities,
    };
  } catch (error) {
    const err = error as Error & { status?: number };
    const reason = err.status === 401 ? 'unauthorized' : err.status === 403 ? 'forbidden' : 'error';
    return { ok: false, reason, status: err.status, message: err.message };
  }
}
