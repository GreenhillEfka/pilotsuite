'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['App','../pilotsuite/web/app-panel/zone-v27.js']]){
 const text=fs.readFileSync(path.join(__dirname,file),'utf8');
 test(surface+' exact comparison snapshot, truthful unknown and withdrawal without IO',()=>{
  const start=text.indexOf('  mountScenePreviewComparison('),end=text.indexOf('  mountScene(',start);
  assert(start>=0&&end>start,'missing mounted scene confirmation comparison');
  class Node{constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.style={};this.textContent='';this.isConnected=true;}append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;}setAttribute(){}}
  const doc={hidden:false,visibilityState:'visible',createElement:tag=>new Node(tag),addEventListener(){},removeEventListener(){},defaultView:{addEventListener(){},removeEventListener(){}}};
  const mount=vm.runInNewContext('({'+text.slice(start,end)+'}).mountScenePreviewComparison');
  const scope={entity:'scene.demo',revision:'a'.repeat(64)},row={targets:2},a='light.one',b='light.two';
  const comparison={...scope,rows:[{entity:a,name:'Arbeitslicht',status:'changed',current:{state:'on',brightness:128},target:{state:'off'}},{entity:b,name:'Leselicht',status:'unknown',current:null,target:{state:'on'}}]};
  const parent=new Node('div');parent.ownerDocument=doc;
  let allowed=true;const conn={addEventListener(){},removeEventListener(){}};
  const flatten=n=>[n.textContent,...n.children.flatMap(flatten)].join(' ');
  const dispose=mount.call({},parent,{comparison},scope,row,()=>allowed,conn);
  assert.match(flatten(parent),/Momentaufnahme.*Ist → Szenenziel/);
  assert.match(flatten(parent),/Arbeitslicht: Ein · 50 % → Aus/);
  assert.match(flatten(parent),/Leselicht: Nicht vergleichbar → Ein/);
  assert.match(flatten(parent),/Nicht vergleichbar/);
  allowed=false;parent.children[0].syncDryComparison();assert.doesNotMatch(flatten(parent),/Arbeitslicht|Leselicht/);
  assert.match(flatten(parent),/Soll-Ist-Abgleich nicht bestätigt/);
  allowed=true;parent.children[0].syncDryComparison();assert.doesNotMatch(flatten(parent),/Arbeitslicht|Leselicht/);dispose();
  for(const payload of [{},{comparison:{...comparison,revision:'foreign'}},{comparison:{...comparison,rows:[comparison.rows[0],comparison.rows[0]]}},{comparison:{...comparison,rows:[comparison.rows[0],{...comparison.rows[1],status:'changed'}]}}]){
   const p=new Node('div');p.ownerDocument=doc;mount.call({},p,payload,scope,row,()=>true,conn)();
   assert.match(flatten(p),/Soll-Ist-Abgleich nicht bestätigt/);assert.doesNotMatch(flatten(p),/Arbeitslicht|Leselicht/);
  }
  assert(text.includes('this.mountScenePreviewComparison(group,preview,scope,row,'),'actual confirmation must mount existing comparison receipt');
 });
}

