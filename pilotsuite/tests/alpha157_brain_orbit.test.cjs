'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');

async function camera(endPinch,wheelTarget){
  const {orbitTools}=await import('../pilotsuite/web/brain-orbit.mjs');
  const element=()=>({children:[],append(child){this.children.push(child);},setAttribute(){},removeAttribute(){}});
  const host=element(),canvas=element(),document={createElement:element,activeElement:canvas};
  const captured=[];
  canvas.setPointerCapture=id=>captured.push(id);
  canvas.clientHeight=180;
  let active=true,frames=0;
  const orbit=orbitTools({document,canvas,host,endPinch,wheelTarget,render(){frames++;},usable:()=>active,
    listen(node,name,fn){node[name]=fn;}});
  const pointer=(type,id,x,y=0,extra={})=>canvas[type]({pointerId:id,clientX:x,clientY:y,
    button:0,isPrimary:id===1,pointerType:'touch',...extra});
  const wheel=(deltaY,extra={})=>{
    let prevented=false;
    canvas.wheel({deltaY,preventDefault(){prevented=true;},...extra});
    return prevented;
  };
  return {orbit,canvas,document,pointer,wheel,captured,bar:host.children[0].children,
    frames:()=>frames,stop(){active=false;}};
}
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-10,`${actual} ≠ ${expected}`);

for(const firstUp of [1,2])test(`pinch keeps heading, rebases finger ${3-firstUp} and suppresses both releases`,async()=>{
  const {orbit,pointer,captured,bar}=await camera();
  pointer('pointerdown',1,0);
  pointer('pointermove',1,10);
  const heading=orbit.direction();
  pointer('pointerdown',2,110);
  assert.deepEqual(captured,[1,2]);
  pointer('pointermove',2,110.5);
  close(orbit.zoom,1.005);
  pointer('pointermove',1,-39.5);
  close(orbit.zoom,1.5);
  assert.ok(bar.some(b=>b.textContent==='150 %'));
  assert.deepEqual(orbit.direction(),heading);
  pointer('pointerup',firstUp);
  pointer('lostpointercapture',firstUp);
  assert.equal(orbit.dragging,true);
  assert.equal(orbit.consume(),true);
  const remaining=3-firstUp,x=remaining===1?-39.5:110.5;
  pointer('pointermove',remaining,x);
  assert.deepEqual(orbit.direction(),heading);
  pointer('pointermove',remaining,x+10);
  const reference=await camera();
  reference.pointer('pointerdown',1,0);
  reference.pointer('pointermove',1,20);
  assert.deepEqual(orbit.direction(),reference.orbit.direction());
  pointer('pointerup',remaining);
  assert.equal(orbit.dragging,false);
  assert.equal(orbit.consume(),true);
  pointer('pointerdown',1,42);
  pointer('pointerup',1,42);
  assert.equal(orbit.consume(),false);
});

test('pinch settles once after both releases, remembering cancellation of either contact',async()=>{
  const results=[];
  const {orbit,pointer,stop}=await camera(ok=>results.push([ok,orbit.dragging,orbit.zoom]));
  for(const end of ['pointerup','pointercancel','lostpointercapture','pointerleave']){
    pointer('pointerdown',1,0);pointer('pointerdown',2,100);
    orbit.center();pointer('pointermove',2,109);
    pointer(end,1);pointer('lostpointercapture',1);
    assert.deepEqual(results,[]);
    pointer('pointerup',2);pointer('lostpointercapture',2);
    assert.deepEqual(results.splice(0),[[end==='pointerup',false,1.09]]);
  }
  pointer('pointerdown',1,0);pointer('pointerup',1);
  pointer('pointerdown',1,0);pointer('pointerdown',2,100);
  stop();pointer('pointerup',2);pointer('pointerup',1);
  assert.deepEqual(results,[]);
});

test('pinch uses both axes and the current camera scale, including center and the existing limits',async()=>{
  const {orbit,pointer,canvas}=await camera();
  canvas.keydown({key:'+',preventDefault(){}});
  pointer('pointerdown',1,0,0);
  pointer('pointerdown',2,60,80);
  pointer('pointermove',2,90,120);
  close(orbit.zoom,1.8);
  close(orbit.center(),1.8);
  assert.equal(orbit.zoom,1);
  pointer('pointermove',2,99,132);
  close(orbit.zoom,1.1);
  pointer('pointermove',2,1200,1600);
  assert.equal(orbit.zoom,3.75);
  pointer('pointermove',2,6,8);
  assert.equal(orbit.zoom,.7);
});

test('a stationary pair never picks, and a collapsed span or third contact introduces no jump',async()=>{
  const {orbit,pointer}=await camera();
  pointer('pointerdown',1,0);
  pointer('pointerdown',2,0);
  pointer('pointermove',2,100);
  assert.equal(orbit.zoom,1);
  pointer('pointerdown',3,90);
  pointer('pointermove',2,50);
  pointer('pointermove',1,10);
  pointer('pointerup',3);
  assert.equal(orbit.zoom,1);
  pointer('pointermove',2,60);
  close(orbit.zoom,1.25);
  pointer('pointerup',2);
  pointer('pointerup',1);
  assert.equal(orbit.consume(),true);
  pointer('pointerdown',1,0);
  pointer('pointerdown',2,100);
  pointer('pointerup',1);
  pointer('pointerup',2);
  assert.equal(orbit.consume(),true);
});

test('translating the pair at a zoom limit cannot leave a permanent change',async()=>{
  for(const [deltaY,expected,dx] of [[-200,3.75,20],[200,.7,-20]]){
    const {orbit,pointer,wheel}=await camera();
    for(let i=0;i<4;i++)wheel(deltaY);
    assert.equal(orbit.zoom,expected);
    pointer('pointerdown',1,0);
    pointer('pointerdown',2,100);
    pointer('pointermove',2,100+dx);
    pointer('pointermove',1,dx);
    close(orbit.zoom,expected);
  }
});

test('missing pointer capture cannot strand an active gesture outside the canvas',async()=>{
  const {orbit,pointer,canvas}=await camera();
  canvas.setPointerCapture=()=>{throw new Error('pointer no longer active');};
  pointer('pointerdown',1,5);
  pointer('pointerleave',1);
  assert.equal(orbit.dragging,false);
  assert.equal(orbit.consume(),true);
  pointer('pointerdown',1,5);
  pointer('pointerup',1,5);
  assert.equal(orbit.consume(),false);
});

test('cancellation and capture loss discard stale moves and never become a tap',async()=>{
  for(const end of ['pointercancel','lostpointercapture']){
    const {orbit,pointer,frames}=await camera();
    pointer('pointerdown',1,2);
    pointer(end,1);
    pointer('pointermove',1,50);
    assert.equal(orbit.dragging,false);
    assert.equal(orbit.consume(),true);
    pointer('pointerdown',1,2);
    pointer('pointerdown',2,42);
    pointer(end,2);
    pointer('pointermove',2,122);
    pointer('pointerup',1);
    assert.equal(frames(),0);
    assert.equal(orbit.consume(),true);
  }
});

test('primary drag, tap tolerance, camera buttons and keyboard remain independent of other pointers',async()=>{
  const {orbit,pointer,canvas,bar}=await camera(),start=orbit.direction();
  const mouse={pointerType:'mouse'};
  pointer('pointerdown',1,0,0,{...mouse,button:2});
  assert.equal(orbit.dragging,false);
  pointer('pointerdown',1,0,0,mouse);
  pointer('pointerdown',2,20);
  pointer('pointermove',2,35);
  pointer('pointermove',1,3,2,mouse);
  pointer('pointerup',1,3,2,mouse);
  assert.equal(orbit.consume(),false);
  assert.deepEqual(orbit.direction(),start);
  assert.equal(orbit.zoom,1);
  bar.find(b=>b.textContent==='+').click();
  assert.equal(orbit.zoom,1.26);
  pointer('pointerdown',1,0,0,mouse);
  pointer('pointermove',1,10,0,mouse);
  pointer('pointerup',1,10,0,mouse);
  assert.equal(orbit.consume(),true);
  assert.notDeepEqual(orbit.direction(),start);
  canvas.keydown({key:'Home',preventDefault(){}});
  assert.equal(orbit.zoom,1);
  assert.deepEqual(orbit.direction(),start);
});

