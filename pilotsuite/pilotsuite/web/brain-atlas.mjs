// The same reduced HuBMAP mesh as the full / mini design study. See the
// packaged CC BY 4.0 attribution. No household information enters this cache.
const resources=[
  ['brain-anatomy-vertices-v1.bin',621456,'749f588dab9b974fb14cdf76f29dd07b684c7f23d1096719194ef1866aed0d4b'],
  ['brain-anatomy-indices-v1.bin',618168,'b7ae8e0c05e43c7ce2118315cbc445e38ec66bd1a7b7e28d0469ce58fe4d850d'],
  ['brain-anatomy-segments-v1.json',2692,'ceedc98fc666f9a9ea5bb1aa06cb33e4d25ab83fdf8e68f3e071806c0a07cd96']
];
// The signed shape keys belong to the existing layout. Match each key to
// one stable illustrative region, independently of label order or membership.
const regions={'L-front-upper':1,'L-mid-upper':3,'L-rear-upper':4,
  'L-front-lower':2,'L-mid-lower':5,'L-rear-lower':0,
  'R-front-upper':8,'R-mid-upper':9,'R-rear-upper':12,
  'R-front-lower':10,'R-mid-lower':11,'R-rear-lower':7,'C-crown':6};
// Stable, contrasting base hues. Sibling colours still derive from the slot.
const swatches=['#259fe9','#09bc91','#994def','#e8c92e','#6e82d3','#ff7b32','#df3859',
  '#bf6ced','#87d135','#3467f4','#1bd1cc','#fb58b4','#efa22b'];
let cache;
async function asset([name,size,hash]){
  // Local HTTP WebKit supports native Fetch integrity but lacks SubtleCrypto.
  // Keep the same SHA-256 pin and fail closed if neither verifier is available.
  const url=new URL('./'+name,import.meta.url);
  const options={credentials:'same-origin',mode:'same-origin',
    signal:AbortSignal.timeout(18000),redirect:'error'};
  const subtle=globalThis.crypto?.subtle;
  if(!subtle){
    options.integrity='sha256-'+btoa(String.fromCharCode(...hash.match(/../g).map(x=>parseInt(x,16))));
    if(new Request(url,options).integrity!==options.integrity)throw Error('geometry verifier');
  }
  const res=await fetch(url,options);
  if(!res.ok)throw Error('geometry');
  const bytes=await res.arrayBuffer();
  if(bytes.byteLength!==size)throw Error('geometry size');
  if(subtle){
    const digest=new Uint8Array(await subtle.digest('SHA-256',bytes));
    if(Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')!==hash)throw Error('geometry identity');
  }
  return bytes;
}
export async function anatomicalRegions(){
  const [v,t,s]=await (cache??=Promise.all(resources.map(asset)).catch(e=>{cache=null;throw e;}));
  const vertices=new Float32Array(v),indices=new Uint32Array(t);
  const shapes=Object.keys(regions);
  return JSON.parse(new TextDecoder().decode(s)).map(({id,color,start,count,center,extent})=>{
    const key=shapes.find(k=>regions[k]===id);
    const shape=key?'ps-brain-13-v1:'+key:null;
    if(shape)color=swatches[id]??color;
    const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255);
    const data=new Float32Array(count*6);
    for(let i=0;i<count;i++){
      const n=indices[start+i]*6;
      data.set(vertices.subarray(n,n+6),i*6);
    }
    return {shape,rgb,color,data,center,extent};
  });
}

// Subdivide only occupied siblings. One mesh, including the neutral foreground,
// is shared by the GPU, the miniature, marker placement and ray picking.
export function partitionAtlas(rows,shapeIds){
  const groups=new Map(rows.filter(r=>r.shape).map(r=>[r.shape,[]]));
  if(!Array.isArray(shapeIds)||new Set(shapeIds).size!==shapeIds.length)throw TypeError('Atlas slots');
  for(const shape of shapeIds){
    if(typeof shape!=='string')throw TypeError('Atlas slot');
    const [base,suffix]=shape.split('~'),group=groups.get(base);
    const n=suffix===undefined?0:Number(suffix);
    if(!group||!Number.isSafeInteger(n)||n<0||shape!==(n?base+'~'+n:base))throw TypeError('Atlas slot');
    group.push({shape,n});
  }
  return rows.flatMap(row=>{
    const group=groups.get(row.shape);
    if(!group?.length)return [{...row}]; // Unassigned shapes remain neutral in the renderer.
    group.sort((a,b)=>a.n-b.n);
    const parts=group.length===1?[row]:sliceRegion(row,group.length);
    return parts.map((part,i)=>{
      const {shape,n}=group[i];
      if(!n)return {...part,shape};
      const [r,g,b]=row.rgb;
      const hue=Math.atan2(Math.sqrt(3)*(g-b),2*r-g-b)+n*2.39996323;
      // Separate bases by lightness so rounded sibling colors stay distinct.
      const level=139+2*(regions[row.shape.split(':')[1]]??6);
      const code=[0,1,2].map(j=>Math.round(level+84*Math.cos(hue-j*2*Math.PI/3)));
      const color='#'+code.map(c=>c.toString(16).padStart(2,'0')).join('');
      return {...part,shape,color,rgb:code.map(c=>c/255)};
    });
  });
}

