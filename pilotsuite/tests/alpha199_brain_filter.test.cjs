'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const path=require('node:path');

const revision='a'.repeat(64);
const walk=node=>[node,...node.children.flatMap(walk)];

async function overview(t,count=2){
  const {renderBrainScene3D,connectBrainRules,brainRegionMarkers}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const {BRAIN_DESIGN_MESH}=await import('../pilotsuite/web/brain-semantic-mesh.mjs');
  const {makeBrainGLProtocolFixture}=await import('./new_domain/brain-scene-renderer.test.mjs');
  const gl=makeBrainGLProtocolFixture(assert);
  t.mock.method(globalThis,'fetch',async url=>{
    const file=path.basename(url.pathname);
    assert.match(file,/^brain-anatomy-(?:indices-v1\.bin|vertices-v1\.bin|segments-v1\.json)$/);
    return new Response(fs.readFileSync(path.join(__dirname,'../pilotsuite/web/app-panel',file)));
  });
  class Element extends EventTarget{
    children=[];style={setProperty(){}};dataset={};attrs={};value='';isConnected=true;
    get lastElementChild(){return this.children.at(-1);}
    append(...items){for(const i of items){i.parentElement=this;this.children.push(i);}}
    replaceChildren(...items){this.children=[];this.append(...items);}
    remove(){this.parentElement.children=this.parentElement.children.filter(i=>i!==this);}
    removeAttribute(k){delete this.attrs[k];}
    setAttribute(k,v){this.attrs[k]=v;}
    scrollIntoView(){}
    getBoundingClientRect(){if(this.dataset.regionKey)return {left:0,top:0,right:0,bottom:0};return {width:600,height:500,left:0,top:0};}
    getContext(type){if(type==='webgl')return gl;}
    emit(type){this.dispatchEvent(new Event(type,{cancelable:true}));}
  }
  const doc={documentElement:{dataset:{brainAtlas:'anatomy-v1'}},
    defaultView:{Event,requestAnimationFrame(){return 1;},cancelAnimationFrame(){}},
    createElement:()=>new Element()};
  const scene={schema:'pilotsuite.passive-brain-scene/1',snapshot_id:'s',members:[],zones:[]};
  const inventories=new Map(),networks=new Map();
  for(const zone_id of 'abcdefghijklm'.slice(0,count)){
    const scope={zone_id,snapshot_id:'s',revision:'r'};
    const geometry=BRAIN_DESIGN_MESH.slots[scene.zones.length].geometry;
    const memberships=[],placements=[],rows=[];
    function member(domain,key,label){
      const id=zone_id+'_'+key,membership={id,basis:['direct']};
      memberships.push(membership);
      scene.members.push({id,snapshot_id:'s',memberships:[{...scope,basis:membership.basis}]});
      placements.push({member_id:id,membership,position_status:'supplied',position:geometry.center});
      const row={member_id:id,domain,entity_id:domain+'.'+id,snapshot_id:'s',state:'off',
        brainLabels:{entity:[{id:label,name:'Gleich'}],device:[],directZone:true}};
      rows.push(row);
      return row;
    }
    member('light','lamp','wanted'); // No configured rule touches either of these lamps.
    member('light','twin','other');
    member('media_player','player','wanted');
    const fan=member('fan','fan','wanted');
    if(zone_id==='a'){
      const rule=member('automation','run','other');
      networks.set(zone_id,[{id:rule.entity_id,revision,member:rule.member_id,state:'on',refs:[fan]}]);
    }
    scene.zones.push({scope,zone:{...scope,memberships},geometry,geometry_status:'supplied',placements});
    inventories.set(zone_id,{scope,rows,devices:[]});
  }
  const selected=inventories.get('a');
  const intents=[];
  const out=renderBrainScene3D(doc,scene,{onIntent:intent=>intents.push(intent),selectedScope:selected.scope,reducedMotion:false});
  t.after(()=>out.dispose());
  const main=out.element;
  const refresh=connectBrainRules(main,null,new Map(),new Map(selected.rows.map(r=>[r.member_id,r])),null,networks,
    null,{regionInventory:scope=>inventories.get(scope.zone_id),zonePresence:()=> 'on',
      pointState:(scope,row)=>inventories.get(scope.zone_id).rows.find(r=>r.member_id===row.member_id)?.state});
  await new Promise(resolve=>main.addEventListener('ps-atlas-ready',resolve,{once:true}));
  assert.equal(main.dataset.detail,'overview');
  doc.defaultView.matchMedia=()=>({matches:false});
  const control=f=>walk(main).find(f);
  control(e=>e.dataset.kind==='light').emit('click');
  const label=control(e=>e.className==='ps-brain-label');
  label.value='id:wanted';label.emit('change');
  const paths=control(e=>e.dataset.display==='paths');
  const atlas=await (await import('../pilotsuite/web/brain-atlas.mjs')).forView(scene.zones.map(z=>z.geometry.shape_id));
  const lamps=scene.zones.map(({geometry,scope,placements})=>{
    const region=atlas.find(r=>r.shape===geometry.shape_id);
    const points=brainRegionMarkers(region,{scope,positions:placements},inventories.get(scope.zone_id));
    return points.find(p=>p.member_id===scope.zone_id+'_lamp').position.map(Math.fround).join();
  }).sort();
  const colors=()=>gl.draws.filter(d=>d.mode===gl.TRIANGLES).slice(-atlas.length).map(d=>d.color);
  return {gl,main,refresh,paths,lamps,colors,control,inventories,intents,label};
}

