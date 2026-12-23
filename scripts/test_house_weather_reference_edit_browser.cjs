'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.route('http://weather-edit.fixture/**',route=>route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='weather-edit.fixture',route=>route.abort());
  await page.goto('http://weather-edit.fixture/');await page.addScriptTag({path:path.join(root,bundled?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';
   const connection=Object.assign(new EventTarget(),{connected:true}), entity='weather.exact',registry_id='a'.repeat(32);
   const other='weather.other', id2='b'.repeat(32),label='pilotsuite_wetterreferenz';
   el.ha={connection,user:{id:'fixture',is_admin:true},config:{version:'2026.12.3'},states:{},entities:{},panelContract:{legacy:false}};
   el.offline=false;el.nativeView='settings';el.settingsAnchor=null;
   window.ops=[];window.fixture=el;window.labels=new Set(['daily','family']);window.mode='good';window.late=null;
   let revision=0, issued=null;
   const stamp=()=>String(++revision).padStart(64,'0');let active=stamp();
   const summary=()=>{const present=labels.has(label);return {entity,registry_id,present,assign_available:!present,remove_available:present,revision:active};};
   el.call=async(op,args)=>{
    ops.push([op,args]);
    if(op==='workspace'){
     if(!args.include_weather_choices)throw Error('catalogue');
     const present=labels.has(label);
     return {weather_choices:{schema:'pilotsuite/house-weather-choices/1',status:'observed',
      label_status:mode==='conflict'?'conflict':present?'selected':'unassigned',
      items:[{entity,registry_id,name:'Wetterquelle am Haus mit einem sehr langen Gerätenamen',selected:present&&mode!=='conflict'},
       {entity:other,registry_id:id2,name:'Andere Wetterquelle',selected:false}]}};
    }
    if(op!=='weather_reference'||args.entity!==entity||args.registry_id!==registry_id||mode==='unsupported')throw Error('unavailable');
    const original=summary();
    if(args.action==='inspect')return original;
    if(args.revision!==active||args.present===original.present)throw Error('stale');
    if(args.action==='preview'){
     issued={present:args.present,stamp:active,preview:'x'.repeat(32)};
     const reply={...original,desired:args.present,preview:issued.preview};
     if(mode==='late')return new Promise(resolve=>window.late=()=>resolve(reply));
     return reply;
    }
    if(args.action==='save'){
     if(!issued||issued.preview!==args.preview||issued.present!==args.present||issued.stamp!==active)throw Error('replay');
     issued=null;
     if(mode==='stale')throw Error('changed');
     assertNeverOtherLabel(args.present);
     active=stamp();return summary();
    }
    throw Error('unexpected operation');
   };
   function assertNeverOtherLabel(present){if(present)labels.add(label);else labels.delete(label);}
   window.revoke=()=>{el.ha.user.is_admin=false;el.historyScopeGeneration=(el.historyScopeGeneration??0)+1;el.syncHouseWeatherChoices();};
   el.shadowRoot.replaceChildren();el.mountHouseWeatherChoices(el.seq);
  },bundled);
  const read=host.getByRole('button',{name:'Wetterquellen lesen',exact:true});
  const inspect=host.getByRole('button',{name:'Zuordnung prüfen',exact:true});
  const select=host.getByRole('combobox',{name:/Wetterquelle auswählen/});
  const preview=desired=>host.getByRole('button',{name:'Wetterreferenz '+(desired?'zuordnen':'entfernen')+' vorbereiten',exact:true});
  const confirm=desired=>host.getByRole('button',{name:'Wetterreferenz '+(desired?'zuordnen':'entfernen')+' bestätigen',exact:true});
  const cancel=host.getByRole('button',{name:'Abbrechen',exact:true});
  const calls=()=>page.evaluate(()=>ops.map(([op,args])=>op==='workspace'?'read':args.action));
  const readChoose=async()=>{
   await read.press('Enter');await select.waitFor();await select.selectOption('weather.exact');assert.equal(await inspect.isEnabled(),true);
  };
  const reviewed=async desired=>{await readChoose();await inspect.press('Enter');await preview(desired).waitFor();await preview(desired).press('Enter');await confirm(desired).waitFor();};
  assert.deepEqual(await calls(),[]);
  await reviewed(true);
  assert.deepEqual(await calls(),['read','inspect','preview']);
  const change=host.getByText(/^Hinzufügen: Label/);assert.match(await change.textContent(),/weather\.exact.*Alle anderen Labels bleiben unverändert/);
  assert(await change.evaluate(node=>node.clientWidth>=node.scrollWidth));
  assert(await cancel.evaluate(el=>el.getRootNode().activeElement===el),'safe cancel receives preview focus');
  await cancel.press('Enter');assert.equal(await confirm(true).count(),0);
  assert.deepEqual(await calls(),['read','inspect','preview']);
  await inspect.press('Enter');await preview(true).press('Enter');
  await confirm(true).evaluate(el=>{el.click();el.click();});
  await host.getByText(/^Wetterreferenz zugeordnet\./).waitFor();
  assert.deepEqual(await calls(),['read','inspect','preview','inspect','preview','save']);
  assert.deepEqual(await page.evaluate(()=>[...labels]),['daily','family','pilotsuite_wetterreferenz']);
  await reviewed(false);
  assert.deepEqual(await select.locator('option').evaluateAll(nodes=>nodes.map(el=>el.value)),['','weather.exact']);
  await confirm(false).press('Enter');await host.getByText(/^Wetterreferenz entfernt\./).waitFor();
  assert.deepEqual(await page.evaluate(()=>[...labels]),['daily','family']);
  await reviewed(true);await page.evaluate(()=>mode='stale');await confirm(true).press('Enter');
  await host.getByText(/Speicherergebnis nicht bestätigt/).waitFor();assert.equal(await confirm(true).count(),0);
  assert.deepEqual(await page.evaluate(()=>[...labels]),['daily','family']);
  await page.evaluate(()=>mode='unsupported');await readChoose();await inspect.press('Enter');
  await host.getByText(/Zuordnung ist nicht mehr eindeutig oder nicht verfügbar/).waitFor();assert.equal(await confirm(true).count(),0);
  await page.evaluate(()=>mode='conflict');await read.press('Enter');await host.getByText(/Wetterreferenz ist nicht eindeutig/).waitFor();
  assert.equal(await select.count(),0);
  await page.evaluate(()=>mode='late');await readChoose();await inspect.press('Enter');await preview(true).press('Enter');
  await page.waitForFunction(()=>window.late!==null);await page.evaluate(()=>{revoke();late();});assert.equal(await confirm(true).count(),0);
  assert.equal(await read.isEnabled(),false);assert.equal(browser.contexts().flatMap(c=>c.pages()).length,1);
  assert.equal((await calls()).filter(op=>op==='save').length,3,'no automatic or repeated save');
  console.log((bundled?'App packed':'Native')+' '+width+': deliberate catalogue, inspect, exact preview and single confirm; cancel/no-transfer/stale/old/role clear; other labels preserved');await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
