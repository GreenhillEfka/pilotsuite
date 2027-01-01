'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');

const revision='d'.repeat(64),id='automation.path';
async function graph({shutdown=false}={}){
  const {prepareHaZones,acceptReadings}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const {zoneFacts}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  const {windowRuns,windowStarts}=await import('../pilotsuite/web/ha-rules.mjs');
  const {brainRuleNetwork,brainSignalStrokes}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const entities=[],states=[],labels=['habitus_zone','room','other'].map(label_id=>({label_id,name:label_id}));
  const add=(entity_id,state,attributes={},tags=['room'])=>{
    entities.push({entity_id,id:String(entities.length+1).padStart(32,'0'),labels:tags,disabled_by:null,hidden_by:null});
    states.push({entity_id,state,attributes,last_updated:'2027-01-01T00:00:00Z'});
  };
  add('binary_sensor.anchor','on',{device_class:'occupancy'},['habitus_zone','room']);
  add('binary_sensor.motion','on',{device_class:'motion'});
  add('input_boolean.present','off');
  add('sensor.lux','0',{device_class:'illuminance',unit_of_measurement:'lx'});
  add('light.room',shutdown?'on':'off');
  add('media_player.music','paused');
  add('light.other','on',{},['other']);
  add(id,'on');
  const step=(kind,label,entity,extra={})=>({kind,label,entity,references:[entity],...extra});
  const steps=shutdown?[step('trigger','state','binary_sensor.motion'),step('action','light.turn_off','light.room')]:
    [step('trigger','state','binary_sensor.motion'),step('condition','state','input_boolean.present'),
    step('condition','numeric_state','sensor.lux'),step('action','light.turn_on','light.room'),
    step('action','media_player.play_media','media_player.music',{media_source:'SoundCloud'})];
  const programs={[id]:{revision,steps,edges:shutdown?[[0,1]]:[[0,1],[1,2],[2,3],[2,4]],managed:false,partial:false}};
  const {zones}=prepareHaZones({labels,entities,states,devices:[],areas:[],programs},'r');
  const [zone]=zones,{rules}=zoneFacts(zone),[rule]=rules;
  const points=[rule.row,...rule.refs].map(({member_id},i)=>({descriptor:{member_id},position:[i,0,0]}));
  const start=[{entity_id:id,revision,started_ms:5000,age_ms:0}],running=[{entity_id:id,revision,current:1}];
  const network=(s=[],r=[],elapsed=0,pulse=null)=>brainRuleNetwork(rules,points,
    windowStarts(zone.programs,s,elapsed),windowRuns(zone.programs,r,elapsed),pulse);
  const sample=(entity_id,state,seconds=1)=>acceptReadings(zones,[{entity_id,member_id:rule.refs.find(x=>x.entity_id===entity_id).member_id,
    device_id:null,state,attributes:{},last_updated:'2027-01-01T00:00:0'+seconds+'Z'}]);
  return {rule,rules,points,start,running,network,sample,brainSignalStrokes};
}

test('HA rule with motion, presence, lux, light and SoundCloud: reference ≠ executed branch',async()=>{
  const {rule,start,running,network,brainSignalStrokes}=await graph();
  assert.ok(rule.program.moduleRoles.includes('soundcloud'));
  assert.equal(rule.refs.length,5);
  const idle=network(),justStarted=network(start),run=network(start,running),ongoing=network(start,running,21000);
  assert.equal(idle.starts.length+idle.running.length,0);
  assert.equal(justStarted.starts.length,1);
  assert.equal(justStarted.activeLinks.length,0,'a native start does not prove a linear route');
  assert.equal(justStarted.originLinks.length,5*3*2,'only the automation end is highlighted');
  assert.deepEqual(run.runLinks,[],'the count does not prove which target was reached');
  assert.deepEqual(run.lines,idle.lines,'keep every configured spoke at its original weight');
  assert.equal(run.running.length,1);
  assert.deepEqual(run.originLinks,justStarted.originLinks,'gold stays at the start of each spoke');
  assert.equal(ongoing.starts.length,0);
  assert.deepEqual(run.runLinks,ongoing.runLinks);
  assert.deepEqual(ongoing.running,run.running);
  assert.deepEqual(ongoing.lines,idle.lines);
  assert.deepEqual(ongoing.originLinks,[]);
  assert.deepEqual(network(start,running,35000),idle);
  assert.deepEqual(network([{...start[0],revision:'f'.repeat(64)}],[{...running[0],revision:'f'.repeat(64)}]),idle);
  assert.deepEqual(network([],running.concat(running)),idle);
  const fresh=network(start,running,0,{id,started:5000});
  const width=ms=>Math.max(...brainSignalStrokes(fresh,ms).map(s=>s.width));
  assert.ok(width(0)>=1.75&&width(0)<=2.65);
  assert.ok(width(1200)<4);
  assert.ok(width(1200)>width(0));
  assert.equal(width(-1),width(0));
  assert.deepEqual(network(start,running,0,{id,started:4999}).flashLinks,[]);
  assert.deepEqual(network(start,running,0,{id:'automation.other',started:5000}).flashLinks,[]);
  assert.deepEqual(brainSignalStrokes(run,1200),brainSignalStrokes(run,0),'no widening of unrelated links');
});

