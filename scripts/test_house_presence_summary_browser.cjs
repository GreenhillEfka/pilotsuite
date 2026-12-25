'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const root=path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.route('http://presence-summary.fixture/**',route=>route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='presence-summary.fixture',route=>route.abort());
  await page.goto('http://presence-summary.fixture/');
  await page.addScriptTag({path:path.join(root,bundled?'zone-v27.js':'zone.js')});
  const host=page.locator('ps-zone-action');
  const windowIdentity=process.argv.includes('--window-identity');assert(!windowIdentity||!process.argv.includes('--presence-attr-profile'));
  await host.evaluate((el,{app,profile,windowIdentity})=>{
   if(app)el.dataset.pilotAppShell='true';
   const zones=(profile?Array.from({length:13},(_,i)=>['on','off','unknown'][i%3]):['on','off','off','unknown','on']).map((state,i)=>({anchor:'binary_sensor.test_zone_'+i,name:'Testzone '+i,state}));
   const states=Object.fromEntries(zones.map(row=>[row.anchor,{entity_id:row.anchor,state:row.state,attributes:{device_class:'presence'}}]));
   if(windowIdentity){const id='binary_sensor.test_window',exact={entity_id:id,state:'on',attributes:{device_class:'window'}};zones[0].windows=[id];states[id]=exact;
    window.windowIdentityCase=mode=>{const next={...states};switch(mode){case 'off':next[id]={...exact,state:'off'};break;case 'unknown':next[id]={...exact,state:'unknown'};break;case 'foreign':next[id]={...exact,entity_id:'binary_sensor.foreign_window'};break;case 'missing-id':next[id]={state:'on',attributes:{device_class:'window'}};break;case 'inherited-key':delete next[id];Object.setPrototypeOf(next,{[id]:exact});break;case 'inherited-id':next[id]=Object.assign(Object.create({entity_id:id}),{state:'on',attributes:{device_class:'window'}});break;case 'inherited-state':next[id]=Object.assign(Object.create({state:'on'}),{entity_id:id,attributes:{device_class:'window'}});break;case 'inherited-attributes':next[id]=Object.assign(Object.create({attributes:{device_class:'window'}}),{entity_id:id,state:'on'});break;case 'inherited-class':next[id]={...exact,attributes:Object.create({device_class:'window'})};break;case 'array-row':next[id]=Object.assign([],exact);break;case 'array-attrs':next[id]={...exact,attributes:Object.assign([],{device_class:'window'})};break;case 'restored':next[id]={...exact,attributes:{...exact.attributes,restored:true}};break;case 'assumed':next[id]={...exact,attributes:{...exact.attributes,assumed_state:true}};break;case 'malformed-flag':next[id]={...exact,attributes:{...exact.attributes,restored:0}};break;case 'inherited-flag':next[id]={...exact,attributes:Object.assign(Object.create({assumed_state:false}),exact.attributes)};break;case 'exact':break;default:throw Error('unknown fixture window case');}el.hass={...el.ha,states:next};};
   }

   const presence_observation={basis:'authorized_workspace_presence_anchors_only',status:'partial',visible_anchors:5,present:2,absent:2,unknown:1};
   window.count=0;window.mode=profile?'old':'exact';
   window.houseWatchMode='allow';window.houseWatches=[];window.holdHouseRead=false;window.heldHouseRead=null;
   const watchNativeBrainScope=invalidate=>{
    const w={active:true,invalidate,resolve:null};houseWatches.push(w);
    const ready=houseWatchMode==='hold'?new Promise(resolve=>{w.resolve=resolve;}):Promise.resolve(houseWatchMode==='allow');
    return {ready,current:()=>w.active,stop:()=>{w.active=false;}};
   };
   window.houseEvent=()=>{for(const w of houseWatches.filter(w=>w.active))w.invalidate();};
   window.houseWatchStatus=()=>({joined:houseWatches.length,active:houseWatches.filter(w=>w.active).length,waiting:houseWatches.filter(w=>w.active&&w.resolve).length,reads:count,held:!!heldHouseRead});
   const hass={connection:Object.assign(new EventTarget(),{connected:true}),user:{id:'fixture',is_admin:app},states,entities:{},
    ...(app?{panelContract:{legacy:false,mode:'native'},watchNativeBrainScope}:{}),callWS:async req=>{
    if(!req.type.endsWith('/workspace')||req.anchor)throw Error('unexpected query');
    count++;const result={zones,...(mode==='old'?{}:{presence_observation:mode==='wrong'?{...presence_observation,present:5}:presence_observation})};
    if(holdHouseRead){holdHouseRead=false;await new Promise(resolve=>{heldHouseRead=()=>{heldHouseRead=null;resolve();};});}
    return result;
   }};
   el.hass=hass;
   window.push=()=>{const id=zones[0].anchor;el.hass={...el.ha,states:{...el.ha.states,[id]:{...states[id],attributes:{restored:true}}}};};
   window.identityCase=mode=>{
    const id=zones[0].anchor,next={...states};
    if(mode==='foreign')next[id]={...states[id],entity_id:zones[1].anchor};
    else if(mode==='missing-id')next[id]={state:'on',attributes:{}};
    else if(mode==='missing-row')delete next[id];
    else if(mode==='bad-attributes')next[id]={...states[id],attributes:[]};
    else if(mode==='missing-attributes')next[id]={entity_id:id,state:'on'};
    else if(mode==='inherited-id')next[id]=Object.assign(Object.create({entity_id:id}),{state:'on',attributes:{}});
    else if(mode==='inherited-key'){delete next[id];Object.setPrototypeOf(next,{[id]:states[id]});}
    el.hass={...el.ha,states:next};
   };
   window.allUnknown=()=>{el.hass={...el.ha,states:Object.fromEntries(zones.map(row=>[row.anchor,{...states[row.anchor],attributes:{restored:true}}]))};};
   window.restore=()=>{el.hass={...el.ha,states:{...states}};};
   window.revoke=()=>{el.hass={...el.ha,entities:{}};};
   window.openCase=mode=>{window.mode=mode;const c=count;el.openView('zones');return c;};
   window.houseRole=admin=>{el.hass={...el.ha,user:{...el.ha.user,is_admin:admin}};};
   window.houseNoWatch=missing=>{el.ha.watchNativeBrainScope=missing?undefined:watchNativeBrainScope;};
   window.houseVisibility=hidden=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});document.dispatchEvent(new Event('visibilitychange'));};
   el.openView('zones');
  },{app:bundled,profile:process.argv.includes('--presence-attr-profile'),windowIdentity});
  if(windowIdentity){
   const filter=host.getByRole('button',{name:'Nur offene Fenster',exact:true}),badge=host.locator('.ps-zone-window-status'),chip=filter.locator('.ps-zone-filter-count');await filter.waitFor();await badge.waitFor();assert.equal(await badge.count(),1);
   const positive=async()=>{assert.equal(await badge.isVisible(),true);assert.equal(await badge.textContent(),'Fenster offen');assert.equal(await chip.isVisible(),true);assert.equal(await chip.textContent(),'1');assert.equal(await filter.getAttribute('aria-description'),'1 Zone hat offene Fenster');};
   const negative=async()=>{assert.equal(await badge.isVisible(),false);assert.equal(await badge.textContent(),'');assert.equal(await chip.isVisible(),false);assert.equal(await filter.getAttribute('aria-description'),null);await host.getByText('Keine passende Zone mit offenen Fenstern.',{exact:true}).waitFor();};
   await positive();const reads=await page.evaluate(()=>count);await filter.click();await host.getByText('1 Zone mit offenen Fenstern',{exact:true}).waitFor();await positive();
   const negatives=['off','unknown','foreign','missing-id','inherited-key','inherited-id','inherited-state','inherited-attributes','inherited-class','array-row','array-attrs','restored','assumed','malformed-flag','inherited-flag'];
   for(const mode of negatives){await page.evaluate(mode=>windowIdentityCase(mode),mode);await negative();assert.equal(await page.evaluate(()=>count),reads);await page.evaluate(()=>windowIdentityCase('exact'));await positive();await host.getByText('1 Zone mit offenen Fenstern',{exact:true}).waitFor();}
   assert.equal(await page.evaluate(()=>count),reads);assert.equal(await filter.getAttribute('aria-pressed'),'true');await filter.click();assert.equal(await filter.getAttribute('aria-pressed'),'false');await positive();assert.equal(await page.evaluate(()=>count),reads);
   console.log('PASS window badge/filter exact identity '+JSON.stringify({surface:bundled?'App mirror':'Native',width,negativeCases:negatives.length,exactPositiveRestored:true,unknownNotClosed:true,extraWorkspaceReads:0}));await page.close();continue;
  }

  if(process.argv.includes('--presence-attr-profile')){
   await host.getByText('13 Habitus-Zonen',{exact:true}).waitFor();
   const result=await host.evaluate(async el=>{
    const before=window.count,nodes=[...el.shadowRoot.querySelectorAll('[data-ps-presence-anchor]')],snapshot=()=>nodes.map(n=>[n.dataset.psPresenceAnchor,n.dataset.state,n.textContent]);
    const old=snapshot();let records=0;const watcher=new MutationObserver(changes=>{records+=changes.filter(x=>x.target.matches('[data-ps-presence-anchor]')).length;});
    watcher.observe(el.shadowRoot,{subtree:true,attributes:true,attributeFilter:['data-state']});
    for(let i=0;i<20;i++)el.hass={...el.ha,states:{...el.ha.states,'sensor.unrelated':{state:String(i)}}};await Promise.resolve();
    const stable=records===0&&JSON.stringify(old)===JSON.stringify(snapshot());
    const id=nodes[0].dataset.psPresenceAnchor,update=(state,attributes={})=>{el.hass={...el.ha,states:{...el.ha.states,[id]:{entity_id:id,state,attributes}}};};
    update('off');await Promise.resolve();const absent=[nodes[0].dataset.state,nodes[0].textContent];
    update('on',{restored:true});await Promise.resolve();const unknown=[nodes[0].dataset.state,nodes[0].textContent];
    update('on');await Promise.resolve();const present=[nodes[0].dataset.state,nodes[0].textContent];
    watcher.disconnect();return {size:nodes.length,stable,records,absent,unknown,present,reads:window.count-before};
   });
   assert.deepEqual(result,{size:13,stable:true,records:3,absent:['off','Nicht anwesend'],unknown:['unknown','Anwesenheit unbekannt'],present:['on','Anwesend'],reads:0});
   console.log(`${bundled?'App packed':'Native'} ${width}: 20 unrelated state refreshes on 13 zone tiles, 260→0 redundant state mutations; three actual changes/unknown repaint exactly once, no queries`);await page.close();continue;
  }
  const scope=host.locator('[data-ps-presence-summary]'), rows=scope.locator('[data-presence-summary-state]');
  await scope.waitFor();
  const coverage=scope.locator('[data-ps-presence-coverage]');
  const checkCoverage=async(known,total)=>{
   await coverage.getByText('Datenabdeckung: '+known+'/'+total+' sichtbare Zonen mit bekanntem Anwesenheitszustand',{exact:true}).waitFor();
   const bar=coverage.locator('.ps-presence-coverage-track');
   assert.equal(await bar.getAttribute('aria-hidden'),'true');
   assert(await coverage.evaluate(el=>el.clientWidth>=el.scrollWidth));
   const range=await bar.evaluate(el=>({full:el.clientWidth,filled:el.firstElementChild.getBoundingClientRect().width}));
   assert(range.full>0&&Math.abs(range.filled-range.full*known/total)<1.1,JSON.stringify(range));
  };
  await checkCoverage(4,5);
  assert.deepEqual(await rows.allTextContents(),['2 mit gemeldeter Anwesenheit','2 ohne gemeldete Anwesenheit','1 unbekannt']);
  assert.match(await scope.textContent(),/^Sichtbare Zonen:/);
  assert(await scope.evaluate(el=>el.clientWidth>=el.scrollWidth));
  const filter=host.getByRole('button',{name:'Nur anwesende Zonen',exact:true});
  const chip=filter.locator('.ps-zone-filter-count');
  const chipHidden=async()=>{assert.equal(await chip.isVisible(),false);assert.equal(await filter.getAttribute('aria-description'),null);};
  const chipReports=async n=>{assert.equal(await chip.isVisible(),true);assert.equal(await chip.textContent(),String(n));assert.equal(await filter.getAttribute('aria-description'),n===1?'1 Zone meldet Anwesenheit':n+' Zonen melden Anwesenheit');};
  await chipHidden();
  const reads=await page.evaluate(()=>count);
  await page.evaluate(()=>push());assert.deepEqual(await rows.allTextContents(),['1 mit gemeldeter Anwesenheit','2 ohne gemeldete Anwesenheit','2 unbekannt']);
  await checkCoverage(3,5);
  await page.evaluate(()=>allUnknown());await checkCoverage(0,5);
  assert.deepEqual(await rows.allTextContents(),['0 mit gemeldeter Anwesenheit','0 ohne gemeldete Anwesenheit','5 unbekannt']);
  await page.evaluate(()=>restore());await checkCoverage(4,5);
  const anchorBadge=host.locator('[data-ps-presence-anchor="binary_sensor.test_zone_0"]');
  for(const mode of ['foreign','missing-id','missing-row','bad-attributes','missing-attributes','inherited-id','inherited-key']){
   await page.evaluate(mode=>identityCase(mode),mode);
   assert.equal(await anchorBadge.getAttribute('data-state'),'unknown',mode);
   await checkCoverage(3,5);
   assert.deepEqual(await rows.allTextContents(),['1 mit gemeldeter Anwesenheit','2 ohne gemeldete Anwesenheit','2 unbekannt']);
   await filter.press('Enter');assert.equal(await anchorBadge.isVisible(),false,mode);
   await host.getByText('1 anwesende Zone · 2 mit unbekannter Anwesenheit',{exact:true}).waitFor();
   await filter.press('Enter');await scope.waitFor();await checkCoverage(3,5);
   await page.evaluate(()=>restore());await checkCoverage(4,5);
   assert.equal(await anchorBadge.getAttribute('data-state'),'on');
  }
  assert.equal(await page.evaluate(()=>count),reads,'identity mismatch and restore must not issue a WS read');

  await page.evaluate(()=>push());await checkCoverage(3,5);
  await filter.press('Enter');assert.equal(await scope.count(),0);assert.equal(await coverage.count(),0);
  await host.getByText('1 anwesende Zone · 2 mit unbekannter Anwesenheit',{exact:true}).waitFor();
  await chipReports(1);
  await filter.press('Enter');await scope.waitFor();await checkCoverage(3,5);
  await page.evaluate(()=>revoke());assert.equal(await scope.count(),0);assert.equal(await coverage.count(),0);await chipHidden();
  // Ordinary cards continue to report State; that is not a new aggregate
  // authority. Subsequent State updates and filter toggles cannot revive it.
  await page.evaluate(()=>restore());assert.equal(await host.locator('[data-ps-zone-overview] [data-ps-presence-anchor]').count(),5);assert.equal(await anchorBadge.getAttribute('data-state'),'on');await chipHidden();
  await filter.press('Enter');await chipHidden();await filter.press('Enter');await chipHidden();assert.equal(await scope.count(),0);
  assert.equal(await page.evaluate(()=>count),reads);
  for(const mode of ['old','wrong']){
   const baseline=await page.evaluate(mode=>openCase(mode),mode);
   await page.waitForFunction(c=>window.count>c,baseline);
   await host.getByText('5 Habitus-Zonen',{exact:true}).waitFor();
   assert.equal(await scope.count(),0);await chipReports(2);
  }
  if(bundled){
   const status=()=>page.evaluate(()=>houseWatchStatus());
   const cards=host.locator('[data-ps-zone-overview] [data-ps-presence-anchor]');
   const fresh=async()=>{const n=(await status()).reads;await page.evaluate(()=>openCase('exact'));await scope.waitFor();await checkCoverage(4,5);await chipHidden();assert.equal((await status()).reads,n+1);assert.equal((await status()).active,1);};
   const neutral=async(retired=false)=>{await scope.waitFor({state:'detached'});assert.equal(await coverage.count(),0);assert.equal(await cards.count(),5);assert.equal((await status()).active,0);if(retired)await chipHidden();};
   await page.evaluate(()=>restore());await fresh();const beforeEvent=await status();await page.evaluate(()=>houseEvent());await neutral(true);
   await page.evaluate(()=>{restore();houseEvent();});await page.waitForTimeout(100);assert.equal(await scope.count(),0);await chipHidden();assert.equal((await status()).reads,beforeEvent.reads);
   // ACK must precede the only ordinary workspace read; denied/missing proofs keep cards but no aggregate.
   await page.evaluate(()=>{houseWatchMode='hold';openCase('exact');});await page.waitForFunction(()=>houseWatchStatus().waiting===1);assert.equal((await status()).reads,beforeEvent.reads);
   await page.evaluate(()=>{const w=houseWatches.find(w=>w.active&&w.resolve);const release=w.resolve;w.resolve=null;release(true);houseWatchMode='allow';});await scope.waitFor();await checkCoverage(4,5);assert.equal((await status()).reads,beforeEvent.reads+1);
   const heldStart=(await status()).reads;await page.evaluate(()=>{holdHouseRead=true;openCase('exact');});await page.waitForFunction(()=>houseWatchStatus().held);assert.equal((await status()).reads,heldStart+1);
   await page.evaluate(()=>{houseEvent();heldHouseRead();});await cards.last().waitFor();await neutral();assert.equal((await status()).reads,heldStart+1);
   await fresh();const beforeRole=(await status()).reads;await page.evaluate(()=>houseRole(false));await neutral(true);await page.evaluate(()=>houseRole(true));await page.waitForTimeout(100);assert.equal(await scope.count(),0);assert.equal((await status()).reads,beforeRole);
   await fresh();const beforeVisibility=(await status()).reads;await page.evaluate(()=>houseVisibility(true));await neutral(true);await page.evaluate(()=>houseVisibility(false));await page.waitForTimeout(100);assert.equal(await scope.count(),0);assert.equal((await status()).reads,beforeVisibility);
   await fresh();const beforePageHide=(await status()).reads;await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await neutral(true);await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));assert.equal(await scope.count(),0);assert.equal((await status()).reads,beforePageHide);
   await fresh();const beforeUtility=(await status()).reads;await host.evaluate(el=>el.withdrawHousePresence());await neutral(true);assert.equal((await status()).reads,beforeUtility);
   await page.evaluate(()=>{houseWatchMode='deny';openCase('exact');});await cards.last().waitFor();await neutral();assert.equal((await status()).reads,beforeUtility+1);
   await page.evaluate(()=>{houseWatchMode='allow';houseNoWatch(true);openCase('exact');});await cards.last().waitFor();await neutral();assert.equal((await status()).reads,beforeUtility+2);
   await page.evaluate(()=>{houseNoWatch(false);houseRole(false);openCase('exact');});await cards.last().waitFor();await neutral();assert.equal((await status()).reads,beforeUtility+3);
   await page.evaluate(()=>houseRole(true));await fresh();await host.evaluate(el=>el.remove());assert.equal((await status()).active,0);
   console.log('PASS synthetic App shared house registry witness',width,'ACK before one ordinary read, held reply/revoke/restore, role/hidden/utility/drain, denied/missing/read-only ordinary cards, no extra queries');
  }
  console.log((bundled?'App packed':'Native')+' '+width+': visible-scope presence, explicit unknown, restored evidence and stale roster handled, filter and old backend preserved; no query from display');await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
