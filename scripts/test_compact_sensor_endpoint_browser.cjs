'use strict';
// Actual shared renderer, independent of fetch/zone authority, at chart edge cases.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const packaged of [false,true])for(const width of [320,1280,1920,2560])for(const dark of [false,true]){
  const page=await browser.newPage({viewport:{width,height:820}}),root=path.join(__dirname,packaged?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  let requests=0;
  await page.route('http://endpoint.fixture/**',route=>{
   const file=new URL(route.request().url()).pathname;
   if(file==='/brain.js')return route.fulfill({contentType:'text/javascript',path:path.join(root,packaged?'brain-v7.js':'native_brain.js')});
   if(file==='/brain-scene-v5.js')return route.fulfill({contentType:'text/javascript',path:path.join(root,packaged?'brain-scene-v5.js':'shared_brain_scene.js')});
   if(file==='/')return route.fulfill({contentType:'text/html',body:`<style>article{max-width:304px;width:calc(100% - 24px);padding:4px;color:${dark?'#43E7FF':'#17617E'};--ps-brand-violet:${dark?'#D89AFF':'#6747AE'};--ps-accent-ink:${dark?'#0A152C':'#fff'};--card-background-color:${dark?'#111D37':'#fff'};--secondary-background-color:${dark?'#1A2946':'#E9EFF9'};background:var(--secondary-background-color)}svg{width:100%;height:auto;max-height:96px}</style><article></article>`});
   requests++;return route.abort();
  });
  await page.route(url=>url.hostname!=='endpoint.fixture',route=>{requests++;return route.abort();});
  await page.goto('http://endpoint.fixture/');
  const proof=await page.evaluate(async()=>{
   const {drawCompactSensorHistory:draw}=await import('/brain.js'),host=document.querySelector('article'),start=1000,end=2000;
   const tests=[];
   for(const [unit,value] of [['°C','21.5'],['%','45'],['lx','120'],['W','0'],['kWh','1.234'],['ppm','500'],['W','12.3456789012345'],['W','0.0000000123456789012345'],['abcdefghijklmno','1.234567890123e+15']]){
    const row=(s,lu,u=unit)=>({s,lu,a:{unit_of_measurement:u}});
    const model=draw(host,[row('10',start+1),row('unknown',start+2),row('999',start+3,'wrong'),row(value,end)],{unit,name:'Fixture'},start,end);
    const svg=host.querySelector('svg'),dot=svg.querySelector('[data-ps-history-end-point]'),label=svg.querySelector('[data-ps-history-end-label]'),box=svg.querySelector('[data-ps-history-end-balloon]'),b=box.getBBox(),t=label.getBBox();
    const last=svg.querySelector('path').getAttribute('d').trim().match(/M([\d.]+) ([\d.]+)$/);
    tests.push({unit,value,model,label:label.textContent,stamp:host.querySelector('.ps-inline-history-stamp').textContent,stampTime:new Date(end*1000).toLocaleString('de-DE',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}),points:svg.querySelectorAll('circle').length,
      inside: t.x>=b.x&&t.x+t.width<=b.x+b.width+1&&b.x+b.width<=240&&b.y>=0&&b.y+b.height<=65,
      adjacent:b.x>Number(dot.getAttribute('cx'))&&b.x-Number(dot.getAttribute('cx'))<=5,
      exact:dot.dataset.value===String(Number(value))&&dot.dataset.time==='2000'&&last&&Number(last[1])===Number(dot.getAttribute('cx'))&&Number(last[2])===Number(dot.getAttribute('cy')),
      bg:getComputedStyle(box).fill,fg:getComputedStyle(label).fill,point:getComputedStyle(dot).fill,curve:getComputedStyle(svg.querySelector('path')).stroke,other:getComputedStyle(svg.querySelector('circle:not([data-ps-history-end-point])')).fill});
   }
   const row=(s,lu,u='°C')=>({s,lu,a:{unit_of_measurement:u}});
   const trailing=draw(host,[row('21',1500),row('unknown',1900)],{unit:'°C',name:'Fixture'},start,end);
   const trailingPoint=host.querySelector('[data-ps-history-end-point]').dataset.time;
   const absent=draw(host,[row('unknown',1500),row('23',1900,'wrong')],{unit:'°C',name:'Fixture'},start,end);
   const noPlot=!host.querySelector('svg');
   const button=document.createElement('button'),plot=document.createElement('span'),external=document.createElement('span');external.hidden=true;external.id='outside-note';external.textContent='Externer Hinweis';button.setAttribute('aria-label','Verlauf: Fixture');button.setAttribute('aria-describedby',external.id);button.append(plot,external);host.replaceChildren(button);
   draw(plot,[row('21',1500),row('unknown',1900)],{unit:'°C',name:'Fixture'},start,end);
   const summary=button.querySelector('[data-ps-history-summary-note]'),summaryId=summary.id,linked=button.getAttribute('aria-describedby').split(' ').includes(summaryId),hidden=summary.hidden,summaryText=summary.textContent;
   draw(plot,[row('unknown',1500)],{unit:'°C',name:'Fixture'},start,end);
   return {tests,trailing,trailingPoint,absent:absent??null,noPlot,linked,hidden,summaryText,cleared:!button.querySelector('[data-ps-history-summary-note]')&&button.getAttribute('aria-describedby')===external.id};
  });
  for(const sample of proof.tests){assert.equal(sample.model.value,Number(sample.value));assert.equal(sample.points,2);assert(sample.inside,JSON.stringify(sample));assert(sample.adjacent);assert(sample.exact);assert(sample.label.includes(sample.unit));const num=Number(sample.value),abs=Math.abs(num),recorded=abs>=1e9||abs>0&&abs<.001?num.toExponential().replace('.',','):new Intl.NumberFormat('de-DE',{maximumSignificantDigits:15}).format(num);assert.equal(sample.stamp,'Letzte Aufzeichnung: '+recorded+' '+sample.unit+' · '+sample.stampTime);assert.equal(sample.bg,dark?'rgb(216, 154, 255)':'rgb(103, 71, 174)');assert.equal(sample.fg,dark?'rgb(10, 21, 44)':'rgb(255, 255, 255)');assert.equal(sample.point,sample.bg);assert.equal(sample.other,sample.curve);assert.notEqual(sample.curve,sample.point);}
  assert.equal(proof.trailing,null,'trailing unknown prevents live dedup');assert.equal(proof.trailingPoint,'1500');assert.equal(proof.absent,null);assert(proof.noPlot);assert(proof.linked&&proof.hidden&&proof.cleared);assert.match(proof.summaryText,/Eine passende Messwert-Aufzeichnung.*21 °C.*Weitere Aufzeichnungen im Zeitraum wurden nicht als passende Messwerte übernommen/);assert.equal(requests,0);
  console.log(`${packaged?'packaged App':'native'} ${width} ${dark?'dark':'light'}: exact final dot/balloon, unit, separated path, unknown gap, no clipping/network`);
  await page.close();
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
