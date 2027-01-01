'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const renderer=()=>import('../pilotsuite/web/brain-scene-renderer.mjs');
const pose={target:[0,0,0],radius:1.68};
const point=(member_id,position)=>({member_id,position});

test('overview names use the actual camera, keep every supplied identity and leave at zoom',async()=>{
  const {brainCameraFrame,brainRegionNames}=await renderer();
  const atlas=Array.from({length:13},(_,i)=>({shape:'s'+i,center:[(i-6)*.12,i%3*.15,0]}));
  const names=new Map(atlas.map(r=>[r.shape,'Zone '+r.shape]));
  atlas.push({shape:null,center:[0,0,0]});
  for(const z of [1,-1]){
    const frame=brainCameraFrame(pose,1,[0,0,z]);
    const labels=brainRegionNames(frame,atlas,names,false,1);
    assert.equal(labels.length,13);
    assert.equal(new Set(labels.map(r=>r.shape)).size,13);
    assert.equal(labels.find(r=>r.shape==='s0').side,z===1?'left':'right');
    for(const side of ['left','right']){
      const rows=labels.filter(r=>r.side===side);
      assert.ok(rows.length<=7);
      assert.equal(new Set(rows.map(r=>r.top)).size,rows.length);
      assert.ok(rows.every(r=>r.top>0&&r.top<100&&r.name===names.get(r.shape)));
    }
    assert.deepEqual(brainRegionNames(frame,atlas,names,true,1),[]);
    assert.equal(brainRegionNames(frame,atlas,names,false,1.041).length,labels.length);
    assert.deepEqual(brainRegionNames(frame,atlas,names,false,1.06),[]);
    assert.equal(brainRegionNames(frame,atlas,new Map([['s0','Bad']]),false,.85).length,1);
  }
});

test('device icons use the exact member picking frame including occlusion, ties and clipping',async()=>{
  const {brainCameraFrame,brainIconPositions,pickBrainMember}=await renderer();
  for(const [w,h] of [[320,230],[760,460]]){
    const frame=brainCameraFrame(pose,w/h,[0,0,1],1.3);
    const points=[point('rear',[0,0,-.8]),point('front',[0,0,.4]),point('lamp',[.65,.3,0]),
      point('outside',[40,0,0]),point('behind',[0,0,40])];
    const icons=brainIconPositions(frame,points,w,h);
    assert.deepEqual(icons.map(m=>m.id).sort(),['front','lamp']);
    for(const m of icons){
      assert.equal(pickBrainMember(frame,points,m.x*2-1,1-m.y*2,w,h).member_id,m.id);
    }
    assert.deepEqual(brainIconPositions(frame,[points[1],point('twin',[0,0,.4])],w,h),[]);
  }
});

test('tooltip separates type, name, entity and report, with no transfer to a different snapshot or member',async()=>{
  const {brainMemberMark}=await renderer();
  const row={member_id:'m',snapshot_id:'s',entity_id:'sensor.light',label:'Licht',domain:'sensor',status:'0 lx'};
  const mark=brainMemberMark('m','Licht',row,'s');
  assert.match(mark.text,/Licht · Sensor · sensor\.light · Status: 0 lx/);
  assert.notEqual(mark.icon,brainMemberMark('m','Licht',{...row,domain:'light',entity_id:'light.room'},'s').icon);
  for(const data of [null,{...row,member_id:'n'},{...row,snapshot_id:'old'}]){
    const out=brainMemberMark('m','Licht',data,'s');
    assert.doesNotMatch(out.text,/sensor\.light|0 lx/);
    assert.match(out.text,/unbekannt/);
  }
  assert.match(brainMemberMark('m','Licht',{...row,status:0},'s').text,/Status: 0$/);
  assert.match(brainMemberMark('m','Licht',{...row,status:null},'s').text,/Status: unbekannt/);
});

