const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const web=path.join(__dirname,'../pilotsuite/web'),read=p=>fs.readFileSync(path.join(web,p),'utf8');
const uri=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const graph=uri(read('stock-brain-rule-projection.js'));
const moduleSource=read('stock-brain-trace-projection.js'),link="'./stock-brain-rule-projection.js'";
assert.equal(moduleSource.split(link).length,2);
const lib=import(uri(moduleSource.replace(link,JSON.stringify(graph))));
const anchor='binary_sensor.room_a',entity='automation.room_rule',motion='binary_sensor.motion_a',guard='binary_sensor.guard_a',
 light='light.room_a',other='light.room_b',timer='timer.room_a',gate='binary_sensor.release_gate',
 key='ha_rule_42',runId='a'.repeat(32),cause='01AXYZ_TRIGGER',ctx='01AXYZ_RUN';
const now=Date.parse('2026-12-27T00:00:10Z'),stamp=(n)=>new Date(now+n).toISOString();
const member=id=>({id,name:id,state:'on'});
const roster=()=>[{id:anchor,tag:'label_a',name:'A',members:[entity,motion,guard,light,other,timer,gate].map(member)}];
const freeze=o=>{if(o&&typeof o==='object'){for(const v of Object.values(o))freeze(v);Object.freeze(o);}return o;};
const configBase=()=>({id:key,mode:'single',triggers:[{trigger:'state',entity_id:motion,from:'off',to:'on'}],
 conditions:[{condition:'state',entity_id:guard,state:'on'}],
 actions:[{action:'light.turn_on',target:{entity_id:light}}]});
const condition=(path,at,passed,wanted='on')=>({
 [path]:[{path,timestamp:stamp(at),result:{result:passed}}],
 [path+'/entity_id/0']:[{path:path+'/entity_id/0',timestamp:stamp(at+1),result:{result:passed,state:passed?wanted:wanted==='on'?'off':'on',wanted_state:wanted}}]
});
const traceStep=(path,at,result,extra={})=>[{path,timestamp:stamp(at),...(result===undefined?{}:{result}),...extra}];
const service=(path,at,target=light,service='turn_on')=>traceStep(path,at,{params:{domain:target.split('.')[0],service,service_data:{},target:{entity_id:[target]}},running_script:false});
const triggerEntry=()=>{
 const old={entity_id:motion,state:'off',last_changed:stamp(-10000),attributes:{device_class:'motion'},context:{id:'01AXYZ_PREVIOUS'}};
 const next={entity_id:motion,state:'on',last_changed:stamp(-2000),attributes:{device_class:'motion'},context:{id:cause}};
 return traceStep('trigger/0',-1900,undefined,{changed_variables:{trigger:{platform:'state',idx:'0',id:'0',entity_id:motion,from_state:old,to_state:next,for:null,attribute:null},private_variable:'Never disclose private variables'}});
};
const initial=(passed=true)=>({'trigger/0':triggerEntry(),...condition('condition/0',-1800,passed)});
function raw(config,entries,options={}){
 const running=options.running===true;
 return {domain:'automation',item_id:key,run_id:runId,state:running?'running':'stopped',script_execution:running?null:options.terminal??'finished',
  timestamp:{start:stamp(-1950),finish:running?null:stamp(-100)},last_step:options.last??Object.keys(entries).at(-1),
  config:JSON.parse(JSON.stringify(config)),blueprint_inputs:null,context:{id:ctx,parent_id:cause,user_id:null},trace:entries};
}
function fixture(config=configBase(),entries=undefined,opt={}){
 const trace=raw(config,entries??{...initial(),'action/0':service('action/0',-1500)},opt);
 let owner=true,selected=true,factsCurrent=true,traceCurrent=true,wall=now,mono=1000;
 const publication=freeze({status:'current',zones:roster(),completeRoster:true,current:()=>owner});
 let fresh=publication;
 const state={entity_id:entity,state:'on',attributes:{id:key,mode:'single',current:opt.running?1:0,last_triggered:stamp(-1700)},
  last_changed:stamp(-20000),last_updated:stamp(-1600),context:{id:ctx}};
 const facts={anchor,entity,kind:'automation',publicationCurrent:publication.current,current:()=>factsCurrent,
  registry:{entity_id:entity,id:'b'.repeat(32),platform:'automation',unique_id:key,hidden_by:null,disabled_by:null,labels:['label_a']},state,
  automationConfig:{config},traceList:[{domain:'automation',item_id:key,run_id:runId,state:trace.state,timestamp:{...trace.timestamp}}]};
 const read={anchor,entity,runId,publicationCurrent:publication.current,factsCurrent:facts.current,current:()=>traceCurrent,
   receivedWall:now,receivedMono:1000,trace,ruleState:JSON.parse(JSON.stringify(state))};
 facts.traceRead=read;
 return {publication,facts,read,trace,state,args:()=>[publication,anchor,entity,facts,runId,()=>selected,()=>fresh,()=>({wall,mono})],
  setWall:v=>{wall=v;},setMono:v=>{mono=v;},setOwner:v=>{owner=v;},setFacts:v=>{factsCurrent=v;},setSelected:v=>{selected=v;},setTrace:v=>{traceCurrent=v;},
  omit(id){const z=roster();z[0].members=z[0].members.filter(m=>m.id!==id);fresh=freeze({...publication,zones:z});}};
}
const waitConfig=()=>({...configBase(),actions:[{wait_template:"{{ is_state('binary_sensor.release_gate','on') }}",timeout:'00:00:10',continue_on_timeout:false},
 {action:'light.turn_on',target:{entity_id:light}},{action:'timer.start',target:{entity_id:timer}}]});
