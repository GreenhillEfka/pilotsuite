import assert from 'node:assert/strict';
import test from 'node:test';
import {prepareHaZones,collectHaZones,acceptReadings} from '../../pilotsuite/web/ha-zone-data.mjs';
import {makeStockPresentationDocument} from './independent-selected-stock-apprequests.test.mjs';
import planner from '../../pilotsuite/web/native-habitus-layout.js';
import {composeSelectedStockZonePane,composeSelectedStockHistory} from '../../pilotsuite/web/stock-selected-zone-pane.mjs';
import {mountPilotSuitePresentation} from '../../pilotsuite/web/passive-presentation-entry.mjs';
const marker='habitus_zone';
function fixture(){
  const labels=[marker,'a','b'].map(label_id=>({label_id,name:label_id==='a'?'Flur':'Raum B'}));
  const entities=[],states=[],areas=[{area_id:'entry',temperature_entity_id:'sensor.temp',humidity_entity_id:'sensor.rh'}];
  const devices=[{id:'dev',name:'Thermometer',area_id:'entry'}];
  function add(entity_id,labels,state,attributes={},area_id='entry'){
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,labels,area_id,hidden_by:null,disabled_by:null,unique_id:'private-raw-id'});
    states.push({entity_id,state,attributes:{...attributes,discard:'private-raw-data'},last_updated:'2026-01-02T03:04:05Z'});
  }
  add('binary_sensor.a',[marker,'a'],'off',{device_class:'occupancy'});
  add('binary_sensor.b',[marker,'b'],'unknown',{device_class:'occupancy'},'second');
  add('sensor.temp',['a'],'0',{device_class:'temperature',unit_of_measurement:'°C'},null);
  entities.at(-1).device_id='dev';
  add('sensor.rh',['a'],'54.2',{device_class:'humidity',unit_of_measurement:'%'});
  add('light.common',['a','b'],'on',{friendly_name:'Wand',brightness:1});
  add('sensor.extra',[],'private-state');
  return {labels,entities,areas,devices,states};
}
import {roomSummary} from '../../pilotsuite/web/ha-zone-controls.mjs';
const prepare=(f=fixture())=>prepareHaZones(f,'read-1');
const compose=(zone,doc=makeStockPresentationDocument())=>composeSelectedStockZonePane(doc,zone.input,
  {plan:planner.plan,stockSnapshotText:m=>m.state});
test('existing HA labels, shared light, current HA area references and zero reach the actual pane',()=>{
  const {zones:[a,b]}=prepare();
  assert.equal(a.name,'Flur');
  assert.equal(b.input.scopeAliasInput.preparation.stock_zone.members.length,1);
  assert.doesNotMatch(JSON.stringify([a,b]),/private-|sensor\.extra/);
  const out=compose(a);
  assert.equal(out.status,'assembled');
  assert.equal(out.device_content_status,'included');
  const p=out.appView.zoneViews[0].projection;
  assert.equal(p.area_measurements.bindings.temperature.report_status,'reported');
  assert.equal(p.area_measurements.bindings.relative_humidity.report_status,'reported');
  assert.equal(p.members.find(m=>m.unit==='°C').numeric,0);
  assert.deepEqual(roomSummary(a,out.appView.houseState),['0 °C','54.2 %']);
  assert.deepEqual(roomSummary(b,out.appView.houseState),[]);
  assert.deepEqual(roomSummary(a,{...out.appView.houseState,snapshot_id:'other'}),[]);
  assert.equal(p.members.find(m=>m.state==='on').brightnessPct,1);
  assert.equal(p.members[0].reported_at,'2026-01-02T03:04:05Z');
});
test('uncertain state, invalid units and foreign area are never room readings',()=>{
  for(const field of ['restored','assumed_state'])for(const value of [true,null,0,'']){
    const f=fixture();f.states[2].attributes[field]=value;
    assert.equal(compose(prepare(f).zones[0]).appView.zoneViews[0].projection.area_measurements.bindings.temperature.report_status,'not_supplied');
  }
  const f=fixture();f.states[2].attributes.unit_of_measurement='W';f.entities[3].area_id='other';
  const b=compose(prepare(f).zones[0]).appView.zoneViews[0].projection.area_measurements.bindings;
  assert.equal(b.temperature.report_status,'invalid');assert.equal(b.relative_humidity.configuration_status,'unresolved');
});
test('invisible, missing, unregistered and ambiguous HA memberships never widen a zone',()=>{
  const f=fixture();f.entities[2].hidden_by='user';f.entities[3].disabled_by='integration';f.states.splice(4,1);
  assert.equal(prepare(f).zones[0].input.deviceContent.entity_metadata.length,0);
  f.entities[0].labels.push('b');assert.equal(prepare(f).zones.length,0);
  f.labels.shift();assert.equal(prepare(f).reason,'marker_missing');
  f.entities[2].id=f.entities[1].id;assert.throws(()=>prepare(f),/IDENTITY/);
});
test('one fixed read, no stale delivery after a change of user or view',async()=>{
  for(const lose of [false,true]){
    const calls=[];let current=true;
    const work=collectHaZones(async path=>{
      calls.push(path);
      if(lose)current=false;
      return {status:'supplied',marker,rows:fixture()};
    },()=>current,'read-1');
    if(lose)await assert.rejects(work,/EXPIRED/);else assert.equal((await work).zones.length,2);
    assert.deepEqual(calls,['./snapshot']);
  }
});
test('one mounted House and Brain use exactly one snapshot for A → B → A',()=>{
  const {zones}=prepare(),d=makeStockPresentationDocument(),root=d.createElement('main');
  d.body.append(root);d.activeElement=d.body;
  const handle=mountPilotSuitePresentation(root);
  const view_id='selected-stock-zone-pane';
  handle.bindPresentationInputs({view_id,plan:planner.plan,stockSnapshotText:m=>m.state});
  let generation=0;
  for(const pick of [0,1,0]){
    const z=zones[pick],context={view_id,...z.scope,...z.input.layout};generation++;
    assert.equal(handle.select({generation,context}).status,'selected');
    const otherZoneViews=[compose(zones[1-pick],d).appView.zoneViews[0]];
    const out=handle.deliver({delivery:{generation,context,input:{...z.input,otherZoneViews}}});
    assert.equal(out.status,'mounted');assert.equal(out.presentation.status,'presented');
    assert.equal(out.presentation.brainScene.zones.length,2);
    assert.equal(out.result.appView.houseState.members.find(m=>m.memberships.length===2).report.value.state,'on');
    assert.equal(out.result.appView.zoneViews[0].projection.zone_id,z.scope.zone_id);
  }
  handle.release();
});

