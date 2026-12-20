/* Local UI fixture: no installation, authentication, or household connection. */
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const {once}=require('node:events');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');

(async()=>{
  const html=`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
  <main id="mount"></main><script type="module">
    import {mountNativeBrain} from '/native_brain.js';
    const anchor='binary_sensor.demo_zone';
    const sources=['Erster Sensor','Zweiter Sensor','Dritter Sensor'].map((name,i)=>({name,entity:'sensor.local_'+i,unit:'lx'}));
    window.pending=[];window.reads=[];
    const ui=mountNativeBrain(document.querySelector('#mount'),[{anchor,name:'Testzone'}],{
      onSelect:()=>{},onDrill:()=>{},
      onSensorDetail:(id,row,host)=>new Promise(resolve=>{
        window.reads.push(row.name);
        window.pending.push(()=>{
          host.textContent=row.name+' · Verlauf geladen';
          resolve();
        });
      })
    });
    ui.showZone(anchor,[],sources,false);
  </script>`;
  const files={'/native_brain.js':'native_brain.js','/brain-scene-v5.js':'shared_brain_scene.js'};
  const server=http.createServer(async(req,res)=>{
    if(req.url==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(html);return;}
    if(!Object.hasOwn(files,req.url)){res.writeHead(404).end();return;}
    try {res.writeHead(200,{'content-type':'text/javascript'}).end(await fs.readFile(path.join(source,files[req.url])));}
    catch {res.end();}
  }).listen(0,'127.0.0.1');
  let browser;
  try{
    await once(server,'listening');
    browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
    const page=await browser.newPage({viewport:{width:320,height:780},hasTouch:true});
    page.on('pageerror',err=>console.error('UI fixture:',err.message));
    await page.goto('http://127.0.0.1:'+server.address().port);
    const marker=index=>page.locator('[data-brain-key="sensor.local_'+index+'"]');
    const first=marker(0),middle=marker(1),last=marker(2);
    const tooltip=page.getByRole('tooltip');
    await first.focus();
    await page.waitForFunction(()=>window.reads?.length===1);
    await middle.focus();
    await tooltip.getByText('Zweiter Sensor',{exact:true}).waitFor();
    await tooltip.getByText('Verlauf wird geladen …',{exact:true}).waitFor();
    await last.focus();
    await tooltip.getByText('Dritter Sensor',{exact:true}).waitFor();
    await tooltip.getByText('Verlauf wird geladen …',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.reads),['Erster Sensor']);
    await page.evaluate(()=>window.pending.shift()());
    await page.waitForFunction(()=>window.reads?.length===2);
    assert.deepEqual(await page.evaluate(()=>window.reads),['Erster Sensor','Dritter Sensor']);
    assert.equal(await tooltip.getByText('Erster Sensor · Verlauf geladen',{exact:true}).count(),0);
    await page.evaluate(()=>window.pending.shift()());
    const overlay=page.locator('.brain-quick-history');
    await overlay.evaluate(el=>{
      if(el.hidden||!el.textContent.includes('Dritter Sensor · Verlauf geladen'))
        throw Error('Unexpected queued history: '+el.hidden+' '+el.textContent);
    });
    await first.focus();
    await page.waitForFunction(()=>window.reads?.length===3);
    await middle.focus();
    await tooltip.getByText('Verlauf wird geladen …',{exact:true}).waitFor();
    await middle.press('Escape');
    await tooltip.waitFor({state:'hidden'});
    await page.evaluate(()=>window.pending.shift()());
    assert.deepEqual(await page.evaluate(()=>window.reads),['Erster Sensor','Dritter Sensor','Erster Sensor']);
    console.log('PASS the quick overlay keeps only the last waiting sensor; closing it cancels that pending read');
  }finally{await browser?.close();server.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