const waiting=(path='action/0',at=-1500)=>traceStep(path,at,{wait:{remaining:10,completed:false}});
test('actual reached finished literal action projects only historical renderer row and passed guard',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 const f=fixture(),proof=project(...f.args());
 assert.equal(proof.status,'historical-finished');assert.equal(proof.current(),true);
 assert.deepEqual(proof.reached,[{path:'action/0',kind:'service-reached',resolved_targets:[light]}]);
 assert.deepEqual(proof.rendererHistorical,{input:motion,rule:entity,action_path:'action/0',started:stamp(-1950),resolved_targets:[light]});
 assert.deepEqual(proof.conditions,[{scope:'global',passed:true}]);
 assert.ok(Object.isFrozen(proof)&&Object.isFrozen(proof.reached[0])&&Object.isFrozen(proof.rendererHistorical.resolved_targets));
 assert.doesNotMatch(JSON.stringify(proof),/Never disclose|ha_rule_42|01AXYZ|aaaaaa|service_data|last_triggered|current_path|timer_identity|dispatch|effect|live/);
 assert.equal(Object.hasOwn(proof,'waitingAtRead'),false);
});
test('configured-only device condition cannot qualify even a matching historical trace as current or historical proof',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 for(const state of ['on','off']){
  const cfg={...configBase(),conditions:[{condition:'state',entity_id:light,state}]},
   f=fixture(cfg,{'trigger/0':triggerEntry(),...condition('condition/0',-1800,true,state),'action/0':service('action/0',-1500)});
  assert.equal(project(...f.args()),null,'configured device condition is not trace authorization');
 }
});
test('running conditional wait or delay is only an at-read reached fact, with no downstream actuator or countdown',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 const cfg=waitConfig(),f=fixture(cfg,{...initial(),'action/0':waiting()},{running:true});
 const p=project(...f.args());assert.equal(p.status,'running-at-read');assert.equal(p.rendererHistorical,null);
 assert.deepEqual(p.waitingAtRead,{path:'action/0',kind:'wait_template'});
 assert.deepEqual(p.reached,[{path:'action/0',kind:'wait-reached',completedAtRead:false}]);
 assert.doesNotMatch(JSON.stringify(p),/light\.room_a|remaining|countdown|timer\.room_a|resolved_targets|live|current_path/);
 const cf={...configBase(),actions:[{delay:'00:00:05'},{action:'light.turn_on',target:{entity_id:light}}]};
 const d=fixture(cf,{...initial(),'action/0':traceStep('action/0',-1500,{delay:5,done:false})},{running:true});
 assert.deepEqual(project(...d.args()).waitingAtRead,{path:'action/0',kind:'delay'});
 const cf2={...configBase(),actions:[{wait_for_trigger:[{trigger:'state',entity_id:gate,to:'on'}],timeout:10},
  {action:'light.turn_on',target:{entity_id:light}}]};
 const f2=fixture(cf2,{...initial(),'action/0':traceStep('action/0',-1500,{wait:{remaining:10,completed:false,trigger:null}})},{running:true});
 assert.deepEqual(project(...f2.args()).waitingAtRead,{path:'action/0',kind:'wait_for_trigger'});
 for(const result of [{wait:{remaining:-1,completed:false}},{wait:{remaining:10,completed:'false'}},{wait:{remaining:10,completed:false},timeout:true}]){
  const n=fixture(cfg,{...initial(),'action/0':traceStep('action/0',-1500,result)},{running:true});assert.equal(project(...n.args()),null);
 }
 const zero=fixture(cf,{...initial(),'action/0':traceStep('action/0',-1500,{delay:0,done:false})},{running:true});assert.equal(project(...zero.args()),null);
 const malformedTrigger=fixture(cf2,{...initial(),'action/0':traceStep('action/0',-1500,{wait:{remaining:1,completed:true,trigger:null}})},{running:true});assert.equal(project(...malformedTrigger.args()),null);
 const missing=fixture(cfg,{...initial(),'action/0':waiting(),'action/1':service('action/1',-1300)},{running:true});
 assert.equal(project(...missing.args()),null,'a later action never proves an unfinished wait completed');
});
const waitingFixture=(config=waitConfig(),result=waiting()[0].result)=>fixture(config,
 {...initial(),'action/0':traceStep('action/0',-1500,result)},{running:true});
