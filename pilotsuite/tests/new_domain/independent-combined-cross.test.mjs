import test from 'node:test';
import assert from 'node:assert/strict';
import {expectedProgressiveModuleTree} from './fixtures/module-progressive-historical-comparison.mjs';

/* Single new N3/N4/W09 actual combined cross. Previously reviewed synthetic context/document constructors only; no old test methods. */
export function registerIndependentN3N4W09Cross({previous,current,create,prepareAliases,fixture,plan}){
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
  // Only one genuinely new combined cross method, no registered old tests.
  const OFFER='ps-module-detail__template-offer',DRAFT='ps-module-detail__parameter-draft',
    CARD='ps-module-detail__module';
  const display=root=>get(root,OFFER),drafts=root=>get(root,DRAFT);
  const card=(root,module_id)=>one(get(root,CARD).filter(x=>x.getAttribute('data-module-id')===module_id));
  function ordinaryTree(e,strip=false){
    return [e.tagName,e.className,e.ownText,e.attributes instanceof Map?[...e.attributes]:Object.entries(e.attributes??{}),
      e.children.filter(x=>!strip||!classList(x).some(k=>k===OFFER||k===DRAFT)).map(x=>ordinaryTree(x,strip))];
  }
  function qualification(c,module_id,role){
    const scope={...c.zoneScope,module_id};return {request_id:'fictional-cross-gap-'+c.scope.zone_id,scope,module_role:role,
      coverage:{scope,module_role:role,result:{zustand:'belegte Lücke',gruende:['Ausdrücklich fiktiver Rollenbefund '+c.scope.zone_id+'.']}}};
  }
  function localDraft(c,value){
    const scope=c.moduleScope,role='light';
    const current=one(c.input.companions.parameterInputs.filter(p=>p.module_role===role&&p.scope.module_id===scope.module_id));
    const binding=one(current.bindings.filter(b=>b.binding_kind==='rule'&&b.rule_id==='existing-reading-rule'));
    assert.equal(binding.rule_revision,2);
    assert.equal(one(binding.parameters.filter(p=>p.parameter_id==='delay')).value,0);
    return {scope,module_role:role,changes:[{scope,module_role:role,binding_kind:'rule',rule_id:binding.rule_id,
      rule_revision:binding.rule_revision,parameter_id:'delay',operation:'set',value}]};
  }
  function inputFor(c,{other,templates,draft,evidence=false,foreign}={}){
    const appRequests={...c.input.appRequests};delete appRequests.templateRequests;
    if(templates!==undefined)appRequests.templateRequests=templates;
    if(other){
      appRequests.historyRequests=[...appRequests.historyRequests,...other.context.input.appRequests.historyRequests];
      appRequests.profile_selections=[...appRequests.profile_selections,...other.context.input.appRequests.profile_selections];
      appRequests.nativeInventoryRequests=[...appRequests.nativeInventoryRequests,...other.context.input.appRequests.nativeInventoryRequests];
    }
    if(evidence){
      const chosen=foreign??c;
      appRequests.styxSelection={...appRequests.styxSelection,
        historySelection:{member_id:X,request_id:chosen.input.appRequests.historyRequests[0].request_id},
        profileQuestion:{scope:chosen.zoneScope}};
    }
    const companions={...c.input.companions,...(draft===undefined?{}:{parameterDraftInputs:[draft]})};
    return {...c.input,companions,appRequests,...(other?{otherZoneViews:[other.view]}:{}),
      deviceContent:{...c.input.deviceContent,historyBindings:[{member_id:X,request_id:c.input.appRequests.historyRequests[0].request_id}]}};
  }
  function ordinaryReport(r,c){
    const z=r.appView.zoneViews[0],root=r.assembly.element,scope=c.moduleScope,history=one(r.appView.historyProjections.entries.filter(e=>e.request_id===c.input.appRequests.historyRequests[0].request_id));
    const lm=one(z.moduleViews.filter(m=>m.scope.module_id==='lighting'));
    assert.deepEqual(lm.scope,scope);
    const parameter=one(one(lm.parameterProjections.light.bindings.filter(b=>b.rule_id==='existing-reading-rule')).parameters.filter(p=>p.parameter_id==='delay'));
    assert.equal(parameter.value,0);assert.equal(parameter.unit,'s');
    assert.ok(!Object.keys(lm).some(k=>/draft/i.test(k)));assert.ok(!Object.keys(r.appView).some(k=>/draft/i.test(k)));
    const native=one(one(r.appView.nativeInventories.entries.filter(e=>e.scope.zone_id===c.scope.zone_id)).result.automations);
    assert.strictEqual(one(native.rule_links).graphProjection,lm.ruleProjection);
    assert.equal(native.native.reported_state,'off');assert.equal(native.native.enabled,false);
    assert.equal(lm.ruleProjection.proposals.length,0);
    assert.equal(history.result.last_recorded_point.value,4);
    assert.equal(history.result.current_report.report.numeric,0);
    assert.equal(history.result.current_report.report.unit,'lx');
    assert.equal(one(historyFigures(devices(r))).getAttribute('data-history-request-id'),history.request_id);
    assert.equal(one(get(devices(r),'ps-device-inventory__history-latest-value')).textContent,'Letzter aufgezeichneter Messpunkt: 4 lx');
    assert.equal(get(devices(r),'ps-device-inventory__camera-preview-kind').length,1);
    assert.equal(get(root,CARD).length,2);
    if(c.scope.zone_id===A)assert.strictEqual(lm.learningResult,c.input.companions.learningProjections[1].result);
    return {z,lm,parameter,history};
  }
  function localEvidence(r,c){
    const styx=r.appView.styxContext.result,report=ordinaryReport(r,c);
    const h=styx.history_knowledge,p=styx.profile_knowledge,entry=report.history;
    assert.equal(h.status,'provided');assert.equal(h.request_id,entry.request_id);assert.equal(h.member_id,X);
    assert.deepEqual(h.window,entry.result.window);
    assert.deepEqual(h.recorded.last_recorded,{value:4,unit:'lx',timestamp_us:entry.result.last_recorded_point.timestamp_us});
    assert.equal(h.recorded.supplied_point_count,entry.result.points.length);
    assert.equal(h.recorded.gap_record_count,entry.result.gaps.length);
    assert.equal(h.recorded.unproven_span_count,entry.result.coverage.filter(s=>s.status!=='covered').length);
    assert.equal(h.current.value,0);assert.equal(h.current.unit,'lx');assert.equal(h.current.status,'reported_numeric');
    assert.equal(p.status,'selected');assert.equal(p.selection.profile_id,c.profile.profile_id);assert.equal(p.selection.media_member_id,c.media);
    assert.equal(p.media_report.reported_state,c.scope.zone_id===A?'paused':'idle');
    assert.equal(styx.document_knowledge.status,'provided');
    assert.equal(one(styx.document_knowledge.references).document_id,c.docReference.document_id);
    assert.equal(one(styx.document_knowledge.references).declared_validity,c.docReference.declared_validity);
    assert.deepEqual(styx.scope,c.moduleScope);
    return styx;
  }
  function onlyAdjuncts(r,c){
    const root=r.assembly.element,offer=one(display(root)),draft=one(drafts(root));
    assert.strictEqual(offer.parentNode,card(root,'overview'));
    assert.equal(offer.getAttribute('data-template-role'),'presence');
    assert.ok(offer.textContent.includes('Nur Vorschlag zur bewussten Prüfung. Keine eingerichtete Regel, keine Übernahme oder Ausführung.'));
    const entries=r.appView.templateOffers.entries,ownOffer=one(entries.filter(e=>e.scope.zone_id===c.scope.zone_id));
    assert.equal(ownOffer.scope.module_id,'overview');assert.equal(ownOffer.module_role,'presence');
    assert.equal(ownOffer.result.proposal.metadata_only,true);assert.equal(ownOffer.result.proposal.user_review_required,true);
    assert.ok(offer.textContent.includes(ownOffer.result.proposal.label));
    assert.ok(walk(card(root,'lighting')).includes(draft));
    assert.equal(draft.parentNode.className,'ps-module-detail__parameter-projection');
    assert.equal(draft.parentNode.getAttribute('data-parameter-role'),'light');
    assert.equal(draft.getAttribute('data-draft-role'),'light');
    assert.equal(draft.getAttribute('data-draft-status'),'review');
    assert.equal(draft.getAttribute('data-statement-limit'),'UNSAVED_LOCAL_DRAFT_ONLY');
    assert.ok(draft.textContent.includes('Ungespeicherter Vorschlag – keine Änderung in Home Assistant'));
    const edit=one(get(draft,'ps-module-detail__draft-change'));
    assert.equal(edit.getAttribute('data-draft-parameter-id'),'delay');
    assert.equal(one(get(edit,'ps-module-detail__draft-before')).textContent,'0 s');
    assert.equal(one(get(edit,'ps-module-detail__draft-after')).textContent,'15 s');
    for(const node of [offer,draft]){
      assert.ok(walk(node).every(e=>!['button','a','input','select','textarea','form'].includes(e.tagName)));
      assert.ok(walk(node).every(e=>e.getAttribute('onclick')===null&&e.getAttribute('href')===null));
    }
    return {offer,draft};
  }
  test('one exact selected A App: independent N3 gap and N4 unsaved draft, same explicit W09 document/history/profile and existing W08, retained B never borrowed',()=>{
    const a=context(A),b=context(B),aGap=qualification(a,'overview','presence'),bGap=qualification(b,'lighting','light'),
      aDraft=localDraft(a,15),bDraft=localDraft(b,12);
    // Exact complete prior V10 omitted-path comparison with chart, documents,
    // voluntary profile, native inventory, Graph/parameters/W08 still supplied.
    const simple=inputFor(a),old=direct(hdoc(),a,previous,simple),now=direct(hdoc(),a,current,simple);
    assert.deepEqual(ordinaryTree(now.assembly.element),expectedProgressiveModuleTree(ordinaryTree(old.assembly.element),old.assembly.preview.view));
    assert.deepEqual(now.appView.styxContext,old.appView.styxContext);
    assert.deepEqual(now.appView.historyProjections,old.appView.historyProjections);
    assert.equal(display(now.assembly.element).length,0);assert.equal(drafts(now.assembly.element).length,0);
    assert.ok(!own(now.appView.styxContext.result,'history_knowledge'));
    assert.ok(!own(now.appView.styxContext.result,'profile_knowledge'));
    ordinaryReport(now,a);
    // A real retained B independently assembled from its own same-snapshot
    // context. It has its own display/draft and explicit questions, not a clone.
    const bView=direct(hdoc(),b,current,inputFor(b,{templates:[bGap],draft:bDraft,evidence:true}));
    localEvidence(bView,b);assert.equal(display(bView.assembly.element).length,1);assert.equal(drafts(bView.assembly.element).length,1);
    const other={context:b,view:bView.appView.zoneViews[0]},bTree=ordinaryTree(other.view.element);
    const baseline=direct(hdoc(),a,current,inputFor(a,{other,templates:[bGap],evidence:true}));
    assert.strictEqual(baseline.appView.zoneViews[1],other.view);assert.equal(display(baseline.assembly.element).length,0);assert.equal(drafts(baseline.assembly.element).length,0);
    const goodInput=inputFor(a,{other,templates:[aGap,bGap],draft:aDraft,evidence:true});
    const before=JSON.stringify({companions:goodInput.companions,requests:goodInput.appRequests});
    const result=direct(hdoc(),a,current,goodInput),styx=localEvidence(result,a);
    onlyAdjuncts(result,a);
    assert.strictEqual(result.appView.zoneViews[1],other.view);
    assert.equal(result.appView.templateOffers.entries.length,2);
    const foreignOffer=one(result.appView.templateOffers.entries.filter(e=>e.scope.zone_id===B));
    assert.ok(foreignOffer.result.proposal);assert.equal(foreignOffer.scope.revision,b.scope.revision);
    assert.deepEqual(ordinaryTree(result.assembly.element,true),ordinaryTree(baseline.assembly.element));
    assert.deepEqual(ordinaryTree(other.view.element),bTree);
    assert.deepEqual(result.appView.houseState,baseline.appView.houseState);
    assert.deepEqual(result.appView.historyProjections,baseline.appView.historyProjections);
    assert.deepEqual(result.appView.nativeInventories,baseline.appView.nativeInventories);
    assert.deepEqual(result.appView.styxContext,baseline.appView.styxContext);
    assert.equal(JSON.stringify({companions:goodInput.companions,requests:goodInput.appRequests}),before);
    // An explicit foreign B question alone cannot borrow a reported value or
    // profile into A, even with B's actual result in the very same App.
    const foreign=direct(hdoc(),a,current,inputFor(a,{other,templates:[bGap,aGap],draft:aDraft,evidence:true,foreign:b}));
    ordinaryReport(foreign,a);onlyAdjuncts(foreign,a);
    const neutral=foreign.appView.styxContext.result;
    assert.equal(neutral.history_knowledge.status,'unknown');assert.equal(neutral.history_knowledge.reason,'history_scope_or_member_mismatch');
    assert.equal(neutral.profile_knowledge.status,'unknown');assert.equal(neutral.profile_knowledge.reason,'profile_question_scope_mismatch');
    assert.equal(neutral.history_knowledge.current,null);assert.equal(neutral.profile_knowledge.media_report,null);
    assert.deepEqual(neutral.document_knowledge,styx.document_knowledge);
    assert.deepEqual(neutral.learning,styx.learning);assert.deepEqual(neutral.rule_flow,styx.rule_flow);
    assert.deepEqual(ordinaryTree(foreign.assembly.element),ordinaryTree(result.assembly.element));
    assert.deepEqual(ordinaryTree(other.view.element),bTree);
  });
}
