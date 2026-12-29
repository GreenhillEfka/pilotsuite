import assert from 'node:assert/strict';
import test from 'node:test';
export function registerStyxExistingAppEvidenceTests({vertical,priorApp,styx,prepareAliases,fixture,plan}){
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
  function invoke(c,{fn=vertical,input=c.input,svg=true}={}){
    const doc=fixture.documentFixture(),formats=[],plans=[];
    if(svg)doc.createElementNS=function(ns,tag){
      assert.equal(ns,'http://www.w3.org/2000/svg');
      const el=this.createElement(tag);el.namespaceURI=ns;return el;
    };
    const result=fn(doc,input,{stockSnapshotText(member){
      assert.ok(c.members.includes(member),'same original Stock member, not history substitute');
      formats.push(member);
      return 'Fiktive Meldung '+member.id+' '+String(member.state)+(own(member,'unit')?' '+member.unit:'');
    },plan(surface,declarations){plans.push({surface,declarations});return plan(surface,declarations);}});
    assert.equal(result.status,'assembled');assert.equal(result.device_content_status,'included');
    assert.equal(result.assembly.element.parentNode,null);assert.strictEqual(result.assembly.element.ownerDocument,doc);
    assert.deepEqual(result.assembly.preview.placements.map(p=>p.id),['hero','devices']);
    assert.equal(plans.length,1);
    const devices=result.assembly.preview.placements.find(p=>p.id==='devices').content;
    const rows=walk(devices).filter(e=>e.className==='ps-device-inventory__member-row');
    const figures=walk(devices).filter(e=>e.className==='ps-device-inventory__history');
    assert.equal(rows.length,c.members.length);
    assert.equal(new Set(rows.map(e=>e.getAttribute('data-member-id'))).size,rows.length);
    assert.strictEqual(result.assembly.preview.view,result.appView.zoneViews[0]);
    assert.strictEqual(result.assembly.preview.view.element.parentNode,result.assembly.element);
    return {result,doc,formats,plans,devices,rows,figures};
  }
  const inputWith=(c,historyBindings,more={})=>({...c.input,...more,
    deviceContent:{...c.input.deviceContent,historyBindings}});
  const tree=e=>[e.tagName,e.className,[...e.attributes.entries()],e.ownText,e.children.map(tree)];
  const plainTree=e=>[e.tagName,e.className,[...e.attributes.entries()],e.ownText,
    e.children.filter(c=>c.className!=='ps-device-inventory__history').map(plainTree)];
  const rowOf=(a,id)=>a.rows.find(row=>row.getAttribute('data-member-id')===id);
  const oldReport=(row)=>walk(row).find(e=>e.className==='ps-device-inventory__report-value')?.textContent??null;
  const entryOf=(a,id)=>a.result.appView.historyProjections.entries.find(entry=>entry.request_id===id);
  const requestId=c=>c.input.appRequests.historyRequests[0].request_id;
  function figureOf(actual,member,request){
    assert.equal(actual.figures.length,1);
    const fig=actual.figures[0],local=rowOf(actual,member);
    assert.ok(local);assert.strictEqual(fig.parentNode,local);
    assert.strictEqual(local.children.at(-1),fig);
    assert.equal(fig.getAttribute('data-history-request-id'),request);
    const entry=entryOf(actual,request);
    assert.equal(entry.result.context.member_id,member);
    assert.deepEqual(entry.result.context.scope,entry.scope);
    for(const node of walk(fig))assert.ok(!['img','video','iframe','button','a'].includes(node.tagName));
    return {fig,entry,local};
  }

  function contrastRequest(c,{one=true,unit='fixture-other-unit',name='fictional-other-history',offset=100}={}){
    const base=c.input.appRequests.historyRequests[0],context={...base.context,source_id:'synthetic-explicit-other-recording',unit};
    const start=START+offset, end=start+20;
    return {request_id:name,context,window:{start_us:start,end_us:end},
      coverage:[{context,start_us:start,end_us:end,status:one?'covered':'unknown'}],
      samples:one?[{context,sample_id:'explicit-only-zero',timestamp_us:start+10,status:'recorded',value:0,unit}]:[],
      carry_in:null};
  }

  const out=a=>a.result.appView.styxContext.result;
  const req=(c,historySelection,profileQuestion,more={})=>{
    const appRequests={...c.input.appRequests,...more};
    appRequests.styxSelection={...appRequests.styxSelection,historySelection,profileQuestion};
    return appRequests;
  };
  const selection=c=>({member_id:X,request_id:requestId(c)});
  const profile=c=>({scope:c.zoneScope});
  const oldFacts=(value)=>{const copy={...value};delete copy.history_knowledge;delete copy.profile_knowledge;return copy;};
  const neutral=(facts,status)=>{assert.equal(facts.status,status);assert.equal(facts.recorded,null);assert.equal(facts.current,null);};
  test('S1 omitted optional questions preserve exact prior App/Styx facts with actual existing chart inputs, documents and W08',()=>{
    const c=context(A),a=invoke(c),app=a.result.appView;
    const before=priorApp({snapshot_id:SNAP,zoneViews:app.zoneViews,...c.input.appRequests});
    assert.deepEqual(app.styxContext,before.styxContext);
    for(const field of ['houseState','historyProjections','nativeInventories','templateOffers'])
      assert.deepEqual(app[field],before[field]);
    assert.ok(!own(out(a),'history_knowledge'));assert.ok(!own(out(a),'profile_knowledge'));
    assert.equal(out(a).document_knowledge.references[0].declared_validity,'conflict');
    assert.ok(out(a).learning);
  });
  test('S2 actual same selected App history and existing mini-chart: recorded four vs current true zero, explicit voluntary profile and separate player state',()=>{
    const c=context(A),base=invoke(c);
    const appRequests=req(c,selection(c),profile(c));
    const a=invoke(c,{input:inputWith(c,[selection(c)],{appRequests})}),facts=out(a);
    const {entry,fig}=figureOf(a,X,requestId(c)),h=facts.history_knowledge,p=facts.profile_knowledge;
    assert.deepEqual(entry.result.points.map(row=>row.value),[0,2,4]);
    assert.deepEqual(entry.result.segments.map(row=>row.point_indices),[[0,1],[2]]);
    assert.equal(h.status,'provided');assert.deepEqual(h.recorded,{supplied_point_count:3,gap_record_count:1,
      unproven_span_count:1,last_recorded:{value:4,unit:'lx',timestamp_us:START+20}});
    assert.deepEqual(h.recorder,{source_declared:true,time_basis:'unix_epoch_us',unit:'lx'});
    assert.equal(h.current.status,'reported_numeric');assert.equal(h.current.value,0);assert.equal(h.current.unit,'lx');
    assert.equal(h.current.reported_at,entry.result.current_report.report.reported_at);
    assert.ok(fig.textContent.includes('Letzter aufgezeichneter Messpunkt: 4 lx'));
    assert.deepEqual(p.selection,c.profile);assert.equal(p.status,'selected');
    assert.deepEqual(p.media_report,{status:'reported',reported_state:'paused',reported_at:null,source_declared:false});
    assert.deepEqual(oldFacts(facts),out(base));
    assert.deepEqual(a.result.appView.houseState,base.result.appView.houseState);
    for(const k of ['points','segments','gaps','sample_ids','source_id','carry_in'])assert.ok(!JSON.stringify(h).includes('"'+k+'"'));
    assert.ok(!JSON.stringify(h).includes('explicit-recorder-example'));
    assert.strictEqual(a.result.appView.zoneViews[0].moduleViews.find(m=>m.scope.module_id==='lighting').learningResult,
      c.input.companions.learningProjections[1].result);
  });
  test('S3 explicit second record source and other unit, no implicit first pick; empty history last is unknown not zero',()=>{
    const c=context(A),other=contrastRequest(c),empty=contrastRequest(c,{one:false,name:'fictional-empty-history',offset:200});
    const historyRequests=[c.input.appRequests.historyRequests[0],other,empty];
    const a=invoke(c,{input:inputWith(c,[{member_id:X,request_id:other.request_id}],
      {appRequests:req(c,{member_id:X,request_id:other.request_id},null,{historyRequests})})});
    const h=out(a).history_knowledge;
    const {entry}=figureOf(a,X,other.request_id);
    assert.equal(h.request_id,other.request_id);assert.equal(h.recorder.unit,other.context.unit);
    assert.deepEqual(h.recorded.last_recorded,{value:0,unit:other.context.unit,timestamp_us:other.window.start_us+10});
    assert.equal(h.current.value,0);assert.equal(h.current.unit,'lx');assert.equal(h.current.status,'unit_mismatch');
    assert.equal(h.current.same_unit,false);assert.equal(h.current.reported_at,entry.result.current_report.report.reported_at);
    assert.ok(!JSON.stringify(h).includes(other.context.source_id));assert.equal(out(a).profile_knowledge.status,'not_provided');
    const b=invoke(c,{input:{...c.input,appRequests:req(c,{member_id:X,request_id:empty.request_id},null,{historyRequests})}});
    const e=out(b).history_knowledge;
    assert.equal(e.status,'provided');assert.equal(e.recorded.supplied_point_count,0);assert.equal(e.recorded.last_recorded,null);
    assert.equal(e.recorded.unproven_span_count,1);assert.equal(e.current.value,0);
  });
  test('S4 same shared canonical member in retained foreign zone and wrong member/request remain neutral independently of valid profile',()=>{
    const c=context(A),otherApp=fixture.factory({native:false});
    const other=otherApp.zoneViews.find(view=>view.projection.zone_id===B);
    assert.ok(other);const foreignScope=other.moduleViews.find(m=>m.scope.module_id==='lighting').scope;
    const original=c.input.appRequests.historyRequests[0],ctx={...original.context,scope:foreignScope};
    const foreign={...original,request_id:'explicit-other-zone-history',context:ctx,
      coverage:original.coverage.map(x=>({...x,context:ctx})),samples:original.samples.map(x=>({...x,context:ctx})),
      carry_in:{...original.carry_in,context:ctx}};
    const historyRequests=[original,foreign],base={...c.input,otherZoneViews:[other]};
    let getterCalls=0;
    const getter={request_id:original.request_id,get member_id(){getterCalls++;return X;}};
    const cases=[{member_id:X,request_id:foreign.request_id},{member_id:c.camera,request_id:original.request_id},
      {member_id:c.anchorMember,request_id:original.request_id},{member_id:X,request_id:'missing'},
      {...selection(c),source_id:'not-declared-for-question'},getter,[selection(c),selection(c)],false];
    for(const q of cases){
      const a=invoke(c,{input:{...base,appRequests:req(c,q,profile(c),{historyRequests})}});
      neutral(out(a).history_knowledge,'unknown');
      assert.equal(out(a).profile_knowledge.status,'selected');assert.equal(a.figures.length,0);
      assert.strictEqual(a.result.appView.zoneViews[1],other);assert.equal(a.result.appView.historyProjections.entries.length,2);
      assert.equal(a.result.appView.houseState.members.filter(m=>m.id===X).length,1);
    }
    const a=invoke(c,{input:{...base,appRequests:req(c,selection(c),{scope:{...c.zoneScope,revision:'foreign'}},{historyRequests})}});
    assert.equal(out(a).history_knowledge.status,'provided');assert.equal(out(a).profile_knowledge.status,'unknown');
    assert.equal(out(a).profile_knowledge.selection,null);
    assert.equal(getterCalls,0);
  });
  test('S5 optional voluntary profile absence, ambiguity, no assigned media and foreign scope retain document and learning evidence',()=>{
    const c=context(A),base=invoke(c),old=out(base);
    const cases=[
      {rows:[],expect:'not_supplied'},
      {rows:[{scope:c.zoneScope,selection:null}],expect:'not_selected'},
      {rows:[{scope:c.zoneScope,selection:c.profile},{scope:c.zoneScope,selection:c.profile}],expect:'ambiguous'},
      {rows:[{scope:c.zoneScope,selection:{profile_id:c.profile.profile_id,label:c.profile.label}}],expect:'selected'},
    ];
    for(const {rows,expect} of cases){
      const a=invoke(c,{input:{...c.input,appRequests:req(c,null,profile(c),{profile_selections:rows})}});
      const f=out(a),p=f.profile_knowledge;
      neutral(f.history_knowledge,'not_provided');assert.equal(p.status,expect);assert.equal(p.media_report,null);
      if(expect==='selected')assert.equal(p.selection.media_member_id,null);else assert.equal(p.selection,null);
      assert.deepEqual(f.document_knowledge,old.document_knowledge);assert.deepEqual(f.learning,old.learning);
    }
    const noProfile=req(c,null,profile(c));delete noProfile.profile_selections;
    const b=invoke(c,{input:{...c.input,appRequests:noProfile}});
    assert.equal(out(b).profile_knowledge.status,'not_provided');
    assert.equal(out(b).profile_knowledge.reason,'profile_not_supplied');
  });
  test('S6 direct copied malformed history/evidence never asserts a present numeric result nor erases independently provided profile or documents',()=>{
    const c=context(A),a=invoke(c),app=a.result.appView,z=app.zoneViews[0],
      module=z.moduleViews.find(x=>x.scope.module_id==='lighting'),entry=app.historyProjections.entries[0];
    const prof={status:'provided',reason:'same_zone_existing_profile',profile:app.houseState.zones.find(x=>x.zone_id===A).selected_profile};
    const e={status:'provided',reason:'same_scope_existing_history',entry};
    const f=styx(z.projection,module,c.input.appRequests.styxSelection.documentRequest,{history:e,profile:prof});
    assert.equal(f.history_knowledge.status,'provided');assert.equal(f.profile_knowledge.status,'selected');
    for(const changed of [
      {...entry.result,current_report:{...entry.result.current_report,status:'unknown'}},
      {...entry.result,last_recorded_point:{...entry.result.last_recorded_point,value:0}},
      {...entry.result,coverage:[]},
      {...entry.result,points:entry.result.points.slice().reverse()},
      {...entry.result,current_report:{...entry.result.current_report,report:{...entry.result.current_report.report,numeric:3}}}
    ]){
      const invalid=styx(z.projection,module,c.input.appRequests.styxSelection.documentRequest,
        {history:{...e,entry:{...entry,result:changed}},profile:prof});
      neutral(invalid.history_knowledge,'unknown');
      assert.deepEqual(invalid.profile_knowledge,f.profile_knowledge);
      assert.deepEqual(invalid.document_knowledge,f.document_knowledge);
      assert.deepEqual(invalid.learning,f.learning);
    }
  });
}
