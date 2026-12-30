'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');

async function camera(){
  const {orbitTools}=await import('../pilotsuite/web/brain-orbit.mjs');
  const element=()=>({children:[],append(child){this.children.push(child);},setAttribute(){},removeAttribute(){}});
  const host=element(),canvas=element(),document={createElement:element,activeElement:canvas};
  const captured=[];
  canvas.setPointerCapture=id=>captured.push(id);
  canvas.clientHeight=180;
  let active=true,frames=0;
  const orbit=orbitTools({document,canvas,host,render(){frames++;},usable:()=>active,
    listen(node,name,fn){node[name]=fn;}});
  const pointer=(type,id,x,y=0,extra={})=>canvas[type]({pointerId:id,clientX:x,clientY:y,
    button:0,isPrimary:id===1,pointerType:'touch',...extra});
  const wheel=(deltaY,extra={})=>{
    let prevented=false;
    canvas.wheel({deltaY,preventDefault(){prevented=true;},...extra});
    return prevented;
  };
  return {orbit,canvas,document,pointer,wheel,captured,bar:host.children[0].children,
    frames:()=>frames,stop(){active=false;}};
}
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-10,`${actual} ≠ ${expected}`);

for(const firstUp of [1,2])test(`pinch keeps heading, rebases finger ${3-firstUp} and suppresses both releases`,async()=>{
  const {orbit,pointer,captured,bar}=await camera();
  pointer('pointerdown',1,0);
  pointer('pointermove',1,10);
  const heading=orbit.direction();
  pointer('pointerdown',2,110);
  assert.deepEqual(captured,[1,2]);
  pointer('pointermove',2,110.5);
  close(orbit.zoom,1.005);
  pointer('pointermove',1,-39.5);
  close(orbit.zoom,1.5);
  assert.ok(bar.some(b=>b.textContent==='150 %'));
  assert.deepEqual(orbit.direction(),heading);
  pointer('pointerup',firstUp);
  pointer('lostpointercapture',firstUp);
  assert.equal(orbit.dragging,true);
  assert.equal(orbit.consume(),true);
  const remaining=3-firstUp,x=remaining===1?-39.5:110.5;
  pointer('pointermove',remaining,x);
  assert.deepEqual(orbit.direction(),heading);
  pointer('pointermove',remaining,x+10);
  const reference=await camera();
  reference.pointer('pointerdown',1,0);
  reference.pointer('pointermove',1,20);
  assert.deepEqual(orbit.direction(),reference.orbit.direction());
  pointer('pointerup',remaining);
  assert.equal(orbit.dragging,false);
  assert.equal(orbit.consume(),true);
  pointer('pointerdown',1,42);
  pointer('pointerup',1,42);
  assert.equal(orbit.consume(),false);
});

test('pinch uses both axes and the current camera scale, including center and the existing limits',async()=>{
  const {orbit,pointer,canvas}=await camera();
  canvas.keydown({key:'+',preventDefault(){}});
  pointer('pointerdown',1,0,0);
  pointer('pointerdown',2,60,80);
  pointer('pointermove',2,90,120);
  close(orbit.zoom,1.8);
  close(orbit.center(),1.8);
  assert.equal(orbit.zoom,1);
  pointer('pointermove',2,99,132);
  close(orbit.zoom,1.1);
  pointer('pointermove',2,1200,1600);
  assert.equal(orbit.zoom,3.75);
  pointer('pointermove',2,6,8);
  assert.equal(orbit.zoom,.7);
});

test('a stationary pair never picks, and a collapsed span or third contact introduces no jump',async()=>{
  const {orbit,pointer}=await camera();
  pointer('pointerdown',1,0);
  pointer('pointerdown',2,0);
  pointer('pointermove',2,100);
  assert.equal(orbit.zoom,1);
  pointer('pointerdown',3,90);
  pointer('pointermove',2,50);
  pointer('pointermove',1,10);
  pointer('pointerup',3);
  assert.equal(orbit.zoom,1);
  pointer('pointermove',2,60);
  close(orbit.zoom,1.25);
  pointer('pointerup',2);
  pointer('pointerup',1);
  assert.equal(orbit.consume(),true);
  pointer('pointerdown',1,0);
  pointer('pointerdown',2,100);
  pointer('pointerup',1);
  pointer('pointerup',2);
  assert.equal(orbit.consume(),true);
});