test('a wheel burst crosses the gap and limit but releases on leave or pause',async()=>{
  const {canvas,document,wheel,orbit}=await camera(null,e=>e.clientX===40);
  document.activeElement=null;
  const fire=(x,t,dy=-500)=>wheel(dy,{clientX:x,clientY:80,timeStamp:t});
  assert.equal(fire(60,20),false);
  assert.equal(fire(40,30),true);
  for(const t of [60,110,175,240,315])assert.equal(fire(60,t),true);
  assert.equal(orbit.zoom,3.75);
  assert.equal(fire(60,570,24),false);
  assert.equal(fire(40,600),true);
  canvas.pointerleave({pointerId:1});
  assert.equal(fire(60,640,24),false);
});

test('wheel preserves fractional trackpad steps, line/page units, page scroll and browser zoom',async()=>{
  const {orbit,wheel,canvas,document,frames,stop}=await camera();
  document.activeElement=null;
  assert.equal(wheel(-1),false);
  document.activeElement=canvas;
  for(const extra of [{ctrlKey:true},{metaKey:true},{defaultPrevented:true},{cancelable:false}])
    assert.equal(wheel(-1,extra),false);
  for(const delta of [0,NaN,Infinity])assert.equal(wheel(delta),false);
  assert.equal(frames(),0);
  assert.equal(wheel(-.5),true);
  close(orbit.zoom,Math.exp(.001));
  assert.equal(wheel(.5),true);
  close(orbit.zoom,1);
  wheel(-2,{deltaMode:1});
  close(orbit.zoom,Math.exp(.064));
  wheel(1,{deltaMode:2});
  close(orbit.zoom,Math.exp(.064-.36));
  stop();
  assert.equal(wheel(-120),false);
  assert.equal(frames(),4);
});

test('orbit state is local JSON, rejects invalid poses atomically and never replays input',async()=>{
  const {orbit,wheel,canvas,frames,bar,pointer}=await camera();
  const start=orbit.capture();
  wheel(-55);
  for(const key of ['ArrowRight','ArrowDown'])canvas.keydown({key,preventDefault(){}});
  const moved=JSON.parse(JSON.stringify(orbit.capture())),direction=orbit.direction();
  const before=frames();
  assert.equal(orbit.restore(start),true);
  assert.equal(orbit.restore(moved),true);
  assert.deepEqual(orbit.direction(),direction);
  assert.ok(bar.some(b=>b.textContent===Math.round(moved.zoom*100)+' %'));
  for(const invalid of [null,{}, {...start,pitch:1.27},{...start,yaw:NaN},{...start,zoom:.1},{...start,zoom:4}]){
    assert.equal(orbit.restore(invalid),false);
    assert.deepEqual(orbit.capture(),moved);
  }
  pointer('pointerdown',1,22);
  assert.equal(orbit.restore(start),false);
  pointer('pointerup',1,22);
  assert.equal(frames(),before);
});

// Mount the real segment, inspect its GPU frame and pick its drawn marker.
// Use the packaged atlas and the inert GL protocol fixture, without a browser.
async function mount(t,grouped,{snapshot='s',device='dev',reducedMotion=true,status='0 lx',report=snapshot,mixed=false,timer=false,overview=false,shared=null,light=null,pathRules=null,beforeAtlas=null,configure=null,zonePresence=null,brainValuePreferences=null}={}){
  const {renderBrainScene3D,connectBrainRules}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const {BRAIN_DESIGN_MESH}=await import('../pilotsuite/web/brain-semantic-mesh.mjs');
  const {makeBrainGLProtocolFixture}=await import('./new_domain/brain-scene-renderer.test.mjs');
  const gl=makeBrainGLProtocolFixture(assert);
  const scope={zone_id:'z',snapshot_id:snapshot,revision:snapshot},membership={id:'m',basis:['direct']};
  const geometry=BRAIN_DESIGN_MESH.slots[0].geometry;
  const scene={schema:'pilotsuite.passive-brain-scene/1',snapshot_id:snapshot,
    members:[{id:'m',snapshot_id:snapshot,memberships:[{...scope,basis:membership.basis}]}],
    zones:[{scope,zone:{...scope,memberships:[membership]},geometry,geometry_status:'supplied',
      placements:[{member_id:'m',membership,position_status:'supplied',position:geometry.center}]}]};
  if(pathRules){
    const moduleScope={...scope,module_id:'light'};
    scene.zones[0].modules=[{scope:moduleScope,ruleProjection:{
      schema:'pilotsuite.passive-rule-flow/1',scope:moduleScope,rules:pathRules,evidence:[]}}];
  }
  const extras=mixed?[
    ['minutes','input_number','0 min'],['lux','sensor','0 lx'],['rule','automation','off'],['prior','sensor','99 lx']
  ]:[];
  if(timer)extras.push(['after','timer','Inaktiv']);
  for(const [id] of extras){
    const membership={id,basis:['direct']};
    scene.members.push({id,snapshot_id:snapshot,memberships:[{...scope,basis:membership.basis}]});
    scene.zones[0].zone.memberships.push(membership);
    scene.zones[0].placements.push({member_id:id,membership,position_status:'supplied',position:geometry.center});
  }
  t.mock.method(globalThis,'fetch',async url=>{
    const file=require('node:path').basename(url.pathname);
    assert.match(file,/^brain-anatomy-(?:indices-v1\.bin|vertices-v1\.bin|segments-v1\.json)$/);
    return new Response(require('node:fs').readFileSync(require('node:path').join(__dirname,'../pilotsuite/web/app-panel',file)));
  });
  const calls=[];
  const doc={documentElement:{dataset:{brainAtlas:'anatomy-v1'}},
    defaultView:{Event,requestAnimationFrame(f){calls.push('frame');if(reducedMotion)f();return 1;},cancelAnimationFrame(){}},
    createElement:tag=>Object.assign(new Element(),{tag})};
  class Element extends EventTarget{
    children=[];style={setProperty(){}};dataset={};attrs={};value='';isConnected=true;
    scrollIntoView(){calls.push('scroll');}
    get lastElementChild(){return this.children.at(-1);}
    append(...items){for(const i of items){i.parentElement=this;this.children.push(i);}}
    replaceChildren(...items){this.children=[];this.append(...items);}
    remove(){this.parentElement.children=this.parentElement.children.filter(i=>i!==this);}
    removeAttribute(k){delete this.attrs[k];}
    setAttribute(k,v){this.attrs[k]=v;}
    getBoundingClientRect(){return {width:320,height:230,left:21,top:15};}
    getContext(type){
      if(type==='webgl')return gl;
      return {clearRect(){},drawImage:source=>{this.matrix=source.matrix??gl.matrices.at(-1);},
        beginPath(){},arc:(x,y)=>{this.point={clientX:21+x*320/this.width,clientY:15+y*230/this.height};},
        moveTo(){},lineTo(){},fill(){},stroke(){}};
    }
    emit(type,args){return this.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),args));}
    focus(){calls.push('focus');doc.activeElement=this;this.emit('focus');}
  }
  if(overview)doc.defaultView.ResizeObserver=class{
    constructor(fn){doc.resize=fn;}
    observe(node){(doc.observed??=[]).push(node);}
    disconnect(){doc.observed=[];}
  };
  if(shared){
    const members=[];
    for(const i of [1,2]){
      const other={...scope,zone_id:'z'+i},geometry=BRAIN_DESIGN_MESH.slots[i].geometry;
      const link={id:shared.member,basis:['direct']};
      members.push({...other,basis:link.basis});
      scene.zones.push({scope:other,zone:{...other,memberships:[link]},geometry,geometry_status:'supplied',
        placements:[{member_id:link.id,membership:link,position_status:'supplied',position:geometry.center}]});
    }
    scene.members.push({id:shared.member,snapshot_id:snapshot,memberships:members});
  }
  const rules=mixed?[{id:'automation.rule',member:'rule',state:'off',refs:[]}]:[];
  const networks=new Map([[scope.zone_id,rules]]);
  if(shared)for(const z of scene.zones.slice(1))networks.set(z.scope.zone_id,[shared]);
  configure?.(scene,BRAIN_DESIGN_MESH.slots,networks);
  const out=renderBrainScene3D(doc,scene,{selectedScope:scope,reducedMotion,formatMember:()=> 'Lux',
    onIntent:()=>calls.push('intent')});
  t.after(()=>out.dispose());
  if(overview)out.element.dataset.overview='true';
  const host=new Element(),walk=n=>[n,...n.children.flatMap(walk)],find=(n,cls)=>walk(n).find(e=>e.className===cls);
  const row={member_id:'m',snapshot_id:snapshot,entity_id:'sensor.test',domain:'sensor',status,
    device_id:grouped?device:null,
    ...(light?{entity_id:'light.m',domain:'light',state:'off',status:'Aus',quickTitle:'Einschalten'}:{})};
  const devices=grouped?[{device_id:device,label:'Lampe',members:[row]}]:[];
  const metadata=new Map([['m',{...row,snapshot_id:report}]]);
  for(const [id,domain,status] of extras)metadata.set(id,{member_id:id,entity_id:domain+'.'+id,
    snapshot_id:id==='prior'?'previous':snapshot,domain,status,device_id:null});
  const refresh=connectBrainRules(out.element,null,new Map(),metadata,null,networks,
    id=>{
      const invoke=()=>calls.push('command');
      if(!light)return {title:'Quick',invoke};
      if(id!=='m'||!['on','off'].includes(light.state))return null;
      return {title:light.state==='on'?'Ausschalten':'Einschalten',invoke,dim(parent,part){
        if(light.state!=='on'||!Number.isInteger(light.brightnessPct))return null;
        const wrapper=new Element(),slider=new Element();
        slider.dataset.directPart=part;wrapper.append(slider);parent.append(wrapper);
        return slider;
      }};
    },{host,devices,zonePresence,brainValuePreferences});
  beforeAtlas?.(doc,refresh);
  await new Promise(resolve=>out.element.addEventListener('ps-atlas-ready',resolve,{once:true}));
  const mirror=find(host,'ps-segment-view'),select=find(host,'ps-segment-select');
  const main=find(out.element,'ps-brain-3d__canvas');
  assert.equal(find(out.element,'ps-mini__view'),undefined,'no third viewport');
  return {mirror,select,main,host,gl,doc,calls,out,walk,find,element:out.element,refresh,scene};
}

