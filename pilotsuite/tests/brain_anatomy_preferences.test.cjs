'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const sourceRoot=path.resolve(__dirname,'../../custom_components/pilotsuite_single_action');
const canonical=fs.readFileSync(path.join(sourceRoot,'brain_anatomy_preferences.js'),'utf8');
const packaged=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/app-panel/brain-anatomy-preferences-v1.js'),'utf8');
const slots=fs.readFileSync(path.join(sourceRoot,'brain_anatomy_slots.js'),'utf8');
const segments=JSON.parse(fs.readFileSync(path.join(sourceRoot,'brain-anatomy-segments-v1.json'),'utf8'));
const asModule=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const importModule=()=>import(asModule(canonical.replace('./brain-anatomy-slots-v1.js',asModule(slots))));
const overview={source:'complete-overview'},mini={source:'mini'},neutral={slot:null,color:segments[13].color,assigned:false};

function memory(){
 const raw=new Map(),writes=[];
 return {raw,writes,getItem:key=>raw.has(key)?raw.get(key):null,setItem:(key,value)=>{writes.push([key,value]);raw.set(key,value);}};
}
function serializedLocks(){
 const queues=new Map();
 return {request(key,options,callback){
  assert.deepEqual(options,{mode:'exclusive'});
  const next=(queues.get(key)||Promise.resolve()).then(()=>callback({name:key}));
  queues.set(key,next.catch(()=>{}));return next;
 }};
}
test('browser-local anatomical preferences persist immutable assignments and isolate actor/instance; fail neutral without safe save',async()=>{
 const {createBrowserAnatomyPreferences}=await importModule();
 assert.equal(packaged,canonical);
 const storage=memory(),locks=serializedLocks();let access=true;
 const base={storage,locks,actorId:'synthetic-actor-a',instanceId:'opaque-instance-1',segments,isCurrent:()=>access};
 const build=overrides=>createBrowserAnatomyPreferences({...base,...overrides});
 const first=build(),id='zone:opaque-z',other='area:opaque-a';
 assert.equal(first.load().status,'missing');
 assert.deepEqual(first.readSlot(id),{...neutral,preferenceStatus:'missing'});
 assert.equal((await first.reconcileCompleteRoster([id],mini)).status,'incomplete');
 assert.equal(storage.writes.length,0);
 assert.equal((await first.reconcileCompleteRoster([],overview)).status,'missing');
 assert.equal(storage.writes.length,0);
 const start=await first.reconcileCompleteRoster([id,other],overview);
 assert.equal(start.status,'ready');
 assert.deepEqual(start.record.assignments,[[other,0],[id,1]]);
 assert.equal(storage.writes.length,1);
 const [key,record]=storage.writes[0];
 assert.equal(key,'pilotsuite.brain-anatomy-slots.v1:synthetic-actor-a:opaque-instance-1');
 assert.equal(JSON.stringify(JSON.parse(record)),JSON.stringify(start.record));
 // New component/browser view in same storage restores exact identity after rename/removal.
 const reload=build();
 assert.deepEqual(reload.load().record,start.record);
 assert.equal((await reload.reconcileCompleteRoster([id],overview)).status,'ready');
 assert.equal(storage.writes.length,1,'no rewrite or recycled tombstone');
 assert.deepEqual(reload.readSlot(other),{slot:0,color:segments[0].color,assigned:true,preferenceStatus:'ready'});
 assert.equal((await reload.reconcileCompleteRoster(['zone:opaque-new'],mini)).status,'incomplete');
 assert.equal(storage.writes.length,1);
 // Two same-origin views serialize concurrent complete-roster additions.
 await Promise.all([build().reconcileCompleteRoster([id,'registry:new-a'],overview),
                    build().reconcileCompleteRoster([other,'zone:new-b'],overview)]);
 const after=reload.load();
 assert.equal(after.status,'ready');
 assert.deepEqual(after.record.assignments,[[other,0],['registry:new-a',2],['zone:new-b',3],[id,1]]);
 assert.equal(storage.writes.length,3);
 assert(Object.isFrozen(after.record)&&after.record.assignments.every(Object.isFrozen));
 // Per actor and per instance isolation; no key based on zone names or URLs.
 for(const scope of [{actorId:'synthetic-actor-b'},{instanceId:'opaque-instance-2'}]){
  const isolated=build(scope);
  assert.equal(isolated.load().status,'missing');
  assert.deepEqual(isolated.readSlot(id),{...neutral,preferenceStatus:'missing'});
  assert.equal((await isolated.reconcileCompleteRoster([id],overview)).status,'ready');
  assert.equal(isolated.readSlot(id).slot,0);
 }
 assert.equal(reload.readSlot(id).slot,1);
 const writes=storage.writes.length;
 // No Web Locks: preserve proven local record for read-only rendering.
 const readOnly=build({locks:null});
 assert.deepEqual(readOnly.readSlot(id),reload.readSlot(id));
 assert.equal((await readOnly.reconcileCompleteRoster(['zone:cannot-save'],overview)).status,'read-only');
 assert.equal(storage.writes.length,writes);
 const noLockNew=build({locks:null,instanceId:'opaque-no-lock'});
 assert.deepEqual(noLockNew.readSlot(id),{...neutral,preferenceStatus:'missing'});
 assert.equal((await noLockNew.reconcileCompleteRoster([id],overview)).status,'read-only');
 assert.equal(noLockNew.load().status,'missing');
 // Corrupt/null/wrong revision/oversized data must stay untouched and neutral.
 for(const invalid of ['null','{','{"schema":1,"meshRevision":"wrong","assignments":[]}', 'x'.repeat(4097)]){
  storage.raw.set(key,invalid);
  assert.equal(reload.load().status,'invalid');
  assert.deepEqual(reload.readSlot(id),{...neutral,preferenceStatus:'invalid'});
  assert.equal((await reload.reconcileCompleteRoster([id],overview)).status,'invalid');
  assert.equal(storage.raw.get(key),invalid);
 }
 assert.equal(storage.writes.length,writes);
 storage.raw.set(key,JSON.stringify(after.record));
 assert.equal((await reload.reconcileCompleteRoster([id,id],overview)).status,'invalid-roster');
 assert.equal(storage.writes.length,writes);
 // Session changes waiting for a lock, zero writes and neutral stale data.
 let enter;
 const delayed=build({locks:{request:(_key,_options,fn)=>new Promise(resolve=>{enter=()=>resolve(fn({}));})}});
 const waiting=delayed.reconcileCompleteRoster(['zone:late'],overview);
 access=false;enter();assert.equal((await waiting).status,'stale');
 assert.deepEqual(reload.readSlot(id),{...neutral,preferenceStatus:'stale'});
 assert.equal(storage.writes.length,writes);
 access=true;
 const unavailable=build({storage:{getItem(){throw Error('disabled');}}});
 assert.equal(unavailable.load().status,'unavailable');
 assert.deepEqual(unavailable.readSlot(id),{...neutral,preferenceStatus:'unavailable'});
 const invalidScope=build({actorId:'not opaque / token-shaped'});
 assert.equal(invalidScope.load().status,'stale');
 const unresolved=build({storage:{getItem(){return null;},setItem(){/* not persisted */}}});
 assert.equal((await unresolved.reconcileCompleteRoster([id],overview)).status,'uncertain');
 assert.equal(unresolved.load().status,'missing');
 let attempted=0;
 const uncertain=build({storage:{getItem(){return null;},setItem(){attempted++;throw Error('quota');}}});
 assert.equal((await uncertain.reconcileCompleteRoster([id],overview)).status,'uncertain');
 assert.equal(attempted,1,'no blind retry');
 // Same complete initial roster is deterministic in separate browser storage.
 const diverse=build({storage:memory()});
 assert.deepEqual((await diverse.reconcileCompleteRoster([other,id],overview)).record,start.record);
});
