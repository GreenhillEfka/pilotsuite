'use strict';
// Genuine isolated HA frontend and App host, exact mapped large-device focus. Only Supervisor metadata/ingress
// transport is simulated, as in the existing original-card host fixture.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-roster-focus-stock-host-'));
const PREFIX='PILOTSUITE_PROTOCOL:';
const hash=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
function start(exe,script,args,prefix){
 const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const out=readline.createInterface({input:child.stdout});
 function wait(predicate,timeout=150000){return new Promise((ok,fail)=>{
  const stop=()=>{clearTimeout(timer);out.off('line',line);child.off('exit',exit);};
  const exit=()=>{stop();fail(Error('fixture exited'));};
  const line=raw=>{if(!raw.startsWith(prefix))return;const payload=JSON.parse(prefix===PREFIX?raw.slice(prefix.length):raw);if(predicate(payload)){stop();ok(payload);}};
  const timer=setTimeout(()=>{stop();fail(Error('fixture timeout'));},timeout);out.on('line',line);child.once('exit',exit);
 });}
 return {child,wait,ready:wait(data=>prefix===PREFIX?!!data.browser:!!data.workspace)};
}
(async()=>{
 let browser;
 const mode=process.env.PROBE_SURFACE||'both',widths=process.env.PROBE_WIDTH?[Number(process.env.PROBE_WIDTH)]:[320,1280];
 const wheelOnly=process.env.PS_BRAIN_WHEEL_INTENT==='1';
 // A deliberate animated flight is required; the ordinary narrow fixture uses
 // reduced motion, and remains wholly unchanged outside this opt-in branch.
 if(wheelOnly){assert.deepEqual(widths,[1280]);assert.equal(mode,'native','direct stock routed socket qualification is Native only');}
 const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host','--native-roster-focus'],PREFIX);
 const app=mode==='native'?null:start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');
 try{
  const [data,ap]=await Promise.all([core.ready,app?.ready??Promise.resolve(null)]),origin='http://127.0.0.1:'+data.port,
   appURL=ap?new URL(ap.workspace):null,ingress=appURL?.pathname,scope=data.roster_focus;
  assert(['2026.12.2','2026.12.3'].includes(data.version));assert(scope&&/^[a-f0-9]{32}$/.test(scope.device_id)&&scope.ids.length===45&&Object.keys(scope.registry_ids).length===45);assert(Object.values(scope.registry_ids).every(id=>/^[a-f0-9]{32}$/.test(id)));
  const fixture=async(value,entity)=>{const reply=core.wait(row=>row.native_roster_focus===value,10000);core.child.stdin.write(JSON.stringify({operation:'native_roster_focus',value,entity})+'\n');return reply;};
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  for(const packaged of [false,true].filter(appSurface=>mode==='both'||mode===(appSurface?'app':'native')))for(const width of widths){
   const context=await browser.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320,reducedMotion:width===320?'reduce':'no-preference'}),page=await context.newPage();page.setDefaultTimeout(25000);
   const requests=[],results=[],writes=[],mock=[];let popupCount=0,nextSocket=0;const auths=[],served=[],nativeAssets=[];
   if(wheelOnly){
    // Observe actual socket object creation in each document without changing
    // the URL, frames, authentication, callbacks or requested permissions.
    await context.addInitScript(()=>{
     const Native=window.WebSocket;
     window.rosterPhysicalSockets=[];
     window.WebSocket=new Proxy(Native,{construct(target,args,newTarget){
      const socket=Reflect.construct(target,args,newTarget);
      const url=new URL(socket.url);
      if(url.host===location.host&&url.pathname==='/api/websocket')window.rosterPhysicalSockets.push(socket);
      return socket;
     }});
    });
    if(!packaged)context.on('response',response=>{
     const url=new URL(response.url());if(url.origin!==origin||url.pathname!=='/pilotsuite-single-action/brain-scene-v5.js'||!response.ok())return;
     nativeAssets.push(response.body().then(bytes=>served.push(hash(bytes))));
    });
   }
   await context.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
    const server=socket.connectToServer(),scoped=new Map(),socketId=++nextSocket;
    socket.onMessage(raw=>{
     const r=typeof raw==='string'?JSON.parse(raw):null;let result;
     if(wheelOnly&&r?.type==='auth')auths.push(socketId);
     if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app')result={session:'fixture-only-session'};
     else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app')result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
     else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
     else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
     if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}
     if(r?.type==='pilotsuite_single_action/workspace'||r?.type==='pilotsuite_single_action/brain_topology'||r?.type==='pilotsuite_single_action/inspect'||r?.type==='history/history_during_period'){
      const request={type:r.type,anchor:r.anchor,device:r.include_device_scope===true,rule:r.include_rule_parameters===true,...(wheelOnly?{socketId}:{})};requests.push(request);scoped.set(r.id,request);
     }
     if(r?.type==='call_service'||r?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
        /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants)$/.test(r?.type??''))writes.push(r.type);
     server.send(raw);
    });
    server.onMessage(raw=>{
     // Stock HA may coalesce a registry event and its response in a JSON
     // array. Observe each exact result without changing the forwarded frame.
     const decoded=typeof raw==='string'?JSON.parse(raw):Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):null;
     for(const r of Array.isArray(decoded)?decoded:[decoded])if(r?.type==='result'&&scoped.has(r.id)){
      results.push({request:scoped.get(r.id),success:r.success,error:r.error?.code??null,result:r.result});scoped.delete(r.id);
     }
     socket.send(raw);
    });
   });
   await context.route('**/*',async r=>{
    const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
    if(appURL&&u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);delete headers['content-encoding'];delete headers['content-length'];const body=Buffer.from(await f.arrayBuffer());if(wheelOnly&&f.ok&&u.pathname.endsWith('/app-panel/brain-scene-v5.js'))served.push(hash(body));return r.fulfill({status:f.status,headers,body});}
    return r.continue();
   });
   await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(data.browser.username);await page.locator('input[name="password"]').fill(data.browser.password);
   await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
   const actor=await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);
   let view=page;
   if(packaged){
    await page.goto(origin+'/fixture_pilot_app');const ha=page.locator('ha-panel-app');await ha.waitFor();view=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');
    await view.locator('body.ps-workspace-ready').waitFor({timeout:60000});assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
    const close=view.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
    const connect=view.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});const [login]=await Promise.all([page.waitForEvent('popup'),connect.click()]);
    await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});
    if(await field.isVisible()){await field.fill(data.browser.username);await login.locator('input[name="password"]').fill(data.browser.password);await login.locator('input[name="password"]').press('Enter');}
    await view.getByRole('button',{name:/^native presence 0/}).first().waitFor({timeout:30000});assert.equal(context.pages().length,1);
    const brainLink=view.getByRole('link',{name:'3D-Brain',exact:true});if(!await brainLink.isVisible())await view.getByRole('button',{name:'Menü öffnen',exact:true}).click();await brainLink.click();
   }else{
    await page.goto(origin+'/pilotsuite-zone');await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
    await page.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'3D-Brain',exact:true}).click();
   }
   page.on('popup',()=>popupCount++);
   const rootPanel=view.locator('ps-zone-action').first(),brain=rootPanel.locator('.brain-panel');
   await brain.getByRole('heading',{name:'Karte aller Habituszonen'}).waitFor();
   await brain.getByRole('button',{name:'In native presence 2 zoomen',exact:true}).click();
   const enterDevice=async()=>{
    await brain.getByRole('heading',{name:'Zonenkarte: native presence 2'}).waitFor();
    const outer=brain.locator('details.brain-zone-device-index'),device=brain.locator('[data-brain-search-device="'+scope.device_id+'"]');
    if(!await outer.evaluate(n=>n.open))await brain.getByRole('button',{name:'Geräte im Brain auswählen'}).click();
    if(!await device.evaluate(n=>n.open))await device.locator('summary').click();
    await device.getByRole('button',{name:'Gerät im Brain öffnen'}).click();
    await brain.getByRole('heading',{name:'Gerätekarte: Fixture Off-map Device'}).waitFor();
   };await enterDevice();
   if(width!==1280){await page.setViewportSize({width,height:900});await page.waitForTimeout(300);}
   const index=brain.locator('[data-brain-device-inventory]'),row=id=>index.locator(`[data-brain-device-entity="${id}"]`),stage=brain.locator('.brain-figure'),status=index.locator('[data-brain-device-map-focus-status]');
   await index.getByText('Geräteentitäten im bestätigten Umfang · 45').waitFor();
   const actualScope=results.filter(item=>item.success&&item.request.type==='pilotsuite_single_action/workspace'&&item.request.anchor===scope.anchor&&item.request.device).at(-1)?.result;
   const groupRoster=result=>{const group=result?.device_scope?.devices.filter(item=>item.id===scope.device_id);assert(group?.length===1);assert.equal(new Set(group[0].entities).size,group[0].entities.length,'duplicate device group entities');return [...group[0].entities];};
   const ordered=groupRoster(actualScope);assert.deepEqual(ordered,[...scope.ids].sort());
   const actualActor=await rootPanel.evaluate(panel=>{const w=panel.ownerDocument.defaultView;w.rosterPresentation={panel,document:panel.ownerDocument,connection:panel.ha.connection,actor:panel.ha.user.id};return {actor:panel.ha.user.id,connected:panel.ha.connection.connected,hasRegistry:!!panel.ha.entities};});assert.equal(actualActor.actor,actor);assert.equal(actualActor.connected,true);assert.equal(actualActor.hasRegistry,!packaged);
   const exactHost=()=>rootPanel.evaluate(panel=>{const prior=panel.ownerDocument.defaultView.rosterPresentation;return {panel:prior?.panel===panel,document:prior?.document===panel.ownerDocument,connection:prior?.connection===panel.ha.connection,actor:prior?.actor===panel.ha.user.id,connected:panel.ha.connection.connected===true};});
   const geometry=()=>stage.locator('.brain-region[data-brain-key]').evaluateAll(markers=>markers.map(m=>{const box=m.closest('.brain-figure').getBoundingClientRect(),r=m.getBoundingClientRect();return m.hidden?[m.dataset.brainKey,true]:[m.dataset.brainKey,Math.round(r.left+r.width/2-box.left-box.width/2),Math.round(r.top+r.height/2-box.top-box.height/2),false];}));
   const mapped=await stage.locator('.brain-region[data-brain-key]').evaluateAll(nodes=>nodes.map(m=>m.dataset.brainKey));
   const mapRoster=mapped.filter(id=>ordered.includes(id)),offmap=ordered.filter(id=>!mapRoster.includes(id)),countText=await index.locator('p.brain-inventory-counts').first().textContent();
   const actualTopology=results.filter(item=>item.success&&item.request.type==='pilotsuite_single_action/brain_topology'&&item.request.anchor===scope.anchor).at(-1)?.result;
   // The existing graph first admits its current input/light page and related
   // rule endpoints (8 per kind); it then supplements the first 32 exact
   // registry members. The 32-member supplement is not a total map cap.
   const preferred=new Set(['°C','°F','%','lx','lux']);
   assert(Array.isArray(actualScope.sensors?.items)&&Array.isArray(actualScope.members)&&Array.isArray(actualTopology?.rules));
   const inputPage=actualScope.sensors.items.filter(row=>/^(sensor|binary_sensor)\.[a-z0-9_]+$/.test(row.entity)).sort((a,b)=>Number(preferred.has(b.unit))-Number(preferred.has(a.unit))||a.name.localeCompare(b.name,'de')).slice(0,6).map(row=>row.entity);
   const lightPage=[...new Map(actualScope.members.filter(row=>/^(light|switch)\.[a-z0-9_]+$/.test(row.entity)&&typeof row.name==='string').sort((a,b)=>Number(b.entity.startsWith('light.'))-Number(a.entity.startsWith('light.'))).slice(0,128).map(row=>[row.entity,row])).values()].slice(0,4).map(row=>row.entity);
   const moduleFile=path.join(root,packaged?'pilotsuite/pilotsuite/web/app-panel/brain-v7.js':'custom_components/pilotsuite_single_action/native_brain.js');
   const {brainDeviceRuleRelations}=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(moduleFile,'utf8').replace(/^import .*?;\n/,'')).toString('base64'));
   const relations=brainDeviceRuleRelations(actualTopology.rules,new Set(ordered));
   const relationIds=relations.flatMap(r=>[...r.sources,...r.targets,...r.conditions,...r.thresholds]);
   const extra=mapRoster.filter(id=>!ordered.slice(0,32).includes(id)),allowedExtras=new Set([...inputPage,...lightPage,...relationIds]);
   console.log('actual admitted roster and map accounting',JSON.stringify({ordered,rawUniqueMapped:mapped,mapRoster,offmap,countText,inputPage,lightPage,relationIds,actor:actualActor.actor===actor,connected:actualActor.connected}));
   assert.equal(new Set(mapped).size,mapped.length,'duplicate mapped marker identity');assert(ordered.slice(0,32).every(id=>mapRoster.includes(id)),'missing first32 exact registry members');
   assert(extra.length<=16&&extra.every(id=>allowedExtras.has(id)),'map supplement outside bounded admitted graph contributors');
   assert.equal(mapRoster.length+offmap.length,45);assert.equal(countText,`${mapRoster.length} in der Karte · ${offmap.length} weitere im Namensindex.`);assert(offmap.some(id=>id.startsWith('sensor.')),'fixture must retain at least one actual off-map sensor');
   // Allow only the existing deep device control inspections to settle, so
   // neither paging nor presentation is credited for unrelated setup IO.
   const quiet=async()=>{let prior=-1,stable=0;for(let i=0;i<60;i++){await page.waitForTimeout(100);const n=requests.length;if(n===prior)stable++;else stable=0;prior=n;if(stable>=8)return n;}throw Error('existing scoped reads did not settle');};
   const pagingBase=await quiet();const pages=[];for(let i=0;i<3;i++){
    const pageIds=await index.locator('[data-brain-device-entity]').evaluateAll(nodes=>nodes.map(m=>m.dataset.brainDeviceEntity));pages.push(pageIds);
    for(const id of pageIds){const inMap=mapRoster.includes(id);assert.equal(await row(id).getByRole('button',{name:/Karteneintrag fokussieren/}).count(),inMap?1:0);
     if(!inMap){assert(offmap.includes(id));assert.equal(await row(id).getByRole('button',{name:/Originalentität öffnen/}).count(),1);}}
    if(i<2)await index.getByRole('button',{name:'Weitere Geräteentitäten'}).press('Enter');}
   assert.deepEqual(pages.flat(),ordered);assert.deepEqual(pages.map(rows=>rows.length),[16,16,13]);
   await index.getByRole('button',{name:'Vorige Geräteentitäten'}).press('Enter');await index.getByRole('button',{name:'Vorige Geräteentitäten'}).press('Enter');assert.deepEqual(requests.slice(pagingBase),[]);let pageIndex=0;
   const pageButton=async id=>{const wanted=pages.findIndex(ids=>ids.includes(id));assert(wanted>=0&&mapped.includes(id));while(pageIndex!==wanted){await index.getByRole('button',{name:pageIndex<wanted?'Weitere Geräteentitäten':'Vorige Geräteentitäten'}).press('Enter');pageIndex+=pageIndex<wanted?1:-1;}return row(id).getByRole('button',{name:/Karteneintrag fokussieren/});};
   const before=requests.length;await brain.locator('[data-camera=reset]').click();await brain.locator('[data-camera=ArrowLeft]').click();
   const pose=await geometry(),point=pose.find(r=>scope.ids.includes(r[0])&&pages[0].includes(r[0])&&r[1]!==true&&(Math.abs(r[1])>2||Math.abs(r[2])>2));assert(point,'no actual rotated visible point');
   const press=await pageButton(point[0]);await press.press('Enter');await page.waitForTimeout(650);
   const centered=async id=>{const result=(await geometry()).find(r=>r[0]===id);assert(result&&result[1]!==true&&!result[3]&&Math.abs(result[1])<=2&&Math.abs(result[2])<=2,JSON.stringify(result));assert(await stage.locator(`button[data-brain-key="${id}"]`).evaluate(m=>m.getRootNode().activeElement===m));assert.equal(await brain.getByRole('heading',{name:'Gerätekarte: Fixture Off-map Device'}).count(),1);return result;};
   const center=await centered(point[0]);assert.notDeepEqual(await geometry(),pose);assert.match(await status.textContent(),/auf der Karte fokussiert/);assert.deepEqual(requests.slice(before),[]);assert.deepEqual(writes,[]);
   if(wheelOnly){
    // Actual authenticated stock Core roster and current served renderer.
    // Only the interpolation callback is deliberately held and WheelEvent
    // dispatched locally; this is a controlled DOM gesture, not a physical
    // trackpad or natural frame-delay measurement. No HA requests are mocked
    // beyond the inherited Supervisor metadata/ingress transport.
    const hold=async()=>{
     await stage.evaluate(map=>{
      const w=map.ownerDocument.defaultView,original=w.requestAnimationFrame.bind(w);
      w.rosterWheelHeld=null;
      w.requestAnimationFrame=callback=>original(stamp=>{
       if(callback.name==='interpolate'&&!w.rosterWheelHeld){
        w.rosterWheelHeld=()=>{w.requestAnimationFrame=original;original(callback);};return;
       }callback(stamp);
      });
     });
     await press.press('Enter');
     let ready=false;
     for(let i=0;i<80;i++){
      ready=await stage.evaluate(map=>typeof map.ownerDocument.defaultView.rosterWheelHeld==='function');
      if(ready)break;
      await page.waitForTimeout(25);
     }
     assert(ready,'actual interpolation callback not observed within 2s');
     assert.equal(await stage.getAttribute('data-brain-flight'),'active');
    };
    const reset=async()=>{
     await brain.locator('[data-camera=reset]').click();await brain.locator('[data-camera=ArrowLeft]').click();
     const current=(await geometry()).find(r=>r[0]===point[0]);
     assert(current&&current[1]!==true&&(Math.abs(current[1])>2||Math.abs(current[2])>2),JSON.stringify(current));
    };
    const release=()=>stage.evaluate(map=>map.ownerDocument.defaultView.rosterWheelHeld());
    const wheel=(ctrlKey,focused)=>stage.evaluate((map,{ctrlKey,focused})=>{
     if(focused)map.focus({preventScroll:true});
     const event=new map.ownerDocument.defaultView.WheelEvent('wheel',{deltaY:180,ctrlKey,bubbles:true,cancelable:true});
     const before=map.getAttribute('data-brain-flight'),inside=map.contains(map.getRootNode().activeElement),native=map.dispatchEvent(event);
     return {before,focused:inside,native,prevented:event.defaultPrevented,after:map.getAttribute('data-brain-flight')};
    },{ctrlKey,focused});
    const nativeHash=hash(fs.readFileSync(path.join(root,'custom_components/pilotsuite_single_action/shared_brain_scene.js')));
    assert.equal(scope.source_hashes['shared_brain_scene.js'],nativeHash,'exact copied Core scene source');
    const expected=packaged?hash(fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/web/app-panel/brain-scene-v5.js'))):nativeHash;
    await Promise.all(nativeAssets);assert(served.length>0&&served.every(value=>value===expected),'exact existing scene response bytes');
    console.log('actual copied Core and served scene',JSON.stringify({nativeHash,expected,served,packaged}));
    const owner=results.filter(item=>item.success&&item.request.type==='pilotsuite_single_action/workspace'&&item.request.anchor===scope.anchor&&item.request.device).at(-1)?.request.socketId;
    assert(Number.isInteger(owner)&&auths.filter(id=>id===owner).length===1);
    // The publicly exposed HA connection.socket is the actual browser
    // routed WebSocket instance. Playwright installs its own constructor
    // via init script, so the prior tracker may observe a different layer.
    // Record that diagnostic, never equate a routed wrapper with its raw
    // upstream physical peer or access Playwright internals.
    const hostWitness=await page.evaluate(()=>{
     const root=document.querySelector('home-assistant'),hass=root.hass,socket=hass.connection.socket;
     const tracked=window.rosterPhysicalSockets;
     const witness={actor:hass.user.id,connected:hass.connection.connected===true,present:!!socket,instance:socket instanceof WebSocket,open:socket?.readyState===WebSocket.OPEN,trackedCount:tracked?.length??0,trackedIdentity:tracked?.includes(socket)===true};
     window.rosterHostWitness={root,document,actor:hass.user.id,connection:hass.connection,socket};
     return witness;
    });
    console.log('stock direct routed browser socket initial witness',JSON.stringify(hostWitness));
    assert.equal(hostWitness.actor,actor);assert(hostWitness.connected&&hostWitness.present&&hostWitness.instance&&hostWitness.open,'stock direct routed browser socket must be present and OPEN');
    const ownerWitness=await rootPanel.evaluate(panel=>{
     const w=panel.ownerDocument.defaultView,connection=panel.ha.connection,socket=connection.socket;
     const host=w.rosterHostWitness;
     w.rosterOwnerPhysical={socket,connection,document:panel.ownerDocument,panel,actor:panel.ha.user.id};
     return {actor:panel.ha.user.id,connected:connection.connected===true,present:!!socket,instance:socket instanceof w.WebSocket,open:socket?.readyState===w.WebSocket.OPEN,sameHost:host?.socket===socket,sameConnection:host?.connection===connection};
    });
    console.log('native owning direct routed browser socket initial witness',JSON.stringify(ownerWitness));
    assert.deepEqual(ownerWitness,{actor,connected:true,present:true,instance:true,open:true,sameHost:true,sameConnection:true});
    const priorAuth=[...auths],priorSocketCount=nextSocket;
    const baseline=await quiet();
    for(const ctrlKey of [false,true]){
     await reset();await hold();const result=await wheel(ctrlKey,false);await release();
     console.log('actual stock roster controlled unconsumed wheel',data.version,packaged?'App':'Native',width,ctrlKey,JSON.stringify(result));
     assert.deepEqual(result,{before:'active',focused:false,native:true,prevented:false,after:'active'});
     await brain.locator('.brain-figure:not([data-brain-flight])').waitFor({state:'attached',timeout:2000});
     const exact=await centered(point[0]);assert.match(await status.textContent(),/auf der Karte fokussiert/);
     console.log('exact centered current roster entry',JSON.stringify(exact));
    }
    await reset();await hold();const accepted=await wheel(false,true);const manual=await geometry();
    await release();await page.waitForTimeout(100);
    assert.deepEqual(accepted,{before:'active',focused:true,native:false,prevented:true,after:null});
    assert.deepEqual(await geometry(),manual);
    assert.equal(await quiet(),baseline);assert.deepEqual(requests.slice(baseline),[]);assert.deepEqual(writes,[]);
    assert.deepEqual(await exactHost(),{panel:true,document:true,connection:true,actor:true,connected:true});
    const hostFinal=await page.evaluate(()=>{
     const proof=window.rosterHostWitness,root=document.querySelector('home-assistant'),hass=root.hass,socket=hass.connection.socket,tracked=window.rosterPhysicalSockets;
     return {sameRoot:proof.root===root,sameDocument:proof.document===document,sameActor:proof.actor===hass.user.id,sameConnection:proof.connection===hass.connection,sameSocket:proof.socket===socket,connected:hass.connection.connected===true,instance:socket instanceof WebSocket,open:socket?.readyState===WebSocket.OPEN,trackedCount:tracked?.length??0,trackedIdentity:tracked?.includes(socket)===true};
    });
    console.log('stock direct routed browser socket terminal witness',JSON.stringify(hostFinal));
    assert(hostFinal.sameRoot&&hostFinal.sameDocument&&hostFinal.sameActor&&hostFinal.sameConnection&&hostFinal.sameSocket&&hostFinal.connected&&hostFinal.instance&&hostFinal.open);
    const ownerFinal=await rootPanel.evaluate(panel=>{
     const w=panel.ownerDocument.defaultView,proof=w.rosterOwnerPhysical,connection=panel.ha.connection,socket=connection.socket;
     return {samePanel:proof.panel===panel,sameDocument:proof.document===panel.ownerDocument,sameActor:proof.actor===panel.ha.user.id,sameConnection:proof.connection===connection,sameSocket:proof.socket===socket,connected:connection.connected===true,instance:socket instanceof w.WebSocket,open:socket?.readyState===w.WebSocket.OPEN,sameHost:w.rosterHostWitness.socket===socket};
    });
    console.log('native owning direct routed browser socket terminal witness',JSON.stringify(ownerFinal));
    assert.deepEqual(ownerFinal,{samePanel:true,sameDocument:true,sameActor:true,sameConnection:true,sameSocket:true,connected:true,instance:true,open:true,sameHost:true});
    assert.deepEqual(auths,priorAuth);assert.equal(nextSocket,priorSocketCount);
    assert.equal(context.pages().length,1);assert.equal(popupCount,0);
    console.log('PASS genuine stock roster held-wheel continuity',data.version,packaged?'App':'Native',width,'accepted camera gesture',JSON.stringify(accepted),'same exposed host/native routed browser OPEN socket (not raw upstream), no additional authentication/scoped reads/writes/pages; owning route',owner,'source',JSON.stringify(scope.source_hashes));
    await context.close();continue;
   }
   // Prove actual out-of-bounds mapped point using two visible points at the
   // same physical camera distance, through standard existing controls.
   await brain.locator('[data-camera=reset]').click();await brain.locator('[data-camera=ArrowLeft]').click();for(let i=0;i<8;i++)await brain.locator('[data-camera="+"]').click();
   let pair=null;for(let orbit=0;!pair&&orbit<6;orbit++){const [w,h]=await stage.evaluate(el=>[el.clientWidth,el.clientHeight]),visible=(await geometry()).filter(r=>r[1]!==true&&scope.ids.includes(r[0]));const pairs=[];for(const a of visible)for(const b of visible){if(a===b)continue;const overflow=Math.max(Math.abs(b[1]-a[1])-w/2,Math.abs(b[2]-a[2])-h/2);if(overflow>4)pairs.push({a,b,overflow});}pairs.sort((a,b)=>b.overflow-a.overflow);pair=pairs[0]??null;if(!pair)await brain.locator('[data-camera=ArrowLeft]').click();}
   assert(pair,'no actual visible point pair whose camera translation clips second');const aButton=await pageButton(pair.a[0]);await aButton.press('Enter');await page.waitForTimeout(650);await centered(pair.a[0]);
   const clipped=await stage.locator(`button[data-brain-key="${pair.b[0]}"]`).evaluate(m=>{const el=m.closest('.brain-figure'),x=parseFloat(m.style.left),y=parseFloat(m.style.top),w=el.clientWidth,h=el.clientHeight;return {id:m.dataset.brainKey,hidden:m.hidden,x,y,w,h,overflow:Math.max(-x,x-w,-y,y-h)};});assert(clipped.hidden&&clipped.overflow>0,JSON.stringify(clipped));
   const bButton=await pageButton(pair.b[0]);if(width===320)await bButton.tap();else await bButton.click();await page.waitForTimeout(650);const clippedCenter=await centered(pair.b[0]);assert.match(await status.textContent(),/auf der Karte fokussiert/);assert.deepEqual(requests.slice(before),[]);assert.deepEqual(writes,[]);assert.equal(context.pages().length,1);assert.equal(popupCount,0);assert.equal(await page.locator('ha-more-info-dialog ha-adaptive-dialog[open]').count(),0);
   assert.deepEqual(await exactHost(),{panel:true,document:true,connection:true,actor:true,connected:true});
   assert.equal(await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id),actor);
   console.log(data.version,packaged?'App':'Native',width,`genuine admitted45/map${mapRoster.length}/offmap${offmap.length} from stock Core registry and State fixtures, actual rotated`,JSON.stringify(point),'center',JSON.stringify(center),'clipped',JSON.stringify(clipped),'center',JSON.stringify(clippedCenter),'same actor/socket, no scope/history/write/modal; source',JSON.stringify(scope.source_hashes));
   // Real stock registry mutation of the exact selected mapped entity, not a
   // synthetic frontend map: old card can no longer steer or revive focus.
   const target=pair.b[0],old=await bButton.elementHandle(),beforeRevoke=requests.length;
   const moved=await fixture('registry_revoke',target);assert.equal(moved.entity,target);assert.equal(moved.registry_id,scope.registry_ids[target]);assert.equal(moved.admitted,false);assert.equal(moved.same_device,false);assert.equal(moved.service_calls,0);
   // Wait for the actual existing scope invalidation affordance, not a
   // speculative timeout or repeated user activation. Then try the old row
   // once if it remains mounted; no camera/command or replacement scope.
   await rootPanel.getByRole('button',{name:'Zone im Brain neu lesen',exact:true}).waitFor({state:'visible',timeout:10000});
   const stalePose=await geometry(),staleStatus=await stage.getAttribute('data-brain-flight');assert.equal(staleStatus,null);
   if(await old.evaluate(el=>el.isConnected)&&await bButton.isVisible())await bButton.press('Enter');
   else await old.evaluate(el=>el.click());
   await page.waitForTimeout(650);assert.deepEqual(await geometry(),stalePose);assert.equal(await stage.getAttribute('data-brain-flight'),null);assert.deepEqual(requests.slice(beforeRevoke),[]);assert.deepEqual(writes,[]);
   // Deliberate current-scope read proves exclusion, not merely withdrawal
   // of the old camera affordance. Existing deep controls may inspect their
   // own rows; the presentation itself never requests anything new.
   const retry=rootPanel.getByRole('button',{name:'Zone im Brain neu lesen',exact:true});
   const freshRoster=async expected=>{
    const n=await quiet(),start=results.length;await retry.click();await brain.getByRole('heading',{name:'Zonenkarte: native presence 2'}).waitFor();await quiet();
    const scopeReads=requests.slice(n).filter(r=>r.type==='pilotsuite_single_action/workspace'||r.type==='pilotsuite_single_action/brain_topology');
    assert.deepEqual(scopeReads.map(r=>[r.type,r.anchor]).sort(),[['pilotsuite_single_action/brain_topology',scope.anchor],['pilotsuite_single_action/workspace',scope.anchor]]);assert.equal(scopeReads.find(r=>r.type.endsWith('/workspace')).device,true);
    const matching=results.slice(start).filter(r=>r.success&&r.request.type==='pilotsuite_single_action/workspace'&&r.request.anchor===scope.anchor&&r.request.device);assert.equal(matching.length,1);assert.deepEqual(groupRoster(matching[0].result),expected.slice().sort());
    await enterDevice();await index.getByText('Geräteentitäten im bestätigten Umfang · '+expected.length).waitFor();await quiet();
    assert.deepEqual(requests.slice(n).filter(r=>r.type==='pilotsuite_single_action/workspace'||r.type==='pilotsuite_single_action/brain_topology').map(r=>[r.type,r.anchor]).sort(),[['pilotsuite_single_action/brain_topology',scope.anchor],['pilotsuite_single_action/workspace',scope.anchor]]);
    assert.equal(requests.slice(n).filter(r=>r.type==='history/history_during_period').length,0);assert.deepEqual(writes,[]);assert.equal(await retry.isVisible(),false);assert.deepEqual(await exactHost(),{panel:true,document:true,connection:true,actor:true,connected:true});
   };
   await freshRoster(scope.ids.filter(id=>id!==target));assert.equal(await stage.locator(`button[data-brain-key="${target}"]`).count(),0);
   console.log('explicit fresh actual scoped read excludes moved member, exact44, no extra topology/history/action');
   const beforeRestore=await quiet(),restored=await fixture('restore',target);assert.equal(restored.same_device,true);assert.equal(restored.admitted,true);assert.equal(restored.registry_id,scope.registry_ids[target]);
   await retry.waitFor({state:'visible',timeout:10000});await page.waitForTimeout(700);assert.equal(await stage.getAttribute('data-brain-flight'),null);assert.equal(await stage.locator(`button[data-brain-key="${target}"]`).count(),0);assert.deepEqual(requests.slice(beforeRestore),[]);assert.deepEqual(writes,[]);
   await freshRoster(scope.ids);assert.equal(await stage.locator(`button[data-brain-key="${target}"]`).count(),1);
   console.log('explicit fresh actual scoped read restores exact45; same panel/document/actor/socket, no automatic revival or scope/history/action');
   console.log('PASS genuine exact mapped roster focus',data.version,packaged?'App':'Native',width,'actual registry revoke/restore no automatic scoped read/action, two explicit reads exclude/recover exact roster, retained original controls, local paging');await context.close();
  }
 }finally{await browser?.close();for(const f of [core,app].filter(Boolean)){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
