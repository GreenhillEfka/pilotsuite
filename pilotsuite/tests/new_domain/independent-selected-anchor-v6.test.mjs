import test from 'node:test';
import assert from 'node:assert/strict';

/* Independent bounded synthetic caller and detached HTML fixture. No browser,
 * data acquisition, live registry, action, original route, or actual mounting. */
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
const stateText=status=>({reported:'Anwesenheit gemeldet',unknown:'Native Zonenanwesenheit unbekannt',unavailable:'Native Zonenmeldung nicht verfügbar',not_supplied:'Keine native Zonenmeldung vorgelegt'})[status];

export function registerIndependentSelectedAnchorV6({v5,v6,prepareAliases,resolveOccupancy,common,w04,plan}){
  const ROOT='binary_sensor.fictive_selected_anchor',STABLE='000000000000000000000000000000fa';
  const ROOT2='binary_sensor.fictive_second_anchor',STABLE2='000000000000000000000000000000fb';
  const tag='synthetic_zone_label',tag2='synthetic_second_label';
  function context({helper=false,other=false,ordinary='off'}={}){
    const definition=helper?w04.zone_definition:common.definition;
    const native=helper?w04.native_snapshot:common.snapshot;
    const scope={anchor:other?ROOT2:ROOT,tag:other?tag2:tag,
      zone_id:other?'fictive-zone-other':definition.zone_id,revision:other?'other-r2':definition.revision,snapshot_id:native.snapshot_id};
    const anchorId=other?STABLE2:STABLE,reportId='registry:'+anchorId;
    const reportEntity=definition.memberships.find(m=>m.member_id===definition.assignments.find(a=>a.role==='presence').report_member_id).entity_id;
    const byEntity=new Map(native.records.map(r=>[r.entity.entity_id,r]));
    const roster=definition.memberships.map(m=>{
      const raw=byEntity.get(m.entity_id),row={id:m.entity_id,name:'Fiktives Mitglied'};
      if(raw){
        row.state=m.entity_id===reportEntity?ordinary:raw.entity.state;
        if(raw.entity.attributes&&own(raw.entity.attributes,'unit_of_measurement'))row.unit=raw.entity.attributes.unit_of_measurement;
        for(const k of ['numeric','brightnessPct'])if(own(raw,k))row[k]=raw[k];
      }
      return row;
    });
    const zone={id:scope.anchor,tag:scope.tag,name:'Fiktive ausgewählte Zone',presence:'on',members:roster};
    const stock_projection={status:'current',zones:[zone],selected:{anchor:scope.anchor,tag:scope.tag}};
    const registryRows=definition.memberships.map((m,i)=>({id:(i+1).toString(16).padStart(32,'0'),
      entity_id:m.entity_id,labels:[scope.tag],disabled_by:null,hidden_by:null}));
    const rootRow={id:anchorId,entity_id:scope.anchor,labels:[scope.tag,'fictive_habitus_zone'],disabled_by:null,hidden_by:null};
    const aliasInput={stock_projection,stock_snapshot_id:scope.snapshot_id,scope,registry:{snapshot_id:scope.snapshot_id,
      labels:[{label_id:scope.tag}],entities:[rootRow,...registryRows]},zone_mappings:[{zone_id:scope.zone_id,label_id:scope.tag}],
      alias_policy:{fallback:null,persisted:definition.memberships.map((m,i)=>({registry_id:registryRows[i].id,member_id:m.member_id}))}};
    const preparation=prepareAliases(aliasInput);
    assert.equal(preparation.status,'prepared');assert.equal(preparation.anchor_registry_row,rootRow);
    const stockInput={stock_projection,scope,member_aliases:preparation.member_aliases,module_ids:definition.module_ids,assignments:definition.assignments};
    const companions=helper?{ruleInputs:w04.ruleInputs,parameterInputs:w04.parameterInputs}:{};
    const doc=docFixture(),prior=doc.createElement('section'),priorChild=doc.createElement('p');priorChild.textContent='Bisherige Zone';prior.append(priorChild);
    return {definition,scope,anchorId,reportId,preparation,stockInput,companions,roster,rootRow,reportEntity,zone,doc,prior,priorChild};
  }
  const raw=(c,state)=>({snapshot_id:c.scope.snapshot_id,entity:{entity_id:c.scope.anchor,state},source_id:'fictive-native-source',reported_at:'2030-01-02T03:04:05Z'});
  const declaration=(c,{alias={member_id:c.reportId,entity_id:c.scope.anchor},record,scope=c.preparation.scope,row=c.rootRow}={})=>
    ({scope,anchor_registry_row:row,alias,...(record===undefined?{}:{record})});
  function invoke(c,{anchor,manual=false,previous=false,devices=true,helperMetadata,otherZoneViews}={}){
    const calls=[],plans=[];
    const aliasInput={preparation:c.preparation,module_ids:c.definition.module_ids,assignments:c.definition.assignments,...(anchor===undefined?{}:{presenceAnchor:anchor})};
    const input={companions:c.companions,layout:{surface:'settings',slot_id:'hero'},
      ...(manual?{stockInput:c.stockInput}:{scopeAliasInput:aliasInput}),...(devices?{deviceContent:{}}:{}),
      ...(helperMetadata===undefined?{}:{helperMetadata}),...(otherZoneViews===undefined?{}:{otherZoneViews})};
    const options={stockSnapshotText(row){assert.ok(c.roster.includes(row));calls.push(row);return 'Fiktive Stockmeldung '+row.id+' '+String(row.state);},
      plan(surface,declarations){plans.push([surface,declarations]);return plan(surface,declarations);}};
    return {input,options,calls,plans,run:()=> (previous?v5:v6)(c.doc,input,options)};
  }
  const unchangedPrior=c=>{assert.equal(c.prior.parentNode,null);assert.deepEqual(c.prior.children,[c.priorChild]);assert.equal(c.priorChild.parentNode,c.prior);assert.equal(c.priorChild.textContent,'Bisherige Zone');};
  function check(c,result,call){
    assert.equal(result.status,'assembled');assert.equal(result.reason,null);assert.equal(call.plans.length,1);
    const view=result.appView.zoneViews.find(x=>x.projection.zone_id===c.scope.zone_id);
    assert.equal(result.assembly.preview.view,view);assert.equal(view.element.parentNode,result.assembly.element);
    assert.equal(result.assembly.element.parentNode,null);assert.equal(view.projection.memberships.length,c.roster.length);
    assert.ok(!view.projection.memberships.some(m=>m.id===c.reportId));
    assert.ok(!view.projection.members.some(m=>m.id===c.reportId));
    assert.ok(!result.appView.houseState.members.some(m=>m.id===c.reportId));
    assert.ok(call.calls.every(m=>c.roster.includes(m)&&m.id!==c.scope.anchor));
    assert.equal(c.preparation.anchor_registry_row,c.rootRow);unchangedPrior(c);
    return view;
  }
  const devicePlacement=result=>one(result.assembly.preview.placements.filter(p=>p.id==='devices')).content;
  function occupancyCaption(view,status,text){
    const native=one(cls(view.element,'ps-module-detail__native-zone-occupancy'));
    assert.equal(native.getAttribute('data-native-occupancy-status'),status);
    assert.equal(one(cls(native,'ps-module-detail__status')).textContent,text);
    const shared=one(walk(view.element).filter(n=>n.getAttribute('data-role')==='presence'));
    assert.ok(shared.children.includes(native));
  }
  function neutralBefore(c,call,before){
    assert.deepEqual([c.doc.created.length,c.doc.appendCalls.length],before);assert.deepEqual(call.calls,[]);assert.deepEqual(call.plans,[]);unchangedPrior(c);
  }
  test('two exact omitted alias/manual comparisons against prior V5 on identical current dependencies',()=>{
    for(const manual of [true,false]){
      const a=context(),b=context(),old=invoke(a,{manual,previous:true}),now=invoke(b,{manual}),prev=old.run(),next=now.run();
      const p=check(a,prev,old),n=check(b,next,now);
      assert.equal(own(n.projection,'presence_anchor_report'),false);assert.deepEqual(resolveOccupancy(n.projection),{declared:false});
      assert.deepEqual(n.projection,p.projection);assert.deepEqual(next.appView.houseState,prev.appView.houseState);
      assert.deepEqual(tree(next.assembly.element),tree(prev.assembly.element));assert.deepEqual(now.calls.map(x=>x.id),old.calls.map(x=>x.id));
    }
  });
  const cases=[['on','reported','Anwesenheit gemeldet'],['off','reported','Keine Anwesenheit gemeldet'],['unknown','unknown',stateText('unknown')],
    ['unavailable','unavailable',stateText('unavailable')],['','unknown',stateText('unknown')],['nonbinary','unknown',stateText('unknown')],
    [null,'unknown',stateText('unknown')],['absent','not_supplied',stateText('not_supplied')],['null-report','not_supplied',stateText('not_supplied')],['null-alias','not_supplied',stateText('not_supplied')]];
  test('20 crossed explicit anchor and ordinary reports, exact native caption/House + unchanged roster/Devices/ordinary formatter',()=>{
    for(const ordinary of ['on','off']){
      const baseC=context({ordinary}),baseCall=invoke(baseC),base=baseCall.run(),baseView=check(baseC,base,baseCall);
      for(const [state,status,text] of cases){
        const c=context({ordinary}),anchor=declaration(c,state==='null-alias'?{alias:null}:state==='absent'?{}:
          state==='null-report'?{record:null}:{record:raw(c,state)});
        const before=JSON.stringify(anchor),call=invoke(c,{anchor}),r=call.run(),v=check(c,r,call),f=resolveOccupancy(v.projection);
        assert.equal(JSON.stringify(anchor),before);assert.equal(f.status,status);
        occupancyCaption(v,status,text);
        const {presence_anchor_report,...rest}=v.projection;
        assert.deepEqual(rest,baseView.projection);
        const z=one(r.appView.houseState.zones), bz=one(base.appView.houseState.zones);
        const {native_zone_occupancy,...prior}=z;assert.deepEqual(prior,bz);
        assert.deepEqual(native_zone_occupancy,{source:'native_anchor',status,display_state:f.display_state,report:status==='reported'?f.report:null});
        if(status==='reported')assert.equal(native_zone_occupancy.report,presence_anchor_report.report);
        assert.deepEqual(r.appView.houseState.members,base.appView.houseState.members);
        assert.equal(r.device_content_status,'included');
        assert.deepEqual(tree(devicePlacement(r)),tree(devicePlacement(base)));
        assert.deepEqual(call.calls.map(x=>x.id),baseCall.calls.map(x=>x.id));
      }
    }
  });
  test('different genuine selected context linked to its own anchor, supplied other zone remains unmounted/unmodified',()=>{
    const a=context({ordinary:'on'}),ca=invoke(a,{anchor:declaration(a,{record:raw(a,'off')})}),pa=ca.run(),va=check(a,pa,ca);
    const before=tree(pa.assembly.element),b=context({other:true,ordinary:'off'}),cb=invoke(b,
      {anchor:declaration(b,{record:raw(b,'unknown')}),otherZoneViews:[va]}),pb=cb.run(),vb=check(b,pb,cb);
    assert.deepEqual(tree(pa.assembly.element),before);
    assert.equal(pb.appView.zoneViews.find(v=>v.projection.zone_id===a.scope.zone_id),va);
    assert.equal(resolveOccupancy(vb.projection).status,'unknown');
    const zs=pb.appView.houseState.zones;
    assert.equal(zs.find(z=>z.zone_id===a.scope.zone_id).native_zone_occupancy.display_state,'off');
    const z=zs.find(z=>z.zone_id===b.scope.zone_id);assert.equal(z.native_zone_occupancy.display_state,null);assert.equal(z.native_zone_occupancy.status,'unknown');
    assert.equal(z.reported_presence.global_report_status,'conflicting_reports');
    occupancyCaption(vb,'unknown',stateText('unknown'));
  });
  test('exact new explicit selected-scope context mismatches hold; malformed and core contradictory input fail before DOM/formatter/plan',()=>{
    const badScopeFields={anchor:ROOT2,tag:tag2,zone_id:'fictive-zone-other',revision:'7',snapshot_id:'foreign-snapshot'};
    const other=context({other:true});
    const holds=[...Object.entries(badScopeFields).map(([field,value])=>c=>declaration(c,{scope:{...c.scope,[field]:value}})),
      c=>declaration(c,{row:other.rootRow}),c=>declaration(c,{row:{...c.rootRow}}),
      c=>declaration(c,{alias:{member_id:c.reportId,entity_id:ROOT2}}),
      c=>declaration(c,{alias:{member_id:'registry:'+STABLE2,entity_id:c.scope.anchor}})];
    for(const make of holds){
      const c=context(),before=[c.doc.created.length,c.doc.appendCalls.length],call=invoke(c,{anchor:make(c)}),r=call.run();
      assert.equal(r.status,'hold');assert.equal(r.reason,'STOCK_PRESENCE_ANCHOR_CONTEXT_MISMATCH');
      assert.equal(r.appView,null);assert.equal(r.assembly,null);assert.equal(r.device_content_status,null);neutralBefore(c,call,before);
    }
    const invalid=[
      c=>null,c=>({...declaration(c),extra:1}),c=>({...declaration(c),scope:{...c.scope,extra:1}}),
      c=>({...declaration(c),alias:{member_id:c.reportId,entity_id:c.scope.anchor,extra:1}}),
      c=>declaration(c,{record:{...raw(c,'off'),snapshot_id:'foreign'}}),
      c=>declaration(c,{record:{...raw(c,'off'),entity:{entity_id:ROOT2,state:'off'}}}),
      c=>declaration(c,{record:{...raw(c,'off'),entity:{entity_id:c.scope.anchor,state:7}}}),
      c=>declaration(c,{alias:null,record:raw(c,'off')}),
      c=>declaration(c,{alias:{member_id:c.definition.memberships[0].member_id,entity_id:c.scope.anchor},record:raw(c,'off')})
    ];
    for(const make of invalid){
      const c=context(),before=[c.doc.created.length,c.doc.appendCalls.length],call=invoke(c,{anchor:make(c)});
      assert.throws(call.run,TypeError);neutralBefore(c,call,before);
    }
    const c=context(),before=[c.doc.created.length,c.doc.appendCalls.length],call=invoke(c,{manual:true});
    call.input.presenceAnchor=declaration(c);assert.throws(call.run,TypeError);neutralBefore(c,call,before);
  });
  test('same actual W04 helper, ordinary card and Devices survive explicit native report with no new member or slot',()=>{
    function request(c){
      const t=w04.fixture_asserted_links.timer_start,params=w04.parameterInputs[0];
      return [{scope:t.scope,module_role:params.module_role,references:[
        {rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.duration_reference_parameter_id,
          helper_id:t.duration_helper_entity_id,helper_kind:'input_number',own_unit:'min'},
        {rule_id:t.rule_id,rule_revision:t.rule_revision,reference_parameter_id:t.target_reference_parameter_id,
          helper_id:t.timer_entity_id,helper_kind:'timer',own_unit:null}],
        nativeSnapshot:{snapshot_id:c.scope.snapshot_id,records:w04.native_snapshot.records.map(r=>
          r.entity.entity_id===t.duration_helper_entity_id?{...r,entity:{...r.entity,attributes:{...r.entity.attributes,min:0,max:30,step:1}}}:r)}}];
    }
    const a=context({helper:true}),ca=invoke(a,{helperMetadata:request(a)}),pa=ca.run(),va=check(a,pa,ca);
    const b=context({helper:true}),cb=invoke(b,{anchor:declaration(b,{record:raw(b,'on')}),helperMetadata:request(b)}),pb=cb.run(),vb=check(b,pb,cb);
    assert.equal(pa.helper_metadata_status.status,'included');assert.equal(pb.helper_metadata_status.status,'included');
    assert.deepEqual(pb.helper_metadata_status,pa.helper_metadata_status);
    const oldHelper=one(cls(va.element,'ps-native-helper-meta')),newHelper=one(cls(vb.element,'ps-native-helper-meta'));
    assert.deepEqual(tree(newHelper),tree(oldHelper));assert.equal(newHelper.parentNode.className,'ps-module-detail__module');
    assert.deepEqual(tree(one(cls(vb.element,'ps-module-detail__modules'))),tree(one(cls(va.element,'ps-module-detail__modules'))));
    assert.deepEqual(tree(devicePlacement(pb)),tree(devicePlacement(pa)));
    assert.deepEqual(pb.assembly.preview.placements.map(p=>p.id),['hero','devices']);
    assert.equal(vb.projection.memberships.length,11);assert.equal(pb.appView.houseState.members.length,11);
    occupancyCaption(vb,'reported','Anwesenheit gemeldet');
  });
}
