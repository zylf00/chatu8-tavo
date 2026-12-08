'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const base = path.resolve(__dirname, '..');
const tick = () => new Promise(resolve => setImmediate(resolve));

function harness(t, options = {}) {
  assert.ok(fs.existsSync(path.join(base, 'src/ui.cjs')), 'mountUI implementation must exist');
  const html = fs.existsSync(path.join(base, 'ui/panel.html')) ? fs.readFileSync(path.join(base, 'ui/panel.html'), 'utf8') : '';
  const dom = new JSDOM(html, { url: 'https://tavo.local/chat' });
  global.document = dom.window.document;
  const listeners = new Map();
  const requests = [];
  const writes = [];
  let locale = 'zh-CN';
  let changed;
  const tavo = {
    plugin: {
      i18n: {
        t(key, values = {}) {
          const catalog = JSON.parse(fs.readFileSync(path.join(base, `locales/${locale}.json`), 'utf8'));
          assert.ok(Object.hasOwn(catalog, key), `Missing ${locale} translation: ${key}`);
          return catalog[key].replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? `{${name}}`));
        },
        onChange(fn) { changed = fn; return () => { changed = null; }; }
      },
      config: {
        get: key => key === 'timeout' ? (options.timeout ?? 300) : true,
        all: () => ({
          mode: 'sd',
          width: 832,
          height: 1216,
          steps: 28,
          cfgScale: 5,
          seed: -1,
          sdUrl: 'http://127.0.0.1:7860',
          sdModel: 'animagine',
          sdSampler: 'euler_a',
          sdAuth: 'user:pass',
          sdExtra: '{"hires":true}',
          novelaiKey: 'sk-live-secret',
          bananaToken: 'tok-123',
          presets: [{ name: 'Night' }],
          autoIllustrate: false,
          autoIllustrateMode: 'smart',
          negativePrompt: '',
          ...(options.config || {})
        })
      },
      on(name, fn) {
        if (!listeners.has(name)) listeners.set(name, new Set());
        listeners.get(name).add(fn);
        return () => listeners.get(name).delete(fn);
      },
      emit(name, data) {
        if (name === 'chatu8-command') {
          requests.push(data);
          if (options.reply !== false) queueMicrotask(() => reply(data, options.results?.[data.action] ?? { items: [] }));
        }
        return Promise.resolve();
      }
    },
    variable: {
      get: async key => (options.variables && Object.prototype.hasOwnProperty.call(options.variables, key) ? options.variables[key] : null),
      set: async (...args) => { writes.push(args); }
    },
    file: { import: async () => options.files ?? [] },
    utils: options.utils
  };
  function event(name, data) { for (const fn of listeners.get(name) ?? []) fn(data); }
  function reply(req, result, error) { event('chatu8-result', { requestId: req.requestId, ok: !error, result, error }); }
  const { mountUI } = require(path.join(base, 'src/ui.cjs'));
  const ui = mountUI(tavo);
  t.after(() => { ui.destroy(); dom.window.close(); delete global.document; });
  return { dom, ui, tavo, requests, writes, event, reply,
    q: selector => dom.window.document.querySelector(selector),
    qa: selector => [...dom.window.document.querySelectorAll(selector)],
    language: value => { locale = value; changed?.({ locale: value }); }
  };
}