for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['App','../pilotsuite/web/app-panel/zone-v27.js']]){
 const text=fs.readFileSync(path.join(__dirname,file),'utf8');
 test(surface+' actual mountScene held preview cannot restore retired comparison after hidden/map/actor ABA',async()=>{
  for(const mode of ['healthy','hidden','pagehide','disconnect','map','role','route','history','registry','watch','detached']){
   if(mode==='watch'&&surface==='Native')continue;
   const handlers=new Map(),connectionHandlers=new Map(),windowHandlers=new Map(),timers=new Map(),observers=new Set(),calls=[];
   const events=map=>({addEventListener(type,fn){if(!map.has(type))map.set(type,new Set());map.get(type).add(fn);},removeEventListener(type,fn){map.get(type)?.delete(fn);}});
   const emit=(map,type)=>{for(const fn of [...(map.get(type)??[])])fn();};
   let doc;
   class N{constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.style={};this.attributes={};this.textContent='';this.ownerDocument=doc;this.isConnected=true;}
    append(...nodes){for(const node of nodes){if(node.parentNode)node.parentNode.children=node.parentNode.children.filter(c=>c!==node);node.parentNode=this;this.children.push(node);}}
    replaceChildren(...nodes){for(const node of this.children){node.parentNode=null;node.isConnected=false;}this.children=[];this.append(...nodes);}
    setAttribute(k,v){this.attributes[k]=v;}addEventListener(){}removeEventListener(){}focus(){}contains(x){return this===x||this.children.some(c=>c.contains(x));}
    remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(c=>c!==this);this.isConnected=false;}
   }
   doc={hidden:false,visibilityState:'visible',createElement:t=>new N(t),defaultView:events(windowHandlers),...events(handlers)};
   const conn={connected:true,...events(connectionHandlers)},root=new N('shadow'),entities={},actor={id:'fixture',is_admin:true};
   root.activeElement=null;
   const start=text.indexOf('  mountScenePreviewComparison('),end=text.indexOf('  mountSceneOverlapReview(',start);
   const authorityStart=text.indexOf('  workspaceHistoryAuthority(seq)'),authorityEnd=text.indexOf('  brainOriginalAuthority(',authorityStart);
   assert(start>=0&&end>start&&authorityStart>=0&&authorityEnd>authorityStart);
   const source='class Panel{'+text.slice(authorityStart,authorityEnd)+text.slice(start,end)+'}; Panel.prototype';
   const methods=vm.runInNewContext(source,{document:doc,MutationObserver:class {constructor(fn){this.fn=fn;}observe(){observers.add(this);}disconnect(){observers.delete(this);}},
      setTimeout(fn){const id=timers.size+1;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id)});
   const scope={anchor:'binary_sensor.demo',entity:'scene.demo',revision:'a'.repeat(64)};
   let release,witness=true;
   const panel=Object.assign({isConnected:true,offline:false,seq:1,anchor:scope.anchor,shadowRoot:root,ownerDocument:doc,dataset:surface==='App'?{pilotAppShell:'true'}:{},
    ha:{user:actor,connection:conn,entities,panelContract:{mode:'native',legacy:false}},
    call(op,payload){calls.push([op,payload]);return new Promise(ok=>release=ok);}},Object.fromEntries(Object.getOwnPropertyNames(methods).filter(k=>k!=='constructor').map(k=>[k,methods[k]])));
   const row={...scope,name:'Demo scene',targets:1};
   const card=panel.mountScene(scope.anchor,row,1,root,{ordinaryDryCurrent:surface==='App'?()=>witness:undefined});
   const all=node=>[node,...node.children.flatMap(all)],sync=()=>{for(const node of all(root))if(Object.hasOwn(node.dataset,'psScopeDry'))node.syncDryComparison?.();};
   const button=card.children.find(n=>n.tag==='button'),pending=button.onclick();assert.equal(calls.length,1);assert.equal(calls[0][0],'scene_preview');
   if(mode==='hidden'){doc.hidden=true;doc.visibilityState='hidden';emit(handlers,'visibilitychange');doc.hidden=false;doc.visibilityState='visible';emit(handlers,'visibilitychange');}
   if(mode==='pagehide'){emit(windowHandlers,'pagehide');}
   if(mode==='disconnect'){conn.connected=false;emit(connectionHandlers,'disconnected');conn.connected=true;}
   if(mode==='history'){panel.historyScopeGeneration=1;sync();}
   if(mode==='map'){panel.ha={...panel.ha,entities:undefined};sync();panel.ha={...panel.ha,entities};sync();}
   if(mode==='role'){panel.ha={...panel.ha,user:{id:'fixture',is_admin:false}};sync();panel.ha={...panel.ha,user:actor};sync();}
   if(mode==='route'){panel.nativeView='rules';sync();panel.nativeView=undefined;sync();}
   if(mode==='registry'){panel.nativeZoneMenuRegistry=1;sync();}
   if(mode==='watch'){witness=false;sync();witness=true;sync();}
   if(mode==='detached'){card.isConnected=false;for(const observer of [...observers])observer.fn([{removedNodes:[card]}]);card.isConnected=true;sync();}
   release({name:'Demo scene',proof:'proof',targets:1,comparison:{entity:scope.entity,revision:scope.revision,rows:[{entity:'light.one',name:'Arbeitslicht',status:'changed',current:{state:'on',brightness:128},target:{state:'off'}}]}});
   await pending;
   const rendered=all(card).map(n=>n.textContent).join(' ');
   if(mode==='healthy'){
    assert.match(rendered,/Arbeitslicht: Ein · 50 % → Aus/);
    panel.ha={...panel.ha,entities:undefined};sync();panel.ha={...panel.ha,entities};sync();
    assert.doesNotMatch(all(card).map(n=>n.textContent).join(' '),/Arbeitslicht/,'mounted observed map absence permanently retires comparison');
   }
   else{assert.doesNotMatch(rendered,/Arbeitslicht/,'retired '+mode);assert.match(rendered,/Soll-Ist-Abgleich nicht bestätigt/);}
   const cancel=all(card).find(n=>n.textContent==='Abbrechen');assert(cancel);cancel.onclick();
   assert.equal(calls.length,1);assert.equal(observers.size,0);
   assert([...handlers.values(),...windowHandlers.values(),...connectionHandlers.values()].every(s=>s.size===0),'all comparison listeners cleaned on cancel');
  }
 });
}
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['App','../pilotsuite/web/app-panel/zone-v27.js']]){
 const raw=fs.readFileSync(path.join(__dirname,file),'utf8'),start=raw.indexOf('  mountScenePreviewComparison('),end=raw.indexOf('  mountScene(',start),ordinaryStart=raw.indexOf('      const describe=',end),ordinaryEnd=raw.indexOf("      diff.addEventListener('toggle'",ordinaryStart);assert(start>=0&&end>start&&ordinaryStart>end&&ordinaryEnd>ordinaryStart);
 const mount=vm.runInNewContext('({'+raw.slice(start,end)+'}).mountScenePreviewComparison');
 const dry=vm.runInNewContext(raw.slice(ordinaryStart,ordinaryEnd)+'\ndescribe;');
 const base={state:'on',brightness:128,color_mode:'color_temp',color_temp_kelvin:2700};
 const cases=[['positive',base,'Ein · 50 % · 2700 K'],['low',{...base,color_temp_kelvin:1},'Ein · 50 % · 1 K'],['high',{...base,color_temp_kelvin:20000},'Ein · 50 % · 20000 K'],['missing',{state:'on',brightness:128,color_mode:'color_temp'},'Ein · 50 %'],['zero',{...base,color_temp_kelvin:0},'Ein · 50 %'],['too high',{...base,color_temp_kelvin:20001},'Ein · 50 %'],['fraction',{...base,color_temp_kelvin:2700.5},'Ein · 50 %'],['string',{...base,color_temp_kelvin:'2700'},'Ein · 50 %'],['wrong mode',{...base,color_mode:'hs'},'Ein · 50 %'],['off',{state:'off',color_mode:'color_temp',color_temp_kelvin:2700},'Aus'],['unknown',null,'Nicht vergleichbar']];
 class N{constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.style={};this.textContent='';this.isConnected=true;}append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;}setAttribute(){}}
 const doc={hidden:false,visibilityState:'visible',createElement:t=>new N(t)},scope={entity:'scene.demo',revision:'a'.repeat(64)},row={targets:1};const flatten=n=>[n.textContent,...n.children.flatMap(flatten)].join(' ');
 for(const [name,value,wanted] of cases){
  test(surface+' confirmation Kelvin '+name,()=>{const parent=new N('div');parent.ownerDocument=doc;const comparison={...scope,rows:[{entity:'light.one',name:'Arbeitslicht',status:value===null?'unknown':'changed',current:value,target:{...base,color_temp_kelvin:4000}}]};mount.call({},parent,{comparison},scope,row,()=>true,{});const rendered=flatten(parent);assert(rendered.includes('Arbeitslicht: '+wanted+' →'));if(name==='positive')assert(rendered.includes('Ein · 50 % · 4000 K'));});
  test(surface+' ordinary dry Kelvin '+name,()=>assert.equal(dry(value),wanted));
 }
 const rowsStart=raw.indexOf('          const statusLabels=',ordinaryEnd),rowsEnd=raw.indexOf('          out.replaceChildren(description,list)',rowsStart);
 assert(rowsStart>ordinaryEnd&&rowsEnd>rowsStart);
 const ordinary=vm.runInNewContext('(values,list,document)=>{'+raw.slice(ordinaryStart,ordinaryEnd)+raw.slice(rowsStart,rowsEnd)+'}');
 for(const view of ['confirmation','ordinary'])test(surface+' '+view+' distinguishes only colliding brightness percentages',()=>{
  const light=(brightness,color_temp_kelvin=3000)=>({...base,brightness,color_temp_kelvin});
  for(const [current,target,want] of [
   [light(127),light(128),'49,8\u00a0% · 3000 K → Ein · 50,2\u00a0% · 3000 K'],
   [light(128),light(127,2700),'50,2\u00a0% · 3000 K → Ein · 49,8\u00a0% · 2700 K'],
   [light(254),light(255),'99,6\u00a0% · 3000 K → Ein · 100\u00a0% · 3000 K'],
   [light(128),light(128),'50 % · 3000 K → Ein · 50 % · 3000 K'],
   [light(128),light(128,2700),'50 % · 3000 K → Ein · 50 % · 2700 K'],
   [light(126),light(128),'49 % · 3000 K → Ein · 50 % · 3000 K']
  ]){
   const same=current.brightness===target.brightness&&current.color_temp_kelvin===target.color_temp_kelvin;
   const comparison={...scope,rows:[{entity:'light.one',name:'Leselicht',status:same?'unchanged':'changed',current,target}]};
   const parent=new N('div');parent.ownerDocument=doc;
   if(view==='confirmation')mount.call({},parent,{comparison},scope,row,()=>true,{});
   else ordinary(comparison,parent,doc);
   const items=node=>node.tag==='li'?[node.textContent]:node.children.flatMap(items);
   assert.deepEqual(items(parent),['Leselicht: Ein · '+want+' · '+(same?'Entspricht dem Ziel':'Weicht vom Ziel ab')]);
  }
 });
}