// Keep the signed layout keys, even when a zone has been removed. Grow each
// occupied volume across spare cortical pieces using the nearest original
// centres. Array order is the fixed anatomical order, never the label order.
// The unlabelled brain stem is an occluder, not a zone or a click target.
export function occupiedAtlas(rows,shapeIds){
  const parts=partitionAtlas(rows,shapeIds),ids=new Set(shapeIds);
  const owners=new Map(),free=[],neutral=[];
  for(const part of parts){
    if(!part.shape)neutral.push(part);
    else if(ids.has(part.shape))owners.set(part,[part]);
    else free.push(part);
  }
  if(!owners.size)return neutral;
  if(!free.length)return parts;
  // With only a few zones, all original slots can face away from the
  // viewer. Share spare pieces on each side before extending a colour
  // twice there. Always compare against the original seed, avoiding floods.
  const side=r=>r.center[2]>=0;
  while(free.length){
    let best=Infinity,at=-1,target;
    for(const [seed,group] of owners)for(let i=0;i<free.length;i++){
      const a=seed.center,b=free[i].center;
      const occupied=group.filter(r=>side(r)===side(free[i])).length;
      const d=(a[0]-b[0])**2+(a[1]-b[1])**2+.15*(a[2]-b[2])**2+occupied*10;
      if(d<best){best=d;at=i;target=group;}
    }
    target.push(free.splice(at,1)[0]);
  }
  return [...owners].map(([owner,members])=>{
    if(members.length===1)return owner;
    const min=[Infinity,Infinity,Infinity],max=min.map(x=>-x);
    const data=new Float32Array(members.reduce((n,r)=>n+r.data.length,0));
    // Only the occupied seed can have a cut face. Keep its caps last so
    // regionMarkers still samples exterior triangles exclusively.
    let surfaceLength=0;
    for(const r of members){
      const size=r.surfaceLength??r.data.length;
      data.set(r.data.subarray(0,size),surfaceLength);
      surfaceLength+=size;
      for(let k=0;k<3;k++){
        min[k]=Math.min(min[k],r.center[k]-r.extent[k]/2);
        max[k]=Math.max(max[k],r.center[k]+r.extent[k]/2);
      }
    }
    if(owner.surfaceLength!==undefined)data.set(owner.data.subarray(owner.surfaceLength),surfaceLength);
    return {...owner,data,surfaceLength,center:min.map((n,k)=>(n+max[k])/2),extent:min.map((n,k)=>max[k]-n)};
  }).concat(neutral);
}


// Keep the original skin separate from the redistributed support. Only
// intact, closed components owned by one zone offer extra marker space.
const markerSource=new WeakMap();

// Match actual edges (including duplicated vertices with different normals).
// Neighbourhoods follow folds in the mesh, not the order of the index buffer.
function supportNeighbours(data){
  const graph=Array.from({length:data.length/18},()=>[]);
  const vertices=new Map(),edges=new Map();
  function vertex(i){
    const x=data[i],bucket=vertices.get(x);
    if(bucket){
      for(const j of bucket)if(data[i+1]===data[j+1]&&data[i+2]===data[j+2])return j;
      bucket.push(i);
    }else vertices.set(x,[i]);
    return i;
  }
  function edge(a,b,t){
    const key=Math.min(a,b)*data.length+Math.max(a,b),other=edges.get(key);
    if(other===undefined)edges.set(key,t);
    else {
      // Consume the pair. A third incidence (an isolated overlay in the
      // packaged mesh) must not tear open an otherwise closed shell.
      edges.delete(key);
      graph[t].push(other);graph[other].push(t);
    }
  }
  for(let i=0;i<data.length;i+=18){
    const a=vertex(i),b=vertex(i+6),c=vertex(i+12),t=i/18;
    edge(a,b,t);edge(b,c,t);edge(c,a,t);
  }
  return graph;
}

