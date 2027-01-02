'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {HostBoundary,checkHostRequest,checkSupervisor}=require('./n10_host_boundary.cjs');
const {NativeHTTP}=require('./n10_native_http.cjs');
const owner='fixture-owner',entity='sensor.fixture_group',fixture=new Set([entity,'binary_sensor.fixture_presence']);
const req=(type,args={},id=1)=>({id,type,...args});
function host(source='verified_native_parent'){
 const trace=[],supervisor=[],forwarded=[],mock=[];
 const h=new HostBoundary({source,connection:1,owner,entities:[...fixture],trace,supervisor,
   slug:'fixture_app',session:'fixture-session',prefix:'/api/hassio_ingress/fixture/'});
 const send=r=>h.send(r,()=>forwarded.push(r),reply=>mock.push(reply));
 h.receive({type:'auth_required'});send({type:'auth',access_token:'ephemeral-fixture-secret'});h.receive({type:'auth_ok'});
 send(req('auth/current_user'));h.receive({id:1,type:'result',success:true,result:{id:owner,is_admin:true}});h.confirmOwner(owner);
 return {h,trace,supervisor,forwarded,mock,send};
}
test('exact host source, owner, metadata and private auth trace',()=>{
 assert.throws(()=>host('same_url_only'),/unproved/);
 const x=host();x.send(req('supervisor/ingress/info',{slug:'fixture_app'},2));
 assert.equal(x.supervisor.length,1);assert.equal(x.supervisor[0].origin,'synthetic_supervisor_metadata');
 assert.equal(x.mock[0].result.slug,'fixture_app');assert.equal(x.forwarded.length,2);
 assert(!JSON.stringify(x.trace).includes('ephemeral-fixture-secret'));
 x.h.close();assert.throws(()=>x.send(req('get_config',{},3)),/closed/);
});
test('unknown host, gateway/Auth crossover and writes are blocked',()=>{
 for(const r of [req('config/auth/list'),req('config/entity_registry/get_entries',{entity_ids:[entity]}),
                 req('group/start_preview'),req('call_service'),req('unseen_native_frontend_read'),
                 req('get_config',{filter:'arbitrary'}),req('subscribe_events'),req('subscribe_events',{event_type:'anything'})]){
  assert.throws(()=>checkHostRequest('workspace',r,fixture,null,new Map()));
 }
});
test('Original cannot rely on desired entity or wrong product proof',()=>{
 const x=host();
 for(const proof of [{path:'original',status:200,request:{entity_id:entity},response:{status:'verified',entity_id:'sensor.foreign'}},
                     {path:'original',status:409,request:{entity_id:entity},response:{status:'verified',entity_id:entity}}]){
  assert.throws(()=>x.h.enterOriginal(proof,entity));
 }
 const proof={path:'original',status:200,request:{entity_id:entity},response:{status:'verified',entity_id:entity}};
 x.h.enterOriginal(proof,entity);
 assert.equal(x.h.original,entity);
 assert.throws(()=>checkHostRequest('original',req('get_states'),fixture,'sensor.foreign',new Map()));
 x.h.leaveOriginal(entity);x.h.close();
});
test('ACKed own event subscription exact then unsubscribe',()=>{
 const x=host();x.send(req('subscribe_events',{event_type:'state_changed'},2));
 x.h.receive({id:2,type:'result',success:true,result:null});
 x.h.receive({id:2,type:'event',event:{event_type:'state_changed',data:{entity_id:entity}}});
 x.send(req('unsubscribe_events',{subscription:2},3));x.h.receive({id:3,type:'result',success:true,result:null});
 x.h.close();assert.deepEqual(x.trace.at(-1).acked_live_at_close,[]);
});
test('unacknowledged, foreign, or duplicate unsubscribe fails terminally',()=>{
 const x=host();x.send(req('subscribe_events',{event_type:'state_changed'},2));
 assert.throws(()=>x.send(req('unsubscribe_events',{subscription:2},3)));
 assert.throws(()=>x.h.close());assert.throws(()=>x.send(req('get_config',{},4)));
 const y=host();assert.throws(()=>y.send(req('unsubscribe_events',{subscription:99},2)));
 assert.throws(()=>y.h.close());
});
test('unsolicited response and wrong native owner fail terminally',()=>{
 const x=host();assert.throws(()=>x.h.receive({id:99,type:'result',success:true,result:{}}));
 assert.throws(()=>x.h.close());
 const y=host();y.send(req('auth/current_user',{},2));
 assert.throws(()=>y.h.receive({id:2,type:'result',success:true,result:{id:'other',is_admin:true}}));
 assert.throws(()=>y.h.close());assert.throws(()=>y.send(req('get_states',{},3)));
});
test('wrong event scope is not silently discarded',()=>{
 const x=host();x.send(req('subscribe_events',{event_type:'state_changed'},2));
 x.h.receive({id:2,type:'result',success:true,result:null});
 assert.throws(()=>x.h.receive({id:2,type:'event',event:{event_type:'state_changed',data:{entity_id:'sensor.foreign'}}}));
 assert(x.trace.some(row=>row.kind==='blocked_response'));assert.throws(()=>x.h.close());
});
test('exact Supervisor command, actor and fixture slug only',()=>{
 for(const r of [req('supervisor/ingress/info',{slug:'other'}),req('supervisor/api',{endpoint:'/other'}),
                  req('supervisor/ingress/info',{slug:'fixture_app',scope:'host'})]){
  assert.throws(()=>checkSupervisor(r,'fixture_app','fixture-session','/x/',true));
 }
 assert.throws(()=>checkSupervisor(req('supervisor/ingress/info',{slug:'fixture_app'}),'fixture_app','fixture-session','/x/',false));
});
const origin='http://127.0.0.1:8765';
const login={username:'fake-user',password:'fake-password'};
const httpReq=(url,method='GET',body)=>({url:()=>url,method:()=>method,postDataJSON:()=>body,postData:()=>body});
test('native HTTP static and exact fixture auth, no general API fetch',()=>{
 const h=new NativeHTTP(origin,'fixture_app',login);
 assert.equal(h.check(httpReq(origin+'/frontend_latest/hass.js')),'static_or_auth_read');
 assert.equal(h.check(httpReq(origin+'/auth/providers?client_id='+encodeURIComponent(origin+'/'))),'static_or_auth_read');
 for(const url of [origin+'/api/states',origin+'/local/private.json',origin+'/frontend_latest/a?arbitrary=b','http://192.0.2.1:8765/']){
  assert.throws(()=>h.check(httpReq(url)));
 }
 assert.throws(()=>h.check(httpReq(origin+'/api/services/light/turn_on','POST',{})));
 assert.throws(()=>h.check(httpReq(origin+'/api/config/config_entries/options/flow','POST',{})));
});
test('fixture auth flow and code are observed and bounded, never retained in trace',()=>{
 const h=new NativeHTTP(origin,'fixture_app',login);
 const init=httpReq(origin+'/auth/login_flow','POST',{handler:['homeassistant',null],client_id:origin+'/',redirect_uri:origin+'/'});
 assert.equal(h.check(init),'fixture_login_init');
 const flow='a'.repeat(32),configuration=httpReq(origin+'/auth/login_flow/'+flow,'POST',{...login,client_id:origin+'/'});
 assert.throws(()=>h.check(configuration));
 h.observe(init,'fixture_login_init',{status:()=>200},{type:'form',flow_id:flow});
 assert.equal(h.check(configuration),'fixture_login_step');
 h.observe(configuration,'fixture_login_step',{status:()=>200},{type:'create_entry',result:'fictional-code'});
 const exchange=httpReq(origin+'/auth/token','POST',new URLSearchParams({grant_type:'authorization_code',code:'fictional-code',client_id:origin+'/'}).toString());
 assert.equal(h.check(exchange),'fixture_token_exchange');assert.throws(()=>h.check(exchange));
 assert(!JSON.stringify(h.trace).includes(login.password)&&!JSON.stringify(h.trace).includes('fictional-code'));
});
