/* st-chatu8 (智绘姬) — Tavo plugin entry.
 * Copyright (C) 从前跟你一样 (github.com/damoshen123).
 * AFPL v9; see LICENSE. Tavo adaptation by Hermes, 2026-12-03.
 */
'use strict';

const core = require('./core.cjs');
const http = require('./http.cjs');
const providers = require('./providers.cjs');
const { isPresetKey } = require('./preset-keys.cjs');

const K = {
  gallery: 'chatu8.gallery',
  done: 'chatu8.done',
  auto: 'chatu8.auto',
  autoLast: 'chatu8.autoLast',
  autoEvent: 'chatu8.autoEvent',
  plannerModel: 'chatu8.plannerModel',
  artist: 'chatu8.artist',
  presets: 'chatu8.presets',
  activePreset: 'chatu8.activePreset',
  refs: 'chatu8.refs',
  refsActive: 'chatu8.refsActive',
  translations: 'chatu8.translations',
  worldbookSel: 'chatu8.worldbookSel',
  floatVisible: 'chatu8.floatVisible',
};

const inflight = new Set();
const ownMessages = new Set();
const controllers = new Map();
const backgroundControllers = new Set();
let queue = Promise.resolve();
let galleryLock = Promise.resolve();
let worldbookLock = Promise.resolve();
let currentChatId = null;
let chatEpoch = 0;
let autoErrorShown = false;

function createController(key) {
  const controller = new AbortController();
  if (key) controllers.set(String(key), controller);
  else backgroundControllers.add(controller);
  return controller;
}

function releaseController(key, controller) {
  if (key) controllers.delete(String(key));
  else backgroundControllers.delete(controller);
}

function abortAllControllers() {
  for (const controller of controllers.values()) {
    try { controller.abort(); } catch (_) { /* ignore */ }
  }
  controllers.clear();
  for (const controller of backgroundControllers) {
    try { controller.abort(); } catch (_) { /* ignore */ }
  }
  backgroundControllers.clear();
}

function pruneMap(map, max = 300) {
  const keys = Object.keys(map || {});
  if (keys.length <= max) return map;
  const next = {};
  for (const key of keys.slice(keys.length - max)) next[key] = map[key];
  return next;
}

function withGalleryLock(task) {
  const run = galleryLock.then(task, task);
  galleryLock = run.then(() => undefined, () => undefined);
  return run;
}

function withWorldbookLock(task) {
  const run = worldbookLock.then(task, task);
  worldbookLock = run.then(() => undefined, () => undefined);
  return run;
}

async function pathReferenced(path, messageId) {
  if (!path) return false;
  if (messageId != null) {
    try {
      const message = await tavo.message.get(messageId);
      if (message && String(message.content || '').includes(path)) return true;
    } catch (_) { /* fall through to the recent scan */ }
  }
  try {
    const recent = await tavo.message.find([-50, -1]);
    if (Array.isArray(recent) && recent.some(m => m && String(m.content || '').includes(path))) return true;
  } catch (_) { /* ignore */ }
  return false;
}

function config() {
  return tavo.plugin.config.all();
}

function strictMarkers(cfg) {
  // Missing values in upgraded installations must be safe as well.
  return cfg.strictMarkerOnly !== false && cfg.strictMarkerOnly !== 'false';
}

function promptSourceOf(cfg) {
  const value = String((cfg && cfg.promptSource) || 'planner');
  return value === 'preset' ? 'worldbook' : value;
}

function tr(key, params) {
  try {
    return tavo.plugin.i18n.t(key, params);
  } catch (_) {
    return key;
  }
}

function toast(message) {
  try { tavo.utils.toast(message); } catch (_) { /* ignore */ }
}

function fail(code) {
  const key = 'err.' + String(code || 'ERROR');
  const text = tr(key);
  return text === key ? String(code || 'ERROR') : text;
}

function emit(type, data) {
  try { return tavo.plugin.emit(type, data); } catch (_) { return undefined; }
}

function status(busy, phase) {
  emit('chatu8-status', { busy, phase });
}

function extension(mimeType) {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'image/gif') return 'gif';
  if (mimeType === 'video/mp4') return 'mp4';
  if (mimeType === 'video/webm') return 'webm';
  return 'png';
}

function safeName(mimeType) {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const rand = Math.random().toString(36).slice(2, 7);
  return 'chatu8-' + stamp + '-' + rand + '.' + extension(mimeType);
}

async function chatId() {
  if (currentChatId !== null && currentChatId !== undefined) return currentChatId;
  try {
    const chat = await tavo.chat.current();
    if (chat && chat.id != null) {
      currentChatId = chat.id;
      return currentChatId;
    }
  } catch (_) { /* ignore */ }
  return 'chat';
}

async function gallery() {
  const list = await tavo.variable.get(K.gallery, 'global');
  return Array.isArray(list) ? list : [];
}

async function addGallery(entry) {
  return withGalleryLock(async () => {
    const list = await gallery();
    list.unshift(entry);
    const trimmed = list.slice(0, 200);
    const dropped = list.slice(200);
    await tavo.variable.set(K.gallery, trimmed, 'global');
    for (const item of dropped) {
      if (!item || !item.path) continue;
      const referenced = await pathReferenced(item.path, item.messageId);
      if (!referenced) {
        try { await tavo.file.delete(item.path, { scope: 'global' }); } catch (_) { /* ignore */ }
      }
    }
    emit('chatu8-gallery-changed', { item: entry });
    return entry;
  });
}

async function removeGallery(id) {
  return withGalleryLock(async () => {
    const list = await gallery();
    const item = list.find(entry => String(entry.id) === String(id));
    const next = list.filter(entry => String(entry.id) !== String(id));
    await tavo.variable.set(K.gallery, next, 'global');
    if (item && item.path) {
      const referenced = await pathReferenced(item.path, item.messageId);
      if (!referenced) {
        try { await tavo.file.delete(item.path, { scope: 'global' }); } catch (_) { /* keep index removal */ }
      }
    }
    emit('chatu8-gallery-changed', {});
    return item || null;
  });
}

async function presets() {
  const list = await tavo.variable.get(K.presets, 'global');
  return Array.isArray(list) ? list : [];
}

function sanitizeParams(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return {};
  const out = {};
  for (const key of Object.keys(params)) {
    if (!isPresetKey(key)) continue;
    const val = params[key];
    if (val === undefined || typeof val === 'function') continue;
    if (val === null || ['string', 'number', 'boolean'].includes(typeof val)) {
      out[key] = val;
    } else if (Array.isArray(val)) {
      try { out[key] = JSON.parse(JSON.stringify(val)).slice(0, 50); } catch (_) { /* skip */ }
    } else if (typeof val === 'object') {
      try { out[key] = JSON.parse(JSON.stringify(val)); } catch (_) { /* skip */ }
    }
  }
  return out;
}

