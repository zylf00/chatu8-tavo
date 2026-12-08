'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const base = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(base, 'ui/panel.html'), 'utf8');
const bundle = fs.readFileSync(path.join(base, 'ui/panel.js'), 'utf8');

function catalogs() {
  return {
    'zh-CN': JSON.parse(fs.readFileSync(path.join(base, 'locales/zh-CN.json'), 'utf8')),
    en: JSON.parse(fs.readFileSync(path.join(base, 'locales/en.json'), 'utf8')),
  };
}

test('the built panel bundle auto-mounts, localizes and opens from the launcher', async () => {
  const dom = new JSDOM(html, { url: 'https://tavo.local/chat', runScripts: 'outside-only' });
  const catalog = catalogs();
  let locale = 'zh-CN';
  const requests = [];
  const listeners = new Map();
  const tavo = {
    plugin: {
      i18n: {
        t(key, params = {}) {
          const text = (catalog[locale] && catalog[locale][key]) || key;
          return text.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''));
        },
        onChange(fn) { listeners.set('i18n', fn); return () => listeners.delete('i18n'); },
      },
      config: { all: () => ({ mode: 'tavo', width: 832, height: 1216, steps: 28, autoGenerate: true, startTag: 'image###', endTag: '###' }) },
      on(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); return () => listeners.get(name).delete(fn); },
      emit(name, data) { if (name === 'chatu8-command') requests.push(data); return Promise.resolve(); },
    },
    variable: { async get() { return null; }, async set() {} },
    file: { async import() { return []; }, async export() {} },
    utils: { toast() {}, preview() {}, async ask() { return { status: 'cancelled' }; } },
    ui: { getInsets: () => ({ topBar: 0, bottomInput: 0, topSafe: 0, bottomSafe: 0 }), onInsetsChanged: () => () => {} },
  };
  dom.window.tavo = tavo;
  dom.window.eval(bundle);
  if (dom.window.document.readyState === 'loading') {
    await new Promise(resolve => dom.window.document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  }
  await new Promise(resolve => setTimeout(resolve, 0));
  const doc = dom.window.document;
  const panel = doc.querySelector('#chatu8-tavo-panel');
  assert.ok(panel, 'panel must exist');
  assert.equal(panel.hidden, true);
  assert.equal(doc.querySelector('[data-i18n="ui.title"]').textContent, catalog['zh-CN']['ui.title']);
  const launcher = doc.querySelector('[data-action="open"]');
  assert.equal(launcher.textContent.trim(), '', 'launcher must be icon-only, not a text pill');
  assert.ok(launcher.querySelector('svg.chatu8-tavo-launcher-icon'), 'launcher must render an svg icon');
  assert.equal(launcher.getAttribute('aria-label'), catalog['zh-CN']['ui.launcher']);
  const launcherCss = fs.readFileSync(path.join(base, 'ui/panel.css'), 'utf8');
  const launcherRule = launcherCss.match(/#chatu8-tavo-root \.chatu8-tavo-launcher \{([^}]*)\}/);
  assert.ok(launcherRule, 'launcher css rule must exist');
  assert.match(launcherRule[1], /border-radius:\s*50%/);
  assert.match(launcherRule[1], /width:\s*52px/);
  assert.match(launcherRule[1], /height:\s*52px/);
  const tabsRule = launcherCss.match(/\.chatu8-tavo-tabs \{([^}]*)\}/);
  assert.ok(tabsRule, 'tabs css rule must exist');
  assert.match(tabsRule[1], /touch-action:\s*pan-x/);
  assert.match(tabsRule[1], /overflow-y:\s*hidden/);
  doc.querySelector('[data-action="open"]').click();
  assert.equal(panel.hidden, false);
  assert.equal(doc.querySelector('[data-pane="editor"]').hidden, false);
  doc.querySelector('#chatu8-tavo-prompt').value = 'a cat';
  doc.querySelector('[data-action="generate"]').click();
  const generateRequests = requests.filter(r => r.action === 'generate');
  assert.equal(generateRequests.length, 1);
  assert.equal(generateRequests[0].payload.prompt, 'a cat');
  dom.window.close();
});
