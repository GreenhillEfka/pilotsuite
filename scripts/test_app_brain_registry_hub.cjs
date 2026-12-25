'use strict';
// Exact workspace.js shared registry transport (no browser, no network/API).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const body=src.slice(src.indexOf(' function createSharedRegistryWatch('),src.indexOf(' async function nativeSocket('));
assert(body.includes('return {join,stop:'));
const create=new Function(body+'\nreturn createSharedRegistryWatch;')();
const physicalBody=src.slice(src.indexOf('  function watchRegistryTypes('),src.indexOf('  function watchHistoricalPinScope('));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((ok,no)=>{resolve=ok;reject=no;});return {promise,resolve,reject};};
const completionDeadline=setTimeout(()=>{console.error('registry hub test never completed');process.exitCode=1;},10000);
(async()=>{
 let current=true,starts=0;const transports=[];
 const hub=create(invalidate=>{const ready=deferred(),row={invalidate,ready,stops:0};transports.push(row);starts++;return {ready:ready.promise,stop(){row.stops++;}};},()=>current);
 const a=[],b=[];const first=hub.join((...args)=>a.push(args)),second=hub.join((...args)=>b.push(args));
 assert.equal(starts,1);assert.equal(first.current(),false);const raw={entity_id:'sensor.a'};transports[0].invalidate('entity_registry_updated',raw);assert.deepEqual(a,[['entity_registry_updated',raw]]);assert.deepEqual(b,a);
 transports[0].ready.resolve(true);assert.equal(await first.ready,true);assert.equal(await second.ready,true);assert(first.current()&&second.current());
 first.stop();assert.equal(first.current(),false);assert(second.current());assert.equal(transports[0].stops,0);transports[0].invalidate('label_registry_updated',{label_id:'test'});assert.equal(a.length,1);assert.equal(b.length,2);
 second.stop();second.stop();assert.equal(second.current(),false);assert.equal(transports[0].stops,1);
 const third=hub.join(()=>{throw Error('consumer isolation');}),fourth=hub.join((...args)=>b.push(args));assert.equal(starts,2);first.stop();assert.equal(transports[1].stops,0);
 transports[0].invalidate('device_registry_updated',raw);assert.equal(b.length,2);transports[1].invalidate('area_registry_updated',raw);assert.equal(b.length,3);
 third.stop();fourth.stop();assert.equal(await third.ready,false);assert.equal(await fourth.ready,false);transports[1].ready.resolve(true);await tick();assert.equal(transports[1].stops,1);
 const fifth=hub.join(()=>{});transports[2].ready.resolve(false);assert.equal(await fifth.ready,false);assert.equal(transports[2].stops,1);
 const sixth=hub.join(()=>{});transports[3].ready.resolve(true);assert.equal(await sixth.ready,true);current=false;assert.equal(sixth.current(),false);transports[3].invalidate('entity_registry_updated',raw);assert.equal(transports[3].stops,1);assert.equal(await hub.join(()=>{}).ready,false);current=true;assert.equal(sixth.current(),false);
 const seventh=hub.join(()=>{});hub.stop();assert.equal(await seventh.ready,false);assert.equal(transports[4].stops,1);seventh.stop();assert.equal(transports[4].stops,1);
 // Actual existing physical helper: partial rejection, late ACK, exact unsubscribe.
 let seq=0;const hooks=new Map(),calls=[],acks=new Map(),unsub=[];
 const conn={connected:true},call=(message,hook)=>{if(message.type==='unsubscribe_events'){unsub.push(message.subscription);return Promise.resolve({});}
  const id=++seq,t=deferred();calls.push(message.event_type);hooks.set(id,hook);acks.set(id,t);return t.promise;};
 const physical=new Function('call','conn','registryHooks','registryAuthorityCurrent','let registryDrain=null;\n'+physicalBody+'\nreturn watchRegistryTypes;')(call,conn,hooks,()=>conn.connected);
 const types=['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated'];
 const shared=create(cb=>physical(types,cb),()=>conn.connected),one=shared.join(()=>{}),two=shared.join(()=>{});
 assert.deepEqual(calls,types);acks.get(1).resolve(1);await tick();hooks.delete(2);acks.get(2).reject(Object.assign(Error('permission denied'),{code:'unauthorized'}));assert.equal(await one.ready,false);assert.equal(await two.ready,false);
 acks.get(3).resolve(3);acks.get(4).resolve(4);await tick();assert.deepEqual(unsub,[1,3,4]);assert.equal(hooks.size,0);
 const fresh=shared.join(()=>{});await tick();assert.deepEqual(calls,[...types,...types]);for(let id=5;id<=8;id++)acks.get(id).resolve(id);assert.equal(await fresh.ready,true);one.stop();two.stop();assert.equal(unsub.length,3);fresh.stop();await tick();assert.deepEqual(unsub,[1,3,4,5,6,7,8]);assert.equal(hooks.size,0);
 // A current-view handoff can stop before subscribe ACKs arrive. No next
 // physical set until every old successful ID's unsubscribe ACK is confirmed.
 const handoffHarness=()=>{
  let serial=0;const hooks=new Map(),acks=new Map(),removals=new Map(),wire=[];
  const call=(message,hook)=>{
   if(message.type==='unsubscribe_events'){const t=deferred();wire.push(['unsubscribe',message.subscription]);removals.set(message.subscription,t);return t.promise;}
   const id=++serial,t=deferred();wire.push(['subscribe',id,message.event_type]);hooks.set(id,hook);acks.set(id,t);return t.promise;
  };
  let authority=true;const isCurrent=()=>conn.connected&&authority;
  const physical=new Function('call','conn','registryHooks','registryAuthorityCurrent','let registryDrain=null;\n'+physicalBody+'\nreturn watchRegistryTypes;')(call,conn,hooks,isCurrent);
  return {hub:create(cb=>physical(types,cb),isCurrent),hooks,acks,removals,wire,setAuthority:value=>authority=value};
 };
 const h=handoffHarness(),oldNotices=[],newNotices=[],old=h.hub.join((...args)=>oldNotices.push(args));
 const staleHook=h.hooks.get(1);old.stop();const cancelled=h.hub.join(()=>assert.fail('cancelled callback'));cancelled.stop();const replacement=h.hub.join((...args)=>newNotices.push(args));
 assert.deepEqual(h.wire,types.map((type,i)=>['subscribe',i+1,type]),'no overlapping new subscription while old ACKs pending');
 assert.equal(await old.ready,false);assert.equal(await cancelled.ready,false);staleHook.invalidate({entity_id:'old'});assert.deepEqual(oldNotices,[]);assert.deepEqual(newNotices,[]);
 for(let id=1;id<=4;id++)h.acks.get(id).resolve(id);await tick();assert.deepEqual(h.wire,[...types.map((type,i)=>['subscribe',i+1,type]),...types.map((_,i)=>['unsubscribe',i+1])]);assert.equal(h.hooks.size,0);
 for(let id=1;id<=3;id++)h.removals.get(id).resolve(null);await tick();assert.equal(h.wire.length,8,'held last unsubscribe ACK prevents next start');
 h.removals.get(4).resolve(null);await tick();assert.deepEqual(h.wire.slice(8),types.map((type,i)=>['subscribe',i+5,type]));assert.equal(h.hooks.size,4);
 for(let id=5;id<=8;id++)h.acks.get(id).resolve(id);assert.equal(await replacement.ready,true);staleHook.invalidate({entity_id:'old'});assert.deepEqual(newNotices,[]);
 replacement.stop();await tick();assert.deepEqual(h.wire.filter(([op])=>op==='unsubscribe').map(([,id])=>id),[1,2,3,4,5,6,7,8]);assert.equal(h.hooks.size,0);
 for(let id=5;id<=8;id++)h.removals.get(id).resolve(null);await tick();
 // Actor/facade authority may change while the predecessor drains; no new
 // subscribe even though the same physical socket is still connected.
 const role=handoffHarness(),roleOld=role.hub.join(()=>{});roleOld.stop();const roleQueued=role.hub.join(()=>{});role.setAuthority(false);
 for(let id=1;id<=4;id++)role.acks.get(id).resolve(id);await tick();for(const t of role.removals.values())t.resolve(null);
 assert.equal(await roleQueued.ready,false);assert.equal(role.wire.filter(([op])=>op==='subscribe').length,4);assert.equal(role.hooks.size,0);
 role.setAuthority(true);assert.equal(roleQueued.current(),false);const roleFresh=role.hub.join(()=>{});await tick();assert.equal(role.wire.filter(([op])=>op==='subscribe').length,8);
 for(let id=5;id<=8;id++)role.acks.get(id).resolve(id);assert.equal(await roleFresh.ready,true);roleFresh.stop();await tick();for(const [id,t] of role.removals)if(id>4)t.resolve(null);
 // Unknown cleanup and subscribe timeout permanently withhold registry-read
 // authority on this socket; no automatic retry or hidden duplicate set.
 for(const failure of ['unsubscribe','timeout']){
  const x=handoffHarness(),before=x.hub.join(()=>{});before.stop();const after=x.hub.join(()=>{});
  for(let id=1;id<=4;id++)if(failure==='timeout'&&id===2){x.hooks.delete(id);x.acks.get(id).reject(Object.assign(Error('timeout'),{code:'timeout'}));}else x.acks.get(id).resolve(id);
  await tick();for(const [id,t] of x.removals)if(failure==='unsubscribe'&&id===2)t.reject(Error('uncertain removal'));else t.resolve(null);
  assert.equal(await before.ready,false);assert.equal(await after.ready,false);assert.equal(await x.hub.join(()=>{}).ready,false);assert.equal(x.wire.filter(([op])=>op==='subscribe').length,4);assert.equal(x.hooks.size,0);
 }
 console.log('PASS exact shared App registry hub one physical set/refcount, typed consumer isolation, late ACK/partial failure/old stop, actor/socket withdrawal, no duplicate unsubscribe');
 // Exact selected-zone read-owner method, without a UI or any HA request.
 const zoneSrc=fs.readFileSync(path.join(__dirname,'../custom_components/pilotsuite_single_action/zone.js'),'utf8');
 const method=zoneSrc.slice(zoneSrc.indexOf('  zoneBrainReadScope(anchor,seq){'),zoneSrc.indexOf('  mountWorkspaceRuns(anchor,seq,shared=null'));
 const doc=Object.assign(new EventTarget(),{hidden:false});
 const ownerMethod=new Function('document','return ({'+method+'}).zoneBrainReadScope;')(doc);
 const watches=[],reads=[];const connection=Object.assign(new EventTarget(),{connected:true});
 const host={dataset:{pilotAppShell:'true'},isConnected:true,seq:4,anchor:'binary_sensor.office',room:null,offline:false,
  ha:{user:{id:'actor',is_admin:true},connection,panelContract:{legacy:false},watchNativeBrainScope:invalidate=>{
   const ready=deferred(),row={invalidate,ready,stops:0};watches.push(row);return {ready:ready.promise,stop(){row.stops++;}};
  }},brainOriginalAuthority(seq){const actor=this.ha.user.id,conn=this.ha.connection;return ()=>this.seq===seq&&this.ha.user.id===actor&&this.ha.connection===conn&&conn.connected;},
  call(type,params){const reply=deferred();reads.push({type,params,reply});return reply.promise;}};
 let owner=ownerMethod.call(host,host.anchor,host.seq),receipt=null,invalidations=0,topologyStarts=0;owner.onInvalidate(()=>invalidations++);
 assert.equal(watches.length,1);const media=owner.readDeviceScope('media'),camera=owner.readDeviceScope('camera'),mini=owner.readDeviceScope('mini',{onDenseReceipt:fn=>{receipt=fn;},onRegistryReady:()=>topologyStarts++});
 await tick();assert.equal(reads.length,0);assert.equal(topologyStarts,0);watches[0].ready.resolve(true);await tick();assert.equal(reads.length,1);assert.equal(topologyStarts,1);const payload={zone:'office'};reads[0].reply.resolve(payload);assert.deepEqual(await Promise.all([media,camera,mini]),[payload,payload,payload]);assert.equal(receipt(),true);
 const pendingMini=owner.readDeviceScope('mini',{retryRegistry:true});await tick();assert.equal(reads.length,2);watches[0].invalidate();assert.equal(watches[0].stops,1);assert.equal(receipt(),false);assert.equal(invalidations,1);reads[1].reply.resolve(payload);await assert.rejects(pendingMini,/scope changed/);assert.equal(reads.length,2);
 const retry=owner.readDeviceScope('mini',{retryRegistry:true,onDenseReceipt:fn=>{receipt=fn;}});assert.equal(watches.length,2);watches[1].ready.resolve(false);await tick();assert.equal(reads.length,3);reads[2].reply.resolve(payload);assert.equal(await retry,payload);assert.equal(receipt(),false);
 const ordinary=owner.readDeviceScope('media');await tick();assert.equal(reads.length,3);assert.equal(await ordinary,payload);assert.equal(watches.length,2,'no automatic retry by ordinary consumer');
 let newReceipt;const deliberate=owner.readDeviceScope('mini',{retryRegistry:true,onDenseReceipt:fn=>{newReceipt=fn;}});assert.equal(watches.length,3);await tick();assert.equal(reads.length,3,'no old pre-watch projection promoted');watches[2].ready.resolve(true);await tick();assert.equal(reads.length,4);reads[3].reply.resolve(payload);await deliberate;assert.equal(newReceipt(),true);assert.equal(receipt(),false);
 watches[0].invalidate();assert.equal(newReceipt(),true);host.ha.user={id:'different',is_admin:true};assert.equal(newReceipt(),false);owner.dispose();assert.equal(watches[2].stops,1);
 host.dataset={};host.ha.user={id:'actor',is_admin:true};owner=ownerMethod.call(host,host.anchor,host.seq);const nativeMedia=owner.readDeviceScope('media'),nativeMini=owner.readDeviceScope('mini',{onDenseReceipt:fn=>{receipt=fn;}});assert.equal(reads.length,5);assert.equal(watches.length,3);reads[4].reply.resolve(payload);await Promise.all([nativeMedia,nativeMini]);assert.equal(receipt(),true);owner.dispose();
 console.log('PASS exact shared Mini/media/camera initial read waits scope watch, one projection, revoke/late reply/stale actor denied, optional unavailable watch preserves ordinary read, explicit retry never promotes old projection, Native unchanged');
 // Bounded optional readiness fallback: no endless ordinary wait, and late ACK never blesses the old response.
 host.dataset={pilotAppShell:'true'};const timers=new Map();let timerId=0;
 const timedOwner=new Function('document','setTimeout','clearTimeout','return ({'+method+'}).zoneBrainReadScope;')(doc,(fn,ms)=>{assert.equal(ms,2500);timers.set(++timerId,fn);return timerId;},id=>timers.delete(id));
 owner=timedOwner.call(host,host.anchor,host.seq);const held=owner.readDeviceScope('media');await tick();assert.equal(reads.length,5);assert.equal(timers.size,1);
 [...timers.values()][0]();await tick();assert.equal(reads.length,6);assert.equal(watches[3].stops,1);reads[5].reply.resolve(payload);await held;watches[3].ready.resolve(true);await tick();
 const staleDenied=owner.readDeviceScope('mini',{onDenseReceipt:fn=>{receipt=fn;}});assert.equal(await staleDenied,payload);assert.equal(receipt(),false);assert.equal(reads.length,6);owner.dispose();
 // The actual facade gate forwards no raw registry event data to Brain and
 // rejects old actor, changed view, hidden/utility/nonlegacy mismatch.
 const facadeCode=src.slice(src.indexOf('    watchNativeBrainScope:invalidate=>'),src.indexOf('    watchHistoricalPin:'));
 const scopedHelper=src.slice(src.indexOf('   const watchNativeViewRegistry='),src.indexOf('   facade={connection:conn'));
 const fac=new Function(`const conn={connected:true},document={hidden:false},panelContract={mode:'native',legacy:false};let view='native-brain',appUtility=false,registryActor='actor',callbacks=[],stops=0;
 ${scopedHelper}
 const facade={user:{id:'actor',is_admin:true},${facadeCode}},nativeFacade=facade;
 function watchHabitusRegistry(cb){callbacks.push(cb);let live=true;return {ready:Promise.resolve(true),current:()=>live,stop(){live=false;stops++;}};}
 return {facade,conn,document,panelContract,callbacks,get stops(){return stops;},setView:v=>view=v,setUtility:v=>appUtility=v};`)();
 const received=[];const facadeWatch=fac.facade.watchNativeBrainScope((...args)=>received.push(args));assert.equal(await facadeWatch.ready,true);assert.equal(facadeWatch.current(),true);fac.callbacks[0]('entity_registry_updated',{private:'not passed'});assert.deepEqual(received,[[]]);
 fac.setView('native-zones');assert.equal(facadeWatch.current(),false);fac.callbacks[0]('device_registry_updated',{});assert.equal(fac.stops,1);assert.deepEqual(received,[[]]);const next=fac.facade.watchNativeBrainScope((...args)=>received.push(args));assert.equal(await next.ready,true);assert.equal(next.current(),true);fac.facade.user.id='other';fac.callbacks[1]('label_registry_updated',{});assert.equal(fac.stops,2);assert.equal(fac.facade.watchNativeBrainScope(()=>{}),null);
 fac.facade.user.id='actor';fac.panelContract.legacy=true;assert.equal(fac.facade.watchNativeBrainScope(()=>{}),null);fac.panelContract.legacy=false;fac.setUtility(true);assert.equal(fac.facade.watchNativeBrainScope(()=>{}),null);fac.setUtility(false);const utilityWatch=fac.facade.watchNativeBrainScope(()=>{});assert.equal(await utilityWatch.ready,true);assert(utilityWatch.current());
 fac.setUtility(true);assert.equal(utilityWatch.current(),false);fac.setUtility(false);assert.equal(utilityWatch.current(),false);
 const viewWatch=fac.facade.watchNativeBrainScope(()=>{});assert.equal(await viewWatch.ready,true);fac.setView('native-brain');assert.equal(viewWatch.current(),false);fac.setView('native-zones');assert.equal(viewWatch.current(),false);
 fac.document.hidden=true;assert.equal(fac.facade.watchNativeBrainScope(()=>{}),null);
 fac.document.hidden=false;fac.setView('native-rules');assert.equal(fac.facade.watchNativeBrainScope(()=>{}),null);const beforeRuleStops=fac.stops;assert.equal(beforeRuleStops,4);const rules=fac.facade.watchNativeRuleScope((...args)=>received.push(args));assert.equal(await rules.ready,true);assert(rules.current());const ruleCallback=fac.callbacks.at(-1);ruleCallback('area_registry_updated',{private:'not passed'});assert.deepEqual(received,[[],[]]);fac.setView('native-scenes');ruleCallback('entity_registry_updated',{});assert.equal(rules.current(),false);assert.equal(fac.stops,beforeRuleStops+1);assert.equal(fac.facade.watchNativeRuleScope(()=>{}),null);fac.setView('native-rules');fac.facade.user.is_admin=false;assert.equal(fac.facade.watchNativeRuleScope(()=>{}),null);fac.facade.user.is_admin=true;fac.panelContract.legacy=true;assert.equal(fac.facade.watchNativeRuleScope(()=>{}),null);fac.panelContract.legacy=false;fac.setUtility(true);assert.equal(fac.facade.watchNativeRuleScope(()=>{}),null);fac.setUtility(false);fac.document.hidden=true;assert.equal(fac.facade.watchNativeRuleScope(()=>{}),null);
 // Departure receives invalidate-only authority in exactly the existing
 // selected zone/rule/scene families; no registry exposure or cross-view reuse.
 fac.document.hidden=false;
 for(const route of ['native-zones','native-scenes','native-rules']){
   fac.setView(route);const payloads=[],ticket=fac.facade.watchDepartureScope((...args)=>payloads.push(args));
   assert.equal(await ticket.ready,true);assert(ticket.current());fac.callbacks.at(-1)('entity_registry_updated',{private:'not passed'});assert.deepEqual(payloads,[[]]);
   fac.setView('native-brain');assert.equal(ticket.current(),false);fac.setView(route);assert.equal(ticket.current(),false);
 }
 for(const route of ['native-brain','native-settings','native-editor','native-styx','config']){fac.setView(route);assert.equal(fac.facade.watchDepartureScope(()=>{}),null);}
 fac.setView('native-scenes');fac.facade.user.is_admin=false;assert.equal(fac.facade.watchDepartureScope(()=>{}),null);fac.facade.user.is_admin=true;
 fac.setUtility(true);assert.equal(fac.facade.watchDepartureScope(()=>{}),null);fac.setUtility(false);
 // Event before readiness must block both shared workspace and topology sibling.
 owner=ownerMethod.call(host,host.anchor,host.seq);const beforeRead=reads.length,beforeTopology=topologyStarts;
 const preAck=owner.readDeviceScope('mini',{onRegistryReady:()=>topologyStarts++});await tick();const lastWatch=watches.at(-1);lastWatch.invalidate();lastWatch.ready.resolve(true);await assert.rejects(preAck,/scope changed/);
 assert.equal(reads.length,beforeRead);assert.equal(topologyStarts,beforeTopology);owner.dispose();
 console.log('PASS exact App Brain/rules disjoint fixed-view facade invalidate-only actor/view/admin/mode gates, bounded readiness fallback with late ACK denied');


})().then(()=>clearTimeout(completionDeadline),error=>{clearTimeout(completionDeadline);console.error(error);process.exitCode=1;});
