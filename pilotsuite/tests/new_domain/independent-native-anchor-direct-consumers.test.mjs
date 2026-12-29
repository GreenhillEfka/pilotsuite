import test from 'node:test';
import assert from 'node:assert/strict';

export function registerIndependentAnchorDirectConsumers({
 oldHost,host,oldHouse,house,oldInventory,inventory,oldStyx,styx,renderDevice,graph,attachLearning,fixture,computed
}){
  const A='registry:fict-anchor-report',N='binary_sensor.synthetic_native_anchor';
  const P='binary_sensor.presence_group',L='light.reading',X='sensor.reading_lux';
  const anchorSource='synthetic-anchor-source-only',anchorTime='2035-03-04T05:06:07Z';
  const mk=(type,ordinary='off',zone_id=null,rev=null)=>{
    const f=structuredClone(fixture);
    if(zone_id!==null)f.definition.zone_id=zone_id;
    if(rev!==null)f.definition.revision=rev;
    f.snapshot.records.find(r=>r.entity.entity_id===P).entity.state=ordinary;
    if(type==='omitted')return f;
    if(type==='explicit-null'){f.definition.presence_anchor_alias=null;return f;}
    f.definition.presence_anchor_alias={member_id:A,entity_id:N};
    if(type==='missing')return f;
    f.snapshot.presence_anchor_record={snapshot_id:f.snapshot.snapshot_id,entity:{entity_id:N,state:type},
      source_id:anchorSource,reported_at:anchorTime};
    return f;
  };
  const make=(f,old=false)=>(old?oldHost:host)(f.definition,f.snapshot);
  const scope=z=>({zone_id:z.zone_id,revision:z.revision,snapshot_id:z.snapshot_id});
  const modScope=z=>({...scope(z),module_id:'lighting'});
  const graphFor=(s,member=P)=>graph({scope:s,rules:[{scope:s,rule_id:'qa-explicit-rule',
    rule_revision:7,label:'Synthetic declared rule',nodes:[{node_id:'ordinary-trigger',kind:'trigger',label:'Trigger',member_id:member},
      {node_id:'ordinary-action',kind:'action',label:'Action',member_id:L}],
    edges:[{edge_id:'explicit-edge',from_node_id:'ordinary-trigger',to_node_id:'ordinary-action',label:null}]}],
    evidence:[{scope:s,rule_id:'qa-explicit-rule',rule_revision:7,target_kind:'edge',target_id:'explicit-edge',
      state:'historical_observed',evidence_id:'qa-historical-evidence',run_id:'qa-run',observed_at:'qa-time',reason:null}],
    coverage:null,proposals:[]});
  const metadata=(z)=>[L,X].map(member_id=>({snapshot_id:z.snapshot_id,member_id,entity_id:member_id,
    device_id:'fict-shared-device',device_label:'Fict same device',domain:member_id===L?'light':'sensor',
    device_class:member_id===X?'illuminance':null,label:'Same display name',aliases:['fict alias '+member_id],original_target:null}));
  const device=(f,z,fn)=>
    fn({zone_projection:z,scope:scope(z),membership_aliases:f.definition.memberships,entity_metadata:metadata(z)});
  const houseFor=(zs,fn=house)=>fn({snapshot_id:zs[0].snapshot_id,zones:zs});
  const view=(z,learn=true,g=graphFor(modScope(z)))=>({scope:modScope(z),ruleProjection:g,
    learningResult:learn?attachLearning(z,modScope(z),computed.proposalId,computed.full):null});
  class E{
    constructor(doc,t){this.tagName=t;this.doc=doc;this.children=[];this.parentNode=null;this.className='';this.attrs=new Map();this.ownText=''}
    set textContent(v){assert.equal(typeof v,'string');this.ownText=v;this.children=[]}
    get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('')}
    setAttribute(k,v){assert.equal(typeof v,'string');this.attrs.set(k,v)}
    getAttribute(k){return this.attrs.get(k)??null}
    append(...ns){for(const n of ns){assert.ok(n instanceof E&&n.parentNode===null&&n.doc===this.doc);n.parentNode=this;this.children.push(n)}}
  }
  const doc=()=>({created:[],createElement(t){const e=new E(this,t);this.created.push(e);return e}});
  const tree=e=>[e.tagName,e.className,[...e.attrs],e.ownText,e.children.map(tree)];
  const walk=e=>[e,...e.children.flatMap(walk)];
  function rendered(inv,z){
    const d=doc(),calls=[];
    const result=renderDevice(d,inv,scope(z),{stockSnapshotText(report){calls.push(report);return report.id+' / '+String(report.state)+' / '+String(report.numeric)}});
    for(const r of calls)assert.strictEqual(z.members.find(m=>m.id===r.id),r);
    const cards=walk(result).filter(e=>e.getAttribute('data-member-id')!==null);
    assert.equal(cards.length,5);assert.equal(new Set(cards.map(e=>e.getAttribute('data-member-id'))).size,5);
    assert.ok(!cards.some(e=>e.getAttribute('data-member-id')===A));
    assert.ok(!calls.some(r=>r.id===A));
    return {result,calls};
  }
  function bareHouse(out){return {...out,zones:out.zones.map(({native_zone_occupancy,...z})=>z)}}
  function bareStyx(out){const {zone_occupancy,...ordinary}=out;return ordinary}
  const outStatus=type=>type==='on'||type==='off'?['reported',type]:type==='unavailable'?['unavailable',null]:
    type==='explicit-null'||type==='missing'?['not_supplied',null]:['unknown',null];

  test('actual old Host/consumers and current no-anchor outputs byte-identical with real graph, W08 and shared device metadata',()=>{
    for(const ordinary of ['off','on','unknown']){
      const f=mk('omitted',ordinary),before=structuredClone(f),a=make(f,true),b=make(f);
      assert.equal(JSON.stringify(a),JSON.stringify(b));
      const h1=houseFor([a],oldHouse),h2=houseFor([b]);
      assert.equal(JSON.stringify(h1),JSON.stringify(h2));
      const i1=device(f,a,oldInventory),i2=device(f,b,inventory);
      assert.equal(JSON.stringify(i1),JSON.stringify(i2));
      assert.deepEqual(i2.device_groups.find(x=>x.device_id==='fict-shared-device').member_ids,[L,X].sort());
      assert.deepEqual(tree(rendered(i1,a).result),tree(rendered(i2,b).result));
      const v1=view(a),v2=view(b),s1=oldStyx(a,v1),s2=styx(b,v2);
      assert.strictEqual(v1.learningResult,computed.full);assert.strictEqual(v2.learningResult,computed.full);
      assert.ok(s1&&s1.learning&&s1.rule_flow);
      assert.equal(JSON.stringify(s1),JSON.stringify(s2));
      assert.deepEqual(f,before);
    }
  });

  test('actual optional anchor fact stays local/report identity exact, ordinary member/graph/W08 and Device visual unchanged',()=>{
    const base=mk('omitted'),z0=make(base,true),h0=houseFor([z0],oldHouse),i0=device(base,z0,oldInventory),
      v0=view(z0),s0=oldStyx(z0,v0),d0=rendered(i0,z0);
    for(const type of ['on','off','unknown','unavailable','missing','explicit-null',null,'not-a-state']){
      const f=mk(type),copy=structuredClone(f),z=make(f),h=houseFor([z]),i=device(f,z,inventory),v=view(z),s=styx(z,v),d=rendered(i,z);
      const [status,display_state]=outStatus(type),local=h.zones[0].native_zone_occupancy;
      assert.deepEqual(bareHouse(h),h0);
      assert.deepEqual(local,{source:'native_anchor',status,display_state,report:status==='reported'?z.presence_anchor_report.report:null});
      if(status==='reported')assert.strictEqual(local.report,z.presence_anchor_report.report);
      assert.deepEqual(i,i0);for(const row of i.rows)assert.strictEqual(row.report,z.members.find(m=>m.id===row.member_id));
      assert.deepEqual(tree(d.result),tree(d0.result));assert.equal(d.calls.length,d0.calls.length);
      assert.strictEqual(v.learningResult,computed.full);assert.deepEqual(v.ruleProjection,v0.ruleProjection);
      assert.deepEqual(bareStyx(s),s0);assert.deepEqual(s.zone_occupancy,{source:'native_anchor',status,display_state});
      assert.deepEqual(Object.keys(s.zone_occupancy),['source','status','display_state']);
      for(const token of [A,N,anchorSource,anchorTime])assert.ok(!JSON.stringify(s).includes(token));
      assert.deepEqual(f,copy);assert.ok(Object.isFrozen(local));
    }
  });

  test('same-snapshot shared ordinary conflict and same opaque anchor ID remain zone-local, absent local report never borrowed',()=>{
    const a=mk('off','on'),b=mk('on','off','second-fict-zone','second-revision'),c=mk('missing','off','third-fict-zone',2);
    const za=make(a),zb=make(b),zc=make(c),h=houseFor([zc,zb,za]);
    const old=[mk('omitted','on'),mk('omitted','off','second-fict-zone','second-revision'),mk('omitted','off','third-fict-zone',2)].map(f=>make(f,true));
    assert.deepEqual(bareHouse(h),houseFor(old,oldHouse));assert.equal(h.members.length,5);
    assert.equal(h.members.find(m=>m.id===P).report.status,'conflicting_reports');
    assert.equal(h.members.find(m=>m.id===P).report.value,null);
    assert.ok(!h.members.some(m=>m.id===A));
    for(const [z,state] of [[za,'off'],[zb,'on']]){
      const row=h.zones.find(q=>q.zone_id===z.zone_id);
      assert.equal(row.reported_presence.display_state,null);
      assert.equal(row.native_zone_occupancy.display_state,state);
      assert.strictEqual(row.native_zone_occupancy.report,z.presence_anchor_report.report);
    }
    const missing=h.zones.find(q=>q.zone_id===zc.zone_id);
    assert.deepEqual(missing.native_zone_occupancy,{source:'native_anchor',status:'not_supplied',display_state:null,report:null});
    assert.deepEqual(h,houseFor([za,zb,zc]));
  });

  test('foreign scope/malformed new descriptor never widens ordinary roster, learning or Styx graph/member facts',()=>{
    const f=mk('on'),z=make(f),v=view(z),s=scope(z);
    const unchanged=styx(z,v);assert.ok(unchanged.learning);
    for(const scope of [{...s,revision:'7'},{...s,snapshot_id:'other'},{...s,zone_id:'other'}]){
      assert.throws(()=>inventory({zone_projection:z,scope,membership_aliases:f.definition.memberships,entity_metadata:metadata(z)}),TypeError);
      assert.equal(styx(z,{...v,scope:{...scope,module_id:'lighting'}}),null);
    }
    assert.throws(()=>house({snapshot_id:'other',zones:[z]}),TypeError);
    assert.throws(()=>house({snapshot_id:z.snapshot_id,zones:[z,z]}),TypeError);
    const badMetadata={...metadata(z)[0],member_id:A,entity_id:N};
    assert.throws(()=>inventory({zone_projection:z,scope:s,membership_aliases:f.definition.memberships,entity_metadata:[badMetadata]}),TypeError);
    for(const field of [{...z.presence_anchor_report,id:P},{...z.presence_anchor_report,report:{...z.presence_anchor_report.report,snapshot_id:'other'}},undefined]){
      const bad={...z,presence_anchor_report:field};
      assert.throws(()=>houseFor([bad]),TypeError);
      assert.throws(()=>inventory({zone_projection:bad,scope:s,membership_aliases:f.definition.memberships,entity_metadata:[]}),TypeError);
      assert.equal(styx(bad,v),null);
    }
    const foreignRoot={...z,unrelated_root:'unexpected'};
    assert.throws(()=>houseFor([foreignRoot]),TypeError);
    assert.throws(()=>inventory({zone_projection:foreignRoot,scope:s,membership_aliases:f.definition.memberships,entity_metadata:[]}),TypeError);
    const anchorGraph=graphFor(modScope(z),A),changedW08={...computed.full,context:{...computed.full.context,observed_member_id:A}};
    const out=styx(z,{...v,ruleProjection:anchorGraph,learningResult:changedW08});
    assert.ok(out);assert.equal(out.learning,null);assert.equal(out.rule_flow.rules[0].nodes.find(n=>n.node_id==='ordinary-trigger').member_id,null);
    for(const token of [A,N,anchorSource,anchorTime])assert.ok(!JSON.stringify(out).includes(token));
  });
}
