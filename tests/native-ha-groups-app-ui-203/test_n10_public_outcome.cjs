'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),{publicOutcome}=require('./n10_public_outcome.cjs');
test('no data or secret from unknown errors/payloads',()=>{
const secret='PRIVATE_TEST_DO_NOT_PRINT';const p=publicOutcome({phase:secret,complete:false,denied:[secret],error:{stack:secret}});assert(!JSON.stringify(p).includes(secret));assert.equal(p.status,'BLOCKED_NOT_QUALIFIED');assert.equal(p.phase,'not_reported');
});
test('known diagnostic names are fixed, not permissions',()=>{const p=publicOutcome({phase:'native_host',complete:false,denied:['unapproved/unproven native frontend command: subscribe_entities']});assert.equal(p.diagnostic_command,'subscribe_entities');assert.equal(p.blocker,'unapproved_native_host_command');assert.equal(p.full_app_gate,false);});
test('unknown command containing a credential or path never printed',()=>{for(const r of ['unapproved/unproven native frontend command: private_value','unapproved/unproven native host GET: /login/secret']){const p=publicOutcome({phase:'native_login',denied:[r]});assert(!JSON.stringify(p).includes(r));assert(!JSON.stringify(p).includes('secret'));assert(!JSON.stringify(p).includes('private_value'));}});
test('observations alone never qualify N10',()=>{const p=publicOutcome({phase:'observations_complete',complete:true,denied:[],core:{phase:'native_audit',role:'none',failure:'none',ipc:'none'}});assert.equal(p.status,'OBSERVATIONS_ONLY_NOT_QUALIFIED');assert.equal(p.full_app_gate,false);});

const {fixtureChannel,fixedReport}=require('./n10_fixture_ipc.cjs');
const {PassThrough}=require('node:stream'),{EventEmitter}=require('node:events');
const fake=()=>Object.assign(new EventEmitter(),{stdout:new PassThrough(),stdin:new PassThrough()});
const diag=(p,phase,role='none',failure='none')=>p.stdout.write('STAGE3_CORE_DIAG:'+JSON.stringify({phase,role,failure})+'\n');
test('specific Core phase and error class; no whole exception or credential',()=>{
const p=publicOutcome({phase:'core_start',complete:false,error:{stack:'PRIVATE_VALUE'},denied:[],core:{phase:'group_flow_submit',role:'presence',failure:'pin_or_assertion',ipc:'process_exit',leak:'PRIVATE_VALUE'}});
assert.equal(p.blocker,'core_fixture_startup_failed');assert.deepEqual(p.core_diagnostic,{phase:'group_flow_submit',role:'presence',failure:'pin_or_assertion',ipc:'process_exit'});assert(!JSON.stringify(p).includes('PRIVATE_VALUE'));
});
test('unknown diagnostic values are discarded',()=>{assert.deepEqual(fixedReport({phase:'private',role:'secret',failure:'unknown',ipc:'cookie'}),{phase:'not_reported',role:'none',failure:'none',ipc:'none'});});
test('Core exit before read fails immediately, preserves typed failure',async()=>{const p=fake(),c=fixtureChannel(p,'STAGE3_CORE:',{core:true,deadline:500});diag(p,'imports','none','missing_module');await new Promise(setImmediate);p.emit('close',1);await assert.rejects(c.read(),/IPC blocked/);assert.deepEqual(c.report(),{phase:'imports',role:'none',failure:'missing_module',ipc:'process_exit'});});
test('late Core exit rejects pending read',async()=>{const p=fake(),c=fixtureChannel(p,'STAGE3_CORE:',{core:true,deadline:500});const ready=c.read();p.emit('close',1);await assert.rejects(ready,/IPC blocked/);assert.equal(c.report().ipc,'process_exit');});
test('spawn failure is terminal without serialising its message',async()=>{const p=fake(),c=fixtureChannel(p,'STAGE3_CORE:',{core:true,deadline:500});const ready=c.read();p.emit('error',Error('fixed-secret'));await assert.rejects(ready,/IPC blocked/);assert.equal(c.report().ipc,'spawn_failed');assert(!JSON.stringify(c.report()).includes('fixed-secret'));});
test('malformed or out-of-phase Core ready cannot pass',async()=>{const p=fake(),c=fixtureChannel(p,'STAGE3_CORE:',{core:true,deadline:500});const ready=c.read();p.stdout.write('STAGE3_CORE:'+JSON.stringify({test:'synthetic'})+'\n');await assert.rejects(ready,/IPC blocked/);assert.equal(c.report().ipc,'protocol_invalid');});
test('actual Ready then Audit milestones on channel, not early forged success',async()=>{const p=fake(),c=fixtureChannel(p,'STAGE3_CORE:',{core:true,deadline:500});diag(p,'seed_ready');p.stdout.write('STAGE3_CORE:{"fake":1}\n');assert.deepEqual(await c.read(),{fake:1});diag(p,'native_audit');p.stdout.write('STAGE3_CORE:{"fake":2}\n');assert.deepEqual(await c.read(),{fake:2});assert.deepEqual(c.report(),{phase:'native_audit',role:'none',failure:'none',ipc:'none'});});
test('expired fixture channel cannot be resurrected by later data',async()=>{const p=fake(),c=fixtureChannel(p,'STAGE3_CORE:',{core:true,deadline:10});await assert.rejects(c.read(),/IPC blocked/);diag(p,'seed_ready');p.stdout.write('STAGE3_CORE:{"fake":1}\n');await assert.rejects(c.read(),/IPC blocked/);assert.equal(c.report().ipc,'deadline');});

