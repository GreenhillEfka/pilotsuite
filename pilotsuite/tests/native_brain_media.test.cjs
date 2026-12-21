'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/native_brain.js'),'utf8');
const read=vm.runInNewContext(src.replace(/^import .*\n/,'').replaceAll('export function','function')+'\n;brainPlayerSummary',{});
test('media display follows concrete player state with optional volume and no stale title',()=>{
  const playing={state:'playing',attributes:{media_title:'Fernsehen',volume_level:0}};
  assert.equal(read(playing),'Wiedergabe · Fernsehen · 0 % Lautstärke');
  assert.equal(read({state:'paused',attributes:{volume_level:1.2}}),'Pausiert');
  assert.equal(read({...playing,state:'off'}),'');
  assert.equal(read({...playing,attributes:{restored:true}}),'');
  assert.equal(read(undefined),'');
});
