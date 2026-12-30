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
    const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255);
    const data=new Float32Array(count*6);
    for(let i=0;i<count;i++){
      const n=indices[start+i]*6;
      data.set(vertices.subarray(n,n+6),i*6);
    }
    return {shape,rgb,color,data,center,extent};
  });
}

// Intersect the actual cortical triangles including unassigned foreground.
// Conflicting first hits stay neutral, including the cerebellum and stem.
export function corticalHit(rows,frame,x,y){
  const {eye,forward,right,up,tanX,tanY,near,far}=frame;
  const [dx,dy,dz]=forward.map((n,k)=>n+right[k]*x*tanX+up[k]*y*tanY);
  let nearest=far,hit=null;
  for(const {data:a,shape} of rows){
    for(let i=0;i<a.length;i+=18){
      const ux=a[i+6]-a[i],uy=a[i+7]-a[i+1],uz=a[i+8]-a[i+2];
      const vx=a[i+12]-a[i],vy=a[i+13]-a[i+1],vz=a[i+14]-a[i+2];
      const px=dy*vz-dz*vy,py=dz*vx-dx*vz,pz=dx*vy-dy*vx;
      const det=ux*px+uy*py+uz*pz;
      if(Math.abs(det)<1e-12)continue;
      const ax=eye[0]-a[i],ay=eye[1]-a[i+1],az=eye[2]-a[i+2];
      const u=(ax*px+ay*py+az*pz)/det;
      if(u<0||u>1)continue;
      const qx=ay*uz-az*uy,qy=az*ux-ax*uz,qz=ax*uy-ay*ux;
      const b=(dx*qx+dy*qy+dz*qz)/det;
      if(b<0||b+u>1)continue;
      const t=(vx*qx+vy*qy+vz*qz)/det;
      if(t<near||t>far)continue;
      if(t<nearest-1e-7){hit=shape;nearest=t;}
      else if(Math.abs(t-nearest)<=1e-7&&shape!==hit)hit=null;
    }
  }
  return hit;
}

// Positions already admitted by the scene stay bound to the exact same
// membership. Use the same triangle anchors in full, mini and entity zoom.
export function regionMarkers(region,positions){
  const {data,center}=region;
  const candidates=[],count=data.length/18;
  for(let n=0;n<Math.min(384,count);n++){
    const i=Math.floor(n*count/Math.min(384,count))*18;
    candidates.push([0,1,2].map(k=>.15*center[k]+.85*(data[i+k]+data[i+k+6]+data[i+k+12])/3));
  }
  // Prefer spaced anchors in the first camera view. Source coordinates never
  // become real locations. All members remain reachable in the textual list.
  const distances=candidates.map(()=>Infinity);
  let next=0;
  return positions.slice(0,candidates.length).map((p,index)=>{
    const position=candidates[next];
    if(index<candidates.length){
      let best=-1;
      for(let i=0;i<candidates.length;i++){
        const c=candidates[i];
        distances[i]=Math.min(distances[i],(c[0]-position[0])**2+(c[1]-position[1])**2+.06*(c[2]-position[2])**2);
        if(distances[i]>best){best=distances[i];next=i;}
      }
    }
    return {...p,position};
  });
}
