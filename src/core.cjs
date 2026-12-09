/* st-chatu8 (智绘姬) — Tavo adaptation core helpers.
 * Copyright (C) 从前跟你一样 (github.com/damoshen123).
 * AFPL v9; see LICENSE. Modified for Tavo, 2026-12-03.
 */
'use strict';

function error(code) {
  const e = new Error(code);
  e.code = code;
  return e;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function fenceRanges(text) {
  const ranges = [];
  const re = /^[ \t]{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]{0,3}\1[^\n]*(?:\n|$)/gm;
  let match;
  while ((match = re.exec(text))) ranges.push([match.index, re.lastIndex]);
  return ranges;
}

function extractMarkers(text, cfg = {}) {
  if (typeof text !== 'string' || !text || text.length > 200000) return [];
  const start = String(cfg.startTag || 'image###');
  const end = String(cfg.endTag || '###');
  if (!start || !end || start === end || start.length > 100 || end.length > 100) {
    throw error('INVALID_MARKERS');
  }
  const limit = Math.max(1, Math.min(5, Number(cfg.maxImages) || 2));
  const fences = fenceRanges(text);
  const result = [];
  let at = 0;
  while (result.length < limit) {
    const a = text.indexOf(start, at);
    if (a < 0) break;
    const b = text.indexOf(end, a + start.length);
    if (b < 0) break;
    at = b + end.length;
    if (fences.some(([x, y]) => a >= x && a < y)) continue;
    const prompt = text.slice(a + start.length, b).trim();
    if (!hasPrompt(prompt) || prompt.length > 4000) continue;
    if (/(?:https?:\/\/)|(?:data:image)/i.test(prompt)) continue;
    result.push({ start: a, end: at, prompt, raw: text.slice(a, at) });
  }
  return result;
}

function normalizeRules(rules) {
  if (!Array.isArray(rules)) return [];
  return rules
    .map(rule => ({
      from: String(rule && rule.from != null ? rule.from : ''),
      to: String(rule && rule.to != null ? rule.to : ''),
      regex: Boolean(rule && (rule.regex === true || rule.regex === 'true')),
    }))
    .filter(rule => rule.from);
}

function applyReplacements(text, rules) {
  let out = String(text == null ? '' : text);
  for (const rule of normalizeRules(rules)) {
    if (!rule.from) continue;
    if (rule.regex) {
      try {
        out = out.replace(new RegExp(rule.from, 'gi'), () => rule.to);
      } catch (_) { /* invalid user regex is skipped, never fatal */ }
    } else {
      out = out.split(rule.from).join(rule.to);
    }
  }
  return out;
}

function artistTags(cfg) {
  if (!cfg || !cfg.artistEnabled) return '';
  const list = Array.isArray(cfg.artists) ? cfg.artists : [];
  const useAt = cfg.artistAt !== false && String(cfg.artistAt) !== 'false';
  const out = [];
  for (const item of list) {
    if (!item || item.enabled === false || String(item.enabled) === 'false') continue;
    String(item.tags || '').split(',').forEach(part => {
      let tag = part.trim();
      if (!tag) return;
      if (useAt && !tag.includes('@') && !/^artist:/i.test(tag)) tag = '@' + tag;
      out.push(tag);
    });
  }
  return out.join(', ');
}

function hasPrompt(prompt) {
  // Ignore invisible controls and empty Markdown/quote/tag delimiters only for
  // validation. Keep valid LoRA, weighted tags, Unicode and emoji unchanged.
  return typeof prompt === 'string' && Boolean(prompt
    .replace(/[\s\p{Cf}\p{Cc}\u034f\uFE00-\uFE0F\u2800]/gu, '')
    .replace(/["'“”‘’`*_#,，;；()[\]{}<>]/g, ''));
}

function requirePrompt(prompt) {
  if (!hasPrompt(prompt)) throw error('EMPTY_PROMPT');
  return prompt.trim();
}

function buildPrompt(cfg, prompt, opts = {}) {
  requirePrompt(prompt);
  const replaced = requirePrompt(applyReplacements(prompt, opts.replaceRules || cfg.replaceRules));
  const artist = artistTags(cfg);
  const existing = (String(cfg.positivePrefix || '') + ', ' + String(replaced || '')).toLowerCase();
  const artistPart = artist && !existing.includes(artist.toLowerCase()) ? artist : '';
  const pieces = [cfg.positivePrefix, artistPart, replaced, cfg.positiveSuffix]
    .map(item => String(item == null ? '' : item).trim())
    .filter(Boolean);
  return pieces.join(', ');
}

function stableHash(value) {
  const text = String(value == null ? '' : value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function markerKey(chatId, messageId, prompt) {
  return String(chatId) + ':' + String(messageId) + ':' + stableHash(prompt);
}

function truncate(value, max) {
  const text = String(value == null ? '' : value);
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 1)) + '…';
}

function imageAlt(prompt) {
  return truncate(String(prompt || '').replace(/[\[\]<>\n\r]/g, ' ').trim(), 60) || 'illustration';
}

function stripMarkers(text, cfg = {}) {
  const start = String(cfg.startTag || 'image###');
  const end = String(cfg.endTag || '###');
  if (!start || !end || start === end) return String(text || '');
  return String(text || '').split(start).join('').split(end).join('');
}


const REFUSAL_PATTERNS = [
  /我(?:无法|不能|没办法|不可以)(?:继续|满足|完成|提供|生成|协助|帮助|参与|回应)/,
  /(?:无法|不能)(?:继续)?(?:生成|提供|满足).{0,10}(?:请求|内容|要求)/,
  /根据.{0,8}(?:安全|内容|平台).{0,8}(?:准则|政策|规定|规范)/,
  /(?:拒绝|不予)(?:生成|提供|协助|回应)/,
  /^\s*(?:抱歉|对不起|很抱歉)[，,。!！]?\s*(?:我)?\s*(?:无法|不能|没办法|不可以|必须拒绝)/,
  /\bI(?:'m| am)\s+(?:sorry|afraid|apolog(?:y|ize|ise))[,.!]?\s*(?:but\s+)?(?:I\s+)?(?:can(?:no|')t|can\s+not|cannot|won't|will not|am unable|am not able)\b/i,
  /\bI(?:'m| am)\s+(?:unable|not able)\s+to\s+(?:continue|assist|help|provide|generate|comply|create|write)\b/i,
  /\bI\s+(?:cannot|can't|can\s+not|won't|will not)\s+(?:fulfill|continue|assist|help|provide|generate|comply|create|write)\b/i,
  /\b(?:content|safety)\s+(?:policy|policies|guidelines)\b/i,
  /\bas an AI\b/i,
];

/** True when a reply looks like a model refusal / safety block rather than story text. */
function isRefusal(text) {
  const value = String(text || '').trim();
  if (!value) return false;
  return REFUSAL_PATTERNS.some(re => re.test(value));
}

module.exports = {
  error,
  escapeRegExp,
  extractMarkers,
  normalizeRules,
  applyReplacements,
  hasPrompt,
  requirePrompt,
  buildPrompt,
  artistTags,
  stableHash,
  markerKey,
  truncate,
  imageAlt,
  stripMarkers,
  isRefusal,
};
