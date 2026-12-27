'use strict';
// Actual source excerpts, CSS-box arithmetic and local fake DOM/clock only.
// This is not a browser, HA, physical layout, or a permission test.
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.resolve(__dirname,p),'utf8');
const native='../../custom_components/pilotsuite_single_action/';
const app='../pilotsuite/web/app-panel/';
const block=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i,a);return s.slice(i,j);};
const rule=(s,selector)=>{const i=s.indexOf(selector+'{');assert(i>=0,selector);return Object.fromEntries(s.slice(i+selector.length+1,s.indexOf('}',i)).split(';').filter(v=>v.includes(':')).map(v=>{const j=v.indexOf(':');return [v.slice(0,j),v.slice(j+1)];}));};
const normalize=x=>JSON.parse(JSON.stringify(x));
function vertical(box,root,h){
 const px=s=>{let m=s.match(/^([\d.]+)(px|rem)?$/);assert(m,s);return +m[1]*(m[2]==='rem'?root:1);};
 const fields=box.inset.split(' ');let bottom;
 if(box.inset==='auto auto 0 50%')bottom=0;
 else if(box.inset==='auto auto calc(50% + 21px) 50%')bottom=h/2+21;
 else if(box.inset==='auto auto 80% 50%')bottom=.8*h;
 else assert.fail('unexpected badge/caption vertical inset: '+box.inset);
 const pad=(box.padding||'0').split(' ')[0],border=box.border?px(box.border.split(' ')[0]):0,ht=px(box['font-size'])*+box['line-height']+2*px(pad)+2*border;
 const transform=box.transform,delta=transform==='translateX(-50%)'?0:+transform.match(/translate\(-50%,(\d+)%\)/)[1]*ht/100;
 return {top:h-bottom-ht+delta,bottom:h-bottom+delta,height:ht};
}
function geometryHarness(s){
 const helpers=block(s,'function brainTraceDirection(','function brainPerspective(')+block(s,'function brainEdgePairs(','class BrainScene');
 const painter=block(s,'    const byKey=!this.scope?.spatialOverview','    if(this.manualEdges?.length');
 const fake=name=>({localName:name,attributes:{},style:{},children:[],setAttribute(k,v){this.attributes[k]=String(v);},getAttribute(k){return this.attributes[k]??null;},replaceChildren(){this.children=[];},append(...nodes){this.children.push(...nodes);},remove(){this.removed=true;}});
 const scene={scope:{spatialOverview:false},svg:{insertBefore(){}},layer:{},manualEdges:[],semanticGraph:null};
 const run=new Function('svgObject','scene','spheres',helpers+'return (function(){'+painter+'}).call(scene);');
 const a='sensor.a',b='automation.b',nodes=(x,y)=>[{button:{dataset:{brainKey:a}},x:20,y:20,r:7},{button:{dataset:{brainKey:b}},x,y,r:7}];
 const render=(x,y,proof,spatialOverview=false)=>{scene.scope.spatialOverview=spatialOverview;scene.semanticGraph={links:[[a,b]],proof};run(fake,scene,nodes(x,y));return scene.graphEdges?.children??[];};
 return {a,b,render,scene};
}
for(const [surface,brainPath,scenePath] of [['Native',native+'native_brain.js',native+'shared_brain_scene.js'],['App',app+'brain-v7.js',app+'brain-scene-v5.js']]){
 const s=read(brainPath),sceneSource=read(scenePath);
 test(surface+' P1 existing rule caption and live number share one nonoverlapping footprint at both widths',()=>{
  const badge=rule(s,'.brain-live-path-number'),caption=rule(s,'.brain-rule-node-caption');
  // The predecessor overlays 42% of the badge on the same caption. Moving
  // the badge fully above the marker would instead reach the prior row.
  const old=vertical({...badge,inset:'auto auto 0 50%',transform:'translate(-50%,42%)'},16,44),cap=vertical(caption,16,44);
  assert(Math.abs((Math.min(old.bottom,cap.bottom)-Math.max(old.top,cap.top))/old.height-.42)<1e-8);
  const adjacent=68.64,upperTop=-(21+old.height),previousCaptionBottom=-adjacent+22+cap.height;
  assert(upperTop<previousCaptionBottom,'naive upper badge crosses neighboring nominal 78px row');
  const combined=rule(s,'.brain-rule-node-caption:has(>.brain-live-path-number)'),inline=rule(s,'.brain-rule-node-caption>.brain-live-path-number');
  assert.equal(combined.display,'flex');assert.equal(combined['align-items'],'center');assert.equal(inline.position,'static');assert.equal(inline.transform,'none');
  assert.equal(inline['font-size'],'inherit');assert.equal(inline['line-height'],'inherit');assert.equal(inline.padding,'0 .18rem');assert.equal(inline.border,'0');assert.equal(inline['max-width'],'60%');assert.equal(inline['box-sizing'],'border-box');
  assert.equal(inline['pointer-events'],'none');
  // Source arithmetic: preserve the old maximum width and exact one-line
  // height, reserve at least 40% minus gap for the original label. This does
  // not claim screenshots or pixel-level readability at arbitrary rotation.
  for(const [width,root] of [[320,16],[1280,16],[320,20],[1280,20]]){
   const max=width<=600?84:Math.max(64,Math.min(width*.12,145)),font=root*(width<=600?.64:.68),line=1.2*font;
   const nameLeft=max*.40-root*.22;
   assert(nameLeft>=29,'caption keeps a bounded visible label prefix '+width+' root='+root);
   const badgeLine=inline['line-height']==='inherit'?line:Number(inline['line-height'])*font;
   const padY=Number(inline.padding.split(' ')[0]),edge=Number(inline.border);
   assert.equal(Math.max(line,badgeLine+2*padY+2*edge)+2*root*.1,line+2*root*.1,'badge inherits same single-line footprint');
  }
  // Exercise actual path list→rule badge binding, not just style text.
  const paint=block(s,'    for(const [key,node] of visibleRules){','    const qualifiedSteps=new Map();');
  const exec=new Function('visibleRules','mapped','elem',paint);const make=()=>({children:[],prepend(v){this.children.unshift(v);},append(v){this.children.push(v);},setAttribute(){},remove(){}});
  const label=make(),marker=make();marker.children=[label];marker.querySelector=q=>q==='.brain-rule-node-caption'?label:marker.children.find(c=>c.kind==='brain-live-path-number')??label.children.find(c=>c.kind==='brain-live-path-number');
  const elem=(tag,kind,textContent)=>Object.assign(make(),{tag,kind,textContent});
  exec(new Map([['automation.a',marker]]),new Map([['automation.a',[2,1]]]),elem);assert.equal(label.children.length,1);assert.equal(label.children[0].textContent,'1/2');assert.equal(marker.children.length,1,'no separate overlapping badge');
  exec(new Map([['automation.a',marker]]),new Map([['automation.a',[3]]]),elem);assert.equal(label.children.length,1);assert.equal(label.children[0].textContent,'3');
  const compact=make();compact.querySelector=()=>null;exec(new Map([['automation.b',compact]]),new Map([['automation.b',[1]]]),elem);assert.equal(compact.children[0].textContent,'1','no-caption control keeps existing number');
  assert.match(s,/caption\.append\(elem\('span','brain-rule-node-caption-label',node\.pathLabel\|\|node\.label\)\)/);
 });
 test(surface+' retired rule keeps the same constrained caption label after its active number is removed',()=>{
  // The actual badge lifecycle removes only the badge. A direct label span
  // must still be a shrinkable flex item without that transient sibling.
  const text='Sichtbare Laufregel',label={kind:'brain-rule-node-caption-label',textContent:text};
  const caption={children:[label],prepend(v){this.children.unshift(v);}};
  const marker={querySelector:q=>q==='.brain-rule-node-caption'?caption:caption.children.find(c=>c.kind==='brain-live-path-number')};
  const elem=(tag,kind,textContent)=>({tag,kind,textContent,setAttribute(){},remove(){caption.children.splice(caption.children.indexOf(this),1);}});
  const paint=block(s,'    for(const [key,node] of visibleRules){','    const qualifiedSteps=new Map();');
  const paintBadge=new Function('visibleRules','mapped','elem',paint),visible=new Map([['automation.a',marker]]);
  paintBadge(visible,new Map([['automation.a',[1]]]),elem);
  assert.deepEqual(caption.children.map(x=>x.kind),['brain-live-path-number','brain-rule-node-caption-label']);
  paintBadge(visible,new Map(),elem);
  assert.equal(caption.children.length,1);assert.equal(caption.children[0],label);assert.equal(label.textContent,text);
  const flex=rule(s,'.brain-rule-node-caption:has(>.brain-rule-node-caption-label),.brain-rule-node-caption:has(>.brain-live-path-number)');
  const child=rule(s,'.brain-rule-node-caption>.brain-rule-node-caption-label');
  assert.equal(flex.display,'flex');assert.equal(flex['align-items'],'center');
  assert.equal(child['min-width'],'0');assert.equal(child.overflow,'hidden');
  assert.equal(child['text-overflow'],'ellipsis');assert.equal(child['white-space'],'nowrap');
  // Keep the existing 84px mobile cap and one-line height. A long label
  // must shrink within that cap, not rely on its parent clipping its box.
  assert.match(s,/@media\(max-width:600px\)\{\.brain-rule-node-caption\{max-width:84px;font-size:\.64rem\}\}/);
  const cap=rule(s,'.brain-rule-node-caption');assert.equal(cap.width,'max-content');
  assert.equal(cap['max-width'],'clamp(64px,12vw,145px)');assert.equal(cap['line-height'],'1.2');
  // Nothing here changes the actual browser oracle, full accessible name,
  // exact path numbering, stage/caption clip, or marker hit target.
 });
 test(surface+' P1 collapsed semantic edge is not a rendered path; rotation recovers same proof class',()=>{
  const x=geometryHarness(sceneSource),pair=[x.a,x.b];
  for(const [proof,klass] of [[{running:[pair]},'brain-running-path'],[{pairs:[pair],live:true},'brain-verified-edge brain-verified-live'],[{activeTimers:[pair]},'brain-timer-active'],[{configuration:[pair]},'brain-rule-association'],[{},'brain-configured-edge']]){
   const close=x.render(24,20,proof);assert.equal(close.length,0,'no geometry when <5: '+klass);
   const far=x.render(80,60,proof);assert.equal(far.length,1);assert.equal(far[0].attributes.class,klass);assert.match(far[0].attributes.d,/^M.+ L/);
   assert.deepEqual([far[0].attributes['data-brain-edge-from'],far[0].attributes['data-brain-edge-to']],pair);
   assert.equal(x.render(Infinity,20,proof).length,0,'invalid geometry is never counted');
   assert.equal(x.render(24,20,proof).length,0,'rotation collapses without erasing logical proof');
  }
  const active=x.render(25,20,{running:[pair]});assert.equal(active.length,1,'5px attested neutral connector remains');assert.match(active[0].attributes.d,/^M20 20 L25 20$/);
 });
 test(surface+' P1 logical configured count stays distinct from camera geometry, even at zero',()=>{
  const helper=block(s,'function brainCoverageLinkSummary(','function brainCurrentOutputStep(');
  const text=new Function(helper+'return brainCoverageLinkSummary;')();
  assert.equal(text(3,8,0),'3 bekannte konfigurierte Verbindungen · 0 in dieser Perspektive eingezeichnet · 8 weitere bekannte Verbindungen dieser Entitäten in anderen Ausschnitten.');
  assert.equal(text(3,8,2),'3 bekannte konfigurierte Verbindungen · 2 in dieser Perspektive eingezeichnet · 8 weitere bekannte Verbindungen dieser Entitäten in anderen Ausschnitten.');
  assert.match(text(3,8,null),/^3 bekannte konfigurierte Verbindungen · Zeichnung nicht verfügbar · 8 weitere/);
  assert.match(text(3,8,4),/Zeichnung nicht verfügbar/);
  const start='renderer.onHitGeometryChanged=';assert.equal(s.split(start).length,2);
  const assignment=block(s,start,'        renderer.closeInlineDetail=');
  assert.match(s,/if\(inMap\)\{\s*if\(!mapped\.has\(path\.rule\)\)/,'logical active badge preserved');
  assert.match(s,/belegten Pfade bleiben in der Liste/);
  // In actual legend code, empty paths do not count as a drawn visual example.
  const refresh=block(s,'  const refreshLegend=()=>{','  legendHelp.addEventListener');
  const item=k=>({dataset:{legendKind:k},hidden:false}),active=item('active-path'),configured=item('configured'),pulse=item('pulse'),status={hidden:false};
  const attrs=Object.fromEntries([['.active',[{localName:'path',getAttribute:()=>''}]],['.configured',[{localName:'path',getAttribute:()=> 'M0 0 L6 0'}]],['.pulse',[{localName:'circle'}]]]);
  // The actual renderer geometry callback must update this real legend
  // implementation, rather than manually calling refreshLegend in the test.
  const bind=source=>new Function('legendRows','svg','regions','zone','legendHelp','legendStatus','mapActions','scene','mapFailed','stage','brainCoverageLinkSummary',
   'checkHitChoice','presenceArrival','nativeQuickPeek','quickPinned','quickOwner','syncQuickPeek',
   refresh+'const renderer={};'+source+'return renderer.onHitGeometryChanged;');
  const calls=[],note={dataset:{brainCoverageKnown:'3',brainCoverageOther:'8'},textContent:''},svg={querySelectorAll:s=>s==='.brain-rule-association'?attrs['.configured']:attrs[s],querySelector:s=>attrs[s]?.[0]};
  const stage={hidden:false};
  const args=[[{selector:'.active',item:active},{selector:'.configured',item:configured},{selector:'.pulse',item:pulse}],svg,{}, {},{open:false},status,
   {querySelector:selector=>{assert.equal(selector,'[data-brain-coverage-known]');calls.push('legend');return note;}},{},false,stage,text];
  const run=(source,nativePeek,pinned,owner)=>{
   calls.length=0;
   const callback=bind(source)(...args,()=>calls.push('hit'),{prune:()=>calls.push('prune')},nativePeek,pinned,owner,()=>calls.push('peek'));
   assert.equal(typeof callback,'function');callback();
   assert.deepEqual(calls,['hit','prune','legend',...(nativePeek&&!pinned&&owner?['peek']:[])],'renderer must refresh the legend exactly once after cue pruning');
  };
  run(assignment,false,false,null);assert.equal(active.hidden,true);assert.equal(configured.hidden,false);assert.equal(pulse.hidden,false);assert.match(note.textContent,/1 in dieser Perspektive/);
  attrs['.configured']=[];run(assignment,true,false,{});assert.equal(configured.hidden,true);assert.equal(note.textContent,text(3,8,0));assert.equal(status.hidden,true,'valid pulse not hidden');
  stage.hidden=true;run(assignment,true,true,{});assert.equal(note.textContent,text(3,8,null),'hidden projection is unavailable, not zero');
  stage.hidden=false;run(assignment,true,false,null);assert.equal(note.textContent,text(3,8,0));
  assert.throws(()=>run('renderer.onHitGeometryChanged=()=>{checkHitChoice();presenceArrival.prune();};',false,false,null),/renderer must refresh the legend exactly once after cue pruning/);
  assert.throws(()=>run('renderer.onHitGeometryChanged=()=>{checkHitChoice();refreshLegend();presenceArrival.prune();};',false,false,null),/renderer must refresh the legend exactly once after cue pruning/);
 });
 test(surface+' P2 arrival is bounded, canceled on hiding/reduced motion and never replayed by preference change',()=>{
  const helper=block(s,'function brainPresenceArrivalPulse(','function brainCoverageLinkSummary(');
  let now=0,id=0,callbacks=new Map(),listener=null;const motion={matches:true,addEventListener(type,fn){assert.equal(type,'change');listener=fn;},removeEventListener(type,fn){assert.equal(listener,fn);listener=null;}};
  const doc={hidden:false,visibilityState:'visible',defaultView:{matchMedia:q=>(assert.match(q,/prefers-reduced-motion/),motion),setTimeout(fn,delay){callbacks.set(++id,{fn,at:now+delay});return id;},clearTimeout(i){callbacks.delete(i);}}};
  const pin=()=>({isConnected:true,dataset:{zonePresence:'on'},hidden:false,attrs:new Set(),closest(selector){assert.equal(selector,'[hidden]');return this.hidden?this:null;},toggleAttribute(k,v){if(v)this.attrs.add(k);else this.attrs.delete(k);}});
  const has=p=>p.attrs.has('data-presence-arrival'),tick=n=>{now+=n;for(const [i,t] of [...callbacks])if(t.at<=now){callbacks.delete(i);t.fn();}};
  const make=new Function(helper+'return brainPresenceArrivalPulse;')(),cue=make(doc,()=>true),a=pin(),b=pin();
  cue.update(a,'unknown','on');assert(!has(a));cue.update(a,'off','on');assert(has(a));assert.equal(callbacks.size,1);tick(999);assert(has(a));tick(1);assert(!has(a));assert.equal(callbacks.size,0);
  cue.update(a,'off','on');cue.update(b,'off','on');assert(has(a)&&has(b));motion.matches=false;listener();assert(!has(a)&&!has(b));assert.equal(callbacks.size,0);
  cue.update(a,'off','on');assert(!has(a));motion.matches=true;listener();assert(!has(a));assert.equal(callbacks.size,0);
  cue.update(a,'off','on');assert(has(a));cue.update(a,'on','unknown');assert(!has(a));assert.equal(callbacks.size,0);
  a.hidden=true;cue.update(a,'off','on');assert(!has(a));a.hidden=false;doc.hidden=true;cue.update(a,'off','on');assert(!has(a));doc.hidden=false;
  cue.update(a,'off','on');cue.clear();assert(!has(a));assert.equal(callbacks.size,0);cue.update(a,'off','on');cue.dispose();assert(!has(a));assert.equal(callbacks.size,0);assert.equal(listener,null);
  const refresh=block(s,'  function refreshOverviewPresence(){','  function timerActive(');assert.match(refresh,/presenceArrival\.update\(entry\.pin,was,state\)/);assert.match(refresh,/scene\?\.setZonePresence\(key,state\)/);
  assert.match(s,/presenceArrival\.clear\(\);[^\n]*withdrawDenseCoverage/);assert.match(s,/clearPulses\(\);presenceArrival\.clear\(\);inventoryValues/);assert.match(s,/presenceArrival\.dispose\(\)/);
 });
}


test('dense browser QA helper independently requires exact projected directed set and logical count',async()=>{
 const {assertDenseRelationGeometry}=require('../../scripts/brain_projection_geometry_assert.cjs');
 const pairs=[['sensor.a','automation.rule'],['sensor.b','automation.rule'],['automation.rule','light.c']];
 const pins=[['sensor.a',1,1],['sensor.b',23,20],['automation.rule',20,20],['light.c',60,30]];
 const drawn=[{pair:pairs[0],d:'M1 1 L20 20'},{pair:pairs[2],d:'M20 20 L60 30'}];
 const check=(frame,logical=pairs,note='3 bekannte konfigurierte Verbindungen · 2 in dieser Perspektive eingezeichnet · 8 weitere')=>assertDenseRelationGeometry({locator:sel=>sel.includes('relation-list')?{evaluateAll:async()=>logical}:{textContent:async()=>note}},{evaluate:async()=>frame});
 assert.deepEqual(await check({pins,drawn}),{known:3,painted:2,other:8});
 await assert.rejects(check({pins,drawn:[drawn[0]]}),/displayed projected count/);
 await assert.rejects(check({pins,drawn:[drawn[0],{pair:pairs[1],d:'M23 20 L20 20'}]}),/exact drawn pair/);
 await assert.rejects(check({pins,drawn:[drawn[0],drawn[0]]}),/exact drawn pair/);
 await assert.rejects(check({pins,drawn:[drawn[0],{pair:pairs[2],d:'M20 20 L61 30'}]}),/geometry corresponds/);
 await assert.rejects(check({pins,drawn},pairs.slice(0,2)),/exact logical configured roster/);
 await assert.rejects(check({pins:pins.map(([id,x,y])=>[id,id==='sensor.b'?25:x,y]),drawn}),/too near the projection threshold/);
});

for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/native_brain.js'],['App mirror','../pilotsuite/web/app-panel/brain-v7.js']]){
 const s=read(file),helper='input_boolean.fixture_manual',output='light.fixture_output',other='light.other_output';
 const begin=s.includes('    const manualState=id=>')?'    const manualState=id=>':'    if(manual){\n      const state=psManualValue';
 const body=block(s,begin,'    refreshOverviewPresence();');
 const strict=block(s,'function brainStrictPathState(','function brainPathInstant(');
 const manualValue=block(s,'function psManualValue(','// END SHARED ENTITY GLYPHS');
 const make=(entity_id,state='on',attributes={})=>({entity_id,state,attributes});
 const run=(states,{coverage=false,connected=true}={})=>{
  const caption={textContent:''},pin={dataset:{brainKey:helper},title:'',aria:null,setAttribute(k,v){if(k==='aria-label')this.aria=v;},querySelector:()=>caption};
  const manualStatus={hidden:true,isConnected:connected,textContent:''},edges=[],auto={proof:'exact current automatic path'};
  const scene={setManualEdges:pairs=>edges.push(normalize(pairs)),semanticGraph:auto};
  const manual={helper,projection:{helper},targets:new Set([output])},stage={hasAttribute:key=>key==='data-brain-coverage-map'&&coverage};
  const currentNodes=[{key:output},{key:other}],regions={querySelectorAll:()=>[pin]};
  const setHidden=(node,value)=>{node.hidden=value};
  new Function('states','manual','stage','manualStatus','currentNodes','regions','scene','setHidden',strict+manualValue+body)(states,manual,stage,manualStatus,currentNodes,regions,scene,setHidden);
  assert.equal(scene.semanticGraph,auto,'manual presentation never changes automatic proof');
  assert.equal(pin.aria,pin.title);assert.equal(caption.textContent,pin.title);assert.equal(edges.length,1);
  return {label:pin.title,hidden:manualStatus.hidden,text:manualStatus.textContent,pairs:edges[0]};
 };
 test(surface+' exact current manual on/off distinct from unchanged automatic proof and noncausal wording',()=>{
  const base={[helper]:make(helper),[output]:make(output),[other]:make(other)};
  assert.deepEqual(run(base),{label:'Manueller Modus · Ein',hidden:false,text:'Manueller Modus · 1 zugeordnete Leuchte(n) an. Kein Nachweis, wodurch sie eingeschaltet wurden.',pairs:[[helper,output]]});
  assert.deepEqual(run({...base,[helper]:make(helper,'off')}),{label:'Manueller Modus · Aus',hidden:true,text:'',pairs:[]});
  assert.deepEqual(run({...base,[output]:make(output,'off')}),{label:'Manueller Modus · Ein',hidden:true,text:'',pairs:[]});
  assert.deepEqual(run({...base,[helper]:make(helper,'on',{restored:false,assumed_state:false})}).pairs,[[helper,output]]);
  assert.deepEqual(run(base,{coverage:true}).pairs,[]);assert.deepEqual(run(base,{connected:false}).pairs,[]);
 });
 function malformed(id){
  const samples=[
   make('light.foreign'),{state:'on',attributes:{}},{entity_id:id,state:'on'},
   make(id,'on',null),make(id,'on',[]),make(id,'on','not-attributes'),
   make(id,'unknown'),make(id,'unavailable'),
   make(id,'on',{restored:true}),make(id,'on',{restored:null}),make(id,'on',{restored:0}),
   make(id,'on',{assumed_state:true}),make(id,'on',{assumed_state:''}),make(id,'on',{assumed_state:'false'}),
   Object.assign(Object.create({entity_id:id}),{state:'on',attributes:{}}),
   Object.assign(Object.create({state:'on'}),{entity_id:id,attributes:{}}),
   Object.assign(Object.create({attributes:{}}),{entity_id:id,state:'on'}),
   make(id,'on',Object.create({restored:true})),make(id,'on',Object.create({assumed_state:null}))
  ];
  return samples;
 }
 test(surface+' exact helper identity and known State shape must agree with the manual badge and edge',()=>{
  const own={[helper]:make(helper),[output]:make(output)};
  for(const sample of malformed(helper)){
   assert.deepEqual(run({...own,[helper]:sample}),{label:'Manueller Modus · Nicht verfügbar',hidden:true,text:'',pairs:[]});
  }
  const inherited=Object.assign(Object.create({[helper]:make(helper)}),{[output]:make(output)});
  assert.deepEqual(run(inherited),{label:'Manueller Modus · Nicht verfügbar',hidden:true,text:'',pairs:[]});
  assert.deepEqual(run({[output]:make(output)}),{label:'Manueller Modus · Nicht verfügbar',hidden:true,text:'',pairs:[]});
 });
 test(surface+' exact manual target State must not borrow a different identity or imply an action',()=>{
  const own={[helper]:make(helper),[output]:make(output)};
  for(const sample of malformed(output)){
   assert.deepEqual(run({...own,[output]:sample}),{label:'Manueller Modus · Ein',hidden:true,text:'',pairs:[]});
  }
  const inherited=Object.assign(Object.create({[output]:make(output)}),{[helper]:make(helper)});
  assert.deepEqual(run(inherited),{label:'Manueller Modus · Ein',hidden:true,text:'',pairs:[]});
  assert.deepEqual(run({[helper]:make(helper)}),{label:'Manueller Modus · Ein',hidden:true,text:'',pairs:[]});
 });
 test(surface+' manual helper and output own data descriptors never execute accessors or accept synthetic truth',()=>{
  const base={[helper]:make(helper),[output]:make(output)};
  const failures=[];
  for(const id of [helper,output]){
   const expected={label:id===helper?'Manueller Modus · Nicht verfügbar':'Manueller Modus · Ein',hidden:true,text:'',pairs:[]};
   for(const field of ['map','entity_id','state','attributes','restored','assumed_state']){
    for(const throws of [false,true]){
     let reads=0;
     const states={...base,[id]:make(id)};
     const row=states[id],attrs=row.attributes;
     const owner=field==='map'?states:field==='restored'||field==='assumed_state'?attrs:row;
     const property=field==='map'?id:field;
     const result=field==='map'?row:field==='entity_id'?id:field==='state'?'on':field==='attributes'?attrs:false;
     Object.defineProperty(owner,property,{enumerable:true,configurable:true,get(){reads++;if(throws)throw Error('fixture getter must not run');return result;}});
     let observed;
     try{observed=run(states);}catch(error){observed={threw:true};}
     if(reads!==0||JSON.stringify(observed)!==JSON.stringify(expected))failures.push({id,field,throws,reads,observed});
    }
   }
   for(const place of ['map','row','attrs']){
    const states={...base,[id]:make(id)};
    const trap={getOwnPropertyDescriptor(target,key){if(place==='map'&&key!==id)return Reflect.getOwnPropertyDescriptor(target,key);throw Error('inert descriptor failure');}};
    const sample=place==='map'?new Proxy(states,trap):states;
    if(place==='row')states[id]=new Proxy(states[id],trap);
    if(place==='attrs')states[id].attributes=new Proxy(states[id].attributes,trap);
    let observed;
    try{observed=run(sample);}catch{observed={threw:true};}
    if(JSON.stringify(observed)!==JSON.stringify(expected))failures.push({id,place,observed});
   }
  }
  assert.deepEqual(failures,[],'all accessor/descriptor cases must fail closed without evaluation');
  // Existing plain own data, including explicit false flags, still qualifies.
  const valid={[helper]:make(helper,'on',{restored:false,assumed_state:false}),[output]:make(output,'on',{restored:false})};
  assert.deepEqual(run(valid).pairs,[[helper,output]]);
 });

}


