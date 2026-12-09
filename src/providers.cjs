/* st-chatu8 (智绘姬) — Tavo direct provider port.
 * Copyright (C) 从前跟你一样 (github.com/damoshen123).
 * Original work licensed under Aladdin Free Public License (AFPL) version 9.
 * Modified for Tavo: direct fetch, bounded binary results, sanitized errors,
 * configurable API workflows and local protocol tests. See ../LICENSE.
 * AFPL is not an open-source license: redistribution must retain attribution,
 * include complete source, remain free of charge, and use the same license.
 * No warranty.
 */
'use strict';

const { unzipSync } = require('fflate');
const http = require('./http.cjs');
const { requirePrompt, hasPrompt } = require('./core.cjs');

const { error, joinUrl, request, readBytes, readJSON, ensureOk, base64ToBytes,
  bytesToBase64, mediaResult, downloadMedia, parseExtra, replaceWorkflow } = http;

function value(cfg, key, fallback) {
  const v = cfg[key];
  if (v === undefined || v === null || v === '') return fallback;
  return v;
}

function number(cfg, key, fallback) {
  const v = Number(value(cfg, key, fallback));
  return Number.isFinite(v) ? v : fallback;
}

function dimensions(cfg) {
  const width = Math.max(64, Math.min(4096, Math.round(number(cfg, 'width', 832))));
  const height = Math.max(64, Math.min(4096, Math.round(number(cfg, 'height', 1216))));
  return { width, height };
}

function common(cfg, prompt, opts = {}) {
  requirePrompt(prompt);
  const { width, height } = dimensions(cfg);
  const pieces = [value(cfg, 'positivePrefix', ''), prompt, value(cfg, 'positiveSuffix', '')]
    .map(item => String(item || '').trim())
    .filter(Boolean);
  return {
    prompt: pieces.join(', '),
    negative: String(opts.negativePrompt != null ? opts.negativePrompt : value(cfg, 'negativePrompt', '') || ''),
    width,
    height,
    steps: Math.max(1, Math.min(150, Math.round(number(cfg, 'steps', 28)))),
    cfg: number(cfg, 'cfgScale', 5),
    seed: Math.round(number(cfg, 'seed', -1)),
    timeout: Math.max(5, Math.min(1800, Math.round(number(cfg, 'timeout', 300)))) * 1000,
  };
}

function authHeader(raw) {
  const auth = String(raw || '').trim();
  if (!auth) return {};
  if (/^(basic|bearer)\s/i.test(auth)) return { Authorization: auth };
  if (auth.includes(':')) return { Authorization: 'Basic ' + btoa(auth) };
  return { Authorization: 'Bearer ' + auth };
}

function sdPayload(cfg, v) {
  const payload = {
    prompt: v.prompt,
    negative_prompt: v.negative,
    width: v.width,
    height: v.height,
    steps: v.steps,
    cfg_scale: v.cfg,
    seed: v.seed,
  };
  const sampler = value(cfg, 'sdSampler', '');
  const scheduler = value(cfg, 'sdScheduler', '');
  if (sampler) payload.sampler_name = sampler;
  if (scheduler) payload.scheduler = scheduler;
  const model = value(cfg, 'sdModel', '');
  const vae = value(cfg, 'sdVae', '');
  if (model || vae) {
    payload.override_settings = {};
    if (model) payload.override_settings.sd_model_checkpoint = model;
    if (vae) payload.override_settings.sd_vae = vae;
    payload.override_settings_restore_afterwards = true;
  }
  payload.send_images = true;
  payload.save_images = false;
  Object.assign(payload, parseExtra(cfg.sdExtra));
  requirePrompt(payload.prompt);
  return payload;
}

async function sd(cfg, prompt, opts) {
  const v = common(cfg, prompt, opts);
  const url = joinUrl(value(cfg, 'sdUrl', ''), '/sdapi/v1/txt2img');
  const response = await request(url, {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, authHeader(cfg.sdAuth)),
    body: JSON.stringify(sdPayload(cfg, v)),
  }, { signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl });
  await ensureOk(response);
  const data = await readJSON(response);
  const first = data && Array.isArray(data.images) ? data.images[0] : null;
  if (!first) throw error('NO_IMAGE');
  let metadata = { seed: v.seed };
  if (data.info) {
    try {
      const info = typeof data.info === 'string' ? JSON.parse(data.info) : data.info;
      if (info && Number.isFinite(Number(info.seed))) metadata.seed = Number(info.seed);
    } catch (_) { /* info is optional */ }
  }
  return mediaResult(base64ToBytes(first), metadata);
}

