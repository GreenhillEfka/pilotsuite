'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
let atlas,partitionAtlas,occupiedAtlas,corticalHit,regionMarkers;
test.before(async t=>{
  // The actual packaged geometry and its production pin check, no network.
  t.mock.method(globalThis,'fetch',async url=>{
    const file=path.basename(url.pathname);
    assert.match(file,/^brain-anatomy-(?:indices-v1\.bin|vertices-v1\.bin|segments-v1\.json)$/);
    return new Response(fs.readFileSync(path.join(__dirname,'../pilotsuite/web/app-panel',file)));
  });
  const api=await import('../pilotsuite/web/brain-atlas.mjs');
  ({partitionAtlas,occupiedAtlas,corticalHit,regionMarkers}=api);
  atlas=await api.anatomicalRegions();
});
const axes=[0,1,2],close=(a,b)=>assert.ok(Math.abs(a-b)<2e-6,`${a} vs ${b}`);
const widest=row=>row.extent.indexOf(Math.max(...row.extent));
const ends=(row,k)=>[-.5,.5].map(t=>row.center[k]+row.extent[k]*t);

test('one existing or lone extra slot uses exactly its full surface, retaining the neutral occluder',()=>{
  const keys=atlas.filter(r=>r.shape).map(r=>r.shape);
  assert.equal(keys.length,13);
  const old=partitionAtlas(atlas,keys);
  assert.equal(old.length,atlas.length);
  for(const [i,row] of old.entries()){
    assert.equal(row.shape,atlas[i].shape);
    assert.strictEqual(row.data,atlas[i].data);
  }
  const lone=partitionAtlas(atlas,[keys[0]+'~2']);
  assert.equal(lone[0].shape,keys[0]+'~2');
  assert.strictEqual(lone[0].data,atlas[0].data);
  assert.equal(lone.at(-1).shape,null);
  assert.equal(lone.length,atlas.length);
  assert.equal(atlas[0].shape,keys[0]);
});

test('numeric slot order is deterministic even with gaps and reversed input',()=>{
  const base=atlas[0].shape,keys=[base,base+'~1',base+'~2',base+'~10'];
  const first=partitionAtlas(atlas,keys),again=partitionAtlas(atlas,keys.toReversed());
  assert.deepEqual(first.slice(0,4).map(r=>r.shape),keys);
  assert.deepEqual(again,first);
  assert.equal(new Set(first.slice(0,4).map(r=>r.color)).size,4);
  for(const ids of [[base,base],['missing'],[base+'~01'],[base+'~0'],[base+'~1~2'],[null]])
    assert.throws(()=>partitionAtlas(atlas,ids));
});

// Measure the geometry itself. Only triangles wholly on a new seam are caps.
function measure({data},k,planes=[]){
  let area=0,probe=null,maxArea=0;
  const caps=planes.map(()=>0);
  assert.ok(data instanceof Float32Array&&data.length>0&&data.length%18===0);
  assert.ok(data.every(Number.isFinite));
  for(let i=0;i<data.length;i+=18){
    const u=axes.map(j=>data[i+j+6]-data[i+j]),v=axes.map(j=>data[i+j+12]-data[i+j]);
    const n=axes.map(j=>u[(j+1)%3]*v[(j+2)%3]-u[(j+2)%3]*v[(j+1)%3]);
    const size=Math.hypot(...n)/2;
    const seam=planes.findIndex(c=>[0,6,12].every(j=>data[i+j+k]===c));
    if(seam>=0){caps[seam]+=n[k]/2;continue;}
    area+=size;
    if(size>maxArea){
      maxArea=size;
      const forward=n.map(x=>-x/(2*size));
      const eye=axes.map(j=>(data[i+j]+data[i+j+6]+data[i+j+12])/3-forward[j]*.0001);
      probe={eye,forward,up:[0,1,0],right:[1,0,0],near:0,far:.0002,tanX:1,tanY:1};
    }
  }
  return {area,caps,probe};
}

