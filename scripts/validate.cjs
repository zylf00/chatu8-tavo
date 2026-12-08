'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const manifestPath = path.join(root, 'manifest.json');
const problems = [];
const warnings = [];

function readJSON(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function fail(message) { problems.push(message); }
function warn(message) { warnings.push(message); }

const manifest = readJSON(manifestPath);

if (manifest.specVersion !== 2) fail('specVersion must be 2');
if (!/^[a-z0-9._-]+$/.test(String(manifest.id || ''))) fail('invalid id');
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(String(manifest.version || ''))) fail('version must be SemVer');
if (!manifest.author || String(manifest.author).length > 32) fail('author must be 1-32 chars');
if (!manifest.entry) fail('entry is required when actions are declared');
if (manifest.minAppVersion && !/^\d+\.\d+\.\d+/.test(manifest.minAppVersion)) fail('minAppVersion must be SemVer');

function safePath(value) {
  return typeof value === 'string' && value &&
    !value.startsWith('/') && !value.includes('\\') && !value.split('/').includes('..');
}

if (manifest.entry && !safePath(manifest.entry)) fail('unsafe entry path');
if (manifest.entry && !fs.existsSync(path.join(root, manifest.entry))) fail('entry file missing: ' + manifest.entry);
if (manifest.cover && !fs.existsSync(path.join(root, manifest.cover))) fail('cover missing: ' + manifest.cover);

const locales = {};
for (const [locale, file] of Object.entries((manifest.localization || {}).resources || {})) {
  if (!safePath(file)) { fail('unsafe locale path: ' + file); continue; }
  if (!fs.existsSync(path.join(root, file))) { fail('locale file missing: ' + file); continue; }
  locales[locale] = readJSON(path.join(root, file));
}
const defaultLocale = (manifest.localization || {}).defaultLocale;
if (!defaultLocale) fail('localization.defaultLocale is required');
if (!locales[defaultLocale]) fail('default locale catalog missing');

function resolveText(value, where) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof value.$t === 'string') {
    const key = value.$t;
    for (const [locale, catalog] of Object.entries(locales)) {
      if (!Object.prototype.hasOwnProperty.call(catalog, key)) {
        fail('missing i18n key "' + key + '" in ' + locale + ' (' + where + ')');
      }
    }
    return locales[defaultLocale] && locales[defaultLocale][key] || key;
  }
  fail('invalid text value at ' + where);
  return '';
}

function checkSingleLine(value, max, where) {
  const text = resolveText(value, where);
  if (!text.trim()) fail('empty text at ' + where);
  if (/\n/.test(text)) fail('multi-line text at ' + where);
  if ([...text].length > max) fail('text too long at ' + where + ' (' + [...text].length + ' > ' + max + ')');
}

checkSingleLine(manifest.name, 64, 'manifest.name');
checkSingleLine(manifest.author, 32, 'manifest.author');
const description = resolveText(manifest.description, 'manifest.description');
if ([...description].length < 20) warn('description shorter than 20 characters');
if (manifest.releaseNotes) resolveText(manifest.releaseNotes, 'manifest.releaseNotes');

const contributes = manifest.contributes || {};
const actionIds = new Set();
for (const group of ['inputActions', 'sidebar', 'lastMessageActions']) {
  for (const action of contributes[group] || []) {
    if (!action.id) fail(group + ' action missing id');
    if (actionIds.has(group + ':' + action.id)) fail('duplicate action id ' + action.id);
    actionIds.add(group + ':' + action.id);
    checkSingleLine(action.label, 48, group + '.' + action.id + '.label');
    if (group === 'lastMessageActions') {
      if (!action.icon) fail('lastMessageAction requires icon');
      else if (!safePath(action.icon) || !fs.existsSync(path.join(root, action.icon))) fail('missing action icon ' + action.icon);
    }
  }
}

for (const fragment of contributes.htmlFragments || []) {
  if (!fragment.id) fail('html fragment missing id');
  if (!safePath(fragment.src)) fail('unsafe fragment src ' + fragment.src);
  else if (!fs.existsSync(path.join(root, fragment.src))) fail('missing fragment ' + fragment.src);
  if (!/^\/(chat|messages)(\/|$)/.test(String(fragment.mount || ''))) fail('invalid mount ' + fragment.mount);
}

const schema = (contributes.settings || {}).schema || [];
const keys = new Set();
function checkField(field, prefix) {
  const where = prefix + '.' + (field.key || field.type);
  if (field.type === 'list') {
    const items = field.items || {};
    const fields = items.fields || [];
    if (!fields.some(item => item.type === 'text' || item.type === 'textarea')) fail('list needs a text field at ' + where);
    const fieldKeys = new Set();
    for (const item of fields) {
      if (!item.key || fieldKeys.has(item.key)) fail('bad list field key at ' + where);
      fieldKeys.add(item.key);
      checkSingleLine(item.label, 80, where + '.' + item.key + '.label');
    }
    if (items.titleKey && !fieldKeys.has(items.titleKey)) fail('titleKey not in fields at ' + where);
    return;
  }
  if (field.type === 'header') { checkSingleLine(field.label, 80, where + '.label'); return; }
  if (field.type === 'info') { resolveText(field.text, where + '.text'); return; }
  if (!['switch', 'select', 'slider', 'text', 'textarea'].includes(field.type)) return;
  if (!field.key) fail('setting missing key at ' + where);
  else if (keys.has(field.key)) fail('duplicate setting key ' + field.key);
  else keys.add(field.key);
  checkSingleLine(field.label, 80, where + '.label');
  if (field.description) resolveText(field.description, where + '.description');
  if (field.type === 'select' && !Array.isArray(field.options)) fail('select without options at ' + where);
}
for (const field of schema) checkField(field, 'settings');

for (const field of schema) {
  if (!field.when) continue;
  for (const match of String(field.when).matchAll(/config(?:\.([A-Za-z0-9_]+)|\[['"]([^'"]+)['"]\])/g)) {
    const key = match[1] || match[2];
    if (!keys.has(key)) fail('when references unknown key ' + key);
  }
}

for (const [locale, catalog] of Object.entries(locales)) {
  for (const [key, value] of Object.entries(catalog)) {
    if (typeof value !== 'string') fail('non-string translation ' + locale + ':' + key);
  }
}
const base = Object.keys(locales[defaultLocale] || {});
for (const [locale, catalog] of Object.entries(locales)) {
  if (locale === defaultLocale) continue;
  for (const key of base) if (!Object.prototype.hasOwnProperty.call(catalog, key)) warn('key missing in ' + locale + ': ' + key);
}

console.log('manifest:', manifest.id, manifest.version);
console.log('settings keys:', keys.size, '| locales:', Object.keys(locales).join(', '));
for (const warning of warnings) console.log('WARN', warning);
if (problems.length) {
  for (const problem of problems) console.error('FAIL', problem);
  process.exit(1);
}
console.log('manifest OK');
