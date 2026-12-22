'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:820}});
   page.setDefaultTimeout(7500);
   const transport=[];
   await page.route('**/*',r=>{transport.push(r.request().url());return r.abort();});
   await page.setContent('<main><section aria-label="Lokale Zonenauskunft"><label>Frage zur Zone <input></label></section><aside></aside></main>');
   const module=fs.readFileSync(path.join(__dirname,'../custom_components/pilotsuite_single_action/styx_provider_disclosure.js'),'utf8');
   await page.addScriptTag({content:module.replace('export function','function')});
   await page.evaluate(()=>{
    window.fixture={checks:0,announced:[],mode:null};
    const check=()=>{fixture.checks++;return new Promise((resolve,reject)=>{fixture.resolve=resolve;fixture.reject=reject;});};
    window.mountDisclosure=enabled=>{
     window.view=createStyxProviderDisclosure({document,enabled,check,
      onAvailable:result=>{fixture.announced.push(result.catalogue);fixture.mode='available';},
      onWithdraw:()=>{fixture.mode=null;}});
     document.querySelector('aside').replaceChildren(...(view?[view.element]:[]));
    };
    mountDisclosure(false);
   });
   const landing=page.getByRole('region',{name:'Optionaler Textchat'});
   const local=page.getByRole('textbox',{name:'Frage zur Zone'});
   assert.equal(await landing.count(),0,'no affordance if the feature is not verified for the shell');
   await local.fill('Lokale Frage, nicht an einen Anbieter senden');
   await page.evaluate(()=>window.mountDisclosure(true));
   const button=landing.getByRole('button'),status=landing.getByRole('status');
   await landing.waitFor();
   assert.equal(await page.evaluate(()=>fixture.checks),0,'opening Styx and mounting disclosure do not read');
   assert.equal(await page.getByRole('button',{name:'Chat',exact:true}).count(),0);
   const rect=await button.boundingBox();
   assert.ok(rect.height>=44&&rect.x>=0&&rect.x+rect.width<=width);
   await button.focus();
   await button.press('Enter');
   assert.equal(await button.getAttribute('aria-disabled'),'true');
   await button.evaluate(el=>el.click());
   assert.equal(await page.evaluate(()=>fixture.checks),1,'activation while busy is ignored');
   assert.equal(await status.getAttribute('aria-live'),'polite');
   assert.equal(await local.isVisible(),true);
   assert.equal(await button.evaluate(el=>document.activeElement===el),true);
   await page.evaluate(()=>fixture.resolve({available:false}));
   await status.getByText(/^Zurzeit ist kein freigegebener Textanbieter bestätigt/).waitFor();
   assert.equal(await button.textContent(),'Textanbieter erneut prüfen');
   assert.equal(await button.evaluate(el=>document.activeElement===el),true);
   assert.equal(await local.inputValue(),'Lokale Frage, nicht an einen Anbieter senden');
   assert.equal(await page.evaluate(()=>fixture.checks),1,'empty result never triggers retry');

   await button.press('Enter');
   await page.evaluate(()=>fixture.reject(new Error('fixture')));
   await status.getByText(/^Textanbieter konnten nicht geprüft werden/).waitFor();
   assert.equal(await button.textContent(),'Textanbieter erneut prüfen');
   assert.equal(await page.evaluate(()=>fixture.checks),2,'error never triggers retry');
   await button.press('Enter');
   await page.evaluate(()=>fixture.resolve({available:true,catalogue:'a'.repeat(32),
    providers:[{id:'fixture',name:'Testanbieter',scope:'external',agents:[{id:'conversation.tool_agent',name:'Tool-Agent',textOnly:false}]}]}));
   await status.getByText(/^Textanbieter konnten nicht geprüft werden/).waitFor();
   assert.deepEqual(await page.evaluate(()=>fixture.announced),[],'unverified catalogue cannot offer chat');

   await button.press('Enter');
   await page.evaluate(()=>fixture.resolve({available:true,catalogue:'b'.repeat(32),
    providers:[{id:'fixture',name:'Testanbieter',scope:'external',agents:[{id:'conversation.text_agent',name:'Text-Agent',textOnly:true}]}]}));
   await status.getByText(/^Textanbieter verfügbar/).waitFor();
   assert.equal(await page.evaluate(()=>fixture.mode),'available');
   assert.equal(await button.evaluate(el=>document.activeElement===el),true,'success does not move focus into chat');
   await button.press('Enter');
   assert.equal(await page.evaluate(()=>fixture.mode),null,'prior catalogue withdrawn while rechecking');
   await page.evaluate(async()=>{
    view.dispose();document.querySelector('aside').replaceChildren();
    fixture.resolve({available:true,catalogue:'c'.repeat(32),
      providers:[{id:'fixture',name:'Testanbieter',scope:'external',agents:[{id:'conversation.stale',name:'Alter Agent',textOnly:true}]}]});
    await Promise.resolve();
   });
   assert.deepEqual(await page.evaluate(()=>fixture.announced),['b'.repeat(32)]);
   assert.equal(await page.evaluate(()=>fixture.checks),5,'only five deliberate checks');
   assert.equal(await local.inputValue(),'Lokale Frage, nicht an einen Anbieter senden');
   assert.deepEqual(transport,[]);
   console.log(width+': passive provider disclosure, explicit check/retry, local lookup and focus intact; stale catalogue ignored');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
