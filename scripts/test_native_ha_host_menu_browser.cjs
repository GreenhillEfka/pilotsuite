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
    const dashboardExit=process.env.PS_NATIVE_DASHBOARD_EXIT==='1',exitWrites=[];
    if(dashboardExit)page.on('websocket',socket=>socket.on('framesent',event=>{try{const req=JSON.parse(event.payload);if(req.type==='call_service'||/^pilotsuite_single_action\/(preview|confirm|scene_save|zone_media_command|parameter|temperature|end_preview)$/.test(req.type))exitWrites.push(req.type);}catch{}}));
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
    if(dashboardExit){
      const descriptors=await page.evaluate(async()=>{const ha=document.querySelector('home-assistant'),panels=await ha.hass.callWS({type:'get_panels'});
        if(!(ha.hass.connection.socket instanceof WebSocket)||ha.hass.connection.socket.readyState!==WebSocket.OPEN)throw Error('expected authenticated physical socket');
        window.exitWitness={document,root:ha,connection:ha.hass.connection,socket:ha.hass.connection.socket,actor:ha.hass.user.id};
        const describe=row=>row?{component:row.component_name,path:row.url_path,admin:row.require_admin,mode:row.config?.mode??null}:null;
        return {lovelace:describe(panels.lovelace),home:describe(panels.home)};});
      console.log('Actual stock dashboard descriptors '+JSON.stringify(descriptors));
      const {mode,...lovelace}=descriptors.lovelace??{};
      assert.deepEqual(lovelace,{component:'lovelace',path:'lovelace',admin:false},'exact actual authorized stock dashboard descriptor');
      assert([null,'storage','yaml'].includes(mode),'known stock Lovelace mode');
      // Bare Lovelace is a one-time redirect alias on this pinned frontend;
      // the verified stock Home is now the deliberate direct destination.
      // Both stock parent components render a real hui-root on success.
      const alias=mode===null,component=alias?'ha-panel-home':'ha-panel-lovelace';
      if(alias){const {mode:homeMode,...home}=descriptors.home??{};assert.deepEqual(home,{component:'home',path:'home',admin:false},'bare Lovelace alias requires actual admitted stock Home target');}
      const expectedPath=alias?/^\/home(?:\/|$)/:/^\/lovelace(?:\/|$)/;
      const exit=panel.getByRole('link',{name:'Zum Home Assistant-Dashboard',exact:true});
      const sameHost=()=>page.evaluate(()=>{const root=document.querySelector('home-assistant'),proof=exitWitness;return document===proof.document&&root===proof.root&&root?.hass?.connection===proof.connection&&root.hass.connection.socket===proof.socket&&proof.socket.readyState===WebSocket.OPEN&&root.hass.connection.connected===true&&root.hass.user.id===proof.actor;});
      const checkExit=async width=>{
        await exit.waitFor();assert.equal(await exit.getAttribute('href'),alias?'/home':'/lovelace');assert.equal(await exit.getAttribute('target'),null);assert((await exit.boundingBox()).height>=44);
        assert(await sameHost());await exit.press('Enter');
        try{
          await page.waitForURL(url=>url.origin===origin&&expectedPath.test(url.pathname),{timeout:60000});
          const destination=page.locator(component);await destination.waitFor({state:'visible',timeout:60000});
          await destination.locator('hui-root').waitFor({state:'visible',timeout:60000});
          assert(await sameHost(),'stock route retains document/host/socket/actor');assert.equal(page.context().pages().length,pagesBefore);assert.deepEqual(exitWrites,[]);assert.deepEqual(secondLogins,[]);
        }catch(error){
          const measured=await Promise.all(['ha-panel-home','ha-panel-lovelace','hui-root','ps-zone-action'].map(async name=>{const loc=page.locator(name),count=await loc.count(),visible=count>0&&await loc.first().isVisible();return {name,count,visible,bounds:visible?await loc.first().boundingBox({timeout:1000}).catch(()=>null):null};}));
          console.error('Native dashboard destination limited '+JSON.stringify({width,expected:component,path:new URL(page.url()).pathname,components:measured,sameHost:await sameHost(),pages:page.context().pages().length,writes:exitWrites.length,logins:secondLogins.length}));throw error;
        }
        const path=new URL(page.url()).pathname;await page.goBack();await zone.waitFor();assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');assert(await sameHost());assert.equal(page.context().pages().length,pagesBefore);assert.deepEqual(exitWrites,[]);assert.deepEqual(secondLogins,[]);
        console.log('Native Dashboard exit '+width+'px actual '+path+', mode '+String(mode)+', visible stock '+component+' and hui-root, same document/socket/actor; Back exact zone');
      };
      await checkExit(320);
      await page.setViewportSize({width:1280,height:900});await page.waitForFunction(()=>document.querySelector('home-assistant')?.shadowRoot?.querySelector('home-assistant-main')?._sidebarNarrow===false);
      await checkExit(1280);
      // Stock frontend preference event in the isolated host only; does not
      // change the household, auth credentials, device configuration or product.
      await page.evaluate(()=>document.querySelector('home-assistant').dispatchEvent(new CustomEvent('hass-dock-sidebar',{detail:{dock:'always_hidden'},bubbles:true,composed:true})));
      await page.waitForFunction(()=>{const ha=document.querySelector('home-assistant');return ha.hass.dockedSidebar==='always_hidden'&&ha.shadowRoot.querySelector('home-assistant-main')?._sidebarNarrow===true;});
      await hostMenu.waitFor();assert.equal(await panel.evaluate(el=>el.narrow),false,'wide host modal, not viewport narrow');await hostMenu.press('Enter');await page.locator('ha-drawer[open]').waitFor();
      await page.keyboard.press('Escape');await page.locator('ha-drawer[open]').waitFor({state:'hidden'});
      await checkExit('1280 always_hidden');assert.deepEqual(exitWrites,[]);assert.deepEqual(secondLogins,[]);
      console.log('Actual stock wide hidden sidebar opens via existing HA menu; direct authorized dashboard works after close; zero monitored action/service requests, no additional sign-in or page.');
    }
  }finally{
    await browser?.close();
    if(child.exitCode===null){
      child.stdin.end('{"operation":"stop"}\n');
      await Promise.race([new Promise(resolve=>child.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,3000))]);
      if(child.exitCode===null)child.kill();
    }
  }
})().catch(err=>{console.error(err.stack||err.message);process.exitCode=1;});
