'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 for(const file of ['../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/pilotsuite/web/app-panel/brain-v7.js']){
  const source=fs.readFileSync(path.resolve(__dirname,file),'utf8').replace(/^import .*?;\n/,'');
  const {brainPassiveTimerSnapshot:parse,brainPassiveTimerIdentities:identities}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
  const anchor='binary_sensor.office',items=[{entity:'timer.fixture',name:'Timer',state:'idle'}],value={schema:'pilotsuite/passive-original-timers/1',anchor,items,truncated:false};
  const get=(patch={},concrete=new Set())=>parse({...value,...patch},anchor,concrete);
  assert.deepEqual(get(),{anchor,items,truncated:false});
  assert.equal(get({anchor:'binary_sensor.foreign'}),null);assert.equal(get({schema:'unknown'}),null);
  assert.equal(get({items:[items[0],items[0]]}),null);assert.equal(get({},new Set(['timer.fixture'])),null);
  assert.equal(get({items:[{...items[0],state:'unknown'}]}),null);
  assert.equal(get({items:[{...items[0],registry_id:'secret'}]}),null);
  assert.equal(get({items:[{...items[0],name:'bad\u0000name'}]}),null);
  assert.equal(get({items:[{...items[0],entity:'input_boolean.foreign'}]}),null);
  assert.equal(get({truncated:true}),null);
  const bounded=Array.from({length:32},(_,i)=>({entity:'timer.fixture_'+i,name:'Timer '+i,state:'paused'}));
  assert.equal(get({items:bounded,truncated:true}).items.length,32);
  assert.equal(get({items:[...bounded,{entity:'timer.more',name:'more',state:'idle'}],truncated:true}),null);
  const identity={anchor,entity:'timer.fixture',registry_id:'a'.repeat(32),owner_registry_id:'b'.repeat(32),area_id:'office',label_id:'office'};
  const sidecar={schema:'pilotsuite/passive-timer-identities/1',anchor,items:[identity],truncated:false};
  assert.deepEqual(identities(sidecar,get()).get(identity.entity),identity);
  for(const patch of [{schema:'bad'},{anchor:'binary_sensor.foreign'},{truncated:true},{items:[]},
    {items:[{...identity,registry_id:identity.owner_registry_id}]},{items:[{...identity,extra:'unknown'}]},
    {items:[{...identity,entity:'timer.foreign'}]},{items:[{...identity,area_id:'bad area'}]}])assert.equal(identities({...sidecar,...patch},get()),null);
  const twoItems=[...items,{entity:'timer.other',name:'Other',state:'active'}],twoSnapshot=get({items:twoItems});
  const otherIdentity={...identity,entity:'timer.other',registry_id:'c'.repeat(32)};
  assert.equal(identities({...sidecar,items:[identity,otherIdentity]},twoSnapshot).size,2);
  for(const invalid of [{...otherIdentity,registry_id:identity.registry_id},{...otherIdentity,owner_registry_id:'d'.repeat(32)},
    {...otherIdentity,area_id:'elsewhere'},{...otherIdentity,label_id:'foreign'}])assert.equal(identities({...sidecar,items:[identity,invalid]},twoSnapshot),null);
  console.log(file+': exact passive snapshot and optional closed identity roster, foreign/malformed/duplicate/replacement/mixed-owner denied, bounded32');
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
