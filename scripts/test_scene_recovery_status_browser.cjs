'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=path.join(__dirname,'../custom_components/pilotsuite_single_action');
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
    for(const width of [320,1280]){
      const page=await browser.newPage({viewport:{width,height:900}});
      await page.route('http://scene-recovery.test/**',async route=>{
        const url=new URL(route.request().url());
        if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><script type="module" src="/pilotsuite-single-action/zone.js"></script><main></main>'});
        const file=url.pathname.split('/').pop();
        if(['zone.js','managed_scene_catalog.js'].includes(file))
          return route.fulfill({contentType:'application/javascript',body:fs.readFileSync(path.join(source,file))});
        return route.abort();
      });
      await page.goto('http://scene-recovery.test/');
      await page.evaluate(async()=>{
        await customElements.whenDefined('ps-zone-action');
        const panel=document.createElement('ps-zone-action');
        panel.start=()=>{};panel.syncNativeAppearance=()=>{};
        document.querySelector('main').append(panel);
        const connection=new EventTarget();connection.connected=true;
        const actor='fixture-admin',anchor='binary_sensor.demo';
        window.sent=[];window.panel=panel;window.connection=connection;
        window.payload={schema:'pilotsuite/managed-scene-catalog/1',authorized:true,actor,anchor,status:'recovery_required',
          recovery:[{zone:anchor,uid:'pilotsuite_'+'a'.repeat(32),entity:'scene.fixture',name:'Leselicht',
            previousRevision:1,pendingRevision:2,storedRevision:2}]};
        panel.ha={user:{id:actor,is_admin:true},connection,callWS:async req=>{
          sent.push(req);
          if(req.type.endsWith('/managed_scene_catalog'))return await new Promise(resolve=>window.reply=resolve);
          throw Error('fenced');
        }};
        panel.nativeHistoryRestoring=true;
        await panel.showNativeRules(anchor);
      });
      const check=page.getByRole('button',{name:'Gespeicherten Szenen-Bearbeitungsstatus prüfen'});
      await check.waitFor();
      assert.equal(await page.evaluate(()=>sent.filter(x=>x.type.endsWith('/managed_scene_catalog')).length),0);
      await check.click();
      await page.waitForFunction(()=>typeof reply==='function');
      await page.evaluate(()=>reply(payload));
      await page.getByText(/Gespeicherte Revision 2.*Ausführung nicht freigegeben/).waitFor();
      assert.equal(await page.getByRole('button',{name:/Freigabe|Wiederherstellen|Starten/}).count(),0);
      await page.evaluate(()=>{window.reply=null;});
      await check.click();
      await page.waitForFunction(()=>typeof reply==='function');
      await page.evaluate(()=>{const stale=reply;panel.disposeSceneRecoveryStatus();stale(payload);});
      assert.equal(await page.getByText(/Gespeicherte Revision 2/).count(),0);
      assert.deepEqual(await page.evaluate(()=>sent.filter(x=>x.type.endsWith('/managed_scene_catalog')).map(x=>x.anchor)),
        ['binary_sensor.demo','binary_sensor.demo']);
      assert.equal(await page.evaluate(()=>sent.some(x=>/reset|confirm|preview|service|recover_prepare/.test(x.type))),false);
      // Fresh panel, no cached anchor or previously loaded PilotSuite zone.
      await page.evaluate(async()=>{
        const anchor='binary_sensor.demo',other='binary_sensor.other';
        const sample=(id,kind='occupancy')=>({entity_id:id,state:'on',attributes:{device_class:kind,friendly_name:id}});
        const row=(id,labels=['habitus_zone'])=>({entity_id:id,labels});
        const ha={...panel.ha};
        const fresh=document.createElement('ps-zone-action');
        fresh.start=()=>{};fresh.syncNativeAppearance=()=>{};
        panel.remove();document.querySelector('main').append(fresh);
        window.panel=fresh;fresh.ha=ha;fresh.nativeHistoryRestoring=true;
        panel.ha.entities={[anchor]:row(anchor),[other]:row(other),
          'binary_sensor.hidden':{...row('binary_sensor.hidden'),hidden:true},
          'binary_sensor.unlabelled':row('binary_sensor.unlabelled',[]),
          'binary_sensor.motion':row('binary_sensor.motion'),
          'binary_sensor.no_state':row('binary_sensor.no_state'),
          'binary_sensor.mismatch':row('binary_sensor.other')};
        panel.ha.states={[anchor]:sample(anchor),[other]:sample(other),
          'binary_sensor.hidden':sample('binary_sensor.hidden'),
          'binary_sensor.unlabelled':sample('binary_sensor.unlabelled'),
          'binary_sensor.motion':sample('binary_sensor.motion','motion'),
          'binary_sensor.mismatch':sample('binary_sensor.mismatch')};
        panel.anchor=null;panel.workspace=true;
        sent.length=0;window.reply=null;
        await panel.showWorkspace();
      });
      await page.getByRole('button',{name:'Automationen und Szenen',exact:true}).click();
      const choose=page.getByLabel('Habitus-Zone für Statusprüfung');
      await choose.waitFor();
      assert.deepEqual(await choose.locator('option').evaluateAll(rows=>rows.map(row=>row.value)),['','binary_sensor.demo','binary_sensor.other']);
      assert.equal(await check.isDisabled(),true);
      assert.deepEqual(await page.evaluate(()=>sent.map(x=>x.type)),['pilotsuite_single_action/workspace','pilotsuite_single_action/workspace']);
      await choose.selectOption('binary_sensor.demo');
      await check.click();
      await page.waitForFunction(()=>typeof reply==='function');
      await page.evaluate(()=>reply(payload));
      await page.getByText(/Gespeicherte Revision 2.*Ausführung nicht freigegeben/).waitFor();
      await choose.selectOption('binary_sensor.other');
      assert.equal(await page.getByText(/Gespeicherte Revision 2/).count(),0);
      await page.evaluate(()=>{window.reply=null;});
      await check.click();
      await page.waitForFunction(()=>typeof reply==='function');
      // Changing selection does not permit a second overlapping catalog read.
      await choose.selectOption('binary_sensor.demo');
      assert.equal(await check.isDisabled(),true);
      await choose.selectOption('binary_sensor.other');
      // Deliberately replay foreign/stale metadata; it must never mount.
      await page.evaluate(()=>reply(payload));
      await page.getByText('Nicht aktuell. Erneut prüfen.').waitFor();
      assert.equal(await page.getByText(/Gespeicherte Revision 2/).count(),0);
      await choose.selectOption('binary_sensor.demo');
      await page.evaluate(()=>{window.reply=null;});
      await check.click();
      await page.waitForFunction(()=>typeof reply==='function');
      await page.evaluate(()=>{delete panel.ha.entities['binary_sensor.demo'];reply(payload);});
      await page.getByText('Nicht aktuell. Erneut prüfen.').waitFor();
      assert.equal(await page.getByText(/Gespeicherte Revision 2/).count(),0);
      assert.equal(await check.isDisabled(),true);
      assert.deepEqual(await page.evaluate(()=>sent.map(x=>[x.type,x.anchor])),[
        ['pilotsuite_single_action/workspace',undefined],
        ['pilotsuite_single_action/workspace',undefined],
        ['pilotsuite_single_action/managed_scene_catalog','binary_sensor.demo'],
        ['pilotsuite_single_action/managed_scene_catalog','binary_sensor.other'],
        ['pilotsuite_single_action/managed_scene_catalog','binary_sensor.demo']]);
      await page.evaluate(async()=>{panel.ha.user.is_admin=false;await panel.showNativeRules();});
      assert.equal(await choose.count(),0);
      await page.close();
      console.log('PASS native fenced rules recovery metadata '+width+': anchored and cold-start deliberate exact read, no writes, stale disposed');
    }
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
