'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const files=[['Native','../custom_components/pilotsuite_single_action/zone.js'],['App','../pilotsuite/pilotsuite/web/app-panel/zone-v27.js']];
const el=tag=>({tag,dataset:{},children:[],isConnected:true,classList:{add(){}},append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},setAttribute(){},getClientRects(){return [1]},remove(){this.removed=true;}});
const anchor='binary_sensor.anchor',row=id=>({entity:id,name:id}),ids=['light.one','media_player.one','climate.one','switch.one','scene.one','vacuum.one','cover.one','camera.one','fan.one','script.one','input_boolean.one','input_number.one','timer.one','automation.one','sensor.one','notify.one','button.one'];
for(const [surface,file] of files)test(surface+' selected owning groups direct first, service functions distinct, no duplicate entity or extra read',async()=>{
 let Panel;const doc={hidden:false,activeElement:null,createElement:el};vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,file),'utf8'),{HTMLElement:class{},customElements:{get(){},define(_,element){Panel=element;}},document:doc});assert(Panel);
 const calls=[],sections=[],cards=[],shortcuts=[],membership={truncated:false,items:[{entity:'automation.one',relation:'assignment',label_ids:['zone']}]};
 const data={zone:'Fixture',members:ids.filter(id=>!id.startsWith('cover.')).map(row),thermostats:[row('climate.one')],vacuums:[row('vacuum.one')],covers:[{...row('cover.one'),original:true}],scenes:[row('scene.one')],dry_scenes:[row('scene.one')],sensors:{items:[row('sensor.one')],truncated:false},label_membership:membership};
 const ha={connection:{connected:true},user:{id:'actor',is_admin:true},panelContract:{borrowedOriginalOnly:true},states:{},mountBorrowedStockControl(args){shortcuts.push(args.entity);return el('inline');},registerBorrowedBinarySnapshot(args){args.onReady(null);return true;}};
 const panel={ha,ownerDocument:doc,dataset:{pilotAppShell:'true'},anchor,room:null,isConnected:true,seq:0,shadowRoot:el('root'),setNativeWorkspaceView(){},draw(title,note){calls.push(['draw',title,note]);},call:async(type,params)=>{calls.push(['read',type,JSON.parse(JSON.stringify(params))]);return data;},workspaceZoneMenuName:v=>v,mountWorkspaceLocationNav(){},workspaceSection(caption,kind){const body=el('body'),section=el('section');section.append(body);sections.push({caption,kind,body,section});return {body,section};},createWorkspaceDeviceControl(a,r,current,options){assert.equal(a,anchor);assert(current());assert.equal(options.openDetails,true);cards.push(r.entity);const c=el('control');c.id=r.entity;return c;},mountWorkspaceSensors(rows){sections.push({caption:'Sensors',kind:'sensors'});assert.equal(rows.length,1);}};
 await Panel.prototype.showBorrowedWorkspace.call(panel);
 assert.deepEqual(calls.filter(x=>x[0]==='read'),[['read','workspace',{anchor}]]);
 assert.deepEqual(sections.map(x=>x.kind),['light','media','climate','switch','fan','scene','vacuum','cover','camera','services','sensors','rules','helpers','other']);
 assert.deepEqual(sections.slice(0,4).map(x=>x.caption),['Licht','Medien','Klima','Schalter und Steckdosen']);assert(sections.filter(row=>row.section&&row.kind!=='rules').every(row=>row.section.dataset.psBorrowedDomainCluster===row.kind));assert.deepEqual(shortcuts,[...ids.slice(0,4),'fan.one','scene.one','vacuum.one']);
 assert.deepEqual(cards.slice().sort(),ids.filter(id=>!id.startsWith('sensor.')).sort());assert.equal(new Set(cards).size,cards.length);
 assert(!calls.at(-1)?.[2]?.includes('Bedienelemente nur soweit aktuell bestätigt'));
});