async function refsList() {
  const list = await tavo.variable.get(K.refs, 'global').catch(() => null);
  return Array.isArray(list) ? list : [];
}

function clamp01(value, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(1, Math.max(0, number));
}

function clampRange(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

async function effectiveConfig() {
  const cfg = Object.assign({}, config());
  const preset = await tavo.variable.get(K.activePreset, 'global').catch(() => null);
  if (preset && typeof preset === 'object') {
    if (preset.params && typeof preset.params === 'object') {
      for (const key of Object.keys(preset.params)) {
        if (!isPresetKey(key)) continue;
        if (preset.params[key] !== undefined && preset.params[key] !== null) cfg[key] = preset.params[key];
      }
    }
    if (preset.prefix) cfg.positivePrefix = preset.prefix;
    if (preset.suffix) cfg.positiveSuffix = preset.suffix;
    if (preset.negative) cfg.negativePrompt = preset.negative;
  }
  return cfg;
}

function hasCJK(text) {
  return /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(String(text || ''));
}

async function translatePrompt(prompt, cfg) {
  const mode = String(cfg.promptTranslate || 'auto');
  if (mode === 'off') return prompt;
  if (mode === 'auto' && !hasCJK(prompt)) return prompt;
  if (!tavo.text || typeof tavo.text.generate !== 'function') return prompt;
  const cache = (await tavo.variable.get(K.translations)) || {};
  const key = core.stableHash(prompt);
  if (cache[key]) return cache[key];
  try {
    const raw = await tavo.text.generate(tr('translate.instruction') + '\n\n' + prompt, { context: false });
    const cleaned = String(raw || '')
      .trim()
      .replace(/^```[a-z]*\n?/i, '')
      .replace(/```$/g, '')
      .split('\n')[0]
      .trim()
      .replace(/^["'“”]+|["'“”]+$/g, '');
    if (!cleaned) return prompt;
    cache[key] = cleaned;
    const keys = Object.keys(cache);
    if (keys.length > 200) {
      const next = {};
      for (const item of keys.slice(keys.length - 200)) next[item] = cache[item];
      await tavo.variable.set(K.translations, next);
    } else {
      await tavo.variable.set(K.translations, cache);
    }
    return cleaned;
  } catch (_) {
    return prompt;
  }
}

async function activeReferences() {
  const active = (await tavo.variable.get(K.refsActive).catch(() => null)) || {};
  const ids = Array.isArray(active.ids) ? active.ids : [];
  const empty = { vibes: [], precise: [], strength: 1, info: 1 };
  if (!ids.length) return empty;
  const all = (await tavo.variable.get(K.refs, 'global').catch(() => null)) || [];
  const items = all.filter(item => ids.includes(item.id)).slice(0, 4);
  const vibes = items.filter(item => !item.kind || item.kind === 'vibe');
  const precise = items.filter(item => item.kind && item.kind !== 'vibe');
  return {
    vibes,
    precise,
    strength: Number.isFinite(Number(active.strength)) ? Number(active.strength) : 1,
    info: Number.isFinite(Number(active.info)) ? Number(active.info) : 1,
  };
}

async function referenceData(path) {
  if (!path) return null;
  try {
    return await tavo.file.load(path, { encoding: 'dataUrl' });
  } catch (_) {
    return null;
  }
}

async function artistSettings(cfg) {
  try {
    const saved = await tavo.variable.get(K.artist, 'global');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      return {
        artistEnabled: !!saved.enabled,
        artistAt: saved.at !== false,
        artists: Array.isArray(saved.items) ? saved.items : [],
      };
    }
  } catch (_) { /* ignore */ }
  return {
    artistEnabled: !!cfg.artistEnabled,
    artistAt: cfg.artistAt !== false,
    artists: Array.isArray(cfg.artists) ? cfg.artists : [],
  };
}

const WORLDBOOK_ENTRY = '生图规则';

async function selectedWorldbookName(cfg) {
  let saved = null;
  try { saved = await tavo.variable.get(K.worldbookSel, 'global'); } catch (_) { saved = null; }
  return String(saved || cfg.worldbookName || '').trim();
}

function worldbookRule(cfg) {
  const start = String(cfg.startTag || 'image###');
  const end = String(cfg.endTag || '###');
  const template = String(cfg.worldbookContent || '').trim() || tr('worldbook.rule');
  return template
    .split('[[startTag]]').join(start)
    .split('[[endTag]]').join(end)
    .split('{{startTag}}').join(start)
    .split('{{endTag}}').join(end);
}

function worldbookEntry(cfg) {
  return {
    name: WORLDBOOK_ENTRY,
    content: worldbookRule(cfg),
    enabled: true,
    strategy: 'constant',
    injectionPosition: 'atDepth',
    injectionDepth: Math.max(0, Math.min(200, Number(cfg.worldbookDepth) || 1)),
    injectionRole: 'system',
    probability: 100,
  };
}

async function lorebookList() {
  try { return await tavo.lorebook.all(); } catch (_) { return []; }
}

function chatLinkIds(chat, key) {
  const list = (chat && Array.isArray(chat[key])) ? chat[key] : [];
  return list.map(item => (item && item.id != null ? item.id : item)).filter(id => id != null);
}

async function worldbookSnapshot(cfg) {
  const name = await selectedWorldbookName(cfg);
  const list = await lorebookList();
  const found = name ? list.find(item => item && item.name === name) : null;
  let entries = 0;
  if (found) {
    entries = Number(found.entries) || 0;
    try {
      const full = await tavo.lorebook.get(found.id);
      if (full && Array.isArray(full.entries)) entries = full.entries.length;
    } catch (_) { /* keep summary count */ }
  }
  let linked = false;
  try {
    const chat = await tavo.chat.current();
    linked = Boolean(found && chat && chatLinkIds(chat, 'lorebooks').some(id => String(id) === String(found.id)));
  } catch (_) { linked = false; }
  return {
    name,
    id: found ? found.id : null,
    found: Boolean(found),
    entries,
    linked,
    promptSource: promptSourceOf(cfg),
    autoLink: cfg.worldbookAutoLink !== false,
    rule: worldbookRule(cfg),
    items: list.map(item => ({ id: item.id, name: item.name, entries: Number(item.entries) || 0 })),
  };
}

async function ensureWorldbook(cfg, options = {}) {
  return withWorldbookLock(async () => {
    if (!options.force && promptSourceOf(cfg) !== 'worldbook') return null;
    const name = await selectedWorldbookName(cfg);
    if (!name) return null;
    const list = await lorebookList();
    let found = list.find(item => item && item.name === name) || null;
    if (!found && options.create) {
      try {
        const id = await tavo.lorebook.create({ name, entries: [worldbookEntry(cfg)] });
        if (id != null) found = { id, name, entries: 1 };
      } catch (_) { return null; }
    }
    if (!found) return null;
    if (options.write) {
      try {
        const full = await tavo.lorebook.get(found.id);
        if (full) {
          const entries = Array.isArray(full.entries) ? full.entries.slice() : [];
          const index = entries.findIndex(item => item && item.name === WORLDBOOK_ENTRY);
          if (index >= 0) entries[index] = Object.assign({}, entries[index], worldbookEntry(cfg));
          else entries.push(worldbookEntry(cfg));
          await tavo.lorebook.update({ id: full.id, name: full.name || name, entries });
        }
      } catch (_) { /* keep the existing book usable */ }
    }
    if (cfg.worldbookAutoLink !== false) {
      try {
        const chat = await tavo.chat.current();
        if (chat) {
          const ids = chatLinkIds(chat, 'lorebooks');
          if (!ids.some(id => String(id) === String(found.id))) {
            ids.push(found.id);
            await tavo.chat.update({ lorebooks: ids });
          }
        }
      } catch (_) { /* chat may not be writable yet */ }
    }
    return found;
  });
}

async function setWorldbookLink(linked) {
  return withWorldbookLock(async () => {
    const cfg = await effectiveConfig();
    const name = await selectedWorldbookName(cfg);
    const list = await lorebookList();
    const found = list.find(item => item && item.name === name) || null;
    if (!found) throw Object.assign(new Error('WORLDBOOK_MISSING'), { code: 'WORLDBOOK_MISSING' });
    const chat = await tavo.chat.current();
    if (!chat) throw Object.assign(new Error('NO_CHAT'), { code: 'NO_CHAT' });
    const ids = chatLinkIds(chat, 'lorebooks');
    const next = ids.filter(id => String(id) !== String(found.id));
    if (linked) next.push(found.id);
    await tavo.chat.update({ lorebooks: next });
    return worldbookSnapshot(cfg);
  });
}

async function autoLinkWorldbook() {
  try {
    const cfg = config();
    if (!cfg.enabled) return;
    if (promptSourceOf(cfg) !== 'worldbook') return;
    await ensureWorldbook(cfg, { create: true });
  } catch (_) { /* best effort */ }
}

function cancelledError() {
  return Object.assign(new Error('CANCELLED'), { code: 'CANCELLED' });
}

async function discardImage(result) {
  if (!result || !result.path) return;
  try { await tavo.file.delete(result.path, { scope: 'global' }); } catch (_) { /* ignore */ }
}

async function generateImage(prompt, options = {}) {
  prompt = core.requirePrompt(prompt);
  const cfg = await effectiveConfig();
  const source = await translatePrompt(prompt, cfg);
  const artist = await artistSettings(cfg);
  const built = core.buildPrompt(Object.assign({}, cfg, artist), source, { replaceRules: cfg.replaceRules });
  const negativePrompt = options.negativePrompt != null && String(options.negativePrompt).trim() !== ''
    ? options.negativePrompt
    : cfg.negativePrompt;
  const refs = await activeReferences();
  const requestKey = options.requestId != null ? String(options.requestId) : null;

  if (cfg.mode === 'tavo') {
    if (!tavo.image || typeof tavo.image.generate !== 'function') throw Object.assign(new Error('NO_TAVO_API'), { code: 'NO_TAVO_API' });
    if (typeof tavo.image.isAvailable === 'function' && !(await tavo.image.isAvailable())) {
      throw Object.assign(new Error('NO_TAVO_API'), { code: 'NO_TAVO_API' });
    }
    const name = safeName('image/png');
    const width = Math.max(64, Math.min(4096, Number(cfg.width) || 832));
    const height = Math.max(64, Math.min(4096, Number(cfg.height) || 1216));
    const timeout = Math.max(5, Math.min(1800, Number(cfg.timeout) || 300)) * 1000;
    const imageOptions = {
      negativePrompt,
      saveAs: name,
      scope: 'global',
      size: width + 'x' + height,
      timeout,
    };
    if (refs.vibes.length) imageOptions.referenceImages = refs.vibes.map(item => item.path);
    const controller = createController(requestKey);
    try {
      const path = await tavo.image.generate(built, imageOptions);
      if (controller.signal.aborted) {
        try { await tavo.file.delete(path, { scope: 'global' }); } catch (_) { /* ignore */ }
        throw Object.assign(new Error('CANCELLED'), { code: 'CANCELLED' });
      }
      return { path, mimeType: 'image/png', metadata: {}, prompt: built, size: 0 };
    } finally {
      releaseController(requestKey, controller);
    }
  }

  const references = [];
  for (const item of refs.vibes) {
    const dataUrl = await referenceData(item.path);
    if (dataUrl) references.push(dataUrl);
  }
  if (options.referencePath) {
    const dataUrl = await referenceData(options.referencePath);
    if (dataUrl) references.push(dataUrl);
  }
  const preciseReferences = [];
  for (const item of refs.precise) {
    const dataUrl = await referenceData(item.path);
    if (dataUrl) {
      preciseReferences.push({
        image: dataUrl,
        type: item.kind,
        strength: refs.strength,
        info: refs.info,
      });
    }
  }
  const controller = createController(requestKey);
  try {
    const result = await providers.generate(cfg, built, {
      signal: controller.signal,
      negativePrompt,
      referenceImages: references,
      referenceStrength: Math.min(1, refs.strength),
      referenceInfo: refs.info,
      preciseReferences,
      kind: options.kind || 'image',
    });
    const dataUrl = 'data:' + result.mimeType + ';base64,' + http.bytesToBase64(result.bytes);
    const path = await tavo.file.save(safeName(result.mimeType), dataUrl, { scope: 'global' });
    return { path, mimeType: result.mimeType, metadata: result.metadata || {}, prompt: built, size: result.bytes.length };
  } finally {
    releaseController(requestKey, controller);
  }
}

function imageMarkdown(alt, path) {
  return '![' + String(alt).replace(/[\[\]<>\n\r]/g, ' ') + '](' + path + ')';
}

async function appendIllustration(result, prompt, characterId) {
  const message = {
    role: 'assistant',
    content: imageMarkdown(core.imageAlt(prompt), result.path),
    hidden: false,
  };
  if (characterId != null) message.characterId = characterId;
  const id = await tavo.message.append(message);
  const messageId = id && typeof id === 'object' && id.id != null ? id.id : id;
  if (messageId != null) {
    ownMessages.add(messageId);
    if (ownMessages.size > 200) {
      for (const old of ownMessages) {
        if (ownMessages.size <= 200) break;
        ownMessages.delete(old);
      }
    }
  }
  return messageId;
}

async function lastCharacterId() {
  try {
    const messages = await tavo.message.find([-10, -1], { role: 'assistant', hidden: false });
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i] && messages[i].characterId != null) return messages[i].characterId;
    }
  } catch (_) { /* group chats may need an explicit id */ }
  return undefined;
}