function novelaiParameters(cfg, v) {
  const model = String(value(cfg, 'novelaiModel', 'nai-diffusion-4-5-full'));
  const params = {
    width: v.width,
    height: v.height,
    scale: v.cfg,
    sampler: value(cfg, 'novelaiSampler', 'k_euler_ancestral'),
    steps: v.steps,
    n_samples: 1,
    ucPreset: 0,
    qualityToggle: true,
    negative_prompt: v.negative,
    seed: v.seed > 0 ? v.seed : Math.floor(Math.random() * 4294967295),
    sm: false,
    sm_dyn: false,
    dynamic_thresholding: false,
    controlnet_strength: 1,
    legacy: false,
    add_original_image: true,
    cfg_rescale: 0,
    noise_schedule: 'karras',
  };
  if (/-4(?:-|$)|4-5/.test(model)) {
    params.v4_prompt = {
      caption: { base_caption: v.prompt, char_captions: [] },
      use_coords: false,
      use_order: true,
    };
    params.v4_negative_prompt = {
      caption: { base_caption: v.negative, char_captions: [] },
      legacy_uc: false,
    };
  }
  Object.assign(params, parseExtra(cfg.novelaiExtra));
  if (Object.prototype.hasOwnProperty.call(params, 'v4_prompt')) {
    requirePrompt(params.v4_prompt && params.v4_prompt.caption && params.v4_prompt.caption.base_caption);
  }
  return params;
}

function firstImageFromZip(bytes) {
  const files = unzipSync(bytes);
  const names = Object.keys(files).filter(name => /\.(png|jpe?g|webp)$/i.test(name));
  names.sort((a, b) => {
    const rank = name => (/image_0\./i.test(name) ? 0 : 1);
    return rank(a) - rank(b) || a.localeCompare(b);
  });
  if (!names.length) throw error('NO_IMAGE');
  return files[names[0]];
}

function novelaiEndpoint(cfg) {
  const base = String(value(cfg, 'novelaiUrl', 'https://image.novelai.net')).trim().replace(/\/+$/, '');
  if (/\/(?:ai\/)?generate-image$/i.test(base)) return base;
  const suffix = String(value(cfg, 'novelaiPath', '/ai/generate-image')).trim() || '/ai/generate-image';
  return base + (suffix.startsWith('/') ? suffix : '/' + suffix);
}

