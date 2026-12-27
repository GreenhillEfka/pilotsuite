/* Real isolated Core frontend with native username/password. No credential injection. */
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const path=require('node:path');
const {webkit,devices}=require(process.env.PLAYWRIGHT||'playwright');

(async()=>{
  const sidebarMode=process.argv.includes('--native-sidebar'),reconnectMode=process.argv.includes('--zone-reconnect');
  const child=spawn(process.env.HA_PROTOCOL_PYTHON,
    [path.join(__dirname,'disposable_ha_fixture.py'),'--native-browser',...(sidebarMode?['--native-sidebar']:[]),...(reconnectMode?['--native-reconnect']:[])],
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
    const mobile=devices['iPhone 13'];
    const page=await browser.newPage({hasTouch:true,viewport:{width:1250,height:844},locale:'en-US'});
    page.setDefaultTimeout(20000);
    // Diagnostic-only bounded wire evidence. Keep opaque proof/id in memory
    // for matching actual replies, never log it or a complete frame.
    let sceneDiagnostic=false,sceneProof=null,scenePreviewSocket=null;
    const sceneWire=[],sceneResults=[];
    page.on('websocket',socket=>{
      const pending=new Map();
      const decode=frame=>{if(typeof frame.payload!=='string')return [];try{const value=JSON.parse(frame.payload);return Array.isArray(value)?value:[value];}catch{return [];}};
      socket.on('framesent',frame=>{for(const r of decode(frame)){
        if(!sceneDiagnostic||!r||!Number.isInteger(r.id))continue;
        const op=r.type==='pilotsuite_single_action/scene_preview'&&r.entity==='scene.native_scene_fixture'?'preview':
          r.type==='pilotsuite_single_action/confirm'?'confirm':
          r.type==='pilotsuite_single_action/scene_aftercheck_watch'?'watch':
          r.type==='pilotsuite_single_action/scene_difference'&&r.include_scene_aftercheck===true?'review':null;
        if(!op)continue;
        const record={op,...(op==='preview'?{observe:r.observe_aftercheck===true}:op==='confirm'?{
          previewProofMatches:typeof sceneProof==='string'&&r.proof===sceneProof,samePreviewSocket:scenePreviewSocket===socket}:{})};
        sceneWire.push(record);pending.set(r.id,record);
      }});
      socket.on('framereceived',frame=>{for(const r of decode(frame)){
        if(!sceneDiagnostic||r?.type!=='result'||!pending.has(r.id))continue;
        const record=pending.get(r.id);pending.delete(r.id);const v=r.result;
        if(record.op==='preview'&&r.success===true){sceneProof=v?.proof;scenePreviewSocket=socket;}
        sceneResults.push({op:record.op,success:r.success===true,...(record.op==='preview'?{
          available:v?.aftercheck_available===true?'true':v?.aftercheck_available===false?'false':'absent_or_other',
          idPresent:!!v&&Object.hasOwn(v,'aftercheck_id'),
          proofPresent:typeof v?.proof==='string',targetsOne:v?.targets===1
        }:record.op==='confirm'?{submitted:v?.status==='submitted'}:{})});
      }});
    });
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
    if(reconnectMode){
      assert(sidebarMode,'use the ordinary visible native entry');
      const panel=page.locator('ps-zone-action').first();
      const zone=page.getByRole('heading',{name:'native presence 0',exact:true});
      const light=page.getByRole('heading',{name:/native light 0$/i});
      const lightGroup=page.getByRole('group',{name:'native light 0',exact:true});
      const command=name=>lightGroup.getByRole('button',{name,exact:true});
      const fixture=async operation=>new Promise((resolve,reject)=>{
        const reader=readline.createInterface({input:child.stdout});const timer=setTimeout(()=>{reader.close();reject(Error('Missing reconnect fixture readback'));},operation.value==='await_blocked'?18000:6000);
        reader.on('line',line=>{if(!line.startsWith('PILOTSUITE_PROTOCOL:'))return;const payload=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));if(!('native_light_observation'in payload)&&!('native_light_calls'in payload)&&!('native_reconnect_gate'in payload))return;clearTimeout(timer);reader.close();resolve(payload);});child.stdin.write(JSON.stringify(operation)+'\n');
      });
      let popups=0;page.on('popup',()=>popups++);
      await page.getByRole('button',{name:/^native presence 0/}).first().tap();await zone.waitFor();await light.waitFor();
      await command('Einschalten').waitFor();
      await zone.evaluate(el=>el.focus({preventScroll:true}));
      const before=await panel.evaluate(el=>{window.reconnectFixturePanel=el;window.reconnectFixtureConnection=el.ha.connection;window.reconnectFixtureActor=el.ha.user.id;return {
        anchor:el.anchor,room:el.room,focused:el.shadowRoot.activeElement?.textContent,history:history.length,
        socket:el.ha.connection.socket instanceof WebSocket};});
      assert(before.socket,'actual browser WebSocket available');assert.equal(before.anchor,data.native[0].anchor);assert.equal(before.focused,'native presence 0');
      // Do not rely on browser offline emulation timing: the disposable
      // real Core refuses new WS upgrades while explicitly blocked via stdin.
      // Its existing authenticated socket is closed by the browser as before.
      const disconnect=async()=>{
        const blocked=await fixture({operation:'native_reconnect_gate',value:'block'});assert(blocked.blocked&&!blocked.attempted);
        await panel.evaluate(el=>{const socket=el.ha.connection.socket;if(socket.readyState!==WebSocket.OPEN)throw Error('Expected authenticated open socket');socket.close();});
        const attempt=await fixture({operation:'native_reconnect_gate',value:'await_blocked'});assert(attempt.blocked&&attempt.attempted);
        await page.waitForFunction(()=>window.reconnectFixtureConnection.connected===false);
        await panel.getByRole('heading',{name:'Verbindung getrennt',exact:true}).waitFor();
      };
      const restore=async()=>{const allowed=await fixture({operation:'native_reconnect_gate',value:'allow'});assert(!allowed.blocked&&allowed.attempted);};
      await disconnect();
      assert.equal(await light.count(),0);assert.equal(await command('Einschalten').count(),0);
      const observation=await fixture({operation:'native_light_observation',value:'unavailable'});assert.equal(observation.calls,0);
      await restore();
      await zone.waitFor({timeout:60000});await light.waitFor();
      await lightGroup.getByText('Nicht erreichbar',{exact:true}).waitFor();
      const after=await panel.evaluate(el=>({samePanel:el===window.reconnectFixturePanel,sameConnection:el.ha.connection===window.reconnectFixtureConnection,
        anchor:el.anchor,room:el.room,actorSame:el.ha.user.id===window.reconnectFixtureActor,focused:el.shadowRoot.activeElement?.textContent??null,history:history.length}));
      console.log('actual native selected zone after connection close '+JSON.stringify({before:{anchor:before.anchor,room:before.room,focused:before.focused,history:before.history},after}));
      assert.equal(after.anchor,before.anchor);assert.equal(after.room,before.room);assert.equal(after.history,before.history);
      assert(after.samePanel&&after.sameConnection&&after.actorSame);assert.equal(after.focused,before.focused);
      assert.equal(await command('Einschalten').count(),0);assert.equal(await command('Ausschalten').count(),0);
      assert.deepEqual(secondLogins,[]);assert.equal(popups,0);assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
      // A user who moves focus outside the workspace while disconnected
      // must not be pulled back into it on reconnect.
      await disconnect();
      const outside=page.locator('ha-sidebar a[href="/pilotsuite-zone"]');await outside.focus();
      assert(await outside.evaluate(el=>el.getRootNode().activeElement===el));
      await restore();await zone.waitFor({timeout:60000});await light.waitFor();
      assert(await outside.evaluate(el=>el.getRootNode().activeElement===el),'reconnect does not steal external focus');
      assert.equal(await command('Einschalten').count(),0);assert.equal(await command('Ausschalten').count(),0);
      assert.deepEqual(secondLogins,[]);assert.equal(popups,0);assert.equal(await page.evaluate(()=>history.length),before.history);
      const audit=await fixture({operation:'native_light_audit'});assert.equal(audit.native_light_calls,0);
      console.log('PASS real native selected-zone reconnect: exact focus or external focus respected, fresh unavailable state, no commands/login/window');
      return;
    }
    await page.setViewportSize(mobile.viewport);
    assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
    // Actual native Settings, user-owned Store, explicit write and reload. The
    // Home Assistant host theme and device configuration remain untouched.
    const appearanceHost=page.locator('ps-zone-action').first();
    await appearanceHost.getByRole('button',{name:'Einstellungen',exact:true}).tap();
    const appearance=appearanceHost.getByRole('region',{name:'Persönliche Darstellung',exact:true});
    await appearance.getByText('Persönliche Darstellung geladen.',{exact:true}).waitFor();
    const color=appearance.getByRole('combobox',{name:'Farbschema',exact:true}),density=appearance.getByRole('combobox',{name:'Abstände',exact:true});
    const persist=appearance.getByRole('button',{name:'Darstellung speichern',exact:true});
    assert.equal(await persist.isEnabled(),false);await color.selectOption('dark');await density.selectOption('compact');
    assert.equal(await persist.isEnabled(),true);await persist.tap();await appearance.getByText('Persönliche Darstellung gespeichert.',{exact:true}).waitFor();
    assert.equal(await appearanceHost.getAttribute('data-ps-native-theme'),'dark');
    assert.equal(await appearanceHost.getAttribute('data-ps-native-density'),'compact');
    assert.equal(await appearanceHost.evaluate(el=>getComputedStyle(el).getPropertyValue('--ps-gap').trim()),'12px');
    await page.reload();await appearance.getByText('Persönliche Darstellung geladen.',{exact:true}).waitFor();
    assert.equal(await color.inputValue(),'dark');assert.equal(await density.inputValue(),'compact');
    assert.equal(await appearanceHost.getAttribute('data-ps-native-theme'),'dark');
    const createPoint=appearance.getByRole('button',{name:'Darstellungspunkt erstellen',exact:true});
    await createPoint.tap();await appearance.getByText('Darstellungspunkt erstellt.',{exact:true}).waitFor();
    await color.selectOption('light');await density.selectOption('comfortable');await persist.tap();
    await appearance.getByText('Persönliche Darstellung gespeichert.',{exact:true}).waitFor();
    const previewPoint=appearance.getByRole('button',{name:'Wiederherstellung prüfen',exact:true});
    const confirmPoint=appearance.getByRole('button',{name:'Darstellung jetzt wiederherstellen',exact:true});
    assert.equal(await confirmPoint.count(),0);await previewPoint.tap();
    await appearance.getByText('Farbschema: Hell → Dunkel · Abstände: Komfortabel → Kompakt',{exact:true}).waitFor();
    assert.equal(await appearanceHost.getAttribute('data-ps-native-theme'),'light','preview does not change settings');
    await appearance.getByRole('button',{name:'Vorschau abbrechen',exact:true}).tap();assert.equal(await confirmPoint.count(),0);
    await previewPoint.tap();await confirmPoint.tap();
    await appearance.getByText('Darstellungspunkt wiederhergestellt. Keine HA-Konfiguration geändert.',{exact:true}).waitFor();
    assert.equal(await appearanceHost.getAttribute('data-ps-native-theme'),'dark');assert.equal(await appearanceHost.getAttribute('data-ps-native-density'),'compact');
    await page.reload();await appearance.getByText('Persönliche Darstellung geladen.',{exact:true}).waitFor();
    assert.equal(await color.inputValue(),'dark');assert.equal(await density.inputValue(),'compact');
    await appearance.getByText('1 Darstellungspunkt vorhanden.',{exact:true}).waitFor();
    console.log('PASS native settings-only savepoint preview, cancel, explicit restore and reload');
    await color.selectOption('auto');await density.selectOption('comfortable');await persist.tap();
    await appearance.getByText('Persönliche Darstellung gespeichert.',{exact:true}).waitFor();
    assert.equal(await appearanceHost.getAttribute('data-ps-native-density'),null);
    await appearanceHost.getByRole('button',{name:'Habitus-Zonen',exact:true}).tap();
    await appearanceHost.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
    assert.deepEqual(secondLogins,[],'native presentation save and reload reuse the HA session');
    console.log('PASS native private appearance profile persists after reload, changes actual shared tokens, no second sign-in');
    if(sidebarMode){
      const overview=page.getByRole('heading',{name:'Habitus-Zonen',exact:true});
      const wholeZone=page.getByRole('heading',{name:'native presence 0',exact:true});
      const partRoom=page.getByRole('heading',{name:'Fixture Subroom One',exact:true});
      await overview.waitFor();
      await page.getByRole('button',{name:/^native presence 0/}).first().tap();
      await wholeZone.waitFor();
      await page.getByRole('button',{name:'Fixture Subroom One',exact:true}).tap();
      await partRoom.waitFor();
      await page.evaluate(()=>history.back());
      await wholeZone.waitFor();
      await page.evaluate(()=>history.forward());
      await partRoom.waitFor();
      assert.equal(await partRoom.evaluate(el=>el.getRootNode().activeElement===el),true);
      await page.reload();
      await partRoom.waitFor();
      assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
      assert.equal(new URL(page.url()).search,'');
      await page.evaluate(()=>history.back());
      await wholeZone.waitFor();
      await page.evaluate(()=>history.back());
      await overview.waitFor();
      assert.deepEqual(secondLogins,[],'native history does not ask for a second sign-in');
      console.log('PASS native zone and subroom recover with Back, Forward and reload without a second sign-in');
      await page.getByRole('button',{name:/^native presence 0/}).first().tap();
      await wholeZone.waitFor();
      await page.getByRole('button',{name:'Diese Zone im Brain',exact:true}).tap();
      const nativeZoneBrain=page.getByText('Zonenkarte: native presence 0',{exact:true});
      await nativeZoneBrain.waitFor();
      await page.evaluate(()=>history.back());
      await wholeZone.waitFor();
      await page.evaluate(()=>history.forward());
      await nativeZoneBrain.waitFor();
      await page.evaluate(()=>history.back());
      await wholeZone.waitFor();
      await page.getByRole('button',{name:'Automationen und Szenen dieser Zone',exact:true}).tap();
      const rulesHere=page.getByRole('heading',{name:'Automationseditor · native presence 0',exact:true});
      await rulesHere.waitFor();
      await page.evaluate(()=>history.back());
      await wholeZone.waitFor();
      await page.evaluate(()=>history.forward());
      await rulesHere.waitFor();
      const ruleCard=page.locator('.zone-rule-card').filter({
        has:page.getByRole('heading',{name:'Pilot Native Brain Fixture',exact:true})
      });
      await ruleCard.getByRole('button',{name:'Regel im Brain ansehen',exact:true}).tap();
      const configuredRule=page.getByRole('heading',{name:'Regelkarte: Pilot Native Brain Fixture',exact:true});
      await configuredRule.waitFor();
      await page.evaluate(()=>history.back());
      await rulesHere.waitFor();
      await page.evaluate(()=>history.forward());
      await configuredRule.waitFor();
      await page.reload();
      await configuredRule.waitFor();
      await page.getByText('Regelkonfiguration. Laufende Pfade erscheinen separat.',{exact:true}).waitFor();
      await page.evaluate(()=>history.back());
      await rulesHere.waitFor();
      await page.evaluate(()=>history.back());
      await wholeZone.waitFor();
      assert.deepEqual(secondLogins,[]);
      console.log('PASS native browser restores the exact configured rule without inventing a live run or asking for a second sign-in');
      await page.getByRole('button',{name:'Einstellungen dieser Zone',exact:true}).tap();
      const lightingHere=page.getByRole('heading',{name:'Lichtautomatik · native presence 0',exact:true});
      await lightingHere.waitFor();
      await page.evaluate(()=>history.back());
      await wholeZone.waitFor();
      await page.evaluate(()=>history.forward());
      await lightingHere.waitFor();
      assert.equal(await page.getByRole('navigation',{name:'PilotSuite',exact:true})
        .getByRole('button',{name:'Einstellungen',exact:true}).getAttribute('aria-pressed'),'true');
      await page.evaluate(()=>history.back());
      await wholeZone.waitFor();
      await page.evaluate(()=>history.back());
      await overview.waitFor();
      assert.deepEqual(secondLogins,[]);
      console.log('PASS native session restores Brain, rules and settings with the exact zone on browser Back and Forward');
      await page.getByRole('button',{name:/^native presence 0/}).first().tap();
      await wholeZone.waitFor();
      await page.getByRole('button',{name:'Fixture Subroom One',exact:true}).tap();
      await partRoom.waitFor();
      const roomHistory=page.getByRole('button',{name:'Verlauf: Fixture subroom temperature',exact:true});
      await roomHistory.first().tap();
      const roomValue=page.getByText(/19,5 °C · Letzte Datenaktualisierung:/);
      await roomValue.waitFor();
      await page.evaluate(()=>history.back());
      await partRoom.waitFor();
      await page.evaluate(()=>history.forward());
      await roomValue.waitFor();
      await page.reload();
      await roomValue.waitFor();
      const sensorLocation=await page.evaluate(()=>history.state.psNativeHostZone.sensor);
      assert.equal(sensorLocation.entity,'sensor.native_zone_00_partroom_temperature');
      assert.ok(sensorLocation.room,'location retains the exact subroom scope');
      assert.deepEqual(secondLogins,[]);
      console.log('PASS native browser restores the exact subroom sensor history across Back, Forward and reload without a second sign-in');
    }
    const workspace=page.getByRole('navigation',{name:'PilotSuite',exact:true});
    await workspace.getByRole('button',{name:'3D-Brain',exact:true}).tap();
    await page.locator('.brain-cortex').first().waitFor();
    assert.equal(await page.locator('.brain-edge').count(),0);
    await page.getByLabel('Zone für Regelspuren').selectOption({value:data.native[0].anchor});
    await page.getByRole('button',{name:'Regelspuren lesen',exact:true}).tap();
    await page.getByText(/Native Brain Probe.*Pilot Native Brain Fixture.*Wirkung nicht belegt/).waitFor();
    const route=page.locator('.brain-drawing .brain-verified-route');
    await route.waitFor({state:'visible'});
    assert.equal(await page.locator('.brain-verified-live').count(),0,'historical read must not look live');
    const selectedEvidence=page.locator('.ps-run-evidence').first();
    await selectedEvidence.locator('summary').tap();await selectedEvidence.getByText('Laufbeleg bestätigt · Momentaufnahme.',{exact:true}).waitFor();
    await selectedEvidence.getByText('Bestätigte Home-Assistant-Regelspur',{exact:true}).waitFor();
    assert.equal(await selectedEvidence.getByText('Nicht bestätigt',{exact:true}).count(),2);
    assert.equal(await selectedEvidence.locator('dl').getByText(/action\/\d+/).count(),1);
    assert.equal(await page.locator('.brain-verified-live').count(),0,'evidence remains historical');
    await selectedEvidence.locator('summary').tap();assert.equal(await selectedEvidence.locator('dl').count(),0);
    console.log('PASS genuine native selected run evidence, exact revalidation and no live implication');
    await page.getByRole('button',{name:'Live beobachten',exact:true}).tap();
    await page.getByText(/Letzter bestätigter Lauf: Native Brain Probe/).waitFor();
    assert.equal(await page.locator('.brain-verified-live').count(),0,'initial poll must not replay old runs');
    child.stdin.write(JSON.stringify({operation:'native_brain_trigger'})+'\n');
    await page.locator('.brain-drawing .brain-verified-live .brain-verified-edge').waitFor({state:'visible'});
    const edge=page.locator('.brain-drawing .brain-verified-live .brain-verified-edge');
    const beforeTurn=await edge.getAttribute('d');
    assert.match(beforeTurn,/^M.+ L.+ M.+ L.+ L/,'draws a directed edge, not just a label');
    await page.getByRole('button',{name:'Rechts drehen',exact:true}).tap();
    assert.notEqual(await edge.getAttribute('d'),beforeTurn,'the edge rotates with the camera');
    await page.getByLabel('Zone für Regelspuren').selectOption({value:data.native[1].anchor});
    assert.equal(await route.count(),0,'switching zones must immediately clear visual evidence');
    await page.getByRole('button',{name:'Regelspuren lesen',exact:true}).tap();
    await page.getByText('Keine bestätigte Regelspur in den letzten 15 Minuten.').waitFor();
    const level=page.locator('.brain-panel');
    assert.equal(await level.getAttribute('data-brain-level'),'overview');
    const marker=page.locator('.native-brain-markers button[data-brain-key="'+data.native[0].anchor+'"]');
    // The preceding directed-edge rotation deliberately changes the camera.
    // A semantic key on an occluded marker is not a valid user interaction:
    // Playwright.press may silently address the stage instead. Find the
    // exact zone's visible spatial point through ordinary camera controls,
    // never expose a hidden marker or bypass the semantic zoom handler.
    assert.equal(await marker.count(),1);
    for(let i=0;i<24&&!await marker.isVisible();i++)
      await page.getByRole('button',{name:'Rechts drehen',exact:true}).tap();
    assert.ok(await marker.isVisible(),'exact native zone marker is visible after camera rotation');
    await marker.focus();
    assert.equal(await marker.evaluate(el=>el.getRootNode().activeElement===el),true,'semantic zoom targets the exact visible point');
    await marker.press('+');
    await page.locator('.brain-panel[data-brain-level="zone"]').waitFor();
    await page.getByText('Zonenkarte: native presence 0',{exact:true}).waitFor();
    console.log('PASS native spatial keyboard zoom into exact visible zone after camera rotation');
    await page.getByRole('button',{name:'Zone bedienen',exact:true}).waitFor();
    const brainIndex = page.locator('details.brain-index');
    assert.equal(await brainIndex.evaluate(el=>el.open),false,'the optional index is collapsed by default');
    await brainIndex.locator('summary').tap();
    await page.getByText(/Eingang · Native Brain Temperature/).waitFor();
    assert.equal(await page.locator('.brain-live-input-pulse').count(),0,'initial value cannot pulse');
    child.stdin.write(JSON.stringify({operation:'native_brain_sensor_only'})+'\n');
    const sensorPulse=page.locator('.brain-drawing .brain-live-input-pulse');
    await sensorPulse.waitFor({state:'visible'});
    assert.equal(await page.locator('.brain-drawing .brain-verified-live').count(),0,'sensor change cannot prove a rule');
    await sensorPulse.waitFor({state:'detached'});
    const tempRow=brainIndex.locator('.native-brain-list li').filter({
      has:page.getByRole('button',{name:/Eingang · Native Brain Temperature/}),
    });
    await tempRow.getByRole('button',{name:'Verlauf: Native Brain Temperature',exact:true}).tap();
    await page.locator('.brain-panel[data-brain-level="sensor"]').waitFor();
    await page.getByText(/19,75 °C · Letzte Datenaktualisierung:/).waitFor();
    await page.getByRole('img',{name:/Native Brain Temperature · Verlauf/}).waitFor();
    const curve=page.locator('.brain-native-history-curve');
    await curve.waitFor({state:'attached'});
    assert.equal((await curve.getAttribute('d')).match(/M/g).length,2,'Recorder gap splits the direct sensor curve');

    await page.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:/^native presence 0$/i}).tap();
    await page.locator('.brain-panel[data-brain-level="zone"]').waitFor();
    assert.equal(await page.getByRole('img',{name:/Native Brain Temperature · Verlauf/}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Live beobachten',exact:true}).getAttribute('aria-pressed'),'false');
    await page.getByRole('button',{name:'Regelspuren lesen',exact:true}).tap();
    await page.getByText(/Letzter bestätigter Lauf: Native Brain Probe/).waitFor();

    const chooseBrain=page.locator('.native-brain-list button').filter({hasText:/Pilot Native Brain Fixture/});
    const moreBrain=page.getByRole('button',{name:'Weitere Automationen',exact:true});
    for(let i=0;i<16&&!await chooseBrain.count();i++){
      if(await moreBrain.isDisabled())break;
      await moreBrain.tap();
    }
    await chooseBrain.tap();
    await page.locator('.brain-panel[data-brain-level="rule"]').waitFor();
    await page.getByText('Regelschritte 9–10 von 10',{exact:true}).waitFor();
    const actualStep=page.locator('[data-brain-list-step="branch:action/9"]')
      .filter({hasText:/Zweig · Regelschritt 10(?:\D|$)/});
    await actualStep.waitFor();
    await actualStep.locator('.brain-step-proof').filter({hasText:/^(Neu|Früher) bestätigt$/}).waitFor();
    const pairs=page.locator('.brain-drawing .brain-verified-edge');
    await pairs.first().waitFor({state:'attached'});
    assert.equal(await pairs.count(),2,'native proof highlights input and the actual step');
    await page.getByText(/Ziel · native light 0 · Ziel aus Regelspur/i).waitFor();
    assert.equal(await page.locator('.brain-drawing .brain-resolved-target').count(),1);

    await page.getByRole('button',{name:'Vorige Regelschritte',exact:true}).tap();
    await page.getByText('Regelschritte 1–8 von 10',{exact:true}).waitFor();
    await page.getByText('Der bestätigte Regelschritt liegt auf einer anderen Seite.',{exact:true}).waitFor();
    assert.equal(await pairs.count(),1,'off-page run must not illuminate an unrelated branch');
    await page.getByRole('button',{name:'Zum bestätigten Regelschritt',exact:true}).tap();
    await actualStep.waitFor();
    assert.equal(await pairs.count(),2,'navigation restores the exact run branch');


    // A selected automation is a semantic leaf: camera zoom never
    // discards the original rule/step evidence or its editor selection.
    // Use the explicit zone breadcrumb for the separate navigation action.
    await page.getByRole('button',{name:'Heranzoomen',exact:true}).tap();
    const closeGraph=await pairs.first().getAttribute('d');
    await page.getByRole('button',{name:'Herauszoomen',exact:true}).tap();
    assert.equal(await level.getAttribute('data-brain-level'),'rule');
    await page.getByText('Regelkarte: Pilot Native Brain Fixture',{exact:true}).waitFor();
    await actualStep.waitFor();
    assert.equal(await pairs.count(),2,'zoom does not discard the confirmed rule step');
    assert.notEqual(await pairs.first().getAttribute('d'),closeGraph,'zoom changes only the graph projection');
    await page.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:/^native presence 0$/i}).tap();
    await page.locator('.brain-panel[data-brain-level="zone"]').waitFor();
    await page.getByText('Zonenkarte: native presence 0',{exact:true}).waitFor();
    assert.equal(await chooseBrain.evaluate(el=>el.getRootNode().activeElement===el),true,'explicit zone return restores the selected rule entry');
    console.log('PASS native rule camera zoom preserves exact receipt; zone breadcrumb restores exact rule-entry focus');
    const findTime=page.getByRole('button',{name:'Weitere Automationen',exact:true});
    const chooseTime=page.locator('.native-brain-list button').filter({hasText:/Pilot Native Topology Fixture/});
    for(let i=0;i<16&&!await chooseTime.count();i++){
      if(await findTime.isDisabled())break;
      await findTime.tap();
    }
    await chooseTime.tap();
    await page.getByText(/Eingang · Uhrzeit/).waitFor();
    await page.getByText(/Eingang · Ereignis/).waitFor();
    assert.equal(await pairs.count(),0,'different automation cannot inherit verified highlight');
    assert.ok(await page.locator('.brain-drawing .brain-configured-edge').count()>=4);
    await page.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht'}).tap();
    await page.locator('.brain-panel[data-brain-level="overview"]').waitFor();
    assert.equal(await page.getByText('Sensorwerte und Verlauf',{exact:true}).count(),0,'no duplicate history entry');
    await page.locator('.native-brain-list').getByRole('button',{name:/^In native presence 1 zoomen$/i}).tap();
    await page.locator('.brain-panel[data-brain-level="zone"]').waitFor();
    assert.equal(await page.getByText(/Native Brain Temperature/).count(),0,'no prior-zone sensor after zoom');
    await page.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button',{name:'Gesamtübersicht'}).tap();

    await page.locator('.native-brain-list').getByRole('button',{name:/^native presence 0 bedienen$/i}).tap();
    await page.getByRole('heading',{name:/native light 0/i}).waitFor();
    assert.equal(await page.locator('.brain-cortex').count(),0);
    await workspace.getByRole('button',{name:'Styx · Zonenauskunft',exact:true}).tap();
    await page.getByLabel('Frage zur Zone').fill('Ist das Licht in keiner Testzone an?');
    await page.getByRole('button',{name:'Auskunft prüfen',exact:true}).tap();
    await page.getByText(/Kein Geräteauftrag/).waitFor();
    assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
    await page.locator('ps-zone-action').first().evaluate(panel=>{
      const original=panel.call.bind(panel);
      panel.call=(name,body)=>{
        if(name!=='brain_topology'||panel.nativeView!=='rules')return original(name,body);
        panel.call=original;
        return Promise.reject(Error('Transient topology fixture failure'));
      };
    });
    await workspace.getByRole('button',{name:'Habitus-Zonen',exact:true}).tap();
    await page.getByRole('button',{name:/^native presence 0/i}).first().tap();
    await page.getByRole('button',{name:'Automationen und Szenen dieser Zone',exact:true}).tap();
    await page.getByRole('heading',{name:'Automationen und Szenen',exact:true}).waitFor();
    await page.getByText('Regelstruktur derzeit nicht verfügbar. Szenen und vorhandene Helfer bleiben separat sichtbar.',{exact:true}).waitFor();
    assert.equal(await page.getByText('Keine Automationen für die Blockansicht dieser Zone bestätigt.',{exact:true}).count(),0);
    await page.getByRole('heading',{name:'Disposable Native Lux',exact:true}).waitFor();
    await page.getByRole('button',{name:'Szenenvorschau öffnen: Native Scene Fixture',exact:true}).waitFor();
    await page.getByRole('button',{name:'Regelstruktur erneut laden',exact:true}).tap();
    await page.getByRole('list',{name:'Ablauf: Fixture Editable YAML',exact:true}).waitFor();
    await page.getByRole('heading',{name:'Disposable Native Lux',exact:true}).waitFor();
    const captureSceneState=()=>page.locator('ps-zone-action').first().evaluate(panel=>
      panel.ha.states['scene.native_scene_fixture']?.last_changed);
    const beforeCompare=await captureSceneState();
    assert.ok(beforeCompare,'test scene exists before read-only comparison');
    const sceneCard=page.locator('section.ps-device-frame').filter({
      has:page.getByRole('heading',{name:'Native Scene Fixture',exact:true})
    });
    await sceneCard.getByText('Aktueller Soll-Ist-Abgleich',{exact:true}).tap();
    await sceneCard.getByText('Momentaufnahme: Ist → Szenenziel. Dieser Vergleich startet nichts und belegt nicht, ob die Ziele nach einem Start erreicht wurden.',{exact:true}).waitFor();
    assert.equal(await captureSceneState(),beforeCompare);
    await sceneCard.getByText('Aktueller Soll-Ist-Abgleich',{exact:true}).tap();
    sceneDiagnostic=true;
    try{
      await page.getByRole('button',{name:'Szenenvorschau öffnen: Native Scene Fixture',exact:true}).tap();
      await page.getByRole('button',{name:'Jetzt starten',exact:true}).tap();
      // The registry-only fixture leaf cannot establish the qualified
      // on/off observation. A real submission must not imply device effect.
      await sceneCard.getByText('Szenenaufruf übergeben. Gerätewirkung nicht bestätigt. Nachkontrolle nicht verfügbar.',{exact:true}).waitFor();
      assert.deepEqual(sceneWire,[{op:'preview',observe:true},{op:'confirm',previewProofMatches:true,samePreviewSocket:true}]);
      assert.deepEqual(sceneResults,[{op:'preview',success:true,available:'false',idPresent:false,proofPresent:true,targetsOne:true},
        {op:'confirm',success:true,submitted:true}]);
      assert.equal(await sceneCard.getByRole('button',{name:'Ergebnis prüfen',exact:true}).count(),0);
    }finally{
      sceneDiagnostic=false;sceneProof=null;scenePreviewSocket=null;
      const candidateStatuses=[
        'Szenenaufruf übergeben. Gerätewirkung nicht bestätigt.',
        'Szenenaufruf übergeben. Gerätewirkung nicht bestätigt. Nachkontrolle nicht verfügbar.',
        'Szenenaufruf übergeben. Gerätewirkung nicht bestätigt. Nachkontrolle nicht mehr im Zeitfenster möglich.',
        'Nachkontrolle nicht mehr aktuell. Gerätewirkung nicht bestätigt.',
        'Voriger Szenenaufruf bleibt unbestätigt. Kein automatischer Neuversuch.',
        'Auftrag nicht bestätigt. Kein automatischer Neuversuch.',
        'Szenenvorschau nicht bestätigt. Es wurde nichts gestartet.',
        'Zeitfenster für die Nachkontrolle abgelaufen. Gerätewirkung nicht bestätigt.'
      ];
      const shown=await sceneCard.getByRole('status').allTextContents();
      const known=shown.filter(text=>candidateStatuses.includes(text));
      console.log('SCENE_STATUS_DIAGNOSTIC',JSON.stringify({wire:sceneWire,results:sceneResults,
        knownStatus:known,unclassifiedStatusCount:shown.length-known.length,
        reviewButtonCount:await sceneCard.getByRole('button',{name:'Ergebnis prüfen',exact:true}).count()}));
    }
    await page.getByText('Native Lux fixture',{exact:true}).tap();
    const lux=page.getByRole('spinbutton',{name:/Vorhandene Lux-Grenze/});
    assert.equal(await lux.inputValue(),'40');
    await lux.fill('51');
    await page.getByRole('button',{name:'Lux-Grenze prüfen',exact:true}).tap();
    await page.getByRole('button',{name:'Jetzt bestätigen',exact:true}).tap();
    await page.getByText(/Helferwert aus Home Assistant bestätigt. Regel unverändert/).waitFor();
    await page.getByRole('heading',{name:'Automationseditor · native presence 0',exact:true}).waitFor();
    await page.getByRole('list',{name:'Ablauf: Fixture Shared Rule 1'}).waitFor();
    await page.getByText('Fixture Dashboard Lux',{exact:true}).tap();
    const shared=page.getByRole('spinbutton',{name:/Wert für Fixture Dashboard Lux in lx/});
    assert.equal(await shared.inputValue(),'45');
    await page.getByText(/Betroffene Regeln: Fixture Shared Rule 1, Fixture Shared Rule 2/).waitFor();
    await page.getByText('Betroffene Habitus-Zonen: native presence 0, native presence 1.',{exact:true}).waitFor();
    await shared.fill('55');
    await page.getByRole('button',{name:'Änderung prüfen',exact:true}).tap();
    await page.getByText(/45 → 55 lx · Fixture Shared Rule 1, Fixture Shared Rule 2/).waitFor();
    await page.getByRole('button',{name:'Wert speichern',exact:true}).tap();
    await page.getByText('Gespeichert und aus Home Assistant bestätigt: 55 lx. Regel unverändert.',{exact:true}).waitFor();
    const thresholdAudit=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Missing shared threshold audit')),5000);
      readline.createInterface({input:child.stdout}).on('line',line=>{
        if(!line.startsWith('PILOTSUITE_PROTOCOL:'))return;
        const payload=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));
        if(payload.threshold_audit){clearTimeout(timer);resolve(payload);}
      });
      child.stdin.write('{"operation":"dashboard_threshold_audit"}\n');
    });
    assert.equal(Number(thresholdAudit.value),55);
    assert.deepEqual(thresholdAudit.before,[]);
    assert.deepEqual(thresholdAudit.after,['dashboard-lux-0','dashboard-lux-1']);
    await page.getByText('Fixture Dashboard Toggle',{exact:true}).tap();
    const toggle=page.getByRole('combobox',{name:/Zustand für Fixture Dashboard Toggle/});
    assert.equal(await toggle.inputValue(),'0');
    await toggle.selectOption({label:'Ein'});
    const toggleCard=page.locator('.zone-rule-card').filter({has:page.getByRole('heading',{name:'Fixture Toggle Rule',exact:true})});
    await toggleCard.getByRole('button',{name:'Änderung prüfen',exact:true}).tap();
    await page.getByText(/Aus → Ein · Fixture Toggle Rule/).waitFor();
    await page.getByRole('button',{name:'Wert speichern',exact:true}).tap();
    await page.getByText('Gespeichert und aus Home Assistant bestätigt: Ein. Regel unverändert.',{exact:true}).waitFor();
    const toggleAudit=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Missing toggle audit')),5000);
      readline.createInterface({input:child.stdout}).on('line',line=>{
        if(!line.startsWith('PILOTSUITE_PROTOCOL:'))return;
        const payload=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));
        if(payload.toggle_audit){clearTimeout(timer);resolve(payload);}
      });
      child.stdin.write('{"operation":"dashboard_toggle_audit"}\n');
    });
    assert.equal(toggleAudit.value,'on');
    assert.equal(toggleAudit.runs,1);

    const yamlCard=page.locator('.zone-rule-card').filter({has:page.getByRole('heading',{
      name:/^(Fixture Editable YAML|Fixture Changed In Native Editor)$/
    })});
    await yamlCard.getByText('Erweitert: YAML',{exact:true}).tap();
    const yamlDraft=yamlCard.getByRole('textbox',{name:/YAML der Originalregel/});
    const original=await yamlDraft.inputValue();
    const checkYaml=yamlCard.getByRole('button',{name:'YAML prüfen',exact:true});
    const saveYaml=yamlCard.getByRole('button',{name:'Geprüfte Regel speichern',exact:true});
    assert.equal(await yamlCard.locator('.zone-rule-chain').isVisible(),false);
    if(sidebarMode){
      const inMemoryDraft=original+'\n# Browser navigation draft marker';
      await yamlDraft.fill(inMemoryDraft);
      await page.evaluate(()=>history.back());
      await yamlDraft.waitFor({state:'detached'});
      await page.evaluate(()=>history.forward());
      await yamlDraft.waitFor();
      assert.equal(await yamlDraft.inputValue(),inMemoryDraft);
      assert.equal(await saveYaml.count(),0,'returning never restores a save proof');
      assert.ok(!(await page.evaluate(()=>JSON.stringify(history.state))).includes('Browser navigation draft marker'));
      await yamlCard.getByText('YAML-Entwurf wieder geöffnet. Prüfe ihn vor dem Speichern erneut.',{exact:true}).waitFor();
      console.log('PASS native Back and Forward retain the unsaved YAML only in memory and require fresh validation');
    }
    await yamlDraft.fill('alias: [\n');
    await checkYaml.tap();
    await yamlCard.getByText(/YAML-Syntax ungültig/).waitFor();
    assert.equal(await saveYaml.count(),0,'invalid syntax never offers save');
    await yamlDraft.fill("alias: Fixture Invalid Kind\ntriggers:\n  - trigger: deliberately_unregistered_trigger\nactions: []\n");
    await checkYaml.tap();
    await yamlCard.getByText(/Home Assistant lehnt die Automationsstruktur ab/).waitFor();
    assert.equal(await saveYaml.count(),0,'valid YAML with invalid automation never offers save');
    await yamlDraft.fill(original.replace('Fixture Editable YAML','This Stale Draft Must Not Win'));
    await checkYaml.tap();
    await saveYaml.waitFor();
    await page.locator('ps-zone-action').first().evaluate(async panel=>{
      const path='config/automation/config/pilot_fixture_yaml_rule';
      const original=await panel.ha.callApi('GET',path);
      await panel.ha.callApi('POST',path,{...original,alias:'Fixture Changed In Native Editor'});
    });
    if(sidebarMode){
      for(let attempt=0;attempt<2;attempt++){
        await page.evaluate(()=>history.back());
        await yamlDraft.waitFor({state:'detached'});
        await page.evaluate(()=>history.forward());
        await yamlDraft.waitFor();
        await yamlCard.getByText('Die Originalregel ist inzwischen geändert. Dein Entwurf bleibt sichtbar, kann aber nicht gespeichert werden.',{exact:true}).waitFor();
        assert.equal(await saveYaml.count(),0);
      }
      console.log('PASS repeated native history restores an older draft without making it eligible to overwrite the revised original');
    }else{
      await saveYaml.tap();
      await yamlCard.getByText('Die Originalregel wurde inzwischen geändert. Neu laden.',{exact:true}).waitFor();
    }
    const reloadYaml=yamlCard.getByRole('button',{name:'Originalregel neu laden',exact:true});
    const discardYaml=yamlCard.getByRole('button',{name:'Entwurf verwerfen und Originalregel neu laden',exact:true});
    await reloadYaml.tap();
    await discardYaml.waitFor();
    assert.match(await yamlDraft.inputValue(),/This Stale Draft Must Not Win/);
    await discardYaml.tap();
    await yamlCard.getByText('Aktuelle Originalregel geladen.',{exact:true}).waitFor();
    const refreshed=await yamlDraft.inputValue();
    assert.match(refreshed,/Fixture Changed In Native Editor/);
    await yamlDraft.fill(refreshed.replace('Fixture Changed In Native Editor','Fixture Edited In PilotSuite'));
    await checkYaml.tap();
    await page.locator('ps-zone-action').first().evaluate(panel=>{
      const original=panel.call.bind(panel);
      const gate=new Promise(resolve=>{panel.fixtureReleaseYamlSave=resolve;});
      panel.fixtureYamlSaveCount=0;
      panel.fixtureRestoreYamlCall=()=>{panel.call=original;};
      panel.call=async(name,body,...options)=>{
        if(name!=='automation_yaml'||body?.operation!=='save')return original(name,body,...options);
        panel.fixtureYamlSaveCount++;
        const reply=await original(name,body,...options);
        await gate;
        return reply;
      };
    });
    await saveYaml.tap();
    await yamlCard.getByText('Originalregel wird gespeichert …',{exact:true}).waitFor();
    await yamlCard.getByText('Erweitert: YAML',{exact:true}).tap();
    await yamlDraft.waitFor({state:'hidden'});
    await page.locator('ps-zone-action').first().evaluate(panel=>panel.fixtureReleaseYamlSave());
    await yamlCard.getByText('Originalregel gespeichert, zurückgelesen und neu geladen.',{exact:true}).waitFor();
    await yamlCard.getByText('Erweitert: YAML',{exact:true}).tap();
    assert.match(await yamlDraft.inputValue(),/Fixture Edited In PilotSuite/,'closed editor must keep save readback');
    assert.equal(await page.locator('ps-zone-action').first().evaluate(panel=>{
      panel.fixtureRestoreYamlCall();
      return panel.fixtureYamlSaveCount;
    }),1);
    await yamlCard.getByRole('button',{name:'Zurück zur aktualisierten Blockansicht',exact:true}).tap();
    await page.getByRole('list',{name:'Ablauf: Fixture Edited In PilotSuite',exact:true}).waitFor();



    assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
    await page.getByRole('button',{name:'Andere Zone wählen',exact:true}).tap();
    await page.getByRole('list',{name:'Habitus-Zonen',exact:true}).getByRole('button',{name:/^native presence 1(?:\s|$)/i}).tap();
    await page.getByText('Keine bestehenden Grenzwert-Helfer sind einer Automation eindeutig zugeordnet.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('heading',{name:'Disposable Native Lux',exact:true}).count(),0);
    await page.getByRole('button',{name:'Szene starten: Native Other Scene Fixture',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Szenenvorschau öffnen: Native Scene Fixture',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Szene starten: Native Room Scene Fixture',exact:true}).count(),0);
    await workspace.getByRole('button',{name:'Einstellungen',exact:true}).tap();
    await page.getByRole('heading',{name:'Einstellungen',exact:true}).waitFor();
    const settingsZones=page.getByRole('list',{name:'Habitus-Zonen',exact:true});
    const settingsSwitch=page.getByRole('button',{name:'Andere Zone einstellen',exact:true});
    await settingsZones.or(settingsSwitch).first().waitFor();
    if(await settingsSwitch.isVisible())await settingsSwitch.tap();
    await settingsZones.waitFor();
    const adminAppsLink=page.getByRole('link',{name:'App-Verwaltung in Home Assistant öffnen',exact:true});
    assert.equal(await adminAppsLink.count(),0,'Core without Supervisor has no app-management link');
    if(sidebarMode){
      const host=page.locator('ps-zone-action').first();
      await host.evaluate(async el=>{
        const current=el.ha;
        el.fixtureOriginalHass=current;
        el.ha={...current,config:{...current.config,components:[...current.config.components,'hassio']}};
        await el.showNativeSettings(null);
      });
      assert.equal(await adminAppsLink.getAttribute('href'),'/config/apps/installed');
      await host.evaluate(async el=>{
        el.ha=el.fixtureOriginalHass;delete el.fixtureOriginalHass;
        await el.showNativeSettings(null);
      });
      await adminAppsLink.waitFor({state:'detached'});
      console.log('PASS isolated native settings render a stock app-administration link only with Supervisor capability');
    }
    const fixturePresence=async (value)=>new Promise((resolve,reject)=>{
      const watcher=readline.createInterface({input:child.stdout});
      const timer=setTimeout(()=>{watcher.close();reject(Error('Missing scoped presence observation'));},5000);
      watcher.on('line',line=>{
        if(!line.startsWith('PILOTSUITE_PROTOCOL:'))return;
        if(JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length)).native_workspace_presence!==value)return;
        clearTimeout(timer);watcher.close();resolve();
      });
      child.stdin.write(JSON.stringify({operation:'native_workspace_presence',value})+'\n');
    });
    await fixturePresence('unknown');
    await settingsZones.getByRole('button',{name:/^native presence 0(?:\s|$)/i}).tap();
    const settingsScope=page.getByRole('region',{name:'Lichtautomatik · native presence 0',exact:true});
    await settingsScope.getByText('Anwesenheit nicht bestätigt. Die Licht-Einstellungen bleiben vorläufig gesperrt.',{exact:true}).waitFor();
    assert.equal(await settingsScope.locator('ps-zone-action,[data-ps-light-preference]').count(),0);
    await fixturePresence('on');
    assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
    await workspace.getByRole('button',{name:'Habitus-Zonen',exact:true}).tap();
    await page.getByRole('heading',{name:/native light 0/i}).waitFor();
    await page.getByRole('button',{name:'Einschalten',exact:true}).tap();
    await page.getByRole('button',{name:'Ausschalten',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Jetzt bestätigen'}).count(),0);
    const audit=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Light receipt timeout')),10000);
      readline.createInterface({input:child.stdout}).on('line',line=>{
        if(!line.startsWith('PILOTSUITE_PROTOCOL:'))return;
        const receipt=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));
        if('native_light_calls' in receipt){clearTimeout(timer);resolve(receipt);}
      });
      child.stdin.write('{"operation":"native_light_audit"}\n');
    });
    assert.deepEqual(audit,{native_light_calls:1,matching_readback:true});
    await page.getByRole('button',{name:'Diese Zone im Brain',exact:true}).tap();
    await page.locator('.brain-panel[data-brain-level="zone"]').waitFor();
    await page.getByRole('button',{name:'Zone bedienen',exact:true}).tap();
    await page.getByRole('heading',{name:/native light 0/i}).waitFor();
    for(const caption of ['Zone ein','Alle Lichter aus']){
      await page.getByRole('button',{name:caption,exact:true}).tap();
      await page.getByRole('button',{name:caption+' bestätigen',exact:true}).tap();
      await page.getByText('Skriptaufruf übergeben. Gerätewirkung nicht bestätigt.',{exact:true}).last().waitFor();
    }
    for(const result of [
      'Akzentlicht-Szene angefordert. Lichtzustand nicht bestätigt.',
      'Leuchten nicht rechtzeitig erreichbar. Die Akzentlicht-Szene wurde nicht angefordert.',
    ]){
      await page.getByRole('button',{name:'Akzentlicht ein',exact:true}).tap();
      const sent=Date.now();
      await page.getByRole('button',{name:'Akzentlicht ein bestätigen',exact:true}).tap();
      await page.getByText(result,{exact:true}).waitFor({timeout:25000});
      if(result.startsWith('Leuchten nicht rechtzeitig'))assert.ok(Date.now()-sent>=13000,
        'Confirmed hardware-wait timeout can arrive after the ordinary request deadline');
    }
    const soundCloud=page.locator('[data-ps-soundcloud]');
    await soundCloud.getByText('Sonos spielt',{exact:true}).waitFor();
    const switchOff=soundCloud.getByText('Gemeinsamer SoundCloud-Schalter · kann Wiedergabe in anderen Zonen beeinflussen · Schalterstatus: Aus',{exact:true});
    assert.equal(await switchOff.isVisible(),false,'switch details are collapsed by default');
    await soundCloud.getByText('Wiedergabedetails',{exact:true}).click();
    await switchOff.waitFor();
    await page.getByRole('button',{name:'SoundCloud starten',exact:true}).tap();
    await page.getByRole('button',{name:'SoundCloud starten bestätigen',exact:true}).tap();
    await page.getByRole('button',{name:'SoundCloud beenden',exact:true}).waitFor();
    await soundCloud.getByText('Gemeinsamer SoundCloud-Schalter · kann Wiedergabe in anderen Zonen beeinflussen · Schalterstatus: Ein',{exact:true}).waitFor();
    await soundCloud.getByText('Sonos spielt',{exact:true}).waitFor();
    for(const name of ['Fixture Subroom One','Fixture Subroom Two']){
      await page.getByRole('button',{name,exact:true}).tap();
      await page.getByRole('heading',{name,exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Zone ein',exact:true}).count(),0);
      assert.equal(await page.getByRole('button',{name:/^SoundCloud (starten|beenden)$/}).count(),0);
      const button=page.getByRole('button',{name:'Akzentlicht ein',exact:true});
      await button.tap();
      assert.equal(await button.count(),1);
      await page.getByRole('button',{name:'Akzentlicht ein bestätigen',exact:true}).tap();
      await page.getByText('Akzentlicht-Szene angefordert. Lichtzustand nicht bestätigt.',{exact:true}).waitFor();
      await page.getByRole('button',{name:/^Zur ganzen Zone: /}).tap();
      await page.getByRole('heading',{name:/native light 0/i}).waitFor();
    }
    const zoneAudit=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Missing Core zone-button audit')),5000);
      readline.createInterface({input:child.stdout}).on('line',line=>{
        if(!line.startsWith('PILOTSUITE_PROTOCOL:'))return;
        const payload=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));
        if(payload.buttons){clearTimeout(timer);resolve(payload.buttons);}
      });
      child.stdin.write('{"operation":"native_zone_button_audit"}\n');
    });
    assert.deepEqual(zoneAudit,[['start','native_zone_00'],['lights_off','native_zone_00'],['accent','native_zone_00'],['accent','first'],['accent','second']]);

    const directZoneMenu=page.locator('[data-ps-native-zone-nav] summary');
    if(await directZoneMenu.isVisible()){
      await directZoneMenu.tap();
      await page.getByRole('navigation',{name:'Direkt zur Habitus-Zone'}).getByRole('button',{name:/native presence 1$/i}).tap();
    }else{
      await page.getByText('Habitus-Zonen wechseln',{exact:true}).tap();
      await page.getByRole('navigation',{name:'Andere Habitus-Zone öffnen'}).getByRole('button',{name:/native presence 1$/i}).tap();
    }
    await page.getByRole('heading',{name:/native light 1$/i}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Alle Lichter aus',exact:true}).count(),0);
    await page.getByRole('button',{name:'SoundCloud beenden',exact:true}).tap();
    await page.getByRole('button',{name:'SoundCloud beenden bestätigen',exact:true}).tap();
    await page.getByRole('button',{name:'SoundCloud starten',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Akzentlicht ein',exact:true}).count(),0);
    assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
    await page.getByRole('button',{name:'Alle Zonen',exact:true}).tap();
    await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
    assert.deepEqual(secondLogins,[],'the native views reuse the real Home Assistant session without launching another login');
    const entryMode=sidebarMode?'visible admin PilotSuite entry without a second login':'hidden compatibility entry';
    console.log('PASS: genuine isolated HA login, '+entryMode+', mobile same-panel Brain with live confirmed rule edge, semantic overview, zone and rule levels with exact branch evidence and independent sensor pulse and direct sensor details, native scene request, literal zone action dispatch, rendered target evidence, cross-zone controls and in-place native YAML validation, revision checks and reload, Recorder with a data gap, Styx, settings, zone switching and one inert light command with exact Core readback');
  }finally{
    await browser?.close();
    if(child.exitCode===null){
      child.stdin.end('{"operation":"stop"}\n');
      await Promise.race([new Promise(resolve=>child.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,3000))]);
      if(child.exitCode===null)child.kill();
    }
  }
})().catch(err=>{console.error(err.stack||err.message);process.exitCode=1;});
