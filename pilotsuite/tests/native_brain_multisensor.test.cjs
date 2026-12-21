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
