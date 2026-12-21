'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
  const text=await fs.readFile(path.join(__dirname,'../custom_components/pilotsuite_single_action/zone_scene_save.js'));
  const {makeSceneSaver}=await import('data:text/javascript;base64,'+text.toString('base64'));
  const rows=[{entity:'light.desk',state:{state:'off'}}];
  const input={anchor:'work',name:'Stimmung',rows,selected:['light.desk'],confirmed:true};
  const calls=[];
  let stored, fresh=rows, admin=true, backed=true, fail=false, ignore=false;
  const hass={get user(){return {is_admin:admin}},callApi:async(method,url,body)=>{
    calls.push({method,url,body});
    if(method==='POST'){
      if(!ignore)stored=structuredClone(body);
      if(fail)throw Error('transport');
      return {result:'ok'};
    }
    if(!stored)throw {status_code:404,body:{message:'Resource not found'}};
    return stored;
  }};
  const save=makeSceneSaver({hass,newId:()=> 'a'.repeat(32),
    verifyBackup:async()=>({verified:backed}),readPreview:async anchor=>({anchor,rows:fresh})});
  admin=false;
  assert.equal((await save(input)).status,'unavailable');
  assert.equal(calls.length,0);
  admin=true;
  assert.equal((await save({...input,confirmed:false})).status,'unavailable');
  backed=false;
  assert.equal((await save(input)).status,'backup_missing');
  for(const backup of [
    async()=>({verified:'true'}),
    async()=>{throw Error('backup interrupted');},
  ]){
    let previewReads=0;
    const guardedSave=makeSceneSaver({hass,newId:()=> 'c'.repeat(32),verifyBackup:backup,
      readPreview:async anchor=>{previewReads++;return {anchor,rows};}});
    const previousPosts=calls.filter(c=>c.method==='POST').length;
    assert.ok(['backup_missing','unavailable'].includes((await guardedSave(input)).status));
    assert.equal(previewReads,0);
    assert.equal(calls.filter(c=>c.method==='POST').length,previousPosts);
  }
  backed=true;fresh=[];
  assert.equal((await save(input)).status,'changed');
  assert.equal(calls.filter(c=>c.method==='POST').length,0);
  fresh=rows;
  let finishPreview;
  const waitingPreview=new Promise(resolve=>{finishPreview=resolve;});
  let previewReached;
  const previewStarted=new Promise(resolve=>{previewReached=resolve;});
  const saveWithWait=makeSceneSaver({hass,newId:()=> 'b'.repeat(32),
    verifyBackup:async()=>({verified:true}),readPreview:async anchor=>{
      previewReached();
      await waitingPreview;
      return {anchor,rows};
    }});
  const pendingSave=saveWithWait(input);
  await previewStarted;
  assert.equal((await saveWithWait(input)).status,'busy');
  admin=false;
  finishPreview();
  assert.equal((await pendingSave).status,'unavailable');
  assert.equal(calls.filter(c=>c.method==='POST').length,0);
  admin=true;fail=true;
  assert.equal((await save(input)).status,'saved_loading_unconfirmed');
  assert.deepEqual(stored.entities,{'light.desk':{state:'off'}});
  assert.equal((await save(input)).status,'id_in_use');
  assert.equal(calls.filter(c=>c.method==='POST').length,1);
  stored=null;ignore=true;
  assert.equal((await save(input)).status,'unconfirmed');
  assert.equal(calls.filter(c=>c.method==='POST').length,2);
  assert.ok(calls.every(c=>/^config\/scene\/config\/pilotsuite_[a-f0-9]{32}$/.test(c.url)));
  console.log('Synthetic native API: admin, explicit confirmation, backup, freshness, pending, permission loss, collision, one POST, persistent readback; no actuation');
})().catch(err=>{console.error(err);process.exitCode=1;});
