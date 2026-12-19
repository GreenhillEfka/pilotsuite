const assert=require('node:assert/strict'), {webkit}=require(process.env.PLAYWRIGHT||'playwright');
const {once}=require('node:events');
const {spawn}=require('node:child_process'), readline=require('node:readline'), fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'), python=process.env.HA_PROTOCOL_PYTHON;
function start(script,args,find){
 const child=spawn(script==='disposable_ha_fixture.py'?python:(process.env.PYTHON||'python3'),[path.join(root,'scripts',script),...args],
  {cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const ready=new Promise((ok,fail)=>{const t=setTimeout(()=>fail(Error(script+' startup timeout')),150000);child.once('exit',()=>{clearTimeout(t);fail(Error(script+' exited'));});readline.createInterface({input:child.stdout}).on('line',l=>{const data=find(l);if(data){clearTimeout(t);ok(data)}});});
 return {child,ready};
}
(async()=>{
 const fixture=start('disposable_ha_fixture.py',['--native-browser'],l=>l.startsWith('PILOTSUITE_PROTOCOL:')&&JSON.parse(l.slice('PILOTSUITE_PROTOCOL:'.length)));
 const dataStorage=fs.mkdtempSync('/tmp/ps-popup-fixture-');
 const actualApp=start('stock_entry_browser_fixture.py',[dataStorage,'empty'],l=>l.startsWith('{"workspace"')&&JSON.parse(l));
 let browser;
 try {
  const [data,app]=await Promise.all([fixture.ready,actualApp.ready]);
  const origin='http://127.0.0.1:'+data.port,appURL=new URL(app.workspace),ingress=appURL.pathname;
  browser=await webkit.launch();
  const context=await browser.newContext({hasTouch:true,viewport:{width:393,height:852}});
  await context.route(origin+'/pilot-release-test',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><title>Supervisor test frame</title><iframe title="PilotSuite" src="${ingress}" style="width:100%;height:100vh"></iframe>`}));
  await context.route(origin+ingress+'**',async route=>{
   const req=new URL(route.request().url()),res=await fetch(appURL.origin+req.pathname+req.search,{redirect:'manual'});
   const headers=Object.fromEntries(res.headers);delete headers['content-encoding'];delete headers['content-length'];
   return route.fulfill({status:res.status,headers,body:Buffer.from(await res.arrayBuffer())});
  });
  const primary=await context.newPage();await primary.goto(origin+'/pilot-release-test');
  const appFrame=primary.frameLocator('iframe[title="PilotSuite"]');
  const close=appFrame.locator('#app-release-notice[open] #app-release-close');
  await appFrame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).waitFor();
  if(await close.count())await close.click();
  const [login]=await Promise.all([primary.waitForEvent('popup'),appFrame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).click()]);
  await login.waitForURL(u=>u.pathname==='/auth/authorize');
  assert.equal(await login.evaluate(()=>self===top),true);
  assert.equal(new URL(login.url()).searchParams.get('code_challenge_method'),'S256');
  await login.locator('input[name="username"]').fill(data.browser.username);
  await login.locator('input[name="password"]').fill(data.browser.password);
  await login.locator('input[name="password"]').press('Enter');
  const zone=appFrame.getByRole('button',{name:/native presence 0/}).first();
  await zone.waitFor({timeout:20000});await zone.click();
  await appFrame.getByRole('heading',{name:/native light 0/}).waitFor();
  assert.equal(new URL(primary.url()).pathname,'/pilot-release-test');
  assert.equal(context.pages().length,1,'authorization window closes after the one-time callback');
  assert.equal(await appFrame.locator('a[href="/pilotsuite-zone"]').count(),0);
  console.log('PASS actual isolated Core + stock App inside a same-origin Supervisor-like iframe: top-level PKCE, callback closes, authorized zone inside unchanged original frame.');
 } finally {
  await browser?.close();
  await Promise.all([fixture.child,actualApp.child].map(async child=>{
   if(child.exitCode!==null||child.signalCode!==null)return;
   const exited=once(child,'exit');child.stdin.end();
   const kill=setTimeout(()=>child.kill('SIGKILL'),15000);
   try{await exited;}finally{clearTimeout(kill);}
  }));
  fs.rmSync(dataStorage,{recursive:true,force:true});
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
