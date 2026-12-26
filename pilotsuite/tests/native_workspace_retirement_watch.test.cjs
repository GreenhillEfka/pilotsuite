'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{test}=require('node:test');
const src=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8');
const CMD='pilotsuite_single_action/native_workspace_retirement_watch',FLAG='pilotsuite_workspace_retirement_watch';
const flush=()=>new Promise(ok=>setImmediate(ok));
function fixture({gate=true,admin=true,subscribe=true}={}){
 const calls=[],nodes=[],events=[],timers=new Map();let nextTimer=0;
 const clockSet=(fn,ms)=>{const id=++nextTimer;timers.set(id,fn);return id;},clockClear=id=>timers.delete(id);
 const loc={pathname:'/pilotsuite-zone',search:''},realm={HTMLElement:class{},customElements:{get:()=>true},setTimeout:clockSet,clearTimeout:clockClear,console,URLSearchParams,location:loc,CustomEvent};
 const Type=vm.runInNewContext(src+'\n;PilotSuiteAction',realm);
 const conn=new EventTarget();conn.connected=true;conn.haVersion='2026.12.3';conn.socket={readyState:1};
 if(subscribe)conn.subscribeMessage=function(callback,request,options){
  let resolve,reject;const q={callback,request,options,unsubs:0};calls.push(q);
  q.ack=()=>resolve(()=>{q.unsubs++;return Promise.resolve();});q.reject=()=>reject(Error('denied'));
  return new Promise((ok,no)=>{resolve=ok;reject=no;});
 };
 const descriptor={component_name:'custom',url_path:'pilotsuite-zone',require_admin:true,config:{pilotsuite_control_protocol:3,_panel_custom:{name:'ps-zone-action',module_url:'/pilotsuite-single-action/zone-v27.js',embed_iframe:false,trust_external:false},...(gate?{[FLAG]:true}:{})}};
 const ha={config:{version:'2026.12.3'},connection:conn,user:{id:'a'.repeat(32),is_admin:admin},panels:{'pilotsuite-zone':descriptor},states:{'light.fixture':{entity_id:'light.fixture',state:'on'}}};
 const root={hass:ha,isConnected:true},host={localName:'ha-panel-custom',panel:descriptor,isConnected:true,parentNode:root},doc={querySelector:s=>s==='home-assistant'?root:null,defaultView:{location:loc},createElement:tag=>({tag,setAttribute(){}}),activeElement:null};
 const p=Object.create(Type.prototype);Object.assign(p,{ownerDocument:doc,shadowRoot:{replaceChildren(...args){nodes.splice(0,nodes.length,...args);},querySelector(){return null;},activeElement:null},dataset:{},seq:0,key:null,ha,isConnected:true,parentNode:host,panel:descriptor,
  consumeUtilityReturn(){return null;},stopDialog(){},nativeZoneHistoryWindow(){return null;},showWorkspace(){events.push('workspace');},openView(){events.push('resume');},syncNativeAppearance(){},resetNativeAppearance(){},closeNativeUtility(){},draw(){events.push('offline');},
  disposeWorkspaceRuntime(){events.push('dispose');this.stopNativeRetirementWatch?.();this.seq++;}});
 const origin=new EventTarget();origin.isConnected=true;origin.addEventListener('hass-more-info',e=>events.push(e.detail.entityId));
 return {Type,p,ha,root,host,descriptor,conn,calls,nodes,events,timers,loc,origin,expire(){for(const fn of [...timers.values()])fn();}};
}
const open=f=>f.p.openNativeEntity('light.fixture',f.origin);
const plain=x=>JSON.parse(JSON.stringify(x));

