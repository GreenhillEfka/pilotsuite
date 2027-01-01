'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
let atlas,renderer,regions;
const members=n=>Array.from({length:n},(_,i)=>({member_id:'m'+i,descriptor:{member_id:'m'+i}}));

test.before(async t=>{
  t.mock.method(globalThis,'fetch',async url=>{
    const file=path.basename(url.pathname);
    assert.match(file,/^brain-anatomy-(?:indices-v1\.bin|vertices-v1\.bin|segments-v1\.json)$/);
    return new Response(fs.readFileSync(path.join(__dirname,'../pilotsuite/web/app-panel',file)));
  });
  atlas=await import('../pilotsuite/web/brain-atlas.mjs');
  renderer=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  regions=await atlas.forView(renderer.brainShapeKeys.slice(0,13));
});
const camera=(row,aspect,sign,zoom)=>renderer.brainCameraFrame({
  target:row.center,radius:Math.max(...row.extent)*.54
},aspect,[0,0,sign],zoom,row);

test('volume icons in both views stay at the exact projected member throughout rotation, zoom and dense hits',()=>{
  for(const [w,h] of [[320,230],[760,460]])for(const sign of [-1,1])for(const zoom of [1,1.26]){
    const row=regions[10],items=members(32),device=p=>Number(p.member_id.slice(1))<12?'d1':null;
    const marks=atlas.volumeMarkers(row,items,device,'z');
    const frame=camera(row,w/h,sign,zoom);
    const icons=renderer.brainIconPositions(frame,marks,w,h);
    assert.equal(icons.length,marks.length);
    for(const icon of icons){
      const p=marks.find(m=>m.member_id===icon.id),m=frame.matrix;
      const clip=k=>p.position.reduce((sum,v,i)=>sum+m[k+4*i]*v,m[k+12]);
      assert.ok(Math.abs((1+clip(0)/clip(3))/2-icon.x)<1e-6,'detached X '+icon.id);
      assert.ok(Math.abs((1-clip(1)/clip(3))/2-icon.y)<1e-6,'detached Y '+icon.id);
      const hit=renderer.pickBrainMember(frame,marks,icon.x*2-1,1-icon.y*2,w,h);
      assert.equal(hit,p);
    }
  }
});

test('all 13 packaged volumes spread independent devices but keep each device family tightly clustered',()=>{
  const device=p=>p.member_id.split(':')[0];
  const items=members(20).flatMap(({member_id:id})=>[
    {member_id:id+':0'},{member_id:id+':1'},{member_id:id+':2'}
  ]);
  let dispersed=0,total=0;
  for(const row of regions){
    const marks=atlas.volumeMarkers(row,items,device,'z');
    const heads=marks.filter((_,i)=>i%3===0);
    const distance=(p,q)=>Math.hypot(...p.position.map((v,k)=>v-q.position[k]))/Math.max(...row.extent);
    assert.deepEqual(atlas.volumeMarkers(row,items.toReversed(),device,'z').reverse(),marks);
    for(const [i,p] of marks.entries())assert.ok(distance(p,heads[Math.floor(i/3)])<.08);
    for(const head of heads){
      total++;
      if(heads.every(p=>head===p||distance(head,p)>.086))dispersed++;
    }
  }
  assert.ok(dispersed>=total*.8,dispersed+' separated of '+total);
});

test('weighted support gives smaller segments breathing space without changing the anatomical surfaces',()=>{
  const sizes=regions.map(({data:a})=>{
    let area=0;
    for(let i=0;i<a.length;i+=18){
      const edge=(u,v)=>Math.hypot(...[0,1,2].map(k=>a[i+u+k]-a[i+v+k]));
      const x=edge(0,6),y=edge(6,12),z=edge(12,0),s=(x+y+z)/2;
      area+=Math.sqrt(Math.max(0,s*(s-x)*(s-y)*(s-z)));
    }
    return area;
  });
  const mean=sizes.reduce((a,b)=>a+b)/sizes.length;
  const cv=Math.sqrt(sizes.reduce((a,b)=>a+(b-mean)**2,0)/sizes.length)/mean;
  assert.ok(cv<.33,'relative spread of coloured area: '+cv);
});

test('thin slices and folded zones surround device centres even after oblique rotations',async()=>{
  const raw=await atlas.anatomicalRegions();
  const thirds=atlas.partitionAtlas(raw,renderer.brainShapeKeys.slice(0,39));
  const rows=[...raw,...thirds].filter(r=>r.shape);
  for(const row of rows){
    const points=atlas.volumeMarkers(row,members(6),p=>'dev'+Math.floor(Number(p.member_id.slice(1))/3),'z');
    for(const p of points){
      for(const axis of [[1,0,0],[0,1,0],[0,0,1],[.6,.48,.64],[-.8,.36,.48]]){
        for(const sign of [-1,1]){
          const ray={eye:p.position,forward:axis.map(v=>v*sign),right:[0,0,0],up:[0,0,0],
            near:1e-9,far:10,tanX:1,tanY:1};
          assert.equal(atlas.corticalHit([row],ray,0,0),row.shape,row.shape+' / '+p.member_id+' / '+ray.forward);
        }
      }
    }
  }
});
