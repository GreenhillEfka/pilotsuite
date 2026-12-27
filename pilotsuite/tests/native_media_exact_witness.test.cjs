'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const p=fs.existsSync(path.join(__dirname,'zone.js'))?path.join(__dirname,'zone.js'):path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js');
const s=fs.readFileSync(p,'utf8');
const helper=s.slice(s.indexOf('function psMediaMuteCurrent('),s.indexOf('// Generated package expectation.'));
const methods=s.slice(s.indexOf('  scopedMediaCapabilities(scope,entity){'),s.indexOf('  scopedCameraAdapter('));
const retirementMethod=s.slice(s.indexOf('  workspaceRetirementObserved(hass='),s.indexOf('  retireWorkspacePresentation('));
const callMethod=s.slice(s.indexOf('  async call(op,data,timeoutMs='),s.indexOf('  observeWorkspaceRegistryLabels('));
function fixture({app=false,exact=false,admin=true}={}){
 let time=1;const listeners=new Map(),add=(k,v)=>listeners.set(k,v),remove=k=>listeners.delete(k);
 const doc={hidden:false,visibilityState:'visible',addEventListener:add,removeEventListener:remove,defaultView:{addEventListener:add,removeEventListener:remove}};
 const conn={haVersion:'2026.12.2',connected:true,addEventListener:add,removeEventListener:remove},actor={id:'fixture',is_admin:admin};
 const anchor='binary_sensor.demo',id='media_player.demo',server='2026-12-25T02:44:11.349341+00:00',local=exact?server:'2026-12-25T02:44:11.349Z';
 const state={entity_id:id,state:'playing',last_updated:local,last_changed:local,context:{id:'ctx'},attributes:{supported_features:16385}};
 const registry={[anchor]:{entity_id:anchor,labels:['habitus_zone','demo']},[id]:{entity_id:id,labels:['demo']}};
 const ha={config:{version:'2026.12.2'},connection:conn,user:actor,entities:registry,states:{[id]:state},panels:{'pilotsuite-zone':{config:{pilotsuite_media_exact_witness:true}}}};
 const host={isConnected:true,hass:ha};doc.querySelector=()=>host;
 const vmc=vm.createContext({document:doc,performance:{now:()=>time},setTimeout:()=>1,clearTimeout(){},Date,JSON,Number,Array,Object,Map,Set,WeakMap});
 vm.runInContext(helper+'\nthis.read=psNativeMediaWitnessRead;this.required=psNativeMediaWitnessRequired;this.Methods=class {'+methods+callMethod+retirementMethod+'};',vmc);
 const calls=[],panel=Object.assign({dataset:app?{pilotAppShell:'true'}:{},ha,ownerDocument:doc,isConnected:true,parentNode:host,seq:1,
   call(op,data){calls.push([op,data]);return {submitted:true}},sonosGroupMembers(){return [id];}},Object.fromEntries(['scopedMediaCapabilities','remoteBindingMatches','scopedMediaCommand','workspaceRetirementObserved'].map(k=>[k,vmc.Methods.prototype[k]])));
 const row={entity:id,revision:server,native_ms:Date.parse(local),context:'ctx',facts:['playing',16385,null,null,null,null],token:'a'.repeat(64)};
 const scope={device_scope:{players:[id],media_capabilities:{[id]:{pause:true,play:true}},native_media_witnesses:{schema:'pilotsuite/native-media-witnesses/1',anchor,rows:{[id]:row}}}};
 const request={anchor,entity:id,revision:local,kind:'pause'},send=()=>panel.scopedMediaCommand(anchor,scope,()=>true,request);
 return {panel,ha,state,anchor,id,row,scope,calls,request,wireCall:vmc.Methods.prototype.call,read:()=>vmc.read(panel,anchor),send,doc,listeners,advance:n=>time+=n};
}
test('exact Native server ISO forwarded only with opaque witness; App original exact wire unchanged',()=>{
 for(const exact of [false,true]){
  const f=fixture({exact}),read=f.read();assert(read);read.bind(f.scope);assert(read.get(f.id));
  assert(f.send()?.submitted);assert.equal(f.calls.length,1);assert.equal(f.calls[0][1].revision,f.row.revision);assert.equal(f.calls[0][1].native_media_witness,f.row.token);
  assert.equal(f.send(),null);assert.equal(f.calls.length,1,'local receipt is consumed before dispatch');
 }
 const a=fixture({app:true,exact:true});assert.equal(a.read(),null);assert(a.send()?.submitted);assert.equal(a.calls[0][1].revision,a.request.revision);assert.equal(a.calls[0][1].native_media_witness,undefined);
});
test('held observed same-ms replacement/restore, registry, context, wrong raw ms and full ISO all fail closed',()=>{
 for(const mutate of [
  f=>{f.ha.states[f.id]={...f.state};f.proof.sync();f.ha.states[f.id]=f.state;},
  f=>{f.ha.entities[f.id]={...f.ha.entities[f.id]};},
  f=>{f.row.context='other';},f=>{f.row.native_ms++;},f=>{f.row.revision='2026-12-25T02:45:11.349341+00:00';},
  f=>{f.row.facts[1]=1;},f=>{f.ha.user.is_admin=false;}
 ]){
  const f=fixture();f.proof=f.read();mutate(f);f.proof.bind(f.scope);assert.equal(f.proof.get(f.id),null);
  assert.equal(f.send(),null);assert.deepEqual(f.calls,[]);
 }
});
test('bound scope replacement and expiry remove previous command before any wire call; proof mutation denied',()=>{
 for(const mutate of [
  f=>{f.ha.states[f.id]={...f.state};f.proof.sync();f.ha.states[f.id]=f.state;},
  f=>{f.row.token='b'.repeat(64);},f=>f.advance(60000),
  f=>{f.ha.panels['pilotsuite-zone'].config.pilotsuite_media_exact_witness=false;},
  f=>f.listeners.get('pagehide')(),f=>{f.panel.seq++;}
 ]){
  const f=fixture();f.proof=f.read();f.proof.bind(f.scope);assert(f.proof.get(f.id));mutate(f);
  assert.equal(f.send(),null);assert.deepEqual(f.calls,[]);
 }
});

