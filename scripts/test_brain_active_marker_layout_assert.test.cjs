'use strict';const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path');
const {assertActiveMarkerFrame,insideClip,RULES}=require('./brain_active_marker_layout_assert.cjs'),{spec,authoredLayoutHTML}=require('./brain_active_marker_layout_fixture.cjs');
const box=(left,top,width,height)=>({left,top,right:left+width,bottom:top+height,width,height});
const clip=(b,stage=false,radii=[[0,0],[0,0],[0,0],[0,0]],x=true,y=true)=>({valid:true,stage,x,y,box:b,radii});
function frame(width=320,active='two'){
 const stage=box(8,100,width-16,260),stageClip=clip(box(9,101,width-18,258),true,[[15,15],[15,15],[15,15],[15,15]]);
 const rows=RULES.map((r,i)=>{const x=40+i*100,has=active==='two'||i===1;return {key:r.key,samePhysical:true,name:r.name,captionText:r.name,accessible:true,markerVisible:true,markerAriaHidden:false,captionDirect:true,labelDirect:true,captionAriaHidden:true,captionVisible:true,labelVisible:true,badgeCount:has?1:0,badgeText:has?r.number:null,badgeAriaHidden:has,badgeDirect:has,badgeVisible:has,hit:box(x,130,44,44),caption:box(x-12,174,75,18),label:box(has?x+7:x-9,176,has?50:60,14),badge:has?box(x-9,175,12,16):null,clips:{hit:[stageClip],caption:[stageClip],label:[stageClip],badge:has?[stageClip]:null}};});
 return {width,height:780,stageVisible:true,stage,stageClip,rows,numbers:active==='two'?['1','2']:['2']};
}
for(const w of [320,1280])for(const active of ['two','remaining'])test('authored correct frame '+w+' '+active,()=>assert(assertActiveMarkerFrame(frame(w,active),w,active)));
const oldShapeOK=r=>r.badge.width>0&&r.label.width>0&&r.badge.right<=r.label.left+.5&&r.badge.top>=r.caption.top-.5&&r.badge.bottom<=r.caption.bottom+.5&&r.label.top>=r.caption.top-.5&&r.label.bottom<=r.caption.bottom+.5&&r.hit.width>=44&&r.hit.height>=44;
function borderCounterexample(f){f.rows[0].caption=box(8,174,75,18);f.rows[0].label=box(27,176,50,14);f.rows[0].badge=box(10,175,12,16);}
const cases=[['wrong width',f=>f.width=1280],['replaced physical marker',f=>f.rows[0].samePhysical=false],['wrong full accessible name',f=>f.rows[0].accessible=false],['wrong authored caption',f=>f.rows[0].captionText='Sichtbar'],['visual badge exposed to accessibility',f=>f.rows[0].badgeAriaHidden=false],['visual caption exposed',f=>f.rows[1].captionAriaHidden=false],['hidden marker',f=>f.rows[1].markerVisible=false],['duplicate rule marker',f=>f.rows[1].key=f.rows[0].key],['zero label width',f=>f.rows[0].label=box(7,176,0,14)],['badge-label overlap',f=>f.rows[0].badge=box(45,175,14,16)],['adjacent captions overlap',f=>{const r=f.rows[1];r.caption=box(75,174,75,18);r.label=box(94,176,50,14);r.badge=box(77,175,12,16);}],['badge outside caption',f=>f.rows[0].badge=box(11,175,12,16)],['stage clipping',f=>{f.stage=box(8,100,304,87);}],['viewport clips actual marker',f=>{f.rows[0].hit=box(40,-5,44,44);}],['too small marker hit',f=>f.rows[1].hit=box(140,130,43,44)],['nonfinite rect',f=>f.rows[0].badge.left=NaN],['extra badge',f=>f.numbers.push('3')],['inactive rule retains stale badge',f=>{f.rows[0].badgeCount=1;}],['exact previous border-x8 collision, client starts x9',borderCounterexample],['nested ancestor overflow clips actual caption',f=>f.rows[0].clips.caption.push(clip(box(29,100,200,260)))],['missing actual stage clip in badge ancestors',f=>f.rows[0].clips.badge=[]],['unsupported transform/clip/mask witness',f=>f.rows[0].clips.caption.push({valid:false,stage:false})],['unknown radius',f=>{f.stageClip.radii[0]=[NaN,15];}],['duplicate stage clip',f=>f.rows[0].clips.hit.push(f.stageClip)],['retired badge retains clip witness',f=>{f.rows[0].clips.badge=[f.stageClip];}]];
for(const [name,mutate] of cases)test('reject '+name,()=>{const active=['inactive rule retains stale badge','retired badge retains clip witness'].includes(name)?'remaining':'two';const f=frame(320,active);mutate(f);assert.throws(()=>assertActiveMarkerFrame(f,320,active));});
test('prior geometry admitted separate row captions that actually collide',()=>{const f=frame();const r=f.rows[1];r.caption=box(75,174,75,18);r.label=box(94,176,50,14);r.badge=box(77,175,12,16);assert(f.rows.every(oldShapeOK));assert.throws(()=>assertActiveMarkerFrame(f,320,'two'),/captions do not overlap/);});
test('tall stage may extend beyond viewport when both actual authored rows are fully in it',()=>{const f=frame();f.stage=box(8,-100,304,1000);f.stageClip.box=box(9,-99,302,998);assert(assertActiveMarkerFrame(f,320,'two'));});
test('rounded client corners, exact no tolerance, and one-axis real overflow',()=>{
 const c=clip(box(9,101,302,258),true,[[15,15],[15,15],[15,15],[15,15]]);
 assert(!insideClip(box(9,101,10,10),c));assert(!insideClip(box(8.9,170,10,10),c));
 assert(insideClip(box(18,110,10,10),c));assert(insideClip(box(9,170,10,10),c));
 assert(!insideClip(box(300,349,11,10),c));assert(insideClip(box(286,335,10,10),c));
 assert(insideClip(box(20,50,30,10),clip(box(9,101,302,258),false,[[0,0],[0,0],[0,0],[0,0]],true,false)));
 assert(!insideClip(box(8,50,30,10),clip(box(9,101,302,258),false,[[0,0],[0,0],[0,0],[0,0]],true,false)));
});
function capturedAuthoredScope(){
 // Execute only the exact authored script with a fake mount callback that
 // records supplied arguments. No fake product DOM/layout, no browser/HA.
 const html=authoredLayoutHTML(),script=html.split('<script type="module">')[1].split('</script>')[0].replace(/^\s*import[^\n]*\n/,'');let options,drillArgs,published;const host={isConnected:true},window={},document={querySelector:s=>{assert.equal(s,'#mount');return host;},hidden:false};
 new Function('mountNativeBrain','window','document',script)((h,z,o)=>{assert.equal(h,host);assert.deepEqual(z,[{anchor:spec.anchor,name:spec.zoneName}]);options=o;return {showZone:(...args)=>{drillArgs=args;},updateSensors(){},showActivePaths:(...args)=>{published=args;return true;}};},window,document);
 assert.equal(options.selectionScopeCurrent(spec.anchor),false);assert.equal(options.selectionScopeCurrent('binary_sensor.foreign'),false);
 options.onDrill(spec.anchor);assert.equal(options.selectionScopeCurrent(spec.anchor),true);assert.equal(options.selectionScopeCurrent('binary_sensor.foreign'),false);
 assert.deepEqual(drillArgs,[spec.anchor,spec.rules,spec.inputs,true,false,spec.members,spec.deviceScope]);assert(window.layoutReceipt.publish());
 assert.equal(published[0],spec.anchor);assert.deepEqual(published[1].map(r=>[r.input,r.rule,r.timer,r.light]),spec.rules.map((r,i)=>[spec.inputs[i].entity,r.entity,spec.timers[i],spec.outputs[i]]));
 window.layoutReceipt.retireFirst();assert.deepEqual(window.layoutReceipt.status(),{drills:1,phase:2,current:true});host.isConnected=false;assert.equal(options.selectionScopeCurrent(spec.anchor),false);
 return {args:drillArgs,selection:options.selectionScopeCurrent,published};
}
for(const file of ['../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/pilotsuite/web/app-panel/brain-v7.js'])test('exact product source full caption branch reachable only in separate admitted authored map '+file,()=>{
 const s=fs.readFileSync(path.resolve(__dirname,file),'utf8'),cut=(a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i);return s.slice(i,j);};
 const a=capturedAuthoredScope(),[anchor,rules,sensors,,,,deviceScope]=a.args,members=a.args[5];
 const inv=new Set([...sensors,...members].map(r=>r.entity));
 const complete=new Function('inventoryIds','rules','inventoryCoverage','scopedConcrete','inventoryName','memberName','manual','showRule',cut('function boundedCoverageConditions(','export function brainDenseCoverageProjection(')+cut('  const completeZoneGraph=','  function paintSelectedSegmentProof(')+'return completeZoneGraph([]);');
 const result=complete(()=>inv,rules,deviceScope.inventoryCoverage,inv,()=>null,id=>id,null,()=>{});
 // Old compact shape lacks own topologyUnavailable; no legitimate caption.
 assert.equal(complete(()=>inv,rules,{},inv,()=>null,id=>id,null,()=>{}),null);
 assert(result&&result.nodes.length===8&&result.configurationLinks.length===0&&result.links.length===6);
 assert.deepEqual(result.nodes.filter(n=>n.kind==='rule').map(n=>n.key),RULES.map(r=>r.key));
 assert.deepEqual(result.links,rules.flatMap((r,i)=>[[spec.inputs[i].entity,r.entity],[r.entity,spec.timers[i]],[r.entity,spec.outputs[i]]]));
 const caption=s.match(/else if\(whole\|\|denseBuilt\|\|selected&&\(!embedded\|\|node.kind==='helper'\)\)/);assert(caption);
 const predicate=new Function('whole','denseBuilt','selected','embedded','node','return '+caption[0].slice(8,-1));
 assert.equal(Boolean(predicate(false,null,null,false,{kind:'rule'})),false);assert.equal(Boolean(predicate(!!result,null,null,false,{kind:'rule'})),true);
});
test('exact browser clipping excerpt derives client not border, radius and unknown transform rejection (source-only)',()=>{
 const source=fs.readFileSync(path.join(__dirname,'brain_active_marker_layout_assert.cjs'),'utf8'),start=source.indexOf('  const overflowClips='),end=source.indexOf('  function clips(el)',start);assert(start>=0&&end>start);
 const style={contain:'none',overflowX:'hidden',overflowY:'hidden',clipPath:'none',maskImage:'none',clip:'auto',transform:'none',zoom:'1',borderLeftWidth:'1px',borderTopWidth:'1px',borderRightWidth:'1px',borderBottomWidth:'1px',borderTopLeftRadius:'16px',borderTopRightRadius:'16px',borderBottomRightRadius:'16px',borderBottomLeftRadius:'16px'};
 const stage={r:box(8,100,304,260),clientLeft:1,clientTop:1,clientWidth:302,clientHeight:258,s:style};
 const get=new Function('win','stage','rect',source.slice(start,end)+'return clippingAncestor;')({getComputedStyle:n=>n.s},stage,n=>n.r);
 const observed=get(stage);assert.deepEqual(observed,clip(box(9,101,302,258),true,[[15,15],[15,15],[15,15],[15,15]]));
 assert(!insideClip(box(8,174,75,18),observed));assert(!insideClip(box(9,101,9,10),observed));assert(insideClip(box(30,174,75,18),observed));
 assert.equal(get({...stage,s:{...style,clipPath:'inset(5px)'}}).valid,false);
 assert.equal(get({...stage,s:{...style,transform:'matrix(2,0,0,2,0,0)'}}).valid,false);
 assert.equal(get({...stage,s:{...style,overflowX:'clip',overflowClipMargin:'content-box 0px'}}).valid,false);
 assert.deepEqual(get({...stage,s:{...style,overflowX:'hidden',overflowY:'visible'}}),clip(box(9,101,302,258),false,[[15,15],[15,15],[15,15],[15,15]],true,false));
});

