// Actual app and durable stores; all HA calls use the existing disposable fixture.
const {chromium}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),{createInterface}=require('node:readline'),{once}=require('node:events');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
(async()=>{
 const root=path.resolve(__dirname,'..'),restart=process.env.PILOTSUITE_LIGHT_RESTART==='1';
 const data=restart?await fs.mkdtemp(path.join(os.tmpdir(),'ps-light-restart-')):null;
 let stderr='',browser,proc,exited,lines;
 function launch(resume=false){
  proc=spawn(process.env.PYTHON||'python',['scripts/zone_instance_browser_fixture.py',...(resume?['--resume']:[])],
   {cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite'),...(data?{PILOTSUITE_LIGHT_FIXTURE_DIR:data}:{})},stdio:['pipe','pipe','pipe']});
  exited=once(proc,'exit');proc.stderr.on('data',d=>stderr=(stderr+d).slice(-5000));lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]();
 }
 async function read(){let timer;try{const r=await Promise.race([lines.next(),new Promise((_,reject)=>timer=setTimeout(()=>reject(Error(stderr||'fixture timeout')),15000))]);if(r.done)throw Error(stderr);return JSON.parse(r.value);}finally{clearTimeout(timer);}}
 const command=async c=>{proc.stdin.write(JSON.stringify(c)+'\n');return read();};
 try{
  launch();const info=await read();browser=await chromium.launch({headless:true,...(process.env.PILOTSUITE_CHROMIUM?{executablePath:process.env.PILOTSUITE_CHROMIUM}:{})});
  const page=await browser.newPage({viewport:{width:1440,height:1100},reducedMotion:'reduce'}),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(new URL(r.url()).pathname));
  await page.addInitScript(()=>localStorage.setItem('pilotsuite.workspace.v1',JSON.stringify({view:'all',theme:'light'})));
  await page.goto(info.url);await page.waitForFunction(()=>selectionZone && !selectionBusy && structureData);
  assert.equal(await page.getByRole('link',{name:'Werkzeuge',exact:true}).count(),0);
  assert.equal(await page.locator('body').getAttribute('data-ps-foundation'),'true');
  assert.equal(await page.locator('#ps-view-title').innerText(),'Habituszonen');
  for(const old of ['all','workbench','history','automations','zone','ps-module-detail','learning-section']){
   await page.evaluate(hash=>{location.hash=hash;},'#'+(old.startsWith('ps-')||old.endsWith('section')?old:'ps-'+old));
   await page.waitForFunction(()=>location.hash==='#ps-cockpit');
   assert.equal(await page.locator('#ps-view-title').innerText(),'Habituszonen');
  }
  const before=await command({action:'snapshot'});
  await page.evaluate(async()=>{await load({background:true});await load({background:true});});
  assert.equal(requests.some(p=>/\/(suggestions|context|presence|shadow|history|organization|routines)(\/|$)/.test(p)),false,requests.join('\n'));
  const after=await command({action:'snapshot'});
  for(const key of ['helper_creates','label_creates','output_calls','metadata_calls','history_reads','automation_reads'])assert.equal(after[key],before[key],key);
  assert.deepEqual(errors,[]);
  console.log('ok - reduced routes and refresh have no deferred analysis or household writes');
  const overview=page.getByRole('link',{name:'Habituszonen',exact:true});
  const documentation=page.locator('#ps-structure-documentation');
  const roomCard=page.locator('#ps-zone-grid article').filter({has:page.locator('button[data-ps-zone="room"]')});
  const openZoneDoc=async(card=roomCard)=>{
   await overview.click();
   const name=await card.getByRole('heading').innerText();
   await card.getByRole('button',{name:'Zone öffnen',exact:true}).press('Enter');
   await documentation.getByRole('heading',{name,exact:true}).waitFor();
   await documentation.locator('#ps-structure-verify:enabled').waitFor();
  };
  const legacy=new URL(info.url);legacy.hash='ps-documentation';
  const roomName=await roomCard.getByRole('heading').innerText();
  await page.goto(legacy.href);
  assert.equal(new URL(page.url()).hash,'#ps-documentation');
  await documentation.getByRole('heading',{name:roomName,exact:true}).waitFor();
  await documentation.locator('#ps-structure-verify:enabled').waitFor();
  assert.equal(await page.getByRole('link',{name:'Zonendokumentation',exact:true}).count(),0);
  console.log('ok - legacy documentation fragment resolves the saved zone without a top-level link');
  await overview.click();
  if(process.env.PILOTSUITE_LIGHT_ONLY==='1'){
   let endpoint=new URL('api/v1/zones/room/',info.url);
   const config=async()=>{const response=await page.request.get(new URL('presence',endpoint).href);assert.equal(response.status(),200);return response.json();};
   const basis=await config();
   if(!(await command({action:'snapshot'})).mode){
    const configured=await page.request.put(new URL('presence',endpoint).href,{data:{revision:basis.revision,mode:'compare',spec:basis.spec}});
    assert.equal(configured.status(),200,await configured.text());
    await page.reload();await page.waitForFunction(()=>selectionZone && !selectionBusy && structureData);
   }
   await page.setViewportSize({width:390,height:844});
   await openZoneDoc();
   const open=page.getByRole('button',{name:'Lichtgrenzen und Schutz bearbeiten',exact:true});
   await open.click({timeout:4000});
   const min=page.getByLabel('Dimmer-Untergrenze (%)',{exact:true}),max=page.getByLabel('Dimmer-Obergrenze (%)',{exact:true});
   await min.fill('45');await max.fill('20');
   const preview=page.getByRole('button',{name:'Lichtvorschau prüfen',exact:true});
   await preview.click();await page.getByText('Minimum darf Maximum nicht überschreiten',{exact:true}).waitFor();
   const initial=await config(),guard=await command({action:'snapshot'});
   await min.fill('0');await max.fill('70');
   await page.getByLabel('Pause nach Lichtänderung (s)',{exact:true}).fill('480');
   await page.getByLabel('light.demo',{exact:true}).check();
   const daylight=page.getByLabel('Tageslichtquelle (lx)',{exact:true});
   const origin=page.getByLabel('Messgrundlage',{exact:true});
   await daylight.selectOption('sensor.demo_lux');await origin.selectOption('outdoor');
   await daylight.selectOption('');assert.equal(await origin.inputValue(),'unconfirmed');
   await daylight.selectOption('sensor.demo_lux');assert.equal(await origin.inputValue(),'unconfirmed');
   await origin.selectOption('outdoor');
   await preview.click();
   const dialog=page.getByRole('dialog',{name:'Lichtvorschau'});
   assert.match(await dialog.innerText(),/15 % → 0 %/);
   assert.match(await dialog.innerText(),/900 s → 480 s/);
   assert.match(await dialog.innerText(),/Manuelle Bedienung hat Vorrang/);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.equal((await config()).revision,initial.revision);
   await command({action:'module_metadata',audio_replaced:false,lux_unit:'%',update_cache:false});
   await dialog.getByRole('button',{name:'Lichtvergleich lokal speichern'}).click();
   await page.getByText('Lichtquellen seit der Vorschau geändert; neu lesen',{exact:true}).waitFor();
   assert.equal((await config()).revision,initial.revision);
   assert.equal(await min.inputValue(),'0','source conflict retains unsaved comparison settings');
   await command({action:'module_metadata',audio_replaced:false,lux_unit:'lx',update_cache:false});
   await preview.click();
   await dialog.getByRole('button',{name:'Lichtvergleich lokal speichern'}).click();
   await page.getByText(`Lichtvergleich gespeichert · Revision ${initial.revision+1}.`,{exact:true}).waitFor();
   assert.equal((await config()).lighting.spec.minimum_pct,0);
   assert.equal(await open.isEnabled(),true,'the same document obtains the new zone revision');
   assert.equal(await open.evaluate(el=>el===document.activeElement),true,'confirmation restores focus');
   if(restart){
    const previous=proc.pid;
    proc.stdin.end();assert.equal((await exited)[0],0);
    launch(true);const resumed=await read();assert.notEqual(proc.pid,previous);
    endpoint=new URL('api/v1/zones/room/',resumed.url);
    await page.goto(resumed.url);await page.waitForFunction(()=>selectionZone && !selectionBusy && structureData);
    await openZoneDoc();
    const afterRestart=await config();assert.equal(afterRestart.revision,initial.revision+1);
    assert.equal(afterRestart.lighting.spec.minimum_pct,0);
    console.log('ok - lighting readback after original app process exited and new process opened same database');
   }else await page.reload();
   await page.waitForFunction(()=>selectionZone && !selectionBusy && structureData);
   await open.click();assert.equal(await min.inputValue(),'0');
   await page.getByRole('button',{name:'Vorherigen Lichtstand prüfen',exact:true}).click();
   assert.match(await dialog.innerText(),/Noch kein Lichtvergleich/);
   await dialog.getByRole('button',{name:'Vorherigen Lichtstand wiederherstellen'}).click();
   await page.getByText(`Lichtvergleich zurückgesetzt · Revision ${initial.revision+2}.`,{exact:true}).waitFor();
   const restored=await config();assert.equal(restored.lighting.mode,'not_configured');
   const after=await command({action:'snapshot'});
   for(const key of ['structure','output_calls','metadata_calls','helper_creates','label_creates'])assert.deepEqual(after[key],guard[key],key);
   assert.deepEqual(errors,[]);console.log('ok - visible light editor, zero bound, manual protection, revisioned return and no HA writes');return;
  }
  const openEditor=async()=>{
   await page.getByRole('link',{name:'Zone bearbeiten',exact:true}).click();await page.locator('#zone-edit').click();
   await page.waitForFunction(()=>!zoneLabelBusy && !document.getElementById('zone-form').hidden);
  };
  const moduleDialog=page.getByRole('dialog',{name:'Vorschau der Modulzuordnungen'});
  const previewLinks=async()=>{
   await page.locator('#zone-links-save').click();
   await moduleDialog.waitFor({state:'visible',timeout:4000});
  };
  const saveLinks=async()=>{
   await previewLinks();
   await moduleDialog.getByRole('button',{name:'Nur Zuordnungen speichern'}).click();
  };
  const member=eid=>page.locator('.zone-member').filter({hasText:eid});
  let releaseLabels;const heldLabels=new Promise(resolve=>releaseLabels=resolve);
  await page.route('**/api/v1/zone-labels',async route=>{await heldLabels;await route.continue();},{times:1});
  await page.getByRole('link',{name:'Zone bearbeiten',exact:true}).click();await page.locator('#zone-edit').click();
  await page.waitForFunction(()=>zoneLabelBusy);
  try{
   for(const id of ['zone-label-new','zone-candidates-import','zone-label-load'])assert.equal(await page.locator('#'+id).isDisabled(),true,id);
   assert.equal(await page.getByRole('button',{name:'Zone speichern',exact:true}).isDisabled(),true);
  }finally{releaseLabels();}
  await page.waitForFunction(()=>!zoneLabelBusy && !document.getElementById('zone-form').hidden);
  assert.equal(await page.getByText('Für Auswertung verwenden',{exact:true}).isVisible(),false);
  await page.locator('#zone-label-select').selectOption('setup_demo');await page.locator('#zone-label-import').click();
  await page.waitForFunction(()=>!zoneLabelBusy && zoneSetupRows.length===2);
  const light=member('light.demo');await light.locator('summary').click();
  assert.equal(await light.getByLabel('Habitus Bedienung',{exact:true}).isChecked(),true,'new untagged light gets an editable display default');
  assert.match(await light.innerText(),/Vorauswahl.*Leuchte/);
  const roleDirectory=process.env.PILOTSUITE_SCREENSHOTS||'/tmp/pilotsuite-structure-review';await fs.mkdir(roleDirectory,{recursive:true});
  for(const [width,theme] of [[1440,'light'],[390,'dark']]){
   await page.setViewportSize({width,height:1000});await page.getByLabel('Farbschema').selectOption(theme);
   await light.scrollIntoViewIfNeeded();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   await page.screenshot({path:path.join(roleDirectory,`role-preselection-${width}-${theme}.png`),fullPage:true});
  }
  await page.setViewportSize({width:1440,height:1100});

  assert.equal(await member('binary_sensor.demo_presence').getByLabel('Habitus Übersicht',{exact:true}).isChecked(),true,'existing label wins over type');
  await page.locator('#zone-ha-links select[data-ha-link="light_group"]').selectOption('light.demo');
  assert.equal(await page.locator('#zone-ha-links select[data-ha-link="light_group"]').inputValue(),'light.demo');
  await light.getByLabel('Habitus Bedienung',{exact:true}).uncheck();
  await page.locator('#zone-label-import').click();await page.waitForFunction(()=>!zoneLabelBusy);
  await light.locator('summary').click();
  assert.equal(await light.getByLabel('Habitus Bedienung',{exact:true}).isChecked(),false,'intentional empty role draft survives reimport');
  await light.getByRole('button',{name:'Typbasierte Vorauswahl übernehmen',exact:true}).click();
  assert.equal(await light.getByLabel('Habitus Bedienung',{exact:true}).isChecked(),true);
  await page.locator('#zone-use-ha-roles').click();
  assert.equal(await light.getByLabel('Habitus Bedienung',{exact:true}).isChecked(),false,'HA role import can explicitly discard only type defaults');
  await light.locator('summary').click();
  await light.getByRole('button',{name:'Typbasierte Vorauswahl übernehmen',exact:true}).click();

  await member('binary_sensor.demo_presence').locator('input[type=checkbox]').first().uncheck();
  await page.locator('#zone-label-import').click();await page.waitForFunction(()=>!zoneLabelBusy);
  assert.equal(await member('binary_sensor.demo_presence').locator('input').first().isChecked(),false);
  assert.equal(await light.getByLabel('Habitus Bedienung',{exact:true}).isChecked(),true);
  await member('binary_sensor.demo_presence').locator('input').first().check();
  await overview.click();
  assert.equal(await page.locator('#ps-view-title').innerText(),'Zone bearbeiten');
  assert.match(await page.locator('#ps-notice').innerText(),/Offene Änderungen/);
  await page.evaluate(()=>load({background:true}));
  assert.equal(await light.getByLabel('Habitus Bedienung',{exact:true}).isChecked(),true);
  await page.locator('#zone-ha-links select[data-ha-link="light_group"]').selectOption('');
  await page.getByRole('button',{name:'Zone speichern',exact:true}).click();await page.waitForFunction(()=>!zoneFormOpen && !selectionBusy && !zoneSaving);
  const saved=await command({action:'snapshot'});
  assert.equal(saved.mode,before.mode);assert.equal(saved.learning,before.learning);
  assert.deepEqual(saved.roles,before.roles);assert.deepEqual(saved.selections.decisions,before.selections.decisions);
  assert.equal(saved.metadata_calls,before.metadata_calls);
  await openEditor();
  await page.locator('#zone-ha-links select[data-ha-link="light_group"]').selectOption('light.demo');
  const [firstBinding]=await Promise.all([page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname.endsWith('/zones/room')),saveLinks()]);
  assert.equal(firstBinding.status(),200,await firstBinding.text());
  await page.waitForFunction(()=>!zoneFormOpen && !selectionBusy && !zoneSaving);
  await openZoneDoc();
  await page.getByRole('button',{name:'Licht und Audio konfigurieren',exact:true}).click({timeout:4000});
  await page.waitForFunction(()=>!zoneLabelBusy && !document.getElementById('zone-form').hidden);
  assert.equal(await page.locator('#zone-ha-links').evaluate(el=>el===document.activeElement),true);
  assert.equal(await page.locator('#zone-links-save').isVisible(),true);
  await page.locator('#zone-name').fill('Nicht als Strukturänderung speichern');
  await page.locator('#zone-ha-links select[data-ha-link="light_group"]').selectOption('');
  await page.locator('#zone-ha-links select[data-ha-link="sound_player"]').selectOption('media_player.demo_audio');
  const moodSelect=page.locator('#zone-ha-links select[data-ha-link="mood_scene"]');
  assert.equal(await moodSelect.evaluate(el=>el.labels[0].firstChild.textContent.trim()),'Stimmungsszene (bewusste Auswahl)');
  await moodSelect.selectOption('scene.demo_evening',{timeout:3500});
  const luxSelect=page.locator('#zone-ha-links select[data-ha-link="illuminance_source"]');
  await luxSelect.selectOption('sensor.demo_lux',{timeout:3500});
  assert.equal(await luxSelect.locator('option[value="sensor.demo_percent"]').count(),0);
  const beforePreview=await command({action:'snapshot'});
  await page.getByRole('button',{name:'Zone speichern',exact:true}).click();
  assert.match(await page.locator('#zone-message').innerText(),/Modulzuordnungen.*prüfen/);
  assert.deepEqual(await command({action:'snapshot'}),beforePreview);
  await page.setViewportSize({width:390,height:844});
  await previewLinks();
  assert.equal(await moduleDialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth),true);
  assert.equal(await moduleDialog.getByRole('button',{name:'Zurück zum Entwurf'}).evaluate(el=>el===document.activeElement),true);
  assert.match(await moduleDialog.innerText(),/Lichtgruppe: light\.demo → Nicht verknüpft/);
  assert.match(await moduleDialog.innerText(),/Sound-Cloud-Player: Nicht verknüpft → media_player\.demo_audio/);
  assert.match(await moduleDialog.innerText(),/Stimmungsszene \(bewusste Auswahl\): Nicht verknüpft → scene\.demo_evening/);
  assert.match(await moduleDialog.innerText(),/Beleuchtungsstärke \(lx\): Nicht verknüpft → sensor\.demo_lux/);
  assert.deepEqual(await command({action:'snapshot'}),beforePreview);
  await moduleDialog.getByRole('button',{name:'Zurück zum Entwurf'}).click();
  assert.equal(await moduleDialog.isVisible(),false);
  assert.equal(await page.locator('#zone-ha-links select[data-ha-link="sound_player"]').inputValue(),'media_player.demo_audio');
  await previewLinks();
  await command({action:'module_metadata',audio_replaced:true,lux_unit:'lx',update_cache:false});
  await moduleDialog.getByRole('button',{name:'Nur Zuordnungen speichern'}).click();
  await page.waitForFunction(()=>!zoneSaving&&document.getElementById('zone-message').textContent.includes('Modul-Identität'),null,{timeout:4000});
  const afterReplacement=await command({action:'snapshot'});
  assert.deepEqual(afterReplacement.structure,beforePreview.structure);
  assert.equal(afterReplacement.selections.revision,beforePreview.selections.revision);
  assert.equal(await page.locator('#zone-ha-links select[data-ha-link="sound_player"]').inputValue(),'media_player.demo_audio');
  await command({action:'module_metadata',audio_replaced:false,lux_unit:'lx'});
  await saveLinks();
  await page.waitForFunction(()=>!zoneFormOpen && !zoneSaving && !selectionBusy);
  assert.notEqual((await page.evaluate(()=>zoneDefinitions.find(z=>z.zone_id===selectionZone))).name,'Nicht als Strukturänderung speichern');
  await page.setViewportSize({width:1440,height:1100});
  assert.equal((await command({action:'snapshot'})).metadata_calls,before.metadata_calls);
  await openEditor();
  assert.equal(await page.locator('#zone-ha-links select[data-ha-link="light_group"]').inputValue(),'');
  assert.equal(await page.locator('#zone-ha-links select[data-ha-link="sound_player"]').inputValue(),'media_player.demo_audio');
  await page.locator('#zone-ha-links select[data-ha-link="sound_player"]').selectOption('');
  assert.equal(await moodSelect.inputValue(),'scene.demo_evening');
  assert.equal(await luxSelect.inputValue(),'sensor.demo_lux');
  const savedModules=await command({action:'snapshot'});
  assert.ok(savedModules.selections.revision>beforePreview.selections.revision);
  for(const key of ['output_calls','metadata_calls','helper_creates','label_creates'])assert.equal(savedModules[key],beforePreview[key],key);
  const wrongUnit=await page.request.patch(new URL('api/v1/zones/room',info.url).href,{
   data:{revision:savedModules.selections.revision,ha_links:{illuminance_source:'sensor.demo_percent'}}});
  assert.equal(wrongUnit.status(),400);
  assert.deepEqual(await command({action:'snapshot'}),savedModules);
  await command({action:'module_metadata',audio_replaced:false,lux_unit:'%'});
  const drift=await page.request.get(new URL('api/v1/zones/room/structure?verify=1',info.url).href);
  assert.equal(drift.status(),200);
  const luxDrift=(await drift.json()).verification.ha_links.illuminance_source;
  assert.equal(luxDrift.status,'measurement_basis_unconfirmed');
  assert.equal(luxDrift.saved_entity_id,'sensor.demo_lux');
  assert.deepEqual((await command({action:'snapshot'})).structure,savedModules.structure);
  await command({action:'module_metadata',audio_replaced:false,lux_unit:'lx'});
  const restoredLux=await page.request.get(new URL('api/v1/zones/room/structure?verify=1',info.url).href);
  assert.equal((await restoredLux.json()).verification.ha_links.illuminance_source.status,'bound');
  await luxSelect.selectOption('');
  await moodSelect.selectOption('');
  await page.locator('#zone-ha-links select[data-ha-link="light_group"]').selectOption('light.demo');
  await saveLinks();
  await page.waitForFunction(()=>!zoneFormOpen && !zoneSaving && !selectionBusy);
  const linkBaseline=await command({action:'snapshot'});
  assert.ok(linkBaseline.selections.revision>savedModules.selections.revision);
  assert.equal(linkBaseline.structure.ha_links.mood_scene,undefined);
  assert.equal(linkBaseline.structure.ha_links.illuminance_source,undefined);
  const assertLinkPreserved=snapshot=>{
   for(const key of ['structure','zones','roles','learning','mode','organization','helper_creates',
    'label_creates','output_calls','metadata_calls','history_reads','automation_reads'])
    assert.deepEqual(snapshot[key],linkBaseline[key],key+' changed during link fault');
   assert.deepEqual(snapshot.selections.decisions,linkBaseline.selections.decisions);
  };
  const linkSelector='#zone-ha-links select[data-ha-link="light_group"]';
  for(const [variant,status] of [['missing','identity_unresolved'],['disabled','disabled'],['renamed','renamed']]){
   await command({action:'ha_link_identity',variant});await openEditor();
   assert.equal(await page.locator(linkSelector).inputValue(),'light.demo');
   assert.match(await page.locator(linkSelector+' option:checked').innerText(),/nicht verfügbar; Zuordnung erhalten/);
   await saveLinks();
   await page.waitForFunction(()=>!zoneFormOpen && !zoneSaving && !selectionBusy);
   assertLinkPreserved(await command({action:'snapshot'}));
   await openZoneDoc();
   await page.locator('#ps-structure-verify').click();
   await page.waitForFunction(status=>structureData?.verification?.ha_links?.light_group?.status===status,status);
   assert.match(await page.locator('#ps-structure-body').innerText(),/Zuordnung prüfen:/);
   assert.equal(await page.locator('#ps-structure-status').innerText(),'Abweichungen in der Struktur');
   if(variant==='missing'){
    await page.setViewportSize({width:390,height:1000});await page.getByLabel('Farbschema').selectOption('dark');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    await page.screenshot({path:path.join(roleDirectory,'missing-link-390-dark.png'),fullPage:true});
    await page.setViewportSize({width:1440,height:1100});
   }
   await command({action:'ha_link_identity',variant:'normal'});
  }
  await command({action:'ha_link_identity',variant:'replaced'});await openEditor();
  await page.locator('#zone-name').fill('Entwurf bei Identitätskonflikt behalten');
  const beforeConflict=await command({action:'snapshot'});
  await saveLinks();
  await page.waitForFunction(()=>!zoneSaving && document.getElementById('zone-message').textContent.includes('wurde ersetzt'));
  assert.equal(await page.locator('#zone-name').inputValue(),'Entwurf bei Identitätskonflikt behalten');
  assert.equal(await page.locator('#zone-form').isVisible(),true);
  assertLinkPreserved(await command({action:'snapshot'}));
  assert.equal((await command({action:'snapshot'})).selections.revision,beforeConflict.selections.revision);
  await page.locator('#zone-cancel').click();await command({action:'ha_link_identity',variant:'normal'});
  // Another editor's successful save makes this open draft stale. The rejected
  // attempt must retain both unsaved text and the intended link selection.
  await openEditor();await page.locator('#zone-name').fill('Entwurf bei Versionskonflikt behalten');
  const current=await command({action:'snapshot'});
  const concurrent=await page.request.patch(new URL('api/v1/zones/room',info.url).href,{
   data:{revision:current.selections.revision,ha_links:{}}});
  assert.equal(concurrent.status(),200);
  const afterConcurrent=await command({action:'snapshot'});
  assert.ok(afterConcurrent.selections.revision>current.selections.revision,'concurrent edit must actually advance the revision');
  await page.locator(linkSelector).selectOption('');await saveLinks();
  await page.waitForFunction(()=>!zoneSaving && document.getElementById('zone-message').textContent.includes('Entwurf bleibt erhalten'));
  assert.equal(await page.locator('#zone-name').inputValue(),'Entwurf bei Versionskonflikt behalten');
  assert.equal(await page.locator(linkSelector).inputValue(),'');
  assert.deepEqual(await command({action:'snapshot'}),afterConcurrent);
  await page.locator('#zone-cancel').click();
  await openEditor();await page.locator(linkSelector).selectOption('light.demo');
  await saveLinks();
  await page.waitForFunction(()=>!zoneFormOpen && !zoneSaving && !selectionBusy);
  assertLinkPreserved(await command({action:'snapshot'}));
  console.log('ok - missing/disabled/renamed links survive; replaced identity and stale revision preserve drafts without writes');
  await openZoneDoc();await page.locator('#ps-structure-verify').click();
  await page.waitForFunction(()=>document.getElementById('ps-structure-status').textContent==='Abweichungen in der Struktur');
  await page.locator('#ps-structure-sync').click();await page.getByRole('button',{name:'Genau diese Labels abgleichen',exact:true}).waitFor();
  assert.match(await page.locator('#ps-structure-plan').innerText(),/Hinzufügen:/);
  assert.equal((await command({action:'snapshot'})).metadata_calls,before.metadata_calls);
  await page.getByRole('button',{name:'Genau diese Labels abgleichen',exact:true}).click();
  await page.getByRole('button',{name:'Rücknahme vorbereiten',exact:true}).waitFor();
  const applied=await command({action:'snapshot'});assert.equal(applied.metadata_calls,before.metadata_calls+1);
  await page.getByRole('button',{name:'Plan schließen',exact:true}).click();await page.locator('#ps-structure-verify').click();
  await page.waitForFunction(()=>document.getElementById('ps-structure-status').textContent==='Struktur stimmt mit Home Assistant überein');
  const downloadEvent=page.waitForEvent('download');await page.locator('#ps-structure-export').click();const doc=await downloadEvent;
  const exported=JSON.parse(await fs.readFile(await doc.path(),'utf8'));assert.equal(exported.verification.state,'synchronized');
  assert.equal(exported.verification.control_accepted,false);assert.equal(exported.plans[0].state,'verified');
  assert.equal(exported.structure.ha_links.light_group.entity_id,'light.demo');
  assert.equal(exported.verification.ha_links.light_group.status,'bound');
  assert.equal(exported.verification.ha_links_control_accepted,false);
  const directory=process.env.PILOTSUITE_SCREENSHOTS||'/tmp/pilotsuite-structure-review';await fs.mkdir(directory,{recursive:true});
  for(const [width,theme] of [[1440,'light'],[820,'dark'],[390,'light'],[390,'dark']]){
   await page.setViewportSize({width,height:1000});await page.getByLabel('Farbschema').selectOption(theme);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   await page.evaluate(()=>scrollTo(0,0));
   await page.screenshot({path:path.join(directory,`foundation-documentation-${width}-${theme}.png`),fullPage:true});
  }
  await page.setViewportSize({width:1440,height:1100});await page.getByRole('link',{name:'Habituszonen',exact:true}).click();
  await page.screenshot({path:path.join(directory,'foundation-overview.png'),fullPage:true});
  await openEditor();await page.screenshot({path:path.join(directory,'foundation-editor.png'),fullPage:true});
  await page.locator('#zone-name').fill('Nicht speichern');await page.locator('#zone-cancel').click();
  assert.notEqual((await page.evaluate(()=>zoneDefinitions.find(z=>z.zone_id===selectionZone))).name,'Nicht speichern');
  await command({action:'member_identity',variant:'renamed'});
  await openZoneDoc();await page.locator('#ps-structure-verify').click();
  await page.waitForFunction(()=>document.getElementById('ps-structure-status').textContent==='Abweichungen in der Struktur');
  assert.match(await page.locator('#ps-structure-body').innerText(),/umbenannt/);
  await page.route('**/structure?verify=1',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'HA vorübergehend nicht erreichbar'})}));
  await page.locator('#ps-structure-verify').click();await page.waitForFunction(()=>document.getElementById('ps-structure-status').textContent==='HA-Prüfung nicht bestätigt');

  await page.unroute('**/structure?verify=1');await command({action:'member_identity',variant:'normal'});
  const beforeOverflow=await command({action:'snapshot'});
  await page.locator('#zone-new').click();await page.waitForFunction(()=>!zoneLabelBusy && zoneFormOpen);
  await page.locator('#zone-label-select').selectOption('setup_demo');
  await page.locator('#zone-areas input[value="room"]').check();
  await page.route('**/api/v1/zone-labels/setup_demo',route=>route.fulfill({status:400,contentType:'application/json',
    body:JSON.stringify({message:'Mehr als 500 Labelmitglieder; Label vor dem Import eingrenzen'})}),{times:1});
  await page.locator('#zone-label-import').click();
  await page.waitForFunction(()=>!zoneLabelBusy && zoneLabelOverflow);
  assert.equal(await page.evaluate(()=>zoneSetupDraft.entity_ids.length),0);
  await page.locator('#zone-candidates-import').click();
  await page.waitForFunction(()=>!zoneLabelBusy && zoneSetupRows.length>0);
  assert.equal(await page.evaluate(()=>zoneSetupRows.every(row=>row.label_observation==='present')),true);
  const checkedBeforeRetry=await page.evaluate(()=>[...zoneSetupDraft.entity_ids]);
  await page.route('**/api/v1/zone-labels/setup_demo',route=>route.fulfill({status:400,contentType:'application/json',
    body:JSON.stringify({message:'Mehr als 500 Labelmitglieder; Label vor dem Import eingrenzen'})}),{times:1});
  await page.locator('#zone-label-import').click();
  await page.waitForFunction(()=>!zoneLabelBusy);
  assert.deepEqual(await page.evaluate(()=>zoneSetupDraft.entity_ids),checkedBeforeRetry,'large-label retry preserves the curated draft');
  assert.equal((await command({action:'snapshot'})).metadata_calls,beforeOverflow.metadata_calls);
  await page.locator('#zone-cancel').click();
  await page.locator('#zone-new').click();await page.waitForFunction(()=>!zoneLabelBusy && zoneFormOpen);
  await page.locator('#zone-name').fill('Test Neue Zone');await page.locator('#zone-label-name').fill('Test Zonenlabel');
  await page.locator('#zone-extras').selectOption('binary_sensor.demo_motion');
  await page.locator('#zone-label-new').click();await page.locator('#zone-candidates-import').click();
  await page.waitForFunction(()=>!zoneLabelBusy && zoneSetupRows.length===1);
  await member('binary_sensor.demo_motion').locator('summary').click();
  assert.equal(await member('binary_sensor.demo_motion').getByLabel('Habitus Status',{exact:true}).isChecked(),true,'candidate import gets type default');
  assert.equal(await member('binary_sensor.demo_motion').getByLabel('Habitus Zone',{exact:true}).isChecked(),false);
  await member('binary_sensor.demo_motion').getByLabel('Habitus Status',{exact:true}).uncheck();

  await page.getByRole('button',{name:'Zone speichern',exact:true}).click();await page.waitForFunction(()=>!zoneSaving && !zoneFormOpen && !selectionBusy);
  assert.equal(await page.evaluate(()=>zoneDefinitions.find(z=>z.zone_id===selectionZone).enabled),false);
  await openEditor();await member('binary_sensor.demo_motion').locator('summary').click();
  assert.equal(await member('binary_sensor.demo_motion').getByLabel('Habitus Status',{exact:true}).isChecked(),false,'saved empty selection survives reopen');
  await page.locator('#zone-cancel').click();

  await openZoneDoc(page.locator('#ps-zone-grid article').filter({has:page.getByRole('heading',{name:'Test Neue Zone',exact:true})}));
  await page.locator('#ps-structure-sync').click();
  await page.getByRole('button',{name:'Genau diese Labels abgleichen',exact:true}).waitFor();
  assert.match(await page.locator('#ps-structure-plan').innerText(),/Zonenlabel anlegen: Test Zonenlabel/);
  await page.route('**/ontology/*/apply',async route=>{await route.fetch();await route.abort();},{times:1});
  await page.getByRole('button',{name:'Genau diese Labels abgleichen',exact:true}).click();
  await page.waitForFunction(()=>document.getElementById('ps-structure-plan').textContent.includes('Antwort offen'));
  assert.equal(await page.getByRole('button',{name:'Genau diese Labels abgleichen',exact:true}).count(),0);
  await page.getByRole('button',{name:'Gespeicherten Planstatus lesen',exact:true}).click();
  await page.getByRole('button',{name:'Rücknahme vorbereiten',exact:true}).waitFor();
  await page.getByRole('button',{name:'Plan schließen',exact:true}).click();await page.locator('#ps-structure-verify').click();
  await page.waitForFunction(()=>document.getElementById('ps-structure-status').textContent==='Struktur stimmt mit Home Assistant überein');
  assert.match(await page.locator('#ps-structure-body').innerText(),/Test Zonenlabel/);
    await page.locator('#ps-structure-body').getByText('Gespeicherte Änderungsbelege',{exact:true}).click();
  await page.locator('#ps-structure-body details button').first().click();
  await page.getByRole('button',{name:'Rücknahme vorbereiten',exact:true}).click();
  await page.getByRole('button',{name:'Genau diese Labels abgleichen',exact:true}).waitFor();
  await page.getByRole('button',{name:'Genau diese Labels abgleichen',exact:true}).click();
  await page.getByRole('button',{name:'Rücknahme vorbereiten',exact:true}).waitFor();
  await page.getByRole('button',{name:'Plan schließen',exact:true}).click();await page.locator('#ps-structure-verify').click();
  await page.waitForFunction(()=>document.getElementById('ps-structure-status').textContent==='Abweichungen in der Struktur');
  assert.equal(await page.evaluate(()=>structureData.plans.some(p=>p.details.restores)),true);
  const final=await command({action:'snapshot'});
  assert.equal(final.label_creates,before.label_creates+1);

  for(const key of ['helper_creates','output_calls','history_reads','automation_reads'])assert.equal(final[key],before[key],key);
  assert.deepEqual(errors,[]);
  console.log('ok - import, preserved decisions/drafts, label preview/apply/readback, documentation, responsive themes and failure states');

 }finally{if(browser)await browser.close();if(proc){proc.stdin.end();await exited;}if(data)await fs.rm(data,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