test('Whole Brain draws both unlinked lights with the exact label even when rule paths are hidden',async t=>{
  const {gl,paths,lamps}=await overview(t);
  const rendered=[false,true].map(checked=>{
    gl.draws.length=0;
    paths.checked=checked;paths.emit('change');
    const points=gl.draws.filter(d=>d.mode===gl.POINTS).flatMap(d=>
      Array.from({length:d.count},(_,i)=>d.data.slice(6*i,6*i+3).join()));
    return [...new Set(points)].sort();
  });
  assert.deepEqual(rendered,[lamps,lamps],'Licht ∩ HA-Label with paths off and on');
});

test('A filtered-out fan rule must not light up the zone containing a matching lamp',async t=>{
  const {main,refresh,colors}=await overview(t);
  const before=colors();
  refresh(new Map([['automation.a_run',{revision,started:1,remaining:19990}]]),
    new Map([['automation.a_run',{revision,current:1}]]),true);
  const keys=walk(main).filter(n=>n.dataset.regionKey);
  assert.equal(keys.length,2);
  const effects=keys.flatMap(n=>['pulse','running','started'].filter(k=>n.dataset[k]==='true'));
  assert.deepEqual({colors:colors(),effects},{colors:before,effects:[]});
});

test('Filtered inventory covers all 13 zones and uses the current reading even outside the selected zone',async t=>{
  const {gl,main,refresh,paths,lamps,control,inventories,label}=await overview(t,13);
  paths.checked=false;paths.emit('change');
  const kind=control(e=>e.className==='ps-point-group');
  const current=()=>gl.draws.filter(d=>d.mode===gl.POINTS);
  for(const domain of ['fan','media_player','light']){
    gl.draws.length=0;
    kind.value=domain;kind.emit('change');
    assert.equal(current().reduce((sum,d)=>sum+d.count,0),13,domain);
    if(domain==='light')assert.deepEqual(current().map(d=>d.data.slice(0,3).join()).sort(),lamps);
    const row=inventories.get('m').rows.find(r=>r.domain===domain);
    for(const state of [domain==='media_player'?'playing':'on','unavailable']){
      gl.draws.length=0;row.state=state;refresh(new Map());
      assert.equal(current().filter(d=>d.color[0]<.5&&d.color[1]>.9).length,state==='unavailable'?0:1,domain);
    }
  }
  assert.ok(walk(main).filter(e=>e.dataset.regionKey).every(e=>!e.dataset.presence));
  gl.draws.length=0;
  kind.value='automation';kind.emit('change');
  assert.equal(current().length,0,'no automation has the wanted label');
  label.value='id:other';label.emit('change');
  assert.equal(current().length,1,'one automation even when paths are hidden');
  refresh(new Map([['automation.a_run',{revision,started:1,remaining:19990}]]),
    new Map([['automation.a_run',{revision,current:1}]]),true);
  const keys=()=>walk(main).filter(e=>e.dataset.regionKey);
  assert.equal(keys().filter(e=>e.dataset.pulse==='true'&&e.dataset.running==='true').length,1);
  control(e=>e.dataset.kind==='light').emit('click');
  assert.ok(keys().every(e=>e.dataset.pulse!=='true'&&e.dataset.running!=='true'));
  control(e=>e.dataset.kind==='all').emit('click');
  assert.ok(keys().every(e=>e.dataset.presence==='on'));
  assert.ok(keys().every(e=>e.dataset.pulse!=='true'),'a filter change cannot replay an old flash');
});

test('Overview picks the zone of the drawn match without issuing an entity intent',async t=>{
  const {gl,control,intents,inventories,paths}=await overview(t);
  paths.checked=false;gl.draws.length=0;paths.emit('change');
  const canvas=control(n=>n.className==='ps-brain-3d__canvas');
  const point=gl.draws.filter(d=>d.mode===gl.POINTS).at(-1);
  const [x,y,z]=point.data,m=gl.matrices.at(-1);
  const clip=k=>m[k]*x+m[4+k]*y+m[8+k]*z+m[12+k];
  canvas.dispatchEvent(Object.assign(new Event('click'),{clientX:300*(1+clip(0)/clip(3)),clientY:250*(1-clip(1)/clip(3))}));
  assert.deepEqual(intents.map(i=>[i.kind,i.scope.zone_id]),[['zone',inventories.get('b').scope.zone_id]]);
});