test('gate false exact existing Native view no additional subscription or Original friction',()=>{
 const f=fixture({gate:false});f.p.start();assert.deepEqual(f.events,['workspace']);assert.equal(f.calls.length,0);assert.equal(open(f),true);assert.deepEqual(f.events,['workspace','light.fixture']);
});
test('gate true waits for exact one ACK, then failed-marker revoke neutralizes old Native Original',async()=>{
 const f=fixture();f.p.start();f.p.start();assert.equal(f.calls.length,1);assert.deepEqual(f.events,[]);assert.equal(open(f),false);
 assert.deepEqual(plain(f.calls[0].request),{type:CMD});assert.equal(f.calls[0].options.resubscribe,false);assert.equal(f.calls[0].options.preCheck(),true);
 f.calls[0].ack();await flush();assert.deepEqual(f.events,['workspace']);assert.equal(open(f),true);assert.equal(f.events.at(-1),'light.fixture');
 // The stock descriptor remains functional with no retirement marker.
 assert.equal(f.ha.panels['pilotsuite-zone'].config.pilotsuite_workspace_retired,undefined);
 f.calls[0].callback({revoked:true});assert.equal(f.p.nativeWorkspaceRetired,true);assert.equal(f.p.ha,null);assert.equal(open(f),false);assert.equal(f.calls[0].unsubs,1);assert.equal(f.events.filter(x=>x==='light.fixture').length,1);assert.equal(f.events.filter(x=>x==='dispose').length,1);
 f.calls[0].callback({revoked:true});f.p.disconnectedCallback();assert.equal(f.events.filter(x=>x==='dispose').length,1);
});
test('revocation before locally delivered ACK wins; late ACK cannot revive the old view',async()=>{
 const f=fixture();f.p.start();assert.equal(f.calls.length,1);f.calls[0].callback({revoked:true});f.calls[0].ack();await flush();
 assert.equal(f.p.nativeWorkspaceRetired,true);assert.equal(f.calls[0].unsubs,1);assert(!f.events.includes('workspace'));assert.equal(open(f),false);
});
test('ordinary detach while ACK pending removes only the late old handle and no old notice acts',async()=>{
 const f=fixture();f.p.start();f.p.isConnected=false;f.p.disconnectedCallback();f.calls[0].ack();await flush();
 assert.equal(f.calls[0].unsubs,1);assert(!f.events.includes('workspace'));const before=f.events.slice();f.calls[0].callback({revoked:true});assert.deepEqual(f.events,before);
});
test('missing, denied, expired or malformed watch neutralizes without falsely claiming disabled',async()=>{
 for(const mode of ['missing','denied','expired','malformed']){
  const f=fixture({subscribe:mode!=='missing'});f.p.start();
  if(mode==='denied')f.calls[0].reject();if(mode==='expired')f.expire();if(mode==='malformed')f.calls[0].callback({revoked:false});
  await flush();assert.equal(f.p.nativeWorkspaceRetired,true,mode);assert(!f.events.includes('workspace'));assert.equal(open(f),false);
  assert.match(f.nodes[0].textContent,/nicht.*bestätigt/i);assert.doesNotMatch(f.nodes[0].textContent,/deaktiviert/i);
  if(mode==='expired'||mode==='malformed'){f.calls[0].ack();await flush();assert.equal(f.calls[0].unsubs,1,mode);}
 }
});
test('reader override does not become an ordinary unguarded Native view',async()=>{
 const f=fixture({admin:false});f.descriptor.require_admin=false;f.p.start();await flush();assert.equal(f.calls.length,0);assert.equal(f.p.nativeWorkspaceRetired,true);assert(!f.events.includes('workspace'));assert.equal(open(f),false);
});
test('old actor or semantic descriptor/route loss cannot reuse an old ACK',async()=>{
 for(const change of ['actor','descriptor','route']){
  const f=fixture();f.p.start();f.calls[0].ack();await flush();assert.equal(open(f),true);
  if(change==='actor')f.ha.user={id:'b'.repeat(32),is_admin:true};else if(change==='descriptor')delete f.descriptor.config[FLAG];else f.loc.pathname='/profile/dashboard';
  assert.equal(open(f),false,change);
  // Observed invalidity remains sticky across restored actor/descriptor/route.
  f.ha.user={id:'a'.repeat(32),is_admin:true};f.descriptor.config[FLAG]=true;f.loc.pathname='/pilotsuite-zone';
  f.p.start();assert.equal(open(f),false,change);await flush();assert.equal(f.calls.length,1,change);assert.equal(f.p.nativeWorkspaceRetired,true,change);assert.equal(f.calls[0].unsubs,1,change);
 }
});
test('same stock connection reconnect requires a new ACK before resume; old callback cannot retire newer lease',async()=>{
 const f=fixture();f.p.start();f.calls[0].ack();await flush();assert.deepEqual(f.events,['workspace']);
 f.conn.connected=false;f.conn.socket.readyState=3;f.conn.dispatchEvent(new Event('disconnected'));assert.equal(f.calls[0].unsubs,1);assert(f.events.includes('offline'));
 f.conn.connected=true;f.conn.socket={readyState:1};f.conn.dispatchEvent(new Event('ready'));assert.equal(f.calls.length,2);assert(!f.events.includes('resume'));
 f.calls[0].callback({revoked:true});assert(!f.p.nativeWorkspaceRetired);f.calls[1].ack();await flush();assert(f.events.includes('resume'));assert.equal(open(f),true);
});

