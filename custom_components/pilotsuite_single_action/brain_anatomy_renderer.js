/** Local geometry renderer; optional verified slot presence from existing state feed only. */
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
 void main(){
   vec3 n=normalize(cameraNormal);
   float d=max(0.0,dot(n,normalize(vec3(-0.4,0.65,0.75))));
   vec3 color=baseColor*(0.60+0.78*d);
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

export async function createBrainAnatomyRenderer(stage,{signal,onLost,presentation=null}={}){
  // The geometry is already packaged and reviewed. No zone names or other
  // metadata are loaded by default, and the neutral draw never uses the slot palette.
  // An explicitly verified presentation is consumed only as a pure paint plan;
  // no persistent identifiers enter the WebGL context or packaged geometry.
  const [rawVertices,rawIndices]=await Promise.all([
    bytes('./brain-anatomy-vertices-v1.bin',VERTEX_BYTES,signal),
    bytes('./brain-anatomy-indices-v1.bin',INDEX_BYTES,signal),
  ]);
  if(signal?.aborted)throw Error('geometry cancelled');
  let ranges=null;
  if(presentation!==null){
    const [module,raw]=await Promise.all([import('./brain-anatomy-paint-v1.js'),
      bytes('./brain-anatomy-segments-v1.json',SEGMENT_BYTES,signal)]);
    if(signal?.aborted)throw Error('geometry cancelled');
    ranges=module.anatomicalPaintRanges(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)),presentation);
    if(!ranges.length)throw Error('No assigned anatomical segment');
  }
  const selected=presentation?.selectedVisualId!=null&&ranges?.length===1?ranges[0]:null;
  // Center the exact selected surface for an embedded semantic viewport.
  // This uniform changes only the presentation, not any graph position.
  const center=selected?selected.center:[0,0,0];
  const modelScale=selected?Math.min(1.6,1.8/Math.max(...selected.extent)):1;
  const vertices=new Float32Array(rawVertices),wideIndices=new Uint32Array(rawIndices);
  if(vertices.length!==VERTICES*6||wideIndices.length!==INDEX_COUNT||
    !vertices.every(value=>Number.isFinite(value)&&Math.abs(value)<=2)||
    !wideIndices.every(value=>value<VERTICES))throw Error('geometry data');
  // Fits exactly in WebGL 1's native 16-bit index buffer, no extension needed.
  const indices=new Uint16Array(wideIndices);
  // A Full Brain zone marker may use a representative point belonging to
  // its confirmed mesh range. Pick a real, non-degenerate triangle centroid
  // nearest the reviewed bounding-box center; no entity coordinates enter
  // geometry and unassigned/neutral ranges receive no marker.
  const slotPoints=new Map();
  if(!selected&&ranges){
    const assigned=new Set((presentation?.presenceSlots??[]).map(pair=>pair[1]));
    for(const range of ranges){
      if(range.slot>=13||!assigned.has(range.slot))continue;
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
  let activeSlots=new Set(),lastDraw=null,pulseTimer=null;
  const cancelPulse=()=>{if(pulseTimer!==null)win.clearTimeout(pulseTimer);pulseTimer=null;};
  const prefersReduced=()=>win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canPaint=()=>!closed&&!doc.hidden&&stage.isConnected&&!canvas.hidden&&activeSlots.size>0;
  const canPulse=()=>canPaint()&&!prefersReduced();
  const schedule=()=>{
    if(!canPulse()||pulseTimer!==null)return;
    pulseTimer=win.setTimeout(()=>{
      pulseTimer=null;
      if(canPaint()&&lastDraw&&!render(...lastDraw))lost();
    },125);
  };
  const refreshPulse=()=>{
    cancelPulse();
    if(!closed&&!doc.hidden&&stage.isConnected&&lastDraw)render(...lastDraw);
  };
  let render=()=>false;
  doc.addEventListener('visibilitychange',refreshPulse);
  reduced.addEventListener('change',refreshPulse);
  const destroy=()=>{
    if(closed)return;closed=true;cancelPulse();lastDraw=null;
    doc.removeEventListener('visibilitychange',refreshPulse);reduced.removeEventListener('change',refreshPulse);
    canvas.removeEventListener('webglcontextlost',lost);
    if(vertexBuffer)gl.deleteBuffer(vertexBuffer);
    if(indexBuffer)gl.deleteBuffer(indexBuffer);
    if(program)gl.deleteProgram(program);
    canvas.remove();
  };
  const lost=()=>{destroy();onLost?.();};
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
      baseColor=gl.getUniformLocation(program,'baseColor'),modelCenter=gl.getUniformLocation(program,'modelCenter'),
      modelScaleUniform=gl.getUniformLocation(program,'modelScale');
    if(!rotation||!lens||!pan||!baseColor||!modelCenter||!modelScaleUniform||gl.getError()!==gl.NO_ERROR)throw Error('render setup');
    gl.enable(gl.DEPTH_TEST);gl.clearColor(0,0,0,0);
    if(signal?.aborted)throw Error('geometry cancelled');
    stage.prepend(canvas);
    render=(camera,width,height,focal)=>{
        if(closed||gl.isContextLost())return false;
        if(![camera.yaw,camera.pitch,camera.distance,width,height,focal].every(Number.isFinite)||
           width<=0||height<=0||focal<=0||camera.distance<=0)return false;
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
            // Preserve the assigned hue, with a slow bounded luminance cue only.
            const factor=activeSlots.has(row.slot)?(prefersReduced()?1.12:1.04+.18*(.5+.5*Math.sin(win.performance.now()/2400*Math.PI*2))):1;
            gl.uniform3f(baseColor,...row.rgb.map(value=>value*factor));
            gl.drawElements(gl.TRIANGLES,row.count,gl.UNSIGNED_SHORT,row.start*Uint16Array.BYTES_PER_ELEMENT);
          }
        }else{
          gl.uniform3f(baseColor,.25,.34,.46);
          gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0);
        }
        if(gl.getError()!==gl.NO_ERROR)return false;
        canvas.hidden=false;schedule();return true;
      };
    const assignedSlots=new Set((ranges??[]).filter(row=>row.slot<13&&presentation?.presenceSlots?.some(pair=>pair[1]===row.slot)).map(row=>row.slot));
    return {
      pointForSlot(slot){return slotPoints.get(slot)??null;},
      draw(camera,width,height,focal){lastDraw=[{...camera},width,height,focal];return render(...lastDraw);},
      setActiveSlots(slots){
        const next=new Set(slots.filter(slot=>assignedSlots.has(slot)));
        if(next.size===activeSlots.size&&[...next].every(slot=>activeSlots.has(slot)))return;
        activeSlots=next;refreshPulse();
      },
      hide(){canvas.hidden=true;cancelPulse();lastDraw=null;},destroy,
    };
  }catch(error){destroy();throw error;}
}
