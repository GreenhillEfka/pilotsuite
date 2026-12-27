'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const zone=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8'),app=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/workspace.js'),'utf8');
const A='binary_sensor.old_a',B='binary_sensor.new_b';
const methodSource=(start,end)=>{const a=zone.indexOf(start),b=zone.indexOf(end,a);assert(a>=0&&b>a);return zone.slice(a,b);};
const methods=new Function('return class {'+methodSource('  workspaceLocation(){','  consumeUtilityReturn()')+'}')().prototype;
const handlerStart=app.indexOf("nativePanel.addEventListener('ps-native-workspace-location',event=>{"),handlerEnd=app.indexOf('   nativeHost.replaceChildren(nativePanel);',handlerStart);assert(handlerStart>=0&&handlerEnd>handlerStart);
const menuStart=app.indexOf('event.preventDefault();event.stopImmediatePropagation();const next=route(a.hash);'),menuEnd=app.indexOf('const sidebarUtility=a&&sidebar.contains(a),maintenanceSection=',menuStart);assert(menuStart>=0&&menuEnd>menuStart);
const menuSource=app.slice(menuStart,menuEnd),branchEnd=menuSource.lastIndexOf('return;');assert(branchEnd>0);
const exactZone=x=>typeof x==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(x)?x:null;
function fixture(width=1280){
 const calls=[],writes=[],events=[],conn={connected:true},facade={user:{id:'actor',is_admin:true},connection:conn,panelContract:{mode:'native'}},location={hash:'#ps-native-brain',href:'fixture#ps-native-brain'};
 const history={state:{psNativeSensor:{anchor:A,rule:'automation.old'}},replaceState(state){this.state=state;writes.push(['replace',JSON.parse(JSON.stringify(state))]);},pushState(state){this.state=state;writes.push(['push',JSON.parse(JSON.stringify(state))]);}};
 const nativePanel={anchor:A,room:'old-room',nativeView:'brain',ha:facade,isConnected:true,nativeZoneHistoryWindow:()=>null,nativeZoneHistoryState:()=>null,
  dispatchEvent(e){for(const callback of events)callback({currentTarget:this,detail:e.detail});},addEventListener(name,fn){assert.equal(name,'ps-native-workspace-location');events.push(fn);}};
 for(const name of Object.getOwnPropertyNames(methods))if(name!=='constructor')nativePanel[name]=methods[name];
 const ctx={nativePanel,nativeFacade:facade,facade,nativeHost:{hidden:false,contains:x=>x===nativePanel},appUtility:null,view:'native-brain',location,history,exactZone,
  authReturnLocation:(_v,pick)=>exactZone(pick?.anchor)?pick:null,zoneHistory:(_v,dst)=>dst,
  markNativeZoneSidebar(){},route:hash=>hash.slice(4),nav:{contains:()=>true},sidebar:{contains:()=>true},smallScreen:{matches:width===320},zoneNavOverview:{},zoneLabelsMenuLink:{},connectionZonesLink:{},
  dirty:()=>false,operatorPreview:false,readBrief:()=>{throw Error('wrong route');},say(){},setMenu(){},navigate(next,options){calls.push([next,JSON.parse(JSON.stringify(options.nativeZone))]);ctx.view=next;return true;}};
 vm.runInNewContext(app.slice(handlerStart,handlerEnd),ctx);
 const dispatch=vm.runInNewContext('(function(a,event){'+menuSource.slice(0,branchEnd)+'return;})',ctx);
 return {ctx,nativePanel,writes,calls,events,conn,history,click(next){dispatch({hash:'#ps-'+next,isConnected:true},{preventDefault(){},stopImmediatePropagation(){}});}};
}
for(const width of [320,1280])for(const [next,expected] of [['native-rules',{anchor:B,section:'rules'}],['native-scenes',{anchor:B,section:'scenes'}],['native-styx',{anchor:B}],['native-editor',{anchor:B}]])test('normal App '+next+' carries confirmed Brain B and Back history '+width,()=>{
 const f=fixture(width);assert(f.nativePanel.setBrainWorkspaceSelection(B,()=>true,{history:true}));
 assert.deepEqual(f.writes,[['replace',{psNativeSensor:{anchor:B}}]]);assert.deepEqual(f.nativePanel.workspaceLocation(),{anchor:B,room:null});
 f.click(next);assert.deepEqual(f.calls,[[next,expected]]);assert.equal(f.writes[0][1].psNativeSensor.anchor,B);
});
test('current Brain overview clears history, retired and unrelated host event cannot write',()=>{
 const f=fixture();let live=true;f.nativePanel.setBrainWorkspaceSelection(B,()=>live,{history:true});const old=f.writes.length;live=false;
 f.events[0]({currentTarget:f.nativePanel,detail:{after:{anchor:B,room:null}}});assert.equal(f.writes.length,old);
 f.events[0]({currentTarget:{},detail:{after:{anchor:null,room:null}}});assert.equal(f.writes.length,old);
 f.nativePanel.setBrainWorkspaceSelection(null,null,{history:true});assert.deepEqual(f.writes.at(-1),['replace',{}]);
 f.click('native-scenes');assert.deepEqual(f.calls,[['native-scenes',{anchor:null,section:'scenes'}]]);
});
test('Native committed route history uses same actor B and explicit overview, never stores receipt',()=>{
 const calls=[],writes=[],actor='actor',ha={user:{id:actor}},win={location:{href:'fixture'},history:{state:{psNativeHostZone:{view:'brain',anchor:A,room:null,actor}},replaceState(state){this.state=state;writes.push(state);}}};
 const nativePanel={nativeView:'brain',anchor:A,room:'old-room',ha,isConnected:true,nativeZoneHistoryWindow:()=>win,nativeZoneHistoryState:state=>state?.psNativeHostZone?.actor===actor?state.psNativeHostZone:null,dispatchEvent(){}};
 for(const name of Object.getOwnPropertyNames(methods))if(name!=='constructor')nativePanel[name]=methods[name];
 const historyMethods=new Function('return class {'+methodSource('  restoreNativeZoneHistory(state){','  mountNativeZoneHistory(win){')+'}')().prototype;
 nativePanel.restoreNativeZoneHistory=historyMethods.restoreNativeZoneHistory;nativePanel.showNativeBrain=(anchor)=>calls.push(anchor);
 nativePanel.setBrainWorkspaceSelection(B,()=>true,{history:true});assert.deepEqual(writes.at(-1),{psNativeHostZone:{view:'brain',anchor:B,room:null,actor}});assert.deepEqual(nativePanel.brainResume,{anchor:B});
 nativePanel.restoreNativeZoneHistory(writes.at(-1).psNativeHostZone);assert.deepEqual(calls,[B]);
 nativePanel.setBrainWorkspaceSelection(null,null,{history:true});assert.deepEqual(writes.at(-1),{psNativeHostZone:{view:'brain',anchor:null,room:null,actor}});
});
test('Native retry/onDrill guard denies stale host, connection, actor, role, foreign zone before changing reconnect hint',()=>{
 const start=zone.indexOf('      const requestedDrillCurrent='),end=zone.indexOf('      const drill=async',start),open=zone.indexOf('        onDrill:anchor=>{if(!requestedDrillCurrent(anchor))');assert(start>=0&&end>start&&open>=0);
 const stop=zone.indexOf(',\n        onOverview:',open);assert(stop>open);
 const create=new Function('seq','host','nativeActor','nativeAdmin','nativeConnection','data','drill',zone.slice(start,end)+'return ({'+zone.slice(open,stop)+'}).onDrill;');
 const build=()=>{const conn={connected:true},host={isConnected:true},ha={user:{id:'actor',is_admin:true},connection:conn},panel={ha,ownerDocument:{hidden:false,visibilityState:'visible'},seq:7,nativeView:'brain',offline:false,brainResume:{anchor:A}},calls=[],fn=create.call(panel,7,host,'actor',true,conn,{zones:[{anchor:A},{anchor:B}]},anchor=>calls.push(anchor));return {panel,host,conn,calls,fn};};
 const f=build();f.fn(B);assert.deepEqual(f.calls,[B]);assert.deepEqual(f.panel.brainResume,{anchor:B});
 for(const mutate of [f=>f.panel.seq++,f=>f.panel.nativeView='rules',f=>f.host.isConnected=false,f=>f.panel.offline=true,f=>f.panel.ownerDocument.hidden=true,f=>f.panel.ownerDocument.visibilityState='hidden',f=>f.panel.ha.user.id='other',f=>f.panel.ha.user.is_admin=false,f=>f.conn.connected=false,f=>f.panel.ha.connection={connected:true}]){const bad=build();mutate(bad);bad.fn(B);assert.deepEqual(bad.calls,[]);assert.deepEqual(bad.panel.brainResume,{anchor:A});}
 const foreign=build();foreign.fn('binary_sensor.foreign');assert.deepEqual(foreign.calls,[]);assert.deepEqual(foreign.panel.brainResume,{anchor:A});
});
test('Native selected scope uses exact validated ticket flag, not a held same-anchor replacement',()=>{
 const a=zone.indexOf('          originalTicket.selectionCurrent='),b=zone.indexOf('          const current=',a);assert(a>=0&&b>a);
 const hook=zone.indexOf('        selectionScopeCurrent:anchor=>originalDrill?.anchor===anchor&&originalDrill.selectionCurrent');assert(hook>=0);
 const hookEnd=zone.indexOf(',\n',hook);assert(hookEnd>hook);
 const ctx={originalTicket:{anchor:B,received:false},originalCurrent:()=>ctx.current,current:true,originalDrill:null};ctx.originalDrill=ctx.originalTicket;
 vm.runInNewContext(zone.slice(a,b),ctx);const cfg=vm.runInNewContext('({'+zone.slice(hook,hookEnd)+'})',ctx);
 assert.equal(cfg.selectionScopeCurrent(B),false);ctx.originalTicket.received=true;assert.equal(cfg.selectionScopeCurrent(B),true);
 ctx.current=false;assert.equal(cfg.selectionScopeCurrent(B),false);ctx.current=true;ctx.originalDrill={anchor:B,received:false};assert.equal(cfg.selectionScopeCurrent(B),false);
});
