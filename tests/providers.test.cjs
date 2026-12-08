'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { zipSync } = require('fflate');
let providers = {};
try { providers = require('../src/providers.cjs'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jTuoAAAAASUVORK5CYII=', 'base64');
const IMAGE = 'data:image/png;base64,' + PNG.toString('base64');
const MP4 = Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex');
async function upstream(t, handler) {
  const calls = [];
  const failures = [];
  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const call = { method: req.method, url: req.url, headers: req.headers, bytes: Buffer.concat(chunks) };
      if ((req.headers['content-type'] || '').includes('application/json')) call.json = JSON.parse(call.bytes.toString());
      calls.push(call);
      const response = await handler(call, calls);
      if (!response) { res.writeHead(404); res.end(); return; }
      const body = response.json !== undefined ? JSON.stringify(response.json) : response.body;
      res.writeHead(response.status || 200, { 'content-type': response.json !== undefined ? 'application/json' : 'image/png', ...response.headers });
      res.end(body);
    } catch (e) { failures.push(e); res.writeHead(500); res.end('LOCAL_TEST_HANDLER_ERROR'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); assert.deepEqual(failures, []); });
  return { url: `http://127.0.0.1:${server.address().port}`, calls };
}
function checkMedia(result, bytes = PNG, mimeType = 'image/png') {
  assert.ok(result.bytes instanceof Uint8Array);
  assert.deepEqual(Buffer.from(result.bytes), bytes);
  assert.equal(result.mimeType, mimeType);
  assert.ok(result.metadata && typeof result.metadata === 'object');
  assert.equal(JSON.stringify(result.metadata).includes(PNG.toString('base64')), false);
}

test('SD direct txt2img preserves payload, defaults, extras and auth', async t => {
  assert.equal(typeof providers.generate, 'function', 'generate adapter must be implemented');
  const s = await upstream(t, () => ({ json: { images: [PNG.toString('base64')], info: '{"seed":7}' } }));
  const result = await providers.generate({ mode: 'sd', sdUrl: s.url + '/', sdAuth: 'Basic LOCAL_TEST_ONLY', sdModel: 'checkpoint', sdSampler: 'Euler', sdScheduler: 'normal', sdVae: 'vae', sdExtra: '{"enable_hr":true,"alwayson_scripts":{"ADetailer":{"args":[true]}}}', positivePrefix: 'prefix', positiveSuffix: 'suffix', negativePrompt: 'bad', seed: 7 }, 'cat');
  checkMedia(result);
  assert.equal(s.calls.length, 1);
  const c = s.calls[0];
  assert.equal(c.url, '/sdapi/v1/txt2img');
  assert.equal(c.headers.authorization, 'Basic LOCAL_TEST_ONLY');
  assert.deepEqual(c.json, { prompt: 'prefix, cat, suffix', negative_prompt: 'bad', width: 832, height: 1216, steps: 28, cfg_scale: 5, seed: 7, sampler_name: 'Euler', scheduler: 'normal', override_settings: { sd_model_checkpoint: 'checkpoint', sd_vae: 'vae' }, override_settings_restore_afterwards: true, send_images: true, save_images: false, enable_hr: true, alwayson_scripts: { ADetailer: { args: [true] } } });
});
