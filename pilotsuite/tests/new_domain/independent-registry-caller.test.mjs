import test from 'node:test';
import assert from 'node:assert/strict';
export function registerIndependentRegistryCallerChecks(projectHost,projectInventory,fixture){
  const copy=()=>structuredClone(fixture);
  const c='member-config-helper',t='member-timer-helper',l='member-light-group',m='member-motion';
  const moduleL='example-light-module',scope=fixture.scope;
  const ids=[c,t,l,m];
  function run(f,declared,records,metadata=f.caller_declarations.entity_metadata){
    const roles=declared?f.separately_declared_fictive_roles:f.registry_only;
    const d=f.caller_declarations;
    const z=projectHost({zone_id:d.scope.zone_id,revision:d.scope.revision,
      memberships:d.membership_aliases,module_ids:roles.module_ids,assignments:roles.assignments},
      {snapshot_id:d.scope.snapshot_id,records});
    const inv=projectInventory({zone_projection:z,scope:d.scope,
      membership_aliases:d.membership_aliases,entity_metadata:metadata});
    return {z,inv};
  }
  const row=(v,id)=>v.inv.rows.find(r=>r.member_id===id);
  const role=(v,module,role)=>v.inv.role_groups.find(g=>g.module_id===module&&g.role===role);
  const recordFor=(f,id)=>f.separately_supplied_fictive_observations.find(r=>
    r.entity.entity_id===f.caller_declarations.membership_aliases.find(a=>a.member_id===id).entity_id);
  test('actual Host/W02/inventory 32 declared/undeclared × independent report subsets preserve exact canonical rows, report identity and role distinction',()=>{
    let n=0;
    for(const declared of [false,true])for(let mask=0;mask<16;mask++){
      const f=copy(),before=structuredClone(f);
      const chosen=ids.filter((_,i)=>mask&(1<<i));
      const records=chosen.map(id=>recordFor(f,id));
      const v=run(f,declared,records);
      assert.equal(v.inv.rows.length,4);assert.equal(v.z.members.length,chosen.length);
      assert.deepEqual(v.inv.scope,scope);
      assert.deepEqual(v.inv.device_groups,[{device_id:'example-native-motion-device',label:null,member_ids:[m]}]);
      for(const id of ids){
        const r=row(v,id),alias=f.caller_declarations.membership_aliases.find(a=>a.member_id===id);
        assert.equal(r.entity_id,alias.entity_id);
        assert.deepEqual(r.membership.basis,['direct']);
        assert.strictEqual(r.membership,v.z.memberships.find(x=>x.id===id));
        assert.equal(r.native.original_target,null);
        assert.equal(r.native.label,null);
        assert.equal(r.native.device_class,null);
        if(chosen.includes(id)){
          assert.strictEqual(r.report,v.z.members.find(x=>x.id===id));
          assert.equal(r.report.state,recordFor(f,id).entity.state);
          assert.equal(r.report_status,'supplied');
        }else{
          assert.equal(r.report,null);assert.equal(r.report_status,'not_supplied');
        }
      }
      const p=role(v,null,'presence');
      assert.strictEqual(p.binding,v.z.presence);
      assert.equal(p.binding.status,!declared?'absent':chosen.includes(m)?'known':'unavailable');
      if(declared){
        const light=role(v,moduleL,'light');
        assert.equal(light.binding.status,chosen.includes(l)?'known':'unavailable');
        assert.strictEqual(light.binding,v.z.modules.find(x=>x.module_id===moduleL).roles.light);
        assert.equal(role(v,moduleL,'lux').binding.status,'absent');
        assert.deepEqual(v.inv.unassigned_role_member_ids,[c,t]);
      }else{
        assert.equal(v.z.modules.length,0);assert.equal(v.inv.role_groups.length,1);
        assert.deepEqual(v.inv.unassigned_role_member_ids,[c,l,m,t]);
      }
      if(chosen.includes(c)){
        assert.equal(row(v,c).report.numeric,120);assert.equal(row(v,c).report.unit,'s');
      }
      if(chosen.includes(t)){assert.equal(row(v,t).report.numeric,null);assert.equal(row(v,t).report.state,'idle');}
      if(chosen.includes(l))assert.equal(row(v,l).report.brightnessPct,0);
      assert.deepEqual(f,before);n++;
    }
    assert.equal(n,32);console.log('actual report-subset combinations',n);
  });
  test('explicit member State off / on stays reported; present unknown and unavailable are not missing report, and brightness does not infer a role',()=>{
    const states=['on','off','unknown','unavailable','',null];
    let n=0;
    for(const ms of states)for(const ls of states){
      const f=copy(),mr=recordFor(f,m),lr=recordFor(f,l);
      mr.entity.state=ms;lr.entity.state=ls;
      const v=run(f,true,f.separately_supplied_fictive_observations);
      for(const [id,s,binding] of [[m,ms,v.z.presence],[l,ls,role(v,moduleL,'light').binding]]){
        const r=row(v,id);
        assert.strictEqual(r.report,v.z.members.find(x=>x.id===id));
        assert.equal(r.report.state,s);
        assert.equal(r.report_status,s==='unavailable'?'unavailable':s===null||s===''||s==='unknown'?'unknown':'supplied');
        assert.equal(binding.status,['on','off'].includes(s)?'known':'unavailable');
        assert.equal(binding.reason,['on','off'].includes(s)?'REPORTED':'REPORT_UNAVAILABLE');
      }
      assert.equal(row(v,l).report.brightnessPct,['on','off'].includes(ls)?0:null);
      assert.equal(role(v,moduleL,'lux').binding.status,'absent');
      n++;
    }
    assert.equal(n,36);console.log('actual light/presence State variants',n);
  });
  test('missing normalized numeric and brightness remain unknown despite native State text/attributes; genuine explicit zero preserved',()=>{
    const variants=[
      {state:'120',numeric:undefined,expected:null},
      {state:'120',numeric:0,expected:null},
      {state:'0',numeric:0,expected:0},
      {state:'unknown',numeric:0,expected:null},
    ];
    for(const x of variants){
      const f=copy(),cr=recordFor(f,c),lr=recordFor(f,l),mr=recordFor(f,m);
      cr.entity.state=x.state;
      if(x.numeric===undefined)delete cr.numeric;else cr.numeric=x.numeric;
      delete lr.brightnessPct;lr.entity.attributes={brightness:255};
      mr.entity.last_updated='2030-01-01T10:00:00Z';mr.entity.attributes={device_class:'motion'};
      const v=run(f,true,f.separately_supplied_fictive_observations);
      assert.equal(row(v,c).report.numeric,x.expected);
      assert.equal(row(v,l).report.brightnessPct,null);
      assert.equal(row(v,m).report.reported_at,null);
      assert.equal(row(v,m).report.source_id,null);
      assert.equal(row(v,m).native.device_class,null);
      assert.equal(row(v,t).report.numeric,null);
      assert.equal(row(v,t).report.state,'idle');
    }
    console.log('actual normalized State representation variants',variants.length);
  });
  test('available or omitted native descriptions do not modify any state or binding; context labels and areas are not declarations',()=>{
    let n=0;
    const f=copy(),base=run(f,true,f.separately_supplied_fictive_observations);
    for(let mask=0;mask<16;mask++){
      const g=copy();
      for(const shape of g.registry_shape){
        shape.labels=['fictive-contrasting-display-label'];shape.area_id='another-fictive-area';
      }
      const meta=g.caller_declarations.entity_metadata.filter((_,i)=>mask&(1<<i));
      const v=run(g,true,g.separately_supplied_fictive_observations,meta);
      assert.deepEqual(v.z,base.z);
      assert.equal(v.inv.rows.length,4);
      for(const id of ids){
        const r=row(v,id),expected=meta.find(x=>x.member_id===id);
        assert.strictEqual(r.report,v.z.members.find(x=>x.id===id));
        assert.deepEqual(r.native,expected??null);
      }
      assert.deepEqual(v.inv.role_groups,base.inv.role_groups);
      n++;
    }
    assert.equal(n,16);console.log('actual optional native description variants',n);
  });
}
