const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const {once}=require('node:events');
const {webkit,chromium}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const useChromium=process.env.PILOTSUITE_BROWSER_ENGINE==='chromium';
const source=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');

(async()=>{
  const keys=['binary_sensor.room_a','binary_sensor.room_b'];
  const hostFixture=`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
    <main id="mount"></main><script type="module">
    import {mountNativeBrain} from '/native_brain.js';
    const zones=${JSON.stringify(keys)}.map((anchor,i)=>({anchor,name:'Testzone '+(i+1)}));
    const inactive=(n)=>({entity:'automation.r'+n,name:'Regel '+n,sources:[],targets:[],steps:[]});
    const denseTargets=Array.from({length:11},(_,i)=>'light.output_'+i).concat('timer.after_hours');
    const active={entity:'automation.after_hours',name:'Nachlaufregel',sources:[],targets:denseTargets,
      timer_targets:['timer.after_hours'],steps:Array.from({length:10},(_,i)=>({path:'action/'+i,targets:i===9?denseTargets:[]}))};
    const second={entity:'automation.second_timer',name:'Zweite Regel',sources:[],targets:['timer.second'],
      timer_targets:['timer.second'],steps:[{path:'action/0',targets:['timer.second']}]};
    const inventories=[[0,1,2,3].map(inactive).concat(active,second),[]];
    let brain;
    brain=mountNativeBrain(document.querySelector('#mount'),zones,{
      onSelect:()=>{},onSensorDetail:()=>{},memberName:id=>id==='timer.after_hours'?'Nachlaufzeit':id,
      onDrill:anchor=>brain.showZone(anchor,inventories[zones.findIndex(row=>row.anchor===anchor)])
    });
    const timers={};
    window.testTimer=(state,attributes={},name='after_hours')=>{
      timers['timer.'+name]={state,attributes};brain.updateSensors({...timers});
    };
    </script>`;
  const files={'/native_brain.js':'native_brain.js','/brain-scene-v5.js':'shared_brain_scene.js'};
  const server=http.createServer(async(req,res)=>{
    if(req.url==='/'){res.writeHead(200,{'content-type':'text/html'}).end(hostFixture);return;}
    if(!Object.hasOwn(files,req.url)){res.writeHead(404).end();return;}
    try {res.writeHead(200,{'content-type':'text/javascript'}).end(await fs.readFile(path.join(source,files[req.url])));}
    catch {res.end();}
  }).listen(0,'127.0.0.1');
  let browser;
  try{
    await once(server,'listening');browser=useChromium?await chromium.launch({executablePath:process.env.PILOTSUITE_CHROMIUM_PATH}):await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
    const page=await browser.newPage({viewport:{width:393,height:852},hasTouch:true});
    const runtimeErrors=[];page.on('pageerror',error=>runtimeErrors.push(error.message));
    await page.goto('http://127.0.0.1:'+server.address().port);
    await page.locator('.native-brain-markers button').first().click();
    const panel=page.locator('.brain-panel'), region=page.getByRole('region',{name:'Aktive Timer dieser Zone'});
    const later=page.getByRole('button',{name:'Weitere Automationen',exact:true});
    await later.waitFor();await later.focus();
    await page.evaluate(()=>window.testTimer('paused'));
    assert.equal(await region.count(),0);
    await page.evaluate(()=>window.testTimer('active',{assumed_state:true}));
    assert.equal(await region.count(),0);
    await page.evaluate(()=>window.testTimer('active'));
    await region.waitFor();
    assert.equal(await later.evaluate(el=>document.activeElement===el),true);
    assert.equal(await page.locator('[data-brain-key="automation.after_hours"]').count(),0);
    const firstJump=region.getByRole('button',{name:'Zu Nachlaufregel · Nachlaufzeit'});
    const nextJump=region.getByRole('button',{name:'Zu Zweite Regel · timer.second'});
    const feedback=panel.locator('.brain-timer-feedback');
    await page.evaluate(()=>window.testTimer('active',{},'second'));
    await firstJump.focus();
    await page.evaluate(()=>window.testTimer('idle'));
    assert.equal(await nextJump.evaluate(el=>document.activeElement===el),true);
    assert.equal(await feedback.textContent(),'Nachlaufzeit · Nachlauf nicht mehr aktiv.');
    await page.evaluate(()=>window.testTimer('unknown',{},'second'));
    assert.equal(await panel.locator('.brain-index summary').evaluate(el=>document.activeElement===el),true);
    assert.equal(await feedback.textContent(),'timer.second · Aktiver Nachlauf nicht mehr bestätigt.');
    await page.evaluate(()=>window.testTimer('active'));
    await firstJump.focus();
    assert.equal(await feedback.textContent(),'');
    await later.focus();
    await page.evaluate(()=>window.testTimer('idle'));
    assert.equal(await later.evaluate(el=>document.activeElement===el),true);
    assert.equal(await feedback.textContent(),'');
    await page.evaluate(()=>window.testTimer('active'));
    await firstJump.click();
    assert.equal(await panel.getAttribute('data-brain-level'),'rule');
    await page.getByText('Regelschritte 9–10 von 10').waitFor();
    const density=panel.locator('.brain-density-note');
    assert.match(await density.textContent(),/Ausschnitt.*Ziele: 4/);
    await density.waitFor({state:'visible'});
    assert.equal(await panel.locator('[data-node-type="output"]').count(),8);
    assert.equal(await panel.locator('[data-brain-key="timer.after_hours"]').count(),1,
      'a timer is not displaced by the first eight configured light targets');
    await page.locator('path.brain-timer-active').first().waitFor({state:'visible'});
    await page.evaluate(()=>window.testTimer('idle'));
    await page.locator('path.brain-timer-active').first().waitFor({state:'detached'});
    await region.waitFor({state:'hidden'});
    await page.evaluate(()=>window.testTimer('active'));
    await region.waitFor();
    await page.getByRole('button',{name:'Gesamtübersicht',exact:true}).click();
    await page.locator('.native-brain-markers button').nth(1).click();
    assert.equal(await panel.getAttribute('data-brain-level'),'zone');
    assert.equal(await region.count(),0,'active state does not borrow a timer from a different zone');
    await density.waitFor({state:'hidden'});
    assert.deepEqual(runtimeErrors,[]);
    console.log('PASS '+(useChromium?'Chromium':'WebKit')+': active timer across rule pages, correct action branch, focus recovery on targeted expiry, idle removes the edge, another zone has no borrowed timer.');
  }finally{await browser?.close();server.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
