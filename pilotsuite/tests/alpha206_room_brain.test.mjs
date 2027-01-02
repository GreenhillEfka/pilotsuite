import test from 'node:test';
import assert from 'node:assert/strict';
import {brainRoomChoices,brainRoomReading} from '../pilotsuite/web/brain-scene-renderer.mjs';
const scope={zone_id:'z',snapshot_id:'s',revision:'r',label_id:'tag'};
const fixture=()=>{
  const proj={schema:1,scope,rooms:[
    {scope:{...scope,area_id:'bad'},name:'Bad',member_ids:['t1','l1'],presence:{state:'on',coverage:'reported',native_reference:true},
      temperature:{status:'reported',unit:'°C',value:20,entity_id:'sensor.room_a',coverage:{reported:1,total:2}},
      humidity:{status:'reported',unit:'%',value:55},lux:{status:'reported',unit:'lx',value:0}},
    {scope:{...scope,area_id:'wc'},name:'WC',member_ids:['t2','l2'],presence:{state:'off',coverage:'reported',native_reference:true},
      temperature:{status:'reported',unit:'°C',value:24,entity_id:'sensor.room_b'},humidity:{status:'open'},lux:{status:'open'}}],
    other_areas:[{scope:{...scope,area_id:'areaX'},name:'Bereich X',member_ids:['x'],role:'unconfirmed',possible_room:false}],
    shared_member_ids:['p'],unassigned_member_ids:['a'],
    summary:{presence:{state:'off',native_state:'off',comparison_state:'on',mismatch:true},
      temperature:{reported:2,total:2,status:'reported',unit:'°C',value:22,coverage_open:false}}};
  const rows=new Map(['t1','l1','t2','l2','x','p','a'].map(member_id=>[member_id,{member_id,snapshot_id:'s'}]));
  const positions=[...rows.keys()].map(member_id=>({member_id}));
  return {proj,rows,positions,read:()=>brainRoomChoices(proj,scope,rows,positions)};
};
test('Room focus is an exact partition and only maps placed native IDs, not cluster points',()=>{
  const f=fixture();f.positions.pop();const v=f.read();
  assert.deepEqual([...v.choices.keys()],['area:bad','area:wc','open-area:areaX','shared','unassigned']);
  assert.deepEqual([...v.choices.get('area:bad').ids],['t1','l1']);
  assert.deepEqual([...v.choices.get('area:wc').ids],['t2','l2']);
  assert.deepEqual([...v.choices.get('shared').ids],['p']);
  assert.equal(v.choices.get('unassigned').count,1);
  assert.equal(v.choices.get('unassigned').ids.size,0,'unplaced native entity does not manufacture a point');
  assert.equal(v.choices.get('open-area:areaX').room,null,'unconfirmed Area is never a configuration room');
});
test('Uses only actual native zone presence, room readings and representative weighted summary supplied by DTO',()=>{
  const v=fixture().read();
  assert.match(brainRoomReading(v),/^Zone frei gemeldet \(nativer Sammelzustand\) · Ø 22 °C · 2\/2/);
  assert.match(brainRoomReading(v),/Bad 1\/2 Messstellen/);
  assert.match(brainRoomReading(v),/Letzte HA-Werte · Messzeiten können abweichen/);
  assert.doesNotMatch(brainRoomReading(v),/Raumvergleich|Abweichung|Vergleich/);
  assert.match(brainRoomReading(v),/Zonen- und Raummeldungen unterscheiden sich · Ursache offen/);
  assert.match(brainRoomReading(v,'area:bad'),/^Belegt · 20 °C · 1\/2 Messstellen · 55 % Feuchte · 0 lx$/);
  assert.match(brainRoomReading(v,'area:wc'),/^Frei gemeldet · 24 °C · Feuchte offen · Helligkeit offen$/);
  assert.match(brainRoomReading(v,'open-area:areaX'),/Raumrolle nicht bestätigt/);
});
test('Missing/possibly extra room coverage remains explicit without recomputing a mean',()=>{
  const f=fixture();f.proj.rooms[1].temperature={status:'open'};
  f.proj.other_areas[0].possible_room=true;
  f.proj.summary.temperature={reported:1,total:2,status:'partial',unit:'°C',value:20,coverage_open:true};
  const v=f.read();
  assert.match(brainRoomReading(v),/Teilwert 20 °C · 1\/2 · Offen: WC/);
  assert.match(brainRoomReading(v),/Raumabdeckung offen: Bereich X/);
  assert.match(brainRoomReading(v),/Belegt: Bad \(sensor.room_a\)/);
  assert.doesNotMatch(brainRoomReading(v),/Belegt:.*sensor.room_b|Ø/);
  assert.equal(brainRoomReading(v,'area:unknown'),'Raumfokus nicht mehr bestätigt');
});
test('Reported rooms with open coverage still cannot become a whole-zone mean',()=>{
  const f=fixture();f.proj.summary.temperature.coverage_open=true;
  const reading=brainRoomReading(f.read());
  assert.match(reading,/Teilwert 22 °C · 2\/2/);
  assert.match(reading,/Belegt: Bad \(sensor.room_a\), WC \(sensor.room_b\)/);
  assert.doesNotMatch(reading,/Ø/);
  assert.match(reading,/Letzte HA-Werte · Messzeiten können abweichen/);
  f.proj.summary.temperature.reported=1;
  assert.match(brainRoomReading(f.read()),/Temperatur offen/);
  assert.doesNotMatch(brainRoomReading(f.read()),/Ø|Teilwert/);
});
test('Unstreamed snapshot revision withdraws whole-room coverage but not native presence',()=>{
  const f=fixture();f.proj.metrics_current=false;
  f.proj.summary.temperature={reported:null,total:2,status:'open',value:null,unit:null,coverage_open:true};
  for(const r of f.proj.rooms)r.temperature={...r.temperature,coverage:null,stale:true};
  const v=f.read(),summary=brainRoomReading(v);
  assert.match(summary,/Zone frei gemeldet \(nativer Sammelzustand\) · Raumwert-Abdeckung nicht mehr verifiziert/);
  assert.doesNotMatch(summary,/Ø|Teilwert|2\/2/);
  assert.match(brainRoomReading(v,'area:bad'),/Belegt · 20 °C.*Nicht neu verifizierte Messwerte/);
});
test('A single room uses exactly its reference; no additional synthetic point',()=>{
  const f=fixture();const removed=f.proj.rooms.pop();
  f.proj.unassigned_member_ids.push(...removed.member_ids);
  f.proj.summary.temperature={reported:1,total:1,status:'reported',unit:'°C',value:20,coverage_open:false};
  const v=f.read();
  assert.match(brainRoomReading(v),/· 20 °C · 1\/1/);assert.doesNotMatch(brainRoomReading(v),/Ø/);
  assert.equal([...v.choices.values()].reduce((n,c)=>n+c.ids.size,0),f.positions.length);
});
test('Mixed snapshot, duplicate membership, foreign member or duplicate/foreign Area fail closed',()=>{
  for(const damage of [
    f=>f.proj.scope={...scope,snapshot_id:'old'},
    f=>f.proj.rooms[1].scope={...scope,revision:'old',area_id:'wc'},
    f=>f.proj.rooms[1].member_ids.push('l1'),
    f=>f.proj.shared_member_ids.push('foreign'),
    f=>f.proj.shared_member_ids.pop(),
    f=>f.proj.other_areas[0].scope.area_id='wc',
    f=>f.proj.other_areas[0].role='room',
    f=>f.rows.set('l1',{member_id:'l1',snapshot_id:'old'}),
    f=>f.positions.push({member_id:'invented'})
  ]){const f=fixture();damage(f);assert.equal(f.read(),null);}
});

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {renderBrainScene3D,connectBrainRules,captureBrainView,restoreBrainView,refreshBrainReadings} from '../pilotsuite/web/brain-scene-renderer.mjs';
import {BRAIN_DESIGN_MESH} from '../pilotsuite/web/brain-semantic-mesh.mjs';
import {makeBrainGLProtocolFixture} from './new_domain/brain-scene-renderer.test.mjs';

