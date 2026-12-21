'use strict';
// WebKit runs production frontend modules; the child uses the private adapter,
// actual SQLite store and synthetic authority/registry. Not genuine HA Core.
const assert=require('node:assert/strict'),path=require('node:path');
const {spawn}=require('node:child_process'), {once}=require('node:events');
const {createInterface}=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=path.join(__dirname,'../custom_components/pilotsuite_single_action');
(async()=>{
  const process_=spawn(process.env.PILOTSUITE_PYTHON||'python',['-B',path.join(__dirname,'managed_scene_capture_fixture.py')]);
  const lines=createInterface({input:process_.stdout});
  async function send(method,params={}){
    const waiting=once(lines,'line');
    process_.stdin.write(JSON.stringify({method,...params})+'\n');
    return JSON.parse((await waiting)[0]);
  }
  process_.stderr.pipe(process.stderr);
  let browser;
  try{
    browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
    const page=await browser.newPage({viewport:{width:320,height:900}});
    const modules={'managed-scene-capture-v1.js':'managed_scene_capture.js',
      'zone_scene_capture_view.js':'zone_scene_capture_view.js',
      'managed_scene_save_status.js':'managed_scene_save_status.js'};
    await page.route('http://scene-bridge.test/**',route=>{
      const base=path.posix.basename(new URL(route.request().url()).pathname);
      if(base==='fixture')return route.fulfill({contentType:'text/html',body:'<main></main>'});
      if(Object.hasOwn(modules,base))return route.fulfill({contentType:'application/javascript',path:path.join(source,modules[base])});
      return route.abort();
    });
    let saves=0;
    await page.exposeFunction('rpc',async(method,data)=>{
      if(method==='managed_scene_confirm')saves++;
      return await send(method,data);
    });
    await page.goto('http://scene-bridge.test/fixture');
    const preview=await send('fixture_preview');
    await page.evaluate(async preview=>{
      const {mountManagedSceneCapture}=await import('/managed-scene-capture-v1.js');
      mountManagedSceneCapture(document.querySelector('main'),{anchor:preview.anchor,preview,isCurrent:()=>true,
        prepare:payload=>window.rpc('managed_scene_prepare',payload),
        submit:payload=>window.rpc('managed_scene_confirm',payload),
        read:({anchor,receipt})=>window.rpc('managed_scene_status',{anchor,receipt})});
    },preview);
    await page.getByRole('textbox',{name:'Szenenname'}).fill('Abend');
    await page.getByRole('button',{name:'Auswahl prüfen'}).click();
    await page.getByText('Geprüft: Abend · 1 Leuchte(n).').waitFor();
    await page.getByRole('button',{name:'Szene speichern'}).click();
    await page.getByText('Gespeichert. Home Assistant hat die Szene noch nicht als verfügbar bestätigt.').waitFor();
    const before=await send('fixture_register');
    assert.deepEqual(before,{off:true,stored:{state:'off'}});
    await page.getByRole('button',{name:'Status prüfen'}).click();
    await page.getByText('Szene in Home Assistant verfügbar.').waitFor();
    assert.equal(saves,1);
    assert.equal(await page.getByRole('button',{name:'Szene starten'}).count(),0);
    console.log('WebKit + actual staged Python adapter/SQLite: exact native capture row, selected off, confirmed single save, separate registration status');
  }finally{process_.stdin.end();await browser?.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
