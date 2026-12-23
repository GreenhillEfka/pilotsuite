'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path');
const {once}=require('node:events');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
const assets={'/brain-anatomy-preferences-v1.js':'brain_anatomy_preferences.js','/brain-anatomy-slots-v1.js':'brain_anatomy_slots.js',
 '/brain-anatomy-segments-v1.json':'brain-anatomy-segments-v1.json'};
const fixture=`
 import {createBrowserAnatomyPreferences} from '/brain-anatomy-preferences-v1.js';
 const segments=await fetch('/brain-anatomy-segments-v1.json').then(r=>r.json());
 window.active=true;
 window.make=(actor='actor-test',instance='instance-test',lock=navigator.locks)=>createBrowserAnatomyPreferences({
  storage:localStorage,locks:lock,actorId:actor,instanceId:instance,segments,isCurrent:()=>window.active
 });
 window.preference=make();window.ready=true;
`;
const server=http.createServer(async(req,res)=>{
 try{
  res.setHeader('content-security-policy',"default-src 'self'");
  if(req.url==='/'){res.setHeader('content-type','text/html');return res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><script type="module" src="/fixture.js"></script>');}
  if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(fixture);}
  if(!Object.hasOwn(assets,req.url)){res.statusCode=404;return res.end();}
  res.setHeader('content-type',req.url.endsWith('.json')?'application/json':'text/javascript');res.end(await fs.readFile(path.join(source,assets[req.url])));
 }catch{res.statusCode=500;res.end();}
});
(async()=>{
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const url='http://127.0.0.1:'+server.address().port;
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [320,1280]){
   const context=await browser.newContext({viewport:{width,height:800}});
   const pages=await Promise.all([context.newPage(),context.newPage()]);
   for(const p of pages){await p.goto(url);await p.waitForFunction(()=>window.ready);}
   const [a,b]=pages;
   const supportsLocks=await a.evaluate(()=>typeof navigator.locks?.request==='function');
   assert.equal(await a.evaluate(()=>preference.load().status),'missing');
   assert.equal(await a.evaluate(async()=> (await preference.reconcileCompleteRoster(['zone:mini'],{source:'mini'})).status),'incomplete');
   if(supportsLocks){
    const first=await a.evaluate(()=>preference.reconcileCompleteRoster(['zone:z','area:a'],{source:'complete-overview'}));
    assert.deepEqual(first.record.assignments,[['area:a',0],['zone:z',1]]);
    await Promise.all([a.evaluate(()=>preference.reconcileCompleteRoster(['zone:z','registry:new'],{source:'complete-overview'})),
      b.evaluate(()=>preference.reconcileCompleteRoster(['area:a','zone:other'],{source:'complete-overview'}))]);
    const after=await a.evaluate(()=>preference.load());
    assert.equal(after.status,'ready');assert.equal(after.record.assignments.length,4);
    assert.deepEqual(after,await b.evaluate(()=>preference.load()));
    assert.deepEqual(after.record.assignments.filter(row=>['area:a','zone:z'].includes(row[0])),first.record.assignments);
    await b.reload();await b.waitForFunction(()=>window.ready);
    assert.deepEqual(await b.evaluate(()=>preference.load()),after);
    assert.equal(await b.evaluate(()=>preference.readSlot('zone:z').slot),1);
    assert.equal(await b.evaluate(()=>make('actor-other').readSlot('zone:z').assigned),false);
    assert.equal(await b.evaluate(()=>make('actor-test','instance-other').readSlot('zone:z').assigned),false);
    const locked=await b.evaluate(()=>make('actor-test','instance-test',null).reconcileCompleteRoster(['zone:unlocked'],{source:'complete-overview'}));
    assert.equal(locked.status,'read-only');assert.deepEqual(locked.record,after.record);
   }else{
    assert.equal(await a.evaluate(async()=> (await preference.reconcileCompleteRoster(['zone:z','area:a'],{source:'complete-overview'})).status),'read-only');
    assert.equal(await a.evaluate(()=>localStorage.length),0);
   }
   const key='pilotsuite.brain-anatomy-slots.v1:actor-test:instance-test';
   assert.equal(await b.evaluate(k=>{localStorage.setItem(k,'null');return preference.load().status;},key),'invalid');
   assert.equal(await b.evaluate(()=>preference.readSlot('zone:z').assigned),false);
   assert.equal(await b.evaluate(k=>localStorage.getItem(k),key),'null');
   assert.equal(await b.evaluate(()=>{window.active=false;return preference.load().status;}),'stale');
   console.log(width+': actual WebKit localStorage '+(supportsLocks?'and same-origin Web Locks':'read-only no-lock fallback')+', reload/invalid/scope behavior');
   await context.close();
  }
 }finally{await browser.close();server.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
