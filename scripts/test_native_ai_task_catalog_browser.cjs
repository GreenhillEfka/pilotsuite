'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of process.env.PS_TEST_WIDTH?[Number(process.env.PS_TEST_WIDTH)]:[1280,320])for(const app of [false,true]){
   const page=await browser.newPage({viewport:{width,height:820}});page.setDefaultTimeout(7500);
   const outside=[];await page.route('**/*',r=>{outside.push(r.request().url());return r.abort();});
   await page.setContent('<ps-zone-action></ps-zone-action>');
   await page.addScriptTag({path:path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'../custom_components/pilotsuite_single_action/zone.js')});
   await page.locator('ps-zone-action').evaluate((host,app)=>{
    const connection=Object.assign(new EventTarget(),{connected:true});
    host.ha={user:{id:'fixture',is_admin:true},connection,states:{},panels:{},...(app?{panelContract:{legacy:false,mode:'native'}}:{})};
    host.workspace=true;host.offline=false;window.host=host;window.calls=[];window.reads=[];
    host.call=(operation,args)=>{
     calls.push({operation,args});if(operation==='workspace')return Promise.resolve({zones:[]});
     if(operation==='ai_task_catalogue')return new Promise((resolve,reject)=>reads.push({operation,args,resolve,reject}));
     throw Error(operation);
    };
    window.catalogue={status:'catalogue',execution_available:false,persistence_available:true,saved:{generate_data:null,generate_image:null,evaluate:null},stale:[],local_profiles:[{capability:'generate_data',status:'not_enabled'},{capability:'generate_image',status:'provider_missing'},{capability:'evaluate',status:'not_enabled'}],candidates:[
      {entity:'ai_task.fixture_data',provider:'OpenAI',title:'Fixture Data',capabilities:['generate_data','generate_image']},
      {entity:'ai_task.fixture_eval',provider:'OpenAI',title:'Fixture Eval',capabilities:['evaluate']}]};
    void host.showNativeSettings(null);
   },app);
   const panel=page.getByRole('region',{name:'Styx · AI Task'}),read=panel.getByRole('button',{name:'AI-Task-Anbieter lesen'});
   await panel.waitFor();assert.equal(await page.evaluate(()=>reads.length),0);
   await read.press('Enter');await page.waitForFunction(()=>reads.length===1);await page.evaluate(()=>reads[0].resolve(catalogue));
   const data=panel.getByLabel('Daten erzeugen'),image=panel.getByLabel('Bilder erzeugen'),evaluation=panel.getByLabel('Bewerten');
   await panel.getByText('Lokale PilotSuite-KI-Aufgaben',{exact:true}).waitFor();await panel.getByText('Bilder erzeugen: Keine eigene geprüfte Bildentität',{exact:true}).waitFor();await panel.getByText('Bewerten: Noch nicht freigegeben',{exact:true}).waitFor();
   await panel.getByText(/Ein vorhandener Home-Assistant-Bildanbieter kann direkt/).waitFor();
   assert.equal(await panel.locator('[data-ps-ai-image-boundary]').count(),1);
   await data.waitFor();assert.equal(await data.inputValue(),'');assert.equal(await image.inputValue(),'');assert.equal(await evaluation.inputValue(),'');
   const fields=await panel.getByRole('combobox').evaluateAll(nodes=>nodes.map(el=>{
    const css=getComputedStyle(el),label=getComputedStyle(el.closest('label')),bounds=el.getBoundingClientRect();
    return {font:css.fontSize,label:label.fontSize,family:css.fontFamily,labelFamily:label.fontFamily,labelLine:label.lineHeight,height:bounds.height,left:bounds.left,right:bounds.right,width:innerWidth};
   }));
   if(process.env.PILOTSUITE_SCREENSHOTS)await panel.screenshot({path:path.join(process.env.PILOTSUITE_SCREENSHOTS,`ai-form-${width}-${app?'app':'native'}.png`)});
   console.log(width+': AI form metrics '+JSON.stringify(fields));
   assert.equal(fields.length,3);
   for(const field of fields){
    assert.equal(field.font,field.label);
    assert.equal(field.family,field.labelFamily);
    assert(Number.parseFloat(field.labelLine)>=Number.parseFloat(field.label)*1.3,'readable label leading');
    assert(field.height>=44 && field.left>=0 && field.right<=field.width+1,'aligned, bounded touch target');
   }
   assert.deepEqual(await data.locator('option').evaluateAll(rows=>rows.map(r=>r.value)),['','ai_task.fixture_data']);
   assert.deepEqual(await image.locator('option').evaluateAll(rows=>rows.map(r=>r.value)),['','ai_task.fixture_data']);
   assert.deepEqual(await evaluation.locator('option').evaluateAll(rows=>rows.map(r=>r.value)),['','ai_task.fixture_eval']);
   await data.selectOption('ai_task.fixture_data');await evaluation.selectOption('ai_task.fixture_eval');
   assert.equal(await page.evaluate(()=>reads.length),1);
   const verify=panel.getByRole('button',{name:'Auswahl prüfen (nicht speichern)'});await verify.press('Enter');await page.waitForFunction(()=>reads.length===2);
   const draft={generate_data:'ai_task.fixture_data',generate_image:null,evaluate:'ai_task.fixture_eval'};
   assert.deepEqual(await page.evaluate(()=>reads[1].args),{choices:draft});
   await page.evaluate(draft=>reads[1].resolve({status:'draft',selected:draft,execution_available:false,persistence_available:true,binding_revision:'a'.repeat(64),selection_revision:'b'.repeat(64)}),draft);
   await panel.getByText('Auswahl im aktuellen Katalog bestätigt. Nicht gespeichert, keine Ausführung freigegeben.',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>reads.length),2);
   const save=panel.getByRole('button',{name:'Auswahl speichern (keine Ausführung)'});await save.press('Enter');await page.waitForFunction(()=>reads.length===3);
   assert.deepEqual(await page.evaluate(()=>reads[2].args),{choices:draft,commit:{binding_revision:'a'.repeat(64),selection_revision:'b'.repeat(64),confirmed:true}});
   await page.evaluate(draft=>reads[2].resolve({status:'configuration_updated',saved:draft,execution_available:false}),draft);
   await panel.getByText('Auswahl in der laufenden Home-Assistant-Konfiguration bestätigt.',{exact:false}).waitFor();

   await verify.press('Enter');await page.waitForFunction(()=>reads.length===4);await page.evaluate(()=>reads[3].reject(Error('changed')));
   await panel.getByText('Auswahl nicht mehr bestätigt. Katalog bitte erneut lesen.',{exact:true}).waitFor();assert.equal(await data.count(),0);
   await read.press('Enter');await page.waitForFunction(()=>reads.length===5);
   await page.evaluate(()=>{host.showNativeSettings(null);});await panel.waitFor();await page.evaluate(()=>reads[4].resolve(catalogue));assert.equal(await data.count(),0);
   assert(await page.evaluate(()=>calls.every(r=>['workspace','ai_task_catalogue'].includes(r.operation))));
   assert.deepEqual(outside,[]);assert.ok(await panel.evaluate(e=>e.getBoundingClientRect().right<=innerWidth));
   if(app){await page.evaluate(()=>{host.ha.panelContract={legacy:true};host.showNativeSettings(null);});
    await panel.getByText('AI-Task-Katalog mit dieser Anbindung nicht verfügbar.',{exact:true}).waitFor();assert(await read.isDisabled());}
   await page.close();console.log(`${width} ${app?'App module':'native'}: explicit capability draft and confirmed metadata save, no default/provider/task, late/invalid selection cleared`);
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
