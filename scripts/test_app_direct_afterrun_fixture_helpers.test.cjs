'use strict';
// Inert source canary only. None of these synthetic objects is runtime credit.
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const f=require('./app_direct_afterrun_fixture_helpers.cjs'),k=f.identity;
const now=1800000000000;
const specs=[
 [k.anchor,'protocol_test','direct_fixture_presence',['direct_fixture_zone','habitus_zone']],
 [k.helper,'input_number','direct_afterrun_minutes',['direct_fixture_zone']],
 [k.timer,'timer','direct_afterrun',['direct_fixture_zone']],
 [k.motion,'protocol_test','direct_fixture_afterrun_motion',['direct_fixture_zone']],
 [k.entity,'automation',k.id,['direct_fixture_zone']],
 [k.foreign,'protocol_test','direct_afterrun_foreign',[]]
];
const series=offset=>['on','off','on'].map((state,i)=>{const us=(now-10000+offset+i*100)*1000;return {state,at_us:us,recorder_seconds:us/1e6};});
const seed=()=>({rows:specs.map(([entity,platform,uid,labels],i)=>({entity,registry:(i+1).toString(16).padStart(32,'0'),
 platform,uid,area:entity===k.foreign?null:'a',labels})),events:series(0),foreign_events:series(1000)});
const entries=s=>s.rows.map(({entity,registry,uid,platform,labels,area})=>({entity_id:entity,id:registry,unique_id:uid,platform,area_id:area,labels,
 hidden_by:null,disabled_by:null,device_id:null,entity_category:null}));
const codec=(id,result)=>({id,type:'result',success:true,result});
const wire=(id,type,other)=>({id,type,...other});
const cfg=wire(1,'automation/config',{entity_id:k.entity}),trace=wire(2,'trace/list',{domain:'automation',item_id:k.id});
const history=wire(3,'history/history_during_period',{entity_ids:[k.anchor],start_time:new Date(now-7200000).toISOString(),
 end_time:new Date(now).toISOString(),include_start_time_state:true,minimal_response:false,no_attributes:false,significant_changes_only:false});
const result=s=>({[k.anchor]:s.events.map(e=>({s:e.state,lu:e.recorder_seconds,a:{device_class:'occupancy'}}))});
const send=(r,v,phase,proof,seen)=>r.permit(v,JSON.stringify(v),phase,proof,seen,now);
function setup(){const s=seed(),r=f.reader(s),seen=new Set();assert(send(r,cfg,f.configuredPhase,true,seen));
 assert(r.reply(codec(1,{config:f.expectedRule()}),f.configuredPhase));
 assert(send(r,trace,f.configuredPhase,true,seen));assert(r.reply(codec(2,[]),f.configuredPhase));return {s,r,seen};}
test('exact source assets and identity',()=>f.validatePins(path.resolve(__dirname,'../pilotsuite/pilotsuite')));
test('genuine-shaped short producer and unique unassigned foreign',()=>{
 const s=seed();assert(f.validateSeed(s,'a',k.anchor));assert(f.registry(entries(s),s));
 for(const mutate of [rows=>rows.push(rows[0]),rows=>rows[3].hidden_by='user',rows=>rows[5].area_id='a',
  rows=>rows[4].unique_id='wrong',rows=>rows[2].platform='wrong',rows=>rows[1].labels=[]]){
  const rows=entries(s);mutate(rows);assert(!f.registry(rows,s));
 }
});
test('short fixture must not imply threshold discrimination or manufacture clock',()=>{
 for(const mutate of [s=>s.events[2].at_us=s.events[1].at_us,s=>s.events[1].recorder_seconds+=1,
  s=>{s.events[2].at_us=s.events[1].at_us+300000000;s.events[2].recorder_seconds=s.events[2].at_us/1e6;},s=>s.rows[5].labels=['direct_fixture_zone']]){
  const s=seed();mutate(s);assert.throws(()=>f.validateSeed(s,'a',k.anchor));
 }
});
test('reader one fresh config, one empty trace list, one exact selected anchor history',()=>{
 const {s,r,seen}=setup();
 assert(send(r,history,f.comparePhase,true,seen));assert(r.reply(codec(3,result(s)),f.comparePhase));assert.equal(r.done,3);
 assert(!send(r,{...history,id:4},f.comparePhase,true,seen));assert(!r.reply(codec(3,result(s)),f.comparePhase));
});
test('metadata must be exact current actor/phase and match real receipt sequence',()=>{
 const r=f.reader(seed()),seen=new Set();
 for(const [request,phase,proof] of [[cfg,f.configuredPhase,false],[cfg,f.comparePhase,true],[trace,f.configuredPhase,true],
  [{...cfg,entity_id:'automation.other'},f.configuredPhase,true],[{...cfg,extra:true},f.configuredPhase,true]]){
  assert(!send(r,request,phase,proof,seen));
 }
 assert(send(r,cfg,f.configuredPhase,true,seen));
 assert(!send(r,trace,f.configuredPhase,true,seen));assert(!r.reply(codec(1,{config:{}}),f.configuredPhase));
 assert(!r.reply(codec(1,{config:f.expectedRule()}),f.comparePhase));assert(r.reply(codec(1,{config:f.expectedRule()}),f.configuredPhase));
 assert(send(r,trace,f.configuredPhase,true,seen));assert(!r.reply(codec(2,[{run_id:'invented'}]),f.configuredPhase));
 assert(r.reply(codec(2,[]),f.configuredPhase));assert.equal(r.done,2);
});
test('anchor-only exact two-hour read, no replay, no other query or malformed options',()=>{
 const {r,seen}=setup();
 for(const request of [{...history,entity_ids:[k.anchor,k.foreign]},{...history,entity_ids:[k.foreign]},
  {...history,id:1},{...history,significant_changes_only:true},{...history,include_start_time_state:false},
  {...history,minimal_response:true},{...history,no_attributes:true},{...history,extra:1},
  {...history,start_time:new Date(now-21600000).toISOString()},{...history,end_time:new Date(now-1).toISOString()}]){
  assert(!send(r,request,f.comparePhase,true,seen));
 }
 assert(!send(r,history,f.configuredPhase,true,seen));assert(!send(r,history,f.comparePhase,false,seen));
 assert(!r.permit(history,JSON.stringify(history)+' ',f.comparePhase,true,seen,now));assert(send(r,history,f.comparePhase,true,seen));
});
test('actual result must use exact producer timestamps, scope, state and no extra data',()=>{
 const {s,r,seen}=setup();assert(send(r,history,f.comparePhase,true,seen));
 for(const mutate of [x=>x[k.foreign]=x[k.anchor],x=>x[k.anchor].pop(),x=>x[k.anchor][1].lu+=.001,
  x=>x[k.anchor][1].s='on',x=>x[k.anchor][1].a.device_class='motion',x=>x[k.anchor][1].ei=k.foreign,
  x=>x[k.anchor][1].invented=true,x=>x[k.anchor][1].lc=0]){
  const x=result(s);mutate(x);assert(!r.reply(codec(3,x),f.comparePhase));
 }
 assert(!r.reply(codec(3,result(s)),f.configuredPhase));assert(r.reply(codec(3,result(s)),f.comparePhase));
});