test('AI planning and manual generation use correlated scoped commands and guard duplicate clicks', async t => {
  const h = harness(t, { reply: false });
  h.q('[data-action="open"]').click();
  const generate = h.q('[data-action="generate"]');
  assert.ok(generate, 'manual generation control must exist');
  generate.click();
  assert.equal(h.requests.filter(r => r.action === 'generate').length, 0);
  assert.match(h.q('[data-role="notice"]').textContent, /提示词/);
  h.q('#chatu8-tavo-context').value = '雨夜的咖啡馆';
  h.q('[data-action="plan"]').click();
  const plan = h.requests.find(r => r.action === 'plan');
  assert.equal(plan.payload.text, '雨夜的咖啡馆');
  assert.ok(plan.requestId.startsWith('chatu8-ui-'));
  assert.equal(generate.disabled, true);
  h.reply({ requestId: 'unrelated' }, { prompt: 'wrong' });
  assert.equal(h.q('#chatu8-tavo-prompt').value, '');
  h.reply(plan, { prompt: 'rainy cafe, warm light' });
  await tick();
  assert.equal(h.q('#chatu8-tavo-prompt').value, 'rainy cafe, warm light');
  h.q('#chatu8-tavo-negative').value = 'blur';
  h.language('en');
  assert.equal(h.q('#chatu8-tavo-prompt').value, 'rainy cafe, warm light');
  generate.click(); generate.click();
  const request = h.requests.find(r => r.action === 'generate');
  assert.deepEqual(request.payload, { prompt: 'rainy cafe, warm light', negativePrompt: 'blur', kind: 'image' });
  assert.equal(h.requests.filter(r => r.action === 'generate').length, 1);
  h.reply(request, { id: 'new' });
  await tick();
  assert.equal(generate.disabled, false);
  assert.equal(h.q('[data-role="notice"]').textContent, 'Completed.');
});

test('mount renders Chinese, switches every label to English, opens and disposes cleanly', async t => {
  const h = harness(t);
  assert.equal(h.q('[data-i18n="ui.title"]').textContent, '插图工坊');
  assert.equal(h.q('#chatu8-tavo-panel').hidden, true);
  h.q('[data-action="open"]').click();
  assert.equal(h.q('#chatu8-tavo-panel').hidden, false);
  h.language('en');
  assert.equal(h.q('[data-i18n="ui.title"]').textContent, 'Illustration Studio');
  assert.equal(h.q('#chatu8-tavo-prompt').placeholder, 'Describe the scene, subject, lighting, and style…');
  h.q('[data-action="close"]').click();
  assert.equal(h.q('#chatu8-tavo-panel').hidden, true);
  h.event('chatu8-open-panel', { tab: 'settings' });
  assert.equal(h.q('[data-pane="settings"]').hidden, false);
  h.ui.destroy();
  h.event('chatu8-open-panel', {});
  assert.equal(h.q('#chatu8-tavo-panel').hidden, true);
  await tick();
});

test('gallery renders paths as media and emits preview/redraw/export/delete', async t => {
  const items = [
    { id: 'a', path: 'files/chat/a.png', mimeType: 'image/png', prompt: 'a cat', mode: 'sd', createdAt: 1 },
    { id: 'v', path: 'files/chat/v.mp4', mimeType: 'video/mp4', prompt: 'clip', mode: 'comfyui' }
  ];
  const h = harness(t, { utils: { ask: async () => ({ status: 'confirmed' }) }, results: { gallery: { items } } });
  h.q('[data-action="open"]').click();
  h.q('[data-tab="gallery"]').click();
  await tick();
  assert.ok(h.requests.some(r => r.action === 'gallery'));
  const images = h.qa('[data-role="gallery"] img');
  assert.equal(images.length, 1);
  assert.equal(images[0].getAttribute('src'), 'files/chat/a.png');
  assert.equal(h.qa('[data-role="gallery"] video').length, 1);
  assert.equal(h.qa('[data-role="gallery"] figure').length, 2);

  h.q('[data-action="gallery-preview"]').click();
  assert.equal(h.requests.find(r => r.action === 'preview').payload.id, 'a');
  h.q('[data-action="gallery-export"]').click();
  assert.equal(h.requests.find(r => r.action === 'export').payload.id, 'a');
  h.q('[data-action="gallery-delete"]').click();
  await tick();
  assert.equal(h.requests.find(r => r.action === 'delete').payload.id, 'a');
  h.q('[data-action="gallery-redraw"]').click();
  await tick();
  const redraw = h.requests.find(r => r.action === 'generate');
  assert.equal(redraw.payload.prompt, 'a cat');
  assert.equal(redraw.payload.kind, 'image');
});

