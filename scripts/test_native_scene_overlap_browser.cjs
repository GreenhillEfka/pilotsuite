'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
 for(const width of [320,1280])for(const app of [false,true]){
  const page=await browser.newPage({viewport:{width,height:720}});
  await page.route('http://scene-overlap.test/**',r=>r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='scene-overlap.test',r=>r.abort());await page.goto('http://scene-overlap.test/');
  await page.addScriptTag({path:path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'../custom_components/pilotsuite_single_action/zone.js')});
  const host=page.locator('ps-zone-action');await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';const scene='scene.fixture',light='light.fixture',anchor='binary_sensor.demo',revision='scene-r1',token='a'.repeat(64);
   el.ha={user:{id:'fixture',is_admin:true},states:{[scene]:{state:'scenedate'},[light]:{state:'on'}},entities:{},connection:Object.assign(new EventTarget(),{connected:true})};el.offline=false;window.reads=[];window.current=true;
   el.call=(operation,args)=>new Promise(resolve=>reads.push({operation,args,resolve}));
   const node=document.createElement('section');el.shadowRoot.append(node);window.clear=el.mountSceneOverlapReview(node,{anchor,entity:scene,revision},
    {overlap_revision:token,rows:[{entity:light,name:'Fixture light',target:{state:'off'}}]},()=>window.current);
   window.report={entity:scene,revision,overlap_review:{revision:token,coverage:'literal_zone_rules_only',truncated:false,rows:[{entity:light,rule:'automation.fixture',rule_name:'Fixture Rule',direction:'on'}]}};
  },app);
  const button=host.getByRole('button',{name:'Wer steuert dieses Ziel noch?',exact:true});assert.equal(await page.evaluate(()=>reads.length),0);
  if(app){assert.equal(await button.count(),0);await page.close();continue;}
  await button.click();await page.evaluate(()=>reads[0].resolve(report));
  const row=host.getByText('Fixture light: Fixture Rule → Ein',{exact:true});await row.waitFor();
  await host.getByText('Bei der Prüfung konfigurierte Gegenrichtung; aktueller HA-Regelstatus nicht bestätigt. Zeitpunkt/Bedingungen nicht geprüft.',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>reads.map(r=>[r.operation,r.args])),[['scene_difference',{anchor:'binary_sensor.demo',entity:'scene.fixture',revision:'scene-r1',overlap_revision:'a'.repeat(64)}]]);
  await button.click();await page.evaluate(()=>reads[1].resolve({...report,overlap_review:{...report.overlap_review,rows:[{...report.overlap_review.rows[0],entity:'light.foreign'}]}}));
  await host.getByText('Gegenrichtungen konnten nicht bestätigt werden. Szene erneut vergleichen.',{exact:true}).waitFor();assert.equal(await row.count(),0);
  await button.click();await page.evaluate(()=>{window.current=false;window.clear();reads[2].resolve(report);});assert.equal(await row.count(),0);assert.equal(await button.count(),0);assert.equal(await page.evaluate(()=>reads.length),3);
  console.log(width+': native explicit scene overlap, exact opposite id, partial caveat; foreign and closed response denied, no actions');await page.close();
 }
}finally{await browser.close();}})().catch(err=>{console.error(err);process.exitCode=1;});