import {BRAIN_DESIGN_MESH} from '../../pilotsuite/web/brain-semantic-mesh.mjs';
import {startHaPresentation,designFor,zoneEvidence,bindStyx,editLayout} from '../../pilotsuite/web/ha-presentation.mjs';

function ui(request,setup){
  const doc=makeStockPresentationDocument();
  const element=tag=>{
    const e=doc.createElement(tag),events=new EventTarget();
    e.addEventListener=events.addEventListener.bind(events);
    e.dispatchEvent=events.dispatchEvent.bind(events);
    doc.body.append(e);return e;
  };
  doc.addEventListener=()=>{};doc.activeElement=doc.body;
  const nodes={root:element('main'),status:element('p'),picker:element('select'),connect:element('form'),
    disconnect:element('button'),refresh:element('button')};
  setup?.(nodes);
  const app=startHaPresentation({...nodes,request,plan:planner.plan});
  return {app,...nodes};
}
test('real entry connects a received snapshot to the existing house, picker and selected pane',async()=>{
  let reads=0;
  const t=ui(async()=>{reads++;return {status:'supplied',marker,rows:fixture()};});
  await t.app.ready;
  assert.equal(t.root.hidden,false,t.status.textContent);
  assert.match(t.root.textContent,/Zone Flur/);assert.match(t.root.textContent,/Wand/);
  assert.equal(t.picker.children.length,2);
  assert.match(t.root.textContent,/0 °C/);
  assert.match(t.root.textContent,/Ein · 1 %/);
  for(const [i,name] of [[1,'Raum B'],[0,'Flur']]){
    t.picker.value=t.picker.children[i].value;t.picker.dispatchEvent(new Event('change'));
    assert.ok(t.status.textContent.includes(name),t.status.textContent);
  }
  assert.equal(reads,1);
  t.app.stop();assert.equal(t.root.textContent,'');
});
test('revocation clears a previously shown user snapshot; a late response never reopens it',async()=>{
  let next=0,release;
  const t=ui(async()=>{
    next++;
    if(next===2)await new Promise(r=>{release=r;});
    if(next===3)throw new Error('approval_required');
    return {status:'supplied',marker,rows:fixture()};
  });
  await t.app.ready;
  assert.ok(t.root.textContent.includes('Flur'));
  const delayed=t.app.refresh();await t.app.refresh();release();await delayed;
  assert.equal(t.root.textContent,'');assert.equal(t.root.hidden,true);
  assert.equal(t.connect.hidden,false);assert.equal(t.picker.children.length,0);
  t.app.stop();
});
test('exactly thirteen admitted labels map to thirteen distinct symbolic slots, never to physical positions',()=>{
  const f=fixture();
  for(let i=2;i<13;i++){
    const label_id='z'+i,entity_id='binary_sensor.z'+i;
    f.labels.push({label_id,name:label_id});
    f.entities.push({...f.entities[1],id:(i+50).toString(16).padStart(32,'0'),labels:[marker,label_id],entity_id});
    f.states.push({...f.states[1],entity_id});
  }
  const input=prepare(f);
  assert.equal(designFor(input),null);
  input.slots=input.zones.map(({scope},i)=>({zone_id:scope.zone_id,label_id:scope.tag,
    shape_id:BRAIN_DESIGN_MESH.slots[i].shape_id}));
  const layout=designFor(input);
  assert.equal(new Set(layout.zones.map(z=>z.geometry.shape_id)).size,13);
  assert.equal(layout.zones.some(z=>'placements'in z),false);
  assert.deepEqual(designFor({...input,zones:input.zones.slice().reverse()}),layout);
  assert.equal(designFor({...input,excluded:1,slots:[]}),null);
  assert.deepEqual(designFor({...input,excluded:1}),layout);
  assert.equal(designFor(prepare()),null);
});

import {selectedMeasurement,memberTools} from '../../pilotsuite/web/ha-member.mjs';

