const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const web=path.join(__dirname,'../pilotsuite/web');
const get=p=>fs.readFileSync(path.join(web,p),'utf8');
const lib=import('data:text/javascript;base64,'+Buffer.from(get('stock-brain-rule-projection.js')).toString('base64'));
const brain=get('app-panel/brain-v7.js');
const slice=(a,b)=>{const lo=brain.indexOf(a),hi=brain.indexOf(b,lo+1);assert.ok(lo>=0&&hi>lo);return brain.slice(lo,hi).replace(/^export /gm,'');};
const render=new Function(slice('export function brainDeviceRuleRelations','// Pure, read-only coverage')+
 slice('export function brainConfiguredPathLabel','export function brainSelectedAnatomyMatches')+
 slice('export function brainRuleDetailBinding','// Existing graph identities only.')+
 '\nreturn {brainConfiguredStepCaption,brainDeviceRuleRelations,brainConfiguredTriggerComparisons,brainRuleAssociations,brainConfiguredStepTargets,brainPercentTriggerBindings};')();
const A='binary_sensor.room_a',B='binary_sensor.room_b',R='automation.room_rule',
 motion='binary_sensor.motion_a',lux='sensor.lux_a',light='light.room_a',other='light.room_b',timer='timer.room_a',
 threshold='input_number.lux_limit',PRIVATE='light.private_room';
const freeze=o=>{if(o&&typeof o==='object'){for(const v of Object.values(o))freeze(v);Object.freeze(o);}return o;};
const member=(id,name=id)=>({id,name,state:'on'});
const rows=()=>[{id:A,tag:'label_a',name:'A',members:[member(R,'Raumregel'),member(motion),member(lux),member(light),member(timer),member(threshold)]},
 {id:B,tag:'label_b',name:'B',members:[member(other)]}];
const simple=()=>({id:'ha_rule_42',triggers:[{trigger:'state',entity_id:motion,to:'on'}],
 conditions:[{condition:'numeric_state',entity_id:lux,below:threshold}],
 actions:[{action:'light.turn_on',target:{entity_id:light}}]});
