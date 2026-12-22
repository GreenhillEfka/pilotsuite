'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/shared_brain_scene.js'),'utf8');
const {BrainScene,BRAIN_SCOPE_HOME}=vm.runInNewContext(src.replace('export {BrainScene,brainZoneColors};','')+'\n;({BrainScene,BRAIN_SCOPE_HOME})',{});

test('semantic zoom prefers explicit device drill without firing the detail click',()=>{
  let zoomed=0,clicked=0;
  let ariaHidden=null;
  const marker={
    dataset:{nodeType:'device'},
    getAttribute:name=>name==='aria-hidden'?ariaHidden:null,
    brainZoom:()=>zoomed++,
    click:()=>clicked++,
  };
  const scene={scope:{},regions:{contains:item=>item===marker}};
  const zoom=BrainScene.prototype.semanticZoom.bind(scene);
  assert.equal(zoom(true,marker),true);
  assert.deepEqual([zoomed,clicked],[1,0]);
  delete marker.brainZoom;
  assert.equal(zoom(true,marker),false,'ordinary device detail is not an implicit zoom target');
  assert.equal(clicked,0);
  marker.dataset.nodeType='rule';
  assert.equal(zoom(true,marker),true);
  assert.deepEqual([zoomed,clicked],[1,1]);
  ariaHidden='true';
  assert.equal(zoom(true,marker),false,'aria-hidden marker cannot drill');
  ariaHidden=null;
  marker.hidden=true;
  assert.equal(zoom(true,marker),false);
  assert.equal(zoom(true,{dataset:{nodeType:'rule'},getAttribute:()=>null}),false,
    'an unrelated DOM element is not a zoom target');
  assert.deepEqual([zoomed,clicked],[1,1]);
});

test('outward semantic zoom uses the existing parent route only at its threshold',()=>{
  let up=0;
  const scene={scope:{goUp:()=>up++},camera:{distance:BRAIN_SCOPE_HOME.distance-.2}};
  const zoom=BrainScene.prototype.semanticZoom.bind(scene);
  assert.equal(zoom(false),false);
  scene.camera.distance=BRAIN_SCOPE_HOME.distance;
  assert.equal(zoom(false),true);
  assert.equal(up,1);
});
