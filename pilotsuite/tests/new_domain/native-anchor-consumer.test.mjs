import test from 'node:test';
import assert from 'node:assert/strict';
class Element{
  constructor(doc,tagName){this.ownerDocument=doc;this.nodeType=1;this.tagName=tagName;this.className='';this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText=''}
  set textContent(v){assert.equal(typeof v,'string');this.ownText=v;this.children=[]}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('')}
  append(...nodes){for(const node of nodes){assert.equal(node.ownerDocument,this.ownerDocument);assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node)}}
  setAttribute(k,v){assert.equal(typeof v,'string');this.attributes.set(k,v)}
  getAttribute(k){return this.attributes.get(k)??null}
  addEventListener(){throw Error('No action in inert view')}
}
const inertDocument=()=>{const doc={created:[],createElement(tag){const n=new Element(doc,tag);doc.created.push(n);return n},
  querySelector(){throw Error('No global lookup')}};return doc};
const walk=n=>[n,...n.children.flatMap(walk)];
const cls=(n,c)=>walk(n).filter(e=>e.className.split(' ').includes(c));
const one=a=>{assert.equal(a.length,1);return a[0]};
const attr=(n,k,v)=>walk(n).filter(x=>x.getAttribute(k)===v);
const normalize=n=>({tag:n.tagName,cls:n.className,text:n.ownText,attributes:[...n.attributes],children:n.children.map(normalize)});
const scopeOf=z=>({zone_id:z.zone_id,revision:z.revision,snapshot_id:z.snapshot_id});
const format=r=>'REPORT '+r.id+' '+String(r.state)+' '+(Object.is(r.numeric,-0)?'-0':String(r.numeric));
const fixtureInput=(fixture,ordinary='off',anchor='omitted',suffix='a')=>{
  const f=structuredClone(fixture),base=f.snapshot.records.find(r=>r.entity.entity_id==='binary_sensor.presence_group');
  base.entity.state=ordinary;
  if(anchor==='omitted')return f;
  if(anchor==='explicit-null'){f.definition.presence_anchor_alias=null;return f}
  const member_id='native-zone-anchor-report-'+suffix,entity_id='binary_sensor.fictive_zone_anchor_'+suffix;
  f.definition.presence_anchor_alias={member_id,entity_id};
  if(anchor==='missing-report')return f;
  if(anchor==='explicit-null-report'){f.snapshot.presence_anchor_record=null;return f}
  f.snapshot.presence_anchor_record={snapshot_id:f.snapshot.snapshot_id,entity:{entity_id,state:anchor,attributes:{}}};
  return f;
};
const expected=(state)=>state==='on'||state==='off'?{status:'reported',display_state:state}:
  state==='unavailable'?{status:'unavailable',display_state:null}:
  ['explicit-null','missing-report','explicit-null-report'].includes(state)?{status:'not_supplied',display_state:null}:{status:'unknown',display_state:null};
