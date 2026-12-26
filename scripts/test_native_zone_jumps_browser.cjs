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
   const roster=[{anchor:a,name:'Arbeitszimmer · Zonenpräsenz ·',state:'on'},
    {anchor:b,name:'Badbereich •',state:'off'},...Array.from({length:11},(_,i)=>({
     anchor:'binary_sensor.extra_'+i,name:(names[i]??('Weiterer Habitusbereich '+(i+1)))+['.',' ·',' •','．','․'][i%5],state:['on','off','unknown'][i]??'off'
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
  await title('Geräte verwalten').waitFor();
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
  const measureNav=(withoutCompact=false)=>main.evaluate((el,withoutCompact)=>{
   const root=el.getRootNode(),sheets=[...root.adoptedStyleSheets];
   if(withoutCompact){
    const compact=sheets.filter(sheet=>[...sheet.cssRules].some(rule=>rule.cssText.includes('.shell-nav:has(')&&rule.cssText.includes('grid-template-columns')));
    if(compact.length!==1)throw Error('expected exactly one responsive compact navigation stylesheet');
    root.adoptedStyleSheets=sheets.filter(sheet=>sheet!==compact[0]);
   }
   try{
    const controls=[...el.querySelectorAll(':scope>button,:scope>.shell-nav-branch>summary,:scope>.shell-nav-wiki a,:scope>[data-ps-native-zone-nav]>button,:scope>[data-ps-native-zone-nav]>details>summary')];
    const boxes=controls.map(control=>{const box=control.getBoundingClientRect(),range=control.ownerDocument.createRange();range.selectNodeContents(control);const lines=[...range.getClientRects()].filter(r=>r.width>0&&r.height>0);
     const walker=control.ownerDocument.createTreeWalker(control,NodeFilter.SHOW_TEXT);let wordFit=true,node;
     while(node=walker.nextNode())for(const word of node.data.matchAll(/\p{L}+/gu)){range.setStart(node,word.index);range.setEnd(node,word.index+word[0].length);if([...range.getClientRects()].filter(r=>r.width>0&&r.height>0).length!==1)wordFit=false;}
     const inside=r=>r.left>=box.left-.75&&r.right<=box.right+.75&&r.top>=box.top-.75&&r.bottom<=box.bottom+.75;
     if(control.matches('[data-ps-native-zone-nav]>details>summary')){
      const name=control.getAttribute('aria-label'),glyph=control.querySelector(':scope > span[aria-hidden="true"]');
      // Current disclosure is a real CSS chevron, not a literal text arrow.
      // Keep exactly one accessible control and require its visible physical glyph.
      if(name!=='Habitus-Zonen direkt wählen'||control.textContent!==''||control.children.length!==1||control.firstElementChild!==glyph||!glyph)
       throw Error('exact zone disclosure label and chevron are required');
      const gb=glyph.getBoundingClientRect(),gc=getComputedStyle(glyph),cc=getComputedStyle(control);
      // A positive rectangle and border alone do not prove paint when the
      // element explicitly clips/masks its own content. Empty/unavailable
      // computed properties are tolerated for older browser engines only.
      const unmasked=value=>value==null||value===''||value==='none';
      const visible=c=>c.display!=='none'&&c.visibility==='visible'&&Number(c.opacity)>0&&c.contentVisibility!=='hidden'&&
       [c.clipPath,c.webkitClipPath,c.maskImage,c.webkitMaskImage].every(unmasked);
      const paint=c=>c!=='transparent'&&!/^rgba\([^)]*,\s*0(?:\.0+)?\)$/i.test(c);
      const painted=gc.borderRightStyle==='solid'&&gc.borderBottomStyle==='solid'&&parseFloat(gc.borderRightWidth)>0&&parseFloat(gc.borderBottomWidth)>0&&paint(gc.borderRightColor)&&paint(gc.borderBottomColor);
      return {name,box,wordFit,textFit:visible(cc)&&visible(gc)&&painted&&gb.width>0&&gb.height>0&&inside(gb)};
     }
     return {name:control.textContent,box,wordFit,textFit:lines.length>0&&lines.every(inside)};
    });
    const byName=name=>{const exact=boxes.filter(item=>item.name===name);if(exact.length!==1)throw Error('expected exactly one measured control: '+name);return exact[0].box;};
    const sameRow=(a,b)=>Math.abs(byName(a).top-byName(b).top)<2;
    const overlap=boxes.some(({box:a},i)=>boxes.slice(i+1).some(({box:b})=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5));
    const docs=['Dokumentation','Änderungsverlauf','Swagger'].map(byName);
    return {height:el.getBoundingClientRect().height,display:getComputedStyle(el).display,primaryRow:sameRow('Habitus-Zonen','3D-Brain'),
     secondaryPairs:sameRow('Zonen-Editor','Automationen')&&sameRow('Szenen','Styx · Zonenauskunft')&&sameRow('Einstellungen','Diagnose'),
     arrowRow:sameRow('Habitus-Zonen','Habitus-Zonen direkt wählen'),wordsFit:boxes.every(({wordFit})=>wordFit),
     fits:boxes.every(({box:b,textFit})=>textFit&&b.height>=44&&b.width>=44&&b.left>=-.5&&b.right<=innerWidth+.5),overlap,
     docsOneRow:docs.every(b=>Math.abs(b.top-docs[0].top)<2),docsSpacing:docs.slice(1).every((b,i)=>Math.abs(b.top-docs[i].top)>=2||b.left-docs[i].right>=4)};
   }finally{if(withoutCompact)root.adoptedStyleSheets=sheets;}
  },withoutCompact);
  const compactNav=await measureNav();
  assert(compactNav.fits&&!compactNav.overlap&&compactNav.primaryRow,'all primary and utility labels and targets remain visible, separate and directly reachable '+JSON.stringify(compactNav));
  if(width===320){
   const assertCompact=async(label,allowance=44.5)=>{
    const actual=await measureNav(),original=await measureNav(true);
    const sidePadding=await main.getByRole('button',{name:'Habitus-Zonen',exact:true}).evaluate(el=>{const c=getComputedStyle(el),r=getComputedStyle(document.documentElement);return {left:parseFloat(c.paddingLeft),right:parseFloat(c.paddingRight),rem:parseFloat(r.fontSize),display:getComputedStyle(el.parentElement).display}});
    assert(sidePadding.display==='grid'&&Math.abs(sidePadding.left-sidePadding.rem/4)<.05&&Math.abs(sidePadding.right-sidePadding.rem/4)<.05,'actual narrow primary grid and physical insets '+JSON.stringify(sidePadding));
    const details=label+' '+JSON.stringify({actual,original});
    assert(actual.display==='grid'&&actual.fits&&!actual.overlap&&actual.primaryRow&&actual.arrowRow&&actual.secondaryPairs&&actual.wordsFit&&actual.docsSpacing,details);
    // Compare the same named controls at the same actual runtime font. When
    // old flex already keeps the primary pair visible, compacting cannot make
    // it taller. When the old layout splits that pair, retain immediate Brain
    // access with at most one extra touch row at standard font scale.
    assert(actual.height<=original.height+(original.primaryRow ? .5 : allowance),details);
    if(original.primaryRow&&actual.docsOneRow&&!original.docsOneRow)
      assert(actual.height<=original.height-20,'one utility row saved with measurable compactness '+details);
    if(process.env.PILOTSUITE_VISUAL_SCREENSHOTS)await main.screenshot({path:path.join(process.env.PILOTSUITE_VISUAL_SCREENSHOTS,'native-nav-'+label+'-320.png')});
   };
   await assertCompact('default');
   const oldStyle=await page.evaluate(()=>({body:document.body.getAttribute('style'),root:document.documentElement.getAttribute('style')}));
   try{
    // The genuine HA shell uses sans-serif edge-to-edge; explicitly exercise
    // the wider monospaced fallback too, without assuming its measured height
    // or forcing every utility label into a single row.
    for(const [family,margin,fontSize,label] of [['sans-serif','0','16px','ha-sans'],['monospace','8px','16px','wide-fallback'],['"DejaVu Sans Mono", monospace','8px','17px','wider-fallback']]){
     await page.evaluate(([family,margin,fontSize])=>{document.body.style.margin=margin;document.body.style.fontFamily=family;document.documentElement.style.fontSize=fontSize;},[family,margin,fontSize]);
     await assertCompact(label);
     if(label==='wide-fallback'||label==='wider-fallback'){
      const editor=main.locator('[data-ps-nav-branch=editor]'),disclosure=editor.locator('summary');
      const before=await ws();await disclosure.press('Enter');
      const items=await editor.getByRole('button').evaluateAll(buttons=>buttons.map(el=>{
       const b=el.getBoundingClientRect(),range=el.ownerDocument.createRange(),node=[...el.childNodes].find(n=>n.nodeType===3);
       const words=node&&[...node.data.matchAll(/\p{L}+/gu)].every(word=>{range.setStart(node,word.index);range.setEnd(node,word.index+word[0].length);return [...range.getClientRects()].filter(r=>r.width>0&&r.height>0).length===1;});
       return {name:el.textContent,valid:words&&b.height>=44&&b.left>=0&&b.right<=innerWidth};
      }));
      assert.deepEqual(items,[{name:'Geräte verwalten',valid:true},{name:'Labels verwalten',valid:true}]);await disclosure.press('Enter');
      await reveal.press('Enter');assert.equal(await choices.getByRole('button').count(),13);
      assert(await choices.getByRole('button').evaluateAll(rows=>rows.every(el=>{
       const b=el.getBoundingClientRect(),range=el.ownerDocument.createRange();range.selectNodeContents(el);
       return b.height>=44&&b.left>=0&&b.right<=innerWidth&&[...range.getClientRects()].filter(r=>r.width>0).every(r=>r.left>=b.left-.5&&r.right<=b.right+.5);
      })));await reveal.press('Enter');assert.deepEqual(await ws(),before,'expanding both existing menus never rereads the roster');
     }
    }
   }finally{await page.evaluate(old=>{for(const [el,value] of [[document.body,old.body],[document.documentElement,old.root]]){if(value===null)el.removeAttribute('style');else el.setAttribute('style',value);}},oldStyle);}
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
  for(const [caption,destination,mode] of [['Geräte verwalten','Geräte verwalten','editor'],['3D-Brain','3D-Brain','brain'],['Einstellungen','Einstellungen','settings']]){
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
   assert(await choices.getByRole('button').evaluateAll(nodes=>nodes.every(el=>['::before','::after'].every(pseudo=>['none','normal'].includes(getComputedStyle(el,pseudo).content)))),'no CSS-generated trailing dots');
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
  const automationNav=main.getByRole('button',{name:'Automationen',exact:true}),sceneNav=main.getByRole('button',{name:'Szenen',exact:true});
  await automationNav.click();await title('Automationen').waitFor();
  await host.getByRole('heading',{name:'Testautomation',exact:true}).waitFor();assert.equal(await host.getByRole('heading',{name:'Szenen',exact:true}).count(),0);
  await yaml.click();await field.fill('alias: Trennung\n');await sceneNav.click();
  await guard.getByRole('button',{name:'Im Editor bleiben'}).click();assert.equal(await field.inputValue(),'alias: Trennung\n');
  await sceneNav.click();await guard.getByRole('button',{name:'Entwürfe verwerfen und weiter'}).click();
  await title('Szenen').waitFor();await host.getByText('Keine bestätigte Szene für diese Zone.',{exact:true}).waitFor();
  assert.equal(await host.getByRole('heading',{name:'Testautomation',exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>history.state.psNativeHostZone.section),'scenes');
  await page.goBack();await title('Automationen').waitFor();await host.getByRole('heading',{name:'Testautomation',exact:true}).waitFor();
  await page.goForward();await title('Szenen').waitFor();await page.goBack();await title('Automationen').waitFor();
  // Ordinary Settings and Diagnose are also deliberate rule departures.
  // No new route or write; Stay preserves exact YAML and trigger focus.
  for(const [caption,destination,section] of [['Einstellungen','Einstellungen',null],['Diagnose','Diagnose','diagnostics']]){
   const target=main.getByRole('button',{name:caption,exact:true});
   if(!await field.isVisible())await yaml.press('Enter');
   await field.fill('alias: Entwurf '+caption+'\n');const originalDraft=await field.inputValue(),before=await page.evaluate(()=>trace.slice());
   await target.press('Enter');await guard.getByRole('button',{name:'Im Editor bleiben'}).waitFor();
   assert.equal(await field.inputValue(),originalDraft);assert.deepEqual(await page.evaluate(()=>trace.slice()),before);
   assert(await guard.getByRole('button',{name:'Im Editor bleiben'}).evaluate(el=>el.getRootNode().activeElement===el));
   await guard.getByRole('button',{name:'Im Editor bleiben'}).press('Enter');assert(await target.evaluate(el=>el.getRootNode().activeElement===el));
   assert.equal(await field.inputValue(),originalDraft);assert.deepEqual(await page.evaluate(()=>trace.slice()),before);
   await target.press('Enter');await guard.getByRole('button',{name:'Entwürfe verwerfen und weiter'}).press('Enter');
   await title(destination).waitFor();await host.locator('[data-ps-section="'+(section?'native-diagnostics':'settings-habitus-overview')+'"]').waitFor();
   assert.deepEqual(await page.evaluate(()=>history.state.psNativeHostZone),{view:'settings',anchor:null,room:null,...(section?{section}:{}),actor:'fixture-owner'});
   const delta=(await page.evaluate(()=>trace.slice())).slice(before.length);
   assert.deepEqual(delta,[['workspace',null,null,false],...(section?[['workspace_diagnostics',null,null,false]]:[])],caption+' existing intended reads only after deliberate discard');
   await page.goBack();await host.getByRole('heading',{name:'Testautomation',exact:true}).waitFor();
   if(!await field.isVisible())await yaml.press('Enter');assert.equal(await field.inputValue(),'alias: Testautomation\n');
  }
  // One direct native Habitus-Engine destination; same existing Settings
  // view, not an extra UI. Old generic Settings and Diagnose remain separate.
  const engine=main.getByRole('button',{name:'Habitus-Engine',exact:true});
  assert.equal(await engine.count(),1,'one direct Habitus-Engine native route');
  const settings=main.getByRole('button',{name:'Einstellungen',exact:true}),diagnose=main.getByRole('button',{name:'Diagnose',exact:true});
  const viewState=()=>page.evaluate(()=>history.state?.psNativeHostZone??null);
  const callsNow=()=>page.evaluate(()=>trace.slice());
  const activeSection=async(anchor)=>{const state=await viewState();assert.equal(state.view,'settings');assert.equal(state.section,'habitus');assert.equal(state.anchor,anchor);assert.equal(await engine.getAttribute('aria-pressed'),'true');assert.equal(await settings.getAttribute('aria-pressed'),'false');assert.equal(await diagnose.getAttribute('aria-pressed'),'false');};
  if(!await field.isVisible())await yaml.press('Enter');
  await field.fill('alias: Habitus Entwurf\n');const beforeDirty=await callsNow();
  await engine.press('Enter');await guard.getByRole('button',{name:'Im Editor bleiben'}).waitFor();
  assert.equal(await field.inputValue(),'alias: Habitus Entwurf\n');assert.deepEqual(await callsNow(),beforeDirty);
  await guard.getByRole('button',{name:'Im Editor bleiben'}).press('Enter');assert(await engine.evaluate(el=>el.getRootNode().activeElement===el));
  await engine.press('Enter');await guard.getByRole('button',{name:'Entwürfe verwerfen und weiter'}).press('Enter');
  const overview=host.locator('[data-ps-section="settings-habitus-overview"]'),observation=host.locator('[data-ps-section="settings-habitus-observation"]');
  await overview.waitFor();await activeSection(null);assert(await overview.getByRole('heading',{name:'Habitus-Engine',exact:true}).evaluate(el=>el.getRootNode().activeElement===el));
  assert.deepEqual((await callsNow()).slice(beforeDirty.length),[['workspace',null,null,false]],'one existing roster read after deliberate discard');
  const beforeZone=await callsNow();await host.locator('.ps-zone-list').getByRole('button',{name:/^Badbereich/}).click();
  await observation.waitFor();await activeSection('binary_sensor.bath');assert(await observation.getByRole('heading',{name:'Habitus-Engine',exact:true}).evaluate(el=>el.getRootNode().activeElement===el));
  assert.deepEqual((await callsNow()).slice(beforeZone.length),[['workspace','binary_sensor.bath',null,false]],'one exact selected-zone read, no Recorder');
  await page.goBack();await overview.waitFor();await activeSection(null);
  await page.goForward();await observation.waitFor();await activeSection('binary_sensor.bath');
  await host.getByRole('button',{name:'Andere Zone einstellen',exact:true}).click();await overview.waitFor();await activeSection(null);
  await settings.click();await title('Einstellungen').waitFor();await overview.waitFor();assert.equal(await settings.getAttribute('aria-pressed'),'true');assert.equal(await engine.getAttribute('aria-pressed'),'false');
  const earlierTimelineReads=beforeDirty.filter(([op])=>op==='zone_activity').length;
  const navigationDelta=(await callsNow()).slice(beforeDirty.length);
  console.log('Habitus dedicated navigation '+width+'px '+JSON.stringify({earlierOrdinaryTimelineReads:earlierTimelineReads,navigationDelta}));
  assert.deepEqual(navigationDelta,[['workspace',null,null,false],['workspace','binary_sensor.bath',null,false],
   ['workspace',null,null,false],['workspace','binary_sensor.bath',null,false],['workspace',null,null,false],['workspace',null,null,false]],
   'only exact roster/selected-zone reads on dedicated entry, Back, Forward, alternate zone and generic Settings; no Recorder');
  const engineBox=await engine.boundingBox();assert(engineBox.height>=44&&engineBox.x>=0&&engineBox.x+engineBox.width<=width);
  assert.equal(page.context().pages().length,1);assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
  await main.getByRole('button',{name:'Automationen',exact:true}).click();await title('Automationen').waitFor();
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
