const assert=require('node:assert/strict'),{webkit,selectors}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const miniControlJump=process.argv.includes('--mini-control-jump');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(process.env.TMPDIR||'/tmp','ps-device-modal-host-'));
function start(exe,script,args,prefix){const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});return{child,ready:new Promise((ok,fail)=>{const timeout=setTimeout(()=>fail(Error('fixture startup timeout')),150000);child.once('exit',()=>{clearTimeout(timeout);fail(Error('fixture exited'));});readline.createInterface({input:child.stdout}).on('line',l=>{if(l.startsWith(prefix)){clearTimeout(timeout);ok(JSON.parse(l.slice(prefix==='PILOTSUITE_PROTOCOL:'?prefix.length:0)));}});})};}
(async()=>{await selectors.register('psentity',()=>{
 const queryAll=(root,selector)=>{
  const {anchor,entity}=JSON.parse(selector),found=[];
  const visit=node=>{for(const element of node.querySelectorAll('*')){
    if(element.matches('ps-zone-action[data-ps-device-kind="light"]')&&element.isConnected&&element.embedded?.anchor===anchor&&element.embedded?.entity===entity)found.push(element);
    if(element.shadowRoot)visit(element.shadowRoot);
  }};
  visit(root);if(root.shadowRoot)visit(root.shadowRoot);return found;
 };
 return {query:(root,selector)=>queryAll(root,selector)[0]??null,queryAll};
 });let b;const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-app-host'],'PILOTSUITE_PROTOCOL:'),app=start(process.env.PYTHON,'scripts/stock_entry_browser_fixture.py',[tmp,'empty'],'{"workspace"');try{const [data,ap]=await Promise.all([core.ready,app.ready]),origin='http://127.0.0.1:'+data.port,appURL=new URL(ap.workspace),ingress=appURL.pathname;
 b=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 for(const width of [Number(process.env.PROBE_WIDTH||320)]){const c=await b.newContext({viewport:{width,height:900},locale:'en-US'}),p=await c.newPage();p.setDefaultTimeout(25000);let writes=[],mock=[],scoped=[],allWS=[];
 await c.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{const server=socket.connectToServer();socket.onMessage(raw=>{const r=typeof raw==='string'?JSON.parse(raw):null;let result;if(r?.type&&r.type!=='ping')allWS.push({type:r.type,anchor:r.anchor??null});if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app'){result={session:'fixture-only-session'};}else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app'){result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};}else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session'){result={};}else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels'){result={panels:{}};}if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}if(r?.type?.startsWith('pilotsuite_single_action/'))scoped.push({type:r.type,anchor:r.anchor??null,deviceScope:r.include_device_scope===true});if(r?.type==='call_service'||r?.type?.match(/config\/label_registry\/(create|update|delete)/))writes.push(r.type);server.send(raw);});});
 await c.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();if(u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);delete headers['content-encoding'];delete headers['content-length'];return r.fulfill({status:f.status,headers,body:Buffer.from(await f.arrayBuffer())});}return r.continue();});
 await p.goto(origin+'/profile/general');await p.locator('input[name="username"]').fill(data.browser.username);await p.locator('input[name="password"]').fill(data.browser.password);await p.getByRole('button',{name:/^(log in|sign in)$/i}).click();await p.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
 const actor=await p.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);await p.goto(origin+'/fixture_pilot_app');
 const ha=p.locator('ha-panel-app');await ha.waitFor();const frame=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');await frame.locator('body.ps-workspace-ready').waitFor({timeout:60000});assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
 const close=frame.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();const connect=frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});const [login]=await Promise.all([p.waitForEvent('popup'),connect.click()]);await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});if(await field.isVisible()){await field.fill(data.browser.username);await login.locator('input[name="password"]').fill(data.browser.password);await login.locator('input[name="password"]').press('Enter');}
 const zone=frame.getByRole('button',{name:/^native presence 0/}).first();try{await zone.waitFor({timeout:30000});}catch(e){console.error('APP probe state',await frame.locator('.ps-native-connect').allTextContents(),await frame.locator('body').evaluate(el=>({hasPanel:!!el.querySelector('ps-zone-action'),path:el.ownerDocument.location.pathname,hash:el.ownerDocument.location.hash})),c.pages().map(x=>new URL(x.url()).pathname));throw e;}assert.equal(c.pages().length,1);const originalFrame=await zone.evaluate(el=>{el.ownerDocument.defaultView.hostProbe='same-app-document';return el.ownerDocument.location.pathname;});assert.equal(originalFrame,ingress);

 await zone.click();
 const {anchor,light}=data.native[0];
 if(miniControlJump){
  // Use the ordinary genuine zone entry and actual native-backed quick
  // controls. Do not stub workspace, auth, zone_buttons or history.
  assert(['2026.12.2','2026.12.3'].includes(data.version));
  const panel=frame.locator('ps-zone-action').first(),mini=panel.locator('[data-ps-mini-brain]');
  const jump=mini.getByRole('button',{name:'Zur Zonensteuerung',exact:true});
  const quick=panel.getByRole('region',{name:'Schnellaktionen',exact:true});
  const heading=quick.getByRole('heading',{name:'Schnellaktionen',exact:true});
  await panel.getByRole('heading',{name:'native presence 0',level:1,exact:true}).waitFor();
  await mini.getByRole('heading',{name:'Zonenkarte: native presence 0',exact:true}).waitFor();
  await quick.getByRole('button',{name:'Zone ein',exact:true}).waitFor();
  await jump.waitFor();
  assert.equal(await mini.getByRole('button',{name:'Zone bedienen',exact:true}).count(),0);
  assert.deepEqual(await jump.evaluate((node,width)=>{const box=node.getBoundingClientRect();return {touch:box.height>=44,horizontal:box.left>=0&&box.right<=width+.5};},width),{touch:true,horizontal:true});
  assert.ok(allWS.some(row=>row.type==='pilotsuite_single_action/zone_buttons'&&row.anchor===anchor));
  const before=await panel.evaluate((node,{actor,anchor})=>{
   const w=node.ownerDocument.defaultView,host=w.parent.document.querySelector('home-assistant');
   if(node.anchor!==anchor||node.room||node.ha.user.id!==actor||node.ha.connection.connected!==true||
      host.hass.user.id!==actor||host.hass.connection.connected!==true||node.dataset.pilotAppShell!=='true')throw Error('wrong genuine App actor/zone/connection');
   w.miniControlReceipt={panel:node,doc:node.ownerDocument,conn:node.ha.connection,host,hostConn:host.hass.connection,src:w.frameElement,actor,anchor,seq:node.seq,appURL:w.location.href,hostURL:w.parent.location.href};
   return {appURL:w.location.href,hostURL:w.parent.location.href};
  },{actor,anchor});
  // Focus the existing control first, so viewport-triggered ordinary lazy
  // reads from getting to the source are not attributed to the shortcut.
  await jump.focus();
  const quiet=async()=>{let prior=allWS.length;for(let i=0;i<30;i++){await p.waitForTimeout(500);if(allWS.length===prior)return prior;prior=allWS.length;}throw Error('ordinary warmup not quiet');};
  const n=await quiet();
  await jump.press('Enter');
  assert(await heading.evaluate(node=>{const box=node.getBoundingClientRect(),w=node.ownerDocument.defaultView;return node.getRootNode().activeElement===node&&box.top>=0&&box.top<w.innerHeight&&node.isConnected;}),'real existing quick control heading receives keyboard focus and scroll');
  await p.waitForTimeout(500);
  assert.deepEqual(allWS.slice(n),[],'jump itself makes no outgoing WS request');
  assert.deepEqual(await panel.evaluate(node=>{const w=node.ownerDocument.defaultView,q=w.miniControlReceipt;
   return {samePanel:q.panel===node,sameDocument:q.doc===node.ownerDocument,sameSocket:q.conn===node.ha.connection&&node.ha.connection.connected===true,
    sameHost:q.host===w.parent.document.querySelector('home-assistant'),sameHostSocket:q.hostConn===q.host.hass.connection&&q.hostConn.connected===true,
    sameFrame:q.src===w.frameElement,sameActor:q.actor===node.ha.user.id&&q.actor===q.host.hass.user.id,
    sameScope:q.anchor===node.anchor&&!node.room&&q.seq===node.seq,appURL:w.location.href,hostURL:w.parent.location.href};
  }),{samePanel:true,sameDocument:true,sameSocket:true,sameHost:true,sameHostSocket:true,sameFrame:true,sameActor:true,sameScope:true,...before});
  assert.deepEqual(writes,[]);assert.equal(c.pages().length,1);assert.equal(p.url(),before.hostURL);
  console.log('PASS actual stock '+data.version+' App '+width+' Mini control jump to real Schnellaktionen, same document/actor/zone/sockets/URLs, keyboard focus/scroll, no additional WS/action/tab');
  await c.close();continue;
 }
 await frame.getByRole('button',{name:'Diese Zone im Brain',exact:true}).click();
 await frame.getByRole('region',{name:'Zonenkarte: native presence 0',exact:true}).waitFor();
 const rootPanel=frame.locator('ps-zone-action').first(),stage=rootPanel.locator('.brain-figure');
 await stage.waitFor();
 const marker=stage.locator('button[data-brain-key="'+light+'"]');
 await marker.waitFor({state:'attached'});
 const priorHost=await rootPanel.evaluate((panel,{actor,light})=>{
   const w=panel.ownerDocument.defaultView,host=panel.appOwnedEntityHost(w,actor,light);
   if(!host)throw Error('genuine stock host unavailable');
   w.probe={panel,doc:panel.ownerDocument,conn:panel.ha.connection,hostRoot:host.root,hostConn:host.root.hass.connection,src:host.source,events:[],actor,url:host.parent.location.href};
   host.parent.addEventListener('hass-more-info',e=>{if(e.composedPath().includes(host.source))w.probe.events.push(e.detail.entityId);},true);
   return {url:w.probe.url,appPath:w.location.pathname};
 },{actor,light});
 const geometry=()=>stage.locator('.brain-region[data-brain-key]').evaluateAll(markers=>markers.map(m=>{const s=m.closest('.brain-figure').getBoundingClientRect(),r=m.getBoundingClientRect();return m.hidden?[m.dataset.brainKey,true]:[m.dataset.brainKey,Math.round(r.left+r.width/2-s.left-s.width/2),Math.round(r.top+r.height/2-s.top-s.height/2),false];}));
 const hit=()=>marker.evaluate(m=>{
   m.closest('.brain-figure').scrollIntoView({block:'center'});
   if(m.hidden||m.tabIndex<0)return null;
   const r=m.getBoundingClientRect(),x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2);
   const hits=[...new Set(m.getRootNode().elementsFromPoint(x,y).map(n=>n.closest?.('button[data-brain-key]')).filter(n=>n&&n.closest('.brain-figure')&&!n.hidden&&n.tabIndex>=0))];
   return hits.length===1&&hits[0]===m?{x,y}:null;
 });
 await rootPanel.getByRole('button',{name:'Ansicht zurücksetzen',exact:true}).click();
 let point=await hit();
 for(let i=0;!point&&i<24;i++){await rootPanel.getByRole('button',{name:'Links drehen',exact:true}).click();point=await hit();}
 assert(point,'exact fixture light marker not physically clickable');
 await p.waitForTimeout(500);
 const prior=await geometry(),n=scoped.length;
 // Locator click is an actual pointer action inside stock iframe, not a harness dispatch.
 await marker.click({position:{x:Math.floor((await marker.boundingBox()).width/2),y:Math.floor((await marker.boundingBox()).height/2)}});
 const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
 await dialog.waitFor({state:'attached'});
 const nativeClose=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true}).first();
 await nativeClose.waitFor({state:'visible'});
 assert.equal(await modal.evaluate(node=>node._entityId??node.entityId),light);
 await p.waitForTimeout(1000);
 const focused=await geometry(),target=focused.find(row=>row[0]===light);
 assert.notDeepEqual(focused,prior,'verified modal focuses actual geometry');
 assert.ok(target&&target[3]===false&&Math.abs(target[1])<=2&&Math.abs(target[2])<=2,JSON.stringify(target));
 const identity=()=>rootPanel.evaluate(panel=>{const w=panel.ownerDocument.defaultView,q=w.probe;return {panel:q.panel===panel,doc:q.doc===panel.ownerDocument,appConn:q.conn===panel.ha.connection,host:q.hostRoot===w.parent.document.querySelector('home-assistant'),hostConn:q.hostConn===q.hostRoot.hass.connection,src:q.src===w.frameElement,actor:q.actor===q.hostRoot.hass.user.id&&q.actor===panel.ha.user.id,connected:panel.ha.connection.connected===true,events:q.events};});
 const expected={panel:true,doc:true,appConn:true,host:true,hostConn:true,src:true,actor:true,connected:true,events:[light]};
 assert.deepEqual(await identity(),expected);
 assert.equal(await rootPanel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true}).count(),0);
 assert.equal(c.pages().length,1);assert.deepEqual(writes,[]);
 console.log('verified exact stock modal opened and focus center',target,'delta reads',JSON.stringify(scoped.slice(n)));
 await nativeClose.click();await dialog.waitFor({state:'detached'});
 await p.waitForURL(priorHost.url,{timeout:5000});
 await p.waitForTimeout(1200);
 assert.deepEqual(await geometry(),prior,'exact prior geometry restored after native close');
 assert.equal(await marker.evaluate(m=>m.getRootNode().activeElement===m),true);
 assert.deepEqual(await identity(),expected);
 assert.equal(c.pages().length,1);assert.deepEqual(writes,[]);
 const delta=scoped.slice(n);assert.equal(delta.length,1,JSON.stringify(delta));assert.equal(delta[0].type,'pilotsuite_single_action/workspace');assert.equal(delta[0].anchor,anchor);
 console.log('PASS actual stock .3 App Brain marker exact ID, verified focus and prior pose/keyboard return, same actor/socket/root/url/document, one scope read, no actions or second tab/login');
 await c.close();}
}finally{await b?.close();for(const f of [core,app]){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
