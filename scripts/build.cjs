'use strict';

const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');

function bundle(entry, outfile) {
  esbuild.buildSync({
    entryPoints: [path.join(root, entry)],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    outfile: path.join(root, outfile),
    legalComments: 'inline',
    logLevel: 'info',
  });
  const code = fs.readFileSync(path.join(root, outfile), 'utf8');
  if (/\brequire\s*\(/.test(code)) throw new Error(outfile + ' still contains require()');
  if (/window\.tavo|globalThis\.tavo/.test(code)) throw new Error(outfile + ' uses window.tavo');
  return code.length;
}

const entrySize = bundle('src/entry.cjs', 'entry.js');
let uiSize = 0;
if (fs.existsSync(path.join(root, 'src/ui.cjs'))) {
  uiSize = bundle('src/ui.cjs', 'ui/panel.js');
}
console.log('entry.js bytes:', entrySize, 'ui/panel.js bytes:', uiSize);
