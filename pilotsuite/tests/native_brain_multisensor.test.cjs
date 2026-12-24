'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/native_brain.js'),'utf8');
const read=vm.runInNewContext(src.replace(/^import .*\n/,'').replaceAll('export function','function')+'\n;brainDeviceReadingRows',{});
test('readings are scoped, ordered, numeric, and not restored or assumed',()=>{
  const metric=(state,device_class,unit,flags={})=>({state,attributes:{device_class,unit_of_measurement:unit,...flags}});
  const states={'sensor.t':metric('21.4','temperature','°C'),'sensor.h':metric('0','humidity','%'),
    'sensor.other':metric('7','temperature','°C'),'sensor.old':metric('33','battery','%',{restored:true}),
    'sensor.unclear':metric('10','illuminance','lx',{assumed_state:true}),'sensor.off':metric('unavailable','illuminance','lx')};
  const device={entities:['sensor.h','sensor.t','sensor.old','sensor.off','sensor.unclear']};
  assert.deepEqual(Array.from(read(device,states),r=>[r.id,r.value,r.unit]),[['sensor.t',21.4,'°C'],['sensor.h',0,'%']]);
  assert.equal(read(device,{}).length,0);
});

const energy=vm.runInNewContext(src.replace(/^import .*\n/,'').replaceAll('export function','function')+'\n;brainDeviceEnergyRows',{});
test('power and cumulative energy require exact owned device sensor, class, units and reliable state',()=>{
  const metric=(id,state,device_class,unit,flags={})=>({entity_id:id,state,attributes:{device_class,unit_of_measurement:unit,...flags}});
  const states={
    'switch.outlet':metric('switch.outlet','on','outlet',null),
    'switch.generic':metric('switch.generic','on','switch',null),
    'sensor.p':metric('sensor.p','12.5','power','W'),
    'sensor.power_total':metric('sensor.power_total','7','power','W',{state_class:'total'}),
    'sensor.power_total_increasing':metric('sensor.power_total_increasing','0','power','W',{state_class:'total_increasing'}),
    'sensor.power_unknown_class':metric('sensor.power_unknown_class','7','power','W',{state_class:'other'}),
    'sensor.signed':metric('sensor.signed','-12.5','power','W',{state_class:'measurement'}),
    'sensor.unproven_sign':metric('sensor.unproven_sign','-12.5','power','W'),
    'sensor.negative_total':metric('sensor.negative_total','-5','energy','kWh',{state_class:'total'}),
    'sensor.kw':metric('sensor.kw','0','power','kW'),
    'sensor.e':metric('sensor.e','24.7','energy','kWh',{state_class:'total_increasing'}),
    'sensor.wh':metric('sensor.wh','6','energy','Wh',{state_class:'total'}),
    'sensor.bad_unit':metric('sensor.bad_unit','6','energy','W',{state_class:'total'}),
    'sensor.bad_class':metric('sensor.bad_class','6','voltage','W'),
    'sensor.not_total':metric('sensor.not_total','6','energy','kWh',{state_class:'measurement'}),
    'sensor.stale':metric('sensor.stale','14','power','W',{restored:true}),
    'sensor.assumed':metric('sensor.assumed','14','power','W',{assumed_state:true}),
    'sensor.unknown':metric('sensor.unknown','unavailable','power','W'),
    'sensor.hex':metric('sensor.hex','0x14','power','W'),
    'sensor.mismatch':metric('sensor.other','6','power','W'),
    'sensor.foreign':metric('sensor.foreign','900','power','W')
  };
  const device={entities:Object.keys(states).filter(id=>!['switch.generic','sensor.foreign'].includes(id))};
  const members=[{entity:'switch.outlet'},{entity:'switch.generic'}];
  assert.deepEqual(Array.from(energy(device,states,members),r=>[r.id,r.value,r.unit]),
    [['sensor.kw',0,'kW'],['sensor.p',12.5,'W'],['sensor.signed',-12.5,'W'],['sensor.e',24.7,'kWh'],['sensor.wh',6,'Wh']]);
  assert.equal(energy(device,states,[]).length,0);
  assert.equal(energy({entities:['switch.generic','sensor.p']},states,members).length,0);
  assert.equal(energy({entities:['switch.outlet']},states,members).length,0);
  assert.deepEqual(Array.from(energy({entities:['light.lamp','sensor.p']},states,[{entity:'light.lamp'}]),r=>[r.id,r.value,r.unit]),[['sensor.p',12.5,'W']]);
  assert.deepEqual(Array.from(energy({entities:['switch.outlet','switch.outlet','sensor.p','sensor.p']},states,[...members,...members]),r=>[r.id,r.value,r.unit]),[['sensor.p',12.5,'W']]);
  for(const sample of [metric('switch.foreign','on','outlet',null),metric('switch.outlet','on','switch',null),metric('switch.outlet','on','outlet',null,{restored:true}),metric('switch.outlet','on','outlet',null,{assumed_state:true}),undefined]){
    assert.equal(energy(device,{...states,'switch.outlet':sample},members).length,0);
  }
  assert.equal(energy(device,states,[{entity:'switch.generic'}]).length,0,'fresh roster cannot keep previous membership');
});