async function novelai(cfg, prompt, opts) {
  const v = common(cfg, prompt, opts);
  const key = String(value(cfg, 'novelaiKey', '')).trim();
  if (!key) throw error('MISSING_KEY');
  const url = novelaiEndpoint(cfg);
  const body = {
    input: v.prompt,
    model: value(cfg, 'novelaiModel', 'nai-diffusion-4-5-full'),
    action: 'generate',
    parameters: novelaiParameters(cfg, v),
  };
  const refs = Array.isArray(opts.referenceImages) ? opts.referenceImages.slice(0, 4) : [];
  if (refs.length) {
    const clean = refs.map(item => String(item).replace(/^data:[^;]+;base64,/, ''));
    const strength = Number(opts.referenceStrength);
    const info = Number(opts.referenceInfo);
    body.parameters.reference_image_multiple = clean;
    body.parameters.reference_information_extracted_multiple = clean.map(() => (Number.isFinite(info) ? Math.min(1, Math.max(0, info)) : 1));
    body.parameters.reference_strength_multiple = clean.map(() => (Number.isFinite(strength) ? Math.min(1, Math.max(0, strength)) : 0.6));
  }
  const precise = Array.isArray(opts.preciseReferences) ? opts.preciseReferences.slice(0, 4) : [];
  if (precise.length) {
    const captionFor = item => {
      if (item.type === 'character_style') return item.preferSameOutfit ? 'character&style' : 'character&style_anyoutfit';
      if (item.type === 'character') return item.preferSameOutfit ? 'character_mainoutfit' : 'character';
      if (item.type === 'style') return 'style';
      if (item.type === 'costume') return 'costume';
      return 'character';
    };
    const clamp = (value, fallback, max) => {
      const number = Number(value);
      return Number.isFinite(number) ? Math.min(max, Math.max(0, number)) : fallback;
    };
    body.parameters.director_reference_images = precise.map(item => String(item.image).replace(/^data:[^;]+;base64,/, ''));
    body.parameters.director_reference_descriptions = precise.map(item => ({
      caption: { base_caption: captionFor(item), char_captions: [] },
      legacy_uc: false,
    }));
    body.parameters.director_reference_information_extracted = precise.map(item => clamp(item.info, 1, 1));
    body.parameters.director_reference_strength_values = precise.map(item => clamp(item.strength, 1, 5));
    body.parameters.director_reference_secondary_strength_values = precise.map(() => 0);
    body.parameters.normalize_reference_strength_multiple = true;
  }
  const response = await request(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: '*/*',
      Authorization: 'Bearer ' + key,
    },
    body: JSON.stringify(body),
  }, { signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl });
  await ensureOk(response);
  const type = (response.headers && response.headers.get && response.headers.get('content-type')) || '';
  let bytes;
  if (/zip|octet-stream/i.test(type)) {
    bytes = firstImageFromZip(await readBytes(response));
  } else if (/^image\//i.test(type)) {
    return mediaResult(await readBytes(response), { seed: v.seed });
  } else {
    const data = await readJSON(response);
    const image = data && Array.isArray(data.images) ? data.images[0] : null;
    if (image) {
      bytes = base64ToBytes(image);
    } else {
      const first = data && Array.isArray(data.data) ? data.data[0] : null;
      if (first && first.b64_json) bytes = base64ToBytes(first.b64_json);
      else if (first && first.url) {
        const media = await downloadMedia(first.url, { signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl });
        return mediaResult(media.bytes, { seed: v.seed });
      } else throw error('NO_IMAGE');
    }
  }
  return mediaResult(bytes, { seed: v.seed });
}

function workflowValues(v) {
  return {
    prompt: v.prompt,
    negative: v.negative,
    negative_prompt: v.negative,
    width: v.width,
    height: v.height,
    steps: v.steps,
    cfg: v.cfg,
    cfg_scale: v.cfg,
    seed: v.seed > 0 ? v.seed : Math.floor(Math.random() * 2147483647),
  };
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(error('CANCELLED'));
    const timer = setTimeout(() => { cleanup(); resolve(); }, ms);
    function cleanup() {
      clearTimeout(timer);
      if (signal && typeof signal.removeEventListener === 'function') signal.removeEventListener('abort', onAbort);
    }
    function onAbort() { cleanup(); reject(error('CANCELLED')); }
    if (signal && typeof signal.addEventListener === 'function') signal.addEventListener('abort', onAbort, { once: true });
  });
}

function outputAsset(history) {
  const outputs = history && history.outputs ? history.outputs : {};
  for (const nodeId of Object.keys(outputs)) {
    const node = outputs[nodeId] || {};
    for (const key of ['images', 'gifs', 'videos']) {
      const list = node[key];
      if (Array.isArray(list) && list.length) {
        const item = list[0];
        if (item && item.filename) return item;
      }
    }
  }
  return null;
}

