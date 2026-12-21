'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
  const script=await fs.readFile(path.join(__dirname,'../custom_components/pilotsuite_single_action/zone_activity_panel.js'));
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
    const page=await browser.newPage({viewport:{width:320,height:900}});
    await page.setContent('<main></main>');
    await page.evaluate(async src=>{
      window.sent=[];
      const {mountZoneActivity}=await import('data:text/javascript;base64,'+src);
      window.panel=mountZoneActivity(document.querySelector('main'),{timeZone:'Europe/Berlin',
        onUndo:async input=>{window.sent.push(input);return {applied:true}}});
      const at='2026-12-21T08:30:00Z';
      window.input={zone:'work',revision:'r1',timeline:[{at,label:'Bewegung',kind:'Sensor'}],
        actions:Array.from({length:6},(_,i)=>({id:String(i),label:'Licht '+i,at,reversible:i!==3}))};
      window.panel.update(window.input);
    },script.toString('base64'));
    assert.equal(await page.locator('time[datetime="2026-12-21T08:30:00Z"]').count(),6);
    assert.match(await page.locator('time').first().textContent(),/09:30/);
    assert.equal(await page.getByText('Licht 5').count(),0);
    assert.equal(await page.getByRole('button',{name:'Rückgängig: Licht 3'}).isDisabled(),true);
    await page.getByRole('button',{name:'Rückgängig: Licht 1'}).click();
    await page.getByText('Rückgängig gemacht.').waitFor();
    assert.deepEqual(await page.evaluate(()=>window.sent),[{zone:'work',revision:'r1',ids:['1'],batch:false}]);
    const slider=page.getByRole('slider');
    await slider.press('ArrowRight');
    await page.getByRole('button',{name:'Sammel-Undo prüfen'}).click();
    assert.equal(await page.evaluate(()=>window.sent.length),1);
    await page.getByRole('button',{name:'Letzte 3 Aktionen rückgängig machen'}).click();
    await page.getByText('Rückgängig gemacht.').waitFor();
    assert.deepEqual((await page.evaluate(()=>window.sent))[1],
      {zone:'work',revision:'r1',ids:['0','1','2'],batch:true});
    await slider.press('End');
    await page.getByRole('button',{name:'Sammel-Undo prüfen'}).click();
    assert.equal(await page.getByRole('button',{name:'Letzte 5 Aktionen rückgängig machen'}).isDisabled(),true);
    await page.evaluate(()=>window.panel.update({...window.input,revision:'r2'}));
    assert.equal(await page.getByRole('button',{name:'Letzte 5 Aktionen rückgängig machen'}).count(),0);
    assert.equal(await page.evaluate(()=>window.sent.length),2);
    console.log('WebKit: timestamps, separate timeline, direct Undo, keyboard range, confirmation, disabled and stale selection');
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
