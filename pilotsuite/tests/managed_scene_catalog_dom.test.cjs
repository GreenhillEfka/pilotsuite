const {readFileSync}=require('node:fs'),{join}=require('node:path'),{test}=require('node:test');
const assert=require('node:assert/strict');
const bytes=readFileSync(join(__dirname,'../../custom_components/pilotsuite_single_action/managed_scene_catalog.js'));
const modulePromise=import('data:text/javascript;base64,'+bytes.toString('base64'));
const doc={createElement(tag){return {tag,ownerDocument:doc,children:[],dataset:{},textContent:'',
  setAttribute(){},append(...nodes){this.children.push(...nodes)}};}};
const flat=node=>[node,...node.children.flatMap(flat)];
const anchor='binary_sensor.work',actor='fixture-user';
const row={uid:'pilotsuite_'+'a'.repeat(32),zone:anchor,entity:'scene.fixture',name:'<b>Leselicht</b>'};
const twin={...row,uid:'pilotsuite_'+'b'.repeat(32),entity:'scene.fixture_twin'};
const payload={schema:'pilotsuite/managed-scene-catalog/1',authorized:true,actor,anchor,status:'available',rows:[twin,row]};
test('literal names and unique IDs, no activator, existing scenes not duplicated',async()=>{
  const {mountManagedSceneCatalog}=await modulePromise;
  const host=doc.createElement('main');
  assert.ok(mountManagedSceneCatalog(host,{payload,anchor,actor,existingEntities:['scene.fixture_twin']}));
  assert.deepEqual(flat(host).filter(n=>n.tag==='li').map(n=>[n.dataset.managedSceneUid,n.textContent]),[[row.uid,row.name]]);
  assert.equal(flat(host).some(n=>['button','a','form','b'].includes(n.tag)),false);
  const both=doc.createElement('main');mountManagedSceneCatalog(both,{payload,anchor,actor});
  assert.deepEqual(flat(both).filter(n=>n.tag==='li').map(n=>n.dataset.managedSceneUid),[row.uid,twin.uid]);
});
test('wrong actor absent, cross-zone row or duplicate denied',async()=>{
  const {mountManagedSceneCatalog}=await modulePromise;
  const host=doc.createElement('main');
  assert.equal(mountManagedSceneCatalog(host,{payload,anchor,actor:'foreign'}),null);
  assert.equal(mountManagedSceneCatalog(host,{payload:{...payload,authorized:false},anchor,actor}),null);
  assert.equal(host.children.length,0);
  for(const rows of [[row,row],[row,{...twin,zone:'binary_sensor.foreign'}]]){
    const sub=doc.createElement('main');
    mountManagedSceneCatalog(sub,{payload:{...payload,rows},anchor,actor});
    assert.equal(flat(sub).filter(n=>n.tag==='li').length,0);
    assert.ok(flat(sub).some(n=>/nicht eindeutig gelesen/.test(n.textContent)));
  }
});
test('fenced metadata shows exact stored revision, no control, invalid or foreign hidden',async()=>{
  const {mountManagedSceneCatalog}=await modulePromise;
  const recovery={...payload,status:'recovery_required',recovery:[
    {...row,previousRevision:1,pendingRevision:2,storedRevision:1},
    {...twin,previousRevision:7,pendingRevision:8,storedRevision:8}]};
  const host=doc.createElement('main');
  assert.ok(mountManagedSceneCatalog(host,{payload:recovery,anchor,actor,existingEntities:[row.entity]}));
  const lis=flat(host).filter(n=>n.tag==='li');
  assert.equal(lis.length,2);
  assert.match(lis[0].textContent,/Gespeicherte Revision 1.*nicht gespeichert/);
  assert.match(lis[1].textContent,/Gespeicherte Revision 8.*Ausführung nicht freigegeben/);
  assert.equal(flat(host).some(n=>['button','a','form','b'].includes(n.tag)),false);
  for(const payload of [{...recovery,actor:'foreign'},{...recovery,recovery:[{...recovery.recovery[0],storedRevision:3}]},
    {...recovery,recovery:[{...recovery.recovery[0],zone:'binary_sensor.foreign'}]},
    {...recovery,recovery:[recovery.recovery[0],recovery.recovery[0]]}]){
    const sub=doc.createElement('main');
    assert.equal(mountManagedSceneCatalog(sub,{payload,anchor,actor}),null);
    assert.equal(sub.children.length,0);
  }
});
