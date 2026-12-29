import assert from 'node:assert/strict';
import {expectedProgressiveModuleTree,expectedProgressiveModuleSection} from './fixtures/module-progressive-historical-comparison.mjs';
import {test} from 'node:test';

export function registerAnchorConsumerTests({oldHost,host,resolve,oldCompose,compose,oldInventory,inventory,fixture,domTools}) {
  const {inertDocument,walk,withAttr,withClass,exactlyOne}=domTools;
  const shape=n=>[n.tagName,n.className,n.ownText,[...n.attributes],n.children.map(shape)];
  const companion={ruleInputs:fixture.ruleInputs,parameterInputs:fixture.parameterInputs};
  const motion=fixture.zone_definition.memberships.find(m=>m.member_id==='member-motion');
  const anchor_id='fictive-native-zone-anchor', entity_id='binary_sensor.fictive_native_zone_anchor';
  const base=structuredClone(fixture.native_snapshot);
  const scope=fixture.scope;
  const obs=(state)=>({snapshot_id:scope.snapshot_id,entity:{entity_id,state},source_id:'fictive-anchor-source',reported_at:'fictive-anchor-time'});
  base.records.push({snapshot_id:scope.snapshot_id,entity:{entity_id:motion.entity_id,state:'on'}});
  const definition=structuredClone(fixture.zone_definition);
  definition.presence_anchor_alias={member_id:anchor_id,entity_id};
  const run=(fn,projection,companions=companion)=>{
    const doc=inertDocument(), calls=[];
    const result=fn(doc,projection,companions,{stockSnapshotText(member){
      assert.equal(member,projection.members.find(m=>m.id===member.id));
      calls.push(member);
      return 'Fiktive gewöhnliche Meldung: '+member.state;
    }});
    return {result,doc,calls};
  };
  const detached=run(oldCompose,oldHost(fixture.zone_definition,base));
  const ordinary=detached.result.projection;
  const ordinaryDOM=shape(detached.result.element);
  const role=(view)=>exactlyOne(withAttr(view.element,'data-role','presence'));
  const native=(view)=>withClass(view.element,'ps-module-detail__native-zone-occupancy');
  function descriptors(view) {
    const mv=view.moduleViews.find(m=>m.ruleProjection?.rules.length);
    const rule=mv.ruleProjection.rules[0];
    const records=[{snapshot_id:scope.snapshot_id,kind:'automation',native_id:rule.rule_id,
      native_revision:rule.rule_revision,label:'Fiktive Automation',aliases:[],reported_state:'on',original_target:null,enabled:true},
      {snapshot_id:scope.snapshot_id,kind:'scene',native_id:'scene.example',native_revision:null,
      label:'Fiktive Szene',aliases:[],reported_state:null,original_target:null,last_activation_at:null}];
    return {zone_projection:view.projection,scope,records,
      associations:records.map(row=>({scope,kind:row.kind,native_id:row.native_id})),
      rule_links:[{scope:mv.scope,native_id:rule.rule_id,native_revision:rule.rule_revision,graphProjection:mv.ruleProjection}]};
  }
  const ordinaryInventory=oldInventory(descriptors(detached.result));
  test('omitted native anchor preserves exact old eight fields, DOM, ordinary formatter and inventory',()=>{
    const p=host(fixture.zone_definition,base);
    assert.deepEqual(p,ordinary);assert.equal(JSON.stringify(p),JSON.stringify(ordinary));
    assert.deepEqual(resolve(p),{declared:false});
    const v=run(compose,p);
    assert.equal(v.result.projection,p);assert.deepEqual(shape(v.result.element),expectedProgressiveModuleTree(ordinaryDOM,detached.result));
    assert.deepEqual(v.calls,detached.calls);
    assert.equal(native(v.result).length,0);
    assert.deepEqual(inventory(descriptors(v.result)),ordinaryInventory);
  });
  const cases=[
    ['on','reported','Anwesenheit gemeldet'],['off','reported','Keine Anwesenheit gemeldet'],
    ['unknown','unknown','Native Zonenanwesenheit unbekannt'],
    ['unavailable','unavailable','Native Zonenmeldung nicht verfügbar'],
    ['','unknown','Native Zonenanwesenheit unbekannt'],['not_binary','unknown','Native Zonenanwesenheit unbekannt'],
    [null,'unknown','Native Zonenanwesenheit unbekannt']
  ];
  test('actual Host/W02 native anchor seven reports, same shared role card only, no member or fallback',()=>{
    for(const [state,status,caption] of cases){
      const p=host(definition,{...base,presence_anchor_record:obs(state)});
      const a=resolve(p);
      assert.equal(a.declared,true);assert.equal(a.status,status);assert.equal(a.report,p.presence_anchor_report.report);
      assert.equal(p.presence.report_member_id,'member-motion');assert.equal(p.presence.status,'known');
      assert.ok(!p.members.some(m=>m.id===anchor_id));assert.ok(!p.memberships.some(m=>m.id===anchor_id));
      assert.ok(!p.references.some(m=>m.member_ids.includes(anchor_id)||m.report_member_id===anchor_id));
      const {presence_anchor_report,...rest}=p;assert.deepEqual(rest,ordinary);
      const old=structuredClone(p);
      const v=run(compose,p);assert.equal(v.result.projection,p);assert.deepEqual(p,old);
      assert.deepEqual(v.calls,detached.calls);assert.equal(v.calls.filter(m=>m.id==='member-motion').length,1);
      const row=exactlyOne(native(v.result)),card=role(v.result);
      assert.ok(card.children.includes(row));assert.equal(row.getAttribute('data-native-occupancy-status'),status);
      assert.equal(exactlyOne(row.children.filter(n=>n.className==='ps-module-detail__status')).textContent,caption);
      assert.ok(card.textContent.includes('Fiktive gewöhnliche Meldung: on'));
      assert.equal(exactlyOne(card.children.filter(n=>n.tagName==='h3')).textContent,'Anwesenheitsrolle (zonengemeinsam)');
      assert.deepEqual(shape(exactlyOne(withClass(v.result.element,'ps-module-detail__modules'))),expectedProgressiveModuleSection(shape(detached.result.element),'ps-module-detail__modules',detached.result));
      assert.deepEqual(shape(exactlyOne(withClass(v.result.element,'ps-module-detail__memberships'))),expectedProgressiveModuleSection(shape(detached.result.element),'ps-module-detail__memberships',detached.result));
      const inv=inventory(descriptors(v.result));
      assert.deepEqual(inv,ordinaryInventory);
      assert.equal(inv.automations[0].rule_links[0].graphProjection,v.result.moduleViews.find(m=>m.ruleProjection?.rules.length).ruleProjection);
    }
  });
  test('explicit null alias, absent record and explicit null record stay native not supplied, ordinary on remains separate',()=>{
    for(const [d,s] of [[{...definition,presence_anchor_alias:null},base],
      [definition,base],[definition,{...base,presence_anchor_record:null}]]){
      const p=host(d,s),a=resolve(p);assert.equal(a.status,'not_supplied');assert.equal(a.report,null);
      const v=run(compose,p);const row=exactlyOne(native(v.result));
      assert.equal(row.getAttribute('data-native-occupancy-status'),'not_supplied');
      assert.ok(row.textContent.includes('Keine native Zonenmeldung vorgelegt'));
      assert.ok(role(v.result).textContent.includes('Fiktive gewöhnliche Meldung: on'));
      assert.deepEqual(v.calls,detached.calls);assert.deepEqual(inventory(descriptors(v.result)),ordinaryInventory);
    }
  });
  test('malformed supplied anchor descriptors reject before projected composition DOM or formatter; inventory stays closed',()=>{
    const p=host(definition,{...base,presence_anchor_record:obs('off')});
    const a=p.presence_anchor_report;
    const malformed=[undefined,{}, {...a,extra:1},{id:'member-motion',report:null},{...a,report:{...a.report,id:'other'}},
      {...a,report:{...a.report,snapshot_id:'other'}},{...a,report:{...a.report,state:42}},{...a,report:{...a.report,extra:true}}];
    for(const candidate of malformed){
      const changed={...p,presence_anchor_report:candidate},doc=inertDocument();
      assert.throws(()=>compose(doc,changed,companion,{stockSnapshotText(){throw Error('unexpected formatter call')}}),TypeError);
      assert.equal(doc.created.length,0);
      assert.throws(()=>inventory({...descriptors(detached.result),zone_projection:changed}),TypeError);
    }
    const changed={...p,presence_anchor_report:{...a,report:{...a.report,numeric:0}}};
    const doc=inertDocument();
    assert.throws(()=>compose(doc,changed,companion,{stockSnapshotText(){throw Error('unexpected formatter call')}}),TypeError);
    assert.equal(doc.created.length,0);
  });
  test('ordinary strict root keys and ordinary role relationships are not relaxed',()=>{
    const good=host(definition,{...base,presence_anchor_record:obs('off')});
    for(const p of [{...good,unknown_field:null},{...good,presence:{...good.presence,report_member_id:anchor_id}}]){
      const doc=inertDocument();
      assert.throws(()=>compose(doc,p,companion,{stockSnapshotText(){throw Error('unexpected formatter call')}}),TypeError);
      assert.equal(doc.created.length,0);
    }
    assert.throws(()=>inventory({...descriptors(detached.result),zone_projection:{...good,unknown_field:null}}),TypeError);
  });
}
