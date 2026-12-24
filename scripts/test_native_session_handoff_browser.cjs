'use strict';
// Actual App HTML/JS, isolated same-origin supervisor-like iframe and explicit
// mock availability receipt. The real bounded server protocol is tested separately.
const assert=require('node:assert/strict'),{webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),{once}=require('node:events'),readline=require('node:readline'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ps-native-handoff-'));
const child=spawn(process.env.PYTHON||'python',['scripts/stock_entry_browser_fixture.py',tmp,'empty'],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
(async()=>{let browser;
 try{
  const lines=readline.createInterface({input:child.stdout});
  const info=await new Promise((ok,no)=>{const t=setTimeout(()=>no(Error('App startup timeout')),15000);child.once('exit',()=>no(Error('App exited')));lines.on('line',line=>{if(line.startsWith('{"workspace"')){clearTimeout(t);ok(JSON.parse(line));}});});
  const app=new URL(info.workspace),prefix=app.pathname;browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  for(const protocol of ['http','https'])for(const width of [320,1280]){
   const context=await browser.newContext({viewport:{width,height:900}}),origin=protocol+'://handoff.fixture';let available=false,checks=0,unexpected=0;
   await context.addInitScript(()=>{window.open=()=>{window.popupAttempt=(window.popupAttempt||0)+1;return null;};});
   await context.route(origin+'/**',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/host')return route.fulfill({contentType:'text/html',body:`<main id="view"></main><script>
      window.messages=[];window.frameMounts=0;
      function render(){const view=document.querySelector('#view');view.replaceChildren();if(location.pathname==='/host'){
        const frame=document.createElement('iframe');frame.title='PilotSuite';frame.style='width:100%;height:800px';frame.src=${JSON.stringify(prefix)};view.append(frame);window.frameMounts++;
      }else if(location.pathname==='/pilotsuite-zone'){const h=document.createElement('h1');h.textContent='PilotSuite native destination (host fixture)';view.append(h);}}
      addEventListener('message',e=>{if(e.source!==document.querySelector('iframe')?.contentWindow||e.origin!==location.origin)return;window.messages.push(e.data);if(e.data.type==='home-assistant/navigate'){history.pushState(null,'',e.data.path);render();}});
      addEventListener('popstate',render);render();</script>`});
    if(url.pathname===prefix+'api/v1/native-session-handoff'){
     assert.equal(request.method(),'POST');assert.equal(request.headers()['x-pilotsuite-session-handoff'],'1');assert.equal(request.postData(),null);checks++;
     return route.fulfill({status:available?200:403,contentType:'application/json',body:JSON.stringify({status:available?'available':'unavailable',path:'https://must-not-follow.invalid/'})});
    }
    if(url.pathname.startsWith(prefix)){
     const response=await fetch(app.origin+url.pathname+url.search,{redirect:'manual'}),headers=Object.fromEntries(response.headers);delete headers['content-encoding'];delete headers['content-length'];
     return route.fulfill({status:response.status,headers,body:Buffer.from(await response.arrayBuffer())});
    }
    unexpected++;return route.abort();
   });
   const page=await context.newPage();await page.goto(origin+'/host');const frame=page.frameLocator('iframe');const close=frame.locator('#app-release-notice[open] #app-release-close');
   const button=frame.getByRole('button',{name:'Nativen Einstieg prüfen (keine Anmeldung)',exact:true});await button.waitFor();if(await close.count())await close.click();
   assert.equal(await button.evaluate(el=>el.ownerDocument.defaultView.isSecureContext),protocol==='https');
   await frame.getByText(/Die Prüfung zeigt nur, ob der native Einstieg verfügbar ist; sie meldet diese App nicht an/).waitFor();
   assert.equal(await button.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=el.ownerDocument.defaultView.innerWidth+.5&&el.scrollWidth<=el.clientWidth+2;}),true);
   assert.equal(await frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).isVisible().catch(()=>false),false);
   assert.equal(checks,0);await button.click();await frame.getByText(/Kein kompatibler nativer PilotSuite-Einstieg bestätigt/).waitFor();
   assert.equal(checks,1);assert.equal(new URL(page.url()).pathname,'/host');assert.equal(await page.evaluate(()=>messages.filter(x=>x.type==='home-assistant/navigate').length),0);
   available=true;await button.click();await frame.getByText(/Nativer PilotSuite-Einstieg bestätigt. Diese App ist dadurch nicht verbunden/).waitFor();
   assert.equal(checks,2);assert.equal(new URL(page.url()).pathname,'/host');
   assert.equal(await page.evaluate(()=>messages.filter(x=>x.type==='home-assistant/navigate').length),0);
   assert.equal(await page.locator('iframe').count(),1,'both probe outcomes preserve the actual App iframe');
   assert.equal(await page.evaluate(()=>window.frameMounts),1,'no hidden unmount/remount');
   assert.equal(await frame.getByRole('heading',{name:'Home Assistant nicht verbunden',exact:true}).isVisible(),true);
   assert.equal(await button.evaluate(el=>el.ownerDocument.defaultView.popupAttempt||0),0);
   assert.equal(context.pages().length,1);assert.equal(unexpected,0);
   // The old host navigation handler would actually unload this iframe; a
   // normal Connect check must never take that path even when available.
   await context.close();console.log(`${protocol} ${width}: native availability probe remains in the same App iframe, no popup, no host navigation, not connected`);
  }
 }finally{await browser?.close();if(child.exitCode===null){const exited=once(child,'exit');child.stdin.end();const timer=setTimeout(()=>child.kill('SIGKILL'),15000);try{await exited;}finally{clearTimeout(timer);}}fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});
