'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
 for(const width of [320,1280])for(const app of [false,true]){
  const page=await browser.newPage({viewport:{width,height:720}});let images=0;
  const source=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/zone-media-detail-v1.js':'../custom_components/pilotsuite_single_action/zone_media_detail.js');
  await page.route('https://media-artwork.fixture/**',r=>{
   const leaf=new URL(r.request().url()).pathname;
   if(leaf==='/detail.js')return r.fulfill({contentType:'text/javascript',path:source});
   if(leaf==='/api/media_player_proxy/media_player.demo'){images++;return r.fulfill({contentType:'image/svg+xml',headers:{'cache-control':'no-store'},body:'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'});}
   return r.fulfill({contentType:'text/html',body:'<main></main>'});
  });
  await page.route(url=>url.hostname!=='media-artwork.fixture',r=>r.abort());await page.goto('https://media-artwork.fixture/');
  await page.evaluate(async()=>{
   const {mountZoneMediaDetail}=await import('/detail.js');const entity='media_player.demo',anchor='binary_sensor.demo';
   window.calls=[];window.detail=mountZoneMediaDetail(document.querySelector('main'),{anchor,entity,onAction:async msg=>{calls.push(msg);return {submitted:true};}});
   window.data={anchor,entity,readable:true,name:'Player',revision:'r0',state:{entity_id:entity,state:'playing',attributes:{source:'Radio',media_title:'Same title',entity_picture:'/api/media_player_proxy/media_player.demo?cache=track1',volume_level:.25,source_list:['Radio','Other']}},capabilities:{pause:true,volume:true,source:true}};
   detail.update(data);window.first=document.querySelector('img');window.oldPause=[...document.querySelectorAll('button')].find(el=>el.textContent==='Pause');
   window.visits=0;window.removals=0;window.observer=new MutationObserver(records=>{for(const r of records){for(const node of r.addedNodes)if(node.nodeName==='IMG')visits++;for(const node of r.removedNodes)if(node.nodeName==='IMG')removals++;}});
   observer.observe(document.querySelector('.ps-media-detail'),{childList:true});
  });
  await page.waitForFunction(()=>document.querySelector('img')?.complete&&document.querySelector('img')?.naturalWidth>0);
  const initial=images;let replacements=0;
  for(let i=1;i<=20;i++){
   const replaced=await page.evaluate(i=>{data={...data,revision:'r'+i,state:{...data.state,attributes:{...data.state.attributes}}};detail.update(data);return document.querySelector('img')!==first;},i);
   replacements+=Number(replaced);await page.waitForFunction(()=>document.querySelector('img')?.complete&&document.querySelector('img')?.naturalWidth>0);
  }
  const elements=await page.evaluate(()=>({adds:visits,removals,calls:calls.length}));
  console.log(`${app?'App':'Native'} ${width}: 20 readbacks -> ${replacements} image replacements, ${elements.adds} adds/${elements.removals} removals, ${images-initial} additional local proxy requests`);
  assert.equal(replacements,0);assert.deepEqual(elements,{adds:0,removals:0,calls:0});assert.equal(images-initial,0);
  await page.evaluate(()=>oldPause.click());assert.equal(await page.evaluate(()=>calls.length),0,'old revision control remains stale');
  await page.getByRole('button',{name:'Pause',exact:true}).click();await page.getByText('Befehl gesendet.',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>calls.map(x=>[x.kind,x.revision])),[['pause','r20']]);
  assert.equal(await page.evaluate(()=>document.querySelector('img')===first),true,'command progress does not rebuild unchanged artwork');
  await page.evaluate(()=>{data.state.attributes.media_title='New title';detail.update(data);});
  assert.equal(await page.evaluate(()=>document.querySelector('img')===first),false,'new track refreshes artwork even with same URL');
  await page.evaluate(()=>{window.track2=document.querySelector('img');data.state.attributes.entity_picture='/api/media_player_proxy/media_player.demo?cache=track2';detail.update(data);});
  assert.equal(await page.evaluate(()=>document.querySelector('img')===track2),false,'new exact proxy path replaces artwork');
  await page.evaluate(()=>detail.update({...data,readable:false}));assert.equal(await page.locator('img').count(),0);
  await page.evaluate(()=>detail.update({...data,entity:'media_player.foreign'}));assert.equal(await page.locator('img').count(),0);
  await page.evaluate(()=>detail.update(data));await page.locator('img').waitFor();assert.equal(await page.evaluate(()=>document.querySelector('img')===track2),false,'withdrawal never reuses prior image');
  await page.evaluate(()=>detail.destroy());assert.equal(await page.locator('img').count(),0);assert.equal(await page.evaluate(()=>calls.length),1);
  await page.close();
 }
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