test('initial nonadmin exact path preserved; an initially admin scope remains required after failed capture and demotion',async()=>{
 const reader=fixture({admin:false,exact:true});assert.equal(reader.read(),null);assert(reader.send()?.submitted);assert.equal(reader.calls[0][1].native_media_witness,undefined);
 const f=fixture({exact:true});f.ha.entities=null; // deliberately unavailable witness capture
 let deliver;f.ha.callWS=()=>new Promise(resolve=>deliver=resolve);
 const waiting=f.wireCall.call(f.panel,'workspace',{anchor:f.anchor,include_device_scope:true});
 f.ha.user.is_admin=false;deliver(f.scope);await waiting;
 assert.equal(f.send(),null);assert.deepEqual(f.calls,[],'old admin scope cannot fall back to raw exact after demotion');
});

test('STOP exact current active capability and existing one-use witness only',()=>{
 const prepare=(app=false)=>{
  const f=fixture({app,exact:app});f.state.attributes.supported_features=4096;f.row.facts[1]=4096;
  f.scope.device_scope.media_capabilities[f.id]={stop:true};f.request.kind='stop';
  if(!app){const proof=f.read();proof.bind(f.scope);assert(proof.get(f.id));}
  return f;
 };
 for(const app of [false,true]){
  const f=prepare(app);assert(f.send()?.submitted);assert.equal(f.calls[0][1].kind,'stop');
  if(!app){assert.equal(f.calls[0][1].native_media_witness,f.row.token);assert.equal(f.send(),null);}
  for(const change of [f=>f.state.attributes.supported_features=1,f=>f.state.state='off',
    f=>f.state.attributes.group_members=[f.id,'media_player.peer'],f=>f.state.attributes.assumed_state=true,
    f=>f.scope.device_scope.media_capabilities[f.id].universal_read_only=true]){
   const bad=prepare(app);change(bad);assert.equal(bad.send(),null);assert.deepEqual(bad.calls,[]);
  }
 }
});

test('mute exact current Boolean inverse, existing receipt only, no ambiguous state or group',()=>{
 const prepare=(app=false)=>{
  const f=fixture({app,exact:app});Object.assign(f.state.attributes,{supported_features:8,is_volume_muted:false,group_members:[f.id]});
  f.row.facts[1]=8;f.row.facts[5]=[f.id];f.scope.device_scope.media_capabilities[f.id]={mute:true,sonos_group_singleton:true};
  Object.assign(f.request,{kind:'mute',muted:true});if(!app){f.proof=f.read();f.proof.bind(f.scope);assert(f.proof.get(f.id));}return f;
 };
 for(const app of [false,true]){
  const f=prepare(app);assert(f.send()?.submitted);assert.equal(f.calls[0][1].muted,true);
  if(!app){assert.equal(f.calls[0][1].native_media_witness,f.row.token);assert.equal(f.send(),null);}
  for(const change of [f=>f.state.attributes.is_volume_muted=true,f=>f.state.attributes.is_volume_muted=0,
   f=>f.request.muted=1,f=>f.request.muted=false,f=>f.request.value=1,f=>f.state.state='standby',
   f=>f.state.attributes.supported_features=4,f=>f.state.attributes.group_members=[f.id,'media_player.peer'],
   f=>delete f.scope.device_scope.media_capabilities[f.id].sonos_group_singleton,
   f=>f.state.attributes.assumed_state=null]){
   const bad=prepare(app);change(bad);assert.equal(bad.send(),null);assert.deepEqual(bad.calls,[]);
  }
 }
 const observed=prepare();observed.state.attributes.is_volume_muted=true;observed.proof.sync();observed.state.attributes.is_volume_muted=false;
 assert.equal(observed.send(),null,'observed mute State loss irreversibly retires the exact receipt');
});