for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['App','../pilotsuite/web/app-panel/zone-v27.js']]){
 const raw=fs.readFileSync(path.join(__dirname,file),'utf8');
 const a=raw.indexOf('  workspaceHistoryAuthority(seq){'),b=raw.indexOf('  prepareBrainPassiveMediaOriginal(',a),
  c=raw.indexOf('  mountAtmosphereScenePreview('),d=raw.indexOf('  beginSceneAftercheckFlow(',c);
 assert(a>=0&&b>a&&c>b&&d>c);
 const methods=vm.runInNewContext('class Panel{'+raw.slice(a,b)+raw.slice(c,d)+'};Panel.prototype');
 for(const selected of ['work','rain_atmosphere'])for(const admin of [true,false])for(const mode of ['none','transport','malformed','extra','wrong','outer','stale','matched']){
  test(surface+' explicit '+selected+' '+(admin?'admin':'reader')+' '+mode+' status and unchanged dry scope',async()=>{
   let slot,opens=0,release,invalidated,watchCount=0;const calls=[],root={};
   const doc={hidden:false,visibilityState:'visible',createElement(tag){return {tag,children:[],dataset:{},isConnected:true,textContent:'',disabled:false,attributes:{},
     append(...nodes){this.children.push(...nodes);},setAttribute(key,value){this.attributes[key]=value;},removeAttribute(key){delete this.attributes[key];},getRootNode(){return root;}};},
     addEventListener(){},removeEventListener(){},defaultView:{addEventListener(){},removeEventListener(){}}};
   const anchor='binary_sensor.demo_zone',entity='scene.demo',revision='a'.repeat(64),name='Originalszene',connection={connected:true,addEventListener(){},removeEventListener(){}};
   const section={ownerDocument:doc,hidden:false,insertBefore(node){slot=node;}};
   const row={entity,revision,name,targets:1},offer={basis:'explicit_selected_zone_intent',intent:selected,status:'no_suggestion'},
     matched={basis:offer.basis,intent:selected,status:'matched',name,preview:{anchor,entity,revision,type:'pilotsuite_single_action/scene_difference'}};
   const card={isConnected:true,psOpenDrySceneComparison(gate,complete){
     opens++;assert.equal(gate(),true);complete([],null,gate);return 'opened';
   }};
   let witnessCurrent=true;
   const shared={captureRegistryWitness(){watchCount++;return {ready:Promise.resolve(true),current:()=>witnessCurrent};},onInvalidate(fn){invalidated=fn;return ()=>{};}};
   const panel=Object.assign({isConnected:true,offline:false,ownerDocument:doc,anchor,room:null,seq:7,dataset:surface==='App'?{pilotAppShell:'true'}:{},
    historyScopeGeneration:0,nativeZoneMenuRegistry:0,ha:{connection,user:{id:'fixture',is_admin:admin},entities:{},panelContract:{legacy:false}},
    call(op,args){calls.push([op,args]);assert.equal(op,'workspace');assert.deepEqual({...args},{anchor,include_intent_preview:selected});
     if(mode==='transport')return Promise.reject(Error('fixture transport'));
     if(mode==='stale')return new Promise(ok=>release=()=>ok({intent_preview:offer}));
     if(mode==='outer')return Promise.resolve({intent_preview:offer,anchor:'binary_sensor.foreign'});
     return Promise.resolve({intent_preview:mode==='none'?offer:mode==='malformed'?null:mode==='extra'?{...offer,preview:{}}:
      mode==='wrong'?{...offer,intent:selected==='work'?'rain_atmosphere':'work'}:matched});
    }},Object.fromEntries(Object.getOwnPropertyNames(methods).filter(k=>k!=='constructor').map(k=>[k,methods[k]])));
   panel.mountAtmosphereScenePreview(anchor,7,section,{},[row],new Map([[entity,card]]),panel.brainOriginalAuthority(7),shared);
   await new Promise(setImmediate);
   const button=slot.children[selected==='work'?2:1];button.onclick();await new Promise(setImmediate);
   if(mode==='stale'){
    assert.equal(typeof release,'function');
    if(surface==='App'){witnessCurrent=false;invalidated();witnessCurrent=true;}
    else{panel.historyScopeGeneration++;slot.syncDryComparison();panel.historyScopeGeneration--;}
    release();
   }
   await new Promise(setImmediate);
   assert.equal(calls.length,1);assert.equal(watchCount,surface==='App'?1:0);
   assert.equal(opens,mode==='matched'?1:0);
   const status=slot.children[3].textContent;
   if(mode==='none'){
    const subject=selected==='work'?'Arbeits-Szene':'Regen-Atmosphäre',label=selected==='work'?'PilotSuite Absicht Arbeit':'PilotSuite Atmosphäre Regen';
    assert.equal(status,'Keine eindeutig zugeordnete '+subject+' verfügbar. '+(admin?'Prüfe, ob in dieser Zone genau eine passende Originalszene mit dem Label „'+label+'“ zugeordnet ist. ':'')+'Bitte erneut prüfen. Es wird nichts gestartet.');
   }else if(mode==='stale'){
    assert.equal(status,'Atmosphäre- oder Absichtszuordnung nicht mehr bestätigt. Zone bei Bedarf erneut öffnen. Es wird nichts gestartet.');
    assert.equal(button.disabled,true);
   }else if(mode==='matched'){
    const basis=selected==='work'?'Arbeit ausdrücklich gewählt. ':'Regen-Atmosphäre ausdrücklich gewählt. Kein Wetterbezug erforderlich. ';
    assert.equal(status,basis+name+' · Nur Soll-Ist-Abgleich geöffnet. Es wird nichts gestartet.');
   }else{
    assert.equal(status,'Absichtszuordnung derzeit nicht bestätigt. Bitte erneut prüfen. Es wird nichts gestartet.');
    assert.doesNotMatch(status,/Originalszene|Label|zugeordnet ist/);
   }
   assert.equal(button.disabled,mode==='stale');assert.equal(button.attributes['aria-disabled'],undefined);
  });
 }
}

