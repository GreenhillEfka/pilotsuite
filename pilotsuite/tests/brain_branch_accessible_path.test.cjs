'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/native_brain.js'],['App mirror','../pilotsuite/web/app-panel/brain-v7.js']]){
 const s=fs.readFileSync(path.resolve(__dirname,file),'utf8'),marker=s.indexOf('  const marker=(node,index)=>{'),markerEnd=s.indexOf('\n  };',marker);assert(marker>=0&&markerEnd>marker);
 const start=s.indexOf("        if(node.kind==='branch'){\n          li.dataset.brainListStep=node.key;"),end=s.indexOf('\n        if(node.coverageCurrent)',start);assert(start>=0&&end>start);
 const present=new Function('node','li','elem','links','button','exactAfterrun','stepFocusButtons','stepProofLabels',s.slice(start,end));
 function render(node,linked=true){const item=(tag,kind,text)=>({tag,kind,text,attributes:{},dataset:{},children:[],append(x){this.children.push(x)},setAttribute(key,value){this.attributes[key]=value;}}),li=item('li','','');const button=(parent,text,action)=>{const b=item('button','',text);b.onclick=action;parent.append(b);return b;};present(node,li,item,linked?[['automation.fixture',node.key]]:[],button,()=>null,new Map(),new Map());return li;}
 test(surface+' expose exact configured path on real focusable step action, keep passive map marker inert',()=>{
  const node={key:'branch:action/0/choose/0/sequence/0',kind:'branch',label:'Regelschritt 1',pathLabel:'Aktion 1 · Auswahl 1 · Schritt 1'},li=render(node);
  assert.equal(li.dataset.brainListStep,node.key);const caption=li.children.find(n=>n.kind==='brain-configured-step-label'),action=li.children.find(n=>n.tag==='button');assert.equal(caption.text,node.pathLabel);assert.equal(action.text,'Regelschritt 1 hervorheben');assert.equal(action.attributes['aria-description'],node.pathLabel);assert.equal(action.attributes['aria-pressed'],'false');assert.equal(typeof action.onclick,'function');assert.equal(action.dataset.brainStepFocus,node.key);
  const generic=render({...node,pathLabel:''});assert.equal(generic.children.find(n=>n.tag==='button').attributes['aria-description'],undefined);
  const unlinked=render(node,false);assert.equal(unlinked.children.filter(n=>n.tag==='button').length,0);assert.equal(unlinked.children.find(n=>n.kind==='brain-configured-step-label').text,node.pathLabel);
  assert.match(s.slice(marker,markerEnd),/if\(!node.open&&!node.original\)\{m.tabIndex=-1;m.setAttribute\('aria-hidden','true'\);m.style.pointerEvents='none';\}/);
 });
 test(surface+' same target on/off configured steps have distinct exact path captions and no new action',()=>{
  const a=s.indexOf('export function brainConfiguredPathLabel(path){'),b=s.indexOf('export function brainSelectedAnatomyMatches(',a);assert(a>=0&&b>a);
  const caption=new Function(s.slice(a,b).replaceAll('export function','function')+';return brainConfiguredStepCaption;')();
  const one={path:'action/0',targets:['light.fixture'],configured_operation:'turn_on'},two={path:'action/1',targets:['light.fixture'],configured_operation:'turn_off'};
  assert.equal(caption(one),'Aktion 1 · Konfiguriert: Einschalten');assert.equal(caption(two),'Aktion 2 · Konfiguriert: Ausschalten');
  for(const step of [{...one,configured_operation:'system.restart'},{...one,targets:[]},{...one,targets:['light.fixture','light.other']},{...one,targets:['camera.foreign']},{...one,configured_operation:null}])assert.equal(caption(step),'Aktion 1');
  assert.equal(caption({...one,path:'malformed'}),'');assert.equal(caption({path:'action/0',targets:['light.fixture']}),'Aktion 1');
  let accessed=0;const accessor={path:'action/0',targets:['light.fixture']};Object.defineProperty(accessor,'configured_operation',{enumerable:true,get(){accessed++;return 'turn_on';}});
  assert.equal(caption(accessor),'Aktion 1');assert.equal(accessed,0);
  const hidden={path:'action/0',targets:['light.fixture']};Object.defineProperty(hidden,'configured_operation',{value:'turn_on'});assert.equal(caption(hidden),'Aktion 1');
  for(const [index,step] of [one,two].entries()){
    const node={key:'branch:'+step.path,kind:'branch',label:'Regelschritt '+(index+1),pathLabel:caption(step)},li=render(node),action=li.children.find(n=>n.tag==='button');
    assert.equal(action.text,node.label+' hervorheben');assert.equal(action.attributes['aria-description'],node.pathLabel);
    assert.equal(li.children.find(n=>n.kind==='brain-configured-step-label').text,node.pathLabel);
  }
  assert.match(s,/pathLabel:brainConfiguredStepCaption\(step\)/);
 });

 test(surface+' explicit configured wait has exact static duration and old/invalid rows remain generic',()=>{
  const a=s.indexOf('export function brainConfiguredPathLabel(path){'),b=s.indexOf('export function brainSelectedAnatomyMatches(',a);assert(a>=0&&b>a);
  const caption=new Function(s.slice(a,b).replaceAll('export function','function')+';return brainConfiguredStepCaption;')();
  const step={path:'action/2',targets:[],configured_operation:'delay'};
  assert.equal(caption(step),'Aktion 3 · Konfiguriert: Warten');
  for(const [ms,value] of [[0,'0 s'],[5,'5 ms'],[1250,'1,25 s'],[10000,'10 s'],[120010,'2 min 0,01 s'],[3661000,'1 h 1 min 1 s'],[86400000,'1 d']])
    assert.equal(caption({...step,configured_delay_ms:ms}),'Aktion 3 · Konfiguriert: Warten · '+value);
  assert.equal(caption({path:'action/2',targets:[]}),'Aktion 3','old empty target does not infer a wait');
  for(const bad of [{...step,targets:['light.fixture']},{...step,configured_delay_ms:'10000'},{...step,configured_delay_ms:-1},
    {...step,configured_delay_ms:1.5},{...step,configured_delay_ms:Infinity},{...step,configured_delay_ms:31536000001},{...step,alias:'synthetic-secret'}])assert.equal(caption(bad),'Aktion 3');
  const hidden={...step};Object.defineProperty(hidden,'configured_delay_ms',{value:10000});assert.equal(caption(hidden),'Aktion 3');
  let accessed=0;const accessor={...step};Object.defineProperty(accessor,'configured_delay_ms',{enumerable:true,get(){accessed++;return 10000;}});assert.equal(caption(accessor),'Aktion 3');assert.equal(accessed,0);
  const inherited=Object.create({configured_delay_ms:10000});Object.assign(inherited,step);assert.equal(caption(inherited),'Aktion 3');
  const li=render({key:'branch:action/2',kind:'branch',label:'Regelschritt 3',pathLabel:caption({...step,configured_delay_ms:10000})});
  assert.equal(li.children.find(n=>n.tag==='button').attributes['aria-description'],'Aktion 3 · Konfiguriert: Warten · 10 s');
  assert.equal(li.children.find(n=>n.kind==='brain-configured-step-label').text,'Aktion 3 · Konfiguriert: Warten · 10 s');
 });
 test(surface+' historical path at explicit current wait never creates a current delay or target edge',()=>{
  const a=s.indexOf('export function brainConfiguredPathLabel(path){'),b=s.indexOf('export function brainSelectedAnatomyMatches(',a);assert(a>=0&&b>a);
  const api=new Function(s.slice(a,b).replaceAll('export function','function')+';return {brainDelayDiscriminator,brainRunMatchesConfiguredWait,brainConfiguredStepTraceTargets};')();
  const rule={entity:'automation.fixture',steps:[{path:'action/0',targets:['light.fixture'],configured_operation:'turn_on'},{path:'action/2',targets:[],configured_operation:'delay',configured_delay_ms:10000}]};
  const run={rule:rule.entity,action_path:'action/2',resolved_targets:['light.fixture']};
  assert(api.brainDelayDiscriminator(rule.steps[1]));assert(api.brainRunMatchesConfiguredWait([rule],run));
  assert.deepEqual(api.brainConfiguredStepTraceTargets(rule.steps[1],run),[],'old trace target never attaches to current explicit delay');
  assert.deepEqual(api.brainConfiguredStepTraceTargets(rule.steps[0],{...run,action_path:'action/0'}),['light.fixture'],'existing service-step resolved target unchanged');
  assert(!api.brainRunMatchesConfiguredWait([rule],{...run,action_path:'action/0'}));
  assert(!api.brainRunMatchesConfiguredWait([{...rule,steps:[{path:'action/2',targets:[]}]}],run),'old targetless descriptor never infers wait');
  assert(api.brainRunMatchesConfiguredWait([rule,rule],run),'ambiguous explicit delay only suppresses old trace paint');
  assert.match(s,/if\(!delayReceipt&&executionEdges\.some/);assert.match(s,/scopedResolved=.*!delayReceipt/);
  assert.match(s,/Regelspur erreicht diesen Pfad · Konfiguration des Laufs nicht bestätigt/);
  assert.match(s,/const confirmed=.*brainConfiguredStepTraceTargets\(step,receipt\.run\)/);
 });

 test(surface+' actual detail graph and configured list never assign a target to an explicit current delay',()=>{
  const a=s.indexOf('export function brainConfiguredPathLabel(path){'),b=s.indexOf('export function brainSelectedAnatomyMatches(',a);
  const helpers=s.slice(a,b).replaceAll('export function','function');
  const g=s.indexOf('  const graph=(batch,detail,'),h=s.indexOf('  // Whole-zone configured map',g);
  const l=s.indexOf("    const stepRows=elem('ul','brain-condition-list');"),m=s.indexOf('    if(stepRows.childElementCount)',l);
  assert([a,b,g,h,l,m].every(i=>i>=0));
  const graph=new Function('rule','receipt',helpers+String.raw`
   const embedded=true,zone={key:'binary_sensor.fixture'},selected=rule,inlineRuleParameters=[],stepPage=0,stepPageSize=8,
    onRuleHelper=null,passiveConfiguredAssociations=false,memberName=id=>id,
    source=row=>({key:row.entity,kind:'input',label:row.entity}),
    outputNode=(_rule,id,verifiedTarget)=>({key:id,kind:'output',label:id,verifiedTarget}),
    brainPercentTriggerBindings=()=>[];
  `+s.slice(g,h)+';return graph([rule],true,[],[]);');
  const list=new Function('rule',helpers+String.raw`
   const elem=(tag,kind,text)=>({tag,kind,text,children:[],append(x){this.children.push(x)}}),
    memberName=id=>id,location=(value)=>value;
  `+s.slice(l,m)+';return stepRows.children.map(row=>row.text);');
  const ruleId='automation.fixture',path='action/2',branch='branch:'+path,wrong='light.invalid_configured_output',old='light.old_trace_output';
  const base={path,targets:[],configured_operation:'delay',configured_delay_ms:10000};
  const receipt={anchor:'binary_sensor.fixture',run:{rule:ruleId,action_path:path,resolved_targets:[old]}};
  let accesses=0; const getter={...base};Object.defineProperty(getter,'targets',{enumerable:true,get(){accesses++;throw Error('must not inspect contradictory target getter');}});
  for(const step of [base,{...base,targets:[wrong]},{...base,targets:null},{...base,targets:undefined},getter]){
   const rule={entity:ruleId,name:'Fixture',sources:[],targets:[],steps:[step]};
   const result=graph(rule,receipt),rows=list(rule);
   assert.deepEqual(result.links,[[ruleId,branch]]);
   assert.deepEqual(result.traceTargets,[]);
   assert(!result.nodes.some(node=>node.key===wrong||node.key===old));
   assert.equal(rows.length,1);assert(!rows[0].includes(wrong));assert(!rows[0].includes(old));
   assert.equal(rows[0],step===base?path+' · Konfiguriert: Warten · 10 s':path+' · Kein Ziel in der Karte ausgewiesen');
  }
  assert.equal(accesses,0);
  // A non-delay, fully admitted direct service keeps both configured and
  // historical exact target rows. This guard never deletes normal branches.
  const service={path,targets:[wrong],configured_operation:'turn_on'};
  const direct={entity:ruleId,name:'Fixture',sources:[],targets:[wrong],steps:[service]};
  assert.deepEqual(graph(direct,receipt).links,[[ruleId,branch],[branch,old],[branch,wrong]]);
  assert.deepEqual(graph(direct,receipt).traceTargets,[[branch,old]]);
  assert.deepEqual(list(direct),[path+' · '+wrong]);
 });
 test(surface+' configured wait rejects contradictory target in independent actual list excerpt',()=>{
  const a=s.indexOf('export function brainConfiguredPathLabel(path){'),b=s.indexOf('export function brainSelectedAnatomyMatches(',a);
  const helpers=s.slice(a,b).replaceAll('export function','function');
  const l=s.indexOf("    const stepRows=elem('ul','brain-condition-list');"),m=s.indexOf('    if(stepRows.childElementCount)',l);
  assert([a,b,l,m].every(i=>i>=0));
  const list=new Function('rule',helpers+"\nconst elem=(tag,kind,text)=>({tag,kind,text,children:[],append(x){this.children.push(x)}}),memberName=id=>id,location=value=>value;\n"+s.slice(l,m)+';return stepRows.children.map(row=>row.text);');
  const step={path:'action/2',targets:['timer.foreign'],configured_operation:'delay',configured_delay_ms:10000};
  assert.deepEqual(list({steps:[step]}),['action/2 · Kein Ziel in der Karte ausgewiesen']);
 });
 test(surface+' actual running timer cannot map a contradictory delay step or activate its branch',()=>{
  const a=s.indexOf('export function brainConfiguredPathLabel(path){'),b=s.indexOf('export function brainSelectedAnatomyMatches(',a);
  const c=s.indexOf('function brainCurrentPathPairs(paths,selected){'),d=s.indexOf('function brainOverviewFocusDelivery(',c);
  assert([a,b,c,d].every(i=>i>=0));
  const api=new Function(s.slice(a,b).replaceAll('export function','function')+s.slice(c,d)+';return {brainCurrentOutputStep,brainCurrentPathPairs};')();
  const path={rule:'automation.fixture',input:'sensor.input',timer:'timer.fixture',output:'light.fixture',outputStep:'action/2',stepNumber:3};
  const delay={path:path.outputStep,targets:[path.output,path.timer],configured_operation:'delay',configured_delay_ms:10000};
  const rule={entity:path.rule,steps:[delay]},branch='branch:'+path.outputStep;
  assert.equal(api.brainCurrentOutputStep(path,rule),null);
  const coarse=[[path.input,path.rule],[path.rule,path.timer],[path.rule,path.output]].map(pair=>JSON.stringify(pair));
  assert.deepEqual([...api.brainCurrentPathPairs([path],rule)],coarse);
  const old={...rule,steps:[{path:path.outputStep,targets:[path.output]}]};
  assert.equal(api.brainCurrentOutputStep(path,old),old.steps[0]);
  assert.deepEqual([...api.brainCurrentPathPairs([path],old)],[...coarse,JSON.stringify([path.rule,branch]),JSON.stringify([branch,path.output])]);
 });
 test(surface+' admitted ordinary two-action receipt retains the exact selected output branch, never guesses it',()=>{
  const cut=(a,b)=>{const first=s.indexOf(a),last=s.indexOf(b,first+a.length);assert(first>=0&&last>first);return s.slice(first,last);};
  const pure=cut('export function brainRuleDetailBinding(','export function brainConfiguredTriggerComparisons(').replaceAll('export function ','function ');
  const actualGraph=cut('  const source=(row,rule)=>','  const completeZoneGraph=');
  const helpers=cut('function brainStrictPathState(','export function brainTimerRemaining(');
  const markers=cut('  const snapshotMarker=state=>[','  const clearOnHidden=');
  const admission=cut('      const knownRules=new Set(rules.map(rule=>rule.entity)),seen=new Set();','      activePathsStartup=startup;');
  const pairCode=cut('function brainCurrentPathPairs(paths,selected){','// One presentation channel');
  const ruleId='automation.fixture',input='binary_sensor.fixture',timer='timer.fixture',output='light.fixture';
  const rule={entity:ruleId,name:'Fixture',sources:[{kind:'state',entity:input}],targets:[timer,output],timer_targets:[timer],
    steps:[{path:'action/0',targets:[timer]},{path:'action/1',targets:[output],configured_operation:'turn_on'}]};
  const graph=new Function('rule',pure+
    'const zone={key:"binary_sensor.anchor"},clean=[],memberName=id=>id,virtual={},receipt=null,selected=rule,stepPage=0,stepPageSize=8,inlineRuleParameters=[],embedded=false,passiveConfiguredAssociations=true,onRuleHelper=null;'+
    actualGraph+';return graph([rule],true,[],[]);');
  const now=Date.parse('2026-12-26T00:00:05.000Z'),reported='2026-12-26T00:00:02.123456+00:00',due='2026-12-26T00:02:00+00:00';
  const states={
    [ruleId]:{entity_id:ruleId,state:'on',last_changed:'2026-12-26T00:00:01.100Z',attributes:{id:'fixture',current:0}},
    [timer]:{entity_id:timer,state:'active',last_updated:'2026-12-26T00:00:02.123Z',context:{id:'run'},attributes:{finishes_at:due}},
    [output]:{entity_id:output,state:'on',last_updated:'2026-12-26T00:00:02.123Z',context:{id:'run'},attributes:{}}
  },coarse={input,rule:ruleId,timer,light:output,finishes_at:due,timer_updated:reported,light_updated:reported,timer_context:'run',light_context:'run'};
  const clock=class extends Date{static now(){return now;}};
  const admit=new Function('latestStates','rows','rules','anchor','Date','performance','exactPassiveTimerIdentity','passiveTimerIdentities',helpers+markers+'let activePaths=[];'+admission+'return activePaths;');
  const currentPairs=new Function('paths','selected',pure+pairCode+';return brainCurrentPathPairs(paths,selected);');
  const runLine=cut('    const running=executionEdges.filter(pair=>currentPairs.has(JSON.stringify(pair)));','    const focused=');
  const run=new Function('executionEdges','currentPairs',runLine+';return running;');
  const logical=graph(rule).links;
  const visible=(row,selected=rule)=>{
    const paths=admit(states,[row],[rule],'binary_sensor.anchor',clock,{now:()=>1000},()=>null,null);
    assert.equal(paths.length,1);return run(graph(selected).links,currentPairs(paths,selected));
  };
  assert.deepEqual(logical,[[input,ruleId],[ruleId,'branch:action/0'],['branch:action/0',timer],[ruleId,'branch:action/1'],['branch:action/1',output]]);
  assert.deepEqual(visible(coarse),[[input,ruleId]],'no step can be inferred from a legacy receipt');
  const exact={...coarse,step_number:2,output_step:'action/1'};
  const outputOnly=[[input,ruleId],[ruleId,'branch:action/1'],['branch:action/1',output]];
  assert.deepEqual(visible(exact),outputOnly,'old receipt retains only the exact output branch');
  const full={...exact,timer_step_number:1,timer_step:'action/0'};
  assert.deepEqual(visible(full),logical,'the same admitted current timer now has its exact running step');
  for(const bad of [{timer_step_number:2},{timer_step:'action/1',timer_step_number:2},{timer_step:'action/0/then/0'},
    {timer_step:'action/9',timer_step_number:10},{timer_step_number:'1'},{timer_step:undefined},{timer_step_number:undefined}])
    assert.deepEqual(visible({...full,...bad}),outputOnly,'invalid or incomplete timer step must not create another running branch');
  for(const bad of [{...rule.steps[0],targets:['timer.foreign']},{...rule.steps[0],targets:[timer,output]},
    {...rule.steps[0],configured_operation:'delay'},{...rule.steps[0],configured_operation:'wait_template'}])
    assert.deepEqual(visible(full,{...rule,steps:[bad,rule.steps[1]]}),outputOnly);
  assert.deepEqual(visible(full,{...rule,steps:[...rule.steps,rule.steps[0]]}),outputOnly,'duplicate timer path is ambiguous');
  assert.deepEqual(visible(full,{...rule,timer_targets:[]}),outputOnly);
  const reverse={...rule,steps:[{...rule.steps[1],path:'action/0'},{...rule.steps[0],path:'action/1'}]};
  assert.deepEqual(visible({...full,step_number:1,output_step:'action/0',timer_step_number:2,timer_step:'action/1'},reverse),graph(reverse).links);
  for(const prefix of ['action/0/then/','action/0/choose/1/sequence/']){
    const guarded={...rule,steps:rule.steps.map((step,i)=>({...step,path:prefix+i}))};
    const observed={...full,output_step:prefix+'1',timer_step:prefix+'0'};
    assert.deepEqual(visible(observed,guarded),graph(guarded).links);
    assert.deepEqual(visible({...observed,timer_step:'action/0'},guarded),[[input,ruleId],[ruleId,'branch:'+prefix+'1'],['branch:'+prefix+'1',output]],'other branch cannot supply the timer');
  }
  assert.deepEqual(visible({...exact,output_step:'action/0',step_number:1}),[[input,ruleId]],'timer step is not the output step');
  assert.deepEqual(visible({...exact,step_number:1}),[[input,ruleId]],'mismatched ordinal never maps a branch');
  assert.deepEqual(visible(exact,{...rule,steps:[rule.steps[0],{path:'action/1',targets:[output],configured_operation:'wait_template'}]}),[[input,ruleId]],'configured wait never receives a synthetic target');
 });
 test(surface+' actual recent receipt list disclaims current configuration at old path now a delay',()=>{
  const a=s.indexOf('export function brainConfiguredPathLabel(path){'),b=s.indexOf('export function brainSelectedAnatomyMatches(',a);
  const c=s.indexOf('    const run=receipt&&receipt.anchor===zone?.key?receipt.run:null,'),d=s.indexOf('    if(!links){',c);
  assert([a,b,c,d].every(i=>i>=0));
  const get=new Function('rule','runValue','fresh',s.slice(a,b).replaceAll('export function','function')+"\nconst rules=[rule],zone={key:'binary_sensor.fixture'},receipt={anchor:zone.key,run:runValue,live:fresh,scopedObserved:fresh},recentReceipts=null,memberName=id=>id,verifiedLane={},verifiedPath={children:[],replaceChildren(...items){this.children=items}},elem=(_tag,_kind,text)=>({textContent:text}),setHidden=()=>{};\n"+s.slice(c,d)+';return verifiedPath.children.map(item=>item.textContent);');
  const run={input:'sensor.input',rule:'automation.fixture',action_path:'action/2',started:'2026-12-26T01:00:00Z',resolved_targets:['light.old_trace']};
  const delay={path:run.action_path,targets:[],configured_operation:'delay',configured_delay_ms:10000};
  const rule={entity:run.rule,name:'Fixture',steps:[delay]};
  for(const fresh of [false,true]){
   const rows=get(rule,run,fresh);assert.equal(rows.length,1);
   assert.match(rows[0],/Regelspur erreicht diesen Pfad · Konfiguration des Laufs nicht bestätigt/);
   assert(!rows[0].includes('light.old_trace'));assert(!rows[0].includes('Warten'));assert(!rows[0].includes('10 s'));
   const ordinary=get({...rule,steps:[{path:run.action_path,targets:['light.old_trace']}]},run,fresh);
   assert.match(ordinary[0],/Regelschritt 1 → Ziel aus Regelspur: light.old_trace/);
  }
 });
 test(surface+' conditional waits describe only configured kind and literal or unresolved timeout',()=>{
  const a=s.indexOf('export function brainConfiguredPathLabel(path){'),b=s.indexOf('export function brainSelectedAnatomyMatches(',a);
  const helpers=s.slice(a,b).replaceAll('export function','function');
  const caption=new Function(helpers+';return brainConfiguredStepCaption;')();
  const base={path:'action/2',targets:[],configured_operation:'wait_template'};
  const trigger={...base,configured_operation:'wait_for_trigger'};
  const one='Aktion 3 · Konfiguriert: Warten bis Bedingung erfüllt',two='Aktion 3 · Konfiguriert: Warten auf Auslöser';
  for(const [step,label] of [[base,one],[trigger,two]]) {
   assert.equal(caption(step),label);
   for(const [fields,text] of [[{configured_timeout_ms:0},'0 s'],[{configured_timeout_ms:1250},'1,25 s'],[{configured_timeout_ms:5},'5 ms'],[{configured_timeout_ms:120010},'2 min 0,01 s']])
    assert.equal(caption({...step,...fields}),label+' · Zeitlimit: '+text);
   assert.equal(caption({...step,configured_timeout_unresolved:true}),label+' · Zeitlimit nicht aufgelöst');
   assert.equal(caption({...step,configured_alias:'synthetic private alias'}),label);
   let reads=0;const alias={...step};Object.defineProperty(alias,'configured_alias',{enumerable:true,get(){reads++;throw Error('opaque alias getter')}});
   assert.equal(caption(alias),label);assert.equal(reads,0);
   for(const invalid of [{configured_timeout_ms:0,configured_timeout_unresolved:true},{configured_timeout_unresolved:false},
    {configured_timeout_ms:-1},{configured_timeout_ms:'1000'},{configured_timeout_ms:0.1},{configured_timeout_ms:Infinity},
    {configured_timeout_ms:365*86400000+1},{configured_delay_ms:1000},{wait_template:'synthetic private body'},
    {targets:['light.private']},{targets:null},{targets:undefined},{targets:Object.assign([],{secret:'hidden'})}])
    assert.equal(caption({...step,...invalid}),'Aktion 3');
   const hidden={...step};Object.defineProperty(hidden,'configured_timeout_ms',{value:1000});
   assert.equal(caption(hidden),'Aktion 3');
   const getter={...step};Object.defineProperty(getter,'configured_timeout_ms',{enumerable:true,get(){reads++;throw Error('timeout getter')}});
   assert.equal(caption(getter),'Aktion 3');assert.equal(reads,0);
   const inherited=Object.create({configured_timeout_ms:1000});Object.assign(inherited,step);
   assert.equal(caption(inherited),'Aktion 3');
   const hiddenOperation={path:step.path,targets:[]};Object.defineProperty(hiddenOperation,'configured_operation',{value:step.configured_operation});
   assert.equal(caption(hiddenOperation),'Aktion 3');
   const operationGetter={path:step.path,targets:[]};Object.defineProperty(operationGetter,'configured_operation',{enumerable:true,get(){reads++;throw Error('operation getter')}});
   assert.equal(caption(operationGetter),'Aktion 3');assert.equal(reads,0);
   const li=render({key:'branch:'+step.path,kind:'branch',label:'Regelschritt 3',pathLabel:caption(step)});
   assert.equal(li.children.find(n=>n.tag==='button').attributes['aria-description'],label);
   assert.equal(li.children.find(n=>n.kind==='brain-configured-step-label').text,label);
  }
  assert.equal(caption({...base,configured_operation:'wait'}),'Aktion 3');
  assert.equal(caption({path:base.path,targets:[]}),'Aktion 3');
 });
 test(surface+' exact conditional timeout policy captions are static, optional and fail closed',()=>{
  const a=s.indexOf('export function brainConfiguredPathLabel(path){'),b=s.indexOf('export function brainSelectedAnatomyMatches(',a);
  const helpers=s.slice(a,b).replaceAll('export function','function');
  const caption=new Function(helpers+';return brainConfiguredStepCaption;')();
  const l=s.indexOf("    const stepRows=elem('ul','brain-condition-list');"),m=s.indexOf('    if(stepRows.childElementCount)',l);
  assert(l>=0&&m>l);
  const list=new Function('rule',helpers+"\nconst elem=(tag,kind,text)=>({tag,kind,text,children:[],append(x){this.children.push(x)}}),memberName=id=>id,location=value=>value;\n"+s.slice(l,m)+';return stepRows.children.map(row=>row.text);');
  for(const [kind,label] of [['wait_template','Warten bis Bedingung erfüllt'],['wait_for_trigger','Warten auf Auslöser']]) {
   const step={path:'action/2',targets:[],configured_operation:kind},text='Konfiguriert: '+label;
   assert.equal(caption(step),'Aktion 3 · '+text);
   let accesses=0;
   for(const [policy,policyLabel] of [['continue','Fortsetzen'],['abort','Abbrechen'],['default_continue','Fortsetzen (Standard)']]){
    for(const [timeout,value] of [[{configured_timeout_ms:0},'Zeitlimit: 0 s'],[{configured_timeout_ms:10000},'Zeitlimit: 10 s'],[{configured_timeout_unresolved:true},'Zeitlimit nicht aufgelöst']]){
     const configured={...step,...timeout,configured_timeout_policy:policy},suffix=text+' · '+value+' · Bei Zeitlimit: '+policyLabel;
     assert.equal(caption(configured),'Aktion 3 · '+suffix);
     assert.deepEqual(list({steps:[configured]}),[step.path+' · '+suffix]);
     const li=render({key:'branch:'+step.path,kind:'branch',label:'Regelschritt 3',pathLabel:caption(configured)});
     assert.equal(li.children.find(n=>n.tag==='button').attributes['aria-description'],'Aktion 3 · '+suffix);
     // No effect on path identity, and existing older descriptor (no optional
     // policy field) remains readable instead of guessing its default.
     assert.equal(caption({...step,...timeout}),'Aktion 3 · '+text+' · '+value);
    }
    assert.equal(caption({...step,configured_timeout_policy:policy}),'Aktion 3','no timeout, no policy claim');
   }
   for(const bad of ['continue_on_timeout','{{ synthetic private policy }}','true',true,1,null,{},[],undefined]){
    assert.equal(caption({...step,configured_timeout_ms:1000,configured_timeout_policy:bad}),'Aktion 3');
   }
   const hidden={...step,configured_timeout_ms:1000};Object.defineProperty(hidden,'configured_timeout_policy',{value:'continue'});
   assert.equal(caption(hidden),'Aktion 3');
   const getter={...step,configured_timeout_ms:1000};Object.defineProperty(getter,'configured_timeout_policy',{enumerable:true,get(){accesses++;throw Error('policy accessor')}});
   assert.equal(caption(getter),'Aktion 3');
   const inherited=Object.create({configured_timeout_policy:'continue'});Object.assign(inherited,step,{configured_timeout_ms:1000});
   assert.equal(caption(inherited),'Aktion 3');
   assert.equal(caption({...step,configured_timeout_ms:0,configured_timeout_unresolved:true,configured_timeout_policy:'continue'}),'Aktion 3');
   assert.equal(caption({...step,targets:['light.private'],configured_timeout_ms:0,configured_timeout_policy:'continue'}),'Aktion 3');
   assert.equal(accesses,0);
  }
  const ordinaryDelay={path:'action/0',targets:[],configured_operation:'delay',configured_delay_ms:1000};
  assert.equal(caption(ordinaryDelay),'Aktion 1 · Konfiguriert: Warten · 1 s');
  assert.equal(caption({...ordinaryDelay,configured_timeout_policy:'continue'}),'Aktion 1');
 });
 test(surface+' actual graph/list, timer and historical consumers suppress conditional wait edges and old targets',()=>{
  const a=s.indexOf('export function brainConfiguredPathLabel(path){'),b=s.indexOf('export function brainSelectedAnatomyMatches(',a);
  const helpers=s.slice(a,b).replaceAll('export function','function');
  const g=s.indexOf('  const graph=(batch,detail,'),h=s.indexOf('  // Whole-zone configured map',g);
  const l=s.indexOf("    const stepRows=elem('ul','brain-condition-list');"),m=s.indexOf('    if(stepRows.childElementCount)',l);
  const c=s.indexOf('function brainCurrentPathPairs(paths,selected){'),d=s.indexOf('function brainOverviewFocusDelivery(',c);
  const r=s.indexOf('    const run=receipt&&receipt.anchor===zone?.key?receipt.run:null,'),t=s.indexOf('    if(!links){',r);
  assert([a,b,g,h,l,m,c,d,r,t].every(i=>i>=0));
  const graph=new Function('rule','receipt',helpers+String.raw`
   const embedded=true,zone={key:'binary_sensor.fixture'},selected=rule,inlineRuleParameters=[],stepPage=0,stepPageSize=8,
    onRuleHelper=null,passiveConfiguredAssociations=false,memberName=id=>id,
    source=row=>({key:row.entity,kind:'input',label:row.entity}),
    outputNode=(_rule,id,verifiedTarget)=>({key:id,kind:'output',label:id,verifiedTarget}),
    brainPercentTriggerBindings=()=>[];
  `+s.slice(g,h)+';return graph([rule],true,[],[]);');
  const list=new Function('rule',helpers+String.raw`
   const elem=(tag,kind,text)=>({tag,kind,text,children:[],append(x){this.children.push(x)}}),
    memberName=id=>id,location=(value)=>value;
  `+s.slice(l,m)+';return stepRows.children.map(row=>row.text);');
  const current=new Function(helpers+s.slice(c,d)+';return {brainCurrentOutputStep,brainCurrentPathPairs};')();
  const recent=new Function('rule','runValue','fresh',helpers+"\nconst rules=[rule],zone={key:'binary_sensor.fixture'},receipt={anchor:zone.key,run:runValue,live:fresh,scopedObserved:fresh},recentReceipts=null,memberName=id=>id,verifiedLane={},verifiedPath={children:[],replaceChildren(...items){this.children=items}},elem=(_tag,_kind,text)=>({textContent:text}),setHidden=()=>{};\n"+s.slice(r,t)+';return verifiedPath.children.map(item=>item.textContent);');
  const ruleId='automation.fixture',path='action/2',branch='branch:'+path,wrong='light.invalid_configured_output',old='light.old_trace_output';
  const run={input:'sensor.input',rule:ruleId,action_path:path,started:'2026-12-26T01:00:00Z',resolved_targets:[old]};
  const observed={rule:ruleId,input:run.input,timer:'timer.fixture',output:wrong,outputStep:path,stepNumber:3};
  const receipt={anchor:'binary_sensor.fixture',run};
  let accesses=0;
  for(const [kind,label] of [['wait_template','Warten bis Bedingung erfüllt'],['wait_for_trigger','Warten auf Auslöser']]) {
   const base={path,targets:[],configured_operation:kind,configured_timeout_ms:10000,configured_timeout_policy:'abort'};
   const malformed={...base};Object.defineProperty(malformed,'targets',{enumerable:true,get(){accesses++;throw Error('contradictory target getter')}});
   const hiddenOperation={path,targets:[wrong,observed.timer]};Object.defineProperty(hiddenOperation,'configured_operation',{value:kind});
   for(const step of [base,{...base,configured_alias:'opaque private alias'},{...base,targets:[wrong,observed.timer]},
    {...base,configured_timeout_unresolved:true},{...base,configured_timeout_policy:'incorrect'},malformed,hiddenOperation]){
    const rule={entity:ruleId,name:'Fixture',sources:[],targets:[],steps:[step]};
    const result=graph(rule,receipt),rows=list(rule);
    assert.deepEqual(result.links,[[ruleId,branch]]);assert.deepEqual(result.traceTargets,[]);
    assert(!result.nodes.some(node=>node.key===wrong||node.key===old));
    assert.deepEqual(rows,[step===base||'configured_alias'in step?path+' · Konfiguriert: '+label+' · Zeitlimit: 10 s · Bei Zeitlimit: Abbrechen':path+' · Kein Ziel in der Karte ausgewiesen']);
    assert.equal(current.brainCurrentOutputStep(observed,rule),null);
    assert.deepEqual([...current.brainCurrentPathPairs([observed],rule)],[[run.input,ruleId],[ruleId,observed.timer],[ruleId,wrong]].map(pair=>JSON.stringify(pair)));
    for(const fresh of [false,true]){
     const lines=recent(rule,run,fresh);
     assert.equal(lines.length,1);assert.match(lines[0],/Regelspur erreicht diesen Pfad · Konfiguration des Laufs nicht bestätigt/);
     assert(!lines[0].includes(old));assert(!lines[0].includes('Warten'));assert(!lines[0].includes('Zeitlimit'));assert(!lines[0].includes('Abbrechen'));assert(!lines[0].includes('opaque'));
    }
   }
  }
  assert.equal(accesses,0);
  const service={path,targets:[wrong],configured_operation:'turn_on'};
  const direct={entity:ruleId,name:'Fixture',sources:[],targets:[wrong],steps:[service]};
  assert.deepEqual(graph(direct,receipt).links,[[ruleId,branch],[branch,old],[branch,wrong]]);
  assert.equal(current.brainCurrentOutputStep(observed,direct),service);
 });
 test(surface+' static own configured step alias augments ordinal and operation without changing graph identity',()=>{
  const a=s.indexOf('export function brainConfiguredPathLabel(path){'),b=s.indexOf('export function brainSelectedAnatomyMatches(',a);
  const helpers=s.slice(a,b).replaceAll('export function','function');
  const caption=new Function(helpers+';return brainConfiguredStepCaption;')();
  const one={path:'action/0',targets:['light.fixture'],configured_operation:'turn_on',configured_alias:'Flurlicht'},
    two={path:'action/1',targets:['light.fixture'],configured_operation:'turn_off',configured_alias:'Flurlicht'},
    wait={path:'action/2/choose/0/sequence/0',targets:[],configured_operation:'delay',configured_delay_ms:10000,configured_alias:'Kurze Pause'},
    generic={path:'action/3',targets:['scene.fixture'],configured_alias:'Abendstimmung'};
  const values=[
   [one,'Aktion 1 · Bezeichnung: Flurlicht · Konfiguriert: Einschalten'],
   [two,'Aktion 2 · Bezeichnung: Flurlicht · Konfiguriert: Ausschalten'],
   [wait,'Aktion 3 · Auswahl 1 · Schritt 1 · Bezeichnung: Kurze Pause · Konfiguriert: Warten · 10 s'],
   [generic,'Aktion 4 · Bezeichnung: Abendstimmung']];
  for(const [index,[step,value]] of values.entries()){
   assert.equal(caption(step),value);
   const node={key:'branch:'+step.path,kind:'branch',label:'Regelschritt '+(index+1),pathLabel:caption(step)},li=render(node);
   assert.equal(li.dataset.brainListStep,node.key);
   const button=li.children.find(n=>n.tag==='button');
   assert.equal(button.dataset.brainStepFocus,node.key);assert.equal(button.text,node.label+' hervorheben');
   assert.equal(button.attributes['aria-description'],value);
   assert.equal(li.children.find(n=>n.kind==='brain-configured-step-label').text,value);
  }
  assert.equal(caption({...one,configured_alias:'😀'.repeat(96)}),'Aktion 1 · Bezeichnung: '+'😀'.repeat(96)+' · Konfiguriert: Einschalten');
  assert.equal(caption({...one,configured_alias:'<synthetic label>'}),'Aktion 1 · Bezeichnung: <synthetic label> · Konfiguriert: Einschalten');
  assert.equal(caption({...one,configured_alias:'  trim  '}),'Aktion 1 · Konfiguriert: Einschalten','wire must carry normalized static text');
  const l=s.indexOf("    const stepRows=elem('ul','brain-condition-list');"),m=s.indexOf('    if(stepRows.childElementCount)',l);
  assert(l>=0&&m>l);
  const list=new Function('rule',helpers+"\nconst elem=(tag,kind,text)=>({tag,kind,text,children:[],append(x){this.children.push(x)}}),memberName=id=>id,location=value=>value;\n"+s.slice(l,m)+';return stepRows.children.map(row=>row.text);');
  assert.deepEqual(list({steps:values.map(([step])=>step)}),[
   'action/0 · Bezeichnung: Flurlicht · light.fixture','action/1 · Bezeichnung: Flurlicht · light.fixture',
   wait.path+' · Bezeichnung: Kurze Pause · Konfiguriert: Warten · 10 s','action/3 · Bezeichnung: Abendstimmung · scene.fixture']);
  const many=Array.from({length:65},(_,i)=>({...one,path:'action/'+i,configured_alias:i===64?'hidden-over-cap':'Stufe '+i}));
  assert.equal(list({steps:many}).length,64);assert(!list({steps:many}).some(row=>row.includes('hidden-over-cap')));
 });
 test(surface+' invalid aliases are ignored without defeating legacy operation/delay or invoking accessors',()=>{
  const a=s.indexOf('export function brainConfiguredPathLabel(path){'),b=s.indexOf('export function brainSelectedAnatomyMatches(',a);
  const caption=new Function(s.slice(a,b).replaceAll('export function','function')+';return brainConfiguredStepCaption;')();
  const direct={path:'action/0',targets:['light.fixture'],configured_operation:'turn_on'},wait={path:'action/1',targets:[],configured_operation:'delay',configured_delay_ms:10000};
  const baseline=[caption(direct),caption(wait)];
  let accesses=0;
  const rejected=['',' ', 'x'.repeat(97),'😀'.repeat(97),'\u0000','x\x7f','x\x85','x\n','x\u202e','x\u2066',
   'x\u200b','x\u2028','x\ud800','{{ secret }}','{% if hidden %}','{# private #}','bad }}',true,1,{},['private']];
  for(const [i,step] of [direct,wait].entries()){
   for(const value of rejected)assert.equal(caption({...step,configured_alias:value}),baseline[i]);
   const getter={...step};Object.defineProperty(getter,'configured_alias',{enumerable:true,get(){accesses++;throw Error('must not evaluate alias');}});
   assert.equal(caption(getter),baseline[i]);
   const hidden={...step};Object.defineProperty(hidden,'configured_alias',{value:'private-hidden-alias'});
   assert.equal(caption(hidden),baseline[i]);
  }
  const inherited=Object.create({configured_alias:'private-inherited'});Object.assign(inherited,direct);
  assert.equal(caption(inherited),baseline[0]);
  const invalidOperation={...direct,configured_alias:'private-unknown-op',configured_operation:'system.restart'};
  assert.equal(caption(invalidOperation),'Aktion 1');
  for(const bad of [{path:'action/0',targets:[],configured_alias:'no-admitted-target'},
    {...wait,targets:['light.foreign'],configured_alias:'contradictory-delay'},
    {...direct,targets:['light.bad','light.bad'],configured_alias:'duplicate-target'},
    {...direct,targets:['camera.private'],configured_alias:'unsupported-target'},
    {...direct,configured_alias:'private-hidden-fields',foreign:'no'}])
   assert(!caption(bad).includes('Bezeichnung:'));
  assert.equal(accesses,0);
 });
 test(surface+' actual graph and trace evidence remain identical with authored aliases except display caption',()=>{
  const a=s.indexOf('export function brainConfiguredPathLabel(path){'),b=s.indexOf('export function brainSelectedAnatomyMatches(',a);
  const helpers=s.slice(a,b).replaceAll('export function','function');
  const g=s.indexOf('  const graph=(batch,detail,'),h=s.indexOf('  // Whole-zone configured map',g);
  assert([a,b,g,h].every(i=>i>=0));
  const graph=new Function('rule','receipt',helpers+String.raw`
   const embedded=true,zone={key:'binary_sensor.fixture'},selected=rule,inlineRuleParameters=[],stepPage=0,stepPageSize=8,
    onRuleHelper=null,passiveConfiguredAssociations=false,memberName=id=>id,
    source=row=>({key:row.entity,kind:'input',label:row.entity}),
    outputNode=(_rule,id,verifiedTarget)=>({key:id,kind:'output',label:id,verifiedTarget}),
    brainPercentTriggerBindings=()=>[];
  `+s.slice(g,h)+';return graph([rule],true,[],[]);');
  const rule={entity:'automation.fixture',name:'Fixture',sources:[{kind:'state',entity:'sensor.fixture'}],
    targets:['light.fixture'],steps:[{path:'action/0',targets:['light.fixture'],configured_operation:'turn_on'},
     {path:'action/1',targets:[],configured_operation:'delay',configured_delay_ms:10000}]};
  const named={...rule,steps:rule.steps.map(step=>({...step,configured_alias:'Gemeinsamer Name'}))};
  const receipt={anchor:'binary_sensor.fixture',run:{rule:rule.entity,input:'sensor.fixture',action_path:'action/0',resolved_targets:['light.fixture']}};
  const before=graph(rule,receipt),after=graph(named,receipt);
  assert.equal(after.nodes.filter(node=>node.kind==='branch'&&node.pathLabel.includes('Bezeichnung: Gemeinsamer Name')).length,2);
  const removeCaption=({nodes,...rest})=>({...rest,nodes:nodes.map(({pathLabel,...node})=>node)});
  assert.deepEqual(removeCaption(after),removeCaption(before));
  assert.deepEqual(after.traceTargets,[['branch:action/0','light.fixture']]);
 });

}

test('App borrowed topology uses existing exact cross-realm data copy for configured aliases, never getters',()=>{
 const workspace=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/web/workspace.js'),'utf8'),
  start=workspace.indexOf('  const copyBorrowedTopologyResult=value=>{'),
  end=workspace.indexOf('  // At-read visual provenance',start);
 assert(start>=0&&end>start);
 const vm=require('node:vm'),parent=vm.runInNewContext('({Object,Array,build:()=>({rules:[{entity:"automation.fixture",steps:[{path:"action/0",targets:[],configured_operation:"delay",configured_delay_ms:2000,configured_alias:"Kurze Pause"}]}]})})');
 const copy=new Function('basis',workspace.slice(start,end)+';return copyBorrowedTopologyResult;')({parent});
 const result=copy(parent.build());
 assert.equal(result.rules[0].steps[0].configured_alias,'Kurze Pause');
 assert.equal(Object.getPrototypeOf(result.rules[0].steps[0]),Object.prototype);
 let accesses=0;const bad=parent.build();Object.defineProperty(bad.rules[0].steps[0],'configured_alias',{enumerable:true,get(){accesses++;throw Error('must not evaluate alias');}});
 assert.throws(()=>copy(bad),/Regelstruktur nicht bestätigt/);assert.equal(accesses,0);
});

test('App borrowed topology preserves exact conditional wait data with no extra body or getter invocation',()=>{
 const workspace=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/web/workspace.js'),'utf8'),
  start=workspace.indexOf('  const copyBorrowedTopologyResult=value=>{'),end=workspace.indexOf('  // At-read visual provenance',start);
 assert(start>=0&&end>start);
 const vm=require('node:vm'),parent=vm.runInNewContext('({Object,Array,build:()=>({rules:[{entity:"automation.fixture",steps:[{path:"action/0",targets:[],configured_operation:"wait_template",configured_timeout_ms:1000},{path:"action/1",targets:[],configured_operation:"wait_for_trigger",configured_timeout_unresolved:true}]}]})})');
 const copy=new Function('basis',workspace.slice(start,end)+';return copyBorrowedTopologyResult;')({parent});
 const result=copy(parent.build());assert.deepEqual(result.rules[0].steps,[
  {path:'action/0',targets:[],configured_operation:'wait_template',configured_timeout_ms:1000},
  {path:'action/1',targets:[],configured_operation:'wait_for_trigger',configured_timeout_unresolved:true}]);
 let reads=0;const bad=parent.build();Object.defineProperty(bad.rules[0].steps[0],'configured_timeout_ms',{enumerable:true,get(){reads++;throw Error('must not evaluate timeout');}});
 assert.throws(()=>copy(bad),/Regelstruktur nicht bestätigt/);assert.equal(reads,0);
 const configured=parent.build();configured.rules[0].steps[0].configured_timeout_policy='default_continue';
 configured.rules[0].steps[1].configured_timeout_policy='abort';
 assert.deepEqual(copy(configured).rules[0].steps,[
  {path:'action/0',targets:[],configured_operation:'wait_template',configured_timeout_ms:1000,configured_timeout_policy:'default_continue'},
  {path:'action/1',targets:[],configured_operation:'wait_for_trigger',configured_timeout_unresolved:true,configured_timeout_policy:'abort'}]);
 const badPolicy=parent.build();Object.defineProperty(badPolicy.rules[0].steps[0],'configured_timeout_policy',{enumerable:true,get(){reads++;throw Error('must not evaluate policy');}});
 assert.throws(()=>copy(badPolicy),/Regelstruktur nicht bestätigt/);assert.equal(reads,0);
});
