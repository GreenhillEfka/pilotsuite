'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'../..'),anchor='binary_sensor.fixture',entity='light.fixture';
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const raw=fs.readFileSync(path.join(repo,file),'utf8');
 test(file+' selected overview search target reaches borrowed workspace through existing navigation arguments',async()=>{
  const a=raw.indexOf('  async showWorkspace({focus=false,device=null,'),b=raw.indexOf("    this.setNativeWorkspaceView('zones');",a);assert(a>=0&&b>a);
  const run=new Function('return ({'+raw.slice(a,b)+'}}).showWorkspace')(),events=[],guard=()=>true,panel={ha:{panelContract:{borrowedOriginalOnly:true}},showBorrowedWorkspace:opts=>events.push(opts)};
  await run.call(panel,{focus:true,device:entity,focusGuard:guard});assert.deepEqual(events,[{focus:true,device:entity,focusGuard:guard,sensorFocus:null}]);
 });
 test(file+' actual common selected focus targets exact admitted device only, never opens or executes, stale/hidden/duplicate denied',()=>{
  const a=raw.indexOf('function psBorrowedSensorLocation('),b=raw.indexOf('function psZoneGlyph()',a);assert(a>=0&&b>a);
  const {focus}=new Function(raw.slice(a,b)+';return {focus:psFocusBorrowedDeviceLocation}')();
  const events=[],make=(id,owner=anchor,hidden=false)=>({embedded:{anchor:owner,entity:id},isConnected:true,getClientRects:()=>[1],closest:()=>hidden?{}:null,focus(opts){events.push(['focus',id,opts])},scrollIntoView(opts){events.push(['scroll',id,opts])}}),target=make(entity),foreign=make('light.other'),admitted=new Map([[entity,{entity}]]),root={querySelectorAll:selector=>{assert.equal(selector,'ps-zone-action[data-ps-device-card]');return [foreign,target];}};
  assert(focus(root,anchor,entity,admitted,()=>true));assert.equal(target.tabIndex,-1);assert.deepEqual(events,[['focus',entity,{preventScroll:true}],['scroll',entity,{block:'nearest'}]]);
  for(const [nodes,id,rows,current] of [[[target],'light.other',admitted,()=>true],[[target],entity,new Map(),()=>true],[[target],entity,admitted,()=>false],[[target,make(entity)],entity,admitted,()=>true],[[make(entity,'binary_sensor.foreign')],entity,admitted,()=>true],[[make(entity,anchor,true)],entity,admitted,()=>true],[[Object.assign(make(entity),{isConnected:false})],entity,admitted,()=>true]])assert.equal(focus({querySelectorAll:()=>nodes},anchor,id,rows,current),false);
  assert.equal(events.length,2);
 });
 test(file+' actual selected focus dispatch preserves sensor priority and exact interact/focus guard, neutral unavailable near existing navigation',()=>{
  const start=raw.indexOf('  async showBorrowedWorkspace('),a=raw.indexOf('    const focusLocation=',start),b=raw.indexOf('\n    try{',a);assert(start>=0&&a>start&&b>a);
  const events=[],focusOwner={},doc={activeElement:focusOwner},nav={after(node){events.push(['notice',node.textContent,node.role]);}},title={getClientRects:()=>[1],focus(){events.push('title')}};
  const root={querySelector:s=>s==='.ps-location-nav'?nav:s==='h1'?title:null},panel={shadowRoot:root};
  const document={createElement:()=>({setAttribute(k,v){this[k]=v}})},admitted=new Map([[entity,{entity}]]),data={zone:'Fixture'};
  const make=({device=entity,sensorFocus=null,guard=()=>true,live=true,routeLive=true,deviceFound=true}={})=>new Function('data','mount','admitted','focusGuard','sensorFocus','device','anchor','expectedFocus','doc','current','psFocusBorrowedSensorLocation','psFocusBorrowedDeviceLocation','document',raw.slice(a,b)+';focusLocation(data,mount,admitted);').call(panel,data,{current:()=>live},admitted,guard,sensorFocus,device,anchor,focusOwner,doc,()=>routeLive,(r,d,s,current)=>{assert(current());events.push(['sensor',s]);return true},(r,a,e,m,current)=>{assert(current());assert.equal(a,anchor);assert.equal(e,entity);assert.equal(m,admitted);events.push('device');return deviceFound},document);
  make();assert.deepEqual(events,['device']);events.length=0;make({sensorFocus:'sensor.fixture'});assert.deepEqual(events,[['sensor','sensor.fixture']]);events.length=0;make({guard:()=>false});assert.deepEqual(events,[]);make({live:false});assert.deepEqual(events,['title']);events.length=0;make({routeLive:false});assert.deepEqual(events,[]);
  make({deviceFound:false});assert.deepEqual(events,['device',['notice','Die Gerätekarte ist in dieser Zone nicht mehr verfügbar.','status'],'title']);events.length=0;doc.activeElement={};make();assert.deepEqual(events,[]);
 });
}
