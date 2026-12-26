const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const workspace=readFileSync(join(__dirname,'../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const start=workspace.indexOf('   const panelContract=');
const end=workspace.indexOf('   facade={connection:conn,user,config',start);
assert.ok(start>0&&end>start,'scope the exact App facade adapter');
const settingsStart=workspace.indexOf(' function updateConnectionSettings(){'),settingsEnd=workspace.indexOf(' const nativeBase=',settingsStart);
assert.ok(settingsStart>0&&settingsEnd>settingsStart);
const failure=code=>Object.assign(Error(code),{code});
const message={type:'pilotsuite_single_action/workspace',anchor:'binary_sensor.fixture',
 include_device_scope:true,include_rule_parameters:true,include_zone_membership_review:true};
function adapter(reply){
 const sent=[],menuUpdates=[],swaggerUpdates=[],settingsUpdates=[],maintenanceUpdates=[],conn={connected:true};
 const call=async input=>{sent.push({...input});return reply(input,conn);};
 const updateZoneEditorMenu=()=>menuUpdates.push('legacy-detected');
 const updateSwaggerHandoff=()=>swaggerUpdates.push('legacy-detected');
 const updateSceneEditorHandoff=()=>settingsUpdates.push('legacy-detected');
 const updateMaintenanceAttestation=()=>maintenanceUpdates.push('legacy-detected');
 return {...vm.runInNewContext(workspace.slice(settingsStart,settingsEnd)+workspace.slice(start,end)+';({callWS,panelContract})',{call,conn,updateZoneEditorMenu,updateSwaggerHandoff,updateSceneEditorHandoff,updateMaintenanceAttestation,connectionStatusNode:null}),sent,menuUpdates,swaggerUpdates,settingsUpdates,maintenanceUpdates};
}
test('0.1.7 exact reduced-schema read only, identity and supported fields preserved',async()=>{
 const schema=adapter(async input=>{
  if(Object.hasOwn(input,'include_device_scope'))throw failure('invalid_format');
  return {zone:'Fixture',members:[]};
 });
 const old={type:message.type,anchor:message.anchor,include_rule_parameters:true};
 assert.equal((await schema.callWS(message)).zone,'Fixture');
 assert.equal(schema.panelContract.legacy,true);
 assert.deepEqual(schema.menuUpdates,['legacy-detected']);
 assert.deepEqual(schema.swaggerUpdates,['legacy-detected']);
 assert.deepEqual(schema.settingsUpdates,['legacy-detected']);
 assert.deepEqual(schema.maintenanceUpdates,['legacy-detected']);
 assert.deepEqual(schema.sent,[message,old]);
 await schema.callWS(message);
 const confirm={type:'pilotsuite_single_action/confirm',entity:'light.fixture',include_device_scope:true,proof:'test-proof'};
 await assert.rejects(schema.callWS(confirm),{code:'invalid_format'});
 assert.deepEqual(schema.sent,[message,old,old,confirm]);
});
test('new server preserves its exact richer workspace request without rewrite',async()=>{
 const schema=adapter(()=>({device_scope:{devices:[]}}));
 assert.deepEqual(await schema.callWS(message),{device_scope:{devices:[]}});
 assert.equal(schema.panelContract.legacy,false);
 assert.deepEqual(schema.menuUpdates,[]);
 assert.deepEqual(schema.swaggerUpdates,[]);
 assert.deepEqual(schema.settingsUpdates,[]);
 assert.deepEqual(schema.maintenanceUpdates,[]);
 assert.deepEqual(schema.sent,[message]);
});
test('authorization, unknown contract, stale responses, timeouts and disconnect never retry',async()=>{
 for(const error of ['unauthorized','unknown_command','changed','timeout']){
  const schema=adapter(()=>{throw failure(error);});
  await assert.rejects(schema.callWS(message),{code:error});
  assert.deepEqual(schema.sent,[message]);
 }
 const stopped=adapter((_,conn)=>{conn.connected=false;throw failure('invalid_format');});
 await assert.rejects(stopped.callWS(message),{code:'invalid_format'});
 assert.deepEqual(stopped.sent,[message]);
});
test('other commands and workspace without optional newer fields never retry on format error',async()=>{
 for(const request of [{type:'pilotsuite_single_action/confirm',proof:'nope',include_device_scope:true},
                       {type:message.type,anchor:message.anchor,include_history_sources:true}]){
  const schema=adapter(()=>{throw failure('invalid_format');});
  await assert.rejects(schema.callWS(request),{code:'invalid_format'});
  assert.deepEqual(schema.sent,[request]);
 }
});
test('existing timer flag is stripped only by the already established selected workspace legacy fallback',async()=>{
 const timerRequest={type:message.type,anchor:message.anchor,include_rule_parameters:true,include_zone_membership_review:true,include_existing_timers:true};
 const reduced={type:message.type,anchor:message.anchor,include_rule_parameters:true};
 const modern=adapter(()=>({zone:'Fixture',existing_timer_observation:{items:[]}}));await modern.callWS(timerRequest);assert.deepEqual(modern.sent,[timerRequest]);
 const legacy=adapter(input=>{if(Object.hasOwn(input,'include_zone_membership_review'))throw failure('invalid_format');assert(!Object.hasOwn(input,'include_existing_timers'));return {zone:'Fixture'};});await legacy.callWS(timerRequest);await legacy.callWS(timerRequest);assert.deepEqual(legacy.sent,[timerRequest,reduced,reduced]);
});
