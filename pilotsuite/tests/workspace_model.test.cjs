const test=require('node:test');
const assert=require('node:assert/strict');
const M=require('../pilotsuite/web/workspace-model.js');
test('Foundation connection distinguishes usable, interrupted, stale and never confirmed',()=>{
 const observed='2026-11-27T23:55:01Z', time=/27\.11\.2026.*23:55:01.*UTC/u;
 const current={connected:true,event_stream_connected:true,snapshot_fresh:true,last_refresh_at:observed};
 const message=(home_assistant,ready=false)=>M.connectionSummary({home_assistant,ready});
 assert.match(message(current,true),/^Mit Home Assistant verbunden/);
 assert.match(message(current,true),time);
 assert.doesNotMatch(message(current,false),/^Mit Home Assistant verbunden/);
 const interrupted=message({...current,event_stream_connected:false});
 assert.match(interrupted,/^HA-Ereignisstrom derzeit nicht bestätigt.*nicht aktuell/u);
 assert.match(interrupted,time);
 assert.match(message({...current,snapshot_fresh:false}),/^HA-Bestandsdaten nicht aktuell/u);
 assert.match(message({...current,connected:false,snapshot_fresh:false}),/^HA-Verbindung derzeit nicht bestätigt/u);
 for(const invalid of [null,'bad','2026-11-27T23:55:01',0]){
  const result=message({...current,connected:false,last_refresh_at:invalid});
  assert.match(result,/noch kein bestätigter Bestand/u);
  assert.doesNotMatch(result,/UTC/u);
 }
});
test('App connection separates own HA session from last reported background readiness',()=>{
 const ready={ready:true,home_assistant:{connected:true,event_stream_connected:true,snapshot_fresh:true,last_refresh_at:'2026-11-27T23:55:01Z'}};
 const down={...ready,home_assistant:{...ready.home_assistant,event_stream_connected:false}};
 const unknown={home_assistant:{last_refresh_at:ready.home_assistant.last_refresh_at}};
 const pair=(connected,status)=>M.appConnectionSummary(connected,status);
 assert.deepEqual(pair(false,ready).session,pair(false,null).session);
 assert.match(pair(false,ready).session,/Diese PilotSuite-Ansicht.*nicht verbunden/u);
 assert.match(pair(false,ready).background,/Hintergrunddienst.*zuletzt gemeldet.*geprüfter Bestand/u);
 assert.match(pair(true,down).session,/Diese PilotSuite-Ansicht.*verbunden/u);
 assert.match(pair(true,down).background,/Hintergrunddienst.*Ereignisstrom.*nicht bestätigt/u);
 assert.match(pair(true,null).background,/noch kein bestätigter Bestand/u);
 assert.match(pair(true,unknown).background,/nicht aktuell/u);
 assert.equal(pair(true,ready).background,pair(false,ready).background);
 assert.equal(pair('true',ready).session,pair(false,ready).session);
});
function connectionFixture(ingressNative){
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const source=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/workspace.js'),'utf8');
 const extract=(start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a);assert(a>=0&&b>a);return source.slice(a,b);};
 const noop=()=>{}, calls={reads:0};
 const context={M,nativeFacade:null,dashboardStatus:null,ingressNative,operatorPreview:false,
  connectionStatusNode:{textContent:''},connectionHintNode:{textContent:''},backgroundStatusNode:{textContent:''},connection:{textContent:''},
  updateZoneEditorMenu:noop,updateSwaggerHandoff:noop,updateSceneEditorHandoff:noop,updateMaintenanceAttestation:noop,
  fetch:()=>{calls.reads++;throw Error('unexpected status fetch');}};
 vm.createContext(context);
 vm.runInContext(extract(' function mainStockConnectionSummary(){',' const nativeBase=')+
  extract(' function renderConnection(){',' function render(){'),context);
 return {context,calls,show:()=>vm.runInContext('updateConnectionSettings();renderConnection()',context),render:()=>vm.runInContext('renderConnection()',context)};
}
test('legacy noncanonical App connection still renders independent cached receipts without IO',()=>{
 const {context,calls,show,render}=connectionFixture(false);
 const ready={ready:true,home_assistant:{connected:true,event_stream_connected:true,snapshot_fresh:true,last_refresh_at:'2026-11-27T23:55:01Z'}};
 context.dashboardStatus=ready;show();
 assert.match(context.connectionStatusNode.textContent,/nicht verbunden/u);
 assert.match(context.backgroundStatusNode.textContent,/geprüfter Bestand/u);
 assert.equal(context.connection.textContent,M.connectionSummary(ready));
 context.nativeFacade={connection:{connected:true},panelContract:{mode:'native',legacy:false}};show();
 assert.match(context.connectionStatusNode.textContent,/: verbunden$/u);
 assert.match(context.connectionHintNode.textContent,/Rechte/u);
 context.nativeFacade.panelContract.borrowedOriginalOnly=true;show();
 assert.match(context.connectionStatusNode.textContent,/: verbunden$/u);
 assert.equal(context.connectionHintNode.textContent,'Bestehende Home-Assistant-Sitzung: Habituszonen, 3D-Brain, lokale Styx-Zonenauskunft und Habitus-Engine. Direktbedienung dort, wo sie verfügbar ist; weitere Gerätefunktionen im Home-Assistant-Originaldialog.');
 context.dashboardStatus={home_assistant:{last_refresh_at:ready.home_assistant.last_refresh_at}};
 render();assert.equal(context.connection.textContent,M.connectionSummary(context.dashboardStatus));show();
 assert.match(context.backgroundStatusNode.textContent,/nicht aktuell/u);
 assert.match(context.connectionStatusNode.textContent,/: verbunden$/u);
 context.dashboardStatus=null;show();
 assert.match(context.backgroundStatusNode.textContent,/noch kein bestätigter Bestand/u);
 context.nativeFacade.connection.connected=false;show();
 assert.match(context.connectionStatusNode.textContent,/nicht verbunden/u);
 assert.equal(calls.reads,0);
});
test('canonical App connection uses only the exact current direct stock publication, not cached background or legacy facade',()=>{
 const {context,calls,show,render}=connectionFixture(true);
 const ready={ready:true,home_assistant:{connected:true,event_stream_connected:true,snapshot_fresh:true,last_refresh_at:'2026-11-27T23:55:01Z'}};
 const denied=()=>{assert.match(context.connectionStatusNode.textContent,/nicht verbunden/u);assert.equal(context.backgroundStatusNode.textContent,'Direkter Home-Assistant-Bestand derzeit nicht bestätigt');assert.equal(context.connection.textContent,context.backgroundStatusNode.textContent);};
 context.dashboardStatus=ready;show();denied();
 context.nativeFacade={connection:{connected:true},panelContract:{mode:'native',legacy:false},readDirectStockPublication:()=>assert.fail('never consume a legacy publication')};show();denied();
 let current=true,complete=false,zones=[{id:'binary_sensor.a'},{id:'binary_sensor.b'}];
 context.nativeFacade={connection:{get connected(){return current}},panelContract:{mode:'stock',appDirect:true},readDirectStockPublication:()=>({status:'current',current:()=>current,zones,completeRoster:complete})};
 show();assert.match(context.connectionStatusNode.textContent,/: verbunden$/u);
 assert.equal(context.backgroundStatusNode.textContent,'Direkter Home-Assistant-Bestand: 2 lesbare Habitus-Zonen · Bestand nicht vollständig bestätigt');
 assert.equal(context.connection.textContent,context.backgroundStatusNode.textContent);
 assert.match(context.connectionHintNode.textContent,/Bedienung und Originaldialog bei bestätigten, unterstützten Geräten/u);
 context.dashboardStatus={home_assistant:{connected:false,last_refresh_at:ready.home_assistant.last_refresh_at}};render();
 assert.match(context.backgroundStatusNode.textContent,/2 lesbare Habitus-Zonen/u);
 complete=true;zones=[{id:'binary_sensor.a'}];show();
 assert.equal(context.backgroundStatusNode.textContent,'Direkter Home-Assistant-Bestand: 1 lesbare Habitus-Zonen');
 current=false;show();denied();
 context.nativeFacade=null;context.dashboardStatus=ready;show();denied();
 assert.equal(calls.reads,0);
});
test('foundation navigation remaps all deferred views to zones',()=>{
 assert.deepEqual(M.views,['cockpit','config','documentation']);
 for(const view of ['zone','automations','history','workbench','system','all','unknown']){
  assert.equal(M.primaryView(view),'cockpit');assert.equal(M.preferences({view}).view,'cockpit');
 }
 for(const view of M.views)assert.equal(M.preferences({view}).view,view);
});
test('workspace preferences persist presentation only and reject unknown values',()=>{
  assert.deepEqual(M.preferences({view:'raw',theme:'injected',density:'no',ids:1,token:'NO'}),{view:'cockpit',theme:'auto',density:'comfortable',ids:false});
  assert.deepEqual(Object.keys(M.preferences({household:'NO'})).sort(),['density','ids','theme','view']);
  assert.equal(M.preferences({view:'all',theme:'dark',density:'compact',ids:true}).view,'cockpit');
});
test('workspace never substitutes unknown measurements with zero',()=>{
  for(const value of [null,undefined,'0',NaN,Infinity])assert.equal(M.number(value),'—');
  assert.equal(M.metric({temperature:{status:'unavailable',value:0}},'temperature'),'—');
  assert.equal(M.metric({temperature:{status:'available',value:0,unit:'°C'}},'temperature'),'0 °C');
  assert.equal(M.metric({presence:{status:'available',on:0,total:2}},'presence'),'0 / 2 aktiv');
});
test('workspace requires same zone and revision for source visualization',()=>{
  const inv={zone_id:'a',revision:4},ctx={revision:4,foundation:{zone_id:'a',revision:4}};
  assert.equal(M.current(ctx,inv,'a'),true);
  for(const bad of [{...ctx,revision:3},{...ctx,foundation:{zone_id:'b',revision:4}},null])assert.equal(M.current(bad,inv,'a'),false);
  assert.equal(M.current(ctx,{...inv,revision:true},'a'),false);
});
test('configuration diff is deterministic and does not mutate canonical inputs',()=>{
 const before={roles:{presence:['binary_sensor.b','binary_sensor.a']},learning:false};
 const after={roles:{presence:['binary_sensor.a','binary_sensor.b']},learning:false};
 const snap=JSON.stringify(before);assert.deepEqual(M.diff(before,after),[]);assert.equal(JSON.stringify(before),snap);
 after.roles.presence=['binary_sensor.b'];after.learning=true;
 const rows=M.diff(before,after);assert.deepEqual(rows.map(x=>x.kind),['sources','consent']);assert.equal(rows[1].after,'An');
});
test('algorithm parameters and context consent have separate diff rows',()=>{
 const rows=M.diff({roles:{},detector:{}},{roles:{},detector:{min_events:8,timezone:'Europe/Berlin'},context_learning:true});
 assert.deepEqual(rows.map(x=>x.key),['context_learning','min_events','timezone']);
});
test('effective roles expose derived choices without saving or replacing explicit empty groups',()=>{
 const ctx={config:{roles:{humidity:[]}},effective_roles:{temperature:['sensor.t'],humidity:['sensor.h']}};
 const original=JSON.stringify(ctx), resolved=M.effectiveRoles(ctx);
 assert.deepEqual(resolved,{temperature:['sensor.t'],humidity:[]});
 assert.equal(M.roleOrigin(ctx,'temperature'),'derived');assert.equal(M.roleOrigin(ctx,'humidity'),'manual');
 resolved.temperature.push('sensor.other');assert.equal(JSON.stringify(ctx),original);
 assert.deepEqual(M.effectiveRoles(null),{});
});
test('saving another setting does not silently persist derived roles',()=>{
 const ctx={config:{roles:{humidity:[]}},effective_roles:{temperature:['sensor.t'],humidity:[]}};
 const selected={temperature:['sensor.t'],humidity:[]};
 assert.deepEqual(M.rolesForSave(ctx,selected),{humidity:[]});
 assert.deepEqual(M.rolesForSave(ctx,selected,['temperature']),{humidity:[],temperature:['sensor.t']});
 const result=M.rolesForSave(ctx,{temperature:['sensor.z','sensor.z',null]},['temperature']);
 assert.deepEqual(result,{humidity:[],temperature:['sensor.z']});
 assert.deepEqual(M.rolesForSave(null,null,'temperature'),{});
});
test('comparison temperature is separate and delta requires valid same-unit independent values',()=>{
 const s={temperature:{value:22,status:'available',unit:'°C',sources:['sensor.inside']},
  reference_temperature:[{source:'sensor.outside',value:10,quality:'good',unit:'°C'}]};
 assert.deepEqual(M.temperatureComparison(s,'sensor.outside'),{value:10,unit:'°C',delta:12});
 assert.deepEqual(M.temperatureComparison(s,'sensor.missing'),{value:null,unit:null,delta:null});
 for(const change of [{status:'partial'},{unit:'°F'},{value:NaN},{sources:['sensor.outside']}]){
  assert.equal(M.temperatureComparison({...s,temperature:{...s.temperature,...change}},'sensor.outside').delta,null);
 }
 for(const value of [null,'10',Infinity,NaN]){
  assert.equal(M.temperatureComparison({...s,reference_temperature:[{...s.reference_temperature[0],value}]},'sensor.outside').value,null);
 }
 assert.equal(M.temperatureComparison({...s,reference_temperature:[{...s.reference_temperature[0],value:0}]},'sensor.outside').value,0);
 assert.equal(M.temperatureComparison(null,'sensor.outside').delta,null);
});
test('retained integrity warning counts only bounded known row groups',()=>{
 assert.deepEqual(M.retainedIntegrity({status:'ok',excluded_rows:{activity_evidence:3}}),{degraded:false,affected:3});
 assert.deepEqual(M.retainedIntegrity({status:'degraded',excluded_rows:{activity_evidence:2,private:99},normalized_rows:{activity_context:1,history_imports:1}}),{degraded:true,affected:4});
 assert.deepEqual(M.retainedIntegrity({status:'degraded',excluded_rows:{activity_evidence:-1,history_imports:'4'},normalized_rows:{coverage_checks:NaN}}),{degraded:false,affected:0});
 assert.deepEqual(M.retainedIntegrity(null),{degraded:false,affected:0});
});
