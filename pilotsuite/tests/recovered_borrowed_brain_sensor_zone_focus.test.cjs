const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const repo=path.resolve(__dirname,'../..'),anchor='binary_sensor.zone',entity='sensor.temp';
const data={sensors:{truncated:false,items:[{entity,unit:'°C'}]}};
const files=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'];
const inputs=files.map(file=>fs.readFileSync(path.join(repo,file),'utf8'));
const sources=inputs;
for(let i=0;i<files.length;i++){
 const raw=sources[i];
 test(files[i]+' actual borrowed sensor detail has one deliberate same-zone focus, stale/foreign/hover denied',()=>{
 const start=raw.indexOf('  async showBorrowedBrain('),a=raw.indexOf('onSensorDetail:',start),b=raw.indexOf(',\n        memberName:',a);assert(start>=0&&a>start&&b>a);
 const cb=raw.slice(a+'onSensorDetail:'.length,b);
 let valid=true,stopped=0,opens=[];
 const t={anchor,ticket:{current:()=>valid},sensorLocationData:data};
 const panel={showWorkspace:args=>opens.push(args)};
 const doc={createElement:tag=>({tag,isConnected:true})};
 const begin=raw.indexOf('function psBorrowedSensorLocation('),end=raw.indexOf('function psZoneGlyph()');
 const helper=begin>=0?raw.slice(begin,end):'';
 const fn=new Function('doc','selection','current','stop',helper+';return ('+cb+')').call(panel,doc,t,()=>valid,()=>stopped++);
 const slot=()=>({isConnected:true,children:[],append(x){this.children.push(x)}});
 const selected=slot();fn(anchor,{entity},selected);assert.equal(selected.children.filter(x=>x.tag==='button').length,1);const btn=selected.children[1];assert.equal(btn.textContent,'Messwert in Zonenansicht öffnen');btn.onclick();assert.deepEqual(opens,[{focus:true,sensorFocus:entity}]);assert.equal(stopped,1);assert.equal(panel.anchor,anchor);assert.equal(panel.room,null);
 for(const [a,r,o] of [['binary_sensor.other',{entity},{}],[anchor,{entity:'sensor.other'},{}],[anchor,{entity},{quick:true}]]){const n=slot();fn(a,r,n,o);assert.equal(n.children.filter(x=>x.tag==='button').length,0);}
 valid=false;btn.onclick();assert.equal(opens.length,1);
 });
 if(raw.includes('function psBorrowedSensorLocation('))test(files[i]+' fresh exact sensor location prefers unique actual chart and rejects stale or ambiguous',()=>{
 const a=raw.indexOf('function psBorrowedSensorLocation('),b=raw.indexOf('function psZoneGlyph()',a);
 const helpers=new Function(raw.slice(a,b)+';return {psBorrowedSensorLocation,psFocusBorrowedSensorLocation}')();
 const {psBorrowedSensorLocation:sensor,psFocusBorrowedSensorLocation:focus}=helpers;
 assert.equal(sensor(data,entity),entity);assert.equal(sensor({sensors:{truncated:true,items:[{entity}]}},entity),null);assert.equal(sensor({sensors:{truncated:false,items:[{entity},{entity}]}},entity),null);assert.equal(sensor({sensors:{truncated:false,items:[Object.create({entity})]}},entity),null);assert.equal(sensor(data,'sensor.other'),null);
 let hits=[];const card=(name,chart,gallery)=>({isConnected:true,getClientRects:()=>[1],querySelector:()=>chart?{}:null,closest:s=>s==='.ps-workspace-sensors'&&gallery?{}:null,focus(){hits.push(name)},scrollIntoView(){hits.push('scroll:'+name)}});
 const aCard=card('summary',false,false),bCard=card('gallery',true,true),node=(id,card)=>({dataset:{psSensorReading:id},isConnected:true,getClientRects:()=>[1],closest:s=>s==='dl>div'?card:null});
 const root={querySelectorAll:()=>[node(entity,aCard),node(entity,bCard),node('sensor.other',card('foreign',true,true))]};
 assert(focus(root,data,entity,()=>true));assert.deepEqual(hits,['gallery','scroll:gallery']);assert(!focus(root,data,entity,()=>false));assert(!focus(root,data,'sensor.other',()=>true));
 const duplicate={querySelectorAll:()=>[node(entity,bCard),node(entity,card('duplicate',true,true))]};assert(!focus(duplicate,data,entity,()=>true));
 assert(focus({querySelectorAll:()=>[node(entity,aCard),node(entity,card('plain',false,true))]},data,entity,()=>true));assert.deepEqual(hits,['gallery','scroll:gallery','plain','scroll:plain']);
 });
}

