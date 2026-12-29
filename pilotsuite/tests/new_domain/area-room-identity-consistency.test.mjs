import test from 'node:test';
import assert from 'node:assert/strict';

/* Narrow ordinary supplied Area-reference identity consistency.
 * Use actual Host/producer, old and new exact shared resolver sources.
 * No acquisition, commands, actual App mount or environment change. */
export function registerAreaRoomIdentityConsistencyTests({host,oldHost,resolve,oldResolve}){
  const scope={zone_id:'fictional-zone',revision:7,snapshot_id:'fictional-snapshot'};
  const area_id='fictional-area', regT='000000000000000000000000000000c1', regH='000000000000000000000000000000c2';
  const aliases=[
    {member_id:'fictional-temp-alias',entity_id:'sensor.fictional_temperature',basis:['direct']},
    {member_id:'fictional-humidity-alias',entity_id:'sensor.fictional_humidity',basis:['direct']}
  ];
  function supplied({reports=true,legacy=false,none=false,duplicateRegistry=false}={}){
    const definition={zone_id:scope.zone_id,revision:scope.revision,memberships:structuredClone(aliases),module_ids:[],assignments:[]};
    const snapshot={snapshot_id:scope.snapshot_id,records:reports?aliases.map((row,i)=>({
      snapshot_id:scope.snapshot_id,entity:{entity_id:row.entity_id,state:i?'0':'21.50',attributes:{unit_of_measurement:i?'%':'°C'}},numeric:i?0:21.5
    })):[]};
    if(!legacy){
      definition.area_measurements={scope:{...scope},area_id,temperature_entity_id:none?null:aliases[0].entity_id,
        humidity_entity_id:none?null:aliases[1].entity_id};
      snapshot.area_measurement_reporter_metadata=aliases.map(({member_id,entity_id},i)=>({
        snapshot_id:scope.snapshot_id,member_id,entity_id,registry_id:i&&!duplicateRegistry?regH:regT,
        area_id,domain:'sensor',device_class:i?'humidity':'temperature'
      }));
    }
    return {definition,snapshot};
  }
  const project=(f,input)=>f(input.definition,input.snapshot);
  test('T/RH identity correction preserves actual valid, missing reports, absent option and neutral duplicate producer',()=>{
    for(const input of [supplied(),supplied({reports:false}),supplied({legacy:true}),supplied({none:true}),
      supplied({duplicateRegistry:true})]){
      const before=structuredClone(input),old=project(oldHost,input),fresh=project(host,input);
      assert.deepEqual(fresh,old);assert.equal(JSON.stringify(fresh),JSON.stringify(old));
      assert.strictEqual(resolve(fresh),fresh.area_measurements??null);
      assert.strictEqual(oldResolve(old),old.area_measurements??null);
      assert.deepEqual(input,before);
    }
    const p=project(host,supplied());
    assert.equal(p.area_measurements.bindings.temperature.report_status,'reported');
    assert.equal(p.area_measurements.bindings.relative_humidity.report_status,'reported');
    assert.equal(p.members.find(row=>row.id===aliases[1].member_id).numeric,0);
    const ambiguous=resolve(project(host,supplied({duplicateRegistry:true})));
    for(const b of Object.values(ambiguous.bindings)){
      assert.equal(b.configuration_status,'unresolved');assert.equal(b.reference_id,null);
    }
  });
  test('T/RH actual individual consistency cannot legitimize duplicate cross-binding native registry/entity/member identity',()=>{
    const initial=project(host,supplied({reports:false}));
    assert.strictEqual(resolve(initial),initial.area_measurements);
    assert.deepEqual(initial,project(oldHost,supplied({reports:false})));
    const mutations={
      native_registry:(p,t,h)=>{h.reporter_metadata.registry_id=t.reporter_metadata.registry_id;},
      native_entity:(p,t,h)=>{h.entity_id=t.entity_id;h.reporter_metadata.entity_id=t.entity_id;},
      native_member:(p,t,h)=>{
        h.report_member_id=t.report_member_id;h.reporter_metadata.member_id=t.report_member_id;
        const ref=p.references.find(row=>row.reference_id===h.reference_id);
        ref.report_member_id=t.report_member_id;ref.member_ids=[t.report_member_id];
      }
    };
    for(const [field,mutate] of Object.entries(mutations)){
      const p=structuredClone(initial),{temperature:t,relative_humidity:h}=p.area_measurements.bindings;
      assert.equal(t.report_status,'not_supplied');assert.equal(h.report_status,'not_supplied');
      mutate(p,t,h);
      const before=structuredClone(p);
      assert.strictEqual(oldResolve(p),p.area_measurements,field+' actual V1 accepted');
      assert.throws(()=>resolve(p),/Inconsistent configured Area measurement reference\./,field+' exact V2 rejection');
      assert.deepEqual(p,before);
    }
  });
}
