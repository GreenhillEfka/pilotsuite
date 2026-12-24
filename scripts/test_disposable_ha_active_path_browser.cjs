/* Disposable stock HA + native PilotSuite + WebKit. No credential injection, device, or household connection. */
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const path=require('node:path');
const {webkit,devices}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');

(async()=>{
  const child=spawn(process.env.HA_PROTOCOL_PYTHON,
    [path.join(__dirname,'test_disposable_ha_active_path.py'),'--native-browser',...process.argv.slice(2)],
    {stdio:['pipe','pipe','inherit']});
  let browser;
  const lines=readline.createInterface({input:child.stdout});
  function message(prefix,timeout=60000){
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{lines.off('line',receive);reject(Error(prefix+' timeout'));},timeout);
      function receive(line){
        if(!line.startsWith(prefix))return;
        clearTimeout(timer);
        lines.off('line',receive);
        resolve(JSON.parse(line.slice(prefix.length)));
      }
      lines.on('line',receive);
    });
  }
  async function command(op,proven){
    const ack=message('PILOTSUITE_ACK:');
    child.stdin.write(op+'\n');
    assert.deepEqual(await ack,{op,proven});
  }
  try{
    const fixture=await message('PILOTSUITE_PROTOCOL:',120000);
    const origin='http://127.0.0.1:'+fixture.port;
    const outputDomain=process.argv.includes('--switch')?'switch':'light';
    browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
    if(process.argv.includes('--update-original-modal')){
      for(const width of [320,1280]){
        const page=await browser.newPage({viewport:{width,height:900},locale:'en-US',hasTouch:width===320});page.setDefaultTimeout(25000);
        const services=[];page.on('websocket',socket=>socket.on('framesent',frame=>{if(typeof frame.payload!=='string')return;
          const row=JSON.parse(frame.payload);if(row.type==='call_service')services.push(row.domain+'.'+row.service);}));
        await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
        await page.goto(origin+'/profile/general');await page.locator('input[name="username"]').fill(fixture.username);
        await page.locator('input[name="password"]').fill(fixture.password);await page.getByRole('button',{name:/^(log in|sign in)$/i}).press('Enter');
        await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true);
        await page.goto(origin+'/pilotsuite-zone');await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
        await page.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'Einstellungen',exact:true}).press('Enter');
        const section=page.getByRole('region',{name:'Version und Sicherungen',exact:true});
        await section.getByRole('button',{name:'PilotSuite-Status prüfen',exact:true}).press('Enter');
        const original=section.getByRole('button',{name:'Original-App-Updatekarte öffnen',exact:true});await original.waitFor();
        const before=await page.evaluate(()=>document.querySelector('home-assistant').hass.states['update.pilotsuite_fixture_renamed'].attributes.installed_version);
        await original.press('Enter');const modal=page.locator('ha-more-info-dialog');
        await modal.getByText('PilotSuite inert update',{exact:true}).first().waitFor();await modal.getByRole('button',{name:'Update',exact:true}).waitFor();
        await page.keyboard.press('Escape');await modal.getByText('PilotSuite inert update',{exact:true}).first().waitFor({state:'hidden'});
        assert.equal(await original.evaluate(el=>el.getRootNode().activeElement===el),true);
        assert.equal(await page.evaluate(()=>document.querySelector('home-assistant').hass.states['update.pilotsuite_fixture_renamed'].attributes.installed_version),before);
        assert(!services.includes('update.install'),'opening native card must not install');assert.equal(page.context().pages().length,1);
        console.log(width+': disposable real HA host original inert update dialog opens and returns focus, no install');await page.close();
      }
      return;
    }
    const timeline=process.argv.includes('--timeline-route');
    const timelineDesktop=timeline&&process.argv.includes('--timeline-desktop');
    const originalModal=process.argv.includes('--original-modal');
    const page=await browser.newPage(originalModal||timelineDesktop?{viewport:{width:1280,height:900},locale:'en-US'}:
      {...devices['iPhone 13'],locale:'en-US',...(timeline?{viewport:{width:320,height:740}}:{})});
    page.setDefaultTimeout(25000);
    const reads=[], inflight=new Set(), serviceCalls=[],timelineReads=[];
    let maxInflight=0;
    page.on('websocket',socket=>{
      socket.on('framesent',frame=>{
        if(typeof frame.payload!=='string')return;
        const row=JSON.parse(frame.payload);
        if(row.type==='call_service')serviceCalls.push(row.domain+'.'+row.service);
        if(row.type==='pilotsuite_single_action/confirm')serviceCalls.push(row.type);
        if(row.type==='pilotsuite_single_action/zone_activity')timelineReads.push(row);
        if(row.type!=='pilotsuite_single_action/brain_runs')return;
        reads.push(Date.now());inflight.add(row.id);
        maxInflight=Math.max(maxInflight,inflight.size);
      });
      socket.on('framereceived',frame=>{
        if(typeof frame.payload!=='string')return;
        const received=JSON.parse(frame.payload);
        for(const row of Array.isArray(received)?received:[received]){
          if(row.type==='result')inflight.delete(row.id);
        }
      });
    });
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin ? route.continue():route.abort());
    await page.goto(origin+'/profile/general');
    await page.locator('input[name="username"]').fill(fixture.username);
    await page.locator('input[name="password"]').fill(fixture.password);
    const signIn=page.getByRole('button',{name:/^(log in|sign in)$/i});
    if(originalModal||timelineDesktop)await signIn.press('Enter');else await signIn.tap();
    await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true);
    await page.goto(origin+'/pilotsuite-zone');
    await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
    if(timeline){
      await command('run',true);
      await page.goto(origin+'/pilotsuite-zone?zone=binary_sensor.anchor');
      const timelineHeading=page.locator('summary').filter({hasText:'Ereigniszeitleiste und Schaltaktionen'});
      await timelineHeading.waitFor();
      assert(await timelineHeading.evaluate(el=>el.parentElement.open));
      const refresh=page.getByRole('button',{name:'Zonenverlauf aktualisieren',exact:true});
      await page.waitForFunction(el=>!el.disabled,await refresh.elementHandle());
      assert.equal(timelineReads.filter(row=>row.run_proofs===true).length,0);
      if(timelineDesktop)await refresh.press('Enter');else await refresh.tap();
      const open=page.getByRole('button',{name:'Laufbeleg öffnen',exact:true});
      await open.waitFor();
      assert.equal(await open.count(),1);
      await open.press('Enter');
      await page.getByText('Die Regelspur belegt einen Einschalt-Schritt.',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Zurück zum Ereignis',exact:true}).press('Enter');
      assert.equal(await open.evaluate(el=>el.getRootNode().activeElement===el),true);
      assert.equal(timelineReads.filter(row=>row.run_proofs===true).length,1);
      assert.equal(serviceCalls.length,0);
      console.log((timelineDesktop?'1280':'320')+': native HA login, zone timeline, exact receipt and return focus; no commands');
      return;
    }
    if(originalModal){
      // A genuinely verified native trace already runs BEFORE selecting the zone.
      await command('run',true);
      const startupReads=reads.length;
      await page.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'3D-Brain',exact:true}).press('Enter');
      await page.locator('.native-brain-markers button:not([hidden])').first().press('+');
      const brain=page.locator('.brain-panel[data-brain-level="zone"]');
      await brain.waitFor();
      await brain.getByText('Aktive Pfade beim Öffnen geprüft',{exact:true}).waitFor();
      await brain.locator('.brain-active-path-row').first().waitFor({state:'visible'});
      assert.equal(reads.length,startupReads+1,'one selected-zone startup read of actual native execution, no poll');
      await brain.locator('summary').filter({hasText:'Sensoren und Regeln als Liste'}).press('Enter');
      const original=brain.getByRole('button',{name:/Ziel · Chain fixture.*in Home Assistant öffnen/i}).first();
      await original.waitFor();
      const before=await brain.evaluate(node=>({level:node.dataset.brainLevel,
        viewport:node.querySelector('.brain-drawing')?.getAttribute('viewBox')}));
      const beforeActions=serviceCalls.length;
      const beforeState=await page.evaluate(()=>document.querySelector('home-assistant').hass.states['light.chain_fixture'].state);
      const visibleName=await original.textContent();
      for(const colorScheme of ['light','dark']){
        await page.emulateMedia({colorScheme});
        await original.press('Enter');
        const modal=page.locator('ha-more-info-dialog');
        await modal.getByText('Chain fixture',{exact:true}).first().waitFor();
        await page.keyboard.press('Escape');
        await modal.getByText('Chain fixture',{exact:true}).first().waitFor({state:'hidden'});
        assert.deepEqual(await original.evaluate(el=>{
          const style=getComputedStyle(el);
          return [el.getRootNode().activeElement===el,el.matches(':focus-visible'),
            style.outlineStyle!=='none'&&parseFloat(style.outlineWidth)>=2];
        }),[true,true,true],colorScheme+' focus must be visible after closing the dialog');
        assert.equal(await original.textContent(),visibleName);
        assert.deepEqual(await brain.evaluate(node=>({level:node.dataset.brainLevel,
          viewport:node.querySelector('.brain-drawing')?.getAttribute('viewBox')})),before);
      }
      const afterActions=serviceCalls.slice(beforeActions);
      assert.deepEqual(afterActions.filter(name=>!/^(frontend|logbook)\./.test(name)),[],
        'dialog must not send a device or automation command: '+afterActions.join(', '));
      assert.equal(await page.evaluate(()=>document.querySelector('home-assistant').hass.states['light.chain_fixture'].state),beforeState);
      assert.equal(reads.length,startupReads+1,'opening and closing original entity does not reread startup paths');
      console.log('1280: actual already-running trace on one startup read, exact native original-entity dialog, focus and graph restored, no device call');
      return;
    }
    await page.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'3D-Brain',exact:true}).tap();
    await page.locator('.native-brain-markers button:not([hidden])').first().press('+');
    await page.locator('.brain-panel[data-brain-level="zone"]').waitFor();
    await page.getByLabel('Zone für Regelspuren').selectOption({value:'binary_sensor.anchor'});
    await page.getByRole('button',{name:'Live beobachten',exact:true}).tap();
    await page.getByText('Keine bestätigte Regelspur in den letzten 15 Minuten.').waitFor();
    assert.equal(inflight.size,0);
    const lastRead=reads.length;
    await command('unrelated',false);
    await page.waitForTimeout(500);
    assert.equal(reads.length,lastRead,'unrelated state churn does not expedite the scoped read');
    const beforeRun=Date.now();
    const lane=page.locator('.brain-active-paths');
    const pathRow=lane.locator('.brain-active-path-row').first();
    const chain=page.locator('.brain-running-path');
    await pathRow.waitFor({state:'hidden'});
    await command('run',true);
    await pathRow.waitFor({state:'visible'});
    assert.equal(reads.length,lastRead+1,'timer event replaced, not duplicated, the existing poll');
    assert.ok(reads.at(-1)-beforeRun<2700,'known active timer expedited the regular 4-second poll');
    if(process.argv.includes('--multi')){
      const second=lane.locator('dd').filter({hasText:/^Alternate fixture(?:\s+Schritt 3)?(?:\s+im Regelzweig)?$/});
      await second.waitFor({state:'visible'});
      assert.equal(await lane.locator('.brain-active-path-row').count(),2);
      assert.deepEqual([...new Set(await lane.locator('time').evaluateAll(nodes=>nodes.map(el=>el.dateTime)))].length,1);
      const untouched=lane.locator('.brain-active-path-row').filter({has:page.locator('dd').filter({hasText:/^Chain fixture(?:\s+Schritt 2)?(?:\s+im Regelzweig)?$/})});
      assert.equal(await untouched.count(),1);
      if(process.argv.includes('--sequence')){
        await untouched.getByText('Schritt 2',{exact:true}).waitFor();
        await lane.locator('.brain-active-path-row').filter({
          has:page.locator('dd').filter({hasText:/^Alternate fixture(?:\s+Schritt 3)?(?:\s+im Regelzweig)?$/})}).getByText('Schritt 3',{exact:true}).waitFor();
        const stepJump=untouched.getByRole('button',{name:'Zu Schritt 2: Chain fixture',exact:true});
        await stepJump.press('Enter');
        const branch=process.argv.includes('--guarded')?'action/0/then/1':'action/1';
        const exactStep=page.locator('[data-brain-list-step="branch:'+branch+'"]');
        await exactStep.waitFor();
        assert.equal(await exactStep.evaluate(el=>el.getRootNode().activeElement===el),true);
        const returnCrumb=page.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button').nth(1);
        assert.match(await returnCrumb.innerText(),/anchor/i);await returnCrumb.click();
        await second.waitFor({state:'visible'});
        console.log('PASS opens and focuses the exact rendered device step from the active path');
      }
      await command('other_off',true);
      await second.waitFor({state:'detached'});
      await untouched.waitFor({state:'visible'});
      await command('other_on',true);
      await page.waitForTimeout(5000);
      assert.equal(await second.count(),0,'manual reactivation does not reconstruct provenance');
      await command('cancel',false);
      await untouched.waitFor({state:'detached'});
      if(process.argv.includes('--guarded')){
        await command('blocked',false);
        assert.equal(await lane.locator('.brain-active-path-row').count(),0);
        console.log('PASS guarded sequence exposes the chosen output steps and hides paths if the condition fails');
      }
      console.log('PASS native Brain shows both proven lights on one timer and clears only a manually touched path');
      return;
    }
    assert.deepEqual(await lane.locator('dt').allTextContents(),['Auslöser','Regel','Nachlauf',outputDomain==='switch'?'Schalter':'Licht']);
    assert.ok(Number.isFinite(Date.parse(await lane.locator('time').getAttribute('datetime'))));
    await chain.first().waitFor({state:'visible'});
    assert.ok(await chain.count()>=3,'motion → rule and both rule outputs are drawn in the graph');
    await command('off',false);
    await pathRow.waitFor({state:'hidden'});
    await chain.first().waitFor({state:'detached'});
    await command('on',false);
    // Wait a live poll, not merely for the state change supplied by the fixture.
    await page.waitForFunction(domain=>document.querySelector('home-assistant').hass.states[domain+'.chain_fixture']?.state==='on',outputDomain);
    await page.waitForTimeout(6000);
    assert.ok(await pathRow.isHidden());assert.equal(await chain.count(),0);
    await command('run',true);
    await pathRow.waitFor();
    await command('restart',false);
    await pathRow.waitFor({state:'hidden'});
    await chain.first().waitFor({state:'detached'});
    await command('run',true);
    await pathRow.waitFor();
    await command('cancel',false);
    await pathRow.waitFor({state:'hidden'});
    await chain.first().waitFor({state:'detached'});
    if(process.argv.includes('--guarded')||process.argv.includes('--choose')){
      await command('blocked',false);
      await page.waitForFunction(domain=>document.querySelector('home-assistant').hass.states[domain+'.chain_fixture']?.state==='off',outputDomain);
      await page.waitForTimeout(5000);
      assert.ok(await pathRow.isHidden());assert.equal(await chain.count(),0);
    }
    if (process.argv.includes('--choose')){
      await command('run',true);
      await pathRow.waitFor({state:'visible'});
      await command('alt',true);
      await lane.getByText('Alternate fixture',{exact:true}).waitFor();
      assert.equal(await lane.locator('.brain-active-path-row').count(),2);
      await command('alt_cancel',true);
      await lane.getByText('Alternate fixture',{exact:true}).waitFor({state:'detached'});
      assert.equal(await lane.locator('.brain-active-path-row').count(),1);
    }
    assert.equal(maxInflight,1,'native count confirms at most one Brain read in flight');
    if (process.argv.includes('--choose')){
      await page.goto(origin+'/pilotsuite-zone');
      await page.getByRole('list',{name:'Habitus-Zonen',exact:true}).getByRole('button').first().tap();
      await page.getByRole('button',{name:'Automationen und Szenen dieser Zone',exact:true}).tap();
      await page.getByRole('button',{name:'Regel im Brain ansehen',exact:true}).tap();
      await page.getByRole('heading',{name:'Regelkarte: Chain Fixture',exact:true}).waitFor();
      await pathRow.waitFor({state:'visible'});
      assert.equal(await lane.locator('.brain-active-path-row').count(),1);
      console.log('Exact editor link shows an already live light path without extra clicks');
      await page.getByRole('button',{name:'Zurück zum Automationseditor',exact:true}).tap();
      await pathRow.waitFor({state:'detached'});
    }
    console.log('Native HA WebKit: timer-only expedited refresh, no unrelated churn, single in-flight read, manual off/on, restart and cancel');
  }finally{
    await browser?.close();
    child.stdin.end();
    lines.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
