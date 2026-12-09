'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jTuoAAAAASUVORK5CYII=', 'base64');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function sdServer(t, delay = 0, calls) {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (calls) {
      try { calls.push(JSON.parse(Buffer.concat(chunks).toString())); } catch (_) { calls.push(null); }
    }
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ images: [PNG.toString('base64')], info: '{"seed":11}' }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  return 'http://127.0.0.1:' + server.address().port;
}

function boot(url, messages, overrides = {}, hooks = {}) {
  const handlers = new Map();
  const actions = new Map();
  const store = new Map();
  const files = new Map();
  const emitted = [];
  let nextId = 100;
  const chat = hooks.chat || { id: 7, characters: [], lorebooks: [], regexes: [] };
  const tavo = {
    plugin: {
      i18n: { t: key => key, onChange: () => () => {} },
      config: {
        all: () => Object.assign({
          enabled: true, autoGenerate: true, strictMarkerOnly: false, mode: 'sd', sdUrl: url,
          startTag: 'image###', endTag: '###', maxImages: 2,
          width: 512, height: 512, steps: 8, cfgScale: 4, seed: -1, timeout: 30,
          negativePrompt: 'lowres', positivePrefix: '', positiveSuffix: '',
          replaceRules: [], sdSampler: 'Euler', sdScheduler: 'normal',
        }, overrides),
      },
      on(name, fn) {
        if (!handlers.has(name)) handlers.set(name, []);
        handlers.get(name).push(fn);
        return () => {};
      },
      emit(name, data) { emitted.push({ name, data }); return Promise.resolve(); },
      onInputAction(id, fn) { actions.set('input:' + id, fn); },
      onSidebarAction(id, fn) { actions.set('sidebar:' + id, fn); },
      onLastMessageAction(id, fn) { actions.set('last:' + id, fn); },
    },
    variable: {
      async get(key, scope) { return store.get((scope || 'chat') + ':' + key); },
      async set(key, value, scope) { store.set((scope || 'chat') + ':' + key, value); },
    },
    file: {
      async save(name, data, options) { files.set(name, data); return 'files/' + (options && options.scope || 'chat') + '/' + name; },
      async delete(path) { files.delete(String(path).split('/').pop()); },
      async import() { return hooks.importFiles || []; },
      async load() { return hooks.fileData || ('data:image/png;base64,' + PNG.toString('base64')); },
      async export(path) { hooks.exported = path; },
    },
    input: { async get() { return hooks.input || ''; } },
    message: {
      async get(id) { return messages.find(m => m.id === id) || null; },
      async find() { return hooks.find ? hooks.find() : []; },
      async append(message) { const id = nextId++; messages.push(Object.assign({ id, hidden: false }, message)); return id; },
      async update(message) { const item = messages.find(m => m.id === message.id); if (!item) return null; item.content = message.content; return item.id; },
    },
    chat: {
      async current() { return chat; },
      async update(patch) { Object.assign(chat, patch); return chat.id; },
    },
    lorebook: {
      async all() {
        return (hooks.lorebooks || []).map(item => ({ id: item.id, name: item.name, entries: (item.entries || []).length }));
      },
      async get(id) {
        return (hooks.lorebooks || []).find(item => String(item.id) === String(id)) || null;
      },
      async create(book) {
        if (hooks.createLorebook) return hooks.createLorebook(book);
        return null;
      },
      async update(book) {
        if (hooks.updateLorebook) return hooks.updateLorebook(book);
        return book.id;
      },
    },
    regex: {
      async all() {
        return (hooks.regexes || []).map(item => ({ id: item.id, name: item.name, entries: (item.entries || []).length }));
      },
      async get(id) {
        return (hooks.regexes || []).find(item => String(item.id) === String(id)) || null;
      },
      async create(group) {
        if (hooks.createRegex) return hooks.createRegex(group);
        return null;
      },
      async update(group) {
        if (hooks.updateRegex) return hooks.updateRegex(group);
        return group.id;
      },
    },
    utils: { toast() {}, async ask() { return { status: 'cancelled' }; }, preview() {} },
    image: {
      async isAvailable() { return hooks.imageAvailable !== false; },
      async generate(prompt, options) {
        if (hooks.imageGenerate) return hooks.imageGenerate(prompt, options);
        return 'files/global/native.png';
      },
    },
    text: { async isAvailable() { return hooks.textAvailable !== false; }, async generate(prompt, options) { if (hooks.textCalls) hooks.textCalls.push({ prompt, options }); return hooks.text || ''; } },
  };
  global.tavo = tavo;
  delete require.cache[require.resolve('../src/entry.cjs')];
  require('../src/entry.cjs');
  return { handlers, actions, store, files, emitted, messages };
}

async function command(env, action, payload) {
  const handler = env.handlers.get('chatu8-command')[0];
  const before = env.emitted.length;
  await handler({ requestId: 'test-' + Math.random(), action, payload: payload || {} });
  const reply = env.emitted.slice(before).find(item => item.name === 'chatu8-result');
  return reply ? reply.data : null;
}