function historySelection(){
  const z=prepare().zones[0];
  const member=z.input.deviceContent.entity_metadata.find(e=>e.entity_id==='sensor.temp').member_id;
  const reply={status:'history',entity_id:'sensor.temp',unit:'°C',window:{start_us:1000000,end_us:7201000000},
    samples:[{timestamp_us:1000000,value:0,unit:'°C',status:'recorded'},
      {timestamp_us:2000000,value:null,unit:null,status:'unavailable'},
      {timestamp_us:3000000,value:2,unit:'°C',status:'recorded'}]};
  return {z,member,reply};
}
test('one selected numeric member gets one figure below its current reading, preserving a zero and a real gap',()=>{
  const {z,member,reply}=historySelection();
  const doc=makeStockPresentationDocument();
  doc.createElementNS=function(ns,tag){const el=this.createElement(tag);el.namespaceURI=ns;return el;};
  const out=compose({...z,input:selectedMeasurement(z,member,reply)},doc);
  assert.equal(out.status,'assembled');
  assert.equal(out.device_content_status,'included');
  const reports=out.appView.historyProjections.entries;
  assert.equal(reports.length,1);
  const measure=reports[0].result;
  assert.deepEqual(measure.points.map(p=>p.value),[0,2]);
  assert.equal(measure.segments.length,2);
  const walk=node=>[node,...[...node.children].flatMap(walk)];
  const figures=walk(out.assembly.element).filter(e=>e.className==='ps-device-inventory__history');
  assert.equal(figures.length,1);
  assert.equal(figures[0].parentNode.getAttribute('data-member-id'),member);
  assert.equal(figures[0].parentNode.children.at(-1),figures[0]);
  assert.equal(figures[0].getAttribute('data-history-request-id'),reports[0].request_id);
  assert.equal(z.input.appRequests,undefined);
});
test('Recorder inserts only one checked figure in the existing card and updates the same Styx preview',async()=>{
  const {z,member,reply}=historySelection();
  const doc=makeStockPresentationDocument();
  doc.createElementNS=(ns,tag)=>Object.assign(doc.createElement(tag),{namespaceURI:ns});
  const mounted=compose(z,doc),root=mounted.assembly.element,area=doc.createElement('details');
  doc.body.append(root,area);
  doc.getElementById=id=>id==='ps-styx'?area:null;
  let current=true,release;
  const view={layout_ref:'view'},active=()=>current;
  const note=bindStyx(doc,z,mounted.appView,view.layout_ref,active);
  note('context','Vorhandener Hinweis');
  const preview=area.children.find(e=>e.tagName==='pre'),question=area.children.find(e=>e.tagName==='textarea');
  question.value='Was meldet der Raum?';
  const cards=doc.created.filter(e=>e.className==='ps-device-inventory__member-row');
  const card=cards.find(e=>e.getAttribute('data-member-id')===member);
  for(const row of cards)row.querySelector=()=>null;
  root.querySelectorAll=()=>cards;
  const back=doc.createElement('button');
  card.append(back);
  const calls=[],start=doc.created.length;
  const tools=memberTools(root,z,view,active,async (fields,opener,valid)=>{
    calls.push(fields.entity_id);
    const answer=await new Promise(resolve=>{release=resolve;});
    if(!valid())return;
    return composeSelectedStockHistory(doc,selectedMeasurement(z,fields.member_id,answer),{
      plan:()=>assert.fail('A history request cannot lay out a second zone'),stockSnapshotText:m=>m.state});
  },note.history);
  const opener=tools.get(member),figures=()=>card.children.filter(e=>e.className==='ps-device-inventory__history');
  const pending=opener.onclick();
  await opener.onclick();
  assert.deepEqual(calls,['sensor.temp']);
  release(reply);await pending;
  assert.equal(doc.activeElement,opener);
  assert.equal(opener.getAttribute('aria-busy'),'false');
  assert.ok(card.contains(back)&&back.isConnected);
  assert.equal(figures().length,1);
  assert.equal(figures()[0].getAttribute('data-history-request-id'),'history:'+member);
  assert.match(preview.textContent,/Vorhandener Hinweis/);
  assert.match(preview.textContent,/aktuell 0 °C.*gemeldet/);
  assert.match(preview.textContent,/Recorder · 2 Stunden.*2 °C.*1 Lückenmeldung/);
  assert.equal(question.value,'Was meldet der Raum?');
  const initialFigure=figures()[0];
  const sample={entity_id:'sensor.temp',member_id:member,device_id:'dev',
    attributes:{device_class:'temperature',unit_of_measurement:'°C'}};
  for(const [sec,state,now] of [[6,'23.5','23.5 °C'],[7,'unavailable','Nicht verfügbar'],[8,'0','0 °C']]){
    assert.equal(acceptReadings([z],[{...sample,state,last_updated:'2026-01-02T03:04:0'+sec+'Z'}]).size,1);
    note.refresh();
    if(state==='unavailable'){
      const reload=opener.onclick();
      release({...reply,samples:reply.samples.map(s=>s.value===2?{...s,value:3}:s)});
      await reload;
      assert.equal(figures().length,1);
      assert.notEqual(figures()[0],initialFigure);
      assert.throws(()=>selectedMeasurement(z,member,{...reply,unit:'°F'}),/history_unavailable/);
    }
    assert.ok(preview.textContent.includes('aktuell '+now+' · gemeldet'));
    assert.match(preview.textContent,sec===6?/Recorder · 2 Stunden.*2 °C.*1 Lückenmeldung/:
      /Recorder · 2 Stunden.*3 °C.*1 Lückenmeldung/);
  }
  const first=figures()[0],again=opener.onclick();
  release({...reply,samples:[]});await again;
  assert.equal(first.isConnected,false);
  assert.equal(figures().length,1);
  assert.match(preview.textContent,/kein gesicherter Messpunkt/);
  const keep=figures()[0],text=preview.textContent;
  for(const leave of [()=>back.focus(),()=>{view.layout_ref='new';},()=>{current=false;}]){
    const late=opener.onclick();
    leave();release(reply);await late;
    assert.equal(figures()[0],keep);
    assert.equal(preview.textContent,text);
    assert.equal(opener.getAttribute('aria-busy'),'false');
  }
  assert.equal(doc.created.slice(start).filter(e=>e.className==='ps-device-inventory__member-row').length,0);
  assert.equal(z.input.appRequests,undefined);
  assert.deepEqual(calls,Array(6).fill('sensor.temp'));
});

test('One detached measurement cannot be borrowed by a different row, scope or Styx selection',()=>{
  const {z,member,reply}=historySelection();
  const doc=makeStockPresentationDocument();
  const selected=()=>selectedMeasurement(z,member,reply);
  for(const alter of [
    i=>{i.deviceContent.historyBindings[0].member_id='other';},
    i=>{i.deviceContent.historyBindings.push(i.deviceContent.historyBindings[0]);},
    i=>{i.appRequests.styxSelection.historySelection.member_id='other';}
  ]){
    const input=selected();alter(input);
    assert.equal(composeSelectedStockHistory(doc,input,{plan:planner.plan,stockSnapshotText:m=>m.state}),null);
  }
  const foreign=selected();
  foreign.appRequests.historyRequests[0].context.scope.zone_id='other';
  assert.throws(()=>composeSelectedStockHistory(doc,foreign,{plan:planner.plan,stockSnapshotText:m=>m.state}));
});

test('a different member, unit or time range cannot reuse a sensor reply',()=>{
  const {z,member,reply}=historySelection();
  for(const other of [{unit:'W'},{entity_id:'sensor.other'},{status:'expired'},{window:{start_us:1,end_us:2}}])
    assert.throws(()=>selectedMeasurement(z,member,{...reply,...other}),/history_unavailable/);
  assert.throws(()=>selectedMeasurement(prepare().zones[1],member,reply),/history_unavailable/);
});
test('the original form keeps its exact member and cannot fire after switching the displayed zone',async()=>{
  const {z,member}=historySelection();
  const doc=makeStockPresentationDocument(),card=doc.createElement('li');
  doc.body.append(card);card.setAttribute('data-member-id',member);card.querySelector=()=>null;
  const root={ownerDocument:doc,querySelectorAll:()=>[card]};
  let current=true,calls=0;
  const tools=memberTools(root,z,{layout_ref:'synthetic'},()=>current,async req=>{
    assert.equal(req.entity_id,'sensor.temp');calls++;
  });
  const form=card.children[0].children[0];
  assert.equal(form.action,'./original');
  assert.equal(form.children.find(e=>e.name==='entity_id').value,'sensor.temp');
  assert.equal(form.children.find(e=>e.name==='zone_id').value,z.scope.zone_id);
  assert.equal(calls,0);
  let prevented=0;
  const event={preventDefault(){prevented++;}};
  form.onsubmit(event);assert.equal(prevented,0);
  await tools.get(member).onclick();assert.equal(calls,1);
  current=false;
  form.onsubmit(event);assert.equal(prevented,1);
  await tools.get(member).onclick();assert.equal(calls,1);
});

