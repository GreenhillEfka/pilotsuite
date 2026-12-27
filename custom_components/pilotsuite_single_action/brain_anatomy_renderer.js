/** Local geometry renderer; verified presence and current proof from the existing owner only. */
const VERTEX_BYTES=621456, INDEX_BYTES=618168, SEGMENT_BYTES=2692, VERTICES=25894, INDEX_COUNT=154542;
const vertexShader=`
 attribute vec3 position;
 attribute vec3 normal;
 uniform vec4 rotation; // cos(yaw), sin(yaw), cos(pitch), sin(pitch)
 uniform vec3 lens; // distance, 2*focal/width, 2*focal/height
 uniform vec2 pan;
 uniform vec3 modelCenter;
 uniform float modelScale;
 varying vec3 cameraNormal;
 vec3 rotate(vec3 p){
   float side=rotation.x*p.x+rotation.y*p.z;
   float forward=rotation.x*p.z-rotation.y*p.x;
   return vec3(side,rotation.z*p.y-rotation.w*forward,rotation.w*p.y+rotation.z*forward);
 }
 void main(){
   vec3 p=rotate((position-modelCenter)*modelScale);
   cameraNormal=rotate(normal);
   float depth=lens.x-p.z;
   // Same screen projection as BrainScene.brainPerspective, plus its pan.
   gl_Position=vec4(p.x*lens.y+pan.x*depth,p.y*lens.z+pan.y*depth,
     1.01005025*depth-0.20100503,depth);
 }
`;
const fragmentShader=`
 precision mediump float;
 varying vec3 cameraNormal;
 uniform vec3 baseColor;
 uniform bool present;
 uniform float overviewCurrentProof;
 void main(){
   vec3 n=normalize(cameraNormal);
   float d=max(0.0,dot(n,normalize(vec3(-0.4,0.65,0.75))));
   // Keep shaded presence above the dark stage and limit washout at highlights.
   vec3 color=baseColor*(present?0.82+0.36*d:0.60+0.78*d);
   // Sparse static hatch on the exact drawn segment, independent of presence.
   if(overviewCurrentProof>0.5){
     float stripe=step(9.0,mod(mod(gl_FragCoord.x,12.0)+mod(gl_FragCoord.y,12.0),12.0));
     vec3 ink=mix(vec3(0.39,0.94,0.92),vec3(0.06,0.25,0.27),step(0.48,dot(color,vec3(0.2126,0.7152,0.0722))));
     color=mix(color,ink,0.55*stripe);
   }
   gl_FragColor=vec4(color,1.0);
 }
`;

async function bytes(name,expected,signal){
  const response=await fetch(new URL(name,import.meta.url),{signal,credentials:'same-origin',redirect:'error'});
  if(!response.ok)throw Error('geometry response');
  const data=await response.arrayBuffer();
  if(data.byteLength!==expected)throw Error('geometry length');
  return data;
}


