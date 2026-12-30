import assert from 'node:assert/strict';
import test from 'node:test';
export function registerIndependentObservationHandoff({oldPrepare,prepare,oldVertical,vertical,oldDevice,device,host,aliases,resolve,plan,w04}){
 const S=Object.freeze({...w04.scope,anchor:'binary_sensor.fictional_review_anchor',tag:'fict-review-tag'});
 const T=w04.fixture_asserted_links.timer_start, N=T.duration_helper_entity_id, TIMER=T.timer_entity_id;
 const LIGHT=w04.fixture_asserted_links.lights[0].light_entity_id, MOTION='binary_sensor.example_nested_motion';
 const ANCHOR_STABLE='ffffffffffffffffffffffffffffffaa', ANCHOR_MEMBER='registry:'+ANCHOR_STABLE;
 const n=structuredClone, own=Object.hasOwn;
 function doc(){
  const d={created:[],appendCalls:[],createElement(tagName){
   const el={tagName,nodeType:1,ownerDocument:d,parentNode:null,children:[],className:'',attrs:new Map(),ownText:'',
    append(...nodes){for(const x of nodes){assert.equal(x.parentNode,null);assert.strictEqual(x.ownerDocument,d);x.parentNode=this;this.children.push(x);}d.appendCalls.push({parent:this,nodes});},
    get textContent(){return this.ownText+this.children.map(x=>x.textContent).join('');},
    set textContent(v){this.ownText=String(v);for(const x of this.children)x.parentNode=null;this.children=[];},
    setAttribute(k,v){this.attrs.set(k,String(v));},getAttribute(k){return this.attrs.has(k)?this.attrs.get(k):null;}
   };d.created.push(el);return el;
  }};return d;
 }
 const keys=['source_id','reported_at']; const rowFor=(ctx,entity)=>ctx.members.find(x=>x.id===entity);
 const aliasFor=(ctx,entity)=>ctx.def.memberships.find(x=>x.entity_id===entity);
 const byEntity=(ctx,p,entity)=>p.members.find(x=>x.id===aliasFor(ctx,entity).member_id);
 const recordFor=(ctx,entity)=>ctx.raw.find(x=>x.entity.entity_id===entity);
 const strip=(o)=>Object.fromEntries(Object.entries(o).filter(([k])=>!keys.includes(k)));
 const tree=e=>[e.tagName,e.className,[...e.attrs],e.ownText,e.children.map(tree)];
 const walk=e=>[e,...e.children.flatMap(walk)];
 function make({addValues=false}={}){
  const def=n(w04.zone_definition),raw=n(w04.native_snapshot.records);
  if(addValues){
   raw.push({snapshot_id:S.snapshot_id,entity:{entity_id:LIGHT,state:'off'},brightnessPct:-0},
            {snapshot_id:S.snapshot_id,entity:{entity_id:MOTION,state:'on'}});
  }
  const members=def.memberships.map(a=>{
   const r=raw.find(x=>x.entity.entity_id===a.entity_id),m={id:a.entity_id,name:'Gleicher Anzeigename'};
   if(r){
    m.state=r.entity.state;
    if(own(r.entity.attributes??{},'unit_of_measurement'))m.unit=r.entity.attributes.unit_of_measurement;
    for(const k of ['numeric','brightnessPct'])if(own(r,k))m[k]=r[k];
   }return m;
  });
  const zone={id:S.anchor,tag:S.tag,name:'Fiktive Prüfzone',presence:'on',members};
  const stock_projection={status:'current',zones:[zone],selected:{anchor:S.anchor,tag:S.tag,member:members.at(-1)}};
  const reg=def.memberships.map((m,i)=>({id:(i+160).toString(16).padStart(32,'0'),entity_id:m.entity_id,labels:[S.tag],hidden_by:null,disabled_by:null}));
  const anchor={id:ANCHOR_STABLE,entity_id:S.anchor,labels:[S.tag,'habitus-fixture'],hidden_by:null,disabled_by:null};
  const pre=aliases({stock_projection,stock_snapshot_id:S.snapshot_id,scope:{...S},registry:{snapshot_id:S.snapshot_id,labels:[{label_id:S.tag}],entities:[anchor,...reg]},
     zone_mappings:[{zone_id:S.zone_id,label_id:S.tag}],alias_policy:{fallback:null,persisted:def.memberships.map((m,i)=>({registry_id:reg[i].id,member_id:m.member_id}))}});
  assert.equal(pre.status,'prepared');
  const stockInput={stock_projection,scope:{...S},member_aliases:def.memberships,module_ids:def.module_ids,assignments:def.assignments};
  const anchorInput={scope:pre.scope,anchor_registry_row:anchor,alias:{member_id:ANCHOR_MEMBER,entity_id:S.anchor},record:{snapshot_id:S.snapshot_id,entity:{entity_id:S.anchor,state:'off'},source_id:'separate-anchor-origin',reported_at:'2034-01-03T08:03:00Z'}};
  const d=doc(),old=d.createElement('section'),existing=d.createElement('span');existing.textContent='Eigener alter Bereich';old.append(existing);
  return {def,raw,members,stockInput,pre,anchorInput,d,old,existing};
 }
 function observations(ctx,rs){return {scope:{...S},records:rs.map(record=>({member_id:aliasFor(ctx,record.entity.entity_id).member_id,record}))};}
 function full(ctx,reverse=false){
  const rs=ctx.raw.map((r,i)=>{
   const a=n(r);a.source_id='review-source-'+i;a.reported_at='2034-01-03T08:0'+i+':05Z';
   a.entity.last_changed='2034-01-03T07:01:00Z';a.entity.last_updated='2034-01-03T08:59:00Z';
   if(a.entity.entity_id===N)a.entity.attributes={...a.entity.attributes,min:0,max:30,step:1};
   return a;
  });
  return reverse?rs.reverse():rs;
 }
 function invocation(ctx,{fn=vertical,manual=false,obs,helperRecords,devices=true,anchor=!manual}={}){
  const calls=[],plans=[];
  const fromAlias={preparation:ctx.pre,module_ids:ctx.def.module_ids,assignments:ctx.def.assignments,...(anchor?{presenceAnchor:ctx.anchorInput}:{})};
  const fromManual={...ctx.stockInput};
  if(obs!==undefined)(manual?fromManual:fromAlias).native_observations=obs;
  const input={companions:{ruleInputs:w04.ruleInputs,parameterInputs:w04.parameterInputs},layout:{surface:'settings',slot_id:'hero'},
    ...(manual?{stockInput:fromManual}:{scopeAliasInput:fromAlias}),...(devices?{deviceContent:{}}:{})};
  if(helperRecords)input.helperMetadata=[{scope:T.scope,module_role:w04.parameterInputs[0].module_role,references:[
    {rule_id:T.rule_id,rule_revision:T.rule_revision,reference_parameter_id:T.duration_reference_parameter_id,helper_id:N,helper_kind:'input_number',own_unit:'min'},
    {rule_id:T.rule_id,rule_revision:T.rule_revision,reference_parameter_id:T.target_reference_parameter_id,helper_id:TIMER,helper_kind:'timer',own_unit:null}],
    nativeSnapshot:{snapshot_id:S.snapshot_id,records:helperRecords}}];
  return {input,calls,plans,run(){return fn(ctx.d,input,{stockSnapshotText(m){assert.strictEqual(m,rowFor(ctx,m.id));calls.push(m);return 'Original '+m.id+' '+m.state;},plan(surface,decl){plans.push([surface,decl]);return plan(surface,decl);}})}};
 }
 function untouched(ctx){assert.equal(ctx.old.parentNode,null);assert.deepEqual(ctx.old.children,[ctx.existing]);assert.strictEqual(ctx.existing.parentNode,ctx.old);assert.equal(ctx.existing.textContent,'Eigener alter Bereich');}
 function checkAssembled(ctx,call,result){
  assert.equal(result.status,'assembled');assert.equal(result.reason,null);assert.equal(call.plans.length,1);const v=result.appView.zoneViews[0],p=v.projection;
  assert.equal(result.appView.zoneViews.length,1);assert.strictEqual(result.assembly.preview.view,v);
  assert.strictEqual(v.element.parentNode,result.assembly.element);assert.equal(result.assembly.element.parentNode,null);
  assert.equal(result.device_content_status,'included');assert.deepEqual(result.assembly.preview.placements.map(x=>x.id),['hero','devices']);
  assert.equal(p.memberships.length,ctx.def.memberships.length);assert.equal(result.appView.houseState.members.length,ctx.def.memberships.length);
  assert.ok(!p.members.some(m=>m.id===ANCHOR_MEMBER));assert.ok(!call.calls.some(m=>m.id===S.anchor));untouched(ctx);
  return v;
 }
 function checkHold(ctx,call,result,before){assert.equal(result.status,'hold');assert.equal(result.reason,'STOCK_NATIVE_OBSERVATION_MISMATCH');
  for(const key of ['appView','assembly','coverage','device_content_status'])assert.equal(result[key],null);
  assert.deepEqual([ctx.d.created.length,ctx.d.appendCalls.length],before);assert.deepEqual(call.calls,[]);assert.deepEqual(call.plans,[]);untouched(ctx);
 }
 const prep=(ctx,o)=>prepare({...ctx.stockInput,...(o===undefined?{}:{native_observations:o})});
 function projection(ctx,o){const p=prep(ctx,o);assert.equal(p.status,'prepared');return [p,host(p.definition,p.snapshot)];}
 test('I1 source omission actual old/new pane and prepared bytes identical for both routes; no phantom provenance',()=>{
  for(const manual of [true,false]){
   const a=make({addValues:true}),b=make({addValues:true});
   const oldP=oldPrepare(a.stockInput),newP=prep(b);assert.deepEqual(oldP,newP);assert.equal(JSON.stringify(oldP),JSON.stringify(newP));
   const ra=invocation(a,{fn:oldVertical,manual,helperRecords:a.raw}),rb=invocation(b,{manual,helperRecords:b.raw});
   const r1=ra.run(),r2=rb.run(),v1=checkAssembled(a,ra,r1),v2=checkAssembled(b,rb,r2);
   assert.deepEqual(v1.projection,v2.projection);assert.deepEqual(r1.helper_metadata_status,r2.helper_metadata_status);
   assert.deepEqual(r1.appView.houseState,r2.appView.houseState);assert.deepEqual(tree(r1.assembly.element),tree(r2.assembly.element));assert.deepEqual(ra.calls.map(x=>x.id),rb.calls.map(x=>x.id));
   for(const r of v2.projection.members)assert.deepEqual([r.source_id,r.reported_at],[null,null]);
  }
 });
 test('I2 exact full native metadata now connects original helper/card and ordinary Devices; explicit reverse order independent; old dropped witness',()=>{
  const old=make({addValues:true}),oldFull=full(old),oldCall=invocation(old,{fn:oldVertical,helperRecords:oldFull});
  const oldR=oldCall.run();checkAssembled(old,oldCall,oldR);assert.equal(oldR.helper_metadata_status.status,'held');
  assert.equal(oldPrepare({...old.stockInput,native_observations:observations(old,oldFull)}).status,'hold');
  for(const manual of [true,false])for(const reverse of [true,false]){
   const c=make({addValues:true}),rs=full(c,reverse),obs=observations(c,rs),oldJson=JSON.stringify(obs);
   const pold=oldPrepare(c.stockInput),[p,expected]=projection(c,obs);
   assert.deepEqual(p.definition,pold.definition);assert.strictEqual(p.stock_zone,pold.stock_zone);
   assert.ok(p.stock_member_links.every(link=>link.stock_member===rowFor(c,link.entity_id)));
   assert.deepEqual(p.snapshot.records.map(strip),pold.snapshot.records);
   assert.equal(p.snapshot.records.length,pold.snapshot.records.length);
   for(const row of obs.records){const raw=row.record,rep=byEntity(c,expected,raw.entity.entity_id);assert.deepEqual([rep.source_id,rep.reported_at],[raw.source_id,raw.reported_at]);assert.notEqual(rep.reported_at,raw.entity.last_updated);}
   const call=invocation(c,{manual,obs,helperRecords:rs}),result=call.run(),view=checkAssembled(c,call,result);
   assert.equal(result.helper_metadata_status.status,'included');
   assert.equal(walk(view.element).filter(e=>e.className==='ps-native-helper-meta').length,1);
   const adj=walk(view.element).find(e=>e.className==='ps-native-helper-meta');assert.match(adj.textContent,/Gemeldetes Minimum0/);assert.match(adj.textContent,/Gemeldetes Maximum30/);assert.match(adj.textContent,/00:03:00/);
   assert.deepEqual(view.projection.members,expected.members);
   for(const report of view.projection.members){const global=result.appView.houseState.members.find(m=>m.id===report.id);assert.deepEqual(global.report.value,report);}
   const occ=resolve(view.projection);
   if(manual)assert.deepEqual(occ,{declared:false});else{assert.equal(occ.display_state,'off');assert.equal(occ.report.source_id,'separate-anchor-origin');assert.equal(occ.report.reported_at,'2034-01-03T08:03:00Z');}
   assert.equal(JSON.stringify(obs),oldJson);
  }
 });
 test('I3 compressed-like omitted source/time, explicit single field and null separate; no inferred change/update time',()=>{
  for(const mode of ['empty','none','source','time','explicit-null','all']){
   const c=make(),r=n(recordFor(c,N));r.entity.last_updated='later-update';r.entity.last_changed='earlier-change';r.entity.attributes.receipt='receiver-clock';
   if(['source','all'].includes(mode))r.source_id='opaque-source';if(['time','all'].includes(mode))r.reported_at='opaque-reported-time';
   if(mode==='explicit-null'){r.source_id=null;r.reported_at=null;}
   const obs=observations(c,mode==='empty'?[]:[r]),[p,proj]=projection(c,obs),number=byEntity(c,proj,N),timer=byEntity(c,proj,TIMER);
   assert.deepEqual([number.source_id,number.reported_at],[r.source_id??null,r.reported_at??null]);assert.deepEqual([timer.source_id,timer.reported_at],[null,null]);
   const actual=p.snapshot.records.find(x=>x.entity.entity_id===N);
   for(const k of keys)assert.equal(own(actual,k),own(r,k));
   assert.deepEqual(strip(actual),oldPrepare(c.stockInput).snapshot.records[0]);
   assert.equal(own(actual.entity,'last_updated'),false);assert.equal(own(actual.entity,'last_changed'),false);assert.equal(own(actual.entity.attributes,'receipt'),false);
  }
 });
 test('I4 zero, signed-zero, optional missing report across numeric/brightness values, no source-identity or state substitution',()=>{
  for(const val of [0,-0,7])for(const key of ['numeric','brightnessPct']){
   const c=make({addValues:true}),entity=key==='numeric'?N:LIGHT,stock=rowFor(c,entity),r=n(recordFor(c,entity));
   stock[key]=val;r[key]=val;if(key==='numeric'){stock.state=Object.is(val,-0)?'-0':String(val);r.entity.state=stock.state;}
   r.source_id='one-source';r.reported_at='one-report';
   const [,proj]=projection(c,observations(c,[r])),rep=byEntity(c,proj,entity);
   assert.ok(Object.is(rep[key],val));assert.equal(rep.source_id,'one-source');assert.equal(rep.reported_at,'one-report');
   const missing=n(r);delete missing[key];const exact=prep(c,observations(c,[missing]));assert.equal(exact.status,'hold');
  }
  const c=make(),stock=rowFor(c,N);delete stock.numeric;const r=n(recordFor(c,N));delete r.numeric;r.source_id='reported-without-number';
  const [,proj]=projection(c,observations(c,[r]));assert.equal(byEntity(c,proj,N).numeric,null);assert.equal(byEntity(c,proj,N).source_id,'reported-without-number');
 });
 test('I5 explicit native observations malformed or wrong declared context never begin pane/plan/formatter; 40 regular data contrasts',()=>{
  const edits=[
   o=>o.scope.anchor='other-anchor',o=>o.scope.tag='other-tag',o=>o.scope.zone_id='other-zone',o=>o.scope.revision=7,o=>o.scope.snapshot_id='other-snapshot',
   o=>o.records[0].record.snapshot_id='another-snapshot',o=>o.records[0].member_id='another-member',o=>o.records[0].member_id=o.records[1].member_id,
   o=>o.records[0].record.entity.entity_id='sensor.foreign_fixture',o=>o.records[0].record.entity.entity_id=S.anchor,
   o=>o.records.push(n(o.records[0])),o=>o.records[0].record.entity.state='unknown',
   o=>o.records[0].record.entity.attributes.unit_of_measurement='s',o=>o.records[0].record.numeric=0,
   o=>delete o.records[0].record.numeric,o=>o.records[0].record.brightnessPct=0,
   o=>o.records[0].record.source_id='',o=>o.records[0].record.reported_at='   ',
   o=>o.records[0].record.source_id=1,o=>o.records[0].record.reported_at=1
  ];
  for(const manual of [true,false])for(const edit of edits){const c=make(),obs=observations(c,full(c));edit(obs);
   const q=invocation(c,{manual,obs}),before=[c.d.created.length,c.d.appendCalls.length];checkHold(c,q,q.run(),before);
  }
 });
 test('I6 actual current Device accepts same prepared native report; mismatched canonical source/time remains empty before DOM',()=>{
  const c=make({addValues:true}),obs=observations(c,full(c)),[p,z]=projection(c,obs),scope={...w04.scope};
  const calls=[],fmt={stockSnapshotText(x){assert.strictEqual(x,rowFor(c,x.id));calls.push(x);return x.state;}};
  const input={scope,stock_preparation:p,zone_projection:z};
  const before=[c.d.created.length,c.d.appendCalls.length];assert.equal(oldDevice(c.d,input,fmt),null);assert.deepEqual([c.d.created.length,c.d.appendCalls.length],before);assert.deepEqual(calls,[]);
  const result=device(c.d,input,fmt);assert.equal(result.role,'devices');assert.equal(result.content.parentNode,null);assert.equal(result.content.getAttribute('data-inventory-status'),'supplied');assert.equal(calls.length,z.members.length);
  for(const k of keys)for(const value of [null,'different-origin',7]){
   const q={...z,members:z.members.map((r,i)=>i===0?{...r,[k]:value}:r)};const pre=[c.d.created.length,c.d.appendCalls.length,calls.length];
   assert.equal(device(c.d,{...input,zone_projection:q},fmt),null);assert.deepEqual([c.d.created.length,c.d.appendCalls.length,calls.length],pre);
  }
  untouched(c);
 });
}