test('specific pinned bootstrap return paths only fixed phase names',()=>{for(const phase of ['bootstrap_base_false','bootstrap_core_components_false','bootstrap_core_config_invalid','bootstrap_core_config_error','bootstrap_core_config_requirements']){const p=publicOutcome({phase:'core_start',complete:false,error:{stack:'private'},denied:[],core:{phase,role:'none',failure:'pin_or_assertion',ipc:'process_exit'}});assert.equal(p.core_diagnostic.phase,phase);assert.equal(p.full_app_gate,false);assert(!JSON.stringify(p).includes('private'));}});

test('setup-only native group stages reported, no argument values or proof elevation',()=>{for(const phase of ['group_schema_plan','group_options_form','group_options_submit','group_options_reload','group_options_readback','group_ready']){const p=publicOutcome({phase:'core_start',complete:false,error:{stack:'private'},denied:[],core:{phase,role:'temperature',failure:'pin_or_assertion',ipc:'process_exit'}});assert.equal(p.core_diagnostic.phase,phase);assert.equal(p.full_app_gate,false);assert(!JSON.stringify(p).includes('private'));}});

const {classifyRejectedRead,RejectedNativeReadDiagnostic}=require('./n10_http_diagnostic.cjs');
const {NativeHTTP}=require('./n10_native_http.cjs');
const fixtureOrigin='http://127.0.0.1:8765',parent={},childFrame={parentFrame:()=>parent};
function rejectedGet(path,frame=parent,method='GET'){
 const req={url:()=>fixtureOrigin+path,method:()=>method,frame:()=>frame};
 const native=new NativeHTTP(fixtureOrigin,'synthetic_fixture',{username:'fake',password:'fake'});
 let error;try{native.check(req);}catch(e){error=e;}assert(error,'previous boundary must still deny');return{req,error};
}
test('native static source candidates still denied, only fixed category reported',()=>{
 for(const [path,category] of [['/sw-modern.js','native_sw_modern_script'],['/sw-legacy.js','native_sw_legacy_script'],['/sw-modern.js.map','native_sw_modern_map'],['/sw-legacy.js.map','native_sw_legacy_map'],['/robots.txt','native_robots_file'],['/onboarding.html','native_onboarding_page'],['/api/onboarding','native_onboarding_status'],['/api/onboarding/installation_type','native_onboarding_install_type']]){
  const {req,error}=rejectedGet(path);const d=classifyRejectedRead(req,fixtureOrigin,parent,'navigate_profile',error);
  assert.deepEqual(d,{category,source:'native_parent',method:'GET',query_present:false,login_step:'navigate_profile',multiple:false,asset_proof:'not_proven'});assert(!JSON.stringify(d).includes(path));
 }
});
test('unknown paths, decoded params and private values never published',()=>{
 const {req,error}=rejectedGet('/api/PRIVATE_DUMMY_ID?token=PRIVATE_AUTH_VALUE',childFrame);const d=classifyRejectedRead(req,fixtureOrigin,parent,'username_field',error);
 assert.equal(d.category,'native_other_api');assert.equal(d.source,'child_frame');assert.equal(d.query_present,true);
 assert(!JSON.stringify(d).includes('PRIVATE_'));assert(!JSON.stringify(d).includes('token'));
});
test('malformed asset path still blocked rather than promoted to packaged asset',()=>{
 const {req,error}=rejectedGet('/frontend_latest/PRIVATE%20VALUE.js');const d=classifyRejectedRead(req,fixtureOrigin,parent,'navigate_profile',error);assert.equal(d.category,'native_asset_namespace_rejected');assert(!JSON.stringify(d).includes('PRIVATE'));
});
test('first fixed aggregate and multiple boolean, not a request list',()=>{
 const a=rejectedGet('/sw-modern.js'),b=rejectedGet('/api/onboarding/secret');const d=new RejectedNativeReadDiagnostic();d.observe(a.req,fixtureOrigin,parent,'username_field',a.error);d.observe(b.req,fixtureOrigin,parent,'password_field',b.error);assert.deepEqual(d.report(),{category:'native_sw_modern_script',source:'native_parent',method:'GET',query_present:false,login_step:'username_field',multiple:true,asset_proof:'not_proven'});
});
test('non-read or unproven frame cannot become native parent evidence',()=>{
 const {req,error}=rejectedGet('/sw-modern.js',undefined);const d=classifyRejectedRead({...req,frame:()=>{throw Error('private');}},fixtureOrigin,parent,'navigate_profile',error);assert.equal(d.source,'unavailable');
 assert.equal(classifyRejectedRead({...req,method:()=> 'POST'},fixtureOrigin,parent,'navigate_profile',error),null);
 assert.equal(classifyRejectedRead(req,fixtureOrigin,parent,'navigate_profile',Error('other denial')),null);
});
test('safe output keeps blocked status and no actual request payload',()=>{
 const {req,error}=rejectedGet('/sw-legacy.js?PRIVATE_DUMMY=secret');const d=classifyRejectedRead(req,fixtureOrigin,parent,'username_field',error);
 const outcome=publicOutcome({phase:'native_login',denied:[error.message],error,core:{phase:'seed_ready',role:'none',failure:'none',ipc:'none'},nativeHttp:d});
 assert.equal(outcome.status,'BLOCKED_NOT_QUALIFIED');assert.equal(outcome.native_http_diagnostic.category,'native_sw_legacy_script');assert.equal(outcome.full_app_gate,false);assert(!JSON.stringify(outcome).includes('PRIVATE_DUMMY'));
});

test('pinned package asset membership is evidence only; not forwarding permission',()=>{const {createHash}=require('node:crypto');const {req,error}=rejectedGet('/sw-modern.js');const d=new RejectedNativeReadDiagnostic();d.pinCatalog([createHash('sha256').update('/sw-modern.js').digest('hex')]);d.observe(req,fixtureOrigin,parent,'username_field',error);assert.equal(d.report().asset_proof,'exact_pinned_package_file');assert.equal(d.report().category,'native_sw_modern_script');assert(!JSON.stringify(d.report()).includes('sw-modern.js'));});
