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
function contextFixture(w04,prepareAliases,{variant='A',revision='rev-A',snapshot='snap-A',surface='settings',slot='hero',view='selected-stock-zone-pane'}={}){
 const s={anchor:'binary_sensor.fictional_review_anchor_'+variant.toLowerCase(),tag:'fictional-review-label-'+variant,zone_id:'fictional-review-zone-'+variant,revision,snapshot_id:snapshot};
 const def=structuredClone(w04.zone_definition),scope=w04.scope;
 function remap(o){
  if(Array.isArray(o)){o.forEach(remap);return;}
  if(o&&typeof o==='object'){if(own(o,'zone_id')&&o.zone_id===scope.zone_id)o.zone_id=s.zone_id;if(own(o,'revision')&&o.revision===scope.revision)o.revision=s.revision;if(own(o,'snapshot_id')&&o.snapshot_id===scope.snapshot_id)o.snapshot_id=s.snapshot_id;Object.values(o).forEach(remap);}
 }
 remap(def);
 const raw=structuredClone(w04.native_snapshot.records);remap(raw);
 const t=structuredClone(w04.fixture_asserted_links.timer_start);remap(t);
 const n=t.duration_helper_entity_id;
 for(const [i,row] of raw.entries()){row.source_id='native-fict-source-'+variant+'-'+i;row.reported_at='2035-02-01T10:0'+i+':00Z';if(row.entity.entity_id===n)row.entity.attributes={...row.entity.attributes,min:0,max:30,step:1};}
 const light=w04.fixture_asserted_links.lights[0].light_entity_id;
 raw.push({snapshot_id:s.snapshot_id,entity:{entity_id:light,state:'off'},brightnessPct:0,source_id:'light-source-'+variant,reported_at:'2035-02-01T10:10:00Z'},{snapshot_id:s.snapshot_id,entity:{entity_id:'binary_sensor.example_nested_motion',state:'on'},source_id:'motion-source-'+variant,reported_at:'2035-02-01T10:11:00Z'});
 const members=def.memberships.map(a=>{const x={id:a.entity_id,name:'Gleicher fiktiver Titel'},r=raw.find(b=>b.entity.entity_id===a.entity_id);if(r){x.state=r.entity.state;if(own(r.entity.attributes??{},'unit_of_measurement'))x.unit=r.entity.attributes.unit_of_measurement;for(const k of ['numeric','brightnessPct'])if(own(r,k))x[k]=r[k];}return x;});
 const stock_zone={id:s.anchor,tag:s.tag,name:'Fiktive Zone '+variant,presence:'on',members};
 const stock_projection={status:'current',zones:[stock_zone],selected:{anchor:s.anchor,tag:s.tag,member:members.at(-1)}};
 const reg=def.memberships.map((m,i)=>({id:(i+512).toString(16).padStart(32,'0'),entity_id:m.entity_id,labels:[s.tag],hidden_by:null,disabled_by:null}));
 const anchor={id:'ffffffffffffffffffffffffffffffbb',entity_id:s.anchor,labels:[s.tag,'fict-habitus'],hidden_by:null,disabled_by:null};
 const preparation=prepareAliases({stock_projection,stock_snapshot_id:s.snapshot_id,scope:s,registry:{snapshot_id:s.snapshot_id,labels:[{label_id:s.tag}],entities:[anchor,...reg]},zone_mappings:[{zone_id:s.zone_id,label_id:s.tag}],alias_policy:{fallback:null,persisted:def.memberships.map((m,i)=>({registry_id:reg[i].id,member_id:m.member_id}))}});
 assert.equal(preparation.status,'prepared');
 const native_observations={scope:s,records:raw.map(record=>({member_id:def.memberships.find(m=>m.entity_id===record.entity.entity_id).member_id,record}))};
 const presenceAnchor={scope:s,anchor_registry_row:anchor,alias:{member_id:'registry:'+anchor.id,entity_id:s.anchor},record:{snapshot_id:s.snapshot_id,entity:{entity_id:s.anchor,state:'off'},source_id:'report-only-anchor-'+variant,reported_at:'2035-02-01T10:12:00Z'}};
 const stockInput={stock_projection,scope:s,member_aliases:def.memberships,module_ids:def.module_ids,assignments:def.assignments,native_observations};
 const scopeAliasInput={preparation,module_ids:def.module_ids,assignments:def.assignments,native_observations,presenceAnchor};
 const companions=structuredClone({ruleInputs:w04.ruleInputs,parameterInputs:w04.parameterInputs});remap(companions);
 const helperMetadata=[{scope:t.scope,module_role:companions.parameterInputs[0].module_role,references:[{rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.duration_reference_parameter_id,helper_id:t.duration_helper_entity_id,helper_kind:'input_number',own_unit:'min'},{rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.target_reference_parameter_id,helper_id:t.timer_entity_id,helper_kind:'timer',own_unit:null}],nativeSnapshot:{snapshot_id:s.snapshot_id,records:raw}}];
 const input={companions,scopeAliasInput,layout:{surface,slot_id:slot},...(surface==='settings'&&slot!=='devices'?{deviceContent:{}}:{}),helperMetadata};
 const context={view_id:view,...s,surface,slot_id:slot};
 return {s,context,input,stockInput,members,stock_zone,raw,def};
}