test('presets load, apply, save from editor fields, and delete', async t => {
  const h = harness(t, { utils: { ask: async () => ({ status: 'confirmed' }) }, results: { presets: { items: [{ name: 'Night', prefix: 'neon', suffix: '', negative: 'blur' }] } } });
  h.q('[data-action="open"]').click();
  h.q('#chatu8-tavo-prompt').value = 'warm portrait';
  h.q('#chatu8-tavo-negative').value = 'lowres';
  h.q('[data-tab="presets"]').click();
  await tick();
  assert.match(h.q('[data-role="presets"]').textContent, /Night/);

  h.q('[data-action="preset-apply"]').click();
  await tick();
  assert.equal(h.requests.find(r => r.action === 'setPreset').payload.name, 'Night');

  h.q('#chatu8-tavo-preset-name').value = 'Mine';
  h.q('[data-action="preset-save"]').click();
  await tick();
  const saved = h.requests.find(r => r.action === 'savePreset');
  assert.equal(saved.payload.name, 'Mine');
  assert.equal(saved.payload.prefix, 'warm portrait');
  assert.equal(saved.payload.suffix, '');
  assert.equal(saved.payload.negative, 'lowres');
  assert.equal(typeof saved.payload.params, 'object');
  assert.ok(saved.payload.params, 'presets must carry a non-secret parameter snapshot');

  h.q('[data-action="preset-delete"]').click();
  await tick();
  assert.equal(h.requests.find(r => r.action === 'deletePreset').payload.name, 'Night');
});

test('launcher drag persists a small position and does not open the panel', async t => {
  const h = harness(t);
  const win = h.dom.window;
  const launcher = h.q('[data-action="open"]');
  const pointer = (type, x, y) => new win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  launcher.dispatchEvent(pointer('pointerdown', 600, 500));
  win.dispatchEvent(pointer('pointermove', 640, 520));
  win.dispatchEvent(pointer('pointerup', 640, 520));
  const write = h.writes.find(args => args[0] === 'ui.launcher');
  assert.ok(write, 'launcher position must be stored');
  assert.equal(write[2], 'global');
  assert.equal(typeof write[1].x, 'number');
  assert.equal(typeof write[1].y, 'number');
  assert.equal(h.q('#chatu8-tavo-panel').hidden, true);
  h.q('[data-action="open"]').click();
  assert.equal(h.q('#chatu8-tavo-panel').hidden, true, 'click right after a drag must not open');
  await new Promise(resolve => setTimeout(resolve, 400));
  h.q('[data-action="open"]').click();
  assert.equal(h.q('#chatu8-tavo-panel').hidden, false);
});

test('reference import attaches a selected path to generate and can be cleared', async t => {
  const h = harness(t, { files: [{ path: 'files/chat/ref.png', name: 'ref.png' }] });
  h.q('[data-action="open"]').click();
  h.q('[data-action="reference-import"]').click();
  await tick();
  assert.equal(h.q('[data-role="reference"]').textContent, 'ref.png');
  h.q('#chatu8-tavo-prompt').value = 'a cat';
  h.q('[data-action="generate"]').click();
  const request = h.requests.find(r => r.action === 'generate');
  assert.equal(request.payload.referencePath, 'files/chat/ref.png');
  h.q('[data-action="reference-clear"]').click();
  assert.equal(h.q('[data-action="reference-clear"]').hidden, true);
});

test('delete respects a cancelled confirmation', async t => {
  const items = [{ id: 'a', path: 'files/chat/a.png', mimeType: 'image/png', prompt: 'a cat' }];
  const h = harness(t, {
    results: { gallery: { items } },
    utils: { ask: async () => ({ status: 'cancelled' }) }
  });
  h.q('[data-action="open"]').click();
  h.q('[data-tab="gallery"]').click();
  await tick();
  h.q('[data-action="gallery-delete"]').click();
  await tick();
  assert.equal(h.requests.filter(r => r.action === 'delete').length, 0);
});