test('direct Main Brain primary stage clips overflow without becoming an internally scrollable camera surface',()=>{
 const css=read('../pilotsuite/web/workspace.css'),shell=read('../pilotsuite/web/chat.html');
 const stock=read('../pilotsuite/web/stock-brain.js'),panel=read(app+'brain-v7.js');
 const selector='.ps-stock-brain-renderer>.brain-panel>.brain-figure[data-brain-primary-viewport]';
 // The current direct owner uses the actual existing renderer as its one
 // direct child; this rule must not affect other HA panels or scrolling
 // inside the existing hit chooser/quick-history cards.
 assert.match(shell,/<link rel="stylesheet" href="assets\/workspace\.css">/);
 assert.match(stock,/surface\.className='ps-stock-brain-renderer'/);
 const mount=block(stock,'const mounted=module.mountNativeBrain(surface,','rendererView=surface.firstElementChild;');
 assert.doesNotMatch(mount,/\bembedded\s*:/);
 assert.match(stock,/rendererView\.parentNode!==surface/);
 assert.match(panel,/export function mountNativeBrain\(host, rows, \{[^\n]*embedded=false/);
 assert.match(panel,/const view=elem\('section','brain-galaxy brain-panel'\)/);
 assert.match(panel,/const stage=elem\('div','brain-figure'\);[^\n]*if\(!embedded\)stage\.dataset\.brainPrimaryViewport=''/);
 assert.match(panel,/view\.append\(\.\.\.\(embedded\?\[[^\]]*stage[^\]]*\]:\s*\[[^\]]*stage[^\]]*\]\)\)/);
 assert.match(panel,/host\.replaceChildren\(view\)/);
 assert.deepEqual(rule(css,selector),{overflow:'clip'});
 assert.equal(css.split(selector+'{').length,2);
 assert.doesNotMatch(css,/\.brain-figure\s*\{[^}]*overflow\s*:\s*clip/);
 assert.match(panel,/\.brain-figure\{[^}]*overflow:hidden;touch-action:none/);
 assert.match(panel,/\.brain-anatomy-underlay\{position:absolute;inset:0;width:100%;height:100%;pointer-events:none\}/);
 assert.match(panel,/\.brain-drawing\{position:absolute;inset:0;width:100%;height:100%;pointer-events:none\}/);
 assert.match(panel,/\.brain-hit-choice:not\(\[hidden\]\)\{[^}]*overflow:auto/);
 assert.match(panel,/\.brain-quick-history\[data-pinned\]\{[^}]*overflow:auto/);
});