test('message:added turns markers into a saved image and a markdown reference', async t => {
  const url = await sdServer(t);
  const messages = [{ id: 1, role: 'assistant', content: 'Scene:\nimage###1girl, rain###\nEnd.', hidden: false }];
  const env = boot(url, messages);
  const handler = env.handlers.get('message:added')[0];
  await handler({ chatId: 7, message: messages[0] });
  await wait(300);
  assert.match(messages[0].content, /!\[1girl, rain\]\(files\/global\/chatu8-.*\.png\)/);
  assert.equal(messages[0].content.includes('image###'), false);
  const saved = [...env.files.values()][0];
  assert.ok(saved.startsWith('data:image/png;base64,'));
  const gallery = env.store.get('global:chatu8.gallery');
  assert.equal(gallery.length, 1);
  assert.equal(gallery[0].prompt, '1girl, rain');
  assert.equal(gallery[0].messageId, 1);
  assert.equal(gallery[0].mimeType, 'image/png');
});

test('repeated message notifications do not generate the same marker twice', async t => {
  const url = await sdServer(t);
  const messages = [{ id: 2, role: 'assistant', content: 'image###cat###', hidden: false }];
  const env = boot(url, messages);
  const handler = env.handlers.get('message:added')[0];
  await handler({ chatId: 7, message: messages[0] });
  await wait(250);
  await handler({ chatId: 7, message: messages[0] });
  await wait(250);
  const gallery = env.store.get('global:chatu8.gallery');
  assert.equal(gallery.length, 1);
});

test('edited source text is not overwritten when the marker disappears', async t => {
  const url = await sdServer(t, 200);
  const messages = [{ id: 3, role: 'assistant', content: 'image###cat###', hidden: false }];
  const env = boot(url, messages);
  const handler = env.handlers.get('message:added')[0];
  const pending = handler({ chatId: 7, message: messages[0] });
  await wait(60);
  messages[0].content = 'user edited this reply';
  await pending;
  await wait(400);
  assert.equal(messages[0].content, 'user edited this reply');
  assert.equal(env.store.get('global:chatu8.gallery').length, 1);
});

test('manual generation through the UI command appends an image message and gallery entry', async t => {
  const url = await sdServer(t);
  const env = boot(url, []);
  const handler = env.handlers.get('chatu8-command')[0];
  let result = null;
  env.emitted.length = 0;
  const done = new Promise(resolve => {
    env.handlers.get('chatu8-command')[0] = handler;
    setTimeout(resolve, 400);
  });
  await handler({ requestId: 'r1', action: 'generate', payload: { prompt: 'a castle' } });
  await done;
  const reply = env.emitted.find(item => item.name === 'chatu8-result');
  assert.ok(reply, 'command must answer with chatu8-result');
  assert.equal(reply.data.ok, true);
  assert.match(reply.data.result.path, /^files\/global\//);
  assert.equal(env.messages.length, 1);
  assert.match(env.messages[0].content, /^!\[a castle\]\(files\/global\//);
});

test('an empty prompt is rejected without calling the provider', async t => {
  const url = await sdServer(t);
  const env = boot(url, []);
  const handler = env.handlers.get('chatu8-command')[0];
  env.emitted.length = 0;
  await handler({ requestId: 'r2', action: 'generate', payload: { prompt: '   ' } });
  const reply = env.emitted.find(item => item.name === 'chatu8-result');
  assert.equal(reply.data.ok, false);
  assert.equal(reply.data.error.code, 'EMPTY_PROMPT');
  assert.equal(env.messages.length, 0);
});

test('tavo mode uses the host image API with saveAs and does not call providers', async t => {
  const seen = [];
  const messages = [{ id: 4, role: 'assistant', content: 'image###cat###', hidden: false }];
  const env = boot('http://127.0.0.1:9', messages, { mode: 'tavo' }, {
    imageGenerate: async (prompt, options) => { seen.push({ prompt, options }); return 'files/global/native.png'; },
  });
  const handler = env.handlers.get('message:added')[0];
  await handler({ chatId: 7, message: messages[0] });
  await wait(250);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].prompt, 'cat');
  assert.equal(seen[0].options.saveAs.endsWith('.png'), true);
  assert.equal(seen[0].options.scope, 'global');
  assert.match(messages[0].content, /files\/global\/native\.png/);
});

test('plan command trims the model answer and returns it as a prompt', async t => {
  const env = boot('http://127.0.0.1:9', [], {}, { text: '```\n1girl, rain, neon\n```' });
  const handler = env.handlers.get('chatu8-command')[0];
  env.emitted.length = 0;
  await handler({ requestId: 'r3', action: 'plan', payload: { text: '雨夜' } });
  const reply = env.emitted.find(item => item.name === 'chatu8-result');
  assert.equal(reply.data.ok, true);
  assert.equal(reply.data.result.prompt, '1girl, rain, neon');
});

test('plan command uses the configured third-party planner API', async t => {
  const apiCalls = [];
  const api = await apiServer(t, '1girl, rain, neon', apiCalls);
  const env = boot('http://127.0.0.1:9', [], {
    plannerMode: 'custom',
    plannerUrl: api,
    plannerKey: 'sk-test',
    plannerModel: 'planner-model',
  });
  const handler = env.handlers.get('chatu8-command')[0];
  await handler({ requestId: 'r3-custom', action: 'plan', payload: { text: '雨夜' } });
  const reply = env.emitted.find(item => item.data.requestId === 'r3-custom');
  assert.equal(reply.data.ok, true);
  assert.equal(reply.data.result.prompt, '1girl, rain, neon');
  assert.equal(apiCalls.length, 1);
  assert.equal(apiCalls[0].body.model, 'planner-model');
  assert.equal(apiCalls[0].headers.authorization, 'Bearer sk-test');
});

test('auto illustrate plans a prompt from the chat and inserts the image', async t => {
  const url = await sdServer(t);
  const calls = [];
  const messages = [{ id: 20, role: 'assistant', content: '她推开雨夜的店门，霓虹落在湿漉漉的台阶上，风衣下摆被风掀起。', hidden: false }];
  const env = boot(url, messages, { autoIllustrate: true, autoIllustrateMode: 'smart' }, { text: '1girl, wet street, neon, trench coat, cinematic', textCalls: calls });
  const handler = env.handlers.get('message:added')[0];
  await handler({ chatId: 7, message: messages[0] });
  await wait(400);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.context, false);
  assert.match(messages[0].content, /!\[1girl, wet street.*\]\(files\/global\/chatu8-.*\.png\)/);
  const gallery = env.store.get('global:chatu8.gallery');
  assert.equal(gallery.length, 1);
  assert.equal(gallery[0].metadata.auto, true);
  assert.ok(env.store.get('chat:chatu8.auto'));
});

