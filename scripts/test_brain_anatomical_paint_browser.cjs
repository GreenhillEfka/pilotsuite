'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path');
const {once}=require('node:events');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
const assets={'/brain-anatomy-renderer-v1.js':'brain_anatomy_renderer.js','/brain-anatomy-paint-v1.js':'brain_anatomy_paint.js',
 '/brain-anatomy-slots-v1.js':'brain_anatomy_slots.js','/brain-anatomy-vertices-v1.bin':'brain-anatomy-vertices-v1.bin',
 '/brain-anatomy-indices-v1.bin':'brain-anatomy-indices-v1.bin','/brain-anatomy-segments-v1.json':'brain-anatomy-segments-v1.json'};
const fixture=`
 import {createBrainAnatomyRenderer} from '/brain-anatomy-renderer-v1.js';
 import {reconcileZoneSlots} from '/brain-anatomy-slots-v1.js';
 const segments=await fetch('/brain-anatomy-segments-v1.json').then(response=>response.json());
 const a='registry:synthetic-a',b='area:synthetic-b',removed='zone:synthetic-removed';
 const record=reconcileZoneSlots(null,[removed,a,b],segments);
 window.record=record;window.segments=segments;window.renders=[];
 const base=WebGLRenderingContext.prototype.drawElements,uniform=WebGLRenderingContext.prototype.uniform3f;
 WebGLRenderingContext.prototype.uniform3f=function(location,...values){
   if(values.every(x=>x>=0&&x<=1))this.lastTint=values;
   return uniform.call(this,location,...values);
 };
 WebGLRenderingContext.prototype.drawElements=function(mode,count,type,offset){
   window.renders.push({count,offset,tint:this.lastTint});return base.call(this,mode,count,type,offset);
 };
 const camera={yaw:57,pitch:9,distance:5,panX:0,panY:0};
 window.open=async(mode)=>{
   window.renderer?.destroy();
   window.renders=[];
   const presentation=mode==='full'?{record,visualIds:[a,b]}:mode==='mini'?{record,selectedVisualId:b}:
    mode==='missing'?{record,selectedVisualId:'zone:missing'}:null;
   try{window.renderer=await createBrainAnatomyRenderer(document.querySelector('main'),{presentation});}
   catch{return false;}
   return window.render();
 };
 window.render=()=>{
   const width=Math.min(innerWidth,850),height=300;
   if(!window.renderer.draw(camera,width,height,Math.min(width,height)*1.48))return false;
   const canvas=document.querySelector('canvas'),gl=canvas.getContext('webgl'),data=new Uint8Array(canvas.width*canvas.height*4);
   gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,data);
   let painted=0;for(let i=3;i<data.length;i+=4)if(data[i]>0)painted++;
   return painted;
 };
 window.ready=true;
`;
const server=http.createServer(async(req,res)=>{
 try{
  res.setHeader('content-security-policy',"default-src 'self'");
  if(req.url==='/'){res.setHeader('content-type','text/html');return res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script type="module" src="/fixture.js"></script>');}
  if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(fixture);}
  if(!Object.hasOwn(assets,req.url)){res.statusCode=404;return res.end();}
  res.setHeader('content-type',req.url.endsWith('.bin')?'application/octet-stream':req.url.endsWith('.json')?'application/json':'text/javascript');res.end(await fs.readFile(path.join(source,assets[req.url])));
 }catch{res.statusCode=500;res.end();}
});
(async()=>{
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const url='http://127.0.0.1:'+server.address().port;
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:800}});
   await page.goto(url);await page.waitForFunction(()=>window.ready);
   const full=await page.evaluate(()=>window.open('full'));assert(full>100);
   const draws=await page.evaluate(()=>window.renders),record=await page.evaluate(()=>window.record),segments=await page.evaluate(()=>window.segments);
   assert.equal(draws.length,14);
   const active=new Set(record.assignments.filter(([id])=>id!=='zone:synthetic-removed').map(([,slot])=>slot));
   const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
   for(const [i,draw] of draws.entries()){
    assert.equal(draw.count,segments[i].count);assert.equal(draw.offset,segments[i].start*2);
    assert.deepEqual(draw.tint,rgb(active.has(i)?segments[i].color:segments[13].color));
   }
   const mini=await page.evaluate(()=>window.open('mini'));assert(mini>0&&mini<full);
   const miniDraw=await page.evaluate(()=>window.renders),slot=record.assignments.find(([id])=>id==='area:synthetic-b')[1];
   assert.deepEqual(miniDraw,[draws[slot]],'Mini uses exactly the same assigned geometry and tint');
   assert.equal(await page.evaluate(()=>window.open('missing')),false);
   assert.equal(await page.locator('canvas').count(),0);
   const neutral=await page.evaluate(()=>window.open('neutral'));assert(neutral>100);
   assert.equal((await page.evaluate(()=>window.renders)).length,1);
   console.log(width+': actual WebGL exact slot color/range, same Mini subset and missing neutral fallback; no household data');
   await page.close();
  }
 }finally{await browser.close();server.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
