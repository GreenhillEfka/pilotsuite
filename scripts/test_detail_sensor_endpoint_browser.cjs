'use strict';
// Actual renderer and exact source theme rules in a mounted synthetic shadow
// host. No product route, Home Assistant, provider, or physical device.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const origin='https://detail-endpoint.fixture';
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
try{
 for(const app of [false,true])for(const width of [320,1280]){
  const id=(app?'app':'native')+width;if(process.env.PS_DETAIL_ENDPOINT_CASE&&process.env.PS_DETAIL_ENDPOINT_CASE!==id)continue;
  const page=await browser.newPage({viewport:{width,height:820}});
  const root=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const zone=fs.readFileSync(path.join(root,app?'zone-v27.js':'zone.js'),'utf8');
  const themes=zone.match(/const PILOT_WORKSPACE_THEME=`([^`]+)`;/);assert(themes,'actual exact host theme source');
  const requests=[],rejected=[];
  await page.route(origin+'/**',req=>{
   const tail=new URL(req.request().url()).pathname;requests.push(tail);
   if(tail==='/brain.js')return req.fulfill({contentType:'text/javascript',path:path.join(root,app?'brain-v7.js':'native_brain.js')});
   if(tail==='/brain-scene-v5.js')return req.fulfill({contentType:'text/javascript',path:path.join(root,app?'brain-scene-v5.js':'shared_brain_scene.js')});
   if(tail==='/')return req.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;padding:12px;box-sizing:border-box;font:16px sans-serif}#shell{box-sizing:border-box;display:block;width:100%;max-width:720px}</style><div id="shell"></div>'});
   rejected.push(tail);return req.abort();
  });
  await page.route(url=>url.origin!==origin,req=>{rejected.push('foreign origin');return req.abort();});
  await page.goto(origin+'/');
  const proof=await page.evaluate(async css=>{
   const {drawNativeSensorHistory:draw}=await import('/brain.js'),shell=document.querySelector('#shell'),shadow=shell.attachShadow({mode:'open'}),style=document.createElement('style'),host=document.createElement('article');
   style.textContent=css+'article{box-sizing:border-box;padding:4px;color:var(--primary-text-color);background:var(--secondary-background-color)}svg{display:block;width:100%;height:auto}p{overflow-wrap:anywhere}';
   shell.dataset.psNativeTheme='light';shadow.append(style,host);
   const reading=(lu,s)=>({lu,s:String(s),a:{unit_of_measurement:'°C'}});
   draw(host,[reading(25,10.25),reading(40,'unavailable'),reading(55,10.75),reading(80,'unavailable')],{unit:'°C',name:'Fixture'},0,100,6);
   const svg=host.querySelector('svg'),dot=svg.querySelector('[data-ps-history-end-point]'),curve=svg.querySelector('path'),other=svg.querySelector('circle:not([data-ps-history-end-point])');
   const last=host.querySelector('.brain-history-last'),caption=host.querySelector('.brain-history-summary'),desc=svg.querySelector('desc'),box=dot.getBBox();
   const geometry=()=>({d:curve.getAttribute('d'),cx:dot.getAttribute('cx'),cy:dot.getAttribute('cy'),t:dot.dataset.time,value:dot.dataset.value,title:dot.querySelector('title').textContent,summary:last.querySelector('strong').textContent,when:last.querySelector('time').dateTime,description:desc.textContent,caption:caption.textContent});
   const original=geometry(),samples=[];
   for(const theme of ['light','dark','light']){
    shell.dataset.psNativeTheme=theme;await new Promise(resolve=>requestAnimationFrame(resolve));
    const s=getComputedStyle(dot),r=dot.getBoundingClientRect(),chart=svg.getBoundingClientRect(),h=host.getBoundingClientRect();
    samples.push({theme,marker:s.fill,rim:s.stroke,curve:getComputedStyle(curve).stroke,prior:getComputedStyle(other).fill,
     soft:getComputedStyle(host).backgroundColor,strokeWidth:s.strokeWidth,same:host.querySelector('svg')===svg&&svg.querySelector('[data-ps-history-end-point]')===dot&&dot.isConnected,
     exact:JSON.stringify(geometry())===JSON.stringify(original)&&original.d.endsWith('M'+original.cx+' '+original.cy+' '),
     over:dot.compareDocumentPosition(curve)&Node.DOCUMENT_POSITION_PRECEDING,
     visible:r.width>0&&r.height>0&&r.left>=chart.left-.5&&r.right<=chart.right+.5&&r.top>=chart.top-.5&&r.bottom<=chart.bottom+.5&&chart.left>=h.left-.5&&chart.right<=h.right+.5&&h.right<=innerWidth+.5,
     bbox:box.x>=0&&box.y>=0&&box.x+box.width<=320&&box.y+box.height<=130,points:svg.querySelectorAll('circle').length,endpoints:svg.querySelectorAll('[data-ps-history-end-point]').length,
     role:svg.getAttribute('role'),label:svg.getAttribute('aria-label')});
   }
   draw(host,[reading(25,'unavailable')],{unit:'°C',name:'Fixture'},0,100,6);
   const empty=!host.querySelector('svg')&&/Keine Messwerte/.test(host.textContent);
   draw(host,[{lu:25,s:'on',a:{device_class:'motion'}},{lu:55,s:'off',a:{device_class:'motion'}}],{binaryClass:'motion',name:'Fixture'},0,100,6);
   const binary=[...host.querySelectorAll('circle')].map(el=>[el.dataset.time,el.dataset.state,el.hasAttribute('data-ps-history-end-point')]);
   return {original,samples,empty,binary};
  },themes[1]);
  assert.equal(proof.original.t,'55');assert.equal(proof.original.value,'10.75');assert.equal(proof.original.summary,'10,75 °C');assert.equal(proof.original.when,new Date(55000).toISOString());
  assert.equal((proof.original.d.match(/M/g)||[]).length,2);assert.match(proof.original.title,/10,75 °C$/);assert.match(proof.original.description,/2 passende Messwert-Aufzeichnungen/);assert.match(proof.original.caption,/fehlende Werte bleiben offen/);
  for(const row of proof.samples){
   const dark=row.theme==='dark';assert.equal(row.marker,dark?'rgb(216, 154, 255)':'rgb(103, 71, 174)');assert.equal(row.rim,dark?'rgb(26, 41, 70)':'rgb(233, 239, 249)');assert.equal(row.rim,row.soft);
   assert.equal(row.curve,'rgb(41, 148, 135)');assert.equal(row.prior,dark?'rgb(246, 248, 255)':'rgb(22, 34, 56)');assert.notEqual(row.marker,row.curve);assert.notEqual(row.marker,row.prior);
   assert.equal(row.strokeWidth,'1.3px');assert(row.same&&row.exact&&row.over&&row.visible&&row.bbox,JSON.stringify(row));assert.equal(row.points,2);assert.equal(row.endpoints,1);assert.equal(row.role,'img');assert.match(row.label,/Fixture · Verlauf/);
  }
  assert(proof.empty);assert.deepEqual(proof.binary,[['25','on',false],['55','off',false]]);
  assert.deepEqual(requests.sort(),['/','/brain-scene-v5.js','/brain.js']);assert.deepEqual(rejected,[]);
  console.log((app?'App mirror':'Native')+width+': mounted light/dark/light exact numeric last-recorded marker above unchanged gap/curve, actual theme fill/rim, contained geometry, unchanged summary, binary unaffected, zero extra network');
  await page.close();
 }
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
