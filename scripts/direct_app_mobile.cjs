'use strict';
// Reproduce the stock App panel's load boundary (HA frontend 20261125.7,
// src/panels/app/ha-panel-app.ts). The enclosing page is synthetic.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const web=path.resolve(__dirname,'../pilotsuite/pilotsuite/web');
const host='https://pilotsuite.invalid/app/lab';
const base='https://pilotsuite.invalid/api/hassio_ingress/fictitious/';
const panel=`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" href="data:,">
  <style>body{margin:0;background:#111}iframe{display:block;width:100%;height:100vh;border:0;opacity:0}
  iframe.loaded{opacity:1}</style>
  <iframe src="${base}" onload="if(this.contentDocument.URL===this.src)this.classList.add('loaded')"></iframe>`;

module.exports=async function mobileEntry(browser,samples=require('./direct_app_journey.cjs').fixture()){
  for(const width of [320,393])for(const mode of ['held','missing','app_access']){
    const page=await browser.newPage({viewport:{width,height:800},colorScheme:'dark',serviceWorkers:'block'});
    const trips=[],faults=[];
    let release;
    const pending=new Promise(resolve=>{release=resolve;});
    page.setDefaultTimeout(11000);
    page.on('pageerror',e=>faults.push(e.message));
    try{
      await page.route('**/*',async route=>{
        const req=route.request(),url=req.url();
        if(url===host&&req.method()==='GET')return route.fulfill({contentType:'text/html',body:panel});
        const name=url.startsWith(base)?url.slice(base.length):null;
        if(req.method()==='POST'&&name==='snapshot'){
          trips.push(name);
          return mode==='app_access'?route.fulfill({status:409,json:{status:'app_access'}}):
            route.fulfill({json:samples.snapshot});
        }
        const file=name===''?'index.html':name;
        if(req.method()!=='GET'||!samples.assets.includes(file)){
          faults.push('unexpected request');return route.abort();
        }
        if(file==='bootstrap.mjs'){
          if(mode==='held')await pending;
          if(mode==='missing')return route.fulfill({status:404,body:''});
        }
        const source=file==='index.html'?'ha-index.html':
          samples.anatomy.includes(file)?path.join('app-panel',file):file;
        const body=await fs.readFile(path.join(web,source));
        const contentType=samples.contentTypes[path.extname(file)];
        return route.fulfill({contentType,body});
      });
      const requested=page.waitForRequest(base+'bootstrap.mjs');
      await Promise.all([page.goto(host,{waitUntil:'domcontentloaded'}),requested]);
      const frame=page.frameLocator('iframe'),status=frame.locator('#pilotsuite-start-status');
      const picker=frame.locator('#picker');
      // Keep the module blocked until the parent has revealed the App.
      await page.locator('iframe.loaded').waitFor();
      assert.equal(await page.locator('iframe').evaluate(f=>getComputedStyle(f).opacity),'1');
      const readable=async()=>{
        await status.waitFor();
        assert.ok(await status.evaluate(p=>{
          const rect=p.getBoundingClientRect(),header=getComputedStyle(p.closest('header'));
          return matchMedia('(prefers-color-scheme: dark)').matches&&
            getComputedStyle(p).color!==header.backgroundColor&&p.textContent.trim().length>0&&
            rect.top>=0&&rect.bottom<=innerHeight&&document.documentElement.scrollWidth<=innerWidth+1;
        }),'readable mobile status at '+width);
      };
      if(mode==='held'){
        await readable();
        assert.deepEqual(trips,[]);
        assert.equal(await picker.isVisible(),false);
        release();
        await frame.locator('#picker:enabled').waitFor();
        assert.match(await status.textContent(),/Alle Zonen/);
      }else{
        const reason=mode==='missing'?/Oberfläche nicht vollständig laden/:/HA-App-Verbindung/;
        await status.filter({hasText:reason}).waitFor();
        if(mode==='missing')await frame.locator('#refresh').filter({hasText:'Erneut laden'}).waitFor();
        assert.equal(await picker.isVisible(),false);
      }
      await readable();
      assert.deepEqual(trips,mode==='missing'?[]:['snapshot']);
      assert.deepEqual(faults,[]);
      console.log('PilotSuite mobile dark iframe',width,mode,'visible, no action');
    }finally{release();await page.close();}
  }
};
