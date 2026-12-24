const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium,webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const wk=process.env.PILOTSUITE_BROWSER_ENGINE==='webkit';
 const browser=await (wk?webkit:chromium).launch({executablePath:wk?process.env.PILOTSUITE_WEBKIT_PATH:process.env.PILOTSUITE_CHROMIUM});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.route('http://membership.test/',r=>r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
   for(const [route,file] of [['brain-v7.js','native_brain.js'],['brain-scene-v5.js','shared_brain_scene.js']])
    await page.route('http://membership.test/'+route,r=>r.fulfill({contentType:'text/javascript',
      path:path.join(__dirname,'../custom_components/pilotsuite_single_action',file)}));
   await page.goto('http://membership.test/');
   await page.addScriptTag({path:path.join(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
   await page.evaluate(()=>{
    const panel=document.querySelector('ps-zone-action');
    const connection=Object.assign(new EventTarget(),{connected:true});
    const anchor='binary_sensor.test_zone', other='binary_sensor.other_zone';
    const entities={ [anchor]:{labels:['habitus_zone','native_zone']},[other]:{labels:['habitus_zone','other_zone']},
      'light.known':{labels:['native_zone']},'light.new':{labels:['energy']},'light.other':{labels:['other_zone']}};
    const labels={native_zone:'Testzone',energy:'Energie',other_zone:'Andere Zone',reading:'Leselicht'};
    let current=entities;
    window.receipts=[];
    const hass={connection,entities,states:{},user:{id:'fixture',is_admin:true},callWS:async req=>{
     const op=req.type.split('/').pop();
     window.receipts.push([op,req.action,req.entity,req.anchor,req.include_device_scope===true,req.include_rule_parameters===true]);
     if(op==='brain_topology')return {rules:[]};
     if(op==='workspace'&&req.anchor){
      const ids=req.anchor===anchor?['light.known',...(current['light.new'].labels.includes('native_zone')?['light.new']:[])]:['light.other'];
      const names={'light.known':'Bekannte Lampe','light.new':'Neue Küchenlampe','light.other':'Lampe anderer Zone'};
      return {zone:req.anchor===anchor?'Testzone':'Andere Zone',presence:'unknown',
       device_scope:{entity_labels:Object.fromEntries(ids.map(id=>[id,current[id].labels.map(label=>labels[label]||label).sort((a,b)=>a.localeCompare(b,'de'))]))},
       members:ids.map(entity=>({entity,name:names[entity]})),
       label_membership:{items:ids.map(entity=>({entity,label_ids:[req.anchor===anchor?'native_zone':'other_zone']})),truncated:false},
      zone_membership_review:{schema:'pilotsuite/zone-membership-review/1',anchor,
       candidates:[...Array.from({length:400},(_,i)=>({entity:'sensor.other_'+i,name:'Anderer Sensor '+i})),{entity:'light.new',name:'Neue Küchenlampe',labels:[{id:'energy',name:'Energie'}]},{entity:'light.other',name:'Lampe anderer Zone',labels:[{id:'flur',name:'Flurbereich'}]}],truncated:true,
       suggestions:[{entity:'light.new',name:'Neue Küchenlampe',reason:'Gerät trägt das Zonen-Tag'}]}};
     }
     if(op==='workspace')return {zones:[{anchor,name:'Testzone',state:'on'},{anchor:other,name:'Andere Zone',state:'off'}]};
     if(op!=='zone_label_membership')throw Error('unexpected '+op);
     if(req.anchor!==anchor||req.entity!=='light.new')throw Error('scope');
     const row={anchor,entity:req.entity,label:'native_zone',present:current['light.new'].labels.includes('native_zone'),revision:'reviewed'};
     if(req.action==='inspect')return row;
     if(req.action==='preview'&&req.present===true&&req.revision===row.revision)return {...row,desired:true,preview:'once'};
     if(req.action==='save'&&req.preview==='once'&&req.revision===row.revision&&req.present===true){
      window.registryChange('light.new',['native_zone','energy']);
      return {...row,present:true,revision:'next'};
     }
     throw Error('unapproved');
    }};
    window.registryChange=(id,value)=>{
      current={...current,[id]:{labels:value}};
      panel.hass={...hass,entities:current};
    };
    window.openZone=()=>{panel.anchor=anchor;panel.showWorkspace();};
    window.openBrain=()=>panel.showNativeBrain(anchor);
    panel.hass=hass;
    window.openZone();
   });
   await page.getByRole('button',{name:'Einstellungen dieser Zone',exact:true}).press('Enter');
   await page.getByText('Zone: Testzone · Entitäten, Tags und vorhandene Lichtautomatik.',{exact:true}).waitFor();
   const group=page.locator('[data-ps-section="zone-membership"]').or(page.getByRole('heading',{name:'Entitäten und Zonen-Tags',exact:true}));
   await group.first().waitFor();
   await page.getByText('Zugeordnete Entitäten · 1',{exact:true}).press('Enter');
   await page.getByText('Bekannte Lampe · light.known',{exact:true}).waitFor();
   const input=page.getByRole('textbox',{name:'Entität hinzufügen oder Tag-Zuordnung ändern'});
   const filter=page.getByRole('combobox',{name:'Nach vorhandenem HA-Tag filtern'});
   assert.ok(await filter.isVisible(),'existing native tags and entity search are immediately discoverable');
   const search=page.getByRole('searchbox',{name:'Name oder Entitäts-ID'});
   assert.ok(await search.isVisible());
   const membership=page.getByRole('combobox',{name:'Zuordnung zur Zone'});
   for(const control of [search,filter,membership]){
    const box=await control.boundingBox();
    assert.ok(box.height>=44&&box.x>=0&&box.x+box.width<=width,'tag/search controls fit and are touch-size');
   }
   await membership.selectOption('new');
   await search.fill('Bekannte Lampe');
   assert.equal(await page.getByRole('button',{name:'Bekannte Lampe · light.known',exact:true}).count(),0);
   await search.fill('Neue Küchenlampe');
   // The unassigned candidate is beyond the old frontend-only 256 limit.
   await page.getByRole('button',{name:'Neue Küchenlampe · light.new',exact:true}).waitFor();
   await page.getByText(/Die Serverliste ist begrenzt/).waitFor();
   await membership.selectOption('existing');
   assert.equal(await page.getByRole('button',{name:'Neue Küchenlampe · light.new',exact:true}).count(),0);
   await membership.selectOption('new');
   await search.fill('');
   await filter.selectOption({label:'Energie'});
   await page.getByRole('button',{name:'Neue Küchenlampe · light.new',exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Lampe anderer Zone · light.other',exact:true}).count(),0);
   assert.equal(await page.evaluate(()=>window.receipts.filter(r=>r[0]==='zone_label_membership').length),0);
   await filter.selectOption('');
   await search.fill('anderer Zone');
   await page.getByRole('button',{name:'Lampe anderer Zone · light.other',exact:true}).waitFor();
   await search.fill('Neue Küchenlampe');
   await page.getByRole('button',{name:'Neue Küchenlampe · light.new',exact:true}).press('Enter');
   assert.equal(await input.inputValue(),'light.new');
   await page.getByText('Entität nach Namen oder Tag suchen',{exact:true}).press('Enter');
   await page.getByText('Zuordnungsvorschläge prüfen',{exact:true}).press('Enter');
   await page.getByText('Gerät trägt das Zonen-Tag',{exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Lampe anderer Zone · light.other',exact:true}).count(),0);
   await page.getByRole('button',{name:'Neue Küchenlampe · light.new',exact:true}).press('Enter');
   assert.equal(await input.inputValue(),'light.new');
   assert.equal(await page.evaluate(()=>window.receipts.filter(r=>r[0]==='zone_label_membership').length),0);
   const inspect=page.getByRole('button',{name:'Native Tag-Zuordnung prüfen'});
   assert.ok(await inspect.evaluate(el=>el.getRootNode().activeElement===el),'manual inspect remains an explicit focused step');
   await inspect.press('Enter');
   await page.getByRole('button',{name:'Hinzufügen vorbereiten'}).press('Enter');
   await page.getByText('Vorschau: light.new · direkten Tag native_zone hinzufügen. Andere Tags und Geräte-Zuordnungen bleiben erhalten.',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>window.receipts.filter(r=>r[1]==='save').length),0);
   await page.getByRole('button',{name:'Abbrechen',exact:true}).press('Enter');
   assert.equal(await page.evaluate(()=>window.receipts.filter(r=>r[1]==='save').length),0);
   await inspect.press('Enter');
   await page.getByRole('button',{name:'Hinzufügen vorbereiten'}).press('Enter');
   await page.getByRole('button',{name:'Tag-Änderung in Home Assistant speichern'}).press('Enter');
   await page.getByText('Speicherung nicht bestätigt. Bitte native Zuordnung erneut prüfen.',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>window.receipts.filter(r=>r[1]==='save').length),1);
   assert.equal(await page.getByRole('button',{name:'Tag-Änderung in Home Assistant speichern'}).count(),0);
   await inspect.press('Enter');await page.getByText('light.new · native_zone ist zugeordnet.',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>window.receipts.filter(r=>r[1]==='save').length),1);
   await page.evaluate(()=>window.openZone());
   await page.getByText('Anwesenheit unbekannt. Bedienung erst nach aktueller Bestätigung.',{exact:true}).waitFor();
   // An open modern zone hydrates its Mini-Brain once with an additional
   // scoped device projection. Count the two request shapes independently:
   // polling for the transient aggregate +1 raced the automatic Mini read.
   const scopedReads=()=>page.evaluate(()=>window.receipts.filter(r=>r[0]==='workspace'&&r[3]==='binary_sensor.test_zone').map(r=>r.slice(4)));
   const miniStatus=page.locator('[data-ps-mini-brain] > [role="status"]');
   await miniStatus.filter({hasText:/^Zonenstruktur und aktuelle Entitäten/}).waitFor();
   const before=await scopedReads();
   await page.evaluate(async()=>{window.registryChange('light.other',['other_zone','reading']);await new Promise(r=>setTimeout(r,350));});
   assert.deepEqual(await scopedReads(),before,'foreign label changes do not reload this zone');
   await page.evaluate(()=>window.registryChange('light.new',['native_zone','reading']));
   await page.waitForFunction(count=>window.receipts.filter(r=>r[0]==='workspace'&&r[3]==='binary_sensor.test_zone'&&!r[4]).length===count+1,before.filter(r=>!r[0]).length);
   await miniStatus.filter({hasText:/^Zonenstruktur und aktuelle Entitäten/}).waitFor();
   assert.deepEqual((await scopedReads()).slice(before.length),[[false,false],[true,true]],'one selected-zone reload plus exactly one automatic scoped Mini projection');
   assert.equal(await page.evaluate(()=>window.receipts.filter(r=>r[0]==='workspace'&&r[3]==='binary_sensor.other_zone').length),0);
   await page.evaluate(()=>window.openBrain());
   const tags=page.getByRole('checkbox',{name:'Tags anzeigen'});
   await tags.check();
   const tagList=page.locator('.brain-index');
   if(await tagList.getAttribute('open')===null)await tagList.locator('summary').press('Enter');
   await page.getByText('Tags: Leselicht, Testzone',{exact:true}).waitFor({timeout:8000});
   assert.equal(await page.getByText(/Tags:.*Energie|Tags:.*Andere Zone/).count(),0);
   assert.equal(await page.evaluate(()=>window.receipts.filter(r=>r[0]==='zone_label_membership'&&r[1]==='save').length),1);
   assert.equal(await page.evaluate(()=>window.receipts.some(r=>/action|command|actuate/.test(r[0]))),false);
   console.log(width+': Settings save → scoped native registry refresh → optional Brain tags');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