test('delete proceeds after a confirmed answer', async t => {
  const items = [{ id: 'a', path: 'files/chat/a.png', mimeType: 'image/png', prompt: 'a cat' }];
  const h = harness(t, {
    results: { gallery: { items } },
    utils: { ask: async () => ({ status: 'confirmed' }) }
  });
  h.q('[data-action="open"]').click();
  h.q('[data-tab="gallery"]').click();
  await tick();
  h.q('[data-action="gallery-delete"]').click();
  await tick();
  assert.equal(h.requests.find(r => r.action === 'delete').payload.id, 'a');
});

test('status events drive the notice and lock state', async t => {
  const h = harness(t);
  h.q('[data-action="open"]').click();
  h.event('chatu8-status', { busy: true, phase: 'generate' });
  assert.match(h.q('[data-role="notice"]').textContent, /正在生成/);
  assert.equal(h.q('[data-action="generate"]').disabled, true);
  h.event('chatu8-status', { busy: true, phase: 'plan' });
  assert.match(h.q('[data-role="notice"]').textContent, /正在规划/);
  h.event('chatu8-status', { busy: false, phase: 'idle' });
  assert.equal(h.q('[data-action="generate"]').disabled, false);
  assert.equal(h.q('[data-role="notice"]').textContent, '准备就绪。');
});

test('refs tab loads on first open, renders thumbnails and toggles selection into setRefs', async t => {
  const items = [
    { id: 'r1', path: 'files/chat/r1.png', name: 'r1.png', size: 1024, createdAt: 1 },
    { id: 'r2', path: 'files/chat/r2.png', name: 'r2.png', size: 2048, createdAt: 2 }
  ];
  const h = harness(t, { results: { refs: { items } } });
  h.q('[data-action="open"]').click();
  await tick();
  assert.ok(h.requests.some(r => r.action === 'refs'));
  assert.equal(h.q('[data-role="refs"]').hidden, false);
  const imgs = h.qa('[data-role="refs"] img');
  assert.equal(imgs.length, 2);
  assert.equal(imgs[0].getAttribute('src'), 'files/chat/r1.png');
  const boxes = h.qa('[data-role="refs"] input[type="checkbox"]');
  assert.equal(boxes.length, 2);
  assert.match(h.q('[data-role="refs"]').textContent, /r1\.png/);
  assert.equal(h.q('[data-role="refs-summary"]').textContent, '未选择参考图');

  boxes[0].checked = true;
  boxes[0].dispatchEvent(new h.dom.window.Event('change', { bubbles: true }));
  assert.equal(h.q('[data-role="refs-summary"]').textContent, '已选 1 张参考图');
  await new Promise(resolve => setTimeout(resolve, 350));
  const setRefs = h.requests.filter(r => r.action === 'setRefs');
  assert.equal(setRefs.length, 1);
  assert.deepEqual(setRefs[0].payload, { ids: ['r1'], strength: 1, info: 1 });
  const write = h.writes.filter(args => args[0] === 'ui.refs').pop();
  assert.ok(write, 'refs selection must persist in a chat variable');
  assert.deepEqual(write[1], { ids: ['r1'], strength: 1, info: 1 });

  h.language('en');
  assert.equal(h.q('[data-role="refs-summary"]').textContent, '1 reference image(s) selected');
  assert.equal(h.qa('[data-action="ref-delete"]')[0].textContent, 'Delete');
});

