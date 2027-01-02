'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),{publicOutcome}=require('./n10_public_outcome.cjs');
test('no data or secret from unknown errors/payloads',()=>{
const secret='PRIVATE_TEST_DO_NOT_PRINT';const p=publicOutcome({phase:secret,complete:false,denied:[secret],error:{stack:secret}});assert(!JSON.stringify(p).includes(secret));assert.equal(p.status,'BLOCKED_NOT_QUALIFIED');assert.equal(p.phase,'not_reported');
});
test('known diagnostic names are fixed, not permissions',()=>{const p=publicOutcome({phase:'native_host',complete:false,denied:['unapproved/unproven native frontend command: subscribe_entities']});assert.equal(p.diagnostic_command,'subscribe_entities');assert.equal(p.blocker,'unapproved_native_host_command');assert.equal(p.full_app_gate,false);});
test('unknown command containing a credential or path never printed',()=>{for(const r of ['unapproved/unproven native frontend command: private_value','unapproved/unproven native host GET: /login/secret']){const p=publicOutcome({phase:'native_login',denied:[r]});assert(!JSON.stringify(p).includes(r));assert(!JSON.stringify(p).includes('secret'));assert(!JSON.stringify(p).includes('private_value'));}});
test('observations alone never qualify N10',()=>{const p=publicOutcome({phase:'observations_complete',complete:true,denied:[]});assert.equal(p.status,'OBSERVATIONS_ONLY_NOT_QUALIFIED');assert.equal(p.full_app_gate,false);});
