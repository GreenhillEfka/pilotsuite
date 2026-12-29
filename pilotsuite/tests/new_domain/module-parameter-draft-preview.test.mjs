import test from 'node:test';
import assert from 'node:assert/strict';
import {expectedProgressiveModuleTree} from './fixtures/module-progressive-historical-comparison.mjs';

/* Same already supplied synthetic W04/Brain fixture and actual selected pane.
 * No product, browser, native service, or live editing. */
export function registerModuleParameterDraftPreviewTests({host,compose,composeOld,render,renderOld,draft,project,current,previous,prepareAliases,fixture,w04,plan,computed}){
  const A='zone-reading-room', B='zone-other-room', SNAP='snapshot-17', X='sensor.reading_lux';
  const START=1800000000000000;
  const own=(o,k)=>Object.hasOwn(o,k),clone=structuredClone;
  const nativeIds=new Map([
    [X,'sensor.combined_native_lux'],
    ['binary_sensor.presence_group','binary_sensor.combined_native_report_a'],
    ['binary_sensor.other_presence_group','binary_sensor.combined_native_report_b'],
    ['binary_sensor.motion','binary_sensor.combined_native_motion_a'],
    ['binary_sensor.other_motion','binary_sensor.combined_native_motion_b'],
    ['light.reading','light.combined_native_light'],
    ['sensor.other_lux','sensor.combined_native_aux_a'],
    ['sensor.other_room_lux','sensor.combined_native_aux_b'],
    ['media_player.combined_member_a','media_player.combined_native_a'],
    ['media_player.combined_member_b','media_player.combined_native_b'],
    ['camera.combined_member_a','camera.combined_native_a'],
    ['camera.combined_member_b','camera.combined_native_b']
  ]);
  const walk=e=>[e,...e.children.flatMap(walk)];
  function context(zone=A,learning=zone===A){
    const revision=zone===A?7:'other-definition-v1',suffix=zone===A?'a':'b';
    const raw=fixture.inputFixture(zone,revision,{learning});
    const {zoneSnapshot,...companions}=raw;
    const media='media_player.combined_member_'+suffix,camera='camera.combined_member_'+suffix;
    // Explicit, fully fictional ordinary caller members, not an assignment
    // inferred from names, state, labels or a live registry. No action.
    const allMemberships=[...zoneSnapshot.memberships,{id:media,basis:['direct']},{id:camera,basis:['direct']}];
    const allMembers=[...zoneSnapshot.members,{id:media,snapshot_id:SNAP,state:zone===A?'paused':'idle'},
      {id:camera,snapshot_id:SNAP,state:'idle'}];
    const scope={anchor:'binary_sensor.combined_anchor_'+suffix,tag:'fictional_combined_tag_'+suffix,
      zone_id:zone,revision,snapshot_id:SNAP};
    const zoneScope={zone_id:zone,revision,snapshot_id:SNAP},moduleScope={...zoneScope,module_id:'lighting'};
    const members=allMembers.map(m=>{
      assert.ok(nativeIds.has(m.id));const row={id:nativeIds.get(m.id),state:m.state,name:'Fiktives Mitglied'};
      for(const field of ['numeric','unit','brightnessPct'])if(own(m,field))row[field]=m[field];
      return row;
    });
    const memberships=allMemberships.map(m=>({member_id:m.id,entity_id:nativeIds.get(m.id),basis:['direct']}));
    const assignments=zoneSnapshot.assignments.map(({zone_id,revision,...assignment})=>assignment);
    const stock_zone={id:scope.anchor,tag:scope.tag,name:'Fiktive Zone',presence:'on',members};
    // Existing passive provenance envelope only when the original synthetic
    // fixture explicitly supplied report time/source; same exact values.
    const observationRecords=allMembers.filter(m=>own(m,'source_id')||own(m,'reported_at')).map(m=>{
      const entity={entity_id:nativeIds.get(m.id),state:m.state};
      if(own(m,'unit'))entity.attributes={unit_of_measurement:m.unit};
      const record={snapshot_id:SNAP,entity};
      for(const key of ['numeric','brightnessPct','source_id','reported_at'])if(own(m,key))record[key]=m[key];
      return {member_id:m.id,record};
    });
    const stockInput={stock_projection:{status:'current',zones:[stock_zone],
        selected:{anchor:scope.anchor,tag:scope.tag}},scope,member_aliases:memberships,
      module_ids:zoneSnapshot.modules.map(m=>m.module_id),assignments,
      native_observations:{scope,records:observationRecords}};
    // The A path uses the genuine existing explicit ScopeAlias preparation
    // and separately declared synthetic native anchor. B uses the existing
    // explicit manual path. Both receive exactly the same App envelope shape.
    const anchorStable='000000000000000000000000000000ff',anchorMember='registry:'+anchorStable;
    const registryRows=memberships.map((m,i)=>({id:(i+1).toString(16).padStart(32,'0'),
      entity_id:m.entity_id,labels:[scope.tag],disabled_by:null,hidden_by:null}));
    const anchorRegistryRow={id:anchorStable,entity_id:scope.anchor,labels:[scope.tag,'fictional_habitus_zone'],
      disabled_by:null,hidden_by:null};
    const preparation=prepareAliases({stock_projection:stockInput.stock_projection,stock_snapshot_id:SNAP,scope,
      registry:{snapshot_id:SNAP,labels:[{label_id:scope.tag}],entities:[anchorRegistryRow,...registryRows]},
      zone_mappings:[{zone_id:scope.zone_id,label_id:scope.tag}],alias_policy:{fallback:null,
        persisted:memberships.map((m,i)=>({registry_id:registryRows[i].id,member_id:m.member_id}))}});
    assert.equal(preparation.status,'prepared');
    const presenceAnchor={scope:preparation.scope,anchor_registry_row:anchorRegistryRow,
      alias:{member_id:anchorMember,entity_id:scope.anchor},
      record:{snapshot_id:SNAP,entity:{entity_id:scope.anchor,state:'off'},source_id:'synthetic-combined-anchor'}};
    const selectedInput=zone===A?{scopeAliasInput:{preparation,module_ids:stockInput.module_ids,
      assignments:stockInput.assignments,native_observations:stockInput.native_observations,presenceAnchor}}:{stockInput};
    const layout={surface:'settings',slot_id:'hero'};
    const rule='existing-reading-rule';
    const script='script.fictional_combined_'+suffix,scene='scene.fictional_combined_'+suffix;
    const document_id='document-fictional-combined-'+suffix;
    const docReference={document_id,document_type:'manual',source_label:'Fiktive Dokumentquelle '+suffix,
      source_reference:'catalogue:fictional/manual '+suffix,declared_validity:zone===A?'conflict':'unknown',
      document_date:'2031-01-03',as_of:'2031-02-02T10:03:00Z'};
    const historyContext={scope:moduleScope,member_id:X,reference_id:'selected-lux',
      source_id:'explicit-recorder-example',unit:'lx',time_basis:'unix_epoch_us'};
    const historyRequest={request_id:'fictional-history-'+suffix,context:historyContext,
      window:{start_us:START,end_us:START+20},coverage:[
        {context:historyContext,start_us:START,end_us:START+10,status:'covered'},
        {context:historyContext,start_us:START+10,end_us:START+20,status:'unknown'}],
      samples:[
        {context:historyContext,sample_id:'actual-first',timestamp_us:START,status:'recorded',value:0,unit:'lx'},
        {context:historyContext,sample_id:'actual-second',timestamp_us:START+10,status:'recorded',value:2,unit:'lx'},
        {context:historyContext,sample_id:'actual-gap',timestamp_us:START+15,status:'unknown',value:null,unit:null},
        {context:historyContext,sample_id:'actual-last',timestamp_us:START+20,status:'recorded',value:4,unit:'lx'}],
      carry_in:{context:historyContext,sample_id:'prior-point',timestamp_us:START-1,status:'recorded',value:9,unit:'lx'}};
    const templateRequest={request_id:'fictional-template-'+suffix,scope:moduleScope,module_role:'light',
      coverage:{scope:moduleScope,module_role:'light',result:{zustand:zone===A?'unklar':'belegte Lücke',
        gruende:['Ausdrücklich gelieferter Rollenbefund.']}}};
    const records=[
      {snapshot_id:SNAP,kind:'scene',native_id:scene,native_revision:null,label:'Fiktive vorhandene Szene '+suffix,
        aliases:[],reported_state:'unknown',original_target:null,last_activation_at:null},
      {snapshot_id:SNAP,kind:'automation',native_id:rule,native_revision:2,label:'Bestehende fiktive Regel',
        aliases:[],reported_state:'off',original_target:null,enabled:false},
      {snapshot_id:SNAP,kind:'script',native_id:script,native_revision:1,label:'Fiktiver vorhandener Skripthinweis '+suffix,
        aliases:[],reported_state:'off',original_target:null}];
    const nativeInventoryRequest={request_id:'fictional-native-'+suffix,scope:zoneScope,records,
      associations:records.map(row=>({scope:zoneScope,kind:row.kind,native_id:row.native_id})),
      rule_links:[{scope:moduleScope,native_id:rule,native_revision:2}]};
    const profile={profile_id:'fictional-profile-'+suffix,label:'Fiktives freiwilliges Profil '+suffix,media_member_id:media};
    const documentRequest={scope:moduleScope,references:[docReference]};
    const appRequests={historyRequests:[historyRequest],templateRequests:[templateRequest],
      nativeInventoryRequests:[nativeInventoryRequest],styxSelection:{scope:moduleScope,documentRequest},
      profile_selections:[{scope:zoneScope,selection:profile}]};
    const cameraPreview=zone===A?{preview_kind:'still',captured_at:'2030-01-01T10:00:00Z',
      reported_at:'2030-01-01T10:01:00Z',fetched_at:'2030-01-01T10:02:00Z'}:
      {preview_kind:'unknown',captured_at:null,reported_at:null,fetched_at:null};
    const metadata=(member_id,domain,label)=>({snapshot_id:SNAP,member_id,entity_id:nativeIds.get(member_id),
      device_id:null,device_label:null,domain,device_class:null,label,aliases:[],original_target:null});
    const entity_metadata=[metadata(media,'media_player','Fiktiver Medienplayer '+suffix),
      {...metadata(camera,'camera','Fiktive Kamera '+suffix),camera_preview:cameraPreview}];
    return {members,scope,zoneScope,moduleScope,media,camera,script,scene,profile,docReference,cameraPreview,entity_metadata,anchorMember,
      input:{...selectedInput,companions,layout,appRequests,deviceContent:{entity_metadata}},
      context:{view_id:'selected-stock',...scope,...layout}};
  }
  function helperContext(){
    const definition=w04.zone_definition,native=w04.native_snapshot,scope={anchor:'binary_sensor.fictive_history_helper_anchor',
      tag:'fictive_history_helper_zone',zone_id:definition.zone_id,revision:definition.revision,snapshot_id:native.snapshot_id};
    const zoneScope={zone_id:scope.zone_id,revision:scope.revision,snapshot_id:scope.snapshot_id};
    const records=new Map(native.records.map(r=>[r.entity.entity_id,r]));
    const memberships=definition.memberships.map(m=>({...m,basis:['direct']}));
    const members=memberships.map(m=>{
      const raw=records.get(m.entity_id),row={id:m.entity_id,name:'Fiktives Mitglied'};
      if(raw){row.state=raw.entity.state;if(own(raw.entity.attributes??{},'unit_of_measurement'))row.unit=raw.entity.attributes.unit_of_measurement;
        for(const field of ['numeric','brightnessPct'])if(own(raw,field))row[field]=raw[field];}
      return row;
    });
    const stockInput={stock_projection:{status:'current',zones:[{id:scope.anchor,tag:scope.tag,name:'Fiktive Helperzone',presence:'on',members}],
      selected:{anchor:scope.anchor,tag:scope.tag}},scope,member_aliases:memberships,module_ids:definition.module_ids,assignments:definition.assignments};
    const t=w04.fixture_asserted_links.timer_start,params=w04.parameterInputs[0];
    const helperMetadata=[{scope:t.scope,module_role:params.module_role,references:[
      {rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.duration_reference_parameter_id,
        helper_id:t.duration_helper_entity_id,helper_kind:'input_number',own_unit:'min'},
      {rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.target_reference_parameter_id,
        helper_id:t.timer_entity_id,helper_kind:'timer',own_unit:null}],
      nativeSnapshot:{snapshot_id:scope.snapshot_id,records:native.records.map(r=>
        r.entity.entity_id===t.duration_helper_entity_id?{...r,entity:{...r.entity,attributes:{...r.entity.attributes,min:0,max:30,step:1}}}:r)}}];
    const moduleScope={...zoneScope,module_id:t.scope.module_id};
    const input={stockInput,companions:{ruleInputs:w04.ruleInputs,parameterInputs:w04.parameterInputs},
      layout:{surface:'settings',slot_id:'hero'},deviceContent:{},helperMetadata};
    return {scope,zoneScope,moduleScope,input,members};
  }

  const classes=e=>((typeof e.className==='string'&&e.className)||e.getAttribute?.('class')||'').split(' ');
  const get=(e,k)=>walk(e).filter(x=>classes(x).includes(k));
  const one=rows=>{assert.equal(rows.length,1);return rows[0];};
  const cards=e=>get(e,'ps-module-detail__module');
  const previews=e=>get(e,'ps-module-detail__parameter-draft');
  const projectionFor=(view,scope,role)=>view.moduleViews.find(m=>m.scope.module_id===scope.module_id).parameterProjections[role];
  const fieldFor=(description,kind,id,key)=>description.bindings.find(b=>b.binding_kind===kind&&b[kind==='rule'?'rule_id':'helper_id']===id).parameters.find(p=>p.parameter_id===key);
  function shape(e,omit=false){
    const children=e.children.filter(x=>!omit||!classes(x).includes('ps-module-detail__parameter-draft'));
    return [e.tagName,e.className,e.ownText,e.attributes instanceof Map?[...e.attributes]:Object.entries(e.attributes??{}),children.map(x=>shape(x,omit))];
  }
  function doc(){const d=fixture.documentFixture();d.createElementNS=(ns,tag)=>{assert.equal(ns,'http://www.w3.org/2000/svg');const e=d.createElement(tag);e.namespaceURI=ns;return e;};return d;}
  const format=m=>'Original '+m.id+' '+String(m.state);
  function vertical(fn,input){const d=doc(),calls=[],r=fn(d,input,{plan,stockSnapshotText(m){calls.push(m);return format(m);}});
    assert.equal(r.status,'assembled');assert.equal(r.assembly.element.parentNode,null);return {r,calls};}
  const appFacts=r=>({...r.appView,zoneViews:r.appView.zoneViews.map(({element,...view})=>view)});
  const sameActual=(a,b)=>{assert.deepEqual(appFacts(a.r),appFacts(b.r));assert.deepEqual(a.calls,b.calls);};
  const withDraft=(input,requests)=>({...input,companions:{...input.companions,parameterDraftInputs:requests}});
  const t=w04.fixture_asserted_links.timer_start,scope=t.scope,role='presence';
  const base=w04.parameterInputs.find(p=>p.scope.module_id===scope.module_id&&p.module_role===role);
  const timeout=(value,override={})=>({scope,module_role:role,binding_kind:'helper',helper_id:t.duration_helper_entity_id,
    parameter_id:t.duration_helper_parameter_id,operation:'set',value,...override});
  const request=(changes,override={})=>({scope,module_role:role,changes,...override});
  const moduleFor=(r,s)=>r.appView.zoneViews[0].moduleViews.find(m=>m.scope.module_id===s.module_id);
  const cardFor=(r,s)=>one(cards(r.assembly.element).filter(card=>card.getAttribute('data-module-id')===s.module_id));

  test('N4 actual selected old omission, explicit empty and discard have the same ordinary V10 DOM and App',()=>{
    const c=helperContext(),old=vertical(previous,c.input),now=vertical(current,c.input);
    for(const input of [c.input,withDraft(c.input,[]),withDraft(c.input,[request([])])]){
      const x=vertical(current,input);sameActual(x,old);
      assert.deepEqual(shape(x.r.assembly.element),expectedProgressiveModuleTree(shape(old.r.assembly.element),old.r.assembly.preview.view));assert.equal(previews(x.r.assembly.element).length,0);
    }
    assert.deepEqual(Object.keys(now.r.appView.zoneViews[0]),Object.keys(old.r.appView.zoneViews[0]));
    assert.deepEqual(Object.keys(moduleFor(now.r,scope)),Object.keys(moduleFor(old.r,scope)));
  });
  test('N4 exact supplied W04 5 min versus local 15 min, actual timer idle/00:03, real same card and original facts unchanged',()=>{
    const c=helperContext(),original=clone(c.input),edit=timeout(15),requests=[request([edit])],editCopy=clone(requests);
    const old=vertical(previous,c.input),now=vertical(current,withDraft(c.input,requests));
    sameActual(now,old);assert.deepEqual(shape(now.r.assembly.element,true),expectedProgressiveModuleTree(shape(old.r.assembly.element),old.r.assembly.preview.view));
    const actual=moduleFor(now.r,scope).parameterProjections[role],before=project(base),expected=draft({current:base,changes:[edit]});
    assert.deepEqual(actual,before);assert.deepEqual(expected.before,actual);assert.notStrictEqual(expected.before,actual);
    assert.equal(fieldFor(actual,'helper',t.duration_helper_entity_id,t.duration_helper_parameter_id).value,5);
    assert.equal(fieldFor(expected.after,'helper',t.duration_helper_entity_id,t.duration_helper_parameter_id).value,15);
    const card=cardFor(now.r,scope),preview=one(previews(card));
    assert.equal(preview.parentNode.getAttribute('data-parameter-role'),role);
    assert.equal(preview.getAttribute('data-statement-limit'),'UNSAVED_LOCAL_DRAFT_ONLY');
    assert.equal(preview.getAttribute('data-draft-status'),'review');
    assert.match(preview.textContent,/Ungespeicherter Vorschlag – keine Änderung in Home Assistant/);
    assert.equal(one(get(preview,'ps-module-detail__draft-before')).textContent,'5 min');
    assert.equal(one(get(preview,'ps-module-detail__draft-after')).textContent,'15 min');
    const actualRow=one(get(card,'ps-module-detail__parameter').filter(x=>x.getAttribute('data-parameter-id')===t.duration_helper_parameter_id));
    assert.equal(one(get(actualRow,'ps-module-detail__parameter-value')).textContent,'5');
    const helperView=one(get(card,'ps-native-helper-meta'));
    assert.equal(now.r.helper_metadata_status.status,'included');assert.equal(old.r.helper_metadata_status.status,'included');
    assert.deepEqual(shape(helperView),shape(one(get(cardFor(old.r,scope),'ps-native-helper-meta'))));
    assert.ok(helperView.textContent.includes('00:03:00'));
    assert.equal(now.r.appView.zoneViews[0].projection.members.find(m=>m.id===t.timer_member_id).state,'idle');
    assert.equal(previews(now.r.assembly.element).length,1);
    assert.deepEqual(c.input,original);assert.deepEqual(requests,editCopy);
  });
  test('N4 actual same A module leaves shared graph, W08, Styx, current Lux0 and local device history untouched',()=>{
    const c=context(A),raw=c.input.companions.parameterInputs.find(p=>p.module_role==='light');
    const binding=raw.bindings[0],change={scope:raw.scope,module_role:raw.module_role,binding_kind:'rule',
      rule_id:binding.rule_id,rule_revision:binding.rule_revision,parameter_id:'delay',operation:'set',value:15};
    const history=c.input.appRequests.historyRequests[0];
    const input={...c.input,deviceContent:{...c.input.deviceContent,historyBindings:[{member_id:X,request_id:history.request_id}]}};
    const old=vertical(previous,input),now=vertical(current,withDraft(input,[{scope:raw.scope,module_role:raw.module_role,changes:[change]}]));
    sameActual(now,old);assert.deepEqual(shape(now.r.assembly.element,true),expectedProgressiveModuleTree(shape(old.r.assembly.element),old.r.assembly.preview.view));
    const m=moduleFor(now.r,raw.scope),card=cardFor(now.r,raw.scope),p=one(previews(card));
    assert.strictEqual(m.learningResult,computed.full);
    assert.equal(m.learningResult.feedback.choice,'not_helpful');
    assert.equal(m.ruleProjection.rules[0].edges[1].current.state,'active_evidenced');
    assert.equal(one(get(p,'ps-module-detail__draft-before')).textContent,'0 s');
    assert.equal(one(get(p,'ps-module-detail__draft-after')).textContent,'15 s');
    assert.equal(now.r.appView.styxContext.result.learning.feedback.choice,'not_helpful');
    assert.equal(now.r.appView.historyProjections.entries[0].result.current_report.report.numeric,0);
    assert.equal(now.r.appView.historyProjections.entries[0].result.last_recorded_point.value,4);
    assert.equal(get(now.r.assembly.element,'ps-device-inventory__history').length,1);
    assert.ok(!JSON.stringify(appFacts(now.r)).includes('UNSAVED_LOCAL_DRAFT_ONLY'));
  });
  test('N4 foreign, missing, duplicate or structurally malformed optional draft requests are neutral in actual selected view',()=>{
    const c=helperContext(),old=vertical(previous,c.input),valid=request([timeout(15)]);
    const cases=[null,{},'bad',[null],new Array(1),[{}],[{...valid,extra:true}],
      [request([timeout(15)],{scope:{...scope,zone_id:'other'}})],
      [request([timeout(15)],{scope:{...scope,revision:7}})],
      [request([timeout(15)],{scope:{...scope,snapshot_id:'other'}})],
      [request([timeout(15)],{scope:{...scope,module_id:'other'}})],
      [request([timeout(15)],{module_role:'lux'})],[request(null)],[valid,valid],
      [request([timeout(15,{scope:{...scope,module_id:'other'}})])],
      [request([timeout(15,{module_role:'light'})])],
      [request([timeout(15,{helper_id:'not-declared'})])],
      [request([timeout(15,{helper_revision:'not-declared'})])],
      [request([timeout(15,{parameter_id:'not-declared'})])],
      [request([timeout(15),timeout(20)])],
      [request([timeout(15,{value:null})])]];
    for(const value of cases){const x=vertical(current,withDraft(c.input,value));sameActual(x,old);
      assert.equal(previews(x.r.assembly.element).length,0);assert.deepEqual(shape(x.r.assembly.element),expectedProgressiveModuleTree(shape(old.r.assembly.element),old.r.assembly.preview.view));}
    const absent={...c.input,companions:{...c.input.companions,parameterInputs:[]}};
    // The W04 helper adjunct depends on real parameter binding and may hold;
    // compare against the same no-parameter ordinary base, not full W04.
    const empty=vertical(previous,absent),x=vertical(current,withDraft(absent,[valid]));
    sameActual(x,empty);assert.deepEqual(shape(x.r.assembly.element),expectedProgressiveModuleTree(shape(empty.r.assembly.element),empty.r.assembly.preview.view));
  });
  test('N4 incomplete, signed-zero and unchanged values keep original parameter semantics',()=>{
    const c=helperContext(),orig=vertical(previous,c.input);
    for(const [edit,status,afterText] of [
      [timeout(-1),'incomplete','Kein Wert'],[timeout('15'),'incomplete','Kein Wert'],
      [{scope,module_role:role,binding_kind:'helper',helper_id:t.duration_helper_entity_id,
        parameter_id:t.duration_helper_parameter_id,operation:'unset'},'incomplete','Kein Wert'],
      [timeout(5),'unchanged','5 min'],[timeout(0),'review','0 min'],[timeout(-0),'review','-0 min']
    ]){
      const x=vertical(current,withDraft(c.input,[request([edit])]));sameActual(x,orig);
      const p=one(previews(x.r.assembly.element));assert.equal(p.getAttribute('data-draft-status'),status);
      assert.equal(one(get(p,'ps-module-detail__draft-before')).textContent,'5 min');
      assert.equal(one(get(p,'ps-module-detail__draft-after')).textContent,afterText);
      assert.deepEqual(shape(x.r.assembly.element,true),expectedProgressiveModuleTree(shape(orig.r.assembly.element),orig.r.assembly.preview.view));
    }
  });
  test('N4 direct existing renderer with actual draft verifies baseline and matched projected change, malformed derived previews neutral',()=>{
    const p=host(w04.zone_definition,w04.native_snapshot);
    const options={stockSnapshotText:format};
    const companions={ruleInputs:w04.ruleInputs,parameterInputs:w04.parameterInputs};
    const before=composeOld(doc(),p,companions,options);
    const ordinary={stockSnapshotText:format,ruleProjections:before.ruleProjections,
      parameterProjections:before.parameterProjections,learningProjections:before.learningProjections};
    const actual=projectionFor(before,scope,role),valid=draft({current:base,changes:[timeout(15)]});
    assert.deepEqual(valid.before,actual);
    const old=renderOld(doc(),p,ordinary);
    const good=render(doc(),p,{...ordinary,parameterDraftProjections:[valid]});
    assert.equal(previews(good).length,1);assert.deepEqual(shape(good,true),expectedProgressiveModuleTree(shape(old),before));
    const malformed=[
      { ...valid,before:{...valid.before,module_role:'light'}},
      { ...valid,scope:{...scope,snapshot_id:'old'}},
      { ...valid,statement_limit:'WRONG'},
      { ...valid,changed:true},
      { ...valid,candidate_complete:false},
      { ...valid,changes:[{...valid.changes[0],after:{...valid.changes[0].after}}]},
      { ...valid,changes:[{...valid.changes[0],parameter_id:'unknown'}]},
      { ...valid,changes:[{...valid.changes[0],changed:false}]},
      {...valid,after:{...valid.after,bindings:[...valid.after.bindings.slice(0,-1)]}}
    ];
    for(const candidates of [...malformed.map(x=>[x]),[valid,valid],null,{}]){
      const x=render(doc(),p,{...ordinary,parameterDraftProjections:candidates});
      assert.equal(previews(x).length,0);assert.deepEqual(shape(x),expectedProgressiveModuleTree(shape(old),before));
    }
    // Same external raw-entry path, not a reconstruction from the DTO.
    const composed=compose(doc(),p,{...companions,parameterDraftInputs:[request([timeout(15)])]},options);
    assert.deepEqual(shape(composed.element),shape(good));
    assert.deepEqual(Object.keys(composed),Object.keys(before));
  });
}
