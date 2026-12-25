'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});const catalogFailures=[];try{
 for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:844}});page.setDefaultTimeout(7500);
  const origin='https://native-management-watch.fixture';await page.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));await page.route(u=>u.hostname!=='native-management-watch.fixture',r=>r.abort());await page.goto(origin+'/pilotsuite-zone');
  await page.addScriptTag({path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
  await page.evaluate(()=>{
   const panel=document.querySelector('ps-zone-action'),anchor='binary_sensor.anchor';window.panel=panel;window.anchor=anchor;window.calls=[];window.watches=[];window.stops=0;window.holdList=false;window.holdMetadata=null;window.releaseMetadata=null;window.row={metadata_protocol:1,label_id:'secret_label',name:'Secret Label',description:'Original',icon:'mdi:home',color:'#001122',created_at:'2026-01-01T00:00:00.000001+00:00',modified_at:'2026-01-01T00:00:00.000001+00:00',revision:'a'.repeat(64)};
   const connection=Object.assign(new EventTarget(),{connected:true,subscribeMessage(notice,req,options){
    calls.push(req);if(req.type!=='pilotsuite_single_action/native_management_watch'||Object.keys(req).length!==1||options.resubscribe!==false||!options.preCheck())throw Error('wrong watch');
    return new Promise((resolve,reject)=>watches.push({notice,ack:()=>resolve(()=>{stops++;}),reject}));
   }});window.originalDocument=document;window.originalConnection=connection;window.openConnection=()=>{connection.connected=true;connection.dispatchEvent(new Event('ready'));};window.closeConnection=()=>{connection.connected=false;connection.dispatchEvent(new Event('disconnected'));};
   panel.hass={connection,user:{id:'fixture',is_admin:true},states:{},entities:{},labels:{},panels:{'pilotsuite-zone':{title:'PilotSuite',config:{pilotsuite_native_management_watch:true}}},async callWS(req){
    calls.push(req);if(req.type.endsWith('/workspace'))return req.anchor?{zone:'Testzone',members:[{entity:'light.known',name:'Testlampe'}]}:{zones:[{anchor,name:'Testzone',state:'off'}]};
    if(req.type==='config/label_registry/list')return holdList?new Promise(resolve=>window.releaseList=()=>resolve([row])):[row];
    if(req.type==='pilotsuite_single_action/label_metadata'&&req.label_id===row.label_id){
      let answer={...row};if(req.action==='preview'){if(req.revision!==row.revision)throw Error('wrong revision');answer={...row,changes:req.changes,preview:'X'.repeat(32)};}
      if(req.action==='save'){if(req.revision!==row.revision||req.preview!=='X'.repeat(32))throw Error('wrong proof');answer={...row,...req.changes,revision:'b'.repeat(64)};}
      return holdMetadata===req.action?new Promise(resolve=>window.releaseMetadata=()=>resolve(answer)):answer;
    }
    throw Error('unexpected '+JSON.stringify(req));
   }};
  });
  const host=page.locator('ps-zone-action'),nav=host.getByRole('navigation',{name:'PilotSuite',exact:true});await nav.waitFor();await host.evaluate(el=>el.showNativeZoneEditor(anchor));
  const labels=nav.getByRole('button',{name:'Labels verwalten',exact:true}),devices=nav.getByRole('button',{name:'Geräte verwalten',exact:true}),read=host.getByRole('button',{name:'Vorhandene HA-Labels lesen'}),heading=host.getByRole('heading',{name:'Geräte verwalten',level:1,exact:true});
  const count=()=>page.evaluate(()=>calls.length),stops=()=>page.evaluate(()=>window.stops);
  const neutral=async()=>{await heading.waitFor();assert.equal(await devices.getAttribute('aria-pressed'),'true');assert.equal(await labels.getAttribute('aria-pressed'),'false');assert.equal(await read.count(),0);assert.equal(await host.locator('[data-ps-label-registry],[data-ps-membership-authority]').count(),0);assert.equal(await host.getByRole('link',{name:'Tags in Home Assistant verwalten'}).count(),0);assert.equal(await page.evaluate(()=>panel.ha.user.is_admin),true);assert.equal(await page.evaluate(()=>history.state.psNativeHostZone.section),undefined);};
  const before=await count();await labels.click();await page.waitForFunction(()=>watches.length===1);assert.equal(await read.count(),0);assert.equal(await count(),before+1);const length=await page.evaluate(()=>history.length);
  await labels.click();assert.equal(await count(),before+1,'same pending entry is not a second watch');
  await page.evaluate(()=>watches[0].notice({invalidated:true}));await neutral();
  await page.evaluate(()=>watches[0].ack());await page.waitForFunction(()=>stops===1);assert.equal(await read.count(),0);assert.equal(await page.evaluate(()=>history.length),length);assert.equal(await count(),before+1);
  await page.goBack();await page.goForward();await neutral();assert.equal(await count(),before+1,'passive history never watches');
  await labels.click();await page.waitForFunction(()=>watches.length===2);await page.evaluate(()=>watches[1].ack());await read.waitFor();assert.equal(await host.getByRole('heading',{name:'Labels verwalten',exact:true}).count(),1);assert.equal(await labels.getAttribute('aria-pressed'),'true');
  await page.evaluate(()=>holdList=true);await read.click();await page.waitForFunction(()=>typeof releaseList==='function');await page.evaluate(()=>{window.oldRead=panel.shadowRoot.querySelector('[data-ps-label-registry] button');watches[1].notice({invalidated:true});});await neutral();
  const after=await count();await page.evaluate(()=>{releaseList();oldRead.click();});assert.equal(await host.getByText('Secret Label · secret_label',{exact:true}).count(),0);assert.equal(await count(),after);assert.equal(await stops(),2);
  await host.getByRole('button',{name:'Geräte und Entitäten öffnen'}).click();await host.getByRole('region',{name:'Entitäten und Zonen-Tags'}).waitFor();assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{type:'pilotsuite_single_action/workspace',anchor:'binary_sensor.anchor'});assert.equal(await host.getByRole('button',{name:'Native Tag-Zuordnung prüfen'}).count(),0);
  await labels.click();await page.waitForFunction(()=>watches.length===3);await page.evaluate(()=>watches[2].reject(Error('permission denied')));await neutral();
  await labels.click();await page.waitForFunction(()=>watches.length===4);await page.evaluate(()=>watches[3].ack());await read.waitFor();await page.evaluate(()=>{window.holdList=false;});await read.click();await host.getByLabel('Vorhandene HA-Labels',{exact:true}).getByText('Secret Label · secret_label',{exact:true}).waitFor();
  const retireCount=await count();await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));await neutral();await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));assert.equal(await count(),retireCount);assert.equal(await stops(),3);
  const enter=async n=>{await labels.click();await page.waitForFunction(n=>watches.length===n,n);await page.evaluate(n=>watches[n-1].ack(),n);await read.waitFor();await read.click();await host.getByText('1 HA-Label gefunden.',{exact:true}).waitFor();};
  const select=host.getByRole('combobox',{name:'HA-Label für Metadaten',exact:true}),inspect=host.getByRole('button',{name:'Metadaten prüfen',exact:true}),description=host.getByRole('textbox',{name:'Beschreibung',exact:true}),preview=host.getByRole('button',{name:'Metadaten-Änderung vorbereiten',exact:true}),save=host.getByRole('button',{name:'Metadaten: Änderung bestätigen',exact:true});
  const meta=async()=>{await select.selectOption('secret_label');await inspect.click();await description.waitFor();await description.fill('Staged description');await preview.click();await save.waitFor();};
  await enter(5);await select.selectOption('secret_label');await page.evaluate(()=>{holdMetadata='inspect';releaseMetadata=null;});await inspect.click();await page.waitForFunction(()=>!!releaseMetadata);const inspected=await count();
  await page.evaluate(()=>{watches[4].notice({invalidated:true});releaseMetadata();holdMetadata=null;releaseMetadata=null;});await neutral();assert.equal(await count(),inspected);assert.equal(await description.count(),0);
  await enter(6);await meta();const staleSave=await save.elementHandle();await page.evaluate(()=>{holdMetadata='save';releaseMetadata=null;});await save.click();await page.waitForFunction(()=>!!releaseMetadata);const saved=await count();
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});dispatchEvent(new Event('visibilitychange'));document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));releaseMetadata();holdMetadata=null;releaseMetadata=null;});
  await neutral();await host.getByText('Speicherung nicht bestätigt. Bitte Register erneut prüfen, nicht erneut speichern.',{exact:true}).waitFor();await staleSave.evaluate(e=>e.click());assert.equal(await count(),saved);assert.equal(await save.count(),0);
  await enter(7);await meta();await page.evaluate(()=>{holdMetadata='save';releaseMetadata=null;});await save.click();await page.waitForFunction(()=>!!releaseMetadata);const disconnected=await count();
  await page.evaluate(()=>closeConnection());await host.getByRole('heading',{name:'Verbindung getrennt',exact:true}).waitFor();await host.getByText('Speicherung nicht bestätigt. Bitte Register erneut prüfen, nicht erneut speichern.',{exact:true}).waitFor();
  await page.evaluate(()=>{releaseMetadata();releaseMetadata=null;holdMetadata=null;openConnection();});await neutral();await host.getByText('Speicherung nicht bestätigt. Bitte Register erneut prüfen, nicht erneut speichern.',{exact:true}).waitFor();assert.equal(await count(),disconnected);
  assert.equal(await page.evaluate(()=>calls.filter(r=>r.type==='pilotsuite_single_action/label_metadata'&&r.action==='save').length),2,'exact two deliberate fixture save dispatches, no retry or extra readback');
  // Actual facade replacement removes the capability and the entire native
  // management panel catalog while retaining the same actor/socket.
  for(const [mode,n] of [['list',8],['save',9]]){
   await enter(n);let oldAction;
   if(mode==='list'){await page.evaluate(()=>{holdList=true;releaseList=null;});oldAction=await read.elementHandle();await read.click();await page.waitForFunction(()=>!!releaseList);}
   else{await meta();oldAction=await save.elementHandle();await page.evaluate(()=>{holdMetadata='save';releaseMetadata=null;});await save.click();await page.waitForFunction(()=>!!releaseMetadata);}
   const prior=await count(),depth=await page.evaluate(()=>history.length);
   await page.evaluate(()=>{window.originalPanels=panel.ha.panels;panel.hass={...panel.ha,user:{id:'fixture',is_admin:false},panels:{}};});
   const actual=await page.evaluate(()=>({heading:panel.shadowRoot.querySelector('h1')?.textContent,picker:!!panel.shadowRoot.querySelector('[data-ps-label-registry]'),links:!!panel.shadowRoot.querySelector('a[href="/config/labels"]'),section:history.state.psNativeHostZone.section,depth:history.length,admin:panel.ha.user.is_admin,document:document===originalDocument,connection:panel.ha.connection===originalConnection}));
   console.log(width+'px staged catalog removal '+mode+' '+JSON.stringify(actual));
   try{
    assert.equal(actual.heading,'Verwaltung nicht verfügbar');assert(!actual.picker&&!actual.links);assert.equal(actual.section,undefined);assert.equal(actual.depth,depth);assert(!actual.admin&&actual.document&&actual.connection);
    assert(await host.getByRole('heading',{name:'Verwaltung nicht verfügbar',level:1,exact:true}).evaluate(el=>el.getRootNode().activeElement===el),'neutral unavailable heading owns focus');
    if(mode==='save')await host.getByText('Speicherung nicht bestätigt. Bitte Register erneut prüfen, nicht erneut speichern.',{exact:true}).waitFor();
   }catch(error){catalogFailures.push(width+' '+mode+' '+String(error));}
   await page.evaluate(mode=>{if(mode==='list'){releaseList();releaseList=null;holdList=false;}else{releaseMetadata();releaseMetadata=null;holdMetadata=null;}},mode);
   await oldAction.evaluate(e=>e.click());assert.equal(await count(),prior,'late reply and old detached action never repeat request');
   await page.evaluate(()=>{panel.hass={...panel.ha,user:{id:'fixture',is_admin:true},panels:originalPanels};});
   const recovered=await page.evaluate(()=>({section:panel.nativeSection,admin:panel.ha.user.is_admin}));assert.equal(recovered.section,null);assert(recovered.admin);assert.equal(await read.count(),0,'catalog restoration cannot remount retired label picker');assert.equal(await count(),prior,'restored facade cannot replay watch or inventory');
   // Explicit fresh navigation for the next fixture case, never automatic.
   await host.evaluate(el=>el.showNativeZoneEditor(anchor));await heading.waitFor();
  }
  assert.equal(await page.evaluate(()=>originalDocument===document&&originalConnection===panel.ha.connection),true);assert.equal(page.url(),origin+'/pilotsuite-zone');assert.equal(page.context().pages().length,1);
  console.log(width+': staged Native Labels exact ACK only, held ACK/list stale denied, passive Back never watches, explicit entry only, pagehide withdraws, ordinary Devices read-only, held metadata and two deliberate save-dispatch simulations withdrawn with unknown outcome on hidden/disconnect, no retry, unchanged facade/doc/socket');await page.close();
 }
 // Native capability must not be bypassed by a query string which disables
 // PilotSuite's local history ownership, for example a utility return URL.
 const query=await browser.newPage({viewport:{width:320,height:844}}),origin='https://native-management-query.fixture';
 await query.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));await query.route(u=>u.hostname!=='native-management-query.fixture',r=>r.abort());await query.goto(origin+'/pilotsuite-zone?fixture=1');
 await query.addScriptTag({path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
 await query.evaluate(()=>{const panel=document.querySelector('ps-zone-action');window.watches=[];const connection=Object.assign(new EventTarget(),{connected:true,subscribeMessage(notice,req){watches.push(req);return new Promise(()=>{});}});panel.hass={connection,user:{id:'fixture',is_admin:true},states:{},panels:{'pilotsuite-zone':{title:'PilotSuite',config:{pilotsuite_native_management_watch:true}}},async callWS(){return {zones:[]};}};panel.showNativeZoneEditor();});
 const queryPanel=query.locator('ps-zone-action');await queryPanel.getByRole('button',{name:'Labels verwalten',exact:true}).click();
 assert.equal(await queryPanel.getByRole('button',{name:'Vorhandene HA-Labels lesen'}).count(),0,'query URL cannot bypass staged watch');assert.deepEqual(await query.evaluate(()=>watches),[{type:'pilotsuite_single_action/native_management_watch'}]);
 await query.close();console.log('Native query URL: capability still requires watch, no inventory before ACK');
 assert.deepEqual(catalogFailures,[],'catalog withdrawal must retire mounted Labels and current historical destination');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
