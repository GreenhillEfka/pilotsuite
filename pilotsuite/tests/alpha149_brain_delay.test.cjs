'use strict';
// A synthetic snapshot through the installed zone, app and Brain projections.
const test=require('node:test');
const assert=require('node:assert/strict');

async function fixture(steps,edges){
  const {prepareHaZones}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const {composeSelectedStockZonePane}=await import('../pilotsuite/web/stock-selected-zone-pane.mjs');
  const {default:{plan}}=await import('../pilotsuite/web/native-habitus-layout.js');
  const {designFor}=await import('../pilotsuite/web/ha-presentation.mjs');
  const {BRAIN_DESIGN_MESH}=await import('../pilotsuite/web/brain-semantic-mesh.mjs');
  const {projectBrainScene}=await import('../pilotsuite/web/brain-scene-bridge.mjs');
  const {prepareBrainScene3D,renderBrainScene3D}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const {makeStockPresentationDocument}=await import('./new_domain/independent-selected-stock-apprequests.test.mjs');
  const {makeBrainGLProtocolFixture}=await import('./new_domain/brain-scene-renderer.test.mjs');
  const labels=[{label_id:'habitus_zone'},{label_id:'a',name:'Flur'}],entities=[],states=[];
  function add(entity_id,state,attributes){
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,labels:entity_id==='binary_sensor.a'?['habitus_zone','a']:['a'],
      disabled_by:null,hidden_by:null});
    states.push({entity_id,state,attributes});
  }
  add('binary_sensor.a','on',{device_class:'occupancy'});
  add('scene.evening','unknown',{friendly_name:'Abend'});
  add('light.hall','off',{friendly_name:'Lampe'});
  add('automation.hall','off',{friendly_name:'Flurregel'});
  const programs={'automation.hall':{revision:'aa'.repeat(32),partial:false,steps,edges}};
  const [zone]=prepareHaZones({labels,entities,areas:[],devices:[],states,programs},'fixture-1').zones;
  const out=composeSelectedStockZonePane(makeStockPresentationDocument(),zone.input,{plan,stockSnapshotText:m=>m.state});
  assert.equal(out.status,'assembled');
  const layout=designFor({zones:[zone],slots:[{zone_id:zone.scope.zone_id,label_id:'a',
    shape_id:BRAIN_DESIGN_MESH.slots[0].shape_id}]},true);
  const scene=projectBrainScene(out.appView,layout);
  function render(input=scene){
    const binding=prepareBrainScene3D(input).slots[0].binding;
    const doc=makeStockPresentationDocument(),make=doc.createElement.bind(doc),gl=makeBrainGLProtocolFixture(assert);
    doc.createElement=tag=>{
      const el=make(tag),bus=new EventTarget();
      el.addEventListener=bus.addEventListener.bind(bus);el.removeEventListener=bus.removeEventListener.bind(bus);
      el.getContext=()=>gl;
      return el;
    };
    const result=renderBrainScene3D(doc,input,{selectedScope:binding.scope,reducedMotion:true});
    assert.equal(result.status,'rendered');
    const captions=doc.created.filter(el=>el.getAttribute('data-edge-id')!==null).map(el=>el.textContent);
    result.dispose();
    return {binding,captions};
  }
  return {scene,render,pane:out.appView.zoneViews[0].element};
}
const step=(kind,label,entity=null)=>({kind,label,entity,references:entity?[entity]:[]});
const trigger=step('trigger','state','binary_sensor.a'),delay=step('action','delay');
const sceneStep=step('action','scene.turn_on','scene.evening'),light=step('action','light.turn_on','light.hall');

test('Brain shows both sides of a configured delay as text with no shortcut, run or timer claim',async()=>{
  const {render,scene}=await fixture([trigger,delay,sceneStep],[[0,1],[1,2]]);
  const {binding,captions}=render();
  assert.equal(binding.edges.length,0);
  assert.deepEqual(binding.captions.map(p=>[p.edge.edge_id,p.drawn,p.status]),[['e0',false,'configured'],['e1',false,'configured']]);
  assert.match(captions[0],/Zonenpräsenz → Wartezeit/);
  assert.match(captions[1],/Wartezeit → scene\.turn_on · Abend/);
  for(const label of captions)assert.match(label,/Deaktiviert.*Konfiguriert.*unbekannt.*Ohne räumliche Zuordnung/);
  const rule=scene.zones[0].modules[0].ruleProjection.rules[0];
  assert.equal(rule.nodes[1].label,'delay');
  assert.equal(rule.nodes[1].member_id,null);
  binding.captions.forEach((p,i)=>assert.strictEqual(p.edge,rule.edges[i]));
});