test('Live timer captions stay in step on both brain surfaces without a control or camera move',async t=>{
  const {refreshBrainReadings,captureBrainView}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const {host,element,walk,find,select,calls}=await mount(t,true,{light:{state:'off'},timer:true});
  const helper=walk(host).find(e=>e.dataset.segmentMember==='after');
  helper.onclick();
  walk(element).find(e=>e.attrs['data-shape-id']).emit('click');
  const point=walk(element).find(e=>e.attrs['data-brain-member']==='after');
  const reading=find(host,'ps-segment-reading');
  const camera=captureBrainView(element);
  calls.length=0;
  for(const [state,text] of [['active','Aktiv gemeldet · Geplantes Ende 10:20 UTC'],
      ['paused','Pausiert · Restzeit 0:01:37'],['unknown','Unbekannt'],['idle','Inaktiv']]){
    assert.equal(refreshBrainReadings(element,new Map([['after',{state,text}]])),true);
    for(const row of [helper,point,reading]){
      assert.ok(row.textContent.includes(text),row.textContent);
      if(state!=='active')assert.doesNotMatch(row.textContent,/Geplantes Ende/);
      if(state!=='paused')assert.doesNotMatch(row.textContent,/Restzeit/);
    }
    assert.equal(select.value,'after');
    assert.equal(point.dataset.power,'');
    assert.deepEqual(captureBrainView(element),camera);
    assert.deepEqual(calls,[]);
  }
});

test('External brain readings repaint existing group, entity and helper without resetting either camera or acting',async t=>{
  const {captureBrainView,refreshBrainReadings}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const light={state:'off'};
  const {host,element,mirror,main,doc,walk,select,find,calls}=await mount(t,true,{mixed:true,light});
  const part=(root,name)=>walk(root).find(e=>e.dataset.directPart===name);
  const reading=find(host,'ps-segment-reading');
  const group=walk(host).find(e=>e.dataset.segmentDevice==='dev');
  const helper=walk(host).find(e=>e.dataset.segmentMember==='minutes');
  helper.onclick();
  walk(element).find(e=>e.attrs['data-shape-id']).emit('click');
  const device=walk(element).find(e=>e.dataset.brainDevice==='dev');
  const member=id=>walk(element).find(e=>e.attrs['data-brain-member']===id);
  const lamp=member('m');
  const update=(value,minutes)=>{
    Object.assign(light,value);
    const rows=new Map([['m',value]]);
    if(minutes!==undefined)rows.set('minutes',{state:String(minutes),numeric:minutes,unit:'min',text:minutes+' min'});
    return refreshBrainReadings(element,rows);
  };
  assert.equal(group.dataset.power,'off');assert.equal(device.dataset.power,'off');
  calls.length=0;
  assert.equal(update({state:'on',brightnessPct:40,text:'Ein · 40 %'},7),true);
  for(const b of [device,group,lamp]){
    assert.equal(b.dataset.power,'on');assert.match(b.textContent,/Ein · 40 %/);
  }
  assert.match(helper.textContent,/7 min/);assert.match(member('minutes').textContent,/7 min/);
  assert.match(reading.textContent,/7 min/);assert.equal(select.value,'minutes');
  assert.equal(refreshBrainReadings(element,new Map(['absent','lux','prior'].map(id=>[id,light]))),false);
  assert.deepEqual(calls,[]);

  update({state:'off',text:'Aus'},0);
  assert.match(reading.textContent,/0 min/);
  group.onclick();
  const entity=walk(host).find(e=>e.dataset.segmentMember==='m');
  entity.onclick();device.emit('click');lamp.emit('click');
  main.emit('keydown',{key:'ArrowLeft'});mirror.emit('keydown',{key:'+'});
  const before=captureBrainView(element);
  const quick=walk(element).find(e=>e.dataset.brainQuick==='');
  assert.match(quick.textContent,/Einschalten/);
  assert.equal(part(host,'segment-brightness'),undefined);
  const sliders=()=>[part(host,'segment-brightness'),part(element,'brain-brightness')];
  calls.length=0;
  update({state:'on',brightnessPct:21,text:'Ein · 21 %'});
  const [segmentDim,brainDim]=sliders();
  assert.ok(segmentDim&&brainDim);
  assert.match(part(host,'segment').textContent,/Ausschalten/);
  assert.match(quick.textContent,/Ausschalten/);
  assert.deepEqual(calls,[]);
  brainDim.focus();calls.length=0;
  update({state:'on',brightnessPct:62,text:'Ein · 62 %'});
  assert.equal(sliders()[0],segmentDim);assert.equal(sliders()[1],brainDim);
  assert.equal(doc.activeElement,brainDim);assert.equal(member('m'),lamp);
  assert.equal(walk(host).find(e=>e.dataset.segmentMember==='m'),entity);
  for(const value of [reading.textContent,entity.title,entity.textContent,lamp.attrs['aria-description'],
    find(element,'ps-cortex__hover').textContent,select.children.find(o=>o.value==='m').textContent])
    assert.match(value,/Ein · 62 %/);
  assert.ok(walk(element).some(e=>e.className==='ps-brain-symbol'&&e.dataset.power==='on'));
  assert.deepEqual(captureBrainView(element),before);
  assert.deepEqual(calls,[]);
  select.focus();calls.length=0;
  update({state:'unavailable',text:'Nicht verfügbar'});
  assert.deepEqual(sliders(),[undefined,undefined]);
  assert.equal(quick.hidden,true);assert.ok(!part(host,'segment')||part(host,'segment').hidden);
  assert.equal(lamp.dataset.power,'unknown');assert.match(reading.textContent,/Nicht verfügbar/);
  update({state:'on',brightnessPct:0,text:'Ein · 0 %'});
  assert.ok(sliders().every(Boolean));assert.equal(quick.hidden,false);
  assert.match(reading.textContent,/Ein · 0 %/);
  assert.equal(doc.activeElement,select);assert.deepEqual(captureBrainView(element),before);
  assert.ok(!walk(element).some(e=>e.dataset.pulse==='true'||e.dataset.started==='true'));
  assert.deepEqual(calls,[]);
});