// Atlas geometry version is deliberately independent of the existing
// durable slot-record schema. Pins are from the independently reviewable
// R48 offline numeric receipt, not from a network-supplied manifest.
const VOLUME_ASSET_REVISION='brain-volume-r48-v1',SLOT_RECORD_REVISION='hra-exterior-v1.3-z13-quadric-v1',R48_FULL_MASK=0x1fff;
const VOLUME_VIEWS=Object.freeze({"overview":[34151,204930,"96972d4fd20bcdc8d17267868c5c3e34b00ba9d588d42e866087de454a20b374","b8f93075fa47644f3845294d6872e364280c1279b139d504b7d481c1c431dfff","6c1b6574e9f0c171de78bbf4a1766c0330b97d26cdc094dbb5b66697e662e3eb"],"slot-0":[7766,42438,"a28209076b9f9969b26fde18132cef991623c6306f2462fb33b547145b983dd5","4a8ef2ce15827e2fb1b233b6b5126d3f72e6a164a159d2832fdd4b729db41690","02ce2113667d43260f2a099f2911ce1b54568f806698773451fd62ef70b7769f"],"slot-1":[7284,40326,"458209d0f46eff663136f00f8f201a52da1de70a3a3cbd6b51ade27f871892bc","ba066dc4896dec8ce79876e5fb26527303aa25f40a6717242c60f804d2d51158","149aa2c8c98334ec2d61050041486e7e6373c6d974108f40ca3975657a79eb30"],"slot-2":[7214,38016,"1dad381a381a49e7b807e4d17cc21f675f936aa9ac65bacaa1e5faf92b46895f","fe22a09284b76438fbd2f7cd64fd369c56a09d82b649cf54d30439c51557813a","6fa1fdb7671b4479e0d2ee07a02eeed3939b1e27867b6604f9ef4d51f65bc4a8"],"slot-3":[6978,37656,"5e0d7d96b296b79b265f9584d4c4f1fc99923ae29fc9913ef73c5b18eee96b73","b0416c626ca6a759e637aa43a2f8cd3dd6b1b56f526712732c0fe31decd4ff8b","0ea324be97f087a4ee29e277042e9e041cd14c17ae2872e0b696519069490d9f"],"slot-4":[7962,42480,"b07cc11310482b45fdb7c922f7fc3faa03616b358fa04bf7445bbbf859fcc151","e4103e120e3ea536f664a790014ff6524d948ddcc90eb1a988d27ad5acecefab","daa3ff4a6c0687dfd47799e82745d83e8c9fef4b4554ddb0a7221369fdcf63a8"],"slot-5":[7424,40104,"b014ff1881856d84f51b2b11c99cf23bae5ca7bfaf5d524db8b23df841293f50","42243d29fb2d84be91a50c0b9b7cbd7fe69978b6938e5898e144ae9224bf53f6","2ce59efb4e687a54a4d94089946263d2874510b96ffc2d7b785ec3765d967977"],"slot-6":[8458,43596,"fff356843164d092f3cc712e5fbea25719e08601565ea8e8e01dbb5980ddc437","b031eeb350d211bb782a502b523ea1fa93fb2559be7e22e3f8ce8bf7c684cf9f","951ebc3e350a1c21a91e2b678c4daaa05a397b64ca2b77abe85a960b2df8610f"],"slot-7":[7784,42366,"f0e321227b0a5cacfeb053610d77bd2b9094713cbc3b955cee7353c0d9a72f41","3c63479b3478d352493df079aeeaed6f86d04e6d04d870d79e64929dec3dfff2","feedbcf48252a52a5c4921641dcc73c77fb3411228a165483a01d41f7b83583d"],"slot-8":[8224,44952,"42c9381120213e82f08b20c470d84467392dd903419ed63c50ca4d10170983a2","c4467603894e3f4772b2ee6c1380082c28ee4bddd62582d2580601afb5310357","9821c5e9936211636044477f26728cdd9c7cb38f1d24ab1571b8f2c44e409b00"],"slot-9":[6626,34950,"ec95ed54e10f9e5dfc270b1308db972a7ace5c6e7f50b0b3a346340109a7c7f2","74b7bb8cfd2550f89c8b5776443cfaf9c01eda2b9cf89c2e7184a26ca575e423","bb724da132aa442d1375e7168f87d522a325c23d6902fff3b0f37b3d5bff901e"],"slot-10":[8158,44058,"f8894a942fa73ec8bcc68a8974dad55af673378f9f6963e8d9793ff11f94d398","bb46eb5fc0cf5e9d606562b6217ad8f61c03de5c84069df123cd1778d823c3ca","c8bc0fbec48562400b2bbc257a9b7a02c217aea28de80e74bfdb682797b90505"],"slot-11":[6768,36102,"688a051715f41a8bc98424e2a0cf8fd45faa9f8af367c32c5483a46d8bbe9482","1302a86fd2daee688329f90921aa70a157c1049a4ddc1c5566bd6ad831d29619","e2a19f57e12bc2ee5c1dca0bafabc8d5fb7bd983c42c37d50e69534f0af911f3"],"slot-12":[8292,45006,"a32f32440f1bd66ba37b905086b08db21b95383eac5652be78d0a99e022d7c67","1ba945b3e143a1ccd213026bda2241d5589bcab1a097a1df03eb3b46e06c109b","1bff59b4e64407e1f678b5515328fe6922a0c62e55de7a2ffebbe6821e037b41"]});
// Offline certified interior points in the existing selected normalized
// frame (integer coordinates × .15). Each point has ≥.080 distance from
// all triangles and odd interior parity on three independent rays in the
// exact closed slot; minimum pair distance .30. Bind this small derived
// certificate to the actual verified vertex, index AND range hashes.
// These are symbolic model positions, never physical home coordinates.
const R48_INTERIOR_CERTIFICATE=Object.freeze([[["a28209076b9f9969b26fde18132cef991623c6306f2462fb33b547145b983dd5","4a8ef2ce15827e2fb1b233b6b5126d3f72e6a164a159d2832fdd4b729db41690","02ce2113667d43260f2a099f2911ce1b54568f806698773451fd62ef70b7769f"],[[-1,-4,0],[1,3,0],[2,-1,1],[-1,-1,-1],[1,1,2],[0,-2,1],[1,1,-1]]],[["458209d0f46eff663136f00f8f201a52da1de70a3a3cbd6b51ade27f871892bc","ba066dc4896dec8ce79876e5fb26527303aa25f40a6717242c60f804d2d51158","149aa2c8c98334ec2d61050041486e7e6373c6d974108f40ca3975657a79eb30"],[[-4,-5,4],[3,4,1],[2,-4,-3],[5,-2,3],[-3,1,2],[-3,-4,-1],[1,-5,2],[1,1,-2],[1,0,4],[0,-2,0],[-2,-2,4],[3,0,1],[0,3,2],[4,-3,0],[-4,-2,1],[-2,0,-1]]],[["1dad381a381a49e7b807e4d17cc21f675f936aa9ac65bacaa1e5faf92b46895f","fe22a09284b76438fbd2f7cd64fd369c56a09d82b649cf54d30439c51557813a","6fa1fdb7671b4479e0d2ee07a02eeed3939b1e27867b6604f9ef4d51f65bc4a8"],[[-3,3,4],[2,-1,-2],[2,5,0],[4,0,3],[-1,2,-1],[1,4,4],[1,0,1],[4,1,0],[3,3,2],[-1,3,2],[1,4,-2],[1,1,-3],[2,2,-1],[0,0,-1],[1,3,1],[-1,3,4]]],[["5e0d7d96b296b79b265f9584d4c4f1fc99923ae29fc9913ef73c5b18eee96b73","b0416c626ca6a759e637aa43a2f8cd3dd6b1b56f526712732c0fe31decd4ff8b","0ea324be97f087a4ee29e277042e9e041cd14c17ae2872e0b696519069490d9f"],[[-1,3,4],[2,-1,-5],[-3,2,-2],[3,3,-1],[-1,-2,2],[-2,-2,-4],[2,-1,-1],[2,1,2],[-2,4,1],[0,1,-3],[-2,-3,-1],[-1,1,1],[1,4,2],[0,0,4],[3,1,-3],[-2,0,-1]]],[["b07cc11310482b45fdb7c922f7fc3faa03616b358fa04bf7445bbbf859fcc151","e4103e120e3ea536f664a790014ff6524d948ddcc90eb1a988d27ad5acecefab","daa3ff4a6c0687dfd47799e82745d83e8c9fef4b4554ddb0a7221369fdcf63a8"],[[0,1,2],[0,2,-2],[1,4,0],[0,1,0]]],[["b014ff1881856d84f51b2b11c99cf23bae5ca7bfaf5d524db8b23df841293f50","42243d29fb2d84be91a50c0b9b7cbd7fe69978b6938e5898e144ae9224bf53f6","2ce59efb4e687a54a4d94089946263d2874510b96ffc2d7b785ec3765d967977"],[[-2,4,-1],[3,-5,1],[4,1,-1],[0,0,1],[2,4,-2],[3,-2,0],[0,1,-2],[0,3,1],[2,2,0],[-2,2,0],[2,0,-1],[3,0,1],[0,3,-1],[2,2,-2]]],[["fff356843164d092f3cc712e5fbea25719e08601565ea8e8e01dbb5980ddc437","b031eeb350d211bb782a502b523ea1fa93fb2559be7e22e3f8ce8bf7c684cf9f","951ebc3e350a1c21a91e2b678c4daaa05a397b64ca2b77abe85a960b2df8610f"],[[1,5,0],[2,-5,1],[0,0,1],[-2,3,0],[0,-3,0],[1,2,-1],[2,-2,1],[1,-1,-1],[2,0,1]]],[["f0e321227b0a5cacfeb053610d77bd2b9094713cbc3b955cee7353c0d9a72f41","3c63479b3478d352493df079aeeaed6f86d04e6d04d870d79e64929dec3dfff2","feedbcf48252a52a5c4921641dcc73c77fb3411228a165483a01d41f7b83583d"],[[-3,-5,-2],[2,5,1],[-3,2,-3],[-2,0,3],[3,0,-2],[-1,-2,-4],[0,-2,0],[0,2,0],[-1,4,3],[0,4,-3],[-3,-1,-1],[3,4,-2],[-2,-4,1],[0,1,-3],[-2,4,-1],[1,0,1]]],[["42c9381120213e82f08b20c470d84467392dd903419ed63c50ca4d10170983a2","c4467603894e3f4772b2ee6c1380082c28ee4bddd62582d2580601afb5310357","9821c5e9936211636044477f26728cdd9c7cb38f1d24ab1571b8f2c44e409b00"],[[-5,-4,-2],[5,4,-1],[2,-3,3],[-2,2,-1],[4,-2,-3],[-3,-2,2],[0,-4,-1],[2,1,1],[1,4,-3],[1,0,-3],[-4,-1,-1],[3,-2,0],[4,1,-2],[0,-1,0],[4,0,3],[-1,-4,3]]],[["ec95ed54e10f9e5dfc270b1308db972a7ace5c6e7f50b0b3a346340109a7c7f2","74b7bb8cfd2550f89c8b5776443cfaf9c01eda2b9cf89c2e7184a26ca575e423","bb724da132aa442d1375e7168f87d522a325c23d6902fff3b0f37b3d5bff901e"],[[-3,3,-1],[0,-4,3],[-2,-3,-3],[-5,-3,2],[-2,0,2],[0,-3,0],[-3,-2,0],[-3,-4,3],[-1,1,0],[-4,-3,-2],[-3,0,-1],[-3,2,1],[-2,-2,3],[0,-2,2],[-2,-4,1],[-1,-1,0]]],[["f8894a942fa73ec8bcc68a8974dad55af673378f9f6963e8d9793ff11f94d398","bb46eb5fc0cf5e9d606562b6217ad8f61c03de5c84069df123cd1778d823c3ca","c8bc0fbec48562400b2bbc257a9b7a02c217aea28de80e74bfdb682797b90505"],[[2,4,3],[4,-2,-4],[-2,3,-2],[1,-1,1],[3,4,-3],[5,1,0],[1,3,0],[4,0,3],[4,1,-4],[-1,1,1],[0,0,-1],[3,0,-1],[5,-1,-2],[2,1,2],[2,2,-2],[0,3,2]]],[["688a051715f41a8bc98424e2a0cf8fd45faa9f8af367c32c5483a46d8bbe9482","1302a86fd2daee688329f90921aa70a157c1049a4ddc1c5566bd6ad831d29619","e2a19f57e12bc2ee5c1dca0bafabc8d5fb7bd983c42c37d50e69534f0af911f3"],[[0,-5,-3],[0,4,4],[1,5,-3],[1,-1,1],[-2,4,0],[0,0,-3],[2,4,1],[0,-4,0],[0,1,3],[1,2,-1],[-1,3,-2],[-1,3,2],[0,-3,-2],[0,-1,-1],[0,5,-1],[1,1,1]]],[["a32f32440f1bd66ba37b905086b08db21b95383eac5652be78d0a99e022d7c67","1ba945b3e143a1ccd213026bda2241d5589bcab1a097a1df03eb3b46e06c109b","1bff59b4e64407e1f678b5515328fe6922a0c62e55de7a2ffebbe6821e037b41"],[[-4,4,-2],[4,-3,1],[2,1,-5],[-2,-2,-1],[0,-1,4],[1,2,0],[2,-3,-3],[-2,1,-4],[4,0,-2],[-3,1,-1],[1,-3,0],[0,0,-2],[-1,0,1],[-1,3,-2],[2,-1,2],[4,-1,-5]]]].map(([pins,centers])=>
  Object.freeze({pins:Object.freeze(pins),centers:Object.freeze(centers.map(point=>Object.freeze(point)))})));
