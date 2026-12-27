'use strict';
// Pure direct App prerequisite: observed closed anchor gaps only. These are
// synthetic Recorder rows; no authentication, transport, write or live proof.
const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path');
const modulePromise=import('data:text/javascript;base64,'+fs.readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/legacy-zone-history.js')).toString('base64'));
const anchor='binary_sensor.demo',helper='input_number.demo',start=Date.UTC(2026,0,1),end=start+7200000;
const scope=Object.freeze({anchor,anchorClass:'presence'}),at=minutes=>new Date(start+minutes*60000).toISOString();
const basis=(grid=[5,30,1],minutes=10,extra={})=>Object.freeze({helper,minutes,grid:Object.freeze(grid),reported:at(-1),...extra});
const row=(minute,state,{changed=minute,entity=anchor,attrs={device_class:'presence'}}={})=>({entity_id:entity,state,last_updated:at(minute),last_changed:at(changed),attributes:attrs,context:{user_id:'not-returned'}});
const compact=(minute,state,changed=minute,attrs={device_class:'presence'})=>({s:state,lu:(start+minute*60000)/1000,...(changed===minute?{}:{lc:(start+changed*60000)/1000}),a:attrs});
const source=[row(-1,'on'),row(1,'off'),row(9,'on'),row(12,'off'),row(23,'on'),row(25,'off'),row(38,'on')];
const covered=r=>r.variants.map(x=>x.covered);
const projection=async()=>{const j=await modulePromise;assert.equal(typeof j.projectSelectedStockAfterrunGaps,'function');return j.projectSelectedStockAfterrunGaps;};

test('direct observed gaps matches existing native five-offset example and respects exact grid',async()=>{
 const p=await projection(),r=p({[anchor]:source},scope,start,end,basis(),11);
 assert(r);assert.equal(r.schema,'pilotsuite/afterrun-observed-gaps/1');assert.equal(r.source,'ha_recorder');
 assert.equal(r.observed,3);assert.equal(r.gaps,0);assert.equal(r.initial_sample,true);
 assert.deepEqual(covered(r),[1,1,1,2,2]);assert.deepEqual(r.selected,{minutes:11,eligible:true,covered:2});
 assert.deepEqual(r.grid,[5,30,1]);assert.equal(r.start,at(0));assert.equal(r.end,at(120));
 assert.equal(r.historicalIdentity,'not-established');assert.equal(r.fullCoverage,false);assert.equal(r.loadedRule,'not-established');
 assert(Object.isFrozen(r)&&Object.isFrozen(r.grid)&&Object.isFrozen(r.variants)&&r.variants.every(Object.isFrozen)&&Object.isFrozen(r.selected));
 for(const field of ['score','recommendation','timer','quality','energy','replay','raw','history'])assert(!Object.hasOwn(r,field));
 assert(!JSON.stringify(r).includes('not-returned'));
 const restricted=p({[anchor]:source},scope,start,end,basis([8,12,2]),12);assert.deepEqual(covered(restricted),[1,null,1,null,2]);
 const stock=p({[anchor]:[compact(-1,'on'),compact(1,'off'),compact(9,'on'),compact(12,'off'),compact(23,'on'),compact(25,'off'),compact(38,'on')]},scope,start,end,basis(),11);
 assert.deepEqual(stock,r);
});

test('unknown/restored/duplicate interrupts, open end and absent start are not observed returns',async()=>{
 const p=await projection(),rows=[row(0,'off'),row(3,'on'),row(4,'off'),row(6,'unknown'),row(7,'on'),row(8,'off'),
  row(10,'on',{attrs:{device_class:'presence',restored:true}}),row(12,'on'),row(13,'off'),row(15,'on'),row(15,'off'),row(16,'on'),
  row(20,'off'),row(21,'off',{changed:20}),row(29,'on'),row(30,'off')];
 const r=p({[anchor]:rows},scope,start,end,basis(),11);assert(r);assert.equal(r.observed,1);assert.equal(r.gaps,3);assert.equal(r.initial_sample,true);assert.deepEqual(covered(r),[0,1,1,1,1]);
 for(const data of [{}, {[anchor]:[]}, {[anchor]:[row(2,'off'),row(3,'on')]}, {[anchor]:[row(0,'on'),row(1,'off'),row(120,'on')]}]){
  const r=p(data,scope,start,end,basis(),11);assert(r);assert.equal(r.observed,0);assert(covered(r).every(x=>x===null));
 }
 assert.equal(p({[anchor]:[row(2,'off'),row(3,'on')]},scope,start,end,basis(),11).initial_sample,false);
});

test('same-state changed timestamp breaks interval; an attribute-only update preserves it',async()=>{
 const p=await projection();for(const changed of [1,3]){
  const rows=[row(-1,'on'),row(1,'off'),row(3,'off',{changed}),row(9,'on'),row(12,'off'),row(23,'on')];
  const r=p({[anchor]:rows},scope,start,end,basis(),11);assert.equal(r.observed,changed===1?2:1);assert.equal(r.gaps,changed===1?0:1);assert.equal(r.variants[2].covered,changed===1?1:0);
 }
 const r=p({[anchor]:[row(-1,'on'),row(1,'on',{changed:1}),row(3,'off'),row(9,'on')]},scope,start,end,basis(),11);
 assert.deepEqual([r.observed,r.gaps],[1,1]);
 const wrongClass=p({[anchor]:[row(-1,'on'),row(1,'off'),row(9,'on',{attrs:{device_class:'motion'}})]},scope,start,end,basis(),11);
 assert.equal(wrongClass.observed,0);assert.equal(wrongClass.gaps,1);
});

test('reject foreign data, invalid clock and current basis without invoking an accessor',async()=>{
 const p=await projection(),raw={[anchor]:source};
 for(const data of [{...raw,'binary_sensor.foreign':[]}, {[anchor]:[row(2,'on'),row(1,'off')]},
  {[anchor]:[row(1,'on',{entity:'binary_sensor.foreign'})]}, {[anchor]:[row(1,'on',{changed:2})]}, {[anchor]:[row(121,'on')]},
  {[anchor]:Array.from({length:1501},()=>row(1,'on'))}, {[anchor]:[{...row(1,'on'),s:'on'}]}, {[anchor]:[Object.create(row(1,'on'))]}])
  assert.equal(p(data,scope,start,end,basis(),11),null);
 const missingId=row(1,'on');delete missingId.entity_id;assert.equal(p({[anchor]:[missingId]},scope,start,end,basis(),11),null);
 const getter={};Object.defineProperty(getter,anchor,{enumerable:true,get(){assert.fail('never invoke raw accessor');}});
 assert.equal(p(getter,scope,start,end,basis(),11),null);
 const malformed=row(1,'on');Object.defineProperty(malformed,'last_changed',{enumerable:true,get(){assert.fail('never invoke row accessor');}});
 assert.equal(p({[anchor]:[malformed]},scope,start,end,basis(),11),null);
 const sparse=[];sparse[1]=row(1,'on');assert.equal(p({[anchor]:sparse},scope,start,end,basis(),11),null);
 const malformedGrid=[5,30,1];Object.defineProperty(malformedGrid,'1',{enumerable:true,get(){assert.fail('never invoke grid accessor');}});
 assert.equal(p(raw,scope,start,end,basis(malformedGrid),11),null);
 for(const candidate of [4,31,10.5,'10',undefined])assert.equal(p(raw,scope,start,end,basis(),candidate),null);
 for(const bad of [basis([5,30,0]),basis([5,30,2]),basis([5,30,1],31),basis([5,30,1],10,{reported:'bad'}),basis([5,30,1],10,{reported:at(121)}),basis([5,30,1],10,{helper:'sensor.demo'}),{...basis()}])assert.equal(p(raw,scope,start,end,bad,11),null);
 assert.equal(p(raw,scope,start,end,basis([8,12,2]),11),null);
 assert.equal(p(raw,{...scope},start,end,basis(),11),null);
 assert.equal(p(raw,Object.freeze({anchor,anchorClass:'motion'}),start,end,basis(),11),null);
 assert.equal(p(raw,scope,start,end+1,basis(),11),null);
});

test('exact microsecond threshold and exclusive cutoff, no rounding a return into threshold',async()=>{
 const p=await projection(),oneLate=row(12,'on');oneLate.last_updated=oneLate.last_changed='2026-01-01T00:12:00.000001Z';
 const r=p({[anchor]:[row(-1,'on'),row(1,'off'),row(6,'on'),row(7,'off'),oneLate,row(119,'off'),row(120,'on')]},scope,start,end,basis([5,30,1],5),6);
 assert.equal(r.observed,2);assert.deepEqual(covered(r),[null,null,1,2,2]);
 assert.equal(r.selected.covered,2);
 const compactLate=compact(12,'on');compactLate.lu+=0.000001;
 const wire=p({[anchor]:[compact(-1,'on'),compact(1,'off'),compact(6,'on'),compact(7,'off'),compactLate,compact(119,'off'),compact(120,'on')]},scope,start,end,basis([5,30,1],5),6);
 assert.deepEqual(wire,r);
});

test('no inherited scope getter is consulted, including missing own field',async()=>{
 const p=await projection(),raw={[anchor]:source};let anchorReads=0;
 const sp=Object.create(null);Object.defineProperty(sp,'anchor',{enumerable:true,get(){anchorReads++;return anchor;}});
 const forgedScope=Object.freeze(Object.assign(Object.create(sp),{anchorClass:'presence'}));
 assert.equal(p(raw,forgedScope,start,end,basis(),11),null);assert.equal(anchorReads,0);
});

test('no inherited helper getter is consulted, including missing own field',async()=>{
 const p=await projection(),raw={[anchor]:source};let helperReads=0;
 const bp=Object.create(null);Object.defineProperty(bp,'helper',{enumerable:true,get(){helperReads++;return helper;}});
 const forgedBasis=Object.freeze(Object.assign(Object.create(bp),{minutes:10,grid:Object.freeze([5,30,1]),reported:at(-1)}));
 assert.equal(p(raw,scope,start,end,forgedBasis,11),null);assert.equal(helperReads,0);
});

test('inherited series iterator cannot fabricate history or run; absent own samples remain empty',async()=>{
 const p=await projection();let iterations=0;
 const proto=Object.create(Array.prototype,{[Symbol.iterator]:{value:function*(){iterations++;yield* source;}}});
 const empty=[];Object.setPrototypeOf(empty,proto);
 const r=p({[anchor]:empty},scope,start,end,basis(),11);assert(r);assert.equal(iterations,0);assert.equal(r.observed,0);assert.equal(r.initial_sample,false);
 const own=[row(-1,'on'),row(1,'off'),row(9,'on')];Object.setPrototypeOf(own,proto);
 const a=p({[anchor]:own},scope,start,end,basis(),11);assert(a);assert.equal(iterations,0);assert.equal(a.observed,1);
});

test('grid is copied by exact own numeric indexes, never inherited iterator or every',async()=>{
 const p=await projection();let iterations=0,everyCalls=0;
 const proto=Object.create(Array.prototype,{[Symbol.iterator]:{value:function*(){iterations++;yield 8;yield 12;yield 2;}},
  every:{value:function(){everyCalls++;return true;}}});
 const grid=[5,30,1];Object.setPrototypeOf(grid,proto);
 const r=p({[anchor]:source},scope,start,end,basis(grid),11);assert(r);assert.equal(iterations,0);assert.equal(everyCalls,0);assert.deepEqual(r.grid,[5,30,1]);assert.equal(r.selected.covered,2);
});