import {projectBrainScene} from '../../pilotsuite/web/brain-scene-bridge.mjs';
function linked(){
  const data=fixture();
  const add=(eid,labels,state)=>{
    data.entities.push({entity_id:eid,id:(data.entities.length+1).toString(16).padStart(32,'0'),
      disabled_by:null,hidden_by:null,labels});
    data.states.push({entity_id:eid,state,attributes:{friendly_name:'Abend'}});
  };
  add('automation.evening',['a'],'off');
  add('scene.evening',['a','b'],'2026-01-03T19:00:00Z');
  add('script.finish',['a'],'off');
  data.programs={'scene.evening':{members:['light.common','sensor.temp'],partial:false},
    'automation.evening':{revision:'aa'.repeat(32),partial:false,steps:[
      {label:'numeric_state',kind:'trigger',entity:'sensor.temp',references:['sensor.temp']},
      {label:'scene.turn_on',kind:'action',entity:'scene.evening',references:['scene.evening']}],edges:[[0,1]]}};
  return data;
}
import {prepareBrainScene3D,renderBrainScene3D} from '../../pilotsuite/web/brain-scene-renderer.mjs';
import {makeBrainGLProtocolFixture} from './brain-scene-renderer.test.mjs';

function graphView(data){
  const [zone]=prepare(data).zones,out=compose(zone);
  assert.equal(out.status,'assembled');
  const layout=designFor({zones:[zone],slots:[{zone_id:zone.scope.zone_id,label_id:'a',
    shape_id:BRAIN_DESIGN_MESH.slots[0].shape_id}]},true);
  const scene=projectBrainScene(out.appView,layout),binding=prepareBrainScene3D(scene).slots[0].binding;
  const graph=out.appView.nativeInventories.entries[0].result.automations[0].rule_links[0].graphProjection;
  assert.strictEqual(binding.zone.modules[0].ruleProjection,graph);
  const doc=makeStockPresentationDocument(),make=doc.createElement.bind(doc),gl=makeBrainGLProtocolFixture(assert);
  doc.createElement=tag=>{
    const el=make(tag),events=new EventTarget();
    el.addEventListener=events.addEventListener.bind(events);
    el.removeEventListener=events.removeEventListener.bind(events);
    el.getContext=()=>gl;
    return el;
  };
  const rendered=renderBrainScene3D(doc,scene,{selectedScope:binding.scope,reducedMotion:true});
  assert.equal(rendered.status,'rendered',rendered.element.textContent);
  const captions=doc.created.filter(el=>el.getAttribute('data-edge-id')==='e0').map(el=>el.textContent);
  rendered.dispose();
  return {zone,binding,rule:graph.rules[0],captions,pane:out.assembly.element.textContent};
}

test('Styx uses the exact native presence report even without a configured rule or a history selection',()=>{
  for(const [state,attributes,expected] of [
    ['off',{},'Aus gemeldet'],['on',{},'Ein gemeldet'],['unknown',{},'unbekannt'],
    ['unavailable',{},'unbekannt'],['on',{assumed_state:true},'unbekannt'],['off',{restored:true},'unbekannt']]){
    const f=fixture();f.states[0].state=state;Object.assign(f.states[0].attributes,attributes);
    const [a,b]=prepare(f).zones,view=compose(a).appView;
    assert.ok(!view.styxContext?.result);
    const facts=zoneEvidence(a,view);
    assert.deepEqual(facts.split('\n').filter(l=>l.startsWith('Zonenpräsenz · ')),['Zonenpräsenz · '+expected]);
    assert.doesNotMatch(facts,/null|undefined/);
    assert.throws(()=>zoneEvidence(b,view),/selection_expired/);
    assert.throws(()=>zoneEvidence({...a,scope:{...a.scope,revision:'old'}},view),/selection_expired/);
  }
});
test('Styx with rule context never merges a second presence claim, a stale house row or a foreign anchor',()=>{
  const [a,b]=prepare(linked()).zones,view=compose(a).appView;
  const zone=view.houseState.zones[0],occupancy=zone.native_zone_occupancy;
  assert.ok(view.styxContext.result);
  assert.deepEqual(zoneEvidence(a,view).split('\n').filter(l=>l.startsWith('Zonenpräsenz · ')),['Zonenpräsenz · Aus gemeldet']);
  for(const zones of [[compose(b).appView.houseState.zones[0]],[{...zone,revision:'old'}],[zone,zone],
    [{...zone,native_zone_occupancy:{...occupancy,report:{...occupancy.report,id:'other'}}}]]){
    const facts=zoneEvidence(a,{...view,houseState:{...view.houseState,zones}});
    assert.match(facts,/Zonenpräsenz · unbekannt/);
    assert.doesNotMatch(facts,/Zonenpräsenz · (Ein|Aus)/);
  }
});

test('Styx follows the accepted local anchor in the open preview without changing the house snapshot',()=>{
  for(const initial of ['off','unknown','unavailable']){
    const f=fixture();f.states[0].state=initial;
    const [a,b]=prepare(f).zones,view=compose(a).appView;
    const doc=makeStockPresentationDocument(),area=doc.createElement('details');
    doc.body.append(area);
    doc.getElementById=id=>id==='ps-styx'?area:null;
    const note=bindStyx(doc,a,view,'view',()=>true,{ready:false});
    area.open=true;
    const preview=area.children.find(n=>n.tagName==='pre');
    const original=preview.textContent,base=view.houseState.zones[0];
    const occupancy=base.native_zone_occupancy;
    const sample=(z,state,t)=>({...z.input.scopeAliasInput.presenceAnchor.alias,device_id:null,
      state,attributes:{},last_updated:'2026-01-02T03:04:0'+t+'Z'});
    const apply=(e,n,label)=>{
      assert.equal(acceptReadings([a,b],[e]).size,n);
      note.refresh();
      const facts=zoneEvidence(a,view);
      assert.deepEqual(facts.split('\n').filter(l=>l.startsWith('Zonenpräsenz · ')),['Zonenpräsenz · '+label]);
      assert.equal(preview.textContent,facts);
    };
    apply(sample(a,'on',6),1,'Ein gemeldet');
    assert.notEqual(preview.textContent,original);
    apply(sample(b,'off',7),1,'Ein gemeldet');
    apply({...sample(a,'off',7),device_id:'foreign'},0,'Ein gemeldet');
    apply(sample(a,'off',6),0,'Ein gemeldet');
    for(const zones of [[base,base],[{...base,revision:'old'}],[{...base,native_zone_occupancy:{
      ...occupancy,status:'reported',report:{...occupancy.report,id:'other'}}}]]){
      assert.match(zoneEvidence(a,{...view,houseState:{...view.houseState,zones}}),/Zonenpräsenz · unbekannt/);
    }
    apply(sample(a,'off',7),1,'Aus gemeldet');
    apply(sample(a,'unavailable',8),1,'unbekannt');
    apply(sample(a,'on',7),0,'unbekannt');
    apply(sample(a,'on',9),1,'Ein gemeldet');
    assert.equal(occupancy.display_state,initial==='off'?'off':null);
  }
});

