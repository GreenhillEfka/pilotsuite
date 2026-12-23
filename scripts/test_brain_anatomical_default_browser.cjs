'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path');
const {once}=require('node:events');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
const assets={'/brain-v7.js':'native_brain.js','/brain-scene-v5.js':'shared_brain_scene.js',
 '/brain-anatomy-renderer-v1.js':'brain_anatomy_renderer.js',
 '/brain-anatomy-vertices-v1.bin':'brain-anatomy-vertices-v1.bin','/brain-anatomy-indices-v1.bin':'brain-anatomy-indices-v1.bin'};
const fixture=`
 import {mountNativeBrain} from '/brain-v7.js';
 const anchor='binary_sensor.fixture_zone';
 const rows=[{anchor,name:'Testzone'}, {anchor:'binary_sensor.other',name:'Andere Zone'}];
 window.reads=[];
 const options={defaultAnatomy:true,embedded:location.search==='?mini',memberName:id=>id,onSelect:()=>{},onDrill:key=>{
  window.reads.push(key);brain.showZone(key,[],[],true,false,[],null);
 }};
 const brain=mountNativeBrain(document.querySelector('main'),rows,options);
 window.brain=brain;
`;
const server=http.createServer(async(req,res)=>{
 try{
  res.setHeader('content-security-policy',"default-src 'self'; style-src 'self'");
  if(req.url==='/'||req.url==='/?mini'){res.setHeader('content-type','text/html');return res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script type="module" src="/fixture.js"></script>');}
  if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(fixture);}
  if(!Object.hasOwn(assets,req.url)){res.statusCode=404;return res.end();}
  res.setHeader('content-type',req.url.endsWith('.bin')?'application/octet-stream':'text/javascript');
  res.end(await fs.readFile(path.join(source,assets[req.url])));
 }catch{res.statusCode=500;res.end();}
});
(async()=>{
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const url='http://127.0.0.1:'+server.address().port;
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
   const requests=[];page.on('request',req=>requests.push(req.url()));
   await page.goto(url);
   const toggle=page.getByRole('checkbox',{name:'Anatomische Kontur (neutrale Vorschau)',exact:true});
   const stage=page.locator('.brain-figure'),canvas=stage.locator('canvas.brain-anatomy-underlay');
   await toggle.waitFor();
   const markers=()=>stage.locator('.brain-region').evaluateAll(nodes=>nodes.map(el=>[el.dataset.brainKey,el.style.left,el.style.top]));
   const before=await markers();assert.equal(before.length,2);
   assert.equal(await toggle.isChecked(),true);
   await page.getByText('Neutrale Anatomie · Zonenpositionen weiterhin symbolisch. HRA, Kristen Browne/Heidi Schlehlein (2023), CC BY 4.0 · DOI 10.48539/HBM929.XKCL.339.',{exact:true}).waitFor();
   assert(await canvas.isVisible());if(process.env.PS_SCREENSHOT_DIR)await page.screenshot({path:process.env.PS_SCREENSHOT_DIR+'/anatomy-default-'+width+'.png'});assert.equal(await stage.getAttribute('data-anatomy-underlay'),'true');
   assert.equal(await stage.locator('.brain-anatomy').evaluate(el=>getComputedStyle(el).visibility),'hidden');
   assert.deepEqual(await markers(),before);
   assert.deepEqual(requests.filter(r=>r.includes('brain-anatomy')).sort(),[
    url+'/brain-anatomy-indices-v1.bin',url+'/brain-anatomy-renderer-v1.js',url+'/brain-anatomy-vertices-v1.bin'
   ]);
   const pixels=await page.getByRole('button',{name:'Rechts drehen',exact:true}).evaluate(button=>{
    button.click();const c=document.querySelector('canvas'),gl=c.getContext('webgl');
    const data=new Uint8Array(c.width*c.height*4);gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,data);
    let count=0;for(let i=3;i<data.length;i+=4)if(data[i]>0)count++;
    return count;
   });
   assert(pixels>100,'actual WebGL drew visible anatomy pixels');
   assert.notDeepEqual(await markers(),before);
   assert.deepEqual(await page.evaluate(()=>window.reads),[]);
   // Simulate observable loss; the fallback keeps the exact current graph/camera.
   const last=await markers();
   await canvas.evaluate(el=>{const ext=el.getContext('webgl').getExtension('WEBGL_lose_context');if(ext)ext.loseContext();else el.dispatchEvent(new Event('webglcontextlost'));});
   await page.getByText('Anatomische Kontur nicht verfügbar. Symbolische Karte bleibt aktiv.',{exact:true}).waitFor();
   assert.equal(await toggle.isChecked(),false);assert.equal(await canvas.count(),0);
   assert.equal(await stage.locator('.brain-anatomy').evaluate(el=>getComputedStyle(el).visibility),'visible');
   assert.deepEqual(await markers(),last);
   // Failed fetch never removes the symbolic SVG or graph.
   await page.route(url+'/brain-anatomy-vertices-v1.bin',r=>r.fulfill({status:404}));
   await toggle.click();
   await page.getByText('Anatomische Kontur nicht verfügbar. Symbolische Karte bleibt aktiv.',{exact:true}).waitFor();
   assert.equal(await toggle.isChecked(),false);assert.equal(await canvas.count(),0);
   await page.getByRole('button',{name:'In Testzone zoomen',exact:true}).click();
   await page.getByRole('heading',{name:'Zonenkarte: Testzone',exact:true}).waitFor();
   assert.equal(await toggle.isVisible(),false);assert.equal(await canvas.count(),0);
   assert.deepEqual(await page.evaluate(()=>window.reads),['binary_sensor.fixture_zone']);
   await page.close();
   console.log(width+': actual WebGL neutral surface, same geometry controls, SVG loss/fetch fallback and no additional scope requests');
  }
  const mini=await browser.newPage({viewport:{width:320,height:900}});
  await mini.goto(url+'/?mini');await mini.getByRole('heading',{name:'Karte aller Habituszonen'}).waitFor();
  assert.equal(await mini.getByRole('checkbox',{name:'Anatomische Kontur (neutrale Vorschau)'}).count(),0);
  assert.equal(await mini.locator('canvas.brain-anatomy-underlay').count(),0);
  await mini.close();
 }finally{await browser.close();server.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
