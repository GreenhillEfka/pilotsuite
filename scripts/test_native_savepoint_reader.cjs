'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');

(async()=>{
 const file=path.join(__dirname,'../custom_components/pilotsuite_single_action/native_savepoint_reader.js');
 const {createSavepointReader}=await import('data:text/javascript;base64,'+fs.readFileSync(file).toString('base64'));
 const slug='0d79c5e8_pilotsuite',root='/api/hassio_ingress/'+ 'a'.repeat(43)+'/';
 const connection={};
 let actor={admin:true,id:'a'.repeat(32),connection};
 let info={slug,state:'started',root};
 let calls=0,resolves=0,contentType='application/json',onPayload,status=200;
 const value={status:'available',count:1,unreadable_count:0,latest_at:'2026-12-21T18:00:00Z',actor_bound:true};
 const read=createSavepointReader({currentActor:()=>actor,
   resolveAuthorizedRoot:async name=>{resolves++;assert.equal(name,slug);return info;},
   fetchLocal:async (url,options)=>{
     calls++;
     assert.equal(url,root+'api/v1/maintenance/savepoint-summary');
     assert.deepEqual(options,{method:'GET',credentials:'same-origin',redirect:'error',cache:'no-store',headers:{'X-PilotSuite-Expected-Actor':'a'.repeat(32)}});
     return {ok:status===200,headers:new Map([['content-type',contentType]]),json:async()=>{
       if(onPayload)onPayload();
       return value;
     }};
   }});
 assert.deepEqual(await read(),{status:'available',count:1,unreadable_count:0,latest_at:value.latest_at});
 value.actor_bound=false;assert.deepEqual(await read(),{status:'unavailable'});
 value.actor_bound=true;value.actor_id='not allowed';assert.deepEqual(await read(),{status:'unavailable'});delete value.actor_id;
 for(const bad of [{root:'https://example.com/api/hassio_ingress/'+ 'a'.repeat(43)},
                   {root:root+'../'}, {slug:'other'}, {state:'stopped'}]){
   info={slug,state:'started',root,...bad};
   assert.deepEqual(await read(),{status:'unavailable'});
 }
 assert.equal(calls,3);
 actor={admin:false,id:'viewer',connection};
 const prior=resolves;
 assert.deepEqual(await read(),{status:'unavailable'});
 assert.equal(resolves,prior);
 info={slug,state:'started',root};
 actor={admin:true,id:'a'.repeat(32),connection};
 status=404;
 onPayload=()=>{throw Error('An unavailable endpoint must not be interpreted as metadata');};
 assert.deepEqual(await read(),{status:'unavailable'});
 status=200;
 contentType='text/html';
 assert.deepEqual(await read(),{status:'unavailable'});
 contentType='application/json';
 onPayload=()=>{actor={admin:false,id:'viewer',connection};};
 assert.deepEqual(await read(),{status:'unavailable'});
 console.log('PASS fixed same-origin read only, denied source and role change discard result');
})().catch(err=>{console.error(err);process.exitCode=1;});