for(const [surface,file] of files)test(surface+' owning sidebar selects exact existing scene/rule groups and withdraws every specialized section',async()=>{
 let Panel;class CE{constructor(type,options){this.type=type;this.detail=options.detail;}}const doc={hidden:false,activeElement:null,createElement:el};vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,file),'utf8'),{HTMLElement:class{},customElements:{get(){},define(_,element){Panel=element;}},document:doc,CustomEvent:CE});
 for(const section of ['scenes','rules']){
  const calls=[],sections=[],cards=[],shortcuts=[],events=[],scopes=[];let sceneDisposed=0,sceneMounted=0;
  const data={zone:'Fixture',members:ids.map(row),scenes:[row('scene.one')],label_membership:{truncated:false,items:[{entity:'automation.one',relation:'assignment',label_ids:['zone']}]},sensors:{items:[row('sensor.one')]}};
  const ha={connection:{connected:true},user:{id:'actor',is_admin:true},panelContract:{borrowedOriginalOnly:true},states:{},readBorrowedScene(){throw Error('passive render must not read scenes');},mountBorrowedStockControl(args){shortcuts.push(args.entity);return el('inline');},registerBorrowedBinarySnapshot(args){assert(!Object.hasOwn(args,'data'));scopes.push(args);args.onReady(null);return true;}};
  const panel={ha,ownerDocument:doc,dataset:{pilotAppShell:'true'},anchor:null,room:null,isConnected:true,seq:0,shadowRoot:el('root'),nativeHistorySection:(_,s)=>s,setNativeWorkspaceView(v,a,d){this.nativeView=v;this.nativeSection=d.section;},draw(title,note){this.disposeBorrowedReadMount?.();calls.push(['draw',title,note]);this.shadowRoot.replaceChildren();return()=>{};},call:async(type,params)=>{calls.push(['read',type,JSON.parse(JSON.stringify(params))]);return params.anchor?data:{zones:[{anchor,name:'Fixture'}]};},workspaceZoneMenuName:v=>v,dispatchEvent:event=>events.push(event),setNativeZoneMenuRows(){},nativeZoneJumpBasis(){},workspaceZoneCards(rows,opts){assert.equal(rows.length,1);this.select=opts.onSelect;},workspaceSection(caption,kind){const body=el('body'),section=el('section');section.append(body);this.shadowRoot.append(section);sections.push({caption,kind,body,section});return {body,section};},createWorkspaceDeviceControl(a,r,current){assert.equal(a,anchor);assert(current());cards.push({entity:r.entity,current});const c=el('control');c.id=r.entity;return c;},mountBorrowedSceneReadTools(a,seq,d,body,current){assert.equal(a,anchor);assert(current());sceneMounted++;return()=>sceneDisposed++;}};
  panel.showNativeRules=Panel.prototype.showNativeRules;panel.showBorrowedWorkspace=Panel.prototype.showBorrowedWorkspace;const routes=[];panel.openView=(view,pick)=>routes.push([view,JSON.parse(JSON.stringify(pick))]);
  await panel.showNativeRules(null,null,null,{section});
  assert.equal(panel.nativeView,'rules');assert.equal(panel.nativeSection,section);
  await panel.select(anchor);await new Promise(ok=>setImmediate(ok));
  assert.deepEqual(calls.filter(x=>x[0]==='read'),[['read','workspace',{}],['read','workspace',{anchor}]]);
  assert.deepEqual(JSON.parse(JSON.stringify(events.find(x=>x.type==='ps-native-borrowed-rules-location').detail)),{before:{anchor:null,section},after:{anchor,section}});
  assert.deepEqual(sections.map(x=>x.kind),section==='scenes'?['scene']:['rules','helpers']);
  assert.deepEqual(cards.map(x=>x.entity),section==='scenes'?['scene.one']:['automation.one','input_boolean.one','input_number.one','timer.one']);
  assert.deepEqual(shortcuts,section==='scenes'?['scene.one']:[]);assert.equal(sceneMounted,section==='scenes'?1:0);
  const back=panel.shadowRoot.children.find(row=>row.tag==='button'&&row.textContent==='Zur Zone');assert(back);back.onclick();back.onclick();assert.deepEqual(routes,[['zones',{anchor,room:null}]]);
  scopes[0].onRetire();back.onclick();assert.equal(routes.length,1);assert(sections.every(x=>x.section.removed));assert(cards.every(x=>!x.current()));assert.equal(sceneDisposed,sceneMounted);
  assert(panel.shadowRoot.children.some(x=>x.textContent==='Zuordnung nicht mehr bestätigt.'));
 }
});

