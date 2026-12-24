const assert=require('node:assert/strict'),{webkit,selectors}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path');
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
 for(const width of [Number(process.env.PROBE_WIDTH||320)]){const c=await b.newContext({viewport:{width,height:900},locale:'en-US'}),p=await c.newPage();p.setDefaultTimeout(25000);let writes=[],mock=[];
 await c.routeWebSocket(u=>u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{const server=socket.connectToServer();socket.onMessage(raw=>{const r=typeof raw==='string'?JSON.parse(raw):null;let result;if(r?.type==='supervisor/ingress/session'&&r.slug==='fixture_pilot_app'){result={session:'fixture-only-session'};}else if(r?.type==='supervisor/ingress/info'&&r.slug==='fixture_pilot_app'){result={name:'Fixture PilotSuite App',slug:'fixture_pilot_app',state:'started',version:'0.0.0-fixture',ingress_url:ingress};}else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session'){result={};}else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels'){result={panels:{}};}if(result!==undefined){mock.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;}if(r?.type==='call_service'||r?.type?.match(/config\/label_registry\/(create|update|delete)/))writes.push(r.type);server.send(raw);});});
 await c.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();if(u.pathname.startsWith(ingress)){const f=await fetch(appURL.origin+u.pathname+u.search,{redirect:'manual'}),headers=Object.fromEntries(f.headers);delete headers['content-encoding'];delete headers['content-length'];return r.fulfill({status:f.status,headers,body:Buffer.from(await f.arrayBuffer())});}return r.continue();});
 await p.goto(origin+'/profile/general');await p.locator('input[name="username"]').fill(data.browser.username);await p.locator('input[name="password"]').fill(data.browser.password);await p.getByRole('button',{name:/^(log in|sign in)$/i}).click();await p.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
 const actor=await p.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert(actor);await p.goto(origin+'/fixture_pilot_app');
 const ha=p.locator('ha-panel-app');await ha.waitFor();const frame=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');await frame.locator('body.ps-workspace-ready').waitFor({timeout:60000});assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);
 const close=frame.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();const legacy=frame.getByText('Erweiterte Technikdiagnose: bisherige Anmeldung (öffnet ein Fenster)',{exact:true});await legacy.click();const connect=frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true});const [login]=await Promise.all([p.waitForEvent('popup'),connect.click()]);await login.waitForURL(u=>u.pathname==='/auth/authorize');const field=login.locator('input[name="username"]');await field.waitFor({timeout:15000});if(await field.isVisible()){await field.fill(data.browser.username);await login.locator('input[name="password"]').fill(data.browser.password);await login.locator('input[name="password"]').press('Enter');}
 const zone=frame.getByRole('button',{name:/^native presence 0/}).first();try{await zone.waitFor({timeout:30000});}catch(e){console.error('APP probe state',await frame.locator('.ps-native-connect').allTextContents(),await frame.locator('body').evaluate(el=>({hasPanel:!!el.querySelector('ps-zone-action'),path:el.ownerDocument.location.pathname,hash:el.ownerDocument.location.hash})),c.pages().map(x=>new URL(x.url()).pathname));throw e;}assert.equal(c.pages().length,1);const originalFrame=await zone.evaluate(el=>{el.ownerDocument.defaultView.hostProbe='same-app-document';return el.ownerDocument.location.pathname;});assert.equal(originalFrame,ingress);
 // The actual product opener must hand the exact verified member to its
 // own genuine HA host. No fixture-side dispatch substitutes for the click.
 await zone.click();
 const {anchor,light}=data.native[0];
 const rootPanel=frame.locator('ps-zone-action').first();
 await rootPanel.locator('ps-zone-action[data-ps-device-kind="light"]').first().waitFor({timeout:15000});
 // Resolve by the immutable embedded scope every time Playwright retries;
 // never retain an nth locator whose owner can change during a redraw.
 const card=rootPanel.locator('psentity='+JSON.stringify({anchor,entity:light}));
 const exact=card.getByRole('button',{name:/Entitätsdetails:/});
 await exact.waitFor();
 // Resolve, focus and inspect one live exact owner/opener in the same frame
 // evaluation. WebKit can detach a previously located button during a Core
 // state-driven redraw; a detached node has no valid shadow-root owner.
 const prior=await rootPanel.evaluate(async (panel,{anchor,light,actor})=>{
   const deadline=Date.now()+10000,delay=()=>new Promise(resolve=>setTimeout(resolve,30));
   let holder,el;
   while(Date.now()<deadline){
     const owners=[...panel.shadowRoot.querySelectorAll('ps-zone-action[data-ps-device-kind="light"]')]
       .filter(card=>card.isConnected&&card.embedded?.anchor===anchor&&card.embedded?.entity===light);
     if(owners.length>1)throw Error('duplicate scoped device');
     [holder]=owners;el=holder?.shadowRoot?.querySelector('button.ps-device-original-detail');
     if(!holder?.isConnected||!el?.isConnected){await delay();continue;}
     if(el.getRootNode().host!==holder)throw Error('wrong live opener owner');
     el.focus();
     if(!holder.isConnected||!el.isConnected){await delay();continue;}
     if(el.getRootNode().host!==holder||holder.embedded?.entity!==light||holder.embedded?.anchor!==anchor)
       throw Error('wrong scoped device');
     if(holder.shadowRoot.activeElement!==el)throw Error('exact opener did not focus');
     break;
   }
   if(!holder?.isConnected||!el?.isConnected||el.getRootNode().host!==holder||
      holder.embedded?.entity!==light||holder.embedded?.anchor!==anchor||holder.shadowRoot.activeElement!==el)
     throw Error('live exact scoped device did not settle');
   const w=el.ownerDocument.defaultView,parent=w.parent;
   const host=panel.appOwnedEntityHost(w,actor,light);
   if(!host)throw Error('actual App host not recognized '+JSON.stringify({panel: w.frameElement?.getRootNode()?.host?.panel?.url_path,kind:w.frameElement?.getRootNode()?.host?.panel?.component_name,version:parent.document.querySelector('home-assistant')?.hass?.config?.version}));
   if(panel.appOwnedEntityHost(w,'different-fixture-actor',light)!==null)throw Error('mismatched actor accepted');
   if(panel.appOwnedEntityHost(w,actor,'light.nonexistent_fixture')!==null)throw Error('missing host entity accepted');
   const hostile={get location(){throw new DOMException('cross-origin','SecurityError')}};
   if(panel.appOwnedEntityHost({parent:hostile,top:hostile,location:w.location},actor,light)!==null)throw Error('cross-origin accepted');
   w.hostProbe='same-app-document';w.detailEvents=0;
   parent.addEventListener('hass-more-info',event=>{if(event.composedPath().includes(w.frameElement))w.detailEvents++;},true);
   return {before:parent.location.pathname+parent.location.search+parent.location.hash,path:parent.location.pathname,historyLength:parent.history.length};
 },{anchor,light,actor});
 // An actual foreign-zone member must fail the existing scoped backend
 // verification before the host ever receives an event.
 const foreign=data.native[1].light;
 // The card may legitimately be replaced between locator resolution
 // and evaluation. Resolve the live exact owner + opener atomically in
 // the frame, retry only on proven detachment; never change the request.
 await rootPanel.evaluate(async (panel,{anchor,foreign,light})=>{
   const deadline=Date.now()+10000,delay=()=>new Promise(resolve=>setTimeout(resolve,30));
   while(Date.now()<deadline){
     const owner=[...panel.shadowRoot.querySelectorAll('ps-zone-action[data-ps-device-kind="light"]')].find(card=>card.isConnected&&card.embedded?.anchor===anchor&&card.embedded?.entity===light);
     const opener=owner?.shadowRoot?.querySelector('button.ps-device-original-detail');
     if(!opener?.isConnected){await delay();continue;}
     let attempted=false;
     panel.openAppEntityDetails({anchor,entity:foreign,origin:opener,owner,
       current:()=>owner.isConnected&&owner.embedded.anchor===anchor&&owner.embedded.entity===light,
       verify:async req=>{attempted=true;return panel.ha.verifyZoneDetails(req);}});
     while(owner.isConnected&&opener.isConnected&&Date.now()<deadline){
       if(attempted&&owner.psLocalDetailStatus?.textContent==='Diese Entität ist in der aktuellen Zone nicht bestätigt.')return;
       if(panel.ownerDocument.defaultView.detailEvents!==0)throw Error('foreign scope emitted original event');
       await delay();
     }
     // Only observed detachment affords another read-only attempt.
     if(owner.isConnected&&opener.isConnected)throw Error('live exact owner never received foreign denial');
   }
   throw Error('exact foreign scope fixture did not settle');
 },{anchor,foreign,light});
 await rootPanel.getByText('Diese Entität ist in der aktuellen Zone nicht bestätigt.',{exact:true}).waitFor();
 assert.equal(await rootPanel.evaluate(el=>el.ownerDocument.defaultView.detailEvents),0);
 await exact.click();
 const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
 await dialog.waitFor({state:'attached'});const nativeClose=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true}).first();await nativeClose.waitFor({state:'visible'});
 assert.equal(await modal.evaluate(node=>node._entityId??node.entityId),light);
 assert.equal(await p.evaluate(()=>document.querySelector('home-assistant').hass.user.id),actor);
 assert.equal(new URL(p.url()).pathname,prior.path);assert.equal(c.pages().length,1);assert.deepEqual(writes,[]);
 assert.equal(await rootPanel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true}).count(),0);
 const during=await rootPanel.evaluate(el=>({sameDocument:el.ownerDocument.defaultView.hostProbe==='same-app-document',connected:el.ha.connection.connected===true,events:el.ownerDocument.defaultView.detailEvents}));
 assert.deepEqual(during,{sameDocument:true,connected:true,events:1});
 await nativeClose.click();await dialog.waitFor({state:'detached'});
 await p.waitForURL(origin+prior.before,{timeout:5000});
 await exact.evaluate(el=>new Promise((resolve,reject)=>{const end=Date.now()+1500;const poll=()=>el.getRootNode().activeElement===el?resolve():Date.now()>end?reject(Error('focus not restored')):setTimeout(poll,20);poll();}));
 const after=await rootPanel.evaluate(el=>({sameDocument:el.ownerDocument.defaultView.hostProbe==='same-app-document',connected:el.ha.connection.connected===true,events:el.ownerDocument.defaultView.detailEvents}));
 assert.deepEqual(after,during);assert.equal(c.pages().length,1);assert.deepEqual(writes,[]);
 // Reopen/close exactly once more: no leaked callback or second modal.
 await exact.click();await dialog.waitFor({state:'attached'});await nativeClose.waitFor({state:'visible'});
 assert.equal(await modal.evaluate(node=>node._entityId??node.entityId),light);
 await nativeClose.click();await dialog.waitFor({state:'detached'});await p.waitForURL(origin+prior.before);
 await exact.evaluate(el=>new Promise((resolve,reject)=>{const end=Date.now()+1500;const poll=()=>el.getRootNode().activeElement===el?resolve():Date.now()>end?reject(Error('second focus not restored')):setTimeout(poll,20);poll();}));
 assert.equal(await rootPanel.evaluate(el=>el.ownerDocument.defaultView.detailEvents),2);
 assert.equal(await rootPanel.evaluate(el=>el.appEntityDialog===null),true);
 assert.equal(c.pages().length,1);assert.deepEqual(writes,[]);
 console.log(width+': genuine HA app host original entity modal exact ID, same actor/iframe/session, repeat native close returned URL/focus; foreign/cross-origin/mismatch/missing denied, no second page or service');
 await c.close();}
}finally{await b?.close();for(const f of [core,app]){f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}fs.rmSync(tmp,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