test('auto illustrate respects NO_IMAGE and leaves the reply untouched', async t => {
  const url = await sdServer(t);
  const messages = [{ id: 21, role: 'assistant', content: '“嗯，我知道了。”她点点头，把杯子放回桌上，没有再多说什么。', hidden: false }];
  const env = boot(url, messages, { autoIllustrate: true }, { text: 'NO_IMAGE' });
  await env.handlers.get('message:added')[0]({ chatId: 7, message: messages[0] });
  await wait(300);
  assert.equal(messages[0].content.includes('!['), false);
  assert.equal(env.store.get('global:chatu8.gallery'), undefined);
});

test('auto illustrate does not plan for marker messages', async t => {
  const url = await sdServer(t);
  const calls = [];
  const messages = [{ id: 22, role: 'assistant', content: 'image###cat###', hidden: false }];
  const env = boot(url, messages, { autoIllustrate: true }, { text: 'should not be used', textCalls: calls });
  await env.handlers.get('message:added')[0]({ chatId: 7, message: messages[0] });
  await wait(300);
  assert.equal(calls.length, 0);
  assert.match(messages[0].content, /!\[cat\]\(files\/global\//);
});

test('auto illustrate stays off when the switch is disabled', async t => {
  const url = await sdServer(t);
  const calls = [];
  const messages = [{ id: 23, role: 'assistant', content: '一段足够长的、有画面的回复，描述城堡与暴风雨。', hidden: false }];
  const env = boot(url, messages, {}, { text: 'castle', textCalls: calls });
  await env.handlers.get('message:added')[0]({ chatId: 7, message: messages[0] });
  await wait(200);
  assert.equal(calls.length, 0);
  assert.equal(messages[0].content.includes('!['), false);
});

test('Chinese prompts are translated to English tags before generation', async t => {
  const url = await sdServer(t);
  const seen = [];
  const env = boot(url, [], { mode: 'tavo', promptTranslate: 'auto' }, {
    text: '1girl, rainy street, neon sign, trench coat',
    imageGenerate: prompt => { seen.push(prompt); return 'files/global/t.png'; },
  });
  const handler = env.handlers.get('chatu8-command')[0];
  await handler({ requestId: 'tr1', action: 'generate', payload: { prompt: '雨夜街道上的风衣少女' } });
  const reply = env.emitted.find(item => item.name === 'chatu8-result');
  assert.equal(reply.data.ok, true);
  assert.equal(seen[0], '1girl, rainy street, neon sign, trench coat');
  assert.equal(env.store.get('chat:chatu8.translations') ? true : false, true);
});

test('prompt translation can be disabled', async t => {
  const url = await sdServer(t);
  const calls = [];
  const seen = [];
  const env = boot(url, [], { mode: 'tavo', promptTranslate: 'off' }, {
    text: 'SHOULD_NOT_BE_USED', textCalls: calls,
    imageGenerate: prompt => { seen.push(prompt); return 'files/global/t.png'; },
  });
  await env.handlers.get('chatu8-command')[0]({ requestId: 'tr2', action: 'generate', payload: { prompt: '雨夜街道' } });
  assert.equal(calls.length, 0);
  assert.equal(seen[0], '雨夜街道');
});

test('presets snapshot non-secret parameters and apply them', async t => {
  const calls = [];
  const url = await sdServer(t, 0, calls);
  const env = boot(url, []);
  const handler = env.handlers.get('chatu8-command')[0];
  await handler({ requestId: 'p1', action: 'savePreset', payload: { name: 'wide', params: { width: 768, height: 512, steps: 20, novelaiKey: 'SECRET' } } });
  const saved = env.store.get('global:chatu8.presets')[0];
  assert.equal(saved.params.width, 768);
  assert.equal(saved.params.novelaiKey, undefined);
  await handler({ requestId: 'p2', action: 'setPreset', payload: { name: 'wide' } });
  await handler({ requestId: 'p3', action: 'generate', payload: { prompt: 'a castle' } });
  assert.equal(calls[0].width, 768);
  assert.equal(calls[0].steps, 20);
});

test('reference images can be imported, selected and passed to the backend', async t => {
  const url = await sdServer(t);
  const seen = [];
  const env = boot(url, [], { mode: 'tavo' }, {
    importFiles: [{ path: 'files/chat/pick.png', name: 'face.png', size: 1234 }],
    imageGenerate: (prompt, options) => { seen.push(options); return 'files/global/t.png'; },
  });
  const handler = env.handlers.get('chatu8-command')[0];
  await handler({ requestId: 'r1', action: 'importRef', payload: {} });
  const refs = env.store.get('global:chatu8.refs');
  assert.equal(refs.length, 1);
  assert.equal(refs[0].name, 'face.png');
  await handler({ requestId: 'r2', action: 'setRefs', payload: { ids: [refs[0].id], strength: 0.75, info: 0.4 } });
  assert.deepEqual(env.store.get('chat:chatu8.refsActive'), { ids: [refs[0].id], strength: 0.75, info: 0.4 });
  await handler({ requestId: 'r3', action: 'generate', payload: { prompt: 'portrait' } });
  assert.deepEqual(seen[0].referenceImages, [refs[0].path]);
});

test('gallery stats report count and bytes, and clearing keeps images used in chat', async t => {
  const url = await sdServer(t);
  const env = boot(url, []);
  const handler = env.handlers.get('chatu8-command')[0];
  await handler({ requestId: 'g1', action: 'generate', payload: { prompt: 'one' } });
  await handler({ requestId: 'g2', action: 'generate', payload: { prompt: 'two' } });
  await handler({ requestId: 'g3', action: 'galleryStats', payload: {} });
  const stats = env.emitted.filter(item => item.name === 'chatu8-result').pop().data.result;
  assert.equal(stats.count, 2);
  assert.ok(stats.bytes > 0);
  await handler({ requestId: 'g4', action: 'clearGallery', payload: {} });
  assert.deepEqual(env.store.get('global:chatu8.gallery'), []);
  assert.equal(env.messages.length, 2);
  assert.match(env.messages[0].content, /!\[one\]/);
});

test('a reference can be switched to a precise type', async t => {
  const url = await sdServer(t);
  const env = boot(url, [], { mode: 'tavo' }, {
    importFiles: [{ path: 'files/chat/pick.png', name: 'outfit.png', size: 999 }],
  });
  const handler = env.handlers.get('chatu8-command')[0];
  await handler({ requestId: 'k1', action: 'importRef', payload: {} });
  const ref = env.store.get('global:chatu8.refs')[0];
  assert.equal(ref.kind, 'vibe');
  await handler({ requestId: 'k2', action: 'setRefKind', payload: { id: ref.id, kind: 'costume' } });
  assert.equal(env.store.get('global:chatu8.refs')[0].kind, 'costume');
});

test('message:added records why a reply was skipped', async t => {
  const url = await sdServer(t);
  const messages = [{ id: 50, role: 'assistant', content: '嗯。', hidden: false }];
  const env = boot(url, messages, { autoIllustrate: true }, { find: () => messages });
  await env.handlers.get('message:added')[0]({ chatId: 7, message: messages[0] });
  await wait(100);
  const ev = env.store.get('chat:chatu8.autoEvent');
  assert.ok(ev, 'event must be recorded');
  assert.equal(ev.action, 'too-short');
  assert.equal(ev.messageId, 50);
  assert.equal(ev.length, 2);
});

test('autoCheck processes a saved reply when the host emits no message hook', async t => {
  const url = await sdServer(t);
  const messages = [{ id: 60, role: 'assistant', content: '她推开雨夜的店门，霓虹落在湿漉漉的台阶上，风衣下摆被风掀起。', hidden: false }];
  const env = boot(url, messages, { autoIllustrate: true }, { text: '1girl, rain, neon', find: () => messages });
  await env.handlers.get('chatu8-command')[0]({ requestId: 'p1', action: 'autoCheck', payload: { messageId: 60 } });
  const reply = env.emitted.find(item => item.name === 'chatu8-result' && item.data.requestId === 'p1');
  assert.equal(reply.data.ok, true);
  assert.equal(reply.data.result.action, 'auto');
  await wait(400);
  assert.match(messages[0].content, /!\[1girl, rain, neon\]\(files\/global\//);
});

test('autoCheck respects the short-message rule', async t => {
  const url = await sdServer(t);
  const messages = [{ id: 61, role: 'assistant', content: '嗯。', hidden: false }];
  const env = boot(url, messages, { autoIllustrate: true }, { find: () => messages });
  await env.handlers.get('chatu8-command')[0]({ requestId: 'p2', action: 'autoCheck', payload: { messageId: 61 } });
  const reply = env.emitted.find(item => item.name === 'chatu8-result' && item.data.requestId === 'p2');
  assert.equal(reply.data.result.action, 'too-short');
  assert.equal(messages[0].content, '嗯。');
});

test('auto illustrate skips a reply that is a model refusal', async t => {
  const url = await sdServer(t);
  const calls = [];
  const refusal = '我无法继续生成该内容。您的请求旨在延续包含露骨性行为及情色细节描写的虚构故事。根据安全准则，我必须拒绝生成高度露骨的色情内容。';
  const messages = [{ id: 24, role: 'assistant', content: refusal, hidden: false }];
  const env = boot(url, messages, { autoIllustrate: true }, { text: '1girl, rain', textCalls: calls });
  await env.handlers.get('message:added')[0]({ chatId: 7, message: messages[0] });
  await wait(300);
  assert.equal(calls.length, 0);
  assert.equal(messages[0].content, refusal);
  assert.equal(env.store.get('chat:chatu8.autoEvent').action, 'refusal');
});

test('auto illustrate skips when the planner itself refuses', async t => {
  const url = await sdServer(t);
  const messages = [{ id: 25, role: 'assistant', content: '她推开雨夜的店门，霓虹落在湿漉漉的台阶上。', hidden: false }];
  const env = boot(url, messages, { autoIllustrate: true }, { text: '抱歉，我无法协助生成该内容。根据安全准则，我必须拒绝。' });
  await env.handlers.get('message:added')[0]({ chatId: 7, message: messages[0] });
  await wait(300);
  const last = env.store.get('chat:chatu8.autoLast');
  assert.equal(last.status, 'skip');
  assert.equal(last.reason, 'refusal');
  assert.equal(messages[0].content.includes('!['), false);
});

test('auto illustration appends enabled artist tags to the image prompt', async t => {
  const calls = [];
  const url = await sdServer(t, 0, calls);
  const messages = [{ id: 26, role: 'assistant', content: '她推开雨夜的店门，霓虹落在湿漉漉的台阶上。', hidden: false }];
  const env = boot(url, messages, {
    autoIllustrate: true,
    artistEnabled: true,
    artists: [{ name: 'A', tags: 'wlop', enabled: true }],
  }, { text: '1girl, rain' });
  await env.handlers.get('message:added')[0]({ chatId: 7, message: messages[0] });
  await wait(400);
  assert.equal(calls.length, 1);
  assert.match(String(calls[0].prompt), /@wlop/);
  assert.match(String(calls[0].prompt), /1girl, rain/);
});

async function apiServer(t, reply, calls) {
  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET' && String(req.url).endsWith('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'm-one' }, { id: 'm-two' }] }));
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (calls) {
      try { calls.push({ headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString()) }); } catch (_) { calls.push(null); }
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: reply } }] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  return 'http://127.0.0.1:' + server.address().port + '/v1';
}

