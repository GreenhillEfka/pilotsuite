'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');

const revision='d'.repeat(64),id='automation.path';
async function graph({shutdown=false,blueprint=false}={}){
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
  if(blueprint){
    add('input_number.limit','75',{unit_of_measurement:'lx',min:0,max:300,step:1});
    add('automation.z_blueprint','off');
    programs['automation.z_blueprint']={revision,managed:false,partial:true,
      blueprint_inputs:['input_number.limit','sensor.lux','light.room'],
      blueprint_roles:[{role:'lux',entity_id:'sensor.lux'}]};
  }
  const {zones}=prepareHaZones({labels,entities,states,devices:[],areas:[],programs},'r');
  const [zone]=zones,{rules}=zoneFacts(zone),[rule]=rules;
  const points=[rule.row,...rule.refs].map(({member_id},i)=>({descriptor:{member_id},position:[i,0,0]}));
  const start=[{entity_id:id,revision,started_ms:5000,age_ms:0}],running=[{entity_id:id,revision,current:1}];
  const network=(s=[],r=[],elapsed=0,pulse=null)=>brainRuleNetwork(rules,points,
    windowStarts(zone.programs,s,elapsed),windowRuns(zone.programs,r,elapsed),pulse);
  const sample=(entity_id,state,seconds=1)=>acceptReadings(zones,[{entity_id,member_id:rule.refs.find(x=>x.entity_id===entity_id).member_id,
    device_id:null,state,attributes:{},last_updated:'2027-01-01T00:00:0'+seconds+'Z'}]);
  return {zone,rule,rules,points,start,running,network,sample,brainSignalStrokes};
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

// Fictional local membership in a fixed camera, independent of a browser or HA.
test('Brain line hits preserve scope, deduplicate one rule and keep overlapping zones separate',async()=>{
  const {brainCameraFrame,brainLineChoices,brainRuleNetwork}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const {rule,rules,points}=await graph();
  const frame=brainCameraFrame({target:[0,0,0],radius:1.68},1,[0,0,1]);
  const {zone_id,snapshot_id,revision:rev}=rule.program.graph.scope;
  const scope={zone_id,snapshot_id,revision:rev},other={...scope,zone_id:'other'};
  const binding={scope},lines=[];
  points[0].position=[-.5,0,0];
  points[1].position=[.5,0,0];
  const n=brainRuleNetwork(rules,points.slice(0,2),new Map(),new Map(),null,
    (rule,a,b)=>lines.push({binding,rule,a,b}));
  assert.equal(lines.length,1,'the nine dashes are one link; no invisible targets');
  assert.equal(n.lines.length,18);
  const centre={x:0,y:0,width:600,height:400};
  const at=(offset,touch=false)=>brainLineChoices(lines,frame,{...centre,y:offset*2/centre.height,touch});
  assert.equal(at(0)[0].scope,scope);
  assert.equal(at(0)[0].rule,rule);
  assert.equal(at(0)[0].edge,null,'a membership is not a directed execution');
  assert.equal(at(5).length,0);
  assert.equal(at(5,true).length,1);
  assert.equal(at(8,true).length,0);
  assert.equal(at(NaN).length,0);
  lines.push({...lines[0],binding:{scope:other}});
  lines.push({...lines[0]});
  assert.deepEqual(at(0).map(hit=>hit.scope),[scope,other]);
  assert.equal(brainLineChoices(lines,frame).length,2,'keyboard includes the two memberships');
  const row={...rule.row,entity_id:'automation.other',member_id:'other'};
  const peer={...rule,id:row.entity_id,member:row.member_id,row,program:{...rule.program,row}};
  lines.push({...lines[0],rule:peer,a:[0,-.5,0],b:[0,.5,0]});
  assert.deepEqual(at(0).map(hit=>hit.rule),[rule,rule,peer]);
  assert.deepEqual(at(24).map(hit=>hit.rule),[peer]);
  assert.deepEqual(brainLineChoices([{...lines[0],binding:{scope:{...scope,snapshot_id:'stale'}}}],frame,centre),[]);
  assert.deepEqual(brainLineChoices([{...lines[0],rule:{...rule,revision:'stale'}}],frame,centre),[]);
});

test('A verified Blueprint input without steps stays selectable beside an overlapping rule',async()=>{
  const {brainCameraFrame,brainRuleNetwork,brainLineCollector,brainLineChoices}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const {brainLineRule}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  const {zone,rules}=await graph({blueprint:true});
  const native=rules.find(r=>r.id===id),blueprint=rules.find(r=>r.id==='automation.z_blueprint');
  assert.equal(blueprint.program.graph,null);
  assert.equal(blueprint.state,'off');
  const a=[-.5,0,0],b=[.5,0,0];
  const points=[native.row,blueprint.row,...blueprint.refs].map((row,i)=>
    ({descriptor:{member_id:row.member_id},position:i<2?a:b}));
  const lines=[],collect=brainLineCollector(lines,{scope:zone.scope});
  const drawn=brainRuleNetwork(rules,points,new Map(),new Map(),null,collect);
  assert.equal(drawn.dim.length,54,'all three configured Blueprint references remain visible');
  assert.equal(drawn.activeLinks.length+drawn.runLinks.length+drawn.starts.length,0);
  assert.equal(lines.filter(l=>l.rule===blueprint).length,2,'one numeric helper and one verified sensor role');
  const frame=brainCameraFrame({target:[0,0,0],radius:1},1,[0,0,1]);
  for(const point of [null,{x:0,y:0,width:480,height:360}]){
    const hits=brainLineChoices(lines,frame,point);
    assert.deepEqual(new Set(hits.map(h=>h.rule)),new Set([native,blueprint]));
    assert.equal(hits.length,2,'no duplicate for multiple overlapping inputs');
    const hit=hits.find(h=>h.rule===blueprint);
    assert.equal(hit.edge,null);
    assert.equal(brainLineRule(zone,rules,hit.scope,hit.rule.id,hit.rule.revision,hit.edge),blueprint);
    assert.equal(brainLineRule(zone,rules,hit.scope,hit.rule.id,hit.rule.revision,'e0'),null);
  }
});

test('A Blueprint spoke needs its exact original reference and revision, never an inferred step',async()=>{
  const {brainLineCollector}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const {zone,rules}=await graph({blueprint:true});
  const r=rules.find(rule=>rule.id==='automation.z_blueprint');
  const helper=r.refs.find(row=>row.domain==='input_number');
  const lines=[],collect=brainLineCollector(lines,{scope:zone.scope}),a=[0,0,0],b=[1,0,0];
  collect({...r,revision:null},a,b,null,helper);
  collect({...r,program:{...r.program,startRevision:null}},a,b,null,helper);
  collect({...r,program:{...r.program,startRevision:'c'.repeat(64)}},a,b,null,helper);
  collect(r,a,b,'e0',helper);
  collect(r,a,b,null,{...helper});
  collect(r,a,b,null,r.refs.find(row=>row.domain==='light'));
  collect(r,a,b);
  assert.equal(lines.length,0);
  collect(r,a,b,null,helper);
  assert.equal(lines.length,1);
});

test('Only the rendered directed path supplies an edge, never the separate violet simulation',async()=>{
  const {brainCameraFrame,drawBrainRulePaths,brainLineChoices}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const {rule}=await graph();
  const frame=brainCameraFrame({target:[0,0,0],radius:1},1,[0,0,1]);
  const a=[-.5,0,0],b=[.5,0,0],c=[-.5,.5,0];
  const positions=['A','B','C'].map((member_id,i)=>({member_id,position:[a,b,c][i]}));
  const path={a,b,rule:{rule_id:rule.id},edge:rule.program.graph.edges[0],status:'configured'};
  const focused={positions,scope:rule.program.graph.scope,edges:[path],captions:[]};
  const offered=[];
  const render=placed=>drawBrainRulePaths({focused,placed,programMember:()=>null,color:()=>[0,0,0],gl:{},
    gpu:{dynamic(){}},rehearsal:{anchor:'A',target:'C',message:'Test',reached:true},dpr:1,
    onPath:(p,start,end)=>offered.push({binding:focused,rule,edge:p.edge.edge_id,a:start,b:end})});
  render(new Map([['A',a],['C',c]]));
  assert.equal(offered.length,0,'hidden end and visible simulation do not make a rule line');
  render(new Map([['A',a],['B',b],['C',c]]));
  assert.equal(offered.length,1);
  const at={x:0,y:0,width:300,height:300};
  assert.equal(brainLineChoices(offered,frame,at)[0].edge,path.edge.edge_id);
  offered.push({...offered[0],edge:rule.program.graph.edges[1].edge_id});
  const same=brainLineChoices(offered,frame,at);
  assert.equal(same.length,1);
  assert.equal(same[0].edge,null,'indistinguishable steps open the rule, never an assumed branch');
});

test('Only a clear miss on the device and its children can select a line behind them',async()=>{
  const {pickProjectedPoint}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const marker={id:'light',x:.51,y:.5},centre={group:{},x:.49,y:.5};
  const member={member_id:'light'};
  let lineChecks=0;
  const hit=x=>pickProjectedPoint([marker],[member],x,0,400,300,[centre],()=>lineChecks++);
  assert.equal(hit(.02),member);
  assert.equal(hit(-.02),centre);
  assert.equal(hit(0),null);
  assert.equal(lineChecks,0);
  assert.equal(hit(.2),null);
  assert.equal(lineChecks,1);
});

test('Brain rule buttons distinguish visible aliases, with one label per rule',async()=>{
  const {brainRuleTitles}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const second='automation.second',third='automation.third';
  const captions=[id,id,second,third].map(rule_id=>({rule:{rule_id,label:
    rule_id===third?'Einzelregel':rule_id===id?'Licht abends':'Licht  abends'}}));
  const titles=brainRuleTitles({captions},[],()=>null);
  assert.equal(titles.size,3);
  assert.equal(titles.get(id),'Licht abends · '+id);
  assert.equal(titles.get(second),'Licht  abends · '+second);
  assert.equal(titles.get(third),'Einzelregel');
});

test('Current HA effect evidence is bound to the exact source, literal action, observed transition and latest native target; never inferred from ON',async()=>{
  const {prepareHaZones,acceptReadings,verifiedActiveEffects}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const {zoneFacts}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  const {brainRuleNetwork}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const ts=n=>'2027-01-02T08:30:0'+n+'.000000Z',labels=['habitus_zone','a','b'].map(label_id=>({label_id,name:label_id}));
  const entities=[],states=[],programs={};
  const add=(eid,tag,state,attrs={},more={})=>{
    const row={entity_id:eid,id:String(entities.length+1).padStart(32,'0'),
      labels:Array.isArray(tag)?tag:[tag],hidden_by:null,disabled_by:null,...more};
    entities.push(row);states.push({entity_id:eid,state,attributes:attrs,last_updated:ts(0)});return 'registry:'+row.id;
  };
  const names={};
  for(const z of ['a','b']){
    const source='binary_sensor.motion_'+z,target='light.target_'+z,aid='automation.trigger_'+z;
    add('binary_sensor.anchor_'+z,['habitus_zone',z],'off',{device_class:'occupancy'});
    const src=add(source,z,'off',{device_class:'motion'}),dst=add(target,z,'off'),
      other=add('light.peer_'+z,z,'off'),cond=add('input_boolean.condition_'+z,z,'on'),a=add(aid,z,'on');
    names[z]={source,target,aid,src,dst,other,cond,a};
    const step=(kind,label,entity)=>({kind,label,entity,references:[entity]});
    programs[aid]={revision,managed:false,partial:false,
      steps:[{...step('trigger','state',source),from:'off',to:'on'},
        step('condition','state','input_boolean.condition_'+z),step('action','light.turn_on',target),
        step('action','light.turn_on','light.peer_'+z)],edges:[[0,1],[1,2],[2,3]]};
  }
  const {zones}=prepareHaZones({labels,entities,states,areas:[],devices:[],programs},'current');
  const [za,zb]=['a','b'].map(tag=>zones.find(z=>z.scope.tag===tag));
  const [ra,rb]=[za,zb].map(z=>zoneFacts(z).rules[0]),pick=(r)=>[r.row,...r.refs].map(({member_id},i)=>({descriptor:{member_id},position:[i,0,0]}));
  const events={connected:true,gap:false,signal:revision,structure:revision,revision,snapshot_revision:revision};
  const sample=(entity_id,member_id,state,n,attributes={})=>({entity_id,member_id,state,device_id:null,attributes,last_updated:ts(n)});
  const apply=(data,ev=events)=>{
    const map=verifiedActiveEffects(zones,data,ev);
    ra.activeEffects=map.get(ra.program)??[];rb.activeEffects=map.get(rb.program)??[];
    return [ra,rb].map(r=>brainRuleNetwork([r],pick(r),new Map()).runLinks);
  };
  const [a,b]=['a','b'].map(z=>names[z]);
  const proof={zone_id:za.scope.zone_id,label_id:'a',entity_id:a.aid,revision,source_member_id:a.src,target_member_id:a.dst,
    operation:'light.turn_on',source_at:ts(1),observed_at:ts(2),current_at:ts(2),state:'on'};
  assert.deepEqual(apply([proof]),[[],[]],'declared proof cannot invent current ON before its report');
  const motion=sample(a.source,a.src,'on',1),lamp=sample(a.target,a.dst,'on',2),peer=sample('light.peer_a',a.other,'on',2);
  assert.equal(acceptReadings(zones,[motion,lamp,peer]).size,3);
  assert.deepEqual(apply([]),[[],[]],'matching live ONs still do not identify their cause');
  let [paths,foreign]=apply([proof]);assert.equal(paths.length,4);assert.deepEqual(foreign,[]);
  const points=pick(ra);const end=id=>points.find(p=>p.descriptor.member_id===id).position;
  assert.deepEqual(paths,[end(a.a),end(a.dst),end(a.a),end(a.src)]);
  assert.ok(!paths.includes(end(a.cond))&&!paths.includes(end(a.other)),'only the actual source and proven action, never a condition or another action');
  for(const wrong of [{zone_id:zb.scope.zone_id},{label_id:'b'},{entity_id:b.aid},{revision:'f'.repeat(64)},{source_member_id:b.src},{source_member_id:a.cond},{target_member_id:b.dst},
      {target_member_id:a.cond},{operation:'light.turn_off'},{current_at:ts(1)},{current_at:ts(3)},{observed_at:ts(3)},{source_at:ts(3)},{state:'off'}])
    assert.deepEqual(apply([{...proof,...wrong}]),[[],[]],JSON.stringify(wrong));
  assert.deepEqual(apply([proof,proof]),[[],[]],'duplicate target proof is ambiguous');
  assert.deepEqual(apply([proof,{...proof,source_at:ts(0)}]),[[],[]],'competing evidence cannot win by array order');
  assert.deepEqual(apply([proof],{...events,gap:true}),[[],[]]);
  const rebound={...events,gap:true,effect_epoch:events.structure};
  assert.deepEqual(apply([proof],rebound),[paths,[]],"complete chain in a newly bound stream");
  for(const delta of [{connected:false},{structure:'e'.repeat(64)},{effect_epoch:42},
      {effect_epoch:null},{effect_epoch:'x'.repeat(64)},{effect_epoch:'e'.repeat(64)},
      {gap:false,effect_epoch:'e'.repeat(64)},{gap:undefined}])
    assert.deepEqual(apply([proof],{...rebound,...delta}),[[],[]],"invalid post-reconnect scope");
  assert.deepEqual(apply([proof],{...events,connected:false}),[[],[]]);
  assert.deepEqual(apply(undefined),[[],[]]);
  assert.equal(acceptReadings(zones,[sample(a.target,a.dst,'on',3,{brightness:155})]).size,1);
  assert.deepEqual(apply([proof]),[[],[]],'stale proof cannot reattach to a later state');
  const current={...proof,current_at:ts(3)};
  assert.equal(apply([current])[0].length,4,'same confirmed transition can retain its new exact current state');
  assert.equal(acceptReadings(zones,[sample(a.source,a.src,'off',4)]).size,1);
  assert.equal(apply([current])[0].length,4,'ordinary motion may cease while the confirmed light remains on');
  assert.equal(acceptReadings(zones,[sample(a.target,a.dst,'off',5)]).size,1);
  assert.deepEqual(apply([current]),[[],[]]);
  assert.equal(acceptReadings(zones,[sample(a.target,a.dst,'on',6)]).size,1);
  assert.deepEqual(apply([current]),[[],[]],'manual ON after automatic OFF cannot revive the old cause');
});
