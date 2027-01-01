'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
let atlas,keys;

test.before(async t=>{
  t.mock.method(globalThis,'fetch',async url=>{
    const file=path.basename(url.pathname);
    assert.match(file,/^brain-anatomy-(?:indices-v1\.bin|vertices-v1\.bin|segments-v1\.json)$/);
    return new Response(fs.readFileSync(path.join(__dirname,'../pilotsuite/web/app-panel',file)));
  });
  atlas=await import('../pilotsuite/web/brain-atlas.mjs');
  ({brainShapeKeys:keys}=await import('../pilotsuite/web/brain-scene-renderer.mjs'));
});

const members=Array.from({length:96},(_,i)=>({member_id:'m'+i,topic:'g'+i%4}));
const theme=p=>p.topic;
const markers=(row,items=members)=>atlas.volumeMarkers(row,items,null,'zone'+row.shape,theme);
const distance=(p,q)=>Math.hypot(...p.position.map((v,k)=>v-q.position[k]));

test('whole atlas reaches the lower rear in sparse, standard and subdivided layouts with no extra region',async()=>{
  assert.deepEqual(await atlas.forView([]),[]);
  for(const n of [1,3,13,14,39]){
    const ids=keys.slice(0,n),regions=await atlas.forView(ids);
    assert.deepEqual(regions.map(r=>r.shape).sort(),ids.toSorted());
    const sides=new Set();
    for(const row of regions){
      for(const {position:p} of markers(row)){
        if(p[1]>=-1.14||p[0]<=.4)continue;
        sides.add(Math.sign(p[2]));
        // The occupied lower body must surround the point from both sides.
        for(const k of [0,1,2])for(const sign of [-1,1]){
          const ray={eye:p,forward:[0,1,2].map(axis=>axis===k?sign:0),right:[0,0,0],up:[0,0,0],
            near:1e-9,far:10,tanX:1,tanY:1};
          assert.equal(atlas.corticalHit([row],ray,0,0),row.shape);
        }
      }
    }
    assert.deepEqual([...sides].sort(),[-1,1],n+' zones: rear lower coverage on both sides');
  }
});

test('device themes stay local without collapsing depth or responding to report and label updates',async()=>{
  const regions=await atlas.forView(keys.slice(0,13));
  let ratio=0;
  for(const row of regions){
    const points=markers(row);
    const refreshed=members.toReversed().map(p=>({...p,label:'changed',state:'unavailable'}));
    assert.deepEqual(markers(row,refreshed).reverse().map(p=>p.position),points.map(p=>p.position));
    assert.equal(new Set(points.map(p=>p.position.join())).size,members.length);
    let near=0,other=0,same=0,different=0;
    for(const p of points)for(const q of points)if(p!==q){
      if(p.topic===q.topic){near+=distance(p,q);same++;}
      else {other+=distance(p,q);different++;}
    }
    ratio+=(near/same)/(other/different);
    const depth=points.map(p=>p.position[2]);
    assert.ok(Math.max(...depth)-Math.min(...depth)>.42*row.extent[2],row.shape);
  }
  assert.ok(ratio/regions.length<.70,'mean within/between topic distance '+ratio/regions.length);
});

test('only explicit device siblings expose a shared interior centre, never a stale or foreign one',async()=>{
  const [row]=await atlas.forView(keys.slice(0,1));
  const items=members.map((p,i)=>({...p,device:'device-'+Math.floor(i/3),label:'same'}));
  items.push({member_id:'single',device:'solo',deviceCenter:[99,99,99]},
    {member_id:'orphan',deviceCenter:[99,99,99]});
  const place=(region,list)=>atlas.volumeMarkers(region,list,p=>p.device,'A',theme);
  const points=place(row,items),centers=new Set();
  for(let i=0;i<members.length;i+=3){
    const center=points[i].deviceCenter;
    assert.ok(center.every(Number.isFinite));
    centers.add(center.join());
    for(const p of points.slice(i,i+3)){
      assert.equal(p.deviceCenter,center);
      assert.ok(distance(p,{position:center})<.038*Math.max(...row.extent));
    }
  }
  assert.equal(centers.size,members.length/3);
  for(const p of points.slice(-2))assert.equal('deviceCenter' in p,false);
  assert.deepEqual(place(row,items.toReversed()).reverse(),points);
  const open={shape:'skin',center:[.5,.5,0],extent:[1,1,0],
    data:new Float32Array([0,0,0,0,0,1,1,0,0,0,0,1,0,1,0,0,0,1])};
  for(const p of place(open,items.slice(0,3)))assert.equal('deviceCenter' in p,false);
});