// Find a single local seed per neighbouring colour on each connected support
// piece. Bin only real exterior vertices; a cap cannot claim a neighbouring
// surface. The two large backing sheets need multiple colours, while isolated
// pieces with no contact stay intact and use the closest sampled skin.
function spreadSupport(support,rows,buckets){
  const {data}=support;
  function include(owner,start,end){
    const {min,max}=buckets[owner];
    for(let i=start;i<end;i+=6)for(let k=0;k<3;k++){
      min[k]=Math.min(min[k],data[i+k]);max[k]=Math.max(max[k],data[i+k]);
    }
  }
  const graph=supportNeighbours(data),skin=new Map();
  // Spread only the unclaimed support. Use physical surface area, not
  // triangle count: highly tessellated small folds should get room too.
  // sqrt(area) gives a length cost per ring. Larger regions expand more
  // slowly; real skins, identity, point generation and picking stay shared.
  const costs=rows.map(({data:a})=>{
    let area=0;
    for(let i=0;i<a.length;i+=18){
      const u=a[i+6]-a[i],v=a[i+7]-a[i+1],w=a[i+8]-a[i+2];
      const x=a[i+12]-a[i],y=a[i+13]-a[i+1],z=a[i+14]-a[i+2];
      area+=Math.hypot(v*z-w*y,w*x-u*z,u*y-v*x);
    }
    return Math.sqrt(area||1);
  });
  const scale=32/(Math.max(...support.extent)||1);
  const cell=(x,y,z)=>(Math.floor(x*scale)*256+Math.floor(y*scale))*256+Math.floor(z*scale);
  function inside(owner,triangle){
    const {center,extent}=rows[owner];
    for(let k=0;k<3;k++){
      const i=triangle*18+k;
      const v=(data[i]+data[i+6]+data[i+12])/3;
      if(Math.abs(v-center[k])>extent[k]/2+1/scale)return false;
    }
    return true;
  }
  for(const [owner,row] of rows.entries()){
    const a=row.data,end=row.surfaceLength??a.length;
    for(let i=0;i<end;i+=6){
      const x=a[i],y=a[i+1],z=a[i+2],key=cell(x,y,z);
      if(!skin.has(key))skin.set(key,{owner,x,y,z});
    }
  }
  const seen=new Uint8Array(graph.length),owners=new Int32Array(graph.length).fill(-1);
  for(let first=0;first<graph.length;first++){
    if(seen[first])continue;
    const piece=[first],seeds=new Map();
    seen[first]=1;
    let cx=0,cy=0,cz=0;
    for(const t of piece){
      for(const n of graph[t])if(!seen[n]){seen[n]=1;piece.push(n);}
      for(let i=t*18;i<t*18+18;i+=6){
        const x=data[i],y=data[i+1],z=data[i+2],p=skin.get(cell(x,y,z));
        cx+=x;cy+=y;cz+=z;
        if(!p)continue;
        const d=(x-p.x)**2+(y-p.y)**2+(z-p.z)**2;
        if(!seeds.has(p.owner)||seeds.get(p.owner).d>d)seeds.set(p.owner,{t,d});
      }
    }
    const queue=[];
    for(const [owner,{t}] of [...seeds].sort((a,b)=>a[1].d-b[1].d||a[0]-b[0])){
      if(owners[t]===-1){owners[t]=owner;queue.push(t);}
    }
    if(!queue.length){
      const size=piece.length*3;
      cx/=size;cy/=size;cz/=size;
      let best=Infinity;
      for(const p of skin.values()){
        const d=(cx-p.x)**2+(cy-p.y)**2+(cz-p.z)**2;
        if(d<best){best=d;owners[first]=p.owner;}
      }
      queue.push(first);
    }
    // Preserve a complete solid as one unit. The closest contact (or
    // nearest skin for an isolated island) already seeded the queue.
    // A split backing sheet must never become a guessed interior.
    if(piece.length>=4&&piece.every(t=>graph[t].length===3&&!graph[t].includes(t))){
      const owner=owners[queue[0]];
      const body=new Float32Array(piece.length*18);
      for(const [j,t] of piece.entries()){
        owners[t]=owner;
        body.set(data.subarray(t*18,t*18+18),j*18);
        include(owner,t*18,t*18+18);
      }
      buckets[owner].solids.push(body);
      continue;
    }
    const roots=queue.length;
    // Grow inside each original region's bounds first. A small contact
    // across a fold must not take over a neighbouring hemisphere. Then
    // fill uncovered edges, always from an already connected triangle.
    for(const bounded of [true,false]){
      const waves=new Map();
      for(const t of queue){
        const owner=owners[t];
        if(!waves.has(owner))waves.set(owner,{owner,front:[],next:costs[owner]});
        waves.get(owner).front.push(t);
      }
      while(waves.size){
        let firstWave;
        for(const wave of waves.values())if(!firstWave||wave.next<firstWave.next)firstWave=wave;
        const {owner,front}=firstWave;
        firstWave.front=[];firstWave.next+=costs[owner];
        for(const t of front)for(const n of graph[t]){
          if(owners[n]!==-1||(bounded&&!inside(owner,n)))continue;
          owners[n]=owner;firstWave.front.push(n);queue.push(n);
        }
        if(!firstWave.front.length)waves.delete(owner);
      }
    }
    // Freeze the camera bounds before smoothing. Both shared edges already
    // put all three vertices inside the receiving neighbour's bounds.
    for(const t of queue)include(owners[t],t*18,t*18+18);
    // A terminal face can have two edges against the same neighbour. Move
    // only its ownership across that seam, replacing two edges with the base.
    // Keep roots, open edges and junctions. Sweep back for newly exposed tips.
    function smooth(t){
      const adj=graph[t];
      if(adj.length!==3)return;
      const a=owners[adj[0]],b=owners[adj[1]],c=owners[adj[2]],own=owners[t];
      if(a===own&&b===c)owners[t]=b;
      else if(b===own&&a===c)owners[t]=a;
      else if(c===own&&a===b)owners[t]=a;
    }
    for(let i=roots;i<queue.length;i++)smooth(queue[i]);
    for(let i=queue.length-1;i>=roots;i--)smooth(queue[i]);
  }
  for(let t=0;t<owners.length;t++)buckets[owners[t]].patches.push(data.subarray(t*18,t*18+18));
}