test('delivered old descriptor and old host never fall back if current catalog is missing or foreign',async()=>{
 for(const mode of ['missing','foreign','reparent']){
  const f=fixture();
  if(mode==='missing')delete f.ha.panels['pilotsuite-zone'];
  if(mode==='foreign')f.ha.panels['pilotsuite-zone']={...f.descriptor,config:{_panel_custom:{name:'foreign'}}};
  if(mode==='reparent')f.p.parentNode=f.root;
  f.p.start();await flush();assert.equal(f.calls.length,0);assert.equal(f.p.nativeWorkspaceRetired,true,mode);
  assert(!f.events.includes('workspace'));assert.equal(open(f),false);
 }
});
test('App and embedded children do not subscribe; a Native child cannot use a withdrawn parent',async()=>{
 for(const app of [true,false]){
  const f=fixture();if(app)f.p.dataset.pilotAppShell='true';f.p.start();
  if(!app){f.calls[0].ack();await flush();}
  const inner=Object.create(f.Type.prototype),innerEvents=[];
  Object.assign(inner,{ownerDocument:f.p.ownerDocument,shadowRoot:{replaceChildren(){},querySelector(){return null;},activeElement:null},
    parentNode:{host:f.p},dataset:{},seq:0,key:null,ha:f.ha,isConnected:true,embedded:{entity:'light.fixture',anchor:'binary_sensor.fixture'},
    consumeUtilityReturn(){return null;},stopDialog(){},read(){innerEvents.push('read');},syncNativeAppearance(){},closeNativeUtility(){},disposeWorkspaceRuntime(){this.stopNativeRetirementWatch();}});
  inner.start();assert.deepEqual(innerEvents,['read']);assert.equal(f.calls.length,app?0:1);
  if(!app){assert.equal(inner.openNativeEntity('light.fixture',f.origin),true);f.calls[0].callback({revoked:true});
    assert.equal(inner.openNativeEntity('light.fixture',f.origin),false);assert.equal(f.calls.length,1);}
 }
});
test('outer direct entity route and in-flight command receipt obey exact revoke',async()=>{
 const f=fixture(),requests=[];
 f.loc.search='?device=light.fixture&zone=binary_sensor.fixture';f.p.read=()=>f.events.push('entity');
 let resolve;
 f.ha.callWS=message=>{requests.push(message);return new Promise(ok=>{resolve=ok;});};
 f.p.start();await assert.rejects(f.p.call('workspace',{}),/nicht bestätigt/);assert.equal(requests.length,0);
 f.calls[0].ack();await flush();assert.deepEqual(f.events,['entity']);assert.equal(f.calls.length,1);
 const pending=f.p.call('workspace',{});assert.equal(requests.length,1);f.calls[0].callback({revoked:true});
 resolve({valid:true});await assert.rejects(pending,/nicht bestätigt/);
 await assert.rejects(f.p.call('workspace',{}),/nicht bestätigt/);assert.equal(requests.length,1);
});