test('translating the pair at a zoom limit cannot leave a permanent change',async()=>{
  for(const [deltaY,expected,dx] of [[-200,3.75,20],[200,.7,-20]]){
    const {orbit,pointer,wheel}=await camera();
    for(let i=0;i<4;i++)wheel(deltaY);
    assert.equal(orbit.zoom,expected);
    pointer('pointerdown',1,0);
    pointer('pointerdown',2,100);
    pointer('pointermove',2,100+dx);
    pointer('pointermove',1,dx);
    close(orbit.zoom,expected);
  }
});

test('missing pointer capture cannot strand an active gesture outside the canvas',async()=>{
  const {orbit,pointer,canvas}=await camera();
  canvas.setPointerCapture=()=>{throw new Error('pointer no longer active');};
  pointer('pointerdown',1,5);
  pointer('pointerleave',1);
  assert.equal(orbit.dragging,false);
  assert.equal(orbit.consume(),true);
  pointer('pointerdown',1,5);
  pointer('pointerup',1,5);
  assert.equal(orbit.consume(),false);
});

test('cancellation and capture loss discard stale moves and never become a tap',async()=>{
  for(const end of ['pointercancel','lostpointercapture']){
    const {orbit,pointer,frames}=await camera();
    pointer('pointerdown',1,2);
    pointer(end,1);
    pointer('pointermove',1,50);
    assert.equal(orbit.dragging,false);
    assert.equal(orbit.consume(),true);
    pointer('pointerdown',1,2);
    pointer('pointerdown',2,42);
    pointer(end,2);
    pointer('pointermove',2,122);
    pointer('pointerup',1);
    assert.equal(frames(),0);
    assert.equal(orbit.consume(),true);
  }
});

test('primary drag, tap tolerance, camera buttons and keyboard remain independent of other pointers',async()=>{
  const {orbit,pointer,canvas,bar}=await camera(),start=orbit.direction();
  const mouse={pointerType:'mouse'};
  pointer('pointerdown',1,0,0,{...mouse,button:2});
  assert.equal(orbit.dragging,false);
  pointer('pointerdown',1,0,0,mouse);
  pointer('pointerdown',2,20);
  pointer('pointermove',2,35);
  pointer('pointermove',1,3,2,mouse);
  pointer('pointerup',1,3,2,mouse);
  assert.equal(orbit.consume(),false);
  assert.deepEqual(orbit.direction(),start);
  assert.equal(orbit.zoom,1);
  bar.find(b=>b.textContent==='+').click();
  assert.equal(orbit.zoom,1.26);
  pointer('pointerdown',1,0,0,mouse);
  pointer('pointermove',1,10,0,mouse);
  pointer('pointerup',1,10,0,mouse);
  assert.equal(orbit.consume(),true);
  assert.notDeepEqual(orbit.direction(),start);
  canvas.keydown({key:'Home',preventDefault(){}});
  assert.equal(orbit.zoom,1);
  assert.deepEqual(orbit.direction(),start);
});

test('wheel preserves fractional trackpad steps, line/page units, page scroll and browser zoom',async()=>{
  const {orbit,wheel,canvas,document,frames,stop}=await camera();
  document.activeElement=null;
  assert.equal(wheel(-1),false);
  document.activeElement=canvas;
  for(const extra of [{ctrlKey:true},{metaKey:true},{defaultPrevented:true},{cancelable:false}])
    assert.equal(wheel(-1,extra),false);
  for(const delta of [0,NaN,Infinity])assert.equal(wheel(delta),false);
  assert.equal(frames(),0);
  assert.equal(wheel(-.5),true);
  close(orbit.zoom,Math.exp(.001));
  assert.equal(wheel(.5),true);
  close(orbit.zoom,1);
  wheel(-2,{deltaMode:1});
  close(orbit.zoom,Math.exp(.064));
  wheel(1,{deltaMode:2});
  close(orbit.zoom,Math.exp(.064-.36));
  stop();
  assert.equal(wheel(-120),false);
  assert.equal(frames(),4);
});
