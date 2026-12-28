'use strict';
// Exercise the actual existing Styx form method, not a second draft parser.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8');
const localBlock=raw=>{
 const begin='// BEGIN SHARED STYX LOCAL MOUNT\n',end='// END SHARED STYX LOCAL MOUNT\n';
 if(!raw.includes(begin)&&!raw.includes(end))return '';
 assert.equal(raw.split(begin).length,2);assert.equal(raw.split(end).length,2);
 const a=raw.indexOf(begin)+begin.length,b=raw.indexOf(end,a);assert(b>a);return raw.slice(a,b);
};
const start=source.indexOf('  mountNativeStyxLocal('),end=source.indexOf('  showNativeStyx(',start);
assert(start>=0&&end>start);
class Node{
 constructor(tag){this.tag=tag;this.children=[];this.isConnected=true;this.hidden=false;this.style={};this.dataset={};this.value='';this.textContent='';}
 setAttribute(){}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 remove(){this.isConnected=false;}
 setCustomValidity(value){this.validity=value;}
 reportValidity(){return false;}
 focus(){this.focused=true;}
 setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end;}
}
const list=(node,tag)=>[...(node.tag===tag?[node]:[]),...node.children.flatMap(n=>list(n,tag))];
const Panel=vm.runInNewContext(localBlock(source)+'class Panel{'+source.slice(start,end)+'};Panel',{document:{createElement:tag=>new Node(tag)}});
const placeholder='Wie ist die Temperatur in [Bereich]?';
const scoped={styx_presence_example:{area:'Laborbüro',draft:'„Laborbüro“: Ist das Präsenzsignal aktiv?'}};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({anchor='binary_sensor.buero',allow=true}={}){
 const panel=new Panel(),parent=new Node('main'),calls=[];
 let active=true,release;
 panel.anchor=anchor;
 panel.call=(kind,payload)=>{calls.push(JSON.parse(JSON.stringify({kind,...payload})));return new Promise(resolve=>release=resolve);};
 const local=panel.mountNativeStyxLocal(parent,{isCurrent:()=>active,exampleAnchor:allow?anchor:null});
 const input=list(parent,'input')[0],form=list(parent,'form')[0];
 const button=name=>list(parent,'button').find(row=>row.textContent===name);
 return {panel,parent,input,form,calls,button,local,release:async data=>{release(data);await tick();},retire:()=>{active=false;}};
}
test('confirmed selected temperature template inserts exact scoped area as draft only',async()=>{
 const f=fixture();f.button('Temperatur').onclick();
 assert.equal(f.input.value,placeholder);
 await f.release(scoped);
 assert.equal(f.input.value,placeholder,'late scoped receipt does not change the draft');
 f.button('Aktuelle Zone einsetzen').onclick();
 assert.equal(f.input.value,'Wie ist die Temperatur in „Laborbüro“?');
 assert.equal(f.input.selectionStart,f.input.value.length);
 assert.deepEqual(f.calls,[{kind:'workspace',anchor:'binary_sensor.buero',include_styx_example:true}]);
 assert.equal(f.form.hidden,false,'no auto submit');
 f.button('Präsenzsignal').onclick();f.button('Aktuelle Zone einsetzen').onclick();
 assert.equal(f.input.value,scoped.styx_presence_example.draft);
 assert.equal(f.calls.length,1);
});
test('unknown or changed scoped receipt leaves template manual and emits no dialog',async()=>{
 const missing=fixture();missing.button('Temperatur').onclick();await missing.release({});
 assert.equal(missing.button('Aktuelle Zone einsetzen'),undefined);assert.equal(missing.input.value,placeholder);
 const changed=fixture();changed.button('Temperatur').onclick();changed.panel.anchor='binary_sensor.other';await changed.release(scoped);
 assert.equal(changed.button('Aktuelle Zone einsetzen'),undefined);assert.equal(changed.input.value,placeholder);
 const expired=fixture();expired.button('Temperatur').onclick();await expired.release(scoped);
 const captured=expired.button('Aktuelle Zone einsetzen');expired.retire();captured.onclick();assert.equal(expired.input.value,placeholder);
 assert.equal(expired.calls.length,1);
 const noScope=fixture({allow:false});noScope.button('Temperatur').onclick();
 assert.equal(noScope.button('Aktuelle Zone einsetzen'),undefined);assert.equal(noScope.input.value,placeholder);assert.deepEqual(noScope.calls,[]);
});
test('existing explicit presence draft remains available for edited question',async()=>{
 const f=fixture();f.input.value='Eigene Frage';await f.release(scoped);
 f.button('Aktuelle Zone einsetzen').onclick();assert.equal(f.input.value,scoped.styx_presence_example.draft);
 assert.equal(f.calls.length,1);
});
test('exact receipt text is literal, malformed or placeholder-bearing area never fills temperature',async()=>{
 for(const area of ['Büro $&','Büro [Bereich]']){
  const f=fixture();f.button('Temperatur').onclick();
  await f.release({styx_presence_example:{area,draft:'„'+area+'“: Ist das Präsenzsignal aktiv?'}});
  f.button('Aktuelle Zone einsetzen').onclick();
  assert.equal(f.input.value,area.includes('[Bereich]')?placeholder:'Wie ist die Temperatur in „Büro $&“?');
  assert.equal(f.calls.length,1);
 }
 const malformed=fixture();malformed.button('Temperatur').onclick();
 await malformed.release({styx_presence_example:{area:'Laborbüro',draft:'foreign'}});
 assert.equal(malformed.button('Aktuelle Zone einsetzen'),undefined);assert.equal(malformed.input.value,placeholder);
 const moved=fixture();moved.button('Temperatur').onclick();await moved.release(scoped);
 moved.panel.anchor='binary_sensor.other';moved.button('Aktuelle Zone einsetzen').onclick();
 assert.equal(moved.input.value,placeholder);assert.equal(moved.calls.length,1);
});

