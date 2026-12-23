const {test}=require('node:test');
const assert=require('node:assert/strict');
const model=require('../pilotsuite/pilotsuite/web/workspace-model.js');
const workspace={zones:[{anchor:'binary_sensor.fixture',name:'Fixture'}]};
const diagnostics={core_version:'2026.12.2',integration_version:'0.1.10',native_entry:false};
const unknown=Object.assign(new Error('Unknown command'),{code:'unknown_command'});
const error=code=>Object.assign(new Error(code),{code});
async function probe(a,b){
  const tested=[];
  const result=await model.panelCapability(async row=>{
    tested.push(row);
    const answer=row.type.endsWith('/workspace_diagnostics')?a:b;
    if(answer instanceof Error)throw answer;
    return answer;
  });
  assert.deepEqual(tested,[{type:'pilotsuite_single_action/workspace_diagnostics'},
    {type:'pilotsuite_single_action/workspace'}]);
  return result;
}
test('stock-only requires precisely two unknown-command errors',async()=>{
  assert.deepEqual(await probe(unknown,unknown),{mode:'stock',rows:null,legacy:false});
  assert.equal((await probe(diagnostics,unknown)).mode,'unavailable');
  assert.equal((await probe(unknown,{})).mode,'unavailable');
  assert.equal((await probe(null,workspace)).mode,'unavailable');
});
test('native diagnostics or exact old absent diagnostic plus valid workspace',async()=>{
  assert.deepEqual(await probe(unknown,workspace),{mode:'native',rows:workspace.zones,legacy:true});
  assert.deepEqual(await probe(diagnostics,workspace),{mode:'native',rows:workspace.zones,legacy:false,nativeEntry:false,nativeLightSwagger:false});
  assert.deepEqual(await probe({...diagnostics,native_entry:true},workspace),
    {mode:'native',rows:workspace.zones,legacy:false,nativeEntry:true,nativeLightSwagger:false});
  assert.equal((await probe({...diagnostics,swagger:true,light_http:true},workspace)).nativeLightSwagger,true);
  assert.deepEqual((await probe({...diagnostics,runtime_attested:true,native_protocol:3},workspace)).nativeStatus,{version:'0.1.10',protocol:3});
  const expected=model.nativeBuild;const modern={runtime_attested:true,native_protocol:expected.protocol,integration_version:expected.version};
  for(const id of [expected.backend,'f'.repeat(64),undefined,'bad']){
    const result=await probe({...diagnostics,...modern,native_backend_build:id,native_entry:true,swagger:true,light_http:true},workspace);
    assert.equal(result.mode,'native');assert.equal(result.nativeEntry,true);assert.equal(result.nativeLightSwagger,true);
    assert.equal(model.nativeBuildDiagnosis(result.nativeStatus),id===expected.backend?'expected':id==='f'.repeat(64)?'different':'unknown');
  }
  const staleVersion=expected.version==='0.1.10'?'0.1.9':'0.1.10';
  const stale=await probe({...diagnostics,...modern,integration_version:staleVersion,native_backend_build:expected.backend},workspace);
  assert.equal(model.nativeBuildDiagnosis(stale.nativeStatus),'different','matching backend stamp cannot mask a different native version');
  assert.equal(model.nativeBuildDiagnosis({version:expected.version,protocol:2,backendBuild:expected.backend}),'different');
  for(const payload of [{runtime_attested:false,native_protocol:3},{runtime_attested:true,native_protocol:'3'},{runtime_attested:true,native_protocol:3,integration_version:'unsafe\ntext'}])
    assert.equal((await probe({...diagnostics,...payload},workspace)).nativeStatus,undefined);
  for(const flags of [{swagger:true,light_http:false},{swagger:false,light_http:true},{swagger:true,light_http:'yes'}])
    assert.equal((await probe({...diagnostics,...flags},workspace)).nativeLightSwagger,false);
  assert.equal((await probe(unknown,{zones:[]})).mode,'native');
  assert.equal((await probe(diagnostics,{zones:[{anchor:'light.foreign',name:'No'}]})).mode,'unavailable');
});
test('denial, timeout, malformed, invalid format and transport error never unlock either mode',async()=>{
  for(const a of ['unauthorized','timeout','invalid_format','unknown_error','changed','unavailable']){
    assert.equal((await probe(error(a),unknown)).mode,'unavailable');
    assert.equal((await probe(unknown,error(a))).mode,'unavailable');
    assert.equal((await probe(error(a),workspace)).mode,'unavailable');
    assert.equal((await probe(diagnostics,error(a))).mode,'unavailable');
  }
  assert.equal((await probe({error:{code:'unknown_command'}},unknown)).mode,'unavailable');
  assert.equal((await probe(unknown,{error:{code:'unknown_command'}})).mode,'unavailable');
});
test('stock sidebar never dispatches unsupported native workspace calls',async()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const js=fs.readFileSync(require('node:path').join(__dirname,'../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
 const start=js.indexOf(' function loadNativeZoneSidebar(){'),end=js.indexOf(' function jumpNativeSidebarZone',start);
 assert.ok(start>0&&end>start);
 let calls=0;
 const facade={connection:{connected:true},panelContract:{mode:'stock',initialZones:null},
  callWS:async()=>{calls++;return workspace;}};
 const zoneNavStatus={};
 const sandbox={nativeFacade:facade,zoneNav:{open:true},zoneNavStatus,zoneNavFacade:null,zoneNavPending:null,
  updateNativeZoneSidebar:()=>{throw Error('must not mount native zone list');}};
 vm.runInNewContext(js.slice(start,end)+';loadNativeZoneSidebar();',sandbox);
 assert.equal(calls,0);
 assert.match(zoneNavStatus.textContent,/Nur lesen/);
});