test('selected waiting path contains only the configured input, passed association and reached wait edge',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 for(const [row,result] of [[waitConfig().actions[0],waiting()[0].result],
  [{delay:5},{delay:5,done:false}],
  [{wait_for_trigger:[{trigger:'state',entity_id:gate,to:'on'}]},{wait:{remaining:null,completed:false,trigger:null}}]]){
  const cfg=waitConfig();cfg.actions[0]=row;
  const f=waitingFixture(cfg,result);f.trace.last_step='trigger/0';
  const p=project(...f.args()),path=p.waitingPathAtRead();
  assert.equal(p.status,'running-at-read');assert.equal(p.rendererHistorical,null);assert.equal(p.expiresAtMono,5000);
  assert.deepEqual(path,{edges:[[motion,entity],[entity,'branch:action/0']],conditions:[['condition:global',entity]]});
  assert.ok([path,path.edges,path.conditions,...path.edges,...path.conditions].every(Object.isFrozen));
  assert.equal(path,p.waitingPathAtRead());assert.equal(p.currentPairs,undefined);
 }
 const cfg=waitConfig();cfg.conditions=[];
 const bare=fixture(cfg,{'trigger/0':triggerEntry(),'action/0':waiting()},{running:true});
 assert.deepEqual(project(...bare.args()).waitingPathAtRead().conditions,[]);
});
test('a partial roster, ambiguous graph or missing terminal never supplies a waiting path',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 for(const change of [
  c=>c.triggers.push({...c.triggers[0]}),c=>c.actions.push({event:'other'}),
  c=>c.actions[0].timeout='{{ unknown }}',c=>c.actions[1].target.entity_id='light.foreign'
 ]){
  const cfg=waitConfig();change(cfg);const p=project(...waitingFixture(cfg).args());
  assert.equal(p.status,'running-at-read');assert.equal(p.waitingPathAtRead(),null);
 }
 const args=waitingFixture().args();args[0]=freeze({...args[0],completeRoster:false});args[6]=()=>args[0];
 assert.equal(project(...args).waitingPathAtRead(),null);
 assert.equal(project(...waitingFixture(waitConfig(),{wait:{remaining:1,completed:true}}).args()).waitingPathAtRead(),null);
 assert.equal(project(...fixture().args()).waitingPathAtRead(),null);
 assert.equal(project(...fixture(configBase(),undefined,{running:true}).args()).waitingPathAtRead(),null);
 const prior=waitConfig();prior.actions.reverse();
 const f=fixture(prior,{...initial(),'action/0':service('action/0',-1500,timer,'start'),
  'action/1':service('action/1',-1400),'action/2':waiting('action/2',-1300)},{running:true});
 const p=project(...f.args());assert.equal(p.waitingAtRead.path,'action/2');assert.equal(p.waitingPathAtRead(),null);
 const broken=waitingFixture();delete broken.trace.trace['condition/0/entity_id/0'];assert.equal(project(...broken.args()),null);
});
test('waiting path expires on both original clocks and stays withdrawn after observed loss',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 for(const [key,lost,restored] of [['setWall',now+4000,now],['setMono',5000,1000],
  ...['setOwner','setFacts','setSelected','setTrace'].map(key=>[key,false,true])]){
  const f=waitingFixture(),p=project(...f.args()),read=p.waitingPathAtRead;
  f.setMono(4999);f.setWall(now+3999);assert.ok(read());
  f[key](lost);assert.equal(read(),null);f[key](restored);assert.equal(read(),null);assert.equal(p.current(),false);
 }
 const stale=waitingFixture(),read=project(...stale.args()).waitingPathAtRead;
 stale.read.runId='b'.repeat(32);assert.equal(read(),null);stale.read.runId=runId;assert.equal(read(),null);
 for(const id of [motion,guard,light]){
  const f=waitingFixture(),p=project(...f.args());assert.ok(p.waitingPathAtRead());
  f.omit(id);assert.equal(p.waitingPathAtRead(),null);
 }
});
test('actual wait release, timeout abort, and global blocked condition are different historical facts',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 const cfg=waitConfig(),done=fixture(cfg,{...initial(),'action/0':traceStep('action/0',-1500,{wait:{remaining:3.5,completed:true}}),
  'action/1':service('action/1',-500),'action/2':service('action/2',-400,timer,'start')});
 const p=project(...done.args());assert.equal(p.status,'historical-finished');
 assert.deepEqual(p.reached,[{path:'action/0',kind:'wait-reached',completedAtRead:true},
  {path:'action/1',kind:'service-reached',resolved_targets:[light]},{path:'action/2',kind:'service-reached'}]);
 assert.equal(p.rendererHistorical.action_path,'action/2');assert.equal(Object.hasOwn(p.rendererHistorical,'resolved_targets'),false,'no fabricated timer runtime receipt');
 const timeout=fixture(cfg,{...initial(),'action/0':traceStep('action/0',-1500,{wait:{remaining:0,completed:false},timeout:true},{error:'TimeoutError'})},{terminal:'aborted'});
 const t=project(...timeout.args());assert.equal(t.status,'historical-timeout');assert.equal(t.rendererHistorical,null);
 assert.deepEqual(t.reached,[{path:'action/0',kind:'wait-reached',completedAtRead:false,timeoutAtRead:true}]);
 const blocked=fixture(cfg,initial(false),{terminal:'failed_conditions'}),b=project(...blocked.args());
 assert.equal(b.status,'historical-blocked');assert.equal(b.rendererHistorical,null);assert.deepEqual(b.reached,[]);
 assert.deepEqual(b.conditions,[{scope:'global',passed:false}]);
 const wrong=fixture(cfg,{...initial(false),'action/0':waiting()},{terminal:'failed_conditions'});
 assert.equal(project(...wrong.args()),null);
});
function choiceFixture(){
 const config={...configBase(),actions:[{choose:[
  {conditions:[{condition:'state',entity_id:guard,state:'off'}],sequence:[{action:'light.turn_on',target:{entity_id:other}}]},
  {conditions:[{condition:'state',entity_id:guard,state:'on'}],sequence:[{action:'light.turn_on',target:{entity_id:light}}]}
 ]}]};
 const a='action/0/choose/0',b='action/0/choose/1',leaf=b+'/sequence/0';
 const entries={...initial(),'action/0':traceStep('action/0',-1500,{choice:1}),
  [a]:traceStep(a,-1499,{result:false}),...condition(a+'/conditions/0',-1498,false,'off'),
  [b]:traceStep(b,-1496,{result:true}),...condition(b+'/conditions/0',-1495,true),
  [leaf]:service(leaf,-1493)};
 return {config,entries,a,b,leaf};
}
test('only the chosen condition links to the actual wait, never a failed alternative or downstream target',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 const c=choiceFixture();c.config.actions[0].choose[1].sequence.unshift(waitConfig().actions[0]);
 c.entries[c.leaf]=waiting(c.leaf,-1493);
 const f=fixture(c.config,c.entries,{running:true,last:c.a}),p=project(...f.args());
 const branch='branch:'+c.leaf;
 assert.deepEqual(p.waitingPathAtRead(),{edges:[[motion,entity],[entity,branch]],
  conditions:[['condition:global',entity],['condition:'+c.b,branch]]});
 f.setTrace(false);assert.equal(p.waitingPathAtRead(),null);
 c.config.actions[0].choose[0].sequence.push({unsupported:true});
 assert.equal(project(...fixture(c.config,c.entries,{running:true}).args()).waitingPathAtRead(),null);
 c.entries['action/0'][0].result.choice=0;
 assert.equal(project(...fixture(c.config,c.entries,{running:true}).args()),null);
});
test('a default arm with only rejected alternatives has no configured condition edge',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 const c=choiceFixture(),row=c.config.actions[0],path='action/0/default/0';
 row.choose.pop();row.default=[{delay:5}];
 const rows={...initial(),'action/0':traceStep('action/0',-1500,{choice:'default'}),
  [c.a]:c.entries[c.a],...condition(c.a+'/conditions/0',-1498,false,'off'),
  [path]:traceStep(path,-1496,{delay:5,done:false})};
 const p=project(...fixture(c.config,rows,{running:true}).args());
 assert.equal(p.waitingAtRead.path,path);assert.equal(p.waitingPathAtRead(),null);
});
test('exact if outcome associates its evaluated guard with the reached arm only',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 for(const side of ['then','else']){
  const pass=side==='then',scope='action/0/if',path='action/0/'+side+'/0',branch='branch:'+path;
  const cfg={...configBase(),conditions:[],actions:[{if:configBase().conditions,
   [side]:[{delay:5}],[pass?'else':'then']:configBase().actions}]};
  const rows={'trigger/0':triggerEntry(),'action/0':traceStep('action/0',-1500,{choice:side}),
   [scope]:traceStep(scope,-1499,{result:pass}),...condition(scope+'/condition/0',-1498,pass),
   [path]:traceStep(path,-1496,{delay:5,done:false})};
  const p=project(...fixture(cfg,rows,{running:true}).args());
  assert.deepEqual(p.conditions,[{scope,passed:pass}]);
  assert.deepEqual(p.waitingPathAtRead(),{edges:[[motion,entity],[entity,branch]],conditions:[['condition:'+scope,branch]]});
  cfg.actions[0][pass?'else':'then']=[{delay:5}];
  assert.deepEqual(project(...fixture(cfg,rows,{running:true}).args()).waitingPathAtRead(),p.waitingPathAtRead());
  rows[scope][0].result.result=!pass;assert.equal(project(...fixture(cfg,rows,{running:true}).args()),null);
 }
});
test('exact choose and if branch results, not last_step or similar target, name the reached graph path',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 const c=choiceFixture(),f=fixture(c.config,c.entries),p=project(...f.args());
 assert.equal(p.status,'historical-finished');assert.deepEqual(p.choices,[{path:'action/0',branch:'choose/1'}]);
 assert.deepEqual(p.conditions.map(x=>[x.scope,x.passed]),[['global',true],[c.a,false],[c.b,true]]);
 assert.deepEqual(p.reached,[{path:c.leaf,kind:'service-reached',resolved_targets:[light]}]);assert.equal(p.rendererHistorical.action_path,c.leaf);
 f.trace.last_step=c.a;const same=project(...f.args());assert.equal(same.rendererHistorical.action_path,c.leaf,'earlier existing last_step must not select a path');
 const cfg={...configBase(),actions:[{if:[{condition:'state',entity_id:guard,state:'on'}],then:[{action:'light.turn_on',target:{entity_id:light}}],else:[{action:'light.turn_on',target:{entity_id:other}}]}]};
 const entries={...initial(),'action/0':traceStep('action/0',-1500,{choice:'then'}),
  'action/0/if':traceStep('action/0/if',-1499,{result:true}),...condition('action/0/if/condition/0',-1498,true),
  'action/0/then/0':service('action/0/then/0',-1496)};
 const q=project(...fixture(cfg,entries).args());assert.equal(q.rendererHistorical.action_path,'action/0/then/0');assert.deepEqual(q.choices,[{path:'action/0',branch:'then'}]);
 for(const mutate of [
  c=>{c.entries['action/0'][0].result.choice=0;},c=>{c.entries['action/0'][0].result.untrusted=true;},
  c=>{c.entries[c.b][0].result.result=false;},
  c=>{delete c.entries[c.a];},
  c=>{c.entries[c.leaf].push({...c.entries[c.leaf][0]});},
  c=>{c.entries[c.a+'/sequence/0']=service(c.a+'/sequence/0',-1497,other);},
  c=>{c.entries[c.leaf][0].result.params.target.entity_id=[other];},
  c=>{c.entries[c.leaf][0].timestamp=stamp(-1801);},
 ]){const c=choiceFixture();mutate(c);assert.equal(project(...fixture(c.config,c.entries).args()),null);}
});
test('parallel/repeat, diagnostic not-triggered or manual actions, no cause and unknown trigger never fake a causal path',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 for(const actions of [
  [{action:'light.turn_on',target:{entity_id:light}},{parallel:[{action:'light.turn_on',target:{entity_id:other}}]}],
  [{repeat:{count:2,sequence:[{action:'light.turn_on',target:{entity_id:light}}]}}]
 ]){
  const cfg={...configBase(),actions};
  assert.equal(project(...fixture(cfg,{...initial(),'action/0':service('action/0',-1500)},{running:true}).args()),null);
 }
 for(const change of [
  f=>f.trace.not_triggered=true,f=>f.facts.traceList[0].not_triggered=true,
  f=>{f.trace.trace['trigger/0'][0].changed_variables.trigger.platform=null;},
  f=>{f.trace.trace.trigger=f.trace.trace['trigger/0'];f.trace.trace.trigger[0].path='trigger';delete f.trace.trace['trigger/0'];},
  f=>{f.trace.context.parent_id=null;},
  f=>{f.trace.context.parent_id='01AXYZ_FOREIGN';},
  f=>{f.trace.trace['trigger/0'][0].changed_variables.trigger.to_state.state='unknown';},
  f=>{f.trace.trace['trigger/0'][0].changed_variables.trigger.from_state.attributes.restored=true;},
  f=>{f.trace.trace['trigger/0'][0].changed_variables.trigger.idx='1';},
  f=>{f.trace.trace['trigger/0'][0].changed_variables.trigger.to_state.entity_id='binary_sensor.foreign';},
  f=>{f.trace.trace['action/0'][0].result.params.running_script=true;},
  f=>{f.trace.trace['action/0'][0].result.running_script=true;},
  f=>{f.trace.trace['action/0'][0].result.params.service_data.area_id='other';},
 ]){const f=fixture();change(f);assert.equal(project(...f.args()),null);}
 // A separate retained diagnostic row can coexist, but selecting that row
 // never makes it a causal run or a count of active paths.
 const f=fixture();f.facts.traceList.push({domain:'automation',item_id:key,run_id:'e'.repeat(32),not_triggered:true,
   state:'stopped',timestamp:{start:stamp(-4000),finish:stamp(-3999)}});
 assert.equal(project(...f.args()).status,'historical-finished');
});
test('exact requested list member, selected read owner, config revision and scoped target identity must match',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 for(const change of [
  f=>f.facts.traceList=[],f=>f.facts.traceList[0].item_id='foreign',f=>f.facts.traceList.push({...f.facts.traceList[0]}),
  f=>f.trace.item_id='foreign',f=>f.trace.run_id='f'.repeat(32),f=>f.trace.domain='script',
  f=>f.trace.config.actions[0].target.entity_id=other,f=>f.trace.blueprint_inputs={},
  f=>f.read.entity='automation.foreign',f=>f.read.anchor='binary_sensor.foreign',f=>f.read.runId='f'.repeat(32),
  f=>f.read.factsCurrent=()=>true,f=>f.read.publicationCurrent=()=>true,
  f=>f.trace.trace['action/0'][0].result.params.target.entity_id=['light.foreign'],
  f=>f.omit(light),f=>f.setOwner(false),f=>f.setSelected(false),f=>f.setFacts(false),f=>f.setTrace(false)
 ]){const f=fixture();change(f);assert.equal(project(...f.args()),null);}
 const f=fixture();f.facts.traceList[0].state='running';f.facts.traceList[0].timestamp.finish=null;
 assert.equal(project(...f.args()).status,'historical-finished','a listed running trace can really finish before explicit read');
});
test('running read-time trace cannot be renewed by current count, stale actor State, restored sample or expired receipt',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 const fx=()=>fixture(waitConfig(),{...initial(),'action/0':waiting()},{running:true});
 for(const change of [
  f=>f.read.ruleState.attributes.current=2,f=>f.read.ruleState.attributes.mode='queued',
  f=>f.read.ruleState.attributes.current=0,f=>f.read.ruleState.context.id='01AXYZ_FOREIGN',
  f=>f.read.ruleState.attributes.restored=true,f=>f.read.ruleState.attributes.id='foreign',
  f=>f.read.ruleState.last_changed=stamp(-1000),f=>f.read.ruleState.state='off',
  f=>f.read.ruleState.attributes.last_triggered=stamp(-3000),
  f=>f.read.ruleState.last_updated=stamp(1000),f=>f.trace.timestamp.start=stamp(-20000),
  f=>{f.setMono(5000);},f=>{f.setWall(now+4000);},f=>f.read.receivedMono=2000
 ]){const f=fx();change(f);assert.equal(project(...f.args()),null);}
 const f=fx(),p=project(...f.args());assert.ok(p.current());f.setMono(4999);assert.equal(p.current(),true);
 f.setWall(now-1000);assert.equal(p.current(),false);f.setWall(now);f.setMono(1000);assert.equal(p.current(),false,'clock rollback cannot revive');
 const g=fx(),q=project(...g.args());g.setMono(5000);assert.equal(q.current(),false);g.setMono(1000);assert.equal(q.current(),false);
 for(const lose of ['setOwner','setSelected','setFacts','setTrace']){const f=fx(),p=project(...f.args());f[lose](false);assert.equal(p.current(),false);f[lose](true);assert.equal(p.current(),false);}
 const h=fixture(),historical=project(...h.args());h.omit(light);assert.equal(historical.current(),false);
 const old=fx(); // Retained running trace from a past boot is not a fresh read-time waiting observation.
 old.trace.timestamp.start=stamp(-20000);old.facts.traceList[0].timestamp.start=old.trace.timestamp.start;
 assert.equal(project(...old.args()),null);
});
test('accessor, inherited, malformed or oversized raw receipt cannot be evaluated or rendered',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;let invoked=0;
 for(const change of [
  f=>Object.defineProperty(f.trace,'trace',{get(){invoked++;return {};},enumerable:true}),
  f=>Object.defineProperty(f.trace.trace['action/0'][0],'result',{get(){invoked++;return {};},enumerable:true}),
  f=>f.trace.trace['action/0'].push(f.trace.trace['action/0'][0]),
  f=>f.trace.trace['action/0'][0].private='X'.repeat(170000),
  f=>f.trace.trace['action/0'][0].result=Object.create({params:{}}),
  f=>f.trace.last_step='action/99',
  f=>f.trace.trace['action/0'][0].error='unexpected'
 ]){const f=fixture();change(f);assert.equal(project(...f.args()),null);}
 assert.equal(invoked,0);
});


