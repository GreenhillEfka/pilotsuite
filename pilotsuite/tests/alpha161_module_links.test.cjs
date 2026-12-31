'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');

const group='binary_sensor.pair',lux='sensor.meter',helper='input_number.limit';
const lamp='light.one',player='media_player.one',automation='automation.existing';
const key=n=>String(n).padStart(32,'0'),zone_id='ha-zone-'+key(1);
const revision='b'.repeat(64);

async function fixture({state='unavailable',attrs={},localHelper=true,localSensor=true,fixed=false,
  managed=false,partial=false,helperState='37',helperAttrs={},blueprint=false,configure=null}={}){
  const {prepareHaZones}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const {zoneFacts,modulePlan,stepLinks}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  const {helperAvailability,ruleChoices}=await import('../pilotsuite/web/ha-rules.mjs');
  const entities=[],states=[],labels=['habitus_zone','a','b'].map(label_id=>({label_id,name:label_id}));
  function add(entity_id,state,attributes={},tags=['a'],extra={}){
    entities.push({entity_id,id:key(entities.length+1),labels:tags,disabled_by:null,hidden_by:null,...extra});
    states.push({entity_id,state,attributes,last_updated:'2026-12-20T09:59:59Z'});
  }
  add('binary_sensor.anchor','on',{device_class:'occupancy'},['habitus_zone','a']);
  add(group,'on',{},['a'],{value_origin:'group'});
  add(lux,state,{device_class:'illuminance',unit_of_measurement:'lx',...attrs},localSensor?['a']:['b']);
  if(!fixed)add(helper,helperState,{unit_of_measurement:'lx',...helperAttrs},localHelper?['a']:[]);
  add(lamp,'off');
  add(player,'paused');
  add(automation,'off');
  const step=(kind,label,entity,fields={})=>({kind,label,entity,references:entity?[entity]:[],...fields});
  const threshold=fixed?{value:35}:{helper};
  const steps=[
    step('trigger','state',group,{from:'off',to:'on',...(managed?{minutes:0}:{})}),
    step('condition','numeric_state',lux,blueprint?{}:{
      references:fixed?[lux]:[helper,lux],
      ...(managed?(fixed?{below:35}:{helper}):{declared:{role:'threshold',...threshold}})}),
    step('condition','time',null,{after:'22:00:00',before:'06:00:00'}),
    step('action','light.turn_on',lamp)
  ];
  if(!managed)steps.push(step('action','media_player.select_source',player,{media_source:'SoundCloud'}));
  const detail={steps,revision,managed,partial,edges:steps.slice(1).map((_,i)=>[i,i+1])};
  if(blueprint)detail.blueprint_inputs=[lux,helper,lamp];
  configure?.(detail,add);
  const helper_hints=blueprint?[{zone:zone_id,automation,role:'lux_grenze_entitaet',entity_id:helper}]:[];
  const sensor_groups=[{zone_id,label_id:'a',member_id:'registry:'+key(2),kind:'presence',reported:2,total:2}];
  const {zones:[zone]}=prepareHaZones({labels,entities,states,devices:[],areas:[],programs:{[automation]:detail},
    helper_hints,sensor_groups},'sample');
  const view=zoneFacts(zone),[rule]=view.rules;
  return {zone,view,rule,plan:modulePlan(zone,view),source:ruleChoices(zone).sensors,
    field:rule.program.parameters.find(p=>p.role==='threshold'),node:rule.program.graph.nodes[1],
    status:helperAvailability(zone,'threshold',rule),links:stepLinks(zone,rule,'n1').map(r=>r.entity_id)};
}

test('Existing local threshold binding survives a missing lux report in the same module and Brain graph',async()=>{
  for(const [state,caption] of [['unknown','Luxmessung unbekannt'],['unavailable','Luxmessung nicht verfügbar']]){
    const {view,zone,field,rule,plan,source,node,links,status}=await fixture({state});
    assert.equal(source[0].eid,lux);
    assert.equal(view.lux,null);
    assert.equal(status,'bound');
    assert.equal(field.helper,helper);
    assert.equal(field.sourceState,state);
    assert.equal(field.value,undefined);
    assert.equal(field.entity,lux);
    assert.equal(field.node,node.node_id);
    assert.deepEqual(links,[helper,lux]);
    assert.match(node.label,/Luxgrenze über input_number\.limit · gemeldet 37 lx/);
    assert.ok(node.label.includes(caption));
    const [context]=zone.input.companions.ruleInputs;
    assert.equal(context.rules[0],rule.program.graph);
    assert.deepEqual(context.evidence,[]);
    assert.deepEqual(rule.program.moduleRoles,['presence','lux','time','light','media_player','soundcloud']);
    assert.equal(rule.program.graph.edges.length,4);
    assert.equal(plan.lightRules[0],rule);
    assert.equal(plan.moodRules[0],rule);
    assert.equal(plan.gap,false);
    assert.equal(rule.state,'off');
    assert.equal(rule.program.recipe,null);
  }
});