async function comfyui(cfg, prompt, opts) {
  const v = common(cfg, prompt, opts);
  const base = value(cfg, 'comfyuiUrl', '');
  const raw = value(cfg, 'comfyuiWorkflow', '');
  let workflow;
  try {
    workflow = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (_) {
    throw error('INVALID_WORKFLOW');
  }
  if (!workflow || typeof workflow !== 'object' || Array.isArray(workflow)) throw error('INVALID_WORKFLOW');
  const clientId = 'chatu8-' + Math.random().toString(36).slice(2);
  const queued = await request(joinUrl(base, '/prompt'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: replaceWorkflow(workflow, workflowValues(v)), client_id: clientId }),
  }, { signal: opts.signal, timeout: 60000, fetchImpl: opts.fetchImpl });
  await ensureOk(queued);
  const ticket = await readJSON(queued);
  if (!ticket || !ticket.prompt_id) throw error('COMFY_REJECTED');
  const promptId = ticket.prompt_id;
  const deadline = Date.now() + Math.max(10, Number(value(cfg, 'comfyuiTimeout', 300))) * 1000;
  let history = null;
  while (Date.now() < deadline) {
    await sleep(1200, opts.signal);
    const poll = await request(joinUrl(base, '/history/' + encodeURIComponent(promptId)), { method: 'GET' }, {
      signal: opts.signal, timeout: 20000, fetchImpl: opts.fetchImpl,
    });
    if (!poll.ok) continue;
    const data = await readJSON(poll);
    if (data && data[promptId]) { history = data[promptId]; break; }
  }
  if (!history) throw error('TIMEOUT');
  const asset = outputAsset(history);
  if (!asset) throw error('NO_IMAGE');
  const query = '?filename=' + encodeURIComponent(asset.filename) +
    '&subfolder=' + encodeURIComponent(asset.subfolder || '') +
    '&type=' + encodeURIComponent(asset.type || 'output');
  const file = await request(joinUrl(base, '/view' + query), { method: 'GET' }, {
    signal: opts.signal, timeout: 120000, fetchImpl: opts.fetchImpl,
  });
  await ensureOk(file);
  return mediaResult(await readBytes(file), { promptId });
}