test('Brain updates both captions for the exact helper step in place and on reopening the zone',async t=>{
  const {captureBrainView,refreshBrainReadings}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const rule=rule_id=>({rule_id,rule_revision:'r1',label:'Nachlauf',nodes:[
    {node_id:'start',member_id:'m',kind:'trigger',label:'Licht'},
    {node_id:'step',member_id:'minutes',kind:'condition',label:'gemeldet 5 min'},
    {node_id:'wait',member_id:null,kind:'action',label:'delay'}
  ],edges:[['start','step'],['step','wait']].map(([from_node_id,to_node_id],i)=>({
    edge_id:'e'+i,from_node_id,to_node_id,configured:true,historical_evidence:[],current:{state:'unknown',evidence_ids:[]}}))});
  const pathRules=[rule('automation.rule'),rule('automation.other')],original=structuredClone(pathRules);
  const {element,walk,find,main,calls,doc}=await mount(t,false,{mixed:true,pathRules});
  const open=()=>walk(element).find(e=>e.attrs['data-shape-id']).emit('click');
  const edge=(i,id='automation.rule')=>walk(element).findLast(e=>e.attrs['data-rule-id']===id&&e.attrs['data-edge-id']==='e'+i);
  const labels=(n,revision='r1')=>new Map([['automation.rule',{revision,
    nodes:new Map([['start','Licht'],['step','gemeldet '+n+' min'],['wait','delay']])}]]);
  open();main.emit('keydown',{key:'ArrowLeft'});main.focus();
  const pose=captureBrainView(element),first=edge(0);
  assert.match(first.textContent,/gemeldet 5 min/);
  calls.length=0;
  const next=labels(7);
  refreshBrainReadings(element,new Map([['minutes',{state:'7',numeric:7,unit:'min',text:'7 min'}]]),next);
  assert.equal(edge(0),first);assert.match(first.textContent,/Licht → gemeldet 7 min/);
  assert.match(edge(1).textContent,/gemeldet 7 min → Wartezeit.*Konfiguriert/);
  assert.match(edge(0,'automation.other').textContent,/gemeldet 5 min/);
  refreshBrainReadings(element,new Map(),labels(13,'r2'));
  assert.match(first.textContent,/gemeldet 7 min/);
  assert.deepEqual(captureBrainView(element),pose);assert.equal(doc.activeElement,main);assert.deepEqual(calls,[]);
  const close=()=>find(element,'ps-brain-3d__controls').children[0].emit('click');
  close();next.get('automation.rule').nodes.clear();open();
  assert.match(edge(0).textContent,/gemeldet 7 min/);
  close();refreshBrainReadings(element,new Map(),labels(0));open();
  assert.match(edge(1).textContent,/gemeldet 0 min → Wartezeit/);
  assert.deepEqual(pathRules,original);
});

test('External brain readings cannot attach to stale metadata or a detached or disposed panel',async t=>{
  const {refreshBrainReadings}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const changes=new Map([['m',{state:'on',text:'Ein'}]]);
  const stale=await mount(t,false,{light:{state:'off'},report:'old'});
  assert.equal(refreshBrainReadings(stale.element,changes),false);
  const {element,out}=await mount(t,false,{light:{state:'off'}});
  element.isConnected=false;
  assert.equal(refreshBrainReadings(element,changes),false);
  element.isConnected=true;out.dispose();
  assert.equal(refreshBrainReadings(element,changes),false);
});

for(const grouped of [false,true])test(grouped?
  'wheel over a physical device enters its entities and zooming out collapses them without actuation':
  'embedded zone camera turns and continuously zooms without moving the main camera',async t=>{
  const {mirror,select,main,host,gl,doc}=await mount(t,grouped);
  const home=mirror.matrix,wide=gl.matrices.at(-1);
  assert.ok(home&&mirror.point);
  assert.equal(mirror.tabIndex,0);
  assert.notEqual(mirror.attrs['aria-hidden'],'true');
  assert.equal(mirror.emit('wheel',{deltaY:-.5}),true);
  const mouse={pointerId:1,isPrimary:true,pointerType:'mouse',button:0,clientX:60,clientY:100};
  mirror.emit('pointerdown',mouse);
  assert.equal(doc.activeElement,mirror);
  mirror.emit('pointermove',{...mouse,clientX:100});
  mirror.emit('pointerup',{...mouse,clientX:100});
  if(grouped){
    const rotatedPose=mirror.matrix;
    assert.equal(host.dataset.level,'zone');
    for(let i=0;i<4;i++){
      const before=mirror.matrix;
      assert.equal(mirror.emit('wheel',{...mirror.point,deltaY:-5}),false);
      assert.equal(host.dataset.level,'zone');
      assert.notDeepEqual(mirror.matrix,before);
    }
    assert.equal(mirror.emit('wheel',{...mirror.point,deltaY:-45}),false);
    assert.equal(host.dataset.selectedDevice,'dev');
    assert.equal(host.dataset.level,'device');
    assert.equal(select.value,'');
    assert.notDeepEqual(mirror.matrix,home);
    assert.deepEqual(gl.matrices.at(-1),wide);
    mirror.emit('keydown',{key:'-'});
    assert.equal(host.dataset.level,'zone');
    assert.equal(host.dataset.selectedDevice,undefined);
    assert.equal(select.value,'');
    assert.deepEqual(mirror.matrix,rotatedPose);
    return;
  }
  const rotated=mirror.matrix;
  assert.notDeepEqual(rotated,home);
  mirror.emit('click',mirror.point);
  assert.equal(select.value,'');
  assert.equal(mirror.emit('wheel',{deltaY:-.5,ctrlKey:true}),true);
  assert.deepEqual(mirror.matrix,rotated);
  assert.equal(mirror.emit('wheel',{deltaY:-.5}),false);
  assert.notDeepEqual(mirror.matrix,rotated);
  assert.deepEqual(gl.matrices.at(-1),wide);
  assert.notDeepEqual(mirror.matrix,home);
  const point={...mouse,...mirror.point};
  mirror.emit('pointerdown',point);mirror.emit('pointerup',point);mirror.emit('click',point);
  assert.equal(select.value,'m');
  const detail=mirror.matrix;
  main.emit('keydown',{key:'ArrowRight'});
  assert.deepEqual(mirror.matrix,detail);
  assert.notDeepEqual(mirror.matrix,home);
  assert.notDeepEqual(gl.matrices.at(-1),wide);
  mirror.emit('keydown',{key:'Home'});
  assert.deepEqual(mirror.matrix,home);
  assert.equal(select.value,'m');
});

