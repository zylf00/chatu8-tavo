/* st-chatu8 (智绘姬) — Tavo adaptation.
 * Copyright (C) 从前跟你一样 (github.com/damoshen123).
 * Original work licensed under Aladdin Free Public License (AFPL) version 9.
 * Modified for Tavo by Hermes, 2026-12-03. See LICENSE.
 * AFPL is not an open-source license: redistribution must keep attribution,
 * include complete source, stay free of charge and use the same license.
 * No warranty.
 */
'use strict';

function error(code, status) {
  const e = new Error(code);
  e.code = code;
  if (status) e.status = status;
  return e;
}

const MAX_MEDIA = 64 * 1024 * 1024;
const MAX_JSON = 4 * 1024 * 1024;

function normalizeUrl(url) {
  if (typeof url !== 'string' || !url.trim()) throw error('MISSING_URL');
  const value = url.trim();
  if (!/^https?:\/\//i.test(value)) throw error('INVALID_URL');
  return value;
}

function joinUrl(base, path) {
  const b = normalizeUrl(base).replace(/\/+$/, '');
  const p = String(path || '').startsWith('/') ? String(path) : '/' + String(path || '');
  return b + p;
}

async function request(url, init = {}, opts = {}) {
  const fetchImpl = opts.fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) throw error('NO_FETCH');
  const controller = new AbortController();
  let timer = null;
  let timedOut = false;
  const abort = () => { try { controller.abort(); } catch (_) { /* ignore */ } };
  if (opts.timeout && opts.timeout > 0) timer = setTimeout(() => { timedOut = true; abort(); }, opts.timeout);
  if (opts.signal) {
    if (opts.signal.aborted) abort();
    else if (typeof opts.signal.addEventListener === 'function') {
      opts.signal.addEventListener('abort', abort, { once: true });
    }
  }
  try {
    return await fetchImpl(url, Object.assign({}, init, { signal: controller.signal }));
  } catch (e) {
    if (opts.signal && opts.signal.aborted) throw error('CANCELLED');
    if (timedOut) throw error('TIMEOUT');
    throw error('NETWORK');
  } finally {
    if (timer) clearTimeout(timer);
    if (opts.signal && typeof opts.signal.removeEventListener === 'function') {
      opts.signal.removeEventListener('abort', abort);
    }
  }
}

async function readBytes(response, max = MAX_MEDIA) {
  const declared = Number(response.headers && response.headers.get && response.headers.get('content-length'));
  if (declared && declared > max) throw error('RESPONSE_TOO_LARGE');
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > max) throw error('RESPONSE_TOO_LARGE');
  return new Uint8Array(buffer);
}

async function readJSON(response, max = MAX_JSON) {
  const bytes = await readBytes(response, max);
  const text = new TextDecoder().decode(bytes);
  try {
    return JSON.parse(text);
  } catch (_) {
    throw error('INVALID_JSON');
  }
}

function mapStatus(status) {
  if (status === 401 || status === 403) return error('AUTH', status);
  if (status === 402) return error('QUOTA', status);
  if (status === 429) return error('BUSY', status);
  if (status === 404) return error('NOT_FOUND', status);
  if (status >= 500) return error('UPSTREAM', status);
  return error('HTTP_' + status, status);
}

async function ensureOk(response) {
  if (!response.ok) throw mapStatus(response.status);
  return response;
}

function base64ToBytes(value) {
  const raw = String(value || '').replace(/^data:[^;,]+;base64,/, '');
  if (!raw) throw error('EMPTY_IMAGE');
  let binary;
  try {
    binary = atob(raw);
  } catch (_) {
    throw error('INVALID_BASE64');
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function mediaType(bytes) {
  if (!bytes || bytes.length < 4) return 'application/octet-stream';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  if (bytes[0] === 0x66 && bytes[1] === 0x74 && bytes[2] === 0x79 && bytes[3] === 0x70) return 'video/mp4';
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'video/webm';
  return 'application/octet-stream';
}

const ALLOWED_MEDIA = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'video/webm']);

function mediaResult(bytes, metadata) {
  if (!bytes || !bytes.length) throw error('EMPTY_IMAGE');
  const mimeType = mediaType(bytes);
  if (!ALLOWED_MEDIA.has(mimeType)) throw error('UNSUPPORTED_MEDIA');
  return { bytes, mimeType, metadata: metadata || {} };
}

async function downloadMedia(url, opts = {}) {
  const response = await request(normalizeUrl(url), { method: 'GET', headers: opts.headers || {} }, opts);
  await ensureOk(response);
  return mediaResult(await readBytes(response, opts.maxBytes || MAX_MEDIA), {});
}

function parseExtra(value) {
  if (value == null || value === '') return {};
  if (typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    throw error('INVALID_EXTRA');
  }
}

function replaceWorkflow(value, map) {
  if (typeof value === 'string') {
    const exact = value.match(/^\{\{\s*([a-zA-Z0-9_]+)\s*\}\}$/);
    if (exact && Object.prototype.hasOwnProperty.call(map, exact[1])) {
      return map[exact[1]];
    }
    return value.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (all, key) =>
      Object.prototype.hasOwnProperty.call(map, key) ? String(map[key]) : all);
  }
  if (Array.isArray(value)) return value.map(item => replaceWorkflow(item, map));
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value)) out[key] = replaceWorkflow(value[key], map);
    return out;
  }
  return value;
}

module.exports = {
  error,
  normalizeUrl,
  joinUrl,
  request,
  readBytes,
  readJSON,
  ensureOk,
  mapStatus,
  base64ToBytes,
  bytesToBase64,
  mediaType,
  mediaResult,
  downloadMedia,
  parseExtra,
  replaceWorkflow,
  MAX_MEDIA,
  MAX_JSON,
  ALLOWED_MEDIA,
};