for(const [field,replacement] of [
 ['runId','b'.repeat(32)],['anchor','binary_sensor.foreign'],['entity','automation.foreign'],
 ['receivedWall',now+1],['receivedMono',1001],['trace',{}],['ruleState',{}],
])test('issued stock trace retires exact changed receipt field '+field+' even after restoration',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 const f=fixture(),proof=project(...f.args());assert.equal(proof.current(),true);
 const old=f.read[field];f.read[field]=replacement;assert.equal(proof.current(),false,field);
 f.read[field]=old;assert.equal(proof.current(),false,'restored '+field);
});
test('issued stock trace checks binding after owner callback before returning current',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 const f=fixture(),original=f.read.current;let change=false;
 f.read.current=()=>{if(change)f.read.runId='b'.repeat(32);return original();};
 const proof=project(...f.args());assert.equal(proof.current(),true);
 change=true;assert.equal(proof.current(),false,'owner callback changed accepted binding before returning true');
 change=false;f.read.runId=runId;assert.equal(proof.current(),false);
});
test('issued stock trace rejects getter replacement without invoking it; a new exact receipt is independent',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 const f=fixture(),proof=project(...f.args());let called=0;
 Object.defineProperty(f.read,'entity',{enumerable:true,configurable:true,get(){called++;return entity;}});
 assert.equal(proof.current(),false);assert.equal(called,0);
 const fresh=fixture(),next=project(...fresh.args());assert.equal(next.current(),true);
});