test('all 13 bases split into exclusive thirds, conserving exterior area, cut faces, picks and marker IDs',()=>{
  const slots=atlas.filter(r=>r.shape);
  const full=partitionAtlas(atlas,slots.flatMap(r=>[r.shape,r.shape+'~1',r.shape+'~2']));
  assert.equal(full.length,40);
  for(const [i,base] of slots.entries()){
    const k=widest(base),pieces=full.slice(i*3,i*3+3);
    const planes=pieces.slice(1).map(p=>Math.fround(ends(p,k)[0]));
    let sum=0,last;
    for(const [j,row] of pieces.entries()){
      assert.equal(row.shape,base.shape+(j?'~'+j:''));
      assert.ok(row.extent.every(v=>Number.isFinite(v)&&v>0));
      const [a,b]=ends(row,k);
      for(let t=k;t<row.data.length;t+=6)assert.ok(row.data[t]>=a-1e-7&&row.data[t]<=b+1e-7);
      const {area,caps,probe}=measure(row,k,planes);
      assert.ok(area>0);
      if(last){
        close(ends(last.row,k)[1],a);
        assert.ok(last.caps[j-1]>0,'cut face '+row.shape);
        close(caps[j-1],-last.caps[j-1]);
      }
      last={row,caps};sum+=area;
      assert.equal(corticalHit(full,probe,0,0),row.shape);
      assert.equal(corticalHit([row],probe,0,0),row.shape);
      const points=regionMarkers(row,[{member_id:'a'},{member_id:'b'}]);
      assert.deepEqual(points.map(p=>p.member_id),['a','b']);
      for(const p of points)assert.ok(p.position[k]>a&&p.position[k]<b);
    }
    close(sum,measure(base,k).area);
  }
});

test('each fourteenth-zone choice yields one shared cut with opposite normals and no duplicate volume',()=>{
  const keys=atlas.filter(r=>r.shape).map(r=>r.shape);
  for(const [index,key] of keys.entries()){
    const full=partitionAtlas(atlas,[...keys,key+'~1']);
    assert.equal(full.length,15);
    const [a,b]=full.slice(index,index+2),base=atlas[index],k=widest(base);
    assert.equal(a.shape,key);assert.equal(b.shape,key+'~1');
    assert.equal(a.color,base.color);assert.notEqual(b.color,a.color);
    const plane=Math.fround(ends(a,k)[1]);
    close(plane,ends(b,k)[0]);
    const left=measure(a,k,[plane]),right=measure(b,k,[plane]);
    assert.ok(left.area>0&&right.area>0&&left.caps[0]>0);
    close(left.caps[0],-right.caps[0]);
    close(left.area+right.area,measure(base,k).area);
    assert.equal(corticalHit(full,left.probe,0,0),a.shape);
    assert.equal(corticalHit(full,right.probe,0,0),b.shape);
    assert.equal(corticalHit([...full].reverse(),right.probe,0,0),b.shape);
  }
});

test('two exterior hits in one house view select different siblings on the same anatomical surface',()=>{
  const keys=atlas.filter(r=>r.shape).map(r=>r.shape),base='ps-brain-13-v1:R-mid-upper';
  const frame={eye:[0,0,5],forward:[0,0,-1],right:[1,0,0],up:[0,1,0],near:.01,far:12,tanX:.4,tanY:.4};
  const divided=partitionAtlas(atlas,[...keys,base+'~1']);
  for(const [x,expected] of [[-.15,base],[.4,base+'~1']]){
    assert.equal(corticalHit(atlas,frame,x,.2),base);
    assert.equal(corticalHit(divided,frame,x,.2),expected);
  }
});

