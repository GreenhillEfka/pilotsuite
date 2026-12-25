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
 const raw=fs.readFileSync(path.join(__dirname,file),'utf8'),start=raw.indexOf('  mountScenePreviewComparison('),end=raw.indexOf('  mountScene(',start),ordinaryStart=raw.indexOf('      const describe=value=>{',end),ordinaryEnd=raw.indexOf("      diff.addEventListener('toggle'",ordinaryStart);assert(start>=0&&end>start&&ordinaryStart>end&&ordinaryEnd>ordinaryStart);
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
}
