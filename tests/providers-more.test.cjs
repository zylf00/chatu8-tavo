'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { zipSync } = require('fflate');
const providers = require('../src/providers.cjs');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jTuoAAAAASUVORK5CYII=', 'base64');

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
      res.writeHead(response.status || 200, {
        'content-type': response.json !== undefined ? 'application/json' : (response.type || 'image/png'),
        ...response.headers,
      });
      res.end(body);
    } catch (e) {
      failures.push(e);
      res.writeHead(500);
      res.end('LOCAL_TEST_HANDLER_ERROR');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    assert.deepEqual(failures, []);
  });
  return { url: `http://127.0.0.1:${server.address().port}`, calls };
}

test('NovelAI sends v4 prompt payload and unpacks the ZIP response', async t => {
  const zip = Buffer.from(zipSync({ 'image_0.png': new Uint8Array(PNG), 'image_1.png': new Uint8Array(PNG) }));
  const s = await upstream(t, () => ({ body: zip, type: 'application/zip' }));
  const result = await providers.generate({
    mode: 'novelai', novelaiUrl: s.url, novelaiKey: 'LOCAL_KEY', novelaiModel: 'nai-diffusion-4-5-full',
    width: 640, height: 960, steps: 12, cfgScale: 4.5, seed: 42,
  }, '1girl, rain', { negativePrompt: 'lowres' });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(result.mimeType, 'image/png');
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0].url, '/ai/generate-image');
  assert.equal(s.calls[0].headers.authorization, 'Bearer LOCAL_KEY');
  assert.equal(s.calls[0].json.input, '1girl, rain');
  assert.equal(s.calls[0].json.model, 'nai-diffusion-4-5-full');
  assert.equal(s.calls[0].json.parameters.width, 640);
  assert.equal(s.calls[0].json.parameters.scale, 4.5);
  assert.equal(s.calls[0].json.parameters.negative_prompt, 'lowres');
  assert.equal(s.calls[0].json.parameters.seed, 42);
  assert.equal(s.calls[0].json.parameters.v4_prompt.caption.base_caption, '1girl, rain');
});

test('NovelAI reports a missing key without touching the network', async () => {
  await assert.rejects(
    () => providers.generate({ mode: 'novelai', novelaiUrl: 'http://127.0.0.1:9' }, 'cat'),
    e => e.code === 'MISSING_KEY',
  );
});

test('ComfyUI submits the replaced workflow, polls history and downloads /view output', async t => {
  const s = await upstream(t, (call) => {
    if (call.url === '/prompt') return { json: { prompt_id: 'p1' } };
    if (call.url === '/history/p1') {
      return { json: { p1: { outputs: { '9': { images: [{ filename: 'out.png', subfolder: '', type: 'output' }] } } } } };
    }
    if (call.url.startsWith('/view?')) return { body: PNG };
    return null;
  });
  const workflow = {
    '3': { class_type: 'KSampler', inputs: { seed: '{{seed}}', steps: '{{steps}}', cfg: '{{cfg}}', positive: ['6', 0] } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}' } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: '{{negative}}' } },
    '5': { class_type: 'EmptyLatentImage', inputs: { width: '{{width}}', height: '{{height}}' } },
  };
  const result = await providers.generate({
    mode: 'comfyui', comfyuiUrl: s.url, comfyuiWorkflow: JSON.stringify(workflow), comfyuiTimeout: 20,
    width: 512, height: 768, steps: 9, cfgScale: 3.5, seed: 123,
  }, 'a castle', { negativePrompt: 'blur' });
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  const submitted = s.calls[0].json.prompt;
  assert.equal(submitted['3'].inputs.seed, 123);
  assert.equal(submitted['3'].inputs.steps, 9);
  assert.equal(submitted['3'].inputs.cfg, 3.5);
  assert.equal(submitted['6'].inputs.text, 'a castle');
  assert.equal(submitted['7'].inputs.text, 'blur');
  assert.equal(submitted['5'].inputs.width, 512);
  assert.ok(s.calls.some(call => call.url.startsWith('/view?filename=out.png')));
});

test('OpenAI-compatible generations accept b64_json and avoid duplicating /v1', async t => {
  const s = await upstream(t, () => ({ json: { data: [{ b64_json: PNG.toString('base64') }] } }));
  const result = await providers.generate({
    mode: 'banana', bananaUrl: s.url + '/v1', bananaKey: 'LOCAL_KEY', bananaModel: 'gpt-image-1',
    width: 1024, height: 1024,
  }, 'a red fox');
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(s.calls[0].url, '/v1/images/generations');
  assert.equal(s.calls[0].headers.authorization, 'Bearer LOCAL_KEY');
  assert.equal(s.calls[0].json.prompt, 'a red fox');
  assert.equal(s.calls[0].json.size, '1024x1024');
  assert.equal(s.calls[0].json.response_format, 'b64_json');
});

