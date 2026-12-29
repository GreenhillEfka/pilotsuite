import assert from 'node:assert/strict';
import test from 'node:test';

function makeDocument(){
 const document={activeElement:null,created:[],appendCalls:[],focusCalls:[],
  createElement(tagName){const el={tagName,nodeType:1,ownerDocument:document,parentNode:null,children:[],className:'',attrs:new Map(),ownText:'',replacements:[],
   append(...nodes){for(const x of nodes){assert.strictEqual(x.ownerDocument,document);assert.equal(x.parentNode,null);x.parentNode=this;this.children.push(x);}document.appendCalls.push({parent:this,nodes});},
   replaceChildren(...nodes){assert.equal(nodes.length,1);assert.equal(nodes[0].parentNode,null);assert.strictEqual(nodes[0].ownerDocument,document);for(const x of this.children)x.parentNode=null;this.children=[];this.ownText='';this.replacements.push([...nodes]);this.append(...nodes);},
   get textContent(){return this.ownText+this.children.map(x=>x.textContent).join('');},
   set textContent(v){this.ownText=String(v);for(const x of this.children)x.parentNode=null;this.children=[];},
   get childNodes(){return this.children;},get isConnected(){return this===document.body||!!this.parentNode?.isConnected;},getRootNode(){return this.isConnected?document:this;},removeChild(node){const i=this.children.indexOf(node);assert.ok(i>=0);this.children.splice(i,1);node.parentNode=null;return node;},
   contains(x){return this===x||this.children.some(c=>c.contains(x));},
   setAttribute(k,v){this.attrs.set(k,String(v));},getAttribute(k){return this.attrs.has(k)?this.attrs.get(k):null;},
   focus(options){document.focusCalls.push({target:this,options});document.activeElement=this;if(document.onFocus)document.onFocus(this,options);}
  };document.created.push(el);return el;}};
 document.body=document.createElement('body');
 return document;
}
function makePane(){
 const document=makeDocument(),owner=document.createElement('main'),before=document.createElement('aside'),pane=document.createElement('section'),after=document.createElement('aside'),old=document.createElement('p'),focusTarget=document.createElement('button'),outside=document.createElement('button');
 old.textContent='Vorhandener Inhalt';before.textContent='Unveränderter Nachbar';after.textContent='Anderer Nachbar';
 pane.append(old);before.append(focusTarget);owner.append(before,pane,after);document.body.append(owner,outside);
 document.activeElement=focusTarget;
 return {document,owner,before,pane,after,old,focusTarget,outside};
}
function counts(f,calls,plans){return [f.document.created.length,f.document.appendCalls.length,f.pane.replacements.length,calls.length,plans.length,f.document.focusCalls.length];}
function samePrior(f,prior){assert.deepEqual(f.owner.children,[f.before,f.pane,f.after]);assert.deepEqual(f.pane.children,[prior]);assert.strictEqual(prior.parentNode,f.pane);assert.deepEqual(f.before.children,[f.focusTarget]);assert.equal(f.after.textContent,'Anderer Nachbar');}
const walk=e=>[e,...e.children.flatMap(walk)];
const own=Object.hasOwn;
function contextFixture(w04,prepareAliases,{variant='A',revision='rev-A',snapshot='snap-A',surface='settings',slot='hero',view='selected-stock-zone-pane',mediaMissing=false,timeoutUnknown=false}={}){
 const s={anchor:'binary_sensor.fictional_review_anchor_'+variant.toLowerCase(),tag:'fictional-review-label-'+variant,zone_id:'fictional-review-zone-'+variant,revision,snapshot_id:snapshot};
 const def=structuredClone(w04.zone_definition),scope=w04.scope;
 function remap(o){
  if(Array.isArray(o)){o.forEach(remap);return;}
  if(o&&typeof o==='object'){if(own(o,'zone_id')&&o.zone_id===scope.zone_id)o.zone_id=s.zone_id;if(own(o,'revision')&&o.revision===scope.revision)o.revision=s.revision;if(own(o,'snapshot_id')&&o.snapshot_id===scope.snapshot_id)o.snapshot_id=s.snapshot_id;Object.values(o).forEach(remap);}
 }
 remap(def);
 const luxMember={member_id:'fict-review-lux-member',entity_id:'sensor.fict_review_lux',basis:['direct']};
 const luxModule=def.module_ids.find(m=>m===w04.fixture_asserted_links.lights[0].scope.module_id);assert.ok(luxModule);
 const luxReference='fict-explicit-review-lux-reference';
 const mediaMember={member_id:'fict-review-media-member',entity_id:'media_player.fict_review_player',basis:['direct']};
 const cameraMember={member_id:'fict-review-camera-member',entity_id:'camera.fict_review_camera',basis:['direct']};
 def.memberships.push(luxMember,mediaMember,cameraMember);def.assignments.push({module_id:luxModule,role:'lux',reference_id:luxReference,member_ids:[luxMember.member_id],report_member_id:luxMember.member_id});
 const raw=structuredClone(w04.native_snapshot.records);remap(raw);
 raw.push({snapshot_id:s.snapshot_id,entity:{entity_id:luxMember.entity_id,state:'0',attributes:{unit_of_measurement:'lx'}},numeric:0});
 if(!mediaMissing)raw.push({snapshot_id:s.snapshot_id,entity:{entity_id:mediaMember.entity_id,state:'playing'}});
 raw.push({snapshot_id:s.snapshot_id,entity:{entity_id:cameraMember.entity_id,state:'idle'}});
 const t=structuredClone(w04.fixture_asserted_links.timer_start);remap(t);
 const n=t.duration_helper_entity_id;
 for(const [i,row] of raw.entries()){row.source_id='native-fict-source-'+variant+'-'+i;row.reported_at='2035-02-01T10:0'+i+':00Z';if(row.entity.entity_id===n)row.entity.attributes={...row.entity.attributes,min:0,max:30,step:1};}
 if(timeoutUnknown){const timeout=raw.find(row=>row.entity.entity_id===n);assert.ok(timeout);timeout.entity.state='unknown';delete timeout.numeric;}
 const light=w04.fixture_asserted_links.lights[0].light_entity_id;
 raw.push({snapshot_id:s.snapshot_id,entity:{entity_id:light,state:'off'},brightnessPct:0,source_id:'light-source-'+variant,reported_at:'2035-02-01T10:10:00Z'},{snapshot_id:s.snapshot_id,entity:{entity_id:'binary_sensor.example_nested_motion',state:'on'},source_id:'motion-source-'+variant,reported_at:'2035-02-01T10:11:00Z'});
 const members=def.memberships.map(a=>{const x={id:a.entity_id,name:'Gleicher fiktiver Titel'},r=raw.find(b=>b.entity.entity_id===a.entity_id);if(r){x.state=r.entity.state;if(own(r.entity.attributes??{},'unit_of_measurement'))x.unit=r.entity.attributes.unit_of_measurement;for(const k of ['numeric','brightnessPct'])if(own(r,k))x[k]=r[k];}return x;});
 const stock_zone={id:s.anchor,tag:s.tag,name:'Fiktive Zone '+variant,presence:'on',members};
 const stock_projection={status:'current',zones:[stock_zone],selected:{anchor:s.anchor,tag:s.tag,member:members.at(-1)}};
 const reg=def.memberships.map((m,i)=>({id:(i+512).toString(16).padStart(32,'0'),entity_id:m.entity_id,labels:[s.tag],hidden_by:null,disabled_by:null}));
 const anchor={id:variant==='A'?'ffffffffffffffffffffffffffffffbb':'ffffffffffffffffffffffffffffffbc',entity_id:s.anchor,labels:[s.tag,'fict-habitus'],hidden_by:null,disabled_by:null};
 const preparation=prepareAliases({stock_projection,stock_snapshot_id:s.snapshot_id,scope:s,registry:{snapshot_id:s.snapshot_id,labels:[{label_id:s.tag}],entities:[anchor,...reg]},zone_mappings:[{zone_id:s.zone_id,label_id:s.tag}],alias_policy:{fallback:null,persisted:def.memberships.map((m,i)=>({registry_id:reg[i].id,member_id:m.member_id}))}});
 assert.equal(preparation.status,'prepared');
 const native_observations={scope:s,records:raw.map(record=>({member_id:def.memberships.find(m=>m.entity_id===record.entity.entity_id).member_id,record}))};
 const presenceAnchor={scope:s,anchor_registry_row:anchor,alias:{member_id:'registry:'+anchor.id,entity_id:s.anchor},record:{snapshot_id:s.snapshot_id,entity:{entity_id:s.anchor,state:'off'},source_id:'report-only-anchor-'+variant,reported_at:'2035-02-01T10:12:00Z'}};
 const stockInput={stock_projection,scope:s,member_aliases:def.memberships,module_ids:def.module_ids,assignments:def.assignments,native_observations};
 const scopeAliasInput={preparation,module_ids:def.module_ids,assignments:def.assignments,native_observations,presenceAnchor};
 const companions=structuredClone({ruleInputs:w04.ruleInputs,parameterInputs:w04.parameterInputs});remap(companions);
 const helperMetadata=[{scope:t.scope,module_role:companions.parameterInputs[0].module_role,references:[{rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.duration_reference_parameter_id,helper_id:t.duration_helper_entity_id,helper_kind:'input_number',own_unit:'min'},{rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.target_reference_parameter_id,helper_id:t.timer_entity_id,helper_kind:'timer',own_unit:null}],nativeSnapshot:{snapshot_id:s.snapshot_id,records:raw}}];
 const preview=variant==='A'?{preview_kind:'still',captured_at:'2035-02-01T10:21:00Z',reported_at:'2035-02-01T10:22:00Z',fetched_at:'2035-02-01T10:23:00Z'}:{preview_kind:'unknown',captured_at:null,reported_at:'2035-02-01T10:25:00Z',fetched_at:'2035-02-01T10:26:00Z'};
 const cameraMetadata={snapshot_id:s.snapshot_id,member_id:cameraMember.member_id,entity_id:cameraMember.entity_id,device_id:null,device_label:null,domain:'camera',device_class:null,label:'Fiktive Kamera',aliases:[],original_target:null,camera_preview:preview};
 const input={companions,scopeAliasInput,layout:{surface,slot_id:slot},...(surface==='settings'&&slot!=='devices'?{deviceContent:{entity_metadata:[cameraMetadata]}}:{}),helperMetadata};
 const context={view_id:view,...s,surface,slot_id:slot};
 return {s,context,input,stockInput,members,stock_zone,raw,def,luxMember,luxModule,luxReference,mediaMember,cameraMember,preview};
}

