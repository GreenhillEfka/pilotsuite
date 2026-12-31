'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const web='../pilotsuite/web/';
const walk=node=>[node,...node.children.flatMap(walk)];
const texts=node=>walk(node).map(n=>n.textContent).join(' ');

// Use the installed snapshot projection and module renderer with synthetic rows.
async function mount({module='light',tag='a',members=['light.hall'],scene='scene.evening',
  snapshot='s1',revision='a',alsoDirect=false,alter}={}){
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  const {zoneFacts,showZoneControls,stepLinks}=await import(web+'ha-zone-controls.mjs');
  const {cardLabels}=await import(web+'ha-member.mjs');
  const labels=['habitus_zone','a','b'].map(label_id=>({label_id,name:label_id}));
  const entities=[],states=[];
  function add(entity_id,tags,attributes={friendly_name:'Abend'}){
    entities.push({entity_id,id:String(entities.length+1).padStart(32,'0'),labels:tags,hidden_by:null,disabled_by:null});
    states.push({entity_id,state:'off',attributes});
  }
  for(const z of ['a','b'])add('binary_sensor.'+z,['habitus_zone',z],{device_class:'occupancy'});
  add('light.hall',['a','b']);add('light.twin',['a']);add('light.far',['b']);
  add('scene.evening',['a']);add('scene.other',['a']);
  add('automation.hall',['a']);add('automation.direct',['a']);
  const rule=target=>({revision:revision.repeat(64),partial:false,edges:[[0,1]],steps:[
    {kind:'trigger',label:'state',entity:'binary_sensor.a',references:['binary_sensor.a']},
    {kind:'action',label:target.split('.')[0]+'.turn_on',entity:target,references:[target]}]});
  const programs={'automation.hall':rule(scene),'automation.direct':rule('light.twin'),
    'scene.other':{members:[],partial:false}};
  if(alsoDirect){
    programs['automation.hall'].steps.push({kind:'action',label:'light.turn_on',entity:'light.hall',references:['light.hall']});
    programs['automation.hall'].edges.push([1,2]);
  }
  if(members)programs['scene.evening']={members,partial:false};
  const {zones}=prepareHaZones({labels,entities,areas:[],devices:[],states,programs},snapshot);
  const zone=zones.find(z=>z.scope.tag===tag),rows=zone.input.deviceContent.entity_metadata;
  alter?.(zone);
  const facts=new Map(zones.map(z=>[z,zoneFacts(z)])),shown=[];
  const doc={getElementById:()=>null,createElement:tag=>({
    ownerDocument:doc,tag,children:[],dataset:{},isConnected:true,
    setAttribute(){},removeAttribute(){},append(...nodes){this.children.push(...nodes);},
    replaceChildren(...nodes){this.children=nodes;},
    querySelector(q){return walk(this).find(n=>q==='.'+n.className||q===n.tag);}
  })};
  const host=doc.createElement('section');
  let active=true;
  const qualified=cardLabels(rows);
  showZoneControls({host,zones,zone,facts,labels:new Map(rows.map(r=>[r.member_id,qualified.get(r)??r.label])),
    current:()=>active,format:v=>v.state,
    preferences:{section:'detail',module,defaults:new Map()},visit:el=>{doc.focus=el;return true;},
    showMember:(id,origin)=>shown.push([id,origin]),actions:{openQuick:()=>assert.fail('navigation only')}});
  const id=eid=>rows.find(r=>r.entity_id===eid).member_id;
  const card=eid=>walk(host).find(n=>n.dataset.directMember===id(eid));
  const ruleRow=facts.get(zone).rules.find(r=>r.id==='automation.hall');
  return {host,doc,zone,card,shown,id,retire:()=>{active=false;},ruleRow,stepLinks};
}

test('Scene lists explicit local targets once, keeps partial coverage and opens the exact card',async()=>{
  const f=await mount({module:'mood',members:['light.hall','light.hall','light.far']});
  const scene=f.card('scene.evening');
  assert.match(texts(scene),/Szenenmitglieder · 1 · Ausschnitt/);
  assert.doesNotMatch(texts(scene),/light\.twin|light\.far/);
  const links=walk(scene).filter(n=>n.tag==='button'&&n.textContent.includes('light.hall'));
  assert.equal(links.length,1);
  links[0].onclick();
  assert.deepEqual(f.shown,[[f.id('light.hall'),links[0]]]);
  assert.doesNotMatch(texts(f.card('scene.other')),/light\.hall/);
});

