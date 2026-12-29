import test from 'node:test';
import assert from 'node:assert/strict';
import {legacyDeviceAppearance} from './fixtures/device-grouped-legacy-appearance.mjs';

/* Exact previous ordinary synthetic selected-pane contexts reused; only one
 * opt-in device history binding is added. No data/provider/DOM mount access.
 */
export function registerSelectedDeviceHistoryBindingTests({vertical,priorVertical,prepareAliases,fixture,w04,plan}){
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
  function sameAppOrdinary(before,after,c){
    const x=before.result.appView,y=after.result.appView;
    for(const key of ['houseState','historyProjections','templateOffers','nativeInventories','styxContext'])
      assert.deepEqual(y[key],x[key]);
    assert.deepEqual(y.zoneViews[0].projection,x.zoneViews[0].projection);
    if(c.scope.zone_id===A){
      assert.strictEqual(y.zoneViews[0].moduleViews.find(m=>m.scope.module_id==='lighting').learningResult,
        c.input.companions.learningProjections[1].result);
    }
    assert.deepEqual(after.formats.map(m=>m.id),before.formats.map(m=>m.id));
    const camera=walk(after.devices).filter(e=>e.className==='ps-device-inventory__camera-preview-kind');
    if(c.camera)assert.equal(camera.length,1);
  }
  function contrastRequest(c,{one=true,unit='fixture-other-unit',name='fictional-other-history',offset=100}={}){
    const base=c.input.appRequests.historyRequests[0],context={...base.context,source_id:'synthetic-explicit-other-recording',unit};
    const start=START+offset, end=start+20;
    return {request_id:name,context,window:{start_us:start,end_us:end},
      coverage:[{context,start_us:start,end_us:end,status:one?'covered':'unknown'}],
      samples:one?[{context,sample_id:'explicit-only-zero',timestamp_us:start+10,status:'recorded',value:0,unit}]:[],
      carry_in:null};
  }
  test('H1 actual V9 old selected pane and omission/empty-with-existing-App-history retain exact ordinary DOM, no implicit history binding',()=>{
    const c=context(A),old=invoke(c,{fn:priorVertical}),absent=invoke(c),empty=invoke(c,{input:inputWith(c,[])});
    for(const current of [absent,empty]){
      assert.equal(current.figures.length,0);assert.deepEqual(tree(legacyDeviceAppearance(current.result.assembly.element,old.result.assembly.element)),tree(old.result.assembly.element));
      sameAppOrdinary(old,current,c);
      assert.equal(current.result.appView.historyProjections.entries.length,1);
    }
  });

  test('H2 explicit unique local App history appears at bottom of exactly one existing device card; true zero/current vs latest, gaps and unrelated current App data preserved',()=>{
    const c=context(A),old=invoke(c),id=requestId(c),linked=invoke(c,{input:inputWith(c,[{member_id:X,request_id:id}])});
    const {fig,entry,local}=figureOf(linked,X,id);
    assert.deepEqual(entry.result.points.map(p=>p.value),[0,2,4]);
    assert.deepEqual(entry.result.segments.map(p=>p.point_indices),[[0,1],[2]]);
    assert.equal(entry.result.gaps.length,1);assert.equal(entry.result.last_recorded_point.value,4);
    assert.equal(entry.result.current_report.report.numeric,0);
    assert.equal(oldReport(local),oldReport(rowOf(old,X)));
    assert.deepEqual(plainTree(linked.result.assembly.element),plainTree(old.result.assembly.element));
    assert.deepEqual(linked.rows.map(r=>r.getAttribute('data-member-id')),old.rows.map(r=>r.getAttribute('data-member-id')));
    sameAppOrdinary(old,linked,c);
    assert.equal(fig.getAttribute('data-history-status'),'recorded_with_gaps');
    const plot=walk(fig).find(e=>e.getAttribute('class')==='ps-device-inventory__history-plot');
    assert.ok(plot);assert.equal(plot.namespaceURI,'http://www.w3.org/2000/svg');
    const points=walk(plot).filter(e=>e.tagName==='circle'),segments=walk(plot).filter(e=>e.tagName==='polyline');
    assert.deepEqual(points.map(e=>e.getAttribute('data-point-index')),['0','1','2']);
    assert.equal(segments.length,1);assert.equal(segments[0].getAttribute('points').split(' ').length,2);
    assert.deepEqual(points.filter(e=>e.getAttribute('data-latest-recorded')==='true').map(e=>e.getAttribute('data-point-index')),['2']);
    assert.equal(walk(fig).find(e=>e.className==='ps-device-inventory__history-latest-value').textContent,
      'Letzter aufgezeichneter Messpunkt: 4 lx');
    assert.ok(walk(fig).some(e=>e.className==='ps-device-inventory__history-gap-note'));
  });

  test('H3 explicit one-point/empty result and distinct recorder source/unit/window selected by request identity, never inferred from current report or other history',()=>{
    const c=context(A),original=c.input.appRequests.historyRequests[0];
    const other=contrastRequest(c),empty=contrastRequest(c,{one:false,name:'fictional-empty-history',offset:200});
    const appRequests={...c.input.appRequests,historyRequests:[original,other,empty]};
    const one=invoke(c,{input:inputWith(c,[{member_id:X,request_id:other.request_id}],{appRequests})});
    const o=figureOf(one,X,other.request_id);
    assert.equal(one.result.appView.historyProjections.entries.length,3);
    assert.equal(o.entry.result.context.source_id,other.context.source_id);
    assert.equal(o.entry.result.context.unit,other.context.unit);
    assert.deepEqual(o.entry.result.window,other.window);
    assert.equal(o.entry.result.points.length,1);assert.equal(o.entry.result.points[0].value,0);
    assert.equal(o.entry.result.last_recorded_point.value,0);
    assert.equal(o.entry.result.current_report.report.numeric,0);
    assert.equal(o.entry.result.current_report.report.unit,'lx');
    assert.equal(o.entry.result.current_report.status,'unit_mismatch');
    assert.equal(o.fig.getAttribute('data-history-status'),'recorded');
    assert.equal(walk(o.fig).filter(e=>e.tagName==='circle').length,1);
    assert.equal(walk(o.fig).filter(e=>e.tagName==='polyline').length,0);
    assert.equal(walk(o.fig).find(e=>e.tagName==='circle').getAttribute('data-latest-recorded'),'true');
    assert.equal(walk(o.fig).find(e=>e.className==='ps-device-inventory__history-latest-value').textContent,
      'Letzter aufgezeichneter Messpunkt: 0 '+other.context.unit);
    const noPlot=invoke(c,{input:inputWith(c,[{member_id:X,request_id:other.request_id}],{appRequests}),svg:false});
    const fallback=figureOf(noPlot,X,other.request_id).fig;
    assert.equal(walk(fallback).filter(e=>e.tagName==='svg').length,0);
    assert.ok(fallback.textContent.includes('Diagrammdarstellung nicht verfügbar.'));
    assert.ok(fallback.textContent.includes('Letzter aufgezeichneter Messpunkt: 0 '+other.context.unit));
    const no=invoke(c,{input:inputWith(c,[{member_id:X,request_id:empty.request_id}],{appRequests})});
    const n=figureOf(no,X,empty.request_id);
    assert.equal(n.entry.result.points.length,0);assert.equal(n.entry.result.last_recorded_point,null);
    assert.equal(n.entry.result.current_report.report.numeric,0);
    assert.equal(n.fig.getAttribute('data-history-status'),'unknown');
    assert.equal(walk(n.fig).filter(e=>e.tagName==='svg'||e.tagName==='circle').length,0);
    assert.equal(walk(n.fig).filter(e=>e.className==='ps-device-inventory__history-latest-value').length,0);
    assert.ok(n.fig.textContent.includes('Keine vorgelegten Messpunkte'));
  });

  test('H4 invalid/missing/duplicate/malformed/non-local opt-ins never hide ordinary Devices or choose an implicit chart; literal getter never read',()=>{
    const c=context(A),old=invoke(c),id=requestId(c),other=contrastRequest(c);
    const appRequests={...c.input.appRequests,historyRequests:[c.input.appRequests.historyRequests[0],other]};
    const exact={member_id:X,request_id:id};let getterCalls=0;
    const getter={request_id:id,get member_id(){getterCalls++;return X;}};
    const listGetter=[];Object.defineProperty(listGetter,0,{enumerable:true,get(){getterCalls++;return exact;}});
    const cases=[null,false,{},[{member_id:X,request_id:'missing'}],
      [{member_id:c.camera,request_id:id}],[{member_id:c.anchorMember,request_id:id}],
      [exact,exact],[exact,{member_id:X,request_id:other.request_id}],
      [{member_id:X,request_id:id,source_id:'chosen-other-source'}],
      [{member_id:X,request_id:id,entry:old.result.appView.historyProjections.entries[0]}],
      [exact,{member_id:'unknown-ordinary-member',request_id:other.request_id}],[getter],listGetter];
    for(const bindings of cases){
      const current=invoke(c,{input:inputWith(c,bindings,{appRequests})});
      assert.equal(current.figures.length,0);
      assert.deepEqual(tree(current.result.assembly.element),tree(old.result.assembly.element));
      assert.equal(current.result.appView.historyProjections.entries.length,2);
      assert.deepEqual(current.formats.map(m=>m.id),old.formats.map(m=>m.id));
    }
    assert.equal(getterCalls,0);
  });

  test('H5 same explicit shared canonical member in another retained same-snapshot zone cannot borrow its App history result; local request still valid',()=>{
    const c=context(A),otherApp=fixture.factory({native:false});
    const other=otherApp.zoneViews.find(view=>view.projection.zone_id===B);
    assert.ok(other);const otherModule=other.moduleViews.find(m=>m.scope.module_id==='lighting');
    const original=c.input.appRequests.historyRequests[0],ctx={...original.context,scope:otherModule.scope};
    const foreign={...original,request_id:'explicit-other-zone-history',context:ctx,
      coverage:original.coverage.map(x=>({...x,context:ctx})),samples:original.samples.map(x=>({...x,context:ctx})),
      carry_in:{...original.carry_in,context:ctx}};
    const appRequests={...c.input.appRequests,historyRequests:[original,foreign]};
    const mismatch=invoke(c,{input:inputWith(c,[{member_id:X,request_id:foreign.request_id}],{otherZoneViews:[other],appRequests})});
    assert.equal(mismatch.figures.length,0);
    assert.strictEqual(mismatch.result.appView.zoneViews[1],other);
    assert.equal(mismatch.result.appView.historyProjections.entries[1].result.context.scope.zone_id,B);
    assert.equal(mismatch.result.appView.houseState.members.filter(m=>m.id===X).length,1);
    const good=invoke(c,{input:inputWith(c,[{member_id:X,request_id:original.request_id}],{otherZoneViews:[other],appRequests})});
    figureOf(good,X,original.request_id);
    assert.strictEqual(good.result.appView.zoneViews[1],other);
    assert.deepEqual(good.result.appView.historyProjections,mismatch.result.appView.historyProjections);
  });

  test('H6 actual same W04 helper, Devices, separate native anchor and report source/time remain intact with one explicit requested local numeric helper history',()=>{
    const c=w04Inputs(),t=w04.fixture_asserted_links.timer_start,alias=w04.zone_definition.memberships.find(m=>m.entity_id===t.duration_helper_entity_id);
    assert.ok(alias);
    const context={scope:t.scope,member_id:alias.member_id,reference_id:null,
      source_id:'fictional-helper-recorder',unit:'min',time_basis:'unix_epoch_us'};
    const req={request_id:'fictional-helper-history',context,window:{start_us:START,end_us:START+20},
      coverage:[{context,start_us:START,end_us:START+20,status:'covered'}],
      samples:[{context,sample_id:'recorded-first',timestamp_us:START,value:0,unit:'min',status:'recorded'},
        {context,sample_id:'recorded-last',timestamp_us:START+20,value:3,unit:'min',status:'recorded'}],
      carry_in:null};
    const appRequests={historyRequests:[req]};
    const old=invoke(c,{input:{...c.input,appRequests}});
    const current=invoke(c,{input:inputWith(c,[{member_id:alias.member_id,request_id:req.request_id}],{appRequests})});
    const linked=figureOf(current,alias.member_id,req.request_id);
    assert.equal(linked.entry.result.last_recorded_point.value,3);
    assert.equal(linked.entry.result.current_report.report.numeric,5);
    assert.equal(walk(linked.fig).find(e=>e.className==='ps-device-inventory__history-latest-value').textContent,
      'Letzter aufgezeichneter Messpunkt: 3 min');
    assert.equal(oldReport(linked.local),oldReport(rowOf(old,alias.member_id)));
    assert.equal(current.result.helper_metadata_status.status,'included');
    assert.deepEqual(current.result.helper_metadata_status,old.result.helper_metadata_status);
    assert.deepEqual(plainTree(current.result.assembly.element),plainTree(old.result.assembly.element));
    const projection=current.result.appView.zoneViews[0].projection;
    assert.equal(projection.presence_anchor_report.report.state,'off');
    assert.ok(!projection.memberships.some(m=>m.id===c.anchorMember));
    assert.deepEqual(current.result.appView.houseState,old.result.appView.houseState);
  });
}