async function illustrateMessage(message, options = {}) {
  const cfg = await effectiveConfig();
  const current = await tavo.message.get(message.id);
  if (!current || current.role !== 'assistant' || current.hidden) return { count: 0 };
  message = Object.assign({}, current);
  const markers = core.extractMarkers(message.content, cfg);
  if (!markers.length) return { count: 0 };
  const id = await chatId();
  const epoch = chatEpoch;
  const done = (await tavo.variable.get(K.done)) || {};
  const messageKey = String(id) + ':' + String(message.id) + ':';
  const limit = Math.max(1, Math.min(5, Number(cfg.maxImages) || 2));
  let generated = Object.keys(done).filter(key => key.startsWith(messageKey)).length;
  let count = 0;
  let offset = 0;

  for (const marker of markers) {
    if (epoch !== chatEpoch) break;
    if (generated >= limit) break;
    const key = core.markerKey(id, message.id, marker.prompt);
    if (done[key] || inflight.has(key)) continue;
    inflight.add(key);
    status(true, 'generating');
    let cancelled = false;
    try {
      const result = await generateImage(marker.prompt, { negativePrompt: cfg.negativePrompt });
      if (epoch !== chatEpoch) {
        await discardImage(result);
        cancelled = true;
        break;
      }
      const fresh = await tavo.message.get(message.id);
      let written = false;
      if (fresh && typeof fresh.content === 'string') {
        const markdown = imageMarkdown(core.imageAlt(marker.prompt), result.path);
        const start = offset == null ? -1 : marker.start + offset;
        if (start >= 0 && fresh.content.slice(start, start + marker.raw.length) === marker.raw) {
          fresh.content = fresh.content.slice(0, start) + markdown + fresh.content.slice(start + marker.raw.length);
          const updated = await tavo.message.update({ id: message.id, content: fresh.content });
          written = updated != null;
          if (written) offset += markdown.length - marker.raw.length;
        } else if (fresh.content.includes(marker.raw)) {
          fresh.content = fresh.content.replace(marker.raw, () => markdown);
          const updated = await tavo.message.update({ id: message.id, content: fresh.content });
          written = updated != null;
          offset = null;
        }
      }
      done[key] = result.path;
      generated += 1;
      await tavo.variable.set(K.done, pruneMap(done));
      await addGallery({
        id: 'img-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
        path: result.path,
        mimeType: result.mimeType,
        prompt: marker.prompt,
        mode: cfg.mode,
        createdAt: new Date().toISOString(),
        chatId: id,
        messageId: message.id,
        metadata: result.metadata || {},
        size: result.size || 0,
      });
      count += 1;
      if (!written) toast(tr('toast.writebackSkipped'));
    } catch (e) {
      if (e && e.code === 'CANCELLED') {
        cancelled = true;
        toast(tr('toast.cancelled'));
      } else {
        toast(tr('toast.failed', { error: fail(e && e.code) }));
      }
    } finally {
      inflight.delete(key);
      status(false, 'idle');
    }
    if (cancelled) break;
  }
  return { count };
}

