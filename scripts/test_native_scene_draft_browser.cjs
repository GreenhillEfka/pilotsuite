'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=name=>path.resolve(__dirname,'../custom_components/pilotsuite_single_action',name);
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.route('http://scene-draft.fixture/**',route=>{
   const name=new URL(route.request().url()).pathname;
   if(name==='/zone-scene-capture-v1.js')return route.fulfill({contentType:'application/javascript',path:source('zone_scene_capture_view.js')});
   return route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.hostname!=='scene-draft.fixture',r=>r.abort());
  await page.goto('http://scene-draft.fixture/');await page.addScriptTag({path:source('zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate(el=>{
   const anchor='binary_sensor.fixture_zone',light='light.fixture_a',other='light.fixture_b',scene='scene.fixture_saved',revision='fixture-revision';
   const connection=Object.assign(new EventTarget(),{connected:true});
   const list=[{entity:light,name:'Arbeitslicht',state:{state:'off'}},{entity:other,name:'Leselicht',state:{state:'on',brightness:100,color_mode:'brightness'}}];
   const stored=[{entity:light,name:'Arbeitslicht',status:'changed',current:{state:'off'},target:{state:'on',brightness:120}},
     {entity:other,name:'Leselicht',status:'changed',current:{state:'on',brightness:100},target:{state:'off'}}];
   window.stored=stored;window.calls=[];window.hold=false;window.release=null;window.withdraw=false;
   el.hass={connection,user:{id:'fixture',is_admin:true},states:{
     [light]:{entity_id:light,state:'off',attributes:{supported_color_modes:['brightness']}},
     [other]:{entity_id:other,state:'on',attributes:{brightness:100,supported_color_modes:['brightness']}}
   },callWS:async req=>{
    calls.push(req);
    if(req.type.endsWith('/workspace'))return req.anchor?
      {zone:'Testzone',presence:'off',members:list.map(({entity,name})=>({entity,name})),sensors:{items:[]},scenes:[{entity:scene,name:'Gespeicherte Testszene',revision,targets:2}]}:{zones:[{anchor,name:'Testzone',state:'off'}]};
    if(req.type.endsWith('/scene_capture_preview')){
     const result={anchor,rows:window.withdraw?[list[1]]:list,excluded:0,writable:false};
     if(window.hold)return new Promise(resolve=>window.release=()=>resolve(result));
     return result;
    }
    if(req.type.endsWith('/scene_difference'))return {entity:scene,revision,rows:stored};
    if(req.type.endsWith('/end_status'))return {available:false};
    if(req.type.endsWith('/inspect'))return {};
    return {};
   }};
   el.openView('zones',{anchor});
  });
  const scene=host.locator('[data-ps-section="scene"]'),disclosure=scene.getByText('So gefällt’s mir · Szenenvorschau',{exact:true});
  await disclosure.click();
  const draft=scene.locator('[data-ps-scene-draft]').first();
  await draft.locator('summary').click();
  const calls=()=>page.evaluate(()=>window.calls.filter(row=>row.type.endsWith('/scene_capture_preview')||row.type.endsWith('/scene_difference')).map(row=>row.type));
  assert.deepEqual(await calls(),['pilotsuite_single_action/scene_capture_preview']);
  const target=draft.getByRole('combobox',{name:'Sollzustand: Arbeitslicht'});
  await target.selectOption('on');
  await draft.getByRole('checkbox',{name:'Helligkeit vorgeben: Arbeitslicht'}).check();
  await draft.getByRole('slider',{name:'Sollhelligkeit: Arbeitslicht'}).fill('128');
  await draft.getByRole('combobox',{name:'Sollzustand: Leselicht'}).selectOption('off');
  assert.equal((await calls()).length,1);
  const review=draft.getByRole('button',{name:'Entwurf mit aktuellem Licht vergleichen'});
  await review.click();
  const diff=draft.getByRole('list',{name:'Soll-Ist-Vergleich des Szenenentwurfs'});
  await diff.getByText('Arbeitslicht: Aus → Ein · 50 % · Ändert sich',{exact:true}).waitFor();
  await diff.getByText(/Leselicht: Ein · 39 % → Aus · Ändert sich/).waitFor();
  assert.equal((await calls()).length,2);
  assert.equal(await draft.getByRole('button',{name:/Szene speichern|Jetzt starten|Live-Test/}).count(),0);
  assert.equal(await draft.evaluate(el=>el.getBoundingClientRect().right<=innerWidth),true);
  await page.evaluate(()=>window.hold=true);await review.click();await page.waitForFunction(()=>!!window.release);
  await target.selectOption('off');await page.evaluate(()=>{window.hold=false;window.release();});
  await review.waitFor();assert.equal(await diff.locator('li').count(),0,'edited draft invalidates delayed comparison');
  await page.evaluate(()=>window.withdraw=true);await review.click();
  await diff.getByText(/Arbeitslicht: Nicht vergleichbar → Aus · Nicht vergleichbar/).waitFor();
  const card=scene.locator('section.ps-device-frame').filter({hasText:'Gespeicherte Testszene'});
  await card.getByText('Aktuell und Szene vergleichen',{exact:true}).click();
  const copy=card.locator('[data-ps-scene-draft]');await copy.locator('summary').click();
  assert.equal(await copy.getByRole('combobox',{name:'Sollzustand: Arbeitslicht'}).inputValue(),'on');
  await copy.getByRole('combobox',{name:'Sollzustand: Arbeitslicht'}).selectOption('off');
  await copy.getByRole('button',{name:'Entwurf mit aktuellem Licht vergleichen'}).click();
  await copy.getByText('Arbeitslicht: Aus → Aus · Unverändert',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.stored[0].target.state),'on','original untouched');
  assert(await page.evaluate(()=>calls.every(row=>!['call_service','pilotsuite_single_action/confirm','pilotsuite_single_action/managed_scene_prepare','pilotsuite_single_action/managed_scene_confirm','pilotsuite_single_action/scene_preview'].includes(row.type))));
  await page.close();console.log(width+': native local scene draft and exact saved copy, on/off/dim compare, stale/revoked honest, original untouched and zero writes');
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