test('Brain retains existing physical lines and never joins or invents the missing successor of a wait',async()=>{
  const {render}=await fixture([light,sceneStep,step('action','wait_template'),light],[[0,1],[1,2]]);
  const {binding,captions}=render();
  assert.deepEqual(binding.edges.map(p=>p.edge.edge_id),['e0']);
  assert.equal(captions.length,2);
  assert.match(captions[1],/Abend → Warten auf Bedingung.*Ohne räumliche Zuordnung/);
});

test('Brain drops foreign, missing or arbitrary endpoints even next to an admitted delay',async()=>{
  const {render,scene}=await fixture([step('trigger','state','binary_sensor.foreign'),delay,
    step('action','scene.turn_on','scene.foreign')],[[0,1],[1,2]]);
  assert.deepEqual(render().captions,[]);
  for(const patch of [{member_id:'foreign'},{member_ids:['foreign','other']},{kind:'trigger'},
      {label:'delay · private'},{label:'script.foreign'}]){
    const altered=structuredClone(scene);
    const rule=altered.zones[0].modules[0].ruleProjection.rules[0];
    Object.assign(rule.nodes[0],{kind:'action',label:'delay'},patch);
    assert.deepEqual(render(altered).captions,[]);
  }
});
test('Configured alternatives stay distinct in the selected rule and Brain captions without changing wait nodes',async()=>{
  const branch=['Dann','Variante 2'];
  const {scene,render,pane}=await fixture([step('action','if'),
    {...step('condition','state','binary_sensor.a'),branch:['Wenn']},
    {...step('action','choose'),branch:['Dann']},{...light,branch:['Dann','Variante 1']},
    {...delay,branch},{...sceneStep,branch},{...light,branch:['Sonst']},{...sceneStep,branch:['Sonst']}],
    [[0,1],[0,2],[2,3],[2,4],[4,5],[0,6],[6,7]]);
  const rule=scene.zones[0].modules[0].ruleProjection.rules[0];
  assert.deepEqual(rule.nodes.map(n=>n.label),['Wenn-Abfrage','Wenn · state · Zonenpräsenz','Auswahl',
    'Dann › Variante 1 · light.turn_on · Lampe','delay','Dann › Variante 2 · scene.turn_on · Abend',
    'Sonst · light.turn_on · Lampe','Sonst · scene.turn_on · Abend']);
  assert.equal(rule.edges[1].label,'Dann');
  assert.equal(rule.edges[3].label,'Dann › Variante 2');
  for(const node of rule.nodes)assert.ok(pane.textContent.includes(node.label),node.label);
  const {binding,captions}=render();
  assert.deepEqual(binding.captions.map(p=>[p.edge.edge_id,p.status]),rule.edges.map(e=>[e.edge_id,'configured']));
  assert.ok(binding.captions.slice(0,6).every(c=>!c.drawn));
  assert.match(captions[1],/Wenn-Abfrage → Auswahl.*Dann/);
  assert.match(captions[4],/Wartezeit → Dann › Variante 2 · scene\.turn_on · Abend/);
  assert.match(captions[6],/Sonst · light\.turn_on · Lampe → Sonst · scene\.turn_on · Abend/);
});

test('Foreign references on a control step never imply a text-only branch',async()=>{
  for(const kind of ['if','choose','parallel']){
    const f=await fixture([trigger,step('action',kind,'sensor.foreign'),light],[[0,1],[1,2]]);
    assert.deepEqual(f.render().captions,[]);
  }
});

test('Branch captions accept only the fixed vocabulary and admitted depth',async()=>{
  const steps=[['Sonst','private'],['Variante 33'],Array(8).fill('Dann'),'Dann'].map(branch=>({...light,branch}));
  const {scene}=await fixture(steps,[]);
  for(const node of scene.zones[0].modules[0].ruleProjection.rules[0].nodes)
    assert.equal(node.label,'light.turn_on · Lampe');
});

test('Brain benennt beide gleichartigen Wartezeiten eindeutig und erzeugt keine vermeintliche Linie',async()=>{
  const {render}=await fixture([delay,delay,light],[[0,2],[1,2]]);
  const {binding,captions}=render();
  assert.equal(binding.edges.length,0);
  assert.equal(captions.length,2);
  assert.match(captions[0],/Wartezeit \(n0\) → light.turn_on/);
  assert.match(captions[1],/Wartezeit \(n1\) → light.turn_on/);
});
test('Zeitbedingung bleibt zwischen zwei echten Schritten lesbar ohne Position oder Abkürzung',async()=>{
  const {render}=await fixture([trigger,step('condition','time'),light],[[0,1],[1,2]]);
  const {binding,captions}=render();
  assert.equal(binding.edges.length,0);
  assert.deepEqual(binding.captions.map(p=>[p.edge.edge_id,p.drawn,p.status]),[['e0',false,'configured'],['e1',false,'configured']]);
  assert.match(captions[0],/Zonenpräsenz → Zeitfenster.*Ohne räumliche Zuordnung/);
  assert.match(captions[1],/Zeitfenster → light.turn_on.*Ohne räumliche Zuordnung/);
  const foreign=await fixture([trigger,step('condition','state','sensor.foreign'),light],[[0,1],[1,2]]);
  assert.deepEqual(foreign.render().captions,[]);
});