test('Live threshold replaces only the helper reading, preserving branch, lux outage, alias and fixed threshold',async()=>{
  const {acceptReadings}=await reviewApi();
  const limits={min:0,max:100,step:1,unit_of_measurement:'lx'};
  for(const state of ['unavailable','unknown']){
    const {zone,node,rule}=await fixture({state,helperAttrs:limits,attrs:{friendly_name:'Raum 37 lx'},
      configure({steps,edges}){
        steps[1].branch=['Dann','Parallel 2'];
        steps.push({kind:'condition',label:'numeric_state',entity:lux,references:[lux],declared:{role:'threshold',value:35}});
        edges.push([0,steps.length-1]);
      }});
    const initial=node.label,fixed=rule.program.graph.nodes.at(-1),constant=fixed.label;
    assert.match(initial,/Dann › Parallel 2.*gemeldet 37 lx · Luxmessung.*Raum 37 lx/);
    assert.match(constant,/35 lx · Luxmessung/);
    const member=rule.refs.find(row=>row.entity_id===helper);
    for(const [i,value] of ['42','unavailable','0'].entries()){
      const updates=acceptReadings([zone],[{member_id:member.member_id,entity_id:helper,device_id:null,state:value,
        attributes:value==='unavailable'?{}:limits,last_updated:'2026-12-20T10:00:0'+i+'Z'}]);
      assert.equal(updates.size,1);
      const next=value==='unavailable'?'Wert offen':value+' lx';
      assert.equal(node.label,initial.replace('gemeldet 37 lx','gemeldet '+next));
      assert.equal(fixed.label,constant);
    }
  }
});

test('A measured zero stays distinct from a missing sensor or helper, with no inferred fixed value',async()=>{
  const zero=await fixture({state:'0'});
  assert.equal(zero.view.lux,'0 lx');
  assert.equal(zero.field.helper,helper);
  assert.equal(Object.hasOwn(zero.field,'sourceState'),false);
  assert.doesNotMatch(zero.node.label,/Luxmessung/);
  const missing=await fixture({helperState:'unknown',partial:true});
  assert.equal(missing.rule.partial,true);
  assert.equal(missing.field.helper,helper);
  assert.match(missing.node.label,/Wert offen/);
  assert.doesNotMatch(missing.node.label,/\b0 lx/);
  const managed=await fixture({managed:true});
  assert.equal(managed.status,'bound');
  assert.equal(managed.rule.program.recipe,null);
});

test('A declared constant remains legible without granting a new helper offer on missing reports',async()=>{
  for(const managed of [false,true]){
    const {node,rule,status,view}=await fixture({managed,fixed:true});
    assert.match(node.label,/35 lx · Luxmessung nicht verfügbar/);
    assert.equal(status,'uncertain');
    assert.equal(view.lux,null);
    assert.equal(rule.program.recipe?.below,managed?35:undefined);
  }
});

test('No fallback from a foreign reference, malformed measurement provenance or an untyped blueprint list',async()=>{
  for(const args of [{localSensor:false},{localHelper:false},...[
    {device_class:'power'},{unit_of_measurement:'W'},{unit_of_measurement:null},
    {assumed_state:true},{restored:true},{restored:null},{assumed_state:0}].map(attrs=>({attrs}))]){
    const {field,status,node}=await fixture(args);
    assert.equal(field,undefined);
    assert.equal(status,'uncertain');
    assert.doesNotMatch(node.label,/Luxgrenze über/);
  }
  const pending=await fixture({blueprint:true,localHelper:false});
  assert.equal(pending.zone.helperHints.length,1);
  assert.ok(!pending.rule.refs.some(r=>r.entity_id===helper));
  const tagged=await fixture({blueprint:true});
  assert.equal(tagged.zone.helperHints.length,0);
  assert.ok(tagged.rule.refs.some(r=>r.entity_id===helper));
  assert.equal(tagged.field,undefined);
  assert.deepEqual(tagged.links,[lux]);
});

const reviewApi=()=>import('../pilotsuite/web/ha-zone-data.mjs');
function localPath(d){
  d.steps.pop();d.edges.pop();
  d.steps[0].declared={role:'duration',value:0};
  d.steps[3].declared={role:'brightness',value:68};
}

test('Review of one disabled native rule keeps zero, a fixed threshold and brightness in path order',async()=>{
  const {standardReview}=await reviewApi();
  const {zone,rule}=await fixture({state:'0',fixed:true,configure:localPath});
  const p=rule.program,before=structuredClone(p);
  assert.equal(rule.state,'off');
  const review=standardReview(zone,p);
  assert.deepEqual(review,{rule_id:automation,rule_revision:revision,fixed:p.parameters,bound:[]});
  assert.deepEqual(review.fixed.map(x=>[x.role,x.value,x.unit]),
    [['duration',0,'min'],['threshold',35,'lx'],['brightness',68,'%']]);
  assert.deepEqual(p,before);
  assert.equal(p.recipe,null);
});