function liveFixture({wait=false,outputId=light,mutate=()=>{},crossZone=false}={}){
 const actions=[...(wait?[{wait_for_trigger:[{trigger:'state',entity_id:gate,to:'on'}],timeout:20,continue_on_timeout:false}]:[]),
  {action:'timer.start',target:{entity_id:timer}},{action:outputId.split('.')[0]+'.turn_on',target:{entity_id:outputId}}];
 const ti=actions.length-2,oi=ti+1,tp='action/'+ti,op='action/'+oi;
 const cfg={...configBase(),actions},entries={...initial(),
  ...(wait?{'action/0':traceStep('action/0',-1500,{wait:{remaining:8,completed:true,trigger:{platform:'state',entity_id:gate}}})}:{}),
  [tp]:service(tp,-700,timer,'start'),[op]:service(op,-500,outputId)};
 const f=fixture(cfg,entries),context={id:ctx,parent_id:cause,user_id:null};
 f.read.ruleState={...f.read.ruleState,context:{...context},last_updated:stamp(-100)};
 const raw={
  ruleState:JSON.parse(JSON.stringify(f.read.ruleState)),
  timerRegistry:{entity_id:timer,id:'c'.repeat(32),platform:'timer',unique_id:'timer_fixture',hidden_by:null,disabled_by:null,labels:['label_a']},
  timerState:{entity_id:timer,state:'active',attributes:{duration:'0:00:12',remaining:'0:00:12',last_transition:'started',finishes_at:stamp(11000),editable:false},
   context:{...context},last_changed:stamp(-699),last_updated:stamp(-699)},
  outputRegistry:{entity_id:outputId,id:'d'.repeat(32),platform:'demo',unique_id:'light_fixture',hidden_by:null,disabled_by:null,labels:['label_a']},
  outputState:{entity_id:outputId,state:'on',attributes:{},context:{...context},last_changed:stamp(-499),last_updated:stamp(-499)}
 };
 if(crossZone)raw.outputRegistry.labels=['label_b'];
 mutate({f,raw,cfg,entries,tp,op});
 freeze(f.read);freeze(f.facts.automationConfig);freeze(f.facts.traceList);
 let effectLease=true,sampleValid=true,serial=0,effectCalls=0,request=null,hook=null,share=false,complete=true,omitted=null,foreignRequest=false,leaseSwap=false;
 const publication=f.publication,rosterRead=()=>{
  const z=roster();z[0].members=z[0].members.filter(m=>m.id!==omitted).map(m=>m.id===timer?{...m,state:raw.timerState.state}:m.id===light?{...m,id:outputId,name:outputId,state:raw.outputState.state}:m);
  if(crossZone){
   const target=z[0].members.find(m=>m.id===outputId);
   if(!share)z[0].members=z[0].members.filter(m=>m.id!==outputId);
   z.push({id:'binary_sensor.room_b',tag:'label_b',name:'B',members:target?[target]:[]});
  }else if(share)z.push({id:'binary_sensor.room_b',tag:'label_b',name:'B',members:[member(outputId)]});
  return freeze({...publication,completeRoster:complete,zones:z});
 };
 const leaseCurrent=()=>effectLease;
 const alternate=()=>effectLease;
 const readEffect=r=>{
  effectCalls++;request=r;const sampled=serial;
  const local=freeze(JSON.parse(JSON.stringify(raw)));
  const result=Object.freeze({request:foreignRequest?Object.freeze({...r}):r,
   leaseCurrent:leaseSwap?alternate:leaseCurrent,current:()=>sampleValid&&sampled===serial,...local});
  hook?.();return result;
 };
 const args=()=>{const a=f.args();a[0]=rosterRead();a[6]=rosterRead;a.splice(7,0,readEffect);return a;};
 return {...f,raw,args,readEffect,request:()=>request,calls:()=>effectCalls,setLease:v=>effectLease=v,setSample:v=>sampleValid=v,
  setShare:v=>share=v,setComplete:v=>complete=v,setForeignRequest:v=>foreignRequest=v,setLeaseSwap:v=>leaseSwap=v,
  omit:v=>omitted=v,hook:v=>hook=v,change:fn=>{fn(raw);serial++;},tp,op,outputId};
}
const exactLivePairs=f=>[[motion,entity],[entity,'branch:'+f.tp],['branch:'+f.tp,timer],[entity,'branch:'+f.op],['branch:'+f.op,f.outputId]];
test('finished direct trace and exact same-context current timer/output States yield only closed semantic pair receipt',async()=>{
 const {projectDirectStockBrainLiveEffect:live}=await lib;
 assert.equal(typeof live,'function');
 for(const [wait,outputId] of [[false,light],[true,light],[false,'switch.room_a']]){
  const f=liveFixture({wait,outputId}),p=live(...f.args());
  assert.equal(p?.status,'finished-run-current-states');assert.equal(p.current(),true);
  assert.deepEqual(p.currentPairs(),exactLivePairs(f));assert.equal(p.expiresAtMono,12000);
  assert.ok(Object.isFrozen(p)&&Object.isFrozen(p.currentPairs())&&p.currentPairs().every(Object.isFrozen));
  assert.deepEqual(Object.keys(f.request()),['anchor','entity','runId','publicationCurrent','factsCurrent','traceCurrent','timer','output']);
  assert.equal(f.request().timer,timer);assert.equal(f.request().output,outputId);
  assert.doesNotMatch(JSON.stringify(p),/01AXYZ|fixture|ha_rule_42|aaaaaa|timer_identity|timer_targets|current_path|script_execution/);
  const a=f.args();a[7]=undefined;assert.equal(live(...a),null,'missing owner callback never creates current path');
 }
});
test('stock current State / context mismatch cannot turn an actually reached historical path into a current connection',async()=>{
 const {projectDirectStockBrainLiveEffect:live}=await lib;
 const mutations=[
  r=>{r.timerState.context.id='foreign';},r=>{r.outputState.context.id='foreign';},
  r=>{r.outputState.context.parent_id='foreign';},r=>{r.outputState.context.user_id='foreign';},
  r=>{delete r.outputState.context.parent_id;},r=>{r.outputState.state='unknown';},
  r=>{r.timerState.state='idle';},r=>{r.timerState.state='paused';},r=>{r.outputState.state='off';},
  r=>{r.outputState.attributes.assumed_state=true;},r=>{r.outputState.attributes.restored=true;},
  r=>{r.timerState.attributes.restore=true;},r=>{r.timerState.attributes.last_transition='restarted';},
  r=>{r.timerState.attributes.finishes_at=stamp(-1);},r=>{r.timerState.attributes.finishes_at=stamp(12000);},
  r=>{r.timerState.attributes.remaining='0:00:11';},r=>{r.timerState.attributes.duration='bad';},
  r=>{r.timerState.last_changed=r.timerState.last_updated=stamp(-900);},
  r=>{r.outputState.last_changed=r.outputState.last_updated=stamp(-900);},
  r=>{r.outputState.last_updated=stamp(-300);},r=>{r.outputState.last_changed=r.outputState.last_updated=stamp(10);},
  r=>{r.timerRegistry.platform='group';},r=>{r.outputRegistry.platform='group';},
  r=>{r.outputRegistry.platform='template';},r=>{r.outputRegistry.platform='mqtt_template';},r=>{r.outputState.attributes.entity_id=[other];},r=>{r.outputState.attributes.group_members=[other];},
  r=>{r.outputRegistry.hidden_by='user';},r=>{r.outputRegistry.disabled_by='user';},
  r=>{r.outputRegistry.id=r.timerRegistry.id;},r=>{r.outputRegistry.labels=['label_b'];},
  r=>{r.outputRegistry.labels=['label_a','habitus_zone'];},r=>{r.outputRegistry.entity_id=other;},
  r=>{r.ruleState.context.id='new_run';},r=>{r.ruleState.state='off';},
  r=>{r.ruleState.attributes.current=1;},r=>{r.ruleState.attributes.last_triggered=stamp(-200);},
  r=>{r.ruleState.last_changed=stamp(-1700);}
 ];
 for(const change of mutations){const f=liveFixture();f.change(change);assert.equal(live(...f.args()),null,change.toString());}
 for(const deny of [f=>f.setLease(false),f=>f.setSample(false),f=>f.setShare(true),f=>f.setComplete(false),f=>f.setForeignRequest(true),
   f=>f.omit(timer),f=>f.omit(light),f=>f.setFacts(false),f=>f.setTrace(false),f=>f.setSelected(false),f=>f.setOwner(false)]){
  const f=liveFixture();deny(f);assert.equal(live(...f.args()),null,deny.toString());
 }
});
test('current effect admission retires permanently on observed same-state context loss / role / registry / clock; no same-token revival',async()=>{
 const {projectDirectStockBrainLiveEffect:live}=await lib;
 const cases=[
  [f=>f.change(r=>r.outputState.context.id='foreign'),f=>f.change(r=>r.outputState.context.id=ctx)],
  [f=>f.change(r=>r.timerState.attributes.finishes_at=stamp(12000)),f=>f.change(r=>r.timerState.attributes.finishes_at=stamp(11000))],
  [f=>f.change(r=>r.outputRegistry.id='e'.repeat(32)),f=>f.change(r=>r.outputRegistry.id='d'.repeat(32))],
  [f=>f.change(r=>r.timerState.state='idle'),f=>f.change(r=>r.timerState.state='active')],
  [f=>f.setFacts(false),f=>f.setFacts(true)],[f=>f.setTrace(false),f=>f.setTrace(true)],
  [f=>f.setOwner(false),f=>f.setOwner(true)],[f=>f.setSelected(false),f=>f.setSelected(true)],
  [f=>f.setLease(false),f=>f.setLease(true)],[f=>f.setSample(false),f=>f.setSample(true)],
  [f=>f.setShare(true),f=>f.setShare(false)],[f=>f.omit(light),f=>f.omit(null)],
  [f=>f.setLeaseSwap(true),f=>f.setLeaseSwap(false)],[f=>f.setForeignRequest(true),f=>f.setForeignRequest(false)],
  [f=>f.setWall(now+11000),f=>f.setWall(now)],[f=>f.setMono(12000),f=>f.setMono(1000)]
 ];
 for(const [lose,restore] of cases){
  const f=liveFixture(),p=live(...f.args());assert.ok(p,lose.toString());
  lose(f);assert.equal(p.current(),false,lose.toString());assert.equal(p.currentPairs(),null);
  const calls=f.calls();restore(f);assert.equal(p.current(),false);assert.equal(p.currentPairs(),null);assert.equal(f.calls(),calls);
 }
 for(const kind of ['wall','mono']){
  const f=liveFixture(),p=live(...f.args());
  f.setWall(now+100);f.setMono(1100);assert.equal(p.current(),true);
  if(kind==='wall')f.setWall(now+50);else f.setMono(1050);
  assert.equal(p.current(),false);f.setWall(now+200);f.setMono(1200);assert.equal(p.currentPairs(),null);
 }
 const f=liveFixture(),p=live(...f.args());f.hook(()=>{f.setSample(false);});
 assert.equal(p.currentPairs(),null);f.setSample(true);f.hook(null);assert.equal(p.current(),false);
});
test('waiting, blocked, timeout, unsupported branch and manual/no-trigger trace stay historical/read-time only, not current State pairs',async()=>{
 const {projectDirectStockBrainLiveEffect:live,projectDirectStockBrainTrace:trace}=await lib;
 const cfg=waitConfig(),waitingFixture=fixture(cfg,{...initial(),'action/0':waiting()},{running:true});
 assert.equal(trace(...waitingFixture.args())?.status,'running-at-read');
 const noEffect=()=>{assert.fail('read current effects before finished sequential evidence');};
 for(const f of [waitingFixture,fixture(cfg,initial(false),{terminal:'failed_conditions'}),
  fixture(cfg,{...initial(),'action/0':traceStep('action/0',-1500,{wait:{remaining:0,completed:false},timeout:true},{error:'TimeoutError'})},{terminal:'aborted'}),
  fixture(choiceFixture().config,choiceFixture().entries),
  liveFixture({mutate:({f})=>{f.trace.not_triggered=true;}}),liveFixture({mutate:({f})=>{f.trace.context.parent_id=null;}}),
  liveFixture({mutate:({cfg})=>{cfg.actions.unshift({parallel:[]});}}),
  liveFixture({mutate:({cfg,f})=>{cfg.mode='parallel';f.trace.config.mode='parallel';}})]){
  // Read-time/history-only inputs are immutable too; refusal is semantics,
  // not merely failure to meet the owner envelope freeze shape.
  freeze(f.read);freeze(f.facts.automationConfig);freeze(f.facts.traceList);
  const a=f.args();if(a.length===8)a.splice(7,0,noEffect);else a[7]=noEffect;
  assert.equal(live(...a),null);
 }
 const f=liveFixture();const a=f.args();a[3]={...f.facts,traceRead:{...f.read}};assert.equal(live(...a),null,'mutable receipt denied');
 const p=live(...f.args());f.facts.automationConfig=freeze({config:JSON.parse(JSON.stringify(f.facts.automationConfig.config))});
 assert.equal(p.current(),false,'replacement same config still retires exact trace custody');
});