test('refs sliders debounce setRefs and stored values are restored on mount', async t => {
  const items = [{ id: 'r1', path: 'files/chat/r1.png', name: 'r1.png' }];
  const h = harness(t, {
    results: { refs: { items } },
    variables: { 'ui.refs': { ids: ['r1'], strength: 0.3, info: 0.8 } }
  });
  await tick();
  assert.equal(h.q('[data-role="refs-strength"]').value, '0.3');
  assert.equal(h.q('[data-role="refs-info"]').value, '0.8');
  assert.equal(h.q('[data-role="refs-summary"]').textContent, '已选 1 张参考图');
  await new Promise(resolve => setTimeout(resolve, 350));
  const restored = h.requests.filter(r => r.action === 'setRefs');
  assert.equal(restored.length, 1);
  assert.deepEqual(restored[0].payload, { ids: ['r1'], strength: 0.3, info: 0.8 });

  h.q('[data-action="open"]').click();
  await tick();
  const strength = h.q('[data-role="refs-strength"]');
  strength.value = '0.25';
  strength.dispatchEvent(new h.dom.window.Event('input', { bubbles: true }));
  const info = h.q('[data-role="refs-info"]');
  info.value = '0.45';
  info.dispatchEvent(new h.dom.window.Event('input', { bubbles: true }));
  assert.equal(h.q('[data-role="refs-strength-value"]').textContent, '0.25');
  await new Promise(resolve => setTimeout(resolve, 350));
  const setRefs = h.requests.filter(r => r.action === 'setRefs');
  assert.equal(setRefs.length, 2, 'two slider moves must debounce into one emit');
  assert.deepEqual(setRefs[1].payload, { ids: ['r1'], strength: 0.25, info: 0.45 });
});

test('refs selection falls back to the generation-side variable on mount', async t => {
  const h = harness(t, { variables: { 'chatu8.refsActive': { ids: ['r7'], strength: 0.5, info: 0.2 } } });
  await tick();
  assert.equal(h.q('[data-role="refs-strength"]').value, '0.5');
  assert.equal(h.q('[data-role="refs-info"]').value, '0.2');
  assert.equal(h.q('[data-role="refs-summary"]').textContent, '已选 1 张参考图');
  await new Promise(resolve => setTimeout(resolve, 350));
  const setRefs = h.requests.filter(r => r.action === 'setRefs');
  assert.equal(setRefs.length, 1);
  assert.deepEqual(setRefs[0].payload, { ids: ['r7'], strength: 0.5, info: 0.2 });
});

test('refs import shows a busy notice and refreshes the grid from the result', async t => {
  const refreshed = [{ id: 'r9', path: 'files/chat/r9.png', name: 'r9.png', size: 10, createdAt: 3 }];
  const h = harness(t, { results: { refs: { items: [] }, importRef: { items: refreshed } } });
  h.q('[data-action="open"]').click();
  await tick();
  assert.match(h.q('[data-role="refs"]').textContent, /还没有参考图/);
  h.q('[data-action="refs-import"]').click();
  assert.match(h.q('[data-role="notice"]').textContent, /正在导入参考图/);
  assert.equal(h.q('[data-action="refs-import"]').disabled, true);
  await tick();
  assert.equal(h.requests.filter(r => r.action === 'importRef').length, 1);
  assert.equal(h.qa('[data-role="refs"] img').length, 1);
  assert.equal(h.qa('[data-role="refs"] img')[0].getAttribute('src'), 'files/chat/r9.png');
  assert.equal(h.q('[data-role="notice"]').textContent, '参考图已导入。');
  assert.equal(h.q('[data-action="refs-import"]').disabled, false);
});

test('ref deletion confirms first, then refreshes refs from the result', async t => {
  const items = [
    { id: 'r1', path: 'files/chat/r1.png', name: 'r1.png' },
    { id: 'r2', path: 'files/chat/r2.png', name: 'r2.png' }
  ];
  const h = harness(t, {
    results: { refs: { items }, deleteRef: { items: [items[1]] } },
    utils: { ask: async () => ({ status: 'confirmed' }) }
  });
  h.q('[data-action="open"]').click();
  await tick();
  h.q('[data-action="ref-delete"]').click();
  await tick();
  assert.equal(h.requests.find(r => r.action === 'deleteRef').payload.id, 'r1');
  assert.equal(h.qa('[data-role="refs"] img').length, 1);
  assert.equal(h.q('[data-role="notice"]').textContent, '参考图已删除。');
});