// Inert DOM, existing GL protocol fixture and local packaged mesh bytes.
test('focus, hover and tap share the description, back clears the detail',async t=>{
  const {renderBrainScene3D,connectBrainRules}=await renderer();
  const {BRAIN_DESIGN_MESH}=await import('../pilotsuite/web/brain-semantic-mesh.mjs');
  const {makeBrainGLProtocolFixture}=await import('./new_domain/brain-scene-renderer.test.mjs');
  const gl=makeBrainGLProtocolFixture(assert);
  const scope={zone_id:'z',snapshot_id:'s',revision:1},membership={id:'m',basis:['direct']};
  const geometry=BRAIN_DESIGN_MESH.slots[0].geometry;
  const scene={schema:'pilotsuite.passive-brain-scene/1',snapshot_id:'s',
    members:[{id:'m',snapshot_id:'s',memberships:[{...scope,basis:membership.basis}]}],
    zones:[{scope,zone:{...scope,memberships:[membership]},geometry,geometry_status:'supplied',
      placements:[{member_id:'m',membership,position_status:'supplied',position:geometry.center}]}]};
  t.mock.method(globalThis,'fetch',async url=>{
    const file=require('node:path').basename(url.pathname);
    assert.match(file,/^brain-anatomy-(?:indices-v1\.bin|vertices-v1\.bin|segments-v1\.json)$/);
    return new Response(require('node:fs').readFileSync(require('node:path').join(__dirname,'../pilotsuite/web/app-panel',file)));
  });
  const doc={documentElement:{dataset:{brainAtlas:'anatomy-v1'}},
    defaultView:{Event,requestAnimationFrame:f=>{f();return 1;},cancelAnimationFrame(){}},
    createElement:()=>new Element()};
  class Element extends EventTarget{
    children=[];style={setProperty(){}};dataset={};attrs={};clientWidth=320;clientHeight=230;
    get lastElementChild(){return this.children.at(-1);}
    append(...items){for(const i of items){i.parentElement=this;this.children.push(i);}}
    remove(){this.parentElement.children=this.parentElement.children.filter(i=>i!==this);}
    removeAttribute(k){delete this.attrs[k];}
    setAttribute(k,v){this.attrs[k]=v;}
    getBoundingClientRect(){return {width:320,height:230,left:0,top:0,right:320,bottom:230};}
    getContext(type){return type==='webgl'?gl:null;}
    emit(type,args){this.dispatchEvent(Object.assign(new Event(type),args));}
    focus(){doc.activeElement=this;this.emit('focus');}
  }
  const out=renderBrainScene3D(doc,scene,{selectedScope:scope,reducedMotion:true,
    formatZone:()=> 'Bad',formatMember:()=> 'Lux'});
  t.after(()=>out.dispose());
  const root=out.element;
  const walk=n=>[n,...n.children.flatMap(walk)],find=cls=>walk(root).find(n=>n.className===cls);
  const canvas=find('ps-brain-3d__canvas'),tip=find('ps-cortex__hover');
  connectBrainRules(root,null,new Map(),new Map([['m',{member_id:'m',snapshot_id:'s',
    entity_id:'sensor.bad',domain:'sensor',status:'0 lx'}]]));
  await new Promise(resolve=>root.addEventListener('ps-atlas-ready',resolve,{once:true}));
  assert.equal(find('ps-brain-key').textContent,'Bad');
  canvas.emit('keydown',{key:'+'});
  assert.equal(find('ps-brain-key'),undefined);
  canvas.emit('keydown',{key:'Home'});
  canvas.emit('click',{clientX:5,clientY:115});
  assert.equal(root.dataset.level,'zone');
  assert.equal(find('ps-brain-key'),undefined);
  const member=walk(root).find(n=>n.attrs['data-brain-member']==='m');
  const text='Lux · Sensor · sensor.bad · Status: 0 lx';
  member.focus();
  assert.equal(member.attrs['aria-description'],text);
  assert.equal(tip.textContent,text);assert.equal(tip.hidden,false);
  member.emit('blur');assert.equal(tip.hidden,true);
  const icon=find('ps-brain-symbol');
  const pos={clientX:parseFloat(icon.style.left)*3.2,clientY:parseFloat(icon.style.top)*2.3};
  canvas.emit('pointermove',{pointerType:'mouse',...pos});
  assert.equal(tip.textContent,text);
  canvas.emit('pointerleave');assert.equal(tip.hidden,true);
  canvas.emit('click',{pointerType:'touch',...pos});
  assert.equal(root.dataset.level,'member');assert.equal(tip.textContent,text);
  canvas.emit('pointerleave');assert.equal(tip.hidden,false);
  const back=find('ps-brain-3d__controls').children[0];
  back.emit('click');back.emit('click');
  assert.equal(root.dataset.level,'full');assert.equal(tip.hidden,true);
  assert.equal(find('ps-brain-key').textContent,'Bad');
});

test('only local light, media and explicit action targets receive larger points, including grouped devices',async()=>{
  const {brainKeyMembers,brainDeviceLayer,brainCameraFrame,pickBrainMember,brainIconPositions}=await renderer();
  const members=new Map(['sensor','light','media_player','script','switch','sensor','light'].map((domain,i)=>
    ['m'+i,{member_id:'m'+i,snapshot_id:i===6?'old':'s',domain}]));
  const important=brainKeyMembers(members,'s',[members.get('m3'),{...members.get('m4'),snapshot_id:'old'}]);
  assert.deepEqual([...important].sort(),['m1','m2','m3']);
  const group={device_id:'d'};
  const devices=new Map([['m0',group],['m1',group]]);
  const points=[...members.keys()].map((id,i)=>point(id,[i*.12,0,0]));
  const grouped=brainDeviceLayer(points,devices,null,null,important);
  assert.deepEqual(grouped.markers.map(m=>m.member_id),['m0','m2','m3','m4','m5','m6']);
  assert.ok(grouped.large.has('m0'));
  assert.ok(!brainDeviceLayer(points,devices,null,new Set(['m0']),important).large.has('m0'));
  const child=brainDeviceLayer(points,devices,group,null,important);
  assert.deepEqual([...child.large],['m1']);
  const frame=brainCameraFrame(pose,1,[0,0,1]);
  const p=points.slice(0,1);
  assert.equal(pickBrainMember(frame,p,22/320,0,320,320),null);
  assert.equal(pickBrainMember(frame,p,22/320,0,320,320,grouped.large),p[0]);
  assert.equal(brainIconPositions(frame,p,320,320,grouped.large)[0].large,true);
});

