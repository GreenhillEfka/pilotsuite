import test from 'node:test';
import assert from 'node:assert/strict';

/* Only targeted ordinary forwarding at selected-pane boundary. The actual
 * downstream App/projectors and layout are unchanged imports, not mock outputs. */
class Element {
  constructor(tagName,document){this.tagName=tagName;this.ownerDocument=document;this.nodeType=1;this.className='';this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText='';}
  set textContent(value){this.ownText=String(value);this.children=[];}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
  append(...nodes){this.ownerDocument.appendCalls.push({parent:this,nodes:nodes.slice()});for(const node of nodes){assert.equal(node.parentNode,null);assert.equal(node.ownerDocument,this.ownerDocument);node.parentNode=this;this.children.push(node);}}
  setAttribute(name,value){this.attributes.set(name,String(value));}
  getAttribute(name){return this.attributes.get(name)??null;}
}
function docFixture(){const created=[],appendCalls=[];return {created,appendCalls,createElement(tag){const n=new Element(tag,this);created.push(n);return n;},querySelector(){throw Error('No global lookup');}};}
const own=(x,k)=>Object.hasOwn(x,k);
const walk=n=>[n,...n.children.flatMap(walk)];
const cls=(n,k)=>walk(n).filter(e=>e.className.split(' ').includes(k));
const one=a=>{assert.equal(a.length,1);return a[0];};
const tree=n=>[n.tagName,n.className,n.ownText,[...n.attributes],n.children.map(tree)];
const deepFreeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){for(const v of Object.values(x))deepFreeze(v);Object.freeze(x);}return x;};

