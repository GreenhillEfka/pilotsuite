'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const expected=require('../pilotsuite/pilotsuite/web/workspace-model.js').nativeBuild;
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const [width,admin,modern,build] of [[1280,true,true,'expected'],[320,true,true,'expected'],[1280,true,true,'different'],[320,true,true,'different'],[1280,true,true,'missing'],[320,true,true,'missing'],[1280,true,false,'missing'],[320,true,false,'missing'],[320,false,false,'missing']]){
   const page=await browser.newPage({viewport:{width,height:820}});
   page.setDefaultTimeout(7500);
   const routes=[];
   await page.route('**/*',r=>{routes.push(r.request().url());return r.abort();});
   await page.setContent('<ps-zone-action></ps-zone-action>');
   await page.addScriptTag({path:path.join(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
   await page.locator('ps-zone-action').evaluate((host,{admin,modern,build,expected})=>{
    const connection=Object.assign(new EventTarget(),{connected:true});
    host.ha={user:{id:'fixture',is_admin:admin},connection,states:{},panels:{}};
    host.workspace=true;host.offline=false;
    window.calls=[];
    host.call=(kind,payload)=>{
     calls.push({kind,payload});
     if(kind==='workspace')return Promise.resolve({zones:[]});
     if(kind==='workspace_diagnostics')return new Promise((resolve,reject)=>{
      window.finish=backup=>resolve({integration_version:expected.version,core_version:'2026.12.2',backup,
        ...(modern?{runtime_attested:true,native_protocol:3,...(build==='missing'?{}:{native_backend_build:build==='expected'?expected.backend:'f'.repeat(64)}),app_store_entry:{source:'ha_update_entity',state:'available',installed_version:'0.1.0-alpha.135',latest_version:'0.1.0-alpha.999'}}:{}),
        native_entry:true,wiki:true,swagger:true,managed_scenes:false,light_http:false});
      window.fail=reject;
     });
     throw Error(kind);
    };
    void host.showNativeSettings(null);
   },{admin,modern,build,expected});
   await page.getByText('Zone auswählen. Ein Öffnen oder Lesen ändert nichts.',{exact:true}).waitFor();
   const section=page.getByRole('region',{name:'Version und Sicherungen',exact:true});
   const read=section.getByRole('button',{name:'PilotSuite-Status prüfen',exact:true});
   assert.deepEqual(await page.evaluate(()=>window.calls),[{kind:'workspace',payload:{}}],'opening Settings does not read diagnostics');
   if(admin){
    await section.waitFor();
    assert.equal(await section.getByText(expected.version,{exact:true}).count(),0);
    assert.equal(await section.getByRole('link',{name:'Sicherungen in Home Assistant öffnen'}).count(),0);
    await read.focus();await read.press('Enter');await read.evaluate(e=>e.click());
    assert.equal(await read.getAttribute('aria-disabled'),'true');
    assert.equal(await page.evaluate(()=>window.calls.filter(row=>row.kind==='workspace_diagnostics').length),1);
    await page.evaluate(()=>window.finish(true));
    if(modern){
     await section.getByText(expected.version,{exact:true}).waitFor();
     await section.getByText('3',{exact:true}).waitFor();
     await section.getByText('0.1.0-alpha.135',{exact:true}).waitFor();
     await section.getByText('0.1.0-alpha.999',{exact:true}).waitFor();
    }else{
     await section.getByText('Native Anbindung erkannt · Laufzeitversion nicht bestätigt',{exact:true}).waitFor();
     assert.equal(await section.getByText(expected.version,{exact:true}).count(),0);
    }
    await section.getByText(build==='expected'?'Entspricht dem Paketstand dieses Panelmoduls':build==='different'?'Abweichender Build · Alter nicht belegt':'Build nicht bestätigt · ältere Anbindung möglich',{exact:true}).waitFor();
    assert.equal(await section.getByText('Natives Panel · '+expected.frontend.slice(0,12),{exact:true}).getAttribute('title'),expected.frontend);
    await section.getByText('Vom geladenen Einstieg gemeldete Paketkennung',{exact:true}).waitFor();
    assert.match(await section.textContent(),/prüft nicht, welche weiteren Dateien der Browser geladen hat/);
    await section.getByText('Nicht bestätigt · in der laufenden App-Diagnose prüfen',{exact:true}).waitFor();
    await section.getByText('2026.12.2',{exact:true}).waitFor();
    await section.getByText('Geladen',{exact:true}).waitFor();
    await section.getByText('Vorhandene Sicherungen, Umfang und Wiederherstellbarkeit wurden hier nicht geprüft.',{exact:true}).waitFor();
    assert.equal(await read.evaluate(e=>e.getRootNode().activeElement===e),true,'readback leaves focus on the trigger');
    assert.equal(await section.getByText('Home Assistant · Integration',{exact:true}).isVisible(),false);
    const link=section.getByRole('link',{name:'Sicherungen in Home Assistant öffnen',exact:true});
    assert.equal(await link.getAttribute('href'),'/config/backup/overview');
    await section.getByText('Technische Details',{exact:true}).press('Enter');
    await section.getByText('Home Assistant · Integration',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.calls.filter(row=>row.kind==='workspace_diagnostics').length),1,'details disclosure does not read again');
    assert.ok(await section.evaluate(el=>el.getBoundingClientRect().right<=innerWidth),'status fits the viewport');
    assert.equal(await page.getByRole('button',{name:/Backup jetzt|Sicherung erstellen|Wiederherstellen|Update installieren/i}).count(),0);
    await read.press('Enter');await page.evaluate(()=>window.finish(false));
    await section.getByText('Nicht erkannt',{exact:true}).waitFor();
    assert.equal(await link.count(),0,'no unverified HA backup affordance');
    await read.press('Enter');await page.evaluate(()=>window.fail(Error('fixture')));
    await section.getByText('PilotSuite-Status ist nicht verfügbar. Native Anbindung nicht bestätigt.',{exact:true}).waitFor();
    assert.equal(await section.getByText(expected.version,{exact:true}).count(),0,'failed refresh never shows a stale version/backup indication');
    assert.equal(await page.evaluate(()=>window.calls.filter(row=>row.kind==='workspace_diagnostics').length),3);
    await page.locator('ps-zone-action').evaluate(host=>host.showNativeSettings(null,{section:'diagnostics'}));
    assert.equal(await page.evaluate(()=>window.calls.filter(row=>row.kind==='workspace_diagnostics').length),4,'direct Diagnose automatically reads exactly once');
    await page.evaluate(()=>window.finish(false));
    await section.getByText('Nicht erkannt',{exact:true}).waitFor();
   }else{
    assert.equal(await section.count(),0);
    assert.equal(await page.getByRole('button',{name:'PilotSuite-Status prüfen',exact:true}).count(),0);
   }
   assert.deepEqual(routes,[]);
   console.log(width+'px admin='+admin+' attested='+modern+': generic Settings read-on-demand, explicit Diagnose auto-read once, isolated current/legacy status, no writes');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