test('Visible marker keeps a local switch state, correct type and a separate action even with a sensor first',async()=>{
  const {brainPointInfo}=await renderer();
  const rows=new Map(['sensor','light','light'].map((domain,i)=>['m'+i,{
    member_id:'m'+i,device_id:'d',snapshot_id:'s',entity_id:domain+'.e'+i,domain,
    state:['42','on','unknown'][i],quickTitle:i===1?'Ausschalten':null
  }]));
  const group={device_id:'d',members:[...rows.values()]};
  const info=brainPointInfo('m0',group,rows,'s');
  assert.equal(info.domain,'light');
  assert.equal(info.power,'on');
  assert.equal(info.quick,true);
  assert.match(info.caption,/1 ein.*1 offen/);
  assert.equal(brainPointInfo('m0',null,rows,'s').power,null);
  assert.equal(brainPointInfo('m1',null,rows,'s').caption,'Ein · Schaltbar');
  assert.equal(brainPointInfo('m2',null,rows,'s').power,'unknown');
  assert.equal(brainPointInfo('m2',null,rows,'s').quick,false);
  assert.equal(brainPointInfo('m0',group,rows,'new').power,null);
  assert.equal(brainPointInfo('m0',{...group,device_id:'other'},rows,'s').quick,false);
  assert.equal(brainPointInfo('m0',group,rows,'s',new Set(['m0','m2'])).power,'unknown');
  rows.set('m1',{...rows.get('m1'),state:'off',quickTitle:'Einschalten'});
  assert.equal(brainPointInfo('m1',null,rows,'s').caption,'Aus · Schaltbar');
  assert.equal(brainPointInfo('m0',group,rows,'s').power,'unknown');
  rows.set('m1',{...rows.get('m1'),entity_id:'light.replacement',state:'on'});
  assert.equal(brainPointInfo('m0',group,rows,'s').quick,false);
});

test('Current count highlights the exact automation and preserves its configured connections without inventing a start or step',async()=>{
  const {brainRuleNetwork}=await renderer();
  const r={id:'automation.a',member:'auto',state:'on',revision:'v',refs:[{member_id:'target'}]};
  const pts=['auto','target'].map((member_id,i)=>({descriptor:{member_id},position:[i,0,0]}));
  const chart=rev=>brainRuleNetwork([r],pts,new Map(),new Map([[r.id,{revision:rev,current:2}]]));
  const v=chart('v');
  assert.deepEqual(v.running,[pts[0].position]);assert.deepEqual(v.runLinks,[]);
  assert.deepEqual(v.lines,chart('stale').lines);
  assert.equal(v.lines.length,18);
  assert.deepEqual(v.starts,[]);assert.deepEqual(v.activeLinks,[]);
  assert.equal(chart('stale').running.length,0);
  assert.equal(chart('stale').runLinks.length,0);
  assert.equal(brainRuleNetwork([r],pts,new Map(),new Map()).running.length,0);
});

test('running links have constant pixel contrast width across aspect ratios and zoom without moving their endpoints',async()=>{
  const {brainStroke,brainCameraFrame}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const pose={target:[0,0,0],radius:1};
  for(const [w,h] of [[1200,420],[300,300],[320,600]]){
    for(const zoom of [1,3]){
      const frame=brainCameraFrame(pose,w/h,[0,0,1],zoom);
      const a=[-.1,0,.01],b=[.1,0,-.01];
      const strip=brainStroke(frame,[a,b],w,h,3);
      assert.equal(strip.length,6);
      const [p,q,r]=strip;
      assert.ok(Math.abs((p[1]-q[1])*h/2-3)<1e-7);
      assert.equal(p[0],q[0]);assert.ok(p[0]<0&&r[0]>0);
      assert.ok(Math.abs(p[1]+q[1])<1e-9);
      assert.deepEqual(brainStroke(frame,[a,a],w,h,3),[]);
      assert.deepEqual(brainStroke(frame,[],w,h,3),[]);
    }
  }
});

test('brain player captions match the current member, including pause or missing evidence',async()=>{
  const {brainPointInfo}=await renderer();
  const {reportText}=await import('../pilotsuite/web/ha-presentation.mjs');
  const details=new Map();
  for(const [member_id,state,caption] of [['p','playing','Wiedergabe'],['q','paused','Pausiert'],['r','unknown','Unbekannt']]){
    const status=reportText({domain:'media_player',state});
    details.set(member_id,{member_id,status,snapshot_id:'now',domain:'media_player'});
    assert.equal(brainPointInfo(member_id,null,details,'now').caption,caption);
    assert.equal(brainPointInfo(member_id,null,details,'later').caption,'');
  }
});
