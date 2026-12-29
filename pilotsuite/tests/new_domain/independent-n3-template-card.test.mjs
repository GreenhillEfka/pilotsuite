import test from 'node:test';
import assert from 'node:assert/strict';
import {expectedPairedSharedBadgeTree} from './fixtures/shared-badge-paired-n3-expectation.mjs';

/* Independent N3 same-card template-offer tests. Exact previously reviewed injected synthetic V10 fixture constructors and DOM helpers reused (no earlier test methods). */
export function registerIndependentN3CardTests({previous,current,append,create,prepareAliases,fixture,w04,plan,compose,app}){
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
  // New independently chosen scenarios; the synthetic context/document constructors
  // above are exact previously reviewed fixture-only slices, not old test methods.
  const OFFER='ps-module-detail__template-offer';
  const CARD='ps-module-detail__module';
  const display=root=>get(root,OFFER);
  const localCard=(root,module_id)=>one(get(root,CARD).filter(x=>x.getAttribute('data-module-id')===module_id));
  function ordinaryTree(e){
    return [e.tagName,e.className,e.ownText,e.attributes instanceof Map?[...e.attributes]:Object.entries(e.attributes??{}),
      e.children.filter(x=>!classList(x).includes(OFFER)).map(ordinaryTree)];
  }
  function fullTree(e){
    return [e.tagName,e.className,e.ownText,e.attributes instanceof Map?[...e.attributes]:Object.entries(e.attributes??{}),e.children.map(fullTree)];
  }
  const offerRole=e=>e.getAttribute('data-template-role');
  function expected(root,entry){
    assert.equal(entry.status,'projected');const result=entry.result,p=result.proposal;
    assert.equal(result.reason,'DESCRIPTIVE_TEMPLATE_OFFERED');
    assert.equal(result.coverage_result.zustand,'belegte Lücke');
    assert.equal(p.metadata_only,true);assert.equal(p.user_review_required,true);
    const card=localCard(root,entry.scope.module_id);
    const f=one(display(card).filter(e=>offerRole(e)===entry.module_role));
    assert.equal(f.parentNode,card,'only original owned module article receives offer');
    assert.ok(f.textContent.includes(p.label),'show literal existing catalogue label');
    assert.ok(f.textContent.includes(p.description),'show literal existing catalogue text');
    for(const reason of result.coverage_result.gruende)assert.ok(f.textContent.includes(reason),'show supplied gap reason');
    assert.ok(f.textContent.includes('Nur Vorschlag zur bewussten Prüfung. Keine eingerichtete Regel, keine Übernahme oder Ausführung.'));
    assert.ok(walk(f).every(e=>!['button','a','input','select','textarea','form'].includes(e.tagName)));
    assert.ok(walk(f).every(e=>e.getAttribute('href')===null&&e.getAttribute('onclick')===null));
    return f;
  }
  function req(c,module_id,role,assessment='belegte Lücke',suffix=role+'-'+module_id){
    const scope={...c.zoneScope,module_id};
    return {request_id:'fictional-template-test-'+suffix,scope,module_role:role,
      coverage:assessment===null?null:{scope,module_role:role,result:{zustand:assessment,
        gruende:['Fiktiver ausdrücklich vorgelegter Rollenbefund '+suffix+'.']}}};
  }
  function updatedCompanions(c,graphCoverage=null){
    return {...c.input.companions,ruleInputs:c.input.companions.ruleInputs.map(g=>({...g,
      coverage:graphCoverage===null?null:{scope:g.scope,zustand:graphCoverage,gruende:['Ausdrücklich vorgelegte Modulbeurteilung.']}}))};
  }
  function inputFor(c,requests,{companions=updatedCompanions(c),otherZoneViews,transform,history=true}={}){
    const appRequests={...(c.input.appRequests??{})};
    if(requests===undefined)delete appRequests.templateRequests;else appRequests.templateRequests=requests;
    const out={...c.input,companions,appRequests};
    if(otherZoneViews!==undefined)out.otherZoneViews=otherZoneViews;
    if(history&&appRequests.historyRequests?.length===1)out.deviceContent={...out.deviceContent,historyBindings:[{member_id:X,request_id:appRequests.historyRequests[0].request_id}]};
    return transform?transform(out):out;
  }
  function compare(c,input,sharedIds=null){
    const a=hdoc(),b=hdoc(),old=direct(a,c,previous,input),now=direct(b,c,current,input);
    assert.deepEqual(now.appView.templateOffers,old.appView.templateOffers);
    assert.deepEqual(now.appView.historyProjections,old.appView.historyProjections);
    assert.deepEqual(now.appView.nativeInventories,old.appView.nativeInventories);
    const expected=ordinaryTree(old.assembly.element);
    assert.deepEqual(ordinaryTree(now.assembly.element),sharedIds===null?expected:
      expectedPairedSharedBadgeTree(expected,now.appView,sharedIds),'only declared adjuncts may differ');
    assert.deepEqual(b.formats.map(x=>x.id),a.formats.map(x=>x.id));
    assert.deepEqual(now.appView.houseState,old.appView.houseState);
    const aModules=old.appView.zoneViews[0].moduleViews,bModules=now.appView.zoneViews[0].moduleViews;
    assert.deepEqual(bModules.map(x=>x.scope),aModules.map(x=>x.scope));
    for(let i=0;i<bModules.length;i++){
      assert.deepEqual(bModules[i].ruleProjection,aModules[i].ruleProjection);
      assert.deepEqual(bModules[i].parameterProjections,aModules[i].parameterProjections);
      assert.strictEqual(bModules[i].learningResult,aModules[i].learningResult);
    }
    assert.equal(display(old.assembly.element).length,0);
    assert.equal(get(now.assembly.element,CARD).length,get(old.assembly.element,CARD).length);
    return {old,now,a,b};
  }
  function noRole(input,role,moduleId){
    const key=own(input,'scopeAliasInput')?'scopeAliasInput':'stockInput';
    const old=input[key];return {...input,[key]:{...old,
      assignments:old.assignments.filter(x=>!(x.role===role&&x.module_id===moduleId))}};
  }
  function fresh(c,requests,opts={}){
    const h=hdoc(),input=inputFor(c,requests,opts),prior=direct(h,c,previous,input);
    const document=hdoc().doc,projection=prior.appView.zoneViews[0].projection;
    const view=compose(document,projection,input.companions,
      {stockSnapshotText(report){assert.ok(projection.members.includes(report));return 'Original '+report.id+' '+String(report.state);}});
    assert.equal(view.element.parentNode,null);
    const assembledApp=app({snapshot_id:c.scope.snapshot_id,zoneViews:[view],templateRequests:requests});
    assert.strictEqual(assembledApp.zoneViews[0],view);
    return {document,view,assembledApp};
  }
  test('N3-1 exact V10 omission and explicit empty request list preserve the full ordinary pane including device history',()=>{
    for(const z of [A,B]){
      const c=context(z);
      for(const requests of [undefined,[]]){
        const {now}=compare(c,inputFor(c,requests,{companions:c.input.companions}));
        assert.equal(display(now.assembly.element).length,0);
        assert.equal(historyFigures(devices(now)).length,1);
        assert.equal(get(devices(now),'ps-device-inventory__camera-preview-kind').length,1);
      }
    }
  });

  test('N3-2 real App offers on same original owned modules and explicit roles; known eligible Lux zero, no bound presence parameter needed',()=>{
    const c=context(A),presence=req(c,'lighting','presence'),light=req(c,'lighting','light'),
      overview=req(c,'overview','light');
    for(const requests of [[presence,overview,light],[light,overview,presence]]){
      const {now}=compare(c,inputFor(c,requests)),root=now.assembly.element;
      assert.equal(display(root).length,3);assert.equal(get(root,CARD).length,2);
      const view=now.appView.zoneViews[0],lm=view.moduleViews.find(m=>m.scope.module_id==='lighting');
      assert.equal(lm.parameterProjections.presence,null);assert.ok(lm.ruleProjection);
      assert.strictEqual(lm.learningResult,c.input.companions.learningProjections[1].result);
      const entries=now.appView.templateOffers.entries;
      for(const q of requests){
        const e=one(entries.filter(x=>x.request_id===q.request_id));
        assert.strictEqual(e.declaredCoverage,q.coverage);
        expected(root,e);
        const p=e.result.proposal;
        if(q.module_role==='light'&&q.scope.module_id==='lighting'){
          assert.equal(p.optional_references.length,1);assert.equal(p.optional_references[0].report_member_id,X);
          const reported=view.projection.members.find(m=>m.id===X);assert.equal(reported.numeric,0);assert.equal(reported.unit,'lx');
          assert.ok(p.expected_parameters.some(x=>x.kind==='illuminance'&&x.required===false&&!own(x,'value')));
          const offer=expected(root,e);assert.ok(!offer.textContent.includes('0 lx'),'no invented or copied concrete threshold in the proposal');
        }else assert.equal(p.optional_references.length,0);
      }
      assert.equal(display(localCard(root,'lighting')).length,2);
      assert.equal(display(localCard(root,'overview')).length,1);
      assert.equal(historyFigures(devices(now)).length,1);
    }
  });

  test('N3-3 neutral coverage and references: actual covered, unknown, not supplied, module-role conflict, missing own reference and no Lux template',()=>{
    const cases=[
      {assessment:'passt',status:'projected',reason:'COVERAGE_MATCHES'},
      {assessment:'unklar',status:'projected',reason:'COVERAGE_UNCLEAR'},
      {assessment:null,status:'coverage_not_provided',reason:null},
      {assessment:'belegte Lücke',graphCoverage:'unklar',status:'coverage_conflict',reason:null},
      {assessment:'belegte Lücke',remove:'light',status:'projected',reason:'REQUIRED_REFERENCES_UNAVAILABLE'},
      {assessment:'belegte Lücke',remove:'presence',status:'projected',reason:'REQUIRED_REFERENCES_UNAVAILABLE'},
      {assessment:'belegte Lücke',role:'lux',status:'projected',reason:'NO_TEMPLATE_FOR_ROLE'}
    ];
    for(const x of cases){
      const c=context(B),role=x.role??'light',q=req(c,'lighting',role,x.assessment),options={
        companions:updatedCompanions(c,x.graphCoverage??null)};
      if(x.remove)options.transform=input=>noRole(input,x.remove,x.remove==='presence'?null:'lighting');
      const {now}=compare(c,inputFor(c,[q],options));
      const entry=one(now.appView.templateOffers.entries);assert.equal(entry.status,x.status);
      if(x.reason===null)assert.equal(entry.result,null);else{
        assert.equal(entry.result.reason,x.reason);assert.equal(entry.result.proposal,null);
      }
      assert.equal(display(now.assembly.element).length,0);
      assert.equal(historyFigures(devices(now)).length,1);
      if(x.assessment==='passt'||x.assessment==='unklar'||x.assessment===null){
        const native=one(one(now.appView.nativeInventories.entries).result.automations);
        assert.equal(native.native.native_id,'existing-reading-rule');
        assert.equal(native.native.reported_state,'off');assert.equal(native.native.enabled,false);
        assert.ok(now.appView.zoneViews[0].moduleViews.find(m=>m.scope.module_id==='lighting').ruleProjection);
      } // A configured existing disabled rule is not a missing definition.
    }
    const a=context(A),q=req(a,'lighting','presence'),companions=updatedCompanions(a);
    delete companions.learningProjections; // explicit absent optional fixture, not a stale learning result
    const {now}=compare(a,inputFor(a,[q],{companions,transform:input=>noRole(input,'presence',null)}));
    const projection=now.appView.zoneViews[0].projection;
    assert.equal(projection.presence_anchor_report.report.state,'off');
    assert.equal(projection.presence.status,'absent');
    assert.equal(one(now.appView.templateOffers.entries).result.reason,'REQUIRED_REFERENCES_UNAVAILABLE');
    assert.equal(display(now.assembly.element).length,0);
  });

  test('N3-4 retained real other-zone offer stays in App metadata but never added to selected card or mutated retained view',()=>{
    const b=context(B),bq=req(b,'lighting','light'),hb=hdoc(),
      previousB=direct(hb,b,previous,inputFor(b,[bq])),other=previousB.appView.zoneViews[0],
      oldTree=fullTree(other.element);
    const a=context(A),aq=req(a,'overview','presence');
    for(const q of [[bq],[aq,bq],[bq,aq]]){
      const {now}=compare(a,inputFor(a,q,{otherZoneViews:[other]}),['light.reading',X]);
      assert.strictEqual(now.appView.zoneViews[1],other);assert.deepEqual(fullTree(other.element),oldTree);
      assert.equal(now.appView.templateOffers.entries.length,q.length);
      const e=one(now.appView.templateOffers.entries.filter(x=>x.request_id===bq.request_id));
      assert.ok(e.result.proposal);assert.equal(e.scope.zone_id,B);
      assert.equal(display(now.assembly.element).length,q.includes(aq)?1:0);
      if(q.includes(aq))expected(now.assembly.element,one(now.appView.templateOffers.entries.filter(x=>x.request_id===aq.request_id)));
      assert.equal(historyFigures(devices(now)).length,1);
    }
  });

  test('N3-5 direct detached append from actual App output accepts once only; invalid display record and non-owned/duplicate subjects never gain adjunct',()=>{
    const c=context(A),q=req(c,'lighting','presence');
    const freshValid=fresh(c,[q]),entry=one(freshValid.assembledApp.templateOffers.entries),before=ordinaryTree(freshValid.view.element);
    assert.equal(append(freshValid.document,freshValid.assembledApp,freshValid.view),1);
    expected(freshValid.view.element,entry);
    assert.deepEqual(ordinaryTree(freshValid.view.element),before);
    assert.equal(append(freshValid.document,freshValid.assembledApp,freshValid.view),0);
    assert.equal(display(freshValid.view.element).length,1);
    const alter=[
      e=>{e.result.proposal.metadata_only=false},
      e=>{e.result.proposal.user_review_required=false},
      e=>{e.status='coverage_conflict'},
      e=>{e.scope.revision=String(e.scope.revision)},
      e=>{e.result.scope.module_id='overview'},
      e=>{e.module_role='light'},
      e=>{e.declaredCoverage.result.zustand='passt'},
      e=>{e.result.coverage_result.zustand='unklar'}
    ];
    for(const edit of alter){
      const x=fresh(c,[q]),actual=one(x.assembledApp.templateOffers.entries),mutated=clone(actual);
      edit(mutated);const copied={...x.assembledApp,templateOffers:{...x.assembledApp.templateOffers,entries:[mutated]}};
      const tree=fullTree(x.view.element);assert.equal(append(x.document,copied,x.view),0);
      assert.deepEqual(fullTree(x.view.element),tree);
    }
    const x=fresh(c,[q]),actual=one(x.assembledApp.templateOffers.entries);
    for(const entries of [[actual,actual],[actual,{...actual,request_id:'fictional-template-duplicate-role'}]]){
      const before=fullTree(x.view.element);
      assert.equal(append(x.document,{...x.assembledApp,templateOffers:{...x.assembledApp.templateOffers,entries}},x.view),0);
      assert.deepEqual(fullTree(x.view.element),before);
    }
    const y=fresh(c,[q]),foreign=fresh(c,[q]);
    const old=fullTree(foreign.view.element);
    assert.equal(append(foreign.document,y.assembledApp,foreign.view),0);
    assert.deepEqual(fullTree(foreign.view.element),old);
  });

  test('N3-6 actual W04 helper and parameter/graph card unchanged; both module-specific offers add only one section each; mini-history retained',()=>{
    const c=helperContext(),presence=req(c,'example-presence-timing-module','presence'),
      light=req(c,'example-light-module','light'),member='member-config-helper',
      history=historyRequest(c,{id:'fictive-helper-history-n3',source:'fictive-helper-recorder',member,unit:'min',reference:null,values:[2,5,0]});
    const input=inputFor(c,[presence,light],{history:false});
    input.appRequests={...input.appRequests,historyRequests:[history]};
    input.deviceContent={historyBindings:[{member_id:member,request_id:history.request_id}]};
    // Exact W04 fixture originally reports only configured and idle helper
    // values; the declared presence/light observation members are unreported.
    const missing=compare(c,input).now;
    assert.equal(display(missing.assembly.element).length,0);
    for(const e of missing.appView.templateOffers.entries){
      assert.equal(e.result.reason,'REQUIRED_REFERENCES_UNAVAILABLE');assert.equal(e.result.proposal,null);
    }
    // A separate synthetic caller explicitly supplies each already declared
    // designated report, not a value or identity inferred from a name.
    const declarations=w04.zone_definition.assignments.filter(x=>['presence','light'].includes(x.role));
    const nativeRecords=declarations.map(x=>{
      const alias=one(input.stockInput.member_aliases.filter(m=>m.member_id===x.report_member_id));
      return {member_id:alias.member_id,record:{snapshot_id:c.scope.snapshot_id,entity:{entity_id:alias.entity_id,
        state:x.role==='presence'?'on':'off'},source_id:'fictive-explicit-n3-report'}};
    });
    const providedStock=input.stockInput.stock_projection,z=one(providedStock.zones);
    const members=z.members.map(row=>{
      const supplied=nativeRecords.find(x=>x.record.entity.entity_id===row.id);
      return supplied?{...row,state:supplied.record.entity.state}:row;
    });
    const explicit={...input,stockInput:{...input.stockInput,
      stock_projection:{...providedStock,zones:[{...z,members}]},
      native_observations:{scope:c.scope,records:nativeRecords}}};
    const {now}=compare(c,explicit),root=now.assembly.element;
    for(const result of [missing,now]){
      assert.equal(result.helper_metadata_status.status,'included');
      assert.equal(get(result.assembly.element,'ps-native-helper-meta').length,1);
      assert.equal(historyFigures(devices(result)).length,1);
      assert.equal(one(get(devices(result),'ps-device-inventory__history-latest-value')).textContent,'Letzter aufgezeichneter Messpunkt: 0 min');
      assert.equal(result.appView.zoneViews[0].projection.memberships.length,11);
      assert.equal(result.appView.houseState.members.length,11);
    }
    assert.equal(display(root).length,2);
    for(const e of now.appView.templateOffers.entries)expected(root,e);
  });

  test('N3-7 actual selected lifecycle A→B→A, stale and invalid requests never replace the mounted pane or leak offer',()=>{
    const h=hdoc(),a=context(A),b=context(B),qa=req(a,'lighting','presence'),qb=req(b,'lighting','light','passt');
    const ia=inputFor(a,[qa]),ib=inputFor(b,[qb]);
    const select=(g,c)=>h.lifecycle.select({generation:g,context:c.context});
    const deliver=(g,c,input)=>h.lifecycle.deliver({generation:g,context:c.context,input});
    const mount=(r,c,n,offerCount)=>{
      assert.equal(r.status,'mounted');const z=r.result;assert.equal(z.appView.zoneViews[0].projection.zone_id,c.scope.zone_id);
      assert.equal(h.pane.children[0],z.assembly.element);assert.equal(h.replacements.length,n);
      assert.equal(display(z.assembly.element).length,offerCount);
      assert.equal(historyFigures(devices(z)).length,1);return z;
    };
    select(1,a);const first=mount(deliver(1,a,ia),a,1,1);
    select(2,b);const before=h.counters();
    assert.equal(deliver(1,a,ia).status,'ignored-stale');
    assert.equal(deliver(2,a,ia).status,'ignored-context');
    assert.deepEqual(h.counters(),before);assert.equal(h.pane.children[0],first.assembly.element);
    for(const requests of [[qb,qb],[qb,{...qb,request_id:'fictive-duplicate-n3'}],[qa]]){
      const invalid=inputFor(b,requests);
      assert.throws(()=>deliver(2,b,invalid),TypeError);
      assert.equal(h.replacements.length,1);assert.equal(h.pane.children[0],first.assembly.element);
    }
    const second=mount(deliver(2,b,ib),b,2,0);
    select(3,a);const third=mount(deliver(3,a,ia),a,3,1);
    assert.equal(first.assembly.element.parentNode,null);assert.equal(second.assembly.element.parentNode,null);
    assert.strictEqual(third.appView.zoneViews[0].moduleViews.find(m=>m.scope.module_id==='lighting').learningResult,
      first.appView.zoneViews[0].moduleViews.find(m=>m.scope.module_id==='lighting').learningResult);
    assert.equal(h.doc.activeElement,h.outside);assert.equal(h.focusCalls.length,0);
    assert.deepEqual(h.root.children,[h.pane,h.outside,h.returnTarget]);
  });
}
