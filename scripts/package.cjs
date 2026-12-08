'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { zipSync } = require('fflate');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const output = path.join(root, `chatu8-tavo-${manifest.version}.tpg`);

const include = [
  'manifest.json',
  'entry.js',
  'ui/panel.html',
  'ui/panel.js',
  'ui/panel.css',
  'README.md',
  'LICENSE',
  'package.json',
];
for (const file of fs.readdirSync(path.join(root, 'locales'))) include.push('locales/' + file);
for (const file of fs.readdirSync(path.join(root, 'icons'))) include.push('icons/' + file);
for (const dir of ['workflows', 'src', 'scripts', 'tests']) {
  if (!fs.existsSync(path.join(root, dir))) continue;
  for (const file of fs.readdirSync(path.join(root, dir))) {
    if (file.endsWith('.cjs') || file.endsWith('.json')) include.push(dir + '/' + file);
  }
}

const files = {};
for (const relative of include) {
  const absolute = path.join(root, relative);
  if (!fs.existsSync(absolute)) throw new Error('missing file for package: ' + relative);
  files[relative] = new Uint8Array(fs.readFileSync(absolute));
}
const zipped = zipSync(files, { level: 9 });
fs.writeFileSync(output, zipped);
console.log(output, zipped.length, 'bytes', Object.keys(files).length, 'files');