test('the overview has one region per bound zone, preserving neutral anatomy and each triangle once',()=>{
  const keys=atlas.filter(r=>r.shape).map(r=>r.shape);
  for(const ids of [[keys[2]],[keys[9],keys[6]],keys.slice(1,8),keys.slice(1),keys,[...keys,keys[0]+'~1'],
      [keys[0],keys[0]+'~1',keys[3]+'~2',keys[10]]]){
    const rows=occupiedAtlas(atlas,ids),slots=rows.filter(r=>r.shape);
    assert.deepEqual(slots.map(r=>r.shape).sort(),[...ids].sort());
    assert.equal(new Set(slots.map(r=>r.color)).size,ids.length);
    assert.deepEqual(rows.filter(r=>!r.shape),atlas.filter(r=>!r.shape));
    assert.deepEqual(rows,occupiedAtlas(atlas,ids.toReversed()));
    const raw=partitionAtlas(atlas,ids);
    assert.equal(rows.reduce((n,r)=>n+r.data.length,0),raw.reduce((n,r)=>n+r.data.length,0));
    for(const row of slots){
      assert.equal(row.color,raw.find(r=>r.shape===row.shape).color);
      assert.equal((row.surfaceLength??row.data.length)%18,0);
      assert.ok(row.extent.every(x=>Number.isFinite(x)&&x>0));
      for(let i=0;i<row.data.length;i+=6)for(let k=0;k<3;k++)
        assert.ok(Math.abs(row.data[i+k]-row.center[k])<=row.extent[k]/2+2e-6);
    }
  }
  assert.equal(occupiedAtlas(atlas,[]).filter(r=>r.shape).length,0);
});
test('clicks on formerly empty cortex, mini surface and device markers use the identical surviving zone',()=>{
  const base=atlas[0].shape,rows=occupiedAtlas(atlas,[base]),slot=rows.find(r=>r.shape===base);
  const frame={eye:[0,0,5],forward:[0,0,-1],right:[1,0,0],up:[0,1,0],near:.01,far:12,tanX:.4,tanY:.4};
  for(const x of [-.15,.4]){
    assert.notEqual(corticalHit(atlas,frame,x,.2),base);
    assert.equal(corticalHit(rows,frame,x,.2),base);
  }
  assert.equal(regionMarkers(slot,[{member_id:'a'},{member_id:'b'}],()=>null).length,2);
});

test('simultaneous activity brightens rather than replacing zone hues, with no colour carryover',async()=>{
  const {regionTint}=await import('../pilotsuite/web/brain-scene-renderer.mjs');
  const keys=atlas.filter(r=>r.shape).map(r=>r.shape);
  const rows=occupiedAtlas(atlas,[...keys,keys[0]+'~1',keys[0]+'~2']).filter(r=>r.shape);
  const active=rows.map(({rgb})=>regionTint(rgb,400));
  assert.equal(new Set(active.map(rgb=>rgb.map(v=>Math.round(v*255)).join())).size,rows.length);
  for(const [i,row] of rows.entries()){
    assert.strictEqual(regionTint(row.rgb,0),row.rgb);
    assert.deepEqual(regionTint(row.rgb,800),row.rgb);
    assert.ok(active[i].some((x,k)=>x>row.rgb[k]));
    assert.deepEqual(active[i].map((x,k)=>[x,k]).sort((a,b)=>a[0]-b[0]).map(r=>r[1]),
      row.rgb.map((x,k)=>[x,k]).sort((a,b)=>a[0]-b[0]).map(r=>r[1]));
  }
});

test('three far-side zones share the visible hemisphere on first opening',()=>{
  const keys=['L-front-lower','L-front-upper','C-crown'].map(s=>'ps-brain-13-v1:'+s);
  const rows=occupiedAtlas(atlas,keys);
  const frame={eye:[0,0,5],forward:[0,0,-1],right:[1,0,0],up:[0,1,0],near:.01,far:12,tanX:.4,tanY:.4};
  const hits=new Set();
  for(let i=-6;i<=6;i++)for(let j=-4;j<=4;j++){
    const hit=corticalHit(rows,frame,i/10,j/10);
    if(hit)hits.add(hit);
  }
  assert.deepEqual([...hits].sort(),keys.sort());
});

