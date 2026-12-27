'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const repo=path.resolve(__dirname,'../..'),anchor='binary_sensor.fixture',entity='sensor.temp',request={entity,unit:'°C',room:null};
const data={sensors:{truncated:false,items:[{entity,unit:'°C'}]}};
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const raw=fs.readFileSync(path.join(repo,file),'utf8');
 test(file+' actual overview search click forwards exact history to a single selected workspace, native behavior unchanged',()=>{
   const i=raw.indexOf("labelText:'Sensorverlauf'"),a=raw.indexOf('          link.onclick=()=>{',i),b=raw.indexOf('\n          group.push',a);
   assert(a>i&&b>a);
   const build=(borrowed,kind='history',connected=true,offline=false)=>{
     const events=[],panel={ha:{panelContract:{borrowedOriginalOnly:borrowed}},offline,showNativeBrain:(...args)=>events.push(['brain',...args]),selectWorkspaceLocation:(...args)=>events.push(['zone',...args])};
     new Function('link','kind','device','row','deviceCurrent',raw.slice(a,b)+';link.onclick();').call(panel,{isConnected:connected},kind,request,{anchor},()=>true);return events;
   };
   assert.deepEqual(build(true),[['zone',anchor,null,null,request]]);
   assert.deepEqual(build(false),[['brain',anchor,null,request]]);
   assert.deepEqual(build(true,'light'),[['zone',anchor,null,entity]]);
   assert.deepEqual(build(true,'history',false),[]);assert.deepEqual(build(true,'history',true,true),[]);
   const start=raw.indexOf('  selectWorkspaceLocation('),end=raw.indexOf('  mountWorkspaceLocationNav(',start);
   const run=new Function('return ({'+raw.slice(start,end)+'}).selectWorkspaceLocation')();
   const events=[],panel={workspaceLocation(){return {anchor:this.anchor,room:this.room}},rememberNativeZoneHistory(){},showWorkspace:options=>events.push(options),isConnected:false};
   run.call(panel,anchor,null,null,request);assert.equal(panel.anchor,anchor);assert.equal(panel.room,null);
   assert.deepEqual(events,[{focus:true,device:null,sensorFocus:request}]);
 });
 test(file+' selected sensor history requires unique exact current descriptor, no unit coercion or guess',()=>{
   const a=raw.indexOf('function psBorrowedSensorLocation('),b=raw.indexOf('function psZoneGlyph()',a);
   const exact=new Function(raw.slice(a,b)+';return psBorrowedHistoryLocation')();
   assert.deepEqual(exact(data,request),request);
   for(const [d,r] of [[data,{...request,unit:'°F'}],[data,{...request,room:'sub'}],[data,{...request,entity:'sensor.other'}],[data,{...request,unit:null}],[{sensors:{...data.sensors,truncated:true}},request],[{sensors:{truncated:false,items:[...data.sensors.items,...data.sensors.items]}},request],[{sensors:{truncated:false,items:[Object.assign(Object.create({unit:'°C'}),{entity})]}},request]])assert.equal(exact(d,r),null);
 });
 test(file+' actual selected focus uses an existing registered exact chart, rejects retired scope and moved focus',()=>{
   const start=raw.indexOf('  async showBorrowedWorkspace('),a=raw.indexOf('    const focusLocation=',start),b=raw.indexOf('\n    try{',a);
   const h1=raw.indexOf('function psBorrowedSensorLocation('),h2=raw.indexOf('function psZoneGlyph()',h1);
   const events=[],owner={},doc={activeElement:owner},nav={after(node){events.push(['notice',node.textContent])}},heading={getClientRects:()=>[1],focus(){events.push('title')}};
   const document={createElement:()=>({setAttribute(k,v){this[k]=v}})},shadowRoot={querySelector:s=>s==='.ps-location-nav'?nav:s==='h1'?heading:null};
   const run=(opts={})=>{
     const seq=8;const panel={shadowRoot,inlineHistoryHydrator:{anchor,seq,room:null,focusHistory:(r,c)=>{assert(c());events.push(['chart',r]);return opts.chart!==false}}};
     const d=opts.data??data,mount={current:()=>opts.live!==false},sensorFocus=opts.request??request;
     new Function('data','mount','admitted','focusGuard','sensorFocus','device','anchor','expectedFocus','doc','current','psFocusBorrowedDeviceLocation','document','seq',raw.slice(h1,h2)+raw.slice(a,b)+';focusLocation(data,mount,admitted);').call(panel,d,mount,new Map(),()=>opts.guard!==false,sensorFocus,null,anchor,owner,doc,()=>opts.route!==false,()=>false,document,seq);
   };
   run();assert.deepEqual(events,[['chart',request]]);events.length=0;
   run({request:{...request,unit:'K'}});assert.deepEqual(events,[['notice','Der Sensorverlauf ist in dieser Zone nicht mehr verfügbar.'],'title']);events.length=0;
   run({chart:false});assert.deepEqual(events,[['chart',request],['notice','Der Sensorverlauf ist in dieser Zone nicht mehr verfügbar.'],'title']);events.length=0;
   run({live:false});assert.deepEqual(events,['title']);events.length=0;run({guard:false});run({route:false});doc.activeElement={};run();assert.deepEqual(events,[]);
 });
 test(file+' hydrator focus only selects a unique exact registered chart; no new query or grant',()=>{
   const a=raw.indexOf('      focusHistory(request,focusCurrent){'),b=raw.indexOf('\n      attachZoneCursor',a);assert(a>0&&b>a);
   const snippet=raw.slice(a,b).trim().replace(/,$/,'');
   const h1=raw.indexOf('function psFocusBorrowedLocationTarget('),h2=raw.indexOf('function psFocusBorrowedSensorLocation(',h1);
   const events=[],card={isConnected:true,getClientRects:()=>[1],closest:()=>null,focus(){events.push('focus')},scrollIntoView(){events.push('scroll')}};
   const item={row:{entity,unit:request.unit},chart:{closest:()=>card},invalidated:false};
   const run=(items=[item],focus=()=>true,opts={})=>new Function('items','borrowed','room','current','displayable',raw.slice(h1,h2)+';return ({'+snippet+'}).focusHistory;')(items,opts.borrowed!==false,opts.room??null,()=>opts.live!==false,()=>opts.visible!==false)(opts.request??request,focus);
   assert(run());assert.deepEqual(events,['focus','scroll']);events.length=0;
   for(const [rows,guard,opts] of [[[],()=>true,{}],[[item,item],()=>true,{}],[[{...item,invalidated:true}],()=>true,{}],[[item],()=>false,{}],[[item],()=>true,{borrowed:false}],[[item],()=>true,{room:'sub'}],[[item],()=>true,{live:false}],[[item],()=>true,{visible:false}],[[item],()=>true,{request:{...request,unit:'K'}}]])assert.equal(run(rows,guard,opts),false);
   assert.deepEqual(events,[]);
 });
}