// One geometry partition for the current set of shape keys, independent
// of the displayed zone names, selections, HA data and WebGL context.
let lastPartition;
export async function forView(shapeIds){
  if(!Array.isArray(shapeIds)||shapeIds.some(id=>typeof id!=='string'))throw TypeError('Atlas slots');
  const slots=[...shapeIds].sort(),key=JSON.stringify(slots);
  if(lastPartition?.key!==key){
    const rows=zoneAtlas(await anatomicalRegions(),slots);
    lastPartition={key,rows};
  }
  return lastPartition.rows.map(row=>{
    // The renderer owns its buffer for exactly one canvas lifetime. Keep
    // the CPU mesh and the original marker surface independent of that.
    const result={...row};
    if(markerSource.has(row))markerSource.set(result,markerSource.get(row));
    return result;
  });
}

export function zoneAtlas(rows,shapeIds){
  const parts=occupiedAtlas(rows,shapeIds),zones=parts.filter(r=>r.shape);
  if(!zones.length)return [];
  const buckets=zones.map(zone=>({patches:[],solids:[],
    min:zone.center.map((v,k)=>v-zone.extent[k]/2),
    max:zone.center.map((v,k)=>v+zone.extent[k]/2)}));
  for(const part of parts)if(!part.shape)spreadSupport(part,zones,buckets);
  return zones.map((zone,index)=>{
    const {patches,solids,min,max}=buckets[index];
    if(!patches.length)return zone;
    const skin=zone.surfaceLength??zone.data.length;
    const extra=patches.reduce((sum,p)=>sum+p.length,0);
    const data=new Float32Array(zone.data.length+extra);
    data.set(zone.data.subarray(0,skin));
    let offset=skin;
    for(const patch of patches){data.set(patch,offset);offset+=patch.length;}
    data.set(zone.data.subarray(skin),offset);
    const row={...zone,data,surfaceLength:offset,center:min.map((v,k)=>(v+max[k])/2),
      extent:min.map((v,k)=>max[k]-v)};
    markerSource.set(row,{seed:zone,solids});
    return row;
  });
}

// Cut between Float32 vertex coordinates, near quantiles on the longest axis.
// Some source meshes have open edges. Prefer a nearby level clear of these.
function cutLevels(data,k,count){
  const levels=new Set(),odd=new Map();
  for(let i=0;i<data.length;i+=18)for(let j=0;j<3;j++){
    const a=data[i+j*6+k],b=data[i+(j+1)%3*6+k];
    levels.add(a);
    const lo=Math.min(a,b),hi=Math.max(a,b),key=lo+','+hi;
    if(lo!==hi&&!odd.delete(key))odd.set(key,[lo,hi]);
  }
  const sorted=[...levels].sort((a,b)=>a-b),gaps=[],open=[...odd.values()];
  for(let i=1;i<sorted.length;i++){
    const a=sorted[i-1],b=sorted[i],mid=Math.fround((a+b)/2);
    if(a<mid&&mid<b)gaps.push([a,b]);
  }
  const clean=gaps.filter(([a,b])=>!open.some(([lo,hi])=>lo<b&&hi>a));
  const usable=clean.length?clean:gaps;
  if(!usable.length)throw RangeError('Atlas resolution');
  const perGap=Math.ceil((count-1)/usable.length);
  let previous=-Infinity;
  return Array.from({length:count-1},(_,i)=>{
    const rank=Math.floor((i+1)*perGap*usable.length/count);
    const [a,b]=usable[Math.floor(rank/perGap)];
    const cut=Math.fround(a+(b-a)*((rank%perGap+1)/(perGap+1)));
    if(cut<=previous||cut<=a||cut>=b)throw RangeError('Atlas resolution');
    previous=cut;
    return cut;
  });
}

