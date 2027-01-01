'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
let atlas,partitionAtlas,regionMarkers,brainShapeKeys,occupiedAtlas,volumeMarkers;
test.before(async t=>{
  t.mock.method(globalThis,'fetch',async url=>{
    const file=path.basename(url.pathname);
    assert.match(file,/^brain-anatomy-(?:indices-v1\.bin|vertices-v1\.bin|segments-v1\.json)$/);
    return new Response(require('node:fs').readFileSync(path.join(__dirname,'../pilotsuite/web/app-panel',file)));
  });
  const api=await import('../pilotsuite/web/brain-atlas.mjs');
  ({partitionAtlas,regionMarkers,occupiedAtlas,volumeMarkers}=api);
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

// Independent parity check with both half-rays through the complete mesh,
// including the seam triangles. A point between disconnected solids fails.
function enclosed({data},p){
  for(let k=0;k<3;k++){
    const x=(k+1)%3,y=(k+2)%3;
    let before=0,after=0;
    for(let i=0;i<data.length;i+=18){
      const ax=data[i+x],ay=data[i+y],bx=data[i+x+6],by=data[i+y+6],cx=data[i+x+12],cy=data[i+y+12];
      const side=(a,b,c,d)=>(c-a)*(p[y]-b)-(d-b)*(p[x]-a);
      const u=side(bx,by,cx,cy),v=side(cx,cy,ax,ay),w=side(ax,ay,bx,by);
      if(!(u>0&&v>0&&w>0||u<0&&v<0&&w<0))continue;
      const z=(u*data[i+k]+v*data[i+k+6]+w*data[i+k+12])/(u+v+w);
      if(Math.abs(p[k]-z)<1e-9)return false;
      if(p[k]>z)before++;else after++;
    }
    if(!(before%2&&after%2))return false;
  }
  return true;
}

test('occupied 1/3/13/14/39-zone layouts place actual markers inside their own mesh',()=>{
  for(const n of [1,3,13,14,39]){
    const rows=occupiedAtlas(atlas,brainShapeKeys.slice(0,n)).filter(r=>r.shape);
    assert.equal(rows.length,n);
    for(const row of rows){
      const items=members(4),marks=volumeMarkers(row,items,null,'zone-'+row.shape);
      assert.equal(marks.length,items.length);
      for(const [i,p] of marks.entries()){
        assert.equal(p.descriptor,items[i].descriptor);
        assert.equal(p.member_id,items[i].member_id);
        assert.ok(enclosed(row,p.position.map(Math.fround)),n+' '+row.shape+' '+i);
      }
    }
  }
});

test('same explicit devices cluster and independent IDs stay stable through reorder and refresh',()=>{
  const row=atlas[2],items=members(32),device=p=>['m0','m3','m7'].includes(p.member_id)?'dev':null;
  const markers=volumeMarkers(row,items,device,'A');
  assert.equal(new Set(markers.map(p=>p.position.map(Math.fround).join())).size,items.length);
  const updated=items.toReversed().map(p=>({...p,label:'updated',descriptor:{revision:2}}));
  const refresh=volumeMarkers({...row,data:row.data.slice()},updated,device,'A');
  assert.deepEqual(refresh.map(p=>p.position).reverse(),markers.map(p=>p.position));
  assert.notDeepEqual(volumeMarkers(row,items,device,'B')[0].position,markers[0].position);
  const distance=p=>Math.hypot(...p.position.map((v,k)=>v-markers[0].position[k]));
  for(const i of [3,7])assert.ok(distance(markers[i])<Math.max(...row.extent)*.08);
  assert.ok(markers.some(p=>distance(p)>.2));
  assert.deepEqual(volumeMarkers(row,[],null,'A'),[]);
});

test('thematic affinity favours proximity without moving points to another region or relying on input order',()=>{
  const row=atlas[2],items=members(48);
  const theme=p=>'t'+(p.descriptor.i%4);
  const group=volumeMarkers(row,items,null,'topics',theme);
  const baseline=volumeMarkers(row,items,null,'topics');
  const reordered=volumeMarkers(row,items.toReversed(),null,'topics',theme).toReversed();
  assert.deepEqual(reordered,group);
  const distance=(a,b)=>Math.hypot(...a.position.map((v,k)=>v-b.position[k]));
  const peers=rows=>rows.reduce((sum,p,i)=>sum+distance(p,rows[i%4]),0);
  assert.ok(peers(group)<peers(baseline));
  for(const p of group)assert.ok(enclosed(row,p.position.map(Math.fround)));
  assert.equal(new Set(group.map(p=>p.position.join())).size,items.length);
  assert.ok(Math.max(...group.map(p=>distance(p,group[0])))>Math.max(...row.extent)*.45);
});

test('an open skin without a bounded interval keeps all identities on a real triangle',()=>{
  const row={shape:'skin',center:[.5,.5,0],extent:[1,1,0],
    data:new Float32Array([0,0,0,0,0,1,1,0,0,0,0,1,0,1,0,0,0,1])};
  const items=members(20),marks=volumeMarkers(row,items,null,'A');
  assert.equal(marks.length,items.length);
  for(const p of marks)assert.equal(faceOf(row,p.position),0);
  assert.equal(new Set(marks.map(p=>p.position.map(Math.fround).join())).size,items.length);
  assert.deepEqual(volumeMarkers(row,items.toReversed(),null,'A').reverse(),marks);
});

test('disconnected solids never place a marker in the space between them',()=>{
  const data=[];
  for(const x of [-3,2]){
    // Two closed unit boxes; no triangle spans the gap (-2,2).
    const points=Array.from({length:8},(_,i)=>[x+(i&1),(i>>1)&1,(i>>2)&1,0,0,1]);
    for(const [a,b,c,d] of [[0,2,3,1],[4,5,7,6],[0,1,5,4],[2,6,7,3],[0,4,6,2],[1,3,7,5]])
      for(const i of [a,b,c,a,c,d])data.push(...points[i]);
  }
  const row={shape:'pair',data:new Float32Array(data),center:[0,.5,.5],extent:[6,1,1]};
  const marks=volumeMarkers(row,members(64),null,'pair-zone');
  assert.equal(new Set(marks.map(p=>Math.sign(p.position[0]))).size,2);
  for(const p of marks){
    assert.ok(enclosed(row,p.position));
    assert.ok(Math.abs(p.position[0])>2);
  }
});

test('a dense device cluster retains distinct GPU points in a thin cut',()=>{
  const row=occupiedAtlas(atlas,brainShapeKeys.slice(0,39)).find(r=>r.shape==='ps-brain-13-v1:R-rear-lower~1');
  const items=members(1024).map((p,i)=>({...p,member_id:'registry:'+String(i).padStart(32,'0')}));
  const marks=volumeMarkers(row,items,()=> 'dev-1','zone-22');
  assert.equal(marks.length,items.length);
  assert.equal(new Set(marks.map(p=>p.position.map(Math.fround).join())).size,items.length);
});