test('a fast wheel burst retargets the current flight instead of swallowing the next two outward steps',async t=>{
  const {captureBrainView}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const view=await mount(t,true,{reducedMotion:false});
  const pending=new Map(),win=view.doc.defaultView;
  let token=0;
  win.matchMedia=()=>({matches:false});
  win.requestAnimationFrame=fn=>{pending.set(++token,fn);return token;};
  win.cancelAnimationFrame=id=>pending.delete(id);
  const settle=()=>{
    for(let i=0;i<6;i++){
      const frame=[...pending.values()];
      pending.clear();
      for(const fn of frame)fn(i*100);
    }
    assert.equal(pending.size,0);
  };
  view.walk(view.element).find(b=>b.attrs['data-shape-id']).emit('click');settle();
  view.walk(view.element).find(b=>b.dataset.brainDevice==='dev').emit('click');settle();
  view.walk(view.element).find(b=>b.attrs['data-brain-member']==='m').emit('click');settle();
  assert.equal(captureBrainView(view.element).level,'member');
  view.main.focus();
  for(const next of ['device','zone','full']){
    view.main.emit('wheel',{deltaY:120,clientX:110,clientY:100});
    assert.equal(captureBrainView(view.element).level,next);
    assert.equal(pending.size,1);
  }
  settle();
  assert.equal(captureBrainView(view.element).level,'full');
  assert.equal(view.doc.activeElement,view.main);
});

for(const grouped of [false,true])test('One outward step per level returns to the atlas, grouped='+grouped,async t=>{
  const {captureBrainView}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const view=await mount(t,grouped);
  view.walk(view.element).find(b=>b.attrs['data-shape-id']).emit('click');
  if(grouped)view.walk(view.element).find(b=>b.dataset.brainDevice==='dev').emit('click');
  view.walk(view.element).find(b=>b.attrs['data-brain-member']==='m').emit('click');
  const before=view.calls.length;
  assert.equal(captureBrainView(view.element).level,'member');
  for(const next of grouped?['device','zone','full']:['zone','full']){
    view.main.emit('keydown',{key:'-'});
    assert.equal(captureBrainView(view.element).level,next);
    assert.equal(captureBrainView(view.element).orbit.zoom,1);
  }
  assert.equal(view.calls.length,before);
});

for(const grouped of [false,true])test('view survives a fresh snapshot without animation, focus, scroll or intent, grouped='+grouped,async t=>{
  const {captureBrainView,restoreBrainView}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const old=await mount(t,grouped);
  const pick=()=>{old.select.value='m';old.select.emit('change');};
  if(grouped)pick();
  pick();
  old.mirror.emit('keydown',{key:'ArrowUp'});
  old.mirror.emit('keydown',{key:'+'});
  old.walk(old.element).find(b=>b.attrs['data-shape-id']).emit('click');
  if(grouped)old.walk(old.element).find(b=>b.dataset.brainDevice==='dev').emit('click');
  old.walk(old.element).find(b=>b.attrs['data-brain-member']==='m').emit('click');
  old.main.emit('keydown',{key:'ArrowLeft'});
  // Magnify before saving. A minus step at 100% now leaves the selected entity.
  old.main.emit('keydown',{key:'+'});
  const saved=JSON.parse(JSON.stringify(captureBrainView(old.element)));
  assert.equal(saved.level,'member');assert.equal(saved.member_id,'m');
  assert.equal(saved.segmentMember,'m');assert.equal(saved.segmentDevice,grouped?'dev':null);
  const now=await mount(t,grouped,{snapshot:'s2',status:'42 lx',reducedMotion:false});
  const initial=captureBrainView(now.element);
  for(const bad of [{zone_id:'other'},{shape_id:'other'},{device_id:'other'},{member_id:'other'},
    {segmentMember:'other'},{segmentDevice:'other'},{level:'zone'},{segment:{...saved.segment,zoom:12}}]){
    assert.equal(restoreBrainView(now.element,{...saved,...bad}),false);
    assert.deepEqual(captureBrainView(now.element),initial);
  }
  assert.equal(restoreBrainView(now.element,saved),true);
  assert.deepEqual(captureBrainView(now.element),saved);
  assert.deepEqual(now.gl.matrices.at(-1),old.gl.matrices.at(-1));
  assert.deepEqual(now.mirror.matrix,old.mirror.matrix);
  assert.equal(now.select.value,'m');
  assert.match(now.find(now.host,'ps-segment-reading').textContent,/42 lx/);
  assert.deepEqual(now.calls,[]);
  assert.equal(restoreBrainView(now.element,initial),true);
  assert.equal(now.select.value,'');
  assert.deepEqual(captureBrainView(now.element),initial);
  assert.deepEqual(now.calls,[]);
  now.element.isConnected=false;
  assert.equal(restoreBrainView(now.element,saved),false);
  assert.equal(captureBrainView(now.element),null);
  now.element.isConnected=true;
  assert.deepEqual(captureBrainView(now.element),initial);
  if(grouped){
    const changed=await mount(t,true,{device:'different'});
    assert.equal(restoreBrainView(changed.element,saved),false);
  }
  now.out.dispose();
  assert.equal(captureBrainView(now.element),null);
  assert.equal(restoreBrainView(now.element,saved),false);
});

test('device-only and zone views restore without inventing a selected member or accepting stale metadata',async t=>{
  const {captureBrainView,restoreBrainView}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const old=await mount(t,true);
  old.walk(old.element).find(b=>b.attrs['data-shape-id']).emit('click');
  const zone=captureBrainView(old.element);
  old.walk(old.element).find(b=>b.dataset.brainDevice==='dev').emit('click');
  old.select.value='m';old.select.emit('change');
  const device=captureBrainView(old.element);
  assert.equal(device.level,'device');assert.equal(device.segmentDevice,'dev');
  const now=await mount(t,true,{snapshot:'s2',reducedMotion:false});
  for(const view of [device,zone]){
    assert.equal(restoreBrainView(now.element,view),true);
    assert.deepEqual(captureBrainView(now.element),view);
    assert.equal(now.select.value,'');
    assert.deepEqual(now.calls,[]);
  }
  const stale=await mount(t,true,{snapshot:'s2',report:'s'});
  const initial=captureBrainView(stale.element);
  assert.equal(restoreBrainView(stale.element,{...device,segment:null,segmentDevice:null}),false);
  assert.deepEqual(captureBrainView(stale.element),initial);
});

test('Segment shows the local physical device before selecting a rule and only its entities on entry',async t=>{
  const {host,walk,calls,select,doc,find}=await mount(t,true);
  const device=()=>walk(host).find(b=>b.dataset.segmentDevice==='dev');
  const entity=()=>walk(host).find(b=>b.dataset.segmentMember==='m');
  assert.match(device()?.textContent??'',/Lampe/);
  assert.equal(entity(),undefined);
  device().onclick();
  assert.equal(host.dataset.level,'device');
  assert.equal(doc.activeElement,select);
  assert.match(entity().textContent,/sensor.test/);
  entity().onclick();
  assert.equal(host.dataset.level,'member');
  assert.equal(entity().attrs['aria-pressed'],'true');
  find(host,'ps-segment-up').emit('click');
  assert.equal(host.dataset.level,'zone');
  assert.ok(device());
  assert.equal(entity(),undefined);
  assert.equal(calls.includes('command'),false);
});

