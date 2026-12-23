'use strict';
// Actual canonical native renderer with scoped synthetic Home Assistant WS.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  const root=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
  const files={'brain-v7.js':'native_brain.js','brain-scene-v5.js':'shared_brain_scene.js'};
  const origin='http://native-zone-jumps.fixture';
  await page.route(origin+'/**',route=>{
   const name=files[new URL(route.request().url()).pathname.split('/').pop()];
   return name?route.fulfill({contentType:'text/javascript',path:path.join(root,name)}):
    route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.route(url=>url.origin!==origin,route=>route.abort());
  await page.goto(origin+'/pilotsuite-zone');
  await page.addScriptTag({path:path.join(root,'zone.js')});
  await page.locator('ps-zone-action').evaluate((host,width)=>{
   const a='binary_sensor.office',b='binary_sensor.bath',rule='automation.fixture';
   const connection=Object.assign(new EventTarget(),{connected:true});
   const names=['Arbeitszimmer und Bildschirmarbeitsbereich mit außergewöhnlich langem Namen','Außenbereich mit Terrasse und Zugang zum Erdkeller','Werkstattbereich und Nebenräume mit langem Namen'];
   const roster=[{anchor:a,name:'Arbeitszimmer. Zonenpräsenz.',state:'on'},
    {anchor:b,name:'Badbereich.',state:'off'},...Array.from({length:11},(_,i)=>({
     anchor:'binary_sensor.extra_'+i,name:(names[i]??('Weiterer Habitusbereich '+(i+1)))+'.',state:['on','off','unknown'][i]??'off'
    }))];
   window.longNames=names;const states=Object.fromEntries(roster.map(row=>[row.anchor,{entity_id:row.anchor,state:row.state,attributes:{}}]));
   const options={connection,states,user:{id:'fixture-owner',is_admin:true},
    entities:{},panels:{'pilotsuite-zone':{title:'PilotSuite',url_path:'pilotsuite-zone'},'pilotsuite-dokumentation':{url_path:'pilotsuite-dokumentation'},'pilotsuite-swagger':{url_path:'pilotsuite-swagger'}},panelContract:{legacy:false}};
   window.trace=[];window.hold=true;window.release=null;window.panel=host;window.options=options;
   history.replaceState({psNativeHostZone:{view:'editor',anchor:null,room:null,actor:'fixture-owner'}},'');
   host.narrow=width===320;
   host.hass={...options,callWS:async req=>{
    const op=req.type.split('/').pop();trace.push([op,req.anchor??null,req.operation??null,req.include_device_scope===true]);
    if(op==='workspace'){
     if(!req.anchor){if(window.hold)return new Promise(resolve=>window.release=()=>resolve({zones:roster}));return {zones:roster};}
     if(!roster.some(row=>row.anchor===req.anchor))throw Error('wrong anchor');
     return {zone:roster.find(row=>row.anchor===req.anchor).name,presence:'unknown',members:[],sensors:{items:[]},scenes:[],rule_parameters:[],subrooms:[]};
    }
    if(op==='brain_topology')return {rules:[{entity:rule,editor_id:'fixture',name:'Testautomation',sources:[],targets:[],steps:[]}]};
    if(op==='automation_yaml'&&req.operation==='read'&&req.entity===rule)
     return {yaml:'alias: Testautomation\n',revision:'fixture'};
    if(op==='brain_runs')return {runs:[],active_paths:[]};
    throw Error('unsupported request '+op);
   }};
   window.open=(id,select)=>host.openView(id,select?{anchor:a,room:null}:null);
   window.invalidate=()=>{host.hass={...host.ha,entities:{revision:1}};};
   window.downgrade=()=>{host.hass={...host.ha,user:{id:'fixture-owner',is_admin:false}};};
   window.restore=()=>{host.hass={...host.ha,user:{id:'fixture-owner',is_admin:true}};};
  },width);
  const host=page.locator('ps-zone-action');
  const main=host.getByRole('navigation',{name:'PilotSuite',exact:true});
  const branch=main.locator('[data-ps-native-zone-nav]');
  const reveal=branch.locator('summary');
  const choices=branch.getByRole('navigation',{name:'Direkt zur Habitus-Zone',exact:true});
  const jump=label=>choices.getByRole('button',{name:label,exact:true});
  const title=name=>host.getByRole('heading',{name,level:1,exact:true});
  const ws=()=>page.evaluate(()=>trace.filter(([op,,,deviceScope])=>op==='workspace'&&!deviceScope).map(row=>row.slice(0,3)));
  await title('Zonen-Editor').waitFor();
  assert.equal(await reveal.isVisible(),false);
  assert.deepEqual(await ws(),[]);
  await main.getByRole('button',{name:'Habitus-Zonen',exact:true}).press('Enter');
  await page.waitForFunction(()=>typeof window.release==='function');
  assert.equal(await reveal.isVisible(),false);
  await page.evaluate(()=>{window.hold=false;window.release();});
  await reveal.waitFor();
  assert.equal(await main.count(),1);
  assert.equal(await host.getByRole('button',{name:'Home Assistant-Menü öffnen'}).isVisible(),width===320);
  const typography=async()=>{
   const base=await main.getByRole('button',{name:'Habitus-Zonen',exact:true}).evaluate(el=>{const c=getComputedStyle(el);return [c.fontSize,c.fontWeight,c.lineHeight]});
   for(const control of [main.locator('[data-ps-nav-branch="editor"] > summary'),...await main.getByRole('group',{name:'Wiki und API'}).getByRole('link').all()]){
    const actual=await control.evaluate(el=>{const c=getComputedStyle(el),b=el.getBoundingClientRect();return {style:[c.fontSize,c.fontWeight,c.lineHeight],height:b.height,left:b.left,right:b.right}});
    assert.deepEqual(actual.style,base,'same-level navigation typography matches its ordinary button');
    assert(actual.height>=44&&actual.left>=0&&actual.right<=width,'main navigation retains touch target and viewport fit');
   }
   assert.equal(await main.getByRole('group',{name:'Wiki und API'}).getByRole('link').count(),3);
  };
  await typography();
  const measureNav=()=>main.evaluate(el=>{
   const controls=[...el.querySelectorAll(':scope>button,:scope>.shell-nav-branch>summary,:scope>.shell-nav-wiki a,:scope>[data-ps-native-zone-nav]>button,:scope>[data-ps-native-zone-nav]>details>summary')];
   const boxes=controls.map(control=>({name:control.textContent,box:control.getBoundingClientRect()}));
   const byName=name=>boxes.find(item=>item.name===name).box;
   const overlap=boxes.some(({box:a},i)=>boxes.slice(i+1).some(({box:b})=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5));
   const docs=['Dokumentation','Änderungsverlauf','Swagger'].map(byName);
   return {height:el.getBoundingClientRect().height,display:getComputedStyle(el).display,primaryRow:Math.abs(byName('Habitus-Zonen').top-byName('3D-Brain').top)<2,
    fits:boxes.every(({box:b})=>b.height>=44&&b.width>=44&&b.left>=-.5&&b.right<=innerWidth+.5),overlap,
    docsOneRow:docs.every(b=>Math.abs(b.top-docs[0].top)<2),docsSpacing:docs.slice(1).every((b,i)=>Math.abs(b.top-docs[i].top)>=2||b.left-docs[i].right>=4)};
  });
  const compactNav=await measureNav();
  assert(compactNav.fits&&!compactNav.overlap&&compactNav.primaryRow,'all primary and utility targets remain visible, separate and directly reachable');
  if(width===320){
   assert(compactNav.display==='grid'&&compactNav.height<=320&&compactNav.docsSpacing,'narrow host can safely wrap the utility row '+JSON.stringify(compactNav));
   // HA content uses an edge-to-edge sans-serif body; the fixture also
   // exercises the more constrained browser-default margin/font above.
   const oldStyle=await page.evaluate(()=>{const old=document.body.getAttribute('style');document.body.style.margin='0';document.body.style.fontFamily='sans-serif';return old;});
   try{const exact=await measureNav();assert(exact.fits&&!exact.overlap&&exact.primaryRow&&exact.height<=280&&exact.docsOneRow&&exact.docsSpacing,'mobile nav takes fewer rows without hiding destinations '+JSON.stringify(exact));}
   finally{await page.evaluate(old=>old===null?document.body.removeAttribute('style'):document.body.setAttribute('style',old),oldStyle);}
  }
  else assert.equal(compactNav.display,'flex','wide navigation retains its original layout');
  const choiceWidth=async()=>{
   const p=await reveal.boundingBox();
   assert(p.x>=0&&p.x+p.width<=width&&p.height>=44);
  };
  const longNames=await page.evaluate(()=>window.longNames);
  const expected=['Arbeitszimmer','Badbereich',...Array.from({length:11},(_,i)=>longNames[i]??('Weiterer Habitusbereich '+(i+1)))];
  for(const [index,label] of ['Anwesend','Nicht anwesend','Anwesenheit unbekannt'].entries()){
   const badge=host.locator('.ps-zone-open [data-ps-presence-anchor="binary_sensor.extra_'+index+'"]');
   await badge.waitFor();assert.equal(await badge.textContent(),label);
   const result=await badge.evaluate(el=>{
    const card=el.closest('.ps-zone-open'),title=card.querySelector('strong'),chevron=card.querySelector('.ps-zone-chevron'),text=el.ownerDocument.createRange();text.selectNodeContents(el);
    const b=el.getBoundingClientRect(),t=title.getBoundingClientRect(),c=chevron.getBoundingClientRect(),p=card.getBoundingClientRect();const lines=[...text.getClientRects()].filter(x=>x.width>0);
    return {lines:lines.length,fit:lines.every(x=>x.left>=b.left-.5&&x.right<=b.right+.5)&&b.left>=p.left&&b.right<=c.left&&t.bottom<=b.top&&p.left>=0&&p.right<=innerWidth&&p.height>=44};
   });
   assert(result.fit,'actual presence text/title and chevron remain within original touch card');
   if(index<2)assert.equal(result.lines,1,'known presence state remains on one line');
   else assert(result.lines>=1&&result.lines<=2,'unknown can wrap naturally at word boundary');
  }
  for(const [caption,destination,mode] of [['Geräte verwalten','Zonen-Editor','editor'],['3D-Brain','3D-Brain','brain'],['Einstellungen','Einstellungen','settings']]){
   const nav=main.getByRole('button',{name:caption,exact:true});
   if(mode==='editor'){
    const disclosure=main.locator('[data-ps-nav-branch=editor]');
    if(!await disclosure.evaluate(el=>el.open))await disclosure.locator('summary').press('Enter');
   }
   await nav.press('Enter');await title(destination).waitFor();
   if(mode==='brain')await host.getByRole('heading',{name:'Karte aller Habituszonen'}).waitFor();
   const before=await ws();await choiceWidth();await typography();
   await reveal.press('Enter');
   assert.deepEqual(await choices.getByRole('button').allTextContents(),expected);
   assert.deepEqual(await ws(),before,'expanding reuses roster without request');
   await jump('Badbereich').press('Enter');await title('Badbereich').waitFor();
   assert.equal(await title('Badbereich').evaluate(el=>el.getRootNode().activeElement===el),true);
   assert.deepEqual((await ws()).slice(before.length),[['workspace','binary_sensor.bath',null]]);
   assert.equal(await host.getByText('Habitus-Zonen wechseln',{exact:true}).count(),0);
   await page.goBack();await title(destination).waitFor();
   assert.equal(await page.evaluate(()=>history.state?.psNativeHostZone.view),mode);
  }
  await page.evaluate(()=>window.open('rules',true));
  const yaml=host.getByText('Erweitert: YAML',{exact:true});
  await yaml.press('Enter');
  const field=host.getByRole('textbox',{name:'YAML der Originalregel: Testautomation',exact:true});
  await field.fill('alias: Entwurf\n');
  await reveal.press('Enter');await jump('Arbeitszimmer').press('Enter');
  const guard=host.getByRole('region',{name:'Ungespeicherte Änderungen',exact:true});
  await guard.getByText(/ungespeicherte YAML-Entwürfe/).waitFor();
  assert.equal(await guard.getByRole('button',{name:'Im Editor bleiben'}).evaluate(el=>el.getRootNode().activeElement===el),true);
  await guard.getByRole('button',{name:'Im Editor bleiben'}).press('Enter');
  assert.equal(await field.inputValue(),'alias: Entwurf\n');
  assert.equal(await jump('Arbeitszimmer').evaluate(el=>el.getRootNode().activeElement===el),true);
  await jump('Arbeitszimmer').press('Enter');
  await guard.getByRole('button',{name:'Entwürfe verwerfen und weiter'}).press('Enter');
  await title('Arbeitszimmer').waitFor();
  await page.goBack();await title('Automationen und Szenen').waitFor();
  assert.equal(await page.evaluate(()=>history.state.psNativeHostZone.anchor),'binary_sensor.office');
  if(!await field.isVisible())await yaml.press('Enter');
  assert.equal(await field.inputValue(),'alias: Testautomation\n');
  await reveal.press('Enter');const stale=await jump('Badbereich').elementHandle(),before=await ws();
  await page.evaluate(()=>window.invalidate());
  assert.equal(await reveal.isVisible(),false);
  await stale.evaluate(el=>el.click());assert.deepEqual(await ws(),before);
  await main.getByRole('button',{name:'Habitus-Zonen',exact:true}).press('Enter');
  await reveal.waitFor();
  await reveal.press('Enter');await jump('Badbereich').waitFor();
  const revoked=await jump('Badbereich').elementHandle();
  await page.evaluate(()=>window.downgrade());
  assert.equal(await reveal.isVisible(),false);
  const afterDowngrade=await ws();
  await revoked.evaluate(el=>el.click());assert.deepEqual(await ws(),afterDowngrade);
  assert.equal(await page.evaluate(()=>trace.some(([op,,operation])=>op==='automation_yaml'&&operation!=='read'||['call_service','confirm','preview'].includes(op))),false);
  assert.equal(page.context().pages().length,1);assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
  console.log(width+': canonical one menu, exact names/jumps from editor/brain/settings, focus and Back, dirty rule guard, revoked stale roster inert');
  await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
