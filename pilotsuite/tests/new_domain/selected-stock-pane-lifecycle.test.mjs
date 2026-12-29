import test from 'node:test';
import assert from 'node:assert/strict';

/* Existing V8 actual vertical and original synthetic context inputs only.
 * The DOM shim below adds local connected-pane/focus/replacement observation
 * to the exact previously qualified detached synthetic document factory.
 */
export function registerSelectedStockPaneLifecycleTests({create,prepareAliases,fixture,w04,plan}){
  const A='zone-reading-room', B='zone-other-room', SNAP='snapshot-17';
  const nativeIds=new Map([
    ['sensor.reading_lux','sensor.mount_native_lux'],
    ['binary_sensor.presence_group','binary_sensor.mount_native_report_a'],
    ['binary_sensor.other_presence_group','binary_sensor.mount_native_report_b'],
    ['binary_sensor.motion','binary_sensor.mount_native_motion_a'],
    ['binary_sensor.other_motion','binary_sensor.mount_native_motion_b'],
    ['light.reading','light.mount_native_light'],
    ['sensor.other_lux','sensor.mount_native_aux_a'],
    ['sensor.other_room_lux','sensor.mount_native_aux_b']
  ]);
  const own=(o,k)=>Object.hasOwn(o,k);
  const clone=structuredClone;
  const walk=node=>[node,...node.children.flatMap(walk)];
  function common(zone=A,learning=zone===A){
    const revision=zone===A?7:'other-definition-v1';
    const raw=fixture.inputFixture(zone,revision,{learning});
    const {zoneSnapshot,...companions}=raw;
    const scope={anchor:zone===A?'binary_sensor.mount_anchor_a':'binary_sensor.mount_anchor_b',
      tag:zone===A?'fictional-mount-tag-a':'fictional-mount-tag-b',
      zone_id:zone,revision,snapshot_id:SNAP};
    const members=zoneSnapshot.members.map(m=>{
      assert.ok(nativeIds.has(m.id));const row={id:nativeIds.get(m.id),state:m.state,name:'Fiktives Mitglied'};
      for(const field of ['numeric','unit','brightnessPct'])if(own(m,field))row[field]=m[field];
      return row;
    });
    const memberships=zoneSnapshot.memberships.map(m=>({member_id:m.id,entity_id:nativeIds.get(m.id),basis:['direct']}));
    const assignments=zoneSnapshot.assignments.map(({zone_id,revision,...assignment})=>assignment);
    const stock_zone={id:scope.anchor,tag:scope.tag,name:'Fiktive Zone',presence:'on',members};
    const stockInput={stock_projection:{status:'current',zones:[stock_zone],
        selected:{anchor:scope.anchor,tag:scope.tag}},scope,member_aliases:memberships,
      module_ids:zoneSnapshot.modules.map(m=>m.module_id),assignments};
    const layout={surface:'zone',slot_id:'settings'};
    return {members,scope,input:{stockInput,companions,layout},
      context:{view_id:'selected-stock',...scope,...layout}};
  }

  // Existing concrete W04 synthetic records, explicit native anchor, helper
  // references and native observations already exercised on exact V8 sources.
  function w04Inputs(){
    const definition=clone(w04.zone_definition),scope={anchor:'binary_sensor.mount_root_anchor',
      tag:'fictional-mount-w04-tag',...w04.scope};
    const t=w04.fixture_asserted_links.timer_start,NUM=t.duration_helper_entity_id,TIMER=t.timer_entity_id;
    const raw=clone(w04.native_snapshot.records).map(r=>{
      const record=r.entity.entity_id===NUM?{...r,entity:{...r.entity,
        attributes:{...r.entity.attributes,min:0,max:30,step:1}}}:r;
      return {...record,source_id:'synthetic-mount-source:'+record.entity.entity_id,
        reported_at:'2030-01-01T10:00:00Z'};
    });
    const members=definition.memberships.map(alias=>{
      const r=raw.find(r=>r.entity.entity_id===alias.entity_id),m={id:alias.entity_id,name:'Fiktives Mitglied'};
      if(r){
        m.state=r.entity.state;
        if(r.entity.attributes&&own(r.entity.attributes,'unit_of_measurement'))m.unit=r.entity.attributes.unit_of_measurement;
        for(const key of ['numeric','brightnessPct'])if(own(r,key))m[key]=r[key];
      }
      return m;
    });
    const stock_zone={id:scope.anchor,tag:scope.tag,name:'Fiktive Zone',presence:'on',members};
    const stock_projection={status:'current',zones:[stock_zone],selected:{anchor:scope.anchor,tag:scope.tag}};
    const memberRows=definition.memberships.map((m,i)=>({id:(i+1).toString(16).padStart(32,'0'),
      entity_id:m.entity_id,labels:[scope.tag],disabled_by:null,hidden_by:null}));
    const anchor={id:'000000000000000000000000000000ff',entity_id:scope.anchor,
      labels:[scope.tag,'fictional_habitus_zone'],disabled_by:null,hidden_by:null};
    const prep=prepareAliases({stock_projection,stock_snapshot_id:scope.snapshot_id,scope,
      registry:{snapshot_id:scope.snapshot_id,labels:[{label_id:scope.tag}],entities:[anchor,...memberRows]},
      zone_mappings:[{zone_id:scope.zone_id,label_id:scope.tag}],alias_policy:{fallback:null,
        persisted:definition.memberships.map((m,i)=>({registry_id:memberRows[i].id,member_id:m.member_id}))}});
    assert.equal(prep.status,'prepared');
    const alias={member_id:'registry:'+anchor.id,entity_id:scope.anchor};
    const presenceAnchor={scope:prep.scope,anchor_registry_row:anchor,alias,
      record:{snapshot_id:scope.snapshot_id,entity:{entity_id:scope.anchor,state:'off'},source_id:'fictional-anchor-source'}};
    const native_observations={scope,records:raw.map(record=>({
      member_id:definition.memberships.find(m=>m.entity_id===record.entity.entity_id).member_id,record}))};
    const helper={scope:t.scope,module_role:w04.parameterInputs[0].module_role,references:[
      {rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.duration_reference_parameter_id,
        helper_id:NUM,helper_kind:'input_number',own_unit:'min'},
      {rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.target_reference_parameter_id,
        helper_id:TIMER,helper_kind:'timer',own_unit:null}],nativeSnapshot:{snapshot_id:scope.snapshot_id,records:raw}};
    const layout={surface:'settings',slot_id:'hero'};
    return {members,prep,scope,raw,anchorMember:alias.member_id,
      context:{view_id:'selected-stock',...scope,...layout},
      input:{scopeAliasInput:{preparation:prep,module_ids:definition.module_ids,assignments:definition.assignments,
        presenceAnchor,native_observations},companions:{ruleInputs:w04.ruleInputs,parameterInputs:w04.parameterInputs},
        layout,deviceContent:{},helperMetadata:[helper]}};
  }

  function hostDOM(){
    const doc=fixture.documentFixture(),createElement=doc.createElement.bind(doc),replacements=[],focusCalls=[];
    let root=null,focusHook=null,replaceHook=null;
    doc.activeElement=null;
    doc.createElement=function(tag){
      const element=createElement(tag);
      Object.defineProperties(element,{
        childNodes:{get(){return this.children;}},
        isConnected:{get(){return root!==null&&(this===root||root.contains(this));}}
      });
      element.contains=function(node){return this===node||this.children.some(child=>child.contains(node));};
      element.getRootNode=function(){return this.isConnected?doc:this;};
      element.focus=function(options){focusCalls.push({element:this,options});
        if(focusHook!==null)focusHook(this);else doc.activeElement=this;};
      element.replaceChildren=function(...nodes){
        assert.ok(nodes.every(n=>n.ownerDocument===doc&&n.parentNode===null));
        if(replaceHook!==null)replaceHook();
        const active=doc.activeElement;
        if(active!==null&&active!==this&&this.contains(active))doc.activeElement=null;
        replacements.push({pane:this,nodes:nodes.slice()});
        for(const child of this.children)child.parentNode=null;
        this.children=[];
        for(const node of nodes){node.parentNode=this;this.children.push(node);}
      };
      return element;
    };
    root=doc.createElement('main');const pane=doc.createElement('section'),existing=doc.createElement('p');
    const outside=doc.createElement('button'),returnTarget=doc.createElement('button');
    existing.textContent='Bisherige Ansicht';root.append(pane,outside,returnTarget);pane.append(existing);
    doc.activeElement=outside;
    let formatHook=null,planHook=null;
    const formats=[],plans=[];
    const apiOptions={view_id:'selected-stock',stockSnapshotText(member){
      formats.push(member);if(formatHook!==null)formatHook(member);
      return 'Original '+member.id+' '+String(member.state);
    },plan(surface,declarations){
      plans.push({surface,declarations});if(planHook!==null)planHook();
      return plan(surface,declarations);
    }};
    const lifecycle=create(root,pane,apiOptions);
    const counters=()=>[doc.created.length,doc.appendCalls.length,formats.length,plans.length,replacements.length,focusCalls.length];
    const current=()=>pane.children[0];
    const intact=element=>{assert.deepEqual(pane.children,[element]);assert.strictEqual(element.parentNode,pane);};
    return {doc,root,pane,existing,outside,returnTarget,formats,plans,replacements,focusCalls,lifecycle,
      options:apiOptions,counters,current,intact,
      formatHook(fn){formatHook=fn;},planHook(fn){planHook=fn;},focusHook(fn){focusHook=fn;},
      replaceHook(fn){replaceHook=fn;}};
  }
  const select=(h,g,c)=>h.lifecycle.select({generation:g,context:c.context});
  const deliver=(h,g,c,input=c.input,more={})=>h.lifecycle.deliver({generation:g,context:c.context,input,...more});
  const unchanged=(h,before,old)=>{assert.deepEqual(h.counters(),before);h.intact(old);};
  function mounted(h,result,c,expectedPlans){
    assert.equal(result.status,'mounted');assert.equal(result.result.status,'assembled');
    const {appView,assembly}=result.result;
    assert.strictEqual(h.pane.children[0],assembly.element);
    assert.strictEqual(assembly.element.parentNode,h.pane);
    assert.strictEqual(assembly.preview.view,appView.zoneViews[0]);
    assert.strictEqual(assembly.preview.view.element.parentNode,assembly.element);
    assert.strictEqual(h.replacements.at(-1).pane,h.pane);
    assert.strictEqual(h.replacements.at(-1).nodes[0],assembly.element);
    assert.equal(h.plans.length,expectedPlans);
    assert.equal(h.replacements.length,expectedPlans);
    assert.equal(assembly.preview.scope.zone_id,c.scope.zone_id);
    assert.equal(appView.zoneViews[0].projection.zone_id,c.scope.zone_id);
    assert.ok(h.formats.filter(member=>c.members.includes(member)).length>0);
    return result.result;
  }

  test('M1 exact current A→B→A selection mounts the existing pane once per fresh generation and no focus/duplicate work',()=>{
    const h=hostDOM(),a=common(A),b=common(B,false);
    assert.equal(select(h,1,a).status,'selected');h.intact(h.existing);
    const r1=mounted(h,deliver(h,1,a),a,1),el1=r1.assembly.element;
    assert.strictEqual(h.doc.activeElement,h.outside);assert.equal(h.focusCalls.length,0);
    const aView=r1.appView.zoneViews[0];
    assert.strictEqual(aView.moduleViews.find(m=>m.scope.module_id==='lighting').learningResult,
      a.input.companions.learningProjections[1].result);
    assert.deepEqual(h.formats.filter(m=>a.members.includes(m)),h.formats);
    let before=h.counters();
    assert.equal(select(h,1,a).status,'unchanged');
    assert.equal(deliver(h,1,a).status,'ignored-duplicate');unchanged(h,before,el1);
    assert.equal(select(h,2,b).status,'selected');h.intact(el1);
    assert.equal(deliver(h,1,a).status,'ignored-stale');
    assert.equal(deliver(h,2,a).status,'ignored-context');
    assert.equal(deliver(h,3,b).status,'ignored-stale');unchanged(h,before,el1);
    const el2=mounted(h,deliver(h,2,b),b,2).assembly.element;
    assert.equal(el1.parentNode,null);assert.notStrictEqual(el1,el2);
    assert.equal(select(h,3,a).status,'selected');
    before=h.counters();assert.equal(deliver(h,1,a).status,'ignored-stale');
    assert.equal(deliver(h,2,b).status,'ignored-stale');unchanged(h,before,el2);
    const el3=mounted(h,deliver(h,3,a),a,3).assembly.element;
    assert.equal(el2.parentNode,null);assert.notStrictEqual(el3,el1);h.intact(el3);
    assert.strictEqual(h.doc.activeElement,h.outside);
  });

  test('M2 generation contract, explicit leave, foreign view and malformed current declarations preserve previous pane before work',()=>{
    const h=hostDOM(),a=common(A),b=common(B,false);
    select(h,4,a);const old=mounted(h,deliver(h,4,a),a,1).assembly.element;
    const before=h.counters();
    assert.throws(()=>select(h,4,b),/GENERATION_CONTEXT_CONFLICT/);
    assert.equal(h.lifecycle.select({generation:3,context:null}).status,'ignored-stale');
    assert.equal(h.lifecycle.select({generation:5,context:null}).status,'inactive');
    assert.equal(deliver(h,5,a).status,'ignored-inactive');
    assert.equal(h.lifecycle.select({generation:6,context:{...a.context,view_id:'different-view'}}).status,'inactive');
    assert.equal(deliver(h,6,a).status,'ignored-inactive');
    assert.throws(()=>h.lifecycle.select({generation:7,context:{...a.context,scope:true}}),/INVALID_SELECTED_STOCK_CONTEXT/);
    assert.throws(()=>h.lifecycle.deliver({generation:6,context:a.context,input:a.input,extra:true}),/INVALID_DELIVERY_ENVELOPE/);
    unchanged(h,before,old);assert.strictEqual(h.doc.activeElement,h.outside);
  });

  test('M3 exact current selection and Stock five-field scope/layout mismatch, missing/false input, prepared HOLD all before composition',()=>{
    const h=hostDOM(),a=common(A);select(h,1,a);
    const before=h.counters(),old=h.existing;
    const cases=[null,false,{}, {...a.input,scopeAliasInput:{}},
      {...a.input,layout:{surface:'settings',slot_id:'hero'}},
      {...a.input,stockInput:{...a.input.stockInput,stock_projection:{...a.input.stockInput.stock_projection,status:'stale'}}},
      {...a.input,stockInput:{...a.input.stockInput,stock_projection:{...a.input.stockInput.stock_projection,selected:{anchor:'foreign',tag:a.scope.tag}}}},
      ...['anchor','tag','zone_id','revision','snapshot_id'].map(key=>({...a.input,
        stockInput:{...a.input.stockInput,scope:{...a.scope,[key]:'foreign'}}}))];
    const w=w04Inputs();
    cases.push({companions:{},layout:a.input.layout,scopeAliasInput:{preparation:{...w.prep,status:'hold'},
      module_ids:[],assignments:[]}});
    for(const input of cases){const r=deliver(h,1,a,input);assert.equal(r.status,'held');unchanged(h,before,old);}
    assert.equal(deliver(h,1,{...a,context:{...a.context,tag:'foreign'}}).status,'ignored-context');
    unchanged(h,before,old);
    mounted(h,deliver(h,1,a),a,1);
  });

  test('M4 actual complete V8 alias/provenance/helper/Devices/root path and original mounted output; native mismatch holds previous pane, same generation retries',()=>{
    const h=hostDOM(),w=w04Inputs();select(h,1,w);
    const first=mounted(h,deliver(h,1,w),w,1),old=first.assembly.element;
    assert.equal(first.helper_metadata_status.status,'included');
    assert.equal(first.device_content_status,'included');
    assert.deepEqual(first.assembly.preview.placements.map(p=>p.id),['hero','devices']);
    assert.equal(walk(first.assembly.preview.view.element).filter(e=>e.className==='ps-native-helper-meta').length,1);
    const projection=first.appView.zoneViews[0].projection;
    assert.equal(projection.presence_anchor_report.report.state,'off');
    assert.ok(!projection.members.some(m=>m.id===w.anchorMember));
    assert.ok(!projection.memberships.some(m=>m.id===w.anchorMember));
    for(const link of w.input.scopeAliasInput.native_observations.records){
      const row=projection.members.find(m=>m.id===link.member_id);
      assert.equal(row.source_id,link.record.source_id);assert.equal(row.reported_at,link.record.reported_at);
    }
    assert.equal(first.appView.houseState.members.length,w.members.length);
    assert.strictEqual(h.doc.activeElement,h.outside);
    select(h,2,w);const before=h.counters();
    const bad=clone(w.input.scopeAliasInput.native_observations);
    bad.records[0].record.entity.state='wrong-observed-state';
    const wrong={...w.input,scopeAliasInput:{...w.input.scopeAliasInput,native_observations:bad}};
    const held=deliver(h,2,w,wrong);assert.equal(held.status,'held');
    assert.equal(held.reason,'STOCK_NATIVE_OBSERVATION_MISMATCH');
    assert.equal(held.result.status,'hold');assert.equal(held.result.assembly,null);
    unchanged(h,before,old);
    mounted(h,deliver(h,2,w),w,2);
  });

  test('M5 focused descendant is held without explicit valid return target; explicit same-document outside focus occurs once, outside focus never stolen',()=>{
    const h=hostDOM(),a=common(A);select(h,1,a);
    h.doc.activeElement=h.existing;const before=h.counters();
    assert.equal(deliver(h,1,a).reason,'SELECTED_STOCK_FOCUS_HELD');
    for(const invalid of [false,h.existing,hostDOM().returnTarget]){
      assert.equal(deliver(h,1,a,a.input,{focusReturnTarget:invalid}).reason,'SELECTED_STOCK_FOCUS_TARGET_INVALID');
      unchanged(h,before,h.existing);
    }
    const result=mounted(h,deliver(h,1,a,a.input,{focusReturnTarget:h.returnTarget}),a,1);
    assert.strictEqual(h.doc.activeElement,h.returnTarget);
    assert.deepEqual(h.focusCalls,[{element:h.returnTarget,options:{preventScroll:true}}]);
    select(h,2,a);h.doc.activeElement=h.outside;
    mounted(h,deliver(h,2,a,a.input,{focusReturnTarget:h.returnTarget}),a,2);
    assert.equal(h.focusCalls.length,1);assert.strictEqual(h.doc.activeElement,h.outside);
    assert.equal(result.assembly.element.parentNode,null);
  });

  test('M6 post-composition focus change or failed explicit focus keeps old content; no implicit focus or replacement',()=>{
    for(const scenario of ['during-plan','focus-noop']){
      const h=hostDOM(),a=common(A);select(h,1,a);
      if(scenario==='during-plan')h.planHook(()=>{h.doc.activeElement=h.existing;});
      else {h.doc.activeElement=h.existing;h.focusHook(()=>{});}
      const r=deliver(h,1,a,a.input,scenario==='focus-noop'?{focusReturnTarget:h.returnTarget}:{});
      assert.equal(r.status,'held');assert.equal(r.reason,'SELECTED_STOCK_FOCUS_HELD');
      h.intact(h.existing);assert.equal(h.replacements.length,0);assert.equal(h.plans.length,1);
      assert.strictEqual(h.doc.activeElement,h.existing);
      assert.equal(h.focusCalls.length,scenario==='focus-noop'?1:0);
    }
  });

  test('M7 reentrant selection, delivery or release during detached composition refuses commit even if callback catches the error; clean retry works',()=>{
    for(const kind of ['select','deliver','release']){
      const h=hostDOM(),a=common(A),b=common(B,false);select(h,1,a);let attempted=0;
      h.formatHook(()=>{if(attempted++)return;
        assert.throws(()=>kind==='select'?select(h,2,b):
          kind==='deliver'?deliver(h,1,a):h.lifecycle.release(),/VIEW_DELIVERY_IN_PROGRESS/);
      });
      const r=deliver(h,1,a);assert.equal(r.status,'held');
      assert.equal(r.reason,'SELECTED_STOCK_OWNER_OR_CONTEXT_CHANGED');
      assert.ok(attempted>0);h.intact(h.existing);assert.equal(h.replacements.length,0);
      assert.equal(h.plans.length,1);assert.equal(deliver(h,2,b).status,'ignored-stale');
      h.formatHook(null);
      const next=deliver(h,1,a);assert.equal(next.status,'mounted');
      assert.equal(h.plans.length,2);assert.equal(h.replacements.length,1);
      h.intact(next.result.assembly.element);
    }
  });

  test('M8 one active owner lease, explicit release without clearing, foreign owner/context and root loss before/after composition leave old content',()=>{
    const h=hostDOM(),a=common(A);
    assert.throws(()=>create(h.root,h.pane,h.options),/SELECTED_STOCK_PANE_ALREADY_OWNED/);
    assert.throws(()=>create(hostDOM().root,h.pane,h.options),/INVALID_SELECTED_STOCK_PANE_OWNER/);
    select(h,1,a);const old=mounted(h,deliver(h,1,a),a,1).assembly.element;
    const before=h.counters();
    assert.equal(h.lifecycle.release().status,'released');
    assert.equal(h.lifecycle.release().status,'already-released');
    assert.throws(()=>deliver(h,1,a),/VIEW_LIFECYCLE_RELEASED/);unchanged(h,before,old);
    const newer=create(h.root,h.pane,h.options);
    assert.equal(newer.select({generation:1,context:a.context}).status,'selected');
    const removed=()=>{h.root.children=h.root.children.filter(x=>x!==h.pane);h.pane.parentNode=null;};
    removed();const pre=h.counters();
    const held=newer.deliver({generation:1,context:a.context,input:a.input});
    assert.equal(held.status,'held');assert.equal(held.reason,'SELECTED_STOCK_OWNER_OR_CONTEXT_CHANGED');
    assert.deepEqual(h.counters(),pre);h.intact(old);
    h.root.append(h.pane);
    h.planHook(removed);
    const late=newer.deliver({generation:1,context:a.context,input:a.input});
    assert.equal(late.status,'held');assert.equal(late.reason,'SELECTED_STOCK_OWNER_OR_CONTEXT_CHANGED');
    assert.equal(h.replacements.length,1);h.intact(old);assert.equal(h.pane.isConnected,false);
  });

  test('M9 actual detached formatter/plan failure propagates without replacing; same selected generation can retry',()=>{
    for(const where of ['format','plan']){
      const h=hostDOM(),a=common(A);select(h,1,a);
      const error=new Error('Synthetic ordinary failure');
      (where==='format'?h.formatHook:h.planHook)(()=>{throw error;});
      assert.throws(()=>deliver(h,1,a),e=>e===error);
      h.intact(h.existing);assert.equal(h.replacements.length,0);assert.equal(h.focusCalls.length,0);
      h.formatHook(null);h.planHook(null);
      const result=deliver(h,1,a);assert.equal(result.status,'mounted');
      assert.strictEqual(h.pane.children[0],result.result.assembly.element);
      assert.equal(h.replacements.length,1);
    }
  });
}