function sliceRegion(row,count){
  const {data,extent}=row,k=extent.indexOf(Math.max(...extent));
  const cuts=cutLevels(data,k,count);
  const parts=Array.from({length:count},()=>({skin:[],caps:[]}));
  const contours=cuts.map(()=>[]);
  function emit(index,polygon){
    for(let j=2;j<polygon.length;j++)parts[index].skin.push(...polygon[0],...polygon[j-1],...polygon[j]);
  }
  for(let i=0;i<data.length;i+=18){
    let poly=[0,6,12].map(j=>data.subarray(i+j,i+j+6));
    const a=poly[0][k],b=poly[1][k],c=poly[2][k];
    const lo=Math.min(a,b,c),hi=Math.max(a,b,c);
    let s=0;
    while(cuts[s]<lo)s++;
    for(;cuts[s]<hi;s++){
      const cut=cuts[s],lower=[],upper=[],line=[];
      for(let j=0;j<poly.length;j++){
        const p=poly[j],q=poly[(j+1)%poly.length];
        (p[k]<cut?lower:upper).push(p);
        if((p[k]<cut)===(q[k]<cut))continue;
        // Interpolate in the same direction on either incident triangle.
        const [u,v]=p[k]<cut?[p,q]:[q,p],t=(cut-u[k])/(v[k]-u[k]);
        const cross=u.map((x,d)=>d===k?cut:x+t*(v[d]-x));
        line.push(cross);lower.push(cross);upper.push(cross);
      }
      emit(s,lower);poly=upper;contours[s].push(line);
    }
    emit(s,poly);
  }
  contours.forEach((lines,i)=>capSection(lines,k,parts[i].caps,parts[i+1].caps));
  return parts.map(({skin,caps})=>{
    if(!skin.length)throw RangeError('Empty atlas region');
    const min=[Infinity,Infinity,Infinity],max=min.map(x=>-x);
    for(let i=0;i<skin.length;i+=6)for(let d=0;d<3;d++){
      min[d]=Math.min(min[d],skin[i+d]);max[d]=Math.max(max[d],skin[i+d]);
    }
    const data=new Float32Array(skin.length+caps.length);
    data.set(skin);data.set(caps,skin.length);
    return {shape:row.shape,color:row.color,rgb:row.rgb,data,
      center:min.map((x,i)=>(x+max[i])/2),extent:min.map((x,i)=>max[i]-x),surfaceLength:skin.length};
  });
}

// Slice the planar section into strips at endpoints and crossings. Even/odd
// pairs preserve folds, disconnected components and holes. Never bridge a
// broken contour from the input. Adjacent pieces get opposite face normals.
function capSection(lines,k,low,high){
  const x=(k+1)%3,y=(k+2)%3,odd=new Set(),events=new Set(),edges=[];
  for(const line of lines){
    for(const p of line){
      const key=p[x]+','+p[y];
      if(!odd.delete(key))odd.add(key);
      events.add(p[y]);
    }
    let [a,b]=line;
    if(a[y]===b[y])continue;
    if(a[y]>b[y])[a,b]=[b,a];
    const at=v=>a[x]+(b[x]-a[x])*((v-a[y])/(b[y]-a[y]));
    for(const e of edges){
      const l=Math.max(a[y],e.a),r=Math.min(b[y],e.b);
      if(l>=r)continue;
      const u=at(l)-e.at(l),w=at(r)-e.at(r);
      if(u*w<0)events.add(l+(r-l)*u/(u-w));
    }
    edges.push({a:a[y],b:b[y],at});
  }
  if(odd.size||!lines.length)return;
  const levels=[...events].sort((a,b)=>a-b),plane=lines[0][0][k];
  const point=(e,h)=>{
    const p=[0,0,0];p[k]=plane;p[x]=Math.fround(e.at(h));p[y]=Math.fround(h);return p;
  };
  const n=[0,0,0];n[k]=1;
  const m=n.map(v=>-v);
  function face(p,q,r){
    low.push(...p,...n,...q,...n,...r,...n);
    high.push(...p,...m,...r,...m,...q,...m);
  }
  let previous=new Map();
  for(let i=0;i<levels.length;i++){
    const h=levels[i],mid=(h+(levels[i+1]??h))/2;
    const active=edges.filter(e=>e.a<=h&&h<e.b).sort((a,b)=>a.at(mid)-b.at(mid));
    const current=new Map();
    for(let j=0;j<active.length;j+=2){
      const left=active[j],right=active[j+1],old=previous.get(left);
      if(old&&old.right===right){current.set(left,old);previous.delete(left);}
      else current.set(left,{right,start:h});
    }
    for(const [left,{right,start}] of previous){
      const a=point(left,start),b=point(right,start),c=point(right,h),d=point(left,h);
      if(a[y]<c[y]){
        if(a[x]<b[x])face(a,b,d);
        if(d[x]<c[x])face(d,b,c);
      }
    }
    previous=current;
  }
}

// Shared two-sided ray test. For unnormalised, arbitrarily short spokes
// use the segment parameter directly and include contacts on triangle edges.
function triangleDistance(a,i,eye,dx,dy,dz,spoke=false){
  const ux=a[i+6]-a[i],uy=a[i+7]-a[i+1],uz=a[i+8]-a[i+2];
  const vx=a[i+12]-a[i],vy=a[i+13]-a[i+1],vz=a[i+14]-a[i+2];
  const px=dy*vz-dz*vy,py=dz*vx-dx*vz,pz=dx*vy-dy*vx;
  const det=ux*px+uy*py+uz*pz;
  if(spoke?det===0:Math.abs(det)<1e-12)return null;
  const tolerance=spoke?1e-9:0;
  const ax=eye[0]-a[i],ay=eye[1]-a[i+1],az=eye[2]-a[i+2];
  const u=(ax*px+ay*py+az*pz)/det;
  if(u< -tolerance||u>1+tolerance)return null;
  const qx=ay*uz-az*uy,qy=az*ux-ax*uz,qz=ax*uy-ay*ux;
  const b=(dx*qx+dy*qy+dz*qz)/det;
  if(b< -tolerance||b+u>1+tolerance)return null;
  return (vx*qx+vy*qy+vz*qz)/det;
}

