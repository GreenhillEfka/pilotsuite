const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const files={'/zone.js':'zone.js','/brain-v7.js':'native_brain.js','/brain-scene-v5.js':'shared_brain_scene.js','/zone-activity-v2.js':'zone_activity_panel.js'};
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.route('http://mini-fixture.test/**',route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/fixture')return route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset=utf-8><script src="/zone.js"></script>'});
    const file=files[url.pathname];
    return file?route.fulfill({contentType:'application/javascript',path:path.join(__dirname,'../custom_components/pilotsuite_single_action',file)}):route.abort();
   });
   await page.goto('http://mini-fixture.test/fixture');
   await page.evaluate(()=>{
    const panel=document.createElement('ps-zone-action');
    panel.start=()=>{};
    window.panel=panel;
    panel.ha={user:{id:'fixture',is_admin:true},connection:{connected:true},states:{}};
    panel.anchor='binary_sensor.test_zone';panel.workspace=true;panel.offline=false;
    window.work=[];window.commands=[];
    panel.call=(op,args)=>{
     commands.push([op,args]);
     if(op==='workspace'&&args?.include_device_scope)return new Promise(resolve=>work.push(resolve));
     if(op==='workspace')return Promise.resolve({zone:'Testzone',presence:'unknown',sensors:{items:[]},members:[]});
     if(op==='brain_topology')return Promise.resolve({rules:[]});
     if(op==='brain_runs')return Promise.resolve({runs:[],active_paths:[]});
     if(op==='zone_activity')return Promise.resolve({zone:args.anchor,timeline:[],actions:[]});
     throw Error('unexpected command');
    };
    document.body.append(panel);
    return panel.showWorkspace();
   });
   const summary=page.getByText('Mini-Brain für diese Zone',{exact:true});
   const open=()=>summary.click();
   const setWorkspace=i=>page.evaluate(index=>work[index]({zone:'Testzone',sensors:{items:[]},members:[]}),i);
   await page.waitForFunction(()=>work.length===1);
   assert(await summary.evaluate(el=>{
    const mini=el.parentElement,root=mini.getRootNode(),presence=root.querySelector('.ps-zone-presence-first'),nav=root.querySelector('nav.ps-location-nav'),overview=root.querySelector('.ps-zone-summary');
    if(!mini.matches('[data-ps-mini-brain]')||root.querySelectorAll('[data-ps-mini-brain]').length!==1||!presence||!nav||!overview||
       nav.nextElementSibling!==presence||presence.nextElementSibling!==overview||!(overview.compareDocumentPosition(mini)&Node.DOCUMENT_POSITION_FOLLOWING))return false;
    const b=mini.getBoundingClientRect(),p=presence.getBoundingClientRect(),n=nav.getBoundingClientRect(),o=overview.getBoundingClientRect();
    const primary=[...root.querySelectorAll('[data-ps-section]')].filter(n=>['quick','light','media','media-devices','climate','switch','fan'].includes(n.dataset.psSection)&&!n.hidden&&n.getClientRects().length);
    return n.bottom<=p.top+.5&&p.bottom<=o.top+.5&&o.bottom<=b.top+.5&&primary.every(n=>n.getBoundingClientRect().top>=o.bottom-.5&&n.getBoundingClientRect().bottom<=b.top+.5)&&b.width>0&&b.left>=0&&b.right<=innerWidth+.5;
   }),'one Mini-Brain follows real zone presence and the summary after location navigation, without overlap');
   assert.equal(await page.evaluate(()=>commands.filter(row=>row[0]==='brain_runs').length),1);
   await open();await page.waitForFunction(()=>!panel.shadowRoot.querySelector('[data-ps-mini-brain]').open);
   await setWorkspace(0);
   await open();await page.waitForFunction(()=>work.length===2);
   await setWorkspace(1);
   await page.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();
   assert.equal(await page.locator('ps-zone-action .brain-panel').count(),1);
   assert.equal(await page.getByRole('button',{name:'Zur Zonensteuerung',exact:true}).isVisible(),false,'unknown presence has no valid zone-control jump');
   const miniSize=await page.locator('ps-zone-action .brain-figure').evaluate(el=>({h:el.getBoundingClientRect().height,min:parseFloat(getComputedStyle(el).minHeight),w:el.getBoundingClientRect().width,layout:el.closest('.brain-panel').dataset.brainLayout,host:el.getRootNode().host.hasAttribute('data-ps-brain-workspace')}));
   assert.equal(miniSize.layout,'mini');assert.equal(miniSize.host,false);
   assert(miniSize.min>=(width===320?480:550)&&Math.abs(miniSize.h-miniSize.min)<=2&&miniSize.w>0&&miniSize.w<=width,
     'ordinary zone Mini now uses its responsive selected-zone viewport, without becoming Full Brain '+JSON.stringify(miniSize));
   await open();await page.waitForFunction(()=>!panel.shadowRoot.querySelector('.brain-panel'));
   await open();await page.waitForFunction(()=>work.length===3);
   await page.evaluate(()=>{
    panel.ha={...panel.ha,connection:{connected:true},user:{id:'other',is_admin:true}};
   });
   await setWorkspace(2);
   await page.waitForFunction(()=>!panel.shadowRoot.querySelector('.brain-panel'));
   assert.equal(await page.locator('ps-zone-action .brain-panel').count(),0);
   assert.ok(await page.evaluate(()=>commands.every(([op,args])=>['workspace','brain_topology','zone_activity','brain_runs'].includes(op)&&args.anchor===panel.anchor)));
   await page.close();
  }
  for(const app of [false,true])for(const width of [320,1280]){
   const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
   const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
   const origin='http://mini-control.fixture';
   await page.route(origin+'/**',route=>{
    const name=new URL(route.request().url()).pathname.split('/').pop();
    const file=app?name:({'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js','zone-activity-v2.js':'zone_activity_panel.js'})[name];
    return name==='fixture'?route.fulfill({contentType:'text/html',body:'<meta charset=utf-8>'}):
      file?route.fulfill({contentType:'text/javascript',path:path.join(root,file)}).catch(()=>route.abort()):route.abort();
   });
   await page.route(url=>url.origin!==origin,route=>route.abort());
   await page.goto(origin+'/fixture');await page.addScriptTag({path:path.join(root,app?'zone-v27.js':'zone.js')});
   await page.evaluate(app=>{
    const panel=document.createElement('ps-zone-action'),anchor='binary_sensor.fixture_zone';
    panel.start=()=>{};if(app)panel.dataset.pilotAppShell='true';
    const connection=Object.assign(new EventTarget(),{connected:true});
    panel.ha={user:{id:'fixture',is_admin:false},connection,states:{[anchor]:{entity_id:anchor,state:'on',attributes:{}}},panelContract:{legacy:false}};
    panel.anchor=anchor;panel.workspace=true;panel.offline=false;
    window.panel=panel;window.commands=[];window.pendingButtons=[];
    window.scope={zone:'Testzone',presence:'on',members:[],sensors:{items:[]}};
    panel.call=(op,args)=>{commands.push([op,args]);if(args.anchor!==anchor)throw Error('wrong anchor');
      if(op==='workspace')return Promise.resolve(scope);if(op==='zone_buttons')return new Promise(resolve=>pendingButtons.push(resolve));
      if(op==='end_status')return Promise.resolve({available:false});if(op==='brain_topology')return Promise.resolve({rules:[]});
      if(op==='brain_runs')return Promise.resolve({runs:[],active_paths:[]});if(op==='zone_activity')return Promise.resolve({timeline:[],actions:[]});
      throw Error('unexpected command '+op);};
    document.body.append(panel);return panel.showWorkspace();
   },app);
   const mini=page.locator('[data-ps-mini-brain]'),jump=mini.getByRole('button',{name:'Zur Zonensteuerung',exact:true});
   await mini.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();
   assert.equal(await mini.getByRole('button',{name:'Zone bedienen',exact:true}).count(),0,'no inert Full Brain action in Mini');
   assert.equal(await jump.isVisible(),false,'unavailable until actual controls mount');
   await page.waitForFunction(()=>pendingButtons.length===1);
   await page.evaluate(()=>pendingButtons.shift()({actions:['start']}));
   await jump.waitFor();
   const before=await page.evaluate(()=>({calls:commands.slice(),seq:panel.seq,anchor:panel.anchor,url:location.href}));
   await jump.press('Enter');
   const heading=page.getByRole('heading',{name:'Schnellaktionen',exact:true});
   assert(await heading.evaluate(el=>el.getRootNode().activeElement===el&&el.getBoundingClientRect().top>=0&&el.getBoundingClientRect().top<innerHeight),'same section heading receives real focus and scroll');
   assert.deepEqual(await page.evaluate(()=>({calls:commands.slice(),seq:panel.seq,anchor:panel.anchor,url:location.href})),before);
   assert.equal(page.context().pages().length,1);
   await page.evaluate(()=>{window.oldJump=panel.shadowRoot.querySelector('[data-ps-embedded-zone-control]');panel.ha={...panel.ha,user:{id:'other',is_admin:false}};panel.syncMiniOriginalScope();});
   await jump.waitFor({state:'hidden'});
   await page.evaluate(()=>{oldJump.click();});
   assert.deepEqual(await page.evaluate(()=>commands),before.calls,'detached action makes no request');
   assert.equal(await page.evaluate(()=>panel.shadowRoot.activeElement?.textContent==='Schnellaktionen'),true,'detached shortcut cannot move focus');
   // The separate Full Brain callback still names and selects the exact zone.
   await page.evaluate(async()=>{
    const ui=await import('./brain-v7.js');const host=document.createElement('div');document.body.append(host);
    window.fullHost=host;window.fullSelected=[];
    const anchor=panel.anchor,actor=panel.ha.user.id,role=panel.ha.user.is_admin,connection=panel.ha.connection;
    const selectionScopeCurrent=id=>host.isConnected&&id===anchor&&panel.anchor===anchor&&panel.ha.user.id===actor&&panel.ha.user.is_admin===role&&panel.ha.connection===connection&&connection.connected===true;
    const brain=ui.mountNativeBrain(host,[{anchor,name:'Testzone'}],{onSelect:id=>fullSelected.push(id),onDrill:()=>{},selectionScopeCurrent});
    brain.showZone(anchor,[],[],false,false,[],{});
   });
   const full=page.getByRole('button',{name:'Zone bedienen',exact:true});await full.press('Enter');
   assert.deepEqual(await page.evaluate(()=>fullSelected),[before.anchor]);
   await page.evaluate(()=>{panel.ha={...panel.ha,user:{...panel.ha.user,id:'stale-full'}};});
   await full.press('Enter');
   assert.deepEqual(await page.evaluate(()=>fullSelected),[before.anchor],'retired Full selection cannot invoke the old zone callback');
   assert.deepEqual(await page.evaluate(()=>commands),before.calls);
   console.log((app?'App':'Native')+' '+width+': Mini focuses actual delayed zone controls, no new WS/navigation/command; stale inert and Full unchanged');
   await page.close();
  }
  console.log('WebKit: selected-zone automatic Mini-Brain, close before reply, one map, disposal and session guard');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
