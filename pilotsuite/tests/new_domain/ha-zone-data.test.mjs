import assert from 'node:assert/strict';
import test from 'node:test';
import {prepareHaZones,collectHaZones} from '../../pilotsuite/web/ha-zone-data.mjs';
import {makeStockPresentationDocument} from './independent-selected-stock-apprequests.test.mjs';
import planner from '../../pilotsuite/web/native-habitus-layout.js';
import {composeSelectedStockZonePane} from '../../pilotsuite/web/stock-selected-zone-pane.mjs';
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
import {startHaPresentation,designFor} from '../../pilotsuite/web/ha-presentation.mjs';

function ui(request){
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
