'use strict';
// Actual loaded Native/App mirror module and actual screenshot pixel geometry
// of isolated synthetic same-origin raster images. No HA/device/provider.
const assert=require('node:assert/strict'),path=require('node:path'),zlib=require('node:zlib');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const origin='https://media-artwork-ratio.fixture';
const crcTable=Array.from({length:256},(_,i)=>{let n=i;for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function png(width,height){
 const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=2;
 const bytes=Buffer.alloc(height*(1+3*width));for(let y=0;y<height;y++)for(let x=0;x<width;x++){const at=y*(1+3*width)+1+3*x;bytes[at]=220;bytes[at+1]=40;bytes[at+2]=40;}
 const chunk=(type,data)=>{const t=Buffer.from(type),payload=Buffer.concat([t,data]),size=Buffer.alloc(4),crc=Buffer.alloc(4);size.writeUInt32BE(data.length);let c=0xffffffff;
  for(const byte of payload)c=crcTable[(c^byte)&255]^(c>>>8);crc.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([size,payload,crc]);};
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(bytes)),chunk('IEND',Buffer.alloc(0))]);
}
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
try{
 for(const app of [false,true])for(const width of [320,1280]){
  const id=(app?'app':'native')+width;if(process.env.PS_MEDIA_ARTWORK_RATIO_CASE&&process.env.PS_MEDIA_ARTWORK_RATIO_CASE!==id)continue;
  const page=await browser.newPage({viewport:{width,height:720},deviceScaleFactor:1});
  const source=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/zone-media-detail-v1.js':'../custom_components/pilotsuite_single_action/zone_media_detail.js');
  const images=[],staticRequests=[],rejected=[];
  await page.route(origin+'/**',req=>{
   const url=new URL(req.request().url()),leaf=url.pathname;
   if(leaf==='/detail.js'){staticRequests.push(leaf);return req.fulfill({contentType:'text/javascript',path:source});}
   if(leaf==='/api/media_player_proxy/media_player.demo'&&['wide','tall'].includes(url.searchParams.get('cache'))){
    const type=url.searchParams.get('cache');images.push(type);
    return req.fulfill({contentType:'image/png',headers:{'cache-control':'no-store'},body:type==='wide'?png(160,90):png(90,160)});
   }
   if(leaf==='/'){staticRequests.push(leaf);return req.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{background:#fff;font:16px sans-serif}main{width:min(100%,240px);background:#fff}</style><main></main>'});}
   rejected.push(leaf);return req.abort();
  });
  await page.route(url=>url.origin!==origin&&url.protocol!=='data:',req=>{rejected.push('foreign origin');return req.abort();});await page.goto(origin+'/');
  await page.evaluate(async()=>{
   const {mountZoneMediaDetail}=await import('/detail.js'),entity='media_player.demo',anchor='binary_sensor.demo';
   window.calls=[];window.detail=mountZoneMediaDetail(document.querySelector('main'),{anchor,entity,onAction:async msg=>{calls.push(msg);return {submitted:true};}});
   window.data={anchor,entity,readable:true,name:'Player',revision:'r0',state:{entity_id:entity,state:'playing',attributes:{source:'Radio',media_title:'Same title',entity_picture:'/api/media_player_proxy/media_player.demo?cache=wide'}},capabilities:{pause:true}};
   detail.update(data);window.first=document.querySelector('img');window.oldPause=[...document.querySelectorAll('button')].find(el=>el.textContent==='Pause');
   window.visits=0;window.removals=0;window.observer=new MutationObserver(records=>{for(const r of records){for(const node of r.addedNodes)if(node.nodeName==='IMG')visits++;for(const node of r.removedNodes)if(node.nodeName==='IMG')removals++;}});
   observer.observe(document.querySelector('.ps-media-detail'),{childList:true});
  });
  const image=page.getByRole('img',{name:'Albumcover',exact:true});
  const waitImage=()=>page.waitForFunction(()=>document.querySelector('img')?.complete&&document.querySelector('img')?.naturalWidth>0);
  const proof=async(label,expectedRatio,expectedNatural,fitWidth)=>{
   await waitImage();
   const geometry=await image.evaluate(el=>{const box=el.getBoundingClientRect(),host=el.closest('main').getBoundingClientRect();
    return {natural:[el.naturalWidth,el.naturalHeight],width:box.width,height:box.height,host:host.width,fit:getComputedStyle(el).objectFit,left:box.left,right:box.right,hostRight:host.right};});
   const bytes=(await image.screenshot()).toString('base64');
   const pixels=await page.evaluate(async bytes=>{
    const source=new Image();source.src='data:image/png;base64,'+bytes;await source.decode();
    const canvas=document.createElement('canvas');canvas.width=source.naturalWidth;canvas.height=source.naturalHeight;
    const c=canvas.getContext('2d');c.drawImage(source,0,0);const data=c.getImageData(0,0,canvas.width,canvas.height).data;
    let left=canvas.width,right=-1,top=canvas.height,bottom=-1;
    for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){const a=4*(y*canvas.width+x);if(data[a]>180&&data[a+1]<80&&data[a+2]<80){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}}
    return {width:right-left+1,height:bottom-top+1,canvasWidth:canvas.width,canvasHeight:canvas.height};
   },bytes);
   console.log(id+' '+label+' actual raster '+JSON.stringify({geometry,pixels}));
   assert.deepEqual(geometry.natural,expectedNatural);assert(pixels.width>0&&pixels.height>0);
   assert(Math.abs(pixels.width/pixels.height-expectedRatio)<.045,'actual painted raster preserves its intrinsic aspect ratio');
   assert.equal(geometry.fit,'contain');assert(geometry.width<=fitWidth+.5&&geometry.height<=108.5&&geometry.right<=geometry.hostRight+.5);
   assert(pixels.width<=pixels.canvasWidth&&pixels.height<=pixels.canvasHeight);
  };
  await proof('landscape',160/90,[160,90],108);
  assert.deepEqual(images,['wide']);
  for(let i=1;i<=20;i++)assert.equal(await page.evaluate(i=>{data={...data,revision:'r'+i};detail.update(data);return document.querySelector('img')===first;},i),true);
  assert.deepEqual(await page.evaluate(()=>({adds:visits,removals,calls:calls.length})),{adds:0,removals:0,calls:0});assert.deepEqual(images,['wide']);
  await page.evaluate(()=>oldPause.click());assert.equal(await page.evaluate(()=>calls.length),0);
  await page.evaluate(()=>{document.querySelector('main').style.width='80px';});
  await proof('narrow-landscape',160/90,[160,90],80);assert.deepEqual(images,['wide']);assert.equal(await page.evaluate(()=>document.querySelector('img')===first),true);
  await page.evaluate(()=>{document.querySelector('main').style.width='min(100%,240px)';data={...data,state:{...data.state,attributes:{...data.state.attributes,entity_picture:'/api/media_player_proxy/media_player.demo?cache=tall'}}};detail.update(data);});
  assert.equal(await page.evaluate(()=>document.querySelector('img')===first),false);await proof('portrait',90/160,[90,160],108);
  assert.deepEqual(images,['wide','tall']);
  await page.evaluate(()=>detail.update({...data,readable:false}));assert.equal(await image.count(),0);
  await page.evaluate(()=>detail.destroy());assert.deepEqual(await page.evaluate(()=>calls),[]);
  assert.deepEqual(staticRequests.sort(),['/','/detail.js']);assert.deepEqual(rejected,[]);
  console.log((app?'App mirror':'Native')+width+': actual landscape/portrait raster aspect retained, constrained narrow frame, same image 20 revisions, two exact local proxy requests, zero extra command/network');
  await page.close();
 }
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