function savedRule(){
  const data=linked(),config=data.programs['automation.evening'];
  data.areas[0].temperature_entity_id=null;
  Object.assign(data.states[2].attributes,{device_class:'illuminance',unit_of_measurement:'lx',friendly_name:'Flurlicht'});
  config.managed=true;
  config.steps=[{kind:'trigger',label:'state',entity:'binary_sensor.a',references:['binary_sensor.a'],from:'on',to:'off',minutes:7},
    {kind:'condition',label:'numeric_state',entity:'sensor.temp',references:['sensor.temp'],below:30},config.steps[1]];
  config.edges=[[0,1],[1,2]];
  return data;
}

test('direct graph: a saved presence delay and a literal lux threshold share the pane and Brain captions',()=>{
  const data=savedRule(),{rule,pane,captions,zone}=graphView(data);
  const facts=zoneEvidence(zone,compose(zone).appView);
  assert.match(facts,/Deaktiviert.*Konfiguration .*7 Min\. anhaltend.*Helligkeit unter 30 lx.*scene\.turn_on · Abend/);
  assert.match(facts,/Ausführung und Wirkung offen/);
  assert.match(rule.nodes[0].label,/Ein → Aus · 7 Min\. anhaltend · Zonenpräsenz/);
  assert.match(rule.nodes[1].label,/Helligkeit unter 30 lx · Flurlicht/);
  for(const {label} of rule.nodes.slice(0,2)){
    assert.ok(pane.includes(label));
    assert.ok(captions[0].includes(label));
  }
  assert.equal(rule.edges[0].current.state,'unknown');
  assert.equal(rule.edges[0].historical_evidence.length,0);
  Object.assign(data.programs['automation.evening'].steps[0],{from:'off',to:'on',minutes:0});
  assert.match(graphView(data).rule.nodes[0].label,/Aus → Ein · ohne Wartezeit/);
});

test('direct graph: no invented delay or lux for old rules, foreign references, wrong units or malformed values',()=>{
  for(const edit of [
    cfg=>{cfg.managed=false;},
    cfg=>{cfg.steps[0].minutes=true;cfg.steps[1].below='30';},
    cfg=>{cfg.steps[0].from='off';cfg.steps[1].below=0;},
    cfg=>{cfg.steps[0].entity='binary_sensor.b';cfg.steps[1].entity='sensor.extra';},
    (cfg,f)=>{cfg.steps[0].references=['binary_sensor.b'];f.states[2].attributes.unit_of_measurement='W';}
  ]){
    const data=savedRule();edit(data.programs['automation.evening'],data);
    const {rule}=graphView(data);
    assert.doesNotMatch(rule.nodes[0].label,/Min\.|Wartezeit|Ein →|Aus →/);
    assert.doesNotMatch(rule.nodes[1].label,/unter| lx/);
  }
});

test('direct graph: explicit native presence → scene remains visible without inventing a position',()=>{
  const data=linked();
  data.programs['automation.evening'].steps[0]={label:'state',kind:'trigger',entity:'binary_sensor.a',references:['binary_sensor.a']};
  const {zone,binding,rule,captions}=graphView(data);
  const anchor=zone.input.scopeAliasInput.presenceAnchor.alias.member_id;
  assert.equal(rule.nodes[0].member_id,anchor);
  assert.equal(binding.positions.some(p=>p.member_id===anchor),false);
  assert.equal(binding.edges.length,0);
  assert.equal(captions.length,1);
  assert.match(captions[0],/Zonenpräsenz → scene\.turn_on · Abend/);
  assert.match(captions[0],/Konfiguriert.*unbekannt/);
  assert.match(captions[0],/ohne (eigene )?(räumliche Zuordnung|Position|Marker)/i);
  assert.match(captions[0],/Deaktiviert/);
  assert.equal(rule.edges[0].current.state,'unknown');
  assert.equal(rule.edges[0].historical_evidence.length,0);
});

function multiLights(){
  const data=linked();
  data.entities.push({entity_id:'light.right',id:'f'.repeat(32),disabled_by:null,hidden_by:null,labels:['a']});
  data.states.push({entity_id:'light.right',state:'off',attributes:{friendly_name:'Rechts'}});
  data.programs['automation.evening'].steps[1]={label:'light.turn_on',kind:'action',entity:null,
    references:['light.common','light.right']};
  return data;
}

test('direct graph: two local targets share one action, one caption and one configured edge with two lines',()=>{
  const {zone,binding,rule,captions,pane}=graphView(multiLights());
  assert.equal(rule.nodes.length,2);
  assert.equal(rule.edges.length,1);
  assert.equal(rule.nodes[1].member_id,null);
  for(const label of ['Wand','Rechts']){
    assert.ok(rule.nodes[1].label.includes(label));
    assert.ok(!rule.nodes[0].label.includes(label));
    assert.ok(pane.includes(rule.nodes[1].label));
  }
  assert.equal(captions.length,1);
  assert.ok(captions[0].includes(rule.nodes[1].label));
  const targets=zone.input.deviceContent.entity_metadata.filter(m=>m.domain==='light');
  assert.equal(binding.edges.length,2);
  for(const {member_id} of targets)assert.ok(binding.edges.some(path=>
    path.edge===rule.edges[0]&&path.status==='configured'&&
    path.a===binding.positions.find(p=>p.member_id===rule.nodes[0].member_id).position&&
    path.b===binding.positions.find(p=>p.member_id===member_id).position));
});

test('direct graph: no invented pairs between groups, no foreign identifiers or duplicate same-name target',()=>{
  const data=multiLights(),cfg=data.programs['automation.evening'];
  cfg.steps[0]={label:'state',kind:'trigger',entity:null,references:['sensor.temp','sensor.rh']};
  cfg.steps[1].references.push('light.common','light.foreign');
  data.states.at(-1).attributes.friendly_name='Wand';
  const {binding,rule,captions}=graphView(data);
  assert.equal(binding.edges.length,0);
  assert.equal(captions.length,1);
  assert.match(captions[0],/Ausschnitt/);
  assert.equal((captions[0].match(/light\.common/g)??[]).length,1);
  assert.match(captions[0],/light\.right/);
  assert.doesNotMatch(captions[0],/foreign/);
  assert.equal(rule.edges[0].current.state,'unknown');
});

