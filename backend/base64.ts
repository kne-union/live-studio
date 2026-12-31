// 后端共享的 base64 编解码：主进程文件 API 与 MCP 工具共用
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? B64[c & 63] : '=';
  }
  return out;
}

export function fromBase64(text: string): Uint8Array {
  const clean = String(text || '').replace(/\s/g, '');
  const size = Math.floor(clean.length / 4) * 4;
  const out = new Uint8Array(Math.max(0, (size / 4) * 3 - (clean[size - 2] === '=' ? 1 : 0) - (clean[size - 1] === '=' ? 1 : 0)));
  let pos = 0;
  for (let i = 0; i < size; i += 4) {
    const a = B64.indexOf(clean[i]);
    const b = B64.indexOf(clean[i + 1]);
    const c = clean[i + 2] === '=' ? -1 : B64.indexOf(clean[i + 2]);
    const d = clean[i + 3] === '=' ? -1 : B64.indexOf(clean[i + 3]);
    if (a < 0 || b < 0) throw new Error('invalid base64');
    if (pos < out.length) out[pos++] = (a << 2) | (b >> 4);
    if (c >= 0 && pos < out.length) out[pos++] = ((b & 15) << 4) | (c >> 2);
    if (d >= 0 && pos < out.length) out[pos++] = ((c & 3) << 6) | d;
  }
  return out;
}
