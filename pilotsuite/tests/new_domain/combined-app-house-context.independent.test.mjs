/* Independent cross-feature App/House integration oracle; actual current projectors only,
 * controlled fictional supplied data, detached DOM. No direct component QA replay. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {assertHouseCompactAgainstHistorical} from './fixtures/house-compact-historical-comparison.mjs';

class Node {
  constructor(tag,owner){this.tagName=tag;this.ownerDocument=owner;this.className='';this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText='';}
  set textContent(value){this.ownText=String(value);this.children=[];}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
  append(...nodes){for(const node of nodes){assert.equal(node.parentNode,null);assert.equal(node.ownerDocument,this.ownerDocument);node.parentNode=this;this.children.push(node);}}
  setAttribute(name,value){this.attributes.set(name,String(value));}
  getAttribute(name){return this.attributes.get(name)??null;}
}
function documentFixture(){const d={createElement(tag){return new Node(tag,d)}};return d;}
const walk=n=>[n,...n.children.flatMap(walk)];
const tree=n=>[n.tagName,n.className,n.ownText,[...n.attributes],n.children.map(tree)];
const byAttr=(n,k,v)=>walk(n).filter(x=>x.getAttribute(k)===v);
const one=(a,message)=>{assert.equal(a.length,1,message);return a[0];};
const own=(x,k)=>Object.hasOwn(x,k);
const without=(x,key)=>Object.fromEntries(Object.entries(x).filter(([k])=>k!==key));
const occurrences=(s,t)=>s.split(t).length-1;
const clone=structuredClone;
const OMIT=Symbol('omitted explicitly optional request');

export function registerIndependentCombinedAppHouseContextTests({
  host,compose,legacyV8App,legacyV8Overview,scriptOnlyApp,scriptOnlyOverview,
  app,overview,houseCore,styx,deviceInventory,deviceVisual,commonFixture,computed
}){
  const moduleScope={...computed.moduleScope};
  const firstScope=without(moduleScope,'module_id');
  const secondScope={zone_id:'zone-fictional-terrace-context',revision:'terrace-r7',snapshot_id:firstScope.snapshot_id};
  const foreignScope={zone_id:'zone-foreign-not-composed',revision:'foreign-r1',snapshot_id:firstScope.snapshot_id};
  const MEDIA='shared-fictional-player', MEDIA_NATIVE='media_player.fictional_portable';
  const CAM='fictional-local-camera', CAM_NATIVE='camera.fictional_reading';
  const RULE='automation.fictional_reading_rule', RULE_REV='rule-config-A';
  const SCRIPT='script.fictional_shared_departure', SCRIPT_LABEL='Fiktiver gemeinsamer Ablauf I';
  const DOC_LABEL='Fiktive Dokumentquelle X';
  const PROFILE_A='Fiktives Ruheprofil A', PROFILE_B='Fiktives Gartenprofil B';
  const STATE_TIME='2031-02-02T11:00:00Z';
  const PREVIEW={preview_kind:'still',captured_at:'2031-02-02T10:00:00.123456Z',
    reported_at:'2031-02-02T10:01:00Z',fetched_at:'2031-02-02T10:02:00Z'};
  const membership=(member_id,entity_id)=>({member_id,entity_id,basis:['direct']});
  const nativeReport=(entity_id,state,reported_at)=>({snapshot_id:firstScope.snapshot_id,entity:{entity_id,state,attributes:{}},
    ...(reported_at===undefined?{}:{reported_at}),source_id:'fictive-common-report'});
  const graphInput={scope:moduleScope,rules:[{scope:moduleScope,rule_id:RULE,rule_revision:RULE_REV,label:'Fiktive Lichtregel',
    nodes:[{node_id:'presence',kind:'trigger',label:'Bewegung gemeldet',member_id:'binary_sensor.motion'},
      {node_id:'light',kind:'action',label:'Licht',member_id:'light.reading'}],
    edges:[{edge_id:'presence-to-light',from_node_id:'presence',to_node_id:'light',label:null}]}],
    evidence:[{scope:moduleScope,rule_id:RULE,rule_revision:RULE_REV,target_kind:'edge',target_id:'presence-to-light',
      state:'historical_observed',evidence_id:'fictive-edge',run_id:'fictive-run',observed_at:'2031-02-01T10:00:00Z',reason:null}],
    coverage:{scope:moduleScope,zustand:'unklar',gruende:['Fiktive explizite Beurteilung']},proposals:[]};

  function pair(mediaState='playing',cameraState='idle'){
    const firstDefinition=clone(commonFixture.definition),firstSnapshot=clone(commonFixture.snapshot);
    const mediaAlias=membership(MEDIA,MEDIA_NATIVE),cameraAlias=membership(CAM,CAM_NATIVE);
    firstDefinition.memberships.push(clone(mediaAlias),clone(cameraAlias));
    firstSnapshot.records.find(r=>r.entity.entity_id==='binary_sensor.presence_group').entity.state='on';
    const mediaReport=mediaState===OMIT?null:nativeReport(MEDIA_NATIVE,mediaState,'2031-02-02T11:03:00Z');
    if(mediaReport)firstSnapshot.records.push(clone(mediaReport));
    if(cameraState!==OMIT)firstSnapshot.records.push(nativeReport(CAM_NATIVE,cameraState,STATE_TIME));
    firstDefinition.presence_anchor_alias={member_id:'fictional-zone-anchor-report',entity_id:'binary_sensor.fictional_reading_anchor'};
    firstSnapshot.presence_anchor_record=nativeReport(firstDefinition.presence_anchor_alias.entity_id,'off');
    const secondDefinition={zone_id:secondScope.zone_id,revision:secondScope.revision,memberships:[clone(mediaAlias)],
      module_ids:['overview'],assignments:[]};
    const secondSnapshot={snapshot_id:secondScope.snapshot_id,records:mediaReport?[clone(mediaReport)]:[]};
    const first=host(firstDefinition,firstSnapshot),second=host(secondDefinition,secondSnapshot);
    const makeView=(p,companions)=>{
      const v=compose(documentFixture(),p,companions,{stockSnapshotText(report){
        assert.ok(p.members.includes(report));return 'Fiktive Meldung '+report.state;
      }});
      assert.strictEqual(v.projection,p);assert.equal(v.element.parentNode,null);return v;
    };
    const firstView=makeView(first,{ruleInputs:[graphInput],learningProjections:[
      {scope:moduleScope,expectedProposalId:computed.proposalId,result:computed.full}]});
    const secondView=makeView(second,{});
    const chosen=one(firstView.moduleViews.filter(m=>m.scope.module_id===moduleScope.module_id),'actual one selected module');
    assert.strictEqual(chosen.learningResult,computed.full);
    assert.equal(chosen.ruleProjection.rules[0].rule_id,RULE);
    return {views:[firstView,secondView],firstDefinition,secondDefinition,firstSnapshot,secondSnapshot,
      firstView,secondView,chosen,beforeTrees:[tree(firstView.element),tree(secondView.element)]};
  }
  const baseNative=(kind,native_id,label,native_revision,reported_state)=>({snapshot_id:firstScope.snapshot_id,kind,native_id,
    native_revision,label,aliases:[],reported_state,original_target:null});
  const scene={...baseNative('scene','scene.fictional_reading','Fiktive Szene I','scene-A','2031-02-01T12:00:00Z'),
    last_activation_at:'2031-02-01T12:00:00Z'};
  const automation={...baseNative('automation',RULE,'Fiktive Automation I',RULE_REV,'on'),enabled:true};
  const script={...baseNative('script',SCRIPT,SCRIPT_LABEL,'script-A','off'),aliases:['Fiktiver Alias I'],
    original_target:'literal:fictional-existing-script-reference'};
  const associated=(record,scope)=>({scope:{...scope},kind:record.kind,native_id:record.native_id});
  const request=(request_id,scope,records,associations,rule_links=[])=>({request_id,scope:{...scope},records,associations,rule_links});
  const firstLink={scope:{...moduleScope},native_id:RULE,native_revision:RULE_REV};
  function nativeRequests(includeScripts=true){
    const records=includeScripts?[scene,automation,script]:[scene,automation];
    const a=records.map(r=>associated(r,firstScope));
    const b=includeScripts?[associated(script,secondScope)]:[];
    return [request('fictional-native-first',firstScope,records,a,[firstLink]),
      request('fictional-native-second',secondScope,records,b)];
  }
  const selection=(scope,profile_id,label,media_member_id=MEDIA)=>({scope:{...scope},selection:{profile_id,label,media_member_id}});
  const profileA=selection(firstScope,'profile-fictional-A',PROFILE_A);
  const profileB=selection(secondScope,'profile-fictional-B',PROFILE_B);
  const documentRequest={scope:{...moduleScope},references:[{document_id:'document-fictional-01',document_type:'manual',
    source_label:DOC_LABEL,source_reference:'catalogue:fictional/manual X',declared_validity:'conflict',
    document_date:'2031-01-03',as_of:'2031-02-02T10:03:00Z'}]};
  const input=(p,{native=nativeRequests(),profiles=OMIT,docs=OMIT}={})=>({
    snapshot_id:firstScope.snapshot_id,zoneViews:p.views,nativeInventoryRequests:native,
    styxSelection:{scope:{...moduleScope},...(docs===OMIT?{}:{documentRequest:docs})},
    ...(profiles===OMIT?{}:{profile_selections:profiles})
  });
  const locate=(a,scope)=>one(a.houseState.zones.filter(z=>z.zone_id===scope.zone_id),'one exact House zone');
  const entry=(a,scope)=>one(a.nativeInventories.entries.filter(x=>x.scope.zone_id===scope.zone_id),'one existing native inventory').result;
  const shared=a=>one(a.houseState.members.filter(x=>x.id===MEDIA),'one global explicit shared member');
  function stripNew(a){
    const hs={...a.houseState,zones:a.houseState.zones.map(z=>without(z,'selected_profile'))};
    const st=a.styxContext.result===null?a.styxContext:{...a.styxContext,result:without(a.styxContext.result,'document_knowledge')};
    return {...a,houseState:hs,styxContext:st};
  }
  function heldTrees(p,a){
    assert.equal(a.zoneViews.length,2);
    for(let i=0;i<2;i++){
      assert.strictEqual(a.zoneViews[i],p.views[i]);
      assert.strictEqual(a.zoneViews[i].projection,p.views[i].projection);
      assert.deepEqual(tree(p.views[i].element),p.beforeTrees[i]);
      assert.equal(p.views[i].element.parentNode,null);
    }
    assert.strictEqual(a.zoneViews[0].moduleViews.find(m=>m.scope.module_id===moduleScope.module_id),p.chosen);
    assert.strictEqual(a.zoneViews[0].moduleViews.find(m=>m.scope.module_id===moduleScope.module_id).learningResult,computed.full);
    assert.strictEqual(entry(a,firstScope).automations[0].rule_links[0].graphProjection,p.chosen.ruleProjection);
    assert.strictEqual(entry(a,firstScope).automations[0].rule_links[0].rule,p.chosen.ruleProjection.rules[0]);
    assert.equal(shared(a).memberships.length,2);
  }
  function render(fn,a){
    const d=documentFixture(),calls=[];
    const result=fn(d,a,{stockSnapshotText(member){
      assert.ok(a.houseState.members.some(row=>row.report.value===member));
      calls.push(member);return 'Fiktiver Hauswert '+member.state;
    }});
    assert.equal(result.parentNode,null);return {result,calls};
  }
  const card=(root,s)=>one(byAttr(root,'data-zone-id',s.zone_id),'one existing zone card');
  function nativeMetadata(scope,mid,entity,domain){
    return {snapshot_id:scope.snapshot_id,member_id:mid,entity_id:entity,device_id:null,device_label:null,
      domain,device_class:null,label:'Fiktive lokale Metadaten '+mid,aliases:[],original_target:null};
  }
  const cameraMetadata=preview=>({...nativeMetadata(firstScope,CAM,CAM_NATIVE,'camera'),camera_preview:preview});
  function cameraPanel(p,a,preview){
    // Separate actual DeviceInventory/Visual sidecar, no camera forwarding is
    // claimed for AppReadView/HouseOverview. Uses the identical supplied zone.
    const dinput={zone_projection:p.firstView.projection,scope:{...firstScope},membership_aliases:p.firstDefinition.memberships,
      entity_metadata:[nativeMetadata(firstScope,MEDIA,MEDIA_NATIVE,'media_player'),cameraMetadata(preview)]};
    const inv=deviceInventory(dinput),camera=one(inv.rows.filter(r=>r.member_id===CAM));
    const report=p.firstView.projection.members.find(r=>r.id===CAM)??null;
    assert.strictEqual(camera.report,report);
    assert.deepEqual(camera.native.camera_preview,preview);
    assert.equal(inv.rows.length,p.firstView.projection.memberships.length);
    assert.equal(inv.rows.filter(x=>x.member_id===MEDIA).length,1);
    assert.equal(shared(a).memberships.length,2);
    const calls=[],view=deviceVisual(documentFixture(),inv,firstScope,{stockSnapshotText(member){
      assert.ok(p.firstView.projection.members.includes(member));calls.push(member);return 'Fiktiver Gerätewert '+member.state;
    }});
    const row=one(byAttr(view,'data-member-id',CAM),'one existing device row');
    return {inv,camera,report,row,calls,view};
  }
  function expectedForwarding(p,a,profiles,docs){
    const directHouse=houseCore({snapshot_id:firstScope.snapshot_id,zones:p.views.map(v=>v.projection),
      ...(profiles===OMIT?{}:{profile_selections:profiles})});
    assert.deepEqual(a.houseState,directHouse);
    // Compare the app's selected context to the actual independently reviewed
    // direct Styx result, not a second direct W09 evaluation oracle.
    const directStyx=docs===OMIT?styx(p.firstView.projection,p.chosen):styx(p.firstView.projection,p.chosen,docs);
    assert.deepEqual(a.styxContext.result,directStyx);
  }

  test('legacy no-option and explicit scenes/automation only: current App/House retains original V8 result and DOM',()=>{
    const p=pair(),x=input(p,{native:nativeRequests(false)});
    const a=app(x),old=legacyV8App(x),script=scriptOnlyApp(x);
    assert.deepEqual(a,script);assert.deepEqual(a,old);
    assert.equal(JSON.stringify(a.houseState),JSON.stringify(old.houseState));
    assertHouseCompactAgainstHistorical(render(overview,a).result,render(legacyV8Overview,old).result);
    assert.ok(!own(entry(a,firstScope),'scripts'));
    assert.ok(!own(locate(a,firstScope),'selected_profile'));
    assert.ok(!own(a.styxContext.result,'document_knowledge'));
    heldTrees(p,a);
  });

  test('script-only actual native inventory still same shared explicit script and zone/card identity',()=>{
    const p=pair(),x=input(p),a=app(x),old=scriptOnlyApp(x);
    assert.deepEqual(a,old);
    const rendered=render(overview,a),oldRendered=render(scriptOnlyOverview,old);
    assertHouseCompactAgainstHistorical(rendered.result,oldRendered.result);
    assert.equal(occurrences(card(rendered.result,firstScope).textContent,SCRIPT_LABEL),1);
    assert.equal(occurrences(card(rendered.result,secondScope).textContent,SCRIPT_LABEL),1);
    assert.equal(byAttr(card(rendered.result,firstScope),'data-native-kind','script').length,1);
    assert.equal(byAttr(card(rendered.result,secondScope),'data-native-kind','script').length,1);
    assert.equal(entry(a,firstScope).scripts[0].native.native_id,SCRIPT);
    assert.equal(entry(a,secondScope).scripts[0].native.native_id,SCRIPT);
    heldTrees(p,a);
  });

  test('same actual selection: scripts, voluntary profile, Styx document and local camera stay distinct',()=>{
    const p=pair(),profiles=[profileA,profileB],docs=documentRequest;
    const x=input(p,{profiles,docs}),before=clone({native:x.nativeInventoryRequests,profiles:x.profile_selections,styx:x.styxSelection});
    const a=app(x),old=scriptOnlyApp(input(p));
    assert.deepEqual({native:x.nativeInventoryRequests,profiles:x.profile_selections,styx:x.styxSelection},before);
    assert.deepEqual(stripNew(a),old);
    expectedForwarding(p,a,profiles,docs);heldTrees(p,a);
    assert.equal(locate(a,firstScope).selected_profile.profile_id,'profile-fictional-A');
    assert.equal(locate(a,secondScope).selected_profile.profile_id,'profile-fictional-B');
    assert.equal(locate(a,firstScope).selected_profile.media_member_id,MEDIA);
    assert.equal(shared(a).report.value.state,'playing');
    assert.equal(a.styxContext.result.zone_occupancy.display_state,'off');
    assert.equal(a.styxContext.result.document_knowledge.references[0].declared_validity,'conflict');
    assert.equal(a.styxContext.result.learning.feedback.choice,'not_helpful');
    const root=render(overview,a).result,ac=card(root,firstScope),bc=card(root,secondScope);
    assert.equal(occurrences(ac.textContent,PROFILE_A),1);assert.equal(occurrences(bc.textContent,PROFILE_B),1);
    assert.ok(!ac.textContent.includes(PROFILE_B)&&!bc.textContent.includes(PROFILE_A));
    assert.ok(!root.textContent.includes(DOC_LABEL));
    assert.equal(byAttr(ac,'data-native-kind','script').length,1);
    assert.equal(byAttr(ac,'data-native-kind','scene').length,1);
    assert.equal(byAttr(ac,'data-native-kind','automation').length,1);
    assert.equal(byAttr(bc,'data-native-kind','script').length,1);
    const camera=cameraPanel(p,a,PREVIEW);
    assert.equal(camera.report.reported_at,STATE_TIME);
    assert.equal(camera.row.getAttribute('data-member-id'),CAM);
    assert.ok(camera.row.textContent.includes(PREVIEW.captured_at));
    assert.ok(camera.row.textContent.includes(PREVIEW.reported_at));
    assert.ok(camera.row.textContent.includes(PREVIEW.fetched_at));
    assert.ok(!camera.row.textContent.includes(STATE_TIME));
    assert.equal(camera.calls.filter(m=>m===camera.report).length,1);
    heldTrees(p,a);
  });

  test('same chosen profile and document remain explicit when player is idle or its report missing',()=>{
    for(const state of ['idle','unknown',OMIT]){
      const p=pair(state),profiles=[profileA,{scope:{...secondScope},selection:null}],docs=documentRequest;
      const a=app(input(p,{profiles,docs})),old=scriptOnlyApp(input(p));
      assert.deepEqual(stripNew(a),old);expectedForwarding(p,a,profiles,docs);
      assert.equal(locate(a,firstScope).selected_profile.status,'selected');
      assert.equal(locate(a,secondScope).selected_profile.status,'not_selected');
      if(state===OMIT){assert.equal(shared(a).report.status,'not_supplied');assert.equal(shared(a).report.value,null);}
      else assert.equal(shared(a).report.value.state,state);
      const root=render(overview,a).result;
      assert.equal(occurrences(card(root,firstScope).textContent,PROFILE_A),1);
      assert.ok(!card(root,secondScope).textContent.includes(PROFILE_A));
      heldTrees(p,a);
    }
    const p=pair('idle',OMIT),a=app(input(p,{profiles:[profileA,profileB],docs:documentRequest}));
    const camera=cameraPanel(p,a,PREVIEW);
    assert.equal(camera.report,null);
    assert.ok(camera.row.textContent.includes(PREVIEW.captured_at));
    assert.ok(!camera.calls.some(m=>m.id===CAM));
    heldTrees(p,a);
  });

  test('mixed stale/duplicate/missing/foreign data: no borrowing and valid distinct zone remains',()=>{
    const p=pair('idle'),docs={...documentRequest,scope:{...moduleScope,revision:String(moduleScope.revision)}};
    const profiles=[profileA,{...profileA,scope:{...firstScope,revision:'stale'}},profileB,
      selection(foreignScope,'foreign-profile','Fiktives fremdes Profil')];
    const native=nativeRequests();native[0]={...native[0],records:[scene,automation]};
    const x=input(p,{native,profiles,docs}),a=app(x),old=scriptOnlyApp(input(p,{native}));
    assert.deepEqual(stripNew(a),old);expectedForwarding(p,a,profiles,docs);heldTrees(p,a);
    assert.equal(locate(a,firstScope).selected_profile.status,'ambiguous');
    assert.equal(locate(a,secondScope).selected_profile.status,'selected');
    assert.equal(locate(a,firstScope).selected_profile.label,null);
    assert.equal(a.styxContext.result.document_knowledge.status,'unknown');
    assert.equal(entry(a,firstScope).scripts.length,0);
    assert.equal(entry(a,firstScope).unresolved_associations.find(x=>x.association.native_id===SCRIPT).status,'unknown');
    assert.equal(entry(a,secondScope).scripts[0].native.native_id,SCRIPT);
    const root=render(overview,a).result;
    const ac=card(root,firstScope),bc=card(root,secondScope);
    assert.ok(!ac.textContent.includes(PROFILE_A)&&!root.textContent.includes('Fiktives fremdes Profil'));
    assert.equal(occurrences(bc.textContent,PROFILE_B),1);
    // Unknown capture does not come from State-report or another preview time.
    const camera=cameraPanel(p,a,{...PREVIEW,captured_at:null});
    assert.ok(camera.row.textContent.includes('Aufnahmezeit: unbekannt'));
    assert.ok(camera.row.textContent.includes(PREVIEW.reported_at)&&camera.row.textContent.includes(PREVIEW.fetched_at));
    assert.ok(!camera.row.textContent.includes(STATE_TIME));
    // The local first-zone camera metadata cannot be reused as a second-zone member.
    const before=tree(root);
    assert.throws(()=>deviceInventory({zone_projection:p.secondView.projection,scope:secondScope,
      membership_aliases:p.secondDefinition.memberships,entity_metadata:[cameraMetadata(PREVIEW)]}),TypeError);
    assert.deepEqual(tree(root),before);heldTrees(p,a);
  });

  test('explicit missing optional requests remain separate, not a profile or fabricated document',()=>{
    const cases=[[[],null],[null,{scope:{...moduleScope},references:[]}],
      [[{scope:{...firstScope},selection:null}],{...documentRequest,scope:{...moduleScope,module_id:'overview'}}],
      [[],{...documentRequest,references:[documentRequest.references[0],{...documentRequest.references[0],source_reference:'catalogue:another-fictional-ref'}]}]];
    for(const [profiles,docs] of cases){
      const p=pair(),a=app(input(p,{profiles,docs})),old=scriptOnlyApp(input(p));
      assert.deepEqual(stripNew(a),old);expectedForwarding(p,a,profiles,docs);
      assert.ok(a.styxContext.result.document_knowledge.status!=='provided');
      assert.ok(a.houseState.zones.every(z=>z.selected_profile.profile_id===null));
      heldTrees(p,a);
    }
  });

  test('existing native script identity conflicts still reject entire composition, optional context cannot repair',()=>{
    const p=pair(),profiles=[profileA,profileB],docs=documentRequest;
    const changed=nativeRequests();changed[1]={...changed[1],records:[scene,automation,{...script,reported_state:'on'}]};
    assert.throws(()=>app(input(p,{native:changed,profiles,docs})),TypeError);
    assert.throws(()=>app(input(p,{native:changed.slice().reverse(),profiles,docs})),TypeError);
    const duplicated=nativeRequests();duplicated[0]={...duplicated[0],
      associations:[...duplicated[0].associations,associated(script,firstScope)]};
    assert.throws(()=>app(input(p,{native:duplicated,profiles,docs})),TypeError);
    assert.deepEqual(tree(p.firstView.element),p.beforeTrees[0]);assert.deepEqual(tree(p.secondView.element),p.beforeTrees[1]);
    assert.equal(p.firstView.element.parentNode,null);assert.equal(p.secondView.element.parentNode,null);
  });
}