test('ref deletion respects a cancelled confirmation', async t => {
  const items = [{ id: 'r1', path: 'files/chat/r1.png', name: 'r1.png' }];
  const h = harness(t, {
    results: { refs: { items } },
    utils: { ask: async () => ({ status: 'cancelled' }) }
  });
  h.q('[data-action="open"]').click();
  await tick();
  h.q('[data-action="ref-delete"]').click();
  await tick();
  assert.equal(h.requests.filter(r => r.action === 'deleteRef').length, 0);
});

test('gallery shows stats and clears after confirmation', async t => {
  const items = [
    { id: 'a', path: 'files/chat/a.png', mimeType: 'image/png', prompt: 'a cat' },
    { id: 'b', path: 'files/chat/b.png', mimeType: 'image/png', prompt: 'a dog' }
  ];
  const h = harness(t, {
    results: { gallery: { items }, galleryStats: { count: 2, bytes: 3145728 } },
    utils: { ask: async () => ({ status: 'confirmed' }) }
  });
  h.q('[data-action="open"]').click();
  h.q('[data-tab="gallery"]').click();
  await tick();
  assert.equal(h.q('[data-role="gallery-stats"]').textContent, '2 张 · 3.0 MB');
  const clear = h.q('[data-action="gallery-clear"]');
  assert.equal(clear.hidden, false);
  clear.click();
  await tick();
  assert.equal(h.requests.filter(r => r.action === 'clearGallery').length, 1);
  assert.equal(h.q('[data-role="notice"]').textContent, '画廊已清空。');
  assert.equal(h.requests.filter(r => r.action === 'gallery').length, 2, 'gallery must refresh after clearing');
});

test('an empty gallery hides the clear button', async t => {
  const h = harness(t, { results: { gallery: { items: [] }, galleryStats: { count: 0, bytes: 0 } } });
  h.q('[data-action="open"]').click();
  h.q('[data-tab="gallery"]').click();
  await tick();
  const clear = h.q('[data-action="gallery-clear"]');
  assert.equal(clear.hidden, true);
  assert.equal(clear.disabled, true);
  assert.equal(h.q('[data-role="gallery-stats"]').textContent, '');
});

test('preset saving snapshots non-secret generation parameters only', async t => {
  const h = harness(t, { results: { presets: { items: [] } } });
  h.q('[data-action="open"]').click();
  h.q('#chatu8-tavo-prompt').value = 'p';
  h.q('#chatu8-tavo-preset-name').value = 'Snapshot';
  h.q('[data-action="preset-save"]').click();
  await tick();
  const saved = h.requests.find(r => r.action === 'savePreset');
  const params = saved.payload.params;
  assert.equal(params.mode, 'sd');
  assert.equal(params.width, 832);
  assert.equal(params.height, 1216);
  assert.equal(params.steps, 28);
  assert.equal(params.cfgScale, 5);
  assert.equal(params.seed, -1);
  assert.equal(params.sdModel, 'animagine');
  for (const key of ['autoIllustrateMode', 'promptSource', 'autoIllustrate', 'startTag', 'endTag', 'worldbookName']) {
    assert.equal(Object.hasOwn(params, key), false, 'behavior key must not be captured: ' + key);
  }
  for (const key of Object.keys(params)) {
    assert.ok(!/key|token|auth|password|secret/i.test(key), 'secret field leaked: ' + key);
  }
  assert.equal(Object.hasOwn(params, 'presets'), false);
  assert.equal(Object.hasOwn(params, 'sdAuth'), false);
});

