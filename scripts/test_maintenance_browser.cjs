// Actual application, disposable data, synthetic HA reads. Never household control.
const {chromium,webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const ingressPrefix=process.env.PILOTSUITE_TEST_INGRESS==='1'?'/api/hassio_ingress/disposable-maintenance':'';
async function openFixture(page, url){
  if(!ingressPrefix)return page.goto(url);
  const origin=new URL(url).origin;
  // Strip the synthetic mount for the loopback fixture, without rewriting the app's responses.
  await page.route(origin+'/**',route=>{
    const target=new URL(route.request().url());
    if(!target.pathname.startsWith(ingressPrefix+'/'))return route.abort();
    target.pathname=target.pathname.slice(ingressPrefix.length);
    return route.continue({url:target.href});
  });
  return page.goto(origin+ingressPrefix+url.slice(origin.length));
}
async function fixture(broken=false){
  const proc=spawn(process.env.PYTHON || 'python',['scripts/maintenance_browser_fixture.py',...(broken?['--broken']:[])],{
    cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','pipe']});
  let stderr='';proc.stderr.on('data',d=>{stderr=(stderr+d).slice(-8000);});
  const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]();
  async function read(){let timer;try{const row=await Promise.race([lines.next(),new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(new Error('Fixture timeout '+stderr)),15000);})]);
    if(row.done)throw new Error('Fixture stopped '+stderr);return JSON.parse(row.value);
  }finally{clearTimeout(timer);}}
  return {info:await read(),command:async data=>{proc.stdin.write(JSON.stringify(data)+'\n');return read();},
    close:()=>{proc.stdin.end();proc.kill('SIGTERM');}};
}
async function confirmRestoreWithKeyboard(page){
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('#restore-confirm').evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('#restore-apply').evaluate(el=>el===document.activeElement),true);
}
(async()=>{
  let f,browser;
  try{
    const isWebKit=process.env.PILOTSUITE_BROWSER_ENGINE==='webkit';
    const executablePath=isWebKit?process.env.PILOTSUITE_WEBKIT_PATH:process.env.PILOTSUITE_CHROMIUM;
    f=await fixture();browser=await (isWebKit?webkit:chromium).launch({headless:true,
      ...(executablePath?{executablePath}:{})});
    const page=await browser.newPage({viewport:{width:390,height:844}});page.setDefaultTimeout(10000);
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await openFixture(page,f.info.url);await page.waitForFunction(()=>!selectionBusy && structureData);
    assert.ok((await page.locator('#recent-versions').innerText()).includes(f.info.version));
    assert.equal(await page.locator('#release-install').getAttribute('href'),'/hassio/addon/0d79c5e8_pilotsuite/info');
    // A maintenance navigation must not discard an active structure draft.
    const workspaceURL=page.url();
    await page.evaluate(()=>{zoneFormOpen=true;});
    await page.locator('a[href="maintenance"]:visible').first().click();
    assert.equal(page.url(),workspaceURL);
    await page.evaluate(()=>{zoneFormOpen=false;});
    await page.locator('a[href="maintenance"]:visible').first().click();
    await page.waitForFunction(()=>!document.getElementById('savepoint-create').disabled);
    assert.equal(new URL(page.url()).pathname,ingressPrefix+'/maintenance');
    assert.equal(await page.locator('#release-history details').count(),3);
    assert.equal(await page.locator('#maintenance-native-backup-card').innerText(),'Nicht direkt geprüft');
    await page.locator('#maintenance-theme').selectOption('dark');
    await page.locator('#maintenance-density').selectOption('compact');
    assert.equal(await page.locator('html').getAttribute('data-ps-theme'),'dark');
    assert.equal(await page.locator('html').getAttribute('data-ps-density'),'compact');
    assert.equal(await page.locator('#native-install').innerText(),'App-Update in Home Assistant öffnen');
    assert.equal(await page.locator('#maintenance-native-marketplace').innerText(),'Nicht geprüft: Zuständigkeit, installierte und angebotene Paketversion, ausstehender Neustart und Veröffentlichung.');
    assert.equal(await page.locator('#native-install').getAttribute('target'),'_top');
    assert.deepEqual((await f.command({action:'snapshot'})).helper_reads,[]);
    console.log('ok 1 - version history, native install handoff, and unsaved-edit navigation guard');

    await page.locator('#savepoint-label').fill('Rollen vor Änderung');await page.locator('#savepoint-create').click();
    await page.getByRole('button',{name:'Wiederherstellung prüfen',exact:true}).first().waitFor();
    assert.equal((await f.command({action:'snapshot'})).points,1);
    await page.getByRole('button',{name:'Wiederherstellung prüfen',exact:true}).first().click();
    await page.locator('#restore-review').waitFor({state:'visible'});
    assert.equal(await page.locator('#restore-apply').isDisabled(),true);
    const changed=await f.command({action:'change_zone'});
    assert.equal(changed.points,1);
    const maintenanceAPI=ingressPrefix+'/api/v1/maintenance';
    const requests=[];
    const record=request=>requests.push([request.method(),new URL(request.url()).pathname]);
    page.on('request',record);
    await confirmRestoreWithKeyboard(page);
    const conflict=page.waitForResponse(response=>response.request().method()==='POST' &&
      /\/api\/v1\/maintenance\/savepoints\/[^/]+\/restore$/.test(new URL(response.url()).pathname));
    await page.keyboard.press('Enter');
    const rejected=await conflict;
    assert.equal(rejected.status(),409);
    await page.locator('#restore-review').waitFor({state:'hidden'});
    assert.equal(await page.locator('#restore-confirm').isChecked(),false);
    assert.match(await page.locator('#maintenance-message').innerText(),/seit Vorschau.*Status neu lesen/);
    assert.deepEqual(await f.command({action:'snapshot'}),changed);
    assert.match(requests[0]?.[1]||'',/\/api\/v1\/maintenance\/savepoints\/[^/]+\/restore$/);
    assert.equal(path.posix.dirname(path.posix.dirname(requests[0][1])),maintenanceAPI+'/savepoints');
    const restoreRequest=['POST',requests[0][1]];
    assert.deepEqual(requests,[restoreRequest],'one restore attempt and no automatic GET');
    const refresh=page.getByRole('button',{name:'Status neu lesen',exact:true});
    assert.equal(await refresh.isEnabled(),true);
    assert.equal(await refresh.evaluate(el=>el===document.activeElement?'refresh':document.activeElement.id||document.activeElement.tagName),
      'refresh','stale keyboard restore must focus Status neu lesen');
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.getElementById('maintenance-message').textContent.includes('Wartungsdaten geladen'));
    assert.deepEqual(requests,[restoreRequest,['GET',maintenanceAPI],['GET',ingressPrefix+'/api/v1/zones']]);
    assert.deepEqual(await page.locator('#helper-zone option').allTextContents(),['Geändert']);
    page.off('request',record);
    await page.getByRole('button',{name:'Wiederherstellung prüfen',exact:true}).first().click();
    await page.locator('#restore-review').waitFor({state:'visible'});
    assert.equal(await page.locator('#restore-confirm').isChecked(),false);
    assert.equal(await page.locator('#restore-apply').isDisabled(),true);
    console.log(`ok 2 - real stale 409, no mutation or automatic request, keyboard refresh reads changed state and permits a fresh preview (${ingressPrefix||'direct'})`);
    await page.locator('#restore-confirm').check();await page.locator('#restore-apply').click();
    await page.waitForFunction(()=>document.getElementById('maintenance-message').textContent.includes('wiederhergestellt und pausiert'));
    const restored=await f.command({action:'snapshot'});
    assert.equal(restored.points,2);assert.equal(restored.zones[0].enabled,false);assert.equal(restored.zones[0].name,'a');
    assert.equal(restored.snapshot_reads,0);assert.equal(restored.automation_reads,0);
    console.log('ok 3 - real restore pauses zones and creates verified prior-state savepoint');

    const reviewButtons=page.getByRole('button',{name:'Wiederherstellung prüfen',exact:true});
    await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).filter(button =>
      button.textContent.trim() === 'Wiederherstellung prüfen' && button.getClientRects().length).length === 2);
    assert.equal(await reviewButtons.count(),2);
    const review=page.locator('#restore-review'), confirm=page.locator('#restore-confirm');
    const cancel=page.locator('#restore-cancel'), apply=page.locator('#restore-apply');
    const writes=[];
    page.on('request',request=>{
      if(!['GET','HEAD'].includes(request.method()))writes.push(new URL(request.url()).pathname);
    });
    for(const index of [1,0]){
      const opener=reviewButtons.nth(index);
      const label=await opener.locator('..').getByRole('heading').innerText();
      // Use actual keyboard navigation and page-level Enter, never locator.press or focus().
      for(let tab=0;tab<40 && !(await opener.evaluate(el=>el===document.activeElement));tab++){
        await page.keyboard.press('Tab');
      }
      assert.equal(await opener.evaluate(el=>el===document.activeElement),true,`Tab reaches ${label}`);
      await page.keyboard.press('Enter');
      await review.waitFor({state:'visible'});
      assert.equal(await review.evaluate(el=>el===document.activeElement),true);
      assert.equal(await confirm.isChecked(),false);
      assert.equal(await apply.isDisabled(),true);
      await page.keyboard.press('Tab');
      assert.equal(await confirm.evaluate(el=>el===document.activeElement),true);
      await page.keyboard.press('Space');
      assert.equal(await confirm.isChecked(),true);
      await page.keyboard.press('Tab');
      assert.equal(await apply.evaluate(el=>el===document.activeElement),true);
      await page.keyboard.press('Tab');
      assert.equal(await cancel.evaluate(el=>el===document.activeElement),true);
      await page.keyboard.press('Enter');
      assert.equal(await review.isVisible(),false);
      assert.equal(await confirm.isChecked(),false);
      assert.equal(await apply.isDisabled(),true);
      assert.deepEqual(await f.command({action:'snapshot'}),restored);
      const focused=await opener.evaluate(el=>el===document.activeElement?'opener':document.activeElement.tagName);
      assert.equal(focused,'opener',`Abbrechen must return focus to ${label}`);
    }
    assert.equal(writes.length,2,'only the two preview POSTs, no restore or other write');
    for(const requestPath of writes){
      assert.equal(path.posix.dirname(path.posix.dirname(requestPath)),ingressPrefix+'/api/v1/maintenance/savepoints');
      assert.equal(path.posix.basename(requestPath),'preview');
    }
    assert.notEqual(writes[0],writes[1]);
    console.log(`ok - keyboard cancel returns to each opener; confirmation cleared, no restore or state change (${ingressPrefix||'direct'})`);

    await page.locator('#helper-inspect').click();
    await page.waitForFunction(()=>document.getElementById('helper-message').textContent.includes('1 vorhandene Helfer'));
    assert.match(await page.locator('#helper-results').innerText(),/Timer-Restore ist nicht bestätigt/);
    assert.match(await page.locator('#helper-results').innerText(),/nicht automatisch übernommen/);
    assert.deepEqual((await f.command({action:'snapshot'})).helper_reads,['timer']);
    console.log('ok 4 - renamed existing timer is inspected, not created or adopted');

    // Deliver a second real conflict only after the user tabs beyond the preview.
    await reviewButtons.first().click();
    await review.waitFor({state:'visible'});
    const changedAgain=await f.command({action:'change_zone'});
    await confirmRestoreWithKeyboard(page);
    const restorePattern='**/api/v1/maintenance/savepoints/*/restore';
    // The disposable server holds the real conflict result; the browser uses
    // its original request, rather than Playwright route.fetch/route.fulfill.
    assert.deepEqual(await f.command({action:'arm_restore_reply'}),{armed:true});
    const recoveryLink=page.locator('#maintenance-helpers a');
    const pendingRestoreAttempts=[];
    const notePendingRestore=request=>{
      if(request.method()==='POST'&&/\/api\/v1\/maintenance\/savepoints\/[^/]+\/restore$/.test(new URL(request.url()).pathname))
        pendingRestoreAttempts.push(request);
    };
    page.on('request',notePendingRestore);
    const [response]=await Promise.all([
      page.waitForResponse(restorePattern),
      (async()=>{
        try{
          const [request]=await Promise.all([page.waitForRequest(restorePattern),page.keyboard.press('Enter')]);
          assert.equal(request.method(),'POST');
          const captured=await f.command({action:'wait_restore_reply'});
          const observedPath=new URL(request.url()).pathname;
          // Ingress route.continue may report the already-rewritten request
          // URL. Match the exact same native path in either representation.
          const nativePath=ingressPrefix&&observedPath.startsWith(ingressPrefix+'/')?
            observedPath.slice(ingressPrefix.length):observedPath;
          assert.match(nativePath,/^\/api\/v1\/maintenance\/savepoints\/[0-9a-f]{32}\/restore$/);
          assert.deepEqual(captured,{held:true,status:409,method:'POST',path:nativePath});
          assert.equal(await apply.isDisabled(),true);
          for(let tab=0;tab<40 && !(await recoveryLink.evaluate(el=>el===document.activeElement));tab++){
            await page.keyboard.press('Tab');
          }
          assert.equal(await recoveryLink.evaluate(el=>el===document.activeElement),true,'Tab reaches the link outside the pending preview');
        } finally {assert.deepEqual(await f.command({action:'release_restore_reply'}),{released:true});}
      })(),
    ]);
    assert.equal(response.status(),409);
    await review.waitFor({state:'hidden'});
    assert.match(await page.locator('#maintenance-message').innerText(),/seit Vorschau.*Status neu lesen/);
    assert.equal(await recoveryLink.evaluate(el=>el===document.activeElement),true,'stale response must not steal focus');
    assert.deepEqual(await f.command({action:'snapshot'}),changedAgain);
    page.off('request',notePendingRestore);
    assert.equal(pendingRestoreAttempts.length,1,'one restore attempt while response is held, no retry');
    console.log(`ok - stale response preserves focus moved by Tab while pending (${ingressPrefix||'direct'})`);

    for(const width of [390,1440]){
      await page.setViewportSize({width,height:1000});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      if(process.env.PILOTSUITE_SCREENSHOTS){await fs.mkdir(process.env.PILOTSUITE_SCREENSHOTS,{recursive:true});
        await page.screenshot({path:path.join(process.env.PILOTSUITE_SCREENSHOTS,`maintenance-${width}.png`),fullPage:true});}
    }
    await page.route('**/api/v1/maintenance',route=>route.fulfill({status:503,json:{message:'synthetic failure'}}),{times:1});
    await page.locator('#maintenance-refresh').click();
    await page.waitForFunction(()=>document.getElementById('maintenance-message').textContent.includes('synthetic failure'));
    assert.equal(await page.locator('#savepoints button').count(),0);assert.equal(await page.locator('#savepoint-create').isDisabled(),true);
    assert.equal(await page.locator('#restore-review').isVisible(),false);
    console.log('ok 5 - failed refresh clears obsolete restore affordances; responsive layouts');

    f.close();f=await fixture(true);
    await openFixture(page,f.info.url);await page.locator('#rescue-warning').waitFor({state:'visible'});
    await page.waitForFunction(()=>document.getElementById('maintenance-message').textContent.includes('Rescue-Modus'));
    assert.equal(await page.locator('#savepoint-create').isDisabled(),true);
    assert.equal((await f.command({action:'snapshot'})).broken_unchanged,true);
    assert.deepEqual(errors,[]);
    console.log('ok 6 - broken DB serves guarded rescue UI without replacing data');
  }finally{if(browser)await browser.close();if(f)f.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