test('Local endpoint states follow the original HA samples independently of starts and effects',async()=>{
  const {network,sample,rule,points}=await graph();
  const live=()=>network().lit.map(p=>points.findIndex(x=>x.position===p)).sort();
  assert.deepEqual(live(),[1],'0 lx, paused media and an active zone anchor do not count as active targets');
  sample('light.room','on');
  assert.deepEqual(live(),[1,4]);
  sample('light.room','off',0);
  assert.deepEqual(live(),[1,4],'late event does not extinguish the light');
  sample('light.room','unknown',2);
  assert.deepEqual(live(),[1]);
  assert.equal(network().starts.length+network().running.length,0);
  rule.refs[0]={...rule.refs[0]};
  assert.deepEqual(live(),[],'a lookalike row is not the bound sample');
});

test('A player can keep playing after a run and stop without a second run',async()=>{
  const {network,sample,start,running}=await graph();
  sample('binary_sensor.motion','off');
  sample('input_boolean.present','on');
  sample('media_player.music','playing');
  const later=network(start,running,36000);
  assert.deepEqual(later.lit,[[2,0,0],[5,0,0]]);
  assert.equal(later.starts.length+later.running.length+later.activeLinks.length,0);
  sample('media_player.music','paused',2);
  sample('input_boolean.present','unavailable',2);
  assert.deepEqual(network().lit,[]);
});

test('A single configured HA helper connects the exact two rules through their existing spokes; state does not become causality',async()=>{
  const {prepareHaZones}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const {zoneFacts}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  const {brainRuleNetwork}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const ids=['binary_sensor.anchor','binary_sensor.motion','input_boolean.gate','input_boolean.twin',
    'sensor.lux','light.a','media_player.a','automation.source','automation.light','automation.other'];
  const entities=ids.map((entity_id,i)=>({id:String(i+1).padStart(32,'0'),entity_id,disabled_by:null,hidden_by:null,
    labels:i===0?['habitus_zone','room']:['room']}));
  const states=ids.map((entity_id,i)=>({entity_id,state:i===4?'0':i===6?'playing':'on',
    attributes:i<=1?{device_class:'occupancy'}:i===4?{device_class:'illuminance',unit_of_measurement:'lx'}:{friendly_name:'gleich'},
    last_updated:'2027-01-01T10:00:00Z'}));
  const step=(kind,label,entity,extra={})=>({kind,label,entity,references:[entity],...extra});
  const program=(steps,edges=steps.slice(1).map((_,i)=>[i,i+1]))=>({steps,edges,revision,partial:false,managed:false});
  const programs={
    'automation.source':program([step('trigger','state',ids[1]),step('action','input_boolean.turn_on',ids[2])]),
    'automation.light':program([step('trigger','state',ids[2]),step('condition','numeric_state',ids[4]),
      step('action','light.turn_on',ids[5]),step('action','media_player.play_media',ids[6],{media_source:'SoundCloud'})],[[0,1],[1,2],[1,3]]),
    'automation.other':program([step('trigger','state',ids[3]),step('action','light.turn_on',ids[5])])
  };
  const labels=['habitus_zone','room'].map(label_id=>({label_id,name:label_id}));
  const {zones:[zone]}=prepareHaZones({labels,entities,states,devices:[],areas:[],programs},'r');
  const facts=zoneFacts(zone),byId=new Map(facts.rules.map(r=>[r.id,r]));
  const [a,b,c]=ids.slice(-3).map(i=>byId.get(i));
  const points=[...new Set(facts.rules.flatMap(r=>[r.row,...r.refs]))].map(row=>({descriptor:{member_id:row.member_id},position:[ids.indexOf(row.entity_id),0,0]}));
  const empty=new Map(),paint=(running=empty,placed=points)=>brainRuleNetwork(facts.rules,placed,empty,running);
  assert.equal(facts.junctions.length,1);
  const [joint]=facts.junctions;
  assert.equal(joint.member.entity_id,ids[2]);
  assert.equal(joint.writer,a.program);assert.equal(joint.reader,b.program);assert.equal(c.junctions.length,0);
  assert.equal(a.junctions[0],joint);assert.equal(b.junctions[0],joint);
  const n=paint();
  assert.deepEqual(n.junctionPoints,[[2,0,0]]);
  assert.equal(n.handoverLinks.length,2*9*2);
  assert.equal(n.lines.length,(2+4+2-2)*9*2);
  assert.equal(n.runLinks.length,0);
  assert.ok(n.lit.some(p=>p[0]===6));
  const running=paint(new Map([[a.id,{revision,current:1}]]));
  assert.deepEqual(running.handoverLinks,n.handoverLinks,'running does not supersede either configured handover');
  assert.deepEqual(running.running,[[7,0,0]]);
  assert.deepEqual(running.runLinks,[]);
  const parallel=paint(new Map([[a.id,{revision,current:1}],[b.id,{revision,current:2}]]));
  assert.deepEqual(parallel.running,[[7,0,0],[8,0,0]]);
  assert.deepEqual(parallel.lines,n.lines);
  assert.deepEqual(parallel.runLinks,[]);
  assert.deepEqual(parallel.handoverLinks,n.handoverLinks);
  assert.deepEqual(running.junctionPoints,n.junctionPoints);
  assert.deepEqual(paint(empty,points.filter(p=>p.descriptor.member_id!==a.member)).junctionPoints,[],
    'missing writer point must not invent a relation');
  b.revision='0'.repeat(64);
  assert.deepEqual(paint().junctionPoints,[]);
});

