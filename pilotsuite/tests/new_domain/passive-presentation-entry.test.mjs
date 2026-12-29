/* One ordinary presentation root using the actual V14 caller fixture and
 * actual existing passive render/selection modules. Synthetic data only. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {makeStockPresentationFixture,makeStockPresentationDocument} from './independent-selected-stock-apprequests.test.mjs';
import {BRAIN_DESIGN_MESH} from '../../pilotsuite/web/brain-semantic-mesh.mjs';
import {makeBrainGLProtocolFixture} from './brain-scene-renderer.test.mjs';

const walk=e=>[e,...e.children.flatMap(walk)];
const cls=(e,name)=>walk(e).filter(x=>x.className.split(' ').includes(name));
const attr=(e,key,value)=>walk(e).filter(x=>x.getAttribute(key)===value);
const one=rows=>{assert.equal(rows.length,1);return rows[0];};
const tree=e=>[e.tagName,e.className,[...e.attrs],e.ownText,e.children.map(tree)];
const ftext=m=>'Vorhandene Meldung '+m.id+' '+String(m.state);
function rootFixture(){
 const document=makeStockPresentationDocument(),root=document.createElement('main');
 document.body.append(root);document.activeElement=document.body;return {document,root};
}
export function registerPassivePresentationEntryTests({mount,vertical,prepareAliases,plan,w04}){
 const mk=(variant,revision,more={})=>makeStockPresentationFixture(w04,prepareAliases,{
   variant,revision,snapshot:'fict-root-shared-snapshot',view:'selected-stock-zone-pane',...more});
 const localInput=(c,retained=[])=>{
   const media={snapshot_id:c.s.snapshot_id,member_id:c.mediaMember.member_id,entity_id:c.mediaMember.entity_id,
     device_id:null,device_label:null,domain:'media_player',device_class:null,label:'Fiktiver gemeinsamer Player '+c.s.zone_id,aliases:[],original_target:null};
   return {...c.input,deviceContent:{...c.input.deviceContent,entity_metadata:[...c.input.deviceContent.entity_metadata,media]},
     ...(retained.length?{otherZoneViews:retained}:{})};
 };
 const lookup=(root)=>({shell:one(cls(root,'ps-presentation-root')),notice:one(cls(root,'ps-presentation-root__status')),
   house:one(cls(root,'ps-presentation-root__house')),selected:one(cls(root,'ps-presentation-root__selected')),
   brain:one(cls(root,'ps-presentation-root__brain'))});
 function detached(c,other=[]){
   const out=vertical(makeStockPresentationDocument(),localInput(c,other),{plan,stockSnapshotText:ftext});
   assert.equal(out.status,'assembled');assert.equal(out.assembly.element.parentNode,null);
   return out;
 }
 function start(){
   const f=rootFixture(),handle=mount(f.root),v=lookup(f.root),calls=[];
   assert.equal(handle.bindPresentationInputs({view_id:'selected-stock-zone-pane',plan,stockSnapshotText(member){
     calls.push(member);return ftext(member);}}).status,'bound');
   return {...f,...v,handle,calls};
 }
 function counts(f){return [f.document.created.length,f.document.appendCalls.length,f.document.focusCalls.length,
   f.house.replacements.length,f.selected.replacements.length,f.brain.replacements.length,f.calls.length];}
 function deliver(f,g,c,input,brainLayout){
   return f.handle.deliver({delivery:{generation:g,context:c.context,input},...(brainLayout===undefined?{}:{brainLayout})});
 }
 function verifyOverview(f,presentation,app){
   assert.strictEqual(presentation.appView,app);assert.equal(presentation.status,'presented');
   assert.equal(presentation.house_status,'presented');assert.equal(presentation.brain_status,'projected');
   assert.equal(f.house.children.length,1);
   const house=one(cls(f.house,'ps-house-overview'));assert.equal(house.getAttribute('data-snapshot-id'),app.snapshot_id);
   assert.deepEqual(cls(house,'ps-house-overview__zone').map(row=>row.getAttribute('data-zone-id')).sort(),
     app.houseState.zones.map(z=>z.zone_id).sort());
   const scene=presentation.brainScene;assert.equal(scene.schema,'pilotsuite.passive-brain-scene/1');
   assert.strictEqual(scene.members,app.houseState.members);assert.equal(scene.snapshot_id,app.snapshot_id);
   assert.equal(scene.zones.length,app.houseState.zones.length);
   for(const z of scene.zones){
     assert.strictEqual(z.zone,one(app.houseState.zones.filter(row=>row.zone_id===z.scope.zone_id)));
     assert.equal(z.geometry_status,'not_supplied');assert.equal(z.geometry,null);
     assert.ok(z.placements.every(p=>p.position===null&&p.originalRoute===null));
   }
   assert.ok(f.brain.textContent.includes('Keine 3D-Darstellung angeschlossen.'));
   assert.ok(f.brain.textContent.includes(scene.zones.length+' bereitgestellte Zonen'));
 }
 function verifySelected(f,out,c,hasReport,retained){
   assert.equal(out.status,'mounted');const actual=out.result,view=actual.appView.zoneViews[0];
   assert.equal(view.projection.zone_id,c.s.zone_id);assert.strictEqual(view.projection.revision,c.s.revision);
   assert.strictEqual(actual.assembly.preview.view,view);
   assert.deepEqual(f.selected.children,[actual.assembly.element]);assert.strictEqual(actual.assembly.element.parentNode,f.selected);
   assert.strictEqual(actual.appView.zoneViews[1],retained);
   const content=one(actual.assembly.preview.placements.filter(slot=>slot.id==='devices')).content;
   const row=one(attr(content,'data-member-id',c.mediaMember.member_id));
   assert.equal(one(cls(row,'ps-device-inventory__member-title')).textContent,'Fiktiver gemeinsamer Player '+c.s.zone_id);
   assert.equal(row.getAttribute('data-report-status'),hasReport?'supplied':'not_supplied');
   const values=cls(row,'ps-device-inventory__report-value');
   if(hasReport)assert.equal(one(values).textContent,'Vorhandene Meldung '+c.mediaMember.entity_id+' playing');
   else assert.equal(values.length,0);
   const badge=one(cls(row,'ps-device-inventory__shared-zones'));assert.equal(badge.getAttribute('data-zone-membership-count'),'2');
   const member=one(actual.appView.houseState.members.filter(m=>m.id===c.mediaMember.member_id));
   assert.equal(member.memberships.length,2);assert.equal(member.report.status,'consistent_supplied');
   assert.equal(member.report.value.state,'playing');assert.equal(member.report.supplied_in_zone_ids.length,1);
   const current=one(member.memberships.filter(m=>m.zone_id===c.s.zone_id));assert.equal(current.report_supplied,hasReport);
   assert.equal(new Set(cls(content,'ps-device-inventory__member-row').map(r=>r.getAttribute('data-member-id'))).size,
     view.projection.memberships.length);
   return view;
 }
 test('passive root starts without data; one mounted shell only, no unprovided caller or fake Brain',()=>{
   const f=rootFixture(),handle=mount(f.root),v=lookup(f.root);
   assert.deepEqual(f.root.children,[handle.element]);assert.strictEqual(v.shell,handle.element);
   assert.equal(handle.element.tagName,'div');assert.equal(f.root.tagName,'main');
   assert.equal(v.notice.textContent,'Keine aktuellen Daten bereitgestellt.');
   assert.ok(v.house.textContent.includes('Daten nicht bereitgestellt'));
   assert.ok(v.selected.textContent.includes('Keine Zone ausgewählt'));
   assert.ok(v.brain.textContent.includes('keine 3D-Darstellung angeschlossen'));
   const before=tree(f.root),stats=[f.document.created.length,f.document.appendCalls.length,f.document.focusCalls.length];
   assert.deepEqual(handle.presentOverview({appView:null}),{status:'held',reason:'PRESENTATION_INPUT_NOT_BOUND'});
   assert.deepEqual(handle.select({generation:1,context:null}),{status:'held',reason:'PRESENTATION_INPUT_NOT_BOUND'});
   assert.throws(()=>mount(f.root),TypeError);assert.deepEqual(tree(f.root),before);assert.deepEqual([f.document.created.length,f.document.appendCalls.length,f.document.focusCalls.length],stats);
   assert.throws(()=>handle.bindPresentationInputs({view_id:'selected-stock-zone-pane'}),TypeError);
   const wrong=f.document.createElement('div');assert.throws(()=>mount(wrong),TypeError);
 });
 test('actual mounted Haus→A→B→A reuses same App/House/selected/Brain projection and explicit local reports',()=>{
   const f=start(),a=mk('A',7),b=mk('B','7',{mediaMissing:true,timeoutUnknown:true});
   const seededB=detached(b).appView.zoneViews[0],initial=detached(a,[seededB]).appView;
   const overview=f.handle.presentOverview({appView:initial});verifyOverview(f,overview,initial);
   const sameRoot=f.shell,focus=f.document.activeElement;
   assert.equal(f.handle.select({generation:20,context:a.context}).status,'selected');
   const first=deliver(f,20,a,localInput(a,[seededB])),firstView=verifySelected(f,first,a,true,seededB);
   verifyOverview(f,first.presentation,first.result.appView);
   const firstTree=tree(firstView.element),priorA=first.result.assembly.element;
   assert.equal(f.handle.select({generation:21,context:b.context}).status,'selected');
   const stats=counts(f),before=tree(f.root);
   assert.equal(deliver(f,20,a,localInput(a,[seededB])).status,'ignored-stale');
   assert.equal(deliver(f,21,a,localInput(a,[seededB])).status,'ignored-context');
   assert.deepEqual(counts(f),stats);assert.deepEqual(tree(f.root),before);
   const second=deliver(f,21,b,localInput(b,[firstView])),secondView=verifySelected(f,second,b,false,firstView);
   verifyOverview(f,second.presentation,second.result.appView);
   assert.deepEqual(tree(firstView.element),firstTree);assert.equal(priorA.parentNode,null);
   assert.ok(!f.calls.includes(b.members.find(m=>m.id===b.mediaMember.entity_id)));
   const secondTree=tree(secondView.element),priorB=second.result.assembly.element;
   // Same actual House/Brain context cannot be overwritten by a separate
   // caller-owned App view while an actual selected view is current.
   const beforeForeign=counts(f);
   assert.equal(f.handle.presentOverview({appView:initial}).reason,'SELECTED_VIEW_OWNS_APP_CONTEXT');
   assert.deepEqual(counts(f),beforeForeign);
   assert.equal(f.handle.select({generation:22,context:a.context}).status,'selected');
   const next=counts(f);assert.equal(deliver(f,21,b,localInput(b,[firstView])).status,'ignored-stale');
   assert.deepEqual(counts(f),next);
   const third=deliver(f,22,a,localInput(a,[secondView]));
   verifySelected(f,third,a,true,secondView);verifyOverview(f,third.presentation,third.result.appView);
   assert.deepEqual(tree(secondView.element),secondTree);assert.equal(priorB.parentNode,null);
   assert.strictEqual(f.root.children[0],sameRoot);assert.equal(f.selected.replacements.length,3);
   assert.equal(f.house.replacements.length,4);assert.equal(f.brain.replacements.length,4);
   assert.strictEqual(f.document.activeElement,focus);assert.deepEqual(f.document.focusCalls,[]);
   const committed=counts(f),final=tree(f.root);
   assert.equal(deliver(f,22,a,localInput(a,[secondView])).status,'ignored-duplicate');
   assert.deepEqual(counts(f),committed);assert.deepEqual(tree(f.root),final);
 });
 test('focused actual overview holds previous surface honestly; exact current App can be presented after focus leaves',()=>{
   const f=start(),a=mk('A',7),b=mk('B','7',{mediaMissing:true});
   const seed=detached(b).appView.zoneViews[0],firstApp=detached(a,[seed]).appView;
   verifyOverview(f,f.handle.presentOverview({appView:firstApp}),firstApp);
   const oldHouse=f.house.children[0],oldBrain=f.brain.children[0];
   const focus=walk(oldHouse).find(x=>x.tagName==='summary');assert.ok(focus);
   f.document.activeElement=focus;
   f.handle.select({generation:30,context:a.context});
   const mounted=deliver(f,30,a,localInput(a,[seed]));
   verifySelected(f,mounted,a,true,seed);
   assert.equal(mounted.presentation.status,'held');assert.equal(mounted.presentation.reason,'OVERVIEW_FOCUS_HELD');
   assert.equal(mounted.presentation.house_status,'previous_focus_held');assert.equal(mounted.presentation.brainScene,null);
   assert.strictEqual(f.house.children[0],oldHouse);assert.strictEqual(f.brain.children[0],oldBrain);
   assert.strictEqual(f.document.activeElement,focus);assert.equal(f.document.focusCalls.length,0);
   assert.ok(f.notice.textContent.includes('bisheriger Stand'));
   // The existing caller deliberately moved focus; no implicit focus action
   // or retry of selected composition. Re-present the exact current App.
   f.document.activeElement=f.document.body;const mountedPane=f.selected.children[0],mounts=f.selected.replacements.length;
   verifyOverview(f,f.handle.presentOverview({appView:mounted.result.appView}),mounted.result.appView);
   assert.strictEqual(f.selected.children[0],mountedPane);assert.equal(f.selected.replacements.length,mounts);
   assert.notStrictEqual(f.house.children[0],oldHouse);assert.notStrictEqual(f.brain.children[0],oldBrain);
   const malformed=f.handle.presentOverview({appView:mounted.result.appView,brainLayout:{snapshot_id:'fictive-foreign-layout',zones:[]}});
   assert.equal(malformed.status,'partial');assert.equal(malformed.house_status,'presented');
   assert.equal(malformed.brain_status,'held');assert.equal(malformed.brainScene,null);
   assert.ok(f.brain.textContent.includes('konnten nicht zugeordnet werden'));
   assert.strictEqual(f.selected.children[0],mountedPane);assert.equal(f.selected.replacements.length,mounts);
   assert.equal(f.handle.release().status,'released');
   assert.strictEqual(f.selected.children[0],mountedPane);assert.throws(()=>f.handle.select({generation:31,context:null}),TypeError);
 });
 test('inactive selection keeps old detail explicitly previous through a supplied overview; legitimate next selection clears it',()=>{
   const f=start(),a=mk('A',7),b=mk('B','7',{mediaMissing:true,timeoutUnknown:true});
   const seededB=detached(b).appView.zoneViews[0];
   f.handle.select({generation:40,context:a.context});
   const first=deliver(f,40,a,localInput(a,[seededB])),firstView=verifySelected(f,first,a,true,seededB);
   verifyOverview(f,first.presentation,first.result.appView);
   const detail=f.selected.children[0],focus=walk(detail).find(x=>x.tagName==='summary');assert.ok(focus);
   f.document.activeElement=focus;
   assert.equal(f.handle.select({generation:41,context:null}).status,'inactive');
   assert.strictEqual(f.selected.children[0],detail);assert.strictEqual(f.document.activeElement,focus);
   const newOverview=detached(b,[firstView]).appView,oldHouse=f.house.children[0],oldBrain=f.brain.children[0],mounts=f.selected.replacements.length;
   const supplied=f.handle.presentOverview({appView:newOverview});
   verifyOverview(f,supplied,newOverview);
   assert.notStrictEqual(f.house.children[0],oldHouse);assert.notStrictEqual(f.brain.children[0],oldBrain);
   assert.strictEqual(f.selected.children[0],detail);assert.equal(f.selected.replacements.length,mounts);
   assert.strictEqual(f.document.activeElement,focus);assert.deepEqual(f.document.focusCalls,[]);
   assert.ok(f.notice.textContent.includes('Detailansicht: bisheriger Stand, keine aktuelle Zonenauswahl.'));
   const prior=f.selected.children[0];assert.equal(f.handle.select({generation:42,context:b.context}).status,'selected');
   const next=f.handle.deliver({delivery:{generation:42,context:b.context,input:localInput(b,[firstView]),focusReturnTarget:f.root}});
   verifySelected(f,next,b,false,firstView);verifyOverview(f,next.presentation,next.result.appView);
   assert.equal(prior.parentNode,null);assert.equal(f.selected.replacements.length,mounts+1);
   assert.strictEqual(f.document.activeElement,f.root);assert.deepEqual(f.document.focusCalls,[{target:f.root,options:{preventScroll:true}}]);
   assert.ok(!f.notice.textContent.includes('Detailansicht: bisheriger Stand'));
 });
 test('both actual overview consumers held do not replace either previous surface or claim a partial new display',()=>{
   const f=start(),a=mk('A',7),valid=detached(a).appView;
   verifyOverview(f,f.handle.presentOverview({appView:valid}),valid);
   const oldHouse=f.house.children[0],oldBrain=f.brain.children[0],prior=f.selected.children[0],focus=f.document.activeElement;
   const countsBefore=[f.house.replacements.length,f.brain.replacements.length,f.selected.replacements.length,f.document.focusCalls.length];
   const malformed={...valid,houseState:null};
   const outcome=f.handle.presentOverview({appView:malformed});
   assert.equal(outcome.status,'held');assert.equal(outcome.reason,'OVERVIEW_NOT_PRESENTABLE');
   assert.equal(outcome.house_status,'held');assert.equal(outcome.brain_status,'held');assert.equal(outcome.brainScene,null);
   assert.strictEqual(f.house.children[0],oldHouse);assert.strictEqual(f.brain.children[0],oldBrain);
   assert.strictEqual(f.selected.children[0],prior);assert.strictEqual(f.document.activeElement,focus);
   assert.deepEqual([f.house.replacements.length,f.brain.replacements.length,f.selected.replacements.length,f.document.focusCalls.length],countsBefore);
   assert.ok(f.notice.textContent.includes('Keine neue Haus-/Brain-Ansicht darstellbar. Bisherige Anzeige bleibt erhalten.'));
   assert.ok(!f.notice.textContent.includes('teilweise darstellbar'));
 });

 test('actual semantic Brain slot routes only current explicit intents; shared selected lifecycle A/B/A and focus holds retain their meaning',()=>{
   // Test-only DOM adapter for the existing author-owned inert WebGL protocol.
   // The actual renderer, mesh, bridge, Entry, House and Stock lifecycle all run.
   const f=rootFixture(),protocols=[],listeners=new WeakMap(),el0=f.document.createElement.bind(f.document);
   let lateFocus=null;
   f.document.createElement=tag=>{
     const el=el0(tag),events=new Map();listeners.set(el,events);
     el.addEventListener=(name,fn)=>{if(!events.has(name))events.set(name,new Set());events.get(name).add(fn);};
     el.removeEventListener=(name,fn)=>events.get(name)?.delete(fn);
     if(tag==='canvas'){
       const fixture=makeBrainGLProtocolFixture(assert);protocols.push(fixture);
       el.getContext=(kind,options)=>{assert.equal(kind,'webgl');assert.equal(options.depth,true);
         if(lateFocus!==null){f.document.activeElement=lateFocus;lateFocus=null;}return fixture;};
       el.getBoundingClientRect=()=>({left:0,top:0,width:640,height:420});
     }
     return el;
   };
   const fire=(el,name='click',event={})=>{
     if(name==='click'&&el.disabled)return;
     for(const fn of [...(listeners.get(el)?.get(name)??[])])fn(event);
   };
   const handle=mount(f.root),v=lookup(f.root),calls=[],intents=[];
   const actual={...f,...v,handle,calls};
   assert.equal(handle.bindPresentationInputs({view_id:'selected-stock-zone-pane',plan,
     stockSnapshotText(member){calls.push(member);return ftext(member);},
     requestBrainSelection(intent){intents.push(intent);},reducedMotion:true}).status,'bound');
   const a=mk('A',7),b=mk('B','7',{mediaMissing:true,timeoutUnknown:true});
   const slots=BRAIN_DESIGN_MESH.slots;
   const ga=slots[0].geometry,gb=slots[1].geometry;
   assert.notEqual(ga.shape_id,gb.shape_id);
   const scoped=(c,geometry)=>({scope:{zone_id:c.s.zone_id,revision:c.s.revision,snapshot_id:c.s.snapshot_id},
     geometry,placements:[{member_id:c.mediaMember.member_id,position:geometry.center}]});
   const layout=(duplicate=false)=>({snapshot_id:a.s.snapshot_id,zones:[scoped(a,ga),scoped(b,duplicate?ga:gb)]});
   const seededB=detached(b).appView.zoneViews[0],initial=detached(a,[seededB]).appView;
   const zoneButton=(surface,geometry)=>one(attr(surface,'data-shape-id',geometry.shape_id));
   const render=(presentation,app,selected=null)=>{
     assert.equal(presentation.status,'presented');assert.equal(presentation.brain_status,'projected');
     assert.equal(presentation.brain_render_status,'rendered');assert.strictEqual(presentation.appView,app);
     assert.strictEqual(presentation.brainScene.members,app.houseState.members);
     const surface=one(cls(v.brain,'ps-brain-3d'));assert.deepEqual(v.brain.children,[surface]);
     assert.equal(one(cls(surface,'ps-brain-3d__canvas')).tagName,'canvas');
     assert.equal(cls(surface,'ps-brain-3d__zones')[0].children.length,2);
     assert.ok(surface.textContent.includes('2 von 13 Designvolumen zugeordnet.'));
     assert.ok(surface.textContent.includes('keine physische Lage'));
     if(selected===null)assert.ok(surface.textContent.includes('Keine aktuelle Zonenauswahl bereitgestellt.'));
     else assert.ok(surface.textContent.includes('Aktuelle Auswahl: '+selected.s.zone_id+'.'));
     const scene=presentation.brainScene;
     for(const [c,geometry] of [[a,ga],[b,gb]]){
       const z=one(scene.zones.filter(z=>z.scope.zone_id===c.s.zone_id));
       assert.strictEqual(z.geometry,geometry);assert.strictEqual(z.scope.revision,c.s.revision);
       assert.strictEqual(z.zone,one(app.houseState.zones.filter(h=>h.zone_id===c.s.zone_id)));
       const p=one(z.placements.filter(p=>p.member_id===c.mediaMember.member_id));
       assert.strictEqual(p.position,geometry.center);assert.strictEqual(p.originalRoute,null);
     }
     return surface;
   };
   const expectIntent=(presentation,c,geometry,kind='zone')=>{
     const z=one(presentation.brainScene.zones.filter(z=>z.scope.zone_id===c.s.zone_id));
     const expected={kind,scope:z.scope,shape_id:geometry.shape_id,
       ...(kind==='member'?{member_id:c.mediaMember.member_id}:{})};
     assert.deepEqual(intents.at(-1),expected);assert.strictEqual(intents.at(-1).scope,z.scope);
   };
   // Omitted mapping still presents the exact prior ordinary no-3D scene.
   verifyOverview(actual,handle.presentOverview({appView:initial}),initial);
   assert.equal(protocols.length,0);assert.equal(intents.length,0);
   const initialPresentation=handle.presentOverview({appView:initial,brainLayout:layout()});
   const initialSurface=render(initialPresentation,initial);
   const initialA=zoneButton(initialSurface,ga),initialB=zoneButton(initialSurface,gb);
   assert.equal(intents.length,0);fire(initialA);assert.equal(intents.length,1);
   expectIntent(initialPresentation,a,ga);assert.equal(v.selected.replacements.length,0);
   const media=one(cls(initialSurface,'ps-brain-3d__members')[0].children.filter(x=>x.tagName==='button'&&
     x.textContent===a.mediaMember.member_id));
   const canvas=one(cls(initialSurface,'ps-brain-3d__canvas'));
   // The supplied point is precisely the cell's camera target after A click.
   fire(canvas,'click',{clientX:320,clientY:420/2});assert.equal(intents.length,2);
   expectIntent(initialPresentation,a,ga,'member');
   const back=one(cls(initialSurface,'ps-brain-3d__controls')[0].children.filter(x=>x.tagName==='button'));
   fire(back);assert.equal(intents.length,2);assert.strictEqual(f.document.activeElement,media);
   fire(back);assert.equal(intents.length,2);assert.strictEqual(f.document.activeElement,initialA);
   // Existing owner decides selection; do not infer it from local camera.
   f.document.activeElement=f.document.body;
   assert.equal(handle.select({generation:80,context:a.context}).status,'selected');
   fire(initialB);assert.equal(intents.length,2); // pending: old visible, now inert as owner-intent
   const first=deliver(actual,80,a,localInput(a,[seededB]),layout()),firstView=verifySelected(actual,first,a,true,seededB);
   const firstSurface=render(first.presentation,first.result.appView,a);
   assert.equal(initialSurface.parentNode,null);assert.equal(listeners.get(initialA).get('click').size,0);
   assert.equal(protocols[0].deleted.length,protocols[0].buffers.size+3);
   fire(initialA);assert.equal(intents.length,2);
   const firstB=zoneButton(firstSurface,gb);fire(firstB);assert.equal(intents.length,3);expectIntent(first.presentation,b,gb);
   assert.equal(v.selected.replacements.length,1); // notification did not mount B
   handle.select({generation:81,context:b.context});
   f.document.activeElement=firstB;
   const second=deliver(actual,81,b,localInput(b,[firstView]),layout()),secondView=verifySelected(actual,second,b,false,firstView);
   assert.equal(second.presentation.reason,'OVERVIEW_FOCUS_HELD');
   assert.strictEqual(v.brain.children[0],firstSurface);assert.strictEqual(f.document.activeElement,firstB);
   const beforeHeld=intents.length;fire(firstB);assert.equal(intents.length,beforeHeld);
   assert.equal(listeners.get(firstB).get('click').size,1); // retained renderer, not merely disposed
   assert.equal(protocols[1].deleted.length,0);
   assert.ok(v.notice.textContent.includes('bisheriger Stand'));
   f.document.activeElement=f.document.body;
   const bPresentation=handle.presentOverview({appView:second.result.appView,brainLayout:layout()});
   const bSurface=render(bPresentation,second.result.appView,b),bA=zoneButton(bSurface,ga);
   assert.equal(listeners.get(firstB).get('click').size,0);
   // Even a held repaint of this exact App object must revoke owner-intent
   // on its still focused old scene, without replacing/focusing/disposing it.
   f.document.activeElement=bA;const beforeFocus=counts(actual);
   assert.equal(handle.presentOverview({appView:second.result.appView,brainLayout:layout()}).reason,'OVERVIEW_FOCUS_HELD');
   assert.deepEqual(counts(actual),beforeFocus);assert.strictEqual(v.brain.children[0],bSurface);
   fire(bA);assert.equal(intents.length,beforeHeld);assert.equal(listeners.get(bA).get('click').size,1);
   f.document.activeElement=f.document.body;
   const beforeLate=handle.presentOverview({appView:second.result.appView,brainLayout:layout()});
   const priorB=render(beforeLate,second.result.appView,b),priorAButton=zoneButton(priorB,ga);
   // Late focus change while a real detached candidate allocates its GPU
   // protocol resources. Only the unused candidate must be disposed.
   lateFocus=priorAButton;const priorProtocol=protocols.at(-1),nBeforeLate=protocols.length;
   assert.equal(handle.presentOverview({appView:second.result.appView,brainLayout:layout()}).reason,'OVERVIEW_FOCUS_HELD');
   assert.equal(protocols.length,nBeforeLate+1);
   assert.equal(protocols.at(-1).deleted.length,protocols.at(-1).buffers.size+3);
   assert.equal(priorProtocol.deleted.length,0);assert.strictEqual(v.brain.children[0],priorB);
   assert.strictEqual(f.document.activeElement,priorAButton);fire(priorAButton);assert.equal(intents.length,beforeHeld);
   f.document.activeElement=f.document.body;
   const freshB=handle.presentOverview({appView:second.result.appView,brainLayout:layout()});
   const liveB=render(freshB,second.result.appView,b);fire(zoneButton(liveB,ga));assert.equal(intents.length,beforeHeld+1);
   expectIntent(freshB,a,ga);
   handle.select({generation:82,context:a.context});
   const countBefore=protocols.length,mountBefore=v.selected.replacements.length;
   assert.equal(deliver(actual,81,b,localInput(b,[firstView]),layout()).status,'ignored-stale');
   assert.equal(protocols.length,countBefore);assert.equal(v.selected.replacements.length,mountBefore);
   const third=deliver(actual,82,a,localInput(a,[secondView]),layout());
   verifySelected(actual,third,a,true,secondView);const thirdSurface=render(third.presentation,third.result.appView,a);
   const oldThird=zoneButton(thirdSurface,ga),selectedBefore=v.selected.children[0],beforeBad=intents.length;
   assert.equal(v.selected.replacements.length,3);assert.deepEqual(f.root.children,[handle.element]);
   const duplicate=handle.presentOverview({appView:third.result.appView,brainLayout:layout(true)});
   assert.equal(duplicate.status,'partial');assert.equal(duplicate.brain_status,'projected');
   assert.equal(duplicate.brain_render_status,'held');assert.equal(duplicate.brainScene.zones.length,2);
   assert.ok(duplicate.brainScene.zones.every(z=>z.geometry_status==='invalid_geometry'&&z.geometry===null));
   assert.equal(cls(v.brain,'ps-brain-3d__canvas').length,0);
   assert.equal(attr(v.brain,'data-shape-id',ga.shape_id).length,0);
   assert.strictEqual(v.selected.children[0],selectedBefore);fire(oldThird);assert.equal(intents.length,beforeBad);
   const badGeometry={...gb,center:[...gb.center]};badGeometry.center[0]=gb.center[0]+1e-5;
   const badLayout={snapshot_id:a.s.snapshot_id,zones:[scoped(a,ga),scoped(b,badGeometry)]};
   const mismatch=handle.presentOverview({appView:third.result.appView,brainLayout:badLayout});
   // One invalid unrelated mapping must not obscure the valid A design
   // slot, and cannot become a B owner-intent or an assigned marker.
   assert.equal(mismatch.brain_render_status,'rendered');
   const partialSurface=one(cls(v.brain,'ps-brain-3d'));
   assert.ok(partialSurface.textContent.includes('1 von 13 Designvolumen zugeordnet.'));
   assert.equal(cls(v.brain,'ps-brain-3d__canvas').length,1);
   assert.equal(attr(partialSurface,'data-shape-id',gb.shape_id).length,0);
   assert.equal(attr(partialSurface,'data-shape-id',ga.shape_id).length,1);
   assert.equal(intents.length,beforeBad);
   const final=handle.presentOverview({appView:third.result.appView,brainLayout:layout()});
   const live=render(final,third.result.appView,a),button=zoneButton(live,gb);
   const priorFocus=f.document.activeElement;
   assert.equal(handle.release().status,'released');
   assert.strictEqual(v.brain.children[0],live);assert.strictEqual(v.selected.children[0],selectedBefore);
   assert.strictEqual(f.document.activeElement,priorFocus);assert.equal(listeners.get(button).get('click').size,0);
   fire(button);assert.equal(intents.length,beforeBad);
   assert.ok(protocols.length>=5);
   for(const gl of protocols){assert.ok(gl.draws.length>0);assert.equal(gl.deleted.length,gl.buffers.size+3);
     assert.equal(new Set(gl.deleted).size,gl.deleted.length);}
 });
}