test('an open backing sheet cannot pull markers across the edge of its assigned region',()=>{
  const cube=[];
  const vertices=Array.from({length:8},(_,i)=>[i&1,(i>>1)&1,(i>>2)&1,0,0,1]);
  for(const [a,b,c,d] of [[0,2,3,1],[4,5,7,6],[0,1,5,4],[2,6,7,3],[0,4,6,2],[1,3,7,5]])
    for(const i of [a,b,c,a,c,d])cube.push(...vertices[i]);
  const core={shape:'box',center:[.5,.5,.5],extent:[1,1,1],data:new Float32Array(cube)};
  // All three axes could intersect an incomplete box in pairs except for
  // rays through the missing triangle. The entire open shell stays exterior.
  const support={shape:null,center:[4.5,.5,.5],extent:[1,1,1],
    data:new Float32Array(cube.slice(18).map((v,i)=>i%6===0?v+4:v))};
  const [row]=atlas.zoneAtlas([core,support],['box']);
  assert.equal(row.data.length,core.data.length+support.data.length);
  assert.deepEqual(markers(row),markers(core));
  for(const p of markers(row))assert.ok(p.position.every(v=>v>0&&v<1));
});

test('a device spoke cannot cross a thin gap between nearby folds even if its midpoint is inside',()=>{
  const family=members.slice(0,8);
  // Two solids separated by .005. Repeat at an angle so matching just
  // one axis interval cannot stand in for checking the actual spoke.
  for(const [c,s] of [[1,0],[.6,.8]]){
    const rotate=(x,y,z)=>[c*x-s*y,s*x+c*y,z];
    const data=[];
    for(const x of [0,.025]){
      const corners=Array.from({length:8},(_,i)=>rotate(x+(i&1)*.02,(i>>1)&1,(i>>2)&1));
      for(const [a,b,d,e] of [[0,2,3,1],[4,5,7,6],[0,1,5,4],[2,6,7,3],[0,4,6,2],[1,3,7,5]])
        for(const i of [a,b,d,a,d,e])data.push(...corners[i],0,0,1);
    }
    const row={shape:'near-folds',data:new Float32Array(data),center:rotate(.0225,.5,.5),
      extent:[.045*c+s,.045*s+c,1]};
    const side=p=>{
      const x=c*p[0]+s*p[1];
      assert.ok(x>0&&x<.02||x>.025&&x<.045,'inside a solid');
      return x<.02;
    };
    const occupied=new Set();
    for(let seed=0;seed<100;seed++){
      const points=atlas.volumeMarkers(row,family,()=> 'device','z'+seed);
      const center=points[0].deviceCenter;
      assert.ok(center);
      occupied.add(side(center));
      assert.equal(new Set(points.map(p=>p.position.join())).size,family.length);
      for(const p of points){
        assert.equal(p.deviceCenter,center);
        assert.equal(side(p.position),side(center),'fold crossed at seed '+seed+' / '+p.member_id);
      }
    }
    assert.equal(occupied.size,2);
  }
});

test('equal closed islands of one zone stay usable even at very different triangle counts',()=>{
  function cube(x,steps){
    const data=[];
    for(let axis=0;axis<3;axis++)for(const side of [-1,1]){
      for(let u=0;u<steps;u++)for(let v=0;v<steps;v++){
        for(const [i,j] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]){
          const p=[0,0,0];
          p[axis]=side*.5;
          p[(axis+1)%3]=((u+i)/steps-.5)*side;
          p[(axis+2)%3]=(v+j)/steps-.5;
          data.push(p[0]+x,p[1],p[2],0,0,1);
        }
      }
    }
    return {shape:null,data:new Float32Array(data),center:[x,0,0],extent:[1,1,1]};
  }
  const core={...cube(0,1),shape:'box'};
  const [row]=atlas.zoneAtlas([core,cube(2,1),cube(-2,16)],['box']);
  const counts=[0,0,0];
  const devices=members.map((p,i)=>({...p,device:'d'+Math.floor(i/2)}));
  for(const p of atlas.volumeMarkers(row,devices,m=>m.device,'zone')){
    const [x,y,z]=p.deviceCenter;
    const island=Math.round(x/2);
    assert.ok(Math.max(Math.abs(x-2*island),Math.abs(y),Math.abs(z))<.5);
    assert.equal(Math.round(p.position[0]/2)+0,island+0);
    counts[island+1]++;
  }
  assert.ok(Math.min(...counts)*2>=Math.max(...counts),'device distribution '+counts);
});

test('sparse layouts fill the lower rear with grouped devices even when one zone owns all folds',async()=>{
  const [row]=await atlas.forView(keys.slice(0,1));
  const devices=Array.from({length:48},(_,i)=>[0,1].map(j=>({
    member_id:'e'+i+'_'+j,device:'d'+String(i).padStart(2,'0'),topic:'t'+i%4
  }))).flat();
  let both=0;
  for(let seed=0;seed<4;seed++){
    const points=atlas.volumeMarkers(row,devices,p=>p.device,'z'+seed+row.shape,theme);
    const sides=new Set();
    for(let i=0;i<points.length;i+=2){
      const p=points[i].deviceCenter;
      assert.equal(p,points[i+1].deviceCenter);
      if(p[1]<-1.14&&p[0]>.4)sides.add(Math.sign(p[2]));
    }
    assert.ok(sides.size,'lower rear left empty for seed '+seed);
    if(sides.size===2)both++;
  }
  assert.ok(both>=3,'lower rear reached on both sides for '+both+' of 4 stable seeds');
});
