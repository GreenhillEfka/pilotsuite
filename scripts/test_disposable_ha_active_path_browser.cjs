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
    const reads=[], readAnchors=[], inflight=new Set(), serviceCalls=[],timelineReads=[];
    let maxInflight=0;
    page.on('websocket',socket=>{
      socket.on('framesent',frame=>{
        if(typeof frame.payload!=='string')return;
        const row=JSON.parse(frame.payload);
        if(row.type==='call_service')serviceCalls.push(row.domain+'.'+row.service);
        if(row.type==='pilotsuite_single_action/confirm')serviceCalls.push(row.type);
        if(row.type==='pilotsuite_single_action/zone_activity')timelineReads.push(row);
        if(row.type!=='pilotsuite_single_action/brain_runs')return;
        reads.push(Date.now());readAnchors.push(row.anchor);inflight.add(row.id);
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
    // Existing actual renderer, no product state/pose mutation. Observe only
    // the same scene's admitted logical relations; collapsed SVG is not a
    // missing relationship or proof of a draw.
    if(!process.argv.includes('--multi'))await page.evaluate(async()=>{
      const {BrainScene}=await import('/pilotsuite-single-action/brain-scene-v5.js');
      const original=BrainScene.prototype.setSemanticGraph,scenes=new WeakMap();
      BrainScene.prototype.setSemanticGraph=function(...args){
        const result=original.apply(this,args);scenes.set(this.view,this);return result;
      };
      window.actualActivePathScenes=scenes;
    });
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
      const secondNumber=process.argv.includes('--sequence')?3:2;
      const second=lane.getByRole('button',{name:'Zu Schritt '+secondNumber+': Alternate fixture',exact:true});
      await second.waitFor({state:'visible'});
      assert.equal(await lane.locator('.brain-active-path-row').count(),2);
      assert.deepEqual([...new Set(await lane.locator('time').evaluateAll(nodes=>nodes.map(el=>el.dateTime)))].length,1);
      const untouched=lane.locator('.brain-active-path-row').filter({has:page.getByRole('button',{name:'Zu Schritt 2: Chain fixture',exact:true})});
      assert.equal(await untouched.count(),1);
      if(process.argv.includes('--sequence')){
        await untouched.getByText('Schritt 2',{exact:true}).waitFor();
        await lane.locator('.brain-active-path-row').filter({has:page.getByRole('button',{name:'Zu Schritt 3: Alternate fixture',exact:true})}).getByText('Schritt 3',{exact:true}).waitFor();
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
    // Ordinary exact two-action evidence now carries its actual output
    // step. Deliberate list navigation must focus THAT step of the same
    // admitted selected zone/rule, never guess from its timer or a name.
    const host=page.locator('ps-zone-action');assert.equal(await host.count(),1);
    const zone=host.locator('.brain-panel[data-brain-level="zone"]'),
      physical=await zone.elementHandle(),owner=await host.elementHandle();
    assert(physical&&owner);
    const binding=await owner.evaluateHandle(el=>({owner:el,document:el.ownerDocument,connection:el.ha?.connection,
      actor:el.ha?.user?.id,seq:el.seq,receipt:el.brainNavigationReceipt}));
    const scopeCurrent=()=>owner.evaluate((el,{binding,physical})=>{
      const h=el.ha,doc=el.ownerDocument,stock=doc.querySelector('home-assistant')?.hass;
      return el===binding.owner&&el.isConnected&&doc===binding.document&&!doc.hidden&&
        binding.receipt&&el.brainNavigationReceipt===binding.receipt&&binding.receipt.anchor==='binary_sensor.anchor'&&
        binding.receipt.current()===true&&el.anchor==='binary_sensor.anchor'&&el.room===null&&el.nativeView==='brain'&&el.seq===binding.seq&&
        typeof binding.actor==='string'&&!!binding.actor&&h?.user?.id===binding.actor&&h?.user?.is_admin===true&&
        h?.connection===binding.connection&&h.connection.connected===true&&stock?.connection===binding.connection&&stock?.user?.id===binding.actor&&
        physical.isConnected&&physical.getRootNode()?.host===el;
    },{binding,physical});
    assert.equal(await scopeCurrent(),true);
    const branch=process.argv.includes('--choose')?'action/0/choose/1/sequence/1':process.argv.includes('--guarded')?'action/0/then/1':'action/1';
    const branchKey='branch:'+branch,output=outputDomain+'.chain_fixture',
      jump=pathRow.getByRole('button',{name:'Zu Schritt 2: Chain fixture',exact:true});
    assert.equal(await jump.count(),1);const actionsBefore=serviceCalls.length,readBefore=readAnchors.length;
    await jump.press('Enter');
    const detail=host.locator('.brain-panel[data-brain-level="rule"]');
    await detail.getByRole('heading',{name:'Regelkarte: Chain Fixture',exact:true}).waitFor();
    assert(await detail.evaluate((el,old)=>el===old,physical),'same actual selected Brain view');
    assert.equal(await scopeCurrent(),true);
    const step=detail.locator('[data-brain-list-step="'+branchKey+'"]');assert.equal(await step.count(),1);
    assert(await step.evaluate(el=>el.isConnected&&el.getRootNode().activeElement===el),'exact proven output step focused');
    const timerBranch='branch:'+branch.slice(0,-1)+'0';
    const expected=[['binary_sensor.chain_fixture','automation.chain_fixture'],['automation.chain_fixture',timerBranch],[timerBranch,'timer.chain_fixture'],['automation.chain_fixture',branchKey],[branchKey,output]];
    const choose=process.argv.includes('--choose');
    const map=await detail.evaluate((el,required)=>{
      const scene=el.ownerDocument.defaultView.actualActivePathScenes?.get(el);
      if(!scene||scene.view!==el||scene.svg!==el.querySelector('.brain-drawing')||scene.stage!==el.querySelector('.brain-figure')||scene.scope?.spatialOverview!==false||!scene.semanticGraph)return null;
      const {links,proof}=scene.semanticGraph;
      const paths=[...scene.svg.querySelectorAll('path.brain-running-path')],pair=line=>[line.dataset.brainEdgeFrom,line.dataset.brainEdgeTo];
      const sample={links,configuration:proof.configuration,running:proof.running,painted:paths.map(line=>[...pair(line),line.getAttribute('d')])};
      if(!required)return sample;
      // Use the same projection as the edge painter, before HTML marker culling.
      const {lastProjection:p,svg,stage}=scene,points=new Map();
      if(p?.scope===scene.scope&&p.nodes===scene.scope.nodes)for(const id of new Set(required.flat())){
        const nodes=p.nodes.filter(n=>n.button?.dataset.brainKey===id);
        if(nodes.length!==1)continue;
        const {button}=nodes[0],regions=scene.regions;
        if(regions?.isConnected!==true||regions.ownerDocument!==el.ownerDocument||regions.parentElement!==stage||
          button.localName!=='button'||button.isConnected!==true||button.ownerDocument!==el.ownerDocument||
          button.parentElement!==regions||!regions.contains(button))continue;
        const mounted=[...regions.children].filter(child=>child.dataset.brainKey===id);
        if(mounted.length!==1||mounted[0]!==button)continue;
        const {element,circle}=nodes[0],xy=/^translate\((\S+) (\S+)\)$/.exec(element.getAttribute('transform'));
        const radius=circle.getAttribute('r');
        if(element.parentNode!==scene.layer||circle.parentNode!==element||circle.ownerSVGElement!==svg||!xy||!radius?.trim())continue;
        const x=Number(xy[1]),y=Number(xy[2]);
        if([x,y,Number(radius)].every(Number.isFinite))points.set(id,{x,y});
      }
      sample.drawable=required.every(([a,b])=>{
        const l=points.get(a),r=points.get(b),span=l&&r&&Math.hypot(l.x-r.x,l.y-r.y);
        return Number.isFinite(span)&&span>=5;
      });
      const other=[...svg.querySelectorAll('path.brain-timer-active,path.brain-verified-live')].map(pair);
      sample.inactive=![...other,...proof.activeTimers,...(proof.live?proof.pairs:[])].flat().some(id=>
        id.startsWith('branch:action/0/choose/0/')||id==='timer.alt_fixture'||id==='light.alternate_fixture');
      if(!sample.drawable)return sample;
      const doc=el.ownerDocument,win=doc.defaultView,v=win.visualViewport,box=svg.viewBox.baseVal,frame=svg.getBoundingClientRect();
      // Conservative screen witness. Unsupported clips/transforms withhold credit.
      function onScreen(line,length,chain){
        if(chain.at(-1)[0]!==doc.documentElement||!chain.some(([n])=>n===stage)||!chain.some(([n])=>n===svg)||
          scene.flight||doc.hidden||win!==win.top||!v||v.scale!==1||v.offsetLeft!==0||v.offsetTop!==0||
          box.x!==0||box.y!==0||p.width!==box.width||p.height!==box.height||!(frame.width>0&&frame.height>0))return false;
        let x0=0,y0=0,x1=Math.min(win.innerWidth,doc.documentElement.clientWidth,v.width),
          y1=Math.min(win.innerHeight,doc.documentElement.clientHeight,v.height);
        const b=line.getBoundingClientRect(),m=line.getScreenCTM();
        if(!m||![m.a,m.b,m.c,m.d,m.e,m.f,x1,y1,b.left,b.top,b.right,b.bottom].every(Number.isFinite)||
          m.a<=0||m.d<=0||m.b!==0||m.c!==0||
          !(b.left>=frame.left&&b.top>=frame.top&&b.right<=frame.right&&b.bottom<=frame.bottom))return false;
        for(const [n,s] of chain){
          if([s.clipPath,s.webkitClipPath,s.maskImage,s.webkitMaskImage,s.maskBorderSource,s.webkitMaskBoxImageSource,
            s.filter,s.webkitFilter,s.perspective,s.rotate,s.scale,s.translate,s.transform].some(x=>x&&x!=='none')||
            s.clip&&s.clip!=='auto'||s.zoom&&s.zoom!=='normal'&&Number(s.zoom)!==1||s.contentVisibility&&s.contentVisibility!=='visible')return false;
          if(n!==stage&&n!==svg&&!/\b(paint|strict|content)\b/.test(s.contain)&&
            ![s.overflowX,s.overflowY].some(x=>x&&x!=='visible'))continue;
          const r=n.getBoundingClientRect(),radii=[s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomRightRadius,s.borderBottomLeftRadius];
          if(!radii.every(x=>/^\d+(\.\d+)?px$/.test(x)))return false;
          const inset=1+Math.max(...radii.map(parseFloat)),left=r.left+n.clientLeft,top=r.top+n.clientTop;
          x0=Math.max(x0,Math.max(r.left,left)+inset);y0=Math.max(y0,Math.max(r.top,top)+inset);
          x1=Math.min(x1,Math.min(r.right,left+n.clientWidth)-inset);y1=Math.min(y1,Math.min(r.bottom,top+n.clientHeight)-inset);
        }
        if(!(b.right>x0&&b.bottom>y0&&b.left<x1&&b.top<y1))return false;
        return [.2,.35,.5,.65,.8].some(f=>{
          const q=line.getPointAtLength(f*length),{x,y}=q.matrixTransform(m);
          return x>x0&&x<x1&&y>y0&&y<y1&&x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom&&line.isPointInStroke(q)===true;
        });
      }
      sample.onscreen=paths.length===required.length;
      sample.drawn=paths.filter(line=>{
        const chain=[];
        for(let n=line;n;n=n.assignedSlot||n.parentElement||n.getRootNode().host){
          if(chain.length>=64||!n.isConnected||n.ownerDocument!==doc)return false;
          const s=win.getComputedStyle(n);chain.push([n,s]);
          if(s.display==='none'||s.visibility!=='visible'||!(Number(s.opacity)>0)||s.contentVisibility==='hidden')return false;
        }
        const s=chain[0][1],b=line.getBoundingClientRect(),length=line.getTotalLength();
        if(!(svg.parentNode===stage&&line.parentNode===scene.graphEdges&&scene.graphEdges.parentNode===svg&&
          Number.isFinite(length)&&length>0&&(b.width>0||b.height>0)&&['#73eced','rgb(115, 236, 237)'].includes(s.stroke.toLowerCase())&&
          Number(s.strokeOpacity)>0&&parseFloat(s.strokeWidth)>0))return false;
        try{if(!onScreen(line,length,chain))sample.onscreen=false;}catch{sample.onscreen=false;}
        return true;
      }).map(pair);
      return sample;
    },choose?expected:null);
    assert(map&&Array.isArray(map.links)&&Array.isArray(map.configuration)&&Array.isArray(map.running));
    const key=pair=>JSON.stringify(pair),wanted=expected.map(key).sort();
    assert.deepEqual(map.running.map(key).sort(),wanted,'exact selected logical current timer and output paths');
    assert(expected.every(pair=>map.links.filter(other=>key(other)===key(pair)).length===1&&!map.configuration.some(other=>key(other)===key(pair))));
    assert(map.painted.every(row=>wanted.includes(key(row.slice(0,2)))&&typeof row[2]==='string'&&row[2].trim()),'only nonempty drawable current pairs, no inferred condition or other branch');
    assert.equal(new Set(map.painted.map(row=>key(row.slice(0,2)))).size,map.painted.length);
    if(choose){
      assert(map.inactive,'unselected choose/0 has no current timer or live edge');
      assert(map.drawable,'HOLD: current projection does not establish five drawable pairs');
      assert.deepEqual(map.drawn.map(key).sort(),wanted,'all five current directed paths drawn in the same SVG');
      assert(map.onscreen,'HOLD: im SVG gezeichnet, Onscreen nicht verifiziert');
    }
    assert.equal(await scopeCurrent(),true);
    const returnCrumb=detail.getByRole('navigation',{name:'Brain-Zoomstufe'}).getByRole('button').nth(1);
    assert.match(await returnCrumb.innerText(),/anchor/i);await returnCrumb.press('Enter');
    await zone.waitFor();assert(await zone.evaluate((el,old)=>el===old,physical));await pathRow.waitFor({state:'visible'});
    assert.equal(await scopeCurrent(),true);
    assert.equal(serviceCalls.length,actionsBefore,'exact selected-step focus/return is not a device command');
    assert(readAnchors.slice(readBefore).every(anchor=>anchor==='binary_sensor.anchor'),'any existing live renewal stays in the same selected zone');
    await binding.dispose();await owner.dispose();await physical.dispose();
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
      const alternate=lane.getByRole('button',{name:'Zu Schritt 2: Alternate fixture',exact:true});
      await alternate.waitFor();
      assert.equal(await lane.locator('.brain-active-path-row').count(),2);
      await command('alt_cancel',true);
      await alternate.waitFor({state:'detached'});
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