// The raw anatomy retains its neutral support. Only the occupied display
// transfers those exact triangles, including normals, to selectable regions.
test('zoneAtlas preserves every skin, cap, device position and support face exactly once',async()=>{
  const {zoneAtlas,volumeMarkers}=await import('../pilotsuite/web/brain-atlas.mjs');
  const keys=atlas.filter(r=>r.shape).map(r=>r.shape);
  const triangles=(data,start,end)=>{
    const bytes=Buffer.from(data.buffer,data.byteOffset,data.byteLength),out=[];
    for(let i=start;i<end;i+=18)out.push(bytes.toString('base64',i*4,(i+18)*4));
    return out;
  };
  const expected=atlas.filter(r=>!r.shape).flatMap(r=>triangles(r.data,0,r.data.length)).sort();
  assert.equal(expected.length,13410);
  assert.deepEqual(zoneAtlas(atlas,[]),[]);
  const markers=[{member_id:'lamp'},{member_id:'level'}];
  for(const ids of [[keys[2]],[keys[9],keys[6]],keys,[...keys,keys[0]+'~1'],
      keys.flatMap(k=>[k,k+'~1',k+'~2']),[keys[3]+'~2',keys[3],keys[10],keys[0]]]){
    const before=occupiedAtlas(atlas,ids).filter(r=>r.shape);
    const rows=zoneAtlas(atlas,ids),extra=[];
    assert.deepEqual(rows.map(r=>r.shape).sort(),ids.toSorted());
    assert.deepEqual(zoneAtlas(atlas,ids.toReversed()),rows);
    for(const [j,row] of rows.entries()){
      const seed=before[j],length=seed.surfaceLength??seed.data.length,end=row.surfaceLength??row.data.length;
      assert.deepEqual([row.shape,row.color,row.rgb],[seed.shape,seed.color,seed.rgb]);
      assert.deepEqual(row.data.subarray(0,length),seed.data.subarray(0,length));
      assert.deepEqual(row.data.subarray(end),seed.data.subarray(length));
      assert.equal((end-length)%18,0);
      extra.push(...triangles(row.data,length,end));
      for(let i=length;i<end;i+=6)for(let k=0;k<3;k++)
        assert.ok(Math.abs(row.data[i+k]-row.center[k])<=row.extent[k]/2+2e-6);
      for(const place of [regionMarkers,volumeMarkers])
        assert.deepEqual(place(row,markers,()=> 'device','z'),place(seed,markers,()=> 'device','z'));
    }
    assert.deepEqual(extra.sort(),expected);
  }
  assert.equal(atlas.at(-1).shape,null);
});

test('zoneAtlas grows contiguous picks from both neighbours across an unordered strip',async()=>{
  const {zoneAtlas}=await import('../pilotsuite/web/brain-atlas.mjs');
  const tile=x=>[x,0,0,0,0,1, x+1,0,0,0,0,1, x,1,0,0,0,1,
    x,1,0,0,0,1, x+1,0,0,0,0,1, x+1,1,0,0,0,1];
  const support={shape:null,data:new Float32Array([4,1,7,3,6,0,5,2].flatMap(tile)),center:[4,.5,0],extent:[8,1,0]};
  const left={...atlas[0],data:new Float32Array(tile(-1)),center:[-.5,.5,0],extent:[1,1,0]};
  const right={...atlas[1],data:new Float32Array(tile(8)),center:[8.5,.5,0],extent:[1,1,0]};
  const rows=zoneAtlas([left,right,support],[right.shape,left.shape]);
  const frame={eye:[4,.5,1],forward:[0,0,-1],right:[1,0,0],up:[0,1,0],near:0,far:2,tanX:4,tanY:1};
  const picks=Array.from({length:8},(_,i)=>corticalHit(rows,frame,(i-3.5)/4,0));
  assert.equal(picks[0],left.shape);
  assert.equal(picks.at(-1),right.shape);
  assert.ok(picks.every(Boolean));
  assert.equal(picks.filter((key,i)=>i&&key!==picks[i-1]).length,1);
});