test('Existing renderer: both surfaces share exact room focus, native card identity, current readings and stable camera',async t=>{
  const f=fixture(),scope3={zone_id:'z',snapshot_id:'s',revision:'r'};
  const geometry=BRAIN_DESIGN_MESH.slots[0].geometry,rows=new Map();
  for(const [member_id,domain] of [['t1','sensor'],['l1','light'],['t2','sensor'],['l2','light'],['x','switch'],['p','media_player'],['a','automation']]){
    rows.set(member_id,{...f.rows.get(member_id),domain,entity_id:domain+'.'+member_id,label:member_id,status:'Gemeldet',state:'on'});
  }
  const members=[],memberships=[],placements=[];
  for(const member_id of rows.keys()){
    const membership={id:member_id,basis:['direct']};
    memberships.push(membership);members.push({id:member_id,snapshot_id:'s',memberships:[{...scope3,basis:membership.basis}]});
    placements.push({member_id,membership,position_status:'supplied',position:geometry.center});
  }
  const scene={schema:'pilotsuite.passive-brain-scene/1',snapshot_id:'s',members,
    zones:[{scope:scope3,zone:{...scope3,memberships},geometry,geometry_status:'supplied',placements}]};
  const gl=makeBrainGLProtocolFixture(assert),calls=[];
  t.mock.method(globalThis,'fetch',async url=>{
    const file=path.basename(url.pathname);
    assert.match(file,/^brain-anatomy-(?:indices-v1\.bin|vertices-v1\.bin|segments-v1\.json)$/);
    return new Response(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)),'../pilotsuite/web/app-panel',file)));
  });
  const doc={documentElement:{dataset:{brainAtlas:'anatomy-v1'}},defaultView:{Event,requestAnimationFrame:f=>{f();return 1;},cancelAnimationFrame(){}},createElement:tag=>Object.assign(new Element(),{tag})};
  class Element extends EventTarget{
    children=[];style={setProperty(){}};dataset={};attrs={};value='';isConnected=true;
    set textContent(s){this.children=[];this.own=String(s);}get textContent(){return (this.own??'')+this.children.map(n=>n.textContent).join('');}
    get lastElementChild(){return this.children.at(-1);}
    append(...items){for(const i of items){i.parentElement=this;this.children.push(i);}}
    replaceChildren(...items){this.children=[];this.own='';this.append(...items);}
    remove(){this.parentElement.children=this.parentElement.children.filter(i=>i!==this);}
    removeAttribute(k){delete this.attrs[k];}
    setAttribute(k,v){this.attrs[k]=v;}
    scrollIntoView(){}
    getBoundingClientRect(){return {width:393,height:270,left:0,top:0};}
    getContext(type){if(type==='webgl')return gl;return {clearRect(){},drawImage(){},beginPath(){},arc(){},moveTo(){},lineTo(){},fill(){},stroke(){},fillRect(){},save(){},restore(){},translate(){},scale(){},closePath(){},strokeRect(){}};}
    emit(type,args={}){this.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),args));}
    focus(){doc.activeElement=this;this.emit('focus');}
  }
  const target=rows.get('l1'),rule=rows.get('a'),program={row:rule};
  const item={id:rule.entity_id,member:rule.member_id,row:rule,state:'on',program,revision:'a'.repeat(64),refs:[target],samples:new Map([[target,{id:target.entity_id,state:'on'}]]),
    activeEffects:[{program,target,source_member_id:'t2'}]};
  const out=renderBrainScene3D(doc,scene,{selectedScope:scope3,reducedMotion:true});
  t.after(()=>out.dispose());
  const host=new Element(),walk=n=>[n,...n.children.flatMap(walk)],find=(n,cls)=>walk(n).find(e=>e.className===cls);
  let live=f.proj;
  const refresh=connectBrainRules(out.element,null,new Map(),rows,null,new Map([['z',[item]]]),null,{
    host,devices:[],zonePresence:()=>live?.summary.presence.state??'unknown',
    roomProjection:()=>live,original:member=>calls.push(['original',member]),
    openRoomModule:(scope,module)=>calls.push(['module',scope.area_id,module]),visit:(id)=>calls.push(['card',id])});
  await new Promise(resolve=>out.element.addEventListener('ps-atlas-ready',resolve,{once:true}));
  const main=out.element,room=find(host,'ps-brain-room-select'),select=find(host,'ps-segment-select');
  const selectRoom=(key)=>{room.value=key;room.emit('change');};
  const options=()=>select.children.map(n=>n.value).filter(Boolean).sort();
  assert.ok(room);
  selectRoom('area:bad');assert.deepEqual(options(),['l1','t1']);
  const shape=walk(main).find(e=>e.attrs['data-shape-id']);shape.emit('click');
  const mainRoom=find(main,'ps-brain-room-select');
  assert.equal(mainRoom.value,'area:bad');
  const visible=()=>walk(main).filter(e=>e.attrs['data-brain-member']&&!e.hidden).map(e=>e.attrs['data-brain-member']).sort();
  assert.deepEqual(visible(),['l1','t1']);
  assert.match(find(host,'ps-brain-room-outside').textContent,/Belegter Wirkungspfad.*außerhalb/);
  const reading=find(host,'ps-brain-room-status'),view=captureBrainView(main);
  live.rooms[0].temperature.value=21;
  assert.ok(refreshBrainReadings(main,new Map([['t1',{metric:true,state:'21',text:'21 °C'}]])));
  assert.match(reading.textContent,/21 °C/);assert.deepEqual(captureBrainView(main),view);
  item.activeEffects=[];refresh(new Map(),new Map(),false,true);
  assert.equal(find(host,'ps-brain-room-outside').hidden,true);
  // Native room navigation never requests a rule edit, helper write or action.
  walk(host).find(e=>e.textContent==='Raum-Anwesenheit ansehen'&&e.tag==='button').emit('click');
  assert.deepEqual(calls,[['module','bad','presence']]);
  select.value='l1';select.emit('change');
  const native=walk(host).find(e=>e.dataset.originalLaunch!==undefined);
  assert.ok(native);native.onclick();
  assert.deepEqual(calls,[['module','bad','presence'],['original','l1']]);
  selectRoom('shared');assert.deepEqual(options(),['p']);assert.deepEqual(visible(),['p']);
  native.onclick();assert.deepEqual(calls,[['module','bad','presence'],['original','l1']]);
  selectRoom('open-area:areaX');assert.deepEqual(options(),['x']);
  assert.equal(walk(host).find(e=>e.textContent==='Raum-Anwesenheit ansehen'&&e.tag==='button').hidden,true);
  selectRoom('area:wc');assert.deepEqual(options(),['l2','t2']);
  find(main,'ps-brain-room-select').value='area:bad';find(main,'ps-brain-room-select').emit('change');
  assert.deepEqual(options(),['l1','t1']);
  // Native scope focus and type filter are independent intersection.
  walk(main).find(e=>e.dataset.kind==='light').emit('click');assert.deepEqual(options(),['l1']);assert.deepEqual(visible(),['l1']);
  walk(main).find(e=>e.dataset.kind==='all').emit('click');assert.deepEqual(options(),['l1','t1']);
  assert.ok(restoreBrainView(main,view));assert.deepEqual(options(),['l1','t1']);
  live=null;refresh(new Map(),new Map(),false,true);
  assert.deepEqual(options(),[]);assert.deepEqual(visible(),[]);
  assert.equal(room.disabled,true);assert.match(reading.textContent,/nicht bestätigt/);
  assert.equal(restoreBrainView(main,view),false);
  assert.deepEqual(calls,[['module','bad','presence'],['original','l1']]);
});