test('all existing measured/device presets preserve the chosen intent when inserting current zone',async()=>{
 const f=fixture();await f.release(scoped);
 for(const [caption,expected] of [
   ['Luftfeuchtigkeit','Wie ist die Luftfeuchtigkeit in „Laborbüro“?'],
   ['Lux','Wie hoch ist der Lux-Messwert in „Laborbüro“?'],
   ['Lichtfunktionen','Was kann das Licht in „Laborbüro“?'],
   ['Temperatur','Wie ist die Temperatur in „Laborbüro“?'],
   ['Lichtzustand','Ist das Licht in „Laborbüro“ an?'],
   ['Raumausleuchtung','Wie ist die Raumausleuchtung in „Laborbüro“?'],
 ]){
   f.button(caption).onclick();assert(f.input.value.includes('[Bereich]'));
   f.button('Aktuelle Zone einsetzen').onclick();
   assert.equal(f.input.value,expected,caption);assert.equal(f.input.selectionStart,expected.length);
   assert.equal(f.form.hidden,false);assert.equal(f.calls.length,1);
 }
 const noScope=fixture({allow:false});
 for(const caption of ['Lichtzustand','Raumausleuchtung']){noScope.button(caption).onclick();assert(noScope.input.value.includes('[Bereich]'));assert.deepEqual(noScope.calls,[]);}
 const malformed=fixture();await malformed.release({styx_presence_example:{area:'Labor [Bereich]',draft:'„Labor [Bereich]“: Ist das Präsenzsignal aktiv?'}});
 malformed.button('Lux').onclick();malformed.button('Aktuelle Zone einsetzen').onclick();assert.equal(malformed.input.value,'Wie hoch ist der Lux-Messwert in [Bereich]?');assert.equal(malformed.calls.length,1);
});

 // Existing normal view transition + actual local Styx form, no provider,
 // HA or browser. Management owns its own selected zone, not workspace A.
 const ZONE_A='binary_sensor.old_zone',ZONE_B='binary_sensor.current_zone';
 function managementStyxFixture(file,{app=false,borrowed=false,view='settings',selected=ZONE_B,hint=null}={}){
  const raw=fs.readFileSync(path.join(__dirname,'../..',file),'utf8');
  const cut=(a,b)=>{const i=raw.indexOf(a),j=raw.indexOf(b,i+a.length);assert(i>=0&&j>i,[a,b]);return raw.slice(i,j);};
  const source=cut('  workspaceLocation(){','  setBrainWorkspaceSelection(')+cut('  navigationLocation(view){','  consumeUtilityReturn(')+
   cut('  nativeHistorySection(view,section){','  nativeZoneHistoryState(')+cut('  setNativeWorkspaceView(view,anchor=null,detail=null){','  syncWorkspacePresence(){')+
   cut('  openView(id,location=null){','  mountNativeEditorHabitusDraft(')+cut('  mountNativeStyxLocal(','  mountBrainAssistant(');
  const Fixture=vm.runInNewContext(localBlock(raw)+'class Fixture{'+source+'};Fixture',{document:{createElement:tag=>new Node(tag)}});
  const panel=new Fixture(),parent=new Node('main'),calls=[];
  Object.assign(panel,{nativeView:view,nativeSection:view==='rules'?'scenes':null,anchor:ZONE_A,room:'old-room',rulesAnchor:selected,zoneEditorAnchor:selected,settingsAnchor:selected,
   dataset:app?{pilotAppShell:'true'}:{},isConnected:true,offline:false,seq:7,workspace:true,shadowRoot:parent,ownerDocument:{hidden:false,visibilityState:'visible'},
   ha:{user:{id:'fixture',is_admin:false},connection:{connected:true},panelContract:{mode:'native',legacy:false,borrowedOriginalOnly:borrowed}},
   nativeZoneHistoryWindow:()=>null,nativeZoneEditorAvailable:()=>false,draw(){parent.replaceChildren();},
   call(kind,payload){
    calls.push(JSON.parse(JSON.stringify({kind,...payload})));assert.equal(kind,'workspace');assert.deepEqual(Object.keys(payload).sort(),['anchor','include_styx_example']);assert.equal(payload.include_styx_example,true);
    const area=payload.anchor===ZONE_B?'Richtige Zone':'Alte Zone';
    return Promise.resolve({styx_presence_example:{area,draft:'„'+area+'“: Ist das Präsenzsignal aktiv?'}});
   }});
  if(view==='brain'){panel.anchor=ZONE_B;panel.brainNavigationReceipt={anchor:ZONE_B,current:()=>true};}
  panel.openView('styx',hint);
  return {panel,parent,calls,button:name=>list(parent,'button').find(row=>row.textContent===name)};
 }
 for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
  for(const view of ['settings','rules','editor'])test(file+' current '+view+' → Native Styx uses only live navigation-selected B, null never falls back to A',async()=>{
   const f=managementStyxFixture(file,{view,hint:{anchor:ZONE_A}});await tick();
   assert.equal(f.panel.anchor,ZONE_B);assert.equal(f.panel.room,null);
   assert.deepEqual(f.calls,[{kind:'workspace',anchor:ZONE_B,include_styx_example:true}]);
   assert(f.button('Aktuelle Zone einsetzen'));f.button('Aktuelle Zone einsetzen').onclick();
   assert.equal(list(f.parent,'input')[0].value,'„Richtige Zone“: Ist das Präsenzsignal aktiv?');
   assert.equal(f.calls.length,1);
   for(const selected of [null,'light.invalid',{}]){
    const g=managementStyxFixture(file,{view,selected,hint:{anchor:ZONE_A}});await tick();
    assert.equal(g.panel.anchor,null);assert.equal(g.panel.room,null);assert.deepEqual(g.calls,[]);assert.equal(g.button('Aktuelle Zone einsetzen'),undefined);
   }
  });
  test(file+' management → direct/borrowed App Styx preserves navigation only, no contextual read',async()=>{
   for(const borrowed of [false,true])for(const view of ['settings','rules','editor'])for(const selected of [ZONE_B,null]){
    const f=managementStyxFixture(file,{app:true,borrowed,view,selected,hint:{anchor:ZONE_A}});await tick();
    assert.equal(f.panel.anchor,selected);assert.equal(f.panel.room,null);assert.deepEqual(f.calls,[]);assert.equal(f.button('Aktuelle Zone einsetzen'),undefined);
   }
  });
  test(file+' existing Brain selected arrival and ordinary workspace Styx still use the same one or zero native read',async()=>{
   for(const [view,hint,anchor,room] of [['brain',null,ZONE_B,null],['brain',{anchor:null},null,null],['zones',null,ZONE_A,'old-room']]){
    const f=managementStyxFixture(file,{view,hint});await tick();assert.equal(f.panel.anchor,anchor);assert.equal(f.panel.room,room);
    assert.deepEqual(f.calls,anchor?[{kind:'workspace',anchor,include_styx_example:true}]:[]);
   }
  });
 }

