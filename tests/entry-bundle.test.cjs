'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const base = path.resolve(__dirname, '..');
const bundle = fs.readFileSync(path.join(base, 'entry.js'), 'utf8');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jTuoAAAAASUVORK5CYII=', 'base64');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function sdServer(t) {
  const server = http.createServer(async (req, res) => {
    for await (const _ of req) { /* drain */ }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ images: [PNG.toString('base64')] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  return 'http://127.0.0.1:' + server.address().port;
}

test('the bundled entry.js runs against a Tavo-shaped host and writes the image back', async t => {
  const url = await sdServer(t);
  const handlers = new Map();
  const store = new Map();
  const files = new Map();
  const messages = [{ id: 1, role: 'assistant', content: 'look image###a cat###', hidden: false }];
  global.tavo = {
    plugin: {
      i18n: { t: key => key, onChange: () => () => {} },
      config: { all: () => ({ enabled: true, autoGenerate: true, mode: 'sd', sdUrl: url, startTag: 'image###', endTag: '###', maxImages: 2, width: 512, height: 512, steps: 4, cfgScale: 3, seed: -1, timeout: 20, negativePrompt: '', positivePrefix: '', positiveSuffix: '', replaceRules: [] }) },
      on(name, fn) { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); return () => {}; },
      emit() { return Promise.resolve(); },
      onInputAction() {}, onSidebarAction() {}, onLastMessageAction() {},
    },
    variable: { async get(key, scope) { return store.get((scope || 'chat') + ':' + key); }, async set(key, value, scope) { store.set((scope || 'chat') + ':' + key, value); } },
    file: { async save(name, data, options) { files.set(name, data); return 'files/' + ((options && options.scope) || 'chat') + '/' + name; }, async delete() {} },
    message: {
      async get(id) { return messages.find(m => m.id === id) || null; },
      async find() { return []; },
      async append(message) { const id = 99; messages.push(Object.assign({ id }, message)); return id; },
      async update(message) { const item = messages.find(m => m.id === message.id); if (!item) return null; item.content = message.content; return item.id; },
    },
    chat: { async current() { return { id: 3 }; } },
    utils: { toast() {}, async ask() { return { status: 'cancelled' }; }, preview() {} },
    image: { async isAvailable() { return false; } },
    text: { async generate() { return ''; } },
  };
  t.after(() => { delete global.tavo; });
  (0, eval)(bundle);
  const handler = handlers.get('message:added')[0];
  assert.ok(handler, 'entry must register message:added');
  await handler({ chatId: 3, message: messages[0] });
  await wait(400);
  assert.match(messages[0].content, /!\[a cat\]\(files\/global\/chatu8-.*\.png\)/);
  assert.ok([...files.values()][0].startsWith('data:image/png;base64,'));
  assert.equal(store.get('global:chatu8.gallery').length, 1);
});
