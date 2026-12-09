'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const bundle = () => fs.readFileSync(path.join(__dirname, '../entry.js'), 'utf8');

// Exercise the shipped bundle, not a copy of generation logic. Every backend
// deliberately accepts an empty prompt, just like permissive image relays.
function boot(overrides = {}) {
  const handlers = new Map(), actions = new Map(), store = new Map();
  const images = [], requests = [], writes = [], files = [], events = [], textCalls = [];
  const cfg = { enabled: true, autoGenerate: true, autoIllustrate: false,
    mode: 'tavo', promptTranslate: 'off', promptSource: 'worldbook',
    positivePrefix: 'masterpiece', positiveSuffix: 'high quality',
    artistEnabled: true, artists: [{name:'artist',tags:'wlop'}],
    novelaiUrl: 'https://fixture.invalid', novelaiKey: 'fixture-key',
    sdUrl: 'https://fixture.invalid', bananaUrl: 'https://fixture.invalid', bananaKey: 'fixture-key',
    ...overrides };
  const messages = [{id:1,role:'assistant',content:'A quiet scene with a cat sleeping by the window.',hidden:false}];
  const tavo = {
    plugin: { config: { all: () => cfg }, i18n: { t: x => x },
      on: (name,fn) => handlers.set(name,fn), emit: async (name,data) => { events.push({name,data}); },
      onInputAction: (name,fn) => actions.set(name,fn),
      onSidebarAction() {}, onLastMessageAction: (name,fn) => actions.set(name,fn) },
    variable: {get: async (k,s) => store.get((s || 'chat')+':'+k),set: async (k,v,s) => {store.set((s || 'chat')+':'+k,v);}},
    chat: { current: async () => ({id:7}) },
    message: {get: async () => messages[0],find: async () => messages,
      append: async data => {writes.push(data);return 2;},update: async data => {writes.push(data);messages[0].content=data.content;return 1;}},
    file: {save: async (...args) => {files.push(args);return 'files/global/fixture.png';},delete: async () => {}},
    image: {isAvailable: async () => true,generate: async prompt => {images.push(prompt);return 'files/global/fixture.png';}},
    text: {generate: async (prompt) => {textCalls.push(prompt);return cfg.textResult || '';}},
    input: { get: async () => cfg.input || '' },
    utils: {toast() {},ask: async () => ({status:'answered',answer:cfg.answer || ''})},
  };
  vm.runInNewContext(bundle(), {tavo, setTimeout: () => 0, clearTimeout, AbortController,
    Uint8Array, ArrayBuffer, TextEncoder, TextDecoder, URL, btoa, atob,
    fetch: async (url,options) => {
      requests.push({url,body:JSON.parse(options.body)});
      return new Response(JSON.stringify({images:['iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jTuoAAAAASUVORK5CYII=']}), {headers:{'content-type':'application/json'}});
    } });
  const settle = async () => { for(let i=0;i<20;i++) await new Promise(setImmediate); };
  const command = async (action,payload={}) => {
    const requestId = 'test-'+events.length;
    await handlers.get('chatu8-command')({requestId,action,payload}); await settle();
    return events.find(e=>e.name==='chatu8-result'&&e.data.requestId===requestId)?.data;
  };
  const untouched = () => {
    assert.equal(images.length,0,'must not call host image API');
    assert.equal(requests.length,0,'must not call image relay');
    assert.equal(files.length,0,'must not save generated files');
    assert.equal(writes.length,0,'must not append or update messages');
    assert.equal(store.get('global:chatu8.gallery'),undefined,'must not add gallery entries');
  };
  return {cfg,handlers,actions,store,images,requests,writes,messages,command,settle,untouched,textCalls};
}

test('strict default blocks early no-marker planning then generates exactly once for the completed marker', async () => {
  const env=boot({promptSource:'planner',autoIllustrate:true,maxImages:2,textResult:'unwanted random landscape'});
  const partial={...env.messages[0]};
  env.handlers.get('message:added')({message:partial});
  await env.settle();
  env.untouched();
  assert.equal(env.textCalls.length,0,'strict detection never invokes the automatic planner');
  env.messages[0].content+=' image###a cat by the window';
  await env.command('autoCheck',{messageId:1});
  env.untouched();
  env.messages[0].content+='###';
  const complete={...env.messages[0]};
  env.handlers.get('message:changed')({change:'updated',message:complete});
  env.handlers.get('message:added')({message:complete});
  await env.command('autoCheck',{messageId:1});
  await env.settle();
  assert.equal(env.images.length,1,'maxImages=2 must not fill an unused slot');
  assert.ok(env.images[0].includes('a cat by the window'));
  assert.equal(env.textCalls.length,0);
  assert.equal(env.store.get('global:chatu8.gallery').length,1);
});

test('a queued marker removed before execution must not generate from its stale event snapshot', async () => {
  const env=boot();
  const snapshot={...env.messages[0],content:'image###cat###'};
  env.messages[0].content=snapshot.content;
  env.handlers.get('message:added')({message:snapshot});
  env.messages[0].content='The marker was removed before the job started.';
  await env.settle();
  env.untouched();
});