function appRequestsFor(c,{docs=true,profile=true}={}){
 const zoneScope={zone_id:c.s.zone_id,revision:c.s.revision,snapshot_id:c.s.snapshot_id};
 const moduleScope={...zoneScope,module_id:c.luxModule};
 const source=c.raw.find(x=>x.entity.entity_id===c.luxMember.entity_id).source_id;
 const context={scope:moduleScope,member_id:c.luxMember.member_id,reference_id:c.luxReference,source_id:source,unit:'lx',time_basis:'unix_epoch_us'};
 const history={request_id:'history-'+c.s.zone_id,context,window:{start_us:1000000,end_us:4000000},
  coverage:[{context,start_us:1000000,end_us:2000000,status:'covered'},{context,start_us:3000000,end_us:4000000,status:'covered'}],
  samples:[{context,sample_id:'fict-old-zero',timestamp_us:1000000,status:'recorded',value:0,unit:'lx'},
   {context,sample_id:'fict-gap',timestamp_us:2500000,status:'unknown',value:null,unit:null},
   {context,sample_id:'fict-last-17',timestamp_us:4000000,status:'recorded',value:17,unit:'lx'}],carry_in:null};
 const template={request_id:'template-'+c.s.zone_id,scope:moduleScope,module_role:'light',coverage:{scope:moduleScope,module_role:'light',result:{zustand:'belegte Lücke',gruende:['Ausdrücklich fiktiver Prüfgrund']}}};
 const graph=c.input.companions.ruleInputs.find(x=>x.scope.module_id===c.luxModule),rule=graph.rules[0];assert.ok(graph&&rule);
 const scene={snapshot_id:c.s.snapshot_id,kind:'scene',native_id:'scene.review-'+c.s.zone_id,native_revision:'scene-fict-r',label:'Fiktive vorhandene Szene',aliases:[],reported_state:null,original_target:null,last_activation_at:null};
 const script={snapshot_id:c.s.snapshot_id,kind:'script',native_id:'script.review-'+c.s.zone_id,native_revision:0,label:'Fiktives vorhandenes Skript',aliases:[],reported_state:'unknown',original_target:'opaque-original-review'};
 const automation={snapshot_id:c.s.snapshot_id,kind:'automation',native_id:rule.rule_id,native_revision:rule.rule_revision,label:'Fiktive vorhandene Regelreferenz',aliases:[],reported_state:'off',original_target:null,enabled:true};
 const inv={request_id:'inventory-'+c.s.zone_id,scope:zoneScope,records:[script,scene,automation],associations:[script,scene,automation].map(x=>({scope:zoneScope,kind:x.kind,native_id:x.native_id})),
  rule_links:[{scope:moduleScope,native_id:rule.rule_id,native_revision:rule.rule_revision}]};
 const refs=[{document_id:'manual-'+c.s.zone_id,document_type:'manual',source_label:'Opaquer Katalog',source_reference:'catalogue:fictional/'+c.s.zone_id,declared_validity:'conflict',document_date:'2040-01-02',as_of:'2030-01-02'},
  {document_id:c.luxMember.member_id,document_type:'note',source_label:null,source_reference:null,declared_validity:'unknown',document_date:null}];
 const styxSelection={scope:moduleScope,...(docs?{documentRequest:{scope:moduleScope,references:refs}}:{})};
 const pro={scope:zoneScope,selection:{profile_id:'review-profile-'+c.s.zone_id,label:'Ausdrücklich gewählt '+c.s.zone_id,media_member_id:c.mediaMember.member_id}};
 return {requests:{historyRequests:[history],templateRequests:[template],nativeInventoryRequests:[inv],styxSelection,...(profile?{profile_selections:[pro]}:{})},history,template,inv,refs,pro,graph,rule};
}
const tree=e=>[e.tagName,e.className,[...e.attrs],e.ownText,e.children.map(tree)];
const cls=(e,k)=>walk(e).filter(x=>x.className.split(' ').includes(k));
function checkOptions(out,c,q,{historyCount=1,coverage='selected_zone_only',profile=true,docs=true}={}){
 const app=out.appView,view=app.zoneViews[0],p=view.projection;
 assert.equal(out.status,'assembled');assert.equal(out.coverage,coverage);assert.strictEqual(view,out.assembly.preview.view);
 assert.equal(app.snapshot_id,c.s.snapshot_id);assert.equal(p.zone_id,c.s.zone_id);assert.equal(p.revision,c.s.revision);
 assert.equal(app.historyProjections.status,'provided');assert.equal(app.historyProjections.entries.length,historyCount);
 const hist=app.historyProjections.entries.find(x=>x.request_id===q.history.request_id),hv=hist.result;
 assert.equal(hv.points.length,2);assert.deepEqual(hv.points.map(x=>x.value),[0,17]);assert.equal(hv.gaps.length,1);assert.equal(hv.last_recorded_point.value,17);
 assert.equal(hv.current_report.status,'reported_numeric');assert.equal(hv.current_report.report.numeric,0);
 assert.deepEqual(hv.current_report.report,p.members.find(x=>x.id===c.luxMember.member_id));
 assert.equal(app.templateOffers.entries.length,1);
 const to=app.templateOffers.entries[0];assert.equal(to.request_id,q.template.request_id);assert.equal(to.status,'projected');assert.equal(to.result.reason,'DESCRIPTIVE_TEMPLATE_OFFERED');
 assert.ok(to.result.proposal.metadata_only);assert.equal(to.result.proposal.optional_references[0].report_member_id,c.luxMember.member_id);
 assert.equal(app.nativeInventories.entries.length,1);
 const ni=app.nativeInventories.entries[0].result;assert.equal(ni.scripts.length,1);assert.equal(ni.scripts[0].native.reported_state,'unknown');assert.equal(ni.scripts[0].reported_state_status,'unknown');
 assert.equal(ni.scenes.length,1);assert.equal(ni.automations.length,1);
 const mod=view.moduleViews.find(x=>x.scope.module_id===c.luxModule);
 assert.strictEqual(ni.automations[0].rule_links[0].graphProjection,mod.ruleProjection);
 assert.strictEqual(ni.automations[0].rule_links[0].rule,mod.ruleProjection.rules.find(r=>r.rule_id===q.rule.rule_id));
 assert.equal(app.styxContext.status,'projected');assert.deepEqual(app.styxContext.scope,mod.scope);
 if(docs){assert.deepEqual(app.styxContext.result.document_knowledge.references,q.refs);assert.equal(app.styxContext.result.document_knowledge.references[0].declared_validity,'conflict');}
 else assert.equal(own(app.styxContext.result,'document_knowledge'),false);
 const z=app.houseState.zones.find(x=>x.zone_id===c.s.zone_id);
 if(profile){assert.deepEqual(z.selected_profile,{status:'selected',reason:'EXPLICIT_PROFILE_SELECTED',profile_id:q.pro.selection.profile_id,label:q.pro.selection.label,media_member_id:c.mediaMember.member_id});}
 else assert.equal(own(z,'selected_profile'),false);
 assert.equal(p.memberships.length,c.members.length);assert.equal(out.device_content_status,'included');assert.equal(out.helper_metadata_status.status,'included');
 assert.deepEqual(out.assembly.preview.placements.map(x=>x.id),['hero','devices']);
 assert.equal(cls(view.element,'ps-module-detail__module').length,c.def.module_ids.length);assert.equal(cls(view.element,'ps-native-helper-meta').length,1);
 assert.equal(cls(view.element,'ps-module-detail__rule-references').length,view.moduleViews.filter(x=>x.ruleProjection!==null).length);
 assert.equal(p.presence_anchor_report.report.state,'off');assert.ok(!p.members.some(m=>m.id===p.presence_anchor_report.id));
 const dev=out.assembly.preview.placements[1].content,kind=cls(dev,'ps-device-inventory__camera-preview-kind');assert.equal(kind.length,1);
 assert.equal(kind[0].textContent,'Vorschauart: '+(c.preview.preview_kind==='still'?'Standbild gemeldet':'unbekannt'));
 assert.equal(cls(dev,'ps-device-inventory__camera-captured-at').length,1);
 assert.equal(cls(dev,'ps-device-inventory__camera-captured-at')[0].textContent,'Aufnahmezeit: '+(c.preview.captured_at===null?'unbekannt':c.preview.captured_at+' (gemeldet)'));
 assert.ok(cls(dev,'ps-device-inventory__camera-reported-at')[0].textContent.includes(c.preview.reported_at));assert.ok(cls(dev,'ps-device-inventory__camera-fetched-at')[0].textContent.includes(c.preview.fetched_at));
 assert.ok(cls(dev,'ps-device-inventory__camera-preview-limit')[0].textContent.includes('kein Nachweis'));
 assert.equal(walk(dev).filter(e=>['img','video','iframe','button','a'].includes(e.tagName)).length,0);
 return view;
}