// Full-only existing history launch + exact local handoff. These are pure
// actual source callbacks; browser trusted Event is independently required
// by the owning host and not simulated as a successful real device action.
const brainFiles=['custom_components/pilotsuite_single_action/native_brain.js','pilotsuite/pilotsuite/web/app-panel/brain-v7.js'];
for(let i=0;i<files.length;i++){
 const raw=sources[i],brain=fs.readFileSync(path.join(repo,brainFiles[i]),'utf8'),row={entity,unit:'°C',name:'Temp'};
 test(files[i]+' Full exact private launch handoff only once; quick, fabricated/replayed/programmatic and moved scope stay passive',async()=>{
  const start=raw.indexOf('  async showBorrowedBrain('),a=raw.indexOf('prepareSensorHistory:',start),b=raw.indexOf(',\n        memberName:',a);assert(a>start&&b>a);
  const helpers=raw.slice(raw.indexOf('function psBorrowedSensorLocation('),raw.indexOf('function psZoneGlyph()'));
  let live=true,reads=[],armed=[],stops=0;const opaque={},event={},origin={},ticket={current:()=>live,prepareHistory(q){armed.push(q);return opaque;}},t={anchor,received:true,ticket,sensorLocationData:data};
  const panel={historyDescriptor:r=>({...r}),showBrainSensorDetail(...v){reads.push(v);},showWorkspace(){throw Error('no automatic navigation');}};
  const doc={createElement:tag=>({tag,isConnected:true})},ui={},seq=7;
  const cb=new Function('doc','selection','current','stop','ui','seq',helpers+';let historyLaunch=null;return ({'+raw.slice(a,b)+'});').call(panel,doc,t,()=>live,()=>stops++,ui,seq);
  const slot=()=>({isConnected:true,children:[],append(x){this.children.push(x)}}),n=slot();
  assert.equal(cb.prepareSensorHistory(anchor,row,origin,event),opaque);assert.equal(armed.length,1);assert.deepEqual(armed[0],{entity,unit:'°C',origin,event});
  cb.onSensorDetail(anchor,row,n,{historyLaunch:opaque});assert.equal(reads.length,1);assert.deepEqual(reads[0],[anchor,row,n,ui,seq,{borrowedHistory:opaque}]);assert.equal(n.children.length,1);assert.equal(n.children[0].tag,'button');
  for(const options of [{historyLaunch:opaque},{},{quick:true},{historyLaunch:{}}]){const x=slot();cb.onSensorDetail(anchor,row,x,options);assert.equal(reads.length,1);assert.equal(x.children[0].tag,'p');}
  assert.equal(cb.prepareSensorHistory(anchor,{...row,unit:'°F'},origin,event),null);assert.equal(cb.prepareSensorHistory('binary_sensor.foreign',row,origin,event),null);
  const fresh=cb.prepareSensorHistory(anchor,row,origin,event);await Promise.resolve();cb.onSensorDetail(anchor,row,slot(),{historyLaunch:fresh});assert.equal(reads.length,1);
  const pending=cb.prepareSensorHistory(anchor,row,origin,event);live=false;cb.onSensorDetail(anchor,row,slot(),{historyLaunch:pending});assert.equal(reads.length,1);assert.equal(stops,0);
 });
 test(brainFiles[i]+' actual existing list launch passes same event synchronously; programmatic restore and quick never prepare',async()=>{
  const a=brain.indexOf('  function launchSensorHistory('),b=brain.indexOf('  function showSensor(',a);assert(a>=0&&b>a);
  const calls=[],view={isConnected:true,contains:n=>n===origin},origin={isConnected:true,disabled:false,dataset:{brainSensorHistoryLaunch:entity}},event={};
  let active=true;const sensors=[row],zone={key:anchor},opaque={};
  const run=new Function('view','zone','sensors','embedded','prepareSensorHistory','selectionScopeCurrent','showSensor',brain.slice(a,b)+';return launchSensorHistory;')(view,zone,sensors,false,(...args)=>{calls.push(['prepare',...args]);return opaque;},()=>active,(...args)=>calls.push(['show',...args]));
  run(row,origin,event);assert.deepEqual(calls,[['prepare',anchor,row,origin,event],['show',row,true,opaque]]);
  calls.length=0;active=false;run(row,origin,event);assert.deepEqual(calls,[['show',row,true,null]]);
  calls.length=0;origin.isConnected=false;run(row,origin,event);assert.deepEqual(calls,[]);
  origin.isConnected=true;active=true;sensors.push({...row});run(row,origin,event);assert.deepEqual(calls,[]);sensors.pop();
  // Existing concrete history buttons really call this path, not generic
  // onclick/restore. Their old button action survives in Native/Mini.
  assert.match(brain,/launch\.onclick=event=>launchSensorHistory\(node\.quick,launch,event\)/);
  assert.match(brain,/entry\.onclick=event=>launchSensorHistory\(node\.quick,entry,event\)/);
  assert.match(brain,/target\.onclick=event=>\{if\(current\(\)\)launchSensorHistory\(sensor,target,event\);\}/);
  const restore=brain.slice(brain.indexOf('    showAssignedSensor('),brain.indexOf('    showConfiguredRule(',brain.indexOf('    showAssignedSensor('))).trim().replace(/,$/,'');
  const assigned=new Function('zone','sensors','showSensor','return ({'+restore+'}).showAssignedSensor')(zone,sensors,(...v)=>calls.push(['restore',...v]));
  assert(assigned(anchor,entity,'°C'));assert.deepEqual(calls,[['restore',row]]);
  const quick=brain.slice(brain.indexOf('  async function loadQuickHistory('),brain.indexOf('  function quickMetadataCurrent('));
  assert.match(quick,/onSensorDetail\(zone\.key,item,reading,\{quick:true\}\)/);assert.doesNotMatch(quick,/prepareSensorHistory|historyLaunch/);
 });
 test(files[i]+' existing chart reused with fixed 6h only, exactly one private read; revoked held chart cannot paint or generic retry',async()=>{
  const a=raw.indexOf('  async showBrainSensorDetail('),b=raw.indexOf('  mountNativeStyxLocal(',a);assert(a>=0&&b>a);
  const nodes=[];let paints=0,rawCalls=0,reads=0,stopped=0,live=true,release=null,entered=null;
  const make=tag=>{const n={tag,children:[],dataset:{},isConnected:true,hidden:false,textContent:'',options:[],append(...v){this.children.push(...v);},prepend(v){this.children.unshift(v);},replaceChildren(...v){this.children=v;},setAttribute(){},add(o){this.options.push(o);},closest:()=>null,focus(){},querySelector:k=>k==='svg'&&n.drawn?{}:null};nodes.push(n);return n;};
  const document={hidden:false,createElement:make,addEventListener(){},removeEventListener(){}},mount={current:()=>live,stop(){live=false;stopped++;},async read(active){reads++;assert(active());if(entered){entered();await new Promise(ok=>release=ok);}return {admitted:[entity],response:{[entity]:[]},start:0,end:21600};}};
  const panel={ha:{panelContract:{borrowedOriginalOnly:true},states:{[entity]:{entity_id:entity,state:'21.5',attributes:{unit_of_measurement:'°C'}}}},ownerDocument:document,shadowRoot:{activeElement:null},mountWorkspaceReading(){},historyDescriptor:r=>r,workspaceHistoryAuthority:()=>({connection:{connected:true},current:()=>true}),workspaceSensorSample:()=>({attributes:{unit_of_measurement:'°C'}}),historyInScope:()=>true,call(){rawCalls++;throw Error('generic call forbidden');}};
  const method=new Function('document','Option','psZoneGlyph','psWithRecorderHistory','psReadRecorderHistory','return ({'+raw.slice(a,b)+'}).showBrainSensorDetail')(document,function(label,value){this.label=label;this.value=value;},()=>make('glyph'),async(_conn,current,work)=>work(current),async()=>{rawCalls++;throw Error('generic Recorder forbidden');});
  const ui={drawNativeSensorHistory(chart,_rows,descriptor,start,end,hours){assert.equal(descriptor.entity,entity);assert.equal(hours,6);assert.equal(end-start,21600);paints++;chart.drawn=true;}};
  const host=make('host'),launch={mount(q){assert.equal(q.slot,host);assert.equal(q.entity,entity);assert.equal(q.unit,'°C');return mount;}};
  await method.call(panel,anchor,row,host,ui,7,{borrowedHistory:launch});assert.equal(reads,1);assert.equal(paints,1);assert.equal(rawCalls,0);
  const select=nodes.find(x=>x.tag==='select'),retry=nodes.find(x=>x.tag==='button');assert.deepEqual(select.options.map(o=>o.value),['6']);assert.equal(select.disabled,true);assert.equal(select.onchange,undefined);assert.equal(retry.onclick,undefined);assert.equal(retry.hidden,true);
  // Real source's existing cancelHistoryRead hook, not a network cancel:
  live=true;const other=make('host');let ready;const gate=new Promise(ok=>ready=ok);entered=ready;
  const pending=method.call(panel,anchor,row,other,ui,7,{borrowedHistory:{mount:()=>mount}});await gate;const chart=nodes.filter(n=>Object.hasOwn(n.dataset,'psHistoryDetail')).at(-1);chart.cancelHistoryRead();release();await pending;assert.equal(reads,2);assert.equal(paints,1);assert.equal(rawCalls,0);assert(stopped>0);
 });
}
