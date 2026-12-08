'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const client = require('../src/http.cjs');

async function slowServer(t, delay = 500) {
  const server = http.createServer((req, res) => {
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
    }, delay);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });
  return 'http://127.0.0.1:' + server.address().port;
}

test('an external abort is reported as CANCELLED, not TIMEOUT', async t => {
  const url = await slowServer(t, 500);
  const controller = new AbortController();
  const pending = client.request(url, {}, { signal: controller.signal, timeout: 2000 });
  setTimeout(() => controller.abort(), 50);
  await assert.rejects(pending, err => err && err.code === 'CANCELLED');
});

test('a real timeout is reported as TIMEOUT', async t => {
  const url = await slowServer(t, 500);
  await assert.rejects(
    client.request(url, {}, { timeout: 50 }),
    err => err && err.code === 'TIMEOUT'
  );
});