import {projectRuleFlow} from '../../pilotsuite/web/passive_rule_flow.mjs';
test('direct graph: detached, exact groups reject a duplicate, a missing ID or a conflicting single member',()=>{
  const data=prepare(multiLights()).zones[0].input.companions.ruleInputs[0];
  const node=data.rules[0].nodes[1],ids=node.member_ids;
  assert.equal(ids.length,2);
  const projected=projectRuleFlow(data).rules[0].nodes[1];
  assert.deepEqual(projected.member_ids,ids);
  assert.notStrictEqual(projected.member_ids,ids);
  assert.ok(Object.isFrozen(projected.member_ids));
  for(const bad of [[ids[0],ids[0]],[ids[0],null],[ids[0]],[],[ids[0],,ids[1]]]){
    node.member_ids=bad;
    assert.throws(()=>projectRuleFlow(data),TypeError);
  }
  node.member_ids=ids;
  node.member_id=ids[0];
  assert.throws(()=>projectRuleFlow(data),TypeError);
});

test('direct graph: a foreign presence trigger never becomes a local zone caption or line',()=>{
  const data=linked();
  data.programs['automation.evening'].steps[0]={label:'state',kind:'trigger',entity:'binary_sensor.b',references:['binary_sensor.b']};
  const {binding,rule,captions}=graphView(data);
  assert.equal(binding.edges.length,0);
  assert.equal(rule.nodes[0].member_id,null);
  assert.doesNotMatch(rule.nodes[0].label,/Zonenpräsenz/);
  assert.deepEqual(captions,[]);
});

test('direct program inventory, shared scene, one configured graph and identical Brain graph, no observed effect',()=>{
  const {zones:[a,b]}=prepare(linked());
  const out=compose(a),peer=compose(b);
  assert.equal(out.status,'assembled');
  const inventory=out.appView.nativeInventories.entries[0].result;
  assert.equal(inventory.automations[0].native.enabled,false);
  assert.equal(inventory.scenes[0].native.last_activation_at,'2026-01-03T19:00:00Z');
  assert.equal(inventory.scripts[0].native.native_id,'script.finish');
  assert.equal(peer.appView.nativeInventories.entries[0].result.automations.length,0);
  assert.equal(b.programs[0].references.length,1);
  assert.equal(b.programs[0].references[0].entity_id,'light.common');
  const layout=designFor({zones:[a],slots:[{zone_id:a.scope.zone_id,label_id:'a',shape_id:BRAIN_DESIGN_MESH.slots[0].shape_id}]},true);
  const brain=projectBrainScene(out.appView,layout);
  const graph=inventory.automations[0].rule_links[0].graphProjection;
  assert.strictEqual(brain.zones[0].modules[0].ruleProjection,graph);
  assert.equal(graph.rules[0].edges[0].current.state,'unknown');
  assert.equal(graph.rules[0].edges[0].historical_evidence.length,0);
  for(const node of graph.rules[0].nodes)assert.ok(brain.zones[0].placements.some(p=>p.member_id===node.member_id&&p.position_status==='supplied'));
  assert.match(out.assembly.element.textContent,/Regelpfad/);
});
test('unknown, missing config, foreign scene and stale graph cannot establish a relationship or an effect',()=>{
  const data=linked();
  data.states.find(s=>s.entity_id==='scene.evening').state='unknown';
  data.states.find(s=>s.entity_id==='automation.evening').attributes.assumed_state=true;
  const cfg=data.programs['automation.evening'];
  cfg.steps[1].entity='scene.foreign';
  cfg.steps[1].references=['scene.foreign'];
  let view=compose(prepare(data).zones[0]).appView.nativeInventories.entries[0].result;
  assert.equal(view.automations[0].native.enabled,null);
  assert.equal(view.scenes[0].native.last_activation_at,null);
  assert.equal(view.automations[0].rule_links[0].rule.nodes[1].member_id,null);
  delete data.programs['automation.evening'];
  view=compose(prepare(data).zones[0]).appView.nativeInventories.entries[0].result;
  assert.equal(view.automations[0].rule_links.length,0);
});

test('Styx uses the active measurement and distinguishes current zero, endpoint, and the Recorder gap',()=>{
  const {z,member,reply}=historySelection();
  const doc=makeStockPresentationDocument();
  doc.createElementNS=function(ns,tag){const el=this.createElement(tag);el.namespaceURI=ns;return el;};
  const out=compose({...z,input:selectedMeasurement(z,member,reply)},doc);
  const history=out.appView.styxContext.result.history_knowledge;
  assert.equal(history.member_id,member);
  assert.equal(history.current.value,0);
  assert.equal(history.recorded.last_recorded.value,2);
  assert.equal(history.recorded.gap_record_count,1);
  const facts=zoneEvidence(z,out.appView);
  assert.match(facts,/aktuell 0 °C · gemeldet .*2026/);
  assert.match(facts,/Recorder · 2 Stunden .*1970.*1970.*letzter Messpunkt 2 °C .*1 Lückenmeld/);
  const ctx=out.appView.styxContext.result;
  const noTime={...history,current:{...history.current,reported_at:null}};
  const unknown=zoneEvidence(z,{...out.appView,styxContext:{result:{...ctx,history_knowledge:noTime}}});
  assert.match(unknown,/aktuell 0 °C · Meldezeit unbekannt/);
  assert.equal(compose(prepare().zones[1]).appView.styxContext.result,null);
});

import {ruleInput,ruleChoices} from '../../pilotsuite/web/ha-rules.mjs';
test('only the selected zone can supply the rule target. No inferred legacy ownership',()=>{
  const [a,b]=prepare(linked()).zones;
  const pick={target:'scene.evening',action:'scene.turn_on',minutes:0,lux:null,when:'entered'};
  assert.ok(ruleChoices(a).targets.some(z=>z.target===pick.target));
  assert.equal(ruleInput(a,'x',pick).zone_id,a.scope.zone_id);
  assert.throws(()=>ruleInput(b,'x',{...pick,target:'light.unknown'}));
  for(const d of [{action:'automation.trigger'},{minutes:NaN},{minutes:1.2},{lux:'sensor.temp',below:20}])
    assert.throws(()=>ruleInput(a,'x',{...pick,...d}));
  assert.equal(a.programs.find(i=>i.row.domain==='automation').managed,false);
});

test('HA search aliases stay on the admitted member in both zone views, never replace its name or ID',()=>{
  const f=fixture();
  f.entities[4].aliases=['Fest','Abend','Fest',null,'',{},'x'.repeat(181)];
  f.entities[5].aliases=['Unrelated'];
  const {zones}=prepare(f);
  assert.equal(zones.length,2);
  for(const z of zones){
    const row=z.input.deviceContent.entity_metadata.find(m=>m.entity_id==='light.common');
    assert.equal(row.label,'Wand');
    assert.deepEqual(row.aliases,['Fest','Abend']);
    assert.equal(compose(z).device_content_status,'included');
    assert.doesNotMatch(JSON.stringify(z),/Unrelated/);
  }
});

