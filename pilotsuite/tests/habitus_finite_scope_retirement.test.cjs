'use strict';
// Extract the actual native and mirrored renderer. All DOM and transport are
// synthetic; the exact scope-denial behavior is separately tested in Python.
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..','..'),anchor='binary_sensor.fixture_zone',light='light.original',fresh='light.newly_assigned',rev='a'.repeat(64),next='b'.repeat(64);
class Node{
 constructor(tag){this.tagName=tag;this.children=[];this.isConnected=true;this.disabled=false;this.hidden=false;this.checked=false;this.textContent='';}
 append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;}setAttribute(){}
}
function text(node){return typeof node==='string'?node:[node.textContent,...node.children.map(text)].join(' ');}
const tick=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));};
function observed(status='enrolled'){
 return {status,revision:rev,lights:[light],duration_seconds:900,...(status==='observing'?{ends_at:'2026-01-04T00:15:00Z'}:{}),
  summary:{windows:3,episodes:3,per_light:[{entity:light,attested_manual_arrivals:3}],last_end:'2026-01-03T00:15:00Z',
   observation_accounting:{basis:'accepted_scoped_finite_observations_only',enrolled_lights:1,review_eligible_lights:1,completed_windows:3,accepted_arrival_episodes:3,utc_day_allocated_episodes:3,utc_day_unallocated_episodes:0,distinct_prior_utc_days:2,latest_utc_day_episodes:1,latest_day_observation_present:true,continuous_coverage:'unavailable',performance_quality:'unavailable'},
   review:{status:'observed_only',day_basis:'UTC',training_hit_days_basis:'distinct_prior_utc_days',lights:[{entity:light,eligible_for_review:true,qualified_observations:3,manual:3,no_action:0,training_hit_days:2,positive_holdout:true,pattern_quality:{status:'verification_pending',score:null,training_days:2,basis:'manual_arrival_share'},recommend:false,readiness_reason:'verification_pending'}]}}};
}
function fixture(file,{initial='enrolled',peer=null}={}){
 const source=fs.readFileSync(path.join(root,file),'utf8'),start=source.indexOf('  mountFiniteLearning('),end=source.indexOf('  mountHouseWeatherChoices(',start),reasonStart=source.indexOf('const NATIVE_HABITUS_REASON_LABELS='),reasonEnd=source.indexOf('// Closed current-reading comparison contract',reasonStart);
 assert(start>0&&end>start&&reasonStart>0&&reasonEnd>reasonStart);
 const doc=Object.assign(new EventTarget(),{visibilityState:'visible',createElement:tag=>new Node(tag)});
 const connection=Object.assign(new EventTarget(),{connected:true}),calls=[],body=new Node('main');let mode='current';
 const host={ha:{user:{id:'fixture',is_admin:true},connection},seq:1,nativeView:'settings',settingsAnchor:anchor,offline:false,
  async call(name,args){calls.push([name,{...args}]);if(name!=='finite_learning')throw Error('unexpected');
   if(mode==='denied')throw Error('Learning scope unavailable');
   if(mode==='malformed')return {status:'observing',revision:'invalid'};
   if(mode==='new')return {status:'available',revision:next,lights:[fresh],duration_seconds:900};
   const payload=peer?{status:initial,kind:'route',revision:rev,pair:[anchor,peer],sensors:['binary_sensor.motion_a','binary_sensor.motion_b'],duration_seconds:900,summary:{windows:0,review:null}}:observed(initial);
   if(mode==='near'||mode==='cap'||mode==='over'){payload.summary.windows={near:63,cap:64,over:65}[mode];if(!peer){payload.summary.observation_accounting.completed_windows=payload.summary.windows;}}
   if(mode==='fresh-enrolled'){payload.status='enrolled';payload.revision=next;payload.summary.windows=0;if(!peer){payload.lights=[fresh];payload.summary={windows:0,episodes:0,per_light:[{entity:fresh,attested_manual_arrivals:0}],last_end:null};}}
   return payload;}};
 const fn=vm.runInNewContext(source.slice(reasonStart,reasonEnd)+'\n({'+source.slice(start,end)+'}).mountFiniteLearning',{document:doc});
 const dispose=fn.call(host,anchor,body,1,peer?{peer,scopeCurrent:()=>true}:{});const [heading,note,read,result,label,enroll,startButton,stop,revoke,feedback]=body.children[0].children;
 const setMode=value=>mode=value;
 return {read,result,label,enroll,start:startButton,stop,revoke,feedback,calls,dispose,setMode};
}
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 for(const peer of [null,'binary_sensor.peer_zone'])test(file+' '+(peer?'route':'light')+' exact 64 completed windows explain exhausted evidence budget and cannot submit Start; fresh revision still may',async()=>{
  const f=fixture(file,{peer});f.setMode('near');f.read.onclick();await tick();
  assert(!f.start.hidden&&!f.start.disabled);assert.doesNotMatch(text(f.result),/64 von 64/);
  f.setMode('cap');f.read.onclick();await tick();
  assert.match(text(f.result),/64 von 64 abgeglichenen Beobachtungsfenstern erreicht/);
  assert.match(text(f.result),/Weitere Lernbeobachtungen sind für diese gespeicherte Zuordnung nicht verfügbar/);
  assert(!f.start.hidden&&f.start.disabled);assert(!f.read.disabled&&!f.revoke.hidden&&!f.revoke.disabled);
  f.start.onclick();await tick();assert.deepEqual(f.calls.map(x=>x[1].operation),['status','status']);
  f.setMode('over');f.read.onclick();await tick();
  assert.equal(f.result.children.length,0);assert(f.start.hidden&&f.start.disabled);
  f.setMode('fresh-enrolled');f.read.onclick();await tick();
  assert(!f.start.hidden&&!f.start.disabled);assert.doesNotMatch(text(f.result),/64 von 64/);
  f.start.onclick();await tick();assert.deepEqual(f.calls.map(x=>[x[1].operation,x[1].revision??null]),[['status',null],['status',null],['status',null],['status',null],['start',next]]);
  f.dispose();await tick();assert.equal(f.calls.length,5);
 });
 test(file+' denied reread after direct assignment loss retires old complete evidence and controls, next explicit fresh roster only',async()=>{
  const f=fixture(file);f.read.onclick();await tick();
  assert.match(text(f.result),/light\.original/);assert.match(text(f.result),/3 bestätigte manuelle Einschaltungen/);assert.match(text(f.result),/Nur abgeglichene Beobachtungen/);assert.match(text(f.result),/Beobachtete Summen ohne Bewertung oder Vorschlag/);assert(!f.start.hidden&&!f.start.disabled&&!f.revoke.hidden);
  f.setMode('denied');f.read.onclick();await tick();
  assert.equal(f.result.children.length,0,'old roster and counts must retire on current source denial');
  assert.equal(f.feedback.textContent,'Lernbeobachtung oder Freigabe nicht verfügbar.');assert(f.start.hidden&&f.start.disabled&&f.revoke.hidden&&f.revoke.disabled&&f.stop.hidden&&f.stop.disabled);assert(!f.read.disabled);
  f.start.onclick();f.revoke.onclick();await tick();assert.deepEqual(f.calls.map(x=>x[1].operation),['status','status']);
  f.setMode('new');f.read.onclick();await tick();assert.match(text(f.result),/light\.newly_assigned/);assert.doesNotMatch(text(f.result),/light\.original|bestätigte manuelle Einschaltungen/);assert(!f.enroll.hidden&&f.enroll.disabled);assert(f.start.hidden&&f.revoke.hidden);
  assert.deepEqual(f.calls.map(x=>x[1].operation),['status','status','status']);f.dispose();
 });
 test(file+' denied status with known active revision retires and cancels that exact observation once',async()=>{
  const f=fixture(file,{initial:'observing'});f.read.onclick();await tick();assert(!f.stop.hidden);
  f.setMode('denied');f.read.onclick();await tick();assert.equal(f.result.children.length,0);assert(f.stop.hidden&&f.stop.disabled);
  assert.deepEqual(f.calls.map(x=>[x[1].operation,x[1].revision??null]),[['status',null],['status',null],['stop',rev]]);
  f.dispose();await tick();assert.equal(f.calls.length,3);
 });
 test(file+' rejected explicit stop clears old active data without automatically repeating the stop',async()=>{
  const f=fixture(file,{initial:'observing'});f.read.onclick();await tick();assert(!f.stop.hidden);
  f.setMode('denied');f.stop.onclick();await tick();assert.equal(f.result.children.length,0);assert(f.stop.hidden&&f.stop.disabled);
  assert.deepEqual(f.calls.map(x=>[x[1].operation,x[1].revision??null]),[['status',null],['stop',rev]]);
  assert.equal(f.feedback.textContent,'Lernbeobachtung oder Freigabe nicht verfügbar.');f.dispose();await tick();assert.equal(f.calls.length,2);
 });
 test(file+' malformed explicit stop reply retires old data without issuing an automatic second stop',async()=>{
  const f=fixture(file,{initial:'observing'});f.read.onclick();await tick();assert(!f.stop.hidden);
  f.setMode('malformed');f.stop.onclick();await tick();assert.equal(f.result.children.length,0);assert(f.stop.hidden&&f.stop.disabled);
  assert.deepEqual(f.calls.map(x=>[x[1].operation,x[1].revision??null]),[['status',null],['stop',rev]]);
  assert.equal(f.feedback.textContent,'Lernbeobachtung oder Freigabe nicht verfügbar.');f.dispose();await tick();assert.equal(f.calls.length,2);
 });
}
