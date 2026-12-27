'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),crypto=require('node:crypto');
// Extract only the real fixed source fixture gate, without launching a browser,
// altering any owner scope or fulfilling a single request.
const source=fs.readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
const start=source.indexOf('const currentMiniPinSource='),end=source.indexOf('// M6 read-only House overview:',start);assert(start>=0&&end>start);
const gate=vm.runInNewContext(source.slice(start,end)+';({currentMiniModules,currentMiniMeta,currentMiniGeometry,currentMiniOffer,currentMiniAudit})');
const {currentMiniModules,currentMiniMeta,currentMiniGeometry,currentMiniOffer:offer,currentMiniAudit:audit}=gate;
const slots='assets/app-panel/brain-anatomy-slots-v1.js',phase='mini',countKey=(p,k)=>p+'|'+k;
const filled=()=>new Map([...currentMiniModules.keys(),...currentMiniGeometry.keys(),currentMiniMeta].map(k=>[countKey(phase,k),1]));
test('current initial Mini admits one previously denied second exact immutable slots request, never a third',()=>{
 const raw=fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/app-panel/brain-anatomy-slots-v1.js'));
 const pin=currentMiniModules.get(slots);assert.equal(pin.bytes,3663);assert.equal(pin.sha256,'69ee0db199a50588bb38fbb0202d6939a5336ee4df85035a669159f78554f4e7');
 assert.equal(raw.length,pin.bytes);assert.equal(crypto.createHash('sha256').update(raw).digest('hex'),pin.sha256);
 const counts=new Map(),one=offer(slots,phase,counts);assert(one&&one.count===0&&one.pin===pin);counts.set(one.key,1);
 const two=offer(slots,phase,counts);assert(two&&two.count===1&&two.key===one.key&&two.pin===pin,'ACTUAL RED: exact second immutable slots GET denied before canvas');counts.set(two.key,2);
 assert.equal(offer(slots,phase,counts),null);assert.equal(offer(slots+'?other',phase,counts),null);
 for(const invalid of [-1,1.5,NaN,3]){counts.set(one.key,invalid);assert.equal(offer(slots,phase,counts),null);}
});
test('final current Mini asset audit accepts exactly one or two slots receipts, all others stay required exactly once',()=>{
 const counts=filled();assert(audit(counts,phase));counts.set(countKey(phase,slots),2);assert(audit(counts,phase),'ACTUAL RED: final exact doubled slots receipt must audit');
 for(const n of [0,3,-1,1.5]){counts.set(countKey(phase,slots),n);assert(!audit(counts,phase));}counts.set(countKey(phase,slots),2);
 for(const k of [...currentMiniModules.keys(),...currentMiniGeometry.keys()].filter(k=>k!==slots)){
  const key=countKey(phase,k);assert.equal(offer(k,phase,counts),null,k);counts.set(key,2);assert(!audit(counts,phase),k);counts.set(key,1);
 }
 counts.set(countKey(phase,slots+'?mixed'),1);assert(!audit(counts,phase));counts.delete(countKey(phase,slots+'?mixed'));
 counts.set(countKey(phase,currentMiniMeta),2);assert(audit(counts,phase));counts.set(countKey(phase,currentMiniMeta),3);assert(!audit(counts,phase));
});
test('slot limit remains confined to current initial Mini, all Full/return module admissions closed',()=>{
 for(const other of ['full-overview','full-zone','observation-return-mini','journey-select','stock-main-current-mini','unknown']){
  assert.equal(offer(slots,other,new Map()),null,other);
  for(const name of currentMiniModules.keys())assert.equal(offer(name,other,new Map()),null,other);
 }
 for(const other of ['full-overview','full-zone','observation-return-mini']){
  const counts=new Map([...currentMiniGeometry.keys(),currentMiniMeta].map(k=>[countKey(other,k),1]));assert(audit(counts,other));
  counts.set(countKey(other,slots),1);assert(!audit(counts,other));
 }
});
test('count-denial telemetry reflects the exact third request threshold without path or request data',()=>{
 const p=source.indexOf('const noteMiniDenial='),q=source.indexOf('failureContext=',p);assert(p>0&&q>p);
 const telemetry=vm.runInNewContext(source.slice(start,end)+';let miniDenial=null;const failureTelemetry=true,currentMiniCounts=new Map();'+source.slice(p,q)+';({noteMiniDenial,currentMiniCounts,read:()=>miniDenial})');
 telemetry.currentMiniCounts.set(countKey(phase,slots),2);telemetry.noteMiniDenial('scope',slots,phase);
 assert.deepEqual(JSON.parse(JSON.stringify(telemetry.read())),{kind:'slots-module',reason:'count',phase:'mini',count:2,limit:2});
});