function volumeSnapshot(count=27){
  const rows=fixture();
  for(let i=2;i<count;i++){
    const label_id='z'+i,entity_id='binary_sensor.z'+i;
    rows.labels.push({label_id,name:'Raum '+i});
    rows.entities.push({...rows.entities[1],id:(i+50).toString(16).padStart(32,'0'),
      labels:[marker,label_id],entity_id});
    rows.states.push({...rows.states[1],entity_id});
    const light='light.z'+i;
    rows.entities.push({...rows.entities[4],id:(i+200).toString(16).padStart(32,'0'),
      labels:[label_id],entity_id:light});
    rows.states.push({...rows.states[4],entity_id:light});
  }
  const ids=prepare(rows).zones.map(({scope})=>({zone_id:scope.zone_id,label_id:scope.tag}));
  const bases=BRAIN_DESIGN_MESH.slots.map(s=>s.shape_id).sort();
  const slots=ids.map((r,i)=>({...r,shape_id:i<13?BRAIN_DESIGN_MESH.slots[12-i].shape_id:
    bases[i%13]+'~'+Math.floor(i/13)}));
  return {status:'supplied',marker,rows,slots,layout_overflow:[],layout_ref:'ref-1'};
}

test('one mounted Brain keeps the full 27-zone selection on a single snapshot',async()=>{
  const data=volumeSnapshot(),reads=[];
  const t=ui(async path=>{reads.push(path);return data;},({root})=>{
    const doc=root.ownerDocument,make=doc.createElement.bind(doc),gl=makeBrainGLProtocolFixture(assert);
    doc.createElement=tag=>{
      const el=make(tag),events=new EventTarget();
      el.addEventListener=events.addEventListener.bind(events);
      el.removeEventListener=events.removeEventListener.bind(events);
      el.getContext=()=>gl;
      el.matches=()=>false;
      el.scrollIntoView=()=>{};
      el.prepend=node=>{el.append(node);el.children.unshift(el.children.pop());};
      return el;
    };
    const toggle=doc.createElement('input');
    toggle.checked=true;doc.body.append(toggle);
    doc.getElementById=id=>id==='brain-markers'?toggle:null;
    root.querySelector=selector=>doc.created.find(el=>el.isConnected&&'.'+el.className===selector);
  });
  await t.app.ready;
  const doc=t.root.ownerDocument,visible=()=>doc.created.filter(e=>e.isConnected);
  const expected=await collectHaZones(async()=>data,()=>true,'snapshot');
  const first=designFor(expected,true);
  assert.equal(first.zones.length,27);
  assert.equal(new Set(first.zones.map(r=>r.geometry.shape_id)).size,27);
  assert.ok(first.zones.every(r=>r.placements.length));
  assert.deepEqual(designFor({...expected,slots:[...expected.slots].reverse()},true),first);
  assert.match(t.status.textContent,/27 von 27 Zonen/);
  const change=i=>{
    t.picker.value=t.picker.children[i].value;t.picker.dispatchEvent(new Event('change'));
    assert.equal(t.picker.value,data.slots[i].zone_id);
    assert.match(t.status.textContent,/27 von 27 Zonen/);
    assert.ok(!visible().some(e=>e.getAttribute('data-brain-group-zone')!==null));
  };
  change(26);
  const toggle=doc.getElementById('brain-markers');
  toggle.focus();toggle.checked=false;toggle.onchange();
  change(14);change(0);
  assert.deepEqual(reads,['./snapshot']);
  t.app.stop();
});

test('derived positions reject duplicate, foreign or opted-out rows and noncanonical suffixes',async()=>{
  const data=volumeSnapshot(16),[a,b,c]=data.slots.slice(13);
  data.slots=[...data.slots.slice(0,13),a,a,{...b,label_id:'foreign'}];
  data.layout_overflow=[c];
  const view=await collectHaZones(async()=>data,()=>true,'snapshot');
  assert.equal(designFor(view).zones.length,13);
  for(const key of ['invented',a.shape_id+'~1',a.shape_id+'0x',a.shape_id.replace('~1','~01'),
    a.shape_id.replace('~1','~0'),a.shape_id.replace('~1','~100')]){
    assert.equal(designFor({...view,slots:[{...a,shape_id:key}]}),null);
  }
  assert.equal(designFor({...view,slots:[]}),null);
  const slot=designFor({...view,slots:[c]},true);
  assert.equal(slot.zones[0].geometry.shape_id,c.shape_id);
  const out=compose(view.zones[15]);
  const scene=projectBrainScene(out.appView,slot);
  const checked=prepareBrainScene3D(scene,BRAIN_DESIGN_MESH,null,true);
  assert.equal(checked.mappedCount,1);
  assert.equal(checked.slots.find(s=>s.binding)?.binding.scope.zone_id,c.zone_id);
  assert.equal(prepareBrainScene3D(scene).mappedCount,0);
});

test('editor persists independent volumes, opt-out and a high retained ID without a group switch',async()=>{
  const doc=makeStockPresentationDocument(),data=volumeSnapshot(15);
  data.slots[14].shape_id=data.slots[14].shape_id.replace('~1','~7');
  const view=await collectHaZones(async()=>data,()=>true,'snapshot');
  const editor=Object.fromEntries(['box','fields','suggest','save','note'].map(k=>[k,doc.createElement('div')]));
  const sent=[];
  editLayout(doc,editor,view,()=>true,async input=>{
    sent.push(input);return {layout_ref:'ref-'+(sent.length+1),slots:input.slots,layout_overflow:[]};
  },()=>{});
  const select=i=>editor.fields.children[i].children[0];
  assert.ok([...select(14).children].some(o=>o.value===data.slots[14].shape_id&&/Teil 8/.test(o.textContent)));
  select(0).value='';
  await editor.save.onclick();
  assert.deepEqual(sent,[{ref:'ref-1',slots:data.slots.slice(1)}]);
  assert.equal(select(0).children[0].textContent,'Ohne Form');
  assert.equal(select(13).value,data.slots[13].shape_id);
  assert.equal(select(14).value,data.slots[14].shape_id);
  await editor.save.onclick();
  assert.deepEqual(sent[1],{ref:'ref-2',slots:data.slots.slice(1)});
});