// Certified offline connected unions of the exact R48 view hashes above.
// Each merge is [left atom mask,right atom mask,unique XYZ+normal vertices,indices].
// All 45 original shared interfaces match opposite winding; every retained
// union is a closed mesh with exact additive stored volume. No new asset or
// mesh is fetched, and no caller supplies a recipe or a coordinate.
const R48_UNION_RECIPES=Object.freeze([[1,16,11953,64974],[1024,2048,11360,61704],[2,256,12170,67326],[512,4096,11675,63330],[32,64,13723,72414],[4,8,13996,74802],[128,3072,15903,86832],[12,96,21013,114156],[17,4608,20224,111066],[258,3200,25867,142872],[4625,108,30121,168408],[4733,3458,34151,204930]].map(row=>Object.freeze(row)));
function r48Partition(count){
  if(!Number.isInteger(count)||count<1||count>12)return null;
  let masks=Array.from({length:13},(_,i)=>1<<i);
  for(const [a,b] of R48_UNION_RECIPES){
    if(masks.length===count)break;
    if(!masks.includes(a)||!masks.includes(b)||(a&b))return null;
    masks=masks.filter(mask=>mask!==a&&mask!==b);masks.push(a|b);
  }
  masks.sort((a,b)=>(a&-a)-(b&-b));
  return masks.length===count&&masks.reduce((all,mask)=>all|mask,0)===R48_FULL_MASK?
    Object.freeze(masks):null;
}
const VOLUME_ROSTERS=new WeakMap();
const ownValue=(record,key)=>{const d=record&&Object.getOwnPropertyDescriptor(record,key);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;};
function strictArray(value,length){return Array.isArray(value)&&value.length===length&&Reflect.ownKeys(value).length===length+1&&Array.from({length},(_,i)=>ownValue(value,String(i))!==undefined).every(Boolean);}
const validVisualId=id=>typeof id==='string'&&/^registry:[a-f0-9]{32}$/.test(id);
const validAnchor=id=>typeof id==='string'&&/^binary_sensor\.[a-z0-9_]{1,160}$/.test(id);
const validSource=(source,revision)=>source==='shared'?typeof revision==='string'&&/^[a-f0-9]{64}$/.test(revision):['browser','browser-session'].includes(source)&&revision===null;
const currentVolume=fn=>{try{return typeof fn==='function'&&fn()===true;}catch{return false;}};
const volumeLease=fn=>{let retired=false;return ()=>{if(retired||!currentVolume(fn)){retired=true;return false;}return true;};};
function volumeRecord(record,length=13){
  if(!record||typeof record!=='object'||Reflect.ownKeys(record).length!==3||ownValue(record,'schema')!==1||ownValue(record,'meshRevision')!==SLOT_RECORD_REVISION)return null;
  const rows=ownValue(record,'assignments');if(!strictArray(rows,length))return null;
  const map=new Map(),slots=new Set();for(let i=0;i<length;i++){
    const row=ownValue(rows,String(i));if(!strictArray(row,2))return null;
    const id=ownValue(row,'0'),slot=ownValue(row,'1');if(!validVisualId(id)||!Number.isInteger(slot)||slot<0||slot>=13||map.has(id)||slots.has(slot))return null;
    map.set(id,slot);slots.add(slot);
  }return map;
}
function sameVolumeRecord(record,map){const actual=volumeRecord(record,map.size);return !!actual&&[...map].every(([id,slot])=>actual.get(id)===slot);}
function volumeRoster(record,ids,bindings,length=13){
  const map=volumeRecord(record,length);if(!map||!strictArray(ids,length)||!strictArray(bindings,length))return null;
  const names=new Set(),anchors=new Set(),ordered=[],pairs=[];let activeMask=0;
  for(let i=0;i<length;i++){
    const id=ownValue(ids,String(i)),row=ownValue(bindings,String(i));if(!map.has(id)||names.has(id)||!strictArray(row,2))return null;
    const anchor=ownValue(row,'0'),slot=ownValue(row,'1');if(!validAnchor(anchor)||anchors.has(anchor)||map.get(id)!==slot)return null;
    names.add(id);anchors.add(anchor);ordered.push(id);pairs.push([anchor,slot]);activeMask|=1<<slot;
  }return activeMask===(1<<length)-1?{map,ids:ordered,pairs,activeMask}:null;
}
function sameVolumeRoster(presentation,proof){const a=volumeRoster(ownValue(presentation,'record'),ownValue(presentation,'visualIds'),ownValue(presentation,'presenceSlots'),proof.map.size);return !!a&&a.ids.every((id,i)=>id===proof.ids[i]&&a.pairs[i][0]===proof.pairs[i][0]&&a.pairs[i][1]===proof.pairs[i][1]);}
/** Caller is the existing actor/instance-bound COMPLETE roster owner only.
 * This is a geometry-selection witness, never an HA grant or storage write.
 * Do not call with a selected singleton, incomplete rows, or inferred set.
 * The owner-current closure must survive legitimate overview→zone navigation.
 */
export function issueVerifiedVolumeAtlasRoster({record,visualIds,presenceSlots,completeRoster,source,revision,isCurrent}={}){
  if(completeRoster!==true||!validSource(source,revision)||!currentVolume(isCurrent))return null;
  const roster=volumeRoster(record,visualIds,presenceSlots);if(!roster||!currentVolume(isCurrent))return null;
  const token=Object.freeze(Object.create(null));VOLUME_ROSTERS.set(token,{...roster,kind:'overview',source,revision,current:volumeLease(isCurrent)});return token;
}
/** Only App-direct complete browser-session rosters may partition the
 * R48 atoms. The durable identity ordering and display slot record stay
 * deterministic for the same roster, not inferred from names or State.
 * A roster change must obtain a fresh lease; old layouts cannot be reused.
 */
export function issueVerifiedVolumeAtlasPartition({record,visualIds,presenceSlots,completeRoster,source,revision,isCurrent}={}){
  if(completeRoster!==true||source!=='browser-session'||revision!==null||!currentVolume(isCurrent))return null;
  const length=Array.isArray(visualIds)?visualIds.length:0,partition=r48Partition(length);
  if(!partition)return null;
  const roster=volumeRoster(record,visualIds,presenceSlots,length);
  if(!roster||[...roster.map.keys()].sort().some((id,i)=>roster.map.get(id)!==i)||!currentVolume(isCurrent))return null;
  const token=Object.freeze(Object.create(null));
  VOLUME_ROSTERS.set(token,{...roster,activeMask:R48_FULL_MASK,partition,kind:'overview',source,revision,current:volumeLease(isCurrent)});
  return token;
}
/** A selected view can only receive the exact already-confirmed complete
 * roster witness after the existing selected-scope identity check. It may
 * not initialize a roster or infer it from persistent assignments.
 */
export function bindVolumeAtlasSelection(token,{record,selectedVisualId,source,revision,isCurrent}={}){
  const proof=VOLUME_ROSTERS.get(token);
  if(!proof||proof.kind!=='overview'||!currentVolume(proof.current)||!currentVolume(isCurrent)||proof.source!==source||proof.revision!==revision||!proof.map.has(selectedVisualId)||!sameVolumeRecord(record,proof.map))return null;
  const anchor=proof.pairs.find(pair=>pair[1]===proof.map.get(selectedVisualId))?.[0];
  const bound=Object.freeze(Object.create(null));VOLUME_ROSTERS.set(bound,{map:proof.map,activeMask:proof.activeMask,...(proof.partition?{partition:proof.partition}:{}),kind:'selected',id:selectedVisualId,anchor,source,revision,current:volumeLease(()=>currentVolume(proof.current)&&currentVolume(isCurrent))});return bound;
}
/** Null means the old reviewed surface path, never a claim of volume.
 * An offered but stale/invalid witness fails closed to the existing SVG
 * fallback instead of continuing to draw a previously authorized region.
 */
