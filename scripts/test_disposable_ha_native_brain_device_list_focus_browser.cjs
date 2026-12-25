'use strict';
// Actual isolated native stock Home Assistant, actual device registry proof
// from existing off-map hardware fixture. No mocked product/state or service.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),path=require('node:path');
const root=path.resolve(__dirname,'..');
function start(exe,script,args,prefix){const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});return{child,ready:new Promise((ok,fail)=>{const timeout=setTimeout(()=>fail(Error('fixture startup timeout')),150000);child.once('exit',()=>{clearTimeout(timeout);fail(Error('fixture exited'));});readline.createInterface({input:child.stdout}).on('line',l=>{if(l.startsWith(prefix)){clearTimeout(timeout);ok(JSON.parse(l.slice(prefix.length)));}});})};}
(async()=>{let b;const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host','--native-offmap-original'],'PILOTSUITE_PROTOCOL:');try{
 const data=await core.ready,origin='http://127.0.0.1:'+data.port;assert(['2026.12.2','2026.12.3'].includes(data.version));const scope=data.offmap;assert(scope&&/^[a-f0-9]{32}$/.test(scope.device_id)&&scope.anchor===data.native[2].anchor);
 b=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 for(const width of [Number(process.env.PROBE_WIDTH||1280)]){const c=await b.newContext({viewport:{width:1280,height:900},locale:'en-US',hasTouch:width===320}),p=await c.newPage();p.setDefaultTimeout(25000);
 let writes=[],scoped=[],popups=0;
 await c.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{const server=socket.connectToServer();socket.onMessage(raw=>{const r=typeof raw==='string'?JSON.parse(raw):null;
 if(r?.type?.startsWith('pilotsuite_single_action/'))scoped.push({type:r.type,anchor:r.anchor??null,deviceScope:r.include_device_scope===true});
 if(r?.type==='history/history_during_period')scoped.push({type:r.type});
 if(r?.type==='call_service'||r?.type?.match(/config\/(?:entity|device|area|label)_registry\/(?:create|update|delete|remove)/)||
 /pilotsuite_single_action\/(?:preview|confirm|parameter|temperature|zone_media_command|vacuum|scene_existing|scene_preview|scene_save|end_preview|confirm_grants)$/.test(r?.type??''))writes.push(r.type);server.send(raw);});});
 await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 await p.goto(origin+'/profile/general');await p.locator('input[name="username"]').fill(data.browser.username);await p.locator('input[name="password"]').fill(data.browser.password);await p.getByRole('button',{name:/^(log in|sign in)$/i}).click();
 await p.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
 const actor=await p.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);p.on('popup',()=>popups++);
 await p.goto(origin+'/pilotsuite-zone');await p.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
 await p.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'3D-Brain',exact:true}).click();

 const rootPanel=p.locator('ps-zone-action').first(),brain=rootPanel.locator('.brain-panel');
 await brain.getByRole('heading',{name:'Karte aller Habituszonen'}).waitFor();
 await brain.getByRole('button',{name:'In native presence 2 zoomen',exact:true}).click();
 await brain.getByRole('heading',{name:'Zonenkarte: native presence 2'}).waitFor();
 const stage=rootPanel.locator('.brain-figure'),key='device:'+scope.device_id;
 await stage.waitFor();if(width!==1280){await p.setViewportSize({width,height:900});await p.waitForTimeout(300);}
 const marker=stage.locator('button[data-brain-key="'+key+'"]'),outer=brain.locator('details.brain-zone-device-index'),
  row=outer.locator('details[data-brain-search-device="'+scope.device_id+'"]'),summary=row.locator(':scope > summary');
 await marker.waitFor({state:'attached'});await summary.waitFor({state:'attached'});
 assert.match(await summary.textContent(),/^Fixture Off-map Device/);
 const initial=await rootPanel.evaluate((panel,{actor,scope})=>{
  const w=panel.ownerDocument.defaultView,root=w.document.querySelector('home-assistant');
  if(!root?.hass?.connection?.connected||root.hass.user.id!==actor||root.hass.connection!==panel.ha.connection||
    root.hass.states[scope.sensor]?.entity_id!==scope.sensor||root.hass.states[scope.switch]?.entity_id!==scope.switch)throw Error('genuine stock root/state/actor/socket unavailable');
  w.probe={panel,doc:panel.ownerDocument,root,conn:panel.ha.connection,actor,events:[],url:w.location.href};
  w.addEventListener('hass-more-info',e=>{if(e.composedPath().includes(panel))w.probe.events.push(e.detail.entityId);},true);
  return w.probe.url;
 },{actor,scope});
 const identity=()=>rootPanel.evaluate(panel=>{const w=panel.ownerDocument.defaultView,q=w.probe;return {panel:q.panel===panel,doc:q.doc===panel.ownerDocument,root:q.root===w.document.querySelector('home-assistant'),conn:q.conn===q.root.hass.connection&&q.conn===panel.ha.connection&&q.conn.connected===true,actor:q.actor===q.root.hass.user.id&&q.actor===panel.ha.user.id,events:q.events,url:q.url===w.location.href};});
 const expected={panel:true,doc:true,root:true,conn:true,actor:true,events:[],url:true};
 const geometry=()=>stage.locator('.brain-region[data-brain-key]').evaluateAll(markers=>markers.map(m=>{const s=m.closest('.brain-figure').getBoundingClientRect(),r=m.getBoundingClientRect();return m.hidden?[m.dataset.brainKey,true]:[m.dataset.brainKey,Math.round(r.left+r.width/2-s.left-s.width/2),Math.round(r.top+r.height/2-s.top-s.height/2),false];}));
 const hit=()=>marker.evaluate(m=>{
  const stage=m.closest('.brain-figure'),root=m.getRootNode();stage.scrollIntoView({block:'center'});
  if(m.hidden||m.disabled||m.tabIndex<0)return null;
  const r=m.getBoundingClientRect(),s=stage.getBoundingClientRect();
  const valid=n=>n&&stage.contains(n)&&!n.hidden&&!n.disabled&&n.tabIndex>=0&&n.getAttribute('aria-hidden')!=='true';
  const l=Math.max(0,r.left,s.left),t=Math.max(0,r.top,s.top),right=Math.min(innerWidth,r.right,s.right),bottom=Math.min(innerHeight,r.bottom,s.bottom);let shared=null;
  for(let y=t+2;y<bottom-1;y+=5)for(let x=l+2;x<right-1;x+=5){
   const hits=[...new Set(root.elementsFromPoint(x,y).map(n=>n.closest?.('button[data-brain-key]')).filter(valid))];
   if(hits.includes(m)){const point={x,y,keys:hits.map(n=>n.dataset.brainKey)};if(hits.length===1)return point;if(!shared)shared=point;}
  }return shared;
 });
 async function target(){
  await brain.getByRole('button',{name:'Ansicht zurücksetzen',exact:true}).click();
  let point=await hit();
  for(let i=0;!point&&i<24;i++){await brain.getByRole('button',{name:'Links drehen',exact:true}).click();point=await hit();}
  assert(point,'no actual reachable exact registry device marker');
  await p.waitForTimeout(150);return point;
 }
 async function click(point){
  if(width===320)await p.touchscreen.tap(point.x,point.y);else await p.mouse.click(point.x,point.y);
  if(point.keys.length>1){
   const chooser=brain.locator('[data-brain-hit-choice]:not([hidden])');await chooser.waitFor();
   assert.deepEqual(await chooser.locator('[data-brain-hit-candidate]').evaluateAll(nodes=>nodes.map(el=>el.dataset.brainHitCandidate)),point.keys);
   await chooser.locator('[data-brain-hit-candidate="'+key+'"]').click();
  }
 }
 for(const closeKind of ['child','outer']){
  const point=await target(),prior=await geometry(),n=scoped.length;
  await click(point);await summary.waitFor({state:'visible'});
  assert.equal(await outer.evaluate(el=>el.open),true);assert.equal(await row.evaluate(el=>el.open),true);
  assert.equal(await summary.evaluate(el=>el.getRootNode().activeElement===el),true);
  await row.getByRole('button',{name:'Gerät im Brain öffnen',exact:true}).waitFor();
  // Existing list still exposes the actual assigned original sensor/switch;
  // no Original or service is activated by opening/closing it.
  assert.ok(await row.locator('ul > li').count()>=40);
  await p.waitForTimeout(600);const focused=await geometry(),center=focused.find(entry=>entry[0]===key);
  assert.notDeepEqual(focused,prior);assert(center&&center[3]===false&&Math.abs(center[1])<=2&&Math.abs(center[2])<=2,JSON.stringify(center));
  const baselinePoint=prior.find(entry=>entry[0]===key);
  const close=closeKind==='child'?summary:outer.locator(':scope > summary');
  await close.click();await p.waitForTimeout(250);
  assert.equal(await (closeKind==='child'?row:outer).evaluate(el=>el.open),false);
  assert.deepEqual(await geometry(),prior);assert.deepEqual(await identity(),expected);assert.equal(p.url(),initial);
  assert.deepEqual(scoped.slice(n),[]);assert.deepEqual(writes,[]);assert.equal(c.pages().length,1);assert.equal(popups,0);
  assert.equal(await p.locator('ha-more-info-dialog ha-adaptive-dialog[open]').count(),0);
  assert.equal(await rootPanel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true}).count(),0);
  console.log(data.version,'Native',width,closeKind,'exact registry marker',baselinePoint,'focus',center,'and prior geometry restored; actual existing summary/list, same actor/socket/doc/URL, no added query/action/modal/popup');
 }
 assert.ok(scoped.some(r=>r.type==='pilotsuite_single_action/workspace'&&r.anchor===scope.anchor&&r.deviceScope===true));
 console.log('PASS actual stock '+data.version+' Native '+width+' ordinary device marker list focus and child/outer collapse; scoped registry identity, no extra query/command');
 await c.close();}
}finally{await b?.close();core.child.stdin.end();await new Promise(ok=>core.child.exitCode!==null?ok():core.child.once('exit',ok));}})().catch(e=>{console.error(e);process.exitCode=1;});