// Independent exact full callback source cases (no real browser/DOM credit).
{
'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test');
const {readActiveMarkerFrame,assertActiveMarkerFrame,RULES}=require('./brain_active_marker_layout_assert.cjs');
const box=(left,top,width,height)=>({left,top,right:left+width,bottom:top+height,width,height});
function callbackScene(){
 const base={display:'block',visibility:'visible',opacity:'1',overflowX:'visible',overflowY:'visible',clipPath:'none',webkitClipPath:'none',maskImage:'none',webkitMaskImage:'none',filter:'none',webkitFilter:'none',clip:'auto',transform:'none',zoom:'1',scale:'none',rotate:'none',translate:'none',contentVisibility:'visible',borderLeftWidth:'0px',borderTopWidth:'0px',borderRightWidth:'0px',borderBottomWidth:'0px',borderTopLeftRadius:'0px',borderTopRightRadius:'0px',borderBottomRightRadius:'0px',borderBottomLeftRadius:'0px',contain:'none'};
 const mk=(r,parent,extra={})=>({nodeType:1,isConnected:true,parentNode:parent,parentElement:parent,style:{...base},clientLeft:0,clientTop:0,clientWidth:r.width,clientHeight:r.height,closest:()=>null,getAttribute:()=>null,getBoundingClientRect:()=>r,querySelectorAll:()=>[],...extra});
 const doc={nodeType:9,parentNode:null};
 const stage=mk(box(8,100,304,260),doc,{ownerDocument:doc,clientLeft:1,clientTop:1,clientWidth:302,clientHeight:258});
 stage.style={...base,overflowX:'hidden',overflowY:'hidden',borderLeftWidth:'1px',borderTopWidth:'1px',borderRightWidth:'1px',borderBottomWidth:'1px',borderTopLeftRadius:'16px',borderTopRightRadius:'16px',borderBottomRightRadius:'16px',borderBottomLeftRadius:'16px'};
 doc.defaultView={innerWidth:320,innerHeight:780,getComputedStyle:n=>n.style,DOMMatrixReadOnly:class {constructor(v){const vals=/^matrix\(([^)]+)\)$/.exec(v)?.[1].split(',').map(Number);if(vals?.length!==6)throw Error('matrix');[this.a,this.b,this.c,this.d,this.e,this.f]=vals;this.is2D=true;}}};
 const rows=RULES.map((rule,i)=>{
  const x=40+i*100,pin=mk(box(x,130,44,44),stage,{title:rule.name}),caption=mk(box(x-12,174,75,18),pin,{getAttribute:k=>k==='aria-hidden'?'true':null}),
   label=mk(box(x+7,176,50,14),caption,{textContent:rule.name}),badge=mk(box(x-9,175,12,16),caption,{textContent:rule.number,getAttribute:k=>k==='aria-hidden'?'true':null});
  caption.querySelectorAll=sel=>sel===':scope > .brain-rule-node-caption-label'?[label]:[];
  pin.querySelectorAll=sel=>sel===':scope > .brain-rule-node-caption'?[caption]:sel==='.brain-live-path-number'?[badge]:[];
  return {pin,caption,label,badge};
 });
 stage.querySelectorAll=sel=>sel==='.brain-live-path-number'?rows.map(r=>r.badge):rows.filter((r,i)=>sel.includes(RULES[i].key)).map(r=>r.pin);
 const scene={locator:selector=>({key:RULES.find(r=>selector.includes(r.key))?.key}),getByRole:()=>({and:loc=>({count:async()=>1,evaluate:async(f,h)=>f(rows[RULES.findIndex(r=>r.key===loc.key)].pin,h)})}),evaluate:async(f,args)=>f(stage,args)};
 return {scene,rows,handles:rows.map(r=>r.pin)};
}
const getFrame=async change=>{const f=callbackScene();change?.(f.rows[0]);return readActiveMarkerFrame(f.scene,{handles:f.handles});};
test('exact actual frame callback accepts normal geometry, not an actual DOM claim',async()=>assert(assertActiveMarkerFrame(await getFrame(),320,'two')));
test('exact callback accepts ordinary own ellipsis overflow and safe translation',async()=>{
 const frame=await getFrame(r=>{r.label.style.overflowX=r.label.style.overflowY='hidden';r.label.style.textOverflow='ellipsis';r.label.style.borderLeftWidth='1px';r.label.clientLeft=1;r.label.clientWidth=48;r.label.style.transform='matrix(1,0,0,1,1,0)';});
 assert(assertActiveMarkerFrame(frame,320,'two'));
});
for(const [name,mutate] of [
 ['own label clip path entire area',r=>r.label.style.clipPath='inset(100%)'],
 ['own badge transparent mask',r=>r.badge.style.maskImage='linear-gradient(transparent, transparent)'],
 ['own label content visibility hidden',r=>r.label.style.contentVisibility='hidden'],
 ['own badge unsafe scale transform',r=>r.badge.style.transform='matrix(2,0,0,2,0,0)'],
 ['own label unsafe individual scale',r=>r.label.style.scale='2'],
 ['own label unsafe individual rotate',r=>r.label.style.rotate='45deg'],
 ['own badge unsafe filter',r=>r.badge.style.filter='opacity(0)'],
 ['own hit marker unsafe clip',r=>r.pin.style.clipPath='inset(100%)'],
 ['own caption unsafe mask',r=>r.caption.style.webkitMaskImage='linear-gradient(transparent, transparent)']
])test('exact callback rejects '+name,async()=>{const f=await getFrame(mutate);assert.throws(()=>assertActiveMarkerFrame(f,320,'two'));});

}