for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['packaged App mirror','../pilotsuite/web/app-panel/zone-v27.js']]){
 const text=fs.readFileSync(path.join(__dirname,file),'utf8'),start=text.indexOf('  mountSceneOverlapReview('),end=text.indexOf('  mountVacuum(',start);
 assert(start>=0&&end>start);assert(text.includes('this.sceneOverlapActive?.sync();'),'existing actual hass setter synchronizes the overlap');
 for(const mode of ['healthy','off','unavailable','missing','foreign','restored','assumed','replacement','held off','held missing','held foreign','held replacement','initial off','initial absent','held appeared','held observed map ABA','held same-map initial off','held same-row observed ABA','held same-map initially absent','mounted same-map missing','mounted same-row ABA','inherited','accessor','mixed','owning App']){
  test(surface+' saved-scene overlap exact current rule State '+mode,async()=>{
   let doc;const timers=new Map(),calls=[],connection=new EventTarget();
   connection.connected=true;
   class N{constructor(tag){this.tag=tag;this.children=[];this.isConnected=true;this.hidden=false;this.disabled=false;this._text='';this.ownerDocument=doc;}
    set textContent(value){this._text=String(value);this.children=[];}get textContent(){return this._text;}
    append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
    replaceChildren(...nodes){this._text='';this.children=[];this.append(...nodes);}
    setAttribute(){}remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);this.isConnected=false;}
   }
   doc=Object.assign(new EventTarget(),{hidden:false,visibilityState:'visible',createElement:t=>new N(t)});
   const mount=vm.runInNewContext('({'+text.slice(start,end)+'}).mountSceneOverlapReview',{
    setTimeout(fn,ms){assert.equal(ms,15000);const id=Symbol();timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id)});
   const scope={anchor:'binary_sensor.demo',entity:'scene.demo',revision:'a'.repeat(64)},light='light.demo',rule='automation.demo',other='automation.other',token='b'.repeat(64);
   const known={entity_id:rule,state:'on',attributes:{id:'demo'}};
   const states={[scope.entity]:{entity_id:scope.entity,state:'unknown',attributes:{}},[light]:{entity_id:light,state:'on',attributes:{}},[rule]:known};
   if(['initial absent','held appeared'].includes(mode))delete states[rule];
   if(['initial off','held same-map initial off'].includes(mode))states[rule]={...known,state:'off'};
   if(mode==='held same-map initially absent')delete states[rule];
   let accessorReads=0;
   if(mode==='inherited'){delete states[rule];Object.setPrototypeOf(states,{[rule]:known});}
   if(mode==='accessor')Object.defineProperty(states,rule,{configurable:true,get(){accessorReads++;return known;}});
   const parent=new N('section');let release,allowed=true;
   const panel={dataset:mode==='owning App'?{pilotAppShell:'true'}:{},ownerDocument:doc,ha:{user:{id:'fixture',is_admin:true},connection,entities:{},states},
    call(op,args){calls.push([op,{...args}]);return new Promise(ok=>release=ok);}};
   const values={overlap_revision:token,rows:[{entity:light,name:'Fixture light',target:{state:'off'}}]};
   const dispose=mount.call(panel,parent,scope,values,()=>allowed);
   if(mode==='owning App'){assert.equal(dispose,null);assert.equal(calls.length,0);assert.equal(parent.children.length,0);return;}
   const [button,status]=parent.children;
   const expected=[['scene_difference',{...scope,overlap_revision:token}]],row={entity:light,rule,rule_name:'Fixture Rule',direction:'on'};
   const result={entity:scope.entity,revision:scope.revision,overlap_review:{revision:token,coverage:'literal_zone_rules_only',truncated:false,rows:mode==='mixed'?[row,{...row,rule:other,rule_name:'Second Rule'}]:[row]}};
   const visible=()=>status.hidden?'':[status.textContent,...status.children.flatMap(function flatten(n){return [n.textContent,...n.children.flatMap(flatten)];})].join(' ');
   const put=(value)=>{
    const next={...panel.ha.states};if(value===null)delete next[rule];else next[rule]=value;
    panel.ha={...panel.ha,states:next};panel.sceneOverlapActive?.sync();
   };
   const mutation=kind=>kind==='missing'?null:kind==='off'?{...known,state:'off'}:kind==='unavailable'?{...known,state:'unavailable'}:
     kind==='foreign'?{...known,entity_id:'automation.foreign'}:kind==='restored'?{...known,attributes:{restored:true}}:
     kind==='assumed'?{...known,attributes:{assumed_state:true}}:{...known};
   try{
    const pending=button.onclick();assert.deepEqual(calls,expected);
    const uncertainPending=['held observed map ABA','held same-map initial off','held same-row observed ABA','held same-map initially absent'].includes(mode);
    if(mode.startsWith('held ')&&!uncertainPending)put(mode==='held appeared'?known:mutation(mode.slice(5)));
    if(mode==='held observed map ABA'){put(mutation('off'));put(known);}
    if(mode==='held same-map initial off'){states[rule]=known;panel.sceneOverlapActive?.sync();}
    if(mode==='held same-row observed ABA'){known.state='off';panel.sceneOverlapActive?.sync();known.state='on';panel.sceneOverlapActive?.sync();}
    if(mode==='held same-map initially absent'){states[rule]=known;panel.sceneOverlapActive?.sync();}
    if(mode==='healthy'){panel.ha={...panel.ha,states:{...states,'sensor.unrelated':{state:'42'}}};panel.sceneOverlapActive?.sync();}
    release(result);await pending;
    const rejected=mode.startsWith('held ')&&!uncertainPending||['initial off','inherited','accessor'].includes(mode);
    if(rejected){
     assert.doesNotMatch(visible(),/Fixture Rule/,'conflicting initial/current matched rule must not paint');
     if(mode!=='accessor'&&mode!=='inherited')put(known);
     assert.doesNotMatch(visible(),/Fixture Rule/,'restoring the old rule does not revive the settled reply');
     assert.equal(accessorReads,0);
    }else{
     assert.match(visible(),/Fixture light: Fixture Rule → Ein/);
     // No pre-read immutable per-rule witness is available. The backend
     // provides only at-read evidence; even equal local references cannot
     // establish continuity over a pending mutable map or State ABA.
     assert.match(visible(),/Bei der Prüfung.*aktueller HA-Regelstatus nicht bestätigt/);
     assert.doesNotMatch(visible(),/^Konfigurierte Gegenrichtung, Zeitpunkt\/Bedingungen nicht geprüft/);
     if(mode==='healthy'){
      panel.ha={...panel.ha,states:{...panel.ha.states,'sensor.unrelated':{state:'43'}}};panel.sceneOverlapActive?.sync();
      assert.match(visible(),/Fixture Rule/,'unrelated state update must not retire');
     }else{
      if(mode==='mounted same-map missing'){delete panel.ha.states[rule];panel.sceneOverlapActive?.sync();}
      else if(mode==='mounted same-row ABA'){known.state='off';panel.sceneOverlapActive?.sync();known.state='on';panel.sceneOverlapActive?.sync();}
      else put(mode==='initial absent'?known:mode==='mixed'||uncertainPending?mutation('off'):mutation(mode));
      assert.doesNotMatch(visible(),/Fixture Rule/,'observed loss retires the rendered review');
      put(known);assert.doesNotMatch(visible(),/Fixture Rule/,'same old State does not revive');
      assert.deepEqual(calls,expected);
      const again=button.onclick();assert.equal(calls.length,2);release({ ...result,overlap_review:{...result.overlap_review,rows:[row]}});await again;
      assert.match(visible(),/Fixture Rule/,'fresh deliberate read-time review still works');
      assert.match(visible(),/Bei der Prüfung.*aktueller HA-Regelstatus nicht bestätigt/);
     }
    }
    assert.equal(calls.length,rejected||mode==='healthy'?1:2);
   }finally{dispose?.();}
   assert.equal(timers.size,0);assert.equal(panel.sceneOverlapActive,null);
  });
 }
}
