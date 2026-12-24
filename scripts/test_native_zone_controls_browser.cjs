// Actual native panel JS with an isolated, in-browser HA frontend fixture.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium, webkit, devices} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

async function main() {
  const isWebKit=process.env.PILOTSUITE_BROWSER_ENGINE==='webkit';
  const browser = await (isWebKit?webkit:chromium).launch({executablePath:isWebKit?process.env.PILOTSUITE_WEBKIT_PATH:process.env.PILOTSUITE_CHROMIUM});
  try {
    const profiles=[['Desktop', {viewport:{width:1440,height:960}}], ['iPhone 13', devices['iPhone 13']]];
    const selected=process.env.PILOTSUITE_VIEWPORT;
    if(selected&&!profiles.some(([name])=>name===selected))throw Error('Unknown fixture viewport');
    for (const [label, opts] of profiles.filter(([name])=>!selected||name===selected)) {
      const page = await browser.newPage(opts);
      page.setDefaultTimeout(5000);
      let habitusImports=0;
      await page.route('**/*', route=>{
        const url=new URL(route.request().url());
        if(url.origin!=='http://pilot-fixture.test')return route.abort();
        if(url.pathname==='/native-panel')return route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
        if(url.pathname==='/habitus-native-preview-v1.js'){
          habitusImports++;
          return route.fulfill({contentType:'application/javascript',path:path.join(__dirname,'..','custom_components','pilotsuite_single_action','habitus_native_preview.js')});
        }
        return route.abort();
      });
      await page.goto('http://pilot-fixture.test/native-panel');
      await page.addScriptTag({path:path.join(__dirname,'..','custom_components','pilotsuite_single_action','zone.js')});
      await page.evaluate(() => {
        const zones=Array.from({length:13},(_,i)=>({anchor:`binary_sensor.test_zone_${i}`,name:`Testzone ${i+1}`,state:i%2?'off':'on'}));
        const connection=Object.assign(new EventTarget(),{connected:true});
        const log=[];
        const states=new Map();
        const proofs=new Map();
        const helper='input_number.fixture_minutes';
        const percent='input_number.fixture_target_percent';
        let percentGranted=false;
        window.fixture={connection,log,sceneSubmissions:0,failSceneOnce:false,sceneRevision:2,hideOriginalScene:false};
        let dimmed=false;
        const temperature=i=>i===0?'sensor.summary_temperature':`sensor.zone_temperature_${i}`;
        const coverage=i=>`sensor.zone_coverage_${i}`;
        const observed=Object.fromEntries(zones.flatMap((zone,i)=>[
          [zone.anchor,{state:zone.state}],[`light.fixture_${i}`,{state:'off'}],
          [temperature(i),{state:String(20+i),attributes:{device_class:'temperature',unit_of_measurement:'°C'}}],
          [coverage(i),{state:String(40+i),attributes:{unit_of_measurement:'%'}}],
        ]));
        observed['switch.test_outlet']={state:'off'};
        observed['vacuum.fixture']={state:'docked',attributes:{},last_changed:'initial'};
        observed['input_boolean.test_dynamic_0']={state:'on'};
        // Real Home Assistant states carry their own exact entity ID.
        const updateState=(id,row)=>observed[id]={entity_id:id,attributes:{},...row};
        for(const [id,row] of Object.entries(observed))updateState(id,row);
        const hass={connection,states:observed,user:{id:'fixture',is_admin:true},panels:{pilot:{component_name:'app',
          config:{addon:'0d79c5e8_pilotsuite'},url_path:'0d79c5e8_pilotsuite'}},async callWS(req) {
          const op=req.type.split('/').pop();log.push([op,req.anchor??null,req.entity??null]);
          if(op==='workspace'&&!req.anchor)return {zones};
          if(op==='review_grants'){
            assertFixture(JSON.stringify(req.anchors)===JSON.stringify([zones[0].anchor,zones[1].anchor]));
            return {proof:'fixture-batch',rows:zones.slice(0,2).map((z,j)=>({anchor:z.anchor,zone:z.name,
              entity:`light.fixture_${j}`,name:`Leuchte ${j+1}`,action:'turn_on',existing:j===0}))};
          }
          if(op==='confirm_grants'){
            assertFixture(req.proof==='fixture-batch');return {status:'granted',actions:1};
          }
          if(op==='change'){
            assertFixture(req.operation==='grant'&&req.user_id==='fixture'&&req.zone_id===zones[0].anchor&&
              req.member_id===percent&&req.binding_revision==='percent-r1'&&req.registry_id==='registry-percent'&&req.action==='set_percent');
            percentGranted=true;return {grant_epoch:1};
          }
          if(op==='confirm'){
            assertFixture(proofs.has(req.proof)); const entity=proofs.get(req.proof);proofs.delete(req.proof);
            if(req.proof==='fixture-light-undo'){
              if(window.fixture.undoMode==='stale')throw Object.assign(Error('stale'),{code:'refused'});
              if(window.fixture.undoMode==='lost')throw Error('missing response');
              states.set(entity,'off');updateState(entity,{state:'off'});
              return {status:'submitted',context:'fixture-off'};
            }
            if(req.proof==='fixture-dim'){
              assertFixture(entity==='light.fixture_2'&&!dimmed);dimmed=true;
              updateState(entity,{state:'on',attributes:{brightness:153}});
              return {status:'submitted',context:'fixture-dimmed',amount:60};
            }
            if(entity.startsWith('scene.')){
              window.fixture.sceneSubmissions++;
              return {status:'submitted',context:'fixture-scene'};
            }
            if(entity===helper){states.set(helper,'9');return {status:'submitted',context:'fixture-helper',amount:9};}
            if(entity===percent){states.set(percent,'55');return {status:'submitted',context:'fixture-percent',amount:55};}
            if(window.fixture.holdEnd&&entity.startsWith('script.')){
              return await new Promise(resolve=>{window.fixture.releaseEnd=()=>resolve({status:'submitted',context:'held-script'});});
            }
            if(entity==='light.fixture_10')throw Object.assign(Error('revoked'),{code:'refused'});
            states.set(entity,'on');
            updateState(entity,{state:'on',...(entity==='light.fixture_2'?{attributes:{brightness:128}}:{})});
            return {status:'submitted',context:entity==='light.fixture_11'?'wrong-context':'fixture-on',
              ...(window.fixture.undoMode&&entity==='light.fixture_0'?{undo_candidate:'a'.repeat(32)}:{})};
          }
          const i=zones.findIndex(row=>row.anchor===req.anchor);
          assertFixture(i>=0);
          const entity=`light.fixture_${i}`,name=`Leuchte ${i+1}`;
          if(op==='light_undo_preview'){
            assertFixture(i===0&&req.entity===entity&&req.candidate==='a'.repeat(32));
            if(window.fixture.undoMode==='denied')throw Object.assign(Error('denied'),{code:'unavailable'});
            proofs.set('fixture-light-undo',entity);
            return {proof:'fixture-light-undo',action:'turn_off',seconds:10};
          }
          if(op==='workspace'){
            updateState('sensor.room_fixture',{state:i===12?'unavailable':String(40+i),attributes:{device_class:'illuminance',unit_of_measurement:'lx'}});
            updateState('input_boolean.test_dynamic_'+i,{state:i===12?'off':'on'});
            return {zone:zones[i].name,
              ...(i===1?{habitus_preview:{schema:'pilotsuite/habitus-preview/1',anchor:zones[i].anchor,actor:'fixture',
                authorized:true,revision:'fixture-preview-v1',preview:{status:'preview',apply_supported:false,definition:{
                  triggers:[{trigger:'state',entity_id:zones[i].anchor,from:'off',to:'on'}],conditions:[],
                  actions:[{action:'light.turn_on',target:{entity_id:['light.fixture_1','light.fixture_second_1']}}],
                }}}}:{}),members:[{entity,name},...(i===0?[{entity:helper,name:'Test-Nachlauf'},
            {entity:percent,name:'Test-Ausleuchtungsziel'},
            {entity:'switch.test_outlet',name:'Test-Steckdose'}]:[])],
            vacuums:i===0?[{entity:'vacuum.fixture',name:'Test-Sauger',state:'docked',revision:'vacuum-r1',
              actions:['start','return_to_base']}]:[],
            scenes:i===0?[{entity:'scene.fixture',name:'Test-Lichtszene',revision:'scene-r1',targets:2},
             ...(window.fixture.hideOriginalScene?[]:[{entity:'scene.existing',
               name:window.fixture.sceneRevision===2?'Vorhandene Szene':'Aktualisierte Szene',
               revision:'scene-r'+window.fixture.sceneRevision,from_dashboard:true,view:'zone0'}]),
             {entity:'scene.existing',name:'Vorhandene Szene',revision:'scene-r3',from_dashboard:true,view:'testzone-bad'}]:[],
            subrooms:i===0?[{path:'testzone-bad',name:'Test-Teilraum',entities:['light.fixture_0','sensor.room_fixture']}]:[],
            lighting_preferences:{dynamic:{entity:'input_boolean.test_dynamic_'+i,state:i===12?'off':'on'},mood:null},
            sensors:{items:[{entity:'sensor.room_fixture',name:'Zonensensor '+(i+1),state:i===12?'unavailable':String(40+i),unit:'lx'},
              ...(i===0?[{entity:'sensor.summary_temperature',name:'Schon in der Übersicht',state:'20',unit:'°C'}]:[])],truncated:false},
            readings:[{entity:temperature(i),kind:'temperature',value:20+i,unit:'°C',name:'Fixture-Temperatur'},
              {entity:coverage(i),kind:'coverage',value:40+i,unit:'%',name:'Fixture-Ausleuchtung'}]};
          }
          if(op==='end_status')return i===12?{available:false,review_candidates:[{name:'Alte Abschaltregel'}]}:{available:true};
          if(op==='end_preview'){
            assertFixture(i!==12);
            const proof=`demo-end-${i}-${log.length}`;proofs.set(proof,`script.shutdown_${i}`);
            return {proof,entity:`script.shutdown_${i}`,name:`Abschaltregel ${i+1}`};
          }
          if(op==='vacuum'){
            assertFixture(i===0&&req.entity==='vacuum.fixture'&&req.revision==='vacuum-r1'&&req.action==='return_to_base'&&req.expected_state==='paused');
            return {status:'submitted'};
          }
          if(op==='scene_difference'){
            assertFixture(req.entity==='scene.fixture'&&req.revision==='scene-r1');
            return {entity:req.entity,revision:window.fixture.staleDifference?'foreign-revision':req.revision,rows:[
              {name:'Test-Deckenlicht',status:'changed',current:{state:'on',brightness:128},target:{state:'off'}},
              {name:'Test-Retrolampe',status:'unchanged',current:{state:'on',brightness:89},target:{state:'on',brightness:89}},
              {name:'Test-unbekannt',status:'unknown',current:null,target:{}},
            ]};
          }
          if(op==='scene_preview'){
            assertFixture(i===0&&req.entity==='scene.fixture'&&req.revision==='scene-r1');
            const proof='fixture-scene-'+log.length;proofs.set(proof,req.entity);
            return {proof,targets:2,name:'Test-Lichtszene'};
          }
          if(op==='scene_existing'){
            assertFixture(i===0&&req.entity==='scene.existing'&&req.view==='zone0');
            if(req.revision!=='scene-r'+window.fixture.sceneRevision)
              throw Object.assign(Error('scene changed'),{code:'changed'});
            if(!req.execute)return {name:window.fixture.sceneRevision===2?'Vorhandene Szene':'Aktualisierte Szene'};
            window.fixture.sceneSubmissions++;
            if(window.fixture.failSceneOnce){
              window.fixture.failSceneOnce=false;
              throw Object.assign(Error('unknown result'),{code:'unconfirmed'});
            }
            return {status:'submitted'};
          }
          if(req.entity==='switch.test_outlet'){
            assertFixture(i===0&&op==='inspect');
            return {entity:req.entity,name:'Test-Steckdose',zone:zones[i].name,value:'off',
              revision:'outlet-r1',reported:'outlet-time',actions:[]};
          }
          if(req.entity===helper){
            assertFixture(i===0);
            if(op==='inspect')return {entity:helper,name:'Test-Nachlauf',zone:zones[i].name,value:states.get(helper)??'5',
              revision:'helper-r1',reported:'helper-time',parameter:'set_minutes',bounds:[1,15,1],
              context:states.has(helper)?'fixture-helper':'before-helper',rule_parameter:{entity:'automation.fixture_0',label:'Test-Regel'}};
            assertFixture(op==='parameter'&&req.action==='set_minutes'&&req.revision==='helper-r1'&&req.amount===9);
            const proof='helper-preview';proofs.set(proof,helper);return {proof};
          }
          if(req.entity===percent){
            assertFixture(i===0);
            if(op==='inspect')return {entity:percent,name:'Test-Ausleuchtungsziel',zone:zones[i].name,value:states.get(percent)??'40',
              revision:'percent-r1',reported:'percent-time',registry_id:'registry-percent',unit:'%',bounds:[0,100,5],
              ...(percentGranted?{parameter:'set_percent'}:{review_parameter:{action:'set_percent',rule:'Test-Regel'}}),
              context:states.has(percent)?'fixture-percent':'before-percent',rule_parameter:{entity:'automation.fixture_0',label:'Test-Regel'}};
            assertFixture(op==='parameter'&&req.action==='set_percent'&&req.revision==='percent-r1'&&req.amount===55);
            const proof='percent-preview';proofs.set(proof,percent);return {proof};
          }
          assertFixture(req.entity===entity);
          if(op==='parameter'){
            assertFixture(i===2&&req.action==='set_brightness'&&req.revision==='r1'&&req.amount===60&&states.get(entity)==='on');
            proofs.set('fixture-dim',entity);return {proof:'fixture-dim'};
          }
          if(op==='preview'){
            assertFixture(req.action==='turn_on'&&req.revision==='r1');
            const proof=`demo-${i}-${log.length}`;proofs.set(proof,entity);return {proof};
          }
          if(op==='inspect'){
            const value=states.get(entity)??'off';
            return {entity,name,zone:zones[i].name,value,revision:'r1',reported:'fixture-time',aggregate:i===1,
              context:i===2&&dimmed?'fixture-dimmed':`fixture-${value}`,action:i===12?null:value==='on'?'turn_off':'turn_on',
              ...(i===2&&value==='on'?{brightness:dimmed?153:128,parameter:'set_brightness',bounds:[1,100,1]}:{})};
          }
          throw Error('unexpected command');
        }};
        window.fixture.vacuumState=(state,attributes={})=>{
          updateState('vacuum.fixture',{state,attributes,last_changed:String(Date.now())});
          document.querySelector('ps-zone-action').hass=hass;
        };
        window.fixture.resetUndo=mode=>{
          window.fixture.undoMode=mode;const entity='light.fixture_0';
          states.set(entity,'off');updateState(entity,{state:'off'});
        };
        function assertFixture(v){if(!v)throw Error('wrong fixture binding')}
        document.querySelector('ps-zone-action').hass=hass;
      });
      const url=page.url();
      assert.equal(await page.getByRole('link',{name:/PilotSuite-Add-on separat öffnen/}).getAttribute('href'),'/0d79c5e8_pilotsuite');
      await page.getByRole('button',{name:/^Testzone 1(?:\s|$)/}).click();
      await page.getByText('Habitus-Zonen wechseln',{exact:true}).click();
      assert.equal(await page.getByRole('region',{name:'Habitus-Regelvorschlag'}).count(),0);
      assert.equal(habitusImports,0);
      await page.getByRole('navigation',{name:'Andere Habitus-Zone öffnen'}).getByRole('button',{name:'Testzone 2',exact:true}).click();
      await page.getByText('Ungespeichert · reine Vorschau',{exact:true}).waitFor();
      assert.equal(habitusImports,1);
      assert.equal(await page.getByRole('region',{name:'Habitus-Regelvorschlag'}).getByRole('button').count(),0);
      await page.getByRole('heading',{name:'Testzone 2',exact:true}).waitFor();
      assert.equal(page.url(),url,'changing zone stays inside the same native panel');
      assert.equal(page.context().pages().length,1,'no separate window or panel is opened');
      await page.getByRole('button',{name:'Alle Zonen',exact:true}).click();
      for (let i=0;i<13;i++) {
        await page.getByRole('button',{name:new RegExp(`^Testzone ${i+1}(?:\\s|$)`)}).click();
        await page.getByText(`${20+i} °C`,{exact:true}).waitFor();
        await page.getByText('Ausleuchtungsgrad · Ist',{exact:true}).waitFor();
        await page.getByText(`${40+i} %`,{exact:true}).waitFor();
        if(i===0){
          await page.getByRole('heading',{name:'Schalter und Steckdosen',exact:true}).waitFor();
          await page.getByText('Test-Steckdose',{exact:true}).waitFor();
        }
        const nav=page.getByRole('navigation',{name:'PilotSuite',exact:true});
        await page.getByRole('button',{name:'Einstellungen dieser Zone',exact:true}).click();
        await page.getByText(`Dynamische Lichtregelung · ${i===12?'Aus':'Ein'}`,{exact:true}).waitFor();
        await page.getByText('Stimmungslicht: kein aktuell bestätigter Helfer.',{exact:true}).waitFor();
        await nav.getByRole('button',{name:'Habitus-Zonen',exact:true}).click();
        assert.equal(page.url(),url,'settings and the selected zone stay in one panel');
        // Sensor details now auto-open at zone entry. The old click closed
        // the intended panel. Assert immediate visibility before exercising
        // the optional disclosure control and its read-only lifecycle.
        const sensorSummary=page.getByText(i===0?'Weitere Sensorwerte':'Alle Sensorwerte',{exact:true});
        const zoneSensor=page.getByText('Zonensensor '+(i+1),{exact:true});
        await zoneSensor.waitFor();
        assert.equal(await sensorSummary.evaluate(el=>el.parentElement.open),true);
        if(i===0){
          const before=await page.evaluate(()=>window.fixture.log.filter(r=>r[0]==='confirm').length);
          await sensorSummary.click();await zoneSensor.waitFor({state:'hidden'});
          assert.equal(await sensorSummary.evaluate(el=>el.parentElement.open),false);
          await sensorSummary.click();await zoneSensor.waitFor();
          assert.equal(await sensorSummary.evaluate(el=>el.parentElement.open),true);
          assert.equal(await page.evaluate(()=>window.fixture.log.filter(r=>r[0]==='confirm').length),before);
        }
        if(i===0){
          assert.equal(await page.getByText('Schon in der Übersicht',{exact:true}).count(),0);
          assert.equal(await page.getByRole('button',{name:'Szene starten: Vorhandene Szene',exact:true}).count(),1);
        }
        await page.getByText('Zonensensor '+(i+1),{exact:true}).waitFor();
        await page.getByText(i===12?'Nicht verfügbar':`${40+i} lx`,{exact:true}).waitFor();
        if(i===12){
          await page.getByText('Zone beenden: Kein bestätigtes Skript.',{exact:true}).waitFor();
          assert.equal(await page.getByText('Alte Abschaltregel').count(),0);
          assert.equal(await page.getByRole('button',{name:'Zone beenden',exact:true}).count(),0);
        }else{
          await page.getByRole('button',{name:'Zone beenden',exact:true}).click();
          await page.getByText(new RegExp(`Bestehendes Home-Assistant-Skript: Abschaltregel ${i+1}`)).waitFor();
          if(i===0){
            await page.getByRole('button',{name:'Jetzt bestätigen'}).click();
            await page.getByText(/Skriptaufruf übergeben. Ausführung und Wirkung nicht bestätigt/).waitFor();
            await page.getByRole('button',{name:'Zurück zur Zone'}).click();
          }else await page.getByRole('button',{name:'Abbrechen'}).click();
        }
        await page.getByRole("heading",{name:`Leuchte ${i+1}`,exact:true}).waitFor();
        if(i===12){
          await page.getByText(/Nur lesen/).waitFor();
          assert.equal(await page.getByRole('button',{name:'Einschalten'}).count(),0);
        }else{
          await page.getByRole('button',{name:'Einschalten'}).click();
          if(i===10){
            await page.getByText('Schalten derzeit nicht möglich.',{exact:true}).waitFor();
          }else{
            await page.getByRole('button',{name:'Ausschalten',exact:true}).waitFor();
            assert.equal(await page.getByRole('button',{name:'Einschalten',exact:true}).count(),0);
          }
          assert.equal(await page.getByRole('button',{name:'Zustand neu lesen',exact:true}).count(),0);
          assert.equal(await page.getByRole('button',{name:'Jetzt bestätigen'}).count(),0);
          const slider=page.getByRole('slider',{name:'Helligkeit'});
          if(i===2){
            await slider.fill('60');
            await page.getByText('60 %',{exact:true}).waitFor();
            assert.equal(await page.getByRole('button',{name:'Jetzt bestätigen'}).count(),0);
          }else assert.equal(await slider.count(),0);
        }
        assert.equal(page.url(),url);
        await page.getByRole('button',{name:'Alle Zonen',exact:true}).click();
      }
      const log=await page.evaluate(()=>window.fixture.log);
      assert.equal(new Set(log.filter(row=>row[0]==='inspect').map(row=>row[1])).size,13);
      assert.equal(log.filter(row=>row[0]==='confirm').length,14);
      assert.equal(log.filter(row=>row[0]==='parameter'&&row[2]==='light.fixture_2').length,1);
      assert.equal(new Set(log.filter(row=>row[0]==='end_preview').map(row=>row[1])).size,12);
      await page.getByRole('button',{name:/^Testzone 2(?:\s|$)/}).click();
      const end=page.getByRole('button',{name:'Zone beenden',exact:true});
      const endActions=page.getByRole('region',{name:'Zone beenden bestätigen',exact:true});
      const cancelEnd=endActions.getByRole('button',{name:'Abbrechen',exact:true});
      const confirmEnd=endActions.getByRole('button',{name:'Jetzt bestätigen',exact:true});
      const confirmCount=()=>page.evaluate(()=>window.fixture.log.filter(r=>r[0]==='confirm').length);
      await end.press('Enter');
      await cancelEnd.waitFor();assert.equal(await cancelEnd.evaluate(el=>el.getRootNode().activeElement===el),true);
      await cancelEnd.press('Escape');
      await page.getByRole('heading',{name:'Testzone 2',exact:true}).waitFor();
      assert.equal(await confirmCount(),14,'Escape did not call a script');
      await page.clock.install();
      await end.press('Enter');
      await confirmEnd.focus();
      await page.clock.fastForward(10100);
      await endActions.getByText('Bestätigung abgelaufen. Kein Skriptaufruf gesendet.',{exact:true}).waitFor();
      assert.equal(await confirmEnd.count(),0);
      assert.equal(await confirmCount(),14,'expiry did not call a script');
      const returnEnd=endActions.getByRole('button',{name:'Zurück zur Zone',exact:true});
      assert.equal(await returnEnd.evaluate(el=>el.getRootNode().activeElement===el),true);
      await returnEnd.press('Enter');
      await end.waitFor();
      await end.click();
      await page.evaluate(()=>{window.fixture.holdEnd=true});
      await page.getByRole('button',{name:'Jetzt bestätigen'}).click();
      await page.waitForFunction(()=>typeof window.fixture.releaseEnd==='function');
      await page.evaluate(()=>window.fixture.connection.dispatchEvent(new Event('disconnected')));
      await page.getByRole('heading',{name:'Verbindung getrennt'}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Jetzt bestätigen'}).count(),0);
      await page.evaluate(()=>{
        window.fixture.connection.dispatchEvent(new Event('ready'));window.fixture.releaseEnd();
      });
      await page.getByText(/Voriger Skriptaufruf nicht bestätigt. Es wurde nichts erneut ausgeführt/).waitFor();
      assert.equal(await page.getByText(/Skriptaufruf übergeben/).count(),0);
      assert.equal(await page.evaluate(()=>window.fixture.log.filter(r=>r[0]==='confirm').length),15);
      await page.getByRole('button',{name:'Alle Zonen',exact:true}).click();
      await page.getByRole('button',{name:/^Testzone 1(?:\s|$)/}).click();
      await page.getByText('Test-Nachlauf',{exact:true}).click();
      await page.getByText(/Regel: Test-Regel. Der Wert liegt im vorhandenen Helfer/).waitFor();
      await page.getByRole('spinbutton').fill('9');
      await page.getByRole('button',{name:'Minutenbasis prüfen'}).click();
      await page.getByText(/5 min → 9 min/).waitFor();
      await page.getByRole('button',{name:'Jetzt bestätigen'}).click();
      await page.getByText(/Helferwert aus Home Assistant bestätigt. Regel unverändert/).waitFor();
      await page.getByText('Test-Ausleuchtungsziel',{exact:true}).click();
      const percentControl=page.locator('ps-zone-action ps-zone-action').filter({hasText:'input_number.fixture_target_percent'});
      await percentControl.getByRole('button',{name:'Helfer für mich freigeben'}).click();
      await page.getByText(/Der aktuelle Wert ändert sich dadurch nicht/).waitFor();
      assert.equal(await page.evaluate(()=>window.fixture.log.filter(r=>r[0]==='change').length),0);
      await page.getByRole('button',{name:'Freigabe bestätigen',exact:true}).click();
      assert.equal(await page.evaluate(()=>window.fixture.log.filter(r=>r[0]==='change').length),1);
      await percentControl.getByRole('spinbutton').fill('55');
      await percentControl.getByRole('button',{name:'Ausleuchtungsziel prüfen'}).click();
      await percentControl.getByText(/40 % → 55 %. Die bestehende Lichtregel kann sofort neu auswerten/).waitFor();
      assert.equal(await page.evaluate(()=>window.fixture.log.filter(r=>r[0]==='confirm').length),16);
      await percentControl.getByRole('button',{name:'Wert speichern'}).click();
      await percentControl.getByText(/55 %. Helferwert aus Home Assistant bestätigt/).waitFor();
      const vacuumCard=page.locator('section[data-ps-vacuum-card]');
      const vacuumCalls=()=>page.evaluate(()=>window.fixture.log.filter(r=>r[0]==='vacuum').length);
      const vacuumState=(state,attributes)=>page.evaluate(([s,a])=>window.fixture.vacuumState(s,a),[state,attributes]);
      await vacuumCard.getByText('An der Ladestation',{exact:true}).waitFor();
      assert.equal(await vacuumCard.getByRole('button',{name:'Pausieren',exact:true}).count(),0);
      await vacuumCard.getByRole('button',{name:'Reinigung starten',exact:true}).click();
      await vacuumCard.getByText(/Test-Sauger: Reinigung starten/).waitFor();
      await vacuumCard.getByRole('button',{name:'Abbrechen',exact:true}).click();
      await vacuumCard.getByRole('button',{name:'Reinigung starten',exact:true}).click();
      await vacuumState('cleaning');
      await vacuumCard.getByText('Reinigt',{exact:true}).waitFor();
      await vacuumCard.getByText('Gerätestatus geändert. Auftrag nicht ausgeführt.',{exact:true}).waitFor();
      assert.equal(await vacuumCard.getByRole('button',{name:'Jetzt bestätigen',exact:true}).count(),0);
      assert.equal(await vacuumCalls(),0);
      for(const [state,attributes,label] of [['cleaning',{restored:true},'Status nicht bestätigt'],
       ['paused',{assumed_state:true},'Status nicht bestätigt'],['unavailable',{},'Nicht erreichbar']]){
        await vacuumState(state,attributes);
        await vacuumCard.getByText(label,{exact:true}).waitFor();
        assert.equal(await vacuumCard.getByRole('button').count(),0);
      }
      await vacuumState('paused');
      await vacuumCard.getByText('Pausiert',{exact:true}).waitFor();
      await vacuumCard.getByRole('button',{name:'Zur Ladestation',exact:true}).click();
      await vacuumCard.getByText('Pausiert',{exact:true}).waitFor();
      await vacuumCard.getByRole('button',{name:'Jetzt bestätigen',exact:true}).click();
      await vacuumCard.getByText('Warte auf Gerätestatus …',{exact:true}).waitFor();
      assert.equal(await vacuumCalls(),1);
      await vacuumState('returning');
      await vacuumCard.getByText('Fährt zur Ladestation',{exact:true}).waitFor();
      await vacuumCard.getByText('Warte auf Gerätestatus …',{exact:true}).waitFor({state:'hidden'});
      await vacuumCard.getByRole('button',{name:'Reinigung starten',exact:true}).waitFor();
      assert.equal(await vacuumCard.getByRole('button',{name:'Gerätestatus neu lesen',exact:true}).count(),0);
      assert.equal(await vacuumCalls(),1,'live status unlocks actions without sending another request');
      await page.getByRole('button',{name:'Test-Teilraum',exact:true}).click();
      await page.getByRole('heading',{name:'Test-Teilraum',exact:true}).waitFor();
      await page.getByText('Zonensensor 1',{exact:true}).waitFor();
      await page.getByText('Leuchte 1',{exact:true}).waitFor();
      assert.equal(await page.getByText('Test-Steckdose',{exact:true}).count(),0);
      assert.equal(await page.getByRole('button',{name:'Zone beenden',exact:true}).count(),0);
      await page.getByRole('button',{name:/^Zur ganzen Zone: /}).click();
      await page.getByText('Test-Steckdose',{exact:true}).waitFor();
      const sceneSubmissions=()=>page.evaluate(()=>window.fixture.sceneSubmissions);
      const nativeScene=page.locator('section.ps-device-frame').filter({has:page.getByRole('heading',{name:'Test-Lichtszene',exact:true})});
      const startNative=nativeScene.getByRole('button',{name:'Szenenvorschau öffnen: Test-Lichtszene',exact:true});
      const comparison=nativeScene.getByText('Aktueller Soll-Ist-Abgleich',{exact:true});
      const beforeComparison=await sceneSubmissions();
      await comparison.press('Enter');
      await nativeScene.getByText('Test-Deckenlicht: Ein · 50 % → Aus · Weicht vom Ziel ab',{exact:true}).waitFor();
      await nativeScene.getByText('Test-Retrolampe: Ein · 35 % → Ein · 35 % · Entspricht dem Ziel',{exact:true}).waitFor();
      await nativeScene.getByText('Momentaufnahme: Ist → Szenenziel. Dieser Vergleich startet nichts und belegt nicht, ob die Ziele nach einem Start erreicht wurden.',{exact:true}).waitFor();
      assert.equal(await sceneSubmissions(),beforeComparison);
      await comparison.click();
      await page.evaluate(()=>window.fixture.staleDifference=true);
      await comparison.click();
      await nativeScene.getByText('Aktueller Soll-Ist-Abgleich nicht verfügbar. Es wurde nichts gestartet.',{exact:true}).waitFor();
      assert.equal(await nativeScene.getByText('Test-Deckenlicht',{exact:false}).count(),0);
      assert.equal(await sceneSubmissions(),beforeComparison);
      await comparison.click();
      await page.evaluate(()=>window.fixture.staleDifference=false);

      const confirmScene=card=>card.getByRole('button',{name:'Jetzt starten',exact:true});
      for(let expected=1;expected<=2;expected++){
        await startNative.click();
        await nativeScene.getByText('Test-Lichtszene: 2 Leuchten. Noch nicht gestartet.',{exact:true}).waitFor();
        assert.equal(await sceneSubmissions(),expected-1,'reading a new preview never starts a scene');
        await confirmScene(nativeScene).click();
        await nativeScene.getByText(/Szenenaufruf übergeben. Gerätewirkung nicht bestätigt/).waitFor();
        assert.equal(await sceneSubmissions(),expected);
        assert.equal(await startNative.isEnabled(),true);
      }
      const existingScene=page.locator('section.ps-device-frame').filter({has:page.getByRole('heading',{name:'Vorhandene Szene',exact:true})});
      const startExisting=existingScene.getByRole('button',{name:'Szene starten: Vorhandene Szene',exact:true});
      await page.evaluate(()=>{window.fixture.failSceneOnce=true;});
      await startExisting.click();
      await existingScene.getByText('Auftrag nicht bestätigt. Kein automatischer Neuversuch.',{exact:true}).waitFor();
      assert.equal(await startExisting.isEnabled(),false);
      assert.equal(await confirmScene(existingScene).count(),0);
      assert.equal(await sceneSubmissions(),3);
      await existingScene.getByRole('button',{name:'Szene und Freigabe neu prüfen',exact:true}).click();
      await existingScene.getByText(/Der vorige Aufruf bleibt unbestätigt; nichts wurde wiederholt/).waitFor();
      assert.equal(await sceneSubmissions(),3);
      await startExisting.click();
      await existingScene.getByText(/Szenenaufruf übergeben. Gerätewirkung nicht bestätigt/).waitFor();
      assert.equal(await sceneSubmissions(),4);
      assert.equal(await page.evaluate(()=>window.fixture.log.filter(r=>r[0]==='scene_existing').length),2);
      await page.evaluate(()=>{window.fixture.failSceneOnce=true;});
      await startExisting.click();
      await existingScene.getByText('Auftrag nicht bestätigt. Kein automatischer Neuversuch.',{exact:true}).waitFor();
      const reviewScene=existingScene.getByRole('button',{name:'Szene und Freigabe neu prüfen',exact:true});
      await page.evaluate(()=>{window.fixture.hideOriginalScene=true;});
      await reviewScene.click();
      await existingScene.getByText(/Diese Szene ist hier nicht mehr eindeutig verfügbar/).waitFor();
      assert.equal(await startExisting.isEnabled(),false,'a same-id scene from another view cannot replace the original');
      assert.equal(await sceneSubmissions(),5);
      await page.evaluate(()=>{window.fixture.hideOriginalScene=false;window.fixture.sceneRevision=4;});
      await reviewScene.focus();
      await page.keyboard.press('Enter');
      const currentScene=page.locator('section.ps-device-frame').filter({has:page.getByRole('heading',{name:'Aktualisierte Szene',exact:true})});
      const currentStatus=currentScene.getByRole('status');
      await currentStatus.getByText(/Aktuelle Szene geladen/).waitFor();
      assert.equal(await currentStatus.evaluate(el=>el.getRootNode().activeElement===el),true);
      assert.equal(await currentScene.getByRole('button',{name:'Szene starten: Aktualisierte Szene'}).isEnabled(),true);
      assert.equal(await startExisting.count(),0);
      assert.equal(await confirmScene(currentScene).count(),0);
      assert.equal(await sceneSubmissions(),5,'refreshing a revised scene must never resubmit');
      assert.equal(await page.evaluate(()=>window.fixture.log.filter(r=>r[0]==='scene_existing').length),3);
      await page.evaluate(()=>{window.fixture.sceneRevision=5;});
      const currentPreview=currentScene.getByRole('button',{name:'Szene starten: Aktualisierte Szene',exact:true});
      await currentPreview.press('Enter');
      await currentScene.getByText('Auftrag nicht bestätigt. Kein automatischer Neuversuch.',{exact:true}).waitFor();
      assert.equal(await currentPreview.isEnabled(),false);
      const reviewPreview=currentScene.getByRole('button',{name:'Szene und Freigabe neu prüfen',exact:true});
      assert.equal(await reviewPreview.evaluate(el=>el.getRootNode().activeElement===el),true);
      await reviewPreview.press('Enter');
      await currentScene.getByText('Aktuelle Szene geladen. Der vorige Aufruf bleibt unbestätigt; nichts wurde wiederholt.',{exact:true}).waitFor();
      assert.equal(await currentPreview.isEnabled(),true);
      assert.equal(await confirmScene(currentScene).count(),0);
      assert.equal(await sceneSubmissions(),5,'refresh after a stale preview reads only');
      await page.getByRole('button',{name:'Alle Zonen',exact:true}).click();
      await page.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'Einstellungen',exact:true}).click();
      await page.getByRole('button',{name:'Licht und Steckdosen: Freigaben prüfen'}).click();
      await page.getByRole('checkbox',{name:'Testzone 1',exact:true}).check();
      await page.getByRole('checkbox',{name:'Testzone 2',exact:true}).check();
      await page.getByRole('button',{name:'Auswahl prüfen',exact:true}).click();
      await page.getByText('Testzone 1 · Leuchte 1 (light.fixture_0) · Ein · schon freigegeben',{exact:true}).waitFor();
      await page.getByText('Testzone 2 · Leuchte 2 (light.fixture_1) · Ein · neu',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>window.fixture.log.filter(r=>r[0]==='confirm_grants').length),0);
      const previousDeviceActions=await page.evaluate(()=>window.fixture.log.filter(r=>r[0]==='confirm').length);
      await page.getByRole('button',{name:'1 Aktion für mein Konto freigeben',exact:true}).click();
      await page.getByText('1 Aktion freigegeben. Keine Geräte geschaltet.',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>window.fixture.log.filter(r=>r[0]==='confirm').length),previousDeviceActions);
      assert.equal(page.url(),url);
      for(const mode of ['denied','stale','lost','success']){
        await page.evaluate(mode=>window.fixture.resetUndo(mode),mode);
        await page.getByRole('button',{name:'Habitus-Zonen',exact:true}).click();
        const allZones=page.getByRole('button',{name:'Alle Zonen',exact:true});
        const zoneOne=page.getByRole('button',{name:/^Testzone 1(?:\s|$)/});
        // Zonen deliberately restores an open zone; go to the list if it did.
        await allZones.or(zoneOne).first().waitFor();
        if(await allZones.isVisible())await allZones.click();
        await zoneOne.click();
        await page.getByRole('button',{name:'Einschalten',exact:true}).click();
        const undo=page.getByRole('button',{name:'Einschalten rückgängig machen',exact:true});
        await undo.click();
        const confirm=page.getByRole('button',{name:'Ausschalten bestätigen',exact:true});
        if(mode==='denied'){
          await page.getByText(/^Rücknahme nicht mehr möglich/).waitFor();
          assert.equal(await confirm.count(),0);
        }else{
          await page.getByText(/^Ein → Aus/).waitFor();
          await confirm.click();
          await page.getByText(mode==='success'?'Leuchte ausgeschaltet.':
            mode==='stale'?/^Rücknahme nicht mehr möglich/:/^Keine Rückmeldung zur Rücknahme/).waitFor();
        }
        assert.equal(await undo.count(),0,'no visible candidate retry');
        assert.equal(await page.evaluate(()=>window.fixture.log.filter(r=>r[0]==='light_undo_preview').length),
          ['denied','stale','lost','success'].indexOf(mode)+1);
        assert.equal(await page.evaluate(()=>window.fixture.log.filter(r=>r[0]==='confirm').length),
          previousDeviceActions+({denied:1,stale:3,lost:5,success:7})[mode]);
      }
      await page.close();
      console.log(`${isWebKit?'WebKit':'Chromium'} / ${label}: 13 native zone entries, inline preview/confirm, denied target and disconnect verified`);
    }
  } finally { await browser.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