test('compact actual badge callback retains exact direct marker and 44px geometry without caption',()=>{
 const h=require('./brain_active_marker_layout_assert.cjs');
 const rect=(left,top,width,height)=>({left,right:left+width,top,bottom:top+height,width,height});
 const callback=new Function('window','getComputedStyle','return ('+h.readCompactMarkerGeometry.toString()+')')({innerWidth:320},node=>node.style);
 const make=(key,number)=>{const style={display:'block',visibility:'visible',opacity:'1'},pin={dataset:{brainKey:key,nodeType:'rule'},isConnected:true,style,getBoundingClientRect:()=>rect(40,100,44,44),querySelector:()=>null};const badge={textContent:number,parentElement:pin,isConnected:true,style,closest:()=>pin,getAttribute:()=> 'true',getBoundingClientRect:()=>rect(50,140,12,16)};return {pin,badge};};
 const a=make('automation.r0','1'),b=make('automation.r1','2');
 const expected=[{id:'automation.r0',number:'1',direct:true,fit:true},{id:'automation.r1',number:'2',direct:true,fit:true}];
 assert.deepEqual(callback([a.badge,b.badge]),expected);assert.deepEqual(callback([b.badge]),expected.slice(1));
 for(const mutate of [x=>x.pin.getBoundingClientRect=()=>rect(40,100,43,44),x=>x.pin.getBoundingClientRect=()=>rect(40,100,44,43),x=>x.badge.getBoundingClientRect=()=>rect(310,140,12,16),x=>x.badge.getBoundingClientRect=()=>rect(50,140,12,0),x=>x.badge.style.visibility='hidden',x=>x.badge.parentElement={},x=>x.pin.querySelector=()=>({}),x=>x.badge.getAttribute=()=>null,x=>x.pin.dataset.brainKey='automation.foreign',x=>x.pin.isConnected=false]){const changed=make('automation.r0','1');mutate(changed);assert.notDeepEqual(callback([changed.badge]),expected.slice(0,1));}
});