test('one canonical Styx local mount is byte-identical across the two classic entrypoints and both module assets',()=>{
 const paths=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js',
  'custom_components/pilotsuite_single_action/styx_conversation_workspace.js','pilotsuite/pilotsuite/web/app-panel/styx_conversation_workspace.js'];
 const raw=paths.map(p=>fs.readFileSync(path.join(__dirname,'../..',p),'utf8')),blocks=raw.map(localBlock);
 assert(blocks[0]);assert(blocks.every(b=>b===blocks[0]));
 for(const p of raw.slice(2)){
  // Existing classic design fixture removes only its original one export.
  assert.equal((p.match(/\bexport\s+function\b/g)||[]).length,1);
  assert.doesNotThrow(()=>new Function(p.replace('export function','function')));
  assert.match(p,/Object\.defineProperty\(createStyxConversationWorkspace,'mountLocal',\{value:mountStyxLocalWorkspace\}\)/);
 }
});
test('current App Styx classic and module share the same local-only mount bytes',()=>{
 const paths=['pilotsuite/pilotsuite/web/app-panel/zone-v27.js','pilotsuite/pilotsuite/web/app-panel/styx_conversation_workspace.js'];
 const blocks=paths.map(p=>localBlock(fs.readFileSync(path.join(__dirname,'../..',p),'utf8')));assert(blocks[0]);assert.equal(blocks[1],blocks[0]);
});
function typedStyxDOM(){
 let document;
 class TypedNode extends Node{
  constructor(tag){super(tag);this.ownerDocument=document;this.parentNode=null;this.isConnected=false;this.disabled=false;}
  attach(node){node.parentNode=this;const connect=n=>{n.isConnected=this.isConnected;for(const c of n.children)connect(c);};connect(node);}
  append(...nodes){for(const node of nodes){if(node.parentNode)node.parentNode.children=node.parentNode.children.filter(c=>c!==node);this.children.push(node);this.attach(node);}}
  replaceChildren(...nodes){for(const old of this.children){old.parentNode=null;old.isConnected=false;}this.children=[];this.append(...nodes);}
  remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(c=>c!==this);this.parentNode=null;this.isConnected=false;}
  getRootNode(){let row=this;while(row.parentNode)row=row.parentNode;return row;}
  getClientRects(){if(!this.isConnected)return [];let row=this;while(row){if(row.hidden)return [];row=row.parentNode;}return [{width:12,height:12}];}
 }
 document={hidden:false,createElement:tag=>new TypedNode(tag)};
 const root=new TypedNode('root');root.isConnected=true;
 const parent=new TypedNode('main');root.append(parent);
 return {document,root,parent,node:tag=>new TypedNode(tag)};
}
async function typedStyxFixture(options={}){
 const raw=fs.readFileSync(path.join(__dirname,'../../pilotsuite/pilotsuite/web/app-panel/styx_conversation_workspace.js'),'utf8');
 const module=await import('data:text/javascript;base64,'+Buffer.from(raw).toString('base64'));
 const mount=module.createStyxConversationWorkspace.mountLocal,dom=typedStyxDOM(),calls=[],legacyCalls=[];
 assert.equal(typeof mount,'function');let active=true;
 const result={code:'measurement',answer:'Laborbüro: 18,75 °C. Kein Geräteauftrag.',choices:[]};
 const typed={anchor:'binary_sensor.buero',name:'Laborbüro',read:(request,custody)=>{
  calls.push({request,custody,live:custody.isCurrent(),target:custody.event.currentTarget});
  return options.reply?options.reply({calls,custody,leave:()=>{active=false;}}):request.kind==='presence'?{code:'presence',answer:'Laborbüro: Präsenzsignal aktiv beim Lesen. Kein sicherer Nachweis über Personen. Kein Geräteauftrag.',choices:[]}:request.kind==='illuminance'?{code:'measurement_unavailable',answer:'Kein aktueller Lux-Messwert bestätigt. Kein Geräteauftrag.',choices:[]}:request.kind==='humidity'?{code:'measurement',answer:'Laborbüro: Luftfeuchtigkeit 42,5 %. Kein Geräteauftrag.',choices:[]}:result;
 },...options.typed};
 const local=mount(dom.parent,{document:dom.document,isCurrent:()=>active,typed,
  legacy:{dialog(){legacyCalls.push('dialog');},example(){legacyCalls.push('example');}},exampleAnchor:'binary_sensor.foreign',allowSettings:true});
 const input=list(dom.parent,'input')[0],form=list(dom.parent,'form')[0];
 const button=name=>list(dom.parent,'button').find(row=>row.textContent===name);
 const press=(el,changes={})=>el.onclick({isTrusted:true,currentTarget:el,...changes});
 const submit=(changes={})=>{const send=button('Auskunft prüfen'),event={isTrusted:true,currentTarget:form,target:form,submitter:send,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},...changes};form.onsubmit(event);event.currentTarget=null;return event;};
 return {...dom,local,input,form,button,press,submit,calls,legacyCalls,leave:()=>{active=false;},restore:()=>{active=true;},result};
}
test('direct local intent is only one trusted explicit selected preset and exact real submit, no legacy or raw prompt callback',async()=>{
 const v=await typedStyxFixture();
 assert.deepEqual(list(v.parent,'button').map(b=>b.textContent),['Präsenzsignal','Temperatur','Luftfeuchtigkeit','Lux','Auskunft prüfen']);
 const preset=v.button('Temperatur');
 v.press(preset,{isTrusted:false});assert.equal(v.input.value,'');
 v.press(preset,{currentTarget:v.button('Lux')});assert.equal(v.input.value,'');
 v.press(preset);assert.equal(v.input.value,'Wie ist die Temperatur in „Laborbüro“?');
 assert.equal(v.calls.length,0);assert.deepEqual(v.legacyCalls,[]);
 v.submit({isTrusted:false});v.submit({target:v.parent});v.submit({submitter:v.button('Lux')});v.submit({defaultPrevented:true});assert.equal(v.calls.length,0);
 const event=v.submit();assert.equal(v.calls.length,1);const c=v.calls[0];
 assert.deepEqual(c.request,{anchor:'binary_sensor.buero',kind:'temperature'});assert(Object.isFrozen(c.request));
 assert(Object.isFrozen(c.custody));assert.deepEqual(Object.keys(c.custody).sort(),['event','isCurrent','preset','submitter']);
 assert.equal(c.custody.preset,preset);assert.equal(c.custody.event,event);assert.equal(c.target,v.form);assert.equal(c.live,true);assert.equal(c.custody.isCurrent(),false);
 assert.equal(list(v.parent,'p').some(p=>p.textContent===v.result.answer&&p.dataset.verdict==='measurement'),true);
 assert.equal(v.button('Einstellungen der zuletzt geöffneten Zone'),undefined);assert.deepEqual(v.legacyCalls,[]);
 v.submit();assert.equal(v.calls.length,1);v.press(v.button('Neue Frage'));assert.equal(v.input.value,'');
 v.press(v.button('Lux'));v.submit();assert.deepEqual(v.calls[1].request,{anchor:'binary_sensor.buero',kind:'illuminance'});assert(list(v.parent,'p').some(p=>p.dataset.verdict==='measurement_unavailable'));
 v.press(v.button('Neue Frage'));v.press(v.button('Präsenzsignal'));v.submit();assert.deepEqual(v.calls[2].request,{anchor:'binary_sensor.buero',kind:'presence'});assert(list(v.parent,'p').some(p=>p.dataset.verdict==='presence'&&p.textContent.includes('Kein sicherer Nachweis über Personen')));v.local.dispose();
});
test('direct humidity preset remains explicit, trusted and selected, with no free prompt or legacy call',async()=>{
 const v=await typedStyxFixture(),preset=v.button('Luftfeuchtigkeit');assert(preset);
 v.press(preset,{isTrusted:false});assert.equal(v.input.value,'');assert.equal(v.calls.length,0);
 v.press(preset);assert.equal(v.input.value,'Wie ist die Luftfeuchtigkeit in „Laborbüro“?');assert.equal(v.calls.length,0);
 v.input.value+=' ';v.input.oninput();v.submit();assert.equal(v.calls.length,0);
 v.press(preset);v.submit({isTrusted:false});assert.equal(v.calls.length,0);
 const event=v.submit();assert.equal(v.calls.length,1);const c=v.calls[0];assert.deepEqual(c.request,{anchor:'binary_sensor.buero',kind:'humidity'});
 assert.equal(c.custody.preset,preset);assert.equal(c.custody.event,event);assert.equal(c.custody.isCurrent(),false);
 assert(list(v.parent,'p').some(p=>p.dataset.verdict==='measurement'&&p.textContent==='Laborbüro: Luftfeuchtigkeit 42,5 %. Kein Geräteauftrag.'));
 assert.deepEqual(v.legacyCalls,[]);v.local.dispose();
});
for(const [caption,kind] of [['Temperatur','temperature'],['Luftfeuchtigkeit','humidity'],['Lux','illuminance'],['Präsenzsignal','presence']]){
 test('typed reselect focuses the exact '+caption+' preset without reading or reusing intent',async()=>{
  const v=await typedStyxFixture(kind==='illuminance'?{reply:()=>({code:'measurement',answer:'0 lx. Kein Geräteauftrag.',choices:[]})}:{});
  const preset=v.button(caption);v.press(preset);v.submit();
  const question=v.input.value,choose=v.button('Messwert neu wählen'),focus=[];assert(choose);assert(!v.button('Frage bearbeiten'));
  preset.focus=()=>focus.push('preset');v.input.focus=()=>focus.push('input');
  v.press(choose,{isTrusted:false});v.press(choose,{currentTarget:preset});
  assert(v.form.hidden);assert.deepEqual(focus,[]);
  v.press(choose);assert(!v.form.hidden);assert.equal(v.input.value,'');assert.deepEqual(focus,['preset']);
  v.input.value=question;v.submit();assert.equal(v.calls.length,1);assert.deepEqual(v.calls[0].request,{anchor:'binary_sensor.buero',kind});
  v.press(v.button('Temperatur'));assert.equal(v.calls.length,1);v.submit();
  assert.equal(v.calls.length,2);assert.deepEqual(v.calls[1].request,{anchor:'binary_sensor.buero',kind:'temperature'});
  v.press(choose);assert(v.form.hidden);assert.deepEqual(focus,['preset','input']);assert.deepEqual(v.legacyCalls,[]);v.local.dispose();
 });
}
test('typed reselect rejects a reinserted old result button after a new presence answer',async()=>{
 const v=await typedStyxFixture(),temperature=v.button('Temperatur'),presence=v.button('Präsenzsignal');
 v.press(temperature);v.submit();
 const old=v.button('Messwert neu wählen'),outcome=old.parentNode,oldMessage=outcome.children[0],oldNew=v.button('Neue Frage');
 v.press(old);v.press(presence);v.submit();
 const message=outcome.children[0],choose=v.button('Messwert neu wählen'),question=v.input.value,focus=[];
 temperature.focus=()=>focus.push('temperature');presence.focus=()=>focus.push('presence');v.input.focus=()=>focus.push('input');
 assert.equal(message.dataset.verdict,'presence');assert.notEqual(choose,old);
 outcome.append(old);assert(old.isConnected);v.press(old);
 assert(v.form.hidden);assert.equal(outcome.children[0],message);assert.equal(v.input.value,question);
 outcome.append(oldNew);v.press(oldNew);assert(v.form.hidden);assert.deepEqual(focus,[]);
 v.press(choose);assert(!v.form.hidden);assert.deepEqual(focus,['presence']);
 outcome.replaceChildren(oldMessage,oldNew);v.press(oldNew);assert.deepEqual(focus,['presence']);
 assert.deepEqual(v.calls.map(c=>c.request.kind),['temperature','presence']);assert.deepEqual(v.legacyCalls,[]);v.local.dispose();
});
test('typed reselect rejects an entire old outcome even when its message and preset match again',async()=>{
 const v=await typedStyxFixture(),preset=v.button('Temperatur');
 v.press(preset);v.submit();const old=v.button('Messwert neu wählen'),outcome=old.parentNode,rows=[...outcome.children];
 v.press(old);v.press(preset);v.submit();const fresh=v.button('Messwert neu wählen');assert.notEqual(fresh,old);
 outcome.replaceChildren(...rows);v.press(old);assert(v.form.hidden);
 outcome.append(fresh);v.press(fresh);assert(v.form.hidden);assert.equal(v.calls.length,2);v.local.dispose();
});
test('typed reselect ignores a lost owner or withdrawn preset',async()=>{
 for(const change of ['owner','hidden','disabled','moved']){
  const v=await typedStyxFixture(),preset=v.button('Temperatur');v.press(preset);v.submit();
  const choose=v.button('Messwert neu wählen');assert(choose);
  if(change==='owner')v.leave();else if(change==='moved')v.parent.append(preset);else preset[change]=true;
  v.press(choose);if(change==='owner'){v.restore();v.press(choose);}
  assert(v.form.hidden);assert(!preset.focused);assert.equal(v.calls.length,1);assert.deepEqual(v.legacyCalls,[]);v.local.dispose();
 }
});
test('legacy edit keeps the free question and focuses the input',async()=>{
 const f=fixture();await f.release(scoped);f.input.value='Was kann das Licht?';
 f.form.onsubmit({preventDefault(){}});await f.release({answer:'Licht',choices:[]});
 assert(!f.button('Messwert neu wählen'));f.button('Frage bearbeiten').onclick();
 assert(!f.form.hidden);assert(f.input.focused);assert.equal(f.input.value,'Was kann das Licht?');assert.equal(f.calls.length,2);
});
test('direct local edited, programmatically filled, replaced or moved intent cannot become a raw/free prompt or issue a second read',async()=>{
 for(const mode of ['edit-restore','changed-text','setDraft','no-preset','foreign-preset','reparent-preset','withdraw','dispose']){
  const v=await typedStyxFixture(),preset=v.button('Temperatur');
  if(mode!=='no-preset')v.press(preset);
  const text='Wie ist die Temperatur in „Laborbüro“?';
  if(mode==='edit-restore'){v.input.value='Eigene Frage';v.input.oninput();v.input.value=text;v.input.oninput();}
  if(mode==='changed-text')v.input.value='Wie ist die Temperatur in „Andere Zone“?';
  if(mode==='setDraft')assert(v.local.setDraft(text));
  if(mode==='no-preset')v.input.value=text;
  if(mode==='foreign-preset')v.press(preset,{currentTarget:v.button('Lux')}); // the earlier valid preset stays, but no foreign intent
  if(mode==='foreign-preset'){v.input.value='Wie hoch ist der Lux-Messwert in „Laborbüro“?';}
  if(mode==='reparent-preset')v.root.append(preset);
  if(mode==='withdraw')v.leave();
  if(mode==='dispose'){const form=v.form,send=v.button('Auskunft prüfen');v.local.dispose();form.onsubmit({isTrusted:true,currentTarget:form,target:form,submitter:send,preventDefault(){}});}
  else v.submit();
  assert.equal(v.calls.length,0,mode);assert.deepEqual(v.legacyCalls,[],mode);
  if(mode==='withdraw'){v.restore();v.press(preset);v.submit();assert.equal(v.calls.length,0);}
 }
});
test('direct current loss during exact callback or malformed result never renders a current answer and never falls back to native',async()=>{
 for(const mode of ['leave','malformed','choices','raw-reply','wrong-code']){
  const v=await typedStyxFixture({reply:({leave})=>{
   if(mode==='leave')leave();
   if(mode==='malformed')return {code:'measurement',answer:'unverified',choices:[]};
   if(mode==='choices')return {code:'ambiguous',answer:'Unklar. Kein Geräteauftrag.',choices:[{name:'wrong',selection:'x'}]};
   if(mode==='raw-reply')return {code:'measurement',answer:'Falsch. Kein Geräteauftrag.',choices:[],raw:'no'};
   return {code:'measurement',answer:'Falsch. Kein Geräteauftrag.',choices:[]};
  }});
  v.press(v.button('Präsenzsignal'));v.submit();assert.equal(v.calls.length,1);
  assert(!list(v.parent,'p').some(p=>p.textContent.includes('Falsch')||p.textContent.includes('unverified')||p.dataset.verdict));
  assert.deepEqual(v.legacyCalls,[]);v.local.dispose();
 }
 const v=await typedStyxFixture({typed:{anchor:'bad'}});assert(v.button('Temperatur').disabled);assert(v.button('Auskunft prüfen').disabled);
 v.press(v.button('Temperatur'));v.submit();assert.equal(v.calls.length,0);assert.deepEqual(v.legacyCalls,[]);
});
test('typed stock owner sees physically displayed enabled form and controls through synchronous read, then existing result replaces form',async()=>{
 const seen=[];let v;
 v=await typedStyxFixture({reply:({custody})=>{
  const form=custody.event.currentTarget;
  const displayed=[form,custody.preset,custody.submitter].every(el=>el.getClientRects().length===1&&!el.hidden&&!el.disabled);
  seen.push({displayed,current:custody.isCurrent(),event:custody.event.defaultPrevented});
  if(!displayed||!custody.isCurrent())return null; // actual strict owner cannot accept invisible controls
  v.submit(); // reentrant submit during this same synchronous witness cannot dispatch
  seen.push({displayed:[form,custody.preset,custody.submitter].every(el=>el.getClientRects().length===1),current:custody.isCurrent(),event:custody.event.defaultPrevented});
  return v.result;
 }});
 v.press(v.button('Temperatur'));
 v.submit();
 assert.deepEqual(seen,[{displayed:true,current:true,event:true},{displayed:true,current:true,event:true}]);
 assert.equal(v.calls.length,1);assert.equal(v.form.hidden,true);
 assert.equal(v.form.getClientRects().length,0);assert.equal(v.calls[0].custody.submitter.getClientRects().length,0);
 assert.equal(v.calls[0].custody.isCurrent(),false);
 assert(list(v.parent,'p').some(p=>p.textContent===v.result.answer&&p.dataset.verdict==='measurement'));assert.deepEqual(v.legacyCalls,[]);
 v.local.dispose();
});
test('typed synchronous owner loss of form visibility or submitter eligibility cannot render a current result',async()=>{
 for(const mode of ['form-hidden','submit-disabled','preset-hidden']){
  let observed;let v;
  v=await typedStyxFixture({reply:({custody})=>{
   if(mode==='form-hidden')custody.event.currentTarget.hidden=true;
   if(mode==='submit-disabled')custody.submitter.disabled=true;
   if(mode==='preset-hidden')custody.preset.hidden=true;
   observed=custody.isCurrent();return v.result;
  }});
  v.press(v.button('Temperatur'));v.submit();assert.equal(v.calls.length,1);
  assert.equal(observed,false,mode);
  assert(!list(v.parent,'p').some(p=>p.dataset.verdict||p.textContent===v.result.answer),mode);
  assert.deepEqual(v.legacyCalls,[]);v.local.dispose();
 }
});
test('typed synchronous current failure hides form only after the owner turn and keeps neutral edit action',async()=>{
 let v,visibleInCallback=false;
 v=await typedStyxFixture({reply:({custody})=>{
  visibleInCallback=[custody.event.currentTarget,custody.preset,custody.submitter].every(el=>el.getClientRects().length===1);
  throw Error('synthetic unavailable');
 }});
 v.press(v.button('Temperatur'));v.submit();
 assert.equal(visibleInCallback,true);assert.equal(v.calls.length,1);assert.equal(v.form.hidden,true);
 assert(list(v.parent,'p').some(p=>p.textContent==='Auskunft derzeit nicht verfügbar. Es wurde nichts erneut angefragt.'));
 assert(!list(v.parent,'p').some(p=>p.dataset.verdict));assert.deepEqual(v.legacyCalls,[]);
 v.press(v.button('Frage bearbeiten'));assert.equal(v.form.hidden,false);assert.equal(v.calls.length,1);v.local.dispose();
});

