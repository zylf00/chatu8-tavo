'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const load=()=>fs.existsSync(path.join(__dirname,'../src/core.cjs'))?require('../src/core.cjs'):{};
test('marker parsing preserves source positions and ignores examples in fenced code',()=>{
  const core=load(); assert.equal(typeof core.extractMarkers,'function','extractMarkers is not implemented');
  const text='正文\nimage###1girl, garden###\n```\nimage###example###\n```\nimage###city skyline###';
  const markers=core.extractMarkers(text,{startTag:'image###',endTag:'###',maxImages:3});
  assert.equal(markers.length,2);
  assert.equal(markers[0].prompt,'1girl, garden');
  assert.equal(text.slice(markers[0].start,markers[0].end),'image###1girl, garden###');
  assert.equal(markers[1].prompt,'city skyline');
});

test('refusal detection catches zh/en safety replies but not story text',()=>{
  const core=load(); assert.equal(typeof core.isRefusal,'function','isRefusal is not implemented');
  assert.equal(core.isRefusal('我无法继续生成该内容。您的请求旨在延续包含露骨性行为及情色细节描写的虚构故事。根据安全准则，我必须拒绝生成高度露骨的色情内容。'),true);
  assert.equal(core.isRefusal('I cannot fulfill this request. The prompt asks me to continue generating highly explicit content.'),true);
  assert.equal(core.isRefusal('I am sorry, but I cannot assist with that.'),true);
  assert.equal(core.isRefusal('她推开雨夜的店门，霓虹落在湿漉漉的台阶上。'),false);
  assert.equal(core.isRefusal('抱歉，我来晚了。'),false);
  assert.equal(core.isRefusal("I'm sorry, I'm late."),false);
  assert.equal(core.isRefusal('I am sorry to hear that.'),false);
  assert.equal(core.isRefusal('I am unable to continue.'),true);
  assert.equal(core.isRefusal("I'm unable to help with that."),true);
  assert.equal(core.isRefusal('1girl, rain, neon, cinematic'),false);
});

test('marker parsing accepts LoRA tags and sanitizes the alt text',()=>{
  const core=load();
  const text='image###1girl, <lora:foo:0.8>, rain###';
  const markers=core.extractMarkers(text,{startTag:'image###',endTag:'###',maxImages:1});
  assert.equal(markers.length,1);
  assert.equal(markers[0].prompt,'1girl, <lora:foo:0.8>, rain');
  assert.equal(core.imageAlt(markers[0].prompt).includes('<'),false);
});

test('artist tags are appended only when enabled and not duplicated',()=>{
  const core=load(); assert.equal(typeof core.artistTags,'function','artistTags is not implemented');
  const cfg={positivePrefix:'masterpiece, best quality',positiveSuffix:'',artistEnabled:true,artists:[
    {name:'A',tags:'wlop',enabled:true},
    {name:'B',tags:'artist:bar',enabled:false}
  ]};
  assert.equal(core.buildPrompt(cfg,'1girl, rain'),'masterpiece, best quality, @wlop, 1girl, rain');
  assert.equal(core.buildPrompt({...cfg,artistEnabled:false},'1girl, rain'),'masterpiece, best quality, 1girl, rain');
  assert.equal(core.buildPrompt({...cfg,artists:[{tags:'@wlop',enabled:true}]},'@wlop, 1girl'),'masterpiece, best quality, @wlop, 1girl');
  assert.equal(core.artistTags({artistEnabled:true,artists:[{tags:'wlop, askzy',enabled:true}]}),'@wlop, @askzy');
  assert.equal(core.artistTags({artistEnabled:true,artistAt:false,artists:[{tags:'wlop',enabled:true}]}),'wlop');
  assert.equal(core.artistTags({artistEnabled:true,artists:[{tags:'x',enabled:false}]}),'');
});
