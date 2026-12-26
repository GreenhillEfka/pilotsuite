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
  const paint=block(s,'    for(const [key,node] of visibleRules){','    const signature=JSON.stringify(rows);');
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
  const paint=block(s,'    for(const [key,node] of visibleRules){','    const signature=JSON.stringify(rows);');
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
