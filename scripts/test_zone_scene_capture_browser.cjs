'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const script=await fs.readFile(path.join(__dirname,'../custom_components/pilotsuite_single_action/zone_scene_capture_view.js'));
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.setContent('<main></main>');
   await page.evaluate(async src=>{
    const {drawZoneSceneCapture}=await import('data:text/javascript;base64,'+src);
    drawZoneSceneCapture(document.querySelector('main'),{excluded:1,rows:[
     {entity:'light.down',name:'Deckenlicht',state:{state:'off'}},
     {entity:'light.retro',name:'Retrolampe',state:{state:'on',brightness:89}},
     {entity:'switch.foreign',name:'Fremdes Gerät',state:{state:'on'}},
    ]});
   },script.toString('base64'));
   assert.equal(await page.getByRole('checkbox',{name:'Deckenlicht · Aus'}).isChecked(),true);
   assert.equal(await page.getByRole('checkbox',{name:'Retrolampe · Ein · 35 %'}).isChecked(),true);
   await page.getByRole('checkbox',{name:'Retrolampe · Ein · 35 %'}).press('Space');
   await page.getByText('1 von 2 Leuchten ausgewählt.').waitFor();
   assert.equal(await page.getByText('Fremdes Gerät').count(),0);
   assert.equal(await page.getByRole('button').count(),0);
   await page.getByText('YAML-Entwurf anzeigen').click();
   await page.getByRole('textbox',{name:'Szenenname'}).fill('Abend: ruhig');
   const draft=page.getByRole('textbox',{name:'Szenenentwurf für Home Assistant'});
   assert.deepEqual(JSON.parse(await draft.inputValue()),{
    name:'Abend: ruhig',entities:{'light.down':{state:'off'}}
   });
   await page.getByRole('checkbox',{name:'Retrolampe · Ein · 35 %'}).check();
   assert.deepEqual(JSON.parse(await draft.inputValue()).entities['light.retro'],{state:'on',brightness:89});
   await page.getByRole('checkbox',{name:'Retrolampe · Ein · 35 %'}).uncheck();
   await page.getByRole('checkbox',{name:'Deckenlicht · Aus'}).uncheck();
   assert.equal(await draft.inputValue(),'');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.close();
  }
  console.log('WebKit: scene selection preserves off, dim value, keyboard toggle and no action button.');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
