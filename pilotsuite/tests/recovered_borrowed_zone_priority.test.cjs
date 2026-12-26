'use strict';
// Newly reconstructed selected-owning rendering regression (public recovery lineage).
// Executes actual extracted method and current admitted response only.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'../..');
for(const [surface,file] of [['Native','custom_components/pilotsuite_single_action/zone.js'],['App mirror','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']]){
 const src=fs.readFileSync(path.join(repo,file),'utf8'),start=src.indexOf('  async showBorrowedWorkspace('),end=src.indexOf('  async showWorkspace(',start);assert(start>=0&&end>start);
 const N=()=>({children:[],dataset:{},attrs:{},append(...nodes){this.children.push(...nodes)},setAttribute(k,v){this.attrs[k]=v}});
 const glyphStart=src.indexOf('function psZoneGlyph(){'),glyphEnd=src.indexOf('\n}',glyphStart)+2;assert(glyphStart>=0&&glyphEnd>glyphStart);
 const icons=src.indexOf('const PS_ENTITY_GLYPHS='),iconsEnd=src.indexOf('function psCoverReport(',icons);
 const readingsStart=src.indexOf('  workspaceSensorSample('),readingsEnd=src.indexOf('  workspaceSearchKey(',readingsStart);
 assert(icons>=0&&iconsEnd>icons&&readingsStart>=0&&readingsEnd>readingsStart);
 const make=new Function('document',src.slice(icons,iconsEnd)+src.slice(glyphStart,glyphEnd)+';return (class {'+src.slice(readingsStart,readingsEnd)+src.slice(start,end)+'}).prototype');
 const panel=make({createElement:N});
 const member=(entity,name=entity)=>({entity,name});
 async function fixture(data,{retired=false,states={},selected=false}={}){
  const events=[],reads=[],actions=[],shadowRoot=N(),anchor='binary_sensor.fixture',connection={connected:true},doc={hidden:false};const ha={connection,user:{id:'actor'},states};
  if(selected)ha.registerBorrowedBinarySnapshot=({onReady})=>{
   onReady(null,{current:id=>id===anchor,watchState:()=>({stop(){}})});return true;
  };
  const ctx={seq:0,isConnected:true,offline:false,anchor,ha,ownerDocument:doc,shadowRoot,setNativeWorkspaceView(v){assert.equal(v,'zones')},draw(){},workspaceZoneMenuName:n=>n,mountWorkspaceLocationNav(){events.push('nav')},async call(type,req){reads.push([type,req]);if(retired)connection.connected=false;return data},
   workspaceSection(name,kind,options={}){assert.deepEqual(options,kind==='rules'?{}:{grid:true});const section=N(),body=N();section.kind=kind;section.name=name;section.append(body);shadowRoot.append(section);return {section,body}},
   createWorkspaceDeviceControl(a,row,current,options){assert.equal(a,anchor);assert(current());assert.deepEqual(options,{guardParent:true,requireState:false,openDetails:true});actions.push(row.entity);return {...N(),entity:row.entity}},
   workspacePresence(){return N()},syncWorkspacePresence(){},
   mountBorrowedMini(){shadowRoot.append({...N(),className:'mini'})},
   workspaceSensorSample:panel.workspaceSensorSample,
   mountWorkspaceReading(value,row,options){
    assert.equal(options.metric,true);value.reading=row;value.glyphNode=options.glyphNode;
    panel.mountWorkspaceReading.call(this,value,row,options);
   },
   mountWorkspaceInlineHistory(a,values,items,seq){assert.equal(a,anchor);assert.equal(items.length,0);assert.equal(seq,this.seq)},
   mountWorkspaceSensors(rows,options){assert.equal(options.reportTimes,null);assert.equal(options.historySkip.size,0);assert.deepEqual({...options,reportTimes:undefined,historySkip:undefined},{anchor,room:null,additional:false,truncated:false,reportTimes:undefined,historySkip:undefined});shadowRoot.append({...N(),kind:'sensors',rows})}
  };
  await panel.showBorrowedWorkspace.call(ctx);
  assert(shadowRoot.children.filter(n=>n.kind&&n.kind!=='sensors'&&n.kind!=='rules').every(n=>n.dataset.psBorrowedDomainCluster===n.kind));
  return {reads,actions,events,metrics:shadowRoot.children.find(n=>n.className==='metric-grid')?.children??[],layouts:shadowRoot.children.map(n=>
   n.className==='ps-zone-summary-presence ps-zone-presence-first'?{kind:'presence'}:
   n.className==='mini'?{kind:'mini'}:
   n.className==='metric-grid'?{kind:'metrics',readings:n.children.map(card=>card.children[1].reading)}:n.kind==='sensors'?{kind:'sensors',rows:n.rows}:n.kind==='rules'?{kind:'rules',note:n.children[0].children[0].textContent,ids:n.children[0].children[1].children.map(x=>x.textContent)}:{kind:n.kind,ids:n.children[0].children.map(x=>x.entity)})};
 }
 test(surface+' actual selected renderer presence and Lux-led readings before controls, scenes and helpers, Mini last',async()=>{
  const lux={entity:'sensor.lux',kind:'illuminance',name:'Fenster',value:42,unit:'lx'},temp={entity:'sensor.temp',kind:'temperature',name:'Temperatur',value:20.5,unit:'°C'},hum={entity:'sensor.hum',kind:'humidity',name:'Feuchte',value:55,unit:'%'};
  const sensors=[{entity:'sensor.old',name:'Einzelmessung'}],data={zone:'Arbeitsbereich',members:[member('input_boolean.helper'),member('switch.socket'),member('media_player.audio'),member('light.a'),member('light.b'),member('light.a'),member('invalid'),member('sensor.not_control')],thermostats:[member('climate.thermostat')],scenes:[member('scene.saved')],readings:[temp,hum,lux],sensors:{items:sensors,truncated:false}};
  const actual=await fixture(data,{selected:true});assert.deepEqual(actual.reads,[['workspace',{anchor:'binary_sensor.fixture'}]]);assert.deepEqual(actual.events,['nav']);
  assert.deepEqual(actual.layouts,[{kind:'presence'},{kind:'metrics',readings:[lux,temp,hum]},
   {kind:'light',ids:['light.a','light.b']},{kind:'media',ids:['media_player.audio']},{kind:'climate',ids:['climate.thermostat']},{kind:'switch',ids:['switch.socket']},{kind:'scene',ids:['scene.saved']},
   {kind:'sensors',rows:sensors},{kind:'helpers',ids:['input_boolean.helper']},{kind:'mini'}]);
  assert.deepEqual(actual.actions,['light.a','light.b','media_player.audio','climate.thermostat','switch.socket','scene.saved','input_boolean.helper']);assert.deepEqual(data.readings,[temp,hum,lux]);
 });
 test(surface+' live zero Lux stays zero and an absent or unknown sample never reuses a number',async()=>{
  const lux={entity:'sensor.lux',kind:'illuminance',name:'Fenster',value:0,unit:'lx'};
  const samples=state=>({[lux.entity]:{entity_id:lux.entity,state,attributes:{device_class:lux.kind,unit_of_measurement:lux.unit}}});
  const data={zone:'Fixture',members:[member('light.a')],readings:[lux]};
  const actual=await fixture(data,{states:samples('0')});
  assert.deepEqual(actual.layouts.map(n=>n.kind),['metrics','light']);
  const value=actual.metrics[0].children[1];
  assert.equal(value.textContent,'0 lx');
  value.syncReading(samples('unknown'));assert.equal(value.textContent,'Unbekannt (HA)');
  value.syncReading(samples('12'));assert.equal(value.textContent,'12 lx');
  value.syncReading({});assert.equal(value.textContent,'Nicht bestätigt');
  value.syncReading(samples('unavailable'));assert.equal(value.textContent,'Nicht verfügbar');
  assert.deepEqual(actual.reads,[['workspace',{anchor:'binary_sensor.fixture'}]]);
  assert.deepEqual(actual.actions,['light.a']);
 });
 test(surface+' selected metric names use typed captions and one visible original source, not a second meaning for an unknown row',async()=>{
  const readings=[{entity:'sensor.lux',kind:'illuminance',name:'Fensterlicht',value:42,unit:'lx',reading_origin:'unique_assigned_light'},
    {entity:'sensor.temp',kind:'temperature',name:'Thermo 1',value:21.5,unit:'°C'},
    {entity:'sensor.hum',kind:'humidity',name:'Feuchte 1',value:55,unit:'%'},
    {entity:'sensor.cover',kind:'coverage',name:'Luxabdeckung',value:48,unit:'%',reading_origin:'unique_assigned_light'},
    {entity:'sensor.odd',kind:'temperature',name:'Andere Einheit',value:5,unit:'W'},
    {entity:'sensor.energy',kind:'energy',name:'Stromzähler',value:3,unit:'kWh'},
    {entity:'sensor.invalid',kind:'humidity',name:'Kein Wert',value:NaN,unit:'%'}];
  const actual=await fixture({zone:'Fixture',members:[],readings,sensors:{items:[],truncated:false}});
  assert.deepEqual(actual.metrics.map(card=>[card.children[0].children[1]?.textContent??card.children[0].textContent,card.children[2]?.textContent??null]),[
   ['Helligkeit','Messquelle: Fensterlicht'],['Temperatur','Messquelle: Thermo 1'],['Luftfeuchte','Messquelle: Feuchte 1'],
   ['Ausleuchtungsgrad · Ist','Messquelle: Luxabdeckung · Messwert, kein Sollwert'],['Andere Einheit',null],['Stromzähler',null]]);
  for(const [index,card] of actual.metrics.entries()){const heading=card.children[0],value=card.children[1];assert.equal(value.reading,readings[index]);if(index<4){assert.equal(heading.children[0].className,'ps-entity-glyph');assert.equal(heading.children[0].attrs['aria-hidden'],'true');assert.equal(value.glyphNode,heading.children[0]);}else assert.equal(value.glyphNode,undefined);}
  assert.deepEqual(actual.reads,[['workspace',{anchor:'binary_sensor.fixture'}]]);assert.deepEqual(actual.actions,[]);
 });
 test(surface+' direct readable automation assignments stay separate and passive, no invented configuration',async()=>{
  const rule=(entity,relation='assignment',label_ids=['zone_fixture'])=>({entity,relation,label_ids});
  const data={zone:'Fixture',members:[member('light.a'),member('input_boolean.helper')],readings:[],sensors:{items:[]},label_membership:{truncated:false,items:[rule('automation.fixture_z','shared_assignment'),rule('sensor.foreign'),rule('automation.fixture_a')]}};
  const actual=await fixture(data);assert.deepEqual(actual.layouts,[{kind:'light',ids:['light.a']},{kind:'rules',note:'Beim Abruf über HA-Labels der Zone zugeordnet. Regelaufbau und Ausführung hier nicht geprüft.',ids:['automation.fixture_a','automation.fixture_z']},{kind:'helpers',ids:['input_boolean.helper']}]);
  assert.deepEqual(actual.actions,['light.a','input_boolean.helper']);assert.deepEqual(actual.reads,[['workspace',{anchor:'binary_sensor.fixture'}]]);
  for(const items of [[rule('automation.fixture_a'),rule('automation.fixture_a')],[rule('automation.fixture_a','service_zone')],[rule('automation.fixture_a','assignment',[])],[rule('automation.invalid!')]]){
   assert.deepEqual((await fixture({...data,label_membership:{truncated:false,items}})).layouts.map(x=>x.kind),['light','helpers']);
  }
  assert.deepEqual((await fixture({...data,label_membership:{...data.label_membership,truncated:true}})).layouts.map(x=>x.kind),['light','helpers']);
  assert.deepEqual((await fixture(data,{retired:true})).layouts,[]);
 });
 test(surface+' no invented primary group, measurement or stale control',async()=>{
  const data={zone:'Nur Helfer',members:[member('input_boolean.helper')],readings:[],sensors:{items:[],truncated:false}};
  const actual=await fixture(data);assert.deepEqual(actual.layouts,[{kind:'helpers',ids:['input_boolean.helper']}]);assert.deepEqual(actual.actions,['input_boolean.helper']);
  const retired=await fixture(data,{retired:true});assert.deepEqual(retired.layouts,[]);assert.deepEqual(retired.actions,[]);assert.deepEqual(retired.reads,[['workspace',{anchor:'binary_sensor.fixture'}]]);
 });
}