function enqueue(task) {
  queue = queue.then(task, task).catch(() => undefined);
  return queue;
}

function pruneAutoMap(map) {
  const keys = Object.keys(map);
  if (keys.length <= 300) return map;
  const next = {};
  for (const key of keys.slice(keys.length - 300)) next[key] = map[key];
  return next;
}

function recordAutoLast(record) {
  try {
    const maybe = tavo.variable.set(K.autoLast, record);
    if (maybe && typeof maybe.catch === 'function') maybe.catch(() => {});
  } catch (_) { /* best effort */ }
}

async function plannerChat(cfg, content, model) {
  const base = String(cfg.plannerUrl || '').trim();
  if (!base) throw Object.assign(new Error('MISSING_PLANNER_URL'), { code: 'MISSING_PLANNER_URL' });
  const url = /\/chat\/completions$/i.test(base) ? base : http.joinUrl(base, '/chat/completions');
  const headers = { 'content-type': 'application/json' };
  const key = String(cfg.plannerKey || '').trim();
  if (key) headers.authorization = 'Bearer ' + key;
  const timeout = Math.max(5, Number(cfg.plannerTimeout) || 120) * 1000;
  const selectedModel = String(model || cfg.plannerModel || '').trim();
  if (!selectedModel) throw Object.assign(new Error('MISSING_PLANNER_MODEL'), { code: 'MISSING_PLANNER_MODEL' });
  const response = await http.request(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: selectedModel,
      messages: [{ role: 'user', content }],
      temperature: 0.7,
      stream: false,
    }),
  }, { timeout });
  await http.ensureOk(response);
  const data = await http.readJSON(response);
  const text = data && data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content
    : '';
  if (typeof text !== 'string' || !text.trim()) {
    throw Object.assign(new Error('EMPTY_PLANNER'), { code: 'EMPTY_PLANNER' });
  }
  return text;
}

async function plannerGenerate(cfg, content) {
  if (String(cfg.plannerMode || 'tavo') !== 'custom') {
    return {
      text: await tavo.text.generate(content, { context: false }),
      source: 'tavo',
      model: '',
    };
  }
  const model = String(cfg.plannerModel || '').trim();
  if (!model) throw Object.assign(new Error('MISSING_PLANNER_MODEL'), { code: 'MISSING_PLANNER_MODEL' });
  return {
    text: await plannerChat(cfg, content, model),
    source: 'api',
    model,
  };
}

