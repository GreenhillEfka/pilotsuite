'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const bundled of [false,true])for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  await page.route('http://feedback.fixture/**',route=>route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='feedback.fixture',route=>route.abort());await page.goto('http://feedback.fixture/');
  await page.addScriptTag({path:path.resolve(__dirname,bundled?'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'../custom_components/pilotsuite_single_action/zone.js')});
  const host=page.locator('ps-zone-action');
  await host.evaluate((el,bundled)=>{
   const anchor='binary_sensor.demo',leaf='switch.fixture',connection=Object.assign(new EventTarget(),{connected:true}),states={},entities={};
   const rows=['a','b','c','d','e'].map(key=>{
    const entity='automation.'+key;states[entity]={entity_id:entity,state:'on',attributes:{id:key,friendly_name:'Regel '+key}};
    entities[entity]={entity_id:entity,area_id:'demo',labels:['demo'],platform:'automation'};
    return {entity,name:'Regel '+key,editor_id:key,sources:[],targets:[]};
   });
   entities[anchor]={entity_id:anchor,area_id:'demo',labels:['habitus_zone','demo'],platform:'fixture'};
   states[anchor]={entity_id:anchor,state:'on',attributes:{device_class:'occupancy'}};
   entities[leaf]={entity_id:leaf,area_id:'demo',labels:['demo'],platform:'fixture'};
   states[leaf]={entity_id:leaf,state:'on',attributes:{}};
   const edge=(from,to,state)=>({from_rule:'automation.'+from,to_rule:'automation.'+to,entity:leaf,to:state,action_path:'action/0',trigger_index:0});
   const feedback_review={schema:'pilotsuite/configured-feedback/1',anchor,coverage:'loaded_enabled_direct_subset',reviewed_rules:5,incomplete:true,truncated:false,
    cycles:[{opposing_states:true,edges:[edge('a','b','on'),edge('b','a','off')]},{opposing_states:false,edges:[edge('c','c','on')]},{opposing_states:false,edges:[edge('foreign','foreign','on')]}]};
   window.calls=[];window.holdFeedback=false;window.pendingFeedback=null;window.ruleWatches=[];
   const watchNativeRuleScope=invalidate=>{const t={invalidate,stopped:false};ruleWatches.push(t);return {ready:Promise.resolve(true),stop(){t.stopped=true;}};};
   const options={connection,user:{id:'fixture-owner',is_admin:true},states,...(bundled?{watchNativeRuleScope}:{entities}),panels:{},panelContract:{legacy:false},
    async callWS(req){const key=req.type.split('/').pop();calls.push([key,req.anchor??null]);
     if(key==='workspace')return req.anchor?{zone:'Testzone',members:[],scenes:[],rule_parameters:[],subrooms:[]}:{zones:[{anchor,name:'Testzone'}]};
     if(key==='brain_topology'){if(window.holdFeedback)return new Promise(resolve=>window.pendingFeedback=()=>resolve({rules:rows,feedback_review}));return {rules:rows,feedback_review};}
     throw Error('unexpected command');}};
   if(bundled)el.dataset.pilotAppShell='true';el.hass=options;window.panel=el;window.options=options;
   el.openView('rules',{anchor,section:'rules'});
  },bundled);
  const summary=host.locator('[data-ps-rule-feedback]');await summary.waitFor();
  await summary.getByText('2 mögliche konfigurierte Kette(n) in dieser Zone.',{exact:false}).waitFor();
  assert.equal(await summary.getByText('Gegengerichtete Zustände in der Kette möglich.',{exact:true}).count(),1);
  assert.equal(await summary.getByText('Erneuter Zustandswechsel nicht belegt; gleichlautende Befehle können wirkungslos bleiben.',{exact:true}).count(),1);
  assert.equal(await summary.getByText('automation.foreign',{exact:false}).count(),0);
  assert.match(await summary.textContent(),/keine|Keine Aktivierung oder Sperre/);
  assert.match(await summary.textContent(),/Ausschnitt unvollständig/);
  assert(await summary.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  const reads=()=>page.evaluate(()=>window.calls),before=await reads();
  assert.equal(before.filter(x=>x[0]==='brain_topology').length,1);assert(!before.some(x=>x[0]!=='workspace'&&x[0]!=='brain_topology'));
  await summary.getByRole('button',{name:'Zur Regelkarte: Regel b',exact:true}).click();
  assert(await host.locator('.zone-rule-card').filter({has:page.getByRole('heading',{name:'Regel b',exact:true})}).evaluate(el=>el.getRootNode().activeElement===el));
  const search=host.getByRole('searchbox');await search.fill('Regel c');assert.equal(await summary.getByRole('button',{name:'Zur Regelkarte: Regel b',exact:true}).isVisible(),false);await search.fill('');
  assert.deepEqual(await reads(),before);
  // A distinct State object with an identical reported value, timestamps and
  // attributes is a replacement, not the captured current leaf.
  await page.evaluate(()=>{const {panel,options}=window;window.oldLeaf=options.states['switch.fixture'];options.states['switch.fixture']={...oldLeaf};panel.hass={...options,states:{...options.states}};});
  assert.equal(await summary.getByText('Gegengerichtete Zustände in der Kette möglich.',{exact:true}).count(),0);
  assert.equal(await summary.getByText('Erneuter Zustandswechsel nicht belegt; gleichlautende Befehle können wirkungslos bleiben.',{exact:true}).count(),0);
  await page.evaluate(()=>{const {panel,options}=window;options.states['switch.fixture']=oldLeaf;panel.hass={...options,states:{...options.states}};});
  assert.equal(await summary.getByText('Gegengerichtete Zustände in der Kette möglich.',{exact:true}).count(),0);
  // Hold a new exact topology response, observe a same-value replacement,
  // then restore the actual original object BEFORE releasing the old result.
  await page.evaluate(()=>{window.pendingFeedback=null;window.holdFeedback=true;window.panel.openView('rules',{anchor:'binary_sensor.demo',section:'rules'});});
  await page.waitForFunction(()=>typeof pendingFeedback==='function');
  await page.evaluate(()=>{const {panel,options}=window;const old=options.states['switch.fixture'];
    options.states['switch.fixture']={...old};panel.hass={...options,states:{...options.states}};
    options.states['switch.fixture']=old;panel.hass={...options,states:{...options.states}};
    window.pendingFeedback();window.pendingFeedback=null;window.holdFeedback=false;
  });
  await summary.getByText('Keine mögliche Kette im geprüften direkten Ausschnitt bestätigt.',{exact:false}).waitFor();
  assert.equal(await summary.getByText('Gegengerichtete Zustände in der Kette möglich.',{exact:true}).count(),0);
  // A genuinely deliberate new read can recover the current exact leaf.
  await page.evaluate(()=>window.panel.openView('rules',{anchor:'binary_sensor.demo',section:'rules'}));
  await summary.getByText('2 mögliche konfigurierte Kette(n) in dieser Zone.',{exact:false}).waitFor();
  // Changing the observed affected leaf invalidates both prior chains, no automatic renewal.
  await page.evaluate(()=>{const {panel,options}=window;options.states['switch.fixture']={...options.states['switch.fixture'],state:'off'};panel.hass={...options,states:{...options.states}};});
  assert.equal(await summary.getByText('Gegengerichtete Zustände in der Kette möglich.',{exact:true}).count(),0);
  assert.equal(await summary.getByText('Erneuter Zustandswechsel nicht belegt; gleichlautende Befehle können wirkungslos bleiben.',{exact:true}).count(),0);
  await page.evaluate(()=>{const {panel,options}=window;options.states['switch.fixture']={...options.states['switch.fixture'],state:'on'};panel.hass={...options,states:{...options.states}};window.pendingFeedback=null;window.holdFeedback=true;panel.openView('rules',{anchor:'binary_sensor.demo',section:'rules'});});
  await page.waitForFunction(()=>typeof pendingFeedback==='function');
  await page.evaluate(()=>{const {panel,options}=window;options.states['automation.b']={...options.states['automation.b'],attributes:{id:'replacement'}};panel.hass={...options,states:{...options.states}};window.pendingFeedback();window.holdFeedback=false;});
  await summary.getByText('1 mögliche konfigurierte Kette(n) in dieser Zone.',{exact:false}).waitFor();
  assert.equal(await summary.getByText('Gegengerichtete Zustände in der Kette möglich.',{exact:true}).count(),0);
  const after=await reads();assert.equal(after.filter(x=>x[0]==='brain_topology').length,4);
  if(bundled){
   // The actual App facade callback clears all provenance and feedback from
   // the same mounted rule view, without touching ordinary controls or reads.
   const ordinary=await host.locator('.zone-rule-card').filter({has:page.getByRole('heading',{name:'Regel c',exact:true})}).elementHandle();
   await page.evaluate(()=>window.ruleWatches.filter(t=>!t.stopped).forEach(t=>t.invalidate()));
   assert.equal(await summary.isVisible(),false);assert.equal(await ordinary.evaluate(el=>el.isConnected),true);assert.deepEqual(await reads(),after);
   assert.equal(await page.evaluate(()=>ruleWatches.at(-1).stopped),true);
   const retry=host.getByRole('button',{name:'Regelstruktur erneut laden',exact:true});await retry.waitFor();
   await page.evaluate(()=>{const {panel,options}=window;options.states['automation.b']={...options.states['automation.b'],attributes:{id:'b'}};panel.hass={...options,states:{...options.states}};});
   await retry.click();await summary.getByText('2 mögliche konfigurierte Kette(n) in dieser Zone.',{exact:false}).waitFor();
  }
  const beforeRoleLoss=await reads();await page.evaluate(()=>{window.panel.hass={...window.options,user:{id:'fixture-owner',is_admin:false}};});
  assert.equal(await summary.isVisible(),false);assert.deepEqual(await reads(),beforeRoleLoss);
  await page.close();console.log((bundled?'App ':'Native ')+width+': configured possible cycle/self, exact focus, unsupported/foreign unknown, same-value leaf replacement and pending restore latch, changed leaf/held rule replacement/role withdraw, no added request/action');
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
