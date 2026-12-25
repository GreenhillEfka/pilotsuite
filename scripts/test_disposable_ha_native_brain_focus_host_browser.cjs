'use strict';
// Actual isolated Home Assistant native host and real pointer activation.
// No App, mocked modal, hand-created HA state or service command.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),path=require('node:path');
const root=path.resolve(__dirname,'..');
function start(exe,script,args,prefix){const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});return{child,ready:new Promise((ok,fail)=>{const timeout=setTimeout(()=>fail(Error('fixture startup timeout')),150000);child.once('exit',()=>{clearTimeout(timeout);fail(Error('fixture exited'));});readline.createInterface({input:child.stdout}).on('line',l=>{if(l.startsWith(prefix)){clearTimeout(timeout);ok(JSON.parse(l.slice(prefix.length)));}});})};}
(async()=>{let b;const core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/disposable_ha_fixture.py',['--native-browser','--native-sidebar'],'PILOTSUITE_PROTOCOL:');try{
 const data=await core.ready,origin='http://127.0.0.1:'+data.port;assert(['2026.12.2','2026.12.3'].includes(data.version));
 b=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 for(const width of [Number(process.env.PROBE_WIDTH||1280)]){const c=await b.newContext({viewport:{width:1280,height:900},locale:'en-US'}),p=await c.newPage();p.setDefaultTimeout(25000);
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
 await brain.getByRole('button',{name:'In native presence 0 zoomen',exact:true}).click();
 await brain.getByRole('heading',{name:'Zonenkarte: native presence 0'}).waitFor();
 const {anchor,light}=data.native[0];
 const stage=rootPanel.locator('.brain-figure');
 await stage.waitFor();if(width!==1280){await p.setViewportSize({width,height:900});await p.waitForTimeout(300);}
 const marker=stage.locator('button[data-brain-key="'+light+'"]');
 await marker.waitFor({state:'attached'});
 const priorHost=await rootPanel.evaluate((panel,{actor,light})=>{
   const w=panel.ownerDocument.defaultView,root=w.document.querySelector('home-assistant');
   if(!root?.hass?.connection?.connected||root.hass.user.id!==actor||root.hass.connection!==panel.ha.connection||root.hass.states[light]?.entity_id!==light)throw Error('genuine stock root/state/actor/socket unavailable');
   w.probe={panel,doc:panel.ownerDocument,conn:panel.ha.connection,hostRoot:root,hostConn:root.hass.connection,events:[],actor,url:w.location.href,close:[]};
   w.addEventListener('hass-more-info',e=>{if(e.composedPath().some(node=>node===panel))w.probe.events.push(e.detail.entityId);},true);
   w.addEventListener('dialog-closed',e=>{const modal=root.shadowRoot.querySelector('ha-more-info-dialog');if(e.detail?.dialog==='ha-more-info-dialog'&&e.composedPath().includes(modal))w.probe.close.push({cleared:(modal._entityId??modal.entityId)==null,url:w.location.href});},true);

   // Test-only transparent wrapper preserves all existing return values and
   // call count; records actual product presentation branch choices.
   w.probe.presentation=[];
   const original=panel.observeNativeOriginalPresentation;
   panel.observeNativeOriginalPresentation=function(entity,origin,event,presentation,scopeCurrent){
    const snap=name=>{const modal=root.shadowRoot.querySelector('ha-more-info-dialog');w.probe.presentation.push({name,at:Math.round(performance.now()),url:w.location.pathname+w.location.search,historyDialog:!!w.history.state?.dialog,open:!!modal?.shadowRoot?.querySelector('ha-adaptive-dialog[open]'),id:modal?._entityId??modal?.entityId??null,root:w.document.querySelector('home-assistant')===root,socket:root.hass.connection===w.probe.hostConn,actor:root.hass.user.id===actor,origin:origin.isConnected,op:!!panel.nativeOriginalPresentation});};
    const wrapped={current(){const result=presentation.current();if(!result)snap('presentation.current=false');return result;},opened(proof){snap('opened');return presentation.opened(proof);},closed(){snap('closed');return presentation.closed();},cancel(){snap('cancel');return presentation.cancel();}};
    return original.call(this,entity,origin,event,wrapped,()=>{const result=scopeCurrent();if(!result)snap('scopeCurrent=false');return result;});
   };
   return {url:w.probe.url};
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
 await marker.focus();
 // Actual pointer activation of the visible stock Native marker.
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
 const identity=()=>rootPanel.evaluate(panel=>{const w=panel.ownerDocument.defaultView,q=w.probe;return {panel:q.panel===panel,doc:q.doc===panel.ownerDocument,appConn:q.conn===panel.ha.connection,host:q.hostRoot===w.document.querySelector('home-assistant'),hostConn:q.hostConn===q.hostRoot.hass.connection,actor:q.actor===q.hostRoot.hass.user.id&&q.actor===panel.ha.user.id,connected:panel.ha.connection.connected===true,events:q.events};});
 const expected={panel:true,doc:true,appConn:true,host:true,hostConn:true,actor:true,connected:true,events:[light]};
 assert.deepEqual(await identity(),expected);
 assert.equal(await rootPanel.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true}).count(),0);
 assert.equal(c.pages().length,1);assert.equal(popups,0);assert.deepEqual(writes,[]);
 console.log('verified exact stock modal opened and focus center',target,'delta reads',JSON.stringify(scoped.slice(n)));
 // Read-only diagnostic trace (no product functions patched, no extra WS).
 await rootPanel.evaluate((panel,light)=>{
   const w=panel.ownerDocument.defaultView,q=w.probe,modal=q.hostRoot.shadowRoot.querySelector('ha-more-info-dialog');
   q.timeline=[];q.started=performance.now();q.modal=modal;
   const sample=reason=>{
    const m=q.hostRoot.shadowRoot.querySelector('ha-more-info-dialog'),stage=panel.shadowRoot.querySelector('.brain-figure'),marker=[...stage.querySelectorAll('button[data-brain-key]')].find(x=>x.dataset.brainKey===light),r=marker.getBoundingClientRect(),s=stage.getBoundingClientRect();
    const row={reason,t:Math.round(performance.now()-q.started),op:!!panel.nativeOriginalPresentation,modalSame:m===modal,open:!!m?.shadowRoot?.querySelector('ha-adaptive-dialog[open]'),id:m?._entityId??m?.entityId??null,url:w.location.pathname+w.location.search,historyDialog:!!w.history.state?.dialog,active:marker.getRootNode().activeElement===marker,flight:stage.hasAttribute('data-brain-flight'),center:[Math.round(r.left+r.width/2-s.left-s.width/2),Math.round(r.top+r.height/2-s.top-s.height/2)],connected:panel.isConnected&&marker.isConnected,sameSocket:panel.ha.connection===q.conn&&q.hostRoot.hass.connection===q.hostConn,actor:panel.ha.user.id===q.actor&&q.hostRoot.hass.user.id===q.actor};
    const prior=q.timeline.at(-1),sig=({reason,t,...rest})=>JSON.stringify(rest);
    if(reason!=='raf'||!prior||sig(prior)!==sig(row))q.timeline.push(row);
   };
   q.sample=sample;
   q.eventTrace=e=>{if(e.detail?.dialog==='ha-more-info-dialog'&&e.composedPath().includes(modal))sample('exact dialog-closed capture');};
   w.addEventListener('dialog-closed',q.eventTrace,true);
   const watcher=new MutationObserver(()=>sample('modal mutation'));watcher.observe(modal.shadowRoot,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});
   q.watch=watcher;const loop=()=>{sample('raf');if(!q.traceStop)w.requestAnimationFrame(loop);};sample('before close');w.requestAnimationFrame(loop);
 },light);

 await nativeClose.click();await dialog.waitFor({state:'detached'});
 await p.waitForURL(priorHost.url,{timeout:5000});
 await p.waitForTimeout(1200);
 const trace=await rootPanel.evaluate(panel=>{const w=panel.ownerDocument.defaultView,q=w.probe;q.traceStop=true;q.watch.disconnect();w.removeEventListener('dialog-closed',q.eventTrace,true);q.sample('final');return {timeline:q.timeline,close:q.close,presentation:q.presentation};});
 console.log('genuine stock close timeline',JSON.stringify(trace));
 console.log('genuine geometry target prior/focused/closed',JSON.stringify([prior,focused,await geometry()].map(rows=>rows.find(row=>row[0]===light))));
 assert.deepEqual(await geometry(),prior,'exact prior geometry restored after native close');
 assert.equal(await marker.evaluate(m=>m.getRootNode().activeElement===m),true,'stock close restores exact focused marker');
 assert.deepEqual(await rootPanel.evaluate(panel=>panel.ownerDocument.defaultView.probe.close),[{cleared:true,url:priorHost.url}]);
 assert.equal(await modal.evaluate(node=>(node._entityId??node.entityId)==null),true);
 assert.equal(await rootPanel.evaluate(panel=>panel.nativeOriginalPresentation),null);
 assert.deepEqual(await identity(),expected);
 assert.equal(c.pages().length,1);assert.equal(popups,0);assert.deepEqual(writes,[]);
 // Native generic direct original has no fresh read; the already admitted
 // ordinary workspace read is retained, no extra query on open/close.
 assert.ok(scoped.slice(0,n).some(r=>r.type==='pilotsuite_single_action/workspace'&&r.anchor===anchor));
 assert.deepEqual(scoped.slice(n),[]);
 console.log('PASS actual stock '+data.version+' Native '+width+' direct visible Brain marker, real exact original modal, verified center, restored prior pose/focus/URL, cleared entity ID, same actor/socket/root/document, one dispatch and zero additional queries/actions/tabs');
 await c.close();}
}finally{await b?.close();core.child.stdin.end();await new Promise(ok=>core.child.exitCode!==null?ok():core.child.once('exit',ok));}})().catch(e=>{console.error(e);process.exitCode=1;});