function graphInput(scope){
  const rid='automation.fictive_anchor_ordinary_rule',rev='rule-revision-unchanged';
  return {scope,rules:[{scope,rule_id:rid,rule_revision:rev,label:'Fiktive vorhandene Regel',nodes:[
      {node_id:'motion',kind:'trigger',label:'Ordinary input',member_id:'binary_sensor.motion'},
      {node_id:'light',kind:'action',label:'Ordinary light',member_id:'light.reading'}],
      edges:[{edge_id:'explicit-edge',from_node_id:'motion',to_node_id:'light',label:null}]}],
    evidence:[{scope,rule_id:rid,rule_revision:rev,target_kind:'edge',target_id:'explicit-edge',
      state:'active_evidenced',evidence_id:'fictive-existing-evidence',run_id:'fictive-run',observed_at:'fictive-time',reason:null}],
    coverage:null,proposals:[]};
}
export function registerNativeAnchorConsumersTests({host,resolve,house,inventory,renderDevice,styx,graph,fixture}){
  const project=(f)=>host(f.definition,f.snapshot);
  function results(f){
    const zone=project(f),scope=scopeOf(zone),graphScope={...scope,module_id:'lighting'},g=graph(graphInput(graphScope));
    const h=house({snapshot_id:zone.snapshot_id,zones:[zone]});
    const i=inventory({zone_projection:zone,scope,membership_aliases:f.definition.memberships,entity_metadata:[]});
    const d=inertDocument(),calls=[],view=renderDevice(d,i,scope,{stockSnapshotText(r){calls.push(r);return format(r)}});
    const s=styx(zone,{scope:graphScope,ruleProjection:g,learningResult:null});
    return {zone,h,i,view,calls,s,g};
  }
  test('actual new core/House/Device/DeviceVisual/Styx 5 ordinary members, explicit anchor state independent of ordinary role (40)',()=>{
    let n=0;for(const ordinary of ['off','on','unknown','unavailable'])for(const anchor of
      ['omitted','explicit-null','missing-report','explicit-null-report','off','on','unknown','unavailable',null,'arbitrary']){
      const f=fixtureInput(fixture,ordinary,anchor),before=structuredClone(f),actual=results(f);
      assert.deepEqual(f,before);
      const old=results(fixtureInput(fixture,ordinary,'omitted')),local=actual.h.zones[0],ordinaryLocal=old.h.zones[0];
      assert.equal(actual.zone.memberships.length,5);assert.equal(actual.zone.members.length,5);
      assert.equal(actual.h.members.length,5);
      assert.deepEqual(actual.zone.memberships,old.zone.memberships);assert.deepEqual(actual.zone.references,old.zone.references);
      assert.deepEqual(actual.zone.modules,old.zone.modules);assert.deepEqual(actual.zone.presence,old.zone.presence);
      assert.deepEqual(actual.h.members,old.h.members);
      assert.deepEqual(local.reported_presence,ordinaryLocal.reported_presence);
      assert.deepEqual(local.presence,ordinaryLocal.presence);
      assert.deepEqual(actual.i,old.i);assert.equal(actual.i.rows.length,5);
      assert.deepEqual(normalize(actual.view),normalize(old.view));
      assert.equal(actual.calls.length,old.calls.length);
      for(const row of actual.i.rows)if(row.report!==null)assert.equal(row.report,actual.zone.members.find(m=>m.id===row.member_id));
      assert.deepEqual(actual.g,old.g);assert.ok(actual.s);
      const {native_zone_occupancy:localFact,...localNoAnchor}=local;
      const {zone_occupancy:styxFact,...styxNoAnchor}=actual.s;
      assert.deepEqual(localNoAnchor,ordinaryLocal);assert.deepEqual(styxNoAnchor,old.s);
      if(anchor==='omitted'){assert.equal(Object.hasOwn(local,'native_zone_occupancy'),false);
        assert.equal(Object.hasOwn(actual.s,'zone_occupancy'),false);}
      else{
        const e=expected(anchor),resolver=resolve(actual.zone);
        assert.deepEqual(localFact,{source:'native_anchor',...e,report:e.status==='reported'?resolver.report:null});
        if(e.status==='reported')assert.equal(localFact.report,actual.zone.presence_anchor_report.report);
        assert.deepEqual(styxFact,{source:'native_anchor',...e});
        const anchorId=actual.zone.presence_anchor_report?.id;
        assert.ok(!actual.i.rows.some(row=>row.member_id===anchorId));
        assert.ok(!actual.calls.some(report=>report.id===anchorId));
        assert.ok(!actual.s.members.some(m=>m.member_id===anchorId));
        assert.equal(JSON.stringify(actual.s).includes('binary_sensor.fictive_zone_anchor'),false);
      }n++;
    }assert.equal(n,40);
  });
  test('shared ordinary member conflicts remain ordinary, local anchor reports never borrowed across two zones',()=>{
    const a=fixtureInput(fixture,'on','off','a'),b=fixtureInput(fixture,'off','on','b');
    b.definition.zone_id='other-fictive-zone';b.definition.revision='other-revision';
    const za=project(a),zb=project(b),out=house({snapshot_id:za.snapshot_id,zones:[za,zb]});
    assert.equal(out.members.length,5);
    const x=out.zones.find(z=>z.zone_id===za.zone_id),y=out.zones.find(z=>z.zone_id===zb.zone_id);
    assert.equal(x.reported_presence.global_report_status,'conflicting_reports');assert.equal(x.reported_presence.display_state,null);
    assert.equal(y.reported_presence.global_report_status,'conflicting_reports');assert.equal(y.reported_presence.display_state,null);
    assert.deepEqual([x.native_zone_occupancy.display_state,y.native_zone_occupancy.display_state],['off','on']);
    assert.equal(x.native_zone_occupancy.report,za.presence_anchor_report.report);
    assert.equal(y.native_zone_occupancy.report,zb.presence_anchor_report.report);
    assert.equal(out.members.some(m=>m.id===za.presence_anchor_report.id||m.id===zb.presence_anchor_report.id),false);
    delete b.snapshot.presence_anchor_record;const zbMissing=project(b),missing=house({snapshot_id:za.snapshot_id,zones:[za,zbMissing]});
    assert.deepEqual(missing.zones.find(z=>z.zone_id===zbMissing.zone_id).native_zone_occupancy,
      {source:'native_anchor',status:'not_supplied',display_state:null,report:null});
    assert.equal(missing.members.length,5);
  });
  test('closed optional anchor descriptor malformed/colliding/foreign rejected before consumer output (5+unexpected keys)',()=>{
    const f=fixtureInput(fixture,'on','off'),z=project(f),scope=scopeOf(z),graphScope={...scope,module_id:'lighting'},g=graph(graphInput(graphScope)),a=z.presence_anchor_report;
    const cases=[
      {id:z.memberships[0].id,report:null},
      {...a,extra:'forbidden'},
      {...a,report:{...a.report,id:'other'}},
      {...a,report:{...a.report,snapshot_id:'other'}},
      {...a,report:{...a.report,state:99}}
    ];
    for(const field of cases){
      const p={...z,presence_anchor_report:field};
      assert.throws(()=>house({snapshot_id:z.snapshot_id,zones:[p]}),TypeError);
      assert.throws(()=>inventory({zone_projection:p,scope,membership_aliases:f.definition.memberships,entity_metadata:[]}),TypeError);
      assert.equal(styx(p,{scope:graphScope,ruleProjection:g,learningResult:null}),null);
    }
    const p={...z,unknown_field:'unexpected'};
    assert.throws(()=>house({snapshot_id:z.snapshot_id,zones:[p]}),TypeError);
    assert.throws(()=>inventory({zone_projection:p,scope,membership_aliases:f.definition.memberships,entity_metadata:[]}),TypeError);
  });
}
export function registerNativeAnchorHouseOverviewTests({host,compose,app,renderOverview,fixture}){
  const make=(ordinary,anchor)=>{const f=fixtureInput(fixture,ordinary,anchor),zone=host(f.definition,f.snapshot),d=inertDocument();
    const view=compose(d,zone,{}, {stockSnapshotText:format});
    const appView=app({snapshot_id:zone.snapshot_id,zoneViews:[view]});return {zone,appView,d}};
  const show=c=>{const outputDoc=inertDocument(),calls=[],before=c.appView.zoneViews[0].element.textContent,
    view=renderOverview(outputDoc,c.appView,{stockSnapshotText(r){calls.push(r);return format(r)}});
    assert.equal(view.parentNode,null);assert.equal(c.appView.zoneViews[0].element.textContent,before);
    assert.equal(cls(view,'ps-house-overview__member').length,5);
    if(c.zone.presence_anchor_report?.id)assert.ok(!calls.some(r=>r.id===c.zone.presence_anchor_report.id));
    return {view,calls}};
  test('actual current App/HouseOverview explicit anchor preferred; ordinary role status remains separately rendered (18)',()=>{
    let n=0;for(const ordinary of ['off','on'])for(const anchor of ['omitted','explicit-null','missing-report','explicit-null-report','off','on','unknown','unavailable',null]){
      const c=make(ordinary,anchor),{view}=show(c),main=one(cls(view,'ps-house-overview__presence'));
      if(anchor==='omitted'){
        assert.equal(main.getAttribute('data-presence-source'),null);assert.equal(cls(view,'ps-house-overview__presence-role').length,0);
        assert.ok(main.textContent.includes(ordinary==='on'?'(Ein)':'(Aus)'));
      }else{
        const e=expected(anchor);
        assert.equal(main.getAttribute('data-presence-source'),'native_anchor');assert.equal(main.getAttribute('data-occupancy-status'),e.status);
        if(e.display_state==='on'||e.display_state==='off')assert.ok(main.textContent.includes(e.display_state==='on'?'(Ein)':'(Aus)'));
        else assert.ok(!main.textContent.includes('(Ein)')&&!main.textContent.includes('(Aus)'));
        const separate=one(cls(view,'ps-house-overview__presence-role'));
        assert.ok(separate.textContent.includes(ordinary==='on'?'(Ein)':'(Aus)'));
      }n++;
    }assert.equal(n,18);
  });
  test('actual App House anchor contradictions rejected before any formatter or DOM; existing ordinary contradictions still rejected (8)',()=>{
    const c=make('on','off'),zone=c.appView.houseState.zones[0],fact=zone.native_zone_occupancy;
    const replace=edit=>({...c.appView,houseState:{...c.appView.houseState,zones:[edit]}});
    const noNative={...zone};delete noNative.native_zone_occupancy;
    const old=make('on','omitted'),oldZone=old.appView.houseState.zones[0];
    const candidates=[
      replace(noNative),
      replace({...zone,native_zone_occupancy:{...fact,display_state:'on'}}),
      replace({...zone,native_zone_occupancy:{...fact,status:'unknown'}}),
      replace({...zone,native_zone_occupancy:{...fact,report:{...fact.report}}}),
      replace({...zone,native_zone_occupancy:{...fact,report:null}}),
      replace({...zone,native_zone_occupancy:{...fact,source:'ordinary_member'}}),
      replace({...zone,reported_presence:{...zone.reported_presence,display_state:'off'}}),
      {...old.appView,houseState:{...old.appView.houseState,zones:[{...oldZone,native_zone_occupancy:fact}]}}
    ];
    for(const input of candidates){
      const doc=inertDocument();let calls=0;
      assert.throws(()=>renderOverview(doc,input,{stockSnapshotText(r){calls++;return format(r)}}),TypeError);
      assert.equal(doc.created.length,0);assert.equal(calls,0);
    }
  });
}