test('Eine Zeitbedingung im Zweig behält beide Kanten, ein fremder Bezug bleibt ohne Zuordnung',async()=>{
  const r=await fixture([trigger,{...step('condition','time'),branch:['Wenn']},light],[[0,1],[1,2]]);
  const {captions}=r.render();
  assert.equal(captions.length,2);
  assert.match(captions[0],/Zeitfenster.*Wenn/);
  const x=await fixture([trigger,step('condition','time','sensor.foreign'),light],[[0,1],[1,2]]);
  assert.deepEqual(x.render().captions,[]);
});

test('Configured HA local time and both parallel branches stay visible without adding spatial shortcuts',async()=>{
  const lux=step('condition','numeric_state','light.hall');
  const timed={...step('condition','time'),after:'22:00:00',before:'06:00:00'};
  const parallel=step('action','parallel');
  const f=await fixture([trigger,lux,timed,parallel,{...light,branch:['Parallel 1']},{...sceneStep,branch:['Parallel 2']}],
    [[0,1],[1,2],[2,3],[3,4],[3,5]]);
  const {binding}=f.render();
  assert.deepEqual(binding.captions.map(p=>p.edge.edge_id),['e0','e1','e2','e3','e4']);
  const [,incoming,fork,left,right]=binding.captions;
  assert.equal(incoming.to.label,'HA-Ortszeit · Ab 22:00:00 · Vor 06:00:00');
  assert.equal(fork.to.label,'Parallel');
  assert.match(left.to.label,/Parallel 1/);assert.match(right.to.label,/Parallel 2/);
  for(const p of [incoming,fork,left,right])assert.equal(p.drawn,false);
  const x=await fixture([trigger,{...timed,references:['sensor.foreign']},light],[[0,1],[1,2]]);
  assert.deepEqual(x.render().binding.captions,[]);
});

test('The converging condition of a long native rule keeps references to late steps in the Brain',async()=>{
  const selector={...step('condition','trigger'),trigger_nodes:[0,189]};
  const triggers=Array.from({length:190},()=>({...trigger}));
  const {render}=await fixture([...triggers,selector,light],[[0,190],[189,190],[190,191]]);
  const {binding,captions}=render();
  assert.equal(binding.captions.length,3);
  assert.ok(captions.every(c=>c.includes('Auslöser prüfen · Schritt 1 oder 190')));
  assert.equal(binding.edges.length,0);
});

test('Trigger selectors stay textual and carry their two real edges into the Brain',async()=>{
  for(const [ids,expected] of [[[0],'Schritt 1'],[[],'Zuordnung offen']]){
    const selector={...step('condition','trigger'),trigger_nodes:ids,branch:['Wenn']};
    const {render}=await fixture([trigger,selector,light],[[0,1],[1,2]]);
    const {binding,captions}=render();
    assert.deepEqual(binding.captions.map(p=>[p.edge.edge_id,p.drawn,p.status]),[['e0',false,'configured'],['e1',false,'configured']]);
    assert.equal(binding.edges.length,0);
    assert.ok(captions.every(c=>c.includes('Auslöser prüfen · '+expected)));
    assert.match(captions[0],/Wenn/);
  }
});

test('Event and MQTT sources stay legible without an invented device, person or observed run',async()=>{
  for(const [kind,title] of [['mqtt','MQTT-Nachricht'],['event','HA-Ereignis']]){
    const src={...step('trigger',kind),trigger_position:2};
    const selector={...step('condition','trigger'),trigger_nodes:[0]};
    const {render}=await fixture([src,selector,light],[[0,1],[1,2]]);
    const {binding,captions}=render();
    assert.equal(binding.captions.length,2);
    assert.ok(captions[0].includes(title+' · HA-Auslöser 2 → Auslöser prüfen · Schritt 1'));
    assert.equal(binding.edges.length,0);
    assert.ok(binding.captions.every(p=>!p.drawn&&p.status==='configured'));
    const foreign=await fixture([{...src,references:['binary_sensor.foreign']},light],[[0,1]]);
    assert.equal(foreign.render().captions.length,0);
  }
});
