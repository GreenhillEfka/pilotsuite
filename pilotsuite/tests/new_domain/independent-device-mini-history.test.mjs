import test from 'node:test';
import assert from 'node:assert/strict';
import {legacyDeviceAppearance} from './fixtures/device-grouped-legacy-appearance.mjs';
export function registerIndependentDeviceMiniHistory({host,compose,app,inventory,oldVisual,visual,commonFixture,computed}){
 const P='ps-device-inventory__history',NS='http://www.w3.org/2000/svg';
 const TEMP='fict-iqa-temperature-member',TEMP_ENTITY='sensor.fict_iqa_temperature',LUX='sensor.reading_lux',
  CAM='fict-iqa-camera-member',CAM_ENTITY='camera.fict_iqa_history';
 const MOD={...computed.moduleScope},scope={zone_id:MOD.zone_id,revision:MOD.revision,snapshot_id:MOD.snapshot_id};
 const clone=structuredClone,walk=n=>[n,...n.children.flatMap(walk)],one=(a,m='one row')=>{assert.equal(a.length,1,m);return a[0];};
 const cls=(n,k)=>walk(n).filter(x=>x.className.split(' ').includes(k)||(x.getAttribute('class')??'').split(' ').includes(k));
 const row=(root,mid)=>one(walk(root).filter(x=>x.getAttribute('data-member-id')===mid),mid);
 const fig=(root,mid)=>one(cls(row(root,mid),P),'one local history figure '+mid);
 const text=(n,k)=>one(cls(n,k),k).textContent;
 const tree=e=>[e.tagName,e.namespaceURI,e.className,[...e.attrs],e.ownText,e.children.map(tree)];
 function doc(svg=true){
  const d={nsCalls:0,createElement(tag){return make(tag,null);}};
  function make(tag,ns){return {tagName:tag,nodeType:1,namespaceURI:ns,ownerDocument:d,parentNode:null,children:[],className:'',attrs:new Map(),ownText:'',
    append(...nodes){for(const x of nodes){assert.equal(x.parentNode,null);assert.strictEqual(x.ownerDocument,d);x.parentNode=this;this.children.push(x);}},
    get textContent(){return this.ownText+this.children.map(x=>x.textContent).join('');},
    set textContent(v){this.ownText=String(v);for(const x of this.children)x.parentNode=null;this.children=[];},
    setAttribute(k,v){this.attrs.set(k,String(v));},getAttribute(k){return this.attrs.has(k)?this.attrs.get(k):null;}
   };}
  if(svg)d.createElementNS=(ns,tag)=>{assert.equal(ns,NS);d.nsCalls++;return make(tag,ns);};
  return d;
 }
 const source='fict-prior-selected-recorder';
 function make({current=37,unit='°C',missing=false}={}){
  const definition=clone(commonFixture.definition),snapshot=clone(commonFixture.snapshot);
  definition.memberships.push({member_id:TEMP,entity_id:TEMP_ENTITY,basis:['direct']},{member_id:CAM,entity_id:CAM_ENTITY,basis:['direct']});
  if(!missing)snapshot.records.push({snapshot_id:scope.snapshot_id,entity:{entity_id:TEMP_ENTITY,state:String(current),attributes:{unit_of_measurement:unit}},numeric:current,source_id:'fict-current-native-source',reported_at:'2035-01-03T11:00:00Z'});
  snapshot.records.push({snapshot_id:scope.snapshot_id,entity:{entity_id:CAM_ENTITY,state:'idle',attributes:{}},source_id:'camera-native-state',reported_at:'2035-01-03T11:03:00Z'});
  definition.presence_anchor_alias={member_id:'fict-separate-anchor-iqa',entity_id:'binary_sensor.fict_separate_anchor_iqa'};
  snapshot.presence_anchor_record={snapshot_id:scope.snapshot_id,entity:{entity_id:definition.presence_anchor_alias.entity_id,state:'off'}};
  const p=host(definition,snapshot),graph={scope:MOD,rules:[{scope:MOD,rule_id:'automation.fict_mini_iqa',rule_revision:'fict-r',label:'Fiktive vorhandene Regel',nodes:[
    {node_id:'a',kind:'trigger',label:'Deklarierter Auslöser',member_id:'binary_sensor.motion'},{node_id:'b',kind:'action',label:'Deklariertes Lichtziel',member_id:'light.reading'}],
    edges:[{edge_id:'a-b',from_node_id:'a',to_node_id:'b',label:null}]}],evidence:[],coverage:null,proposals:[]};
  const v=compose(doc(),p,{ruleInputs:[graph],
   learningProjections:[{scope:MOD,expectedProposalId:computed.proposalId,result:computed.full}]},
   {stockSnapshotText(report){assert.ok(p.members.includes(report));return 'Gemeldet '+report.state;}});
  assert.strictEqual(v.projection,p);const m=v.moduleViews.find(x=>x.scope.module_id===MOD.module_id);assert.strictEqual(m.learningResult,computed.full);
  const md=[{snapshot_id:scope.snapshot_id,member_id:TEMP,entity_id:TEMP_ENTITY,device_id:null,device_label:null,domain:'sensor',device_class:'temperature',label:'Fiktive Temperatur',aliases:[],original_target:null},
   {snapshot_id:scope.snapshot_id,member_id:CAM,entity_id:CAM_ENTITY,device_id:null,device_label:null,domain:'camera',device_class:null,label:'Fiktive Kamera',aliases:[],original_target:null,camera_preview:{preview_kind:'unknown',captured_at:null,reported_at:'2035-01-03T11:10:00Z',fetched_at:'2035-01-03T11:11:00Z'}}];
  const dev=inventory({zone_projection:p,scope,membership_aliases:definition.memberships,entity_metadata:md});
  return {p,v,m,dev,definition,snapshot};
 }
 const START=1800000000000000,END=START+1000;
 function history({member=TEMP,unit='°C',reference_id=null,request_id='fict-temp-history',mode='one',start=START,end=END}={}){
  const context={scope:MOD,member_id:member,reference_id,source_id:source,unit,time_basis:'unix_epoch_us'},dur=end-start;
  const sample=(id,t,status,value,u=unit)=>({context,sample_id:id,timestamp_us:start+t,status,value,unit:u});
  const span=(a,b,status)=>({context,start_us:start+a,end_us:start+b,status});
  const sets={
   one:{coverage:[span(0,dur,'covered')],samples:[sample('real-single-zero',1,'recorded',0)],carry_in:null},
   gaps:{coverage:[span(0,400,'covered'),span(400,700,'unknown'),span(700,dur,'covered')],samples:[
    sample('late-last',1000,'recorded',-0),sample('early-second',300,'recorded',5),sample('declared-gap',500,'unavailable',null,null),
    sample('early-first',100,'recorded',-5),sample('late-first',800,'recorded',0)],carry_in:sample('prior-fictive',-5,'recorded',99)},
   emptyCovered:{coverage:[span(0,dur,'covered')],samples:[],carry_in:null},
   emptyUnknown:{coverage:[],samples:[],carry_in:null},
  };
  return {request_id,context,window:{start_us:start,end_us:end},...sets[mode]};
 }
 function entries(ctx,requests){
  const original=tree(ctx.v.element),a=app({snapshot_id:scope.snapshot_id,zoneViews:[ctx.v],historyRequests:requests});assert.strictEqual(a.zoneViews[0],ctx.v);assert.deepEqual(tree(ctx.v.element),original);
  return {a,bindings:a.historyProjections.entries.map(entry=>({member_id:entry.result.context.member_id,request_id:entry.request_id,entry}))};
 }
 const OMIT=Symbol('omit');
 function render(fn,ctx,bindings=OMIT,svg=true){
  const d=doc(svg),calls=[],o={stockSnapshotText(r){assert.ok(ctx.p.members.includes(r));calls.push(r);return 'Original '+r.state;}};
  if(bindings!==OMIT)o.historyBindings=bindings;
  const root=fn(d,ctx.dev,scope,o);assert.equal(root.parentNode,null);return {root,d,calls};
 }
 function unchanged(ctx,bindings){
  const old=render(oldVisual,ctx),next=render(visual,ctx,bindings);
  assert.deepEqual(tree(legacyDeviceAppearance(next.root,old.root)),tree(old.root));assert.deepEqual(next.calls,old.calls);assert.equal(next.d.nsCalls,0);assert.equal(cls(next.root,P).length,0);
 }
 function checkOne(root,mid,expect){
  const f=fig(root,mid),points=cls(f,P+'-point');assert.equal(points.length,1);assert.equal(cls(f,P+'-segment').length,0);
  assert.equal(points[0].getAttribute('data-point-index'),'0');assert.equal(points[0].getAttribute('data-latest-recorded'),'true');
  assert.equal(text(f,P+'-latest-value'),expect);return f;
 }
 test('M1 exact old omitted/undefined/empty baseline and two distinct actual App entries attach once to own rows; zero historic °F independent of current 37 °C',()=>{
  const c=make();for(const b of [OMIT,undefined,[]])unchanged(c,b);
  const reqs=[history({unit:'°F'}),history({member:LUX,unit:'lx',reference_id:'selected-lux',request_id:'fict-lux-history'})];
  const {a,bindings}=entries(c,reqs);assert.equal(bindings.length,2);
  assert.strictEqual(bindings[0].entry,a.historyProjections.entries[0]);assert.strictEqual(bindings[1].entry,a.historyProjections.entries[1]);
  assert.equal(bindings[0].entry.result.current_report.status,'unit_mismatch');assert.equal(bindings[0].entry.result.current_report.report.numeric,37);
  assert.equal(bindings[0].entry.result.context.source_id,source);assert.equal(bindings[0].entry.result.current_report.report.source_id,'fict-current-native-source');
  const old=render(oldVisual,c),res=render(visual,c,bindings.slice().reverse());
  assert.equal(cls(res.root,P).length,2);assert.equal(walk(res.root).filter(n=>n.getAttribute('data-member-id')!==null).length,c.dev.rows.length);
  const temp=checkOne(res.root,TEMP,'Letzter aufgezeichneter Messpunkt: 0 °F'),lux=checkOne(res.root,LUX,'Letzter aufgezeichneter Messpunkt: 0 lx');
  assert.equal(temp.getAttribute('data-history-request-id'),reqs[0].request_id);assert.equal(lux.getAttribute('data-history-request-id'),reqs[1].request_id);
  assert.match(text(temp,P+'-latest-time'),/\.000001 UTC$/);assert.equal(text(row(res.root,TEMP),'ps-device-inventory__report-value'),'Original 37');
  assert.equal(temp.textContent.includes('37'),false);
  assert.deepEqual(tree(legacyDeviceAppearance(row(res.root,CAM),row(old.root,CAM))),tree(row(old.root,CAM)));assert.deepEqual(res.calls,old.calls);
  assert.strictEqual(c.v.moduleViews.find(m=>m.scope.module_id===MOD.module_id),c.m);assert.strictEqual(c.m.learningResult,computed.full);
  assert.equal(cls(row(res.root,CAM),P).length,0);
 });
 test('M2 actual reversed sample order, two disconnected segments and exact geometry positions; last signed zero marker and prior carry remain separate',()=>{
  const c=make(),{bindings}=entries(c,[history({mode:'gaps'})]),r=bindings[0].entry.result;
  assert.deepEqual(r.segments.map(x=>x.point_indices),[[0,1],[2,3]]);
  assert.ok(Object.is(r.last_recorded_point.value,-0));assert.equal(r.last_recorded_point.timestamp_us,END);
  const out=render(visual,c,bindings),f=fig(out.root,TEMP),points=cls(f,P+'-point'),lines=cls(f,P+'-segment');
  assert.equal(f.getAttribute('data-history-status'),'recorded_with_gaps');assert.equal(points.length,4);assert.equal(lines.length,2);
  assert.deepEqual(points.map(e=>[Number(e.getAttribute('cx')),Number(e.getAttribute('cy'))]),[[31.6,74],[70.8,10],[168.8,42],[208,42]]);
  assert.deepEqual(lines.map(e=>e.getAttribute('points')),['31.6,74 70.8,10','168.8,42 208,42']);
  assert.deepEqual(points.map(e=>e.getAttribute('data-latest-recorded')),[null,null,null,'true']);
  assert.equal(text(f,P+'-latest-value'),'Letzter aufgezeichneter Messpunkt: -0 °C');
  assert.match(text(f,P+'-latest-time'),/\.001 UTC$/);assert.match(text(f,P+'-gap-note'),/keine Zwischenwerte/);
  assert.match(text(f,P+'-carry-note'),/nicht eingezeichnet/);assert.ok(!f.textContent.includes('99 °C')&&!f.textContent.includes('37 °C'));
  assert.equal(text(row(out.root,TEMP),'ps-device-inventory__report-value'),'Original 37');
  assert.ok(walk(f).every(n=>!['button','a','input','video','img','iframe'].includes(n.tagName)));
 });
 test('M3 actual local multiple bindings: duplicate member/request or contradictory point/last/coverage/current copy withholds only optional figures',()=>{
  const c=make(),{bindings}=entries(c,[history({mode:'gaps'}),history({member:LUX,unit:'lx',reference_id:'selected-lux',request_id:'fict-lux-history'})]);
  const [a,b]=bindings;for(const invalid of [[a,b,a],[a,{...b,member_id:TEMP}],[a,{...b,request_id:a.request_id}],[a,{...b,member_id:CAM}],[a,{...b,entry:{...b.entry,scope:{...MOD,revision:String(MOD.revision)}}}]])unchanged(c,invalid);
  const edits=[
   e=>{e.result.segments=[{point_indices:[0,1,2,3]}]},
   e=>{e.result.last_recorded_point.timestamp_us=e.result.window.start_us},
   e=>{e.result.points[0].unit='other'},
   e=>{e.result.coverage[1].status='covered';e.result.gaps[0].timestamp_us=e.result.points[0].timestamp_us},
   e=>{e.result.current_report.report.reported_at='2035-01-03T12:01:00Z'},
   e=>{e.result.context.source_id=null},
   e=>{e.result.context.scope.snapshot_id='fict-stale'}
  ];
  for(const edit of edits){const x=clone(a.entry);edit(x);unchanged(c,[{...a,entry:x},b]);}
 });
 test('M4 absent current and known covered empty vs unknown empty stay distinct; actual no SVG honest literal zero and current remains separate',()=>{
  const c=make({missing:true}),single=entries(c,[history()]).bindings,shown=render(visual,c,single,false),f=fig(shown.root,TEMP),card=row(shown.root,TEMP);
  assert.equal(card.getAttribute('data-report-status'),'not_supplied');assert.equal(cls(card,'ps-device-inventory__report-value').length,0);
  assert.equal(text(f,P+'-latest-value'),'Letzter aufgezeichneter Messpunkt: 0 °C');assert.equal(text(f,P+'-unavailable-plot'),'Diagrammdarstellung nicht verfügbar.');
  assert.equal(cls(f,P+'-point').length,0);assert.ok(!shown.calls.some(x=>x.id===TEMP));
  for(const [mode,status] of [['emptyCovered','empty_covered'],['emptyUnknown','unknown']]){
   const b=entries(c,[history({mode})]).bindings,out=render(visual,c,b),figure=fig(out.root,TEMP);
   assert.equal(figure.getAttribute('data-history-status'),status);assert.equal(cls(figure,P+'-latest-value').length,0);assert.equal(cls(figure,P+'-point').length,0);assert.equal(out.d.nsCalls,0);
  }
 });
 test('M5 otherwise actual App history descriptor with contradictory derived current-report status/unit is withheld',()=>{
  const c=make(),a=entries(c,[history()]).bindings[0],old=render(oldVisual,c),accepted=[];
  assert.equal(a.entry.result.current_report.status,'reported_numeric');assert.equal(a.entry.result.current_report.same_unit,true);
  for(const patch of [{status:'not_supplied'},{same_unit:false},{status:'unit_mismatch',same_unit:true}]){
   const e=clone(a.entry);Object.assign(e.result.current_report,patch);const n=render(visual,c,[{...a,entry:e}]);
   if(cls(n.root,P).length)accepted.push(patch);else assert.deepEqual(tree(legacyDeviceAppearance(n.root,old.root)),tree(old.root));
  }
  assert.deepEqual(accepted,[],'Inconsistent current report metadata in otherwise real App plot must remain neutral.');
 });
}