test('long timer cannot extend a selected trace current-State receipt or make an expired historical run current',async()=>{
 const {projectDirectStockBrainLiveEffect:live}=await lib;
 const f=liveFixture();f.change(r=>Object.assign(r.timerState.attributes,{duration:'0:01:00',remaining:'0:01:00',finishes_at:stamp(59000)}));
 const p=live(...f.args());assert.equal(p?.expiresAtMono,15900);
 f.setWall(now+14899);f.setMono(15899);assert.equal(p.current(),true);
 f.setWall(now+14900);f.setMono(15900);assert.equal(p.currentPairs(),null);
 const n=liveFixture({mutate:({f,raw})=>{f.read.receivedWall=now+15000;}});
 n.setWall(now+15000);assert.equal(live(...n.args()),null,'fresh receipt of too old a finished run cannot extend provenance');
});

function crossEffectArgs(f,override={}){
 const a=f.args(),pair=Object.freeze({from:anchor,to:'binary_sensor.room_b',rule:entity,step:f.op,kind:'historical',...override});
 a.splice(8,0,pair);return a;
}
test('cross-zone overview finished actual trace only one exact same-run current State connection A to B, selected remains same-zone',async()=>{
 const {projectDirectStockBrainOverviewEffect:overview,projectDirectStockBrainLiveEffect:selected}=await lib;
 assert.equal(typeof overview,'function');
 for(const [wait,outputId] of [[false,light],[true,light],[false,'switch.room_a']]){
  const f=liveFixture({wait,outputId,crossZone:true});
  assert.equal(selected(...f.args()),null,'old selected export never accepts cross-zone effects');
  const p=overview(...crossEffectArgs(f));
  assert(p&&p.current());assert.deepEqual(p.currentPair(),{from:anchor,to:'binary_sensor.room_b',rule:entity,step:f.op,kind:'current'});
  assert.equal(p.currentPair(),p.currentPair());assert(Object.isFrozen(p.currentPair())&&Object.isFrozen(p));assert.equal(p.currentPairs,undefined);
  assert.deepEqual(Object.keys(f.request()),['anchor','entity','runId','publicationCurrent','factsCurrent','traceCurrent','timer','output','outputAnchor']);
  assert.equal(f.request().outputAnchor,'binary_sensor.room_b');assert.equal(p.expiresAtMono,12000);
 }
 for(const change of [{to:anchor},{to:'binary_sensor.foreign'},{from:'binary_sensor.foreign'},{rule:'automation.foreign'},{step:'action/7'},{kind:'configured'},{other:true}]){
  const f=liveFixture({crossZone:true});assert.equal(overview(...crossEffectArgs(f,change)),null);
 }
 const same=liveFixture();assert.equal(overview(...crossEffectArgs(same)),null,'no synthetic same-zone overview connection');
});
test('cross-zone overview effect denies and sticks on current B context/State/registry/expiry or owner loss',async()=>{
 const {projectDirectStockBrainOverviewEffect:overview}=await lib;
 const cases=[
  [f=>f.change(r=>r.outputState.context.id='foreign'),f=>f.change(r=>r.outputState.context.id=ctx)],
  [f=>f.change(r=>r.outputState.context.parent_id='foreign'),f=>f.change(r=>r.outputState.context.parent_id=cause)],
  [f=>f.change(r=>r.outputState.state='off'),f=>f.change(r=>r.outputState.state='on')],
  [f=>f.change(r=>r.outputRegistry.labels=['label_a']),f=>f.change(r=>r.outputRegistry.labels=['label_b'])],
  [f=>f.change(r=>r.outputRegistry.labels=['label_a','label_b']),f=>f.change(r=>r.outputRegistry.labels=['label_b'])],
  [f=>f.change(r=>r.outputState.last_updated=stamp(-300)),f=>f.change(r=>r.outputState.last_updated=stamp(-499))],
  [f=>f.change(r=>r.timerState.state='idle'),f=>f.change(r=>r.timerState.state='active')],
  [f=>f.setShare(true),f=>f.setShare(false)],[f=>f.setComplete(false),f=>f.setComplete(true)],
  [f=>f.setOwner(false),f=>f.setOwner(true)],[f=>f.setTrace(false),f=>f.setTrace(true)],
  [f=>f.setWall(now+11000),f=>f.setWall(now)],[f=>f.setMono(12000),f=>f.setMono(1000)]
 ];
 for(const [lose,restore] of cases){
  const f=liveFixture({crossZone:true}),p=overview(...crossEffectArgs(f));assert(p);
  lose(f);assert.equal(p.currentPair(),null,lose.toString());const count=f.calls();restore(f);assert.equal(p.currentPair(),null);assert.equal(f.calls(),count);
 }
 for(const mutate of [r=>{r.outputState.attributes.restored=true;},r=>{r.outputRegistry.hidden_by='user';},
  r=>{r.outputRegistry.platform='mqtt_template';},r=>{r.outputState.attributes.group_members=[other];},r=>{r.outputRegistry.id=r.timerRegistry.id;}]){
   const f=liveFixture({crossZone:true});f.change(mutate);assert.equal(overview(...crossEffectArgs(f)),null);
 }
 const f=liveFixture({crossZone:true}),p=overview(...crossEffectArgs(f));assert(p);f.setMono(1100);f.setWall(now+100);assert(p.current());
 f.setMono(1050);assert.equal(p.currentPair(),null);f.setMono(1200);assert.equal(p.currentPair(),null);
});

