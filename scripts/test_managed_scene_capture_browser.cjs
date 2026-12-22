const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.route('http://scene-fixture.test/**',route=>{
    const base=path.posix.basename(new URL(route.request().url()).pathname);
    if(base==='fixture')return route.fulfill({contentType:'text/html',body:'<main></main>'});
    if(['managed_scene_capture.js','zone_scene_capture_view.js','managed_scene_save_status.js'].includes(base))
      return route.fulfill({contentType:'application/javascript',path:path.join(__dirname,'../custom_components/pilotsuite_single_action',base)});
    return route.abort();
   });
   await page.goto('http://scene-fixture.test/fixture');
   await page.evaluate(async()=>{
    const {mountManagedSceneCapture}=await import('/managed_scene_capture.js');
    window.asks=[];window.saves=[];window.current=true;
    const anchor='binary_sensor.demo';
    const preview={anchor,rows:[
      {entity:'light.down',name:'Deckenlicht',state:{state:'off'}},
      {entity:'light.retro',name:'Retrolampe',state:{state:'on',brightness:89}},
    ]};
    window.review=(token,options={})=>{const ask=asks.at(-1);return {
      ...ask,status:'ready',receipt:token.repeat(32),
      rows:ask.selected.map(entity=>({entity,state:preview.rows.find(row=>row.entity===entity).state})),
      ...options
    };};
    mountManagedSceneCapture(document.querySelector('main'),{anchor,preview,isCurrent:()=>window.current,
      prepare:async ask=>{asks.push(ask);return new Promise(ok=>window.answer=ok);},
      submit:async request=>{saves.push(request);return {status:'stored_registration_pending',sceneUid:'pilotsuite_'+'a'.repeat(32)};}
    });
   });
   await page.getByRole('textbox',{name:'Szenenname'}).fill('Abend');
   const check=page.getByRole('button',{name:'Auswahl prüfen'});
   await check.press('Enter');
   assert.equal(await check.getAttribute('aria-disabled'),'true');
   assert.equal(await check.evaluate(el=>document.activeElement===el),true);
   await page.keyboard.press('Enter');
   assert.equal(await page.evaluate(()=>asks.length),1);
   await page.getByRole('checkbox',{name:'Retrolampe · Ein · 35 %'}).uncheck();
   await page.evaluate(()=>answer(review('a')));
   await page.waitForFunction(()=>document.querySelector('button[aria-disabled=true]')===null);
   assert.equal(await page.getByRole('button',{name:'Szene speichern'}).count(),0);
   await page.getByRole('button',{name:'Auswahl prüfen'}).click();
   await page.evaluate(()=>answer(review('x',{name:'Nicht die gewählte Szene'})));
   await page.getByText('Auswahl nicht bestätigt. Bitte Vorschau neu prüfen.').waitFor();
   assert.equal(await page.getByRole('button',{name:'Szene speichern'}).count(),0);
   await page.getByRole('button',{name:'Auswahl prüfen'}).click();
   await page.evaluate(()=>answer(review('y',{rows:[{entity:'light.down',state:{state:'on'}}]})));
   await page.getByText('Auswahl nicht bestätigt. Bitte Vorschau neu prüfen.').waitFor();
   assert.equal(await page.getByRole('button',{name:'Szene speichern'}).count(),0);
   await page.getByRole('button',{name:'Auswahl prüfen'}).click();
   await page.evaluate(()=>answer(review('b')));
   await page.getByRole('button',{name:'Szene speichern'}).waitFor();
   await page.evaluate(()=>{
    const button=[...document.querySelectorAll('button')].find(x=>x.textContent==='Szene speichern');
    button.click();button.click();
   });
   await page.getByText('Gespeichert. Home Assistant hat die Szene noch nicht als verfügbar bestätigt.').waitFor();
   assert.deepEqual(await page.evaluate(()=>asks[1]),{anchor:'binary_sensor.demo',name:'Abend',selected:['light.down']});
   assert.deepEqual(await page.evaluate(()=>saves),[{anchor:'binary_sensor.demo',receipt:'b'.repeat(32),confirmed:true}]);
   assert.equal(await page.getByRole('button',{name:'Szene starten'}).count(),0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.close();
  }
  console.log('WebKit: exact scene selection, changed preview invalidates receipt, one save, separate registration status');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