test('finite pre-click frame observation samples the same held compare control without action',()=>{
 const vm=require('node:vm');
 function build(override={}){
  const section={},parent={},rect={left:20,top:40,right:140,bottom:80},option={value:'20'},child={};
  const box={querySelector:()=>option},row={querySelector:()=>({textContent:k.name}),closest:()=>section},listeners=[];
  section.isConnected=true;
  const win={innerWidth:320,innerHeight:900,getComputedStyle:()=>({visibility:'visible',display:'inline-block'})},doc={defaultView:win};
  const el={ownerDocument:doc,parentNode:parent,isConnected:true,hidden:false,disabled:false,textContent:'Präsenz-Rückkehrabstände vergleichen (2 Std.)',
   getBoundingClientRect:()=>rect,getClientRects:()=>[rect],getAttribute:()=>null,matches:()=>false,contains:node=>node===child,
   closest:selector=>selector==='li'?row:selector==='[data-ps-stock-afterrun-comparison]'?box:null,
   addEventListener:(...args)=>listeners.push(args),removeEventListener:()=>{}};
  doc.elementFromPoint=()=>child;
  const location={hash:'#ps-native-rules'},history={state:{psNativeRules:{anchor:k.anchor,section:'rules'}}};
  override.edit?.({el,doc,win,rect,option,location,history,row,box});
  const gesture=vm.runInNewContext('('+f.gesture.toString()+')',{location,history});
  const g=gesture(el,{identity:k,step:override.step??2});assert.equal(listeners.length,1);
  return g;
 }
 const examples=[['hit-target',()=>{}],['not-current',({el})=>el.isConnected=false],['not-current',({option})=>option.value='10'],
  ['not-current',({location})=>location.hash='#other'],['not-visible',({el})=>el.hidden=true],['not-visible',({rect})=>rect.right=rect.left],
  ['not-visible',({win})=>win.getComputedStyle=()=>({visibility:'hidden',display:'block'})],['disabled',({el})=>el.disabled=true],
  ['disabled',({el})=>el.matches=()=>true],['offscreen',({rect})=>{rect.left=400;rect.right=500;}],
  ['other-hit',({doc})=>doc.elementFromPoint=()=>({})],['unavailable',({doc})=>doc.elementFromPoint=()=>{throw Error('private raw');}]];
 for(const [want,edit] of examples){const g=build({edit});assert.equal(g.beforeCompare(),'afterrun-preclick-'+want);assert.equal(g.hits,0);assert.equal(g.valid,false);}
 assert.equal(build({step:1}).beforeCompare(),'afterrun-preclick-not-current');
});

test('first body failure survives strict cleanup failure; cleanup-only still fails',async()=>{
 const b=Error('body-private'),c=Error('cleanup-private'),calls=[],body=e=>calls.push(['body',e]),cleanup=e=>calls.push(['cleanup',e]);
 await assert.rejects(f.withPreservedFailure(async()=>{throw b;},async()=>{throw c;},body,cleanup),e=>e===b);
 assert.deepEqual(calls,[['body',b],['cleanup',c]]);calls.length=0;
 await assert.rejects(f.withPreservedFailure(async()=>true,async()=>{throw c;},body,cleanup),e=>e===c);assert.deepEqual(calls,[['cleanup',c]]);calls.length=0;
 await assert.rejects(f.withPreservedFailure(async()=>{throw b;},async()=>{},body,cleanup),e=>e===b);assert.deepEqual(calls,[['body',b]]);calls.length=0;
 assert.equal(await f.withPreservedFailure(async()=>true,async()=>{},body,cleanup),true);assert.deepEqual(calls,[]);
 await assert.rejects(f.withPreservedFailure(async()=>{throw b;},async()=>{throw c;},()=>{throw Error('diagnostic');},()=>{throw Error('diagnostic');}),e=>e===b);
});