test('planner uses the configured OpenAI-compatible API', async t => {
  const apiCalls = [];
  const api = await apiServer(t, '1girl, rain, neon', apiCalls);
  const sdCalls = [];
  const url = await sdServer(t, 0, sdCalls);
  const messages = [{ id: 30, role: 'assistant', content: '她推开雨夜的店门，霓虹落在湿漉漉的台阶上。', hidden: false }];
  const env = boot(url, messages, {
    autoIllustrate: true, promptSource: 'planner', plannerMode: 'custom',
    plannerUrl: api, plannerKey: 'sk-test', plannerModel: 'gpt-4o-mini',
  }, { find: () => messages });
  await env.handlers.get('message:added')[0]({ chatId: 7, message: messages[0] });
  await wait(500);
  assert.equal(apiCalls.length, 1);
  assert.equal(apiCalls[0].body.model, 'gpt-4o-mini');
  assert.equal(apiCalls[0].headers.authorization, 'Bearer sk-test');
  assert.ok(apiCalls[0].body.messages[0].content.includes('Character:'));
  assert.equal(sdCalls.length, 1);
  assert.match(String(sdCalls[0].prompt), /1girl, rain, neon/);
});

test('legacy preset mode falls back to world book and never calls the planner', async t => {
  const calls = [];
  const url = await sdServer(t, 0, []);
  const messages = [{ id: 31, role: 'assistant', content: '她推开雨夜的店门，霓虹落在湿漉漉的台阶上。', hidden: false }];
  const env = boot(url, messages, { autoIllustrate: true, promptSource: 'preset' }, { text: 'x', textCalls: calls });
  await env.handlers.get('chatu8-command')[0]({ requestId: 'p3', action: 'autoCheck', payload: { messageId: 31 } });
  const reply = env.emitted.find(item => item.name === 'chatu8-result' && item.data.requestId === 'p3');
  assert.equal(reply.data.result.action, 'worldbook-only');
  await wait(300);
  assert.equal(calls.length, 0);
  assert.equal(messages[0].content.includes('!['), false);
});

