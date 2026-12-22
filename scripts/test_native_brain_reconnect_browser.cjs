'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
 const page=await browser.newPage({viewport:{width,height:820}});
  const source=name=>path.resolve(__dirname,'../custom_components/pilotsuite_single_action',name);
  const assets={'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
  await page.route('http://brain-jump.test/**',r=>{
   const asset=assets[new URL(r.request().url()).pathname.slice(1)];
   return asset?r.fulfill({contentType:'application/javascript',path:source(asset)}):
     r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.hostname!=='brain-jump.test',r=>r.abort());
  await page.goto('http://brain-jump.test/');
  await page.addScriptTag({path:source('zone.js')});
  await page.locator('ps-zone-action').evaluate(host=>{
   const current=Object.assign(new EventTarget(),{connected:true}),anchor='binary_sensor.arbeitszimmer';
   window.ops=[];
   host.hass={connection:current,user:{id:'fixture',is_admin:false},states:{},callWS:async req=>{
    window.ops.push(req);
    if(req.type.endsWith('/brain_topology'))return {rules:[]};
    return req.anchor?{zone:'Arbeitszimmer',presence:'off',members:[],sensors:{items:[]}}:
      {zones:[{anchor,name:'Arbeitszimmer',state:'off'}]};
   }};
   host.openView('brain',{anchor});
   window.disconnect=()=>current.dispatchEvent(new Event('disconnected'));
   window.reconnect=()=>current.dispatchEvent(new Event('ready'));
  });
  const scene=page.getByRole('heading',{name:'Zonenkarte: Arbeitszimmer',exact:true});
  await scene.waitFor();
  await page.evaluate(()=>window.disconnect());
  await page.getByText('Verbindung getrennt',{exact:true}).waitFor();
  await page.evaluate(()=>window.reconnect());
  await scene.waitFor();
  assert.equal(await page.evaluate(()=>window.ops.filter(req=>req.anchor==='binary_sensor.arbeitszimmer').length),2);
  assert.equal(await page.evaluate(()=>window.ops.every(req=>req.type.endsWith('/workspace'))),true);
  await page.locator('ps-zone-action').evaluate(host=>{
   host.hass={...host.ha,user:{id:'fixture-admin',is_admin:true}};host.openView('brain');
  });
  const activity=page.getByRole('region',{name:'Live-Aktivität und Regelspuren'});
  await activity.getByRole('button',{name:'Live beobachten',exact:true}).waitFor();
  const positions=await page.locator('ps-zone-action').evaluate(host=>{
   const root=host.shadowRoot,tools=root.querySelector('.ps-brain-activity-controls');
   return [tools.getBoundingClientRect().bottom,root.querySelector('.brain-figure').getBoundingClientRect().top];
  });
  assert.ok(positions[0]<=positions[1],'live controls precede the map');
  assert.equal(await page.evaluate(()=>window.ops.every(req=>req.type.endsWith('/workspace'))),true,
               'overview does not automatically start observation');
  await page.getByRole('button',{name:'In Arbeitszimmer zoomen',exact:true}).click();
  await scene.waitFor();
  await activity.getByText('Regelspuren lesen oder Live-Beobachtung bewusst starten.',{exact:true}).waitFor();
  assert.equal(await activity.getByRole('button',{name:'Live beobachten',exact:true}).getAttribute('aria-pressed'),'false');
  assert.equal(await page.evaluate(()=>window.ops.every(req=>req.type.endsWith('/workspace')||req.type.endsWith('/brain_topology'))),true,
               'entering the zone does not automatically start recurring trace reads');
  console.log(`Brain anchor-only handoff and reconnect restore the same zone with only scoped reads at ${width}px`);
  await page.close();
 }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
