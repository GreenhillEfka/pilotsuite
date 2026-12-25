'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.route('http://weather-settings.fixture/**',route=>route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='weather-settings.fixture',route=>route.abort());
  await page.goto('http://weather-settings.fixture/');await page.addScriptTag({path:path.join(root,bundled?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';
   const connection=Object.assign(new EventTarget(),{connected:true});
   const primary={entity:'weather.exact',registry_id:'a'.repeat(32),name:'Wetterbeobachtung mit ausgesprochen langem Quellenamen',selected:false};
   const secondary={entity:'weather.alternative',registry_id:'b'.repeat(32),name:'Alternative',selected:false};
   el.ha={connection,user:{id:'fixture',is_admin:true},states:{},panelContract:{legacy:false}};
   el.offline=false;el.nativeView='settings';el.settingsAnchor=null;
   window.ops=[];window.mode='selected';window.fixture=el;window.labels=[];window.late=null;
   el.nativeZoneEditorAvailable=()=>true;
   el.showNativeZoneEditor=(anchor,options)=>{labels.push({anchor,options});};
   el.call=async(op,args)=>{
    ops.push([op,args]);if(op!=='workspace'||!args.include_weather_choices)throw Error('unknown');
    const status=mode==='late'?'selected':mode==='duplicate'?'selected':mode;
    const weather_choices={schema:'pilotsuite/house-weather-choices/1',status:'observed',label_status:status,
     items:[{...primary,selected:status==='selected'},mode==='duplicate'?{...secondary,registry_id:primary.registry_id}:secondary]};
    if(mode==='old')return {};
    if(mode==='late')return new Promise(resolve=>window.late=()=>resolve({weather_choices}));
    return {weather_choices};
   };
   el.shadowRoot.replaceChildren();el.mountHouseWeatherChoices(el.seq);
  },bundled);
  const read=host.getByRole('button',{name:'Wetterquellen lesen',exact:true});
  assert.equal(await page.evaluate(()=>ops.length),0);
  await read.press('Enter');
  const rows=host.getByRole('list',{name:'Lesbare Home-Assistant-Wetterquellen',exact:true});
  await rows.waitFor();assert.equal(await rows.getByText(/Zugeordnet$/).count(),1);
  assert(await rows.evaluate(el=>el.clientWidth>=el.scrollWidth&&[...el.children].every(row=>row.clientWidth>=row.scrollWidth)));
  for(const [mode,message] of [['unassigned','Keine Wetterreferenz zugeordnet.'],['conflict','Die Wetterreferenz ist nicht eindeutig. Prüfe das Label im Zonen-Editor.'],['missing','Das Home-Assistant-Label „PilotSuite Wetterreferenz“ fehlt.'],['old','Die Wetterquellen sind mit dieser Anbindung nicht verfügbar.'],['duplicate','Die Wetterquellen sind mit dieser Anbindung nicht verfügbar.']]){
   await page.evaluate(value=>window.mode=value,mode);await read.press('Enter');
   await host.getByText(message,{exact:true}).waitFor();
   if(mode==='missing'){
    assert.deepEqual(await page.evaluate(()=>labels),[],'no passive editor activation before deliberate click');
    await host.getByRole('button',{name:'Labels im Zonen-Editor öffnen',exact:true}).press('Enter');
   }
  }
  assert.deepEqual(await page.evaluate(()=>labels),[{anchor:null,options:{focusLabels:true,managementExplicit:true}}]);
  await page.evaluate(()=>mode='late');await read.press('Enter');await page.waitForFunction(()=>window.late!==null);
  await page.evaluate(()=>{fixture.ha.connection.dispatchEvent(new Event('disconnected'));late();});
  assert.equal(await rows.count(),0);assert.equal(contextPages(),1);
  assert.deepEqual(await page.evaluate(()=>ops),Array.from({length:7},()=>['workspace',{include_weather_choices:true}]));
  function contextPages(){return browser.contexts().flatMap(c=>c.pages()).length;}
  console.log((bundled?'App packed':'Native')+' '+width+': deliberate catalogue only, selected/unassigned/missing/conflict and stale-safe, no new window or write');await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
