import test from 'node:test';
import assert from 'node:assert/strict';

export function registerStockScopeAliasTests(prepareStockScopeAliases,prepareStockZoneHostInput,projectNativeZoneSnapshot){
  const A='binary_sensor.synthetic_anchor',P='binary_sensor.synthetic_presence',M='binary_sensor.synthetic_motion',
    L='light.synthetic_lamp',X='sensor.synthetic_lux',H='input_number.synthetic_helper',
    N='sensor.synthetic_not_in_stock',F='sensor.synthetic_foreign';
  const tag='native-label-synthetic',other='native-label-other',zoneId='declared-domain-zone';
  const native=n=>n.toString(16).padStart(32,'0');
  const raw={ [A]:native(1),[P]:native(2),[M]:native(3),[L]:native(4),[X]:native(5),[H]:native(6),[N]:native(7),[F]:native(8) };
  const registryRow=(entity_id,ids=[tag])=>({entity_id,id:raw[entity_id],labels:ids,disabled_by:null,hidden_by:null});
  const stock=(id,extra={})=>({id,name:'Fiktives Mitglied '+id,...extra});
  function fixture(){
    const members=[stock(P,{state:'off'}),stock(M,{state:'on'}),stock(L,{state:'on',brightnessPct:0}),
      stock(X,{state:'0.00',numeric:0,unit:'lx'}),stock(H,{})];
    const z={id:A,tag,name:'Fiktive Zone',presence:'on',members};
    const scope={anchor:A,tag,zone_id:zoneId,revision:0,snapshot_id:'explicit-fict-snapshot'};
    return {stock_projection:{status:'current',zones:[z],selected:{anchor:A,tag,member:members[2]}},
      stock_snapshot_id:scope.snapshot_id,scope,registry:{snapshot_id:scope.snapshot_id,
        labels:[{label_id:tag,name:'Fiktiver Zonenname'},{label_id:other,name:'Andere Zone'}],
        entities:[registryRow(A),registryRow(P),registryRow(M,[tag,other]),registryRow(L),
          registryRow(X),registryRow(H),registryRow(N),registryRow(F,[other])]},
      zone_mappings:[{zone_id:zoneId,label_id:tag},{zone_id:'other-domain-zone',label_id:other}],
      alias_policy:{fallback:'registry:<id>',persisted:[{registry_id:raw[P],member_id:'preserved-presence'}]}};
  }
  const member=(p,entity)=>p.stock_projection.zones[0].members.find(m=>m.id===entity);
  const registry=(p,entity)=>p.registry.entities.find(m=>m.entity_id===entity);
  const expected=entity=>entity===P?'preserved-presence':'registry:'+raw[entity];
  function hold(p,reason){
    const q=prepareStockScopeAliases(p);
    assert.deepEqual(Object.keys(q),['schema','status','reason','scope','member_aliases','stock_projection',
      'stock_zone','zone_label','anchor_registry_row','registry_member_links']);
    assert.equal(q.status,'hold');
    if(reason)assert.equal(q.reason,reason);
    assert.equal(q.scope,null);assert.deepEqual(q.member_aliases,[]);assert.equal(q.stock_projection,null);
    assert.equal(q.stock_zone,null);assert.equal(q.zone_label,null);assert.equal(q.anchor_registry_row,null);
    assert.deepEqual(q.registry_member_links,[]);assert.ok(Object.isFrozen(q));
    return q;
  }
  function prepared(p){
    const q=prepareStockScopeAliases(p);assert.equal(q.status,'prepared');assert.equal(q.reason,null);
    return q;
  }
  test('actual StockHost/Host consumes exact stable alias and independently declared role references once',()=>{
    const p=fixture(),before=structuredClone(p),q=prepared(p);
    assert.deepEqual(q.scope,p.scope);assert.notStrictEqual(q.scope,p.scope);
    assert.deepEqual(q.member_aliases,[P,M,L,X,H].map(entity_id=>({member_id:expected(entity_id),entity_id,basis:['direct']})));
    assert.strictEqual(q.stock_projection,p.stock_projection);
    assert.strictEqual(q.stock_zone,p.stock_projection.zones[0]);
    assert.strictEqual(q.zone_label,p.registry.labels[0]);
    assert.strictEqual(q.anchor_registry_row,registry(p,A));
    for(const l of q.registry_member_links){
      assert.strictEqual(l.registry_row,registry(p,l.entity_id));assert.strictEqual(l.stock_member,member(p,l.entity_id));
    }
    assert.ok(Object.isFrozen(q)&&Object.isFrozen(q.scope)&&Object.isFrozen(q.member_aliases)&&
      q.member_aliases.every(a=>Object.isFrozen(a)&&Object.isFrozen(a.basis)));
    assert.ok(!Object.hasOwn(q,'assignments')&&!Object.hasOwn(q,'module_ids'));
    // Illustrative intentional declarations supplied by this test caller.
    // They are not inferred from entity names, state, registry tags or zone badge.
    const hostInput={stock_projection:q.stock_projection,scope:q.scope,member_aliases:q.member_aliases,
      module_ids:['declared-reading-module'],assignments:[
        {module_id:null,role:'presence',reference_id:'declared-presence-ref',member_ids:[expected(M)],report_member_id:expected(P)},
        {module_id:'declared-reading-module',role:'light',reference_id:'declared-light-ref',member_ids:[expected(L)],report_member_id:expected(L)},
        {module_id:'declared-reading-module',role:'lux',reference_id:'declared-lux-ref',member_ids:[expected(X)],report_member_id:expected(X)}
      ]};
    const nativeInput=prepareStockZoneHostInput(hostInput);assert.equal(nativeInput.status,'prepared');
    assert.deepEqual(nativeInput.definition.memberships,q.member_aliases);
    const w=projectNativeZoneSnapshot(nativeInput.definition,nativeInput.snapshot);
    assert.equal(w.zone_id,zoneId);assert.equal(w.revision,0);assert.equal(w.snapshot_id,p.scope.snapshot_id);
    assert.equal(w.presence.status,'known');assert.equal(w.presence.report_member_id,expected(P));
    assert.equal(w.members.find(x=>x.id===expected(P)).state,'off');
    assert.equal(w.members.find(x=>x.id===expected(X)).numeric,0);
    assert.equal(w.members.find(x=>x.id===expected(L)).brightnessPct,0);
    assert.ok(!w.members.some(x=>x.id===expected(H)));
    assert.deepEqual(p,before);
  });

  test('declared stable zone is separate from native label ID and display text',()=>{
    const p=fixture();p.registry.labels[0].name='Umbenannter Zonenname';p.stock_projection.zones[0].name='Anderer Titel';
    assert.equal(prepared(p).scope.zone_id,zoneId);
    p.scope.zone_id=tag;p.zone_mappings[0].zone_id=tag;
    assert.equal(prepared(p).scope.zone_id,tag); // equal only when explicitly declared
    p.scope.zone_id='not-declared';hold(p,'ZONE_LABEL_DECLARATION_MISSING_OR_MISMATCH');
  });

  test('missing or conflicting one-to-one label declaration and duplicate native label hold',()=>{
    for(const mutate of [
      p=>p.zone_mappings=[],
      p=>p.zone_mappings[0].label_id=other,
      p=>p.zone_mappings.push({...p.zone_mappings[0]}),
      p=>p.zone_mappings.push({zone_id:zoneId,label_id:'foreign-label'}),
      p=>p.zone_mappings.push({zone_id:'foreign-zone',label_id:tag}),
      p=>p.registry.labels.shift(),
      p=>p.registry.labels.push({...p.registry.labels[0]}),
      p=>p.registry.labels[0].label_id='Fiktiver Zonenname'
    ]){const p=fixture();mutate(p);hold(p);}
  });
  test('caller-supplied same snapshot token and explicit revision required',()=>{
    const p=fixture();p.scope.revision='0';assert.equal(prepared(p).scope.revision,'0');
    p.scope.revision=0;assert.equal(prepared(p).scope.revision,0);
    for(const mutate of [
      p=>delete p.scope.snapshot_id,
      p=>delete p.stock_snapshot_id,
      p=>delete p.registry.snapshot_id,
      p=>p.stock_snapshot_id='other-snapshot',
      p=>p.registry.snapshot_id='other-snapshot',
      p=>p.scope.snapshot_id='other-snapshot',
      p=>p.scope.snapshot_id='',
      p=>delete p.scope.revision,
      p=>p.scope.revision=-1,
      p=>p.scope.revision=1.5,
      p=>p.scope.revision=null,
      p=>p.scope.zone_id=''
    ]){const p=fixture();mutate(p);hold(p);}
  });
  test('exact current selected anchor/tag and original selected member required',()=>{
    for(const mutate of [
      p=>p.stock_projection.status='stale',
      p=>p.stock_projection.selected=null,
      p=>p.stock_projection.selected.anchor=F,
      p=>p.stock_projection.selected.tag=other,
      p=>p.stock_projection.zones[0].tag=other,
      p=>p.stock_projection.zones.push({...p.stock_projection.zones[0]}),
      p=>p.stock_projection.zones[0].members.push({...member(p,L)}),
      p=>p.stock_projection.selected.member={...member(p,L)}
    ]){const p=fixture();mutate(p);hold(p);}
  });
  test('stable native identity unique for anchor and full selected roster; no entity ID fallback',()=>{
    for(const mutate of [
      p=>delete registry(p,A).id,
      p=>delete registry(p,L).id,
      p=>registry(p,L).id=L,
      p=>registry(p,L).id='A'.repeat(32),
      p=>registry(p,L).id='f'.repeat(31),
      p=>registry(p,L).id=raw[A],
      p=>registry(p,F).id=raw[X],
      p=>p.registry.entities.push({...registry(p,X)}),
      p=>p.registry.entities.splice(p.registry.entities.indexOf(registry(p,L)),1),
      p=>p.registry.entities.splice(p.registry.entities.indexOf(registry(p,A)),1)
    ]){const p=fixture();mutate(p);hold(p);}
    const p=fixture();delete registry(p,F).id;assert.equal(prepared(p).member_aliases.length,5);
  });
  test('only explicit enabled/visible rows with direct exact label; multiple direct labels preserved',()=>{
    for(const mutate of [
      p=>registry(p,A).disabled_by='user',
      p=>registry(p,L).disabled_by='integration',
      p=>registry(p,M).hidden_by='user',
      p=>delete registry(p,L).disabled_by,
      p=>delete registry(p,L).hidden_by,
      p=>registry(p,A).labels=[other],
      p=>registry(p,L).labels=[other],
      p=>registry(p,L).labels=[tag.toUpperCase()],
      p=>{registry(p,L).labels=[];registry(p,L).area_id=tag;registry(p,L).device_id=tag;},
      p=>registry(p,M).labels=[tag,tag],
      p=>registry(p,M).labels=[tag,null]
    ]){const p=fixture();mutate(p);hold(p);}
    const p=fixture(),q=prepared(p),m=q.registry_member_links.find(l=>l.entity_id===M);
    assert.deepEqual(m.registry_row.labels,[tag,other]);assert.deepEqual(q.member_aliases.find(a=>a.entity_id===M).basis,['direct']);
  });
  test('explicit fallback convention required; all supplied persisted IDs retained without fallback',()=>{
    const p=fixture();p.alias_policy.fallback=null;hold(p,'MEMBER_ALIAS_NOT_DECLARED');
    p.alias_policy.persisted=[P,M,L,X,H].map((e,i)=>({registry_id:raw[e],member_id:'explicit-legacy-'+i}));
    const q=prepared(p);assert.deepEqual(q.member_aliases.map(a=>a.member_id),p.alias_policy.persisted.map(x=>x.member_id));
    for(const fallback of ['entity_id','registry','',true]){
      const f=fixture();f.alias_policy.fallback=fallback;hold(f,'UNDECLARED_ALIAS_CONVENTION');
    }
    const f=fixture();delete f.alias_policy;hold(f);
  });
  test('persisted duplicate identity and fallback collision with another current native row hold',()=>{
    for(const mutate of [
      p=>p.alias_policy.persisted.push({registry_id:raw[P],member_id:'other-alias'}),
      p=>p.alias_policy.persisted.push({registry_id:raw[M],member_id:'preserved-presence'}),
      p=>p.alias_policy.persisted[0].registry_id='f'.repeat(31),
      p=>p.alias_policy.persisted[0].member_id='',
      p=>p.alias_policy.persisted[0].member_id='registry:'+raw[M],
      p=>p.alias_policy.persisted[0].member_id='registry:'+raw[N]
    ]){const p=fixture();mutate(p);hold(p);}
    const p=fixture();
    p.alias_policy.persisted.push({registry_id:raw[M],member_id:'explicit-motion-member'});
    p.alias_policy.persisted[0].member_id='registry:'+raw[M]; // canonical namespace may not mean a different row
    hold(p,'PERSISTED_MEMBER_ID_COLLISION');
    p.alias_policy.persisted[0].member_id='preserved-presence';
    const q=prepared(p);assert.equal(q.member_aliases.find(a=>a.entity_id===P).member_id,'preserved-presence');
    assert.equal(q.member_aliases.find(a=>a.entity_id===M).member_id,'explicit-motion-member');
  });
  test('no expansion from native labels: omitted or foreign stock rows are not added; empty roster valid',()=>{
    const p=fixture(),q=prepared(p);
    assert.ok(!q.member_aliases.some(x=>x.entity_id===N||x.entity_id===F||x.entity_id===A));
    p.stock_projection.zones[0].members=[];delete p.stock_projection.selected.member;
    const empty=prepared(p);assert.deepEqual(empty.member_aliases,[]);assert.deepEqual(empty.registry_member_links,[]);
    const h=prepareStockZoneHostInput({stock_projection:empty.stock_projection,scope:empty.scope,member_aliases:empty.member_aliases,
      module_ids:[],assignments:[]});assert.equal(h.status,'prepared');
    const w=projectNativeZoneSnapshot(h.definition,h.snapshot);assert.deepEqual(w.members,[]);
  });
  test('coherent renamed native entity with same stable registry ID retains member alias; stale entity mismatch holds',()=>{
    const p=fixture(),old=prepared(p);const renamed='light.synthetic_renamed';
    registry(p,L).entity_id=renamed;
    hold(p,'NATIVE_ROW_MISSING');
    member(p,L).id=renamed;
    const fresh=prepared(p);assert.equal(fresh.member_aliases.find(x=>x.entity_id===renamed).member_id,old.member_aliases.find(x=>x.entity_id===L).member_id);
    assert.strictEqual(fresh.registry_member_links.find(x=>x.entity_id===renamed).stock_member,p.stock_projection.selected.member);
  });
  test('retained ordering and original object references, no reading or normalizing ordinary report values',()=>{
    const p=fixture();
    const before=structuredClone(p);
    const q=prepared(p);assert.deepEqual(p,before);
    p.stock_projection.zones[0].members.reverse();p.registry.entities.reverse();
    const r=prepared(p);
    assert.deepEqual(r.member_aliases.map(x=>x.entity_id),p.stock_projection.zones[0].members.map(m=>m.id));
    assert.deepEqual([...r.member_aliases].reverse(),q.member_aliases);
    // Source identity assembly does not consume, normalize or generate State.
    // The existing StockHost remains the separate value admission authority.
    member(p,X).numeric='ordinary-malformed-value';
    const a=prepared(p);
    const h=prepareStockZoneHostInput({stock_projection:a.stock_projection,scope:a.scope,member_aliases:a.member_aliases,module_ids:[],assignments:[]});
    assert.equal(h.status,'hold');
    assert.equal(h.reason,'INVALID_STOCK_REPORT');
    assert.equal(member(p,X).numeric,'ordinary-malformed-value');
  });
}