export function registerIndependentSelectedAppRequests({previous,current,prepareAliases,common,plan}){
  const media='fictive-forwarded-local-media',mediaEntity='media_player.fictive_forwarded_media';
  const baseDef=common.definition,baseSnap=common.snapshot,SNAP=baseSnap.snapshot_id;
  function context({second=false}={}){
    const root=second?'binary_sensor.fictive_forwarded_root_b':'binary_sensor.fictive_forwarded_root_a';
    const tag=second?'fictive_forwarded_b':'fictive_forwarded_a';
    const stable=second?'000000000000000000000000000000e2':'000000000000000000000000000000e1';
    const scope={anchor:root,tag,zone_id:second?'fictive-forwarded-other-zone':baseDef.zone_id,revision:second?'other-r3':baseDef.revision,snapshot_id:SNAP};
    const zoneScope={zone_id:scope.zone_id,revision:scope.revision,snapshot_id:SNAP};
    const definition={...baseDef,zone_id:scope.zone_id,revision:scope.revision,memberships:[
      ...baseDef.memberships,{member_id:media,entity_id:mediaEntity,basis:['direct']}]};
    const snapshot={...baseSnap,records:[...baseSnap.records,{snapshot_id:SNAP,entity:{entity_id:mediaEntity,state:'playing'}}]};
    const rawByEntity=new Map(snapshot.records.map(x=>[x.entity.entity_id,x]));
    const members=definition.memberships.map(alias=>{
      const row={id:alias.entity_id,name:'Fiktives Mitglied'},raw=rawByEntity.get(alias.entity_id);
      if(raw){
        row.state=raw.entity.state;
        if(raw.entity.attributes&&own(raw.entity.attributes,'unit_of_measurement'))row.unit=raw.entity.attributes.unit_of_measurement;
        for(const key of ['numeric','brightnessPct'])if(own(raw,key))row[key]=raw[key];
      }
      return row;
    });
    const zone={id:root,tag,name:'Fiktive ausgewählte Zone',presence:'on',members};
    const stock_projection={status:'current',zones:[zone],selected:{anchor:root,tag}};
    const memberRows=definition.memberships.map((alias,i)=>({id:(i+1).toString(16).padStart(32,'0'),
      entity_id:alias.entity_id,labels:[tag],disabled_by:null,hidden_by:null}));
    const anchor={id:stable,entity_id:root,labels:[tag,'fictive_habitus_zone'],disabled_by:null,hidden_by:null};
    const preparation=prepareAliases({stock_projection,stock_snapshot_id:SNAP,scope,registry:{snapshot_id:SNAP,
      labels:[{label_id:tag}],entities:[anchor,...memberRows]},zone_mappings:[{zone_id:scope.zone_id,label_id:tag}],
      alias_policy:{fallback:null,persisted:definition.memberships.map((alias,i)=>({registry_id:memberRows[i].id,member_id:alias.member_id}))}});
    assert.equal(preparation.status,'prepared');assert.equal(preparation.anchor_registry_row,anchor);
    const presenceAnchor={scope:preparation.scope,anchor_registry_row:anchor,alias:{member_id:'registry:'+stable,entity_id:root},
      record:{snapshot_id:SNAP,entity:{entity_id:root,state:second?'off':'unknown'}}};
    const stockInput={stock_projection,scope,member_aliases:preparation.member_aliases,module_ids:definition.module_ids,assignments:definition.assignments};
    const scopeAliasInput={preparation,module_ids:definition.module_ids,assignments:definition.assignments,presenceAnchor};
    const doc=docFixture(),prior=doc.createElement('section'),priorChild=doc.createElement('p');priorChild.textContent='Bisherige Ansicht';prior.append(priorChild);
    return {scope,zoneScope,definition,members,stockInput,scopeAliasInput,doc,prior,priorChild};
  }
  function call(c,{fn=current,appRequests,includeRequests=false,otherZoneViews,manual=false}={}){
    const calls=[],plans=[];
    const input={companions:{},layout:{surface:'settings',slot_id:'hero'},
      ...(manual?{stockInput:c.stockInput}:{scopeAliasInput:c.scopeAliasInput}),deviceContent:{},
      ...(otherZoneViews===undefined?{}:{otherZoneViews}),...(includeRequests?{appRequests}:{})};
    const options={stockSnapshotText(row){assert.ok(c.members.includes(row));calls.push(row);return 'Fiktive Meldung '+row.state;},
      plan(surface,declarations){plans.push([surface,declarations]);return plan(surface,declarations);}};
    return {input,options,calls,plans,run:()=>fn(c.doc,input,options)};
  }
  const unchangedPrior=c=>{assert.equal(c.prior.parentNode,null);assert.deepEqual(c.prior.children,[c.priorChild]);assert.equal(c.priorChild.parentNode,c.prior);assert.equal(c.priorChild.textContent,'Bisherige Ansicht');};
  function selected(c,call,r){
    assert.equal(r.status,'assembled');assert.equal(r.reason,null);assert.equal(call.plans.length,1);
    const view=r.appView.zoneViews.find(v=>v.projection.zone_id===c.scope.zone_id);
    assert.equal(r.appView.snapshot_id,SNAP);assert.equal(r.assembly.preview.view,view);
    assert.equal(view.element.parentNode,r.assembly.element);assert.equal(r.assembly.element.parentNode,null);
    assert.equal(cls(r.assembly.element,'ps-module-detail').length,1);
    assert.equal(cls(r.assembly.element,'ps-device-inventory').length,1);
    assert.deepEqual(r.assembly.preview.placements.map(p=>p.id),['hero','devices']);
    assert.equal(view.projection.zone_id,c.scope.zone_id);assert.equal(view.projection.revision,c.scope.revision);
    unchangedPrior(c);return view;
  }
  function requestSet(c){
    const lighting={...c.zoneScope,module_id:'lighting'},overview={...c.zoneScope,module_id:'overview'};
    const start=1800000000000000;
    const context={scope:lighting,member_id:'sensor.reading_lux',reference_id:'selected-lux',source_id:'fictive-forwarded-history',unit:'lx',time_basis:'unix_epoch_us'};
    return {
      historyRequests:[{request_id:'forwarded-history',context,window:{start_us:start,end_us:start+20},
        coverage:[{context,start_us:start,end_us:start+10,status:'covered'},{context,start_us:start+10,end_us:start+20,status:'unknown'}],
        samples:[{context,sample_id:'first',timestamp_us:start,status:'recorded',value:0,unit:'lx'},
          {context,sample_id:'next',timestamp_us:start+10,status:'recorded',value:2,unit:'lx'},
          {context,sample_id:'gap',timestamp_us:start+15,status:'unknown',value:null,unit:null},
          {context,sample_id:'last',timestamp_us:start+20,status:'recorded',value:4,unit:'lx'}],
        carry_in:{context,sample_id:'prior-point',timestamp_us:start-1,status:'recorded',value:9,unit:'lx'}}],
      templateRequests:[{request_id:'forwarded-template',scope:overview,module_role:'light',
        coverage:{scope:overview,module_role:'light',result:{zustand:'belegte Lücke',gruende:['Fiktive vorgelegte Feststellung.']}}}],
      nativeInventoryRequests:[{request_id:'forwarded-native-script',scope:c.zoneScope,
        records:[{snapshot_id:SNAP,kind:'script',native_id:'script.fictive_forwarded',native_revision:4,label:'Fiktiver vorhandener Ablauf',aliases:[],reported_state:'off',original_target:'fictive-original'}],
        associations:[{scope:c.zoneScope,kind:'script',native_id:'script.fictive_forwarded'}],rule_links:[]}],
      styxSelection:{scope:lighting,documentRequest:{scope:lighting,references:[
        {document_id:'fictive-forwarded-doc',document_type:'manual',source_label:'Fiktive Anleitung',source_reference:'opaque-fictive-forwarded-ref',declared_validity:'declared_valid',document_date:'2026-01-02'}]}},
      profile_selections:[{scope:c.zoneScope,selection:{profile_id:'fictive-forwarded-profile',label:'Fiktiv freiwillig ausgewählt',media_member_id:media}}]
    };
  }
  test('selected old omitted and new omitted/explicit empty envelope: exact same actual pane/App/formatter',()=>{
    for(const mode of [false,true]){
      const a=context(),ca=call(a,{fn:previous,manual:mode}),old=ca.run();selected(a,ca,old);
      for(const explicit of [false,true]){
        const b=context(),cb=call(b,{manual:mode,includeRequests:explicit,appRequests:{}}),now=cb.run();selected(b,cb,now);
        assert.deepEqual(now.appView.houseState,old.appView.houseState);
        for(const k of ['historyProjections','templateOffers','nativeInventories','styxContext'])assert.deepEqual(now.appView[k],old.appView[k]);
        assert.deepEqual(now.appView.zoneViews[0].projection,old.appView.zoneViews[0].projection);
        assert.deepEqual(tree(now.assembly.element),tree(old.assembly.element));assert.deepEqual(cb.calls.map(x=>x.id),ca.calls.map(x=>x.id));
      }
    }
  });
  test('five explicitly supplied optional requests actually appear in the one selected App and keep other current view unchanged',()=>{
    const b=context({second:true}),cb=call(b),other=cb.run(),otherView=selected(b,cb,other),beforeOther=tree(other.assembly.element);
    const c=context(),requests=deepFreeze(requestSet(c)),before=JSON.stringify(requests),cc=call(c,{includeRequests:true,appRequests:requests,otherZoneViews:[otherView]});
    const result=cc.run(),view=selected(c,cc,result),a=result.appView;assert.equal(JSON.stringify(requests),before);
    assert.equal(a.zoneViews.length,2);assert.equal(a.zoneViews.find(v=>v.projection.zone_id===b.scope.zone_id),otherView);
    assert.deepEqual(tree(other.assembly.element),beforeOther);
    const hist=one(a.historyProjections.entries);assert.equal(a.historyProjections.status,'provided');assert.equal(hist.request_id,requests.historyRequests[0].request_id);
    assert.deepEqual(hist.result.context,requests.historyRequests[0].context);assert.equal(hist.scope,view.moduleViews.find(m=>m.scope.module_id==='lighting').scope);
    assert.deepEqual(hist.result.points.map(p=>p.value),[0,2,4]);
    const temp=one(a.templateOffers.entries);assert.equal(a.templateOffers.status,'provided');assert.equal(temp.request_id,requests.templateRequests[0].request_id);
    assert.equal(temp.scope,view.moduleViews.find(m=>m.scope.module_id==='overview').scope);assert.equal(temp.status,'projected');
    const native=one(a.nativeInventories.entries);assert.equal(a.nativeInventories.status,'provided');assert.equal(native.request_id,requests.nativeInventoryRequests[0].request_id);
    assert.deepEqual(native.scope,c.zoneScope);assert.deepEqual(one(native.result.scripts).native,requests.nativeInventoryRequests[0].records[0]);
    assert.equal(a.styxContext.status,'projected');assert.equal(a.styxContext.scope,view.moduleViews.find(m=>m.scope.module_id==='lighting').scope);
    assert.deepEqual(a.styxContext.result.document_knowledge.references,requests.styxSelection.documentRequest.references);
    const zone=a.houseState.zones.find(z=>z.zone_id===c.scope.zone_id);
    assert.deepEqual(zone.selected_profile,{status:'selected',reason:'EXPLICIT_PROFILE_SELECTED',profile_id:requests.profile_selections[0].selection.profile_id,
      label:requests.profile_selections[0].selection.label,media_member_id:media});
    assert.equal(a.houseState.zones.find(z=>z.zone_id===b.scope.zone_id).selected_profile.status,'not_supplied');
    assert.equal(zone.native_zone_occupancy.status,'unknown');assert.equal(a.houseState.members.find(m=>m.id===media).report.value.state,'playing');
    assert.ok(!result.assembly.element.textContent.includes('opaque-fictive-forwarded-ref'));
  });
  test('explicit empty, null, and undefined values retain their own optional semantics without fallback',()=>{
    const c=context(),lighting={...c.zoneScope,module_id:'lighting'};
    const requests=Object.create(null);Object.assign(requests,{historyRequests:[],templateRequests:null,nativeInventoryRequests:[],
      profile_selections:undefined,styxSelection:{scope:lighting,documentRequest:null}});
    const cc=call(c,{includeRequests:true,appRequests:requests}),r=cc.run();selected(c,cc,r);
    const a=r.appView;
    assert.equal(a.historyProjections.status,'empty');assert.equal(a.templateOffers.status,'not_provided');
    assert.equal(a.nativeInventories.status,'empty');assert.equal(a.styxContext.result.document_knowledge.status,'not_provided');
    assert.equal(a.houseState.zones[0].selected_profile.status,'invalid');
    assert.ok(own(requests,'profile_selections'));
  });
  test('closed envelope: forbidden generated App root override, extra fields, malformed values and hidden own keys reject before work',()=>{
    const unallowed=[
      ()=>({snapshot_id:'foreign'}),()=>({zoneViews:[]}),()=>({historyRequests:[],snapshot_id:SNAP}),
      ()=>({styxSelection:null,extra:1}),()=>null,()=>undefined,()=>[],()=>false,()=>7,()=>'fictive',()=>()=>{},
      ()=>Object.create({historyRequests:[]}),()=>Object.defineProperty({},'snapshot_id',{value:SNAP,enumerable:false}),
      ()=>({[Symbol('unexpected')]:true})];
    for(const make of unallowed){
      const c=context(),before=[c.doc.created.length,c.doc.appendCalls.length],cc=call(c,{includeRequests:true,appRequests:make()});
      assert.throws(cc.run,TypeError);
      assert.deepEqual([c.doc.created.length,c.doc.appendCalls.length],before);assert.deepEqual(cc.calls,[]);assert.deepEqual(cc.plans,[]);unchangedPrior(c);
    }
  });
  test('explicit malformed nested optional profile/document requests retain existing neutral actual App contexts',()=>{
    const c=context(),lighting={...c.zoneScope,module_id:'lighting'},
      cc=call(c,{includeRequests:true,appRequests:{profile_selections:[null],styxSelection:{scope:lighting,documentRequest:{scope:{...lighting,module_id:'other-module'},references:[]}}}});
    const r=cc.run(),view=selected(c,cc,r);
    assert.equal(r.appView.styxContext.scope,view.moduleViews.find(m=>m.scope.module_id==='lighting').scope);
    assert.equal(r.appView.styxContext.result.document_knowledge.status,'unknown');
    assert.equal(r.appView.styxContext.result.document_knowledge.reason,'document_scope_mismatch');
    assert.equal(r.appView.houseState.zones[0].selected_profile.status,'invalid');
    assert.equal(r.appView.houseState.zones[0].selected_profile.profile_id,null);
  });
}