for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const raw=fs.readFileSync(path.join(repo,file),'utf8');
 test(file+' actual overview device names only in current receipt; detached/stale clicks never navigate',()=>{
  const a=raw.indexOf('      if(overview',raw.indexOf('entries.push({entry,presence,anchor:row.anchor,name,rooms,devices})')),b=raw.indexOf('      if(overview&&Array.isArray(row.search_rooms)',a);
  assert(a>0&&b>a);
  const mk=()=>({dataset:{},children:[],isConnected:true,setAttribute(){},append(...nodes){this.children.push(...nodes)},prepend(node){this.children.unshift(node)}});
  let alive=true,events=[];const light={entity:'light.fixture',name:'Lamp'},row={anchor,name:'Fixture',search_history:[{...request,name:'Temperature'}],search_lights:[light],search_cards_partial:true};
  const receipt={current:()=>alive,canSearch:(id,d)=>alive&&id===anchor&&(d===light||d===row.search_history[0])};
  const run=(borrowed,overviewOptical)=>{
    const devices=[],opticalItems=new Set(),entry=mk(),panel={ha:{panelContract:{borrowedOriginalOnly:borrowed}},workspaceSearchKey:v=>v,historySource:()=>true,selectWorkspaceLocation:(...args)=>events.push(args)};
    const scopeSearchCurrent=()=>!borrowed||overviewOptical?.current()===true;
    new Function('overview','row','entry','devices','document','borrowedOptical','overviewOptical','opticalItems','scopeSearchCurrent','lightSourceCurrent',raw.slice(a,b)).call(panel,true,row,entry,devices,{createElement:mk},borrowed,overviewOptical,opticalItems,scopeSearchCurrent,null);
    return {devices,opticalItems};
  };
  assert.equal(run(true,null).devices.length,0);
  const active=run(true,receipt);assert.equal(active.devices.length,2);assert.equal(active.opticalItems.size,2);
  const card=active.devices[0][0];card.link.onclick();assert.deepEqual(events,[[anchor,null,light.entity]]);events=[];alive=false;card.link.onclick();assert.deepEqual(events,[]);assert.equal(card.current(),false);
  assert.equal(run(true,receipt).devices.length,0);assert.equal(run(false,null).devices.length,2);
 });
}