const numericLux='sensor.room_lux',numericTemp='sensor.room_temperature';
function numericStockEntry(row,{from='30',to='30.1',entityId=numericLux}={}){
 // Core 2026.12.3 numeric_state.async_attach_trigger -> actual trigger_data
 // (id/idx/alias), configured above/below-or-null, from/to State, no
 // attribute key, for=null and exact description for this unheld slice.
 const attrs={device_class:entityId===numericTemp?'temperature':'illuminance',unit_of_measurement:entityId===numericTemp?'°C':'lx'};
 const old={entity_id:entityId,state:from,last_changed:stamp(-10000),last_updated:stamp(-9000),last_reported:stamp(-8000),
  attributes:{...attrs},context:{id:'01AXYZ_PREVIOUS',parent_id:null,user_id:null}};
 const next={entity_id:entityId,state:to,last_changed:stamp(-2000),last_updated:stamp(-2000),last_reported:stamp(-1800),
  attributes:{...attrs},context:{id:cause,parent_id:null,user_id:null}};
 return traceStep('trigger/0',-1900,undefined,{changed_variables:{trigger:{id:row.id??'0',idx:'0',alias:row.alias??null,
  platform:'numeric_state',entity_id:entityId,below:row.below??null,above:row.above??null,from_state:old,to_state:next,for:null,
  description:'numeric state of '+entityId},private_variable:'Never disclose private variables'}});
}
function numericStockRoster(publication,entityId){
 const zones=publication.zones.map(z=>z.id===anchor?{...z,members:[...z.members,member(entityId)]}:z);
 return freeze({...publication,zones});
}
function numericStockFixture({row={trigger:'numeric_state',entity_id:numericLux,above:30},from='30',to='30.1',
 entityId=numericLux,outcome='finished'}={}){
 const cfg={...configBase(),triggers:[row]};
 let entries={'trigger/0':numericStockEntry(row,{from,to,entityId}),...condition('condition/0',-1800,outcome!=='blocked')},opt={};
 if(outcome==='blocked')opt={terminal:'failed_conditions'};
 else if(outcome==='timeout'||outcome==='running'){
  cfg.actions=waitConfig().actions;opt=outcome==='running'?{running:true}:{terminal:'aborted'};
  entries['action/0']=outcome==='running'?waiting():traceStep('action/0',-1500,{wait:{remaining:0,completed:false},timeout:true},{error:'TimeoutError'});
 }else entries['action/0']=service('action/0',-1500);
 const f=fixture(cfg,entries,opt),publication=numericStockRoster(f.publication,entityId);let fresh=publication;
 const actual=f.trace.trace['trigger/0'][0].changed_variables.trigger;
 const replaceRow=change=>{change(row);f.trace.config.triggers[0]=JSON.parse(JSON.stringify(row));};
 const args=()=>{const a=f.args();a[0]=publication;a[6]=()=>fresh;return a;};
 return {...f,row,actual,args,replaceRow,omitNumeric(){fresh=freeze({...publication,zones:publication.zones.map(z=>({...z,members:z.members.filter(m=>m.id!==entityId)}))});},restoreNumeric(){fresh=publication;}};
}
test('literal numeric sensor threshold enters strict range with exact stock producer witness; historical only',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 for(const [row,from,to,entityId] of [
  [{trigger:'numeric_state',entity_id:numericLux,above:30},'30','30.1',numericLux],
  [{platform:'numeric_state',entity_id:[numericTemp],below:20,id:'cold',alias:'Kühl'},'20','19.99',numericTemp],
  [{trigger:'numeric_state',entity_id:numericTemp,above:10,below:20},'9.999','10.001',numericTemp],
  [{trigger:'numeric_state',entity_id:numericLux,above:10,below:20},'20','19.9',numericLux],
  [{trigger:'numeric_state',entity_id:numericTemp,above:-0.1,below:1},'-0.1','-0.0',numericTemp]
 ]){
  const f=numericStockFixture({row,from,to,entityId}),p=project(...f.args());
  assert.equal(p?.status,'historical-finished');assert.equal(p.current(),true);
  assert.deepEqual(p.rendererHistorical,{input:entityId,rule:entity,action_path:'action/0',started:stamp(-1950),resolved_targets:[light]});
  assert.equal(p.waitingPathAtRead(),null);assert.equal(p.currentPairs,undefined);
  assert.doesNotMatch(JSON.stringify(p),/Never disclose|from_state|to_state|last_changed|above|below|dispatch|effect|01AXYZ/);
  f.omitNumeric();assert.equal(p.current(),false);f.restoreNumeric();assert.equal(p.current(),false);
 }
});
test('numeric sensor stock trace denies unknown, already-in-range, equality, invalid or changed literal threshold witness',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 for(const [from,to] of [['unknown','31'],['unavailable','31'],['30','unknown'],['30','unavailable'],['','31'],
  ['30','Infinity'],['30','NaN'],['30','0x20'],['30',' 31'],['31','32'],['29','30'],['31','30'],['30','1e309'],
  ['1e-400','31'],['30','1_000']]){
  const f=numericStockFixture({from,to});assert.equal(project(...f.args()),null,from+' -> '+to);
 }
 const cases=[
  f=>f.replaceRow(r=>{r.above=31;}),
  f=>f.replaceRow(r=>{r.above='sensor.other_threshold';}),
  f=>f.replaceRow(r=>{r.below=30;f.actual.below=30;}),
  f=>f.replaceRow(r=>{delete r.above;f.actual.above=null;}),
  f=>f.replaceRow(r=>{r.for=5;f.actual.for=5;}),
  f=>f.replaceRow(r=>{r.attribute='value';}),
  f=>f.replaceRow(r=>{r.value_template='{{ state.state }}';}),
  f=>f.replaceRow(r=>{r.entity_id=[numericLux,motion];}),
  f=>f.replaceRow(r=>{r.enabled=false;}),
  f=>f.replaceRow(r=>{r.id=null;}),
  f=>f.replaceRow(r=>{r.alias=null;}),
  f=>{f.actual.above=31;},f=>{f.actual.below=40;},f=>{delete f.actual.below;},
  f=>{f.actual.platform='state';},f=>{f.actual.idx='1';},f=>{f.actual.id='other';},
  f=>{delete f.actual.alias;},f=>{f.actual.description='other';},f=>{f.actual.attribute=null;},f=>{f.actual.for=0;},
  f=>{f.actual.from_state=null;},f=>{f.actual.to_state=null;},f=>{f.actual.from_state.entity_id='sensor.foreign';},
  f=>{f.actual.to_state.entity_id='sensor.foreign';},f=>{f.actual.to_state.context.id='foreign';},
  f=>{f.actual.from_state.attributes.restored=true;},f=>{f.actual.to_state.attributes.assumed_state=true;},
  f=>{f.actual.to_state.attributes.unit_of_measurement='W';},f=>{f.actual.to_state.attributes.device_class='power';},
  f=>{f.actual.from_state.last_updated=stamp(-1000);},f=>{f.actual.to_state.last_updated=stamp(-1900);},
  f=>{f.actual.to_state.last_changed=stamp(10);f.actual.to_state.last_updated=stamp(10);}
 ];
 for(const change of cases){const f=numericStockFixture();change(f);assert.equal(project(...f.args()),null,change.toString());}
 let getter=0;const f=numericStockFixture();Object.defineProperty(f.actual,'above',{enumerable:true,get(){getter++;return 30;}});
 assert.equal(project(...f.args()),null);assert.equal(getter,0);
});
test('numeric historical blocked or timeout does not imply output, current path, or a new waiting badge',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 for(const [outcome,status] of [['blocked','historical-blocked'],['timeout','historical-timeout']]){
  const f=numericStockFixture({outcome}),p=project(...f.args());assert.equal(p?.status,status);
  assert.equal(p.rendererHistorical,null);assert.equal(p.waitingPathAtRead(),null);assert.equal(p.currentPairs,undefined);
 }
 const running=numericStockFixture({outcome:'running'});assert.equal(project(...running.args()),null);
});
test('numeric sensor accepted historical trace never enters existing state-only selected or overview current effect reader',async()=>{
 const {projectDirectStockBrainTrace:project,projectDirectStockBrainLiveEffect:live,projectDirectStockBrainOverviewEffect:overview}=await lib;
 for(const crossZone of [false,true]){
  const f=liveFixture({crossZone,mutate:({f,cfg})=>{
   const row={trigger:'numeric_state',entity_id:numericLux,above:30};cfg.triggers=[row];
   f.trace.config.triggers=JSON.parse(JSON.stringify(cfg.triggers));f.trace.trace['trigger/0']=numericStockEntry(row);
  }});
  const a=f.args(),read=a[6];a[0]=numericStockRoster(a[0],numericLux);a[6]=()=>numericStockRoster(read(),numericLux);
  const traceArgs=[...a];traceArgs.splice(7,1);
  assert.equal(project(...traceArgs)?.status,'historical-finished');
  if(crossZone){const b=[...a];b.splice(8,0,freeze({from:anchor,to:'binary_sensor.room_b',rule:entity,step:f.op,kind:'historical'}));assert.equal(overview(...b),null);}
  else assert.equal(live(...a),null);
  assert.equal(f.calls(),0,'no new current effect reader call');
 }
});