for(const [surface,file] of files)test(surface+' passive-only and capture-only groups occupy their established primary order without moving mounted cards or adding reads',async()=>{
 let Panel;const doc={hidden:false,activeElement:null,createElement:el};vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,file),'utf8'),{HTMLElement:class{},customElements:{get(){},define(_,element){Panel=element;}},document:doc});
 const calls=[],sections=[],cards=[],shortcuts=[],opened=[],scopes=[];
 const data={zone:'Fixture',members:['media_player.direct','climate.direct','fan.direct','vacuum.direct','notify.direct'].map(row),thermostats:[row('climate.direct')],vacuums:[row('vacuum.direct')],managed_scene_catalog:true,label_membership:{truncated:false,items:[{entity:'camera.label_only',relation:'assignment',label_ids:['zone']}]},sensors:{items:[],truncated:false}};
 const passive=[row('light.shared'),row('media_player.shared'),row('switch.shared'),row('media_player.direct')];
 let captureCount=0,passiveReads=0;const root=el('root');
 const ha={connection:{connected:true},user:{id:'actor',is_admin:true},panelContract:{borrowedOriginalOnly:true},states:{},
  borrowedPassiveOriginals(args){assert.equal(args.anchor,anchor);assert.equal(args.data,data);passiveReads++;return passive;},verifyBorrowedPassiveOriginal(){throw Error('opening route only');},readBorrowedScene(){throw Error('no automatic scene read');},
  mountBorrowedStockControl(args){shortcuts.push(args.entity);return el('inline');},registerBorrowedBinarySnapshot(args){scopes.push(args);args.onReady(null);return true;}};
 const panel={ha,ownerDocument:doc,dataset:{pilotAppShell:'true'},anchor,room:null,isConnected:true,seq:0,shadowRoot:root,setNativeWorkspaceView(){},draw(){return()=>{};},call:async(type,params)=>{calls.push([type,JSON.parse(JSON.stringify(params))]);return data;},workspaceZoneMenuName:v=>v,mountWorkspaceLocationNav(){},
  workspaceSection(caption,kind,{before=null}={}){const body=el('body'),section=el('section');section.append(body);section.kind=kind;section.parentNode=root;if(before){const idx=sections.findIndex(r=>r.section===before);assert(idx>=0);sections.splice(idx,0,{caption,kind,body,section});root.children.splice(idx,0,section);}else{sections.push({caption,kind,body,section});root.append(section);}return{body,section};},
  createWorkspaceDeviceControl(a,r,current){assert.equal(a,anchor);assert(current());const c=el('control');c.id=r.entity;cards.push(c);return c;},
  mountBorrowedSceneReadTools(a,seq,d,body,current){assert.equal(a,anchor);assert.equal(d,data);assert(current());captureCount++;return()=>{};},
  openAppEntityDetails(args){opened.push(args);},mountBorrowedMini(){return null;}};
 await Panel.prototype.showBorrowedWorkspace.call(panel);
 assert.deepEqual(calls,[['workspace',{anchor}]]);assert.equal(passiveReads,1);assert.equal(captureCount,1);
 assert.deepEqual(sections.map(x=>x.kind),['light','media','climate','switch','fan','scene','vacuum','camera','services']);
 assert.deepEqual(root.children.map(x=>x.kind),sections.map(x=>x.kind));
 assert.deepEqual(cards.map(x=>x.id),['media_player.direct','climate.direct','fan.direct','vacuum.direct','notify.direct']);
 assert.deepEqual(shortcuts,['media_player.direct','climate.direct','fan.direct','vacuum.direct']);
 const group=kind=>sections.find(s=>s.kind===kind).body,buttons=kind=>group(kind).children.filter(x=>x.className==='ps-borrowed-passive-originals').flatMap(x=>x.children);
 assert.equal(buttons('light').length,1);assert.equal(buttons('media').length,1);assert.equal(buttons('switch').length,1);
 assert.equal(buttons('media')[0].textContent,'media_player.shared · Original öffnen');
 const retained=buttons('switch')[0];retained.onclick();assert.equal(opened.length,1);assert.equal(opened[0].entity,'switch.shared');assert(opened[0].originalOnly&&opened[0].passiveOriginal&&opened[0].current());
 scopes[0].onRetire();assert(!opened[0].current());retained.onclick();assert.equal(opened.length,1);
 assert.deepEqual(calls,[['workspace',{anchor}]]);
});

for(const [surface,file] of files)test(surface+' selected scoped return is exact, denied before stale click and cannot revive',()=>{
 const raw=fs.readFileSync(path.resolve(__dirname,file),'utf8'),start=raw.indexOf('      if(scopedSection&&mount.current()&&ha.user?.is_admin===true){'),end=raw.indexOf('      if(!scopedSection&&mount.current()',start);assert(start>=0&&end>start);
 for(const mode of ['live','scope','role','detached']){
  let valid=true;const back={isConnected:true},ha={user:{is_admin:true}},calls=[],mount={current:()=>valid},root={append(row){assert.equal(row,back);}},passive=new Set(),doc={createElement(tag){assert.equal(tag,'button');return back;}},panel={shadowRoot:root,openView:(view,location)=>calls.push([view,JSON.parse(JSON.stringify(location))])};
  new Function('scopedSection','mount','ha','doc','anchor','borrowedPassiveNodes',raw.slice(start,end)).call(panel,true,mount,ha,doc,anchor,passive);
  assert(passive.has(back));assert.equal(back.textContent,'Zur Zone');
  if(mode==='scope')valid=false;if(mode==='role')ha.user.is_admin=false;if(mode==='detached')back.isConnected=false;
  back.onclick();valid=true;ha.user.is_admin=true;back.isConnected=true;back.onclick();
  assert.deepEqual(calls,mode==='live'?[['zones',{anchor,room:null}]]:[]);
 }
});
