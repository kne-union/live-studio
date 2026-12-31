// 与 @kne/live-package/src/assets.js 保持一致的资源 MIME 与 data URL 处理
import { fromBase64, toBase64 } from '../base64.ts';

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
  json: 'application/json',
  txt: 'text/plain',
  md: 'text/markdown'
};

const BINARY_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|ico)$/i;
const DATA_URL = /^data:([^;,]+)?(;base64)?,(.*)$/s;

export const isBinaryAssetPath = (path: string): boolean => BINARY_EXT.test(path || '');

export const isDataUrl = (value: unknown): value is string => typeof value === 'string' && DATA_URL.test(value);

export const mimeOf = (path: string): string => {
  const ext = String(path || '').split('.').pop()?.toLowerCase() || '';
  return MIME[ext] || 'application/octet-stream';
};

export const encodeUtf8 = (value: unknown): Uint8Array => new TextEncoder().encode(String(value ?? ''));

export const decodeUtf8 = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

export const bytesToDataUrl = (bytes: Uint8Array, mime?: string): string =>
  `data:${mime || 'application/octet-stream'};base64,${toBase64(bytes)}`;

export const dataUrlToBytes = (value: string): Uint8Array => {
  const match = String(value || '').match(DATA_URL);
  if (!match) {
    return encodeUtf8(String(value ?? ''));
  }
  if (match[2]) {
    return fromBase64(match[3]);
  }
  return encodeUtf8(decodeURIComponent(match[3]));
};

export const isUtf8Bytes = (bytes: Uint8Array): boolean => {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
};