function apiUrl(base, path) {
  const clean = String(base || '').trim().replace(/\/+$/, '');
  if (!clean) throw error('MISSING_URL');
  const hasV1 = /\/v1$/i.test(clean);
  const target = String(path || '').replace(/^\/+/, '');
  if (hasV1) return clean + '/' + target.replace(/^v1\//i, '');
  return clean + '/v1/' + target.replace(/^v1\//i, '');
}

function pickImageFromText(text) {
  const source = String(text || '');
  const markdown = source.match(/!\[[^\]]*\]\((https?:\/\/[^)\s]+|data:image\/[^)\s]+)\)/i);
  if (markdown) return markdown[1];
  const bare = source.match(/https?:\/\/[^\s"'<>)]+\.(?:png|jpe?g|webp)(?:\?[^\s"'<>)]*)?/i);
  if (bare) return bare[0];
  const data = source.match(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/i);
  return data ? data[0].replace(/\s+/g, '') : null;
}

async function parseOpenAIImage(data, model, opts = {}) {
  const first = data && Array.isArray(data.data) ? data.data[0] : null;
  if (!first) throw error('NO_IMAGE');
  if (first.b64_json) return mediaResult(base64ToBytes(first.b64_json), { model });
  if (first.url) {
    const media = await downloadMedia(first.url, {
      signal: opts.signal,
      timeout: opts.timeout,
      fetchImpl: opts.fetchImpl,
    });
    return mediaResult(media.bytes, { model });
  }
  throw error('NO_IMAGE');
}

async function banana(cfg, prompt, opts) {
  const v = common(cfg, prompt, opts);
  const key = String(value(cfg, 'bananaKey', value(cfg, 'openaiKey', ''))).trim();
  if (!key) throw error('MISSING_KEY');
  const base = value(cfg, 'bananaUrl', value(cfg, 'openaiUrl', ''));
  const model = value(cfg, 'bananaModel', value(cfg, 'openaiModel', 'gpt-image-1'));
  const format = String(value(cfg, 'bananaFormat', 'openai'));
  const size = String(value(cfg, 'bananaSize', v.width + 'x' + v.height));
  const headers = { Authorization: 'Bearer ' + key };
  const extra = parseExtra(cfg.bananaExtra);

  if (format === 'chat') {
    const url = apiUrl(base, '/chat/completions');
    const body = Object.assign({ model, messages: [{ role: 'user', content: v.prompt }] }, extra);
    const hasUserPrompt = Array.isArray(body.messages) && body.messages.some(message => {
      if (!message || message.role !== 'user') return false;
      if (typeof message.content === 'string') return hasPrompt(message.content);
      return Array.isArray(message.content) && message.content.some(part => part && part.type === 'text' && hasPrompt(part.text));
    });
    if (!hasUserPrompt) throw error('EMPTY_PROMPT');
    const response = await request(url, {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
      body: JSON.stringify(body),
    }, { signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl });
    await ensureOk(response);
    const data = await readJSON(response);
    const content = data && data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content : '';
    const text = Array.isArray(content) ? content.map(part => part.text || '').join('\n') : String(content || '');
    const found = pickImageFromText(text);
    if (!found) throw error('NO_IMAGE');
    if (found.startsWith('data:')) return mediaResult(base64ToBytes(found), { model });
    const media = await downloadMedia(found, { signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl });
    return mediaResult(media.bytes, { model });
  }

  if (opts.referenceImages && opts.referenceImages.length) {
    const url = apiUrl(base, value(cfg, 'bananaEditsEndpoint', '/images/edits'));
    const form = new FormData();
    form.append('model', model);
    form.append('prompt', v.prompt);
    form.append('size', size);
    form.append('n', '1');
    for (let i = 0; i < opts.referenceImages.length; i += 1) {
      const bytes = base64ToBytes(opts.referenceImages[i]);
      form.append('image', new Blob([bytes], { type: http.mediaType(bytes) }), 'reference-' + i + '.png');
    }
    const response = await request(url, {
      method: 'POST',
      headers: Object.assign({}, headers),
      body: form,
    }, { signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl });
    await ensureOk(response);
    return parseOpenAIImage(await readJSON(response), model, {
      signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl,
    });
  }

  const url = apiUrl(base, value(cfg, 'bananaGenerationsEndpoint', '/images/generations'));
  const body = Object.assign({
    model,
    prompt: v.prompt,
    n: 1,
    size,
    response_format: value(cfg, 'bananaResponseFormat', 'b64_json') === 'url' ? 'url' : 'b64_json',
  }, extra);
  requirePrompt(body.prompt);
  const response = await request(url, {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
    body: JSON.stringify(body),
  }, { signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl });
  await ensureOk(response);
  return parseOpenAIImage(await readJSON(response), model, {
    signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl,
  });
}

async function testConnection(cfg, opts = {}) {
  const mode = String(cfg.mode || '');
  const timeout = 15000;
  if (mode === 'sd') {
    const response = await request(joinUrl(cfg.sdUrl, '/sdapi/v1/options'), { method: 'GET', headers: authHeader(cfg.sdAuth) }, { timeout, fetchImpl: opts.fetchImpl });
    await ensureOk(response);
    const data = await readJSON(response);
    return { ok: true, mode, model: data && data.sd_model_checkpoint ? String(data.sd_model_checkpoint) : null };
  }
  if (mode === 'comfyui') {
    const response = await request(joinUrl(cfg.comfyuiUrl, '/system_stats'), { method: 'GET' }, { timeout, fetchImpl: opts.fetchImpl });
    await ensureOk(response);
    const data = await readJSON(response);
    return { ok: true, mode, version: data && data.system ? String(data.system.comfyui_version || '') : '' };
  }
  if (mode === 'novelai') {
    if (!String(cfg.novelaiKey || '').trim()) throw error('MISSING_KEY');
    return { ok: null, mode, skipped: true, reason: 'NO_FREE_PROBE' };
  }
  if (mode === 'banana') {
    if (!String(cfg.bananaKey || cfg.openaiKey || '').trim()) throw error('MISSING_KEY');
    return { ok: null, mode, skipped: true, reason: 'NO_FREE_PROBE' };
  }
  throw error('UNSUPPORTED_MODE');
}

async function generate(cfg, prompt, opts = {}) {
  requirePrompt(prompt);
  switch (cfg.mode) {
    case 'sd': return sd(cfg, prompt.trim(), opts);
    case 'novelai': return novelai(cfg, prompt.trim(), opts);
    case 'comfyui': return comfyui(cfg, prompt.trim(), opts);
    case 'banana':
    case 'openai': return banana(cfg, prompt.trim(), opts);
    default: throw error('UNSUPPORTED_MODE');
  }
}

module.exports = { generate, testConnection, sd, novelai, comfyui, banana, bytesToBase64 };