test('preset rows show the stored mode and size', async t => {
  const h = harness(t, {
    results: { presets: { items: [
      { name: 'P', prefix: '', suffix: '', negative: '', params: { mode: 'novelai', width: 832, height: 1216 } }
    ] } }
  });
  h.q('[data-action="open"]').click();
  h.q('[data-tab="presets"]').click();
  await tick();
  const text = h.q('[data-role="presets"]').textContent;
  assert.match(text, /novelai/);
  assert.match(text, /832×1216/);
});

test('destroy cancels a pending refs debounce and drops its listeners', async t => {
  const items = [{ id: 'r1', path: 'files/chat/r1.png', name: 'r1.png' }];
  const h = harness(t, { results: { refs: { items } } });
  h.q('[data-action="open"]').click();
  await tick();
  const box = h.q('[data-role="refs"] input[type="checkbox"]');
  box.checked = true;
  box.dispatchEvent(new h.dom.window.Event('change', { bubbles: true }));
  h.ui.destroy();
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.equal(h.requests.filter(r => r.action === 'setRefs').length, 0);
  box.checked = false;
  box.dispatchEvent(new h.dom.window.Event('change', { bubbles: true }));
  assert.equal(h.requests.filter(r => r.action === 'setRefs').length, 0);
});




test('ref kind select emits setRefKind and refreshes the grid', async t => {
  const items = [{ id: 'r1', path: 'files/chat/r1.png', name: 'r1.png', kind: 'vibe' }];
  const h = harness(t, {
    results: {
      refs: { items },
      setRefKind: { items: [{ id: 'r1', path: 'files/chat/r1.png', name: 'r1.png', kind: 'costume' }] }
    }
  });
  h.q('[data-action="open"]').click();
  await tick();
  const select = h.q('[data-role="ref-kind"]');
  assert.equal(select.value, 'vibe');
  select.value = 'costume';
  select.dispatchEvent(new h.dom.window.Event('change', { bubbles: true }));
  await tick();
  const req = h.requests.find(r => r.action === 'setRefKind');
  assert.deepEqual(req.payload, { id: 'r1', kind: 'costume' });
  assert.equal(h.q('[data-role="ref-kind"]').value, 'costume');
});

test('artist tab loads from getArtist and saves edits', async t => {
  const h = harness(t, {
    results: {
      getArtist: { enabled: false, at: true, items: [{ name: 'A', tags: 'wlop' }] },
      setArtist: { enabled: true, at: true, items: [{ name: 'A', tags: 'wlop' }, { name: '', tags: 'askzy' }] }
    }
  });
  h.q('[data-action="open"]').click();
  h.q('[data-tab="artist"]').click();
  await tick();
  assert.ok(h.requests.some(r => r.action === 'getArtist'));
  const rows = h.qa('[data-role="artist-row"]');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].querySelector('[data-role="artist-tags"]').value, 'wlop');
  h.q('[data-role="artist-enabled"]').checked = true;
  h.q('[data-action="artist-add"]').click();
  const next = h.qa('[data-role="artist-row"]');
  assert.equal(next.length, 2);
  next[1].querySelector('[data-role="artist-tags"]').value = 'askzy';
  h.q('[data-action="artist-save"]').click();
  await tick();
  const req = h.requests.find(r => r.action === 'setArtist');
  assert.equal(req.payload.enabled, true);
  assert.deepEqual(req.payload.items, [{ name: 'A', tags: 'wlop' }, { name: '', tags: 'askzy' }]);
});

test('float shows the latest image and toggles from the input action', async t => {
  const h = harness(t, {
    config: { floatEnabled: true, floatHeight: 50, floatTop: 0, floatFit: 'cover', floatReserve: false },
    results: {
      latestImage: { item: { path: 'files/global/x.png', chatId: 7 } },
      floatState: { visible: true }
    }
  });
  await tick(); await tick(); await tick();
  const box = h.dom.window.document.getElementById('chatu8-float');
  assert.ok(box, 'float container must mount');
  assert.equal(box.style.height, '50vh');
  assert.equal(box.style.top, '0vh');
  assert.equal(box.style.display, 'block');
  assert.equal(h.requests.filter(r => r.action === 'latestImage').length, 1);
  h.event('chatu8-float-toggle');
  assert.equal(box.style.display, 'none');
  const setFloat = h.requests.find(r => r.action === 'setFloat');
  assert.equal(setFloat.payload.visible, false);
});