// Intersect the actual cortical triangles including unassigned foreground.
// Conflicting first hits stay neutral, including the cerebellum and stem.
export function corticalHit(rows,frame,x,y){
  const {eye,forward,right,up,tanX,tanY,near,far}=frame;
  const [dx,dy,dz]=forward.map((n,k)=>n+right[k]*x*tanX+up[k]*y*tanY);
  let nearest=far,hit=null;
  for(const {data:a,shape} of rows){
    for(let i=0;i<a.length;i+=18){
      const t=triangleDistance(a,i,eye,dx,dy,dz);
      if(t===null||t<near||t>far)continue;
      if(t<nearest-1e-7){hit=shape;nearest=t;}
      else if(Math.abs(t-nearest)<=1e-7&&shape!==hit)hit=null;
    }
  }
  return hit;
}

// Use only the admitted skin, never a shared cut face. A move towards the
// bounding-box center can put a marker outside a fold of the cortex.
export function regionMarkers(region,positions,deviceFor){
  region=markerSource.get(region)?.seed??region;
  const {data}=region,count=(region.surfaceLength??data.length)/18;
  if(!positions.length||!count)return [];
  const size=Math.min(count,Math.max(384,positions.length));
  const candidates=[],groups=new Map();
  function sample(i,visit){
    // Strictly positive barycentric weights keep children and overflow
    // markers together on the same triangle without duplicating its center.
    const angle=visit*2.39996323,r=.24*Math.sqrt((visit*.7548776662)%1);
    const a=1/3+r*Math.cos(angle),b=1/3+r*Math.cos(angle-2*Math.PI/3);
    return [0,1,2].map(k=>data[i+k]+a*(data[i+6+k]-data[i+k])+b*(data[i+12+k]-data[i+k]));
  }
  for(let n=0;n<size;n++){
    const i=Math.floor(n*count/size)*18;
    candidates.push({i,position:sample(i,0),used:0});
  }
  // Prefer spaced anchors in the first camera view. Reuse an occupied
  // triangle only for an explicitly grouped device or after exhausting them.
  const distances=candidates.map(()=>Infinity);
  let next=0,assigned=0;
  return positions.map(p=>{
    const id=deviceFor?.(p);
    const grouped=typeof id==='string'&&id!==''&&id===id.trim();
    let anchor=grouped&&groups.get(id);
    if(!anchor){
      anchor=candidates[next];
      if(grouped)groups.set(id,anchor);
      const position=anchor.position;
      distances[next]=-1;
      if(++assigned>=size)next=assigned%size;
      else{
        let best=-1;
        for(let i=0;i<size;i++){
          const c=candidates[i].position;
          distances[i]=Math.min(distances[i],(c[0]-position[0])**2+(c[1]-position[1])**2+.06*(c[2]-position[2])**2);
          if(distances[i]>best){best=distances[i];next=i;}
        }
      }
    }
    const visit=anchor.used++;
    return {...p,position:visit?sample(anchor.i,visit):anchor.position};
  });
}

// The renderer caches these positions for the lifetime of a binding.
// Bin projected triangles once for each ray direction, including cut faces.
// A line can pass through several folds or separate solids. Only odd/even
// pairs are interior intervals; an incomplete or grazing line is unusable.
function volumeLines({data:a,center,extent}){
  const n=a.length>18000?16:6;
  const cell=(x,k)=>Math.max(0,Math.min(n-1,Math.floor(((x-center[k])/extent[k]+.5)*n)));
  const bins=[0,1,2].map(k=>{
    const x=(k+1)%3,y=(k+2)%3,grid=Array.from({length:n*n},()=>[]);
    for(let i=0;i<a.length;i+=18){
      const l=cell(Math.min(a[i+x],a[i+6+x],a[i+12+x]),x),r=cell(Math.max(a[i+x],a[i+6+x],a[i+12+x]),x);
      const b=cell(Math.min(a[i+y],a[i+6+y],a[i+12+y]),y),t=cell(Math.max(a[i+y],a[i+6+y],a[i+12+y]),y);
      for(let u=l;u<=r;u++)for(let v=b;v<=t;v++)grid[u*n+v].push(i);
    }
    return grid;
  });
  function crossings(p,k){
    const x=(k+1)%3,y=(k+2)%3,z=[];
    for(const i of bins[k][cell(p[x],x)*n+cell(p[y],y)]){
      const u=a[i+6+x]-a[i+x],v=a[i+6+y]-a[i+y],s=a[i+12+x]-a[i+x],t=a[i+12+y]-a[i+y];
      const det=u*t-v*s;
      if(Math.abs(det)<1e-14)continue;
      const dx=p[x]-a[i+x],dy=p[y]-a[i+y],m=(dx*t-dy*s)/det,h=(dy*u-dx*v)/det;
      if(m<0||h<0||m+h>1)continue;
      if(Math.min(m,h,1-m-h)<1e-9)return [];
      z.push(a[i+k]+m*(a[i+6+k]-a[i+k])+h*(a[i+12+k]-a[i+k]));
    }
    return z.length%2?[]:z.sort((a,b)=>a-b);
  }
  // The midpoint can be inside even when the spoke exits and re-enters
  // across a narrow fold. Reuse the projection bins at placement time.
  // Dropping the largest displacement keeps the tested rectangle small.
  function clearSegment(p,q){
    const dx=q[0]-p[0],dy=q[1]-p[1],dz=q[2]-p[2];
    const sx=Math.abs(dx)/extent[0],sy=Math.abs(dy)/extent[1],sz=Math.abs(dz)/extent[2];
    const k=sx>=sy&&sx>=sz?0:sy>=sz?1:2,x=(k+1)%3,y=(k+2)%3;
    const left=cell(Math.min(p[x],q[x]),x),right=cell(Math.max(p[x],q[x]),x);
    const bottom=cell(Math.min(p[y],q[y]),y),top=cell(Math.max(p[y],q[y]),y);
    for(let u=left;u<=right;u++)for(let v=bottom;v<=top;v++){
      for(const i of bins[k][u*n+v]){
        const t=triangleDistance(a,i,p,dx,dy,dz,true);
        if(t!==null&&t>=0&&t<=1)return false;
      }
    }
    return true;
  }
  return {crossings,clearSegment};
}