export function registerIndependentSelectedStockAppRequests({oldVertical,vertical,create,prepareAliases,plan,w04}){
 const mk=(opt={})=>contextFixture(w04,prepareAliases,opt);
 function direct(fn,ctx,input){
  const d=makeDocument(),calls=[],plans=[];
  const result=fn(d,input,{plan(surface,decl){plans.push([surface,decl]);return plan(surface,decl);},
   stockSnapshotText(member){assert.ok(ctx.members.includes(member));calls.push(member);return 'Original '+member.id+' '+String(member.state);}});
  assert.equal(result.assembly.element.parentNode,null);assert.equal(plans.length,1);return {result,calls,d};
 }
 function setup(){
  const f=makePane(),calls=[],plans=[],controller=create(f.owner,f.pane,{view_id:'selected-stock-zone-pane',
   plan(surface,declarations){plans.push([surface,declarations]);return plan(surface,declarations);},
   stockSnapshotText(member){calls.push(member);return 'Original '+member.id+' '+String(member.state);}});
  return {...f,calls,plans,controller,snap:()=>counts(f,calls,plans)};
 }
 const choose=(f,g,c)=>f.controller.select({generation:g,context:c.context});
 const send=(f,g,c,input,target)=>f.controller.deliver({generation:g,context:c.context,input,...(target===undefined?{}:{focusReturnTarget:target})});
 function successful(f,reply,c,q,old,opts){
  assert.equal(reply.status,'mounted');const out=reply.result,view=checkOptions(out,c,q,opts);
  assert.strictEqual(out.assembly.element.parentNode,f.pane);assert.deepEqual(f.pane.children,[out.assembly.element]);assert.equal(old.parentNode,null);samePrior(f,out.assembly.element);
  return view;
 }
 function noWork(f,before,old,focus){assert.deepEqual(f.snap(),before);samePrior(f,old);assert.strictEqual(f.document.activeElement,focus);}
 test('R1 final selected pane absent/empty appRequests exact previous V8 original output and DOM; optional full same App mounted only once',()=>{
  const a=mk(),b=mk(),c=mk();
  const old=direct(oldVertical,a,a.input),now=direct(vertical,b,b.input),empty=direct(vertical,c,{...c.input,appRequests:{}});
  for(const x of [now,empty]){
   assert.deepEqual(x.result.appView.houseState,old.result.appView.houseState);
   for(const k of ['historyProjections','templateOffers','nativeInventories','styxContext'])assert.deepEqual(x.result.appView[k],old.result.appView[k]);
   assert.deepEqual(x.result.appView.zoneViews[0].projection,old.result.appView.zoneViews[0].projection);
   assert.deepEqual(x.result.helper_metadata_status,old.result.helper_metadata_status);assert.equal(x.result.device_content_status,old.result.device_content_status);
   assert.deepEqual(tree(x.result.assembly.element),tree(old.result.assembly.element));assert.deepEqual(x.calls.map(x=>x.id),old.calls.map(x=>x.id));
  }
  const f=setup(),q=appRequestsFor(b),focus=f.document.activeElement;
  choose(f,1,b);const reply=send(f,1,b,{...b.input,appRequests:q.requests});
  successful(f,reply,b,q,f.old);assert.equal(f.plans.length,1);assert.equal(f.pane.replacements.length,1);
  assert.ok(f.calls.length>0&&f.calls.every(m=>b.members.includes(m)));assert.strictEqual(f.document.activeElement,focus);assert.deepEqual(f.document.focusCalls,[]);
 });
 test('R2 explicit same-snapshot supplied subset across A→B→A, A history bound to actual retained other view, stale previous selection has no work',()=>{
  const f=setup(),a=mk({variant:'A',revision:7,snapshot:'fict-same-snapshot'}),b=mk({variant:'B',revision:'7',snapshot:'fict-same-snapshot'});
  const qa=appRequestsFor(a),qb=appRequestsFor(b);
  choose(f,10,a);const first=send(f,10,a,{...a.input,appRequests:qa.requests}),aView=successful(f,first,a,qa,f.old),oldA=first.result.assembly.element;
  const before=f.snap(),focus=f.document.activeElement;choose(f,11,b);noWork(f,before,oldA,focus);
  const stale=f.controller.deliver({generation:10,context:a.context,input:{...a.input,appRequests:qa.requests}});
  assert.equal(stale.status,'ignored-stale');noWork(f,before,oldA,focus);
  // Current B without an expressly supplied A view cannot borrow A's history.
  assert.throws(()=>send(f,11,b,{...b.input,appRequests:{...qb.requests,historyRequests:[...qb.requests.historyRequests,qa.history]}}),TypeError);
  samePrior(f,oldA);assert.equal(f.pane.replacements.length,1);assert.equal(f.plans.length,1);assert.strictEqual(f.document.activeElement,focus);
  const inputB={...b.input,otherZoneViews:[aView],appRequests:{...qb.requests,historyRequests:[qb.history,qa.history]}};
  const mounted=send(f,11,b,inputB),bView=successful(f,mounted,b,qb,oldA,{historyCount:2,coverage:'supplied_zone_subset'});
  assert.strictEqual(mounted.result.appView.zoneViews[1],aView);
  const aHistory=mounted.result.appView.historyProjections.entries.find(x=>x.request_id===qa.history.request_id);
  assert.deepEqual(aHistory.result.current_report.report,aView.projection.members.find(x=>x.id===a.luxMember.member_id));
  assert.equal(aHistory.result.last_recorded_point.value,17);
  assert.strictEqual(aView.element.parentNode,oldA);assert.equal(oldA.parentNode,null);
  assert.equal(mounted.result.appView.houseState.zones.find(z=>z.zone_id===a.s.zone_id).selected_profile.status,'not_supplied');
  assert.equal(mounted.result.appView.styxContext.scope.zone_id,b.s.zone_id);assert.notStrictEqual(aView,bView);
  const oldB=mounted.result.assembly.element;choose(f,12,a);const bCount=f.snap();
  const oldPayload=send(f,11,b,inputB);assert.equal(oldPayload.status,'ignored-stale');noWork(f,bCount,oldB,focus);
  // Explicit current A keeps native context, but B document provenance is
  // separately neutral in the genuine current Styx projection.
  const neutralDocs={...qa.requests,styxSelection:{scope:qa.requests.styxSelection.scope,documentRequest:qb.requests.styxSelection.documentRequest}};
  const final=send(f,12,a,{...a.input,appRequests:neutralDocs});
  assert.equal(final.status,'mounted');const ap=final.result.appView;assert.equal(ap.zoneViews.length,1);
  assert.equal(ap.styxContext.scope.zone_id,a.s.zone_id);assert.deepEqual(ap.styxContext.result.document_knowledge.references,[]);
  assert.equal(ap.styxContext.result.document_knowledge.status,'unknown');assert.equal(ap.styxContext.result.document_knowledge.reason,'document_scope_mismatch');
  assert.equal(ap.historyProjections.entries.length,1);assert.equal(ap.nativeInventories.entries.length,1);assert.equal(final.result.device_content_status,'included');assert.equal(final.result.helper_metadata_status.status,'included');
  assert.strictEqual(final.result.assembly.element.parentNode,f.pane);assert.equal(oldB.parentNode,null);assert.equal(f.pane.replacements.length,3);assert.equal(f.plans.length,3);
  assert.strictEqual(f.document.activeElement,focus);assert.deepEqual(f.document.focusCalls,[]);
 });
 test('R3 unknown or overriding closed appRequests input fails before any detached work; invalid actual App request never replaces existing pane; latest retry focus explicit once',()=>{
  const f=setup(),a=mk(),q=appRequestsFor(a),base=f.snap();choose(f,20,a);noWork(f,base,f.old,f.focusTarget);
  for(const requests of [{snapshot_id:'foreign-snapshot'},{zoneViews:[]},{unrecognized:true},null,[],{...q.requests,snapshot_id:a.s.snapshot_id}]){
   const b=f.snap(),old=f.pane.children[0],focus=f.document.activeElement;
   assert.throws(()=>send(f,20,a,{...a.input,appRequests:requests}),TypeError);noWork(f,b,old,focus);
  }
  const wrongOuter={...a.input,appRequest:q.requests},b=f.snap(),old=f.old;
  const held=send(f,20,a,wrongOuter);assert.equal(held.status,'held');assert.equal(held.reason,'SELECTED_STOCK_INPUT_INVALID');noWork(f,b,old,f.focusTarget);
  const badInner={...q.requests,historyRequests:[{...q.history,context:{...q.history.context,scope:{...q.history.context.scope,snapshot_id:'stale-scope'}}}]};
  assert.throws(()=>send(f,20,a,{...a.input,appRequests:badInner}),TypeError);samePrior(f,old);assert.equal(f.pane.replacements.length,0);assert.equal(f.plans.length,0);
  f.document.activeElement=old;
  const reply=send(f,20,a,{...a.input,appRequests:q.requests},f.focusTarget);
  successful(f,reply,a,q,old);assert.equal(f.pane.replacements.length,1);assert.equal(f.plans.length,1);assert.deepEqual(f.document.focusCalls,[{target:f.focusTarget,options:{preventScroll:true}}]);
  assert.strictEqual(f.document.activeElement,f.focusTarget);
  const c=f.snap(),prior=f.pane.children[0],dup=send(f,20,a,{...a.input,appRequests:q.requests});
  assert.equal(dup.status,'ignored-duplicate');noWork(f,c,prior,f.focusTarget);
 });
 test('R4 actual A→B→A same snapshot: explicit shared membership, local missing report, native typed disclosure and helper context stay distinct',()=>{
  const f=setup(),a=mk({variant:'A',revision:7,snapshot:'fictive-shared-disclosure-snapshot'}),
   b=mk({variant:'B',revision:'7',snapshot:a.s.snapshot_id,mediaMissing:true,timeoutUnknown:true});
  const focus=f.document.activeElement,mid=a.mediaMember.member_id,entity=a.mediaMember.entity_id;
  assert.equal(mid,b.mediaMember.member_id);assert.equal(entity,b.mediaMember.entity_id);
  const aMember=a.members.find(m=>m.id===entity),bMember=b.members.find(m=>m.id===entity);
  assert.equal(aMember.state,'playing');assert.equal(own(bMember,'state'),false);
  assert.ok(aMember!==bMember&&a.def.memberships.some(m=>m.member_id===mid)&&b.def.memberships.some(m=>m.member_id===mid));
  const one=rows=>{assert.equal(rows.length,1);return rows[0];};
  const attr=(root,key,val)=>walk(root).filter(e=>e.getAttribute(key)===val);
  const label=c=>'Fiktiver gemeinsamer Player · '+c.s.zone_id;
  function localInput(c){
   const mediaMetadata={snapshot_id:c.s.snapshot_id,member_id:c.mediaMember.member_id,entity_id:c.mediaMember.entity_id,
    device_id:null,device_label:null,domain:'media_player',device_class:null,label:label(c),aliases:[],original_target:null};
   return {...c.input,deviceContent:{...c.input.deviceContent,entity_metadata:[...c.input.deviceContent.entity_metadata,mediaMetadata]}};
  }
  const ai=localInput(a),bi=localInput(b);
  const typed=v=>[typeof v,Object.is(v,-0)?'-0':String(v)];
  const idOf=binding=>binding.binding_kind==='rule'?binding.rule_id:binding.helper_id;
  const revOf=binding=>binding.binding_kind==='rule'?typed(binding.rule_revision):
   own(binding,'helper_revision')?typed(binding.helper_revision):['absent'];
  const keyOf=(s,role,binding,field=null)=>JSON.stringify(['pilotsuite.parameter-disclosure/1',
   field===null?'parameter-binding':'parameter-field',s.zone_id,typed(s.revision),s.module_id,role,binding.binding_kind,idOf(binding),revOf(binding),
   ...(field===null?[]:[field])]);
  function verifyDeclaredKeys(view,c){
   const expected=new Map();
   for(const raw of c.input.companions.parameterInputs){
    const module=one(view.moduleViews.filter(m=>m.scope.module_id===raw.scope.module_id));
    assert.deepEqual(module.scope,raw.scope);
    const projected=module.parameterProjections[raw.module_role];
    assert.deepEqual(projected.scope,raw.scope);assert.equal(projected.module_role,raw.module_role);
    assert.equal(projected.bindings.length,raw.bindings.length);
    for(const binding of raw.bindings){
     const bound=one(projected.bindings.filter(x=>x.binding_kind===binding.binding_kind&&idOf(x)===idOf(binding)));
     assert.deepEqual(revOf(bound),revOf(binding));
     if(binding.binding_kind==='rule'&&module.ruleProjection!==null){
      const graph=one(module.ruleProjection.rules.filter(rule=>rule.rule_id===binding.rule_id));
      assert.strictEqual(graph.rule_revision,binding.rule_revision);
     }
     expected.set(keyOf(raw.scope,raw.module_role,binding),{kind:'parameter-binding',binding});
     assert.deepEqual(bound.parameters.map(p=>p.parameter_id).sort(),binding.parameters.map(p=>p.parameter_id).sort());
     for(const field of binding.parameters){
      const parameter=one(bound.parameters.filter(p=>p.parameter_id===field.parameter_id));
      if(field.parameter_id==='configured-timeout'){
       assert.equal(parameter.status,'konfiguriert');assert.equal(parameter.value,5);assert.equal(parameter.unit,'min');
      }
      expected.set(keyOf(raw.scope,raw.module_role,binding,field.parameter_id),{kind:'parameter-field',binding,field:field.parameter_id});
     }
    }
   }
   const actual=walk(view.element).filter(e=>e.getAttribute('data-disclosure-key')!==null);
   assert.ok(expected.size>0);assert.equal(actual.length,expected.size);
   assert.equal(new Set(actual.map(e=>e.getAttribute('data-disclosure-key'))).size,expected.size);
   for(const element of actual){
    const key=element.getAttribute('data-disclosure-key'),descriptor=expected.get(key);
    assert.ok(descriptor,'Key must derive from supplied native declaration and typed scope');
    assert.equal(element.tagName,'details');assert.equal(element.getAttribute('data-detail-kind'),descriptor.kind);
    assert.equal(element.getAttribute('open'),null);
    if(descriptor.kind==='parameter-binding')assert.equal(element.parentNode.getAttribute('data-binding-kind'),descriptor.binding.binding_kind);
    else assert.equal(element.parentNode.getAttribute('data-parameter-id'),descriptor.field);
   }
   return [...expected.keys()].sort();
  }
  function verifyHelper(view,c,unknown){
   const helper=one(cls(view.element,'ps-native-helper-meta'));
   assert.equal(helper.getAttribute('data-zone-id'),c.s.zone_id);assert.equal(helper.getAttribute('data-revision'),String(c.s.revision));
   assert.equal(helper.getAttribute('data-revision-type'),typeof c.s.revision);assert.equal(helper.getAttribute('data-snapshot-id'),c.s.snapshot_id);
   const link=w04.fixture_asserted_links.timer_start,timeout=one(attr(helper,'data-helper-id',link.duration_helper_entity_id));
   const timer=one(attr(helper,'data-helper-id',link.timer_entity_id));
   assert.equal(one(attr(timeout,'data-helper-field','own_unit')).textContent,'min');
   assert.equal(one(attr(timeout,'data-helper-field','max')).textContent,'30');
   assert.equal(one(attr(timer,'data-helper-field','timer_state')).textContent,'idle');
   assert.equal(one(attr(timer,'data-helper-field','reported_duration')).textContent,'00:03:00');
   const captions=cls(timeout,'ps-native-helper-meta__report-status');
   if(unknown){const cap=one(captions);assert.equal(cap.getAttribute('data-helper-report-status'),'unknown');
    assert.equal(cap.textContent,'Vorhandener Helferbezug · native Meldung unbekannt');}
   else assert.equal(captions.length,0);
   const row=one(attr(view.element,'data-parameter-id','configured-timeout'));
   assert.equal(one(cls(row,'ps-module-detail__parameter-value')).textContent,'5');
  }
  function verifyMounted(reply,c,previous,retained,reportExpected,earlierCallCount){
   assert.equal(reply.status,'mounted');const out=reply.result,view=out.appView.zoneViews[0],p=view.projection;
   assert.equal(out.status,'assembled');assert.equal(out.coverage,retained.length?'supplied_zone_subset':'selected_zone_only');
   assert.equal(out.appView.snapshot_id,c.s.snapshot_id);assert.equal(p.zone_id,c.s.zone_id);
   assert.strictEqual(p.revision,c.s.revision);assert.equal(p.snapshot_id,c.s.snapshot_id);
   assert.strictEqual(out.assembly.preview.view,view);assert.strictEqual(view.element.parentNode,out.assembly.element);
   assert.deepEqual(out.appView.zoneViews.slice(1),retained);retained.forEach((v,i)=>assert.strictEqual(out.appView.zoneViews[i+1],v));
   assert.equal(out.device_content_status,'included');assert.equal(out.helper_metadata_status.status,'included');
   assert.strictEqual(out.assembly.element.parentNode,f.pane);assert.equal(previous.parentNode,null);samePrior(f,out.assembly.element);
   const devices=one(out.assembly.preview.placements.filter(slot=>slot.id==='devices')).content;
   const rows=cls(devices,'ps-device-inventory__member-row');
   assert.equal(rows.length,p.memberships.length);assert.equal(new Set(rows.map(r=>r.getAttribute('data-member-id'))).size,rows.length);
   const row=one(attr(devices,'data-member-id',mid));
   assert.equal(one(cls(row,'ps-device-inventory__member-title')).textContent,label(c));
   const localRecord=p.members.find(m=>m.id===mid)??null,calls=f.calls.slice(earlierCallCount);
   assert.ok(calls.every(member=>c.members.includes(member)),'same local Stock object only');
   const reports=cls(row,'ps-device-inventory__report-value');
   if(reportExpected){
    assert.equal(localRecord.state,'playing');assert.equal(row.getAttribute('data-report-status'),'supplied');
    assert.equal(one(reports).textContent,'Original '+entity+' playing');assert.ok(calls.includes(c.members.find(m=>m.id===entity)));
   }else{
    assert.equal(localRecord,null);assert.equal(row.getAttribute('data-report-status'),'not_supplied');
    assert.equal(reports.length,0);assert.ok(!calls.includes(c.members.find(m=>m.id===entity)));
   }
   const supplied=[p,...retained.map(v=>v.projection)],pool=out.appView.houseState.members,canon=one(pool.filter(m=>m.id===mid));
   const expectedMemberships=supplied.filter(z=>z.memberships.some(m=>m.id===mid));
   assert.equal(canon.memberships.length,expectedMemberships.length);
   for(const z of expectedMemberships){
    const membership=one(canon.memberships.filter(m=>m.zone_id===z.zone_id));
    assert.strictEqual(membership.revision,z.revision);assert.equal(membership.report_supplied,z.members.some(m=>m.id===mid));
   }
   assert.deepEqual(canon.report.supplied_in_zone_ids,[a.s.zone_id]);assert.equal(canon.report.status,'consistent_supplied');
   assert.equal(canon.report.value.state,'playing');
   // A global report is never local content. Every badge must carry its own
   // exact explicit membership relation in this supplied App subset.
   const expectedShared=new Map();
   for(const local of p.memberships){
    const count=supplied.filter(z=>z.memberships.some(m=>m.id===local.id)).length;
    if(count>1)expectedShared.set(local.id,count);
   }
   const allBadges=cls(devices,'ps-device-inventory__shared-zones');assert.equal(allBadges.length,expectedShared.size);
   for(const [member,count] of expectedShared){
    const actual=one(attr(devices,'data-member-id',member)),badge=one(cls(actual,'ps-device-inventory__shared-zones'));
    assert.strictEqual(badge.parentNode,one(cls(actual,'ps-device-inventory__member-summary')));
    assert.equal(badge.getAttribute('data-zone-membership-count'),String(count));
    assert.equal(badge.textContent,'In mehreren Zonen genutzt · '+count+' ausdrücklich zugeordnete Zonen in dieser Ansicht; kein Nachweis aktueller Nutzung.');
   }
   assert.equal(cls(row,'ps-device-inventory__shared-zones').length,retained.length?1:0);
   const keys=verifyDeclaredKeys(view,c);verifyHelper(view,c,!reportExpected);
   return {out,view,keys};
  }
  function ignored(g,c,input,status){
   const before=f.snap(),old=f.pane.children[0];assert.equal(send(f,g,c,input).status,status);noWork(f,before,old,focus);
  }
  const base=f.snap();assert.equal(choose(f,110,a).status,'selected');noWork(f,base,f.old,focus);
  const first=verifyMounted(send(f,110,a,ai),a,f.old,[],true,0),oldA=first.out.assembly.element;
  const priorATree=tree(first.view.element),beforeB=f.snap();assert.equal(choose(f,111,b).status,'selected');noWork(f,beforeB,oldA,focus);
  ignored(110,a,ai,'ignored-stale');ignored(111,a,ai,'ignored-context');
  const currentB={...bi,otherZoneViews:[first.view]},callStartB=f.calls.length;
  const second=verifyMounted(send(f,111,b,currentB),b,oldA,[first.view],false,callStartB),oldB=second.out.assembly.element;
  assert.deepEqual(tree(first.view.element),priorATree);
  assert.equal(oldA.parentNode,null);assert.ok(second.keys.every(key=>!first.keys.includes(key)));
  const priorBTree=tree(second.view.element),beforeA=f.snap();assert.equal(choose(f,112,a).status,'selected');noWork(f,beforeA,oldB,focus);
  ignored(111,b,currentB,'ignored-stale');ignored(112,b,currentB,'ignored-context');
  const currentA={...ai,otherZoneViews:[second.view]},callStartA=f.calls.length;
  const last=verifyMounted(send(f,112,a,currentA),a,oldB,[second.view],true,callStartA);
  assert.deepEqual(last.keys,first.keys);assert.deepEqual(tree(second.view.element),priorBTree);
  assert.equal(oldB.parentNode,null);assert.equal(f.pane.replacements.length,3);assert.equal(f.plans.length,3);
  assert.strictEqual(f.document.activeElement,focus);assert.deepEqual(f.document.focusCalls,[]);
  ignored(112,a,currentA,'ignored-duplicate');ignored(111,b,currentB,'ignored-stale');
 });
}

// Synthetic fixture helpers reused by the ordinary presentation-root tests.
export {contextFixture as makeStockPresentationFixture,makeDocument as makeStockPresentationDocument};
