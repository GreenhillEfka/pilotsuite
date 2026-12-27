const assert=require('node:assert/strict'),{webkit,selectors}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const miniControlJump=process.argv.includes('--mini-control-jump');
const miniFullPose=process.argv.includes('--mini-full-pose');
if(miniFullPose){assert.deepEqual(process.argv.slice(2),['--mini-full-pose']);assert(['320','1280'].includes(process.env.PROBE_WIDTH),'one explicit direct App width');}
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-device-modal-host-'));
function start(exe,script,args,prefix){const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});return{child,ready:new Promise((ok,fail)=>{const timeout=setTimeout(()=>fail(Error('fixture startup timeout')),150000);child.once('exit',()=>{clearTimeout(timeout);fail(Error('fixture exited'));});readline.createInterface({input:child.stdout}).on('line',l=>{if(l.startsWith(prefix)){clearTimeout(timeout);ok(JSON.parse(l.slice(prefix==='PILOTSUITE_PROTOCOL:'?prefix.length:0)));}});})};}
function startPoseCore(exe,script,args,prefix){
 const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const queue=[],lines=readline.createInterface({input:child.stdout});let waiter=null,exited=false;
 lines.on('line',line=>{if(!line.startsWith(prefix))return;const row=JSON.parse(line.slice(prefix.length));
  if(waiter&&waiter.predicate(row)){const w=waiter;waiter=null;clearTimeout(w.timer);w.ok(row);}else if(queue.length<32)queue.push(row);else throw Error('App pose fixture receipt overflow');});
 child.once('exit',()=>{exited=true;if(waiter){const w=waiter;waiter=null;clearTimeout(w.timer);w.fail(Error('fixture exited'));}lines.close();});
 const receive=(predicate,timeout=10000)=>new Promise((ok,fail)=>{
  const at=queue.findIndex(predicate);if(at>=0){ok(queue.splice(at,1)[0]);return;}
  if(exited){fail(Error('fixture exited'));return;}assert.equal(waiter,null);
  const timer=setTimeout(()=>{waiter=null;fail(Error('existing fixture receipt timeout'));},timeout);waiter={predicate,ok,fail,timer};
 });
 return {child,ready:receive(r=>typeof r.port==='number',150000),receive};
}
// Opt-in: observe only the already existing actual socket in this App
// document. Do not patch its constructor, login, request or response data.
function installAppPoseWire(body,{origin,actor}){
 const doc=body.ownerDocument,w=doc.defaultView,P=w.WebSocket.prototype,original=P.send,
  frame=w.frameElement,url=origin.replace(/^http:/,'ws:')+'/api/websocket';
 if(w.fixtureAppPoseWire||!frame?.isConnected||frame.contentWindow!==w||!actor)throw Error('wrong owning App wire observer');
 const R=['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated'];
 const rows=[],pending=new Map(),seen=new Set(),registryIDs=new Set();
 let socket=null,fault=false,authed=false,authSent=false,serial=0;
 const decoded=raw=>{try{const x=JSON.parse(raw),list=Array.isArray(x)?x:[x];
  if(!list.length||list.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('shape');return list;
 }catch{fault=true;return [];}};
 const incoming=e=>{if(typeof e.data!=='string'){fault=true;return;}for(const r of decoded(e.data)){
  if(r.type!=='result')continue;
  const q=pending.get(r.id);if(!q){if(seen.has(r.id))fault=true;continue;}
  pending.delete(r.id);const v=r.result;
  q.reply={order:++serial,success:r.success===true};
  if(q.type==='auth/current_user'){q.reply.actorMatch=q.reply.success&&v?.id===actor&&v?.is_admin===true;if(!q.reply.actorMatch)fault=true;else authed=true;}
  else if(q.type==='pilotsuite_single_action/workspace'&&v&&typeof v==='object'){
   q.reply.visual=Object.hasOwn(v,'visual_id')?v.visual_id:null;q.reply.instance=Object.hasOwn(v,'visual_instance_id')?v.visual_instance_id:null;
   q.reply.zones=Array.isArray(v.zones)?v.zones.map(x=>[x?.anchor,x?.visual_id]):null;q.reply.zone=typeof v.zone==='string'?v.zone:null;
  }else if(q.type==='pilotsuite_single_action/brain_topology'){
   q.reply.rules=Array.isArray(v?.rules);q.reply.hasTimer=q.reply.rules&&v.rules.slice(0,64).some(rule=>Array.isArray(rule?.timer_targets)&&rule.timer_targets.slice(0,64).some(id=>typeof id==='string'&&/^timer\.[a-z0-9_]{1,128}$/.test(id)));
  }
 }};
 const closed=()=>{fault=true;};
 function wrapped(...args){
  const result=Reflect.apply(original,this,args);
  try{
   if(this.url!==url||socket&&socket!==this){fault=true;return result;}
   if(!socket){socket=this;socket.addEventListener('message',incoming);socket.addEventListener('close',closed);}
   if(typeof args[0]!=='string'){fault=true;return result;}
   if(args[0].startsWith('{"type":"auth","access_token":')){
    // The existing direct App sends exactly one canonical auth object.
    // Inspect its framing only; never parse, retain or emit its token.
    if(authSent||seen.size||!/^\{"type":"auth","access_token":"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"\}$/.test(args[0]))fault=true;
    authSent=true;return result;
   }
   for(const r of decoded(args[0])){
    // Every non-auth, non-ping direct App send belongs to the same
    // bounded ledger. Unknown sends retain only a fixed category, never
    // their raw type, fields, anchor, body or result.
    if(seen.size>=2048||!Number.isSafeInteger(r.id)||r.id<=0||seen.has(r.id)||typeof r.type!=='string'){fault=true;continue;}
    seen.add(r.id);
    const keys=Object.keys(r).filter(k=>k!=='id').sort().join(',');
    if(r.type==='ping'&&keys==='type')continue;
    const watch=r.type==='subscribe_events'&&R.includes(r.event_type),off=r.type==='unsubscribe_events'&&registryIDs.has(r.subscription);
    const known=r.type.startsWith('pilotsuite_single_action/')||r.type==='history/history_during_period'||r.type==='auth/current_user'||
     r.type==='call_service'||/^config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)$/.test(r.type)||watch||off;
    const bootstrap=(keys==='type'&&['get_config','get_states'].includes(r.type))||
     (r.type==='subscribe_events'&&keys==='event_type,type'&&r.event_type==='state_changed');
    if(watch)registryIDs.add(r.id);
    const q=known?{id:r.id,type:r.type,socket:1,anchor:r.anchor??null,keys,order:++serial,
     deep:r.include_device_scope===true&&r.include_rule_parameters===true,history:r.include_history_sources===true,...(watch?{event:r.event_type}:off?{subscription:r.subscription}:{})}:
     {id:r.id,type:bootstrap?'bootstrap':'unclassified',socket:1,order:++serial,...(bootstrap?{category:r.type==='subscribe_events'?'state_changed':r.type}:{})};
    rows.push(q);pending.set(q.id,q);
   }
  }catch{fault=true;}
  return result;
 }
 P.send=wrapped;
 const current=()=>!fault&&authed&&P.send===wrapped&&doc===w.document&&frame===w.frameElement&&frame.isConnected&&frame.contentWindow===w&&socket?.readyState===1;
 const stop=()=>{if(P.send!==wrapped)throw Error('owning wire observer replaced');P.send=original;socket?.removeEventListener('message',incoming);socket?.removeEventListener('close',closed);delete w.fixtureAppPoseWire;};
 w.fixtureAppPoseWire=Object.freeze({current,read:()=>({current:current(),pending:pending.size,rows:JSON.parse(JSON.stringify(rows))}),stop});
}
async function appPoseWireSample(body,{settled=false}={}){
 const until=Date.now()+10000;
 for(;;){
  const sample=await body.evaluate(el=>el.ownerDocument.defaultView.fixtureAppPoseWire?.read());
  assert(sample?.current===true,'actual own App actor/socket wire observer unavailable');
  if(!settled||sample.pending===0)return sample.rows;
  if(Date.now()>=until)throw Error('existing App wire replies incomplete');
  await new Promise(ok=>setTimeout(ok,20));
 }
}
function verifyAppPoseRegistry(rows,before){
 const R=['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated'];
 const subscriptions=rows.filter(q=>q.type==='subscribe_events'&&q.order<before);
 const offs=rows.filter(q=>q.type==='unsubscribe_events'&&q.order<before);
 assert(subscriptions.every(q=>q.socket===1&&R.includes(q.event))&&new Set(subscriptions.map(q=>q.id)).size===subscriptions.length);
 for(const off of offs)assert(off.socket===1&&off.keys==='subscription,type'&&subscriptions.filter(q=>q.id===off.subscription).length===1);
 const live=[];
 for(const event of R){
  const list=subscriptions.filter(q=>q.event===event).sort((a,b)=>a.order-b.order);assert(list.length>0);
  for(let i=0;i<list.length;i++){
   const q=list[i];assert(q.keys==='event_type,type'&&q.reply?.success===true&&q.reply.order>q.order&&q.reply.order<before);
   const retire=offs.filter(x=>x.subscription===q.id);
   if(i+1<list.length){
    assert(retire.length===1&&retire[0].order>q.reply.order&&retire[0].reply?.success===true&&retire[0].reply.order>retire[0].order&&retire[0].reply.order<list[i+1].order,'exact old App registry OFF before fresh ON');
   }else{assert.equal(retire.length,0,'four currently active registry ACKs before selected read');live.push(q.id);}
  }
 }
 return live;
}
function verifyDirectAppPoseScope(all,from,to,{anchor,visual,instance,roster,zoneName,destination}){
 const rows=all.slice(from,to),W='pilotsuite_single_action/workspace',T='pilotsuite_single_action/brain_topology',R='pilotsuite_single_action/brain_runs';
 assert(!rows.some(q=>q.type==='bootstrap'||q.type==='unclassified'),'unexpected direct App request after bootstrap');
 const scope=rows.filter(q=>destination?(q.type===W&&!q.history||q.type===T):q.anchor===anchor&&
  (q.type===W&&['anchor,type','anchor,include_device_scope,include_rule_parameters,type'].includes(q.keys)||q.type===T&&q.keys==='anchor,type'));
 assert.equal(scope.length,3);assert.equal(new Set(scope.map(q=>q.id)).size,3);
 const one=(type,keys,owner)=>{const a=scope.filter(q=>q.type===type&&q.keys===keys&&q.anchor===owner);assert.equal(a.length,1);const q=a[0];assert(q.socket===1&&q.reply?.success===true&&q.reply.order>q.order);return q;};
 const base=destination?one(W,'type',null):one(W,'anchor,type',anchor),
  deep=one(W,'anchor,include_device_scope,include_rule_parameters,type',anchor),graph=one(T,'anchor,type',anchor);
 assert(deep.deep&&graph.reply.rules===true&&base.reply.order<Math.min(deep.order,graph.order));
 const identity=q=>q.reply.zone===zoneName&&q.reply.visual===visual&&q.reply.instance===instance;
 assert(identity(deep));
 const live=verifyAppPoseRegistry(all,Math.min(deep.order,graph.order));
 const end=all.slice(0,to).reduce((n,q)=>Math.max(n,q.order,q.reply?.order??0),0)+1;
 assert.deepEqual(verifyAppPoseRegistry(all,end),live,'same four current registry receipts through actual selected emission');
 assert(all.some(q=>q.type==='auth/current_user'&&q.keys==='type'&&q.reply?.actorMatch===true&&q.reply.order<base.order));
 if(!destination){assert(identity(base));return;}
 assert.equal(base.reply.instance,instance);assert.deepEqual(base.reply.zones?.slice().sort(),roster.slice().sort());
 const activity=rows.filter(q=>q.type===R);assert(activity.length<=1);
 if(activity.length){const q=activity[0];assert(graph.reply.hasTimer===true&&q.anchor===anchor&&q.keys==='anchor,type'&&q.order>graph.reply.order&&q.reply?.success===true);}
 const actor=rows.filter(q=>q.type==='auth/current_user');assert(actor.length<=1&&actor.every(q=>q.keys==='type'&&q.reply?.actorMatch===true));
 const on=rows.filter(q=>q.type==='subscribe_events'),off=rows.filter(q=>q.type==='unsubscribe_events');
 assert([0,4].includes(on.length)&&off.length===on.length);
 if(on.length){assert.equal(new Set(on.map(q=>q.event)).size,4);assert.equal(new Set(off.map(q=>q.subscription)).size,4);}
 assert(rows.every(q=>q.socket===1&&q.reply?.success===true)&&new Set(rows.map(q=>q.id)).size===rows.length);
 assert.equal(rows.length,scope.length+activity.length+actor.length+on.length+off.length,'unexpected new App business/read/action');
}
function observeAppSceneModule(page,url){
 const rows=new Map();
 page.on('request',req=>{if(req.url()===url)rows.set(req,{req});});
 page.on('response',resp=>{const r=rows.get(resp.request());if(r){if(r.response)r.bad=true;r.response=resp;}});
 page.on('requestfinished',req=>{const r=rows.get(req);if(r){if(r.terminal)r.bad=true;r.terminal='finished';}});
 page.on('requestfailed',req=>{const r=rows.get(req);if(r){if(r.terminal)r.bad=true;r.terminal='failed';}});
 return {count:()=>rows.size,verify:async(frame,expected)=>{
  assert.equal(rows.size,1);const r=[...rows.values()][0],req=r.req,resp=r.response;
  assert(!r.bad&&r.terminal==='finished'&&resp?.request()===req&&resp.url()===url&&resp.status()===200);
  assert(req.frame()===frame&&req.method()==='GET'&&req.postData()===null&&req.redirectedFrom()===null&&req.redirectedTo()===null);
  assert.equal(require('node:crypto').createHash('sha256').update(await resp.body()).digest('hex'),expected);
  return url;
 }};
}
async function installAppScenePoseProbe(panel,{moduleURL,anchor,actor,ingress}){
 const doc=panel.ownerDocument,win=doc.defaultView,root=win.parent.document.querySelector('home-assistant'),conn=panel.ha?.connection,
  hostConn=root?.hass?.connection,hostSocket=hostConn?.socket,parent=panel.parentNode,seq=panel.seq,source=win.frameElement,
  appHost=source?.getRootNode()?.host,wire=win.fixtureAppPoseWire,outerURL=win.parent.location.href;
 const owner=()=>wire?.current()===true&&panel.isConnected&&panel.parentNode===parent&&parent?.isConnected===true&&panel.ownerDocument===doc&&
  !doc.hidden&&doc.visibilityState!=='hidden'&&!panel.offline&&win.parent!==win&&win.parent===win.top&&root===win.parent.document.querySelector('home-assistant')&&
  root?.isConnected&&root.hass.connection===hostConn&&hostConn?.connected===true&&hostConn.socket===hostSocket&&hostSocket?.readyState===1&&
  source===win.frameElement&&source?.isConnected&&source.contentWindow===win&&appHost?.localName==='ha-panel-app'&&appHost.shadowRoot?.querySelector('iframe')===source&&
  panel.ha?.connection===conn&&conn!==hostConn&&conn?.connected===true&&panel.dataset.pilotAppShell==='true'&&
  !!actor&&root.hass.user.id===actor&&root.hass.user.is_admin===true&&panel.ha.user.id===actor&&panel.ha.user.is_admin===true&&
  panel.ha.panelContract?.mode==='native'&&panel.ha.panelContract.legacy===false&&panel.ha.panelContract.borrowedOriginalOnly!==true&&
  win.parent.location.href===outerURL&&doc.location.pathname===ingress&&!doc.location.search;
 if(!owner()||panel.nativeView||panel.anchor!==anchor||panel.room||doc.location.hash!=='#ps-native-zones'||!Number.isSafeInteger(seq)||win.fixtureMiniPoseProbe)throw Error('wrong genuine own App Mini owner');
 const {BrainScene}=await import(moduleURL);
 if(!owner()||panel.seq!==seq||typeof BrainScene?.prototype?.draw!=='function')throw Error('retired owning App Mini owner/module');
 const P=BrainScene.prototype,original=P.draw,records=new WeakMap(),scopeIDs=new WeakMap();let next=0,nextScope=0,serial=0,fault=false;
 const visible=node=>{if(!node?.isConnected||node.ownerDocument!==doc||node.hidden)return false;
  const r=node.getBoundingClientRect(),s=win.getComputedStyle(node);
  return [r.left,r.top,r.right,r.bottom,r.width,r.height].every(Number.isFinite)&&r.width>0&&r.height>0&&
   s.display!=='none'&&s.visibility==='visible'&&Number(s.opacity)>0&&s.contentVisibility!=='hidden';
 };
 const basis=scene=>{
  const {view,stage,scope}=scene,host=view?.parentElement,layout=view?.dataset.brainLayout,level=view?.dataset.brainLevel;
  if(!owner()||!visible(host)||!visible(view)||!visible(stage)||stage.parentElement!==view||view.parentElement!==host||
   scene.lifetime?.signal.aborted!==false||!scope||scene.lastProjection?.scope!==scope||scene.lastSemanticDraw?.scope!==scope||
   scene.flight||scene.zoomTransfer)return null;
  const svg=stage.querySelector('.brain-drawing'),projection=scene.lastProjection;
  if(svg!==scene.svg||!visible(svg)||svg.getAttribute('viewBox')!==`0 0 ${projection.width} ${projection.height}`||!Array.isArray(projection.nodes)||!projection.nodes.some(n=>n.button&&scene.regions.contains(n.button)&&visible(n.button)))return null;
  if(layout==='mini'){
   if(doc.location.hash!=='#ps-native-zones'||panel.nativeView||panel.anchor!==anchor||panel.seq!==seq||panel.room||level!=='zone'||scope.spatialOverview!==false||
    host.parentElement?.parentNode!==panel.shadowRoot||!host.parentElement.matches('details[data-ps-mini-brain][open]'))return null;
  }else if(layout==='primary'){
   if(doc.location.hash!=='#ps-native-brain'||panel.nativeView!=='brain'||panel.seq!==seq+1||host.parentNode!==panel.shadowRoot||
    !['overview','zone'].includes(level)||scope.spatialOverview!==(level==='overview')||
    level==='zone'&&(panel.anchor!==anchor||panel.room||panel.brainNavigationReceipt?.anchor!==anchor))return null;
  }else return null;
  const c=scene.camera,pose=[c?.yaw,c?.pitch,c?.distance,c?.panX??0,c?.panY??0],revision=scene.manualCameraRevision??0;
  if(!pose.every(Number.isFinite)||Math.abs(pose[0])>360||Math.abs(pose[1])>75||pose[2]<3.2||pose[2]>8||
   Math.abs(pose[3])>.2||Math.abs(pose[4])>.2||!Number.isSafeInteger(revision)||revision<0)return null;
  return {layout,level,pose,revision};
 };
 function wrapped(...args){
  const result=Reflect.apply(original,this,args);
  try{
   const b=basis(this);if(b){
    let r=records.get(this.stage);if(!r){r={id:++next,scene:this,overview:null};records.set(this.stage,r);}
    if(r.scene!==this){fault=true;return result;}
    if(!scopeIDs.has(this.scope))scopeIDs.set(this.scope,++nextScope);
    const snap={...b,scene:r.id,scope:scopeIDs.get(this.scope),serial:++serial};r.latest=snap;
    if(b.layout==='primary'&&b.level==='overview'&&!r.overview)r.overview=snap;
   }
  }catch{fault=true;}
  return result;
 }
 P.draw=wrapped;
 const read=stage=>{
  const r=records.get(stage),b=r&&basis(r.scene),s=r?.latest;
  if(fault||!r||!b||!s||r.scene.stage!==stage||scopeIDs.get(r.scene.scope)!==s.scope||
   b.layout!==s.layout||b.level!==s.level||b.revision!==s.revision||b.pose.some((v,i)=>v!==s.pose[i]))return null;
  return {current:true,...s,overview:r.overview};
 };
 const stop=()=>{if(P.draw!==wrapped)throw Error('scene observer replaced');P.draw=original;delete win.fixtureMiniPoseProbe;};
 win.fixtureMiniPoseProbe=Object.freeze({read,owner,retired:stage=>{const r=records.get(stage);return !!r&&!stage.isConnected&&r.scene.lifetime.signal.aborted===true;},stop});
}
function verifyMiniPoseTransfer(initial,offered,arrived){
 for(const sample of [initial,offered,arrived])assert(sample.current===true&&[sample.scene,sample.scope,sample.serial].every(n=>Number.isSafeInteger(n)&&n>0)&&Number.isSafeInteger(sample.revision)&&sample.revision>=0);
 assert.equal(initial.layout,'mini');assert.equal(initial.level,'zone');
 assert.deepEqual(initial.pose,[0,0,5,0,0],'real selected Mini reset baseline');
 assert.equal(offered.layout,'mini');assert.equal(offered.level,'zone');
 assert.equal(offered.scene,initial.scene);assert.equal(offered.scope,initial.scope);assert(offered.revision>initial.revision&&offered.serial>initial.serial);
 assert.deepEqual(offered.pose,[30,15,5*(1/1.15),0,0],'actual two rotations, tilt, zoom; no synthetic pan');
 assert.equal(arrived.layout,'primary');assert.equal(arrived.level,'zone');
 assert.notEqual(arrived.scene,offered.scene);assert.notEqual(arrived.scope,offered.scope);
 const overview=arrived.overview;
 assert(overview&&overview.layout==='primary'&&overview.level==='overview'&&overview.scene===arrived.scene&&overview.scope!==arrived.scope&&overview.scope!==offered.scope&&overview.serial>offered.serial&&overview.serial<arrived.serial);
 assert.equal(arrived.revision,overview.revision,'new Full retained its own unchanged manual revision');
 assert.deepEqual(arrived.pose,offered.pose,'same exact normalized five coordinates');
}
async function actualAppPose(stage){
 return stage.evaluate(el=>new Promise((resolve,reject)=>{
  const w=el.ownerDocument.defaultView,end=w.performance.now()+12000;
  const poll=()=>{try{const p=w.fixtureMiniPoseProbe?.read(el);if(p)return resolve(p);
   if(w.performance.now()>end)return reject(Error('current actual App scene pose unavailable'));w.requestAnimationFrame(poll);
  }catch(e){reject(e);}};poll();
 }));
}
function AppPoseRoster(rows,native){
 assert(!rows.some(q=>q.type==='unclassified'),'unclassified direct App bootstrap request');
 const bootstrap=rows.filter(q=>q.type==='bootstrap');
 assert(bootstrap.every(q=>q.socket===1&&q.reply?.success===true&&['state_changed','get_config','get_states'].includes(q.category))&&
  new Set(bootstrap.map(q=>q.category)).size===bootstrap.length,'only existing pre-gesture App bootstrap reads');
 const roster=native.map(r=>[r.anchor,r.visual_id]);assert.equal(roster.length,13);
 assert.equal(new Set(roster.map(r=>r[0])).size,13);assert.equal(new Set(roster.map(r=>r[1])).size,13);
 const candidates=rows.filter(q=>q.type==='pilotsuite_single_action/workspace'&&q.anchor===null&&q.reply?.success===true&&Array.isArray(q.reply.zones));
 const q=candidates.at(-1);assert(q&&q.socket===1&&typeof q.reply.instance==='string'&&/^[a-f0-9]{64}$/.test(q.reply.instance));
 assert.deepEqual(q.reply.zones.slice().sort(),roster.slice().sort());
 assert(rows.some(x=>x.type==='auth/current_user'&&x.reply?.actorMatch===true&&x.reply.order<q.order));
 return {anchor:native[0].anchor,visual:native[0].visual_id,instance:q.reply.instance,roster,zoneName:'native presence 0'};
}
async function runDirectAppMiniPose({p,c,frame,ha,body,module,native,actor,ingress,sourceStart,scope,writes}){
 const panel=frame.locator('ps-zone-action').first(),mini=panel.locator('[data-ps-mini-brain]'),stage=mini.locator('.brain-figure');
 await panel.getByRole('heading',{name:'native presence 0',level:1,exact:true}).waitFor();
 await mini.getByRole('heading',{name:'Zonenkarte: native presence 0',exact:true}).waitFor();await stage.waitFor({state:'visible'});
 const sourceRows=await appPoseWireSample(body,{settled:true});
 verifyDirectAppPoseScope(sourceRows,sourceStart,sourceRows.length,scope);
 const iframe=await ha.locator('iframe[title="Fixture PilotSuite App"]').elementHandle(),oldStage=await stage.elementHandle();
 assert(iframe&&oldStage);
 const physicalFrame=await iframe.contentFrame();assert(physicalFrame&&physicalFrame.parentFrame()===p.mainFrame());
 const url=await module.verify(physicalFrame,require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/web/app-panel/brain-scene-v5.js'))).digest('hex'));
 let installed=false,passed=false;
 try{
  await panel.evaluate(installAppScenePoseProbe,{moduleURL:url,anchor:scope.anchor,actor,ingress});installed=true;
  assert.equal(module.count(),1);
  const camera=mini.getByRole('group',{name:'Kartenansicht bedienen',exact:true}),reset=camera.getByRole('button',{name:'Ansicht zurücksetzen',exact:true});
  await reset.scrollIntoViewIfNeeded();
  const pre=await appPoseWireSample(body,{settled:true});assert.equal(pre.length,sourceRows.length,'existing Mini pose setup did not read or act again');
  await reset.click();const initial=await actualAppPose(stage);
  await camera.getByRole('button',{name:'Rechts drehen',exact:true}).click();
  await camera.getByRole('button',{name:'Rechts drehen',exact:true}).click();
  await camera.getByRole('button',{name:'Nach oben neigen',exact:true}).click();
  await camera.getByRole('button',{name:'Heranzoomen',exact:true}).click();
  const moved=await actualAppPose(stage);assert.equal((await appPoseWireSample(body,{settled:true})).length,pre.length,'camera presentation has no new wire read/action');
  const expand=mini.getByRole('button',{name:'Im großen Brain öffnen',exact:true});
  await expand.scrollIntoViewIfNeeded();assert.equal(await expand.count(),1);
  assert(await expand.evaluate(el=>{const d=el.parentElement,r=el.getBoundingClientRect();return d?.matches('details[data-ps-mini-brain][open]')&&
   d.parentNode===d.getRootNode().host?.shadowRoot&&el.isConnected&&!el.hidden&&!el.disabled&&r.width>0&&r.height>0;}));
  const before=await appPoseWireSample(body,{settled:true});assert.equal(before.length,pre.length,'no read/action before the deliberate actual expand');
  const offered=await actualAppPose(stage);
  assert.deepEqual(offered.pose,moved.pose);assert.equal(offered.revision,moved.revision);assert.equal(offered.scene,moved.scene);
  const start=before.length,outerURL=p.url();
  await expand.click();
  const full=panel.locator('.brain-panel[data-brain-layout="primary"][data-brain-level="zone"]'),target=full.locator('.brain-figure');
  await full.getByRole('heading',{name:'Zonenkarte: native presence 0',exact:true}).waitFor();
  await actualAppPose(target);const after=await appPoseWireSample(body,{settled:true});const arrived=await actualAppPose(target);
  verifyMiniPoseTransfer(initial,offered,arrived);
  verifyDirectAppPoseScope(after,start,after.length,{...scope,destination:true});
  assert(await oldStage.evaluate(el=>el.ownerDocument.defaultView.fixtureMiniPoseProbe.retired(el)),'old Mini stage and scene retired');
  assert.equal(await mini.count(),0);assert.equal(await full.count(),1);assert.equal(await iframe.contentFrame(),physicalFrame);
  assert.equal(p.url(),outerURL);assert.equal(c.pages().length,1);assert.deepEqual(writes,[]);
  const finalRows=await appPoseWireSample(body,{settled:true});verifyDirectAppPoseScope(finalRows,start,finalRows.length,{...scope,destination:true});
  const final=await actualAppPose(target);verifyMiniPoseTransfer(initial,offered,final);
  assert.equal(final.scene,arrived.scene);assert.equal(final.scope,arrived.scope);assert.equal(final.revision,arrived.revision);assert(final.serial>=arrived.serial);
  const sealed=await appPoseWireSample(body,{settled:true});verifyDirectAppPoseScope(sealed,start,sealed.length,{...scope,destination:true});assert.equal(module.count(),1);
  passed=true;
 }finally{
  await oldStage.dispose();await iframe.dispose();
  if(installed){if(passed)await body.evaluate(el=>el.ownerDocument.defaultView.fixtureMiniPoseProbe.stop());
   else try{await body.evaluate(el=>el.ownerDocument.defaultView.fixtureMiniPoseProbe?.stop());}catch{}}
 }
}
(async()=>{await selectors.register('psentity',()=>{
 const queryAll=(root,selector)=>{
  const {anchor,entity}=JSON.parse(selector),found=[];
  const visit=node=>{for(const element of node.querySelectorAll('*')){
    if(element.matches('ps-zone-action[data-ps-device-kind="light"]')&&element.isConnected&&element.embedded?.anchor===anchor&&element.embedded?.entity===entity)found.push(element);
    if(element.shadowRoot)visit(element.shadowRoot);
  }};
  visit(root);if(root.shadowRoot)visit(root.shadowRoot);return found;
 };
 return {query:(root,selector)=>queryAll(root,selector)[0]??null,queryAll};
 });let b;const core=(miniFullPose?startPoseCore:start)(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host'],'PILOTSUITE_PROTOCOL:'),app=start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');try{const [data,ap]=await Promise.all([core.ready,app.ready]),origin='http://127.0.0.1:'+data.port,appURL=new URL(ap.workspace),ingress=appURL.pathname;
 if(miniFullPose){assert(['2026.12.2','2026.12.3'].includes(data.version));assert.equal(data.native.length,13);
  const ready=core.receive(r=>r.native_visual_cache_ready===true);core.child.stdin.write('{\"operation\":\"native_visual_cache_ready\"}\n');assert.deepEqual(await ready,{native_visual_cache_ready:true});}
 b=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 for(const width of [Number(process.env.PROBE_WIDTH||320)]){const c=await b.newContext({viewport:{width,height:900},locale:'en-US'}),p=await c.newPage();p.setDefaultTimeout(25000);let writes=[],mock=[],scoped=[],allWS=[];
 const poseModule=miniFullPose?observeAppSceneModule(p,origin+ingress+'assets/app-panel/brain-scene-v5.js'):null;
 await c.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{const server=socket.connectToServer();socket.onMessage(raw=>{const r=typeof raw==='string'?JSON.parse(raw):null;let result;if(r?.type&&r.type!=='ping')allWS.push({type:r.type,anchor:r.anchor??null});if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app'){result={session:'fixture-only-session'};}else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app'){result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};}else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session'){result={};}else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels'){result={panels:{}};}if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}if(r?.type?.startsWith('pilotsuite_single_action/'))scoped.push({type:r.type,anchor:r.anchor??null,deviceScope:r.include_device_scope===true});if(r?.type==='call_service'||r?.type?.match(/config\/label_registry\/(create|update|delete)/))writes.push(r.type);server.send(raw);});});
 await c.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();if(u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);delete headers['content-encoding'];delete headers['content-length'];return r.fulfill({status:f.status,headers,body:Buffer.from(await f.arrayBuffer())});}return r.continue();});
 await p.goto(origin+'/profile/general');await p.locator('input[name="username"]').fill(data.browser.username);await p.locator('input[name="password"]').fill(data.browser.password);await p.getByRole('button',{name:/^(log in|sign in)$/i}).click();await p.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
 const actor=await p.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);await p.goto(origin+'/fixture_pilot_app');
 const ha=p.locator('ha-panel-app');await ha.waitFor();const frame=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');await frame.locator('body.ps-workspace-ready').waitFor({timeout:60000});assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
 const poseBody=frame.locator('body');
 if(miniFullPose)await poseBody.evaluate(installAppPoseWire,{origin,actor});
 const close=frame.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();const connect=frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});const [login]=await Promise.all([p.waitForEvent('popup'),connect.click()]);await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});if(await field.isVisible()){await field.fill(data.browser.username);await login.locator('input[name="password"]').fill(data.browser.password);await login.locator('input[name="password"]').press('Enter');}
 const zone=frame.getByRole('button',{name:/^native presence 0/}).first();try{await zone.waitFor({timeout:30000});}catch(e){console.error('APP probe state',await frame.locator('.ps-native-connect').allTextContents(),await frame.locator('body').evaluate(el=>({hasPanel:!!el.querySelector('ps-zone-action'),path:el.ownerDocument.location.pathname,hash:el.ownerDocument.location.hash})),c.pages().map(x=>new URL(x.url()).pathname));throw e;}assert.equal(c.pages().length,1);const originalFrame=await zone.evaluate(el=>{el.ownerDocument.defaultView.hostProbe='same-app-document';return el.ownerDocument.location.pathname;});assert.equal(originalFrame,ingress);

 const beforePoseZone=miniFullPose?await appPoseWireSample(poseBody,{settled:true}):null;
 const poseScope=beforePoseZone?AppPoseRoster(beforePoseZone,data.native):null;
 let extraPosePopups=0;if(miniFullPose)p.on('popup',()=>extraPosePopups++);
 await zone.click();
 const {anchor,light}=data.native[0];
 if(miniFullPose){
  let passed=false;
  try{await runDirectAppMiniPose({p,c,frame,ha,body:poseBody,module:poseModule,native:data.native,actor,ingress,sourceStart:beforePoseZone.length,scope:poseScope,writes});
   assert.equal(extraPosePopups,0);assert.deepEqual(writes,[]);passed=true;
  }finally{if(passed)await poseBody.evaluate(el=>el.ownerDocument.defaultView.fixtureAppPoseWire.stop());else try{await poseBody.evaluate(el=>el.ownerDocument.defaultView.fixtureAppPoseWire?.stop());}catch{}}
  await c.close();
  console.log('PASS actual stock '+data.version+' direct owning App '+width+' Mini-to-Full same-zone normalized five-coordinate pose and unchanged destination manual revision; exact fresh actor/socket/registry scope; pan observed zero; no extra business/action');
  continue;
 }
 if(miniControlJump){
  // Use the ordinary genuine zone entry and actual native-backed quick
  // controls. Do not stub workspace, auth, zone_buttons or history.
  assert(['2026.12.2','2026.12.3'].includes(data.version));
  const panel=frame.locator('ps-zone-action').first(),mini=panel.locator('[data-ps-mini-brain]');
  const jump=mini.getByRole('button',{name:'Zur Zonensteuerung',exact:true});
  const quick=panel.getByRole('region',{name:'Schnellaktionen',exact:true});
  const heading=quick.getByRole('heading',{name:'Schnellaktionen',exact:true});
  await panel.getByRole('heading',{name:'native presence 0',level:1,exact:true}).waitFor();
  await mini.getByRole('heading',{name:'Zonenkarte: native presence 0',exact:true}).waitFor();
  await quick.getByRole('button',{name:'Zone ein',exact:true}).waitFor();
  await jump.waitFor();
  assert.equal(await mini.getByRole('button',{name:'Zone bedienen',exact:true}).count(),0);
  assert.deepEqual(await jump.evaluate((node,width)=>{const box=node.getBoundingClientRect();return {touch:box.height>=44,horizontal:box.left>=0&&box.right<=width+.5};},width),{touch:true,horizontal:true});
  assert.ok(allWS.some(row=>row.type==='pilotsuite_single_action/zone_buttons'&&row.anchor===anchor));
  const before=await panel.evaluate((node,{actor,anchor})=>{
   const w=node.ownerDocument.defaultView,host=w.parent.document.querySelector('home-assistant');
   if(node.anchor!==anchor||node.room||node.ha.user.id!==actor||node.ha.connection.connected!==true||
      host.hass.user.id!==actor||host.hass.connection.connected!==true||node.dataset.pilotAppShell!=='true')throw Error('wrong genuine App actor/zone/connection');
   w.miniControlReceipt={panel:node,doc:node.ownerDocument,conn:node.ha.connection,host,hostConn:host.hass.connection,src:w.frameElement,actor,anchor,seq:node.seq,appURL:w.location.href,hostURL:w.parent.location.href};
   return {appURL:w.location.href,hostURL:w.parent.location.href};
  },{actor,anchor});
  // Focus the existing control first, so viewport-triggered ordinary lazy
  // reads from getting to the source are not attributed to the shortcut.
  await jump.focus();
  const quiet=async()=>{let prior=allWS.length;for(let i=0;i<30;i++){await p.waitForTimeout(500);if(allWS.length===prior)return prior;prior=allWS.length;}throw Error('ordinary warmup not quiet');};
  const n=await quiet();
  await jump.press('Enter');
  assert(await heading.evaluate(node=>{const box=node.getBoundingClientRect(),w=node.ownerDocument.defaultView;return node.getRootNode().activeElement===node&&box.top>=0&&box.top<w.innerHeight&&node.isConnected;}),'real existing quick control heading receives keyboard focus and scroll');
  await p.waitForTimeout(500);
  assert.deepEqual(allWS.slice(n),[],'jump itself makes no outgoing WS request');
  assert.deepEqual(await panel.evaluate(node=>{const w=node.ownerDocument.defaultView,q=w.miniControlReceipt;
   return {samePanel:q.panel===node,sameDocument:q.doc===node.ownerDocument,sameSocket:q.conn===node.ha.connection&&node.ha.connection.connected===true,
    sameHost:q.host===w.parent.document.querySelector('home-assistant'),sameHostSocket:q.hostConn===q.host.hass.connection&&q.hostConn.connected===true,
    sameFrame:q.src===w.frameElement,sameActor:q.actor===node.ha.user.id&&q.actor===q.host.hass.user.id,
    sameScope:q.anchor===node.anchor&&!node.room&&q.seq===node.seq,appURL:w.location.href,hostURL:w.parent.location.href};
  }),{samePanel:true,sameDocument:true,sameSocket:true,sameHost:true,sameHostSocket:true,sameFrame:true,sameActor:true,sameScope:true,...before});
  assert.deepEqual(writes,[]);assert.equal(c.pages().length,1);assert.equal(p.url(),before.hostURL);
  console.log('PASS actual stock '+data.version+' App '+width+' Mini control jump to real Schnellaktionen, same document/actor/zone/sockets/URLs, keyboard focus/scroll, no additional WS/action/tab');
  await c.close();continue;
 }
 await frame.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
 await frame.getByRole('region',{name:'Zonenkarte: native presence 0',exact:true}).waitFor();
 const rootPanel=frame.locator('ps-zone-action').first(),stage=rootPanel.locator('.brain-figure');
 await stage.waitFor();
 const marker=stage.locator('button[data-brain-key="'+light+'"]');
 await marker.waitFor({state:'attached'});
 const priorHost=await rootPanel.evaluate((panel,{actor,light})=>{
   const w=panel.ownerDocument.defaultView,host=panel.appOwnedEntityHost(w,actor,light);
   if(!host)throw Error('genuine stock host unavailable');
   w.probe={panel,doc:panel.ownerDocument,conn:panel.ha.connection,hostRoot:host.root,hostConn:host.root.hass.connection,src:host.source,events:[],actor,url:host.parent.location.href};
   host.parent.addEventListener('hass-more-info',e=>{if(e.composedPath().includes(host.source))w.probe.events.push(e.detail.entityId);},true);
   return {url:w.probe.url,appPath:w.location.pathname};
 },{actor,light});
 const geometry=()=>stage.locator('.brain-region[data-brain-key]').evaluateAll(markers=>markers.map(m=>{const s=m.closest('.brain-figure').getBoundingClientRect(),r=m.getBoundingClientRect();return m.hidden?[m.dataset.brainKey,true]:[m.dataset.brainKey,Math.round(r.left+r.width/2-s.left-s.width/2),Math.round(r.top+r.height/2-s.top-s.height/2),false];}));
 const hit=()=>marker.evaluate(m=>{
   m.closest('.brain-figure').scrollIntoView({block:'center'});
   if(m.hidden||m.tabIndex<0)return null;
   const r=m.getBoundingClientRect(),x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2);
   const hits=[...new Set(m.getRootNode().elementsFromPoint(x,y).map(n=>n.closest?.('button[data-brain-key]')).filter(n=>n&&n.closest('.brain-figure')&&!n.hidden&&n.tabIndex>=0))];
   return hits.length===1&&hits[0]===m?{x,y}:null;
 });
 await rootPanel.getByRole('button',{name:'Ansicht zurücksetzen',exact:true}).click();
 let point=await hit();
 for(let i=0;!point&&i<24;i++){await rootPanel.getByRole('button',{name:'Links drehen',exact:true}).click();point=await hit();}
 assert(point,'exact fixture light marker not physically clickable');
 await p.waitForTimeout(500);
 const prior=await geometry(),n=scoped.length;
 // Locator click is an actual pointer action inside stock iframe, not a harness dispatch.
 await marker.click({position:{x:Math.floor((await marker.boundingBox()).width/2),y:Math.floor((await marker.boundingBox()).height/2)}});
 const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
 await dialog.waitFor({state:'attached'});
 const nativeClose=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true}).first();
 await nativeClose.waitFor({state:'visible'});
 assert.equal(await modal.evaluate(node=>node._entityId??node.entityId),light);
 await p.waitForTimeout(1000);
 const focused=await geometry(),target=focused.find(row=>row[0]===light);
 assert.notDeepEqual(focused,prior,'verified modal focuses actual geometry');
 assert.ok(target&&target[3]===false&&Math.abs(target[1])<=2&&Math.abs(target[2])<=2,JSON.stringify(target));
 const identity=()=>rootPanel.evaluate(panel=>{const w=panel.ownerDocument.defaultView,q=w.probe;return {panel:q.panel===panel,doc:q.doc===panel.ownerDocument,appConn:q.conn===panel.ha.connection,host:q.hostRoot===w.parent.document.querySelector('home-assistant'),hostConn:q.hostConn===q.hostRoot.hass.connection,src:q.src===w.frameElement,actor:q.actor===q.hostRoot.hass.user.id&&q.actor===panel.ha.user.id,connected:panel.ha.connection.connected===true,events:q.events};});
 const expected={panel:true,doc:true,appConn:true,host:true,hostConn:true,src:true,actor:true,connected:true,events:[light]};
 assert.deepEqual(await identity(),expected);
 assert.equal(await rootPanel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true}).count(),0);
 assert.equal(c.pages().length,1);assert.deepEqual(writes,[]);
 console.log('verified exact stock modal opened and focus center',target,'delta reads',JSON.stringify(scoped.slice(n)));
 await nativeClose.click();await dialog.waitFor({state:'detached'});
 await p.waitForURL(priorHost.url,{timeout:5000});
 await p.waitForTimeout(1200);
 assert.deepEqual(await geometry(),prior,'exact prior geometry restored after native close');
 assert.equal(await marker.evaluate(m=>m.getRootNode().activeElement===m),true);
 assert.deepEqual(await identity(),expected);
 assert.equal(c.pages().length,1);assert.deepEqual(writes,[]);
 const delta=scoped.slice(n);assert.equal(delta.length,1,JSON.stringify(delta));assert.equal(delta[0].type,'pilotsuite_single_action/workspace');assert.equal(delta[0].anchor,anchor);
 console.log('PASS actual stock .3 App Brain marker exact ID, verified focus and prior pose/keyboard return, same actor/socket/root/url/document, one scope read, no actions or second tab/login');
 await c.close();}
}finally{await b?.close();for(const f of [core,app]){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