// A visual seed uses durable identities only. No snapshot, name, rule state,
// array order or wall clock enters the distribution.
function markerRandom(key){
  let x=2166136261;
  for(let i=0;i<key.length;i++)x=Math.imul(x^key.charCodeAt(i),16777619);
  return ()=>{
    x=x+0x9e3779b9|0;
    let v=Math.imul(x^(x>>>16),0x21f0aaad);
    v=Math.imul(v^(v>>>15),0x735a2d97);
    return ((v^(v>>>15))>>>0)/4294967296;
  };
}

// Closed support pieces only. Enclosed volume from the sum over the
// oriented triangular faces. Translation cancels over a closed surface.
function solidVolume(data){
  let sum=0;
  for(let i=0;i<data.length;i+=18){
    const x=data[i],y=data[i+1],z=data[i+2];
    const u=data[i+6],v=data[i+7],w=data[i+8];
    const a=data[i+12],b=data[i+13],c=data[i+14];
    sum+=x*(v*c-w*b)+y*(w*a-u*c)+z*(u*b-v*a);
  }
  return Math.abs(sum)/6;
}

export function volumeMarkers(region,positions,deviceFor,zoneId,topicFor=null){
  if(!positions.length)return [];
  const {seed=region,solids=[]}=markerSource.get(region)??{};
  const {shape,extent}=seed;
  const source=row=>({data:row.data,count:(row.surfaceLength??row.data.length)/18,
    volume:row.data.length&&row.extent?.every(v=>v>0)?volumeLines(row):null});
  const core=source(seed);
  const placed=new Map(),deviceCenters=new Map(),used=new Set(),pending=[];
  const ordered=[...positions].sort((a,b)=>a.member_id<b.member_id?-1:a.member_id>b.member_id?1:0);
  // Check all three axes at GPU precision. This also rejects a phantom
  // interval between open sheets instead of silently filling the gap.
  function clearance(p,volume){
    let margin=Infinity;
    for(let k=0;k<3;k++){
      const z=volume.crossings(p,k),j=z.findIndex(v=>v>p[k]);
      if(j<1||j%2===0)return 0;
      margin=Math.min(margin,z[j]-p[k],p[k]-z[j-1]);
    }
    return margin;
  }
  // Best-candidate sampling, once per zone binding. Prefer visible separation
  // on the initial lateral view while also filling depth. Do not spread an
  // entity into a different device cluster just because the user turns it.
  const centres=[];
  function separation(p,others){
    let nearest=Infinity;
    for(const q of others){
      const dx=p[0]-q[0],dy=p[1]-q[1],dz=p[2]-q[2];
      nearest=Math.min(nearest,dx*dx+dy*dy+.42*dz*dz);
    }
    return nearest;
  }
  // A theme is a soft preference within the actual mesh, never an HA
  // relationship. The first device of each type seeds a neighbourhood.
  const themes=new Map(),scale2=.065*Math.max(...extent)**2;
  let extra,weight=0;
  function interior(random){
    // Sample closed bodies by size, independent of local tessellation.
    let pick=random()*weight;
    return extra.find(body=>(pick-=body.size)<0)??extra.at(-1);
  }
  function anchor(random,topic){
    const near=topic&&themes.get(topic);
    if(!core.volume)return null;
    let best=null;
    const inset=.037*Math.min(...extent);
    // Anchor the first device on the original lobe as before. Subsequent
    // devices also compete for the intact lower/rear bodies. Sample each
    // body in isolation so no interval can jump an air gap or a seam.
    if(centres.length&&!extra){
      extra=solids.map(data=>{
        const size=solidVolume(data);
        const origin=[0,1,2].map(k=>{
          let lo=Infinity,hi=-Infinity;
          for(let i=k;i<data.length;i+=6){lo=Math.min(lo,data[i]);hi=Math.max(hi,data[i]);}
          return (lo+hi)/2;
        });
        // Scale clearance to the body. A small enclosed fold would otherwise
        // be penalised by the inset of the entire lobe, even at its centre.
        return {...source({data,center:region.center,extent:region.extent}),size,origin,
          marginTarget:Math.min(inset,.037*Math.cbrt(size))};
      }).filter(body=>body.size>0&&Number.isFinite(body.size));
      weight=extra.reduce((sum,body)=>sum+body.size,0);
    }
    const bonus=extra?.length?6:0;
    for(let t=0;t<16+bonus;t++){
      const {data,count,volume,origin,marginTarget=inset}=t<16?core:interior(random);
      if(!volume)continue;
      // Sample a real skin triangle to find even very thin or isolated pieces.
      const i=Math.floor(random()*count)*18,k=t%3;
      const m=Math.sqrt(random()),h=random()*m;
      const p=[0,1,2].map(d=>Math.fround((1-m)*data[i+d]+(m-h)*data[i+6+d]+h*data[i+12+d]));
      // Move supplemental samples away from the silhouette before testing
      // the actual crossing. A box centre is never evidence of an interior.
      if(origin)for(let d=0;d<3;d++)p[d]=Math.fround(p[d]+(origin[d]-p[d])*.16);
      const z=volume.crossings(p,k);
      if(!z.length)continue;
      let j=0;
      for(let l=1;l<z.length;l++)if(Math.abs(z[l]-p[k])<Math.abs(z[j]-p[k]))j=l;
      p[k]=Math.fround(z[j]+(.16+.68*random())*(z[j^1]-z[j]));
      // Keep coverage across the volume while favouring nearby peers.
      const affinity=near?1/(1+separation(p,[near])/scale2)**1.3:1;
      const room=separation(p,centres)*affinity;
      if(best&&room<=best.score)continue;
      const margin=clearance(p,volume);
      if(margin<=1e-7||used.has(p.join()))continue;
      const score=centres.length?room*Math.min(1,margin/marginTarget):margin;
      if(!best||score>best.score)best={p,score,volume,children:[]};
    }
    if(best){
      centres.push(best.p);
      if(topic&&!near)themes.set(topic,best.p);
    }
    return best;
  }
  function sibling(spot,random){
    const candidates=[];
    const radius=.037*Math.max(...extent);
    // Keep siblings on the same side of a fold. In a thin sliver, shrink
    // the sampling ball rather than projecting children onto the skin.
    for(let t=0;t<36;t++){
      const r=radius*(t<12?1:2**(-1-Math.floor((t-12)/3)));
      const v=[random()-.5,random()-.5,random()-.5];
      const scale=r*Math.cbrt(random())/(Math.hypot(...v)||1);
      const p=spot.p.map((x,k)=>Math.fround(x+scale*v[k]));
      const distance=separation(p,spot.children.length?spot.children:[spot.p]);
      if(distance>0)candidates.push({p,distance});
      if(t<11)continue;
      // Test the best-spaced candidates first. Stop after the first valid
      // spoke, shrinking the search only if all initial candidates fail.
      for(const {p} of candidates.sort((a,b)=>b.distance-a.distance)){
        if(clearance(p,spot.volume)<=1e-8||used.has(p.join()))continue;
        if(!clearance(p.map((x,k)=>(x+spot.p[k])/2),spot.volume))continue;
        if(spot.volume.clearSegment(spot.p,p))return p;
      }
      candidates.length=0;
    }
    return null;
  }
  // Place physical devices in stable ID order before loose helpers. A
  // filter, change of label, new reading or a sort cannot move their origins.
  const families=new Map();
  for(const item of ordered){
    const id=item.member_id,device=deviceFor?.(item);
    const grouped=typeof device==='string'&&device!==''&&device.trim()===device;
    const key=JSON.stringify([zoneId,shape,grouped?'device':'member',grouped?device:id]);
    if(!families.has(key))families.set(key,[]);
    families.get(key).push(item);
  }
  for(const key of [...families.keys()].sort()){
    const family=families.get(key);
    const topic=topicFor?family.map(topicFor).filter(Boolean).sort()[0]:null;
    const spot=anchor(markerRandom(key),topic);
    for(const item of family){
      const id=item.member_id;
      // Use both sides of the actual device centre. A two-entity device
      // thus gets the full local diameter instead of just half the space.
      const offset=spot&&family.length>1?sibling(spot,markerRandom(JSON.stringify([key,id]))):null;
      const position=offset??(spot&&!used.has(spot.p.join())?spot.p:null);
      if(!position){pending.push(item);continue;}
      used.add(position.join());spot.children.push(position);
      placed.set(id,position);
      if(family.length>1)deviceCenters.set(id,spot.p);
    }
  }
  // With no demonstrable interior, keep the exact local skin and identities.
  if(pending.length)for(const p of regionMarkers(region,pending,deviceFor))placed.set(p.member_id,p.position);
  return positions.map(p=>{
    const marker={...p,position:placed.get(p.member_id)};
    if(deviceCenters.has(p.member_id))marker.deviceCenter=deviceCenters.get(p.member_id);
    else delete marker.deviceCenter;
    return marker;
  });
}