test('OpenAI chat format extracts a markdown image and downloads it', async t => {
  const s = await upstream(t, (call) => {
    if (call.url === '/v1/chat/completions') {
      return { json: { choices: [{ message: { content: 'Here you go: ![img](http://127.0.0.1:' + new URL(call.headers.host ? 'http://' + call.headers.host : 'http://x').port + '/files/a.png)' } }] } };
    }
    if (call.url === '/files/a.png') return { body: PNG };
    return null;
  });
  const result = await providers.generate({
    mode: 'banana', bananaUrl: s.url, bananaKey: 'K', bananaFormat: 'chat', bananaModel: 'm',
  }, 'draw');
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(s.calls[0].url, '/v1/chat/completions');
});

test('HTTP auth failures map to a stable AUTH code', async t => {
  const s = await upstream(t, () => ({ status: 401, json: { error: 'no' } }));
  await assert.rejects(
    () => providers.generate({ mode: 'sd', sdUrl: s.url }, 'cat'),
    e => e.code === 'AUTH' && e.status === 401,
  );
});

test('testConnection reads SD options without generating', async t => {
  const s = await upstream(t, () => ({ json: { sd_model_checkpoint: 'modelA' } }));
  const info = await providers.testConnection({ mode: 'sd', sdUrl: s.url });
  assert.deepEqual(info, { ok: true, mode: 'sd', model: 'modelA' });
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0].method, 'GET');
});

test('NovelAI third-party proxies can use a custom path and data[].b64_json', async t => {
  const s = await upstream(t, () => ({ json: { data: [{ b64_json: PNG.toString('base64') }] } }));
  const result = await providers.generate({
    mode: 'novelai', novelaiUrl: s.url, novelaiPath: '/v1/novelai/generate-image', novelaiKey: 'K',
  }, 'cat');
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(s.calls[0].url, '/v1/novelai/generate-image');
});

test('NovelAI accepts a full endpoint URL without appending the path twice', async t => {
  const s = await upstream(t, () => ({ json: { images: [PNG.toString('base64')] } }));
  const result = await providers.generate({
    mode: 'novelai', novelaiUrl: s.url + '/ai/generate-image', novelaiKey: 'K',
  }, 'cat');
  assert.deepEqual(Buffer.from(result.bytes), PNG);
  assert.equal(s.calls[0].url, '/ai/generate-image');
});

test('NovelAI sends vibe transfer reference arrays', async t => {
  const s = await upstream(t, () => ({ body: PNG, type: 'image/png' }));
  const dataUrl = 'data:image/png;base64,' + PNG.toString('base64');
  await providers.generate({ mode: 'novelai', novelaiUrl: s.url, novelaiKey: 'K' }, 'cat', {
    referenceImages: [dataUrl],
    referenceStrength: 0.7,
    referenceInfo: 0.9,
  });
  const params = s.calls[0].json.parameters;
  assert.deepEqual(params.reference_image_multiple, [PNG.toString('base64')]);
  assert.deepEqual(params.reference_strength_multiple, [0.7]);
  assert.deepEqual(params.reference_information_extracted_multiple, [0.9]);
});

test('NovelAI sends precise reference arrays for character and outfit references', async t => {
  const s = await upstream(t, () => ({ body: PNG, type: 'image/png' }));
  const dataUrl = 'data:image/png;base64,' + PNG.toString('base64');
  await providers.generate({ mode: 'novelai', novelaiUrl: s.url, novelaiKey: 'K' }, 'cat', {
    preciseReferences: [
      { image: dataUrl, type: 'character', strength: 1.2, info: 0.9 },
      { image: dataUrl, type: 'costume', strength: 2.5, info: 0.8 },
    ],
  });
  const p = s.calls[0].json.parameters;
  assert.deepEqual(p.director_reference_images, [PNG.toString('base64'), PNG.toString('base64')]);
  assert.deepEqual(p.director_reference_descriptions.map(d => d.caption.base_caption), ['character', 'costume']);
  assert.deepEqual(p.director_reference_strength_values, [1.2, 2.5]);
  assert.deepEqual(p.director_reference_information_extracted, [0.9, 0.8]);
  assert.deepEqual(p.director_reference_secondary_strength_values, [0, 0]);
  assert.equal(p.normalize_reference_strength_multiple, true);
});
