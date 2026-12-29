import test from 'node:test';
import assert from 'node:assert/strict';
export function registerIndependentStyxDocumentProvenance({oldStyx,newStyx,host,compose,commonFixture,computed}){
 const scope=computed.moduleScope,clone=structuredClone,own=Object.hasOwn;
 const ref=(id='fict-doc-a',extra={})=>({document_id:id,document_type:'manual',source_label:'Katalog A',source_reference:'catalogue:fictional/guide?revision=7',declared_validity:'unknown',...extra});
 function document(){const d={createElement(tagName){return {tagName,nodeType:1,ownerDocument:d,parentNode:null,children:[],className:'',attrs:new Map(),ownText:'',
   append(...nodes){for(const x of nodes){assert.equal(x.parentNode,null);x.parentNode=this;this.children.push(x);}},
   get textContent(){return this.ownText+this.children.map(x=>x.textContent).join('');},
   set textContent(v){this.ownText=String(v);this.children=[];},
   setAttribute(k,v){this.attrs.set(k,String(v));},getAttribute(k){return this.attrs.has(k)?this.attrs.get(k):null;}
 }}};return d;}
 const ruleId='fict-direct-observed-rule',ruleRevision='r-fict-ordinary';
 function context(anchor='off',ordinary='on'){
  const definition=clone(commonFixture.definition),snapshot=clone(commonFixture.snapshot);
  const a={member_id:'fict-separate-anchor-iqa',entity_id:'binary_sensor.fict_separate_anchor_iqa'};
  if(anchor!=='omit'){
   definition.presence_anchor_alias=anchor==='null'?null:a;
   if(!['null','not-supplied'].includes(anchor))snapshot.presence_anchor_record={snapshot_id:scope.snapshot_id,entity:{entity_id:a.entity_id,state:anchor}};
  }
  snapshot.records.find(r=>r.entity.entity_id==='binary_sensor.presence_group').entity.state=ordinary;
  const p=host(definition,snapshot),ruleScope={scope,rule_id:ruleId,rule_revision:ruleRevision};
  const graph={scope,rules:[{...ruleScope,label:'Fiktive vorhandene Lichtregel',nodes:[
   {node_id:'configured-a',kind:'trigger',label:'Deklarierte Eingangsbeziehung',member_id:'binary_sensor.motion'},
   {node_id:'configured-b',kind:'action',label:'Deklariertes Lichtziel',member_id:'light.reading'}],
   edges:[{edge_id:'explicit-fict-edge',from_node_id:'configured-a',to_node_id:'configured-b',label:null}]}],
   evidence:[{...ruleScope,target_kind:'edge',target_id:'explicit-fict-edge',state:'active_evidenced',evidence_id:'fict-observed-evidence',run_id:'sample',observed_at:'2034-01-03T07:30:00Z',reason:null}],coverage:null,proposals:[]};
  const otherScope={...scope,module_id:'overview'};
  const c=compose(document(),p,{ruleInputs:[graph],
   learningProjections:[{scope,expectedProposalId:computed.proposalId,result:computed.full},{scope:otherScope,expectedProposalId:null,result:computed.alternate}]},
   {stockSnapshotText(member){return 'Gemeldet '+member.state;}});
  assert.strictEqual(c.projection,p);assert.equal(c.moduleViews.length,2);
  return {p,c,lighting:c.moduleViews.find(x=>x.scope.module_id===scope.module_id),overview:c.moduleViews.find(x=>x.scope.module_id==='overview')};
 }
 const omitDoc=o=>Object.fromEntries(Object.entries(o).filter(([k])=>k!=='document_knowledge'));
 function sameNative(ctx,m,out){
  const legacy=oldStyx(ctx.p,m);assert.ok(legacy&&out);assert.deepEqual(omitDoc(out),legacy);
  assert.equal(JSON.stringify(omitDoc(out)),JSON.stringify(legacy));return out.document_knowledge;
 }
 function project(ctx,m,rows,requested=m.scope){
  const request={scope:requested,references:rows};const old=JSON.stringify(request),out=newStyx(ctx.p,m,request);
  assert.equal(JSON.stringify(request),old);const d=sameNative(ctx,m,out);return {out,d,request};
 }
 function neutral(ctx,m,rows,reason,requested=m.scope){
  const {d}=project(ctx,m,rows,requested);assert.equal(d.status,'unknown');assert.equal(d.reason,reason);assert.deepEqual(d.references,[]);
 }
 test('D1 actual Host→Composer original scope, rule graph and computed W08: omitted exact legacy and module-specific docs cannot attach to other module',()=>{
  const ctx=context(),l=ctx.lighting,o=ctx.overview;
  assert.strictEqual(l.learningResult,computed.full);assert.strictEqual(o.learningResult,computed.alternate);
  assert.strictEqual(l.ruleProjection,ctx.c.ruleProjections[0]);
  for(const m of [l,o]){
   const before=oldStyx(ctx.p,m),now=newStyx(ctx.p,m);assert.equal(JSON.stringify(before),JSON.stringify(now));assert.deepEqual(before,now);assert.equal(own(now,'document_knowledge'),false);
   assert.deepEqual(newStyx(ctx.p,m,undefined),before);
  }
  const docId='light.reading';
  const docs=[ref(docId,{declared_validity:'declared_valid',document_date:'2100-02-28',as_of:'1999-12-31T23:59:59Z'}),ref(ruleId,{declared_validity:'conflict',source_label:null,source_reference:null})];
  const lout=project(ctx,l,docs);assert.equal(lout.d.status,'provided');assert.deepEqual(lout.d.references,docs);
  assert.equal(lout.out.members.filter(x=>x.member_id===docId).length,1);assert.equal(lout.out.rule_flow.rules.length,1);assert.equal(lout.out.rule_flow.rules[0].rule_id,ruleId);
  assert.strictEqual(l.learningResult,computed.full);assert.strictEqual(l.ruleProjection,ctx.c.ruleProjections[0]);
  neutral(ctx,o,docs,'document_scope_mismatch',l.scope);
  const ov=project(ctx,o,[ref('same-fict-doc-id',{declared_validity:'unavailable'})]);assert.equal(ov.d.status,'provided');assert.deepEqual(ov.d.references,[ref('same-fict-doc-id',{declared_validity:'unavailable'})]);
  assert.equal(ov.out.rule_flow,null);assert.strictEqual(o.learningResult,computed.alternate);
  assert.ok(lout.d.statement_limit.includes('keine Quellenprüfung'));assert.ok(lout.d.statement_limit.includes('keine Handlungsempfehlung'));
 });
 test('D2 dated/undated and conflict declarations do not alter contradictory real native occupancy, Wx independent role facts or feedback',()=>{
  for(const [anchor,ordinary] of [['on','off'],['off','on'],['unknown','on'],['not-supplied','off']]){
   const c=context(anchor,ordinary);
   const docs=[ref('past-known',{declared_validity:'declared_valid',document_date:'1901-01-01',as_of:'2000-01-01'}),
     ref('future-invalid',{declared_validity:'declared_invalid',document_date:'2400-02-29',as_of:'2000-01-01'}),
     ref('no-source-conflict',{declared_validity:'conflict',source_label:null,source_reference:null,document_date:null}),
     ref('unknown-no-date',{declared_validity:'unknown',source_label:null,source_reference:null}),
     ref('unavailable-no-source',{declared_validity:'unavailable',source_label:null,source_reference:null,as_of:null})];
   const {out,d}=project(c,c.lighting,docs);assert.equal(d.status,'provided');assert.deepEqual(d.references,docs);
   assert.equal(out.zone_occupancy.display_state,['on','off'].includes(anchor)?anchor:null);
   assert.equal(out.learning.feedback.choice,'not_helpful');
   assert.equal(out.rule_flow.rules[0].edges[0].current,'active_evidenced');
   assert.ok(!own(d.references[3],'document_date'));assert.equal(d.references[2].document_date,null);
   assert.ok(Object.isFrozen(d)&&Object.isFrozen(d.references));assert.ok(d.references.every(Object.isFrozen));
   assert.ok(d.references.every((r,i)=>r!==docs[i]));
  }
 });
 test('D3 literal declaration order stable and no winner on duplicate identity; dates only validation not freshness',()=>{
  const c=context(),m=c.lighting,a=ref('id-one',{document_date:'2400-02-29T23:59:59.999999Z',as_of:null}),b=ref('id-two',{document_date:null,declared_validity:'conflict',source_reference:'opaque:another-revision'});
  for(const rows of [[a,b],[b,a]]){const {d}=project(c,m,rows);assert.deepEqual(d.references,rows);}
  for(const rows of [[a,clone(a)],[a,{...a,declared_validity:'conflict'}],[b,a,{...a,source_reference:'fict:another'}]])neutral(c,m,rows,'duplicate_document_identity');
  for(const [key,value] of [['document_date','2100-02-29'],['as_of','2300-02-29'],['as_of','2400-02-29T23:59:60Z'],['document_date','9999-12-31T24:00:00Z']])neutral(c,m,[b,ref('bad-date',{[key]:value})],'invalid_document_reference');
  const {d}=project(c,m,[ref('valid-year',{document_date:'9999-12-31T23:59:59.0Z',as_of:'0001-01-01'})]);assert.equal(d.status,'provided');assert.equal(d.references[0].as_of,'0001-01-01');
 });
 test('D4 explicit null/empty, foreign exact scope and malformed ordinary metadata leave native facts unchanged',()=>{
  const c=context(),m=c.lighting;
  const none=sameNative(c,m,newStyx(c.p,m,null));assert.deepEqual([none.status,none.reason,none.references],['not_provided','explicit_not_provided',[]]);
  const empty=project(c,m,[]).d;assert.deepEqual([empty.status,empty.reason,empty.references],['empty','explicit_empty',[]]);
  for(const wrong of [{...m.scope,zone_id:'other'},{...m.scope,revision:String(m.scope.revision)},{...m.scope,snapshot_id:'stale'},{...m.scope,module_id:'overview'}])neutral(c,m,[ref()], 'document_scope_mismatch',wrong);
  for(const edit of [{declared_validity:'inferred_valid'},{declared_validity:'declared_valid',source_label:null,source_reference:null},{declared_validity:'declared_invalid',source_label:null,source_reference:null},
    {document_type:7},{document_id:' '},{source_reference:' '},{source_label:null,source_reference:''},{document_date:7},{body:'not metadata'},{reported_state:'on'}]){
   neutral(c,m,[ref('valid-neighbor'),ref('wrong',edit)],'invalid_document_reference');
  }
  const invalid=newStyx(c.p,{...m,scope:{...m.scope,module_id:'absent-other-module'}},{scope:m.scope,references:[ref()]});assert.equal(invalid,null);
 });
}