test('marker count is an upper limit across incremental updates, not per notification', async () => {
  const env=boot({maxImages:2});
  for (const prompt of ['cat','dog','bird']) {
    env.messages[0].content+=' image###'+prompt+'###';
    env.handlers.get('message:changed')({change:'updated',message:{...env.messages[0]}});
    await env.settle();
  }
  assert.equal(env.images.length,2,'one message may not exceed its configured maximum');
  assert.equal(env.store.get('global:chatu8.gallery').length,2);
});

test('only real complete markers generate; custom tags and repeated events are supported', async () => {
  const env=boot({startTag:'[DRAW]',endTag:'[/DRAW]',maxImages:2});
  for (const content of ['plain scene without tags','[DRAW]   [/DRAW]','[DRAW]cat', '```\n[DRAW]example[/DRAW]\n```']) {
    env.messages[0].content=content;
    env.handlers.get('message:added')({message:{...env.messages[0]}});
    await env.command('autoCheck',{messageId:1});
    env.untouched();
  }
  env.messages[0].content='[DRAW]cat[/DRAW] [DRAW]dog[/DRAW]';
  const snapshot={...env.messages[0]};
  env.handlers.get('message:added')({message:snapshot});
  env.handlers.get('message:changed')({change:'updated',message:snapshot});
  await env.command('autoCheck',{messageId:1});
  await env.settle();
  assert.equal(env.images.length,2);
  assert.equal(env.textCalls.length,0);
});

test('manual blank and visually empty prompts are blocked before translation or decorations', async () => {
  for (const prompt of [undefined, null, '', ' \t\n', '\u200b\u200d\u2060', '" \u200b "', '```\n```', ', ,', [], {}]) {
    const env=boot({promptTranslate:'always',textResult:'random landscape'});
    const reply=await env.command('generate',{prompt});
    assert.equal(reply.ok,false,'must reject '+JSON.stringify(prompt));
    assert.equal(reply.error.code,'EMPTY_PROMPT');
    env.untouched();
  }
});

test('extra JSON cannot clear the final prompt sent to a permissive relay', async () => {
  const cases = [
    {mode:'sd',sdExtra:'{"prompt":""}'},
    {mode:'sd',sdExtra:'{"prompt":null}'},
    {mode:'novelai',novelaiExtra:'{"v4_prompt":{"caption":{"base_caption":""}}}'},
    {mode:'novelai',novelaiExtra:'{"v4_prompt":null}'},
    {mode:'banana',bananaExtra:'{"prompt":"  "}'},
    {mode:'banana',bananaFormat:'chat',bananaExtra:'{"messages":[{"role":"user","content":""}]}'},
    {mode:'banana',bananaFormat:'chat',bananaExtra:'{"messages":[]}'},
  ];
  for (const cfg of cases) {
    const env=boot(cfg);
    const reply=await env.command('generate',{prompt:'cat'});
    assert.equal(reply.ok,false,JSON.stringify(cfg));
    assert.equal(reply.error.code,'EMPTY_PROMPT',JSON.stringify(cfg));
    env.untouched();
  }
});

test('empty automatic markers are ignored rather than treated as image jobs', () => {
  const core = require('../src/core.cjs');
  for (const body of ['', ' \n ', '\u200b\u2060', '""', ', ,', '``']) {
    assert.deepEqual(core.extractMarkers('image###'+body+'###'), [], JSON.stringify(body));
  }
});

test('automatic hooks never generate from empty markers or empty planner output', async () => {
  for (const marker of ['image######', 'image### \n ###', 'image###\u200b###']) {
    const env=boot(); env.messages[0].content='A scene. '+marker;
    env.handlers.get('message:added')({message:env.messages[0]});
    await env.settle(); env.untouched();
  }
  for (const output of ['', '   ', '\u200b', '" "', '```\n```', 'NO_IMAGE']) {
    const env=boot({strictMarkerOnly:false,promptSource:'planner',autoIllustrate:true,textResult:output});
    env.handlers.get('message:added')({message:env.messages[0]});
    await env.settle(); env.untouched();
  }
});

test('quick and last-message actions cannot bypass the empty prompt guard', async () => {
  for (const action of ['chatu8-quick','chatu8-illustrate']) {
    const env=boot({input:'\u200b',answer:'\u200b'});
    await env.actions.get(action)({messageId:1});
    await env.settle(); env.untouched();
  }
});

test('valid scene prompts including LoRA tags still generate through the built entry', async () => {
  for (const mode of ['tavo','novelai']) {
    const env=boot({mode});
    const prompt='a cat, <lora:foo:0.8>, (rain:1.2)';
    const reply=await env.command('generate',{prompt});
    assert.equal(reply.ok,true,JSON.stringify(reply));
    const sent=mode==='tavo'?env.images[0]:env.requests[0].body.input;
    assert.ok(sent.includes(prompt));
    assert.ok(sent.includes('@wlop'));
    assert.equal(env.writes.length,1);
    assert.equal(env.store.get('global:chatu8.gallery').length,1);
  }
});

test('replacement-cleared prompts never generate, even with prefix, suffix and artist tags', async () => {
  for (const mode of ['tavo','novelai']) {
    const env=boot({mode,replaceRules:[{from:'cat',to:''}]});
    const reply=await env.command('generate',{prompt:'cat'});
    assert.equal(reply.ok,false,mode+' must reject a scene emptied by replacements');
    assert.equal(reply.error.code,'EMPTY_PROMPT');
    env.untouched();
  }
});