export function registerIndependentSelectedStockPaneLifecycle({create,prepareAliases,plan,w04,expectDesignSummary=false}){
 const VIEW='selected-stock-zone-pane',mk=(opt={})=>contextFixture(w04,prepareAliases,{view:VIEW,...opt});
 const cls=(e,k)=>walk(e).filter(x=>x.className.split(' ').includes(k));
 function setup(){
  const f=makePane(),calls=[],plans=[];let formatHook=null,planHook=null;
  const controller=create(f.owner,f.pane,{view_id:VIEW,plan(surface,declarations){plans.push([surface,declarations]);if(planHook)planHook();return plan(surface,declarations);},
   stockSnapshotText(member){calls.push(member);if(formatHook)formatHook(member);return 'Original '+member.id+' '+String(member.state);}});
  const snap=()=>counts(f,calls,plans);
  return {...f,calls,plans,controller,snap,formatHook(fn){formatHook=fn;},planHook(fn){planHook=fn;}};
 }
 function select(f,g,context){return f.controller.select({generation:g,context});}
 function deliver(f,g,context,input,target=undefined){return f.controller.deliver({generation:g,context,input,...(target===undefined?{}:{focusReturnTarget:target})});}
 function noWork(f,before,prior,focus=f.document.activeElement){
  assert.deepEqual(f.snap(),before);samePrior(f,prior);assert.strictEqual(f.document.activeElement,focus);
 }
 function status(f,g,c,input,want,reason){
  const before=f.snap(),prior=f.pane.children[0],focus=f.document.activeElement,result=deliver(f,g,c,input);
  assert.equal(result.status,want);if(reason!==undefined)assert.equal(result.reason,reason);noWork(f,before,prior,focus);return result;
 }
 function mounted(f,response,c,old){
  assert.equal(response.status,'mounted');const result=response.result,view=result.appView.zoneViews[0],p=view.projection;
  assert.equal(result.appView.zoneViews.length,1);assert.strictEqual(result.assembly.preview.view,view);
  assert.strictEqual(result.assembly.element.parentNode,f.pane);assert.deepEqual(f.pane.children,[result.assembly.element]);
  assert.strictEqual(view.element.parentNode,result.assembly.element);assert.equal(old.parentNode,null);
  assert.equal(p.zone_id,c.context.zone_id);assert.equal(p.revision,c.context.revision);assert.equal(p.snapshot_id,c.context.snapshot_id);
  assert.equal(result.device_content_status,'included');assert.equal(result.helper_metadata_status.status,'included');
  assert.deepEqual(result.assembly.preview.placements.map(x=>x.id),['hero','devices']);
  assert.deepEqual(view.moduleViews.map(x=>x.scope.module_id).sort(),c.def.module_ids.slice().sort());
  assert.equal(cls(view.element,'ps-module-detail__module').length,c.def.module_ids.length);
  assert.equal(cls(view.element,'ps-module-detail__rule-references').length,view.moduleViews.filter(x=>x.ruleProjection!==null).length);
  assert.equal(cls(view.element,'ps-native-helper-meta').length,1);
  assert.equal(p.memberships.length,c.members.length);assert.equal(result.appView.houseState.members.length,c.members.length);
  assert.equal(cls(result.assembly.element,'ps-module-detail').length,1);
  assert.ok(result.assembly.preview.placements[1].content.getAttribute('data-inventory-status')==='supplied');
  assert.strictEqual(f.pane.replacements.at(-1)[0],result.assembly.element);
  samePrior(f,result.assembly.element);return result;
 }
 test('L1 explicit A→B→A with same existing owner/pane, old A token cannot remount even identical opaque scope; current one actual vertical assembly',()=>{
  const f=setup(),a=mk({variant:'A',revision:7,snapshot:'opaque-new-letter-Z'}),b=mk({variant:'B',revision:'7',snapshot:'opaque-old-letter-A'});
  const original=f.old,focus=f.document.activeElement;
  status(f,0,a.context,a.input,'ignored-stale');
  const start=f.snap();assert.equal(select(f,10,a.context).status,'selected');noWork(f,start,original,focus);
  const oldA=mounted(f,deliver(f,10,a.context,a.input),a,original),callsA=f.calls.slice();assert.ok(callsA.length>0&&callsA.every(x=>a.members.includes(x)));
  status(f,10,a.context,a.input,'ignored-duplicate');status(f,9,a.context,null,'ignored-stale');
  const Bprev=f.pane.children[0],afterA=f.snap();assert.equal(select(f,11,b.context).status,'selected');noWork(f,afterA,Bprev,focus);
  status(f,10,a.context,a.input,'ignored-stale');status(f,11,a.context,a.input,'ignored-context');
  const manual={...b.input,stockInput:b.stockInput};delete manual.scopeAliasInput;
  const B=mounted(f,deliver(f,11,b.context,manual),b,Bprev);assert.equal(Object.hasOwn(B.appView.zoneViews[0].projection,'presence_anchor_report'),false);
  assert.ok(f.calls.slice(callsA.length).every(x=>b.members.includes(x)));
  const prevB=B.assembly.element;assert.equal(select(f,12,a.context).status,'selected');
  status(f,10,a.context,a.input,'ignored-stale');status(f,13,a.context,a.input,'ignored-stale');status(f,12,b.context,b.input,'ignored-context');
  const again=mounted(f,deliver(f,12,a.context,a.input),a,prevB);
  assert.notStrictEqual(again.assembly.element,oldA.assembly.element);assert.equal(f.pane.replacements.length,3);assert.equal(f.plans.length,3);
  assert.equal(select(f,12,a.context).status,'unchanged');status(f,12,a.context,a.input,'ignored-duplicate');
  assert.strictEqual(f.document.activeElement,focus);assert.deepEqual(f.document.focusCalls,[]);
 });
 test('L2 stale scope and malformed input pre-work, ordinary value mismatch returns original held result then current same generation retry',()=>{
  const f=setup(),a=mk({revision:7}),b=mk({variant:'B',revision:'7'});select(f,20,a.context);
  const first=mounted(f,deliver(f,20,a.context,a.input),a,f.old),prior=first.assembly.element;
  select(f,21,a.context);
  status(f,19,a.context,null,'ignored-stale');status(f,22,a.context,null,'ignored-stale');
  for(const [k,v] of [['anchor','binary_sensor.foreign_anchor'],['tag','other-tag'],['zone_id','different-zone'],['revision','7'],['snapshot_id','different-snapshot'],['surface','zone'],['slot_id','guide'],['view_id','other-view']])status(f,21,{...a.context,[k]:v},a.input,'ignored-context');
  status(f,21,a.context,b.input,'held','SELECTED_STOCK_CONTEXT_MISMATCH');
  status(f,21,a.context,{...a.input,layout:{surface:'settings',slot_id:'guide'}},'held','SELECTED_STOCK_CONTEXT_MISMATCH');
  status(f,21,a.context,null,'held','SELECTED_STOCK_INPUT_NOT_SUPPLIED');
  const bad={...a.input,scopeAliasInput:{...a.input.scopeAliasInput,native_observations:{...a.input.scopeAliasInput.native_observations,
    records:a.input.scopeAliasInput.native_observations.records.map((r,i)=>i===0?{...r,record:{...r.record,numeric:0}}:r)}}};
  const held=status(f,21,a.context,bad,'held','STOCK_NATIVE_OBSERVATION_MISMATCH');assert.equal(held.result.status,'hold');assert.equal(held.result.appView,null);assert.equal(held.result.assembly,null);
  assert.strictEqual(f.pane.children[0],prior);
  mounted(f,deliver(f,21,a.context,a.input),a,prior);assert.equal(f.pane.replacements.length,2);
  assert.equal(select(f,22,null).status,'inactive');status(f,22,a.context,a.input,'ignored-inactive');status(f,21,a.context,a.input,'ignored-stale');
 });
 test('L3 explicit focus return only: active old descendant without valid external target leaves pane, real return one preventScroll then replacement',()=>{
  const f=setup(),a=mk();select(f,1,a.context);
  f.document.activeElement=f.old;status(f,1,a.context,a.input,'held','SELECTED_STOCK_FOCUS_HELD');
  const other=makeDocument().createElement('button'),prior=f.pane.children[0];for(const bad of [f.old,other]){
   const before=f.snap(),focus=f.document.activeElement,q=deliver(f,1,a.context,a.input,bad);
   assert.equal(q.status,'held');assert.equal(q.reason,'SELECTED_STOCK_FOCUS_TARGET_INVALID');noWork(f,before,prior,focus);
  }
  mounted(f,deliver(f,1,a.context,a.input,f.focusTarget),a,prior);
  assert.deepEqual(f.document.focusCalls,[{target:f.focusTarget,options:{preventScroll:true}}]);assert.strictEqual(f.document.activeElement,f.focusTarget);
  select(f,2,a.context);const old=f.pane.children[0];mounted(f,deliver(f,2,a.context,a.input,f.outside),a,old);
  assert.equal(f.document.focusCalls.length,1);assert.strictEqual(f.document.activeElement,f.focusTarget);
 });
 test('L4 caught re-entry from actual formatter, planner, and explicit focus cannot commit pending detached pane; same generation can retry',()=>{
  for(const kind of ['formatter','planner','focus']){
   const f=setup(),a=mk();select(f,30,a.context);const old=f.old,prevReplace=f.pane.replacements.length,err=[];
   const interrupt=()=>{try{select(f,31,a.context);}catch(e){err.push(e.message);}};
   if(kind==='formatter')f.formatHook(interrupt);else if(kind==='planner')f.planHook(interrupt);else{f.document.activeElement=f.old;f.document.onFocus=interrupt;}
   const q=deliver(f,30,a.context,a.input,kind==='focus'?f.focusTarget:undefined);
   assert.equal(q.status,'held');assert.equal(q.reason,'SELECTED_STOCK_OWNER_OR_CONTEXT_CHANGED');assert.ok(err.length>0&&err.every(x=>x==='VIEW_DELIVERY_IN_PROGRESS'));
   assert.equal(f.pane.replacements.length,prevReplace);samePrior(f,old);
   f.formatHook(null);f.planHook(null);f.document.onFocus=null;
   assert.equal(select(f,30,a.context).status,'unchanged');
   mounted(f,deliver(f,30,a.context,a.input),a,old);assert.equal(f.pane.replacements.length,1);
  }
 });
 test('L5 explicit owner movement while detached formatting retains pane; stale controller lease release and one fresh same owner',()=>{
  const f=setup(),a=mk();select(f,40,a.context);
  assert.throws(()=>create(f.owner,f.pane,{view_id:VIEW,plan,stockSnapshotText(){return 'fixture';}}),/SELECTED_STOCK_PANE_ALREADY_OWNED/);
  const old=f.old;let moved=false;f.formatHook(()=>{if(!moved){moved=true;f.owner.removeChild(f.pane);f.document.body.append(f.pane);}});
  const q=deliver(f,40,a.context,a.input);assert.equal(q.status,'held');assert.equal(q.reason,'SELECTED_STOCK_OWNER_OR_CONTEXT_CHANGED');assert.equal(f.pane.replacements.length,0);assert.strictEqual(f.pane.children[0],old);
  assert.deepEqual(f.owner.children,[f.before,f.after]);assert.strictEqual(f.pane.parentNode,f.document.body);assert.equal(f.document.focusCalls.length,0);
  f.formatHook(null);f.document.body.removeChild(f.pane);f.owner.removeChild(f.after);f.owner.append(f.pane,f.after);samePrior(f,old);
  mounted(f,deliver(f,40,a.context,a.input),a,old);const child=f.pane.children[0],before=f.snap(),focus=f.document.activeElement;
  assert.deepEqual(f.controller.release(),{status:'released'});assert.deepEqual(f.controller.release(),{status:'already-released'});noWork(f,before,child,focus);
  assert.throws(()=>select(f,41,a.context),/VIEW_LIFECYCLE_RELEASED/);
  const fresh=create(f.owner,f.pane,{view_id:VIEW,plan,stockSnapshotText(m){assert.ok(a.members.includes(m));return 'Original '+m.state;}});
  fresh.select({generation:0,context:a.context});const answer=fresh.deliver({generation:0,context:a.context,input:a.input});
  assert.equal(answer.status,'mounted');assert.strictEqual(f.pane.children[0],answer.result.assembly.element);assert.equal(child.parentNode,null);assert.equal(f.pane.replacements.length,2);samePrior(f,answer.result.assembly.element);
 });
 test('L6 same explicit native A: zone/settings → settings/hero → zone/settings, stale layout and one focused return',()=>{
  const f=setup(),a=mk({variant:'A',revision:7,snapshot:'fictional-same-native-cross-surface',surface:'zone',slot:'settings'});
  const b={...a,context:{...a.context,surface:'settings',slot_id:'hero'},
    input:{...a.input,layout:{surface:'settings',slot_id:'hero'}}};
  assert.strictEqual(a.input.scopeAliasInput,b.input.scopeAliasInput);
  assert.strictEqual(a.input.companions,b.input.companions);
  assert.strictEqual(a.input.helperMetadata,b.input.helperMetadata);
  for(const field of ['anchor','tag','zone_id','revision','snapshot_id']){
    assert.strictEqual(a.context[field],b.context[field]);
    assert.strictEqual(a.context[field],a.input.scopeAliasInput.preparation.scope[field]);
  }
  assert.equal(own(a.input,'deviceContent'),false);assert.equal(own(b.input,'deviceContent'),false);
  function commit(response,context,prior,expected){
    assert.equal(response.status,'mounted');const result=response.result,view=result.appView.zoneViews[0];
    assert.equal(result.status,'assembled');assert.equal(result.appView.zoneViews.length,1);
    assert.strictEqual(result.assembly.preview.view,view);
    assert.deepEqual(result.assembly.preview.scope,{zone_id:context.zone_id,revision:context.revision,snapshot_id:context.snapshot_id});
    assert.equal(result.assembly.preview.surface,context.surface);
    assert.equal(result.assembly.preview.placements.length,1);
    const slot=result.assembly.preview.placements[0];
    assert.equal(slot.id,context.slot_id);assert.equal(slot.kind,'content');
    assert.strictEqual(slot.content,view.element);
    assert.strictEqual(view.element.parentNode,result.assembly.element);
    assert.strictEqual(result.assembly.element.parentNode,f.pane);
    assert.equal(prior.parentNode,null);samePrior(f,result.assembly.element);
    assert.equal(f.pane.replacements.length,expected);assert.equal(f.plans.length,expected);
    assert.strictEqual(f.pane.replacements.at(-1)[0],result.assembly.element);
    assert.equal(cls(view.element,'ps-module-detail').length,1);
    assert.equal(result.helper_metadata_status.status,'included');
    assert.equal(own(result,'device_content_status'),false);
    assert.equal(view.projection.presence_anchor_report.report.state,'off');
    assert.equal(view.projection.memberships.length,a.members.length);
    assert.equal(result.appView.houseState.members.length,a.members.length);
    return result;
  }
  let before=f.snap();assert.equal(select(f,50,a.context).status,'selected');noWork(f,before,f.old,f.focusTarget);
  const first=commit(deliver(f,50,a.context,a.input),a.context,f.old,1),el1=first.assembly.element;
  assert.equal(f.document.focusCalls.length,0);
  // Baseline V12 is passive markup; its inert test DOM can simulate an
  // already focused actual descendant. If the integrated Design renderer
  // is present and expected, require the actual native summary element.
  const sourceCard=first.assembly.preview.view.element;
  const summary=walk(sourceCard).find(e=>e.tagName==='summary')??null;
  if(expectDesignSummary)assert.ok(summary,'Expected actual Design native summary');
  const focused=summary??walk(sourceCard).find(e=>e.className==='ps-module-detail__role-title');
  assert.ok(focused&&el1.contains(focused)&&focused.isConnected);
  f.document.activeElement=focused;
  before=f.snap();assert.equal(select(f,51,b.context).status,'selected');noWork(f,before,el1,focused);
  status(f,50,a.context,a.input,'ignored-stale');
  status(f,51,a.context,a.input,'ignored-context');
  status(f,51,b.context,a.input,'held','SELECTED_STOCK_CONTEXT_MISMATCH');
  status(f,51,b.context,b.input,'held','SELECTED_STOCK_FOCUS_HELD');
  // Return focus exactly once to the explicitly supplied outside element,
  // and do it while the old focused subtree is still present.
  const focusWitness=[];
  f.document.onFocus=(target,options)=>focusWitness.push({target,options,
    oldStillMounted:f.pane.children[0]===el1,replacements:f.pane.replacements.length});
  const second=commit(deliver(f,51,b.context,b.input,f.focusTarget),b.context,el1,2),el2=second.assembly.element;
  f.document.onFocus=null;
  assert.deepEqual(focusWitness,[{target:f.focusTarget,options:{preventScroll:true},oldStillMounted:true,replacements:1}]);
  assert.deepEqual(f.document.focusCalls,[{target:f.focusTarget,options:{preventScroll:true}}]);
  assert.strictEqual(f.document.activeElement,f.focusTarget);
  status(f,51,b.context,b.input,'ignored-duplicate');
  before=f.snap();assert.equal(select(f,52,a.context).status,'selected');noWork(f,before,el2,f.focusTarget);
  status(f,50,a.context,a.input,'ignored-stale');status(f,51,b.context,b.input,'ignored-stale');
  status(f,52,b.context,b.input,'ignored-context');
  status(f,52,a.context,b.input,'held','SELECTED_STOCK_CONTEXT_MISMATCH');
  const third=commit(deliver(f,52,a.context,a.input,f.outside),a.context,el2,3);
  assert.notStrictEqual(third.assembly.element,el1);assert.notStrictEqual(third.assembly.element,el2);
  assert.strictEqual(f.document.activeElement,f.focusTarget);
  assert.equal(f.document.focusCalls.length,1);
  assert.deepEqual(f.plans.map(([surface,decls])=>[surface,decls.map(d=>d.role)]),[
    ['zone',['settings']],['settings',['hero']],['zone',['settings']]
  ]);
  assert.ok(f.calls.length>0&&f.calls.every(member=>a.members.includes(member)));
  for(const mounted of [second,third]){
    assert.deepEqual(mounted.appView.zoneViews[0].projection,first.appView.zoneViews[0].projection);
    assert.deepEqual(mounted.appView.zoneViews[0].moduleViews,first.appView.zoneViews[0].moduleViews);
    assert.deepEqual(mounted.appView.houseState,first.appView.houseState);
  }
  assert.equal(select(f,52,a.context).status,'unchanged');
  status(f,52,a.context,a.input,'ignored-duplicate');
  console.log(JSON.stringify({case:'same-native-cross-surface',mounts:f.pane.replacements.length,plans:f.plans.length,
    stale_old_tokens_rejected:3,wrong_current_context_rejected:2,wrong_current_layout_held:2,
    no_explicit_return_held:1,duplicate_delivery_rejected:2,explicit_focus_returns:f.document.focusCalls.length,
    old_still_mounted_at_focus:true,focus_fixture:summary?'actual-design-summary':'baseline-inert-rendered-descendant',
    real_browser_or_HA:false}));
 });
}