async function planAutoPrompt(cfg) {
  const recent = await tavo.message.find([-6, -1], { hidden: false });
  const context = recent
    .map(item => (item.role === 'user' ? 'User: ' : 'Character: ') + String(item.content || ''))
    .join('\n')
    .slice(-5000);
  const mode = String(cfg.autoIllustrateMode || 'smart');
  const customInstruction = String(cfg.autoInstruction || '').trim();
  const instruction = customInstruction || tr(mode === 'always' ? 'auto.instruction.always' : 'auto.instruction.smart');
  const style = String(cfg.autoIllustrateStyle || '').trim();
  const promptText = instruction + (style ? '\n' + tr('auto.style', { style }) : '');
  const started = Date.now();
  const content = promptText + '\n\n' + context;
  const generated = await plannerGenerate(cfg, content);
  const raw = generated.text;
  const source = generated.source;
  const model = generated.model;
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```[a-z]*\n?/i, '')
    .replace(/```$/g, '')
    .trim();
  const refusal = core.isRefusal(cleaned);
  const normalized = cleaned.replace(/^[*_`"'\s]+|[*_`"'\s]+$/g, '');
  const noImage = !cleaned || /^NO_IMAGE\b/i.test(normalized) || refusal;
  const prompt = noImage
    ? ''
    : cleaned.split('\n')[0].trim().replace(/^["'\u201c\u201d]+|["'\u201c\u201d]+$/g, '').slice(0, 800);
  return { raw: String(raw || ''), cleaned, prompt, noImage, refusal, mode, source, model, ms: Date.now() - started };
}

async function autoIllustrate(message, cfg) {
  const id = await chatId();
  const epoch = chatEpoch;
  const effective = await effectiveConfig();
  if (strictMarkers(effective) || !effective.autoGenerate || !effective.autoIllustrate) return { skipped: true };
  const key = id + ':' + message.id;
  const done = (await tavo.variable.get(K.auto)) || {};
  if (done[key] || inflight.has('auto:' + key)) return { skipped: true };
  inflight.add('auto:' + key);
  status(true, 'planning');
  let plannedPrompt = '';
  try {
    const plan = await planAutoPrompt(effective);
    if (epoch !== chatEpoch) return { skipped: true };
    if (strictMarkers(config())) return { skipped: true, reason: 'strict-markers' };
    if (!plan.prompt) {
      const reason = plan.refusal ? 'refusal' : plan.noImage ? 'no_image' : 'empty';
      done[key] = { status: 'skip', reason, at: new Date().toISOString() };
      await tavo.variable.set(K.auto, pruneAutoMap(done));
      recordAutoLast({ status: 'skip', reason, messageId: message.id, raw: String(plan.raw || '').slice(0, 400), at: new Date().toISOString() });
      return { skipped: true, reason };
    }
    const prompt = plan.prompt;
    plannedPrompt = prompt;
    status(true, 'generating');
    const result = await generateImage(prompt, { negativePrompt: effective.negativePrompt });
    if (epoch !== chatEpoch) {
      await discardImage(result);
      return { skipped: true };
    }
    const fresh = await tavo.message.get(message.id);
    let written = false;
    if (fresh && String(fresh.content || '') === String(message.content || '')) {
      const updated = await tavo.message.update({
        id: message.id,
        content: String(fresh.content || '') + '\n\n' + imageMarkdown(core.imageAlt(prompt), result.path),
      });
      written = updated != null;
    }
    done[key] = { status: 'done', prompt, path: result.path, at: new Date().toISOString() };
    recordAutoLast({ status: 'done', prompt, path: result.path, written, messageId: message.id, at: new Date().toISOString() });
    await tavo.variable.set(K.auto, pruneAutoMap(done));
    await addGallery({
      id: 'img-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      path: result.path,
      mimeType: result.mimeType,
      prompt,
      mode: effective.mode,
      createdAt: new Date().toISOString(),
      chatId: id,
      messageId: message.id,
      metadata: Object.assign({ auto: true }, result.metadata || {}),
      size: result.size || 0,
    });
    return { created: true, path: result.path, prompt, written };
  } catch (e) {
    if (e && e.code !== 'CANCELLED') {
      recordAutoLast({ status: 'error', code: (e && e.code) || 'ERROR', prompt: plannedPrompt, messageId: message.id, at: new Date().toISOString() });
    }
    if (!autoErrorShown && e && e.code !== 'CANCELLED') {
      autoErrorShown = true;
      toast(tr('toast.autoFailed', { error: fail(e && e.code) }));
    }
    return { skipped: true, error: (e && e.code) || 'ERROR' };
  } finally {
    inflight.delete('auto:' + key);
    status(false, 'idle');
  }
}

async function handleCommand(action, payload, requestId) {
  const cfg = await effectiveConfig();
  switch (action) {
    case 'generate': {
      const prompt = core.requirePrompt(payload.prompt);
      status(true, 'generating');
      const chatAtStart = await chatId();
      const epoch = chatEpoch;
      try {
        const result = await generateImage(prompt, {
          negativePrompt: payload.negativePrompt,
          referencePath: payload.referencePath,
          kind: payload.kind,
          requestId,
        });
        if (epoch !== chatEpoch) {
          await discardImage(result);
          throw cancelledError();
        }
        let messageId = payload.targetMessageId;
        if (messageId != null) {
          const target = await tavo.message.get(messageId);
          if (target) {
            const content = String(target.content || '') + '\n\n' + imageMarkdown(core.imageAlt(prompt), result.path);
            await tavo.message.update({ id: messageId, content });
          }
        } else {
          messageId = await appendIllustration(result, prompt, await lastCharacterId());
        }
        const item = await addGallery({
          id: 'img-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
          path: result.path,
          mimeType: result.mimeType,
          prompt,
          mode: cfg.mode,
          createdAt: new Date().toISOString(),
          chatId: chatAtStart,
          messageId: messageId == null ? null : messageId,
          metadata: result.metadata || {},
          size: result.size || 0,
        });
        return { id: item.id, path: result.path, messageId, mimeType: result.mimeType, prompt };
      } finally {
        status(false, 'idle');
      }
    }
    case 'plan': {
      const context = String(payload.text || '').trim();
      let source = context;
      if (!source) {
        const recent = await tavo.message.find([-6, -1], { hidden: false });
        source = recent.map(message => String(message.content || '')).join('\n').slice(-4000);
      }
      if (!source) throw Object.assign(new Error('EMPTY_CONTEXT'), { code: 'EMPTY_CONTEXT' });
        const instruction = tr('plan.instruction');
      const generated = await plannerGenerate(cfg, instruction + '\n\n' + source);
      const prompt = String(generated.text || '').trim().replace(/^```[a-z]*\n?|```$/g, '').trim();
      if (!prompt) throw Object.assign(new Error('EMPTY_PROMPT'), { code: 'EMPTY_PROMPT' });
      return { prompt: core.truncate(prompt, 2000) };
    }
    case 'gallery':
      return { items: await gallery() };
    case 'galleryStats': {
      const items = await gallery();
      return {
        count: items.length,
        bytes: items.reduce((sum, item) => sum + (Number(item.size) || 0), 0),
      };
    }
    case 'clearGallery': {
      return withGalleryLock(async () => {
        const items = await gallery();
        let removed = 0;
        for (const item of items) {
          if (!item || !item.path) continue;
          const referenced = await pathReferenced(item.path, item.messageId);
          if (!referenced) {
            try { await tavo.file.delete(item.path, { scope: 'global' }); removed += 1; } catch (_) { /* ignore */ }
          }
        }
        await tavo.variable.set(K.gallery, [], 'global');
        emit('chatu8-gallery-changed', {});
        return { removed, items: [] };
      });
    }
    case 'refs':
      return { items: await refsList() };
    case 'importRef': {
      if (!tavo.file || typeof tavo.file.import !== 'function') {
        throw Object.assign(new Error('NO_FILE_API'), { code: 'NO_FILE_API' });
      }
      const picked = await tavo.file.import({ extensions: ['png', 'jpg', 'jpeg', 'webp'], multiple: true });
      const files = Array.isArray(picked) ? picked : (picked ? [picked] : []);
      const refs = await refsList();
      let added = 0;
      for (const file of files.slice(0, 8)) {
        if (!file || !file.path) continue;
        const size = Number(file.size) || 0;
        if (size > 12 * 1024 * 1024) continue;
        let dataUrl;
        try { dataUrl = await tavo.file.load(file.path, { encoding: 'dataUrl' }); } catch (_) { continue; }
        if (!dataUrl) continue;
        const ext = (String(file.name || '').match(/\.(png|jpe?g|webp)$/i) || ['.png'])[0];
        const path = await tavo.file.save('chatu8-ref-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6) + ext, dataUrl, { scope: 'global' });
        refs.unshift({
          id: 'ref-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
          path,
          name: String(file.name || path),
          size,
          kind: 'vibe',
          createdAt: new Date().toISOString(),
        });
        added += 1;
      }
      const trimmed = refs.slice(0, 50);
      await tavo.variable.set(K.refs, trimmed, 'global');
      return { items: trimmed, added };
    }
    case 'deleteRef': {
      const refs = await refsList();
      const item = refs.find(entry => String(entry.id) === String(payload.id));
      const next = refs.filter(entry => String(entry.id) !== String(payload.id));
      await tavo.variable.set(K.refs, next, 'global');
      if (item && item.path) {
        try { await tavo.file.delete(item.path, { scope: 'global' }); } catch (_) { /* ignore */ }
      }
      const active = (await tavo.variable.get(K.refsActive).catch(() => null)) || {};
      if (Array.isArray(active.ids)) {
        active.ids = active.ids.filter(id => String(id) !== String(payload.id));
        await tavo.variable.set(K.refsActive, active);
      }
      return { items: next };
    }
    case 'setRefs': {
      const ids = Array.isArray(payload.ids) ? payload.ids.map(String).slice(0, 4) : [];
      const active = {
        ids,
        strength: clampRange(payload.strength, 1, 0, 5),
        info: clamp01(payload.info, 1),
      };
      await tavo.variable.set(K.refsActive, active);
      return active;
    }
    case 'setRefKind': {
      const kinds = ['vibe', 'character', 'character_style', 'style', 'costume'];
      const kind = kinds.includes(payload.kind) ? payload.kind : 'vibe';
      const refs = await refsList();
      const item = refs.find(entry => String(entry.id) === String(payload.id));
      if (item) item.kind = kind;
      await tavo.variable.set(K.refs, refs, 'global');
      return { items: refs };
    }
    case 'delete':
      return { item: await removeGallery(payload.id) };
    case 'export': {
      const item = (await gallery()).find(entry => String(entry.id) === String(payload.id));
      if (!item) throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
      await tavo.file.export(item.path);
      return { path: item.path };
    }
    case 'preview': {
      const item = (await gallery()).find(entry => String(entry.id) === String(payload.id));
      if (!item) throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
      tavo.utils.preview(item.path);
      return { path: item.path };
    }
    case 'presets':
      return {
        items: await presets(),
        active: await tavo.variable.get(K.activePreset, 'global').catch(() => null),
      };
    case 'savePreset': {
      const name = String(payload.name || '').trim();
      if (!name) throw Object.assign(new Error('EMPTY_NAME'), { code: 'EMPTY_NAME' });
      const list = await presets();
      const next = list.filter(item => item.name !== name);
      const saved = {
        name,
        prefix: String(payload.prefix || ''),
        suffix: String(payload.suffix || ''),
        negative: String(payload.negative || ''),
        params: sanitizeParams(payload.params),
      };
      next.unshift(saved);
      await tavo.variable.set(K.presets, next.slice(0, 50), 'global');
      const active = await tavo.variable.get(K.activePreset, 'global').catch(() => null);
      const activeName = active && typeof active === 'object' ? active.name : active;
      if (activeName === name) await tavo.variable.set(K.activePreset, saved, 'global');
      return { items: next, activePreset: activeName === name ? saved : active };
    }
    case 'deletePreset': {
      const list = (await presets()).filter(item => item.name !== payload.name);
      await tavo.variable.set(K.presets, list, 'global');
      const active = await tavo.variable.get(K.activePreset, 'global').catch(() => null);
      const activeName = active && typeof active === 'object' ? active.name : active;
      if (activeName === payload.name) {
        await tavo.variable.set(K.activePreset, null, 'global');
        return { items: list, activePreset: null };
      }
      return { items: list, activePreset: active };
    }
    case 'setPreset': {
      const item = (await presets()).find(entry => entry.name === payload.name) || null;
      await tavo.variable.set(K.activePreset, item, 'global');
      return { preset: item };
    }
    case 'connection': {
      if (cfg.mode === 'tavo') {
        const available = typeof tavo.image.isAvailable === 'function' ? await tavo.image.isAvailable() : false;
        return { ok: available, mode: 'tavo' };
      }
      return providers.testConnection(cfg);
    }
    case 'config': {
      return {
        mode: cfg.mode,
        autoGenerate: Boolean(cfg.autoGenerate),
        startTag: cfg.startTag,
        endTag: cfg.endTag,
        width: cfg.width,
        height: cfg.height,
        steps: cfg.steps,
        activePreset: await tavo.variable.get(K.activePreset, 'global').catch(() => null),
      };
    }
    case 'importSettings': {
      const picked = await tavo.file.import({ extensions: ['json'] });
      const files = Array.isArray(picked) ? picked : (picked ? [picked] : []);
      if (!files.length) return { imported: 0, cancelled: true };
      const raw = await tavo.file.load(files[0].path, { encoding: 'utf8' });
      let data;
      try { data = JSON.parse(raw); } catch (_) { throw Object.assign(new Error('INVALID_JSON'), { code: 'INVALID_JSON' }); }
      if (!data || typeof data !== 'object') throw Object.assign(new Error('INVALID_JSON'), { code: 'INVALID_JSON' });
      const incoming = Array.isArray(data.presets) ? data.presets : (Array.isArray(data) ? data : []);
      const existing = await presets();
      const byName = new Map(existing.map(item => [item.name, item]));
      let imported = 0;
      for (const preset of incoming.slice(0, 50)) {
        if (!preset || typeof preset.name !== 'string' || !preset.name.trim()) continue;
        const name = preset.name.trim();
        const record = {
          name,
          prefix: String(preset.prefix || ''),
          suffix: String(preset.suffix || ''),
          negative: String(preset.negative || ''),
          params: sanitizeParams(preset.params),
        };
        if (!byName.has(name)) imported += 1;
        byName.set(name, record);
      }
      const next = Array.from(byName.values()).slice(0, 50);
      await tavo.variable.set(K.presets, next, 'global');
      const activeRaw = data.activePreset;
      const activeName = activeRaw && typeof activeRaw === 'object' ? activeRaw.name : activeRaw;
      const active = activeName ? next.find(item => item.name === activeName) || null : null;
      if (data.activePreset !== undefined) await tavo.variable.set(K.activePreset, active, 'global');
      if (data.artist && typeof data.artist === 'object' && !Array.isArray(data.artist)) {
        const artist = {
          enabled: !!data.artist.enabled,
          at: data.artist.at !== false,
          items: (Array.isArray(data.artist.items) ? data.artist.items : [])
            .map(item => ({ name: String((item && item.name) || '').trim(), tags: String((item && item.tags) || '').trim() }))
            .filter(item => item.tags),
        };
        await tavo.variable.set(K.artist, artist, 'global');
      }
      if (typeof data.worldbookSel === 'string' && data.worldbookSel.trim()) {
        await tavo.variable.set(K.worldbookSel, data.worldbookSel.trim(), 'global');
      }
      return { imported, presets: next, activePreset: active, configIgnored: true };
    }
    case 'exportSettings': {
      const safe = {};
      for (const key of Object.keys(cfg)) {
        if (/key|token|auth|password|secret/i.test(key)) continue;
        safe[key] = cfg[key];
      }
      const artist = await artistSettings(cfg);
      const rawPresets = await presets();
      const exportPresets = rawPresets.map(item => ({
        name: String(item.name || ''),
        prefix: String(item.prefix || ''),
        suffix: String(item.suffix || ''),
        negative: String(item.negative || ''),
        params: sanitizeParams(item.params),
      }));
      const rawActive = await tavo.variable.get(K.activePreset, 'global').catch(() => null);
      const active = rawActive && typeof rawActive === 'object'
        ? {
          name: String(rawActive.name || ''),
          prefix: String(rawActive.prefix || ''),
          suffix: String(rawActive.suffix || ''),
          negative: String(rawActive.negative || ''),
          params: sanitizeParams(rawActive.params),
        }
        : rawActive;
      const payload = {
        format: 'chatu8-settings',
        version: 1,
        exportedAt: new Date().toISOString(),
        config: safe,
        presets: exportPresets,
        activePreset: active,
        artist: { enabled: artist.artistEnabled, at: artist.artistAt, items: artist.artists },
        worldbookSel: await selectedWorldbookName(cfg),
      };
      const path = await tavo.file.save('chatu8-settings.json', JSON.stringify(payload, null, 2), { scope: 'global' });
      await tavo.file.export(path);
      return { path };
    }
    case 'cancel': {
      const rid = payload && payload.requestId;
      if (rid != null) {
        const controller = controllers.get(String(rid));
        if (!controller) return { cancelled: false };
        try { controller.abort(); } catch (_) { /* ignore */ }
        return { cancelled: true };
      }
      const any = controllers.size > 0 || backgroundControllers.size > 0;
      abortAllControllers();
      return { cancelled: any };
    }
    case 'getArtist': {
      const cfg = config();
      const value = await artistSettings(cfg);
      return { enabled: value.artistEnabled, at: value.artistAt, items: value.artists };
    }
    case 'setArtist': {
      const items = (Array.isArray(payload && payload.items) ? payload.items : [])
        .map(item => ({
          name: String((item && item.name) || '').trim(),
          tags: String((item && item.tags) || '').trim(),
        }))
        .filter(item => item.tags);
      const record = { enabled: !!(payload && payload.enabled), at: !(payload && payload.at === false), items };
      await tavo.variable.set(K.artist, record, 'global');
      return record;
    }
    case 'worldbookStatus':
      return await worldbookSnapshot(cfg);
    case 'selectWorldbook': {
      const name = String((payload && payload.name) || '').trim();
      if (!name) throw Object.assign(new Error('EMPTY_NAME'), { code: 'EMPTY_NAME' });
      await tavo.variable.set(K.worldbookSel, name, 'global');
      const next = await effectiveConfig();
      await ensureWorldbook(next, { force: true });
      return await worldbookSnapshot(next);
    }
    case 'createWorldbook': {
      const next = await effectiveConfig();
      await ensureWorldbook(next, { create: true, write: true, force: true });
      return await worldbookSnapshot(next);
    }
    case 'writeWorldbook': {
      const next = await effectiveConfig();
      await ensureWorldbook(next, { write: true, force: true });
      return await worldbookSnapshot(next);
    }
    case 'linkWorldbook':
      return await setWorldbookLink(true);
    case 'unlinkWorldbook':
      return await setWorldbookLink(false);
    case 'floatState':
      return { visible: (await tavo.variable.get(K.floatVisible)) !== false };
    case 'setFloat': {
      const visible = !(payload && payload.visible === false);
      await tavo.variable.set(K.floatVisible, visible);
      return { visible };
    }
    case 'latestImage': {
      const id = await chatId();
      const items = await gallery();
      const item = items.find(entry => String(entry.chatId) === String(id)
        && !/^video\//i.test(String(entry.mimeType || ''))
        && !/\.(mp4|webm)([?#]|$)/i.test(String(entry.path || ''))) || null;
      return { item };
    }
    case 'autoCheck': {
      const targetId = payload && payload.messageId;
      if (targetId == null) return { action: 'missing' };
      const target = await tavo.message.get(targetId);
      if (!target) return { action: 'missing' };
      return { action: handleNewMessage(target, 'poll') };
    }
    default:
      throw Object.assign(new Error('UNKNOWN_ACTION'), { code: 'UNKNOWN_ACTION' });
  }
}

safeOn('chatu8-command', async event => {
  const requestId = event && event.requestId;
  const action = event && event.action;
  try {
    const result = await handleCommand(action, (event && event.payload) || {}, requestId);
    emit('chatu8-result', { requestId, ok: true, result });
  } catch (e) {
    emit('chatu8-result', {
      requestId,
      ok: false,
      error: { code: (e && e.code) || 'ERROR', message: fail(e && e.code) },
    });
  }
});

function safeOn(type, handler) {
  try {
    tavo.plugin.on(type, handler);
  } catch (_) { /* hook not supported by this host */ }
}

function safeAction(method, id, handler) {
  try {
    if (tavo.plugin && typeof tavo.plugin[method] === 'function') tavo.plugin[method](id, handler);
  } catch (_) { /* action not supported by this host */ }
}

function handleNewMessage(message, source) {
  const cfg = config();
  const content = String((message && message.content) || '');
  const info = {
    at: new Date().toISOString(),
    source: source || 'added',
    messageId: message && message.id,
    role: message && message.role,
    hidden: !!(message && message.hidden),
    length: content.trim().length,
    hasImage: /!\[[^\]]*\]\(files\//.test(content),
    enabled: !!cfg.enabled,
    autoIllustrate: !!cfg.autoIllustrate,
    autoGenerate: !!cfg.autoGenerate,
    action: 'ignored',
  };
  const mark = action => {
    info.action = action;
    try {
      const maybe = tavo.variable.set(K.autoEvent, info);
      if (maybe && typeof maybe.catch === 'function') maybe.catch(() => {});
    } catch (_) { /* best effort */ }
  };
  if (!cfg.enabled) { mark('disabled'); return 'disabled'; }
  if (!message || message.role !== 'assistant' || message.hidden) { mark('not-assistant'); return 'not-assistant'; }
  if (ownMessages.has(message.id)) { mark('own-message'); return 'own-message'; }
  let markers = [];
  try { markers = core.extractMarkers(content, cfg); } catch (_) { markers = []; }
  if (markers.length) {
    mark('marker');
    if (cfg.autoGenerate) {
      const epoch = chatEpoch;
      enqueue(() => epoch === chatEpoch && config().enabled && config().autoGenerate
        ? illustrateMessage(message) : undefined);
    }
    return 'marker';
  }
  if (core.isRefusal(content)) { mark('refusal'); return 'refusal'; }
  if (promptSourceOf(cfg) === 'worldbook') { mark('worldbook-only'); return 'worldbook-only'; }
  if (strictMarkers(cfg)) { mark('strict-markers'); return 'strict-markers'; }
  if (!cfg.autoGenerate || !cfg.autoIllustrate) { mark('auto-off'); return 'auto-off'; }
  if (info.hasImage) { mark('has-image'); return 'has-image'; }
  if (content.trim().length < 20) { mark('too-short'); return 'too-short'; }
  mark('auto');
  enqueue(() => autoIllustrate(message, cfg));
  return 'auto';
}

safeOn('message:added', event => {
  if (event && event.message) handleNewMessage(event.message, 'added');
});

safeOn('message:changed', event => {
  if (!event || !event.message) return;
  const change = event.change;
  if (change && change !== 'added' && change !== 'updated') return;
  if (change === 'updated') {
    const cfg = config();
    let markers = [];
    try { markers = core.extractMarkers(String(event.message.content || ''), cfg); } catch (_) { markers = []; }
    if (!markers.length) return;
  }
  handleNewMessage(event.message, 'changed');
});

safeOn('chat:opened', event => {
  abortAllControllers();
  chatEpoch += 1;
  inflight.clear();
  ownMessages.clear();
  currentChatId = event && event.chatId != null ? event.chatId : null;
  emit('chatu8-chat-changed', { chatId: currentChatId });
  setTimeout(autoLinkWorldbook, 1200);
});

safeOn('chat:closed', () => {
  abortAllControllers();
  chatEpoch += 1;
  currentChatId = null;
  emit('chatu8-chat-changed', { chatId: null });
  inflight.clear();
  ownMessages.clear();
});

safeAction('onInputAction', 'chatu8-panel', async () => {
  emit('chatu8-open-panel', { tab: 'editor' });
});

safeAction('onSidebarAction', 'chatu8-panel', async () => {
  emit('chatu8-open-panel', { tab: 'editor' });
});

safeAction('onInputAction', 'chatu8-float-toggle', async () => {
  emit('chatu8-float-toggle', {});
});

safeAction('onInputAction', 'chatu8-quick', async () => {
  const cfg = await effectiveConfig();
  let prompt = '';
  try { prompt = String(await tavo.input.get()).trim(); } catch (_) { prompt = ''; }
  if (!prompt) {
    const answer = await tavo.utils.ask({ question: tr('ask.prompt') });
    if (!answer || answer.status !== 'answered') return;
    prompt = String(answer.answer || '').trim();
  }
  if (!prompt) return;
  status(true, 'generating');
  try {
    const chatAtStart = await chatId();
    const epoch = chatEpoch;
    const result = await generateImage(prompt, {});
    if (epoch !== chatEpoch) {
      await discardImage(result);
      throw cancelledError();
    }
    const messageId = await appendIllustration(result, prompt, await lastCharacterId());
    await addGallery({
      id: 'img-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      path: result.path,
      mimeType: result.mimeType,
      prompt,
      mode: cfg.mode,
      createdAt: new Date().toISOString(),
      chatId: chatAtStart,
      messageId: messageId == null ? null : messageId,
      metadata: result.metadata || {},
      size: result.size || 0,
    });
    toast(tr('toast.done'));
  } catch (e) {
    toast(tr('toast.failed', { error: fail(e && e.code) }));
  } finally {
    status(false, 'idle');
  }
});

safeAction('onLastMessageAction', 'chatu8-illustrate', async event => {
  const message = await tavo.message.get(event.messageId);
  if (!message) return;
  const cfg = await effectiveConfig();
  const markers = core.extractMarkers(message.content, cfg);
  if (markers.length) {
    await enqueue(() => illustrateMessage(message));
    return;
  }
  const answer = await tavo.utils.ask({
    question: tr('ask.prompt'),
    defaultValue: core.truncate(String(message.content || '').replace(/\s+/g, ' '), 120),
  });
  if (!answer || answer.status !== 'answered') return;
  const prompt = String(answer.answer || '').trim();
  if (!prompt) return;
  status(true, 'generating');
  try {
    const chatAtStart = await chatId();
    const epoch = chatEpoch;
    const result = await generateImage(prompt, {});
    if (epoch !== chatEpoch) {
      await discardImage(result);
      throw cancelledError();
    }
    const target = await tavo.message.get(event.messageId);
    if (target) {
      await tavo.message.update({
        id: event.messageId,
        content: String(target.content || '') + '\n\n' + imageMarkdown(core.imageAlt(prompt), result.path),
      });
    }
    await addGallery({
      id: 'img-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      path: result.path,
      mimeType: result.mimeType,
      prompt,
      mode: cfg.mode,
      createdAt: new Date().toISOString(),
      chatId: chatAtStart,
      messageId: target ? event.messageId : null,
      metadata: result.metadata || {},
      size: result.size || 0,
    });
    toast(tr(target ? 'toast.done' : 'toast.writebackSkipped'));
  } catch (e) {
    toast(tr('toast.failed', { error: fail(e && e.code) }));
  } finally {
    status(false, 'idle');
  }
});

setTimeout(autoLinkWorldbook, 3000);
