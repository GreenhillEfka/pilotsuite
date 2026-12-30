// Camera-only gestures. The surrounding page keeps vertical scrolling,
// browser pinch zoom and native keyboard navigation.
export function orbitTools({document,canvas,host,listen,render,usable}){
  const home=.22;
  let yaw=home,pitch=.12,zoom=1,drag=null,suppress=false;
  const bar=document.createElement('div');
  bar.className='ps-orbit';bar.setAttribute('role','group');bar.setAttribute('aria-label','Kamera');
  host.append(bar);
  const out=document.createElement('output');
  const turn=(horizontal=0,vertical=0,factor=1)=>{
    if(!usable())return;
    yaw+=horizontal; pitch=Math.max(-1.26,Math.min(1.26,pitch+vertical));
    zoom=Math.min(3.75,Math.max(.7,zoom*factor));
    out.textContent=Math.round(100*zoom)+' %';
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
  canvas.removeAttribute('aria-hidden');
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label','Dreidimensionales Gehirn. Pfeiltasten drehen, Plus und Minus zoomen, Pos1 zentriert. Die Regionen sind auch als Schaltflächen erreichbar.');
  canvas.tabIndex=0;
  listen(canvas,'keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey)return;
    const movement={ArrowLeft:[-.28],ArrowRight:[.28],ArrowUp:[0,.16],ArrowDown:[0,-.16],
      '+':[0,0,1.2],'-':[0,0,1/1.2],'=':[0,0,1.2]};
    if(Object.hasOwn(movement,e.key)){e.preventDefault();turn(...movement[e.key]);}
    if(e.key==='Home'){e.preventDefault();reset();}
  });
  listen(canvas,'pointerdown',e=>{
    if(!e.isPrimary||e.button!==0||!usable())return;
    drag={x:e.clientX,y:e.clientY,id:e.pointerId};
    suppress=false;canvas.setPointerCapture?.(e.pointerId);
  });
  listen(canvas,'pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const x=e.clientX-drag.x,y=e.clientY-drag.y;
    if(!suppress&&Math.hypot(x,y)<5)return;
    suppress=true;drag.x=e.clientX;drag.y=e.clientY;
    turn(-x*.012,y*.012);
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture'])
    listen(canvas,name,e=>{if(drag?.id===e.pointerId)drag=null;});
  listen(canvas,'wheel',e=>{
    if(e.ctrlKey||e.metaKey||!usable()||document.activeElement!==canvas)return;
    e.preventDefault();turn(0,0,Math.exp(-Math.max(-200,Math.min(200,e.deltaY))*.002));
  });
  return {get zoom(){return zoom;},get dragging(){return !!drag;},
    consume(){const b=suppress;suppress=false;return b;},
    center(){const previous=zoom;zoom=1;out.textContent='100 %';return previous;},
    // Rotate around the vertical axis. Drag and keyboard offsets stay continuous on both sides.
    direction(rear=0){
      const angle=yaw+rear*(Math.PI-2*home);
      return [Math.sin(angle)*Math.cos(pitch),Math.sin(pitch),Math.cos(angle)*Math.cos(pitch)];
    }};
}