test('editor never offers a temporarily absent zone’s reserved region to an opted-out zone',async()=>{
  const keys=BRAIN_DESIGN_MESH.slots.map(s=>s.shape_id).sort();
  for(const full of [false,true]){
    const doc=makeStockPresentationDocument(),data=volumeSnapshot(2);
    data.slots=[{...data.slots[0],shape_id:keys[1]}];
    data.layout_reserved=full?keys.filter(k=>k!==keys[1]):[keys[0]];
    const view=await collectHaZones(async()=>data,()=>true,'snapshot');
    const editor=Object.fromEntries(['box','fields','suggest','save','note'].map(k=>[k,doc.createElement('div')]));
    editLayout(doc,editor,view,()=>true,()=>assert.fail('unexpected save'),()=>assert.fail('unexpected apply'));
    const [existing,empty]=editor.fields.children.map(label=>label.children[0]);
    assert.equal(empty.value,'');
    editor.suggest.onclick();
    assert.equal(existing.value,keys[1]);
    assert.equal(empty.value,full?'':keys[2]);
    for(const select of [existing,empty])
      assert.ok([...select.children].every(option=>!data.layout_reserved.includes(option.value)));
    if(full)assert.match(editor.note.textContent,/keine freie Region/i);
  }
});

test('unavailable preference store keeps confirmed regions readable and never claims a save',async()=>{
  const doc=makeStockPresentationDocument(),data=volumeSnapshot(14);
  const view=await collectHaZones(async()=>({...data,layout_unavailable:true}),()=>true,'snapshot');
  const editor=Object.fromEntries(['box','fields','suggest','save','note'].map(k=>[k,doc.createElement('div')]));
  let saves=0;
  editLayout(doc,editor,view,()=>true,()=>{saves++;},()=>{});
  assert.equal(editor.save.disabled,true);
  assert.equal(editor.suggest.disabled,true);
  assert.match(editor.note.textContent,/nicht verfügbar/);
  assert.equal(designFor(view).zones.length,14);
  assert.equal(saves,0);
  editor.fields.textContent='';
  editLayout(doc,editor,{...view,layout_unavailable:false},()=>true,()=>{saves++;},()=>{});
  assert.equal(editor.save.disabled,false);
  assert.equal(editor.suggest.disabled,false);
});

test('Tagged blueprint inputs keep only same-zone literal references, never an executed edge',()=>{
  const data=linked();
  const cfg=data.programs['automation.evening'];
  Object.assign(cfg,{partial:true,steps:[],edges:[],blueprint_inputs:['binary_sensor.a','light.common','light.common','automation.evening','light.foreign']});
  const item=row=>row.programs.find(i=>i.row.entity_id==='automation.evening');
  const current=item(prepare(data).zones[0]);
  assert.equal(current.hasGraph,false);
  assert.equal(current.partial,true);
  assert.equal(current.anchor,true);
  assert.equal(current.startRevision,cfg.revision);
  assert.deepEqual(current.references.map(r=>r.entity_id),['light.common']);
  cfg.revision=null;
  assert.deepEqual(item(prepare(data).zones[0]).references,[]);
});

test('a zone end opens only the exact local script row, never a matching name or another zone',()=>{
  const f=fixture(),id='a'.repeat(32),entity_id='script.example';
  f.entities.push({entity_id,id,labels:['a'],hidden_by:null,disabled_by:null});
  f.states.push({entity_id,state:'off',attributes:{friendly_name:'Szene am Abend'}});
  const [a,b]=prepare(f).zones;
  const role={zone_id:a.scope.zone_id,label_id:'a',member_id:'registry:'+id,entity_id};
  for(const invalid of [[],[role,role],[{...role,member_id:'registry:'+'b'.repeat(32)}],
    [{...role,zone_id:b.scope.zone_id}],[{...role,label_id:'b'}],[{...role,entity_id:'light.common'}]]){
    f.zone_ends=invalid;
    assert.ok(prepare(f).zones.every(zone=>zone.endScript==null));
  }
  f.zone_ends=[role];
  const [active,other]=prepare(f).zones;
  assert.ok(active.endScript);
  assert.equal(active.endScript,active.input.deviceContent.entity_metadata.find(row=>row.entity_id===entity_id));
  assert.equal(other.endScript,null);
  f.entities.at(-1).labels.push('b');
  assert.ok(prepare(f).zones.every(zone=>zone.endScript==null));
});

test('HA display names beat technical keys and a confirmed alias beats a nameless device',()=>{
  const f=fixture();
  const light=f.entities.find(x=>x.entity_id==='light.common');
  const state=f.states.find(x=>x.entity_id===light.entity_id);
  light.aliases=['','Leselicht','Leselicht'];
  state.attributes.friendly_name=light.entity_id;
  const show=()=>prepare(f).zones.map(z=>z.input.deviceContent.entity_metadata.find(x=>x.entity_id===light.entity_id));
  assert.deepEqual(show().map(x=>x.label),['Leselicht','Leselicht']);
  light.name='Wandleuchte';
  assert.deepEqual(show().map(x=>x.label),['Wandleuchte','Wandleuchte']);
  state.attributes.friendly_name='Fensterplatz';
  const views=show();
  assert.deepEqual(views.map(x=>x.label),['Fensterplatz','Fensterplatz']);
  assert.equal(views[0].member_id,views[1].member_id);
  assert.equal(views[0].entity_id,'light.common');
});

test('Verlauf bleibt bei eindeutig gebundener Sensoreinheit auch vor dem ersten Zahlenwert erreichbar',()=>{
  const f=fixture(),state=f.states.find(s=>s.entity_id==='sensor.temp');
  state.state='unavailable';
  const z=prepare(f).zones[0],{member,reply}=historySelection();
  const doc=makeStockPresentationDocument();
  doc.createElementNS=(ns,tag)=>Object.assign(doc.createElement(tag),{namespaceURI:ns});
  const root=compose(z,doc).assembly.element;
  doc.body.append(root);
  const cards=doc.created.filter(e=>e.className==='ps-device-inventory__member-row');
  for(const row of cards)row.querySelector=()=>null;
  root.querySelectorAll=()=>cards;
  const tools=memberTools(root,z,{layout_ref:'view'},()=>true,()=>assert.fail('no automatic call'));
  assert.equal(tools.get(member)?.textContent,'Verlauf · 2 Stunden');
  const binding=z.liveReports.get(member);
  assert.equal(binding.link.stock_member.unit,undefined);
  assert.equal(binding.link.stock_member.numeric,undefined);
  assert.equal(selectedMeasurement(z,member,reply).appRequests.historyRequests[0].context.unit,'°C');
  const other=prepare(f).zones[0];
  other.liveReports.set(member,binding);
  assert.throws(()=>selectedMeasurement(other,member,reply),/history_unavailable/);
});