test('float is removed on destroy', async t => {
  const h = harness(t, {
    config: { floatEnabled: true },
    results: { latestImage: { item: { path: 'files/global/x.png' } } }
  });
  await tick(); await tick();
  assert.ok(h.dom.window.document.getElementById('chatu8-float'));
  h.ui.destroy();
  assert.equal(h.dom.window.document.getElementById('chatu8-float'), null);
});

test('settings tab lists world books and selecting one emits selectWorldbook', async t => {
  const items = [
    { id: 1, name: 'A', entries: 2 },
    { id: 2, name: 'B', entries: 5 }
  ];
  const h = harness(t, {
    results: {
      worldbookStatus: { name: 'A', found: true, entries: 2, linked: true, items },
      selectWorldbook: { name: 'B', found: true, entries: 5, linked: true, items }
    }
  });
  h.q('[data-tab="settings"]').click();
  await tick(); await tick();
  const status = h.q('[data-role="worldbook-status"]');
  assert.match(status.textContent, /A/);
  const rows = h.qa('.chatu8-tavo-worldbook-row');
  assert.equal(rows.length, 2);
  rows[1].querySelector('button').click();
  await tick(); await tick();
  const req = h.requests.find(r => r.action === 'selectWorldbook');
  assert.equal(req.payload.name, 'B');
});

test('float follows the message at the reading position', async t => {
  const h = harness(t, {
    config: { floatEnabled: true, floatHeight: 50, floatTop: 0, floatReserve: false },
    results: {
      latestImage: { item: { path: 'files/global/x.png' } },
      floatState: { visible: true }
    }
  });
  const doc = h.dom.window.document;
  const wrap = doc.createElement('div');
  wrap.className = 'tav-chat-container';
  wrap.innerHTML = '<div class="tav-scroll" style="overflow-y:auto"><div class="tav-items">' +
    '<div class="m1"><img src="files/global/a.png"></div>' +
    '<div class="m2"><img src="files/global/b.png"></div>' +
    '<div class="m3"><img src="files/global/c.png"></div>' +
    '</div></div><div class="tav-chat-composer"></div>';
  doc.body.appendChild(wrap);
  const items = wrap.querySelectorAll('.tav-items > div');
  const scroller = wrap.querySelector('.tav-scroll');
  Object.defineProperty(scroller, 'scrollHeight', { value: 2000, configurable: true });
  Object.defineProperty(scroller, 'clientHeight', { value: 768, configurable: true });
  scroller.scrollTop = 500;
  const setRect = (el, top, bottom) => {
    el.getBoundingClientRect = () => ({ top, bottom, height: bottom - top, left: 0, right: 0, width: 0 });
  };
  setRect(items[0], 0, 200);
  setRect(items[1], 200, 500);
  setRect(items[2], 500, 700);
  h.event('chatu8-gallery-changed', {});
  await new Promise(resolve => setTimeout(resolve, 30));
  const imgs = [...doc.querySelectorAll('#chatu8-float img')];
  assert.ok(imgs.some(img => /b\.png/.test(img.src)), 'shows the image of the message under the float');

  setRect(items[0], 380, 560);
  setRect(items[1], 560, 800);
  setRect(items[2], 800, 1000);
  scroller.dispatchEvent(new h.dom.window.Event('scroll'));
  await new Promise(resolve => setTimeout(resolve, 220));
  assert.ok(imgs.some(img => /a\.png/.test(img.src)), 'switches to the earlier image after scrolling up');

  scroller.scrollTop = 1232;
  h.event('chatu8-gallery-changed', {});
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.ok(imgs.some(img => /x\.png/.test(img.src)), 'shows the newest image at the bottom');
});