test('A mixed segment keeps standalone helpers and sensors discoverable beside devices and rules',async t=>{
  const {host,walk,calls,select,doc,find}=await mount(t,true,{mixed:true});
  const singles=()=>find(host,'ps-segment-loose');
  const pick=id=>walk(host).find(e=>e.dataset.segmentMember===id);
  const device=()=>walk(host).find(e=>e.dataset.segmentDevice==='dev');
  assert.ok(device());
  assert.ok(walk(host).some(e=>e.dataset.segmentRule==='automation.rule'));
  assert.equal(singles()?.tag,'details');
  assert.equal(singles().children[0].tag,'summary');
  assert.match(singles().children[0].textContent,/Einzelne Entitäten & Helfer · 2$/);
  assert.equal(!!singles().open,false);
  assert.deepEqual(walk(singles()).map(e=>e.dataset.segmentMember).filter(Boolean),['minutes','lux']);
  assert.deepEqual(select.children.map(e=>e.value),['','m','minutes','lux','rule']);
  singles().open=true;
  assert.equal(pick('minutes').tag,'button');
  assert.match(pick('minutes').textContent,/input_number\.minutes/);
  pick('minutes').onclick();
  assert.equal(select.value,'minutes');
  assert.equal(doc.activeElement,select);
  assert.match(find(host,'ps-segment-reading').textContent,/0 min/);
  assert.equal(pick('minutes').attrs['aria-pressed'],'true');
  singles().open=false;
  select.value='lux';select.emit('change');
  assert.equal(singles().open,true);
  assert.equal(pick('minutes').attrs['aria-pressed'],'false');
  assert.equal(pick('lux').attrs['aria-pressed'],'true');
  assert.match(find(host,'ps-segment-reading').textContent,/0 lx/);
  device().onclick();
  assert.equal(singles(),undefined);
  assert.ok(pick('m'));
  assert.equal(pick('minutes'),undefined);
  find(host,'ps-segment-up').emit('click');
  assert.equal(select.value,'');
  assert.equal(pick('lux').attrs['aria-pressed'],'false');
  assert.ok(device());
  assert.equal(calls.includes('command'),false);
  assert.equal(calls.includes('intent'),false);
});

test('A zone without devices initially exposes its single entities and a device-only zone has no empty group',async t=>{
  const a=await mount(t,false);
  assert.equal(a.find(a.host,'ps-segment-loose')?.open,true);
  const b=await mount(t,true);
  assert.equal(b.find(b.host,'ps-segment-loose'),undefined);
});

test('Returning to the overview exposes region names only at the settled camera position',async t=>{
  const {element,doc,find,walk}=await mount(t,true,{reducedMotion:false});
  const pending=new Map(),win=doc.defaultView;
  let token=0;
  win.matchMedia=()=>({matches:false});
  win.requestAnimationFrame=fn=>{pending.set(++token,fn);return token;};
  win.cancelAnimationFrame=id=>pending.delete(id);
  const tick=now=>{
    const frame=[...pending.values()];
    pending.clear();
    for(const fn of frame)fn(now);
  };
  const names=()=>walk(element).filter(e=>e.className==='ps-brain-key').map(e=>e.dataset.regionKey);
  const initial=names();
  assert.equal(initial.length,1);
  walk(element).find(b=>b.attrs['data-shape-id']).emit('click');
  for(let n=0;n<6;n++)tick(n*100);
  assert.deepEqual(names(),[]);
  find(element,'ps-brain-3d__controls').children[0].emit('click');
  for(let n=0;n<4;n++){
    tick(1000+n*100);
    assert.deepEqual(names(),[],'no interchangeable region keys mid-flight');
  }
  tick(1400);
  assert.deepEqual(names(),initial);
});

test('device zoom keeps the actual segment in front of both cameras and the visible entity pickable',async t=>{
  const {mirror,select,host,walk,element,gl}=await mount(t,true);
  const surface=[...gl.buffers.values()].sort((a,b)=>b.length-a.length)[0];
  assert.ok(surface.length>100000);
  function visible(matrix){
    let inside=0;
    for(let i=0;i<surface.length;i+=6){
      const x=surface[i],y=surface[i+1],z=surface[i+2];
      const clip=k=>matrix[k]*x+matrix[4+k]*y+matrix[8+k]*z+matrix[12+k];
      const w=clip(3);
      assert.ok(w>0&&Math.abs(clip(2))<=w,'the camera must stay outside the segment');
      if(Math.abs(clip(0))<=w&&Math.abs(clip(1))<=w)inside++;
    }
    return inside/(surface.length/6);
  }
  const overview=mirror.matrix,wide=gl.matrices.at(-1);
  select.value='m';select.emit('change');
  assert.equal(host.dataset.level,'device');
  const device=mirror.matrix;
  assert.ok(visible(device)>.8,'retain the surrounding volume at device entry');
  assert.notDeepEqual(device,overview);
  assert.deepEqual(gl.matrices.at(-1),wide);
  mirror.emit('click',mirror.point);
  assert.equal(select.value,'m');
  mirror.emit('keydown',{key:'ArrowRight'});
  assert.ok(visible(mirror.matrix)>.8);
  assert.notDeepEqual(mirror.matrix,device);
  const turned=mirror.matrix;
  for(let i=0;i<8;i++)mirror.emit('keydown',{key:'+'});
  assert.notDeepEqual(mirror.matrix,turned);
  visible(mirror.matrix);
  mirror.emit('keydown',{key:'Home'});
  assert.deepEqual(mirror.matrix,device);
  walk(element).find(b=>b.attrs['data-shape-id']).emit('click');
  walk(element).find(b=>b.dataset.brainDevice==='dev').emit('click');
  assert.ok(visible(gl.matrices.at(-1))>.8);
  walk(element).find(b=>b.attrs['data-brain-member']==='m').emit('click');
  assert.ok(visible(gl.matrices.at(-1))>.5);
});

test('Overview skips hidden segment readback, reveal at unchanged canvas size restores exact segment and zoom',async t=>{
  const {element,main,mirror,gl,doc,calls,out}=await mount(t,false,{overview:true});
  assert.ok(gl.matrices.length,'main brain painted');
  assert.equal(mirror.matrix,undefined);
  assert.deepEqual(doc.observed,[main,mirror]);
  doc.resize();
  assert.equal(mirror.matrix,undefined);
  delete element.dataset.overview;
  doc.resize();
  const home=mirror.matrix;
  assert.ok(home&&mirror.point);
  assert.notDeepEqual(gl.matrices.at(-1),home,'main and zone projections are distinct');
  const frames=gl.matrices.length;
  doc.resize();
  assert.equal(gl.matrices.length,frames);
  assert.deepEqual(calls,[]);
  mirror.emit('keydown',{key:'+'});
  assert.notDeepEqual(mirror.matrix,home);
  out.dispose();
  assert.deepEqual(doc.observed,[]);
});

