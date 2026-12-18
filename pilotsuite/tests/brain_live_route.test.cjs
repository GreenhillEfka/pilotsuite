'use strict';
const {readFileSync}=require('node:fs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=readFileSync(process.env.BRAIN_JS || __dirname+'/../pilotsuite/web/brain-galaxy.js','utf8');
const code=source.slice(source.indexOf('  function paintLiveRoute'),source.indexOf('  function reviewedPlayback'));
const paint=vm.runInNewContext(code+'\n;paintLiveRoute',{});
test('only an attested sensor-to-rule path opens live 3D and pulses never inherit it',()=>{
  const flags=new Map(),edges=[];
  const host={classList:{toggle:(key,flag)=>flags.set(key,flag)}};
  const scene={attestReplayPath:value=>edges.push(value)};
  paint(host,scene,{neuron:true,synapse:true,output:false});
  assert.equal(host.hidden,false);
  assert.equal(flags.get('has-trace'),true);
  assert.equal(flags.get('has-device'),false);
  paint(host,scene,{neuron:false,synapse:false,output:true});
  assert.equal(host.hidden,true);
  paint(host,scene,{neuron:true,synapse:false,output:false});
  assert.equal(host.hidden,true);
  paint(host,scene,null);
  assert.deepEqual(edges,[true,false,false,false]);
});

test('Styx link carries only the very same proved zone and recording',()=>{
  const start=source.indexOf('  function showLiveExplanation');
  const end=source.indexOf('  let liveScene',start);
  const show=vm.runInNewContext(source.slice(start,end)+';showLiveExplanation',{keyPattern:/^[a-f0-9]{64}$/});
  const attrs=new Map(),link={setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k)};
  const zone='a'.repeat(64),recording='b'.repeat(64),proof={neuron:true,synapse:true};
  show(link,zone,recording,proof);
  assert.equal(link.hidden,false);
  assert.equal(attrs.get('href'),`chat#native-record/${zone}/${recording}`);
  show(link,zone,recording,{neuron:true,synapse:false});
  assert.equal(link.hidden,true);
  assert.equal(attrs.has('href'),false);
  show(link,zone,'wrong',proof);
  assert.equal(link.hidden,true);
});

test('zone inventory maps elapsed time and events to quiet structural trigger categories',()=>{
  const start=source.indexOf('  function zoneRuleTriggers');
  const end=source.indexOf('  const states',start);
  const project=vm.runInNewContext(source.slice(start,end)+';zoneRuleTriggers',{});
  const zone='binary_sensor.zone',rule='automation.schedule';
  const doc={status:'current',zone,rule,execution_proven:false,steps:[{section:'trigger',kind:'time',value:'private schedule'},
    {section:'trigger',kind:'event'},{section:'trigger',kind:'private event'},{section:'condition',kind:'state'}]};
  assert.deepEqual(Array.from(project(doc,zone,rule)),['Uhrzeit','Ereignis','Nicht aufgelöster Auslöser']);
  assert.equal(project({...doc,execution_proven:true},zone,rule),null);
  assert.equal(project(doc,zone,'automation.other'),null);
});
