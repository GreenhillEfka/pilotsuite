import test from 'node:test';
import assert from 'node:assert/strict';

/* New host-only integrated fixture. Actual combined current components, one
 * owner/pane, original synthetic W08/App fixture and lifecycle DOM shim. No
 * device/provider call, no independent re-rendering of optional sections.
 */
export function registerCombinedSelectedPaneIntegrationTests({create,prepareAliases,fixture,plan}){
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

  function cameraFacts(devices,c){
    const rows=walk(devices),find=key=>rows.filter(e=>e.className==='ps-device-inventory__camera-'+key);
    assert.equal(find('preview-kind').length,1);assert.equal(find('captured-at').length,1);
    assert.equal(find('preview-kind')[0].textContent,'Vorschauart: '+(c.cameraPreview.preview_kind==='still'?'Standbild gemeldet':'unbekannt'));
    assert.equal(find('captured-at')[0].textContent,'Aufnahmezeit: '+(c.cameraPreview.captured_at===null?'unbekannt':c.cameraPreview.captured_at+' (gemeldet)'));
    for(const [field,key] of [['reported_at','reported-at'],['fetched_at','fetched-at']]){
      assert.equal(find(key).length,c.cameraPreview[field]===null?0:1);
      if(c.cameraPreview[field]!==null)assert.ok(find(key)[0].textContent.includes(c.cameraPreview[field]));
    }
  }
  function combinedFacts(result,c){
    const app=result.appView,view=app.zoneViews[0],module=view.moduleViews.find(m=>m.scope.module_id==='lighting');
    assert.equal(app.zoneViews.length,1);assert.strictEqual(result.assembly.preview.view,view);
    assert.deepEqual(result.assembly.preview.placements.map(p=>p.id),['hero','devices']);
    assert.equal(app.houseState.zones.length,1);assert.equal(app.houseState.members.length,c.members.length);
    assert.equal(new Set(app.houseState.members.map(m=>m.id)).size,c.members.length);
    const houseZone=app.houseState.zones[0];assert.equal(houseZone.zone_id,c.scope.zone_id);
    assert.equal(houseZone.selected_profile.status,'selected');
    assert.equal(houseZone.selected_profile.profile_id,c.profile.profile_id);
    assert.equal(houseZone.selected_profile.media_member_id,c.media);
    const inventory=app.nativeInventories.entries[0].result;
    assert.equal(inventory.scripts.length,1);assert.equal(inventory.scripts[0].native.native_id,c.script);
    assert.equal(inventory.scenes.length,1);assert.equal(inventory.automations.length,1);
    assert.equal(app.styxContext.status,'projected');assert.equal(app.styxContext.scope.zone_id,c.scope.zone_id);
    const docs=app.styxContext.result.document_knowledge;
    assert.equal(docs.status,'provided');assert.deepEqual(docs.references,[c.docReference]);
    assert.equal(app.historyProjections.status,'provided');
    const history=app.historyProjections.entries[0].result;
    assert.deepEqual(history.points.map(x=>x.value),[0,2,4]);assert.deepEqual(history.segments.map(x=>x.point_indices),[[0,1],[2]]);
    assert.equal(history.gaps.length,1);assert.equal(history.current_report.report.numeric,0);
    assert.equal(app.templateOffers.entries.length,1);assert.equal(app.templateOffers.entries[0].status,'projected');
    assert.strictEqual(module.ruleProjection,view.ruleProjections[0]);
    assert.ok(view.parameterProjections.includes(module.parameterProjections.light));
    assert.ok(view.parameterProjections.includes(module.parameterProjections.lux));
    if(c.scope.zone_id===A){
      assert.strictEqual(module.learningResult,c.input.companions.learningProjections[1].result);
      assert.strictEqual(view.moduleViews.find(m=>m.scope.module_id==='overview').learningResult,
        c.input.companions.learningProjections[0].result);
    }else assert.equal(module.learningResult,null);
    assert.equal(result.device_content_status,'included');
    assert.equal(view.projection.memberships.filter(m=>m.id===c.camera).length,1);
    assert.equal(view.projection.memberships.filter(m=>m.id===c.media).length,1);
    assert.ok(!view.projection.memberships.some(m=>m.id===c.anchorMember));
    assert.ok(!view.projection.members.some(m=>m.id===c.anchorMember));
    if(c.scope.zone_id===A)assert.equal(view.projection.presence_anchor_report.report.state,'off');
    else assert.equal(own(view.projection,'presence_anchor_report'),false);
    const devices=result.assembly.preview.placements.find(p=>p.id==='devices').content;
    assert.ok(!walk(devices).some(e=>['img','video','iframe','button','a'].includes(e.tagName)));
    cameraFacts(devices,c);
    const camReport=view.projection.members.find(m=>m.id===c.camera);
    assert.equal(camReport.reported_at,null); // no borrowing camera-side metadata
    return {app,view,module,devices};
  }
  test('C1 one existing selected owner A→B→A with original W08, history, graph, parameters and all explicit scoped App/Devices requests',()=>{
    const h=hostDOM(),a=context(A),b=context(B,false);
    select(h,1,a);const first=mounted(h,deliver(h,1,a),a,1),factsA=combinedFacts(first,a),elA=first.assembly.element;
    assert.strictEqual(h.doc.activeElement,h.outside);
    select(h,2,b);const before=h.counters();
    assert.equal(deliver(h,1,a).status,'ignored-stale');
    assert.equal(deliver(h,2,a).status,'ignored-context');unchanged(h,before,elA);
    const second=mounted(h,deliver(h,2,b),b,2);const factsB=combinedFacts(second,b),elB=second.assembly.element;
    assert.equal(elA.parentNode,null);assert.notStrictEqual(factsA.app,factsB.app);
    assert.notEqual(factsB.app.styxContext.result.document_knowledge.references[0].document_id,a.docReference.document_id);
    assert.ok(!factsB.app.nativeInventories.entries[0].result.scripts.some(row=>row.native.native_id===a.script));
    assert.equal(factsB.app.houseState.zones[0].selected_profile.profile_id,b.profile.profile_id);
    select(h,3,a);const third=mounted(h,deliver(h,3,a),a,3),factsAgain=combinedFacts(third,a);
    assert.equal(elB.parentNode,null);assert.deepEqual(factsAgain.app.styxContext.result.document_knowledge,
      factsA.app.styxContext.result.document_knowledge);
    assert.strictEqual(factsAgain.module.learningResult,factsA.module.learningResult);
    assert.equal(h.focusCalls.length,0);assert.strictEqual(h.doc.activeElement,h.outside);
  });

  test('C2 omitted optional App envelope preserves original composed zone and W08; no fabricated profile, documents, native script, camera preview or history',()=>{
    const h=hostDOM(),a=context(A);select(h,1,a);
    const {appRequests,...oldInput}=a.input;
    const entity_metadata=a.entity_metadata.map(row=>{const {camera_preview,...prior}=row;return prior;});
    const result=mounted(h,deliver(h,1,a,{...oldInput,deviceContent:{entity_metadata}}),a,1);
    const app=result.appView,view=app.zoneViews[0];
    assert.strictEqual(view.moduleViews.find(m=>m.scope.module_id==='lighting').learningResult,
      a.input.companions.learningProjections[1].result);
    assert.equal(app.historyProjections.status,'not_provided');
    assert.equal(app.templateOffers.status,'not_provided');
    assert.equal(app.nativeInventories.status,'not_provided');
    assert.equal(app.styxContext.status,'not_selected');
    assert.equal(own(app.houseState.zones[0],'selected_profile'),false);
    assert.equal(app.houseState.members.length,a.members.length);
    assert.equal(result.device_content_status,'included');
    const devices=result.assembly.preview.placements.find(p=>p.id==='devices').content;
    assert.equal(walk(devices).filter(e=>e.className==='ps-device-inventory__camera-preview-kind').length,0);
  });

  test('C3 invalid explicit isolated profile/document/camera contexts stay neutral on the same real selected pane; earlier W08/History/Script remain',()=>{
    const h=hostDOM(),a=context(A),foreign=context(B,false);select(h,1,a);
    const badDoc={...a.input.appRequests.styxSelection.documentRequest,scope:foreign.moduleScope};
    const appRequests={...a.input.appRequests,
      profile_selections:[...a.input.appRequests.profile_selections,...a.input.appRequests.profile_selections],
      styxSelection:{scope:a.moduleScope,documentRequest:badDoc}};
    const entity_metadata=a.entity_metadata.map(row=>row.member_id===a.camera?
      {...row,camera_preview:{...row.camera_preview,captured_at:'not-a-timestamp'}}:row);
    const result=mounted(h,deliver(h,1,a,{...a.input,appRequests,deviceContent:{entity_metadata}}),a,1);
    const app=result.appView,projection=app.zoneViews[0].projection;
    assert.equal(app.houseState.zones[0].selected_profile.status,'ambiguous');
    assert.equal(app.houseState.zones[0].selected_profile.profile_id,null);
    assert.equal(app.styxContext.status,'projected');
    const docs=app.styxContext.result.document_knowledge;
    assert.equal(docs.status,'unknown');assert.equal(docs.reason,'document_scope_mismatch');
    assert.deepEqual(docs.references,[]);
    assert.equal(result.device_content_status,'held');
    assert.deepEqual(result.assembly.preview.placements.map(p=>p.id),['hero']);
    assert.equal(app.nativeInventories.entries[0].result.scripts[0].native.native_id,a.script);
    assert.deepEqual(app.historyProjections.entries[0].result.points.map(p=>p.value),[0,2,4]);
    assert.strictEqual(app.zoneViews[0].moduleViews.find(m=>m.scope.module_id==='lighting').learningResult,
      a.input.companions.learningProjections[1].result);
    assert.equal(projection.members.length,a.members.length);
    assert.equal(app.houseState.members.length,a.members.length);
  });

  test('C4 foreign current App module context, forbidden outer override and caught reentrant component callback never replace existing pane; exact retry',()=>{
    const h=hostDOM(),a=context(A),b=context(B,false);select(h,1,a);
    const first=mounted(h,deliver(h,1,a),a,1).assembly.element;
    select(h,2,b);const priorCalls=h.replacements.length;
    const foreign={...b.input,appRequests:{...b.input.appRequests,styxSelection:a.input.appRequests.styxSelection}};
    assert.throws(()=>deliver(h,2,b,foreign),TypeError);
    h.intact(first);assert.equal(h.replacements.length,priorCalls);
    const previous=h.counters();
    const wrong={...b.input,appRequests:{...b.input.appRequests,snapshot_id:'foreign'}};
    // Exact current selected-pane App request envelope owns this closed-key
    // rejection. It must precede any ordinary producer/formatter/DOM work.
    assert.throws(()=>deliver(h,2,b,wrong),/Expected explicit selected Stock pane declarations/);
    unchanged(h,previous,first);
    let tried=false;
    h.formatHook(()=>{if(tried)return;tried=true;assert.throws(()=>select(h,3,a),/VIEW_DELIVERY_IN_PROGRESS/);});
    const held=deliver(h,2,b);assert.equal(held.status,'held');
    h.intact(first);assert.equal(h.replacements.length,priorCalls);
    assert.ok(tried);assert.strictEqual(h.doc.activeElement,h.outside);
    h.formatHook(null);
    const r=deliver(h,2,b);assert.equal(r.status,'mounted');combinedFacts(r.result,b);
    assert.equal(h.replacements.length,priorCalls+1);assert.equal(first.parentNode,null);
  });
}