test('Zone presence lights only the exact region, clears on withdrawal and never claims an automation',async t=>{
  const id='automation.shared',revision='b'.repeat(64);
  const shared={id,revision,member:'shared',state:'on',refs:[]};
  const reports=new Map([['z','off'],['z1','on'],['z2','unavailable']]);
  const zonePresence=scope=>scope.snapshot_id==='s'&&scope.revision==='s'?reports.get(scope.zone_id):null;
  const {element,host,walk,find,refresh,gl,scene,calls}=await mount(t,false,{shared,zonePresence});
  const shapes=scene.zones.map(z=>z.geometry.shape_id);
  const atlas=await (await import('../pilotsuite/web/brain-atlas.mjs')).forView(shapes);
  const colors=()=>{
    const surfaces=gl.draws.filter(d=>d.mode===gl.TRIANGLES).slice(-atlas.length);
    return shapes.map(key=>surfaces[atlas.findIndex(r=>r.shape===key)].color);
  };
  const keys=()=>shapes.map(key=>walk(element).find(n=>n.dataset.regionKey===key));
  const zone=key=>walk(element).find(n=>n.attrs['data-shape-id']===key);
  const empty=new Map();
  refresh(empty);
  const before=colors();
  assert.deepEqual(keys().map(n=>n.dataset.presence),['off','on','unknown']);
  assert.equal(zone(shapes[1]).attrs['aria-description'],'Belegt');
  assert.equal(zone(shapes[2]).attrs['aria-description'],'Präsenz offen');
  assert.equal(find(host,'ps-brain-presence').textContent,'Frei gemeldet');
  assert.equal(host.dataset.presence,'off');
  reports.set('z','on');refresh(empty);
  const lit=colors();
  assert.ok(lit[0].some((v,i)=>v>before[0][i]+.2));
  assert.deepEqual(lit.slice(1),before.slice(1));
  assert.equal(find(element,'ps-brain-presence').textContent,'Belegt');
  assert.equal(host.dataset.presence,'on');
  assert.ok(keys().every(n=>['started','running','pulse'].every(k=>n.dataset[k]==='false')));
  const frames=gl.draws.length;
  refresh(empty);
  assert.equal(gl.draws.length,frames,'steady presence needs no idle animation or redraw');
  reports.set('z1','off');refresh(empty);
  assert.ok(colors()[1].some((v,i)=>v<lit[1][i]-.2),'unselected region also clears');
  assert.deepEqual(colors()[0],lit[0]);
  assert.equal(find(host,'ps-brain-presence').textContent,'Belegt');
  reports.delete('z');
  refresh(empty,new Map([[id,{revision,current:1}]]));
  assert.equal(zone(shapes[0]).attrs['aria-description'],'Präsenz offen');
  assert.equal(host.dataset.presence,'unknown');
  assert.ok(colors()[0].some((v,i)=>v<lit[0][i]-.2));
  assert.equal(keys()[1].dataset.running,'true');
  assert.equal(keys()[1].dataset.presence,'off');
  reports.set('z','off');refresh(empty);
  assert.deepEqual(colors()[0],before[0]);
  assert.deepEqual(calls,[]);
  element.dataset.surface='segment';element.emit('ps-brain-surface');
  const segmentColor=()=>gl.draws.filter(d=>d.mode===gl.TRIANGLES).at(-1).color;
  // Switching views can reuse the cached segment. Sample after a fresh draw,
  // never from the final atlas triangle left in the protocol's draw log.
  reports.set('z','unknown');refresh(empty);
  const draws=gl.draws.length;
  reports.set('z','off');refresh(empty);
  assert.ok(gl.draws.length>draws);
  const unlit=segmentColor();
  reports.set('z','on');refresh(empty);
  assert.deepEqual(segmentColor(),lit[0]);
  assert.deepEqual(unlit,before[0]);
  reports.set('z','off');refresh(empty);
  assert.deepEqual(segmentColor(),unlit);
  element.dataset.surface='full';element.emit('ps-brain-surface');
  zone(shapes[0]).emit('click');
  const icon=find(element,'ps-brain-symbol');
  assert.ok(icon);
  assert.equal(icon.dataset.presence,undefined,'reused device icon cannot carry a zone reading');
});

for(const overview of [true,false])test('Full Brain lights all and only the zones of a live rule, overview='+overview,async t=>{
  const id='automation.shared',revision='a'.repeat(64);
  const shared={id,revision,member:'shared',state:'on',refs:[]};
  const {element,doc,gl,walk,calls,refresh,scene}=await mount(t,false,{overview,reducedMotion:false,shared});
  const shapes=scene.zones.map(z=>z.geometry.shape_id);
  const atlas=await (await import('../pilotsuite/web/brain-atlas.mjs')).forView(shapes);
  const colors=()=>{
    const surfaces=gl.draws.filter(d=>d.mode===gl.TRIANGLES).slice(-atlas.length);
    return shapes.map(key=>surfaces[atlas.findIndex(r=>r.shape===key)].color);
  };
  const labels=field=>shapes.map(key=>walk(element).find(n=>n.dataset.regionKey===key).dataset[field]==='true');
  const none=[false,false,false],both=[false,true,true],base=colors(),empty=new Map();
  const changes=()=>colors().map((row,i)=>row.some((v,j)=>v>base[i][j]));
  let now=5000,frame=null,reduce=false;
  t.mock.method(performance,'now',()=>now);
  doc.defaultView.matchMedia=()=>({matches:reduce});
  doc.defaultView.requestAnimationFrame=fn=>{assert.equal(frame,null);frame=fn;return 1;};
  doc.defaultView.cancelAnimationFrame=()=>{frame=null;};
  const tick=ms=>{const f=frame;frame=null;now+=ms;f(now);};
  const start=(started,remaining=19990)=>new Map([[id,{revision,started,remaining}]]);
  const runs=new Map([[id,{revision,current:2,text:'2 Läufe',remaining:35000}]]);
  refresh(empty,empty,true);
  assert.deepEqual(labels('running'),none);assert.deepEqual(colors(),base,'enabled alone is not activity');
  refresh(start(1),empty,false);
  assert.equal(frame,null,'a snapshot never animates');
  assert.deepEqual(labels('started'),both);
  refresh(empty,runs,true);
  assert.deepEqual(labels('running'),both);assert.deepEqual(labels('started'),none);
  assert.deepEqual(changes(),both,'a run brightens its two surfaces without a start');
  const steady=colors();
  assert.equal(frame,null);
  refresh(start(2),runs,true);
  assert.deepEqual(labels('pulse'),both);
  assert.ok(colors().every((row,i)=>i===0||row.some((v,j)=>v>steady[i][j])),'immediate flash on both surfaces');
  const peak=colors();
  tick(300);refresh(start(2),runs,true);tick(500);
  assert.ok(colors().some((row,i)=>row.some((v,j)=>peak[i][j]>v&&v>steady[i][j])),
    'the second crest fades while the independently observed run remains');
  tick(450);
  assert.equal(frame,null);
  assert.deepEqual(colors(),steady);assert.deepEqual(labels('pulse'),none);
  assert.deepEqual(labels('started'),both);
  refresh(empty,empty);
  refresh(start(2),empty,true);
  assert.equal(frame,null,'even after a missing row, the same event cannot flash again');
  refresh(empty,new Map([[id,{revision,current:0}]]),true);
  assert.deepEqual(labels('running'),none);assert.deepEqual(colors(),base);
  refresh(start(3,12000),empty,true);
  assert.equal(frame,null,'late evidence is static');
  refresh(new Map([[id,{revision:'b'.repeat(64),started:4,remaining:19990}]]),empty,true);
  assert.deepEqual(labels('started'),none);assert.deepEqual(colors(),base);
  reduce=true;
  refresh(start(5),empty,true);
  assert.deepEqual(labels('started'),both);assert.equal(frame,null);
  reduce=false;doc.hidden=true;
  refresh(start(6),empty,true);
  doc.hidden=false;refresh(start(6),empty,true);
  assert.equal(frame,null,'return does not animate an old delivery');
  refresh(start(7),empty,true);
  assert.deepEqual(changes(),both);assert.deepEqual(labels('running'),none);
  assert.deepEqual(labels('pulse'),both);
  refresh(empty,empty);
  assert.equal(frame,null);assert.deepEqual(colors(),base);assert.deepEqual(labels('pulse'),none);
  refresh(start(8),empty,true);
  assert.ok(frame);
  element.dataset.surface='none';element.emit('ps-brain-surface');
  assert.equal(frame,null,'a nonspatial tab ends active animation');
  const before=gl.draws.length;
  refresh(start(9),runs,true);
  assert.equal(frame,null,'hidden tabs do not run a pulse clock');
  assert.equal(gl.draws.length,before);
  element.dataset.surface='full';element.emit('ps-brain-surface');
  refresh(start(9),runs,true);
  assert.equal(frame,null,'return retains evidence without replaying a start');
  assert.deepEqual(labels('started'),both);assert.deepEqual(labels('running'),both);
  assert.deepEqual(labels('pulse'),none);assert.deepEqual(colors(),steady);
  assert.deepEqual(calls,[]);
});

