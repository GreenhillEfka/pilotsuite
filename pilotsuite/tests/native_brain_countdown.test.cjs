'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/native_brain.js'),'utf8');
const read=vm.runInNewContext(src.replace(/^import .*\n/,'').replaceAll('export function','function')+'\n;brainTimerRemaining',{});
test('timer countdown uses the reported instant; expired time is not a state change',()=>{
  const now=Date.parse('2026-12-21T03:45:00Z');
  assert.equal(read('2026-12-21T04:46:05+01:00',now).text,'Noch 1:05');
  assert.equal(read('2026-12-21T04:45:00.001+01:00',now).seconds,1);
  assert.equal(read('2026-12-21T04:45:00+01:00',now).text,'Endzeit erreicht · Statusmeldung ausstehend');
  assert.equal(read('2026-12-21T03:44:00Z',now).seconds,0);
  assert.equal(read(null,now),null);
  assert.equal(read('unavailable',now),null);
});
