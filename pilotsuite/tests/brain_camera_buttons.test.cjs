'use strict';
// Exercise the shipped toolbar and its existing scene handlers without a DOM, browser or HA.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const part=(s,a,b)=>{const start=s.indexOf(a),end=s.indexOf(b,start+1);assert(start>=0&&end>start,a);return s.slice(start,end);};
for(const [surface,dir,brain,scene] of [
 ['Native','../../custom_components/pilotsuite_single_action','native_brain.js','shared_brain_scene.js'],
 ['App','../pilotsuite/web/app-panel','brain-v7.js','brain-scene-v5.js']
]){
 const read=file=>fs.readFileSync(path.resolve(__dirname,dir,file),'utf8'),src=read(brain),shared=read(scene);
 const toolbar=new Function('elem',part(src,'  const camera=elem(','  const tagToggle=')+'return camera;');
 const Scene=new Function(part(shared,'const BRAIN_CAMERA_HOME =','const svgObject =')+'return class {'+
  part(shared,'  rotate(yaw, pitch) {','  // Only a trusted pointer')+
  part(shared,'  installControls() {','    const stageFocused=')+'}}')();
 function fixture(spatialOverview){
  const elem=(tag,kind,text)=>({tag,kind,text,children:[],dataset:{},append(n){this.children.push(n);},
   setAttribute(k,v){this[k]=v;},addEventListener(k,fn){this[k]=fn;},closest(){return this.tag==='button'?this:null;}});
  const bar=toolbar(elem),stage=elem('div'),scope={spatialOverview,goUp:assert.fail};
  const buttons=bar.children.flatMap(n=>n.tag==='button'?[n]:n.children);
  const start={yaw:15,pitch:0,distance:5,panX:.2,panY:-.1};
  const instance=Object.assign(new Scene(),{stage,scope,camera:{...start},draw(){},cancelFlight(){},
   view:{querySelector(sel){assert.equal(sel,'.brain-camera');return bar;}}});
  instance.installControls();
  const click=key=>{const target=buttons.find(n=>n.dataset.camera===key);assert(target,key);bar.click({target});};
  const press=key=>stage.keydown({target:stage,key,preventDefault(){}});
  return {bar,buttons,start,instance,click,press};
 }
 test(surface+' original five camera actions retain order, rotation, zoom and reset',()=>{
  const {buttons,click,instance}=fixture(true);
  assert.deepEqual(buttons.slice(0,5).map(b=>b.dataset.camera),['ArrowLeft','ArrowRight','-','+','reset']);
  click('ArrowLeft');assert.equal(instance.camera.yaw,0);click('ArrowRight');assert.equal(instance.camera.yaw,15);
  click('+');assert(instance.camera.distance<5);click('-');assert.equal(instance.camera.distance,5);
  click('reset');assert.deepEqual(instance.camera,{yaw:57,pitch:9,distance:5});
 });
 test(surface+' tilt is one labelled pair after reset in the wrapping 44px toolbar',()=>{
  const {bar,buttons}=fixture(true);
  assert.equal(buttons.length,7);
  const group=bar.children[3];assert.equal(group.kind,'brain-camera-group');assert.equal(group.role,'group');assert.equal(group['aria-label'],'Neigen');
  assert.deepEqual(group.children.map(n=>[n.type,n.dataset.camera,n.text,n['aria-label'],n.title]),[
   ['button','ArrowUp','↑','Nach oben neigen','Nach oben neigen'],['button','ArrowDown','↓','Nach unten neigen','Nach unten neigen']]);
  assert.match(src,/\.brain-camera\{[^}]*flex-wrap:wrap/);assert.match(src,/\.brain-camera-group\{display:inline-flex;[^}]*\}/);
  assert.match(src,/\.brain-camera button\{[^}]*width:44px;height:44px;min-height:44px;min-width:44px/);
 });
 for(const overview of [true,false])test(surface+' tilt clicks match keyboard without changing scope, yaw, zoom or pan, overview='+overview,()=>{
  const {start,instance,click,press}=fixture(overview),scope=instance.scope;
  for(const [key,delta] of [['ArrowUp',15],['ArrowDown',-15]]){
   instance.camera={...start};press(key);assert.deepEqual(instance.camera,{...start,pitch:delta});
   instance.camera={...start};click(key);assert.deepEqual(instance.camera,{...start,pitch:delta});
   for(let i=0;i<6;i++)click(key);
   assert.deepEqual(instance.camera,{...start,pitch:Math.sign(delta)*75});assert.equal(instance.scope,scope);
  }
 });
}
