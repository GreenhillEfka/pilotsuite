'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{for(const width of [320,1280]){
 const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
 const source=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
 const assets={'zone.js':'zone.js','brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
 await page.route('http://observation.fixture/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?route.fulfill({contentType:'text/javascript; charset=utf-8',path:path.join(source,file)}):route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset="utf-8"><script src="/zone.js"></script>'});});
 await page.route(url=>url.hostname!=='observation.fixture',route=>route.abort());await page.goto('http://observation.fixture/');
 await page.evaluate(()=>{
  const a='binary_sensor.fixture_a',b='binary_sensor.fixture_b',c='binary_sensor.fixture_c',light='light.fixture';const ids=[a,b,c];
  const scope=anchor=>({zone:anchor===a?'Fixture A':anchor===b?'Fixture B':'Fixture C',presence:'off',members:anchor===a?[{entity:light,name:'Fixturelicht'}]:[],sensors:{items:[],truncated:false},subrooms:[],scenes:[],manual_light_observation:true});
  const states=Object.fromEntries(ids.map(id=>[id,{entity_id:id,state:'off',attributes:{}}]));states[light]={entity_id:light,state:'off',attributes:{}};
  const panel=document.createElement('ps-zone-action');panel.start=()=>{};panel.offline=false;window.panel=panel;window.calls=[];window.pending=[];
  const connection=Object.assign(new EventTarget(),{connected:true});panel.ha={user:{id:'fixture',is_admin:true},connection,states,panelContract:{legacy:false}};
  panel.call=(op,args)=>{calls.push([op,args]);if(args.anchor&&!ids.includes(args.anchor))throw Error('wrong scope');if(op==='workspace')return Promise.resolve(args.anchor?scope(args.anchor):{zones:ids.map(anchor=>({anchor,name:scope(anchor).zone,state:'off'}))});if(op==='brain_topology')return Promise.resolve({rules:[]});if(op==='brain_runs')return Promise.resolve({runs:[],active_paths:[]});if(op==='manual_light_observation'){if(args.operation!=='read')throw Error('unexpected observation write');return new Promise((resolve,reject)=>pending.push({anchor:args.anchor,resolve,reject}));}return Promise.reject(Error('unsupported fixture'))};
  document.body.append(panel);window.openZone=anchor=>{panel.anchor=anchor;return panel.showWorkspace();};void openZone(a);
 });
 const area=page.locator('[data-ps-section="manual-light-observation"]'),read=area.getByRole('button',{name:'Beobachtung prüfen'});
 const requests=()=>page.evaluate(()=>calls.filter(([op])=>op==='manual_light_observation').map(([,args])=>args));
 const answer=async(mode='running')=>page.evaluate(mode=>{const p=pending.shift();if(mode==='running')p.resolve({status:'observing',positive_count:3,attested_arrival_count:2,complete_coverage:false,arrival_draft_readiness:{minimum_distinct_completed_arrivals:3,targets:[{entity:'light.fixture',attested_completed_arrivals:3,ready_for_review:true}]}});else p.reject(Error('unavailable'));},mode);
 const pending=()=>page.waitForFunction(()=>window.pending.length===1);
 await area.waitFor();await pending();assert.deepEqual(await requests(),[{anchor:'binary_sensor.fixture_a',operation:'read'}]);assert(await read.isDisabled());
 await answer();await area.getByText('Bisher in dieser Beobachtung bestätigt: 3 manuelle Einschaltungen.').waitFor();await area.getByText(/Diagnose: 2 belegte Ankünfte/).waitFor();
 assert.equal((await requests()).length,1);assert.equal(await area.locator('textarea').isVisible(),false);
 // No polling, unrelated state preserves the rendered count.
 await page.evaluate(()=>{panel.hass={...panel.ha,states:{...panel.ha.states}};});assert.equal((await requests()).length,1);
 // A rapid zone change while read is outstanding fences the old result and
 // coalesces the waiting destination. The intermediate zone never reads.
 await read.click();await pending();await page.evaluate(()=>void openZone('binary_sensor.fixture_b'));await page.getByRole('heading',{name:'Fixture B',exact:true}).waitFor();await page.evaluate(()=>void openZone('binary_sensor.fixture_c'));await page.getByRole('heading',{name:'Fixture C',exact:true}).waitFor();assert.equal((await requests()).length,2);
 await answer();await pending();assert.equal((await requests()).length,3);assert.equal((await requests())[2].anchor,'binary_sensor.fixture_c');assert.equal(await area.getByText(/Bisher in dieser Beobachtung bestätigt/).count(),0);
 await answer('no-session');await area.getByText('Keine laufende Beobachtung bestätigt.').waitFor();assert.equal((await requests()).length,3);
 await read.click();await pending();await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});await answer();await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});await area.getByText('Beobachtungsstatus nicht aktuell.').waitFor();assert.equal(await area.getByText(/Bisher in dieser Beobachtung/).count(),0);assert.equal((await requests()).length,4);
 await read.click();await pending();await page.evaluate(()=>{panel.hass={...panel.ha,user:{...panel.ha.user,is_admin:false}};});await answer();await area.getByText('Beobachtungsstatus nicht aktuell.').waitFor();assert.equal(await area.getByText(/Bisher in dieser Beobachtung/).count(),0);assert(await read.isDisabled());assert.equal((await requests()).length,5);
 assert((await requests()).every(row=>row.operation==='read'));
 console.log(width+': actual native Zone existing observation auto one scoped read, no poll/write, rapid switch queue, absent/hidden/revoked stale discarded');await page.close();
}}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
