'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const [width,admin] of [[320,true],[1280,true],[320,false],[1280,false]]){
   const page=await browser.newPage({viewport:{width,height:900}});
   const origin='https://native-labels.test';
   await page.route(origin+'/**',req=>req.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
   await page.goto(origin+'/pilotsuite-zone');
   await page.addScriptTag({path:path.join(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
   await page.evaluate(admin=>{
    const panel=document.querySelector('ps-zone-action');window.calls=[];window.labelMode='ok';window.createMode='ok';
    const values=[{label_id:'room_office',name:'Arbeitsbereich'},
      {label_id:'kitchen_bright',name:'Küche Helligkeit'},
      {label_id:'escaped_text',name:'<script>Nur Text</script>'}];
    panel.hass={user:{id:'fixture',is_admin:admin},panels:{'pilotsuite-zone':{title:'PilotSuite'}},
     connection:Object.assign(new EventTarget(),{connected:true}),states:{},callWS:async req=>{
      window.calls.push(req);
      if(req.type.endsWith('/workspace'))return {zones:[{name:'Arbeitsbereich',anchor:'binary_sensor.office',state:'on'}]};
      if(req.type==='config/label_registry/list'&&admin){
       if(labelMode==='denied')throw Error('private fixture error');
       if(labelMode==='empty')return [];
       if(labelMode==='malformed')return [{label_id:'duplicate',name:'A'},{label_id:'duplicate',name:'B'}];
       if(labelMode==='late')return new Promise(resolve=>window.releaseLabels=()=>resolve(values));
       return values;
      }
      if(req.type==='config/label_registry/create'&&admin){
       if(createMode==='duplicate')throw Error('invalid_info duplicate');
       const created={label_id:'new_'+values.length,name:req.name};
       if(createMode==='late')return new Promise(resolve=>window.releaseCreate=()=>{values.push(created);resolve(created);});
       if(createMode!=='missing-readback')values.push(created);
       return created;
      }
      throw Error('unexpected');
     }};
   },admin);
   const panel=page.locator('ps-zone-action');
   const openEditor=async()=>{const branch=panel.locator('[data-ps-nav-branch="editor"]');if(!await branch.evaluate(el=>el.open))await branch.locator('summary').click();await branch.getByRole('button',{name:admin?'Labels verwalten':'Geräte verwalten',exact:true}).click();};
   await openEditor();
   const zoneEditor=panel.getByRole('heading',{name:admin?'Labelverwaltung':'Geräte verwalten',exact:true});await zoneEditor.waitFor();
   const read=panel.getByRole('button',{name:'Vorhandene HA-Labels lesen',exact:true});
   const fallback=panel.getByRole('link',{name:'Tags in Home Assistant verwalten',exact:true});
   assert.equal(await read.count(),admin?1:0);
   assert.equal(await fallback.count(),admin?1:0);
   const create=panel.getByRole('button',{name:'Label anlegen',exact:true});
   const save=panel.getByRole('button',{name:'Label speichern',exact:true});
   const name=panel.getByRole('textbox',{name:'Labelname',exact:true});
   assert.equal(await create.count(),admin?1:0);
   if(admin)assert.equal(await create.isDisabled(),true);
   assert.equal(await page.evaluate(()=>calls.filter(row=>row.type.startsWith('config/')).length),0);
   if(admin){
    const results=panel.getByRole('list',{name:'Vorhandene HA-Labels',exact:true});
    await read.click();await panel.getByText('3 HA-Labels gefunden.',{exact:true}).waitFor();
    assert.deepEqual(await results.getByRole('listitem').allTextContents(),['<script>Nur Text</script> · escaped_text','Arbeitsbereich · room_office','Küche Helligkeit · kitchen_bright']);
    assert.equal(await results.locator('script').count(),0);
    const query=panel.getByRole('searchbox',{name:'HA-Labels suchen',exact:true});
    const box=await query.boundingBox();assert(box.height>=44&&box.x>=0&&box.x+box.width<=width);
    await query.fill('kuche');assert.deepEqual(await results.getByRole('listitem').allTextContents(),['Küche Helligkeit · kitchen_bright']);
    await query.fill('room_office');assert.deepEqual(await results.getByRole('listitem').allTextContents(),['Arbeitsbereich · room_office']);
    await query.fill('no matching label');await panel.getByText('Keine passenden HA-Labels.',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>calls.filter(row=>row.type==='config/label_registry/list').length),1);
    await query.fill('');
    for(const mode of ['empty','denied','malformed']){
     await page.evaluate(mode=>window.labelMode=mode,mode);await read.click();
     await panel.getByText(mode==='empty'?'Keine HA-Labels im Register.':'HA-Labels hier nicht verfügbar. Das Home-Assistant-Register bleibt erreichbar.',{exact:true}).waitFor();
     assert.equal(await results.getByRole('listitem').count(),0);assert(await fallback.isVisible());
     assert.equal(await fallback.getAttribute('href'),'/config/labels');
    }
    await page.evaluate(()=>window.labelMode='late');await read.click();await page.waitForFunction(()=>typeof window.releaseLabels==='function');
    await panel.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'Habitus-Zonen',exact:true}).click();
    await page.evaluate(()=>window.releaseLabels());
    await panel.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
    assert.equal(await results.count(),0,'late response never resurrects the departed editor');
    await openEditor();
    await page.evaluate(()=>window.labelMode='ok');await read.click();await panel.getByText('3 HA-Labels gefunden.',{exact:true}).waitFor();
    const writes=()=>page.evaluate(()=>calls.filter(row=>row.type==='config/label_registry/create'));
    await create.click();
    for(const control of [name,save]){
     const bounds=await control.boundingBox();assert(bounds.height>=44&&bounds.x>=0&&bounds.x+bounds.width<=width);
    }
    await name.fill('   ');assert.equal(await save.isDisabled(),true);
    await name.fill('Nie speichern');await panel.getByRole('button',{name:'Abbrechen',exact:true}).click();
    assert.deepEqual(await writes(),[]);
    await create.click();await name.fill('Arbeitsbereich');await save.click();
    await panel.getByText('Dieses Label ist bereits im Home-Assistant-Register vorhanden.',{exact:true}).waitFor();
    assert.deepEqual(await writes(),[]);
    await name.fill('Neues Testlabel');await save.click();
    await panel.getByText('HA-Label angelegt: Neues Testlabel · new_3',{exact:true}).waitFor();
    assert.deepEqual(await writes(),[{type:'config/label_registry/create',name:'Neues Testlabel'}]);
    assert(await results.getByText('Neues Testlabel · new_3',{exact:true}).isVisible());
    assert.equal(await name.count(),0);
    for(const mode of ['duplicate','missing-readback']){
     await page.evaluate(mode=>window.createMode=mode,mode);
     await create.click();await name.fill(mode);await save.click();
     await panel.getByText('Labelanlage nicht bestätigt. Bitte Register erneut lesen und prüfen; nicht blind erneut speichern.',{exact:true}).waitFor();
     assert.equal(await create.isDisabled(),true);assert.equal(await results.getByRole('listitem').count(),0);
     assert.equal((await writes()).filter(row=>row.name===mode).length,1);
     await read.click();await panel.getByText('4 HA-Labels gefunden.',{exact:true}).waitFor();
    }
    await page.evaluate(()=>window.createMode='late');
    await create.click();await name.fill('Verspätet');await save.click();
    await page.waitForFunction(()=>typeof window.releaseCreate==='function');
    const beforeLeave=await page.evaluate(()=>calls.filter(row=>row.type==='config/label_registry/list').length);
    await panel.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'Habitus-Zonen',exact:true}).click();
    await page.evaluate(()=>window.releaseCreate());
    await panel.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>calls.filter(row=>row.type==='config/label_registry/list').length),beforeLeave);
    assert.equal(await results.count(),0);
    await openEditor();
    await read.click();await panel.getByText('5 HA-Labels gefunden.',{exact:true}).waitFor();
    await create.click();await name.fill('Nicht mehr berechtigt');
    const beforeLoss=(await writes()).length;
    await panel.evaluate(el=>{el.hass={...el.ha,user:{...el.ha.user,is_admin:false}};});
    assert.equal(await create.isDisabled(),true);assert.equal(await name.count(),0);
    assert.equal((await writes()).length,beforeLoss);
    assert.equal(await results.getByRole('listitem').count(),0,'live admin loss removes old label rows');
    assert.equal(await read.isDisabled(),true);assert.equal(await fallback.isVisible(),false);
   }
   assert(await page.evaluate(()=>calls.every(row=>['config/label_registry/list','config/label_registry/create'].includes(row.type)||row.type.endsWith('/workspace'))));
   console.log(width+': native admin='+admin+' in-panel label search and explicit create/readback, cancel, duplicate, stale and session checks');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
