'use strict';
// Pure current-scope projection: no DOM, Home Assistant, service or network.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const oldFetch=globalThis.fetch,oldSocket=globalThis.WebSocket;
let forbidden=0;globalThis.fetch=()=>{forbidden++;throw Error('no reads');};
globalThis.WebSocket=class{constructor(){forbidden++;throw Error('no connection');}};
const edgeKey=row=>JSON.stringify([row.from,row.to,row.roles]),ids=projection=>projection.groups.flatMap(group=>group.ids);
const sort=rows=>[...rows].sort(),rule=(id,patch={})=>({entity:id,sources:[],targets:[],incomplete:false,...patch});
const known={sensorsIncomplete:false,deviceScopeIncomplete:false,topologyUnavailable:false};
(async()=>{
 for(const file of ['../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/pilotsuite/web/app-panel/brain-v7.js']){
  const source=fs.readFileSync(path.resolve(__dirname,file),'utf8').replace(/^import .*?;\n/,'');
  const {brainDenseCoverageProjection:project,brainDenseCoveragePage:page}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
  const anchor='binary_sensor.office',build=(entities,rules=[],coverage=known,extra={})=>project({anchor,entities,rules,coverage,...extra});
  // Verify every primary ID is represented once, every incident exact pair
  // is reachable on a relation page, and there is no 41st concrete node or
  // 129th edge. Context nodes never increase the primary roster count.
  const everyPage=projection=>{
   const allPrimary=[],allEdges=new Set(),allowed=new Set(ids(projection));let count=0;
   assert.equal(allowed.size,projection.knownEntityCount);
   for(const group of projection.groups){
    assert.equal(group.ids.length,group.count);assert.equal(group.pages,Math.ceil(group.count/24));
    for(let i=0;i<group.pages;i++){
     const first=page(projection,group.key,i,0);assert(first);
     assert.deepEqual(first.primaryIds,group.ids.slice(i*24,(i+1)*24));allPrimary.push(...first.primaryIds);
     const prim=new Set(first.primaryIds),expected=projection.links.filter(link=>prim.has(link.from)||prim.has(link.to));
     const seen=new Set();
     for(let j=0;j<first.relationPageCount;j++){
      const part=page(projection,group.key,i,j);assert(part);count++;
      assert.equal(part.anchor,projection.anchor);assert.equal(part.pageCount,group.pages);
      assert.equal(part.relationPageCount,first.relationPageCount);assert.deepEqual(part.primaryIds,first.primaryIds);
      assert(part.primaryIds.length<=24);assert(part.contextIds.length<=16);assert(part.links.length<=128);
      const nodes=new Set([...part.primaryIds,...part.contextIds]);assert.equal(nodes.size,part.primaryIds.length+part.contextIds.length);assert(nodes.size<=40);
      assert([...nodes].every(id=>allowed.has(id)));
      assert.equal(part.knownIncidentLinkCount,expected.length);
      assert.equal(part.knownOffPageIncidentLinkCount,expected.length-part.links.length);
      for(const row of part.links){
       assert(nodes.has(row.from)&&nodes.has(row.to));assert(prim.has(row.from)||prim.has(row.to));
       const key=edgeKey(row);assert(!seen.has(key),'one pair per primary relation-page set');seen.add(key);allEdges.add(key);
      }
     }
     assert.deepEqual(sort(seen),sort(expected.map(edgeKey)));
     assert.equal(page(projection,group.key,i,first.relationPageCount),null);
    }
    assert.equal(page(projection,group.key,group.pages,0),null);
   }
   assert.deepEqual(sort(allPrimary),sort(allowed));assert.equal(new Set(allPrimary).size,allPrimary.length);
   assert.deepEqual(sort(allEdges),sort(projection.links.map(edgeKey)));return count;
  };
  // The actual admitted entity domain supplies the topic, never a new
  // registry lookup or an inferred device type. Every entity/link stays.
  const topics=['sensor.fixture','light.fixture','input_boolean.fixture','media_player.fixture','remote.fixture','climate.fixture','humidifier.fixture','fan.fixture','vacuum.fixture','camera.fixture','cover.fixture','scene.fixture','script.fixture','unknown.fixture'];
  const topicRule=rule('automation.fixture',{sources:[{kind:'state',entity:'sensor.fixture'}],targets:['light.fixture','media_player.fixture','climate.fixture','fan.fixture','vacuum.fixture','cover.fixture','scene.fixture','script.fixture']});
  const categorized=build(topics,[topicRule]);assert.deepEqual(categorized.groups.filter(g=>g.count).map(g=>[g.key,g.ids]),[
   ['sensors',['sensor.fixture']],['lights',['light.fixture']],['helpers',['input_boolean.fixture']],['automations',['automation.fixture']],
   ['media',['media_player.fixture','remote.fixture']],['climate',['climate.fixture','humidifier.fixture']],['ventilation',['fan.fixture']],['cleaning',['vacuum.fixture']],
   ['cameras',['camera.fixture']],['covers',['cover.fixture']],['scenes',['scene.fixture']],['services',['script.fixture']],['other',['unknown.fixture']],
  ]);assert.equal(categorized.knownEntityCount,15);assert.equal(categorized.knownLinkCount,9);everyPage(categorized);
  // Exact threshold around current whole-map point cap, plus 128 and all
  // 512 readable sensors from a current bounded workspace; no ranking.
  for(const size of [0,39,40,41,128,512]){
   const entities=Array.from({length:size},(_,i)=>'sensor.fixture_'+String(i).padStart(3,'0'));
   const projection=build(new Set(entities.reverse()));
   assert.equal(projection.knownEntityCount,size);assert.equal(projection.knownLoadedRuleCount,0);assert.equal(projection.knownLinkCount,0);
   assert.equal(projection.coverage.unknownEntityCount,null);assert.equal(projection.coverage.unknownLinkCount,null);
   assert.equal(projection.coverage.entities,'loaded_known_subset');assert.equal(projection.coverage.topology,'loaded');
   assert.deepEqual(ids(projection),sort(entities));everyPage(projection);
  }
  const admitted=['sensor.temp','binary_sensor.presence','light.desk','switch.plug','input_number.threshold',
   'input_boolean.unrelated','input_select.mode','counter.count','schedule.plan','timer.timer','fan.fan',
   'sensor.shared','sensor.shared','automation.passive'];
  const nested=rule('automation.nested',{sources:[{kind:'state',entity:'sensor.temp'},{kind:'numeric_state',entity:'sensor.temp'},
    {kind:'state',entity:'sensor.foreign'},{kind:'time'}],targets:['light.desk','light.desk','switch.plug','light.foreign'],
    conditions:[{scope:'global',items:[{kind:'and',children:[
      {kind:'numeric_state',entities:['sensor.temp','sensor.foreign'],above:'input_number.threshold',below:'sensor.temp'},
      {kind:'not',children:[{kind:'state',entities:['binary_sensor.presence'],state:'on'}]},
      {kind:'disabled',entities:['input_boolean.unrelated'],children:[{kind:'state',entities:['input_boolean.unrelated']}]},
      {kind:'numeric_state',entities:['sensor.foreign'],above:'input_number.foreign'},
    ]}]}]});
  const plain=rule('automation.other',{sources:[{kind:'state',entity:'sensor.shared'}],targets:['timer.timer'],timer_targets:['timer.timer']});
  const projection=build(admitted,[nested,plain],known,{label_membership:{items:[{entity:'sensor.foreign'}]}});
  assert.equal(projection.knownEntityCount,new Set([...admitted,nested.entity,plain.entity]).size);
  assert.equal(projection.knownLoadedRuleCount,2);assert.deepEqual(projection.loadedRuleIds,['automation.nested','automation.other']);assert.equal(projection.knownLinkCount,7);
  assert.deepEqual(projection.groups.map(row=>[row.key,row.count]),[['sensors',3],['lights',2],['helpers',6],['automations',3],['media',0],['climate',0],['ventilation',1],['cleaning',0],['cameras',0],['covers',0],['scenes',0],['services',0],['other',0]]);
  assert.deepEqual(projection.links,[
   {from:'automation.nested',to:'light.desk',roles:['target']},
   {from:'automation.nested',to:'switch.plug',roles:['target']},
   {from:'automation.other',to:'timer.timer',roles:['target']},
   {from:'binary_sensor.presence',to:'automation.nested',roles:['condition']},
   {from:'input_number.threshold',to:'automation.nested',roles:['threshold']},
   {from:'sensor.shared',to:'automation.other',roles:['trigger']},
   {from:'sensor.temp',to:'automation.nested',roles:['trigger','condition','threshold']},
  ]);
  assert(!JSON.stringify(projection).includes('foreign'));assert.equal(projection.coverage.links,'literal_local_only');
  assert.throws(()=>projection.groups[0].ids.push('sensor.foreign'),TypeError);assert.throws(()=>projection.links[0].roles.push('active'),TypeError);
  assert.throws(()=>{projection.anchor='binary_sensor.foreign';},TypeError);assert.throws(()=>projection.loadedRuleIds.push('automation.passive'),TypeError);
  assert(ids(projection).includes('input_boolean.unrelated'));assert(!projection.links.some(row=>row.from==='input_boolean.unrelated'));
  everyPage(projection);
  // Deterministic regardless of existing source order. The shared entity
  // appears once within this anchor and separately within a second scope.
  const reversed=build([...admitted].reverse(),[plain,nested]);assert.deepEqual(reversed,projection);
  const shared=project({anchor:'binary_sensor.other',entities:['sensor.shared','sensor.second'],rules:[],coverage:known});
  assert.deepEqual(ids(shared),['sensor.second','sensor.shared']);assert.equal(shared.anchor,'binary_sensor.other');
  assert(!ids(projection).includes('sensor.second'));
  // An ambiguous duplicate rule identity is not a valid loaded row, even
  // if one duplicate is already a passive admitted entity.
  const duplicated=build(['light.desk','automation.duplicate'],[
   rule('automation.duplicate',{targets:['light.desk']}),rule('automation.duplicate',{targets:['switch.foreign']}),
   rule('automation.good',{targets:['light.desk']})]);
  assert.equal(duplicated.knownLoadedRuleCount,1);assert(ids(duplicated).includes('automation.duplicate'));
  assert.deepEqual(duplicated.links,[{from:'automation.good',to:'light.desk',roles:['target']}]);
  assert.equal(duplicated.coverage.topology,'partial');assert.equal(duplicated.coverage.links,'partial_literal_local');
  assert(!JSON.stringify(build([], [rule('automation.dupe'),rule('automation.dupe')])).includes('automation.dupe'));
  // Current scope unavailable: stale rules and membership hints never enter
  // the roster or known links. Unknown counts are not inferred as zero.
  const unavailable=build(['sensor.temp'],[nested],{sensorsIncomplete:true,topologyUnavailable:true});
  assert.deepEqual(ids(unavailable),['sensor.temp']);assert.equal(unavailable.knownLoadedRuleCount,0);assert.equal(unavailable.knownLinkCount,0);
  assert.equal(unavailable.coverage.topology,'unavailable');assert.equal(unavailable.coverage.links,'unavailable');
  assert.equal(unavailable.coverage.sensors,'partial_or_unknown');assert.equal(unavailable.coverage.deviceScope,'partial_or_unknown');
  assert.equal(unavailable.coverage.unknownLinkCount,null);
  assert.equal(build([], [nested],{}).coverage.topology,'unavailable');
  assert.equal(build([],Array.from({length:65},(_,i)=>rule('automation.fixture_'+i))).coverage.topology,'unavailable');
  // Malformed/bounded relation content withholds that rule's links, not
  // its known unique loaded entity identity; no guessed role or endpoint.
  const malformed=rule('automation.malformed',{sources:Array.from({length:65},()=>({kind:'state',entity:'sensor.temp'}))});
  const cycle={kind:'and',children:[]};cycle.children.push(cycle);
  const tooMany={kind:'and',children:Array.from({length:32},()=>({kind:'and',children:Array.from({length:2},()=>({kind:'state',entities:['sensor.temp']}))}))};
  let getterCalls=0;
  const inherited=Object.assign(Object.create({above:'input_number.limit'}),{kind:'numeric_state'});
  const hidden=Object.defineProperty({kind:'numeric_state'},'above',{value:'input_number.limit',enumerable:false});
  const accessor=Object.defineProperty({kind:'numeric_state',entities:['sensor.temp']},'above',{enumerable:true,get(){getterCalls++;return 'input_number.limit';}});
  const badRules=[
   malformed,rule('automation.cycle',{conditions:[{scope:'global',items:[cycle]}]}),
   rule('automation.bound',{conditions:[{scope:'global',items:[tooMany]}]}),
   rule('automation.badsource',{sources:[{kind:'time',entity:'sensor.temp'}]}),
   rule('automation.bad_scope',{conditions:[{scope:'not-an-action',items:[{kind:'state',entities:['sensor.temp']}]}]}),
   rule('automation.duplicate_scope',{conditions:[{scope:'global',items:[{kind:'state',entities:['sensor.temp']}]},{scope:'global',items:[]}]}),
   // Review regressions: terminal kinds must never nominate descendants,
   // even with a true incomplete marker; unsupported exact admitted domains
   // do not become configured roles and malformed flags withhold links.
   rule('automation.template_children',{conditions_incomplete:true,conditions:[{scope:'global',items:[
    {kind:'template',children:[{kind:'state',entities:['sensor.temp']}]}]}]}),
   rule('automation.state_children',{conditions:[{scope:'global',items:[{kind:'state',entities:['sensor.temp'],children:[{kind:'state',entities:['sensor.temp']}]}]}]}),
   rule('automation.missing_compound_children',{conditions:[{scope:'global',items:[{kind:'and'}]}]}),
   rule('automation.fan_trigger',{sources:[{kind:'state',entity:'fan.fan'}]}),
   rule('automation.sensor_target',{targets:['sensor.temp']}),
   rule('automation.fan_condition',{conditions:[{scope:'global',items:[{kind:'state',entities:['fan.fan']}]}]}),
   rule('automation.fan_threshold',{conditions:[{scope:'global',items:[{kind:'numeric_state',entities:['sensor.temp'],above:'fan.fan'}]}]}),
   rule('automation.state_bound',{conditions:[{scope:'global',items:[{kind:'state',entities:['sensor.temp'],above:'sensor.temp'}]}]}),
   rule('automation.bad_condition_flag',{conditions_incomplete:'false',targets:['light.desk']}),
   rule('automation.bad_rule_flag',{incomplete:0,targets:['light.desk']}),
   rule('automation.missing_rule_flag',{incomplete:undefined,targets:['light.desk']}),
   rule('automation.unproved_timer_target',{targets:['timer.fixture']}),
   rule('automation.inconsistent_timer_targets',{targets:['timer.fixture'],timer_targets:['timer.other']}),
   rule('automation.unresolved_without_flag',{conditions:[{scope:'global',items:[{kind:'template'}]}],targets:['light.desk']}),
   // Exact backend condition field audit: a missing/private subject yields
   // only {kind}, even when the conditions_incomplete flag is true.
   rule('automation.missing_subject_threshold',{conditions_incomplete:true,conditions:[{scope:'global',items:[{kind:'numeric_state',above:'input_number.limit'}]}]}),
   rule('automation.inherited_threshold',{conditions_incomplete:true,conditions:[{scope:'global',items:[inherited]}]}),
   rule('automation.hidden_threshold',{conditions_incomplete:true,conditions:[{scope:'global',items:[hidden]}]}),
   rule('automation.accessor_threshold',{conditions_incomplete:true,conditions:[{scope:'global',items:[accessor]}]}),

   rule('automation.missing_subject_below',{conditions_incomplete:true,conditions:[{scope:'global',items:[{kind:'numeric_state',below:'sensor.temp'}]}]}),
   rule('automation.missing_subject_state',{conditions_incomplete:true,conditions:[{scope:'global',items:[{kind:'state',state:'on'}]}]}),
   rule('automation.missing_subject_flag',{conditions:[{scope:'global',items:[{kind:'state'}]}],targets:['light.desk']}),
   rule('automation.unsupported_state',{conditions_incomplete:true,conditions:[{scope:'global',items:[{kind:'state',entities:['sensor.temp'],state:'23.5'}]}]}),
   rule('automation.unsupported_state_type',{conditions_incomplete:true,conditions:[{scope:'global',items:[{kind:'state',entities:['sensor.temp'],state:false}]}]}),
   rule('automation.missing_state_flag',{conditions:[{scope:'global',items:[{kind:'state',entities:['sensor.temp']}]}]}),
   rule('automation.numeric_state_value',{conditions_incomplete:true,conditions:[{scope:'global',items:[{kind:'numeric_state',entities:['sensor.temp'],above:20,state:'on'}]}]}),
   rule('automation.numeric_no_bounds_flag',{conditions:[{scope:'global',items:[{kind:'numeric_state',entities:['sensor.temp']}]}]}),
   rule('automation.numeric_unknown_field',{conditions_incomplete:true,conditions:[{scope:'global',items:[{kind:'numeric_state',entities:['sensor.temp'],above:20,value_template:'x'}]}]}),
   rule('automation.compound_state_field',{conditions:[{scope:'global',items:[{kind:'and',children:[{kind:'state',entities:['sensor.temp'],state:'on'}],state:'on'}]}]}),
   rule('automation.terminal_state_field',{conditions_incomplete:true,conditions:[{scope:'global',items:[{kind:'template',state:'on'}]}],targets:['light.desk']}),
   rule('automation.condition_duplicate_subject',{conditions:[{scope:'global',items:[{kind:'state',entities:['sensor.temp','sensor.temp'],state:'on'}]}]}),
   rule('automation.condition_sparse_subject',{conditions:[{scope:'global',items:[{kind:'state',entities:['sensor.temp',,],state:'on'}]}]}),

   rule('automation.condition_group_extra',{conditions:[{scope:'global',items:[{kind:'state',entities:['sensor.temp'],state:'on'}],unexpected:true}]}),
   rule('automation.condition_group_empty',{conditions:[{scope:'global',items:[]}],targets:['light.desk']}),

  ];
  const guarded=build(['sensor.temp','light.desk','fan.fan','timer.fixture','input_number.limit'],[
   ...badRules,rule('automation.valid',{sources:[{kind:'state',entity:'sensor.temp'}],targets:['light.desk'],incomplete:true}),
  ]);
  assert.equal(getterCalls,0);assert.equal(guarded.knownLoadedRuleCount,badRules.length+1);assert.equal(guarded.knownLinkCount,2);
  assert(guarded.links.every(link=>link.from==='automation.valid'||link.to==='automation.valid'));
  assert.equal(guarded.coverage.links,'partial_literal_local');assert.equal(guarded.coverage.topology,'partial');everyPage(guarded);
  // Even an inherited property on the ordinary JSON prototype must not
  // become a threshold through the existing relation helper.
  Object.defineProperty(Object.prototype,'above',{value:'input_number.limit',configurable:true});
  try{
   const polluted=build(['input_number.limit'],[rule('automation.polluted',{conditions_incomplete:true,conditions:[{scope:'global',items:[{kind:'numeric_state'}]}]})]);
   assert.deepEqual(polluted.links,[]);assert.equal(polluted.coverage.topology,'partial');
  }finally{delete Object.prototype.above;}

  // A disabled subtree is inert, not a second topology source. A valid
  // terminal template with a real incomplete flag retains other known links.
  const ignoredDisabled={kind:'disabled',entities:['sensor.foreign'],children:[]};
  ignoredDisabled.children.push({kind:'and',children:[{kind:'state',entities:['sensor.disabled']},ignoredDisabled]});
  const validPartial=build(['sensor.temp','sensor.disabled','light.desk'],[
   rule('automation.disabled_tree',{sources:[{kind:'state',entity:'sensor.temp'}],conditions:[{scope:'global',items:[ignoredDisabled]}]}),
   rule('automation.partial_template',{targets:['light.desk'],conditions_incomplete:true,conditions:[{scope:'global',items:[{kind:'template'}]}]}),
  ]);
  assert.deepEqual(validPartial.links,[
   {from:'automation.partial_template',to:'light.desk',roles:['target']},
   {from:'sensor.temp',to:'automation.disabled_tree',roles:['trigger']},
  ]);
  assert.equal(validPartial.coverage.links,'partial_literal_local');everyPage(validPartial);
  const validFields=build(['sensor.temp','input_number.limit','light.desk'],[
   rule('automation.subject_missing',{targets:['light.desk'],conditions_incomplete:true,conditions:[{scope:'global',items:[{kind:'numeric_state'},{kind:'state'}]}]}),
   rule('automation.predicate_missing',{conditions_incomplete:true,conditions:[{scope:'global',items:[{kind:'state',entities:['sensor.temp']},{kind:'numeric_state',entities:['sensor.temp']}]}]}),
   rule('automation.numeric_valid',{conditions:[{scope:'global',items:[{kind:'numeric_state',entities:['sensor.temp'],above:'input_number.limit',below:42}]}]}),
   rule('automation.state_valid',{conditions:[{scope:'global',items:['on','off','home','not_home','active','idle','paused'].map(state=>({kind:'state',entities:['sensor.temp'],state}))}]}),
  ]);
  assert.deepEqual(validFields.links,[
   {from:'automation.subject_missing',to:'light.desk',roles:['target']},
   {from:'input_number.limit',to:'automation.numeric_valid',roles:['threshold']},
   {from:'sensor.temp',to:'automation.numeric_valid',roles:['condition']},
   {from:'sensor.temp',to:'automation.predicate_missing',roles:['condition']},
   {from:'sensor.temp',to:'automation.state_valid',roles:['condition']},
  ]);
  assert.equal(validFields.coverage.links,'partial_literal_local');everyPage(validFields);
  assert.equal(build(['sensor.valid','invalid id']),null);assert.equal(build(['sensor.'+'a'.repeat(249)]),null);
  assert.equal(build(new Set(Array.from({length:1025},(_,i)=>'sensor.fixture_'+i))),null);
  assert.equal(project({anchor:'sensor.foreign',entities:[],rules:[],coverage:known}),null);
  assert.equal(page(projection,'sensors',-1),null);assert.equal(page(projection,'foreign',0),null);
  assert.equal(page(projection,'sensors',0,NaN),null);
  assert.equal(page({...projection,links:[...projection.links,{from:'sensor.foreign',to:'automation.nested',roles:['trigger']}],knownLinkCount:8},'sensors'),null);
  // An immutable module-issued projection, not a structurally plausible
  // clone, is the sole paging input. Even a forged within-roster edge with
  // allowed role/direction or a duplicate pair cannot become visible.
  for(const forged of [
   {...projection},
   {...projection,links:[...projection.links,{from:'sensor.temp',to:'sensor.shared',roles:['live']}],knownLinkCount:8},
   {...projection,links:[...projection.links,{from:'sensor.temp',to:'automation.other',roles:['trigger']}],knownLinkCount:8},
   {...projection,links:[...projection.links,projection.links[0]],knownLinkCount:8},
  ])assert.equal(page(forged,'sensors',0),null);
  assert.equal(page(JSON.parse(JSON.stringify(projection)),'sensors',0),null);
  // Dense many-to-many stress: all known literal pairs remain reachable across
  // bounded pages, with related endpoints grouped rather than repeating an
  // entire roster for every single sensor. No added read or action.
  const denseSensors=Array.from({length:512},(_,i)=>'sensor.dense_'+String(i).padStart(3,'0'));
  const denseRules=Array.from({length:64},(_,i)=>rule('automation.dense_'+String(i).padStart(2,'0'),{
   sources:denseSensors.slice(0,24).concat(denseSensors.slice(24+(i%12)*40,24+(i%12)*40+40)).map(entity=>({kind:'state',entity})),
   targets:['light.dense'],conditions:[{scope:'global',items:[{kind:'state',entities:['input_boolean.dense_guard'],state:'on'}]}],
  }));
  const start=performance.now(),dense=build([...denseSensors,'light.dense','input_boolean.dense_guard'],denseRules),projectMs=performance.now()-start;
  assert.equal(dense.knownEntityCount,578);assert.equal(dense.knownLoadedRuleCount,64);
  assert.equal(dense.knownLinkCount,64*(64+1+1));
  assert.equal(page(dense,'sensors',0).relationPageCount,12,'24 primary ×64 exact context links in 12 pages of 128, no 96 repeated endpoint slices');
  const before=performance.now(),pages=everyPage(dense),pageMs=performance.now()-before;
  assert.equal(forbidden,0);console.log(file+': exact 39/40/41/128/512 primary union; dense '+dense.knownEntityCount+' IDs, '+dense.knownLinkCount+' directed pairs and '+pages+' bounded relation pages; nested roles, duplicate/shared, foreign/unavailable and malformed withheld; zero reads; '+projectMs.toFixed(2)+' ms projection, '+pageMs.toFixed(2)+' ms all pages');
 }
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>{globalThis.fetch=oldFetch;globalThis.WebSocket=oldSocket;});