test('neutral hit becomes the same region in the overview and segment without crossing to the opposite outer hemisphere',async()=>{
  const {zoneAtlas}=await import('../pilotsuite/web/brain-atlas.mjs');
  const keys=atlas.filter(r=>r.shape).map(r=>r.shape),support=atlas.find(r=>!r.shape);
  const {probe}=measure(support,2);
  assert.equal(corticalHit(atlas,probe,0,0),null);
  const rows=zoneAtlas(atlas,keys);
  const key=corticalHit(rows,probe,0,0);
  assert.ok(keys.includes(key));
  assert.equal(corticalHit(rows.filter(r=>r.shape===key),probe,0,0),key);
  // A contact near the midline cannot pull an upper-left region through
  // to the exterior of the right hemisphere, or vice versa.
  for(const row of rows){
    if(row.shape.includes(':L-'))assert.ok(ends(row,2)[1]<support.extent[2]/4,row.shape);
    if(row.shape.includes(':R-'))assert.ok(ends(row,2)[0]>-support.extent[2]/4,row.shape);
  }
});

test('support seams do not leave needle-like faces attached by a short base to a different region',async()=>{
  const {zoneAtlas}=await import('../pilotsuite/web/brain-atlas.mjs');
  const keys=atlas.filter(r=>r.shape).map(r=>r.shape);
  const owners=zoneAtlas(atlas,keys),faces=[],edges=new Map();
  // Check only the redistributed support, with independent XYZ edge matching.
  for(const [index,row] of owners.entries()){
    const data=row.data;
    for(let i=atlas[index].data.length;i<data.length;i+=18){
      const vertices=[0,6,12].map(j=>data.slice(i+j,i+j+3));
      const face=vertices.map((p,j)=>{
        const q=vertices[(j+1)%3],key=[p.join(),q.join()].sort().join('/');
        const pair=edges.get(key)??[];
        edges.set(key,pair);pair.push(row.shape);
        return {pair,length:Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2])};
      });
      faces.push({shape:row.shape,face});
    }
  }
  assert.equal(faces.length,13410);
  const spikes=faces.filter(({shape,face})=>{
    const base=face.filter(e=>e.pair.length===2&&e.pair.every(k=>k===shape));
    const rim=face.filter(e=>e.pair.length===2&&e.pair.some(k=>k!==shape));
    return base.length===1&&rim.length===2&&
      rim[0].pair.find(k=>k!==shape)===rim[1].pair.find(k=>k!==shape)&&
      Math.min(rim[0].length,rim[1].length)>2*base[0].length;
  });
  assert.equal(spikes.length,0);
});

test('repeated views reuse only the most recent partition, never GPU handles or device data',async()=>{
  const {forView}=await import('../pilotsuite/web/brain-atlas.mjs');
  const keys=atlas.filter(r=>r.shape).map(r=>r.shape);
  const rows=await forView(keys);
  rows[0].buffer={synthetic:true};
  const again=await forView(keys.slice().reverse());
  assert.notEqual(again[0],rows[0]);assert.equal(again[0].buffer,undefined);
  assert.equal(again[0].data,rows[0].data);
  assert.deepEqual(again.map(r=>r.shape),rows.map(r=>r.shape));
  const more=await forView([...keys,keys[0]+'~1']);
  assert.equal(more.length,14);
  const back=await forView(keys);
  assert.equal(back.length,13);
  assert.notEqual(back[0].data,rows[0].data);
  await assert.rejects(forView([keys[0],keys[0]]));
  await assert.rejects(forView([{}]));
});
