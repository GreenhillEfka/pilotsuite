'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
let atlas,partitionAtlas,regionMarkers,brainShapeKeys;
test.before(async t=>{
  t.mock.method(globalThis,'fetch',async url=>{
    const file=path.basename(url.pathname);
    assert.match(file,/^brain-anatomy-(?:indices-v1\.bin|vertices-v1\.bin|segments-v1\.json)$/);
    return new Response(require('node:fs').readFileSync(path.join(__dirname,'../pilotsuite/web/app-panel',file)));
  });
  const api=await import('../pilotsuite/web/brain-atlas.mjs');
  ({partitionAtlas,regionMarkers}=api);
  ({brainShapeKeys}=await import('../pilotsuite/web/brain-scene-renderer.mjs'));
  atlas=await api.anatomicalRegions();
});
const members=n=>Array.from({length:n},(_,i)=>({member_id:'m'+i,descriptor:{i}}));

// Independent point-in-triangle check. Project along the largest normal
// component, recover barycentric coordinates, then check the third dimension.
// Only the skin can supply markers. Shared cut faces are excluded.
function faceOf({data:a,surfaceLength=a.length},p){
  next:for(let i=0;i<surfaceLength;i+=18){
    for(let d=0;d<3;d++){
      if(p[d]<Math.min(a[i+d],a[i+6+d],a[i+12+d])||p[d]>Math.max(a[i+d],a[i+6+d],a[i+12+d]))
        continue next;
    }
    const u=[0,1,2].map(d=>a[i+6+d]-a[i+d]),v=[0,1,2].map(d=>a[i+12+d]-a[i+d]);
    const n=[0,1,2].map(d=>u[(d+1)%3]*v[(d+2)%3]-v[(d+1)%3]*u[(d+2)%3]);
    const k=n.map(Math.abs).indexOf(Math.max(...n.map(Math.abs)));
    if(n[k]===0)continue;
    const x=(k+1)%3,y=(k+2)%3,dx=p[x]-a[i+x],dy=p[y]-a[i+y];
    const s=(dx*v[y]-dy*v[x])/n[k],t=(dy*u[x]-dx*u[y])/n[k];
    if(s>0&&t>0&&s+t<1&&Math.abs(a[i+k]+s*u[k]+t*v[k]-p[k])<1e-10)return i;
  }
  return -1;
}

function verify(row,items,groups){
  const marks=regionMarkers(row,items,groups);
  assert.equal(marks.length,items.length);
  assert.equal(new Set(marks.map(p=>p.position.map(Math.fround).join())).size,items.length);
  return marks.map((mark,i)=>{
    assert.equal(mark.member_id,items[i].member_id);
    assert.equal(mark.descriptor,items[i].descriptor);
    assert.ok(mark.position.every(Number.isFinite));
    const face=faceOf(row,mark.position);
    assert.ok(face>=0,'outside skin: '+row.shape+' / '+mark.member_id);
    return face;
  });
}

test('every marker lies on its own surface in all 13 originals and 39 disjoint subregions',()=>{
  const thirds=partitionAtlas(atlas,brainShapeKeys.slice(0,39));
  for(const row of [...atlas,...thirds])if(row.shape)verify(row,members(16));
});

test('one region retains 1024 entities even with fewer than 384 skin triangles',()=>{
  const r=atlas.find(r=>r.shape.endsWith(':R-front-lower'));
  const [piece]=partitionAtlas([r],[r.shape,r.shape+'~1',r.shape+'~2',r.shape+'~3']);
  assert.ok(piece.surfaceLength/18<384);
  verify(piece,members(1024));
});

test('only explicit local device IDs cluster, with individual positions and no label grouping',()=>{
  const row=atlas[2],items=members(7).map(p=>({...p,label:'Gleich'}));
  const ids=new Map([['m0','device-A'],['m2','device-B'],['m3','device-A'],
    ['m4','device-B'],['m5',''],['m6','']]);
  const groups=p=>ids.get(p.member_id)??null;
  const faces=verify(row,items,groups);
  assert.equal(faces[0],faces[3]);assert.equal(faces[2],faces[4]);
  assert.equal(new Set(faces).size,5);
  assert.equal(new Set(verify(row,items)).size,7);
  assert.deepEqual(regionMarkers(row,items,groups),regionMarkers(row,items,groups));
});

test('all 1024 supported slot IDs get distinct display colors even across different bases',()=>{
  const colors=new Set();
  for(const key of brainShapeKeys){
    const base=atlas.find(r=>r.shape===key.split('~')[0]);
    const [part]=partitionAtlas([base],[key]);
    assert.equal(part.shape,key);
    colors.add(part.color);
  }
  assert.equal(colors.size,1024);
});
