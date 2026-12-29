import test from 'node:test';
import assert from 'node:assert/strict';
import {expectedProgressiveModuleTree} from './fixtures/module-progressive-historical-comparison.mjs';

/* Exact synthetic fixture only; real previously verified passive projectors.
 * No acquisition, actual product mounting, write, apply or native command.
 */
export function registerIndependentN4DraftView({priorCompose,compose,priorVertical,vertical,host,projectZone,projectDraft,fixture,w04,plan,prepareAliases,appendN3,render}) {
  const membersOf=(view)=>view.moduleViews;
  const walk=node=>[node,...node.children.flatMap(walk)], cls=(node,name)=>walk(node).filter(x=>x.className===name);
  const own=(object,key)=>Object.hasOwn(object,key), clone=structuredClone;
  const cclass='ps-module-detail__parameter-draft';
  const drafts=view=>cls(view.element,cclass);
  const tree=(node,strip=false)=>[node.tagName,node.className,node.ownText,Array.from(node.attributes.entries()),
    node.children.filter(child=>!strip||child.className!==cclass).map(child=>tree(child,strip))];
  const scopeOf=(view,module_id)=>membersOf(view).find(row=>row.scope.module_id===module_id);
  const base=(raw)=>({scope:raw.scope,module_role:raw.module_role,changes:[]});
  const direct=(projection,companions,fn=compose)=>{
    const document=fixture.documentFixture(),calls=[];
    const view=fn(document,projection,companions,{stockSnapshotText(member){calls.push(member);return 'Original '+member.state;}});
    return {view,document,calls};
  };
  const p=w04.parameterInputs[0], q=w04.parameterInputs[1], T=w04.fixture_asserted_links.timer_start;
  const helperEdit=(value)=>({scope:p.scope,module_role:p.module_role,binding_kind:'helper',helper_id:T.duration_helper_entity_id,
    parameter_id:T.duration_helper_parameter_id,operation:'set',value});
  const field=(projection,id)=>projection.bindings.flatMap(b=>b.parameters).find(x=>x.parameter_id===id);
  const companions=()=>({ruleInputs:clone(w04.ruleInputs),parameterInputs:clone(w04.parameterInputs)});
  const w04Projection=()=>host(clone(w04.zone_definition),clone(w04.native_snapshot));
  const moduleFor=(view,raw)=>scopeOf(view,raw.scope.module_id);
  const actualParameter=(view,raw)=>moduleFor(view,raw).parameterProjections[raw.module_role];
  function compare(pre,next){
    assert.deepEqual(next.view.projection,pre.view.projection);
    assert.deepEqual(next.view.ruleProjections,pre.view.ruleProjections);
    assert.deepEqual(next.view.parameterProjections,pre.view.parameterProjections);
    assert.deepEqual(next.view.learningProjections,pre.view.learningProjections);
    assert.deepEqual(next.view.moduleViews,pre.view.moduleViews);
    assert.deepEqual(tree(next.view.element,true),expectedProgressiveModuleTree(tree(pre.view.element),pre.view));
    assert.deepEqual(next.calls.map(m=>m.id),pre.calls.map(m=>m.id));
  }
  function assertNoAction(node){
    assert.ok(walk(node).every(e=>!['button','input','select','form','a','script','textarea'].includes(e.tagName.toLowerCase())));
    assert.ok(walk(node).every(e=>Array.from(e.attributes.keys()).every(key=>!/^on/i.test(key))));
  }
  // Focused cases below bind only actual final ABI and source.
  const valueText=field=>own(field,'value')?
    (Object.is(field.value,-0)?'-0':String(field.value))+(field.unit===null?'':' '+field.unit):'Kein Wert';
  function assertDraft(view,expected) {
    const module_id=expected.scope.module_id,role=expected.module_role;
    const card=cls(view.element,'ps-module-detail__module').find(node=>node.getAttribute('data-module-id')===module_id);
    assert.ok(card);
    const rows=drafts({element:card}).filter(row=>row.getAttribute('data-draft-role')===role);
    assert.equal(rows.length,1);const node=rows[0];
    assert.equal(node.parentNode.className,'ps-module-detail__parameter-projection');
    assert.equal(node.parentNode.getAttribute('data-parameter-role'),role);
    assert.equal(node.getAttribute('data-draft-status'),expected.status);
    assert.equal(node.getAttribute('data-statement-limit'),'UNSAVED_LOCAL_DRAFT_ONLY');
    assert.ok(node.textContent.includes('Ungespeicherter Vorschlag – keine Änderung in Home Assistant'));
    assert.ok(node.textContent.includes('keine Prüfung tatsächlicher Helfergrenzen'));
    const changes=cls(node,'ps-module-detail__draft-change');assert.equal(changes.length,expected.changes.length);
    for(let i=0;i<changes.length;i++){
      const change=expected.changes[i],row=changes[i];
      assert.equal(row.getAttribute('data-draft-parameter-id'),change.parameter_id);
      assert.equal(cls(row,'ps-module-detail__draft-before')[0].textContent,valueText(change.before));
      assert.equal(cls(row,'ps-module-detail__draft-after')[0].textContent,valueText(change.after));
      assert.ok(row.textContent.includes(change.before.status+' · '+change.before.reason));
      assert.ok(row.textContent.includes(change.after.status+' · '+change.after.reason));
      assert.ok(walk(row).every(e=>e.getAttribute('data-parameter-id')===null));
    }
    assertNoAction(node);
    return node;
  }
  function directRenderer(view,draftList) {
    const doc=fixture.documentFixture();
    const element=render(doc,view.projection,{stockSnapshotText(member){return 'Original '+member.state;},
      ruleProjections:view.ruleProjections,parameterProjections:view.parameterProjections,learningProjections:view.learningProjections,
      ...(draftList===undefined?{}:{parameterDraftProjections:draftList})});
    return {element,doc};
  }
  function selectedW04(current, withDraft, value=15, withN3=true) {
    const def=clone(w04.zone_definition),raw=clone(w04.native_snapshot);
    def.memberships=def.memberships.map(row=>({...row,basis:['direct']}));
    const scope={anchor:'binary_sensor.fictive_n4_root_anchor',tag:'fictive-n4-tag',
      zone_id:def.zone_id,revision:def.revision,snapshot_id:raw.snapshot_id};
    // Explicit synthetic ordinary role report; never substitute separate native anchor,
    // a timer, or a master. The existing W04 fixture intentionally lacks this report.
    const ref=def.assignments.find(row=>row.role==='presence'&&row.module_id===null);
    const reporter=def.memberships.find(row=>row.member_id===ref.report_member_id);
    assert.ok(reporter);
    assert.equal(raw.records.some(row=>row.entity.entity_id===reporter.entity_id),false);
    raw.records.push({snapshot_id:raw.snapshot_id,entity:{entity_id:reporter.entity_id,state:'off'}});
    raw.records=raw.records.map(record=>({...record,source_id:'fictive-n4-explicit-source',
      reported_at:'2030-01-01T10:00:00Z',
      ...(record.entity.entity_id===T.duration_helper_entity_id?
        {entity:{...record.entity,attributes:{...record.entity.attributes,min:0,max:30,step:1}}}:{})}));
    const original=def.memberships.map(alias=>{
      const record=raw.records.find(row=>row.entity.entity_id===alias.entity_id),stock={id:alias.entity_id,name:'Fiktives Mitglied'};
      if(record){stock.state=record.entity.state;
        if(own(record.entity.attributes??{},'unit_of_measurement'))stock.unit=record.entity.attributes.unit_of_measurement;
        for(const key of ['numeric','brightnessPct'])if(own(record,key))stock[key]=record[key];}
      return stock;
    });
    const native_observations={scope,records:raw.records.map(record=>({member_id:def.memberships.find(m=>m.entity_id===record.entity.entity_id).member_id,record}))};
    const stock_zone={id:scope.anchor,tag:scope.tag,name:'Fiktive N4-Zone',presence:'on',members:original};
    const stock_projection={status:'current',zones:[stock_zone],selected:{anchor:scope.anchor,tag:scope.tag}};
    const registryRows=def.memberships.map((alias,i)=>({id:(i+1).toString(16).padStart(32,'0'),
      entity_id:alias.entity_id,labels:[scope.tag],disabled_by:null,hidden_by:null}));
    const anchorRegistryRow={id:'000000000000000000000000000000ff',entity_id:scope.anchor,
      labels:[scope.tag,'fictitious-habitus'],disabled_by:null,hidden_by:null};
    const preparation=prepareAliases({stock_projection,stock_snapshot_id:scope.snapshot_id,scope,
      registry:{snapshot_id:scope.snapshot_id,labels:[{label_id:scope.tag}],entities:[anchorRegistryRow,...registryRows]},
      zone_mappings:[{zone_id:scope.zone_id,label_id:scope.tag}],alias_policy:{fallback:null,
        persisted:def.memberships.map((m,i)=>({registry_id:registryRows[i].id,member_id:m.member_id}))}});
    assert.equal(preparation.status,'prepared');
    const presenceAnchor={scope:preparation.scope,anchor_registry_row:anchorRegistryRow,
      alias:{member_id:'registry:'+anchorRegistryRow.id,entity_id:scope.anchor},
      record:{snapshot_id:scope.snapshot_id,entity:{entity_id:scope.anchor,state:'off'},source_id:'fictive-n4-anchor'}};
    const declarations=companions();
    if(withDraft) declarations.parameterDraftInputs=[{...base(declarations.parameterInputs[0]),changes:[helperEdit(value)]}];
    const input={scopeAliasInput:{preparation,module_ids:def.module_ids,assignments:def.assignments,native_observations,presenceAnchor},
      companions:declarations,layout:{surface:'settings',slot_id:'hero'},
      deviceContent:{},helperMetadata:[{scope:T.scope,module_role:p.module_role,references:[
        {rule_id:T.rule_id,rule_revision:T.rule_revision,reference_parameter_id:T.duration_reference_parameter_id,
          helper_id:T.duration_helper_entity_id,helper_kind:'input_number',own_unit:'min'},
        {rule_id:T.rule_id,rule_revision:T.rule_revision,reference_parameter_id:T.target_reference_parameter_id,
          helper_id:T.timer_entity_id,helper_kind:'timer',own_unit:null}],nativeSnapshot:raw}],
      ...(withN3?{appRequests:{templateRequests:[{request_id:'n4-coexistent-template',scope:T.scope,module_role:'presence',
        coverage:{scope:T.scope,module_role:'presence',result:{zustand:'belegte Lücke',gruende:['Ausdrücklich gelieferter fiktiver Rollenbefund.']}}}]}}:{})};
    const doc=fixture.documentFixture(),calls=[];
    const result=current(doc,input,{plan,stockSnapshotText(member){assert.ok(original.includes(member));calls.push(member);return 'Original '+member.state;}});
    assert.equal(result.status,'assembled');
    return {result,view:result.appView.zoneViews[0],document:doc,calls,input,original};
  }
  test('N4 IQ1: actual original W04 parameter baseline/graph and local 5→15 only, omission exact',()=>{
    const projection=w04Projection(), raw=companions();
    const previous=direct(projection,raw,priorCompose), omitted=direct(projection,raw);
    compare(previous,omitted);
    assert.deepEqual(omitted.view.moduleViews,previous.view.moduleViews);
    assert.equal(drafts(omitted.view).length,0);
    const rawBefore=clone(raw), request={...base(raw.parameterInputs[0]),changes:[helperEdit(15)]};
    const supplied=direct(projection,{...raw,parameterDraftInputs:[request]});
    compare(previous,supplied);
    assert.deepEqual(raw,rawBefore);
    const actual=actualParameter(supplied.view,p);
    const expected=projectDraft({current:raw.parameterInputs[0],changes:request.changes});
    assert.deepEqual(expected.before,actual);
    assert.equal(field(actual,T.duration_helper_parameter_id).value,5);
    assert.equal(field(expected.after,T.duration_helper_parameter_id).value,15);
    assert.equal(expected.statement_limit,'UNSAVED_LOCAL_DRAFT_ONLY');
    assert.equal(drafts(supplied.view).length,1);assertDraft(supplied.view,expected);
    assert.deepEqual(tree(directRenderer(supplied.view,[expected]).element),tree(supplied.view.element));
  });
  test('N4 IQ2: independent malformed local draft requests remain neutral, no alteration of current config',()=>{
    const projection=w04Projection(), raw=companions();
    const previous=direct(projection,raw,priorCompose), valid={...base(raw.parameterInputs[0]),changes:[helperEdit(15)]};
    const variants=[
      [{...valid,scope:{...valid.scope,zone_id:'foreign'}}],
      [{...valid,scope:{...valid.scope,revision:'foreign-r'}}],
      [{...valid,scope:{...valid.scope,snapshot_id:'foreign-snapshot'}}],
      [{...valid,scope:{...valid.scope,module_id:'foreign-module'}}],
      [{...valid,module_role:'lux'}],[valid,valid],
      [{...valid,changes:[{...valid.changes[0],module_role:'light'}]}],
      [{...valid,changes:[{...valid.changes[0],helper_id:'unknown-helper'}]}],
      [{...valid,changes:[{...valid.changes[0],helper_revision:'not-actually-declared'}]}],
      [{...valid,changes:[{...valid.changes[0],parameter_id:'unknown-field'}]}],
      [{...valid,changes:[valid.changes[0],valid.changes[0]]}],
      [{...valid,changes:[{...valid.changes[0],value:null}]}],
      [{...valid,changes:null}],[{...valid,current:raw.parameterInputs[0]}]
    ];
    for(const requests of variants){
      const ctx=direct(projection,{...raw,parameterDraftInputs:requests});
      compare(previous,ctx);assert.equal(drafts(ctx.view).length,0);
      assert.equal(field(actualParameter(ctx.view,p),T.duration_helper_parameter_id).value,5);
    }
  });
  test('N4 IQ3: actual projector incomplete/unset and explicit signed zero/boolean typed field changes',()=>{
    const projection=w04Projection(),raw=companions(),baseInput=raw.parameterInputs[0];
    const unset={...helperEdit(0),operation:'unset'};delete unset.value;
    for(const change of [helperEdit(0),helperEdit(-0),helperEdit(-1),unset]){
      const ctx=direct(projection,{...raw,parameterDraftInputs:[{...base(baseInput),changes:[change]}]});
      const actual=actualParameter(ctx.view,p),expected=projectDraft({current:baseInput,changes:[change]});
      assert.deepEqual(actual,expected.before);
      assert.equal(field(actual,T.duration_helper_parameter_id).value,5);
      assert.equal(drafts(ctx.view).length,1);assertDraft(ctx.view,expected);
      assert.deepEqual(tree(directRenderer(ctx.view,[expected]).element),tree(ctx.view.element));
    }
    const raw2=fixture.inputFixture('zone-reading-room',7,{learning:true});
    const {zoneSnapshot,...existing}=raw2;
    const light=existing.parameterInputs.find(row=>row.module_role==='light');
    const lux=existing.parameterInputs.find(row=>row.module_role==='lux');
    const lightRule=light.bindings[0],luxHelper=lux.bindings[0];
    const l={scope:light.scope,module_role:'light',binding_kind:'rule',rule_id:lightRule.rule_id,rule_revision:lightRule.rule_revision,
      parameter_id:'enabled',operation:'set',value:true};
    const z={scope:lux.scope,module_role:'lux',binding_kind:'helper',helper_id:luxHelper.helper_id,helper_revision:luxHelper.helper_revision,
      parameter_id:'threshold',operation:'set',value:-0};
    const current=direct(projectZone(zoneSnapshot),{...existing,parameterDraftInputs:[
      {...base(light),changes:[l]},{...base(lux),changes:[z]}]});
    const actualLight=actualParameter(current.view,light),actualLux=actualParameter(current.view,lux);
    assert.equal(field(actualLight,'enabled').value,false);
    assert.ok(Object.is(field(actualLux,'threshold').value,0));
    const dl=projectDraft({current:light,changes:[l]}),dz=projectDraft({current:lux,changes:[z]});
    assert.deepEqual(dl.before,actualLight);assert.deepEqual(dz.before,actualLux);
    assert.equal(field(dl.after,'enabled').value,true);
    assert.ok(Object.is(field(dz.after,'threshold').value,-0));
    assert.equal(drafts(current.view).length,2);assertDraft(current.view,dl);assertDraft(current.view,dz);
    assert.deepEqual(tree(directRenderer(current.view,[dl,dz]).element),tree(current.view.element));
  });
  test('N4 IQ4: one actual selected card holds draft + existing helper timer + N3, original data/graph/devices unchanged',()=>{
    const n3=typeof appendN3==='function';
    const old=selectedW04(priorVertical,false,15,n3), noDraft=selectedW04(vertical,false,15,n3);
    compare(old,noDraft);
    const current=selectedW04(vertical,true,15,n3);
    compare(old,current);
    const actual=actualParameter(current.view,p),draft=projectDraft({current:current.input.companions.parameterInputs[0],changes:[helperEdit(15)]});
    assert.deepEqual(actual,draft.before);
    assert.equal(field(actual,T.duration_helper_parameter_id).value,5);
    assert.equal(field(draft.after,T.duration_helper_parameter_id).value,15);
    assertDraft(current.view,draft);
    assert.equal(current.result.device_content_status,'included');
    assert.equal(current.result.helper_metadata_status.status,'included');
    assert.equal(cls(current.view.element,'ps-native-helper-meta').length,1);
    assert.equal(cls(current.view.element,'ps-module-detail__native-zone-occupancy').length,1);
    assert.equal(drafts(current.view).length,1);assertNoAction(drafts(current.view)[0]);
    if(n3)assert.equal(cls(current.view.element,'ps-module-detail__template-offer').length,1);
    const timer=current.view.projection.members.find(row=>row.id===T.timer_member_id);
    assert.equal(timer.state,'idle');
    assert.ok(current.result.assembly.element.textContent.includes('00:03:00'));
    assert.equal(current.view.projection.members.find(row=>row.id==='member-config-helper').numeric,5);
    // Native own bounds do not turn a local candidate into a proven admissible write.
    const out=selectedW04(vertical,true,60,n3);
    compare(old,out);
    const large=projectDraft({current:out.input.companions.parameterInputs[0],changes:[helperEdit(60)]});
    assert.equal(field(large.after,T.duration_helper_parameter_id).value,60);
    assert.equal(drafts(out.view).length,1);assertDraft(out.view,large);
  });
  test('N4 IQ5: exact current DTO/draft-before identities; malformed direct renderer draft does not publish an apparent preview',()=>{
    const projection=w04Projection(),raw=companions(),current=direct(projection,raw),draft=projectDraft({current:raw.parameterInputs[0],changes:[helperEdit(15)]});
    const clean=directRenderer(current.view,undefined);
    assert.deepEqual(tree(clean.element),tree(current.view.element));
    const good=directRenderer(current.view,[draft]);
    assertDraft({element:good.element},draft);
    const altered=[
      d=>{d.before.bindings[1].parameters[0].value=7;},
      d=>{d.scope={...d.scope,revision:'foreign-r'};},
      d=>{d.module_role='light';},
      d=>{d.after.scope={...d.after.scope,snapshot_id:'foreign-snapshot'};},
      d=>{d.statement_limit='other';},
      d=>{d.changes[0].after={...d.changes[0].after};},
      d=>{d.changes[0].changed=false;},
      d=>{d.candidate_complete=false;},
      d=>{d.after.bindings[0].label='changed binding descriptor';},
      d=>{d.after.bindings[0].parameters[0].value='another-untargeted-value';}
    ];
    for(const mutate of altered){
      const changed=clone(draft);mutate(changed);
      const result=directRenderer(current.view,[changed]);
      assert.deepEqual(tree(result.element),tree(clean.element));assert.equal(cls(result.element,cclass).length,0);
    }
    for(const group of [[draft,draft],[draft,null],[null,draft]]){
      const result=directRenderer(current.view,group);assert.deepEqual(tree(result.element),tree(clean.element));
    }
    const f=fixture.inputFixture('zone-reading-room',7,{learning:true});
    const {zoneSnapshot,...existing}=f;
    const lux=existing.parameterInputs.find(row=>row.module_role==='lux'), b=lux.bindings[0];
    const actual=direct(projectZone(zoneSnapshot),existing);
    const signed=projectDraft({current:lux,changes:[{scope:lux.scope,module_role:'lux',binding_kind:'helper',helper_id:b.helper_id,
      helper_revision:b.helper_revision,parameter_id:'threshold',operation:'set',value:-0}]});
    assertDraft({element:directRenderer(actual.view,[signed]).element},signed);
    const wrong=clone(signed);wrong.before.bindings[0].parameters[0].value=-0;
    assert.equal(cls(directRenderer(actual.view,[wrong]).element,cclass).length,0);
  });

}
