const fs=require('node:fs/promises'),assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const src=await fs.readFile(path.join(__dirname,'../custom_components/pilotsuite_single_action/habitus_native_preview.js'));
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.setContent('<main></main>');
   await page.evaluate(async src=>{
    const {mountHabitusNativePreview}=await import('data:text/javascript;base64,'+src);
    window.zone='work';window.waits=[];
    window.checked={status:'preview',apply_supported:false,definition:{
      triggers:[{trigger:'state',entity_id:'binary_sensor.presence',from:'off',to:'on'}],
      conditions:[{condition:'state',entity_id:'binary_sensor.dark',state:'on'}],
      actions:[{action:'light.turn_on',target:{entity_id:['light.a','light.b']}}],
    }};
    window.panel=mountHabitusNativePreview(document.querySelector('main'),{
      getCurrentZone:()=>window.zone,readPreview:()=>new Promise(r=>window.waits.push(r)),
      labelFor:id=>id==='light.b'?'<img src=oops>':id});
   },src.toString('base64'));
   assert.equal(await page.evaluate(async()=>{const p=panel.show(zone,'one');waits[0](checked);return p;}),true);
   for(const name of ['Auslöser','Bedingungen','Lichter einschalten'])await page.getByRole('heading',{name}).waitFor();
   await page.getByText('Ungespeichert · reine Vorschau').waitFor();
   await page.getByText('<img src=oops>',{exact:true}).waitFor();
   assert.equal(await page.locator('img,button,form').count(),0);
   assert.equal(await page.evaluate(async()=>{
    const old=panel.show(zone,'old');window.zone='kitchen';panel.invalidate();
    const current=panel.show(zone,'new');waits[2]({status:'possible_conflict',apply_supported:false});
    if(await current)return false;
    waits[1](checked);return !await old;
   }),true);
   await page.getByText('Für diesen Vorschlag ist keine geprüfte Vorschau verfügbar.').waitFor();
   assert.equal(await page.getByText('light.a',{exact:true}).count(),0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.close();
  }
  console.log('WebKit: read-only blocks, conflict, stale zone, no action controls or markup injection; 320 and 1280');
  for(const app of [false,true])for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:900}});
   const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
   await page.route('http://habitus-authority.fixture/**',route=>{
    const file=new URL(route.request().url()).pathname.slice(1);
    if(file==='habitus-native-preview-v1.js')return route.fulfill({contentType:'application/javascript',path:path.join(root,app?file:'habitus_native_preview.js')});
    return route.fulfill({contentType:'text/html',body:app?'<ps-zone-action data-pilot-app-shell="true"></ps-zone-action>':'<ps-zone-action></ps-zone-action>'});
   });
   await page.route(url=>url.hostname!=='habitus-authority.fixture',r=>r.abort());
   await page.goto('http://habitus-authority.fixture/');await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
   await page.evaluate(()=>{
    const anchor='binary_sensor.anchor',actor='fixture',ids=['light.fixture_x','light.fixture_y'];
    const panel=document.querySelector('ps-zone-action');window.panel=panel;window.calls=[];window.requests=[];window.hold=false;window.release=null;
    const workspace={zone:'Testzone',presence:'off',members:ids.map(entity=>({entity})),readings:[],sensors:{items:[]},scenes:[],subrooms:[],rule_parameters:[],
     habitus_preview:{schema:'pilotsuite/habitus-preview/1',anchor,actor,authorized:true,revision:'fixture-rev',preview:{status:'preview',apply_supported:false,definition:{
      triggers:[{trigger:'state',entity_id:anchor,from:'off',to:'on'}],conditions:[],actions:[{action:'light.turn_on',target:{entity_id:ids}}]}}}};
    const connection=Object.assign(new EventTarget(),{connected:true});
    panel.hass={connection,user:{id:actor,is_admin:true},entities:{},states:{'light.fixture_x':{attributes:{friendly_name:'Geheimes Ziel X'}},'light.fixture_y':{attributes:{friendly_name:'Geheimes Ziel Y'}}},async callWS(req){
     const type=req.type.split('/').pop();calls.push(type);requests.push(req);
     if(type==='workspace'){
      if(!req.anchor)return {zones:[{anchor,name:'Testzone',state:'off'}]};
      if(window.hold)return new Promise(resolve=>window.release=()=>resolve(workspace));
      return workspace;
     }
     if(type==='brain_topology')return {rules:[]};if(type==='brain_runs')return {runs:[],active_paths:[]};return {};
    }};
    window.navigate=view=>panel.openView(view,{anchor});
    window.role=admin=>panel.hass={...panel.ha,user:{id:actor,is_admin:admin}};
    window.registry=()=>panel.hass={...panel.ha,entities:{...panel.ha.entities}};
   });
   const preview=page.getByRole('region',{name:'Habitus-Regelvorschlag'}),editor=page.locator('[data-ps-section="editor-habitus-draft"]');
   const open=editor.getByRole('button',{name:'Geprüften Vorschlag öffnen'}),prepare=preview.getByRole('button',{name:'Geprüften YAML-Entwurf vorbereiten'}),yaml=preview.getByRole('textbox',{name:'Ungespeicherter YAML-Entwurf'});
   const reads=()=>page.evaluate(()=>requests.filter(req=>req.type.endsWith('/workspace')&&req.anchor==='binary_sensor.anchor'&&!req.include_device_scope).length);
   await page.evaluate(()=>{window.hold=true;window.navigate('zones');});await page.waitForFunction(()=>!!window.release);
   const before=await reads();
   await page.evaluate(()=>{window.role(false);window.role(true);window.hold=false;window.release();});
   await page.waitForTimeout(100);
   assert.equal(await preview.isVisible(),false,'pending zone proposal cannot resurrect after role restoration');
   assert.equal(await preview.filter({hasText:'Geheimes Ziel X'}).count(),0);
   assert.equal(await reads(),before,'existing Mini Brain device-scope read is distinct; no second proposal/workspace read');
   await page.evaluate(()=>window.navigate('zones'));await preview.waitFor();
   await preview.getByText('Geheimes Ziel X',{exact:true}).waitFor();
   const zoneReads=await reads();await page.evaluate(()=>window.registry());
   assert.equal(await preview.isVisible(),false,'rendered zone proposal withdrawn on registry replacement');
   assert.equal(await preview.filter({hasText:'Geheimes Ziel X'}).count(),0);assert.equal(await reads(),zoneReads);
   await page.evaluate(()=>window.navigate('rules'));await open.waitFor();await open.click();await prepare.waitFor();
   await page.evaluate(()=>{window.hold=true;window.release=null;});await prepare.click();await page.waitForFunction(()=>!!window.release);
   const pendingReads=await reads();const stalePrepare=await prepare.elementHandle();
   await page.evaluate(()=>{window.role(false);window.role(true);window.hold=false;window.release();});
   await page.waitForTimeout(50);
   assert.equal(await open.isVisible(),false);assert.equal(await preview.isVisible(),false);assert.equal(await yaml.count(),0);
   await stalePrepare.evaluate(el=>el.click());assert.equal(await reads(),pendingReads,'stale detached prepare inert');
   await page.evaluate(()=>window.navigate('rules'));await open.waitFor();await open.click();await prepare.waitFor();await prepare.click();await yaml.waitFor();
   assert.match(await yaml.inputValue(),/light.fixture_x/);const oldYaml=await yaml.elementHandle();
   const completedReads=await reads();await page.evaluate(()=>window.registry());
   assert.equal(await oldYaml.evaluate(el=>el.value),'','withdrawn textarea cannot retain copyable YAML');
   assert.equal(await preview.filter({hasText:'Geheimes Ziel X'}).count(),0);assert.equal(await open.isVisible(),false);
   assert.equal(await reads(),completedReads);
   await page.evaluate(()=>window.navigate('rules'));await open.waitFor();await open.click();await prepare.waitFor();await prepare.click();await yaml.waitFor();
   const hiddenYaml=await yaml.elementHandle(),hiddenReads=await reads();
   await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));});
   assert.equal(await hiddenYaml.evaluate(el=>el.value),'');assert.equal(await preview.isVisible(),false);assert.equal(await reads(),hiddenReads);
   // A late preview from a registry/visibility transition before mounting is equally invalid.
   await page.evaluate(()=>{window.hold=true;window.release=null;window.navigate('rules');});await page.waitForFunction(()=>!!window.release);
   const loadingReads=await reads();await page.evaluate(()=>{window.registry();window.hold=false;window.release();});await page.waitForTimeout(100);
   assert.equal(await open.isVisible(),false);assert.equal(await preview.isVisible(),false);assert.equal(await reads(),loadingReads);
   await page.evaluate(()=>window.navigate('rules'));await open.waitFor();await open.click();await prepare.waitFor();await prepare.click();await yaml.waitFor();
   const disconnectedYaml=await yaml.elementHandle();
   await page.evaluate(()=>{const connection=panel.ha.connection;connection.connected=false;connection.dispatchEvent(new Event('disconnected'));});
   assert.equal(await disconnectedYaml.evaluate(el=>el.value),'','disconnect clears even an externally held textarea');
   assert.equal(await preview.isVisible(),false);
   await page.evaluate(()=>{const connection=panel.ha.connection;connection.connected=true;connection.dispatchEvent(new Event('ready'));});
   await open.waitFor();assert.equal(await yaml.count(),0,'fresh host reconnect may reread view but cannot expose old or automatically prepare YAML');
   assert(await page.evaluate(()=>calls.every(type=>['workspace','brain_topology','brain_runs','zone_activity','manual_light_observation','end_status','zone_buttons','inspect'].includes(type))));
   console.log((app?'App ':'Native ')+width+': pending/complete Habitus previews and YAML withdrawn, stale target labels absent, no extra reads or writes');await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