// The selected owner now retains the exact trace-status element/Text proof.
// This inert painter fixture supplies its physical edges; the actual current
// capture/scrub/write helpers are extracted below, never replaced by a stub.
function painterTraceStatus(doc){
 const root={},pane={},ruleReadout={parentNode:pane,hidden:false,replaceChildren(){}},panel={parentNode:ruleReadout};
 const children=[];
 const status={ownerDocument:doc,parentNode:panel,isConnected:true,getRootNode:()=>root,get childNodes(){return children;},
  get textContent(){return children.map(row=>row.textContent).join('');},set textContent(text){
   for(const child of children.slice())child.remove();
   if(text)children.push({nodeType:3,textContent:text,remove(){const i=children.indexOf(this);if(i>=0)children.splice(i,1);}});
  }};
 status.textContent='Aktuelle ausgewählte Regelspur';
 return {root,pane,ruleReadout,panel,status,prior:children[0]};
}

const currentEffectPairs=Object.freeze([
 ['binary_sensor.motion_a','automation.room_rule'],['automation.room_rule','branch:action/1'],['branch:action/1','timer.room_a'],
 ['automation.room_rule','branch:action/2'],['branch:action/2','light.room_a']
].map(Object.freeze));
for(const [surface,panelFile,sceneFile] of [
 ['Native',native+'native_brain.js',native+'shared_brain_scene.js'],
 ['App',app+'brain-v7.js',app+'brain-scene-v5.js'],
 ['Classic scene',app+'brain-v7.js','../pilotsuite/web/brain-scene.js']
]){
 test(surface+' direct finished-run current effect painter exact rule frame, distinct legend, no association or stale repaint',()=>{
  const panel=read(panelFile),scene=read(sceneFile),links=[...currentEffectPairs,['condition:global','automation.room_rule'],['automation.room_rule','branch:action/0']],
   association=[links[5]],historical=[currentEffectPairs[0]];
  const start=panel.indexOf('    const effectBasis='),end=panel.indexOf('    scene?.setSemanticGraph(graphLinks,',start);
  assert(start>=0&&end>start,'missing exact selected effect painter custody');
  const body=panel.slice(start,end);
  const scope={};const stage={isConnected:true},view={dataset:{brainLevel:'rule'},hidden:false,isConnected:true};stage.parentNode=view;
  const sel={entity:'automation.room_rule'},zone={key:'binary_sensor.room_a'},receipt={live:false,run:{rule:sel.entity}},doc={hidden:false,visibilityState:'visible'};
  const fixture=(rows=currentEffectPairs,executionEdges=links.slice(0,5))=>{
   const env={embedded:false,mapFailed:false,scene:{scope},selected:sel,zone,selectedSensor:null,selectedDevice:null,receipt,run:receipt.run,view,doc,stage,readCurrentStockEffect:()=>rows,executionEdges};
   return new Function('env','let {embedded,mapFailed,scene,selected,zone,selectedSensor,selectedDevice,receipt,run,view,doc,stage,readCurrentStockEffect,executionEdges}=env;'+body+
    'return {read:currentStockEffect,replaceScope(){scene.scope={};},replaceRule(){selected={...selected};},replaceReceipt(){receipt={...receipt};}};')(env);
  };
  assert.deepEqual(fixture().read(),currentEffectPairs);
  assert.deepEqual(fixture(currentEffectPairs,links.slice(0,4)).read(),[]);
  assert.deepEqual(fixture(Object.freeze([...currentEffectPairs.slice(0,4),currentEffectPairs[0]])).read(),[]);
  assert.deepEqual(fixture(null).read(),[]);
  for(const lose of ['replaceScope','replaceRule','replaceReceipt']){const f=fixture();f[lose]();assert.deepEqual(f.read(),[],lose);}
  const f=fixture();view.dataset.brainLevel='zone';assert.deepEqual(f.read(),[]);view.dataset.brainLevel='rule';
  doc.hidden=true;assert.deepEqual(f.read(),[]);doc.hidden=false;stage.parentNode={};assert.deepEqual(f.read(),[]);stage.parentNode=view;
  assert.match(panel,/\['stock-effect','Regel beendet[^']*','\.brain-current-effect-path'\]/);
  assert.match(panel,/\.brain-current-effect-path\{stroke:#73eced/);
  assert.match(panel,/@media\(prefers-reduced-motion:no-preference\)[^']*\.brain-current-effect-path\{animation:ps-brain-current-edge-pulse/);

  const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i,a);return s.slice(i,j);};
  const el=()=>({children:[],attrs:{},style:{},hidden:false,classList:{toggle(){},add(){}},setAttribute(k,v){this.attrs[k]=String(v);},getAttribute(k){return this.attrs[k]??null;},hasAttribute(k){return Object.hasOwn(this.attrs,k);},remove(){},replaceChildren(...v){this.children=v;},append(...v){this.children.push(...v);},insertBefore(node,before){this.children=this.children.filter(x=>x!==node);const i=this.children.indexOf(before);this.children.splice(i<0?this.children.length:i,0,node);node.parentNode=this;}});
  const Scene=new Function('svgObject',cut(scene,'const BRAIN_CAMERA_HOME','const svgObject')+
   cut(scene,'function brainTraceDirection(','// Spread profile anchors')+cut(scene,'function brainEdgePairs(','class BrainScene')+
   'return class {'+cut(scene,'  currentStockEffectPairs(){','  setManualEdges(')+cut(scene,'  draw() {','  frameScope(manual=false)')+'};')(el);
  for(const [w,h] of [[320,480],[1280,612]]){
   const keys=[...new Set(links.flat())],points=[[-1,0,0],[0,0,0],[.45,.75,0],[1.2,.75,0],[.45,-.75,0],[1.2,-.75,0],[-.65,.85,0],[-.65,-.85,0]];
   const nodes=keys.map((key,i)=>{const button=el();button.dataset={brainKey:key};return {button,world:points[i],radius:.05,element:el(),circle:el(),edge:el()};});
   const v=el(),st=el();v.dataset={brainLevel:'rule'};v.isConnected=st.isConnected=true;st.parentNode=v;st.getBoundingClientRect=()=>({width:w,height:h});st.getRootNode=()=>({activeElement:null});
   const s=new Scene();let live=true,reads=0,dropDuringPaint=false;
   const proof={pairs:historical,configuration:association,currentStockEffect:()=>{reads++;return live&&(!dropDuringPaint||reads===1)?currentEffectPairs:[];}};
   Object.assign(s,{view:v,stage:st,svg:el(),layer:el(),scope:{nodes,structure:false,spatialOverview:false},camera:{yaw:0,pitch:0,distance:5},anatomyMini:false,
    semanticGraph:{links,proof},scopeLayout:()=>({nodes,width:w,height:h,focal:Math.min(w,h)}),onFailure(){throw Error('unexpected map failure');}});
   const active=()=>s.graphEdges.children.filter(p=>p.attrs.class==='brain-current-effect-path');
   const neutral=()=>s.graphEdges.children.map(p=>p.attrs.class);
   s.draw();assert.equal(active().length,5);assert(active().every(p=>p.attrs.d.trim().length>0));
   assert.deepEqual(new Set(active().map(p=>JSON.stringify([p.attrs['data-brain-edge-from'],p.attrs['data-brain-edge-to']]))),new Set(currentEffectPairs.map(JSON.stringify)));
   assert.equal(s.graphEdges.children.find(p=>p.attrs['data-brain-edge-from']==='condition:global').attrs.class,'brain-rule-association');
   assert(!neutral().includes('brain-running-path'));
   const painted=s.lastSemanticDraw.key;live=false;s.setSemanticGraph(links,proof);assert.equal(active().length,0);assert.notEqual(s.lastSemanticDraw.key,painted);
   assert(neutral().includes('brain-verified-edge brain-verified-history')&&neutral().includes('brain-configured-edge')&&neutral().includes('brain-rule-association'));
   live=true;reads=0;dropDuringPaint=true;s.draw();assert.equal(active().length,0,'loss during class assembly never paints an expired path');
   assert(neutral().includes('brain-verified-edge brain-verified-history')&&neutral().includes('brain-configured-edge'));
   live=true;dropDuringPaint=false;s.draw();assert.equal(active().length,5);
   v.dataset.brainLevel='zone';s.draw();assert.equal(active().length,0);
  }
 });
}

for(const [surface,sceneFile] of [
 ['Native',native+'shared_brain_scene.js'],['App',app+'brain-scene-v5.js'],['Classic scene','../pilotsuite/web/brain-scene.js']
]){
 test(surface+' direct effect owner loss during both painter receipt reads retires without nested redraw or duplicate geometry',()=>{
  const stock=read('../pilotsuite/web/stock-brain.js'),scene=read(sceneFile);
  const links=[...currentEffectPairs,['condition:global','automation.room_rule'],['automation.room_rule','unrelated']],
   historical=[currentEffectPairs[0],currentEffectPairs[3]],association=[links[5]];
  const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i,a);return s.slice(i,j);};
  const el=()=>({children:[],attrs:{},style:{},hidden:false,classList:{toggle(){},add(){}},setAttribute(k,v){this.attrs[k]=String(v);},getAttribute(k){return this.attrs[k]??null;},hasAttribute(k){return Object.hasOwn(this.attrs,k);},remove(){},replaceChildren(...v){this.children=v;},append(...v){this.children.push(...v);},insertBefore(node,before){this.children=this.children.filter(x=>x!==node);const i=this.children.indexOf(before);this.children.splice(i<0?this.children.length:i,0,node);node.parentNode=this;}});
  const Scene=new Function('svgObject',cut(scene,'const BRAIN_CAMERA_HOME','const svgObject')+
   cut(scene,'function brainTraceDirection(','// Spread profile anchors')+cut(scene,'function brainEdgePairs(','class BrainScene')+
   'return class {'+cut(scene,'  currentStockEffectPairs(){','  setManualEdges(')+cut(scene,'  draw() {','  frameScope(manual=false)')+'};')(el);
  const lifecycle=cut(stock,'  const traceStatusChildren=','  function ruleBasis(ticket){')+cut(stock,'  function clearEffect(ticket){','  function ruleLevelChanged(');
  const owner=new Function('env','let {ruleTicket,selected,rendererView,brain,doc,owns,ruleReadout,queueMicrotask,clearTimeout,fresh,zoneIn,selectedSensors,renderStates,current,pane,root}=env;'+lifecycle+
   'captureTraceStatus(ruleTicket);return {read:currentStockEffect,clear:clearEffect,retire:retireRule,active:()=>ruleTicket};');
  for(const [w,h] of [[320,480],[1280,612]])for(const [mode,trigger] of [['owner',1],['owner',2],['effect',1],['effect',2],['external',0]]){
   const keys=[...new Set(links.flat())],points=[[-1,0,0],[0,0,0],[.45,.75,0],[1.2,.75,0],[.45,-.75,0],[1.2,-.75,0],[-.65,.85,0],[-.65,-.85,0]];
   const nodes=keys.map((key,i)=>{const button=el();button.dataset={brainKey:key};return {button,world:points[i],radius:.05,element:el(),circle:el(),edge:el()};});
   const view=el(),stage=el();view.dataset={brainLevel:'rule'};view.isConnected=stage.isConnected=true;stage.parentNode=view;
   stage.getBoundingClientRect=()=>({width:w,height:h});stage.getRootNode=()=>({activeElement:null});
   const doc={hidden:false},physical=painterTraceStatus(doc),s=new Scene(),selection={anchor:'binary_sensor.room_a'},ticket={selection,entity:'automation.room_rule',phase:'shown',retired:false,
    panel:physical.panel,trace:{rendererHistorical:{}},traceStatus:physical.status,traceTimer:1};
   let reads=0,nested=0,removed=0,cleared=0,restored=0,eligible=true;
   const pending=[],ruleReadout=physical.ruleReadout;
   ticket.effectStatus={remove(){removed++;}};
   ticket.effect={currentPairs(){reads++;if(reads===trigger){
    eligible=false;if(mode==='owner')api.retire(true);
   }return eligible?currentEffectPairs:null;}};
   const brain={refreshCurrentStockEffect(){nested++;s.setSemanticGraph(links,proof);},showZone(){restored++;},clearRun(){restored++;},updateSensors(){restored++;}};
   const api=owner({ruleTicket:ticket,selected:selection,rendererView:view,brain,doc,owns:()=>true,ruleReadout,pane:physical.pane,root:physical.root,
    queueMicrotask:fn=>pending.push(fn),clearTimeout:()=>{cleared++;},current:()=>true,
    fresh:()=>({}),zoneIn:()=>({id:selection.anchor}),selectedSensors:()=>[],renderStates:()=>({})});
   const proof={pairs:historical,configuration:association,currentStockEffect:()=>api.read(selection.anchor,ticket.entity)};
   Object.assign(s,{view,stage,svg:el(),layer:el(),scope:{nodes,structure:false,spatialOverview:false},camera:{yaw:0,pitch:0,distance:5},anatomyMini:false,
    semanticGraph:{links,proof},scopeLayout:()=>({nodes,width:w,height:h,focal:Math.min(w,h)}),onFailure(){throw Error('unexpected map failure');}});
   const edges=()=>s.graphEdges.children,paintIDs=()=>edges().map(p=>JSON.stringify([p.attrs['data-brain-edge-from'],p.attrs['data-brain-edge-to']]));
   s.draw();
   if(mode==='external'){
    assert.equal(edges().filter(p=>p.attrs.class==='brain-current-effect-path').length,5);
    api.clear(ticket);assert.equal(nested,1,'ordinary external effect loss redraws exactly once');
   }else assert.equal(nested,0,mode+' loss must not reenter painter on read '+trigger);
   assert.equal(removed,1);assert.equal(ticket.effect,null);assert.equal(ticket.effectStatus,null);
   assert.equal(paintIDs().length,7);assert.equal(new Set(paintIDs()).size,7);
   assert.deepEqual(new Set(paintIDs()),new Set(links.map(JSON.stringify)));
   assert.equal(edges().filter(p=>p.attrs.class==='brain-current-effect-path').length,0);
   assert.equal(edges().filter(p=>p.attrs.class==='brain-verified-edge brain-verified-history').length,2);
   assert.equal(edges().filter(p=>p.attrs.class==='brain-rule-association').length,1);
   assert.equal(edges().filter(p=>p.attrs.class==='brain-configured-edge').length,4);
   assert(s.lastSemanticDraw);
   eligible=true;s.draw();assert.equal(edges().filter(p=>p.attrs.class==='brain-current-effect-path').length,0,'same effect remains spent');
   if(mode==='owner'){
    assert.equal(api.active(),null);assert.equal(ticket.retired,true);assert.equal(cleared,1);assert.equal(pending.length,1);assert.equal(ruleReadout.hidden,true);
    assert.equal(physical.prior.textContent,'');assert.equal(physical.status.textContent,'Regelspur nicht mehr aktuell.');
    pending.shift()();assert.equal(restored,3,'existing exact same zone neutral restoration after synchronous painter');
   }else{
    assert.equal(api.active(),ticket);assert.equal(ticket.retired,false);assert.equal(cleared,0);assert.equal(pending.length,0);
    assert(ticket.trace.rendererHistorical,'historical trace remains independent');
    assert.equal(physical.status.textContent,'Aktuelle ausgewählte Regelspur');assert.equal(physical.status.childNodes[0],physical.prior);
   }
  }
 });
}

for(const [surface,panelFile] of [['Native',native+'native_brain.js'],['App',app+'brain-v7.js']]){
 test(surface+' overview observed activity cue is finite even without a CSS event, physical/current, no causal or occupancy animation',()=>{
  const panel=read(panelFile),cut=(a,b)=>{const i=panel.indexOf(a),j=panel.indexOf(b,i);assert(i>=0&&j>i,a);return panel.slice(i,j);};
  const source=cut('function brainPresenceArrivalPulse(','// The configured relationship roster');
  const doc={hidden:false,visibilityState:'visible'},motion={matches:true,addEventListener(){},removeEventListener(){}};
  let now=0,timerId=0;const timers=new Map();
  doc.defaultView={matchMedia:()=>motion,setTimeout(fn,delay){assert.equal(delay,1000);const id=++timerId;timers.set(id,{fn,due:now+delay});return id;},clearTimeout(id){timers.delete(id);}};
  const tick=delta=>{now+=delta;for(const [id,entry] of timers)if(entry.due<=now){timers.delete(id);entry.fn();}};
  const node=parent=>({ownerDocument:doc,parentNode:parent,get parentElement(){return this.parentNode;},isConnected:true,hidden:false,listeners:new Map(),
    closest(){return null;},getClientRects(){return [{width:44,height:22}];},toggleAttribute(){},setAttribute(){},
    addEventListener(type,fn){this.listeners.set(type,fn);},removeEventListener(type,fn){if(this.listeners.get(type)===fn)this.listeners.delete(type);}});
  const pin=node(),row=node(),marker=node(pin),notice=node(row);marker.hidden=notice.hidden=true;
  let live=true,physical=true;
  const cue=new Function('doc','current',source+'return brainPresenceArrivalPulse(doc,current);')(doc,()=>physical);
  const show=()=>cue.observed(pin,marker,notice,row,()=>live);
  // A missing CSS end/cancel event must not leave the at-read cue live.
  show();assert(!marker.hidden&&!notice.hidden);
  const old=timers.values().next().value,oldEnd=marker.listeners.get('animationend');
  tick(999);assert(!marker.hidden&&!notice.hidden);show();
  tick(1);assert(marker.hidden&&notice.hidden,'hard expiry without CSS event, no coalesced renewal');
  assert.equal(marker.listeners.size,0);assert.equal(timers.size,0);assert(old);
  show();assert(!marker.hidden&&!notice.hidden);assert.equal(timers.size,1);
  old.fn();oldEnd({target:marker,currentTarget:marker,animationName:'ps-zone-observed-activity'});
  assert(!marker.hidden&&!notice.hidden,'a queued old timeout or listener cannot retire the newer cue');
  const end=marker.listeners.get('animationend');show();assert.equal(marker.listeners.get('animationend'),end,'coalesce while exact cue lives');assert.equal(timers.size,1);
  end({target:pin,currentTarget:marker,animationName:'ps-zone-observed-activity'});assert(!marker.hidden);
  end({target:marker,currentTarget:marker,animationName:'unrelated'});assert(!marker.hidden);
  end({target:marker,currentTarget:marker,animationName:'ps-zone-observed-activity'});assert(marker.hidden&&notice.hidden);assert.equal(marker.listeners.size,0);assert.equal(timers.size,0);
  for(const kind of ['owner','physical','outer','hidden','collapsed']){
    show();assert(!marker.hidden);
    if(kind==='owner')live=false;else if(kind==='physical')physical=false;else if(kind==='outer')marker.parentNode={};
    else if(kind==='hidden')doc.hidden=true;else pin.getClientRects=()=>[{width:0,height:22}];
    cue.prune();assert(marker.hidden&&notice.hidden,kind);assert.equal(marker.listeners.size,0);assert.equal(timers.size,0);
    live=physical=true;marker.parentNode=pin;doc.hidden=false;pin.getClientRects=()=>[{width:44,height:22}];
    cue.prune();assert(marker.hidden&&notice.hidden,kind+' no rearm');
  }
  motion.matches=false;show();assert(!marker.hidden,'reduced motion is finite static cue, not animated movement');
  marker.listeners.get('animationcancel')({target:marker,currentTarget:marker,animationName:'ps-zone-observed-activity-static'});
  assert(marker.hidden&&notice.hidden);assert.equal(timers.size,0);
  show();tick(1000);assert(marker.hidden&&notice.hidden,'static reduced-motion cue has the same hard bound');
  show();cue.clear();assert(marker.hidden&&notice.hidden);assert.equal(timers.size,0);
  show();cue.dispose();assert(marker.hidden&&notice.hidden);assert.equal(timers.size,0);show();assert(marker.hidden&&notice.hidden);assert.equal(timers.size,0);
  assert.match(panel,/Neu beobachtete Zustandsänderung · keine Regelverbindung bestätigt/);
  assert.match(panel,/\.brain-zone-observed-activity:not\(\[hidden\]\)[^}]*animation:ps-zone-observed-activity-static 1s steps\(1,end\) 1/);
  assert.match(panel,/@media\(prefers-reduced-motion:no-preference\)\{\.brain-zone-observed-activity:not\(\[hidden\]\)\{animation:ps-zone-observed-activity 1s ease-out 1/);
  // Actual overview adapter may only supply an existing current anchor.
  const adapter=cut('  function clearObservedOverviewActivity(){','  function refreshOverviewPresence(){');
  const host=node(),view=node(host),stage=node(view),list=node(view),regions={contains:n=>n===pin};view.dataset={brainLevel:'overview'};view.contains=n=>n===list;row.parentNode=list;
  const entry={pin,row},calls=[],scene={scope:{spatialOverview:true}},overviewRows=new Map([['binary_sensor.a',entry]]);
  pin.append=n=>{n.parentNode=pin};row.append=n=>{n.parentNode=row};
  const api=new Function('env','const {embedded,observePaths,mapFailed,view,host,stage,list,regions,scene,overviewRows,presenceArrival,elem}=env;'+adapter+'return showObservedOverviewActivity;')(
    {embedded:false,observePaths:false,mapFailed:false,view,host,stage,list,regions,scene,overviewRows,
     presenceArrival:{observed(...args){calls.push(args);},clearObserved(){}},elem:()=>node()});
  api(Object.freeze(['binary_sensor.a']),()=>true);assert.equal(calls.length,1);assert(calls[0][4]());
  api(Object.freeze(['binary_sensor.foreign']),()=>true);api(Object.freeze(['binary_sensor.a','binary_sensor.a']),()=>true);
  api(['binary_sensor.a'],()=>true);api(Object.freeze(['binary_sensor.a']),()=>false);assert.equal(calls.length,1);
  view.dataset.brainLevel='zone';assert.equal(calls[0][4](),false);api(Object.freeze(['binary_sensor.a']),()=>true);assert.equal(calls.length,1);
 });
}

for(const [surface,sceneFile] of [['Native',native+'shared_brain_scene.js'],['App',app+'brain-scene-v5.js'],['Classic',app+'../brain-scene.js']]){
 test(surface+' explicit overview cross-zone configured and historical line uses only final current-frame visible marker endpoints',()=>{
  const scene=read(sceneFile),cut=(a,b)=>{const i=scene.indexOf(a),j=scene.indexOf(b,i);assert(i>=0&&j>i,a);return scene.slice(i,j);};
  const source=cut('function brainTraceDirection(','function brainPerspective(')+cut('  paintOverviewRuleConnection(visibleFront){','  render() {');
  const doc={hidden:false,visibilityState:'visible'},root={};
  const node=(parent,tag='g')=>({tag,parentElement:parent,parentNode:parent,ownerDocument:doc,isConnected:true,hidden:false,children:[],dataset:{},attrs:new Map(),
    setAttribute(k,v){this.attrs.set(k,v)},hasAttribute(k){return this.attrs.has(k)},getAttribute(k){return this.attrs.get(k)},
    getRootNode(){return root},getBoundingClientRect(){return {width:320,height:480}},
    replaceChildren(...rows){this.children=rows;for(const row of rows)row.parentElement=row.parentNode=this;},
    insertBefore(row,ref){row.remove();this.children.splice(this.children.indexOf(ref),0,row);row.parentElement=row.parentNode=this;row.isConnected=true;},
    remove(){if(this.parentNode){const i=this.parentNode.children.indexOf(this);if(i>=0)this.parentNode.children.splice(i,1);}this.parentNode=this.parentElement=null;this.isConnected=false;}});
  const parent=node(null),host=node(parent),view=node(host),stage=node(view),regions=node(stage),svg=node(stage),layer=node(svg);
  svg.children=[layer];view.dataset.brainLevel='overview';
  const a=node(regions,'button'),b=node(regions,'button');a.dataset.brainKey='binary_sensor.a';b.dataset.brainKey='binary_sensor.b';
  for(const pin of [a,b])pin.setAttribute('data-brain-zone-name','name');
  const points=[{button:a,x:40,y:100,r:8},{button:b,x:140,y:220,r:8}],scope={spatialOverview:true,nodes:points};
  const configured=Object.freeze({from:a.dataset.brainKey,to:b.dataset.brainKey,rule:'automation.fixture',step:'action/0',kind:'configured'});
  let pair=configured,reads=0,mode='';
  const model={scope,view,stage,regions,svg,layer,overviewProofDocument:doc,overviewProofHost:host,overviewProofHostParent:parent,overviewProofRoot:root,
    lifetime:{signal:{aborted:false}},readOverviewRulePair:()=>{reads++;if(mode==='retire'&&reads%2===0)return null;if(mode==='swap'&&reads%2===0)return Object.freeze({...pair});return pair;}};
  const call=new Function('svgObject',source.replace('  paintOverviewRuleConnection(visibleFront){','function paintOverviewRuleConnection(visibleFront){')+
    '\nreturn paintOverviewRuleConnection;')(tag=>node(null,tag));
  const paint=(visible=points)=>{call.call(model,visible);const group=model.overviewRuleLayer;return group?.parentNode===svg?group.children:[];};
  let lines=paint();assert.equal(lines.length,1);assert.equal(lines[0].getAttribute('class'),'brain-configured-edge');assert(lines[0].getAttribute('d').length>0);
  assert.equal(lines[0].getAttribute('data-brain-overview-rule-from'),configured.from);assert.equal(lines[0].getAttribute('data-brain-overview-rule-to'),configured.to);
  pair=Object.freeze({...configured,kind:'historical'});lines=paint();
  assert.equal(lines.length,1);assert.equal(lines[0].getAttribute('class'),'brain-verified-edge brain-verified-history');
  pair=Object.freeze({...configured,kind:'current'});lines=paint();
  assert.equal(lines.length,1);assert.equal(lines[0].getAttribute('class'),'brain-current-effect-path');
  for(const bad of ['hidden','missing','duplicate','scope','host','zero','retire','swap','foreign','wrong-kind','short']){
    pair=configured;mode='';const reset=()=>{a.hidden=false;scope.nodes=points;model.scope=scope;host.parentNode=parent;stage.getBoundingClientRect=()=>({width:320,height:480});points[1].x=140;points[1].y=220;};
    if(bad==='hidden')a.hidden=true;
    if(bad==='missing'){assert.equal(paint([points[0]]).length,0);continue;}
    if(bad==='duplicate')scope.nodes=[...points,points[0]];
    if(bad==='scope')model.scope={...scope,spatialOverview:false};
    if(bad==='host')host.parentNode=node(null);
    if(bad==='zero')stage.getBoundingClientRect=()=>({width:0,height:480});
    if(['retire','swap'].includes(bad)){reads=0;mode=bad;}
    if(bad==='foreign')pair=Object.freeze({...configured,to:'binary_sensor.foreign'});
    if(bad==='wrong-kind')pair=Object.freeze({...configured,kind:'unproved-active'});
    if(bad==='short'){points[1].x=41;points[1].y=100;}
    assert.equal(paint().length,0,bad);reset();
  }
  assert(scene.indexOf('button.hidden = namedZone?')<scene.indexOf('this.paintOverviewRuleConnection?.(visibleFront)'));
 });
}

for(const [surface,panelFile,sceneFile] of [
 ['Native',native+'native_brain.js',native+'shared_brain_scene.js'],
 ['App',app+'brain-v7.js',app+'brain-scene-v5.js'],
 ['Classic scene',app+'brain-v7.js','../pilotsuite/web/brain-scene.js']
]){
 test(surface+' selected stock waiting painter exact qualified edges, false else distinct, whole neutral on clipping or withdrawal',()=>{
  const panel=read(panelFile),scene=read(sceneFile),cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i,a);return s.slice(i,j);};
  const helper=cut(panel,'function brainStockWaitingPairs(','// Literal configured path captions');
  const qualify=new Function(helper+';return brainStockWaitingPairs;')();
  const freeze=o=>{if(o&&typeof o==='object'){for(const v of Object.values(o))freeze(v);Object.freeze(o);}return o;};
  const input='binary_sensor.motion_a',entity='automation.room_rule',branch='branch:action/0/else/0',condition='condition:action/0/if',global='condition:global',
   otherBranch='branch:action/0/then/0',output='light.room_a';
  const model={entity,sources:[{kind:'state',entity:input}],steps:[{path:'action/0/else/0',configured_operation:'delay',targets:[]},{path:'action/0/then/0',targets:[output]}],
   conditions:[{scope:'global',items:[{}]},{scope:'action/0/if',items:[{}]}]};
  const edges=[[input,entity],[entity,branch],[entity,otherBranch],[otherBranch,output]],associations=[[global,entity],[condition,branch],[condition,otherBranch]],
   links=[...edges,...associations],nodes=[{key:input,kind:'input'},{key:entity,kind:'rule'},{key:branch,kind:'branch'},{key:otherBranch,kind:'branch'},{key:output,kind:'output'},{key:global,kind:'condition'},{key:condition,kind:'condition'}];
  const proof=freeze({edges:[[input,entity],[entity,branch]],conditions:[[global,entity,true],[condition,branch,false]]});
  const rows=qualify(proof,model,edges,associations,nodes);
  assert.deepEqual(rows,[[input,entity,'reached'],[entity,branch,'reached'],[global,entity,'passed'],[condition,branch,'false']]);
  assert([rows,...rows].every(Object.isFrozen));assert.deepEqual(qualify(proof,model,edges.slice(1),associations,nodes),[]);
  assert.deepEqual(qualify(proof,model,edges,associations,nodes.filter(row=>row.key!==condition)),[]);
  assert.deepEqual(qualify(proof,model,edges,associations.filter(row=>row[1]!==branch),nodes),[]);
  assert.deepEqual(qualify(freeze({...proof,conditions:[[global,entity,true],[condition,branch,true]]}),model,edges,associations,nodes),[],'else must never become passed');
  assert.deepEqual(qualify(freeze({...proof,edges:[[input,entity],[otherBranch,output]]}),model,edges,associations,nodes),[]);
  assert.deepEqual(qualify(freeze({...proof,conditions:[[global,entity,true],[condition,otherBranch,false]]}),model,edges,associations,nodes),[]);
  assert.deepEqual(qualify(freeze({...proof,conditions:[[global,entity,false],[condition,branch,false]]}),model,edges,associations,nodes),[]);
  assert.deepEqual(qualify(freeze({...proof,conditions:[[global,entity,true],[global,entity,true]]}),model,edges,associations,nodes),[]);
  assert.deepEqual(qualify(freeze({...proof,conditions:[[global,entity,true]]}),model,edges,associations,nodes),[],'required branch association cannot be omitted');
  assert.match(panel,/\['stock-wait','Wartepfad beim Lesen belegt[^']*','\.brain-stock-wait-read-path'\]/);
  assert.match(panel,/\.brain-stock-wait-condition-false\{stroke:#f6cb83/);
  assert.match(panel,/@media\(prefers-reduced-motion:no-preference\)[^']*\.brain-stock-wait-read-path\{animation:ps-brain-current-edge-pulse/);

  const el=()=>({children:[],attrs:{},style:{},hidden:false,classList:{toggle(){},add(){}},setAttribute(k,v){this.attrs[k]=String(v);},getAttribute(k){return this.attrs[k]??null;},hasAttribute(k){return Object.hasOwn(this.attrs,k);},remove(){},replaceChildren(...v){this.children=v;},append(...v){this.children.push(...v);},insertBefore(node,before){this.children=this.children.filter(x=>x!==node);const i=this.children.indexOf(before);this.children.splice(i<0?this.children.length:i,0,node);node.parentNode=this;}});
  const Scene=new Function('svgObject',cut(scene,'const BRAIN_CAMERA_HOME','const svgObject')+
   cut(scene,'function brainTraceDirection(','// Spread profile anchors')+cut(scene,'function brainEdgePairs(','class BrainScene')+
   'return class {'+cut(scene,'  currentStockEffectPairs(){','  setManualEdges(')+cut(scene,'  draw() {','  frameScope(manual=false)')+'};')(el);
  const lifecycle=cut(panel,'    const waitingBasis=','    scene?.setSemanticGraph(graphLinks,');
  for(const [w,h] of [[320,480],[1280,612]]){
   const points=[[-1,0,0],[0,0,0],[.5,.75,0],[.5,-.75,0],[1.2,-.75,0],[-.65,.85,0],[-.65,-.85,0]];
   const spatial=nodes.map((row,i)=>{const button=el();button.dataset={brainKey:row.key};return {button,world:points[i],radius:.05,element:el(),circle:el(),edge:el()};});
   const view=el(),stage=el();view.dataset={brainLevel:'rule'};view.isConnected=stage.isConnected=true;stage.parentNode=view;
   stage.getBoundingClientRect=()=>({width:w,height:h});stage.getRootNode=()=>({activeElement:null});
   const s=new Scene(),doc={hidden:false,visibilityState:'visible'},zone={key:'binary_sensor.room_a'};
   let live=true,reads=0,dropAt=0,afterRead=null;
   const owner=()=>{reads++;if(afterRead)afterRead();return live&&(!dropAt||reads<dropAt)?proof:null;};
   Object.assign(s,{view,stage,svg:el(),layer:el(),scope:{nodes:spatial,structure:false,spatialOverview:false},camera:{yaw:0,pitch:0,distance:5},anatomyMini:false,
    scopeLayout:()=>({nodes:spatial,width:w,height:h,focal:Math.min(w,h)}),onFailure(){throw Error('unexpected map failure');}});
   const env={readCurrentStockWaiting:owner,embedded:false,observePaths:false,inlineEntityDetailsMode:'stock-direct',mapFailed:false,scene:s,selected:model,zone,receipt:null,selectedSensor:null,selectedDevice:null,view,doc,stage,links,configurationLinks:associations,currentNodes:nodes,executionEdges:edges};
   const bound=new Function('env',helper+';let {readCurrentStockWaiting,embedded,observePaths,inlineEntityDetailsMode,mapFailed,scene,selected,zone,receipt,selectedSensor,selectedDevice,view,doc,stage,links,configurationLinks,currentNodes,executionEdges}=env;'+lifecycle+
    'return {read:currentStockWaiting,replaceRule(){selected={...selected};},replaceGraph(){links=[...links];}};')(env);
   const semantic={configuration:associations,currentStockWaiting:bound.read};
   s.semanticGraph={links,proof:semantic};
   const painted=()=>s.graphEdges.children.filter(p=>p.attrs['data-brain-wait-result']);
   const ids=()=>s.graphEdges.children.map(p=>JSON.stringify([p.attrs['data-brain-edge-from'],p.attrs['data-brain-edge-to']]));
   const kinds=()=>painted().map(p=>p.attrs.class).sort();
   s.draw();assert.equal(painted().length,4);assert(painted().every(p=>p.attrs.d.trim().length>0));
   assert.deepEqual(new Set(painted().map(p=>JSON.stringify([p.attrs['data-brain-edge-from'],p.attrs['data-brain-edge-to'],p.attrs['data-brain-wait-result']]))),new Set(rows.map(JSON.stringify)));
   assert.deepEqual(kinds(),['brain-stock-wait-condition-false','brain-stock-wait-read-path','brain-stock-wait-read-path','brain-stock-wait-read-path']);
   assert.equal(s.graphEdges.children.find(p=>p.attrs['data-brain-edge-to']===output).attrs.class,'brain-configured-edge');
   assert.equal(s.graphEdges.children.find(p=>p.attrs['data-brain-edge-from']===condition&&p.attrs['data-brain-edge-to']===otherBranch).attrs.class,'brain-rule-association');
   const key=s.lastSemanticDraw.key;live=false;s.setSemanticGraph(links,semantic);
   assert.equal(painted().length,0);assert.notEqual(s.lastSemanticDraw.key,key);
   assert.equal(new Set(ids()).size,links.length);
   for(const drop of [1,2]){
    live=true;dropAt=drop;reads=0;s.draw();assert.equal(painted().length,0,'neutral on receipt loss at read '+drop);
    assert.equal(new Set(ids()).size,links.length);
   }
   live=true;dropAt=0;s.draw();assert.equal(painted().length,4);
   const original=spatial[6].world;spatial[6].world=spatial[2].world;s.draw();
   assert.equal(painted().length,0,'overlapped required guard makes all waiting strokes neutral');spatial[6].world=original;
   s.draw();assert.equal(painted().length,4);
   spatial[6].world=[100,0,0];s.draw();assert.equal(painted().length,0,'clipped endpoint makes all waiting strokes neutral');spatial[6].world=original;
   s.draw();assert.equal(painted().length,4);
   afterRead=()=>bound.replaceRule();s.draw();assert.equal(painted().length,0,'postread scope loss cannot paint');
   view.dataset.brainLevel='zone';s.draw();assert.equal(painted().length,0);

   // The actual B waiting-reader and trace retirement body, not a
   // substitute renderer ownership model. Both synchronous paint reads
   // may lose the owner or the exact snapshot; no nested draw or duplicate.
   const stock=read('../pilotsuite/web/stock-brain.js'),ownerBody=cut(stock,'  const traceStatusChildren=','  function ruleBasis(ticket){')+cut(stock,'  function clearEffect(ticket){','  function ruleLevelChanged(');
   const build=new Function('env','let {ruleTicket,selected,rendererView,brain,doc,owns,ruleReadout,queueMicrotask,clearTimeout,fresh,zoneIn,selectedSensors,renderStates,current,pane,root}=env;'+ownerBody+
    'captureTraceStatus(ruleTicket);return {read:currentStockWaiting,retire:retireRule,clear:clearTrace,active:()=>ruleTicket};');
   for(const [mode,trigger] of [['owner',1],['owner',2],['trace',1],['trace',2],['external',0]]){
    view.dataset.brainLevel='rule';const physical=painterTraceStatus(doc),selection={anchor:zone.key},ticket={selection,entity,phase:'shown',retired:false,panel:physical.panel,traceStatus:physical.status,traceTimer:1};
    let called=0,nested=0,cleared=0,liveReceipt=true;const pending=[];
    const snapshot={rendererHistorical:null,waitingPathAtRead(){called++;
      if(called===trigger){liveReceipt=false;if(mode==='owner')api.retire(true);}
      return liveReceipt?proof:null;
    }};
    ticket.trace=snapshot;ticket.waiting={snapshot,path:proof,rows:proof};
    const ownerBrain={refreshCurrentStockWaiting(){nested++;s.setSemanticGraph(links,ownedProof);},showZone(){},clearRun(){},updateSensors(){}};
    const api=build({ruleTicket:ticket,selected:selection,rendererView:view,brain:ownerBrain,doc,owns:()=>true,
      ruleReadout:physical.ruleReadout,pane:physical.pane,root:physical.root,queueMicrotask:fn=>pending.push(fn),clearTimeout:()=>{cleared++;},
      fresh:()=>({}),zoneIn:()=>({id:zone.key}),selectedSensors:()=>[],renderStates:()=>({}),current:()=>true});
    const ownedProof={configuration:associations,currentStockWaiting:()=>qualify(api.read(zone.key,entity),model,edges,associations,nodes)};
    s.semanticGraph={links,proof:ownedProof};s.draw();
    if(mode==='external'){assert.equal(painted().length,4);api.clear(ticket,'retired',true);assert.equal(nested,1);}
    else assert.equal(nested,0,mode+' no reentrant draw at read '+trigger);
    assert.equal(painted().length,0);assert.equal(ticket.waiting,null);assert.equal(ticket.trace,null);assert.equal(cleared,1);
    assert.equal(physical.prior.textContent,'');assert.equal(physical.status.textContent,mode==='external'?'retired':'Regelspur nicht mehr aktuell.');
    assert.equal(new Set(ids()).size,links.length);liveReceipt=true;s.draw();assert.equal(painted().length,0);
    if(mode==='owner'){assert.equal(api.active(),null);assert.equal(ticket.retired,true);assert.equal(pending.length,1);}
    else assert.equal(api.active(),ticket);
   }

  }
 });
}

for(const [surface,panelFile] of [['Native',native+'native_brain.js'],['App',app+'brain-v7.js']]){
 test(surface+' reported running rule is a distinct current State label, not inferred from enabled or native path data',()=>{
  const panel=read(panelFile),cut=(a,b)=>{const i=panel.indexOf(a),j=panel.indexOf(b,i);assert(i>=0&&j>i,a);return panel.slice(i,j);};
  const helper=cut('function brainReportedAutomationCount(','function brainStockWaitingPairs(');
  const scope=cut('  function currentReportedAutomationScope(){','  function refreshOverviewPresence(){');
  // The actual constructor renders the first nonempty overview before the
  // public renderer is returned. Preserve lexical initialization order for
  // this portion of that path, rather than hoisting the Set in the fixture.
  const initializer=panel.match(/^  const reportedRunningNodes=new Set\(\);$/m);
  assert(initializer);
  const scopeFunctions=scope.replace(initializer[0],'');
  const startup=panel.indexOf('\n    showOverview();\n  }else{stage.hidden');
  assert(startup>=0,'nonempty constructor mounts the first overview');
  assert.match(cut('  function showOverview(focus=false){','    title.textContent=\'Karte aller Habituszonen\';'),/currentNodes=\[\];reset\(\);/);
  const initialReset=cut('  function reset(){','    deviceSensorReturn=null;').split('\n').slice(1).join('\n');
  const orderedStartup=[{at:initializer.index,body:initializer[0]},{at:startup,body:initialReset}]
   .sort((a,b)=>a.at-b.at).map(part=>part.body).join('\n');
  const inventory=cut('  function updateInventory(states){','  function syncEmbeddedZoneReturn');
  const make=()=>({
   children:[],attributes:{},dataset:{},hidden:false,textContent:'',isConnected:true,parentNode:null,
   get parentElement(){return this.parentNode;},
   append(...rows){for(const row of rows){row.parentNode=this;this.children.push(row);}},
   contains(node){return node===this||this.children.some(child=>child.contains(node));},
   setAttribute(key,value){this.attributes[key]=String(value);},
   querySelectorAll(selector){
    const hits=[];
    for(const child of this.children){
     if(selector==='[data-node-type="rule"]'&&child.dataset.nodeType==='rule'||selector==='[data-brain-node-entity]'&&child.dataset.brainNodeEntity)hits.push(child);
     hits.push(...child.querySelectorAll(selector));
    }return hits;
   }
  });
  const doc={hidden:false,visibilityState:'visible'},host=make(),view=make(),regions=make(),list=make();host.append(view);view.append(regions,list);
  const anchor='binary_sensor.room_a',entity='automation.room_rule',pin=make(),row=make();
  regions.append(pin);list.append(row);view.dataset.brainLevel='overview';
  const overviewRows=new Map([[anchor,{pin,row}]]),zone={key:anchor},rules=[{entity}],currentNodes=[],inventoryValues=new Map(),value=make();
  const env={doc,host,view,regions,list,overviewRows,zone:null,rules,currentNodes,inventoryValues,embedded:false,observePaths:false,inlineEntityDetailsMode:'stock-direct',current:true};
  const api=new Function('env','let {doc,host,view,regions,list,overviewRows,zone,rules,currentNodes,inventoryValues,embedded,observePaths,inlineEntityDetailsMode}=env;const reportedAutomationScopeCurrent=()=>env.current,elem=(tag,cls)=>Object.assign(('+make.toString()+')(),{cls});'+helper+scopeFunctions+orderedStartup+inventory+
   'return {count:brainReportedAutomationCount,refresh:refreshReportedRunning,inventory:updateInventory,clear:typeof clearReportedRunning==="function"?clearReportedRunning:null,select(value){zone=value;}};')(env);
  const state=(id,value,attributes)=>({entity_id:id,state:value,attributes});
  const sample={[anchor]:state(anchor,'unknown',{reported_running_rules:1}),[entity]:state(entity,'on',{reported_automation_current:2})};
  api.refresh(sample);assert.equal(row.children[0].textContent,'1 laufende Regel gemeldet');assert.equal(row.children[0].hidden,false);
  assert.equal(pin.children[0].textContent,'Läuft · 1');assert.equal(pin.children[0].attributes['aria-hidden'],'true');
  env.current=false;api.refresh(sample);assert.equal(row.children[0].hidden,true);assert.equal(pin.children[0].hidden,true);
  env.current=true;api.refresh(sample);assert.equal(row.children[0].hidden,false);
  // No occupancy inference: the exact zone presence stays unknown.
  assert.equal(sample[anchor].state,'unknown');
  const rulePin=make(),ruleRow=make();rulePin.dataset={nodeType:'rule',brainKey:entity};ruleRow.dataset={brainNodeEntity:entity};
  regions.append(rulePin);list.append(ruleRow);currentNodes.push({key:entity,kind:'rule'});inventoryValues.set(entity,value);
  view.dataset.brainLevel='rule';api.select(zone);api.refresh(sample);api.inventory(sample);
  assert.equal(row.children[0].hidden,true);assert.equal(rulePin.children[0].textContent,'Läuft · 2');
  assert.equal(ruleRow.children[0].textContent,'Regel läuft gemeldet · 2 Durchläufe');assert.match(value.textContent,/Ein · Regel läuft gemeldet/);
  sample[entity]=state(entity,'off',{reported_automation_current:1});api.refresh(sample);api.inventory(sample);
  assert.match(value.textContent,/Aus · Regel läuft gemeldet/);
  for(const attrs of [{current:1},{reported_automation_current:'1'},{reported_automation_current:-1},{reported_automation_current:0},
    {reported_automation_current:1,restored:true},{reported_automation_current:1,assumed_state:true},{}]){
   sample[entity]=state(entity,'on',attrs);api.refresh(sample);api.inventory(sample);
   assert.equal(rulePin.children[0].hidden,true);assert.equal(ruleRow.children[0].hidden,true);assert(!value.textContent.includes('Regel läuft gemeldet'));
  }
  sample[entity]=state(entity,'on',{reported_automation_current:1});api.refresh(sample);assert.equal(rulePin.children[0].hidden,false);

  // Existing real same-document child paths can be moved before a new owner/State delivery. Do not retain our prior positive marker.
  const foreign=make();host.append(foreign);
  const move=(node)=>{const parent=node.parentNode;parent.children=parent.children.filter(child=>child!==node);foreign.append(node);};
  api.inventory(sample);
  move(rulePin);move(ruleRow);assert.equal(rulePin.isConnected,true);assert.equal(ruleRow.isConnected,true);
  env.current=false;api.refresh(sample);api.inventory(sample);
  assert.equal(rulePin.children[0].hidden,true,'retired moved rule pin retains positive marker');
  assert.equal(ruleRow.children[0].hidden,true,'retired moved rule row retains positive notice');

  // A foreign sibling must remain completely untouched. Exact prior span is
  // retired even if the old row/pin is no longer in the map.
  const foreignNotice=make();foreignNotice.textContent='foreign content';foreign.append(foreignNotice);
  const oldBadge=rulePin.children[0],oldNotice=ruleRow.children[0];
  assert.equal(oldBadge.textContent,'');assert.equal(oldNotice.textContent,'');
  const restore=(node,target)=>{node.parentNode.children=node.parentNode.children.filter(child=>child!==node);target.append(node);};
  restore(rulePin,regions);restore(ruleRow,list);env.current=true;api.refresh(sample);
  const currentBadge=rulePin.children.at(-1),currentNotice=ruleRow.children.at(-1);
  assert.notEqual(currentBadge,oldBadge);assert.notEqual(currentNotice,oldNotice);
  assert.equal(currentBadge.hidden,false);assert.equal(currentNotice.hidden,false);
  // A moved badge itself cannot stay positive or replace the current slot.
  move(currentBadge);api.refresh(sample);
  const latestBadge=rulePin.children.at(-1);
  assert.notEqual(latestBadge,currentBadge);assert.equal(currentBadge.hidden,true);assert.equal(currentBadge.textContent,'');
  assert.equal(latestBadge.hidden,false);
  // Existing surface reset/dispose explicitly retires exact own spans even
  // if selected nodes/maps already changed, before another delivery.
  move(rulePin);move(ruleRow);currentNodes.length=0;overviewRows.clear();
  assert.equal(typeof api.clear,'function');api.clear();api.clear();
  assert.equal(latestBadge.hidden,true);assert.equal(latestBadge.textContent,'');
  assert.equal(currentNotice.hidden,true);assert.equal(currentNotice.textContent,'');
  assert.equal(foreignNotice.hidden,false);assert.equal(foreignNotice.textContent,'foreign content');
  assert.match(panel,/function reset\(\)\{\n    if\(typeof clearReportedRunning==='function'\)clearReportedRunning\(\);/);
  assert.match(panel,/dispose\(\)\{if\(typeof clearReportedRunning==='function'\)clearReportedRunning\(\);retireSymbolicAssignment\(\);/);

  doc.hidden=true;api.refresh(null);assert.equal(rulePin.children[0].hidden,true);assert.equal(ruleRow.children[0].hidden,true);
  assert.match(panel,/\.brain-reported-running-badge\{[^}]*#f6cb83/);
  assert.doesNotMatch(panel,/\.brain-reported-running-badge\{[^}]*animation/);
 });
}
