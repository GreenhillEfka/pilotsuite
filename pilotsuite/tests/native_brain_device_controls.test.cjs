'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/native_brain.js'),'utf8');
const {brainDeviceControlRows}=vm.runInNewContext(src.replace(/^import .*\n/,'').replaceAll('export function','function')+'\n;({brainDeviceControlRows})',{});
test('device controls require exact visible zone membership and a supported domain',()=>{
  const members=['light.one','switch.one','light.other','sensor.one'].map(entity=>({entity}));
  const device={entities:['light.one','switch.one','light.unassigned','sensor.one']};
  assert.deepEqual(brainDeviceControlRows(device,members).map(row=>row.entity),['light.one','switch.one']);
  assert.deepEqual(brainDeviceControlRows(null,members),[]);
  assert.deepEqual(brainDeviceControlRows(device,[]),[]);
});