export function volumeAtlasAdmission(presentation){
  const token=ownValue(presentation,'volumeAtlasToken');
  if(token==null){if(ownValue(presentation,'volumeAtlasRequired')===true)throw Error('atlas admission');return null;}
  const proof=VOLUME_ROSTERS.get(token);
  const current=volumeLease(()=>{
    const selected=ownValue(presentation,'selectedVisualId');
    if(!proof||proof.activeMask!==R48_FULL_MASK||ownValue(presentation,'volumeAtlasToken')!==token||!currentVolume(proof.current)||proof.source!==ownValue(presentation,'source')||proof.revision!==ownValue(presentation,'revision')||!sameVolumeRecord(ownValue(presentation,'record'),proof.map))return false;
    return proof.kind==='overview'?selected==null&&sameVolumeRoster(presentation,proof):proof.kind==='selected'&&selected===proof.id;
  });
  if(!current())throw Error('atlas admission');
  if(proof.partition){
    if(proof.kind==='overview')return Object.freeze({view:'overview',activeMask:proof.activeMask,current,partition:proof.partition});
    const slot=proof.map.get(proof.id),mask=proof.partition[slot],atom=(mask&(mask-1))?null:Math.log2(mask);
    return Object.freeze({view:atom===null?'union-'+mask:'slot-'+atom,activeMask:proof.activeMask,current,
      partition:proof.partition,slot,mask,atom});
  }
  const view=proof.kind==='overview'?'overview':'slot-'+proof.map.get(proof.id);
  return Object.freeze({view,activeMask:proof.activeMask,current});
}
async function boundedVolumeBytes(name,max,signal,exact=null){
  const response=await fetch(new URL(name,import.meta.url),{signal,credentials:'same-origin',redirect:'error'});
  if(!response.ok||!response.body?.getReader)throw Error('atlas response');
  const reader=response.body.getReader(),out=new Uint8Array(max);let offset=0,ended=false;
  try{while(true){const {done,value}=await reader.read();if(done){ended=true;break;}
      if(signal?.aborted||!(value instanceof Uint8Array)||offset+value.length>max)throw Error('geometry length');out.set(value,offset);offset+=value.length;}}
  finally{if(!ended)try{await reader.cancel();}catch{}reader.releaseLock();}
  if(!offset||exact!==null&&offset!==exact)throw Error('geometry length');return out.slice(0,offset).buffer;
}
async function atlasHash(raw,expected){
  const subtle=globalThis.crypto?.subtle;if(!subtle||typeof subtle.digest!=='function')throw Error('atlas integrity unavailable');
  const bytes=new Uint8Array(await subtle.digest('SHA-256',raw)),hex=[...bytes].map(n=>n.toString(16).padStart(2,'0')).join('');
  if(hex!==expected)throw Error('atlas integrity');
}
function volumeRanges(raw,view,indexCount){
  const rows=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  const overview=view==='overview',selected=overview?null:Number(view.slice(5));
  if(!Array.isArray(rows)||!rows.length||rows.length>13||overview&&rows.length!==13)throw Error('atlas ranges');
  let end=0,exterior=false;const others=new Set();for(let i=0;i<rows.length;i++){
    const r=rows[i];if(!r||Object.keys(r).sort().join(',')!=='count,kind,other,slot,start'||!Number.isInteger(r.start)||r.start!==end||!Number.isInteger(r.count)||r.count<3||r.count%3||end+r.count>indexCount||r.slot!==(overview?i:selected))throw Error('atlas ranges');
    if(overview){if(r.kind!=='exterior'||r.other!==null)throw Error('atlas ranges');}
    else if(r.kind==='exterior'){if(exterior||i!==0||r.other!==null)throw Error('atlas ranges');exterior=true;}
    else{if(r.kind!=='interface'||!Number.isInteger(r.other)||r.other<0||r.other>=13||r.other===selected||others.has(r.other))throw Error('atlas ranges');others.add(r.other);}
    end+=r.count;
  }if(end!==indexCount)throw Error('atlas ranges');return rows;
}
function readVolumeMesh(rawVertices,rawIndices,descriptor){
  const [vertexCount,indexCount]=descriptor,vertices=new Float32Array(rawVertices),indices=new Uint16Array(rawIndices),used=new Uint8Array(vertexCount);
  if(vertices.length!==vertexCount*6||indices.length!==indexCount||vertexCount>=65535||indexCount%3||!vertices.every(n=>Number.isFinite(n)&&Math.abs(n)<=2))throw Error('atlas geometry');
  for(let i=0;i<vertices.length;i+=6)if(Math.abs(Math.hypot(vertices[i+3],vertices[i+4],vertices[i+5])-1)>1e-5)throw Error('atlas normals');
  for(let i=0;i<indices.length;i+=3){const [a,b,c]=indices.subarray(i,i+3);if(a>=vertexCount||b>=vertexCount||c>=vertexCount||a===b||b===c||a===c)throw Error('atlas indices');used[a]=used[b]=used[c]=1;
    const u=[0,1,2].map(k=>vertices[b*6+k]-vertices[a*6+k]),v=[0,1,2].map(k=>vertices[c*6+k]-vertices[a*6+k]);
    if([u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]].every(x=>x===0))throw Error('atlas triangle');}
  if(used.includes(0))throw Error('atlas unused vertex');return {vertices,indices};
}
// The original 13-zone fast path still reads precisely one pinned view.
// A selected union is derived once from its same immutable atom assets.
async function loadVolumeView(view,active,signal){
  const descriptor=VOLUME_VIEWS[view];
  if(!descriptor||!active())throw Error('atlas admission');
  const [n,m,hv,hi,hr]=descriptor,base='./'+VOLUME_ASSET_REVISION+'-'+view;
  const [vb,ib,rb]=await Promise.all([boundedVolumeBytes(base+'.vertices.bin',n*24,signal,n*24),boundedVolumeBytes(base+'.indices.bin',m*2,signal,m*2),boundedVolumeBytes(base+'.ranges.json',8192,signal)]);
  if(!active())throw Error('atlas admission');await Promise.all([atlasHash(vb,hv),atlasHash(ib,hi),atlasHash(rb,hr)]);if(!active())throw Error('atlas admission');
  const mesh=readVolumeMesh(vb,ib,descriptor),ranges=volumeRanges(rb,view,m);if(!active())throw Error('atlas admission');
  return {...mesh,ranges,view,current:active,limits:{vertices:n,indices:m}};
}
async function loadVolumeUnion(mask,active,signal){
  const recipe=R48_UNION_RECIPES.find(([a,b])=>(a|b)===mask);
  if(!recipe||!active())throw Error('atlas union');
  // The full retained exterior is already the reviewed overview asset.
  if(mask===R48_FULL_MASK)return loadVolumeView('overview',active,signal);
  const [, ,n,m]=recipe,vertices=new Float32Array(n*6),words=new Uint32Array(vertices.buffer),indices=new Uint16Array(m),unique=new Map();
  let nv=0,ni=0;
  // At most eight pinned slot triplets, one atom resident at a time.
  // Remove only an entire certified internal interface range; external
  // triangles keep their original winding, normals and Float32 bit values.
  for(let atom=0;atom<13;atom++){
    if(!(mask&(1<<atom)))continue;
    const mesh=await loadVolumeView('slot-'+atom,active,signal);
    if(!active())throw Error('atlas admission');
    const sourceWords=new Uint32Array(mesh.vertices.buffer),remap=new Uint16Array(mesh.limits.vertices);remap.fill(65535);
    for(const range of mesh.ranges){
      if(range.kind==='interface'&&(mask&(1<<range.other)))continue;
      for(let i=range.start;i<range.start+range.count;i++){
        const source=mesh.indices[i];let target=remap[source];
        if(target===65535){
          const start=source*6,key=[...sourceWords.subarray(start,start+6)].join(':');
          target=unique.get(key);
          if(target===undefined){
            if(nv>=n)throw Error('atlas union vertices');
            target=nv++;unique.set(key,target);words.set(sourceWords.subarray(start,start+6),target*6);
          }
          remap[source]=target;
        }
        if(ni>=m)throw Error('atlas union indices');indices[ni++]=target;
      }
    }
  }
  if(nv!==n||ni!==m||n>=65535||!active())throw Error('atlas union extent');
  return {vertices,indices,current:active,limits:{vertices:n,indices:m}};
}
/** Geometry only: no HA query or duplicated packaged geometry. A union
 * recipe is private to the verified token, never a URL or caller input. */
