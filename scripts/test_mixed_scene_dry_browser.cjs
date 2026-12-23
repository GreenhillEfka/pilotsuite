'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
 for(const width of [320,1280])for(const app of [false,true]){
  const page=await browser.newPage({viewport:{width,height:720}});
  await page.route('http://scene-dry.test/**',r=>r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='scene-dry.test',r=>r.abort());await page.goto('http://scene-dry.test/');
  await page.addScriptTag({path:path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'../custom_components/pilotsuite_single_action/zone.js')});
  const host=page.locator('ps-zone-action');await host.evaluate((el,app)=>{
   if(app)el.dataset.pilotAppShell='true';const scene='scene.fixture',anchor='binary_sensor.demo',revision='a'.repeat(64);
   el.ha={user:{id:'fixture',is_admin:true},states:{},entities:{},connection:Object.assign(new EventTarget(),{connected:true})};el.offline=false;el.anchor=anchor;
   window.reads=[];el.call=(operation,args)=>new Promise(resolve=>reads.push({operation,args,resolve}));
   const node=document.createElement('section');el.shadowRoot.append(node);
   el.mountScene(anchor,{entity:scene,name:'Mixed fixture',revision,targets:2,dry_only:true},el.seq,node);
   window.report={entity:scene,revision,dry_only:true,rows:[
    {entity:'light.fixture',name:'Lampe',current:{state:'off'},target:{state:'on'},status:'changed'},
    {entity:'switch.fixture',name:'Steckdose',current:null,target:{state:'off'},status:'unknown'}],
    overlap_revision:'b'.repeat(64),scene_live_test:{authorized:true}};
  },app);
  const card=host.locator('section.ps-device-frame');
  const summary=card.getByText('Aktueller Soll-Ist-Abgleich',{exact:true});
  await card.getByText('Nur Soll-Ist-Abgleich · keine Steuerung, kein Szenenentwurf.',{exact:true}).waitFor();
  assert.equal(await card.getByRole('button').count(),0);
  assert.equal(await page.evaluate(()=>reads.length),0);
  await summary.click();await page.waitForFunction(()=>reads.length===1);
  await page.evaluate(()=>reads[0].resolve(report));
  await card.getByText('Lampe: Aus → Ein · Weicht vom Ziel ab',{exact:true}).waitFor();
  await card.getByText('Steckdose: Nicht vergleichbar → Aus · Nicht vergleichbar',{exact:true}).waitFor();
  assert.equal(await card.getByRole('button').count(),0);
  assert.deepEqual(await page.evaluate(()=>reads.map(r=>[r.operation,r.args])),[['scene_difference',{anchor:'binary_sensor.demo',entity:'scene.fixture',revision:'a'.repeat(64),mixed_dry_only:true}]]);
  await summary.click();await summary.click();await page.waitForFunction(()=>reads.length===2);
  await page.evaluate(()=>{const el=document.querySelector('ps-zone-action');el.ha.user={id:'foreign',is_admin:true};el.shadowRoot.querySelector('[data-ps-scope-dry]').syncDryComparison();reads[1].resolve(report);});
  assert.equal(await card.getByText('Lampe: Aus → Ein · Weicht vom Ziel ab',{exact:true}).count(),0);
  assert.equal(await card.getByRole('button').count(),0);
  console.log(width+': '+(app?'packaged App':'native')+' explicit mixed dry compare, exact read-only route, no action controls, stale read discarded');await page.close();
 }
}finally{await browser.close();}})().catch(err=>{console.error(err);process.exitCode=1;});
