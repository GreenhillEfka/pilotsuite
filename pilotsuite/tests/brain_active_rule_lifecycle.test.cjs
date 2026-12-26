'use strict';
// Executable exact source contracts for the selected ongoing path, not a
// browser or a generic automation-running/physical-effect claim.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const excerpt=(s,a,b)=>{const first=s.indexOf(a),last=s.indexOf(b,first);assert(first>=0&&last>first);return s.slice(first,last);};
const anchor='binary_sensor.anchor',rule='automation.fixture',timer='timer.fixture',output='light.fixture';
const now=Date.parse('2026-12-26T00:00:05.000Z'),reported='2026-12-26T00:00:02.123456+00:00',due='2026-12-26T00:02:00+00:00';
const current={
 [rule]:{entity_id:rule,state:'on',last_changed:'2026-12-26T00:00:01.100Z',last_updated:'2026-12-26T00:00:02.123Z',context:{id:'rule-start'},attributes:{id:'fixture',current:1}},
 [timer]:{entity_id:timer,state:'active',last_updated:'2026-12-26T00:00:02.123Z',context:{id:'run'},attributes:{finishes_at:due}},
 [output]:{entity_id:output,state:'on',last_updated:'2026-12-26T00:00:02.123Z',context:{id:'run'},attributes:{}}
};
const receipt={input:anchor,rule,timer,light:output,finishes_at:due,timer_updated:reported,light_updated:reported,timer_context:'run',light_context:'run',waiting:true};
class Clock extends Date{static now(){return now;}}
const clock=Clock;
for(const [surface,file] of [['Native','custom_components/pilotsuite_single_action/native_brain.js'],['App','pilotsuite/pilotsuite/web/app-panel/brain-v7.js']]){
 const s=fs.readFileSync(path.join(root,file),'utf8');
 const helpers=excerpt(s,'function brainStrictPathState(','export function brainTimerRemaining('),markers=excerpt(s,'  const snapshotMarker=state=>[','  const clearOnHidden='),timerActive=excerpt(s,'  function timerActive(key){','  const timerTime='),
  admission=excerpt(s,'      const knownRules=new Set(rules.map(rule=>rule.entity)),seen=new Set();','      activePathsStartup=startup;'),
  pruneBody=excerpt(s,'    activePaths=activePaths.filter(path=>{','    if(activePathStatus==='),
  pairs=excerpt(s,'function brainCurrentPathPairs(paths,selected){','// One presentation channel');
 const admit=(states=current,row=receipt)=>new Function('latestStates','rows','rules','anchor','Date','performance','exactPassiveTimerIdentity','passiveTimerIdentities',helpers+markers+'let activePaths=[];'+admission+'return activePaths;')(states,[row],[{entity:rule}],anchor,clock,{now:()=>1000},()=>null,null);
 const prune=(states,accepted)=>new Function('latestStates','activePaths','activePathsLease','now','selected',helpers+markers+timerActive+pruneBody+pairs+'return {activePaths,pairs:[...brainCurrentPathPairs(activePaths,selected)].map(JSON.parse)};')(states,accepted,now+15000,now,null);
 test(surface+' whole ongoing path withdraws irreversibly on uncertain or changed rule interval, even if timer/output stay active',()=>{
  const accepted=admit();assert.equal(accepted.length,1);
  assert.equal(prune(current,accepted).pairs.length,3);
  const original=current[rule];
  for(const sample of [undefined,{...original,state:'off'},{...original,state:'unknown'},{...original,state:'unavailable'},
    {...original,entity_id:'automation.other'},{...original,last_changed:null},{...original,last_changed:'2026-12-26T00:00:03.200Z'},
    {...original,attributes:{...original.attributes,id:'replacement'}},{...original,attributes:{...original.attributes,restored:null}},
    {...original,attributes:{...original.attributes,assumed_state:'false'}}]){
    const cleared=prune({...current,[rule]:sample},accepted);assert.deepEqual(cleared.activePaths,[],JSON.stringify(sample));assert.deepEqual(cleared.pairs,[]);
    assert.deepEqual(prune(current,cleared.activePaths).pairs,[],'stream alone must not revive discarded proof');
  }
 });
 test(surface+' fresh rule must predate actual timer report; a late receipt from previous enabled interval is not accepted',()=>{
  assert.equal(admit().length,1);
  const original=current[rule];
  for(const sample of [undefined,{...original,state:'off'},{...original,state:'unavailable'},{...original,last_changed:undefined},
    {...original,last_changed:'2026-12-26T00:00:02.123Z'},{...original,last_changed:'2026-12-26T00:00:03.000Z'}])
    assert.deepEqual(admit({...current,[rule]:sample}),[],JSON.stringify(sample));
  assert.deepEqual(admit(current,{...receipt,timer_updated:undefined}),[]);
  // Existing local ticket-private minimal rule state can omit native id;
  // the admitted actor/scope/registry checks are separate from this renderer.
  assert.equal(admit({...current,[rule]:{...original,attributes:{}}}).length,1);
 });
 test(surface+' stock running-count completion/attribute churn does not end a still-proven timer/output path',()=>{
  const accepted=admit();assert.equal(accepted.length,1);
  const completed={...current[rule],attributes:{...current[rule].attributes,current:0},last_updated:'2026-12-26T00:00:04.500Z',context:{id:'rule-report'}};
  const continuing=prune({...current,[rule]:completed},accepted);
  assert.deepEqual(continuing.pairs,[[anchor,rule],[rule,timer],[rule,output]]);
  assert.equal(continuing.activePaths[0].waiting,false,'zero native runs only retires the waiting hint');
  const mapper=excerpt(s,'  function syncLiveTimerMap(){','      if(!canMap||baseKeys.has(path.timer)');
  assert.doesNotMatch(mapper,/sameMarker\(path\.ruleMarker,ruleState\)/,'the timer node must share the same stable enabled-interval witness, not volatile last_updated');
  assert.deepEqual(prune({...current,[output]:{...current[output],context:{id:'manual'}}},accepted).pairs,[]);
 });
}
