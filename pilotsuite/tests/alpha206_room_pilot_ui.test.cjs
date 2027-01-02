'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const web='../pilotsuite/web/';
const all=n=>[n,...n.children.flatMap(all)];
function dom(){
  let doc;
  class Node {
    constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.attributes={};this.ownerDocument=doc;this._text='';}
    get textContent(){return this._text+this.children.map(n=>n.textContent).join(' ');}
    set textContent(s){this._text=String(s);this.replaceChildren();}
    get isConnected(){return this===doc.root||!!this.parentElement?.isConnected;}
    setAttribute(k,v){this.attributes[k]=v;}
    append(...nodes){for(const node of nodes){node.parentElement=this;this.children.push(node);}}
    replaceChildren(){for(const n of this.children)n.parentElement=null;this.children=[];}
    querySelector(s){return this.querySelectorAll(s)[0]??null;}
    querySelectorAll(s){return all(this).filter(el=>s==='[data-room-pilot-nav]'?el.dataset.roomPilotNav!==undefined:s===el.tag);}
    focus(){doc.activeElement=this;}
  }
  doc={createElement:tag=>new Node(tag)};
  doc.root=new Node('main');return doc;
}
function fixture(){
  const scope={zone_id:'z',tag:'tag',revision:'current',snapshot_id:'current',anchor:'binary_sensor.native'};
  const s={zone_id:scope.zone_id,label_id:scope.tag,revision:scope.revision,snapshot_id:scope.snapshot_id};
  const rows=[],links=[],parts=new Map(),add=(eid,area,cls=null,reading={})=>{
    const hex=String(rows.length+1).padStart(32,'0'),member_id='registry:'+hex;
    const row={entity_id:eid,member_id,snapshot_id:scope.snapshot_id,domain:eid.split('.')[0],device_class:cls,label:eid};
    rows.push(row);links.push({member_id,entity_id:eid,registry_row:{id:hex},stock_member:{id:eid,...reading}});
    if(area)parts.set(row,area);return row;
  };
  const btemp=add('sensor.btemp','bath','temperature',{state:'23',numeric:23,unit:'°C'}),
    wtemp=add('sensor.wtemp','wc','temperature',{state:'21',numeric:21,unit:'°C'}),
    blux=add('sensor.blux','bath','illuminance',{state:'0',numeric:0,unit:'lx'}),
    motion=add('binary_sensor.bmotion','bath','motion',{state:'on'}),
    timer=add('timer.bdelay','bath',null,{state:'idle'}),
    bLight=add('light.blamp','bath',null,{state:'on'}),
    wLight=add('light.wlamp','wc',null,{state:'off'}),
    tech=add('sensor.technical','technical','temperature',{state:'31',numeric:31,unit:'°C'}),
    orphan=add('switch.unlocated',null,null,{state:'unknown'});
  const zone={scope,title:'Fiktive Zone',roomCandidate:true,programs:[],parts,discovery_areas:['bath','wc','technical'],
    input:{deviceContent:{entity_metadata:rows},scopeAliasInput:{preparation:{registry_member_links:links}}}};
  const blank={status:'open',member_id:null,entity_id:null,value:null,unit:null,coverage:null};
  const metric=(row,value,unit,coverage=null)=>({status:'reported',member_id:row.member_id,entity_id:row.entity_id,value,unit,coverage});
  const unknown={state:'unknown',member_id:null,source_ids:[],timer_id:null,coverage:'open'};
  const make=(area,name,entries,extra)=>({scope:{...s,area_id:area},name,member_ids:entries.map(x=>x.member_id),
    presence:{...unknown},temperature:blank,humidity:blank,lux:blank,programs:[],...extra});
  const projection={schema:1,scope:s,rooms:[
    make('bath','Bad',[btemp,blux,motion,timer,bLight],{temperature:metric(btemp,23,'°C',{reported:1,total:2}),lux:metric(blux,0,'lx')}),
    make('wc','Toilette',[wtemp,wLight],{temperature:metric(wtemp,21,'°C')})
  ],other_areas:[{scope:{...s,area_id:'technical'},name:'Weitere Fläche',role:'unconfirmed',possible_room:false,member_ids:[tech.member_id]}],
    shared_member_ids:[],unassigned_member_ids:[orphan.member_id],summary:{presence:{state:'on',native_state:'on',comparison_state:'unknown',mismatch:false},
    temperature:{reported:2,total:2,status:'reported',coverage_open:false,value:22,unit:'°C'},
    humidity:{reported:0,total:2,status:'open',coverage_open:false,value:null,unit:null},
    lights:{on:1,off:1,unknown:0,unclassified:0}}};
  return {zone,projection,s,rows,btemp,wtemp,motion,timer,bLight,wLight,tech,orphan};
}
async function mount(){
  const {mountRoomPilot,roomPilotEnabled,roomPilotReady,roomPilotOffered,roomPilotModule,missingRoomPilotSelection}=await import(web+'ha-room-pilot.mjs');
  const f=fixture(),doc=dom();let projection=f.projection;
  const panel=doc.root,ui=mountRoomPilot({panel,zone:f.zone,devices:[],project:()=>projection,
    visit:n=>{n.focus();return true;},format:v=>v.state});
  const select=key=>panel.querySelectorAll('[data-room-pilot-nav]').find(x=>x.dataset.roomPilotNav===key);
  const click=key=>select(key).onclick();
  return {...f,ui,doc,panel,select,click,set:x=>{projection=x;},roomPilotEnabled,roomPilotReady,roomPilotOffered,roomPilotModule,missingRoomPilotSelection};
}
test('Only explicit exact zone/tag selection activates one pilot; legacy aliases only read',async()=>{
  const f=await mount();assert.equal(f.roomPilotOffered(f.zone),true);
  assert.equal(f.roomPilotEnabled(f.zone,{}),false);
  assert.equal(f.roomPilotEnabled(f.zone,{roomPilot:{zone_id:'z',tag:'tag'}}),true);
  assert.equal(f.roomPilotEnabled(f.zone,{roomPilot:{zone_id:'z',tag:'other'}}),false);
  assert.equal(f.roomPilotModule('switches'),'presence');
  assert.equal(f.roomPilotModule('lux'),'sensors');
  assert.equal(f.roomPilotModule('unknown'),'overview');
});
test('Aggregate presence route and all local routes only render readings; exact room focus on return',async()=>{
  const f=await mount();assert.equal(f.ui.showOverall('presence'),true);
  assert.match(f.panel.textContent,/Anwesenheit gesamt/);
  assert.match(f.panel.textContent,/Sammelmeldung in HA · Belegt/);
  assert.match(f.panel.textContent,/Keine eigenen Quellen oder Parameter/);
  f.projection.summary.presence.comparison_state='off';f.projection.summary.presence.mismatch=true;f.ui.refresh();
  assert.doesNotMatch(f.panel.textContent,/Teilräume ·|Abweichung|Frei gemeldet/);
  assert.doesNotMatch(f.panel.textContent,/Raummeldungen unterscheiden sich/);
  assert.doesNotMatch(f.panel.textContent,/timer.bdelay|Nachlauf/);
  for(const tag of ['input','select','textarea','form'])assert.equal(f.panel.querySelectorAll(tag).length,0);
  f.click('tile:presence:bath');assert.match(f.panel.textContent,/Bad · Anwesenheit/);
  assert.match(f.panel.textContent,/binary_sensor.bmotion.*Rolle offen/);
  assert.doesNotMatch(f.panel.textContent,/sensor.wtemp/);
  f.click('room:wc');assert.match(f.panel.textContent,/Toilette · Anwesenheit/);
  assert.doesNotMatch(f.panel.textContent,/binary_sensor.bmotion/);
  f.click('total');assert.equal(f.doc.activeElement.dataset.roomPilotNav,'tile:presence:bath');
  assert.doesNotMatch(f.panel.textContent,/timer.bdelay/);
});
test('Native aggregate OFF with positively qualified native room ON shows only a discrepancy note',async()=>{
  const {roomPresenceNotice}=await import(web+'ha-room-pilot.mjs');
  const f=await mount();f.ui.showOverall('presence');
  f.projection.summary.presence={state:'off',native_state:'off',comparison_state:'on',mismatch:true};
  f.projection.rooms[0].presence={state:'on',member_id:f.motion.member_id,source_ids:[],timer_id:null,coverage:'reported',native_reference:true};
  f.ui.refresh();
  assert.match(f.panel.textContent,/Sammelmeldung in HA · Frei gemeldet/);
  assert.match(f.panel.textContent,/Zonen- und Raummeldungen unterscheiden sich · Ursache offen/);
  assert.doesNotMatch(f.panel.textContent,/Teilräume ·|Alle Räume frei|Sammelmeldung in HA · Belegt/);
  f.projection.rooms[0].presence.coverage='open';f.ui.refresh();
  assert.equal(roomPresenceNotice(f.projection),'');
  assert.doesNotMatch(f.panel.textContent,/Raummeldungen unterscheiden sich/);
});
test('Temperature is one per room, incomplete never displayed as mean, local Lux does not inherit',async()=>{
  const f=await mount();f.ui.showOverall('climate');
  assert.match(f.panel.textContent,/Ø 22 °C · 2\/2/);
  assert.match(f.panel.textContent,/Letzte HA-Werte · Messzeiten können abweichen/);
  assert.match(f.panel.textContent,/23 °C · 1\/2 Quellen/);
  f.projection.summary.temperature={reported:1,total:2,status:'partial',coverage_open:false,value:23,unit:'°C'};
  f.projection.rooms[1].temperature={...f.projection.rooms[1].temperature,status:'open',value:null,unit:null};
  f.ui.refresh();assert.match(f.panel.textContent,/Kein Gesamtmittel · 1\/2/);
  assert.doesNotMatch(f.panel.textContent,/Ø 23/);
  f.ui.showOverall('sensors');f.click('tile:sensors:wc');
  assert.match(f.panel.textContent,/Lokale Helligkeit · Keine belegte Messung/);
  assert.doesNotMatch(f.panel.textContent,/sensor.blux/);
});
test('A snapshot-only revision retires old metric coverage without losing the admitted room focus',async()=>{
  const f=await mount();f.ui.showOverall('climate');
  assert.match(f.panel.textContent,/Ø 22 °C · 2\/2/);
  f.projection.metrics_current=false;
  for(const r of f.projection.rooms)for(const kind of ['temperature','humidity','lux'])r[kind]={...r[kind],stale:true,coverage:null};
  f.projection.summary.temperature={reported:null,total:2,status:'open',coverage_open:true,value:null,unit:null};
  f.ui.refresh();
  assert.match(f.panel.textContent,/Raumwert-Abdeckung nicht mehr verifiziert/);
  assert.match(f.panel.textContent,/Bad · 23 °C · Nicht neu verifiziert/);
  assert.doesNotMatch(f.panel.textContent,/Ø|2\/2/);
  f.click('tile:climate:bath');assert.match(f.panel.textContent,/Bad · Raumklima/);
  assert.match(f.panel.textContent,/Lokale Temperatur · 23 °C · Nicht neu verifiziert/);
  assert.doesNotMatch(f.panel.textContent,/2\/2/);
});
test('Technical and unassigned registry-only inventory separate; no inferred room or rule',async()=>{
  const f=await mount();f.ui.showOverall('overview');
  assert.match(f.panel.textContent,/Weitere Fläche · Raumrolle offen/);
  assert.match(f.panel.textContent,/switch.unlocated.*Offen/);
  assert.equal(f.select('room:technical'),undefined);
  assert.equal(f.ui.qualify({...f.s,area_id:'technical'}),false);
  assert.equal(f.ui.qualify({...f.s,area_id:'bath',snapshot_id:'old'}),false);
});
test('Missing or inconsistent projection locks selected UI; no write fallback on legacy draw',async()=>{
  const f=await mount();f.ui.showOverall('presence');f.click('tile:presence:bath');
  f.set(null);f.ui.refresh();assert.match(f.panel.textContent,/Zuordnung offen/);
  assert.equal(f.ui.showOverall('presence'),false);
  assert.equal(f.ui.qualify({...f.s,area_id:'bath'}),false);
  f.set(f.projection);f.ui.showOverall('overview');f.projection.rooms[1].member_ids.push(f.bLight.member_id);
  f.ui.refresh();assert.match(f.panel.textContent,/Zuordnung offen/);
  assert.equal(f.panel.querySelectorAll('input').length,0);
});
test('Read-only adapter has no writer imports; active aggregate legacy entry short-circuits before setup',()=>{
 const src=fs.readFileSync(path.resolve(__dirname,web,'ha-room-pilot.mjs'),'utf8');
 assert.doesNotMatch(src,/\b(exchange|fetch|openQuick|serviceRequest|bindZoneHelpers)\s*\(/);
 const controls=fs.readFileSync(path.resolve(__dirname,web,'ha-zone-controls.mjs'),'utf8');
 const draw=controls.slice(controls.indexOf('function draw(id,move=false'),controls.indexOf('function draw(id,move=false')+1600);
 assert.match(draw,/if\(roomPilotEnabled\(zone,preferences\)\)/);
 assert.match(draw,/roomPilot.showOverall\(id,move\)/);
 assert.match(draw,/return;[\s\S]*closeRun/);
});

test('Quarantine is not Ready: server marker, pending and stale dashboard never show independent active room projection',async()=>{
  const f=await mount();f.zone.roomPilot=true;
  assert.equal(f.roomPilotEnabled(f.zone,{}),true);assert.equal(f.roomPilotReady(f.zone,{}),false);
  f.zone.roomPilot=false;
  const pending={roomPilotPending:{zone_id:'z',tag:'tag'}};
  assert.equal(f.roomPilotEnabled(f.zone,pending),true);assert.equal(f.roomPilotReady(f.zone,pending),false);
  const dashboard={scope:{...f.s},ref:'r',panel:{rooms:[]}};f.zone.roomDashboard=dashboard;
  const preferences={roomPilot:{zone_id:'z',tag:'tag'},roomPilotBinding:{zone:f.zone,ref:'r',dashboard}};
  assert.equal(f.roomPilotReady(f.zone,preferences),true);
  assert.equal(f.roomPilotReady({...f.zone},preferences),false);
  assert.equal(f.roomPilotReady(f.zone,{...preferences,...pending}),false);
  dashboard.scope.snapshot_id='stale';
  assert.equal(f.roomPilotReady(f.zone,preferences),false);
});

test('Recovery only for one exactly known absent scope with current zones; no fresh discovery of a removed identifier',async()=>{
  const f=await mount(),old={zone_id:'old',tag:'previous'};
  assert.equal(f.missingRoomPilotSelection([f.zone],{}),null);
  assert.equal(f.missingRoomPilotSelection([],{roomPilot:old}),null);
  assert.equal(f.missingRoomPilotSelection([f.zone],{roomPilot:{zone_id:'z',tag:'tag'}}),null);
  assert.equal(f.missingRoomPilotSelection([f.zone],{roomPilot:old,roomPilotPending:{...old,busy:true}}),null);
  assert.equal(f.missingRoomPilotSelection([f.zone],{roomPilot:old,roomPilotPending:{zone_id:'other',tag:'other'}}),null);
  assert.deepEqual(f.missingRoomPilotSelection([f.zone],{roomPilot:old,roomPilotPending:{...old,busy:false}}),old);
});
