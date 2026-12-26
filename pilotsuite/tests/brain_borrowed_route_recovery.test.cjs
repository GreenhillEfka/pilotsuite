'use strict';const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{test}=require('node:test');
for(const file of ['../../custom_components/pilotsuite_single_action/zone.js','../pilotsuite/web/app-panel/zone-v27.js']){
 const raw=fs.readFileSync(path.resolve(__dirname,file),'utf8'),start=raw.indexOf('  async showBorrowedBrain('),end=raw.indexOf('  async showNativeBrain(',start),helperStart=raw.indexOf('async function psAttachVolumeAtlasRoster('),helperEnd=raw.indexOf('class PilotSuiteAction',helperStart);assert([start,end,helperStart,helperEnd].every(x=>x>=0));
 const make=new Function('loadUi','CustomEvent','performance','Date','setTimeout','clearTimeout',raw.slice(helperStart,helperEnd)+'return ({'+raw.slice(start,end).replace("import('./brain-v7.js')",'loadUi()')+'}).showBorrowedBrain;');
 const anchor='binary_sensor.fixture',other='binary_sensor.other',id='registry:'+'a'.repeat(32),otherId='registry:'+'b'.repeat(32),instance='e'.repeat(64),record={meshRevision:'fixture',assignments:[[id,3],[otherId,4]]},zones=[{anchor,name:'Fixture',visual_id:id},{anchor:other,name:'Andere',visual_id:otherId}];
 const rawData={zones,visual_instance_id:instance},prior={record,visualIds:[id,otherId],palette:[[anchor,'#123456'],[other,'#654321']],presenceSlots:[[anchor,3],[other,4]],source:'browser',revision:null};
 function build(activity=null){
  const calls={wire:[],tickets:[],shows:[],anatomy:[],sensors:0,dispose:0,withdraw:0,draw:[],menu:0,commands:0,routeHints:[],activityReads:0,activityShown:[],activityCleared:0,activityLoading:0,stateSamples:[],runs:[],recent:[],traceClears:0},handles=[],timers=new Map();let config,held=null,clockNow=0,wall=Date.now(),nextTimer=0;
  const workspace=id=>({zone:'Fixture',visual_id:id===anchor?'registry:'+'a'.repeat(32):otherId,visual_instance_id:instance,members:[],sensors:{items:[],truncated:false},device_scope:{devices:[],players:[],cameras:[]}});
  const doc={hidden:false,createElement:()=>({isConnected:false,children:[],remove(){this.isConnected=false;},append(...nodes){for(const node of nodes){node.isConnected=true;this.children.push(node);}}})};
  const ui={mountNativeBrain(_host,_zones,opts){config=opts;return {showZone:(...args)=>calls.shows.push(args),showZoneAnatomy:(...args)=>calls.anatomy.push(args),updateSensors:states=>{calls.sensors++;calls.stateSamples.push(states);},beginActivePaths:()=>calls.activityLoading++,clearActivePaths:()=>calls.activityCleared++,showActivePaths:(...args)=>calls.activityShown.push(args),showRun:(...args)=>calls.runs.push(args),showRecentRuns:(...args)=>calls.recent.push(args),clearRun:()=>calls.traceClears++,dispose:()=>calls.dispose++};}};
  const ha={connection:{connected:true},user:{id:'fixture',is_admin:true},states:{},panelContract:{borrowedOriginalOnly:true},withdrawBorrowedReadScope:()=>calls.withdraw++,beginBorrowedReadScope(opts){
   calls.tickets.push(opts);assert.equal(host.brainResume.anchor,opts.anchor);let valid=true;const ticket={ready:Promise.resolve(true),current:()=>valid&&opts.isCurrent(),stop(){valid=false;},retire(){valid=false;opts.onRetire();}};handles.push(ticket);return ticket;
  }};
  if(activity){ha.readBorrowedBrainActivity=async args=>{calls.activityReads++;return activity.read(args);};ha.getBorrowedBrainActivity=args=>activity.get(args);ha.watchBorrowedBrainActivity=args=>{ha.activityTick=args.onChange;return {stop(){ha.activityTick=null;args.onRetire();}};};}
  const host={ha,seq:0,isConnected:true,anchor,room:'subroom',dataset:{pilotAppShell:'true'},nativeView:null,offline:false,ownerDocument:doc,shadowRoot:{append(node){node.isConnected=true;}},setNativeWorkspaceView(view){this.nativeView=view;calls.routeHints.push(this.brainResume);},draw(title,note){calls.draw.push([title,note]);return ()=>{};},setNativeZoneMenuRows(){calls.menu++;},nativeZoneJumpBasis:()=>({}),dispatchEvent(){},workspaceZoneMenuName:name=>name,async prepareNativeAnatomy(_data,current){assert(current());return prior;},async prepareBorrowedTransientAnatomy(){throw Error('unexpected transient');},
   call(type,payload){calls.wire.push([type,payload]);if(type==='workspace'&&!payload.anchor)return Promise.resolve(rawData);if(held&&payload.anchor===other){const value=type==='workspace'?workspace(other):{rules:[]};return new Promise(resolve=>held.push(()=>resolve(value)));}return Promise.resolve(type==='workspace'?workspace(payload.anchor):{rules:[]});},showWorkspace(){calls.commands++;}};
  const currentStart=raw.indexOf('  currentBrainActivePaths('),currentEnd=raw.indexOf('  brainTimerEventMarkers(',currentStart);assert(currentStart>=0&&currentEnd>currentStart);
  host.currentBrainActivePaths=new Function('return ({'+raw.slice(currentStart,currentEnd)+'}).currentBrainActivePaths;')();
  const navStart=raw.indexOf('  workspaceLocation(){'),navEnd=raw.indexOf('  consumeUtilityReturn()',navStart),openStart=raw.indexOf('  openView(id,location=null){'),openEnd=raw.indexOf('  mountNativeEditorHabitusDraft(',openStart);
  assert(navStart>=0&&navEnd>navStart&&openStart>=0&&openEnd>openStart);
  const navMethods=new Function('return class {'+raw.slice(navStart,navEnd)+raw.slice(openStart,openEnd)+'}')().prototype;for(const name of Object.getOwnPropertyNames(navMethods))if(name!=='constructor')host[name]=navMethods[name];
  host.nativeZoneHistoryWindow=()=>null;host.nativeZoneHistoryState=()=>null;host.nativeHistorySection=(view,section)=>view==='rules'&&['rules','scenes'].includes(section)?section:null;
  host.showNativeRules=(anchor,_helper,_rule,options)=>{calls.routeDestination={anchor,section:options.section};host.rulesAnchor=anchor;host.nativeView='rules';};
  host.showNativeStyx=()=>{calls.styxAnchor=host.anchor;host.nativeView='styx';};
  host.showBorrowedBrain=make(()=>Promise.resolve(ui),function(){},{now:()=>clockNow},{now:()=>wall+clockNow,parse:Date.parse},(fn,delay)=>{const id=++nextTimer;timers.set(id,{fn,due:clockNow+delay});return id;},id=>timers.delete(id));
  return {host,ha,calls,handles,config:()=>config,advance:ms=>{clockNow+=ms;},wall:()=>wall+clockNow,expire:()=>{for(const [id,t] of timers)if(t.due<=clockNow){timers.delete(id);t.fn();}},hold:()=>{held=[];},release:()=>{for(const resolve of held)resolve();held=null;}};
 }
 test(file+' actual recovered owning Brain route exactly one overview and one selected typed pair, no generic/second login',async()=>{
  const f=build();await f.host.showBorrowedBrain();const cfg=f.config();assert.equal(f.host.nativeView,'brain');assert.deepEqual(f.calls.wire,[['workspace',{}]]);assert.equal(f.calls.menu,1);assert.equal(f.calls.withdraw,1);assert.equal(cfg.observePaths,false);assert.equal(cfg.canEntityDetails('light.foreign'),false);
  const controller=new AbortController();const presentation=await cfg.prepareAnatomy({signal:controller.signal,isCurrent:()=>true});assert(presentation.overviewCurrent());controller.abort();assert(presentation.overviewCurrent());
  await cfg.onDrill(anchor);assert.equal(f.calls.tickets.length,1);assert.equal(f.calls.tickets[0].route,'brain');assert.equal(f.calls.tickets[0].anchor,anchor);assert.equal(f.calls.tickets[0].seq,1);assert.deepEqual(f.calls.wire,[['workspace',{}],['workspace',{anchor,include_device_scope:true,include_rule_parameters:true}],['brain_topology',{anchor}]]);assert.equal(f.calls.shows.length,1);assert.equal(f.calls.anatomy.length,1);assert.equal(f.calls.anatomy[0][0].selectedVisualId,id);assert.equal(f.calls.anatomy[0][0].volumeAtlasRequired,true);assert.equal(f.calls.anatomy[0][0].volumeAtlasToken,undefined);assert(cfg.selectionScopeCurrent(anchor));
  cfg.onOverview();assert.equal(f.host.brainResume,null);assert.equal(f.handles[0].current(),false);assert.equal(presentation.overviewCurrent(),false);assert.equal(f.calls.wire.length,3);await cfg.onDrill('binary_sensor.foreign');assert.equal(f.calls.wire.length,3);assert.equal(f.calls.commands,0);
 });
 test(file+' selected physical retirement drops held response instead of rendering stale graph',async()=>{
  const f=build();await f.host.showBorrowedBrain();const cfg=f.config();f.hold();const held=cfg.onDrill(other);await Promise.resolve();await Promise.resolve();assert.equal(f.calls.wire.length,3);f.handles[0].retire();f.release();await held;assert.equal(f.calls.shows.length,0);assert.equal(f.calls.anatomy.length,0);assert.equal(f.calls.dispose,1);assert.equal(f.host.brainResume,null);assert(f.calls.draw.at(-1)[1].includes('nicht mehr bestätigt'));assert.equal(f.calls.commands,0);
 });
 test(file+' direct selected route waits for actual overview presentation and cannot override deliberate drill',async()=>{
  const f=build(),pending=f.host.showBorrowedBrain(anchor);
  for(let i=0;i<8;i++)await Promise.resolve();
  const cfg=f.config();assert(cfg);assert.deepEqual(f.calls.routeHints,[{anchor}]);assert.deepEqual(f.calls.wire,[['workspace',{}]]);
  const presentation=await cfg.prepareAnatomy({signal:new AbortController().signal,isCurrent:()=>true});assert(presentation.overviewCurrent());
  cfg.onOverviewAnatomySettled();await pending;assert.equal(f.calls.anatomy.length,1);assert.equal(f.calls.anatomy[0][0].selectedVisualId,id);
  const g=build(),pending2=g.host.showBorrowedBrain(anchor);for(let i=0;i<8;i++)await Promise.resolve();
  const cfg2=g.config();await cfg2.onDrill(other);cfg2.onOverviewAnatomySettled();await pending2;
  assert.equal(g.calls.tickets.length,1);assert.equal(g.calls.tickets[0].anchor,other);
 });
 test(file+' after exact pair automatic trace read, temporary witness feed invalidates without another read, old async reply drops',async()=>{
  const stamp=new Date().toISOString(),context='fixture';
  let result={paths:[{input:anchor,rule:'automation.fixture',timer:'timer.fixture',light:'light.fixture',timer_updated:stamp,light_updated:stamp,timer_context:context,light_context:context}],states:{'timer.fixture':{entity_id:'timer.fixture',state:'active',last_updated:stamp,context:{id:context}},'light.fixture':{entity_id:'light.fixture',state:'on',last_updated:stamp,context:{id:context}}}},entered=0,release;
  const wait=new Promise(resolve=>release=resolve),f=build({read:async args=>{assert.equal(args.anchor,anchor);assert.equal(args.reason,'initial');entered++;return wait;},get:()=>result});
  await f.host.showBorrowedBrain();const cfg=f.config();assert.equal(cfg.observePaths,true);assert.equal(f.calls.activityReads,0);
  await cfg.onDrill(anchor);assert.equal(f.calls.shows.length,1);assert.equal(entered,1);assert.equal(f.calls.wire.length,3);release(result);for(let i=0;i<8;i++)await Promise.resolve();
  assert.equal(f.calls.activityShown.length,1);assert.equal(f.calls.activityShown[0][1].length,1);assert(f.calls.stateSamples.at(-1)['timer.fixture']);assert.equal(f.ha.states['timer.fixture'],undefined);
  result=null;assert(f.ha.activityTick);f.ha.activityTick();assert.equal(f.calls.activityShown.length,1);assert(!f.calls.stateSamples.at(-1)['timer.fixture']);assert.equal(f.calls.activityReads,1);
  let late;const held=new Promise(resolve=>late=resolve),g=build({read:()=>held,get:()=>({paths:[],states:{}})});
  await g.host.showBorrowedBrain();await g.config().onDrill(anchor);g.config().onOverview();late({paths:[],states:{}});for(let i=0;i<8;i++)await Promise.resolve();assert.equal(g.calls.activityShown.length,0);
 });
 test(file+' same existing shared clock renews current positive path without clearing while physically held',async()=>{
  const stamp=new Date().toISOString(),context='fixture';
  const proof={paths:[{input:anchor,rule:'automation.fixture',timer:'timer.fixture',light:'light.fixture',timer_updated:stamp,light_updated:stamp,timer_context:context,light_context:context}],states:{'timer.fixture':{entity_id:'timer.fixture',state:'active',last_updated:stamp,context:{id:context}},'light.fixture':{entity_id:'light.fixture',state:'on',last_updated:stamp,context:{id:context}}}};
  let reply,resolve;const held=new Promise(ok=>resolve=ok),reasons=[],f=build({read:async args=>{reasons.push(args.reason);return args.reason==='renew'?held:proof;},get:()=>reply});
  reply=proof;await f.host.showBorrowedBrain();await f.config().onDrill(anchor);for(let i=0;i<8;i++)await Promise.resolve();assert.deepEqual(reasons,['initial']);assert.equal(f.calls.activityShown.length,1);
  const oldClears=f.calls.activityCleared;f.advance(12000);f.ha.activityTick('renew');await Promise.resolve();assert.deepEqual(reasons,['initial','renew']);assert.equal(f.calls.activityCleared,oldClears);assert.equal(f.calls.activityShown.length,1);
  resolve(proof);for(let i=0;i<8;i++)await Promise.resolve();assert.equal(f.calls.activityShown.length,2);assert.equal(f.calls.activityCleared,oldClears);assert.equal(f.calls.wire.length,3);
  f.config().onOverview();assert.equal(f.ha.activityTick,null);
 });
 // Use the renderer's actual button binding and detail/overview branches with the existing held-pair fixture.
 const renderer=fs.readFileSync(path.resolve(__dirname,path.dirname(file),file.endsWith('/zone.js')?'native_brain.js':'brain-v7.js'),'utf8');
 const extract=(first,last)=>{const i=renderer.indexOf(first),j=renderer.indexOf(last,i);assert(i>=0&&j>i);return renderer.slice(i,j);};
 function operate(cfg,key,overview=false){
  const nodes=[],slot={append(node){nodes.push(node);},contains:node=>nodes.includes(node)};
  const bind=extract('  const button=(container,label,action)=>','  const zoneColors=brainZoneColors');
  const branch=overview?extract('      const zoom=button(actions,','      zoom.onclick='):
   extract('    instructions.textContent=selected?', '    if(!embedded&&!selected&&!selectedDevice&&typeof onOpenMotionRoutes');
  new Function('view','elem','controls','zone','{onSelect,selectionScopeCurrent}',bind+
   'const embedded=false,selected=null,instructions={},actions=controls,row=zone,drill=()=>{};'+branch)(
   {isConnected:true},(_tag,_class,label)=>({isConnected:true,label}),slot,{key},cfg);
  const target=nodes.find(node=>node.label===(overview?'Bedienen':'Zone bedienen'));assert(target);return target;
 }
 for(const from of [anchor,other])test(file+' direct detail waits for '+(from===other?'same-zone reread':'target B')+' before leaving Brain',async()=>{
  const f=build();await f.host.showBorrowedBrain();const cfg=f.config(),history=[];
  f.host.dispatchEvent=e=>history.push(e.detail);
  await cfg.onDrill(from);assert(cfg.selectionScopeCurrent(from));
  const prior=operate(cfg,from);
  f.hold();const held=cfg.onDrill(other);await Promise.resolve();await Promise.resolve();
  assert.deepEqual(f.calls.wire.slice(-2),[['workspace',{anchor:other,include_device_scope:true,include_rule_parameters:true}],['brain_topology',{anchor:other}]]);
  assert.equal(cfg.selectionScopeCurrent(from),false);
  const before=history.length;
  prior.onclick();
  assert.equal(f.calls.commands,0,'old detail must not open a workspace during the pending read');
  assert.equal(f.calls.wire.length,5);assert.equal(history.length,before);
  assert.deepEqual(f.host.workspaceLocation(),{anchor:null,room:null});assert.equal(f.host.anchor,null);
  f.release();await held;assert(cfg.selectionScopeCurrent(other));
  prior.isConnected=false;prior.onclick();assert.equal(f.calls.commands,0);
  const current=operate(cfg,other);current.onclick();
  assert.equal(f.calls.commands,1);assert.equal(f.host.anchor,other);assert.equal(f.host.room,null);
  assert.equal(f.calls.wire.length,5);assert.equal(f.calls.tickets.length,2);
 });
 test(file+' direct detail fails closed without valid selection, standalone overview still opens a zone',async()=>{
  const f=build();await f.host.showBorrowedBrain();const cfg=f.config();
  for(const selectionScopeCurrent of [null,()=>false,()=>{throw Error('retired');}]){
   operate({...cfg,selectionScopeCurrent},anchor).onclick();assert.equal(f.calls.commands,0);
  }
  operate(cfg,other,true).onclick();assert.equal(f.calls.commands,1);assert.equal(f.host.anchor,other);
  assert.equal(f.calls.wire.length,1);assert.equal(f.calls.tickets.length,0);
 });
 test(file+' normal automation/scene menu from selected Brain B uses current confirmed B instead of old workspace A',async()=>{
  for(const section of ['rules','scenes']){
   const f=build();await f.host.showBorrowedBrain();await f.config().onDrill(other);
   assert.deepEqual(f.host.workspaceLocation(),{anchor:other,room:null});
   f.host.openView('rules',{section});assert.deepEqual(f.calls.routeDestination,{anchor:other,section});
   assert.equal(f.calls.wire.length,3);assert.equal(f.calls.commands,0);
  }
 });
 test(file+' normal Styx and zone return preserve selected confirmed Brain B, no old room',async()=>{
  for(const view of ['styx','zones']){
   const f=build();await f.host.showBorrowedBrain();await f.config().onDrill(other);
   f.host.openView(view);assert.equal(f.host.anchor,other);assert.equal(f.host.room,null);
   assert.equal(f.calls.wire.length,3);
  }
 });
 test(file+' pending same-anchor replacement cannot publish old graph or stale navigation location',async()=>{
  const f=build();await f.host.showBorrowedBrain();await f.config().onDrill(other);assert(f.config().selectionScopeCurrent(other));
  f.hold();const held=f.config().onDrill(other);await Promise.resolve();await Promise.resolve();
  assert.equal(f.config().selectionScopeCurrent(other),false);assert.deepEqual(f.host.workspaceLocation(),{anchor:null,room:null});
  f.release();await held;assert(f.config().selectionScopeCurrent(other));assert.deepEqual(f.host.workspaceLocation(),{anchor:other,room:null});
 });
 test(file+' withdrawn or failed pending selected receipt never exposes prior A/B context to normal menu',async()=>{
  const f=build();await f.host.showBorrowedBrain();await f.config().onDrill(other);f.handles[0].retire();
  assert.deepEqual(f.host.workspaceLocation(),{anchor:null,room:null});f.host.openView('rules',{section:'scenes'});assert.deepEqual(f.calls.routeDestination,{anchor:null,section:'scenes'});
  assert.equal(f.calls.wire.length,3);assert.equal(f.calls.commands,0);
 });
 test(file+' owning initial Brain route explicitly suppresses default workspace and old native generic path',()=>{assert.match(raw,/if\(this\.borrowedInitialViewPending===true\)\{\s*this\.borrowedInitialViewPending=false;/);assert.match(raw,/async showNativeBrain\([^\n]*\)\{\s*if\(this\.ha\?\.panelContract\?\.borrowedOriginalOnly===true\)return this\.showBorrowedBrain\(preselect\)/);});
 test(file+' P0 selected trace history never pulses, fresh run once, expiry downgrade, scope withdrawal',async()=>{
   let proof={paths:[],states:{},runs:[]};const f=build({read:async()=>proof,get:()=>proof});
   const row=started=>({status:'confirmed_run',input:anchor,rule:'automation.fixture',action_path:'action/1',started:new Date(started).toISOString(),action_dispatch:'unconfirmed',effect:'unconfirmed',resolved_targets:['light.fixture']});
   const historical=row(f.wall()-200),flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};proof.runs=[historical];
   await f.host.showBorrowedBrain();await f.config().onDrill(anchor);await flush();
   assert.deepEqual(f.calls.runs,[[anchor,false,historical]]);
   f.advance(1600);f.ha.activityTick('rule');await flush();assert.equal(f.calls.runs.length,1);
   f.advance(1600);const observed=row(f.wall()-50);proof={...proof,runs:[observed,historical]};f.ha.activityTick('rule');await flush();
   assert.equal(f.calls.runs.length,2);assert.deepEqual(f.calls.runs[1],[anchor,true,observed,{scopedObserved:true,until:7200}]);assert.equal(f.calls.activityReads,3);
   f.advance(1600);f.ha.activityTick('rule');await flush();assert.equal(f.calls.runs.length,2);
   f.advance(2400);f.expire();assert.deepEqual(f.calls.runs.at(-1),[anchor,false,observed]);assert.equal(f.calls.activityReads,4);
   f.advance(16000);proof=null;f.ha.activityTick();assert.equal(f.calls.traceClears,1);
   // Ordinary proof expiry does not reset observed high-water or hide a later real trace; no additional reads.
   proof={paths:[],states:{},runs:[observed]};f.ha.activityTick('rule');await flush();assert.deepEqual(f.calls.runs.at(-1),[anchor,false,observed]);
   f.advance(1600);const next=row(f.wall());proof={paths:[],states:{},runs:[next]};f.ha.activityTick('rule');await flush();assert.equal(f.calls.runs.at(-1)[1],true);
   f.config().onOverview();const count=f.calls.runs.length;assert.equal(f.calls.traceClears,2);f.advance(6000);f.expire();assert.equal(f.calls.runs.length,count);assert.equal(f.ha.activityTick,null);
 });
 test(file+' P0 fresh trace loss clears immediately even when previous timer witness survives',async()=>{
   let result={paths:[],states:{},runs:[]},response=result;const f=build({read:async()=>response,get:()=>result});
   await f.host.showBorrowedBrain();await f.config().onDrill(anchor);for(let i=0;i<8;i++)await Promise.resolve();
   f.advance(1600);const run={status:'confirmed_run',input:anchor,rule:'automation.fixture',action_path:'action/1',started:new Date(f.wall()).toISOString(),action_dispatch:'unconfirmed',effect:'unconfirmed',resolved_targets:[]};response=result={...result,runs:[run]};
   f.ha.activityTick('rule');for(let i=0;i<8;i++)await Promise.resolve();assert.equal(f.calls.runs.at(-1)[1],true);
   f.advance(1600);response=null;f.ha.activityTick('rule');for(let i=0;i<8;i++)await Promise.resolve();assert.equal(f.calls.traceClears,1);const count=f.calls.runs.length;
   f.advance(4000);f.expire();assert.equal(f.calls.runs.length,count);f.config().onOverview();
 });

}