test('Light shows the scene and its rule separately from a direct reference, without a new Brain edge',async()=>{
  const f=await mount(),lamp=f.card('light.hall'),twin=f.card('light.twin');
  assert.match(texts(lamp),/Über Szene · Abend · scene\.evening/);
  assert.match(texts(lamp),/Regel mit Szenenbezug · Abend · automation\.hall/);
  assert.doesNotMatch(texts(lamp),/Verbindungen ·|automation\.direct|scene\.other/);
  assert.match(texts(twin),/Verbindungen · 1/);
  assert.doesNotMatch(texts(twin),/Über Szene|automation\.hall/);
  assert.deepEqual(f.ruleRow.refs.map(r=>r.entity_id),['scene.evening']);
  assert.deepEqual(f.stepLinks(f.zone,f.ruleRow,'n1').map(r=>r.entity_id),['scene.evening']);
  for(const eid of ['scene.evening','automation.hall']){
    const link=walk(lamp).find(n=>n.tag==='button'&&n.textContent.includes(eid));
    link.onclick();
    assert.deepEqual(f.shown.at(-1),[f.id(eid),link]);
  }
  f.retire();
  walk(lamp).find(n=>n.textContent.includes('scene.evening')).onclick();
  assert.equal(f.shown.length,2);
});

test('Shared light, absent scene members and changed or stale revisions never inherit a scene rule',async()=>{
  for(const args of [{tag:'b'},{members:null},{members:['light.twin']}]){
    const f=await mount(args);
    assert.doesNotMatch(texts(f.card('light.hall')),/Über Szene|automation\.hall/);
  }
  const missing=await mount({module:'mood',members:null});
  assert.match(texts(missing.card('scene.evening')),/Szenenmitglieder nicht belegt/);
  for(const args of [{snapshot:'s2',revision:'b',scene:'scene.other'},
    {alter:z=>{z.programs.find(p=>p.row.entity_id==='automation.hall').graph.rule_revision='c'.repeat(64);}}]){
    const f=await mount(args),text=texts(f.card('light.hall'));
    assert.match(text,/Über Szene · Abend · scene\.evening/);
    assert.doesNotMatch(text,/automation\.hall|scene\.other/);
  }
});

test('A direct rule and a rule referencing a scene coexist without combining targets',async()=>{
  const f=await mount({members:['light.twin']});
  const twin=texts(f.card('light.twin'));
  assert.match(twin,/Verbindungen · 1/);
  assert.match(twin,/Über Szene · Abend · scene\.evening/);
  assert.match(twin,/Regel mit Szenenbezug · Abend · automation\.hall/);
  assert.doesNotMatch(twin,/automation\.direct/);
  assert.deepEqual(f.shown,[]);
});

test('Each navigation target resolves to exactly one member card in the assembled zone',async()=>{
  const {composeSelectedStockZonePane}=await import(web+'stock-selected-zone-pane.mjs');
  const {makeStockPresentationDocument}=await import('./new_domain/independent-selected-stock-apprequests.test.mjs');
  const {default:{plan}}=await import(web+'native-habitus-layout.js');
  const {reportText}=await import(web+'ha-presentation.mjs');
  const f=await mount({module:'more'});
  const out=composeSelectedStockZonePane(makeStockPresentationDocument(),f.zone.input,{plan,stockSnapshotText:reportText});
  assert.equal(out.device_content_status,'included');
  const cards=walk(out.assembly.element).filter(n=>n.className==='ps-device-inventory__member-row');
  for(const [from,to] of [['light.hall','scene.evening'],['light.hall','automation.hall'],['scene.evening','light.hall']]){
    const origin=walk(f.card(from)).find(n=>n.tag==='button'&&n.textContent.includes(to));
    origin.onclick();
    const [id,back]=f.shown.at(-1);
    assert.equal(back,origin);
    assert.equal(id,f.id(to));
    assert.equal(cards.filter(n=>n.getAttribute('data-member-id')===id).length,1);
  }
});

test('One rule referencing the light directly and via a scene retains a single rule and a direct return',async()=>{
  const f=await mount({alsoDirect:true});
  const direct=()=>walk(f.card('light.hall')).find(n=>n.textContent==='Verbindungen · 1');
  const lamp=f.card('light.hall');
  const sceneLink=walk(lamp).find(n=>n.tag==='button'&&n.textContent.includes('automation.hall'));
  assert.match(sceneLink.textContent,/auch direkt/);
  sceneLink.onclick();
  assert.deepEqual(f.shown,[[f.id('automation.hall'),sceneLink]]);
  direct().onclick();
  const rules=walk(f.host).filter(n=>n.dataset.rule==='automation.hall');
  assert.equal(rules.length,1);
  assert.match(texts(rules[0]),/Direkt und über Szene · Abend · scene.evening/);
  walk(f.host).find(n=>n.textContent?.startsWith('Zurück zu Licht & Schalter')).onclick();
  assert.equal(f.doc.focus,direct());
  assert.ok(f.doc.focus);
  assert.equal(f.shown.length,1);
});
