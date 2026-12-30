import test from 'node:test';
import assert from 'node:assert/strict';
import {assertHouseCompactAgainstHistorical} from './fixtures/house-compact-historical-comparison.mjs';

/* Synthetic selected-context integration only; not a native producer,
 * document source, media player, actual browser or application mount. */
class Element {
  constructor(tagName){this.tagName=tagName;this.className='';this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText='';}
  set textContent(value){this.ownText=String(value);this.children=[];}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
  append(...nodes){for(const node of nodes){assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
  setAttribute(name,value){this.attributes.set(name,String(value));}
  getAttribute(name){return this.attributes.get(name)??null;}
}
function docFixture(){const created=[];return {created,createElement(tag){const n=new Element(tag);created.push(n);return n;}};}
const walk=n=>[n,...n.children.flatMap(walk)],cls=(n,k)=>walk(n).filter(e=>e.className.split(' ').includes(k));
const one=a=>{assert.equal(a.length,1);return a[0];};
const tree=n=>[n.tagName,n.className,n.ownText,[...n.attributes],n.children.map(tree)];
const own=(x,k)=>Object.hasOwn(x,k);

export function registerCombinedAppOptionsTests({host,compose,priorApp,app,priorOverview,overview,house,styx,common,computedW08}){
  const A=common.definition.zone_id,SNAP=common.snapshot.snapshot_id;
  const scope={zone_id:A,revision:common.definition.revision,snapshot_id:SNAP};
  const lighting={...scope,module_id:'lighting'},otherModule={...scope,module_id:'overview'};
  const media='fictive-local-media-member',entity='media_player.fictive_reading_source';
  const nativeAnchor={member_id:'fictiveAppProfileAnchor',entity_id:'binary_sensor.fictive_app_profile_anchor'};
  const d={...common.definition,memberships:[...common.definition.memberships,{member_id:media,entity_id:entity,basis:['direct']}],
    presence_anchor_alias:nativeAnchor};
  const s={...common.snapshot,records:[...common.snapshot.records,{snapshot_id:SNAP,entity:{entity_id:entity,state:'playing'}}],
    presence_anchor_record:{snapshot_id:SNAP,entity:{entity_id:nativeAnchor.entity_id,state:'on'}}};
  const rule_id='automation.fictive_reading_existing',rule_revision=2;
  const graph={scope:lighting,rules:[{scope:lighting,rule_id,rule_revision,label:'Fiktive vorhandene Leseregel',
    nodes:[{node_id:'trigger',kind:'trigger',label:'Belegte Meldereferenz',member_id:'binary_sensor.presence_group'},
      {node_id:'action',kind:'action',label:'Deklariertes Lichtziel',member_id:'light.reading'}],
    edges:[{edge_id:'explicit-output',from_node_id:'trigger',to_node_id:'action',label:null}]}],
    evidence:[{scope:lighting,rule_id,rule_revision,target_kind:'edge',target_id:'explicit-output',state:'active_evidenced',evidence_id:'fictive-evidence',
      run_id:'fictive-run',observed_at:'2030-01-01T10:00:00Z',reason:null}],
    coverage:{scope:lighting,zustand:'unklar',gruende:['Getrennt gelieferte Feststellung.']},proposals:[]};
  const params={scope:lighting,module_role:'light',bindings:[{scope:lighting,binding_kind:'rule',rule_id,rule_revision,label:'Fiktive feste Parameter',
    parameters:[{parameter_id:'delay',label:'Nachlauf',kind:'duration',required:true,unit:'s',value:0},
      {parameter_id:'flag',label:'Explizites boolesches Feld',kind:'boolean',required:false,value:false}]}]};
  const makeView=(definition,snapshot,companions={})=>compose(docFixture(),host(definition,snapshot),companions,
    {stockSnapshotText(member){return 'Fiktive lokale Meldung '+member.state;}});
  const first=makeView(d,s,{ruleInputs:[graph],parameterInputs:[params],learningProjections:[
    {scope:computedW08.moduleScope,expectedProposalId:computedW08.proposalId,result:computedW08.full},
    {scope:otherModule,expectedProposalId:null,result:computedW08.alternate}]});
  const secondScope={...scope,zone_id:'fictive-other-app-zone',revision:'other-r2'};
  const second=makeView({...common.definition,zone_id:secondScope.zone_id,revision:secondScope.revision},common.snapshot);
  const selected=first.moduleViews.find(m=>m.scope.module_id==='lighting');
  assert.equal(selected.learningResult,computedW08.full);
  const zoneViews=[first,second];
  const base=(kind,id,label,revision,state,original_target)=>({snapshot_id:SNAP,kind,native_id:id,native_revision:revision,label,aliases:[],reported_state:state,original_target});
  const records=[{...base('automation',rule_id,'Fiktive vorhandene Automation',rule_revision,'on',null),enabled:true},
    {...base('scene','scene.fictive_reading','Fiktive Leseszene',1,null,null),last_activation_at:null},
    base('script','script.fictive_reading','Fiktiver vorhandener Ablauf',1,'on','fictive-original-script-ref')];
  const nativeInventoryRequests=[{request_id:'native-reading',scope,records,
    associations:records.map(r=>({scope,kind:r.kind,native_id:r.native_id})),
    rule_links:[{scope:lighting,native_id:rule_id,native_revision:rule_revision}]}];
  const start=1800000000000000;
  const context={scope:lighting,member_id:'sensor.reading_lux',reference_id:'selected-lux',
    source_id:'fictive-history-source',unit:'lx',time_basis:'unix_epoch_us'};
  const historyRequests=[{request_id:'fictive-history',context,window:{start_us:start,end_us:start+20},
    coverage:[{context,start_us:start,end_us:start+10,status:'covered'},{context,start_us:start+10,end_us:start+20,status:'unknown'}],
    samples:[{context,sample_id:'first',timestamp_us:start,status:'recorded',value:0,unit:'lx'},
      {context,sample_id:'next',timestamp_us:start+10,status:'recorded',value:2,unit:'lx'},
      {context,sample_id:'gap',timestamp_us:start+15,status:'unknown',value:null,unit:null},
      {context,sample_id:'last',timestamp_us:start+20,status:'recorded',value:4,unit:'lx'}],
    carry_in:{context,sample_id:'prior-point',timestamp_us:start-1,status:'recorded',value:9,unit:'lx'}}];
  const templateRequests=[{request_id:'fictive-template',scope:otherModule,module_role:'light',
    coverage:{scope:otherModule,module_role:'light',result:{zustand:'belegte Lücke',gruende:['Fiktive ausdrückliche Feststellung.']}}}];
  const baseInput={snapshot_id:SNAP,zoneViews,nativeInventoryRequests,historyRequests,templateRequests,styxSelection:{scope:lighting}};
  const original=priorApp(baseInput);
  const originalZone=original.houseState.zones.find(z=>z.zone_id===A);
  const profile={scope,selection:{profile_id:'fictive-reading-profile',label:'  Fiktiv <Ruhig>  ',media_member_id:media}};
  const docRef={document_id:'fictive-manual-1',document_type:'manual',source_label:'Fiktive Anleitung',source_reference:'opaque-fictive-manual-reference',
    declared_validity:'declared_valid',document_date:'2025-01-03',as_of:'2026-03-01T10:00:00.123456Z'};
  const secondDoc={document_id:'fictive-note-2',document_type:'note',source_label:null,source_reference:null,declared_validity:'unknown',document_date:null};
  const documentRequest={scope:lighting,references:[docRef,secondDoc]};
  const render=(fn,appView)=>{
    const d=docFixture(),calls=[];
    const result=fn(d,appView,{stockSnapshotText(member){assert.ok(appView.houseState.members.some(row=>row.report.value===member));calls.push(member);return 'Fiktive Hausmeldung '+member.state;}});
    assert.equal(result.parentNode,null);return {result,calls,d};
  };
  const oldDom=render(priorOverview,original);
  const card=(root,zone=A)=>one(walk(root).filter(e=>e.getAttribute('data-zone-id')===zone));
  const profileStatus=(root,zone=A)=>one(cls(card(root,zone),'ps-house-overview__profile-status'));
  const checkCommon=(a)=>{
    assert.equal(a.zoneViews[0],first);assert.equal(a.zoneViews[1],second);
    assert.equal(first.moduleViews.find(m=>m.scope.module_id==='lighting').learningResult,computedW08.full);
    assert.equal(first.moduleViews.find(m=>m.scope.module_id==='overview').learningResult,computedW08.alternate);
    assert.deepEqual(a.historyProjections,original.historyProjections);
    assert.deepEqual(a.templateOffers,original.templateOffers);
    assert.deepEqual(a.nativeInventories,original.nativeInventories);
    assert.equal(a.nativeInventories.entries[0].result.automations[0].rule_links[0].graphProjection,selected.ruleProjection);
    assert.deepEqual(a.houseState.members,original.houseState.members);
    for(const z of a.houseState.zones){
      const {selected_profile,...rest}=z;assert.deepEqual(rest,original.houseState.zones.find(x=>x.zone_id===z.zone_id));
    }
    const {document_knowledge,...oldStyx}=a.styxContext.result;assert.deepEqual(oldStyx,original.styxContext.result);
  };
  test('omitted optionals: exact prior corrected script-only App, selected context and House DOM',()=>{
    for(const input of [baseInput,{...baseInput,styxSelection:{scope:lighting,documentRequest:undefined}}]){
      const a=app(input);assert.deepEqual(a,original);assert.equal(own(a.styxContext.result,'document_knowledge'),false);
      assert.equal(a.houseState.zones.some(z=>own(z,'selected_profile')),false);checkCommon(a);
      const rendered=render(overview,a);assertHouseCompactAgainstHistorical(rendered.result,oldDom.result);assert.deepEqual(rendered.calls,oldDom.calls);
    }
  });
  test('same actual App integrates explicit profile and documents with unchanged script/Graph/Params/W08/history/template/ordinary reports',()=>{
    const input={...baseInput,profile_selections:[profile],styxSelection:{scope:lighting,documentRequest}};
    const before=JSON.stringify([profile,documentRequest]),a=app(input);checkCommon(a);
    assert.equal(JSON.stringify([profile,documentRequest]),before);
    assert.deepEqual(a.houseState,house({snapshot_id:SNAP,zones:zoneViews.map(v=>v.projection),profile_selections:[profile]}));
    assert.deepEqual(a.styxContext.result,styx(first.projection,selected,documentRequest));
    const selectedProfile=a.houseState.zones.find(z=>z.zone_id===A).selected_profile;
    assert.deepEqual(selectedProfile,{status:'selected',reason:'EXPLICIT_PROFILE_SELECTED',profile_id:profile.selection.profile_id,label:profile.selection.label,media_member_id:media});
    assert.equal(a.houseState.zones.find(z=>z.zone_id===secondScope.zone_id).selected_profile.status,'not_supplied');
    assert.equal(a.houseState.members.find(m=>m.id===media).report.value.state,'playing');
    assert.deepEqual(a.styxContext.result.document_knowledge.references,[docRef,secondDoc]);
    assert.equal(a.styxContext.result.document_knowledge.status,'provided');
    const rendered=render(overview,a);assert.equal(profileStatus(rendered.result).textContent,'Ausdrücklich ausgewählt');
    assert.equal(profileStatus(rendered.result).getAttribute('data-profile-status'),'selected');
    assert.equal(one(cls(card(rendered.result),'ps-house-overview__profile-label')).textContent,profile.selection.label);
    assert.equal(one(cls(card(rendered.result),'ps-house-overview__profile-member')).textContent,media);
    assert.ok(card(rendered.result).textContent.includes('getrennt vom gemeldeten Medienzustand; keine Ausführung oder Wirkung'));
    assert.equal(profileStatus(rendered.result,secondScope.zone_id).getAttribute('data-profile-status'),'not_supplied');
    assert.equal(one(cls(rendered.result,'ps-house-overview__members')).textContent.includes('Fiktive Hausmeldung playing'),true);
    assert.deepEqual(tree(one(cls(card(rendered.result),'ps-house-overview__native-inventory'))),tree(one(cls(card(oldDom.result),'ps-house-overview__native-inventory'))));
    assert.deepEqual(rendered.calls,oldDom.calls);assert.ok(!rendered.result.textContent.includes(docRef.source_label));
  });
  test('profile selection optional neutral variants are actual House output with no inferred media or stale selected caption',()=>{
    const cases=[
      [[], 'not_supplied','NO_PROFILE_SELECTION_SUPPLIED'],
      [null,'invalid','INVALID_PROFILE_SELECTION_LIST'],
      [undefined,'invalid','INVALID_PROFILE_SELECTION_LIST'],
      [[{scope,selection:null}],'not_selected','EXPLICIT_NO_PROFILE_SELECTED'],
      [[profile,profile],'ambiguous','MULTIPLE_PROFILE_SELECTIONS'],
      [[{...profile,scope:{...scope,revision:String(scope.revision)}}],'context_mismatch','PROFILE_SELECTION_SCOPE_MISMATCH'],
      [[{scope,selection:{...profile.selection,media_member_id:'not-local'}}],'context_mismatch','PROFILE_MEDIA_MEMBER_NOT_LOCAL'],
      [[{scope,selection:{...profile.selection,label:' '}}],'invalid','INVALID_PROFILE_SELECTION'],
      [[{scope:{...scope,zone_id:'unknown-foreign-zone'},selection:profile.selection}],'not_supplied','NO_PROFILE_SELECTION_SUPPLIED']
    ];
    for(const [value,status,reason] of cases){
      const a=app({...baseInput,profile_selections:value});checkCommon(a);
      const item=a.houseState.zones.find(z=>z.zone_id===A).selected_profile;
      assert.deepEqual(item,{status,reason,profile_id:null,label:null,media_member_id:null});
      const r=render(overview,a);const caption=profileStatus(r.result);
      assert.equal(caption.getAttribute('data-profile-status'),status);assert.equal(caption.getAttribute('data-profile-reason'),reason);
      assert.equal(cls(card(r.result),'ps-house-overview__profile-label').length,0);
      assert.equal(cls(card(r.result),'ps-house-overview__profile-member').length,0);
      assert.deepEqual(r.calls,oldDom.calls);
    }
    const noMedia=app({...baseInput,profile_selections:[{scope,selection:{profile_id:'explicit-only',label:'Nur Fiktives Profil'}}]});
    const p=noMedia.houseState.zones.find(z=>z.zone_id===A).selected_profile;
    assert.equal(p.status,'selected');assert.equal(p.media_member_id,null);
    assert.equal(cls(card(render(overview,noMedia).result),'ps-house-overview__profile-member').length,0);
  });
  test('optional document request stays in the same actual Styx module; null, empty, malformed, duplicate or wrong scope stay neutral',()=>{
    for(const [value,status,reason] of [
      [null,'not_provided','explicit_not_provided'],
      [{scope:lighting,references:[]},'empty','explicit_empty'],
      [true,'unknown','invalid_document_request'],
      [{scope:{...lighting,revision:String(lighting.revision)},references:[docRef]},'unknown','document_scope_mismatch'],
      [{scope:otherModule,references:[docRef]},'unknown','document_scope_mismatch'],
      [{scope:lighting,references:[{...docRef,document_date:'2025-02-29'}]},'unknown','invalid_document_reference'],
      [{scope:lighting,references:[{...docRef,source_label:null,source_reference:null}]},'unknown','invalid_document_reference'],
      [{scope:lighting,references:[docRef,docRef]},'unknown','duplicate_document_identity']
    ]){
      const a=app({...baseInput,profile_selections:[profile],styxSelection:{scope:lighting,documentRequest:value}});
      checkCommon(a);assert.deepEqual(a.styxContext.result,styx(first.projection,selected,value));
      const d=a.styxContext.result.document_knowledge;assert.equal(d.status,status);assert.equal(d.reason,reason);assert.deepEqual(d.references,[]);
      assert.equal(a.styxContext.scope,selected.scope);assert.equal(a.houseState.zones.find(z=>z.zone_id===A).selected_profile.status,'selected');
    }
    assert.throws(()=>app({...baseInput,styxSelection:{scope:{...lighting,module_id:'missing-module'},documentRequest}}),TypeError);
  });
  test('malformed supplied optional profile display summary is neutral in the same House card, no stale label or media inference',()=>{
    const a=app({...baseInput,profile_selections:[profile]});
    const z=a.houseState.zones.find(z=>z.zone_id===A),p=z.selected_profile;
    for(const summary of [null,{...p,reason:'NO_PROFILE_SELECTION_SUPPLIED'},{...p,label:null},
      {...p,media_member_id:'not-local'},{...p,status:'not_selected',reason:'EXPLICIT_NO_PROFILE_SELECTED'},{...p,unexpected:1}]){
      const malformed={...a,houseState:{...a.houseState,zones:a.houseState.zones.map(row=>row===z?{...row,selected_profile:summary}:row)}};
      const r=render(overview,malformed),c=card(r.result);
      assert.equal(profileStatus(r.result).getAttribute('data-profile-status'),'invalid');
      assert.equal(cls(c,'ps-house-overview__profile-label').length,0);assert.equal(cls(c,'ps-house-overview__profile-member').length,0);
      assert.deepEqual(r.calls,oldDom.calls);
      assert.deepEqual(tree(one(cls(c,'ps-house-overview__native-inventory'))),tree(one(cls(card(oldDom.result),'ps-house-overview__native-inventory'))));
    }
  });
}