test('Observed in-flight form or submit/preset withdrawal cannot revalidate the same synchronous reading after restoration',async()=>{
 const outcomes=[];
 for(const mode of ['form-hidden','submit-disabled','preset-hidden']){
  let v,seen=[];
  v=await typedStyxFixture({reply:({custody})=>{
   const node=mode==='form-hidden'?custody.event.currentTarget:mode==='submit-disabled'?custody.submitter:custody.preset;
   const field=mode==='submit-disabled'?'disabled':'hidden';
   node[field]=true;seen.push(custody.isCurrent());
   node[field]=false;seen.push(custody.isCurrent());return v.result;
  }});
  v.press(v.button('Temperatur'));v.submit();
  outcomes.push({mode,seen,rendered:list(v.parent,'p').some(p=>p.dataset.verdict==='measurement'),calls:v.calls.length,legacyCalls:v.legacyCalls.length});
  v.local.dispose();
 }
 console.log('STYX_WITHDRAWAL='+JSON.stringify(outcomes));
 assert(outcomes.every(row=>row.seen[0]===false&&row.seen[1]===false&&!row.rendered&&row.calls===1&&!row.legacyCalls));
});
test('fresh deliberate typed preset and submit recover after only the previous flight observed a temporary form or control loss',async()=>{
 for(const mode of ['form-hidden','submit-disabled','preset-hidden']){
  let v,old,attempts=0;
  v=await typedStyxFixture({reply:({custody})=>{
   attempts++;
   if(attempts===1){
    old=custody;const node=mode==='form-hidden'?custody.event.currentTarget:mode==='submit-disabled'?custody.submitter:custody.preset;
    const field=mode==='submit-disabled'?'disabled':'hidden';node[field]=true;assert.equal(custody.isCurrent(),false);
    node[field]=false;assert.equal(custody.isCurrent(),false);
   }else{assert.equal(custody.isCurrent(),true);assert.equal(old.isCurrent(),false);}
   return v.result;
  }});
  v.press(v.button('Temperatur'));v.submit();assert.equal(v.calls.length,1,mode);assert.equal(attempts,1);
  assert(!list(v.parent,'p').some(p=>p.dataset.verdict||p.textContent===v.result.answer),mode);
  assert.equal(v.form.hidden,false);assert.equal(v.button('Auskunft prüfen').disabled,false);
  v.submit();assert.equal(v.calls.length,1,'no reused selected intent');
  v.press(v.button('Temperatur'));v.submit();assert.equal(v.calls.length,2,mode);assert.equal(attempts,2);
  assert.equal(old.isCurrent(),false);assert.equal(v.calls[1].custody.isCurrent(),false);
  assert(list(v.parent,'p').some(p=>p.textContent===v.result.answer&&p.dataset.verdict==='measurement'),mode);
  assert.equal(v.form.hidden,true);assert.deepEqual(v.legacyCalls,[]);v.local.dispose();
 }
});
