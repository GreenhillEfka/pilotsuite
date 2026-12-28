'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),f=require('./app_direct_hue_aftercheck_fixture_helpers.cjs');
const actor='a'.repeat(32),ctx='01KDN19AQ50Q1SJPVZCX0QTX4A',id='light.direct_fixture_hue_leaf';
const sample=()=>({entity_id:id,state:'on',attributes:{color_mode:'onoff'},last_changed:'2026-01-01T10:00:00.001001+00:00',
 last_updated:'2026-01-01T10:00:00.001002+00:00',last_reported:'2026-01-01T10:00:00.001003+00:00',context:{id:ctx,parent_id:null,user_id:null}});
const raw=v=>Buffer.from(JSON.stringify(v));
test('exact opt-in modes and legacy separate',()=>{
 for(const mode of f.modes)assert.equal(f.modeFor(['--main-app',mode,'--current-mini-stock']),mode);
 assert.equal(f.modeFor(['--main-app','--scene-hue-activate','--current-mini-stock']),null);
 for(const args of [[f.positive],['--main-app',f.positive,f.revoked,'--current-mini-stock'],['--main-app',f.positive,'--daily-fan','--current-mini-stock'],['--main-app','--scene-hue-aftercheck-wrong','--current-mini-stock']])assert.throws(()=>f.modeFor(args));
});
test('one target same bearer, exact no-cache GET only',()=>{
 const frame={},url=new URL('http://127.0.0.1'+f.statePath),basis={url,method:'GET',frame,main:frame,bytes:0,redirect:null,
 authorization:'Bearer test-only',bearer:'test-only',cache:'no-cache, no-store',ready:true};
 assert(f.stateRequest(basis));
 for(const patch of [{url:new URL(url+'?x=1')},{url:new URL('http://127.0.0.1/api/states')},{url:new URL('http://127.0.0.1/api/states/light.foreign')},
  {method:'POST'},{authorization:'Bearer other'},{bytes:1},{frame:{}},{redirect:{}},{cache:'no-cache'},{ready:false}])assert(!f.stateRequest({...basis,...patch}));
});
test('exact actual State DTO classifier without causal assumption, negative malformed identity',()=>{
 const bytes=raw(sample());assert.equal(f.stateBody(bytes).sha256,f.hash(bytes));assert.equal(f.stateBody(f.malformedBody(bytes)),null);
 for(const change of [s=>s.entity_id='light.foreign',s=>s.state='unknown',s=>s.attributes.restored=true,s=>s.attributes.entity_ids=['light.foreign'],
  s=>s.last_reported='2026-01-01T10:00:00.001001+00:00',s=>delete s.last_reported,s=>s.context.user_id='x',s=>s.extra=true]){
  const s=sample();change(s);assert.equal(f.stateBody(raw(s)),null);
 }
});
test('one scoped final actor or genuine same-actor revoked admin refusal, no stale/malformed query',()=>{
 const q={id:5,type:'auth/current_user'},r=(admin,owner=admin)=>({id:5,type:'result',success:true,result:{id:actor,name:admin?'isolated-direct-owner':'isolated-direct-admin',
  is_admin:admin,is_owner:owner,credentials:[],mfa_modules:[]}});
 for(const mode of [f.positive,f.revoked])assert(f.finalActorPacket(q,JSON.stringify(q),true,mode));
 for(const mode of [f.stale,f.malformed])assert(!f.finalActorPacket(q,JSON.stringify(q),true,mode));
 assert(!f.finalActorPacket(q,JSON.stringify(q),false,f.positive));assert(f.finalActorReply(r(true),5,actor,f.positive));assert(f.finalActorReply(r(false),5,actor,f.revoked));
 assert(!f.finalActorReply(r(false),5,actor,f.positive));assert(!f.finalActorReply(r(true,false),5,actor,f.revoked));
 const foreign=r(false);foreign.result.id='b'.repeat(32);assert(!f.finalActorReply(foreign,5,actor,f.revoked));
 const wrongName=r(false);wrongName.result.name='isolated-direct-owner';assert(!f.finalActorReply(wrongName,5,actor,f.revoked));
});
test('revocation cleanup exact original subscriptions only',()=>{
 const owned=new Set([1,2,3,4]),seen=new Set(),q={id:10,type:'unsubscribe_events',subscription:1};
 assert(f.offPacket(q,JSON.stringify(q),owned,seen,true));seen.add(1);assert(!f.offPacket(q,JSON.stringify(q),owned,seen,true));
 assert(!f.offPacket({...q,subscription:9},JSON.stringify({...q,subscription:9}),owned,seen,true));assert(!f.offPacket(q,JSON.stringify(q),owned,new Set(),false));
 assert(f.offReply({id:10,type:'result',success:true,result:null},10));assert(!f.offReply({id:10,type:'result',success:true,result:{}},10));
});