export async function loadVolumeAtlasGeometry(presentation,{signal}={}){
  const admission=volumeAtlasAdmission(presentation);if(!admission)return null;
  const {view,current}=admission,active=()=>!signal?.aborted&&current();
  if(!admission.partition)return loadVolumeView(view,active,signal);
  const mesh=admission.atom===null?await loadVolumeUnion(admission.mask,active,signal):await loadVolumeView(view,active,signal);
  if(!active())throw Error('atlas admission');
  return {...mesh,view,partition:admission.partition,slot:admission.slot,atom:admission.atom};
}
function atlasOverviewSlot(atlas,atom){
  return atlas.partition?atlas.partition.findIndex(mask=>mask&(1<<atom)):atom;
}
function atlasPaintRanges(atlas,legacy){
  const {vertices,indices}=atlas;
  const bySlot=new Map(legacy.map(r=>[r.slot,r])),selected=atlas.view!=='overview';
  const rows=selected?[{slot:atlas.slot??Number(atlas.view.slice(5)),start:0,count:indices.length}]:atlas.ranges;
  return rows.map(({slot:atom,start,count})=>{
    const slot=selected?atom:atlasOverviewSlot(atlas,atom);
    const old=bySlot.get(slot);if(!old)throw Error('atlas paint');const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(let i=start;i<start+count;i++)for(let k=0;k<3;k++){const v=vertices[indices[i]*6+k];lo[k]=Math.min(lo[k],v);hi[k]=Math.max(hi[k],v);}
    const extent=hi.map((n,k)=>n-lo[k]),center=hi.map((n,k)=>(n+lo[k])/2);
    if(!extent.every(n=>Number.isFinite(n)&&n>0&&n<=4)||!center.every(n=>Number.isFinite(n)&&Math.abs(n)<=2))throw Error('atlas bounds');
    return {slot,start,count,color:old.color,rgb:old.rgb,center,extent};
  });
}

// Pure bounded allocation over the already certified selected slot.
// A complete exact partition gets all distinct positions or none. Never
// remap from names/State, shrink a group, or synthesize missing devices.
export function allocateSelectedGroupPoints(slot,plan){
  try{
    if(!Number.isInteger(slot)||slot<0||slot>=13||!plan||!Object.isFrozen(plan)||Reflect.ownKeys(plan).length!==5||
       !validAnchor(ownValue(plan,'anchor'))||!validVisualId(ownValue(plan,'visualId')))return null;
    const certificate=R48_INTERIOR_CERTIFICATE[slot],descriptor=VOLUME_VIEWS['slot-'+slot];
    if(!certificate||!descriptor||!certificate.pins.every((pin,i)=>pin===descriptor[i+2]))return null;
    const centers=certificate.centers,groups=ownValue(plan,'groups'),members=ownValue(plan,'members'),ungrouped=ownValue(plan,'ungrouped');
    const exactArray=rows=>Array.isArray(rows)&&Object.isFrozen(rows)&&rows.length<=16&&strictArray(rows,rows.length);
    if(!exactArray(groups)||!exactArray(members)||!members.length||!exactArray(ungrouped)||groups.length+members.length>centers.length)return null;
    const entity=id=>typeof id==='string'&&/^[a-z_]+\.[a-z0-9_]{1,248}$/.test(id);
    const ordered=[],ids=new Set(),seen=new Set(),admitted=new Set(members);
    if(admitted.size!==members.length||!members.every(entity))return null;
    const claim=id=>{
      if(!entity(id)||!admitted.has(id)||seen.has(id))return false;
      seen.add(id);return true;
    };
    for(const group of groups){
      const id=ownValue(group,'id'),entities=ownValue(group,'entities');
      if(!group||!Object.isFrozen(group)||Reflect.ownKeys(group).length!==2||typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)||
         ids.has(id)||!exactArray(entities)||!entities.length||!entities.every(claim))return null;
      ids.add(id);ordered.push(Object.freeze({id,entities:Object.freeze([...entities].sort())}));
    }
    if(!ungrouped.every(claim)||seen.size!==admitted.size)return null;
    ordered.sort((a,b)=>b.entities.length-a.entities.length||(a.id<b.id?-1:a.id>b.id?1:0));
    const distance=(i,j)=>centers[i].reduce((n,value,k)=>n+(value-centers[j][k])**2,0);
    let free=centers.map((_,i)=>i),positions=[];
    const put=(key,i)=>positions.push(Object.freeze([key,Object.freeze(centers[i].map(n=>n*.15))]));
    for(const group of ordered){
      let chosen=null;
      for(const i of free){
        const neighbors=free.filter(j=>j!==i&&distance(i,j)<=16).sort((a,b)=>distance(i,a)-distance(i,b)||a-b);
        if(neighbors.length>=group.entities.length){chosen=[i,...neighbors.slice(0,group.entities.length)];break;}
      }
      if(!chosen)return null;
      put('device:'+group.id,chosen[0]);group.entities.forEach((key,i)=>put(key,chosen[i+1]));
      free=free.filter(i=>!chosen.includes(i));
    }
    for(const key of [...ungrouped].sort()){if(!free.length)return null;put(key,free.shift());}
    return Object.freeze({positions:Object.freeze(positions),groups:Object.freeze(ordered)});
  }catch{return null;}
}
// Renderer-local read lease. Physical invalidity observed at either
// boundary retires this map permanently, not the independent zone colors.
function bindSelectedGroupPoints(allocation,stage,canvas,current){
  const doc=stage.ownerDocument,parent=stage.parentElement,points=new Map(allocation.positions),
    groups=new Map(allocation.groups.map(row=>[row.id,row.entities]));
  let retired=false,painted=false;
  const valid=()=>{
    if(retired)return false;
    try{
      const box=stage.getBoundingClientRect();
      if(!current()||retired||!parent?.isConnected||parent.ownerDocument!==doc||stage.parentElement!==parent||!stage.isConnected||stage.ownerDocument!==doc||
         !canvas.isConnected||canvas.ownerDocument!==doc||canvas.parentElement!==stage||stage.hidden||doc.hidden||
         doc.visibilityState==='hidden'||!Number.isFinite(box.width)||!Number.isFinite(box.height)||box.width<=0||box.height<=0||
         (painted&&canvas.hidden)){retired=true;return false;}
      if(painted){const own=canvas.getBoundingClientRect();if(!Number.isFinite(own.width)||!Number.isFinite(own.height)||own.width<=0||own.height<=0){retired=true;return false;}}
      return true;
    }catch{retired=true;return false;}
  };
  return Object.freeze({
    read(keys,group=null){try{
      if(!valid()||!Array.isArray(keys)||!keys.length||keys.length>16||!strictArray(keys,keys.length)||new Set(keys).size!==keys.length)return null;
      if(group!==null){
        const id=ownValue(group,'id'),entities=ownValue(group,'entities'),members=groups.get(id);
        if(!members||!strictArray(entities,members.length)||
           [...entities].sort().some((key,i)=>key!==members[i])||keys.some(key=>!members.includes(key)))return null;
      }
      const result=keys.map(key=>points.get(key));
      return result.every(Boolean)&&valid()?Object.freeze(result):null;
    }catch{return null;}},
    painted(){painted=true;},
    retire(){retired=true;}
  });
}

