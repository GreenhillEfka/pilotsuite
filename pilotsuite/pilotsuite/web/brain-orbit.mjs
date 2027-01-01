// Camera-only gestures. The surrounding page keeps vertical scrolling,
// browser pinch zoom and native keyboard navigation.
const home=.22,sideAngle=Math.PI-2*home;
// An atlas side is expressed in orbit units. Cross the rear seam by the
// shorter arc, including when a zoom interrupts a previous camera move.
export function interpolateSide(a,b,t){
  if(t===1)return b;
  const d=(b-a)*sideAngle;
  return a+Math.atan2(Math.sin(d),Math.cos(d))*t/sideAngle;
}
export function orbitTools({document,canvas,host,listen,render,usable,level,wheelTarget,endPinch,fitButton}){
  const slop=5;
  let yaw=home,pitch=.12,zoom=1,origin=null,pinch=null,suppress=false;
  const pointers=new Map();
  let pinching=false,cancelled=false;
  const bar=document.createElement('div');
  bar.className='ps-orbit';bar.setAttribute('role','group');bar.setAttribute('aria-label','Kamera');
  host.append(bar);
  const out=document.createElement('output');
  const setZoom=value=>{
    zoom=Math.min(3.75,Math.max(.7,value));
    out.textContent=Math.round(100*zoom)+' %';
  };
  const turn=(horizontal=0,vertical=0,factor=1,point=null)=>{
    if(!usable())return;
    yaw+=horizontal; pitch=Math.max(-1.26,Math.min(1.26,pitch+vertical));
    if(factor!==1&&level?.(zoom,zoom*factor,point))return;
    setZoom(zoom*factor);
    if(pointers.size===2)rebase();
    render();
  };
  const reset=()=>{yaw=home;pitch=.12;zoom=1;turn();};
  const action=(icon,label,fn)=>{
    const b=document.createElement('button');
    b.type='button';b.textContent=icon;b.title=label;b.setAttribute('aria-label',label);
    listen(b,'click',fn);bar.append(b);
  };
  action('↶','Nach links drehen',()=>turn(-.38));
  action('↷','Nach rechts drehen',()=>turn(.38));
  action('↑','Nach oben neigen',()=>turn(0,.22));
  action('↓','Nach unten neigen',()=>turn(0,-.22));
  action('−','Herauszoomen',()=>turn(0,0,1/1.26));
  out.textContent='100 %';bar.append(out);
  action('+','Hineinzoomen',()=>turn(0,0,1.26));
  action('Zentrieren','Kamera zurücksetzen',reset);
  if(fitButton)bar.append(fitButton);
  canvas.removeAttribute('aria-hidden');
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label','Dreidimensionales Gehirn. Zwei Finger oder Mausrad zum Zoomen. Pfeiltasten drehen, Plus und Minus zoomen, Pos1 zentriert. Die Regionen sind auch als Schaltflächen erreichbar.');
  canvas.tabIndex=0;
  listen(canvas,'keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey)return;
    const movement={ArrowLeft:[-.28],ArrowRight:[.28],ArrowUp:[0,.16],ArrowDown:[0,-.16],
      '+':[0,0,1.2],'-':[0,0,1/1.2],'=':[0,0,1.2]};
    if(Object.hasOwn(movement,e.key)){e.preventDefault();turn(...movement[e.key]);}
    if(e.key==='Home'){e.preventDefault();reset();}
  });
  const point=e=>({x:e.clientX,y:e.clientY,touch:e.pointerType==='touch'});
  const valid=e=>Number.isFinite(e.clientX)&&Number.isFinite(e.clientY);
  const span=()=>{
    if(pointers.size!==2)return 0;
    const [a,b]=pointers.values(),d=Math.hypot(a.x-b.x,a.y-b.y);
    return d>=slop&&Number.isFinite(d)?d:0;
  };
  function rebase(){
    origin=pointers.size===1?pointers.values().next().value:null;
    const distance=span();
    pinch=distance?{distance,zoom}:null;
  }
  listen(canvas,'pointerdown',e=>{
    if(e.button!==0||!usable()||!valid(e)||pointers.has(e.pointerId))return;
    const p=point(e);
    if(!pointers.size){
      if(!e.isPrimary)return;
      suppress=false;cancelled=false;
    }else{
      if(!p.touch||!pointers.values().next().value.touch)return;
      suppress=true;pinching=true;
    }
    pointers.set(e.pointerId,p);rebase();
    try{canvas.setPointerCapture?.(e.pointerId);}
    catch{/* Without capture, pointerleave ends this contact. */}
  });
  listen(canvas,'pointermove',e=>{
    const previous=pointers.get(e.pointerId);
    if(!previous||!valid(e)||!usable())return;
    const p=point(e);
    pointers.set(e.pointerId,p);
    if(pointers.size>1){
      // Measure from the same pair throughout the pinch. Chaining clamped
      // updates would change scale when both fingers move in parallel.
      const distance=span();
      if(!pinch||!distance){rebase();return;}
      const prior=zoom;
      const [a,b]=pointers.values();
      const next=pinch.zoom*(distance/pinch.distance);
      if(next!==prior&&level?.(prior,next,{clientX:(a.x+b.x)/2,clientY:(a.y+b.y)/2}))return;
      setZoom(next);
      if(prior!==zoom)render();
      return;
    }
    const base=origin??previous,x=p.x-base.x,y=p.y-base.y;
    if((!x&&!y)||(origin&&Math.hypot(x,y)<slop))return;
    suppress=true;origin=null;
    turn(-x*.012,y*.012);
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture','pointerleave'])
    listen(canvas,name,e=>{
      if(name==='pointerleave'){
        wheelUntil=-1;
        if(canvas.hasPointerCapture?.(e.pointerId))return;
      }
      if(!pointers.delete(e.pointerId))return;
      if(name!=='pointerup'){suppress=true;cancelled=true;}
      rebase();
      if(!pointers.size&&pinching){
        pinching=false;
        if(usable())endPinch?.(!cancelled);
      }
    });
  // Keep one physical wheel burst on the camera across empty pixels,
  // camera flights and level transitions. A fresh page gesture is free.
  let wheelUntil=-1;
  const wheel=e=>{
    if(e.ctrlKey||e.metaKey||e.defaultPrevented||e.cancelable===false||
       !usable())return;
    const now=Number.isFinite(e.timeStamp)?e.timeStamp:Date.now();
    if(document.activeElement!==canvas&&(!valid(e)||now>wheelUntil&&!wheelTarget?.(e)))return;
    const unit=e.deltaMode===1?16:e.deltaMode===2?(canvas.clientHeight||200):1;
    const dy=e.deltaY*unit;
    if(!Number.isFinite(dy)||dy===0)return;
    wheelUntil=now+230;
    e.preventDefault();turn(0,0,Math.exp(-Math.max(-200,Math.min(200,dy))*.002),valid(e)?e:null);
  };
  listen(canvas,'wheel',wheel);
  // A camera handoff is not a gesture. Validate both cameras before applying
  // either one, without crossing levels or scheduling a render here.
  const canRestore=view=>!pointers.size&&!!view&&
    ['yaw','pitch','zoom'].every(key=>Number.isFinite(Object.getOwnPropertyDescriptor(view,key)?.value))&&
    Math.abs(view.pitch)<=1.26&&view.zoom>=.7&&view.zoom<=3.75;
  return {wheel,get zoom(){return zoom;},get dragging(){return pointers.size>0;},
    capture:()=>({yaw,pitch,zoom}),canRestore,
    restore(view){
      if(!canRestore(view))return false;
      yaw=view.yaw;pitch=view.pitch;setZoom(view.zoom);
      return true;
    },
    // Either finger can release first. Only a fresh primary press arms a tap.
    consume(){return suppress;},
    center(){const previous=zoom;setZoom(1);rebase();return previous;},
    // Rotate around the vertical axis. Drag and keyboard offsets stay continuous on both sides.
    direction(rear=0){
      const angle=yaw+rear*sideAngle;
      return [Math.sin(angle)*Math.cos(pitch),Math.sin(pitch),Math.cos(angle)*Math.cos(pitch)];
    }};
}
