'use strict';
// Production native/App modules, same adapter and real temp SQLite over stdio.
const assert=require('node:assert/strict'),path=require('node:path');
const {spawn}=require('node:child_process'),{once}=require('node:events'),{createInterface}=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const app of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const child=spawn(process.env.PILOTSUITE_PYTHON||'python',['-B',path.join(__dirname,'edited_scene_save_fixture.py')],{stdio:['pipe','pipe','inherit']});
  const lines=createInterface({input:child.stdout});const exit=once(child,'close');let terminal;
  const send=async(method,fields={})=>{const wait=once(lines,'line');child.stdin.write(JSON.stringify({method,...fields})+'\n');return JSON.parse((await wait)[0]);};
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  try{
   const modules=app?{'zone-scene-capture-v1.js':'zone-scene-capture-v1.js','managed_scene_save_status.js':'managed_scene_save_status.js'}:{'zone-scene-capture-v1.js':'zone_scene_capture_view.js','managed_scene_save_status.js':'managed_scene_save_status.js'};
   await page.route('http://edited-scene.fixture/**',route=>{const file=modules[new URL(route.request().url()).pathname.split('/').pop()];return file?route.fulfill({contentType:'application/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});});
   await page.route(url=>url.hostname!=='edited-scene.fixture',route=>route.abort());
   await page.goto('http://edited-scene.fixture/');await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
   const preview=await send('fixture_preview'),calls=[];await page.exposeFunction('rpc',async(method,data)=>{calls.push(method);return send(method,data);});
   await page.locator('ps-zone-action').evaluate((host,preview)=>{
    const anchor=preview.anchor,entity=preview.rows[0].entity,scene='scene.original',revision='original-revision';
    const connection=Object.assign(new EventTarget(),{connected:true});window.ws=[];
    host.hass={connection,user:{id:'operator',is_admin:true},states:{[entity]:{entity_id:entity,state:'off',attributes:{supported_color_modes:['brightness']}}},callWS:async req=>{
     ws.push(req);const {type,...fields}=req;
     if(type.endsWith('/workspace'))return req.anchor?{zone:'Testzone',presence:'off',members:[{entity,name:'Schreibtisch'}],sensors:{items:[]},managed_scene_edited_save:true,scenes:[{entity:scene,name:'Original',revision,targets:1}]}:{zones:[{anchor,name:'Testzone',state:'off'}]};
     if(type.endsWith('/scene_capture_preview'))return preview;
     if(type.endsWith('/scene_difference'))return {entity:scene,revision,rows:[{entity,name:'Schreibtisch',status:'changed',current:{state:'off'},target:{state:'on',brightness:100,color_mode:'brightness'}}]};
     if(/\/managed_scene_(edited_prepare|edited_confirm|status)$/.test(type))return rpc(type.split('/').at(-1),fields);
     return {};
    }};host.openView('zones',{anchor});
   },preview);
   const zone=page.locator('ps-zone-action').locator('[data-ps-section="scene"]');await zone.getByText('So gefällt’s mir · Szenenvorschau',{exact:true}).click();
   const draft=zone.locator('[data-ps-scene-draft]').first();await draft.locator('summary').click();
   await draft.getByRole('combobox',{name:'Sollzustand: Schreibtisch'}).selectOption('on');
   await draft.getByRole('checkbox',{name:'Helligkeit vorgeben: Schreibtisch'}).check();await draft.getByRole('slider',{name:'Sollhelligkeit: Schreibtisch'}).fill('128');
   assert.deepEqual(calls,[]);await draft.getByRole('button',{name:'Entwurf als neue Szene prüfen'}).click();
   await draft.getByText('Geprüfte neue Szene: Meine Lichtszene. Speichern schaltet nichts; das Original bleibt unverändert.').waitFor();
   await draft.getByText('Schreibtisch: Aus → Ein · 50 %',{exact:true}).waitFor();assert.deepEqual(calls,['managed_scene_edited_prepare']);
   assert.deepEqual(await send('fixture_store'),{off:true,states:[]});
   await draft.getByRole('button',{name:'Szene speichern',exact:true}).click();
   await draft.getByText('Gespeichert. Home Assistant hat die Szene noch nicht als verfügbar bestätigt.').waitFor();
   assert.deepEqual(await send('fixture_register'),{off:true,records:1,stored:{state:'on',color_mode:'brightness',brightness:128}});
   await draft.getByRole('button',{name:'Status prüfen',exact:true}).click();
   await draft.getByText('Gespeichert. Home Assistant hat die Szene noch nicht als verfügbar bestätigt.').waitFor();
   assert.deepEqual(await send('fixture_load'),{loaded:true,off:true});
   await draft.getByRole('button',{name:'Status prüfen',exact:true}).click();await draft.getByText('Szene in Home Assistant verfügbar.').waitFor();
   const copy=zone.locator('section.ps-device-frame').filter({hasText:'Original'});
   await copy.getByText('Aktueller Soll-Ist-Abgleich',{exact:true}).click();const edit=copy.locator('[data-ps-scene-draft]');await edit.locator('summary').click();
   await edit.getByRole('combobox',{name:'Sollzustand: Schreibtisch'}).selectOption('off');
   await edit.getByRole('textbox',{name:'Name der neuen Szene'}).fill('Neue Kopie');await edit.getByRole('button',{name:'Entwurf als neue Szene prüfen'}).click();
   await edit.getByText('Geprüfte neue Szene: Neue Kopie. Speichern schaltet nichts; das Original bleibt unverändert.').waitFor();
   await edit.getByRole('button',{name:'Szene speichern',exact:true}).click();await edit.getByText('Gespeichert. Home Assistant hat die Szene noch nicht als verfügbar bestätigt.').waitFor();
   const stored=await send('fixture_store');assert.equal(stored.off,true);assert.equal(stored.states.length,2);assert(stored.states.some(row=>row.state==='off'));assert(stored.states.some(row=>row.brightness===128));
   assert(await page.evaluate(()=>ws.every(row=>!['call_service','pilotsuite_single_action/confirm','pilotsuite_single_action/managed_scene_prepare','pilotsuite_single_action/managed_scene_confirm','pilotsuite_single_action/scene_preview'].includes(row.type))));
   assert(await draft.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));assert(await edit.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
   console.log(`${app?'App':'Native'} ${width}: edited new scene, real private SQLite, separate readback, original copy new UID and no device actions`);
  }finally{await page.close();child.stdin.end();terminal=await exit;}
  assert.deepEqual(terminal,[0,null]);
 }}finally{await browser.close();}
 console.log('RETAINED_OWNER_COMPLETE edited-scene-staged');
})().catch(err=>{console.error(err);process.exitCode=1;});
