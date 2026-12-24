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
    const mini=el.parentElement,root=mini.getRootNode(),presence=mini.previousElementSibling,nav=mini.nextElementSibling;
    if(!mini.matches('[data-ps-mini-brain]')||root.querySelectorAll('[data-ps-mini-brain]').length!==1||!presence?.matches('.ps-zone-presence-first')||!nav?.matches('nav.ps-location-nav'))return false;
    const b=mini.getBoundingClientRect(),p=presence.getBoundingClientRect(),n=nav.getBoundingClientRect();
    return p.bottom<=b.top+.5&&b.bottom<=n.top+.5&&b.width>0&&b.left>=0&&b.right<=innerWidth+.5;
   }),'one Mini-Brain sits immediately after real zone presence and before location navigation, without overlap');
   assert.equal(await page.evaluate(()=>commands.filter(row=>row[0]==='brain_runs').length),1);
   await open();await page.waitForFunction(()=>!panel.shadowRoot.querySelector('[data-ps-mini-brain]').open);
   await setWorkspace(0);
   await open();await page.waitForFunction(()=>work.length===2);
   await setWorkspace(1);
   await page.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();
   assert.equal(await page.locator('ps-zone-action .brain-panel').count(),1);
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
  console.log('WebKit: selected-zone automatic Mini-Brain, close before reply, one map, disposal and session guard');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
