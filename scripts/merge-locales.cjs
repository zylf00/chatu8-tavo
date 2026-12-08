'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const extra = JSON.parse(fs.readFileSync(path.join(__dirname, 'locales-extra.json'), 'utf8'));

for (const [locale, additions] of Object.entries(extra)) {
  const file = path.join(root, 'locales', locale + '.json');
  const catalog = JSON.parse(fs.readFileSync(file, 'utf8'));
  let added = 0;
  for (const [key, value] of Object.entries(additions)) {
    if (!Object.prototype.hasOwnProperty.call(catalog, key)) {
      catalog[key] = value;
      added += 1;
    }
  }
  const sorted = {};
  for (const key of Object.keys(catalog).sort()) sorted[key] = catalog[key];
  fs.writeFileSync(file, JSON.stringify(sorted, null, 2) + '\n');
  console.log(locale, 'added', added, 'keys; total', Object.keys(sorted).length);
}