// Deterministic representative visual points on the selected reviewed mesh.
export function anatomicalSelectedPoint(vertices,indices,range,center,scale,key,limits=null){
  const n=limits?.vertices??VERTICES,m=limits?.indices??INDEX_COUNT;
  if(!Number.isInteger(n)||n<3||n>=65535||!Number.isInteger(m)||m<3||m>205000||m%3||!(vertices instanceof Float32Array)||vertices.length!==n*6||
     !(indices instanceof Uint16Array)||indices.length!==m||
     !range||!Number.isInteger(range.slot)||range.slot<0||range.slot>=13||
     !Number.isInteger(range.start)||range.start<0||range.start%3||
     !Number.isInteger(range.count)||range.count<3||range.count%3||range.start+range.count>indices.length||
     !Array.isArray(center)||center.length!==3||!center.every(Number.isFinite)||!Number.isFinite(scale)||scale<=0||
     typeof key!=='string'||!/^(?:(?:device:)?[a-z_]+\.[a-z0-9_]{1,248}|device:[0-9a-f]{32})$/.test(key))return null;
  if(key.startsWith('device:')&&key.includes('.'))key=key.slice(7);
  let hash=2166136261;for(let i=0;i<key.length;i++)hash=Math.imul(hash^key.charCodeAt(i),16777619)>>>0;
  const count=range.count/3;
  for(let n=0;n<count;n++){
    const i=range.start+3*((hash+n)%count),a=indices[i]*6,b=indices[i+1]*6,c=indices[i+2]*6;
    if(c>=vertices.length||b>=vertices.length||a>=vertices.length)continue;
    const u=[0,1,2].map(k=>vertices[b+k]-vertices[a+k]),v=[0,1,2].map(k=>vertices[c+k]-vertices[a+k]),
      cross=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
    if(!cross.every(Number.isFinite)||cross.every(x=>x===0))continue;
    return Object.freeze([0,1,2].map(k=>((vertices[a+k]+vertices[b+k]+vertices[c+k])/3-center[k])*scale));
  }
  return null;
}

// Ray against the exact reviewed exterior triangles, in the same camera
// coordinates and near/far depth as the visible WebGL draw. Neutral or tied
// foregrounds remain non-selectable in the caller, never reveal hidden zones.
export function anatomicalFrontSlot(vertices,indices,ranges,camera,width,height,focal,x,y,limits=null){
  const n=limits?.vertices??VERTICES,m=limits?.indices??INDEX_COUNT;
  if(!Number.isInteger(n)||n<3||n>=65535||!Number.isInteger(m)||m<3||m>205000||m%3||!(vertices instanceof Float32Array)||vertices.length%6||vertices.length>n*6||
     !(indices instanceof Uint16Array)||indices.length%3||indices.length>m||
     !Array.isArray(ranges)||!ranges.length||ranges.length>14||
     ![camera?.yaw,camera?.pitch,camera?.distance,width,height,focal,x,y,camera?.panX??0,camera?.panY??0].every(Number.isFinite)||
     camera.distance<=0||width<=0||height<=0||focal<=0||x<0||x>=width||y<0||y>=height)return null;
  const cy=Math.cos(camera.yaw*Math.PI/180),sy=Math.sin(camera.yaw*Math.PI/180),
    cp=Math.cos(camera.pitch*Math.PI/180),sp=Math.sin(camera.pitch*Math.PI/180),
    inv=([x,y,z])=>{const f=-sp*y+cp*z;return [cy*x-sy*f,cp*y+sp*z,sy*x+cy*f];},
    o=inv([0,0,camera.distance]),d=inv([(x-width/2-(camera.panX??0)*width)/focal,-(y-height/2-(camera.panY??0)*height)/focal,-1]),
    cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],
    dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  let best=Infinity,slot=null,ambiguous=false,end=0;const seen=new Set();
  for(const r of ranges){
    if(!Number.isInteger(r?.slot)||r.slot<0||r.slot>13||seen.has(r.slot)||!Number.isInteger(r.start)||r.start!==end||
       !Number.isInteger(r.count)||r.count<3||r.count%3||r.start+r.count>indices.length)return null;
    seen.add(r.slot);end=r.start+r.count;
    for(let i=r.start;i<end;i+=3){
      const a=indices[i]*6,b=indices[i+1]*6,c=indices[i+2]*6;
      if(Math.max(a,b,c)>=vertices.length)return null;
      const u=[vertices[b]-vertices[a],vertices[b+1]-vertices[a+1],vertices[b+2]-vertices[a+2]],
        v=[vertices[c]-vertices[a],vertices[c+1]-vertices[a+1],vertices[c+2]-vertices[a+2]],p=cross(d,v),det=dot(u,p);
      if(!Number.isFinite(det)||Math.abs(det)<1e-12)continue;
      const q=[o[0]-vertices[a],o[1]-vertices[a+1],o[2]-vertices[a+2]],alpha=dot(q,p)/det;
      if(alpha<0||alpha>1)continue;
      const w=cross(q,u),beta=dot(d,w)/det;
      if(beta<0||alpha+beta>1)continue;
      const t=dot(v,w)/det;
      if(!Number.isFinite(t)||t<.1||t>20)continue;
      if(t<best-1e-7){best=t;slot=r.slot;ambiguous=false;}
      else if(Math.abs(t-best)<=1e-7&&r.slot!==slot)ambiguous=true;
    }
  }
  return end===indices.length&&!ambiguous?slot:null;
}

