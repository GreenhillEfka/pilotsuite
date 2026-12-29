import test from 'node:test';
import assert from 'node:assert/strict';
import {legacyDeviceAppearance} from './fixtures/device-grouped-legacy-appearance.mjs';

/* Independent selected/DeviceContent mini-history integration only. Actual V9 synthetic test fixture setup reused; no renderer geometry review or real HA/browser. */
export function registerIndependentSelectedMiniHistory({previous,current,create,prepareAliases,fixture,w04,plan,overview,scene,makeLayout,computed}){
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

  // The above two fixture helpers are exact inert caller/document setup from
  // the existing V9 combined-selected-pane test (not its tests or product).
  // Only this test extends the injected document with SVG namespace support.
  const svgNS='http://www.w3.org/2000/svg';
  function hdoc(){const h=hostDOM();h.doc.createElementNS=(ns,tag)=>{assert.equal(ns,svgNS);const e=h.doc.createElement(tag);e.namespaceURI=ns;return e;};return h;}
  const classList=e=>((typeof e.className==='string'&&e.className)||e.getAttribute?.('class')||'').split(' ');
  const get=(e,k)=>walk(e).filter(x=>classList(x).includes(k));
  const historyFigures=e=>get(e,'ps-device-inventory__history');
  const one=a=>{assert.equal(a.length,1);return a[0];};
  const devices=r=>one(r.assembly.preview.placements.filter(p=>p.id==='devices')).content;
  function shape(e,omit=false){
    // Compare all ordinary visible values/attributes/tree unchanged, dropping
    // only the optional figure (never stripping ordinary camera/parameter UI).
    const children=e.children.filter(x=>!omit||!classList(x).includes('ps-device-inventory__history'));
    const direct=String(e.textContent).slice(0,Math.max(0,String(e.textContent).length-e.children.map(x=>String(x.textContent)).join('').length));
    return [e.tagName,e.className,direct,e.attributes instanceof Map?[...e.attributes]:Object.entries(e.attributes??{}),children.map(x=>shape(x,omit))];
  }
  function direct(h,c,fn=current,input=c.input){
    const r=fn(h.doc,input,{plan:h.options.plan,stockSnapshotText:h.options.stockSnapshotText});
    assert.equal(r.status,'assembled');assert.equal(r.device_content_status,'included');
    assert.equal(r.assembly.element.parentNode,null);assert.equal(r.assembly.preview.view,r.appView.zoneViews[0]);
    assert.deepEqual(r.assembly.preview.placements.map(p=>p.id),['hero','devices']);
    assert.equal(r.appView.zoneViews[0].projection.zone_id,c.scope.zone_id);
    assert.deepEqual(h.pane.children,[h.existing]);return r;
  }
  function historyRequest(c,{id,source,windowStart=START,values=[9,2,0],member=X,unit='lx',reference='selected-lux',moduleScope=c.moduleScope}){
    const scopeContext={scope:moduleScope,member_id:member,reference_id:reference,source_id:source,unit,time_basis:'unix_epoch_us'};
    return {request_id:id,context:scopeContext,window:{start_us:windowStart,end_us:windowStart+20},
      coverage:[{context:scopeContext,start_us:windowStart,end_us:windowStart+10,status:'covered'},
        {context:scopeContext,start_us:windowStart+10,end_us:windowStart+20,status:'unknown'}],
      samples:[{context:scopeContext,sample_id:id+'-start',timestamp_us:windowStart,status:'recorded',value:values[0],unit},
        {context:scopeContext,sample_id:id+'-middle',timestamp_us:windowStart+10,status:'recorded',value:values[1],unit},
        {context:scopeContext,sample_id:id+'-gap',timestamp_us:windowStart+15,status:'unknown',value:null,unit:null},
        {context:scopeContext,sample_id:id+'-last',timestamp_us:windowStart+20,status:'recorded',value:values[2],unit}],
      carry_in:null};
  }
  const opts=(c,historyRequests,bindings,extra={})=>({...c.input,...extra,
    appRequests:{...(c.input.appRequests??{}),historyRequests},
    deviceContent:{...(c.input.deviceContent??{}),historyBindings:bindings}});
  const existingReq=c=>c.input.appRequests.historyRequests[0];
  const bind=(member_id,request_id)=>({member_id,request_id});
  const normal=(r,c)=>{
    const v=r.appView.zoneViews[0],d=devices(r);
    assert.equal(v.projection.zone_id,c.scope.zone_id);
    assert.equal(get(r.assembly.element,'ps-module-detail').length,1);
    assert.equal(get(r.assembly.element,'ps-device-inventory').length,1);
    assert.equal(get(d,'ps-device-inventory__camera-preview-kind').length,1);
    assert.equal(get(d,'ps-device-inventory__camera-captured-at').length,1);
    const module=v.moduleViews.find(m=>m.scope.module_id==='lighting');
    assert.ok(module.ruleProjection);assert.ok(module.parameterProjections.light);assert.ok(module.parameterProjections.lux);
    if(c.scope.zone_id===A)
      assert.equal(module.learningResult,c.input.companions.learningProjections[1].result);
    else assert.equal(module.learningResult,null);
    return {v,d,module};
  };
  function assertOneHistory(r,c,req,last,unit='lx'){
    const e=one(r.appView.historyProjections.entries.filter(x=>x.request_id===req.request_id));
    assert.deepEqual(e.result.context,req.context);assert.deepEqual(e.result.window,req.window);
    assert.equal(e.result.last_recorded_point.value,last);assert.equal(e.result.last_recorded_point.unit,unit);
    assert.equal(e.scope.zone_id,c.scope.zone_id);assert.equal(e.scope.snapshot_id,c.scope.snapshot_id);
    const f=one(historyFigures(devices(r)));
    assert.equal(f.getAttribute('data-history-request-id'),req.request_id);
    assert.equal(f.getAttribute('data-history-status'),'recorded_with_gaps');
    assert.equal(one(get(f,'ps-device-inventory__history-latest-value')).textContent,'Letzter aufgezeichneter Messpunkt: '+last+' '+unit);
    assert.equal(get(f,'ps-device-inventory__history-point').length,3);
    assert.equal(get(f,'ps-device-inventory__history-segment').length,1);
    assert.equal(one(get(f,'ps-device-inventory__history-latest')).getAttribute('data-latest-recorded'),'true');
    assert.equal(one(get(f,'ps-device-inventory__history-limit')).textContent,'Aktuelle Gerätemeldung bleibt separat; keine Hochrechnung.');
    assert.equal(get(f,'ps-device-inventory__history-gap-note').length,1);
    // The value stays in the already present device row, not a second list.
    assert.ok(f.parentNode!==null&&walk(devices(r)).includes(f.parentNode));
    return e;
  }
  test('selected old omission with actual App history and current camera/graph/W08 leaves identical, optional figure never inferred',()=>{
    for(const z of [A,B]){
      const c=context(z),h1=hdoc(),h2=hdoc(),h3=hdoc(),old=direct(h1,c,previous),now=direct(h2,c);
      const empty=direct(h3,c,current,opts(c,c.input.appRequests.historyRequests,[]));
      for(const r of [old,now,empty]){
        normal(r,c);assert.equal(historyFigures(devices(r)).length,0);
        assert.equal(r.appView.historyProjections.entries.length,1);
      }
      // The supplied B role assessment now intentionally renders one N3
      // proposal in the current pane, not in the historical V9 comparator.
      // Assert that exact owned adjunct first, then compare every other DOM
      // node. Omitted vs empty history binding must still be fully identical.
      const offerClass='ps-module-detail__template-offer';
      assert.equal(get(old.assembly.element,offerClass).length,0);
      assert.deepEqual(now.appView.templateOffers,old.appView.templateOffers);
      assert.deepEqual(empty.appView.templateOffers,old.appView.templateOffers);
      const entry=one(now.appView.templateOffers.entries);
      assert.deepEqual(entry.scope,c.moduleScope);
      assert.equal(entry.module_role,'light');
      assert.equal(entry.status,'projected');
      const shapeWithoutOffer=(node,offer)=>{
        const children=node.children.filter(child=>child!==offer);
        const direct=String(node.textContent).slice(0,Math.max(0,String(node.textContent).length-node.children.map(child=>String(child.textContent)).join('').length));
        return [node.tagName,node.className,direct,node.attributes instanceof Map?[...node.attributes]:Object.entries(node.attributes??{}),children.map(child=>shapeWithoutOffer(child,offer))];
      };
      if(z===A){
        assert.equal(entry.result.reason,'COVERAGE_UNCLEAR');
        assert.equal(entry.result.proposal,null);
        for(const result of [now,empty]){
          assert.equal(get(result.assembly.element,offerClass).length,0);
          assert.deepEqual(shape(legacyDeviceAppearance(result.assembly.element,old.assembly.element)),shape(old.assembly.element));
        }
      }else{
        assert.equal(entry.result.reason,'DESCRIPTIVE_TEMPLATE_OFFERED');
        assert.equal(entry.result.coverage_result.zustand,'belegte Lücke');
        const proposal=entry.result.proposal;
        assert.equal(proposal.template_id,'presence-driven-light');
        assert.equal(proposal.template_version,1);
        assert.equal(proposal.metadata_only,true);
        assert.equal(proposal.user_review_required,true);
        for(const result of [now,empty]){
          const offer=one(get(result.assembly.element,offerClass));
          const owner=one(get(result.assembly.element,'ps-module-detail__module').filter(card=>card.getAttribute('data-module-id')===c.moduleScope.module_id));
          assert.strictEqual(offer.parentNode,owner);
          assert.equal(offer.getAttribute('data-template-role'),'light');
          assert.equal(offer.getAttribute('data-template-id'),proposal.template_id);
          assert.equal(offer.getAttribute('data-template-version'),'1');
          assert.ok(offer.textContent.includes(proposal.label));
          assert.ok(offer.textContent.includes('Nur Vorschlag zur bewussten Prüfung. Keine eingerichtete Regel, keine Übernahme oder Ausführung.'));
          assert.ok(walk(offer).every(node=>!['button','a','input','select','textarea','form'].includes(node.tagName)));
          assert.deepEqual(shapeWithoutOffer(legacyDeviceAppearance(result.assembly.element,old.assembly.element),offer),shape(old.assembly.element));
        }
      }
      assert.deepEqual(shape(empty.assembly.element),shape(now.assembly.element));
      assert.deepEqual(now.appView.historyProjections,old.appView.historyProjections);
      assert.deepEqual(empty.appView.historyProjections,old.appView.historyProjections);
      assert.deepEqual(h2.formats.map(x=>x.id),h1.formats.map(x=>x.id));assert.deepEqual(h3.formats.map(x=>x.id),h1.formats.map(x=>x.id));
    }
  });
  test('two actual history requests same member, different declared source/window: only explicitly selected request gets figure',()=>{
    const c=context(A),first=existingReq(c),second=historyRequest(c,{id:'fictive-alt-history-a',source:'fictive-alt-recorder',windowStart:START+100,values:[8,3,0]}),
      third=historyRequest(c,{id:'fictive-alt-unit-a',source:'fictive-alt-unit-recorder',windowStart:START+200,values:[2,1.5,1.75],unit:'klx'});
    for(const requests of [[first,second,third],[third,second,first]]){
      const hb=hdoc(),base=direct(hb,c,current,opts(c,requests,[]));
      for(const [req,last,unit] of [[first,4,'lx'],[second,0,'lx'],[third,1.75,'klx']]){
        const h=hdoc(),input=opts(c,requests,[bind(X,req.request_id)]),before=JSON.stringify(input.appRequests),r=direct(h,c,current,input);
        normal(r,c);const e=assertOneHistory(r,c,req,last,unit);
        assert.equal(e.result.current_report.report.numeric,0);
        assert.equal(e.result.current_report.report.unit,'lx');
        assert.equal(e.result.current_report.same_unit,unit==='lx');
        assert.equal(e.result.current_report.status,unit==='lx'?'reported_numeric':'unit_mismatch');
        assert.equal(JSON.stringify(input.appRequests),before);
        assert.deepEqual(r.appView.historyProjections,base.appView.historyProjections);
        assert.deepEqual(shape(r.assembly.element,true),shape(base.assembly.element));
        assert.deepEqual(h.formats.map(x=>x.id),hb.formats.map(x=>x.id));
      }
    }
  });
  test('shared ordinary member in explicitly retained other zone is never a substitute for selected local history',()=>{
    const b=context(B),hb=hdoc(),priorB=direct(hb,b),viewB=priorB.appView.zoneViews[0],oldB=shape(priorB.assembly.element);
    const a=context(A),reqA=existingReq(a),reqB=existingReq(b),requests=[reqB,reqA],
      extra={otherZoneViews:[viewB]};
    const h0=hdoc(),base=direct(h0,a,current,opts(a,requests,[],extra));
    assert.equal(base.appView.zoneViews[1],viewB);assert.equal(base.appView.historyProjections.entries.length,2);
    for(const bs of [[bind(X,reqB.request_id)],[bind(X,reqA.request_id),bind(X,reqB.request_id)]]){
      const h=hdoc(),r=direct(h,a,current,opts(a,requests,bs,extra));
      assert.equal(r.appView.zoneViews[1],viewB);assert.equal(historyFigures(devices(r)).length,0);
      assert.deepEqual(shape(r.assembly.element),shape(base.assembly.element));
      assert.deepEqual(shape(priorB.assembly.element),oldB);
    }
    const h=hdoc(),r=direct(h,a,current,opts(a,requests,[bind(X,reqA.request_id)],extra));
    assertOneHistory(r,a,reqA,4);assert.deepEqual(shape(r.assembly.element,true),shape(base.assembly.element));
    assert.equal(r.appView.zoneViews[1],viewB);assert.deepEqual(shape(priorB.assembly.element),oldB);
  });
  test('missing/unknown/duplicate/malformed explicit history bindings are neutral as an optional group',()=>{
    const c=context(A),req=existingReq(c),hb=hdoc(),base=direct(hb,c,current,opts(c,[req],[]));
    const valid=bind(X,req.request_id);
    const bad=[undefined,null,{},false,[null],[{}],[bind('fictive-missing-member',req.request_id)],
      [bind(X,'fictive-missing-request')],[bind(c.media,req.request_id)],[valid,valid],
      [valid,bind(c.camera,req.request_id)],[{...valid,extra:true}]];
    for(const bs of bad){
      const h=hdoc(),r=direct(h,c,current,opts(c,[req],bs));
      normal(r,c);assert.equal(historyFigures(devices(r)).length,0);
      assert.deepEqual(shape(r.assembly.element),shape(base.assembly.element));
      assert.deepEqual(r.appView.historyProjections,base.appView.historyProjections);
      assert.deepEqual(h.formats.map(x=>x.id),hb.formats.map(x=>x.id));
    }
    const h=hdoc(),no=direct(h,c,current,opts(c,[],[valid]));
    normal(no,c);assert.equal(no.appView.historyProjections.status,'empty');assert.equal(historyFigures(devices(no)).length,0);
    assert.deepEqual(shape(no.assembly.element),shape(base.assembly.element));
  });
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
  test('same existing W04 helper metadata and graph/parameter card intact; one figure under explicitly selected helper report member',()=>{
    const c=helperContext(),member='member-config-helper',req=historyRequest(c,{id:'fictive-helper-history',source:'fictive-helper-recorder',member,unit:'min',reference:null,values:[2,5,0]});
    const h0=hdoc(),base=direct(h0,c,current,opts(c,[req],[])),h=hdoc(),r=direct(h,c,current,opts(c,[req],[bind(member,req.request_id)]));
    assert.equal(r.helper_metadata_status.status,'included');assert.equal(base.helper_metadata_status.status,'included');
    const e=assertOneHistory(r,c,req,0,'min');assert.equal(e.result.current_report.report.numeric,5);
    assert.equal(get(r.assembly.element,'ps-native-helper-meta').length,1);
    assert.deepEqual(shape(r.assembly.element,true),shape(base.assembly.element));
    assert.equal(r.appView.zoneViews[0].projection.memberships.length,11);
    assert.equal(r.appView.houseState.members.length,11);
  });
  test('actual existing selected lifecycle A→B→A exactly one pane each, stale/foreign deliveries do not replace or borrow chart',()=>{
    const h=hdoc(),a=context(A),b=context(B),reqA=existingReq(a),reqB=existingReq(b);
    const inputA=opts(a,[reqA],[bind(X,reqA.request_id)]),inputB=opts(b,[reqB],[bind(X,reqB.request_id)]);
    const select=(g,c)=>h.lifecycle.select({generation:g,context:c.context});
    const deliver=(g,c,input)=>h.lifecycle.deliver({generation:g,context:c.context,input});
    const mount=(r,c,req,count)=>{assert.equal(r.status,'mounted');const z=r.result;normal(z,c);assertOneHistory(z,c,req,4);
      assert.equal(h.pane.children[0],z.assembly.element);assert.equal(h.replacements.length,count);assert.equal(z.assembly.element.parentNode,h.pane);return z;};
    select(1,a);const first=mount(deliver(1,a,inputA),a,reqA,1),elA=first.assembly.element;
    select(2,b);const before=h.counters();
    assert.equal(deliver(1,a,inputA).status,'ignored-stale');
    assert.equal(deliver(2,a,inputA).status,'ignored-context');
    assert.deepEqual(h.counters(),before);assert.equal(h.pane.children[0],elA);
    const second=mount(deliver(2,b,inputB),b,reqB,2),elB=second.assembly.element;
    assert.equal(elA.parentNode,null);assert.ok(!historyFigures(elB).some(f=>f.getAttribute('data-history-request-id')===reqA.request_id));
    select(3,a);const third=mount(deliver(3,a,inputA),a,reqA,3);
    assert.equal(elB.parentNode,null);assert.ok(!historyFigures(third.assembly.element).some(f=>f.getAttribute('data-history-request-id')===reqB.request_id));
    assert.equal(third.appView.zoneViews[0].moduleViews.find(m=>m.scope.module_id==='lighting').learningResult,
      first.appView.zoneViews[0].moduleViews.find(m=>m.scope.module_id==='lighting').learningResult);
    assert.equal(h.doc.activeElement,h.outside);assert.equal(h.focusCalls.length,0);
    assert.deepEqual(h.root.children,[h.pane,h.outside,h.returnTarget]);
  });

  // A single cross-consumer integration witness, not a browser or actual
  // navigation test. Use the existing selected lifecycle and original
  // fixture; the same App result feeds both passive overview consumers.
  test('one V10 supplied App snapshot joins House, selected module, Brain, local history, learning feedback and Styx',()=>{
    const a=context(A),b=context(B),reqA=existingReq(a);
    const reqB=historyRequest(b,{id:'fictive-journey-other',source:'fictive-other-recorder',values:[8,3,7]});
    const hb=hdoc(),rb=direct(hb,b,current,opts(b,[reqB],[bind(X,reqB.request_id)]));
    const retainedB=rb.appView.zoneViews[0],beforeB=shape(rb.assembly.element);
    const h=hdoc(),input=opts(a,[reqB,reqA],[bind(X,reqA.request_id)],{otherZoneViews:[retainedB]});
    h.lifecycle.select({generation:1,context:a.context});
    const mounted=h.lifecycle.deliver({generation:1,context:a.context,input});
    assert.equal(mounted.status,'mounted');
    const r=mounted.result,app=r.appView,{v,module}=normal(r,a);
    assert.equal(r.coverage,'supplied_zone_subset');
    assert.strictEqual(app.zoneViews[1],retainedB);
    assert.strictEqual(r.assembly.preview.view,v);
    assert.strictEqual(h.pane.children[0],r.assembly.element);
    assert.equal(h.replacements.length,1);
    const formatted=[];
    const home=overview(h.doc,app,{stockSnapshotText(report){
      formatted.push(report);return String(report.numeric??report.state)+' '+String(report.unit??'');
    }});
    assert.equal(home.parentNode,null);
    assert.equal(home.getAttribute('data-snapshot-id'),SNAP);
    const houseA=one(get(home,'ps-house-overview__zone').filter(e=>e.getAttribute('data-zone-id')===A));
    const houseB=one(get(home,'ps-house-overview__zone').filter(e=>e.getAttribute('data-zone-id')===B));
    const houseMember=one(get(home,'ps-house-overview__member').filter(e=>e.getAttribute('data-member-id')===X));
    const canonical=one(app.houseState.members.filter(m=>m.id===X));
    assert.deepEqual(new Set(canonical.memberships.map(m=>m.zone_id)),new Set([A,B]));
    assert.equal(canonical.report.value.numeric,0);
    assert.equal(houseMember.getAttribute('data-report-status'),'consistent_supplied');
    assert.equal(formatted.filter(m=>m.id===X).length,1);
    // Explicit presented IDs select a scope; a shared device ID alone cannot
    // select the intended zone or module. No simulated click/route.
    const selectedSummary=one(get(houseA,'ps-house-overview__module-summary').filter(e=>e.getAttribute('data-module-id')==='lighting'));
    const selectedScope={zone_id:houseA.getAttribute('data-zone-id'),revision:7,snapshot_id:SNAP,module_id:selectedSummary.getAttribute('data-module-id')};
    assert.deepEqual(selectedScope,module.scope);
    const layout=makeLayout(),layoutBefore=clone(layout);
    const brain=scene(app,layout);
    assert.strictEqual(brain.members,app.houseState.members);
    const brainA=one(brain.zones.filter(z=>z.scope.zone_id===A)),brainB=one(brain.zones.filter(z=>z.scope.zone_id===B));
    assert.strictEqual(brainA.zone,app.houseState.zones.find(z=>z.zone_id===A));
    assert.strictEqual(brainB.zone,app.houseState.zones.find(z=>z.zone_id===B));
    assert.strictEqual(brainA.geometry,layout.zones[0].geometry);
    const brainModule=one(brainA.modules.filter(m=>m.scope.module_id===selectedScope.module_id));
    assert.strictEqual(brainModule.scope,module.scope);
    assert.strictEqual(brainModule.ruleProjection,module.ruleProjection);
    assert.notStrictEqual(brainB.modules.find(m=>m.scope.module_id==='lighting').ruleProjection,module.ruleProjection);
    assert.deepEqual(layout,layoutBefore);
    const nativeA=brainA.zone.native_zone_occupancy;
    assert.equal(nativeA.display_state,'off');
    assert.equal(one(get(houseA,'ps-house-overview__presence')).getAttribute('data-presence-source'),'native_anchor');
    assert.equal(one(get(houseB,'ps-house-overview__presence')).getAttribute('data-presence-source'),null);
    const chartEntry=assertOneHistory(r,a,reqA,4);
    assert.deepEqual(chartEntry.scope,module.scope);
    assert.equal(chartEntry.result.current_report.report.numeric,0);
    assert.equal(chartEntry.result.context.source_id,'explicit-recorder-example');
    assert.equal(chartEntry.result.current_report.report.source_id,'source-fixture');
    assert.equal(one(app.historyProjections.entries.filter(x=>x.request_id===reqB.request_id)).result.last_recorded_point.value,7);
    assert.equal(historyFigures(devices(r)).length,1);
    const card=one(get(v.element,'ps-module-detail__module').filter(e=>e.getAttribute('data-module-id')==='lighting'));
    assert.strictEqual(module.learningResult,computed.full);
    assert.equal(module.learningResult.proposal.request.proposal_id,computed.proposalId);
    assert.equal(module.learningResult.later.status,'corresponds');
    assert.equal(module.learningResult.feedback.choice,'not_helpful');
    assert.ok(one(get(card,'ps-module-detail__learning-proposal')).textContent.includes(computed.proposalId));
    assert.equal(one(get(card,'ps-module-detail__learning-later-text')).textContent,computed.full.later.text);
    assert.equal(one(get(card,'ps-module-detail__learning-feedback-text')).textContent,computed.full.feedback.text);
    assert.equal(retainedB.moduleViews.find(m=>m.scope.module_id==='lighting').learningResult,null);
    const styx=app.styxContext;
    assert.equal(styx.status,'projected');assert.deepEqual(styx.scope,module.scope);
    assert.deepEqual(styx.result.scope,module.scope);
    assert.deepEqual(styx.result.zone_occupancy,{source:'native_anchor',status:'reported',display_state:'off'});
    assert.deepEqual(styx.result.members.find(m=>m.member_id===X).reported_lux,{value:0,unit:'lx'});
    assert.equal(styx.result.learning.proposal.proposal_id,computed.proposalId);
    assert.equal(styx.result.learning.later.status,computed.full.later.status);
    assert.equal(styx.result.learning.feedback.choice,computed.full.feedback.choice);
    const edge=one(styx.result.rule_flow.rules[0].edges.filter(e=>e.edge_id==='explicit-output'));
    assert.equal(edge.current,'active_evidenced');
    assert.equal(styx.result.rule_flow.rules[0].rule_id,module.ruleProjection.rules[0].rule_id);
    assert.deepEqual(styx.result.document_knowledge.references,[a.docReference]);
    assert.equal(styx.result.document_knowledge.references[0].declared_validity,'conflict');
    assert.ok(!styx.result.members.some(m=>m.member_id===a.docReference.document_id));
    assert.deepEqual(shape(rb.assembly.element),beforeB);
    assert.equal(h.replacements.length,1);assert.strictEqual(h.pane.children[0],r.assembly.element);
    assert.equal(h.doc.activeElement,h.outside);assert.equal(h.focusCalls.length,0);
  });

  // Deliberate external local draft inputs only. No UI event/controller,
  // edit command, browser, native action or additional pane owner.
  test('same selected W04 pane: explicit local N4 preview and cancel across three generations without changing actual App facts',()=>{
    const c=helperContext(),t=w04.fixture_asserted_links.timer_start,scope=t.scope,role='presence';
    const raw=c.input.stockInput,definition=w04.zone_definition;
    const declared=one(definition.assignments.filter(a=>a.module_id===null&&a.role==='presence'));
    const reporter=one(definition.memberships.filter(m=>m.member_id===declared.report_member_id));
    assert.ok(!w04.native_snapshot.records.some(r=>r.entity.entity_id===reporter.entity_id));
    // The existing independent N4/W04 fixture already explicitly supplies
    // this fictional ordinary presence report as off to make a real N3
    // template offer possible. No role, anchor or live report is inferred.
    const zone=one(raw.stock_projection.zones),originalReporter=one(zone.members.filter(m=>m.id===reporter.entity_id));
    assert.ok(!own(originalReporter,'state'));
    const stock_projection={...raw.stock_projection,zones:[{...zone,members:zone.members.map(m=>
      m===originalReporter?{...m,state:'off'}:m)}]};
    const req=historyRequest(c,{id:'fictive-n4-cycle-history',source:'fictive-helper-recorder',
      member:'member-config-helper',unit:'min',reference:null,values:[2,5,0]});
    const template={request_id:'n4-coexistent-template',scope,module_role:role,
      coverage:{scope,module_role:role,result:{zustand:'belegte Lücke',gruende:['Ausdrücklich gelieferter fiktiver Rollenbefund.']}}};
    const base={...opts(c,[req],[bind('member-config-helper',req.request_id)],{
      stockInput:{...raw,stock_projection}
    }),appRequests:{historyRequests:[req],templateRequests:[template],styxSelection:{scope}}};
    const rawParameters=one(base.companions.parameterInputs.filter(p=>
      p.scope.module_id===scope.module_id&&p.module_role===role));
    const helper=one(rawParameters.bindings.filter(b=>b.binding_kind==='helper'&&b.helper_id===t.duration_helper_entity_id));
    const initial=one(helper.parameters.filter(p=>p.parameter_id===t.duration_helper_parameter_id));
    assert.equal(initial.value,5);assert.equal(initial.unit,'min');assert.ok(!own(helper,'helper_revision'));
    const change={scope,module_role:role,binding_kind:'helper',helper_id:helper.helper_id,
      parameter_id:initial.parameter_id,operation:'set',value:15};
    const request=changes=>({scope,module_role:role,changes});
    const withDraft=changes=>({...base,companions:{...base.companions,parameterDraftInputs:[request(changes)]}});
    const previewInput=withDraft([change]),cancelInput=withDraft([]);
    // All non-local original supplied raw declarations and App requests
    // remain the same original values, not a reconstruction from the DTO.
    assert.strictEqual(previewInput.companions.parameterInputs,base.companions.parameterInputs);
    assert.strictEqual(cancelInput.companions.parameterInputs,base.companions.parameterInputs);
    assert.strictEqual(previewInput.appRequests,base.appRequests);
    assert.strictEqual(cancelInput.appRequests,base.appRequests);
    const sourceBefore=clone({base,previewInput,cancelInput});
    const h=hdoc(),context={view_id:'selected-stock',...c.scope,...base.layout};
    const select=g=>h.lifecycle.select({generation:g,context});
    const deliver=(g,input,focusReturnTarget)=>h.lifecycle.deliver({generation:g,context,input,
      ...(focusReturnTarget===undefined?{}:{focusReturnTarget})});
    const DRAFT='ps-module-detail__parameter-draft',N3='ps-module-detail__template-offer';
    const tree=(e,strip=false)=>[e.tagName,e.className,e.ownText,
      e.attributes instanceof Map?[...e.attributes]:Object.entries(e.attributes??{}),
      e.children.filter(x=>!strip||!classList(x).includes(DRAFT)).map(x=>tree(x,strip))];
    const facts=r=>({...r.appView,zoneViews:r.appView.zoneViews.map(({element,...view})=>view)});
    const check=(delivery,count,wantsDraft)=>{
      assert.equal(delivery.status,'mounted');const r=delivery.result;
      assert.equal(h.replacements.length,count);h.intact(r.assembly.element);
      assert.equal(r.device_content_status,'included');assert.equal(r.helper_metadata_status.status,'included');
      const v=r.appView.zoneViews[0],m=one(v.moduleViews.filter(x=>x.scope.module_id===scope.module_id));
      assert.deepEqual(m.scope,scope);
      const roleProjection=m.parameterProjections[role];
      const actual=one(one(roleProjection.bindings.filter(b=>b.binding_kind==='helper'&&b.helper_id===helper.helper_id))
        .parameters.filter(p=>p.parameter_id===initial.parameter_id));
      assert.deepEqual([actual.value,actual.unit,actual.status],[5,'min','konfiguriert']);
      const card=one(get(v.element,'ps-module-detail__module').filter(x=>x.getAttribute('data-module-id')===scope.module_id));
      const actualRow=one(get(card,'ps-module-detail__parameter').filter(x=>x.getAttribute('data-parameter-id')===initial.parameter_id));
      assert.equal(one(get(actualRow,'ps-module-detail__parameter-value')).textContent,'5');
      assert.ok(card.textContent.includes('00:03:00'));
      assert.equal(v.projection.members.find(x=>x.id===t.timer_member_id).state,'idle');
      assert.equal(v.projection.members.find(x=>x.id==='member-config-helper').numeric,5);
      assert.strictEqual(m.ruleProjection,v.ruleProjections.find(g=>g.scope.module_id===scope.module_id));
      assert.equal(get(card,N3).length,1);assert.equal(r.appView.templateOffers.entries.length,1);
      const entry=assertOneHistory(r,c,req,0,'min');assert.equal(entry.result.current_report.report.numeric,5);
      assert.equal(r.appView.styxContext.status,'projected');assert.deepEqual(r.appView.styxContext.scope,scope);
      assert.ok(!JSON.stringify(facts(r)).includes('UNSAVED_LOCAL_DRAFT_ONLY'));
      assert.equal(get(r.assembly.element,DRAFT).length,wantsDraft?1:0);
      if(wantsDraft){
        const d=one(get(card,DRAFT));
        assert.equal(d.getAttribute('data-statement-limit'),'UNSAVED_LOCAL_DRAFT_ONLY');
        assert.equal(d.getAttribute('data-draft-status'),'review');
        assert.equal(one(get(d,'ps-module-detail__draft-before')).textContent,'5 min');
        assert.equal(one(get(d,'ps-module-detail__draft-after')).textContent,'15 min');
      }
      return {r,card};
    };
    select(1);const first=check(deliver(1,base),1,false),firstTree=tree(first.r.assembly.element);
    const baseline=facts(first.r);
    h.doc.activeElement=first.card; // injected inert focused descendant, not real browser focusability
    select(2);
    const beforePreview=h.counters();
    const heldPreview=deliver(2,previewInput);
    assert.equal(heldPreview.status,'held');assert.equal(heldPreview.reason,'SELECTED_STOCK_FOCUS_HELD');
    assert.deepEqual(h.counters(),beforePreview);h.intact(first.r.assembly.element);
    assert.strictEqual(h.doc.activeElement,first.card);
    const second=check(deliver(2,previewInput,h.returnTarget),2,true);
    assert.equal(first.r.assembly.element.parentNode,null);
    assert.deepEqual(tree(second.r.assembly.element,true),firstTree);
    assert.deepEqual(facts(second.r),baseline);
    assert.strictEqual(h.doc.activeElement,h.returnTarget);
    assert.deepEqual(h.focusCalls,[{element:h.returnTarget,options:{preventScroll:true}}]);
    const beforeStale=h.counters();
    assert.equal(deliver(1,base).status,'ignored-stale');
    assert.equal(deliver(2,cancelInput).status,'ignored-duplicate');
    assert.deepEqual(h.counters(),beforeStale);h.intact(second.r.assembly.element);
    h.doc.activeElement=one(get(second.card,DRAFT));
    select(3);
    const beforeCancel=h.counters(),focused=h.doc.activeElement;
    assert.equal(deliver(3,cancelInput).reason,'SELECTED_STOCK_FOCUS_HELD');
    assert.equal(deliver(3,cancelInput,focused).reason,'SELECTED_STOCK_FOCUS_TARGET_INVALID');
    assert.deepEqual(h.counters(),beforeCancel);h.intact(second.r.assembly.element);
    assert.strictEqual(h.doc.activeElement,focused);
    const third=check(deliver(3,cancelInput,h.returnTarget),3,false);
    assert.equal(second.r.assembly.element.parentNode,null);
    assert.deepEqual(tree(third.r.assembly.element),firstTree);
    assert.deepEqual(facts(third.r),baseline);
    assert.strictEqual(h.doc.activeElement,h.returnTarget);
    assert.deepEqual(h.focusCalls,[{element:h.returnTarget,options:{preventScroll:true}},
      {element:h.returnTarget,options:{preventScroll:true}}]);
    const afterCancel=h.counters();
    assert.equal(deliver(2,previewInput).status,'ignored-stale');
    assert.equal(deliver(3,cancelInput).status,'ignored-duplicate');
    assert.deepEqual(h.counters(),afterCancel);h.intact(third.r.assembly.element);
    assert.deepEqual(h.root.children,[h.pane,h.outside,h.returnTarget]);
    assert.deepEqual({base,previewInput,cancelInput},sourceBefore);
  });
}