test('Review separates native helper IDs from literal settings and never borrows a helper reading',async()=>{
  const {standardReview}=await reviewApi();
  const {zone,rule}=await fixture({state:'5',managed:true,configure(d,add){
    const target=d.steps.at(-1);
    add('input_number.percent','71',{unit_of_measurement:'%'});
    target.helper='input_number.percent';
    target.references.unshift(target.helper);
  }});
  const review=standardReview(zone,rule.program);
  assert.deepEqual(review.fixed.map(f=>[f.role,f.value]),[['duration',0]]);
  assert.deepEqual(review.bound.map(f=>[f.role,f.helper,f.value]),
    [['threshold',helper,undefined],['brightness','input_number.percent',undefined]]);
  const all=await fixture({state:'1',managed:true,configure(d,add){
    add('input_number.wait','5',{unit_of_measurement:'min'});
    const trigger=d.steps[0];
    delete trigger.minutes;trigger.helper='input_number.wait';trigger.references.push(trigger.helper);
  }});
  const boundOnly=standardReview(all.zone,all.rule.program);
  assert.deepEqual(boundOnly.fixed,[]);
  assert.deepEqual(boundOnly.bound.map(f=>f.role),['duration','threshold']);
});

test('Partial, special, non-linear and untyped paths yield no standardisation hint',async()=>{
  const {standardReview}=await reviewApi();
  for(const args of [{},{partial:true,configure:localPath},
    ...[d=>d.steps[0].label='event',d=>d.steps[3].label='light.toggle',
      d=>d.steps[3].branch=['Sonst'],d=>d.edges[2]=[1,3],d=>d.edges.push([3,1]),
      d=>d.steps.forEach(s=>delete s.declared)].map(change=>({configure(d){localPath(d);change(d);}}))]){
    const {zone,rule}=await fixture({state:'3',fixed:true,...args});
    assert.equal(standardReview(zone,rule.program),null);
  }
});

test('A matching name cannot repair foreign scope, revision, node, role or helper identity',async()=>{
  const {standardReview}=await reviewApi();
  const prepare=()=>fixture({state:'3',managed:true});
  const foreign=await prepare();
  for(const change of [
    (z,p)=>p.graph.scope.snapshot_id='old',(z,p)=>p.graph.scope.zone_id='other',
    (z,p)=>p.graph.scope.revision='old',(z,p)=>p.graph.rule_id='automation.other',
    (z,p)=>p.startRevision='1'.repeat(64),(z,p)=>p.revision='2'.repeat(64),
    (z,p)=>p.graph.rule_revision='3'.repeat(64),(z,p)=>z.programs.push({...p}),
    (z,p)=>p.parameters.push({...p.parameters[0]}),(z,p)=>p.parameters[0].value=-1,
    (z,p)=>p.parameters[1].helper='input_number.other',(z,p)=>p.parameters[1].value=37,
    (z,p)=>p.graph.nodes[1].member_ids[1]='registry:other',(z,p)=>p.parameters[1].node='n0',
    (z,p)=>p.parameters[1].unit='min',(z,p)=>p.parameters[1].entity=lamp,
    (z,p)=>p.parameters[1].entity=helper,(z,p)=>p.parameters[1].node='n2',
    (z,p)=>p.startRevision=p.revision=p.graph.rule_revision='4'.repeat(64)]){
    const {zone,rule}=await prepare();
    assert.equal(standardReview(zone,foreign.rule.program),null);
    change(zone,rule.program);
    assert.equal(standardReview(zone,rule.program),null,String(change));
  }
});

test('Zeit und Musik zeigen dieselbe Automation, der Standardvorschlag bleibt bei Sonderlogik aus',async()=>{
  const mixed=await fixture({state:'0'});
  assert.deepEqual(mixed.plan.timeRules,[mixed.rule]);
  assert.deepEqual(mixed.plan.musicRules,[mixed.rule]);
  assert.equal(mixed.plan.reviews.size,0);
  assert.equal(mixed.plan.gap,false);
  const local=await fixture({state:'0',fixed:true,configure:localPath});
  assert.equal(local.plan.reviews.size,1);
  assert.equal(local.plan.reviews.get(local.rule)?.rule_id,automation);
  assert.deepEqual(local.plan.reviews.get(local.rule)?.fixed.map(f=>f.value),[0,35,68]);
  assert.deepEqual(local.plan.musicRules,[]);
  assert.equal(local.plan.gap,false);
});
