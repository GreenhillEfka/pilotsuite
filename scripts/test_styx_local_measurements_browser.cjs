'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{for(const app of [false,true])for(const width of [320,1280]){
 const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
 const source=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
 await page.route('http://styx-measure.fixture/**',route=>new URL(route.request().url()).pathname==='/zone.js'?route.fulfill({contentType:'text/javascript; charset=utf-8',path:path.join(source,app?'zone-v27.js':'zone.js')}):route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset="utf-8"><script src="/zone.js"></script>'}));
 await page.route(url=>url.hostname!=='styx-measure.fixture',route=>route.abort());await page.goto('http://styx-measure.fixture/');
 await page.evaluate(app=>{
  const panel=document.createElement('ps-zone-action');panel.start=()=>{};panel.offline=false;if(app)panel.dataset.pilotAppShell='true';window.panel=panel;
  panel.ha={user:{id:'fixture',is_admin:true},connection:Object.assign(new EventTarget(),{connected:true}),states:{},panels:{}};
  window.calls=[];window.hold=false;window.release=null;
  panel.call=(op,args)=>{
   calls.push([op,args]);if(op!=='dialog')throw Error('must only use local dialog');
   const question=args.question;
   const reply=question.includes('Temperatur')?{code:'measurement',answer:'Laborbüro: Temperatur 21,5 °C. Aktueller eindeutig zugeordneter Messwert. Kein Geräteauftrag.',choices:[]}:
    question.includes('Luftfeuchte')||question.includes('Luftfeuchtigkeit')?{code:'measurement',answer:'Laborbüro: Luftfeuchtigkeit 45 %. Aktueller eindeutig zugeordneter Messwert. Kein Geräteauftrag.',choices:[]}:
    question.includes('Lux')?{code:'measurement',answer:'Laborbüro: Beleuchtungsstärke 30 lx. Aktueller eindeutig zugeordneter Messwert. Kein Geräteauftrag.',choices:[]}:
    {code:'measurement_unavailable',answer:'Laborbüro: Kein eindeutiger aktueller Messwert bestätigt. Kein Geräteauftrag.',choices:[]};
   return hold?new Promise(resolve=>window.release=()=>resolve(reply)):Promise.resolve(reply);
  };
  document.body.append(panel);window.open=()=>panel.showNativeStyx({focus:true});void open();
 },app);
 const field=page.getByRole('textbox',{name:'Frage zur Zone',exact:true}),send=page.getByRole('button',{name:'Auskunft prüfen',exact:true});
 const examples=page.getByRole('group',{name:'Beispielfragen einsetzen'});
 const read=()=>page.evaluate(()=>calls);
 await field.waitFor();
 const hermes=page.locator('[data-ps-hermes-manual-boundary]');
 assert.equal(await hermes.count(),1);
 assert.match(await hermes.innerText(),/Einstellungen → Apps → PilotSuite → Konfiguration.*Hermes \(lokal\) · API-Passwort/);
 assert.match(await hermes.innerText(),/optionalen Einstellungen.*https:\/\/homeassistant.local:8443/);
 assert.match(await hermes.innerText(),/Modellkatalog, nicht den Chat.*gesperrt/);
 assert.equal(await hermes.locator('a,button,input').count(),0);
 assert.deepEqual(await read(),[]);assert.equal(page.context().pages().length,1);
 for(const [caption,question,answer] of [
  ['Temperatur','Wie ist die Temperatur in Laborbüro?','Temperatur 21,5 °C'],
  ['Luftfeuchtigkeit','Wie ist die Luftfeuchtigkeit in Laborbüro?','Luftfeuchtigkeit 45 %'],
  ['Lux','Wie hoch ist der Lux-Messwert in Laborbüro?','Beleuchtungsstärke 30 lx']]){
   const before=await read();await examples.getByRole('button',{name:caption,exact:true}).click();
   assert.match(await field.inputValue(),/\[Bereich\]/);assert.deepEqual(await read(),before);
   await field.fill(question);await send.click();await page.getByText(new RegExp(answer.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))).waitFor();
   assert.deepEqual((await read()).at(-1),['dialog',{question}]);
   await page.getByRole('button',{name:'Neue Frage',exact:true}).click();
  }
 await field.fill('Helligkeit im Laborbüro?');await send.click();await page.getByText(/Kein eindeutiger aktueller Messwert bestätigt/).waitFor();
 await page.getByRole('button',{name:'Neue Frage',exact:true}).click();
 await page.evaluate(()=>{hold=true;});await field.fill('Temperatur im Laborbüro?');await send.click();await page.waitForFunction(()=>!!window.release);
 await page.evaluate(()=>void open());await field.waitFor();await page.evaluate(()=>release());await page.waitForTimeout(100);
 assert.equal(await page.getByText(/Temperatur 21,5 °C/).count(),0);
 assert.equal((await read()).length,5);assert((await read()).every(([op])=>op==='dialog'));assert.equal(page.url(),'http://styx-measure.fixture/');
 console.log((app?'App packaged':'Native')+' '+width+': current temperature/humidity/Lux local text, exact explicit drafts, unavailable neutral, late discard, no provider/history/control');
 await page.close();
}}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
