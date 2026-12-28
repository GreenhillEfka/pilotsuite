'use strict';
// Exact source-level executable test of the Full Brain's local completed-run
// shortcut, both packaged renderers. No browser, HA, transport or product action.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'../..');
const excerpt=(src,a,b)=>{const start=src.indexOf(a),end=src.indexOf(b,start);assert(start>=0&&end>start,'missing completed-run shortcut source '+a.trim());return src.slice(start,end);};
const anchor='binary_sensor.fixture',other='binary_sensor.foreign',ruleId='automation.fixture',input='sensor.fixture';
const wall=Date.parse('2026-12-26T01:00:00Z'),started=new Date(wall-1000).toISOString();
const steps=Array.from({length:12},(_,i)=>({path:'action/'+i,targets:[]}));
const rule={entity:ruleId,name:'Fixture Rule',sources:[{kind:'state',entity:input}],steps};
const run={status:'confirmed_run',input,rule:ruleId,action_path:'action/10',started,action_dispatch:'unconfirmed',effect:'unconfirmed',resolved_targets:[]};
const fresh={anchor,live:true,run,scopedObserved:true,until:4000};
const recent={anchor,runs:[run]};
for(const [surface,file] of [
 ['Native','custom_components/pilotsuite_single_action/native_brain.js'],
 ['App','pilotsuite/pilotsuite/web/app-panel/brain-v7.js']
]){
 test(surface+' exact current completed-run receipt and unique configured step target',()=>{
  const src=fs.readFileSync(path.join(repo,file),'utf8'),helperBody=excerpt(src,'function brainDelayDiscriminator(','function brainConfiguredStepTargets(')+excerpt(src,'function brainCompletedRunCueTarget(','export function mountNativeBrain');
  const target=new Function(helperBody+'return brainCompletedRunCueTarget;')();
  const actual=target(anchor,fresh,recent,[rule],wall,100);
  assert.equal(actual.rule,rule);assert.equal(actual.step,steps[10]);assert.equal(actual.index,10);assert.equal(actual.fresh,true);
  assert.equal(target(anchor,fresh,recent,[rule],wall,4000).fresh,false);
  assert.equal(target(anchor,{anchor,live:false,run},recent,[rule],wall,5000).fresh,false);
  // A pre-existing native at-read receipt can also be presented, but only
  // as a documented historical step, not as the bounded observed/live cue.
  assert.equal(target(anchor,{anchor,live:true,run},null,[rule],wall,100).fresh,false);
  for(const [caption,entry,history,inventory,currentAnchor=anchor,now=wall] of [
   ['no receipt',null,recent,[rule]],['foreign receipt',{...fresh,anchor:other},recent,[rule]],
   ['foreign requested anchor',fresh,recent,[rule],other],['foreign history',fresh,{...recent,anchor:other},[rule]],
   ['duplicate run',fresh,{anchor,runs:[run,{...run}]},[rule]],['missing recent matching run',fresh,{anchor,runs:[]},[rule]],
   ['duplicate rules',fresh,recent,[rule,{...rule}]],['no rule',fresh,recent,[]],
   ['duplicate precise step',fresh,recent,[{...rule,steps:[...steps,{...steps[10]}]}]],
   ['missing precise step',fresh,recent,[{...rule,steps:steps.slice(0,8)}]],
   ['wrong input',fresh,recent,[{...rule,sources:[{kind:'state',entity:'sensor.other'}]}]],
   ['missing rule name',fresh,recent,[{...rule,name:''}]],
   ['unsupported run status',{...fresh,run:{...run,status:'running'}},null,[rule]],
   ['unsupported action effect',{...fresh,run:{...run,effect:'confirmed'}},null,[rule]],
   ['unsupported dispatch',{...fresh,run:{...run,action_dispatch:'confirmed'}},null,[rule]],
   ['invalid started',{...fresh,run:{...run,started:null}},null,[rule]],
   ['future started',fresh,recent,[rule],anchor,wall-2000],
   ['expired historical evidence',fresh,recent,[rule],anchor,wall+900000],
   ['invalid live flag',{...fresh,live:'true'},recent,[rule]]
  ])assert.equal(target(currentAnchor,entry,history,inventory,now,100),null,caption);
 });
 test(surface+' accessible cue is local, scoped, expires to history and rejects stale clicks',()=>{
  const src=fs.readFileSync(path.join(repo,file),'utf8'),helperBody=excerpt(src,'function brainDelayDiscriminator(','function brainConfiguredStepTargets(')+excerpt(src,'function brainCompletedRunCueTarget(','export function mountNativeBrain');
  const cueBody=excerpt(src,'  const completedRunCue=elem(','  let activeListSignature=');
  const build=new Function('options','initial','history','rule','anchor','wall',helperBody+`
   const calls=[],scope={activeElement:null};let receipt=initial,recentReceipts=history,rules=[rule],zone={key:anchor},selected=null,selectedDevice=null,selectedSensor=null;
   let current=true,monotonic=100,wallTime=wall;
   const embedded=options.embedded===true,doc={hidden:false,visibilityState:'visible'},performance={now:()=>monotonic},Date={parse:v=>globalThis.Date.parse(v),now:()=>wallTime};
   const view={isConnected:true,hidden:false,dataset:{brainLevel:'zone'},contains:node=>node===completedRunCue};
   const selectionScopeCurrent=options.scopeMissing===true?undefined:()=>{if(options.scopeThrows)throw Error('retired');return current;};
   const setHidden=(node,value)=>{node.hidden=value;},elem=()=>{const attributes=new Map();return {dataset:{},hidden:false,isConnected:true,textContent:'',onclick:null,setAttribute(k,v){attributes.set(k,v);},getAttribute(k){return attributes.get(k)??null;},getClientRects(){return options.invisible?[]:[{}]}};};
   const showRule=(...args)=>calls.push(['open',...args]),focusMapOrList=(...args)=>calls.push(['focus',...args]);
   `+cueBody+`
   return {calls,cue:completedRunCue,render:renderCompletedRunCue,clear:clearCompletedRunCue,clock:v=>monotonic=v,wall:v=>wallTime=v,retire:()=>current=false,
     replace:r=>receipt=r,history:r=>recentReceipts=r,rules:r=>rules=r,zone:r=>zone=r,
     hidden:()=>{doc.hidden=true;},visibility:()=>{doc.visibilityState='hidden';},detach:()=>{view.isConnected=false;},hideView:()=>{view.hidden=true;},
     level:k=>{view.dataset.brainLevel=k;selected=k==='rule'?rule:null;selectedDevice=k==='device'?{}:null;selectedSensor=k==='sensor'?{}:null;},focus:()=>scope.activeElement=completedRunCue};
  `);
  const make=(options={})=>build(options,fresh,recent,rule,anchor,wall);
  // A deliberately selected older receipt can coexist with a newer admitted
  // run. Its accessible label must not call this receipt the latest.
  const newer={...run,started:new Date(wall-100).toISOString(),action_path:'action/3'};
  const older=build({}, {anchor,live:false,run}, {anchor,runs:[newer,run]},rule,anchor,wall);
  older.render();assert.equal(older.cue.dataset.proof,'historical');
  assert.equal(older.cue.textContent,'Belegter Schritt: Fixture Rule · Schritt 11 öffnen','older historical receipt must not be labelled latest');
  older.cue.onclick();assert.deepEqual(older.calls,[['open',rule,null,null,'action/10']]);
  const atRead=build({}, {anchor,live:true,run},null,rule,anchor,wall);atRead.render();
  assert.equal(atRead.cue.textContent,'Belegter Schritt: Fixture Rule · Schritt 11 öffnen','missing recent roster cannot prove latest');
  const f=make();f.render();assert.equal(f.cue.hidden,false);assert.equal(f.cue.dataset.proof,'observed');assert.match(f.cue.textContent,/Neu beobachteter Schritt: Fixture Rule · Schritt 11 öffnen/);
  const visible=f.cue.onclick;f.render();assert.equal(f.cue.onclick,visible,'ordinary state tick reuses current control');
  f.cue.onclick();assert.deepEqual(f.calls,[['open',rule,null,null,'action/10']]);
  f.clock(4000);f.render();assert.equal(f.cue.hidden,false);assert.equal(f.cue.dataset.proof,'historical');assert.match(f.cue.textContent,/^Belegter Schritt: Fixture Rule · Schritt 11 öffnen$/);
  const changed=f.cue.onclick;visible();assert.equal(f.calls.length,1,'stale callback cannot reopen after four-second label transition');
  changed();assert.deepEqual(f.calls.at(-1),['open',rule,null,null,'action/10']);
  f.retire();changed();assert.equal(f.calls.length,2,'scope retirement rejects click before next rendering');assert.equal(f.cue.hidden,true);assert.equal(f.cue.onclick,null);
  for(const options of [{embedded:true},{scopeMissing:true},{scopeThrows:true}]){const x=make(options);x.render();assert.equal(x.cue.hidden,true);}
  for(const action of [x=>x.hidden(),x=>x.visibility(),x=>x.detach(),x=>x.hideView(),x=>x.level('rule'),x=>x.level('device'),x=>x.level('sensor'),x=>x.level('overview'),x=>x.replace(null),x=>x.zone({key:other}),x=>x.rules([rule,{...rule}]),x=>x.history({anchor,runs:[run,run]}),x=>x.wall(wall+900000)]){const x=make();x.render();const old=x.cue.onclick;action(x);old();assert.deepEqual(x.calls,[]);x.render();assert.equal(x.cue.hidden,true);assert.equal(x.cue.onclick,null);}
  const invisible=make({invisible:true});invisible.render();invisible.cue.onclick();assert.deepEqual(invisible.calls,[]);
  const replaced=make();replaced.render();const old=replaced.cue.onclick;replaced.replace({...fresh});old();assert.deepEqual(replaced.calls,[],'receipt identity changed before repaint');
  const focused=make();focused.render();focused.focus();focused.replace(null);focused.render();assert.deepEqual(focused.calls,[['focus',true]],'retire focused cue to current map/list only');
  const reset=make();reset.render();const ghost=reset.cue.onclick;reset.clear(false);ghost();assert.deepEqual(reset.calls,[]);assert.equal(reset.cue.hidden,true);
  // Historical run formerly resolved a device at this action path; the
  // present step is now configured as a targetless wait. Only the trace path
  // is evidenced, not this current operation/duration or the old output.
  const oldRun={...run,resolved_targets:['light.fixture']};
  const previous={anchor,live:false,run:oldRun},history={anchor,runs:[oldRun]};
  const waitStep={path:run.action_path,targets:[],configured_operation:'delay',configured_delay_ms:5000};
  const waitRule={...rule,steps:steps.map(step=>step.path===run.action_path?waitStep:step)};
  const wait=build({},previous,history,waitRule,anchor,wall);wait.render();
  assert.equal(wait.cue.dataset.proof,'historical');
  assert.equal(wait.cue.textContent,'Belegter Regelpfad: Fixture Rule · Pfad zu Schritt 11 öffnen','old trace cannot establish the current configured wait');
  assert.match(wait.cue.getAttribute('aria-description'),/Konfiguration des Laufs.*Gerätewirkung.*nicht bestätigt/);
  wait.cue.onclick();assert.deepEqual(wait.calls,[['open',waitRule,null,null,'action/10']]);
  const observed=build({}, {...fresh,run:oldRun},history,waitRule,anchor,wall);observed.render();
  assert.equal(observed.cue.dataset.proof,'observed');assert.equal(observed.cue.textContent,'Neu beobachteter Regelpfad: Fixture Rule · Pfad zu Schritt 11 öffnen');
  const livePath=observed.cue.onclick;observed.clock(4000);observed.render();
  assert.equal(observed.cue.textContent,'Belegter Regelpfad: Fixture Rule · Pfad zu Schritt 11 öffnen');livePath();assert.deepEqual(observed.calls,[]);
  observed.cue.onclick();assert.deepEqual(observed.calls,[['open',waitRule,null,null,'action/10']]);
  const malformed={...waitStep,targets:['light.fixture'],configured_delay_ms:'not valid'};
  const malformedRule={...waitRule,steps:waitRule.steps.map(step=>step===waitStep?malformed:step)};
  const badWait=build({},previous,history,malformedRule,anchor,wall);badWait.render();assert.equal(badWait.cue.textContent,wait.cue.textContent,'an explicit but malformed delay does not revive an old actuator claim');
  // Wait+policy can also describe a conditional wait at the old exact
  // service ordinal. Neither its timeout/policy nor old output is a proof.
  for(const kind of ['wait_template','wait_for_trigger']){
    const conditionalStep={path:run.action_path,targets:[],configured_operation:kind,configured_timeout_ms:5000,
      configured_timeout_policy:kind==='wait_template'?'abort':'default_continue'};
    const conditionalRule={...waitRule,steps:waitRule.steps.map(step=>step===waitStep?conditionalStep:step)};
    const prior=build({},previous,history,conditionalRule,anchor,wall);prior.render();
    assert.equal(prior.cue.textContent,wait.cue.textContent);assert.equal(prior.cue.dataset.proof,'historical');
    assert.match(prior.cue.getAttribute('aria-description'),/Konfiguration des Laufs.*Gerätewirkung.*nicht bestätigt/);
    assert.doesNotMatch(prior.cue.textContent+' '+prior.cue.getAttribute('aria-description'),/Zeitlimit|Warten|Fortsetzen|Abbrechen|5000/);
    prior.cue.onclick();assert.deepEqual(prior.calls,[['open',conditionalRule,null,null,'action/10']]);
    const live=build({}, {...fresh,run:oldRun},history,conditionalRule,anchor,wall);live.render();
    assert.equal(live.cue.textContent,'Neu beobachteter Regelpfad: Fixture Rule · Pfad zu Schritt 11 öffnen');
    assert.equal(live.cue.dataset.proof,'observed');const liveHandler=live.cue.onclick;
    live.clock(4000);live.render();assert.equal(live.cue.textContent,wait.cue.textContent);liveHandler();assert.deepEqual(live.calls,[]);
    live.cue.onclick();assert.deepEqual(live.calls,[['open',conditionalRule,null,null,'action/10']]);
    const contradictory={...conditionalStep,targets:['light.fixture'],configured_timeout_ms:'not valid'};
    const malformedConditional={...conditionalRule,steps:conditionalRule.steps.map(step=>step===conditionalStep?contradictory:step)};
    const bad=build({},previous,history,malformedConditional,anchor,wall);bad.render();assert.equal(bad.cue.textContent,wait.cue.textContent);
  }
  // A stale normal-service click must never be treated as the newly labelled
  // path if the same step object was mutated in-place before a State repaint.
  for(const kind of ['delay','wait_template','wait_for_trigger']){
    const mutableStep={path:run.action_path,targets:['light.fixture'],configured_operation:'turn_off'};
    const mutableRule={...rule,steps:steps.map(step=>step.path===run.action_path?mutableStep:step)};
    const mutable=build({},previous,history,mutableRule,anchor,wall);mutable.render();assert.equal(mutable.cue.textContent,'Belegter Schritt: Fixture Rule · Schritt 11 öffnen');
    const staleService=mutable.cue.onclick;mutableStep.configured_operation=kind;mutableStep.targets=[];
    if(kind==='delay')mutableStep.configured_delay_ms=5000;else{mutableStep.configured_timeout_ms=5000;mutableStep.configured_timeout_policy='abort';}
    staleService();assert.deepEqual(mutable.calls,[]);assert.equal(mutable.cue.textContent,wait.cue.textContent);
    mutable.cue.onclick();assert.deepEqual(mutable.calls,[['open',mutableRule,null,null,'action/10']]);
    const staleWait=mutable.cue.onclick;mutableStep.configured_operation='turn_off';mutableStep.targets=['light.fixture'];delete mutableStep.configured_delay_ms;delete mutableStep.configured_timeout_ms;delete mutableStep.configured_timeout_policy;
    staleWait();assert.equal(mutable.calls.length,1);assert.equal(mutable.cue.textContent,'Belegter Schritt: Fixture Rule · Schritt 11 öffnen');
    mutable.cue.onclick();assert.equal(mutable.calls.length,2);
  }
  // A targetless but untyped step is not inferred to be a delay.
  const untyped=build({},previous,history,rule,anchor,wall);untyped.render();assert.equal(untyped.cue.textContent,'Belegter Schritt: Fixture Rule · Schritt 11 öffnen');
  assert.match(untyped.cue.getAttribute('aria-description'),/Kein Nachweis einer Gerätewirkung/);
 });
 test(surface+' Full-only cue wired to receipt lifecycle, existing exact rule step navigation, and touch target',()=>{
  const src=fs.readFileSync(path.join(repo,file),'utf8'),highlight=excerpt(src,'  const highlight=()=>{','  function failMap(');
  assert.match(highlight,/receipt\?\.scopedObserved===true&&receipt\.live/);
  assert(highlight.indexOf('renderCompletedRunCue()')>highlight.indexOf('performance.now()>=receipt.until'));
  const reset=excerpt(src,'  function reset(){','  function showOverview(');assert.match(reset,/clearCompletedRunCue\(false\)/);
  assert.match(src,/dispose\(\)\{if\(typeof clearReportedRunning==='function'\)clearReportedRunning\(\);retireSymbolicAssignment\(\);clearCompletedRunCue\(false\);withdrawDenseCoverage\(false\);/);
  const append=excerpt(src,'  view.append(...(embedded?','  view.append(assistantSlot');assert.match(append,/embedded\?\[activeCue,stage,camera/);assert.match(append,/\[instructions,mapActions,activeCue,completedRunCue,densityNote,stage,camera\]/);
  assert.match(src,/\.brain-completed-run-cue:not\(\[hidden\]\)\{[^}]*min-height:44px/);
  const show=excerpt(src,'  function showRule(rule,','  function revealRuleList');assert.match(show,/returnStep\?\(rule.steps\?\?\[\]\).findIndex\(step=>step.path===returnStep\)/);assert.match(show,/stepPage=Math.floor\(Math.max\(0,index\)\/stepPageSize\);drawLevel\(true\)/);
  const cue=excerpt(src,'  const completedRunCue=elem(','  let activeListSignature=');assert.doesNotMatch(cue,/\b(?:fetch|callWS|call_service|sendMessage|onDrill|onSelect)\s*\(/);
 });
}
