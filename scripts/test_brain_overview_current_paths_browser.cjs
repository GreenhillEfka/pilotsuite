'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
 for(const app of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const assets=app?{'zone.js':'zone-v27.js','brain-v7.js':'brain-v7.js','brain-scene-v5.js':'brain-scene-v5.js'}:{'zone.js':'zone.js','brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
  await page.route('http://overview-path.fixture/**',route=>{const file=assets[new URL(route.request().url()).pathname.split('/').pop()];return file?route.fulfill({contentType:'text/javascript',path:path.join(root,file)}):route.fulfill({contentType:'text/html',body:'<script src="/zone.js"></script>'});});
  await page.route(url=>url.hostname!=='overview-path.fixture',route=>route.abort());await page.goto('http://overview-path.fixture/');
  await page.clock.install();
  await page.evaluate(app=>{
    const anchors=['binary_sensor.one','binary_sensor.two','binary_sensor.unknown'];
    const stamp=new Date().toISOString(),expires=new Date(Date.now()+120000).toISOString();
    const states=Object.fromEntries(anchors.map(entity=>[entity,{entity_id:entity,state:'on',attributes:{}}]));
    const paths=['one','two'].map(key=>{
      const timer='timer.'+key,output='light.'+key,context='ctx-'+key;
      states[timer]={entity_id:timer,state:'active',last_updated:stamp,context:{id:context},attributes:{finishes_at:expires}};
      states[output]={entity_id:output,state:'on',last_updated:stamp,context:{id:context},attributes:{}};
      return {timer,output,finishes_at:expires,timer_updated:stamp,output_updated:stamp,timer_context:context,output_context:context};
    });
    const good={schema:'pilotsuite/overview-active-paths/1',zones:[
      {anchor:anchors[0],status:'observed',paths:[paths[0]]},
      {anchor:anchors[1],status:'observed',paths:[paths[1]]},
      {anchor:anchors[2],status:'unverified',paths:[]}]};
    window.good=good;window.anchors=anchors;window.commands=[];window.pending=[];window.gate=false;
    const panel=document.createElement('ps-zone-action');window.fixture=panel;panel.start=()=>{};panel.offline=false;if(app)panel.dataset.pilotAppShell='true';
    const connection=Object.assign(new EventTarget(),{connected:true});
    panel.ha={user:{id:'fixture-actor',is_admin:true},connection,states,panelContract:{legacy:false}};
    panel.call=(op,args)=>{
      commands.push([op,args]);
      if(op==='workspace')return Promise.resolve(args.anchor?{zone:'One',presence:'on',members:[],sensors:{items:[]}}:
        {zones:anchors.map((anchor,index)=>({anchor,name:['One','Two','Unknown'][index],state:'on'})),overview_active_paths_ready:gate});
      if(op==='brain_topology')return Promise.resolve({rules:[]});
      if(op==='brain_overview_active_paths')return new Promise((resolve,reject)=>pending.push({resolve,reject}));
      throw Error('unexpected operation '+op);
    };
    document.body.append(panel);window.open=()=>panel.showNativeBrain();void window.open();
  },app);
  const statuses=page.locator('.brain-overview-current-path:visible');
  const markers=page.locator('[data-overview-current-path]');
  const reads=()=>page.evaluate(()=>commands.filter(([op])=>op==='brain_overview_active_paths'));
  const ready=()=>page.waitForFunction(()=>pending.length===1);
  const resolve=(kind='good')=>page.evaluate(kind=>{
    const p=pending.shift(),report=JSON.parse(JSON.stringify(good));
    if(kind==='deny'){p.reject(Error('denied'));return;}
    if(kind==='partial')report.zones.pop();
    if(kind==='overflow')report.zones[0].paths=Array(65).fill(report.zones[0].paths[0]);
    if(kind==='foreign')report.zones[2].anchor='binary_sensor.forbidden';
    if(kind==='zero')report.zones[1].paths=[];
    p.resolve(report);
  },kind);
  async function reopen(){await page.evaluate(()=>void window.open());await ready();}
  await page.getByText('Karte aller Habituszonen',{exact:true}).waitFor();await page.clock.runFor(100);
  assert.equal((await reads()).length,0);assert.equal(await statuses.count(),0);
  await page.evaluate(()=>{gate=true;});await reopen();
  assert.deepEqual(await reads(),[['brain_overview_active_paths',{anchors:['binary_sensor.one','binary_sensor.two','binary_sensor.unknown']}]]);
  await resolve();await page.getByText('1 belegter aktueller Pfad',{exact:true}).first().waitFor();
  assert.equal(await markers.count(),2);assert.equal(await statuses.getByText('Aktive Pfade nicht bestätigt',{exact:true}).count(),1);
  const legend=page.getByRole('region',{name:'Legende der Karte'});
  const outline=legend.getByText('Umrandeter Zonenpunkt · belegter aktueller Pfad',{exact:true});
  const noEdges=legend.getByText('Keine Verbindungen in diesem Kartenausschnitt eingezeichnet.',{exact:true});
  assert.equal(await outline.isVisible(),true,'a visible current-path outline must be explained in the map legend');
  assert.equal(await noEdges.isVisible(),false,'the overview must not suggest no visualization while proof outlines are drawn');
  assert.equal(await legend.getByText('Historisch belegter Regelweg',{exact:true}).isVisible(),false);
  for(const [theme,surface,accent] of [
    ['light','#ffffff','#006c61'],['dark','#171f2d','#63dcce'],
  ]){
    await page.emulateMedia({colorScheme:theme});
    await page.evaluate(([surface,accent])=>{
      fixture.style.setProperty('--card-background-color',surface);
      fixture.style.setProperty('--primary-color',accent);
    },[surface,accent]);
    const sample=legend.locator('[data-legend-kind=overview-current] .brain-legend-sample');
    const ink=await sample.evaluate(node=>getComputedStyle(node,'::before').borderTopColor);
    assert.equal(ink,await markers.first().evaluate(node=>getComputedStyle(node).outlineColor));
    const box=await outline.boundingBox();
    assert.ok(box.width>0&&box.x>=0&&box.x+box.width<=width,'legend text remains inside the viewport '+theme);
    if(process.env.PS_SCREENSHOT_DIR)await legend.screenshot({
      path:process.env.PS_SCREENSHOT_DIR+'/overview-legend-'+(app?'app':'native')+'-'+width+'-'+theme+'.png'
    });
  }
  await page.evaluate(()=>{fixture.hass={...fixture.ha,states:{...fixture.ha.states,'light.two':{...fixture.ha.states['light.two'],context:{id:'manual'}}}};});
  assert.equal(await markers.count(),1);
  await page.clock.runFor(16000);assert.equal(await markers.count(),0);assert.equal((await reads()).length,1);
  assert.equal(await outline.isVisible(),false);assert.equal(await noEdges.isVisible(),true);
  await reopen();await resolve('zero');await page.getByText('Kein belegter aktueller Pfad',{exact:true}).waitFor();assert.equal(await markers.count(),1);
  for(const kind of ['deny','partial','overflow','foreign']){await reopen();await resolve(kind);await page.clock.runFor(100);assert.equal(await markers.count(),0);assert.equal(await statuses.count(),3);}
  await reopen();await page.evaluate(()=>{fixture.hass={...fixture.ha,user:{...fixture.ha.user,is_admin:false}};});await resolve();await page.clock.runFor(100);assert.equal(await markers.count(),0);
  await page.evaluate(()=>{fixture.hass={...fixture.ha,user:{...fixture.ha.user,is_admin:true}};});
  await reopen();await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));});await resolve();await page.clock.runFor(100);assert.equal(await markers.count(),0);
  await reopen();await page.evaluate(()=>{fixture.ha.connection.dispatchEvent(new Event('disconnected'));});await resolve();await page.clock.runFor(100);assert.equal(await markers.count(),0);
  await reopen();await page.getByRole('button',{name:'In One zoomen',exact:true}).click();await resolve();await page.clock.runFor(100);assert.equal(await markers.count(),0);
  assert.equal((await reads()).length,10);assert.equal(await page.evaluate(()=>commands.filter(([op])=>op==='brain_runs').length),0);
  assert.deepEqual(await page.evaluate(()=>[...new Set(commands.map(([op])=>op))].sort()),['brain_overview_active_paths','brain_topology','workspace']);
  console.log((app?'packaged App':'native')+' '+width+': gate defaults to no request; one aggregate per explicit entry; two observed paths, unknown vs zero, expiry, context drift, denial, partial/overflow/foreign, revoked/hidden/disconnected/drill late discarded, no history fanout');
  await page.close();
 }
}finally{await browser.close();}})().catch(err=>{console.error(err);process.exitCode=1;});
