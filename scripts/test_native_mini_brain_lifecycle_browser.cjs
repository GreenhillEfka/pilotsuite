const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const files={'/zone.js':'zone.js','/brain-v7.js':'native_brain.js','/brain-scene-v5.js':'shared_brain_scene.js'};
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
    panel.ha={user:{id:'fixture',is_admin:true},connection:{},states:{}};
    panel.anchor='binary_sensor.test_zone';
    window.work=[];
    panel.call=(op)=>op==='workspace'?new Promise(resolve=>work.push(resolve)):Promise.resolve({rules:[]});
    document.body.append(panel);
    panel.mountNativeMiniBrain(panel.anchor,{},panel.seq);
   });
   const summary=page.getByText('Mini-Brain für diese Zone',{exact:true});
   const open=()=>summary.click();
   const setWorkspace=i=>page.evaluate(index=>work[index]({zone:'Testzone',sensors:{items:[]},members:[]}),i);
   assert.equal(await page.evaluate(()=>work.length),0);
   await open();await page.waitForFunction(()=>work.length===1);
   await open();await page.waitForFunction(()=>!panel.shadowRoot.querySelector('details').open);
   await setWorkspace(0);
   await open();await page.waitForFunction(()=>work.length===2);
   await setWorkspace(1);
   await page.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();
   assert.equal(await page.locator('ps-zone-action .brain-panel').count(),1);
   await open();await page.waitForFunction(()=>!panel.shadowRoot.querySelector('.brain-panel'));
   await open();await page.waitForFunction(()=>work.length===3);
   await page.evaluate(()=>{
    panel.ha={...panel.ha,connection:{},user:{id:'other',is_admin:true}};
   });
   await setWorkspace(2);
   await page.waitForFunction(()=>!panel.shadowRoot.querySelector('.brain-panel'));
   assert.equal(await page.locator('ps-zone-action .brain-panel').count(),0);
   await page.close();
  }
  console.log('WebKit: lazy Mini-Brain, close before reply, one map, disposal and session guard');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