export async function createBrainAnatomyRenderer(stage,{signal,onLost,presentation=null}={}){
  // The geometry is already packaged and reviewed. No zone names or other
  // metadata are loaded by default, and the neutral draw never uses the slot palette.
  // An explicitly verified presentation is consumed only as a pure paint plan;
  // no persistent identifiers enter the WebGL context or packaged geometry.
  const atlas=await loadVolumeAtlasGeometry(presentation,{signal});
  const admitted=()=>!signal?.aborted&&(!atlas||atlas.current());
  let vertices,indices,ranges=null;
  if(atlas){({vertices,indices}=atlas);}else{
    const [rawVertices,rawIndices]=await Promise.all([
      bytes('./brain-anatomy-vertices-v1.bin',VERTEX_BYTES,signal),
      bytes('./brain-anatomy-indices-v1.bin',INDEX_BYTES,signal),
    ]);
    if(!admitted())throw Error('geometry cancelled');
    vertices=new Float32Array(rawVertices);const wideIndices=new Uint32Array(rawIndices);
    if(vertices.length!==VERTICES*6||wideIndices.length!==INDEX_COUNT||
      !vertices.every(value=>Number.isFinite(value)&&Math.abs(value)<=2)||!wideIndices.every(value=>value<VERTICES))throw Error('geometry data');
    indices=new Uint16Array(wideIndices);
  }
  if(!admitted())throw Error('geometry cancelled');
  if(presentation!==null){
    const [module,raw]=await Promise.all([import('./brain-anatomy-paint-v1.js'),
      bytes('./brain-anatomy-segments-v1.json',SEGMENT_BYTES,signal)]);
    if(!admitted())throw Error('geometry cancelled');
    ranges=module.anatomicalPaintRanges(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)),presentation);
    if(!ranges.length)throw Error('No assigned anatomical segment');
    if(atlas)ranges=atlasPaintRanges(atlas,ranges);
  }
  const selected=presentation?.selectedVisualId!=null&&ranges?.length===1?ranges[0]:null;
  // Same camera transform; a closed selected region uses its exact bounds.
  const center=selected?selected.center:[0,0,0];
  const modelScale=selected?Math.min(1.6,1.8/Math.max(...selected.extent)):1;
  const selectedPoints=new Map();
  const offeredInterior=ownValue(presentation,'selectedInteriorPlan'),selectedProof=VOLUME_ROSTERS.get(ownValue(presentation,'volumeAtlasToken'));
  // An exact selected volume with a direct plan request must retain the
  // whole-plan presentation contract even when it cannot allocate points.
  // An omitted request is the unchanged generic/legacy presentation.
  const selectedAtom=atlas?.partition?atlas.atom:selected?.slot;
  const interiorRequested=!!(selected&&selectedProof?.kind==='selected'&&
    (selectedProof.partition?atlas?.partition===selectedProof.partition&&atlas.slot===selected.slot:atlas?.view==='slot-'+selected.slot)&&
    selectedProof.map.get(selectedProof.id)===selected.slot&&(selectedProof.partition||Object.hasOwn(presentation,'selectedInteriorPlan')));
  // An atom's normalized point certificate is NOT a union's frame.
  // Until a union has its own certified interior plan, keep all nodes
  // schematic; never fall back to individually hashed boundary points.
  const interiorAllocation=interiorRequested&&Number.isInteger(selectedAtom)&&selectedProof.id===ownValue(offeredInterior,'visualId')&&selectedProof.anchor===ownValue(offeredInterior,'anchor')?
      allocateSelectedGroupPoints(selectedAtom,offeredInterior):null;
  let interiorRead=null;
  // A Full Brain zone marker may use a representative point belonging to
  // its confirmed mesh range. Pick a real, non-degenerate triangle centroid
  // nearest the reviewed bounding-box center; no entity coordinates enter
  // geometry and unassigned/neutral ranges receive no marker.
  const slotPoints=new Map();
  if(!selected&&ranges){
    const assigned=new Set((presentation?.presenceSlots??[]).map(pair=>pair[1]));
    for(const range of ranges){
      if(range.slot>=13||!assigned.has(range.slot)||slotPoints.has(range.slot))continue;
      let nearest=null,best=Infinity;
      for(let i=range.start;i<range.start+range.count;i+=3){
        const a=indices[i]*6,b=indices[i+1]*6,c=indices[i+2]*6;
        const u=[0,1,2].map(k=>vertices[b+k]-vertices[a+k]),v=[0,1,2].map(k=>vertices[c+k]-vertices[a+k]);
        const cross=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
        if(cross.every(value=>value===0))continue;
        const point=[0,1,2].map(k=>(vertices[a+k]+vertices[b+k]+vertices[c+k])/3);
        const distance=point.reduce((sum,value,k)=>sum+(value-range.center[k])**2,0);
        if(distance<best){nearest=point;best=distance;}
      }
      if(nearest)slotPoints.set(range.slot,Object.freeze(nearest));
    }
  }
  const canvas=stage.ownerDocument.createElement('canvas');
  canvas.className='brain-anatomy-underlay';canvas.setAttribute('aria-hidden','true');
  canvas.hidden=true;
  const gl=canvas.getContext('webgl',{alpha:true,antialias:true,depth:true,preserveDrawingBuffer:false});
  if(!gl)throw Error('WebGL unavailable');
  let program=null,vertexBuffer=null,indexBuffer=null,closed=false;
  const win=stage.ownerDocument.defaultView,doc=stage.ownerDocument;
  const reduced=win.matchMedia('(prefers-reduced-motion: reduce)');
  let activeSlots=new Set(),lastDraw=null,pulseTimer=null,selectedPresence=null,selectedPresenceRetired=false;
  const fullOverview=atlas?.view==='overview'&&!selected&&ranges?.length===13&&ranges.every((row,i)=>row.slot===i);
  let overviewProofRead=null,overviewProofBound=false,overviewProofPainted=new Set();
  const withdrawOverviewProof=()=>{try{overviewProofRead?.(true);}catch{}};
  const overviewCanvasCurrent=()=>{
    try{return stage.isConnected&&stage.ownerDocument===doc&&canvas.isConnected&&canvas.ownerDocument===doc&&canvas.parentElement===stage;}
    catch{return false;}
  };
  const sameOverviewProof=slots=>slots.size===overviewProofPainted.size&&[...slots].every(slot=>overviewProofPainted.has(slot));
  const readOverviewProof=()=>{
    if(!fullOverview||!overviewProofRead)return new Set();
    if(!overviewCanvasCurrent()){withdrawOverviewProof();lost();return new Set();}
    if(doc.hidden||doc.visibilityState==='hidden'||stage.hidden){withdrawOverviewProof();return new Set();}
    let slots;
    try{slots=overviewProofRead(false);}catch{withdrawOverviewProof();overviewProofRead=null;return new Set();}
    if(!overviewCanvasCurrent()){withdrawOverviewProof();lost();return new Set();}
    if(doc.hidden||doc.visibilityState==='hidden'||stage.hidden){withdrawOverviewProof();return new Set();}
    if(!Array.isArray(slots)||slots.length>13||!strictArray(slots,slots.length)||new Set(slots).size!==slots.length||slots.some(slot=>!Number.isInteger(slot)||!assignedSlots.has(slot))){
      withdrawOverviewProof();overviewProofRead=null;return new Set();
    }
    return new Set(slots);
  };
  const cancelPulse=()=>{if(pulseTimer!==null)win.clearTimeout(pulseTimer);pulseTimer=null;};
  const prefersReduced=()=>win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Once an observed lease is retired, immediately detach the stale
  // geometry even when the observation is a scheduled pulse, not a setter.
  const ensureCurrent=()=>{if(closed)return false;if(admitted())return true;withdrawOverviewProof();lost();return false;};
  // Selected occupancy is only a still-current sample. A renderer may
  // redraw itself for the existing path pulse, bypassing its scene owner.
  // A connected Canvas in a different stage/document is not this mount.
  // Once observed, no later State feed can revive its old presence paint.
  const selectedPresenceSurfaceCurrent=()=>{
    if(!selected||selectedPresenceRetired){selectedPresence=null;return false;}
    try{if(stage.isConnected&&stage.ownerDocument===doc&&canvas.isConnected&&canvas.ownerDocument===doc&&canvas.parentElement===stage)return true;}catch{}
    selectedPresenceRetired=true;selectedPresence=null;return false;
  };
  const selectedPresenceCurrent=()=>{
    if(!selectedPresenceSurfaceCurrent())return false;
    try{
      const current=selectedPresence&&!doc.hidden&&doc.visibilityState!=='hidden'&&!stage.hidden&&selectedPresence()===true;
      if(selectedPresenceSurfaceCurrent()&&current&&!doc.hidden&&doc.visibilityState!=='hidden'&&!stage.hidden)return true;
    }catch{selectedPresenceRetired=true;}
    selectedPresence=null;return false;
  };
  const canPaint=()=>ensureCurrent()&&!doc.hidden&&stage.isConnected&&!canvas.hidden&&activeSlots.size>0;
  // Only a selected segment with a current path needs recurring draws.
  const canPulse=()=>canPaint()&&!prefersReduced()&&!!selected;
  const schedule=()=>{
    if(!canPulse()||pulseTimer!==null)return;
    pulseTimer=win.setTimeout(()=>{
      pulseTimer=null;
      if(canPaint()&&lastDraw&&!render(...lastDraw))lost();
    },125);
  };
  const refreshPulse=()=>{
    cancelPulse();
    if(!ensureCurrent())return;
    selectedPresenceCurrent();
    if(fullOverview&&overviewProofRead&&(!overviewCanvasCurrent()||doc.hidden||doc.visibilityState==='hidden'||stage.hidden)){
      readOverviewProof();if(!ensureCurrent())return;
      if(overviewProofPainted.size){canvas.hidden=true;overviewProofPainted.clear();}
    }
    if(!doc.hidden&&stage.isConnected&&lastDraw)render(...lastDraw);
  };
  const refreshOverviewProof=()=>{
    if(!fullOverview||!overviewProofRead||!ensureCurrent())return;
    const slots=readOverviewProof();
    if(!ensureCurrent())return;
    if(doc.hidden||doc.visibilityState==='hidden'){
      if(overviewProofPainted.size){canvas.hidden=true;overviewProofPainted.clear();}
      return;
    }
    if(lastDraw&&!sameOverviewProof(slots)&&!render(...lastDraw))lost();
  };
  let render=()=>false;
  doc.addEventListener('visibilitychange',refreshPulse);
  reduced.addEventListener('change',refreshPulse);
  const destroy=()=>{
    if(closed)return;closed=true;interiorRead?.retire();canvas.hidden=true;cancelPulse();lastDraw=null;selectedPresence=null;overviewProofRead=null;overviewProofPainted.clear();
    doc.removeEventListener('visibilitychange',refreshPulse);reduced.removeEventListener('change',refreshPulse);
    canvas.removeEventListener('webglcontextlost',lost);
    if(vertexBuffer)gl.deleteBuffer(vertexBuffer);
    if(indexBuffer)gl.deleteBuffer(indexBuffer);
    if(program)gl.deleteProgram(program);
    canvas.remove();
  };
  const lost=()=>{if(closed)return;destroy();onLost?.();};
  canvas.addEventListener('webglcontextlost',lost);
  const compile=(type,source)=>{
    const shader=gl.createShader(type);
    if(!shader)throw Error('shader create');
    gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){gl.deleteShader(shader);throw Error('shader compile');}
    return shader;
  };
  try{
    let vs=null,fs=null;
    try{
      vs=compile(gl.VERTEX_SHADER,vertexShader);fs=compile(gl.FRAGMENT_SHADER,fragmentShader);
      program=gl.createProgram();if(!program)throw Error('program create');
      gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('shader link');
    }finally{if(vs)gl.deleteShader(vs);if(fs)gl.deleteShader(fs);}
    gl.useProgram(program);
    vertexBuffer=gl.createBuffer();indexBuffer=gl.createBuffer();
    if(!vertexBuffer||!indexBuffer)throw Error('buffer create');
    gl.bindBuffer(gl.ARRAY_BUFFER,vertexBuffer);gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
    for(const [name,offset] of [['position',0],['normal',12]]){
      const location=gl.getAttribLocation(program,name);if(location<0)throw Error('attribute');
      gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,3,gl.FLOAT,false,24,offset);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
    const rotation=gl.getUniformLocation(program,'rotation'),lens=gl.getUniformLocation(program,'lens'),pan=gl.getUniformLocation(program,'pan'),
      baseColor=gl.getUniformLocation(program,'baseColor'),presenceUniform=gl.getUniformLocation(program,'present'),overviewProofUniform=gl.getUniformLocation(program,'overviewCurrentProof'),
      modelCenter=gl.getUniformLocation(program,'modelCenter'),
      modelScaleUniform=gl.getUniformLocation(program,'modelScale');
    if(!rotation||!lens||!pan||!baseColor||!presenceUniform||!overviewProofUniform||!modelCenter||!modelScaleUniform||gl.getError()!==gl.NO_ERROR)throw Error('render setup');
    gl.enable(gl.DEPTH_TEST);gl.clearColor(0,0,0,0);
    if(!admitted())throw Error('geometry cancelled');
    stage.prepend(canvas);
    if(interiorAllocation)interiorRead=bindSelectedGroupPoints(interiorAllocation,stage,canvas,ensureCurrent);
    render=(camera,width,height,focal)=>{
        if(!ensureCurrent()||gl.isContextLost())return false;
        if(![camera.yaw,camera.pitch,camera.distance,width,height,focal].every(Number.isFinite)||
           width<=0||height<=0||focal<=0||camera.distance<=0)return false;
        const selectedPresent=selected?selectedPresenceCurrent():false;
        // The current sample callback may synchronously withdraw its owner.
        if(selected&&!ensureCurrent())return false;
        const selectedPaintPresent=selected&&selectedPresenceSurfaceCurrent()&&selectedPresent;
        const overviewSlots=readOverviewProof();
        if(fullOverview&&!ensureCurrent())return false;
        const ratio=Math.min(2,stage.ownerDocument.defaultView.devicePixelRatio||1);
        // Keep memory bounded even in unusually large browser windows.
        const scale=Math.min(ratio,2048/width,2048/height);
        const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
        if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
        const yaw=camera.yaw*Math.PI/180,pitch=camera.pitch*Math.PI/180;
        gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        gl.uniform4f(rotation,Math.cos(yaw),Math.sin(yaw),Math.cos(pitch),Math.sin(pitch));
        gl.uniform3f(lens,camera.distance,2*focal/width,2*focal/height);
        gl.uniform2f(pan,2*(camera.panX??0),-2*(camera.panY??0));
        gl.uniform3f(modelCenter,...center);gl.uniform1f(modelScaleUniform,modelScale);
        if(ranges){
          for(const row of ranges){
            // Use the same occupied baseline in overview and selected
            // models. A verified path adds its independent brightness.
            const active=activeSlots.has(row.slot),present=selected?selectedPaintPresent:active;
            const peak=present?Math.max(...row.rgb):0;
            const factor=active&&selected?(prefersReduced()?1.12:1.04+.18*(.5+.5*Math.sin(win.performance.now()/2400*Math.PI*2))):1;
            gl.uniform1i(presenceUniform,present?1:0);
            gl.uniform3f(baseColor,...row.rgb.map(value=>(present?value-.18*(peak-value):value)*factor));
            gl.uniform1f(overviewProofUniform,overviewSlots.has(row.slot)?1:0);
            gl.drawElements(gl.TRIANGLES,row.count,gl.UNSIGNED_SHORT,row.start*Uint16Array.BYTES_PER_ELEMENT);
          }
        }else{
          gl.uniform3f(baseColor,.25,.34,.46);gl.uniform1f(overviewProofUniform,0);
          gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0);
        }
        if(gl.getError()!==gl.NO_ERROR)return false;
        overviewProofPainted=overviewSlots;canvas.hidden=false;interiorRead?.painted();schedule();return true;
      };
    const assignedSlots=new Set((ranges??[]).filter(row=>row.slot<13&&presentation?.presenceSlots?.some(pair=>pair[1]===row.slot)).map(row=>row.slot));
    return {
      geometryMode:atlas?VOLUME_ASSET_REVISION:'legacy-surface',
      ...(interiorRequested?{selectedInteriorPoints:(keys,group)=>interiorRead?.read(keys,group)??null,
        retireSelectedInteriorPoints:()=>interiorRead?.retire()}:{}),
      pointForSlot(slot){return ensureCurrent()?slotPoints.get(slot)??null:null;},
      pickOverviewSlot(clientX,clientY){
        if(!ensureCurrent()||selected||!lastDraw||canvas.hidden||!ranges)return null;
        const [camera,w,h,f]=lastDraw,b=canvas.getBoundingClientRect();
        if(!(b.width>0&&b.height>0)||clientX<b.left||clientY<b.top||clientX>=b.right||clientY>=b.bottom)return null;
        // The ray still tests the 13 original unique exterior ranges.
        // Map the actual front atom to its one certified group after picking.
        const atom=anatomicalFrontSlot(vertices,indices,atlas?.partition?atlas.ranges:ranges,camera,w,h,f,(clientX-b.left)*w/b.width,(clientY-b.top)*h/b.height,atlas?.limits??null);
        const slot=Number.isInteger(atom)&&atlas?.partition?atlasOverviewSlot(atlas,atom):atom;
        return assignedSlots.has(slot)?slot:null;
      },
      pointForSelectedEntity(key){
        if(!ensureCurrent()||!selected)return null;if(selectedPoints.has(key))return selectedPoints.get(key);
        const point=anatomicalSelectedPoint(vertices,indices,selected,center,modelScale,key,atlas?.limits??null);
        if(point&&selectedPoints.size<512)selectedPoints.set(key,point);return point;
      },
      draw(camera,width,height,focal){if(!ensureCurrent())return false;lastDraw=[{...camera},width,height,focal];return render(...lastDraw);},
      setActiveSlots(slots){
        if(!ensureCurrent())return;
        const next=new Set(slots.filter(slot=>assignedSlots.has(slot)));
        if(next.size===activeSlots.size&&[...next].every(slot=>activeSlots.has(slot))){refreshOverviewProof();return;}
        activeSlots=next;refreshPulse();
      },
      setOverviewCurrentProof(read){
        if(!ensureCurrent()||!fullOverview||assignedSlots.size!==13||overviewProofBound||typeof read!=='function')return false;
        overviewProofBound=true;overviewProofRead=read;return true;
      },
      refreshOverviewCurrentProof(){refreshOverviewProof();},
      setSelectedActive(active){
        if(!ensureCurrent())return;
        // A selected paint plan has exactly one reviewed range. No presence
        // slots or caller-supplied slot number can choose another segment.
        if(!selected||!Number.isInteger(selected.slot)||selected.slot<0||selected.slot>=13)return;
        const next=new Set(active===true?[selected.slot]:[]);
        if(next.size===activeSlots.size&&[...next].every(slot=>activeSlots.has(slot)))return;
        activeSlots=next;refreshPulse();
      },
      setSelectedPresence(current){
        if(!ensureCurrent()||selectedPresenceRetired||!selected||!Number.isInteger(selected.slot)||selected.slot<0||selected.slot>=13)return;
        const previous=!!selectedPresence;
        selectedPresence=typeof current==='function'?current:null;
        const present=selectedPresenceCurrent();
        if(!ensureCurrent()||previous===present)return;
        // No new timer and no restart of the already scheduled path pulse.
        if(!doc.hidden&&doc.visibilityState!=='hidden'&&stage.isConnected&&!stage.hidden&&!canvas.hidden&&lastDraw&&!render(...lastDraw))lost();
      },
      hide(){if(!ensureCurrent())return;interiorRead?.retire();withdrawOverviewProof();if(!ensureCurrent())return;canvas.hidden=true;cancelPulse();lastDraw=null;selectedPresence=null;overviewProofPainted.clear();},destroy,
    };
  }catch(error){destroy();throw error;}
}