test('independent exact canonical numeric State producer shape',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 const observed=[];
 const cases=[
  ['missing from_state.context',f=>delete f.actual.from_state.context],
  ['missing from_state.last_reported',f=>delete f.actual.from_state.last_reported],
  ['missing to_state.last_reported',f=>delete f.actual.to_state.last_reported]
 ];
 for(const [name,change] of cases){
  const f=numericStockFixture();change(f);const result=project(...f.args());
  observed.push([name,result?.status??null]);
 }
 console.log('CANONICAL_MISSING_STATE_FIELDS='+JSON.stringify(observed));
 assert.deepEqual(observed,cases.map(([name])=>[name,null]));
});

test('numeric canonical Context and last_reported are required, later reported State stays historical',async()=>{
 const {projectDirectStockBrainTrace:project}=await lib;
 const late=numericStockFixture();
 // Core may advance last_reported after the actual transition; this is
 // not the event time, and cannot make the historical trace current.
 late.actual.to_state.last_reported=stamp(12000);
 const historical=project(...late.args());
 assert.equal(historical?.status,'historical-finished');
 assert.equal(historical.waitingPathAtRead(),null);
 assert.equal(historical.currentPairs,undefined);
 for(const change of [
  f=>{delete f.actual.from_state.context.user_id;},
  f=>{delete f.actual.to_state.context.parent_id;},
  f=>{f.actual.from_state.context.id='';},
  f=>{f.actual.to_state.context.user_id={private:true};},
  f=>{f.actual.from_state.last_reported='not a timestamp';},
  f=>{f.actual.to_state.last_reported=stamp(-2100);},
  f=>{f.actual.to_state.extra_state_field='not canonical';}
 ]){
  const f=numericStockFixture();change(f);assert.equal(project(...f.args()),null,change.toString());
 }
});

test('literal admitted device trigger does not become an observed trace or current-effect read',async()=>{
 const {projectDirectStockBrainTrace:project,projectDirectStockBrainLiveEffect:live}=await lib;
 const cfg=configBase();cfg.triggers[0].entity_id=light;
 const entries={...initial(),'action/0':service('action/0',-1500)},actual=entries['trigger/0'][0].changed_variables.trigger;
 actual.entity_id=actual.from_state.entity_id=actual.to_state.entity_id=light;
 const f=fixture(cfg,entries),args=f.args();let reads=0;
 assert.equal(project(...args),null);assert.equal(live(...args.slice(0,-1),()=>{reads++;throw Error('must not read effect');},args.at(-1)),null);assert.equal(reads,0);
});
