import test from 'node:test';
import assert from 'node:assert/strict';

export function registerSemanticBrainMeshTests({mesh, geometryFor}) {
  const EPS=1e-10;
  const identities=['L','R'].flatMap(side=>['upper','lower'].flatMap(level=>
    ['front','mid','rear'].map(station=>'ps-brain-13-v1:'+side+'-'+station+'-'+level)));
  identities.push('ps-brain-13-v1:C-crown');
  const sub=(a,b)=>a.map((v,i)=>v-b[i]);
  const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const normal=(a,b,c)=>cross(sub(b,a),sub(c,a));
  const dist2=(a,b)=>dot(sub(a,b),sub(a,b));
  const index=i=>Number.isSafeInteger(i)&&i>=0&&i<mesh.vertices.length;
  const faces=new Map(mesh.faces.map(f=>[f.face_id,f]));
  const slots=new Map(mesh.slots.map(s=>[s.shape_id,s]));
  const triPoints=t=>t.map(i=>mesh.vertices[i]);
  const close=(a,b)=>assert.ok(Math.abs(a-b)<=EPS, a+' != '+b);
  const edges=t=>[[t[0],t[1]],[t[1],t[2]],[t[2],t[0]]];
  const edgeKey=(a,b)=>a<b?a+':'+b:b+':'+a;
  function oriented(t,o){return o===1?t:[t[0],t[2],t[1]]}
  function cellTriangles(s){
    return s.faces.flatMap(ref=>faces.get(ref.face_id).triangles.map(t=>oriented(t,ref.orientation)));
  }
  function manifold(triangles){
    const undirected=new Map(),vertices=new Set(),adj=triangles.map(()=>new Set());
    let volume6=0,minArea2=Infinity;
    triangles.forEach((tri,i)=>{
      const [a,b,c]=triPoints(tri),n=normal(a,b,c);
      const n2=dot(n,n);
      assert.ok(n2>0&&Number.isFinite(n2)); minArea2=Math.min(minArea2,n2);
      volume6+=dot(a,cross(b,c));tri.forEach(v=>vertices.add(v));
      for(const [u,v] of edges(tri)){
        const key=edgeKey(u,v);
        if(!undirected.has(key))undirected.set(key,[]);
        undirected.get(key).push({u,v,i});
      }
    });
    for(const inc of undirected.values()){
      assert.equal(inc.length,2);
      assert.equal(inc[0].u,inc[1].v);assert.equal(inc[0].v,inc[1].u);
      assert.notEqual(inc[0].i,inc[1].i);
      adj[inc[0].i].add(inc[1].i);adj[inc[1].i].add(inc[0].i);
    }
    const seen=new Set([0]),todo=[0];
    while(todo.length){for(const i of adj[todo.pop()])if(!seen.has(i)){seen.add(i);todo.push(i)}}
    assert.equal(seen.size,triangles.length);
    assert.equal(vertices.size-undirected.size+triangles.length,2);
    assert.ok(volume6>0);
    return {volume:volume6/6,minArea2,vertices};
  }

  test('fixed visual-only identities and exact existing geometry metadata; immutable whole catalog',()=>{
    assert.deepEqual(Object.keys(mesh),['schema','design_id','axes','vertices','faces','slots']);
    assert.equal(mesh.schema,'pilotsuite.semantic-brain-mesh/1');
    assert.equal(mesh.design_id,'ps-brain-13-v1');assert.equal(mesh.axes,'normalized-visual');
    assert.equal(mesh.slots.length,13);assert.deepEqual(mesh.slots.map(s=>s.shape_id),identities);
    assert.equal(slots.size,13);
    const frozen=v=>{if(v!==null&&typeof v==='object'){assert.ok(Object.isFrozen(v));Object.values(v).forEach(frozen)}};
    frozen(mesh);
    for(const s of mesh.slots){
      assert.deepEqual(Object.keys(s),['shape_id','geometry','faces']);
      assert.deepEqual(Object.keys(s.geometry),['shape_id','center','bounds']);
      assert.deepEqual(Object.keys(s.geometry.bounds),['min','max']);
      assert.equal(s.geometry.shape_id,s.shape_id);
      assert.strictEqual(geometryFor(s.shape_id),s.geometry);
      for(const v of [s.geometry.center,s.geometry.bounds.min,s.geometry.bounds.max]){
        assert.ok(v.length===3&&v.every(Number.isFinite));
      }
    }
    for(const id of [null,undefined,0,'','zone-fictional','ps-brain-13-v1:unknown'])assert.equal(geometryFor(id),null);
    console.log('13 stable visual IDs, exact triple metadata and all nested values frozen; unrelated identity stays null');
  });

  test('global indexed faces have canonical nondegenerate fan and exact pair ownership',()=>{
    assert.equal(mesh.vertices.length,220);
    assert.equal(new Set(mesh.vertices.map(v=>JSON.stringify(v))).size,220);
    assert.ok(mesh.vertices.every(v=>v.length===3&&v.every(Number.isFinite)));
    assert.equal(mesh.faces.length,305);assert.equal(faces.size,305);
    const pair=new Set();let ext=0,inter=0,extTriangles=0;
    for(const [i,f] of mesh.faces.entries()){
      assert.deepEqual(Object.keys(f),['face_id','polygon','triangles','kind','owners']);
      assert.equal(f.face_id,'f'+String(i).padStart(4,'0'));
      assert.ok(f.polygon.length>=3&&f.polygon.every(index)&&new Set(f.polygon).size===f.polygon.length);
      assert.deepEqual(f.triangles,f.polygon.slice(1,-1).map((v,j)=>[f.polygon[0],v,f.polygon[j+2]]));
      assert.ok(f.owners.every(o=>slots.has(o.shape_id)));
      if(f.kind==='exterior'){ext++;extTriangles+=f.triangles.length;assert.equal(f.owners.length,1);assert.equal(f.owners[0].orientation,1)}
      else {assert.equal(f.kind,'interface');inter++;assert.equal(f.owners.length,2);
        assert.equal(f.owners[0].orientation,1);assert.equal(f.owners[1].orientation,-1);
        assert.notEqual(f.owners[0].shape_id,f.owners[1].shape_id);
        const key=f.owners.map(o=>o.shape_id).sort().join('|');assert.ok(!pair.has(key));pair.add(key);
      }
      for(const t of f.triangles){const [a,b,c]=triPoints(t),n=normal(a,b,c);assert.ok(dot(n,n)>0)}
    }
    assert.equal(ext,273);assert.equal(inter,32);assert.equal(extTriangles,420);
    console.log('220 vertices; 305 faces = 273 exterior + 32 paired interface; 420 exterior triangles');
  });

  test('every cell is a closed connected oriented convex manifold, true vertex-derived AABB and positive volume',()=>{
    let minimum=Infinity,minArea=Infinity,minInner=Infinity;
    for(const s of mesh.slots){
      assert.equal(new Set(s.faces.map(r=>r.face_id)).size,s.faces.length);
      for(const ref of s.faces){
        const f=faces.get(ref.face_id);assert.ok(f);
        assert.equal(f.owners.filter(o=>o.shape_id===s.shape_id&&o.orientation===ref.orientation).length,1);
      }
      assert.equal(s.faces.length,mesh.faces.filter(f=>f.owners.some(o=>o.shape_id===s.shape_id)).length);
      assert.ok(s.faces.some(r=>faces.get(r.face_id).kind==='exterior'));
      const triangles=cellTriangles(s),p=manifold(triangles),center=s.geometry.center;
      minimum=Math.min(minimum,p.volume);minArea=Math.min(minArea,p.minArea2);
      for(let axis=0;axis<3;axis++){
        const vals=[...p.vertices].map(i=>mesh.vertices[i][axis]);
        assert.equal(s.geometry.bounds.min[axis],Math.min(...vals));
        assert.equal(s.geometry.bounds.max[axis],Math.max(...vals));
        assert.ok(center[axis]>s.geometry.bounds.min[axis]&&center[axis]<s.geometry.bounds.max[axis]);
      }
      for(const t of triangles){
        const [a,b,c]=triPoints(t),n=normal(a,b,c);
        const centerDot=dot(n,sub(center,a));
        assert.ok(centerDot<0);minInner=Math.min(minInner,-centerDot);
        for(const v of p.vertices)assert.ok(dot(n,sub(mesh.vertices[v],a))<=EPS);
      }
    }
    assert.ok(minimum>.3);
    console.log('13 closed outward convex Euler-2 cells; min volume',minimum,'min squared area-normal',minArea,'min interior support',minInner);
  });

  test('actual exported bisectors separate cell interiors and exactly pair shared interfaces, all13 adjacent/exposed',()=>{
    const adjacent=new Map(identities.map(id=>[id,new Set()]));
    for(const s of mesh.slots){
      const ids=new Set(cellTriangles(s).flat());
      for(const id of ids){
        const v=mesh.vertices[id], own=dist2(v,s.geometry.center);
        for(const other of mesh.slots)assert.ok(own<=dist2(v,other.geometry.center)+EPS);
      }
      for(const other of mesh.slots)if(other!==s)assert.ok(dist2(s.geometry.center,other.geometry.center)>0);
    }
    for(const f of mesh.faces.filter(f=>f.kind==='interface')){
      const [x,y]=f.owners,a=slots.get(x.shape_id),b=slots.get(y.shape_id);
      const [v0,v1,v2]=triPoints(f.triangles[0]),n=normal(v0,v1,v2);
      assert.ok(dot(n,sub(a.geometry.center,v0))<0);
      assert.ok(dot(n,sub(b.geometry.center,v0))>0);
      for(const id of f.polygon){const v=mesh.vertices[id];close(dist2(v,a.geometry.center),dist2(v,b.geometry.center))}
      adjacent.get(a.shape_id).add(b.shape_id);adjacent.get(b.shape_id).add(a.shape_id);
    }
    const seen=new Set([identities[0]]),todo=[identities[0]];
    while(todo.length){for(const id of adjacent.get(todo.pop()))if(!seen.has(id)){seen.add(id);todo.push(id)}}
    assert.equal(seen.size,13);
    for(const s of mesh.slots){
      let area=0;
      for(const r of s.faces){const f=faces.get(r.face_id);if(f.kind==='exterior')for(const t of f.triangles){
        const [a,b,c]=triPoints(t),n=normal(a,b,c);area+=Math.sqrt(dot(n,n))/2;
      }}
      assert.ok(area>0);
    }
    console.log('all cell vertices in own exact-design Voronoi halfspaces (export tolerance); 32 paired bisectors; adjacency connected and 13 nonzero exterior regions');
  });

  test('global exterior skin is closed and outward with same union volume, exact intended normalized dimensions',()=>{
    const shell=mesh.faces.filter(f=>f.kind==='exterior').flatMap(f=>f.triangles);
    const h=manifold(shell);
    const sum=mesh.slots.reduce((a,s)=>a+manifold(cellTriangles(s)).volume,0);
    close(h.volume,sum);close(h.volume,6.538848938247333);
    const bounds=[0,1,2].map(axis=>[Math.min(...mesh.vertices.map(v=>v[axis])),Math.max(...mesh.vertices.map(v=>v[axis]))]);
    assert.deepEqual(bounds,[[-1.04,1.04],[-1.05,1.25],[-1.28,1.36]]);
    console.log('closed connected exterior; exterior volume',h.volume,'cell sum',sum,'normalized bounds',bounds);
  });
}