function fixture(config=simple(),changes={}){
 let owner=true,receipt=true,selected=true;
 const publication=freeze({status:'current',zones:changes.zones??rows(),completeRoster:changes.complete??true,current:()=>owner});
 let latest=publication;
 const facts={anchor:A,entity:R,kind:'automation',publicationCurrent:publication.current,current:()=>receipt,registry:{entity_id:R,id:'a'.repeat(32),
  platform:'automation',unique_id:'ha_rule_42',hidden_by:null,disabled_by:null,labels:['label_a']},
  state:{entity_id:R,state:'on',attributes:{id:'ha_rule_42',current:2,last_triggered:'2040-01-01T00:00:00Z'}},
  automationConfig:{config},traceList:[{domain:'automation',item_id:'ha_rule_42',state:'running',run_id:'b'.repeat(32)}]};
 return {publication,facts,selectedCurrent:()=>selected,readCurrentPublication:()=>latest,
  replaceRows:(zones,complete=publication.completeRoster)=>{latest=freeze({...publication,zones,completeRoster:complete});return latest;},
  getArgs:()=>[publication,A,R,facts,()=>selected,()=>latest],
  loseOwner:()=>{owner=false;},restoreOwner:()=>{owner=true;},loseReceipt:()=>{receipt=false;},restoreReceipt:()=>{receipt=true;},
  loseSelection:()=>{selected=false;},restoreSelection:()=>{selected=true;}};
}
test('real configured structure feeds unchanged Brain caption and association helpers without trace or live proof',async()=>{
 const {projectDirectStockBrainRule:project}=await lib;
 const config={id:'ha_rule_42',triggers:[{trigger:'state',entity_id:motion,to:'on'},
   {trigger:'numeric_state',entity_id:lux,above:12,below:120}],
  conditions:[{condition:'numeric_state',entity_id:lux,below:threshold}],
  actions:[{action:'light.turn_on',target:{entity_id:light},alias:'Licht ein'},
   {choose:[{conditions:[{condition:'state',entity_id:motion,state:'on'}],
      sequence:[{delay:{seconds:4}},{action:'timer.start',target:{entity_id:timer}},
       {wait_template:'{{ private.secret }}',timeout:'00:00:07',continue_on_timeout:false},
       {action:'light.turn_off',target:{entity_id:light}}]}],default:[{action:'light.turn_on',target:{entity_id:other}}]},
   {if:[{condition:'state',entity_id:motion,state:'off'}],then:[{action:'light.turn_off',target:{entity_id:light}}]}]};
 const f=fixture(config),p=project(...f.getArgs()),rule=p.rule;
 assert.equal(p.status,'configured-at-read');assert.equal(p.current(),true);
 assert.deepEqual(rule.sources,[{kind:'numeric_state',entity:lux},{kind:'state',entity:motion}]);
 assert.deepEqual(rule.targets,[light,other,timer]);
 assert.deepEqual(rule.steps.map(s=>[s.path,s.targets]),[
  ['action/0',[light]],['action/1/choose/0/sequence/0',[]],['action/1/choose/0/sequence/1',[timer]],
  ['action/1/choose/0/sequence/2',[]],['action/1/choose/0/sequence/3',[light]],
  ['action/1/default/0',[other]],['action/2/then/0',[light]]]);
 assert.deepEqual(rule.conditions.map(x=>x.scope),['global','action/1/choose/0','action/2/if']);
 assert.equal(rule.target_zones[other],B);assert.equal(Object.hasOwn(rule.target_zones,light),false);
 assert.match(render.brainConfiguredStepCaption(rule.steps[0]),/Licht ein.*Einschalten/);
 assert.match(render.brainConfiguredStepCaption(rule.steps[1]),/Warten.*4 s/);
 assert.match(render.brainConfiguredStepCaption(rule.steps[3]),/Warten bis Bedingung erfüllt.*7 s.*Abbrechen/);
 assert.match(render.brainConfiguredStepCaption(rule.steps[4]),/Ausschalten/);
 assert.deepEqual(render.brainConfiguredTriggerComparisons(rule).map(x=>[x.index,x.entity]),[[1,lux]]);
 const rel=render.brainDeviceRuleRelations([rule],[motion,lux,threshold,light,other,timer]);
 assert.equal(rel.length,1);assert.deepEqual(rel[0].conditions,[lux,motion]);assert.deepEqual(rel[0].thresholds,[threshold]);
 assert.deepEqual(rel[0].targets,[light,other,timer]);
 for(const k of ['active','receipt','trace','run_id','timer_targets','editor_id','current_path','configured_next_time','resolved_targets','rule_operations'])
   assert.equal(Object.hasOwn(rule,k),false,k);
 assert.doesNotMatch(JSON.stringify(p),/private.secret|ha_rule_42|last_triggered|configured-next|bbbbbb/);
 assert.equal(rule.incomplete,true);assert.ok(Object.isFrozen(rule)&&Object.isFrozen(rule.steps[0].targets));
});
test('configured presentation admits existing exact device state trigger identities without changing default evidence vocabulary',async()=>{
 const {projectDirectStockBrainRule:project}=await lib;
 const devices=[light,'switch.socket_a','media_player.sonos_a','climate.thermostat_a','fan.room_a','vacuum.room_a','scene.evening','cover.blinds','humidifier.room_a','lock.front','script.room'];
 for(const source of devices){
  const zones=rows();if(source!==light)zones[0].members.push(member(source));
  const cfg={...simple(),triggers:[{trigger:'state',entity_id:source,to:'on'}]},f=fixture(cfg,{zones});
  const old=project(...f.getArgs()),shown=project(...f.getArgs(),true),rule=shown.rule;
  assert.deepEqual(old.rule.sources,[],source);assert.equal(old.rule.incomplete,true,source);
  assert.deepEqual(rule.sources,[{kind:'state',entity:source}],source);assert.equal(rule.incomplete,false,source);
  assert.deepEqual(rule.targets,[light]);assert.deepEqual(rule.trigger_comparisons,[]);
  const relations=render.brainDeviceRuleRelations([rule],devices);
  assert.deepEqual(relations[0].sources,[source]);assert.deepEqual(relations[0].targets,[light]);
  assert.equal(shown.status,'configured-at-read');assert.equal(shown.current(),true);
  assert.doesNotMatch(JSON.stringify(rule),/last_triggered|ha_rule_42|run_id|receipt|current_path|resolved_targets|configured_next_time/);
 }
 const cfg={...simple(),triggers:[{trigger:'state',entity_id:[light,motion,light]}]};
 const f=fixture(cfg),p=project(...f.getArgs(),true);
 assert.deepEqual(p.rule.sources,[{kind:'state',entity:motion},{kind:'state',entity:light}]);
 for(const lose of ['remove','share']){
  const v=fixture(cfg),admitted=project(...v.getArgs(),true),z=rows();
  if(lose==='remove')z[0].members=z[0].members.filter(m=>m.id!==light);else z[1].members.push(member(light));
  v.replaceRows(z);assert.equal(admitted.current(),false);v.replaceRows(rows());assert.equal(admitted.current(),false);
 }
 for(const entity_id of ['light.private_room','light.INVALID','weather.zone','{{ hidden }}','automation.room_rule']){
  const z=rows();if(entity_id==='weather.zone')z[0].members.push(member(entity_id));
  const denied=project(...fixture({...simple(),triggers:[{trigger:'state',entity_id}]},{zones:z}).getArgs(),true).rule;
  assert.deepEqual(denied.sources,[],entity_id);assert.equal(denied.incomplete,true,entity_id);assert.doesNotMatch(JSON.stringify(denied),/private_room|hidden|weather\.zone|INVALID/);
 }
 const mixed=project(...fixture({...simple(),triggers:[{trigger:'state',entity_id:[light,PRIVATE]}]}).getArgs(),true).rule;
 assert.deepEqual(mixed.sources,[{kind:'state',entity:light}]);assert.equal(mixed.incomplete,true);assert.doesNotMatch(JSON.stringify(mixed),/private_room/);
 const neutral=project(...fixture({...simple(),triggers:[{trigger:'state',entity_id:light,enabled:false},{trigger:'template',entity_id:light,value_template:'{{ private }}'}]}).getArgs(),true).rule;
 assert.deepEqual(neutral.sources,[{kind:'template'}]);assert.doesNotMatch(JSON.stringify(neutral),/private/);
 const numericFixture=fixture({...simple(),triggers:[{trigger:'numeric_state',entity_id:light,above:3}],
  conditions:[{condition:'state',entity_id:light,state:'on'},{condition:'numeric_state',entity_id:lux,below:light}]});
 const numericDefault=project(...numericFixture.getArgs()).rule,numeric=project(...numericFixture.getArgs(),true).rule;
 assert.deepEqual(numeric.sources,[]);assert.deepEqual(numeric.trigger_comparisons,[]);assert.equal(numeric.conditions_incomplete,true);
 assert.deepEqual(numericDefault.conditions[0].items,[{kind:'state'},{kind:'numeric_state',entities:[lux]}]);
 assert.deepEqual(numeric.conditions[0].items,[{kind:'state',entities:[light],state:'on'},{kind:'numeric_state',entities:[lux]}]);
 // The old sensor/helper topology stays byte-exact in both policies.
 const old=fixture(simple());assert.deepEqual(project(...old.getArgs(),true).rule,project(...old.getArgs()).rule);
});
test('configured device condition admits exact known literal member, preserves old trace/overview vocabulary and existing Brain association',async()=>{
 const {projectDirectStockBrainRule:project}=await lib;
 const devices=[light,'switch.socket_a','media_player.sonos_a','climate.thermostat_a','fan.room_a','vacuum.room_a','scene.evening','cover.blinds','humidifier.room_a','lock.front','script.room'];
 for(const device of devices)for(const state of ['on','off'])for(const array of [false,true]){
  const z=rows();if(device!==light)z[0].members.push(member(device));
  const cfg={...simple(),triggers:[{trigger:'state',entity_id:A,from:'on',to:'off'}],
   conditions:[{condition:'state',entity_id:array?[device]:device,state}]};
  const f=fixture(cfg,{zones:z}),defaultModel=project(...f.getArgs()),shown=project(...f.getArgs(),true);
  assert.deepEqual(defaultModel.rule.conditions,[{scope:'global',items:[{kind:'state'}]}],device);
  assert.equal(defaultModel.rule.conditions_incomplete,true);
  assert.deepEqual(shown.rule.conditions,[{scope:'global',items:[{kind:'state',entities:[device],state}]}],device);
  assert.equal(shown.rule.conditions_incomplete,false);assert.equal(shown.rule.incomplete,false);
  assert.deepEqual(shown.rule.sources,[{kind:'state',entity:A}]);assert.deepEqual(shown.rule.targets,[light]);
  assert.deepEqual(shown.rule.trigger_comparisons,[]);
  assert.deepEqual(render.brainDeviceRuleRelations([shown.rule],[device])[0].conditions,[device]);
  const association=render.brainRuleAssociations(shown.rule,[],['action/0'],id=>id);
  assert.deepEqual(association.nodes,[{key:'condition:global',kind:'condition',label:'Bedingung · Gesamtregel · '+device}]);
  assert.deepEqual(association.links,[['condition:global',R]]);
  assert(shown.current()&&Object.isFrozen(shown.rule.conditions[0].items[0].entities));
  assert.doesNotMatch(JSON.stringify(shown.rule),/last_triggered|ha_rule_42|run_id|receipt|current_path|resolved_targets|configured_next_time|timer_targets/);
 }
});
test('configured device condition opacity, malformed shape, missing admission and observed member loss fail closed',async()=>{
 const {projectDirectStockBrainRule:project}=await lib;
 const base={condition:'state',entity_id:light,state:'off'};
 for(const patch of [
  {entity_id:PRIVATE},{entity_id:'light.INVALID'},{entity_id:'weather.room'},
  {entity_id:'automation.room_rule'},{entity_id:'{{ private.hidden }}'},
  {entity_id:[light,PRIVATE]},{entity_id:[light,motion]},{entity_id:[light,light]},
  {state:'{{ private.hidden }}'},{state:['off','on']},{state:'unknown'},{state:1},
  {attribute:'brightness'},{for:{seconds:4}},{match:'any'},{value_template:'{{ private.hidden }}'},
  {unknown:'private.hidden'},{enabled:'true'}
 ]){
  const z=rows();z[0].members.push(member('weather.room'));
  const cfg={...simple(),conditions:[{...base,...patch}]},shown=project(...fixture(cfg,{zones:z}).getArgs(),true).rule;
  assert.equal(shown.conditions_incomplete,true,JSON.stringify(patch));
  assert.deepEqual(shown.conditions.flatMap(g=>g.items.flatMap(c=>c.entities??[])),[],JSON.stringify(patch));
  assert.doesNotMatch(JSON.stringify(shown),/private\.hidden|private_room|weather\.room|INVALID/);
 }
 const disabled=project(...fixture({...simple(),conditions:[{...base,enabled:false}]}).getArgs(),true).rule;
 assert.deepEqual(disabled.conditions[0].items,[{kind:'disabled'}]);
 const cfg={...simple(),conditions:[{...base,entity_id:'switch.guard'}]},roster=()=>{const z=rows();z[0].members.push(member('switch.guard'));return z;};
 for(const mode of ['remove','share','move']){
  const f=fixture(cfg,{zones:roster()}),shown=project(...f.getArgs(),true),z=roster();
  assert(shown.current());const row=z[0].members.at(-1);
  if(mode==='remove'||mode==='move')z[0].members.pop();
  if(mode==='share'||mode==='move')z[1].members.push(row);
  f.replaceRows(z);assert.equal(shown.current(),false);f.replaceRows(roster());assert.equal(shown.current(),false);
 }
 const sensorOnly=fixture(simple());assert.deepEqual(project(...sensorOnly.getArgs(),true).rule,project(...sensorOnly.getArgs()).rule);
});
const afterrunHelper='input_number.afterrun_minutes',afterrunPaths=['action/0/choose/0/sequence/0','action/1/then/0'];
function afterrunConfig(helper=afterrunHelper){
 const when=id=>[{condition:'trigger',id}],start=()=>({action:'timer.start',target:{entity_id:timer},data:{duration:{seconds:'{{ secs }}'}}});
 return {id:'ha_rule_42',mode:'single',variables:{base:"{{ states('"+helper+"') | int }}",secs:"{{ base * 60 + (30 if is_state('"+motion+"', 'on') else 0) }}"},
  triggers:[{trigger:'state',entity_id:A,to:'off',id:'away'},{trigger:'state',entity_id:motion,to:'on',id:'pulse'},
   {trigger:'event',event_type:'timer.finished',event_data:{entity_id:timer},id:'done'}],
  actions:[{choose:[{conditions:when('away'),sequence:[start()]},{conditions:when('done'),sequence:[{stop:'done'}]}]},
   {if:when('pulse'),then:[start()]}]};
}
const afterrunRoster=()=>{const z=rows();z[0].members.push({...member(afterrunHelper,'Nachlauf'),state:'15',unit:'min'});return z;};
test('closed actual configured afterrun references link only the two exact timer steps without simulation or evidence',async()=>{
 const {projectDirectStockBrainRule:project}=await lib;
 const f=fixture(afterrunConfig(),{zones:afterrunRoster()}),old=project(...f.getArgs()),p=project(...f.getArgs(),true),rule=p.rule;
 assert.equal(p.status,'configured-at-read');assert.equal(p.current(),true);assert.equal(rule.incomplete,true);assert.equal(rule.conditions_incomplete,true);
 assert.deepEqual(rule.steps,afterrunPaths.map(path=>({path,targets:[timer],configured_afterrun_helper:afterrunHelper})));assert.deepEqual(old.rule.steps,afterrunPaths.map(path=>({path,targets:[timer]})));
 assert.deepEqual(rule.sources,old.rule.sources);assert.deepEqual(rule.targets,old.rule.targets);
 assert.doesNotMatch(JSON.stringify(rule),/\{\{|duration|state.*15|minutes.*15|configured_delay|timer_targets|simulation|receipt|current_path|run_id|resolved_targets|configured_next_time/);
 const association=render.brainRuleAssociations(rule,[],afterrunPaths,id=>id===afterrunHelper?'Nachlauf':id,id=>[afterrunHelper,timer].includes(id));
 const helperNodes=association.nodes.filter(row=>row.kind==='helper');assert.equal(helperNodes.length,1);const node=helperNodes[0];
 assert.match(node.label,/Konfigurierter Basis-Helfer.*Nachlauf.*Dauer nicht berechnet/);assert.equal(node.binding,undefined);assert.equal(node.open,undefined);assert.equal(node.configuredReference,true);
 assert.deepEqual(association.links.filter(([from])=>from===node.key),afterrunPaths.map(path=>[node.key,'branch:'+path]));
 assert.deepEqual(render.brainRuleAssociations(rule,[],[afterrunPaths[1]],id=>id,()=>true).links.filter(([from])=>from===node.key),[[node.key,'branch:'+afterrunPaths[1]]]);
 for(const scope of [undefined,()=>false,id=>id===afterrunHelper])assert.equal(render.brainRuleAssociations(rule,[],afterrunPaths,id=>id,scope).nodes.some(row=>row.kind==='helper'),false);
 const vm=require('node:vm'),begin=brain.indexOf('  const graph=(batch,detail,'),end=brain.indexOf('  // Whole-zone configured map',begin);assert(begin>=0&&end>begin);
 const graph=vm.runInNewContext(brain.slice(begin,end)+'\ngraph([rule],true,[],[])',{rule,embedded:false,receipt:null,zone:{key:A},selected:rule,inlineRuleParameters:[],stepPage:0,stepPageSize:8,onRuleHelper:null,memberName:id=>id,source:row=>({key:row.entity??row.kind,kind:'input',label:row.entity??row.kind}),outputNode:(_rule,id)=>({key:id,kind:'output',label:id}),brainConfiguredStepCaption:render.brainConfiguredStepCaption,brainConfiguredStepTargets:render.brainConfiguredStepTargets,brainRuleAssociations:render.brainRuleAssociations,brainPercentTriggerBindings:render.brainPercentTriggerBindings,scopedConcrete:new Set([afterrunHelper,timer,motion,A])});
 const shown=graph.nodes.find(row=>row.key===node.key);assert(shown);assert.equal(shown.open,null);assert.equal(shown.binding,undefined);
 for(const path of afterrunPaths)assert(graph.configurationLinks.some(([from,to])=>from===node.key&&to==='branch:'+path));
 assert.equal(graph.traceTargets.length,0);assert.equal(graph.timerKeys.size,0);
 const z=afterrunRoster();z[0].members=z[0].members.filter(m=>m.id!==afterrunHelper);f.replaceRows(z);assert.equal(p.current(),false);f.replaceRows(afterrunRoster());assert.equal(p.current(),false);
});
test('configured afterrun helper denies unsupported syntax, unavailable roster identity and stale/shared admission',async()=>{
 const {projectDirectStockBrainRule:project}=await lib;
 const helperShown=p=>p?.rule.steps.some(s=>Object.hasOwn(s,'configured_afterrun_helper'))===true;
 for(const mutate of [
  c=>{c.variables.base="{{ states('input_number.private') | int }}";},c=>{c.variables.secs="{{ base * 60 + (30 if is_state('binary_sensor.private', 'on') else 0) }}";},
  c=>{c.variables.base="{{ states('input_number.afterrun_minutes') | float }}";},c=>{c.variables.secs='{{ base * 600 }}';},
  c=>{c.variables.extra='private';},c=>{c.variables={secs:c.variables.secs,base:c.variables.base};},
  c=>{c.triggers[2].event_type='timer.restarted';},c=>{c.triggers[1].id=c.triggers[0].id;},c=>{c.triggers[1].entity_id=A;},
  c=>{c.actions[0].choose[0].conditions[0].id='pulse';},c=>{c.actions[1].then[0].data.duration.seconds='{{ another }}';},
  c=>{c.actions[1].then[0].data.extra='private';},c=>{c.actions[1].then[0].target.entity_id=[timer];},
  c=>{c.actions[0].choose[0].sequence[0].enabled=false;},c=>{c.actions[1].else=[];},c=>{c.actions.push({delay:3});},
  c=>{c.mode='queued';},c=>{c.unknown='private';}
 ]){const cfg=afterrunConfig();mutate(cfg);const f=fixture(cfg,{zones:afterrunRoster()});assert.equal(helperShown(project(...f.getArgs(),true)),false,mutate.toString());}
 for(const id of [afterrunHelper,timer,motion])for(const mode of ['remove','share','move']){
  const z=afterrunRoster();const row=z[0].members.find(m=>m.id===id);
  if(mode==='remove'||mode==='move')z[0].members=z[0].members.filter(m=>m.id!==id);
  if(mode==='share'||mode==='move')z[1].members.push(row);
  assert.equal(helperShown(project(...fixture(afterrunConfig(),{zones:z}).getArgs(),true)),false,mode+id);
 }
 assert.equal(helperShown(project(...fixture(afterrunConfig(),{zones:afterrunRoster(),complete:false}).getArgs(),true)),false);
 const f=fixture(afterrunConfig(),{zones:afterrunRoster()}),p=project(...f.getArgs(),true),z=afterrunRoster();z[1].members.push(member(afterrunHelper,'Nachlauf'));
 f.replaceRows(z);assert.equal(p.current(),false);f.replaceRows(afterrunRoster());assert.equal(p.current(),false);
});
test('indirect, foreign, disabled, ambiguous and opaque clauses never become literal actuator edges',async()=>{
 const {projectDirectStockBrainRule:project}=await lib;
 const config={id:'ha_rule_42',trigger:[{platform:'state',entity_id:motion,enabled:false},
  {trigger:'state',entity_id:PRIVATE},{trigger:'template',value_template:'{{ secret }}'}],
  condition:[{condition:'state',entity_id:[motion,'binary_sensor.private'],state:'on'},
   {condition:'template',value_template:'{{ confidential }}'}],
  action:[{action:'light.turn_on',target:{entity_id:PRIVATE},alias:'Secret hidden room'},
   {action:'light.turn_on',target:{area_id:'private_area'}},
   {action:'light.turn_on',service:'switch.turn_on',target:{entity_id:light}},
   {action:'light.turn_on',target:{entity_id:light},enabled:false},
   {delay:'{{ unknown }}',target:{entity_id:light}},{wait_for_trigger:{},timeout:1},
   {wait_for_trigger:[{trigger:'state',entity_id:PRIVATE}],timeout:'{{ secret }}'},
   {action:'light.turn_on',target:{entity_id:light},data:{private:'opaque'}}]};
 const p=project(...fixture(config,{complete:false}).getArgs()),rule=p.rule;
 assert.deepEqual(rule.sources,[{kind:'template'}]);assert.deepEqual(rule.targets,[light]);
 assert.deepEqual(rule.steps.map(x=>x.path),['action/0','action/1','action/6','action/7']);
 assert.deepEqual(rule.steps[2],{path:'action/6',targets:[],configured_operation:'wait_for_trigger',
  configured_timeout_unresolved:true,configured_timeout_policy:'default_continue'});
 assert.match(render.brainConfiguredStepCaption(rule.steps[2]),/Warten auf Auslöser.*nicht aufgelöst/);
 assert.equal(rule.conditions_incomplete,true);assert.deepEqual(rule.conditions[0].items,[{kind:'state'},{kind:'template'}]);
 assert.deepEqual(rule.target_zones,{});assert.doesNotMatch(JSON.stringify(p),/private|confidential|Secret|secret|opaque/);
});
test('exact selected stock registry, HA State ID, configuration ID and labeled membership are mandatory',async()=>{
 const {projectDirectStockBrainRule:project}=await lib;
 for(const mutate of [
  f=>delete f.facts.publicationCurrent,f=>f.facts.publicationCurrent=fixture().publication.current,
  f=>f.facts.anchor=B,f=>f.facts.entity='automation.foreign',f=>f.facts.kind='scene',
  f=>f.facts.registry.entity_id='automation.foreign',f=>f.facts.registry.id='bad',f=>f.facts.registry.platform='template',
  f=>f.facts.registry.unique_id='other',f=>f.facts.registry.labels=[],f=>f.facts.registry.labels.push('label_b'),
  f=>f.facts.registry.labels.push('label_a'),f=>f.facts.registry.hidden_by='user',f=>f.facts.registry.disabled_by='user',
  f=>f.facts.state.entity_id='automation.foreign',f=>f.facts.state.attributes.id='other',
  f=>delete f.facts.state.attributes.id,f=>f.facts.state.state='unavailable',
  f=>f.facts.state.attributes.restored=true,f=>f.facts.state.attributes.assumed_state=true,
  f=>f.facts.automationConfig.config.id='foreign',f=>delete f.facts.automationConfig,
  f=>{f.facts.automationConfig=Object.create({config:simple()});}
 ]){const f=fixture();mutate(f);assert.equal(project(...f.getArgs()),null);}
 const valid=fixture();valid.facts.state.state='off';assert.ok(project(...valid.getArgs()),'off is a configured rule, not live');
});
test('read-only projection lease is sticky and observed owner, receipt, selected invalidation cannot revive',async()=>{
 const {projectDirectStockBrainRule:project}=await lib;
 for(const [lose,restore] of [['loseOwner','restoreOwner'],['loseReceipt','restoreReceipt'],['loseSelection','restoreSelection']]){
  const f=fixture(),p=project(...f.getArgs());assert.equal(p.current(),true);
  f[lose]();assert.equal(p.current(),false);f[restore]();assert.equal(p.current(),false);
  assert.ok(project(...fixture().getArgs()),'new explicit current read may prepare a new model');
 }
 const f=fixture();f.loseOwner();assert.equal(project(...f.getArgs()),null);
 const swap=fixture(),p=project(...swap.getArgs()),prior=swap.facts.current;swap.facts.current=()=>true;assert.equal(p.current(),false);swap.facts.current=prior;assert.equal(p.current(),false);
});
test('frozen current roster prevents false selected and cross-zone association authority',async()=>{
 const {projectDirectStockBrainRule:project}=await lib;
 for(const mutate of [
  z=>z.push({...z[0]}),z=>z[1].tag='label_a',z=>z[0].members.push(member(R,'Raumregel')),
  z=>z[0].members.splice(0,1),z=>z[1].members.push(member(R,'Conflicting name')),
  z=>z[0].members.push({id:'bad id',name:'bad'}),z=>delete z[0].id
 ]){const z=rows();mutate(z);assert.equal(project(...fixture(simple(),{zones:z}).getArgs()),null);}
 const f=fixture(),unfrozen={...f.publication};assert.equal(project(unfrozen,A,R,f.facts,f.selectedCurrent,f.readCurrentPublication),null);
 const config={...simple(),actions:[{action:'light.turn_on',target:{entity_id:other}}]};
 const z=rows();z[0].members.push(member(other));const shared=project(...fixture(config,{zones:z}).getArgs());
 assert.deepEqual(shared.rule.target_zones,{});assert.deepEqual(shared.rule.targets,[other]);
 assert.deepEqual(project(...fixture(config,{complete:false}).getArgs()).rule.target_zones,{});
});
test('raw configuration has closed data shape, complexity bound and no accessor evaluation',async()=>{
 const {projectDirectStockBrainRule:project}=await lib;
 let calls=0;
 for(const mutate of [
  c=>Object.defineProperty(c,'actions',{get(){calls++;return [];},enumerable:true}),
  c=>{c.actions=Object.create({0:{action:'light.turn_on',target:{entity_id:light}}});},
  c=>{c.action=c.actions;},c=>{c.trigger=c.triggers;},
  c=>{c.actions=[{action:'light.turn_on',target:{get entity_id(){calls++;return light;}}}];},
  c=>{let v=c;for(let i=0;i<18;i++)v.extra=v={};},c=>{c.extra=c;},c=>{c.extra='X'.repeat(65000);},
  c=>{c.actions=Array.from({length:65},()=>({action:'light.turn_on',target:{entity_id:light}}));}
 ]){const c=simple();mutate(c);assert.equal(project(...fixture(c).getArgs()),null);}
 assert.equal(calls,0);
});
test('configured wait time and original branch ordinals stay separate from running evidence',async()=>{
 const {projectDirectStockBrainRule:project}=await lib;
 const cfg={...simple(),actions:[{delay:'00:01'},{wait_for_trigger:{triggers:[{trigger:'state',entity_id:motion}]},timeout:2},
  {repeat:{while:[{condition:'state',entity_id:motion,state:'on'}],sequence:[{parallel:[{action:'light.turn_on',target:{entity_id:light}},{delay:0.01}]}]}},
  {wait_template:'{{ secret }}',timeout:{seconds:0.0005}}]};
 const p=project(...fixture(cfg).getArgs()),steps=p.rule.steps;
 assert.deepEqual(steps.map(s=>s.path),['action/0','action/1','action/2/repeat/sequence/0/parallel/0','action/2/repeat/sequence/0/parallel/1','action/3']);
 assert.equal(steps[0].configured_delay_ms,60000);
 assert.equal(steps[1].configured_timeout_policy,'default_continue');assert.equal(steps[1].configured_timeout_ms,2000);
 assert.equal(steps[3].configured_delay_ms,10);assert.equal(steps[4].configured_timeout_unresolved,true);
 assert.ok(steps.filter(s=>s.configured_operation?.startsWith('wait')||s.configured_operation==='delay').every(s=>s.targets.length===0));
 assert.equal(p.rule.conditions[1].scope,'action/2/repeat/while');
});

test('actual graph identities need fresh local roster before minting and throughout current checks',async()=>{
 const {projectDirectStockBrainRule:project}=await lib;
 const f=fixture(),model=project(...f.getArgs());assert.ok(model?.current());
 const z=rows();z[0].members=z[0].members.filter(m=>m.id!==light);
 const fresh=f.replaceRows(z);assert.equal(fresh.current,f.publication.current);assert.equal(f.selectedCurrent(),true);
 assert.equal(model.current(),false,'same lease pointer with lost referenced target retires existing graph');
 assert.equal(project(...f.getArgs()),null,'stale old publication cannot mint another graph');
 const current=project(fresh,A,R,f.facts,f.selectedCurrent,f.readCurrentPublication);
 assert.ok(current?.current());assert.deepEqual(current.rule.targets,[]);assert.equal(current.rule.incomplete,true);
 f.replaceRows(rows());assert.equal(model.current(),false,'restoring same target cannot revive observed retired graph');
 const g=fixture(),prior=project(...g.getArgs()),noTrigger=rows();
 noTrigger[0].members=noTrigger[0].members.filter(m=>m.id!==motion);
 g.replaceRows(noTrigger);assert.equal(prior.current(),false,'trigger omission retires path without losing selected rule');
});
test('fresh local roster rejects changed shared/destination, condition guard and threshold; state values/names may refresh',async()=>{
 const {projectDirectStockBrainRule:project}=await lib;
 for(const mutate of [
  z=>z[1].members.push(member(light)), // previously unique target now shared
  z=>z[0].members.splice(z[0].members.findIndex(m=>m.id===lux),1), // condition subject
  z=>z[0].members.splice(z[0].members.findIndex(m=>m.id===threshold),1), // literal condition bound
  z=>z[0].tag='renamed_label'
 ]){const f=fixture(),model=project(...f.getArgs()),z=rows();assert.ok(model?.current());mutate(z);f.replaceRows(z);assert.equal(model.current(),false);}
 const cfg={...simple(),actions:[{action:'light.turn_on',target:{entity_id:other}}]};
 const f=fixture(cfg),m=project(...f.getArgs());assert.equal(m.rule.target_zones[other],B);
 f.replaceRows(rows(),false);assert.equal(m.current(),false,'complete roster destination proof retired');
 const g=fixture(),good=project(...g.getArgs()),z=rows();for(const row of z[0].members){row.state='off';row.name='New readable name '+row.id;}
 g.replaceRows(z);assert.equal(good.current(),true,'state and friendly name do not change exact member identity');
});
test('fresh reader missing, mismatched lease, malformed, throwing or changed between pre/post never accepts',async()=>{
 const {projectDirectStockBrainRule:project}=await lib;
 const f=fixture(),args=f.getArgs();assert.equal(project(...args.slice(0,5)),null);
 for(const reader of [()=>null,()=>fixture().publication,()=>({...f.publication}),()=>{throw Error('retired');}])
  assert.equal(project(...args.slice(0,5),reader),null);
 let reads=0;const changed=rows();changed[0].members=changed[0].members.filter(m=>m.id!==light);
 assert.equal(project(...args.slice(0,5),()=>{if(++reads===1)return f.publication;return f.replaceRows(changed);}),null);
 assert.equal(reads,2,'one pre and one post existing local read');
 const g=fixture(),m=project(...g.getArgs());assert.ok(m.current());
 g.replaceRows(rows());const old=g.readCurrentPublication;assert.equal(old().current,g.publication.current);
 let active=true;const withFailure=project(...g.getArgs().slice(0,5),()=>active?g.readCurrentPublication():null);
 assert.ok(withFailure?.current());active=false;assert.equal(withFailure.current(),false);active=true;assert.equal(withFailure.current(),false);
});
