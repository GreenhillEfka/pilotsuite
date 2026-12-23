'use strict';
// Actual shared renderer: measure proof-row enumeration, not wall-clock timing.
const assert=require('node:assert/strict'),path=require('node:path'),crypto=require('node:crypto');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});try{
 for(const width of [320,1280])for(const app of [false,true]){
  const page=await browser.newPage({viewport:{width,height:900}});const errors=[];page.on('pageerror',err=>errors.push(err.message));
  const source=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/brain-scene-v5.js':'../custom_components/pilotsuite_single_action/shared_brain_scene.js');
  await page.route('http://proof-index.fixture/**',r=>new URL(r.request().url()).pathname==='/scene.js'?r.fulfill({contentType:'text/javascript',path:source}):
   r.fulfill({contentType:'text/html',body:'<style>body{margin:0}.brain-figure{height:400px;position:relative}.brain-drawing{width:100%;height:100%;position:absolute}.regions button{position:absolute}</style><main><div class="brain-figure"><svg class="brain-drawing"><g class="brain-objects"></g></svg><div class="regions"></div></div><nav class="brain-camera"></nav></main>'}));
  await page.route(url=>url.hostname!=='proof-index.fixture',r=>r.abort());await page.goto('http://proof-index.fixture/');
  const report=await page.evaluate(async()=>{
   const {BrainScene}=await import('/scene.js');const stage=document.querySelector('.brain-figure'),regions=stage.querySelector('.regions');
   for(let i=0;i<48;i++){const button=document.createElement('button');button.dataset.brainKey='node:'+i;button.dataset.nodeType=['input','condition','rule','branch','helper','output','device'][i%7];regions.append(button);}
   const scene=new BrainScene(document.querySelector('main'),regions,()=>{throw Error('map failure');});
   scene.setScope(null,true,false);
   const links=Array.from({length:48},(_,i)=>[[`node:${i}`,`node:${(i+1)%48}`],[`node:${i}`,`node:${(i+7)%48}`]]).flat();
   let visits=0;const tracked=rows=>{
    rows.some=function(fn,ctx){return Array.prototype.some.call(this,(...args)=>{visits++;return fn.apply(ctx,args);});};
    rows[Symbol.iterator]=function*(){for(let i=0;i<this.length;i++){visits++;yield this[i];}};return rows;
   };
   const fields={pairs:links.filter((_,i)=>i%5===0),resolved:links.filter((_,i)=>i%7===0),activeTimers:links.filter((_,i)=>i%11===0),running:links.filter((_,i)=>i%3===0),configuration:links.filter((_,i)=>i%13===0),focused:links.filter((_,i)=>i%17===0)};
   const proof=Object.fromEntries(Object.entries(fields).map(([key,rows])=>[key,tracked([...rows])])) ;proof.live=true;
   scene.setSemanticGraph(links,proof);scene.setManualEdges([links[2],links[5]]);visits=0;
   const geometry=()=>[...scene.graphEdges.children].map(path=>[path.getAttribute('class'),path.getAttribute('opacity'),path.getAttribute('data-step-focus'),path.getAttribute('style'),path.getAttribute('d')]);
   const initial=geometry();for(let i=0;i<10;i++){scene.camera.yaw+=3;scene.draw();}
   const final=geometry(),count=visits,proofRows=Object.values(fields).reduce((n,rows)=>n+rows.length,0);
   // Mutate same proof array in place and verify next frame reflects changed styling.
   proof.running.splice(0);scene.draw();const revoked=[...scene.graphEdges.children].filter(p=>p.classList.contains('brain-running-path')).length;
   scene.destroy();return {count,proofRows,initial,final,revoked};
  });
  assert.equal(report.initial.length,96);assert.equal(report.final.length,96);assert.equal(report.revoked,0);
  assert.notDeepEqual(report.initial.map(r=>r[4]),report.final.map(r=>r[4]));assert.deepEqual(errors,[]);
  const hash=crypto.createHash('sha256').update(JSON.stringify([report.initial,report.final])).digest('hex');
  assert.equal(report.count,report.proofRows*10,'each proof row is indexed once per frame');
  assert.equal(report.count,890);
  // Compare exact visual classification and ordering independently of platform
  // floating-point geometry. The original host's full geometry is optionally
  // compared byte-for-byte; the local before/after benchmark does this too.
  const expected=Array.from({length:96},(_,i)=>{
   const verified=i%5===0,resolved=i%7===0,timer=i%11===0,running=i%3===0,association=i%13===0,focused=i%17===0;
   const active=running||timer||verified||resolved;
   return {rank:running?4:timer?3:verified?2:resolved?1:0,attributes:[association?'brain-rule-association':running?'brain-running-path':timer?'brain-timer-active':verified?'brain-verified-edge brain-verified-live':resolved?'brain-resolved-target':'brain-configured-edge',focused?null:active?'.65':'.24',focused?'selected':'other',focused?String(active?4:3):null]};
  }).sort((a,b)=>a.rank-b.rank).map(row=>row.attributes);
  function style(rows){return rows.map(([cls,opacity,focus,stroke])=>[cls,opacity,focus,stroke?.match(/stroke-width:\s*(\d+)/)?.[1]??null]);}
  assert.deepEqual(style(report.initial),expected);assert.deepEqual(style(report.final),expected);
  if(process.env.PILOTSUITE_VERIFY_LOCAL_PROOF_GEOMETRY==='1')assert.equal(hash,width===320?'e92e3b7b170bbf7600c8de5b874092ca3a98f0a308638cb79f3f7f6e841994e6':'17e6c5b0421c171c404525b69703d706a8b248237434f8c5cbb357e9bcd7613b','baseline exact SVG style/opacity/geometry retained');
  console.log(`${app?'App':'Native'} ${width}: ${report.count} proof-row visits over10 exact orbit frames (${report.proofRows} proof rows/frame), visual hash ${hash}`);
  await page.close();
 }
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