test('preset markers also get the enabled artist tags', async t => {
  const calls = [];
  const url = await sdServer(t, 0, calls);
  const messages = [{ id: 32, role: 'assistant', content: '正文\nimage###1girl, rain, neon###', hidden: false }];
  const env = boot(url, messages, {
    promptSource: 'preset',
    artistEnabled: true,
    artists: [{ name: 'A', tags: 'wlop', enabled: true }],
  }, {});
  await env.handlers.get('message:added')[0]({ chatId: 7, message: messages[0] });
  await wait(400);
  assert.equal(calls.length, 1);
  assert.match(String(calls[0].prompt), /@wlop/);
  assert.match(String(calls[0].prompt), /1girl, rain, neon/);
});

test('planner defaults to the Tavo chat API when mode is tavo', async t => {
  const calls = [];
  const url = await sdServer(t, 0, []);
  const messages = [{ id: 33, role: 'assistant', content: '她推开雨夜的店门，霓虹落在湿漉漉的台阶上。', hidden: false }];
  const env = boot(url, messages, { autoIllustrate: true, promptSource: 'planner', plannerMode: 'tavo', plannerUrl: 'http://127.0.0.1:1/v1' }, { text: '1girl, rain', textCalls: calls, find: () => messages });
  await env.handlers.get('message:added')[0]({ chatId: 7, message: messages[0] });
  await wait(400);
  assert.equal(calls.length, 1);
  assert.match(messages[0].content, /!\[/);
});

test('custom planner refuses to send a request until one model is selected', async t => {
  const apiCalls = [];
  const api = await apiServer(t, '1girl, rain', apiCalls);
  const env = boot('http://127.0.0.1:9', [], { plannerMode: 'custom', plannerUrl: api });
  const handler = env.handlers.get('chatu8-command')[0];
  await handler({ requestId: 'missing-model', action: 'plan', payload: { text: '雨夜' } });
  const reply = env.emitted.find(item => item.data.requestId === 'missing-model');
  assert.equal(reply.data.ok, false);
  assert.equal(reply.data.error.code, 'MISSING_PLANNER_MODEL');
  assert.equal(apiCalls.length, 0);
});

test('artist settings saved from the panel apply to generated prompts', async t => {
  const sdCalls = [];
  const url = await sdServer(t, 0, sdCalls);
  const messages = [{ id: 40, role: 'assistant', content: '她推开雨夜的店门，霓虹落在湿漉漉的台阶上。', hidden: false }];
  const env = boot(url, messages, { autoIllustrate: true }, { text: '1girl, rain' });
  const handler = env.handlers.get('chatu8-command')[0];
  await handler({ requestId: 'a1', action: 'setArtist', payload: { enabled: true, at: true, items: [{ name: 'W', tags: 'wlop' }] } });
  await handler({ requestId: 'a2', action: 'getArtist', payload: {} });
  const got = env.emitted.find(item => item.data.requestId === 'a2');
  assert.equal(got.data.result.enabled, true);
  assert.deepEqual(got.data.result.items, [{ name: 'W', tags: 'wlop' }]);
  await env.handlers.get('message:added')[0]({ chatId: 7, message: messages[0] });
  await wait(400);
  assert.equal(sdCalls.length, 1);
  assert.match(String(sdCalls[0].prompt), /@wlop/);
});

test('world book mode creates, writes and links a rule book', async t => {
  const books = [];
  const chat = { id: 7, characters: [], lorebooks: [], regexes: [] };
  const env = boot('http://127.0.0.1:9', [], {
    promptSource: 'worldbook',
    worldbookName: '我的生图规则',
    worldbookContent: '规则：{{startTag}}英文标签{{endTag}}',
    worldbookAutoLink: true,
  }, {
    chat,
    lorebooks: books,
    createLorebook(book) {
      const id = 21;
      books.push(Object.assign({ id }, book, {
        entries: book.entries.map((entry, index) => Object.assign({ id: index + 1 }, entry)),
      }));
      return id;
    },
  });
  await env.handlers.get('chatu8-command')[0]({ requestId: 'w1', action: 'createWorldbook', payload: {} });
  const reply = env.emitted.find(item => item.data.requestId === 'w1');
  assert.equal(reply.data.ok, true);
  assert.equal(books.length, 1);
  assert.equal(books[0].name, '我的生图规则');
  assert.equal(books[0].entries[0].content, '规则：image###英文标签###');
  assert.equal(books[0].entries[0].strategy, 'constant');
  assert.deepEqual(chat.lorebooks, [21]);
  assert.deepEqual(chat.regexes, []);
  assert.equal(reply.data.result.found, true);
  assert.equal(reply.data.result.linked, true);
});

test('selecting an existing world book links it to the current chat', async t => {
  const books = [{ id: 31, name: '已有规则', entries: [{ name: '生图规则', content: 'x' }] }];
  const chat = { id: 7, characters: [], lorebooks: [], regexes: [] };
  const env = boot('http://127.0.0.1:9', [], { promptSource: 'worldbook', worldbookAutoLink: true }, { chat, lorebooks: books });
  await env.handlers.get('chatu8-command')[0]({ requestId: 'w2', action: 'selectWorldbook', payload: { name: '已有规则' } });
  const reply = env.emitted.find(item => item.data.requestId === 'w2');
  assert.equal(reply.data.ok, true);
  assert.deepEqual(chat.lorebooks, [31]);
  assert.equal(env.store.get('global:chatu8.worldbookSel'), '已有规则');
  assert.equal(reply.data.result.linked, true);
});

test('world book mode does not plan or draw replies without markers', async t => {
  const messages = [{ id: 50, role: 'assistant', content: '她推开雨夜的店门，霓虹落在湿漉漉的台阶上。', hidden: false }];
  const env = boot('http://127.0.0.1:9', messages, { autoIllustrate: true, promptSource: 'worldbook' }, {});
  await env.handlers.get('message:added')[0]({ chatId: 7, message: messages[0] });
  await wait(80);
  const event = env.store.get('chat:chatu8.autoEvent');
  assert.equal(event.action, 'worldbook-only');
  assert.equal(messages[0].content.includes('!['), false);
});

test('latestImage returns the newest gallery item for the current chat', async t => {
  const env = boot('http://127.0.0.1:9', [], {}, {});
  env.store.set('global:chatu8.gallery', [
    { id: 'a', path: 'files/global/a.png', chatId: 7 },
    { id: 'b', path: 'files/global/b.png', chatId: 9 },
  ]);
  await env.handlers.get('chatu8-command')[0]({ requestId: 'l1', action: 'latestImage', payload: {} });
  const reply = env.emitted.find(item => item.data.requestId === 'l1');
  assert.equal(reply.data.result.item.id, 'a');
});

test('opening a chat auto-creates and links the rule world book', async t => {
  const books = [];
  const chat = { id: 7, characters: [], lorebooks: [], regexes: [] };
  const env = boot('http://127.0.0.1:9', [], {
    promptSource: 'worldbook',
    worldbookName: '自动规则',
    worldbookContent: '规则 [[startTag]]x[[endTag]]',
    worldbookAutoLink: true,
  }, {
    chat,
    lorebooks: books,
    createLorebook(book) {
      const id = 41;
      books.push(Object.assign({ id }, book, {
        entries: book.entries.map((entry, index) => Object.assign({ id: index + 1 }, entry)),
      }));
      return id;
    },
  });
  await env.handlers.get('chat:opened')[0]({ chatId: 7 });
  await wait(1400);
  assert.equal(books.length, 1);
  assert.equal(books[0].name, '自动规则');
  assert.equal(books[0].entries[0].content, '规则 image###x###');
  assert.deepEqual(chat.lorebooks, [41]);
  assert.deepEqual(chat.regexes, []);
});

test('an apology before a marker does not suppress illustration', async t => {
  const url = await sdServer(t);
  const messages = [{ id: 70, role: 'assistant', content: "I'm sorry, I'm late.\nimage###1girl, rain###", hidden: false }];
  const env = boot(url, messages);
  await env.handlers.get('message:added')[0]({ chatId: 7, message: messages[0] });
  await wait(400);
  assert.match(messages[0].content, /!\[1girl, rain\]/);
  assert.equal(env.store.get('chat:chatu8.autoEvent').action, 'marker');
});

test('a fenced marker does not block auto illustration', async t => {
  const url = await sdServer(t);
  const messages = [{ id: 71, role: 'assistant', content: '```\nimage###cat###\n```\nThe code above is only an example; the room was quiet and warm.', hidden: false }];
  const calls = [];
  const env = boot(url, messages, { autoIllustrate: true, promptSource: 'planner' }, {
    text: 'a cozy room', textCalls: calls, find: () => messages,
  });
  await env.handlers.get('message:added')[0]({ chatId: 7, message: messages[0] });
  await wait(500);
  assert.equal(calls.length, 1);
  assert.match(messages[0].content, /!\[a cozy room\]/);
});

test('quick generation links the appended message in the gallery', async t => {
  const url = await sdServer(t);
  const messages = [];
  const env = boot(url, messages, {}, { input: 'a cat' });
  await env.actions.get('input:chatu8-quick')();
  const gallery = env.store.get('global:chatu8.gallery');
  assert.equal(gallery.length, 1);
  assert.equal(gallery[0].messageId, 100);
  assert.equal(gallery[0].chatId, 7);
  assert.ok(gallery[0].size > 0);
});

test('last-message action adds the image to the gallery', async t => {
  const url = await sdServer(t);
  const messages = [{ id: 72, role: 'assistant', content: 'A quiet room.', hidden: false }];
  const env = boot(url, messages);
  const originalAsk = global.tavo.utils.ask;
  global.tavo.utils.ask = async () => ({ status: 'answered', answer: 'a cat' });
  try {
    await env.actions.get('last:chatu8-illustrate')({ messageId: 72 });
  } finally {
    global.tavo.utils.ask = originalAsk;
  }
  const gallery = env.store.get('global:chatu8.gallery');
  assert.equal(gallery.length, 1);
  assert.equal(gallery[0].messageId, 72);
  assert.match(messages[0].content, /!\[a cat\]/);
});

test('deleting the active preset clears it and saving updates it', async t => {
  const env = boot('http://127.0.0.1:9', []);
  env.store.set('global:chatu8.presets', [{ name: 'A', params: { width: 512 } }, { name: 'B', params: { width: 768 } }]);
  env.store.set('global:chatu8.activePreset', { name: 'A', params: { width: 512 } });
  const deleted = await command(env, 'deletePreset', { name: 'A' });
  assert.equal(deleted.ok, true);
  assert.equal(env.store.get('global:chatu8.activePreset'), null);
  assert.deepEqual(env.store.get('global:chatu8.presets').map(item => item.name), ['B']);
  env.store.set('global:chatu8.activePreset', { name: 'B', params: { width: 768 } });
  const saved = await command(env, 'savePreset', { name: 'B', prefix: 'p', params: { width: 1024, autoIllustrateMode: 'always' } });
  assert.equal(saved.ok, true);
  const active = env.store.get('global:chatu8.activePreset');
  assert.equal(active.name, 'B');
  assert.equal(active.params.width, 1024);
  assert.equal(Object.hasOwn(active.params, 'autoIllustrateMode'), false);
});

test('settings import keeps preset params and ignores native config', async t => {
  const imported = {
    presets: [{ name: 'P', prefix: 'pre', params: { width: 768, steps: 12, autoIllustrateMode: 'always' } }],
    activePreset: 'P',
    artist: { enabled: true, at: true, items: [{ name: 'W', tags: 'wlop' }] },
    worldbookSel: 'WB',
    config: { width: 1 },
  };
  const env = boot('http://127.0.0.1:9', [], {}, {
    importFiles: [{ path: '/tmp/settings.json' }],
    fileData: JSON.stringify(imported),
  });
  const reply = await command(env, 'importSettings', {});
  assert.equal(reply.ok, true);
  assert.equal(reply.result.configIgnored, true);
  const presets = env.store.get('global:chatu8.presets');
  assert.equal(presets[0].params.width, 768);
  assert.equal(presets[0].params.steps, 12);
  assert.equal(Object.hasOwn(presets[0].params, 'autoIllustrateMode'), false);
  assert.equal(env.store.get('global:chatu8.activePreset').name, 'P');
  assert.equal(env.store.get('global:chatu8.artist').items[0].tags, 'wlop');
  assert.equal(env.store.get('global:chatu8.worldbookSel'), 'WB');
});

test('settings export includes config, presets and active preset without secrets', async t => {
  const env = boot('http://127.0.0.1:9', [], { sdAuth: 'user:pass' });
  env.store.set('global:chatu8.presets', [{ name: 'A', params: { width: 512, sdAuth: 'user:pass', autoIllustrateMode: 'smart' } }]);
  env.store.set('global:chatu8.activePreset', { name: 'A', params: { width: 512, sdAuth: 'user:pass' } });
  const reply = await command(env, 'exportSettings', {});
  assert.equal(reply.ok, true);
  const data = JSON.parse(env.files.get('chatu8-settings.json'));
  assert.equal(data.format, 'chatu8-settings');
  assert.equal(data.presets[0].name, 'A');
  assert.equal(data.activePreset.name, 'A');
  assert.equal(data.config.sdUrl, 'http://127.0.0.1:9');
  assert.equal(JSON.stringify(data).includes('sdAuth'), false);
  assert.equal(JSON.stringify(data).includes('autoIllustrateMode'), false);
});

test('an empty negative prompt falls back to the configured negative', async t => {
  const calls = [];
  const url = await sdServer(t, 0, calls);
  const env = boot(url, []);
  const first = await command(env, 'generate', { prompt: 'a cat', negativePrompt: '' });
  assert.equal(first.ok, true);
  assert.equal(calls[0].negative_prompt, 'lowres');
  const second = await command(env, 'generate', { prompt: 'a cat', negativePrompt: 'bad anatomy' });
  assert.equal(second.ok, true);
  assert.equal(calls[1].negative_prompt, 'bad anatomy');
});

test('tavo mode forwards size and timeout', async t => {
  const calls = [];
  const env = boot('http://127.0.0.1:9', [], { mode: 'tavo', width: 768, height: 1024, timeout: 45 }, {
    imageGenerate: async (prompt, options) => { calls.push(options); return 'files/global/native.png'; },
  });
  const reply = await command(env, 'generate', { prompt: 'a cat' });
  assert.equal(reply.ok, true);
  assert.equal(calls[0].size, '768x1024');
  assert.equal(calls[0].timeout, 45000);
});

test('editing an older marker regenerates it but a plain update is ignored', async t => {
  const url = await sdServer(t);
  const messages = [{ id: 80, role: 'assistant', content: 'image###cat###', hidden: false }];
  const env = boot(url, messages);
  const changed = env.handlers.get('message:changed')[0];
  await changed({ change: 'updated', message: messages[0] });
  await wait(400);
  assert.match(messages[0].content, /!\[cat\]/);
  messages[0].content = 'just a normal reply';
  await changed({ change: 'updated', message: messages[0] });
  await wait(100);
  assert.equal(messages[0].content, 'just a normal reply');
});

test('world book auto-link does nothing when the plugin is disabled', async t => {
  const books = [];
  const env = boot('http://127.0.0.1:9', [], {
    enabled: false, promptSource: 'worldbook', worldbookName: 'X',
  }, {
    lorebooks: books,
    createLorebook(book) { books.push(book); return 1; },
  });
  await env.handlers.get('chat:opened')[0]({ chatId: 7 });
  await wait(1400);
  assert.equal(books.length, 0);
});

test('latestImage skips video entries', async t => {
  const env = boot('http://127.0.0.1:9', []);
  env.store.set('global:chatu8.gallery', [
    { id: 'v', path: 'files/global/v.mp4', mimeType: 'video/mp4', chatId: 7 },
    { id: 'i', path: 'files/global/i.png', mimeType: 'image/png', chatId: 7 },
  ]);
  const reply = await command(env, 'latestImage', {});
  assert.equal(reply.result.item.id, 'i');
});

test('cancel stops a Tavo generation before it is written', async t => {
  const env = boot('http://127.0.0.1:9', [], { mode: 'tavo' }, {
    imageGenerate: async () => { await wait(150); return 'files/global/native.png'; },
  });
  const handler = env.handlers.get('chatu8-command')[0];
  const generation = handler({ requestId: 'g1', action: 'generate', payload: { prompt: 'a cat' } });
  await wait(30);
  await handler({ requestId: 'c1', action: 'cancel', payload: { requestId: 'g1' } });
  await generation;
  const reply = env.emitted.find(item => item.data.requestId === 'g1');
  assert.equal(reply.data.ok, false);
  assert.equal(reply.data.error.code, 'CANCELLED');
  assert.equal(env.store.get('global:chatu8.gallery'), undefined);
});

test('switching chats discards a late quick generation', async t => {
  const messages = [];
  const env = boot('http://127.0.0.1:9', messages, { mode: 'tavo' }, {
    input: 'a cat',
    imageGenerate: async () => { await wait(120); return 'files/global/native.png'; },
  });
  const pending = env.actions.get('input:chatu8-quick')();
  await wait(20);
  await env.handlers.get('chat:opened')[0]({ chatId: 8 });
  await pending;
  assert.equal(messages.length, 0);
  assert.equal(env.store.get('global:chatu8.gallery'), undefined);
});