test('Sun gate and SoundCloud controller remain captions only in the actual composed Brain, never targets',async()=>{
  const {prepareHaZones}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const {composeSelectedStockZonePane}=await import('../pilotsuite/web/stock-selected-zone-pane.mjs');
  const {default:{plan}}=await import('../pilotsuite/web/native-habitus-layout.js');
  const {designFor}=await import('../pilotsuite/web/ha-presentation.mjs');
  const {BRAIN_DESIGN_MESH}=await import('../pilotsuite/web/brain-semantic-mesh.mjs');
  const {projectBrainScene}=await import('../pilotsuite/web/brain-scene-bridge.mjs');
  const {prepareBrainScene3D}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const {makeStockPresentationDocument}=await import('./new_domain/independent-selected-stock-apprequests.test.mjs');
  const ids=['binary_sensor.anchor','binary_sensor.motion','input_boolean.gate','automation.sound'];
  const labels=[{label_id:'habitus_zone'},{label_id:'a',name:'Flur'}];
  const entities=ids.map((entity_id,i)=>({id:String(i+1).padStart(32,'0'),entity_id,disabled_by:null,hidden_by:null,
    labels:i===0?['habitus_zone','a']:['a']}));
  const states=ids.map((entity_id,i)=>({entity_id,state:'on',attributes:i<2?{device_class:'occupancy'}:{},
    last_updated:'2027-01-01T10:00:00Z'}));
  const step=(kind,label,entity,references)=>({kind,label,entity,references});
  const controller=(intent,references)=>({...step('action','script',null,references),
    media_source:'SoundCloud',media_via:'controller',media_intent:intent});
  const programs={[ids[3]]:{revision,partial:true,steps:[
    step('trigger','state',ids[1],[ids[1]]),{...step('condition','sun',null,[]),after:'sunset',after_offset:'-00:30:00',
      before:'sunrise',before_offset:'00:15:00'},controller('ein',[ids[1],ids[2]]),
    step('condition','sun.is_set',null,[]),controller('aus',[])],edges:[[0,1],[1,2],[0,3],[3,4]]}};
  const {zones:[zone]}=prepareHaZones({labels,entities,states,devices:[],areas:[],programs},'r');
  const out=composeSelectedStockZonePane(makeStockPresentationDocument(),zone.input,{plan,stockSnapshotText:m=>m.state});
  assert.equal(out.status,'assembled');
  const layout=designFor({zones:[zone],slots:[{zone_id:zone.scope.zone_id,label_id:'a',shape_id:BRAIN_DESIGN_MESH.slots[0].shape_id}]},true);
  const scene=projectBrainScene(out.appView,layout),binding=prepareBrainScene3D(scene).slots[0].binding;
  assert.equal(binding.edges.length,0);
  assert.deepEqual(binding.captions.map(p=>[p.to.label,p.to.member_id,p.drawn,p.status]),[
    ['HA-Sonnenstand · Nach Sonnenuntergang −00:30:00 · Vor Sonnenaufgang +00:15:00',null,false,'configured'],
    ['SoundCloud · Steuerung vorgesehen · ein',null,false,'configured'],
    ['HA-Sonnenstand · Sonne unter Horizont',null,false,'configured'],
    ['SoundCloud · Steuerung vorgesehen · aus',null,false,'configured']
  ]);
});

test('A later light ON cannot revive a completed linear OFF route or identify the caller',async()=>{
  const {start,running,network,sample,points}=await graph({shutdown:true});
  const endpoint=points[2].position;
  const before=network(start,running);
  assert.ok(before.routeLinks.length>0);
  assert.ok(before.lit.includes(endpoint));
  sample('light.room','off',1);
  const finished=network(start,[],500);
  assert.equal(finished.routeLinks.length,0);
  assert.ok(!finished.lit.includes(endpoint));
  sample('light.room','on',2);
  const on=network(start,[],1000);
  assert.ok(on.lit.includes(endpoint));
  assert.deepEqual(on.originLinks,finished.originLinks,'start has its own lifetime');
  for(const key of ['runLinks','routeLinks','running','flashLinks'])assert.deepEqual(on[key],[]);
  const later=network(start,[],21000);
  assert.ok(later.lit.includes(endpoint));
  for(const key of ['activeLinks','routeLinks','runLinks','originLinks','starts'])assert.deepEqual(later[key],[]);
});
