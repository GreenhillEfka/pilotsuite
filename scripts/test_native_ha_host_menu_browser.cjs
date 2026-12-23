/* Real isolated Core frontend with native username/password. No credential injection. */
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');

(async()=>{
  const sidebarMode=true;
  const child=spawn(process.env.HA_PROTOCOL_PYTHON,
    [path.join(__dirname,'disposable_ha_fixture.py'),'--native-browser',...(sidebarMode?['--native-sidebar']:[])],
    {stdio:['pipe','pipe','inherit']});
  let browser;
  try{
    const line=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Disposable Core startup timeout')),150000);
      child.once('exit',()=>{clearTimeout(timer);reject(Error('Disposable Core exited'));});
      readline.createInterface({input:child.stdout}).on('line',line=>{
        if(line.startsWith('PILOTSUITE_PROTOCOL:')){clearTimeout(timer);resolve(line);}
      });
    });
    const data=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));
    assert(data.version.startsWith('2026.12.'));
    browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
    const page=await browser.newPage({hasTouch:true,viewport:{width:1250,height:844},locale:'en-US'});
    page.setDefaultTimeout(20000);
    const origin='http://127.0.0.1:'+data.port;
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin ? route.continue():route.abort());
    await page.goto(origin+'/profile/general');
    await page.locator('input[name="username"]').fill(data.browser.username);
    await page.locator('input[name="password"]').fill(data.browser.password);
    const submitted=page.waitForResponse(response=>
      response.request().method()==='POST'&&/^\/auth\/login_flow\/[A-Za-z0-9]+$/.test(new URL(response.url()).pathname));
    const submit=page.getByRole('button',{name:/^(log in|sign in)$/i});
    await submit.click();
    const result=await submitted;
    assert.equal(result.status(),200,'fixture login flow accepts the explicit submit');
    const login=await result.json();
    assert.equal(login.type,'create_entry',`fixture credentials complete login; outcome: ${login.type} / ${login.errors?.base??login.reason??''}`);
    const secondLogins=[];
    page.on('request',request=>{
      const url=new URL(request.url());
      if(url.pathname==='/auth/authorize'||url.pathname.startsWith('/auth/login_flow'))
        secondLogins.push(url.pathname);
    });
    const entry=page.locator('ha-sidebar a[href="/pilotsuite-zone"]');
    try {
      await page.waitForFunction(() => {
        const hass = document.querySelector('home-assistant')?.hass;
        return hass?.connection?.connected === true && hass?.user?.is_admin === true;
      }, null, {timeout:60000});
      if(sidebarMode){
        await entry.waitFor();
        assert.equal(await entry.count(),1);
        assert.equal(await page.evaluate(()=>document.querySelector('home-assistant')?.hass?.panels?.['pilotsuite-zone']?.title),'PilotSuite');
        assert.equal(await page.evaluate(()=>document.querySelector('home-assistant')?.hass?.panels?.['pilotsuite-zone']?.require_admin),true);
        const descriptor=await page.evaluate(async()=>{const panels=await document.querySelector('home-assistant').hass.callWS({type:'get_panels'});
          const panel=panels['pilotsuite-zone'],c=panel.config._panel_custom;return {route:panel.url_path,component:panel.component_name,protocol:panel.config.pilotsuite_control_protocol,name:c.name,module:c.module_url,iframe:c.embed_iframe,external:c.trust_external};});
        assert.deepEqual(descriptor,{route:'pilotsuite-zone',component:'custom',protocol:3,name:'ps-zone-action',module:'/pilotsuite-single-action/zone-v27.js',iframe:false,external:false});
        await entry.click();
      }else await page.goto(origin+'/pilotsuite-zone');
      await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
    } catch (error) {
      console.error('Native fixture startup:', await page.evaluate(() => ({
        route:location.pathname,hasLogin:!!document.querySelector('ha-authorize'),
        hasShell:!!document.querySelector('home-assistant'),
        connected:document.querySelector('home-assistant')?.hass?.connection?.connected===true
      })));
      throw error;
    }
    assert.equal(await entry.count(),sidebarMode?1:0,'only opt-in mode shows the native sidebar entry');
    if(sidebarMode)assert.deepEqual(secondLogins,[],'clicking PilotSuite does not ask for a second sign-in');
    const panel=page.locator('ps-zone-action').first();
    const hostMenu=panel.getByRole('button',{name:'Home Assistant-Menü öffnen',exact:true});
    const sidebar=page.locator('ha-sidebar').first();
    const actor=await page.evaluate(()=>{const ha=document.querySelector('home-assistant');window.originalConnection=ha.hass.connection;return ha.hass.user.id;});
    // The pinned HA frontend layout settles asynchronously on resize.
    await page.setViewportSize({width:1280,height:900});
    await page.waitForFunction(()=>document.querySelector('home-assistant')?.shadowRoot?.querySelector('home-assistant-main')?._sidebarNarrow===false);
    assert.equal(await hostMenu.isVisible(),false);
    assert.ok((await sidebar.boundingBox()).width>200);
    await page.setViewportSize({width:320,height:900});
    await hostMenu.waitFor();
    assert.equal(await entry.count(),1);
    assert.ok((await hostMenu.boundingBox()).height>=44);
    const zone=panel.getByRole('heading',{name:'native presence 0',exact:true});
    await panel.getByRole('button',{name:/^native presence 0/}).first().tap();
    await zone.waitFor();
    const pagesBefore=page.context().pages().length;
    await hostMenu.press('Enter');
    await page.locator('ha-drawer[open]').waitFor();
    assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
    await zone.waitFor();
    if(process.env.PS_SCREENSHOT_DIR)await page.screenshot({path:process.env.PS_SCREENSHOT_DIR+'/native-sidebar-open-320.png'});
    const settings=sidebar.getByRole('link',{name:/^Settings\b/i});
    await settings.tap();
    await page.waitForURL(url=>url.origin===origin&&/^\/config(?:\/|$)/.test(url.pathname));
    await zone.waitFor({state:'hidden'});
    await page.goBack();
    await zone.waitFor();
    assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
    assert.equal(await page.evaluate(()=>document.querySelector('home-assistant').hass.user.id),actor);
    assert.equal(await page.evaluate(()=>document.querySelector('home-assistant').hass.connection===window.originalConnection),true);
    assert.equal(await hostMenu.isVisible(),true);
    assert.equal(page.context().pages().length,pagesBefore);
    assert.deepEqual(secondLogins,[]);
    console.log('1280 desktop unchanged; actual native Core mobile host drawer opens, HA Settings stays in same window/session, Back returns to exact PilotSuite zone.');
  }finally{
    await browser?.close();
    if(child.exitCode===null){
      child.stdin.end('{"operation":"stop"}\n');
      await Promise.race([new Promise(resolve=>child.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,3000))]);
      if(child.exitCode===null)child.kill();
    }
  }
})().catch(err=>{console.error(err.stack||err.message);process.exitCode=1;});