for(const mode of ['live','snapshot','late','expired','withdrawn','hidden','reduced'])
test('Pending Brain atlas preserves the running state and checks the first visible pulse: '+mode,async t=>{
  const id='automation.shared',revision='a'.repeat(64);
  const shared={id,revision,member:'shared',state:'on',refs:[]};
  const runs=new Map([[id,{revision,current:1,text:'1 Lauf',remaining:35000}]]);
  const starts=new Map([[id,{revision,started:1,remaining:19990}]]);
  let now=5000,frame=null,early=false,reduce=false;
  t.mock.method(performance,'now',()=>now);
  const tick=()=>{const f=frame;frame=null;f?.(now);};
  const beforeAtlas=(doc,refresh)=>{
    doc.defaultView.matchMedia=()=>({matches:reduce});
    doc.defaultView.requestAnimationFrame=f=>{assert.equal(frame,null);frame=f;return 1;};
    doc.defaultView.cancelAnimationFrame=()=>{frame=null;};
    refresh(new Map(),runs,false);
    refresh(starts,runs,mode!=='snapshot');
    early=!!frame;
    now+=mode==='expired'?19990:mode==='late'?1590:1250;
    tick();
    if(mode==='withdrawn')refresh(new Map(),runs,false);
    doc.hidden=mode==='hidden';reduce=mode==='reduced';
  };
  const {element,walk,calls,refresh,gl,doc}=await mount(t,false,{overview:true,reducedMotion:false,shared,beforeAtlas});
  const marks=()=>walk(element).filter(n=>n.dataset.regionKey);
  const count=field=>marks().filter(n=>n.dataset[field]==='true').length;
  const colors=()=>gl.draws.filter(d=>d.mode===gl.TRIANGLES).slice(-3).map(d=>d.color);
  const first=colors();
  assert.equal(count('running'),2);
  assert.equal(count('started'),['expired','withdrawn'].includes(mode)?0:2);
  assert.equal(count('pulse'),mode==='live'?2:0);
  assert.equal(early,false,'no animation frames while the atlas cannot draw');
  assert.equal(!!frame,mode==='live');
  now+=1200;tick();
  assert.equal(frame,null);assert.equal(count('running'),2);assert.equal(count('pulse'),0);
  const steady=colors();
  assert.equal(first.filter((rgb,i)=>rgb.some((v,k)=>v>steady[i][k])).length,mode==='live'?2:0);
  doc.hidden=false;reduce=false;
  refresh(starts,runs,true);
  assert.equal(frame,null,'the same event is never replayed');
  assert.deepEqual(calls,[]);
});

for(const count of [1,13])test('Brain overview retains every configured link and point, regions='+count,async t=>{
  const revision='a'.repeat(64);
  function configure(scene,slots,networks){
    for(let i=0;i<count;i++){
      const scope={...scene.zones[0].scope,zone_id:i?'z'+i:'z'},geometry=slots[i].geometry;
      if(i)scene.zones.push({scope,zone:{...scope,memberships:[]},geometry,geometry_status:'supplied',placements:[]});
      const region=scene.zones[i];
      function member(key){
        const id=scope.zone_id+'-'+key,membership={id,basis:['direct']};
        scene.members.push({id,snapshot_id:scene.snapshot_id,memberships:[{...scope,basis:membership.basis}]});
        region.zone.memberships.push(membership);
        region.placements.push({member_id:id,membership,position_status:'supplied',position:geometry.center});
        return id;
      }
      const refs=[0,1,2,3].map(n=>({member_id:member('target'+n)}));
      networks.set(scope.zone_id,['on',i%2?'off':'unknown'].map((state,j)=>({
        id:'automation.r'+i+'_'+j,revision,state,member:member('rule'+j),refs})));
    }
  }
  const {element,walk,gl,refresh,calls,find}=await mount(t,false,{overview:true,configure});
  const draw=gl.drawArrays;
  let size;
  gl.uniform1f=(k,value)=>{if(k==='u_point')size=value;};
  gl.drawArrays=(...args)=>{
    draw.apply(gl,args);
    const op=gl.calls.findLast(([cmd,flag])=>flag===gl.BLEND&&(cmd==='enable'||cmd==='disable'));
    Object.assign(gl.draws.at(-1),{size,blend:op?.[0]==='enable'});
  };
  const render=(starts,runs)=>{
    const index=gl.draws.length;
    refresh(starts,runs,true);
    return gl.draws.slice(index+count); // first draw each region's actual surface
  };
  const total=(rows,mode)=>rows.filter(r=>r.mode===mode).reduce((n,r)=>n+r.count,0);
  const idle=render(new Map(),new Map());
  assert.equal(element.dataset.networkZones,String(count));
  assert.equal(total(idle,gl.LINES),count*2*4*9*2);
  assert.equal(total(idle,gl.POINTS),count*6); // two rules, four shared targets per zone
  assert.equal(total(idle,gl.TRIANGLES),0);
  const dense=count===13;
  assert.ok(idle.every(d=>dense?d.blend&&d.color[3]>0&&d.color[3]<1:!d.blend&&d.color[3]===1));
  const sizes=idle.filter(d=>d.mode===gl.POINTS).map(d=>d.size);
  assert.equal(dense?Math.max(...sizes)<6:Math.max(...sizes)===6,true);
  if(!dense)return;

  // Signals from the first region must remain on top of the last region.
  const start={revision,started:7,remaining:19900,linear:true};
  const live=render(new Map([['automation.r0_0',start],['automation.r1_0',{...start,revision:'foreign'}]]),
    new Map([['automation.r0_1',{revision,current:1}]]));
  // Only the explicit linear start gets thick spokes. A simultaneous count
  // keeps all four configured alternatives visible at their normal weight.
  assert.equal(total(live,gl.LINES),(count*2-1)*4*9*2);
  const signal=live.findIndex(d=>d.mode===gl.TRIANGLES);
  assert.ok(signal>0&&live.slice(0,signal).every(d=>d.blend&&d.color[3]<1));
  assert.ok(live.slice(signal).every(d=>!d.blend&&d.color[3]===1));
  assert.equal(total(live.slice(signal),gl.POINTS),2);
  assert.equal(total(live.slice(signal),gl.TRIANGLES),4*9*6*2);
  assert.equal(live.filter(d=>d.mode===gl.POINTS&&d.color[2]===1&&d.size>15).length,1);
  assert.equal(live.at(-1).mode,gl.POINTS);
  assert.equal(walk(element).filter(n=>n.dataset.pulse==='true').length,0);
  assert.match(find(element,'ps-brain-3d__legend').textContent,/dezent.*konfiguriert/i);
  const cleared=render(new Map(),new Map());
  assert.deepEqual(cleared,idle);
  assert.deepEqual(calls,[]);
  // The overview hands clicks to its caller. Switch to the existing full
  // inspector before choosing a region for the unchanged detail check.
  element.dataset.overview='false';
  const index=gl.draws.length;
  walk(element).find(e=>e.attrs['data-shape-id']).emit('click');
  const detail=gl.draws.slice(index).filter(d=>d.mode===gl.LINES);
  assert.ok(detail.length&&detail.every(d=>d.color[3]===1&&!d.blend));
});

test('Messwerte default to local zone, not overview; deliberate choices survive a new mounted snapshot',async t=>{
  const preferences={values:false,zoneValues:true};
  const first=await mount(t,false,{brainValuePreferences:preferences});
  const tick=(surface,which)=>surface.walk(which).find(el=>el.dataset.display==='values');
  const main=tick(first,first.element),part=tick(first,first.host);
  assert.equal(main.checked,false);
  assert.equal(part.checked,true);
  first.walk(first.element).find(e=>e.attrs['data-shape-id']).emit('click');
  assert.equal(main.checked,true,'local brain depth also uses zone choice');
  main.checked=false;main.emit('change');
  assert.equal(part.checked,false,'same zone preference on both surfaces');
  assert.equal(preferences.zoneValues,false);
  first.find(first.element,'ps-brain-3d__controls').children[0].emit('click');
  assert.equal(main.checked,false);
  main.checked=true;main.emit('change');
  assert.equal(part.checked,false,'overview has independent preference');
  assert.deepEqual(preferences,{values:true,zoneValues:false});
  const next=await mount(t,false,{snapshot:'next',brainValuePreferences:preferences});
  assert.equal(tick(next,next.element).checked,true);
  assert.equal(tick(next,next.host).checked,false);
  assert.ok(!first.calls.some(call=>call==='action'),'preferences never perform a command');
});
