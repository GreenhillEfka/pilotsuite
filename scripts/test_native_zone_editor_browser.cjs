'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const contextOnly=process.argv.includes('--labels-context-only');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const [width,admin] of [[1280,true],[320,true],[320,false]]){
   if(contextOnly&&(!admin||process.env.PS_NATIVE_LABEL_CONTEXT_WIDTH&&Number(process.env.PS_NATIVE_LABEL_CONTEXT_WIDTH)!==width))continue;
   const page=await browser.newPage({viewport:{width,height:844}});
   page.setDefaultTimeout(8000);
   const origin='https://native-editor.test';
   await page.route(origin+'/**',req=>req.fulfill({contentType:'text/html',body:'<ha-sidebar><a href="/pilotsuite-zone">PilotSuite</a></ha-sidebar><ps-zone-action></ps-zone-action>'}));
   const init=admin=>{
    const panel=document.querySelector('ps-zone-action');
    window.calls=[];window.savedLabels=['energy'];window.otherLabels=['other_zone'];
    function assertScope(req){if(req.anchor!=='binary_sensor.other'||req.entity!=='light.new')throw Error('wrong scope');}
    panel.hass={user:{id:'fixture',is_admin:admin},panels:{'pilotsuite-zone':{title:'PilotSuite'}},
     connection:Object.assign(new EventTarget(),{connected:true}),states:{},
     callWS:async req=>{
      window.calls.push(req);
      if(req.type.endsWith('/workspace')){
       if(window.deniedZone&&req.anchor===window.deniedZone)throw Error('scope no longer readable');
       if(req.anchor)return {zone:req.anchor.endsWith('first')?'Erste Zone':'Andere Zone',presence:'unknown',
        members:[{name:'Bekannte Lampe',entity:'light.known'}],
        label_membership:{items:[{entity:'light.known',label_ids:[req.anchor.endsWith('first')?'first_zone':'other_zone']},...(req.anchor==='binary_sensor.other'&&window.savedLabels.includes('other_zone')?[{entity:'light.new',label_ids:['other_zone']}]:[])],truncated:false},zone_membership_review:{
         schema:'pilotsuite/zone-membership-review/1',anchor:req.anchor,candidates:[
          ...Array.from({length:400},(_,i)=>({entity:'sensor.other_'+i,name:'Anderer Sensor '+i})),
          {name:'Neue Küchenlampe',entity:'light.new',labels:[{id:'energy',name:'Energie'}]}]}};
       return {zones:[{name:'Erste Zone',anchor:'binary_sensor.first',state:'on'},
        {name:'Andere Zone',anchor:'binary_sensor.other',state:'off'}]};
      }
      if(req.type==='pilotsuite_single_action/workspace_diagnostics'&&admin)
       return {core_version:'fixture-core',integration_version:'fixture-native',runtime_attested:true,native_protocol:3,native_entry:true};
      if(req.type.endsWith('/zone_label_membership')&&admin){
       assertScope(req);
       const row={anchor:req.anchor,entity:req.entity,label:'other_zone',present:window.savedLabels.includes('other_zone'),revision:'fixture'};
       if(req.action==='inspect')return row;
       if(req.action==='preview'&&req.present===true&&req.revision===row.revision){
        const result={...row,desired:true,preview:'once'};
        return window.holdPreview?new Promise(resolve=>window.releasePreview=()=>resolve(result)):result;
       }
       if(req.action==='save'&&req.present===true&&req.revision===row.revision&&req.preview==='once'){
        window.savedLabels=[...window.savedLabels,'other_zone'];return {...row,present:true,revision:'next'};
       }
      }
      throw Error('unexpected '+JSON.stringify(req));
     }};
   };
   const open=async()=>{
    await page.goto(origin+'/pilotsuite-zone');
    await page.addScriptTag({path:path.join(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
    await page.evaluate(init,admin);
   };
   await open();
   const house=page.locator('ha-sidebar a');
   assert.equal(await house.count(),1);
   const panel=page.locator('ps-zone-action');
   await panel.getByRole('button',{name:/^Erste Zone(?:\s|$)/}).click();
   await panel.getByRole('heading',{name:'Erste Zone',exact:true}).waitFor();
   const nav=panel.getByRole('navigation',{name:'PilotSuite',exact:true});
   const items=await nav.locator(':scope > *').evaluateAll(nodes=>nodes.map(el=>(el.matches('[data-ps-native-zone-nav]')?el.querySelector('button'):(el.querySelector('summary')??el)).textContent));
   assert.deepEqual(items.slice(0,3),['Habitus-Zonen','3D-Brain','Zonen-Editor']);
   assert.equal(items.filter(name=>name==='Zonen-Editor').length,1);
   const branch=nav.locator('[data-ps-nav-branch="editor"]'),editor=branch.getByRole('button',{name:'Geräte verwalten',exact:true});
   const openEditor=async()=>{if(!await branch.evaluate(el=>el.open))await branch.locator('summary').click();await editor.click();};
   const callCount=()=>page.evaluate(()=>window.calls.length);
   const disconnect=async()=>{await panel.evaluate(el=>{el.ha.connection.connected=false;el.ha.connection.dispatchEvent(new Event('disconnected'));});await panel.getByRole('heading',{name:'Verbindung getrennt',exact:true}).waitFor();};
   const ready=async()=>panel.evaluate(el=>{el.ha.connection.connected=true;el.ha.connection.dispatchEvent(new Event('ready'));});
   // The previous zone now deliberately autoloads its own scoped activity,
   // topology and runs. Wait for those before measuring the passive editor;
   // do not confuse the preceding zone's reads with editor-triggered calls.
   if(admin)await page.waitForFunction(()=>['/zone_activity','/brain_topology','/brain_runs'].every(name=>window.calls.some(req=>req.type.endsWith(name)&&req.anchor==='binary_sensor.first')));
   assert(await page.evaluate(()=>window.calls.every(req=>req.type.endsWith('/workspace')||req.anchor==='binary_sensor.first'&&['zone_activity','brain_topology','brain_runs'].includes(req.type.split('/').pop()))));
   const before=await callCount();
   await openEditor();
   await panel.getByRole('heading',{name:'Geräte verwalten',exact:true}).waitFor();
   assert.equal(await callCount(),before,'opening the menu performs no Home Assistant request');
   assert.equal(await editor.getAttribute('aria-pressed'),'true');
   assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
   const labels=panel.getByRole('link',{name:'Tags in Home Assistant verwalten',exact:true});
   assert.equal(await labels.count(),0,'device view does not render global label administration');
   assert.equal(await panel.getByRole('heading',{name:'Labels verwalten',exact:true}).count(),0);
   assert.equal(await panel.getByRole('link',{name:'Tags an Home-Assistant-Entitäten zuweisen',exact:true}).count(),0);
   if(admin){
    const labelHeading=panel.getByRole('heading',{name:'Labels verwalten',exact:true});
    await branch.getByRole('button',{name:'Labels verwalten',exact:true}).click();await labelHeading.waitFor();
    await panel.getByRole('heading',{name:'Labelverwaltung',exact:true}).waitFor();
    assert.equal(await labels.getAttribute('href'),'/config/labels');
    assert.equal(await panel.getByRole('heading',{name:'Geräte und Entitäten',exact:true}).count(),0);
    assert.equal(await panel.getByRole('button',{name:'Geräte und Entitäten öffnen',exact:true}).count(),0);
    assert(await labelHeading.evaluate(el=>el===el.getRootNode().activeElement));
    assert.equal(await callCount(),before);await page.goBack();
    await editor.waitFor();assert.equal(await editor.getAttribute('aria-pressed'),'true');
    await page.goForward();assert(await labelHeading.evaluate(el=>el===el.getRootNode().activeElement));
    const labelLength=await page.evaluate(()=>history.length);await disconnect();await ready();await labelHeading.waitFor();
    assert(await labelHeading.evaluate(el=>el===el.getRootNode().activeElement),'same-connection reconnect restores the exact passive Labels focus');
    assert.equal(await branch.getByRole('button',{name:'Labels verwalten',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(await callCount(),before,'reconnect does not replay label reads or writes');
    assert.equal(await page.evaluate(()=>history.length),labelLength,'a reconnect is not a new navigation entry');
    await page.goBack();await editor.waitFor();assert.equal(await editor.getAttribute('aria-pressed'),'true');
   }

   await panel.getByRole('button',{name:'Geräte und Entitäten öffnen',exact:true}).click();
   const members=panel.getByRole('region',{name:'Entitäten und Zonen-Tags'});
   await members.waitFor();
   assert.equal(await members.getByRole('combobox',{name:'Nach vorhandenem HA-Tag filtern'}).count(),admin?1:0);
   assert.equal(await callCount(),before+1);
   const req=await page.evaluate(()=>window.calls.at(-1));
   assert.equal(req.anchor,'binary_sensor.first');
   assert.equal(req.include_zone_membership_review,admin?true:undefined);
   await panel.getByRole('button',{name:'Andere Zone auswählen',exact:true}).click();
   await panel.getByRole('button',{name:'Andere Zone',exact:true}).click();
   await members.waitFor();
   assert.equal(await page.evaluate(()=>window.calls.at(-1).anchor),'binary_sensor.other');
   assert.deepEqual(await page.evaluate(before=>window.calls.slice(before).filter(req=>!req.type.endsWith('/workspace')),before),[]);
   await page.goBack();
   await panel.getByRole('heading',{name:'Geräte verwalten',exact:true}).waitFor();
   assert.equal(await members.count(),0,'history restores only the passive editor context');
   await page.goBack();
   await panel.getByRole('heading',{name:'Erste Zone',exact:true}).waitFor();
   await panel.evaluate(el=>el.showNativeSettings('binary_sensor.other'));
   await panel.getByText('Zone: Andere Zone · Entitäten, Tags und vorhandene Lichtautomatik.',{exact:true}).waitFor();
   if(admin&&(contextOnly||process.argv.includes('--labels-context'))){
    const contextBefore=await callCount();
    if(!await branch.evaluate(el=>el.open))await branch.locator('summary').click();
    await branch.getByRole('button',{name:'Labels verwalten',exact:true}).click();
    const labelHeading=panel.getByRole('heading',{name:'Labels verwalten',exact:true});
    await labelHeading.waitFor();assert(await labelHeading.evaluate(el=>el===el.getRootNode().activeElement));
    assert.deepEqual(await panel.evaluate(el=>({anchor:el.zoneEditorAnchor,section:el.nativeSection})),{anchor:'binary_sensor.other',section:'labels'});
    assert.equal(await page.evaluate(()=>history.state.psNativeHostZone.anchor),'binary_sensor.other');
    assert.equal(await callCount(),contextBefore,'global labels preserves current zone without an inventory read');
    await openEditor();await panel.getByRole('heading',{name:'Geräte verwalten',exact:true}).waitFor();
    assert.equal(await panel.evaluate(el=>el.zoneEditorAnchor),'binary_sensor.other');
    assert.equal(await callCount(),contextBefore);
    await panel.getByRole('button',{name:'Geräte und Entitäten öffnen',exact:true}).click();await members.waitFor();
    assert.equal(await callCount(),contextBefore+1);assert.equal(await page.evaluate(()=>calls.at(-1).anchor),'binary_sensor.other');
    await page.goBack();await labelHeading.waitFor();assert.equal(await panel.evaluate(el=>el.zoneEditorAnchor),'binary_sensor.other');
    assert.equal(await callCount(),contextBefore+1);assert(await labelHeading.evaluate(el=>el===el.getRootNode().activeElement));
    await page.goBack();await panel.getByText('Zone: Andere Zone · Entitäten, Tags und vorhandene Lichtautomatik.',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>history.state.psNativeHostZone.anchor),'binary_sensor.other');
    assert.equal(await callCount(),contextBefore+2,'normal Settings Back reads its existing exact zone once');
    assert.equal(await page.evaluate(()=>calls.at(-1).anchor),'binary_sensor.other');
    console.log(width+': Settings B → global Labels B → Geräte B explicit single read, passive Back/focus and correct context');
    if(contextOnly){await page.close();continue;}
   }
   const beforeSettings=await callCount();
   await openEditor();
   assert.equal(await callCount(),beforeSettings);
   await panel.getByRole('button',{name:'Geräte und Entitäten öffnen',exact:true}).click();
   await members.waitFor();
   assert.equal(await page.evaluate(()=>window.calls.at(-1).anchor),'binary_sensor.other','editor inherits current Settings zone, not stale overview selection');
   if(admin){
    const search=members.getByRole('searchbox',{name:'Name oder Entitäts-ID'});
    await members.getByRole('combobox',{name:'Zuordnung zur Zone'}).selectOption('new');
    await search.fill('Bekannte Lampe');
    assert.equal(await members.getByRole('button',{name:'Bekannte Lampe · light.known',exact:true}).count(),0);
    await search.fill('Neue Küchenlampe');
    await members.getByRole('button',{name:'Neue Küchenlampe · light.new',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.calls.some(req=>req.type.endsWith('/zone_label_membership'))),false);
    const inspect=members.getByRole('button',{name:'Native Tag-Zuordnung prüfen'});
    await inspect.press('Enter');
    const preview=members.getByRole('button',{name:'Hinzufügen vorbereiten'});
    await preview.waitFor();
    assert.equal(await inspect.evaluate(el=>el.getRootNode().activeElement===el),true,
     'keyboard focus must not leave the entity inspect button while it loads');
    await page.keyboard.press('Tab');
    assert.equal(await preview.evaluate(el=>el.getRootNode().activeElement===el),true);
    await page.evaluate(()=>window.holdPreview=true);
    const beforePreview=await callCount();
    await preview.press('Enter');
    await page.waitForFunction(()=>typeof window.releasePreview==='function');
    assert.equal(await preview.getAttribute('aria-disabled'),'true');
    assert.equal(await preview.evaluate(el=>el.getRootNode().activeElement===el),true);
    await page.keyboard.press('Enter');
    assert.equal(await callCount(),beforePreview+1,'repeated Enter does not make a second preview request');
    await page.evaluate(()=>{window.holdPreview=false;window.releasePreview();});
    await members.getByText('Vorschau: light.new · direkten Tag other_zone hinzufügen. Andere Tags und Geräte-Zuordnungen bleiben erhalten.',{exact:true}).waitFor();
    const previewStatus=members.getByText(/^Vorschau: light[.]new/);
    assert.equal(await previewStatus.evaluate(el=>el.getRootNode().activeElement===el),true,
     'the removed keyboard preview button must hand focus to its result before Save');
    assert.deepEqual(await page.evaluate(()=>window.savedLabels),['energy']);
    const beforeSave=await callCount();
    const save=members.getByRole('button',{name:'Tag-Änderung in Home Assistant speichern'});
    await page.keyboard.press('Tab');
    assert.equal(await save.evaluate(el=>el.getRootNode().activeElement===el),true);
    await save.press('Enter');
    await panel.getByText('Native Tag-Zuordnung bestätigt. Mitgliederliste neu gelesen.',{exact:true}).waitFor();
    assert.equal(await callCount(),beforeSave+2,'save plus exactly one fresh selected-zone read');
    assert.equal(await members.getByRole('heading',{name:'Entitäten und Zonen-Tags'}).evaluate(el=>el.getRootNode().activeElement===el),true);
    assert.deepEqual(await page.evaluate(()=>window.calls.at(-1)),{type:'pilotsuite_single_action/workspace',anchor:'binary_sensor.other',include_zone_membership_review:true});
    await members.getByRole('combobox',{name:'Zuordnung zur Zone'}).selectOption('existing');
    await members.getByRole('searchbox',{name:'Name oder Entitäts-ID'}).fill('Neue Küchenlampe');
    await members.getByRole('button',{name:'Neue Küchenlampe · light.new',exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.savedLabels),['energy','other_zone']);
    assert.deepEqual(await page.evaluate(()=>window.otherLabels),['other_zone']);
    assert.deepEqual(await page.evaluate(()=>window.calls.filter(req=>req.type.endsWith('/zone_label_membership')).map(req=>[req.action,req.anchor,req.entity])),
     [['inspect','binary_sensor.other','light.new'],['preview','binary_sensor.other','light.new'],['save','binary_sensor.other','light.new']]);
    await members.getByRole('button',{name:'Neue Küchenlampe · light.new',exact:true}).press('Enter');
    await members.getByRole('button',{name:'Native Tag-Zuordnung prüfen'}).press('Enter');
    await members.getByRole('button',{name:'Entfernen vorbereiten'}).press('Enter');
    const denied=members.getByText('Vorschau nicht bestätigt. Bitte Zuordnung erneut prüfen.',{exact:true});
    await denied.waitFor();
    assert.equal(await denied.evaluate(el=>el.getRootNode().activeElement===el),true);
    assert.equal(await members.getByRole('button',{name:'Tag-Änderung in Home Assistant speichern'}).count(),0);
    assert.equal(await page.evaluate(()=>window.calls.filter(req=>req.action==='save').length),1);
   }
   const diagnosis=nav.getByRole('button',{name:'Diagnose',exact:true});assert.equal(await diagnosis.count(),admin?1:0);
   if(admin){
    const beforeDiag=await callCount();await diagnosis.click();
    const status=panel.getByRole('heading',{name:'Version und Sicherungen',exact:true});await status.waitFor();
    assert.equal(await panel.getByRole('heading',{name:'Diagnose',level:1,exact:true}).count(),1);
    for(const name of ['Wetterreferenz','Styx · AI Task','Habitus-Engine','Einstellungen'])assert.equal(await panel.getByRole('heading',{name,exact:true}).count(),0,'Diagnose does not repeat independent Settings section '+name);
    assert.equal(await panel.getByRole('button',{name:'Licht und Steckdosen: Freigaben prüfen'}).count(),0);

    assert(await status.evaluate(el=>el===el.getRootNode().activeElement));assert.equal(await diagnosis.getAttribute('aria-pressed'),'true');
    await panel.getByText('Status gelesen.',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(before=>window.calls.slice(before),beforeDiag),[{type:'pilotsuite_single_action/workspace'},{type:'pilotsuite_single_action/workspace_diagnostics'}]);
    const diagLength=await page.evaluate(()=>history.length),beforeReconnect=await callCount();await disconnect();await ready();await status.waitFor();
    assert(await status.evaluate(el=>el===el.getRootNode().activeElement),'same-connection reconnect restores Diagnosis focus after a fresh read');
    assert.equal(await diagnosis.getAttribute('aria-pressed'),'true');
    await panel.getByText('Status gelesen.',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(before=>window.calls.slice(before),beforeReconnect),[{type:'pilotsuite_single_action/workspace'},{type:'pilotsuite_single_action/workspace_diagnostics'}]);
    assert.equal(await page.evaluate(()=>history.length),diagLength);
    await page.goBack();await panel.getByRole('heading',{name:'Geräte verwalten',exact:true}).waitFor();
    assert.equal(await members.count(),0); // Restored navigation, never a draft/action.

    const beforeSettings=await callCount();await nav.getByRole('button',{name:'Einstellungen',exact:true}).click();
    await panel.getByRole('heading',{name:'Einstellungen',level:1,exact:true}).waitFor();
    await panel.getByRole('heading',{name:'Version und Sicherungen',exact:true}).waitFor();
    for(const name of ['Wetterreferenz','Styx · AI Task','Habitus-Engine'])await panel.getByRole('heading',{name,exact:true}).waitFor();
    assert.equal(await panel.getByRole('button',{name:'Licht und Steckdosen: Freigaben prüfen'}).count(),1);
    assert.deepEqual(await page.evaluate(before=>window.calls.slice(before),beforeSettings),[{type:'pilotsuite_single_action/workspace'}]);
    assert.equal(await diagnosis.getAttribute('aria-pressed'),'false');
    await page.goBack();await panel.getByRole('heading',{name:'Geräte verwalten',exact:true}).waitFor();
    await panel.evaluate(el=>el.showNativeSettings('binary_sensor.other'));
    await panel.getByText('Zone: Andere Zone · Entitäten, Tags und vorhandene Lichtautomatik.',{exact:true}).waitFor();
    const staleCount=await callCount();await disconnect();await page.evaluate(()=>{window.deniedZone='binary_sensor.other'});await ready();
    await panel.getByText('Diese Zone konnte nicht geladen werden. Es werden keine alten oder leeren Ergebnisse angezeigt.',{exact:true}).waitFor();
    assert.equal(await panel.getByText('Zone: Andere Zone · Entitäten, Tags und vorhandene Lichtautomatik.',{exact:true}).count(),0);
    assert.deepEqual(await page.evaluate(before=>window.calls.slice(before),staleCount),[{type:'pilotsuite_single_action/workspace',anchor:'binary_sensor.other',include_rule_parameters:true,include_zone_membership_review:true,include_existing_timers:true}]);
    await page.evaluate(()=>{window.deniedZone=null});await panel.evaluate(el=>el.showNativeZoneEditor('binary_sensor.other',{focusLabels:true}));
    await panel.getByRole('heading',{name:'Labels verwalten',exact:true}).waitFor();
    const revokedCount=await callCount();await disconnect();await panel.evaluate(el=>{el.ha.user.is_admin=false});await ready();
    await panel.getByRole('heading',{name:'Geräte verwalten',exact:true}).waitFor();
    assert.equal(await panel.getByRole('heading',{name:'Labels verwalten',exact:true}).count(),0,'revoked admin section never restored');
    assert.equal(await editor.getAttribute('aria-pressed'),'true');assert.equal(await callCount(),revokedCount);
   }
   console.log(width+'px admin='+admin+': one PilotSuite entry, passive editor, correct scoped read, native label permissions, Browser Back and explicit add');
   await page.close();
  }
  if(contextOnly)return;
  for(const app of [false,true])for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:844}});page.setDefaultTimeout(7500);
   const origin='https://editor-authority.fixture';
   await page.route(origin+'/**',req=>req.fulfill({contentType:'text/html',body:app?'<ps-zone-action data-pilot-app-shell="true"></ps-zone-action>':'<ps-zone-action></ps-zone-action>'}));
   await page.route(url=>url.hostname!=='editor-authority.fixture',r=>r.abort());await page.goto(origin+'/');
   const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
   await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
   await page.evaluate(()=>{
    const panel=document.querySelector('ps-zone-action'),anchor='binary_sensor.anchor',id='light.new',actor='fixture';
    const connection=Object.assign(new EventTarget(),{connected:true});window.panel=panel;window.calls=[];window.savedLabels=['energy'];window.hold=null;window.release=null;window.emitRegistry=false;
    const row=()=>({anchor,entity:id,label:'zone_tag',present:savedLabels.includes('zone_tag'),revision:savedLabels.includes('zone_tag')?'next':'fixture'});
    panel.hass={connection,user:{id:actor,is_admin:true},entities:{[id]:{entity_id:id,labels:['energy']}},states:{},panels:{'pilotsuite-zone':{title:'PilotSuite'}},panelContract:{mode:'native',nativeEntry:true},async callWS(req){
      calls.push(req);const action=req.action;
      if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Testzone',members:savedLabels.includes('zone_tag')?[{entity:id,name:'Testlampe'}]:[],
        label_membership:{truncated:false,items:savedLabels.includes('zone_tag')?[{entity:id,label_ids:['zone_tag']}]:[]},
        zone_membership_review:{schema:'pilotsuite/zone-membership-review/1',anchor,candidates:[{entity:id,name:'Testlampe',labels:[{id:'energy',name:'Energie'}]}]}}:{zones:[{anchor,name:'Testzone',state:'off'}]};
      if(!req.type.endsWith('/zone_label_membership')||req.anchor!==anchor||req.entity!==id)throw Error('wrong scope');
      let answer=row();if(action==='preview')answer={...answer,desired:req.present,preview:'once'};
      if(action==='save'){
        if(req.preview!=='once'||req.revision!==answer.revision||req.present!==!answer.present)throw Error('stale proof');
        savedLabels=req.present?['energy','zone_tag']:['energy'];answer=row();
        if(window.emitRegistry)window.registry();
      }
      if(window.hold===action)return new Promise(resolve=>window.release=()=>resolve(answer));return answer;
    }};
    window.registry=()=>panel.hass={...panel.ha,entities:{[id]:{entity_id:id,labels:[...savedLabels]}}};
    window.role=admin=>panel.hass={...panel.ha,user:{id:actor,is_admin:admin}};
    window.openEditor=()=>panel.showNativeZoneEditor(anchor);window.openEditor();
   });
   const panel=page.locator('ps-zone-action');await panel.getByRole('button',{name:'Geräte und Entitäten öffnen'}).click();
   const members=panel.getByRole('region',{name:'Entitäten und Zonen-Tags'}),input=members.getByRole('textbox',{name:'Entität hinzufügen oder Tag-Zuordnung ändern'}),inspect=members.getByRole('button',{name:'Native Tag-Zuordnung prüfen'}),preview=members.getByRole('button',{name:'Hinzufügen vorbereiten'}),save=members.getByRole('button',{name:'Tag-Änderung in Home Assistant speichern'});
   const total=()=>page.evaluate(()=>calls.length),writes=()=>page.evaluate(()=>calls.filter(row=>row.action==='save').length);
   await input.fill('light.new');await page.evaluate(()=>window.hold='inspect');await inspect.click();await page.waitForFunction(()=>!!window.release);
   const initial=await total();await page.evaluate(()=>{window.role(false);window.role(true);window.hold=null;window.release();});await page.waitForTimeout(100);
   assert.equal(await preview.count(),0,'late inspect must not resurrect after same actor role restore');assert.equal(await total(),initial);
   await inspect.click();await preview.waitFor();const oldPreview=await preview.elementHandle();
   await page.evaluate(()=>{window.hold='preview';window.release=null;});await preview.click();await page.waitForFunction(()=>!!window.release);
   const pending=await total();await page.evaluate(()=>{window.registry();window.hold=null;window.release();});await page.waitForTimeout(100);
   assert.equal(await preview.count()+await save.count(),0);await oldPreview.evaluate(el=>el.click());assert.equal(await total(),pending);
   await inspect.click();await preview.click();await save.waitFor();const oldSave=await save.elementHandle();const hiddenBefore=await total();
   await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));});
   await oldSave.evaluate(el=>el.click());assert.equal(await total(),hiddenBefore);assert.equal(await save.count(),0);assert.equal(await writes(),0);
   await inspect.click();await preview.click();await save.waitFor();const validRead=await total();await save.click();
   await panel.getByText('Native Tag-Zuordnung bestätigt. Mitgliederliste neu gelesen.',{exact:true}).waitFor();
   assert.equal(await total(),validRead+2);assert.equal(await writes(),1);assert.deepEqual(await page.evaluate(()=>savedLabels),['energy','zone_tag']);
   await input.fill('light.new');await inspect.click();await members.getByRole('button',{name:'Entfernen vorbereiten'}).click();await save.waitFor();
   await page.evaluate(()=>{window.hold='save';window.release=null;window.emitRegistry=true;});const interrupted=await total();await save.click();await page.waitForFunction(()=>!!window.release);
   await members.getByText('Speicherung nicht bestätigt. Bitte native Zuordnung erneut prüfen.',{exact:true}).waitFor();
   assert.equal(await save.count(),0);assert.equal(await inspect.isDisabled(),true);
   await page.evaluate(()=>{window.hold=null;window.release();});await inspect.waitFor();await page.waitForFunction(()=>!panel.shadowRoot.querySelector('[data-ps-section="zone-membership"] input[type="text"]').disabled);
   assert.equal(await total(),interrupted+1,'registry event during save cannot trigger automatic reread or resend');assert.equal(await writes(),2);
   assert.deepEqual(await page.evaluate(()=>savedLabels),['energy']);await inspect.click();await preview.waitFor();assert.equal(await writes(),2);
   console.log((app?'App ':'Native ')+width+': pending inspect/preview/confirmation revoked, fresh one scoped save and reload, interrupted save unknown without replay, unrelated energy tag preserved');await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
