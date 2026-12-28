/* Genuine Core Full-Brain presence: actual state feed and WebGL range/tint; no household or device command. */
'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const root=path.join(__dirname,'../custom_components/pilotsuite_single_action');
const segments=JSON.parse(fs.readFileSync(path.join(root,'brain-anatomy-segments-v1.json'),'utf8'));
// All thirteen admitted zones select the reviewed closed R48 atlas, not the
// legacy surface ranges (which included an additional neutral remainder).
const atlasRanges=JSON.parse(fs.readFileSync(path.join(root,'brain-volume-r48-v1-overview.ranges.json'),'utf8'));
const atlasCounts=[19458,18576,17979,11625,7701,17436,11037,18900,20205,10701,22827,9189,19296];
let atlasStart=0;
assert.deepEqual(atlasRanges,atlasCounts.map((count,slot)=>{
 const start=atlasStart;atlasStart+=count;return {slot,kind:'exterior',other:null,start,count};
}));
assert.equal(atlasStart,204930);
const selectedCounts=[42438,40326,38016,37656,42480,40104,43596,42366,44952,34950,44058,36102,45006];
const overviewDraws=atlasRanges.map(row=>[row.start*2,row.count,4,5123]);
const checkOverview=(entries,context)=>{
 assert(entries.length>=13&&entries.length%13===0,'complete R48 exterior frames');
 for(let i=0;i<entries.length;i+=13){
  const frame=entries.slice(i,i+13);
  assert(frame.every(row=>row.context===context),'same Full WebGL context');
  assert.deepEqual(frame.map(row=>[row.offset,row.count,row.mode,row.type]),overviewDraws);
 }
};
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
const same=(a,b)=>a?.length===b.length&&a.every((v,i)=>Math.abs(v-b[i])<1e-6);
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
(async()=>{
 const child=spawn(process.env.HA_PROTOCOL_PYTHON,[path.join(__dirname,'disposable_ha_fixture.py'),'--native-browser','--native-sidebar'],{stdio:['pipe','pipe','inherit']});
 let browser;
 const lines=readline.createInterface({input:child.stdout});
 const messages=[];let waiter=null;
 lines.on('line',line=>{if(!line.startsWith('PILOTSUITE_PROTOCOL:'))return;const payload=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));if(waiter&&waiter.predicate(payload)){const cb=waiter;waiter=null;clearTimeout(cb.timer);cb.resolve(payload);}else messages.push(payload);});
 const receive=(predicate,timeout=10000)=>new Promise((resolve,reject)=>{
  const index=messages.findIndex(predicate);if(index>=0){resolve(messages.splice(index,1)[0]);return;}
  assert.equal(waiter,null);const timer=setTimeout(()=>{waiter=null;reject(Error('Disposable fixture response timeout'));},timeout);waiter={predicate,resolve,timer};
 });
 try{
  const data=await receive(row=>typeof row.port==='number',150000);assert(data.version.startsWith('2026.12.'));
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const origin='http://127.0.0.1:'+data.port;
  const page=await browser.newPage({viewport:{width:1280,height:900},locale:'en-US'});page.setDefaultTimeout(20000);
  const scopedReads=[],serviceWrites=[];page.on('websocket',socket=>socket.on('framesent',frame=>{
   if(typeof frame.payload!=='string')return;const row=JSON.parse(frame.payload);
   if(typeof row.type==='string'&&row.type.startsWith('pilotsuite_single_action/'))scopedReads.push(row.type);
   if(row.type==='call_service')serviceWrites.push(row.domain+'.'+row.service);
  }));
  await page.addInitScript(()=>{
   const contexts=new WeakMap();let next=0;window.pulseDraws=[];
   const draw=WebGLRenderingContext.prototype.drawElements,uniform=WebGLRenderingContext.prototype.uniform3f;
   const flag=WebGLRenderingContext.prototype.uniform1i;
   WebGLRenderingContext.prototype.uniform1i=function(location,value){
    if(this.canvas.classList.contains('brain-anatomy-underlay'))this.lastPresence=value;
    return flag.call(this,location,value);
   };
   WebGLRenderingContext.prototype.uniform3f=function(location,...values){
    if(this.canvas.classList.contains('brain-anatomy-underlay'))this.lastTint=values;
    return uniform.call(this,location,...values);
   };
   WebGLRenderingContext.prototype.drawElements=function(mode,count,type,offset){
    if(this.canvas.classList.contains('brain-anatomy-underlay')){if(!contexts.has(this))contexts.set(this,++next);
     window.pulseDraws.push({context:contexts.get(this),count,offset,mode,type,tint:this.lastTint,present:this.lastPresence,at:performance.now()});
     if(window.pulseDraws.length>5000)window.pulseDraws.shift();}
    return draw.call(this,mode,count,type,offset);
   };
  });
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.goto(origin+'/profile/general');
  await page.locator('input[name="username"]').fill(data.browser.username);
  await page.locator('input[name="password"]').fill(data.browser.password);
  const submitted=page.waitForResponse(response=>response.request().method()==='POST'&&/^\/auth\/login_flow\/[A-Za-z0-9]+$/.test(new URL(response.url()).pathname));
  await page.getByRole('button',{name:/^(log in|sign in)$/i}).click();
  assert.equal((await (await submitted).json()).type,'create_entry');
  await page.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true,null,{timeout:60000});
  const entry=page.locator('ha-sidebar a[href="/pilotsuite-zone"]');await entry.waitFor();assert.equal(await entry.count(),1);
  await entry.click();const host=page.locator('ps-zone-action').first();
  await host.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor({timeout:60000});
  const route=()=>new URL(page.url()).pathname;
  const nav=host.getByRole('navigation',{name:'PilotSuite',exact:true});
  // The host's sandbox cannot start analytics multicast; explicitly complete the
  // genuine Core singleton in the isolated lab, without exposing its UUID.
  child.stdin.write('{"operation":"native_visual_cache_ready"}\n');
  await receive(row=>row.native_visual_cache_ready===true);
  const setPresence=async value=>{child.stdin.write(JSON.stringify({operation:'native_workspace_presence',value})+'\n');
   await receive(row=>row.native_workspace_presence===value);};
  const clearDraws=()=>page.evaluate(()=>{window.pulseDraws=[];});
  const draws=()=>page.evaluate(()=>window.pulseDraws);
  for(const width of [320,1280]){
   await page.setViewportSize({width,height:900});await page.emulateMedia({reducedMotion:'no-preference'});
   child.stdin.write('{"operation":"native_visual_presence_baseline"}\n');await receive(row=>row.native_visual_presence_baseline===true);
   const ws=await page.evaluate(()=>document.querySelector('home-assistant').hass.callWS({type:'pilotsuite_single_action/workspace'}));
   assert.match(ws.visual_instance_id,/^[0-9a-f]{64}$/);const row=ws.zones.find(row=>row.anchor===data.native[0].anchor);
   assert.match(row.visual_id,/^registry:[0-9a-f]{32}$/);
   await clearDraws();await nav.getByRole('button',{name:'3D-Brain',exact:true}).click();
   await host.getByText(/Anatomische Zonenfarben aus bestätigter Browser-Zuordnung/).waitFor({timeout:30000});
   await host.getByText(/Kräftigere Farbe = Anwesenheit gemeldet\./).waitFor();
   const stage=host.locator('.brain-figure'),canvas=stage.locator('canvas.brain-anatomy-underlay');assert(await canvas.isVisible());
   const marker=stage.locator('button[data-brain-key="'+row.anchor+'"]');
   const presence=async value=>{await setPresence(value);const expected=['restored','assumed','unknown'].includes(value)?'unknown':value;
    await marker.locator('xpath=self::*[@data-zone-presence="'+expected+'"]').waitFor({state:'attached'});};
   const record=await page.evaluate(instance=>{const actor=document.querySelector('home-assistant').hass.user.id;
    return JSON.parse(localStorage.getItem('pilotsuite.brain-anatomy-slots.v1:'+actor+':'+instance));},ws.visual_instance_id);
   const slot=record.assignments.find(([id])=>id===row.visual_id)[1];assert(Number.isInteger(slot)&&slot>=0&&slot<13);
   const offset=atlasRanges[slot].start*2,base=rgb(segments[slot].color);
   const slotDraw=entries=>entries.filter(entry=>entry.offset===offset);
   const palette=new Map(atlasRanges.map(range=>[range.start*2,rgb(segments[range.slot].color)]));
   await page.waitForTimeout(250);const initial=await draws(),fullContext=initial.at(-1)?.context;
   assert(Number.isInteger(fullContext));const frames=initial.filter(entry=>entry.context===fullContext);
   checkOverview(frames,fullContext);const snapshot=frames.slice(-13);
   assert.equal(slotDraw(snapshot).length,1);assert(same(slotDraw(snapshot)[0].tint,base));
   assert(snapshot.every(entry=>entry.present===0&&same(entry.tint,palette.get(entry.offset))),'every exterior slot starts with its exact inactive color');
   const exactFill=await stage.locator('[data-zone-volume="'+row.anchor+'"]').getAttribute('fill');assert.equal(exactFill,segments[slot].color);
   const allOff=await stage.locator('button[data-zone-presence]').evaluateAll(nodes=>nodes.map(node=>node.dataset.zonePresence));
   assert.equal(allOff.length,13);assert(allOff.every(value=>value==='off'));
   const historical=await page.evaluate(()=>document.querySelector('home-assistant').hass.states['automation.pilot_native_brain_fixture']);
   assert.equal(historical.state,'on');assert(historical.attributes.last_triggered,'existing historical trace must not imply current pulse');
   await clearDraws();await page.waitForTimeout(500);assert.deepEqual(await draws(),[],'all inactive stays static even with enabled previously executed automation');
   const readCount=scopedReads.length;
   const present=base.map(value=>value-.18*(Math.max(...base)-value));
   const expectPresence=async()=>{
    await clearDraws();await presence('on');await page.waitForTimeout(250);
    const paints=await draws(),active=slotDraw(paints);checkOverview(paints,fullContext);
    assert(active.length>0&&active.every(entry=>entry.context===fullContext&&entry.present===1&&same(entry.tint,present)),'steady presence on the mapped slot');
    assert(paints.filter(entry=>entry.offset!==offset).every(entry=>entry.present===0&&same(entry.tint,palette.get(entry.offset))),'no other anatomical range changes tint');
    assert.equal(await marker.getAttribute('aria-description'),'Anwesend');
    await clearDraws();await page.waitForTimeout(950);assert.deepEqual(await draws(),[],'steady presence needs no continuing draws');
   };
   await expectPresence();
   await page.emulateMedia({reducedMotion:'reduce'});await page.waitForTimeout(250);
   const still=slotDraw(await draws()).at(-1);assert(still.present===1&&same(still.tint,present),'reduced motion keeps the same presence cue');
   await clearDraws();await page.waitForTimeout(450);assert.deepEqual(await draws(),[]);
   await page.emulateMedia({reducedMotion:'no-preference'});await page.waitForTimeout(140);
   for(const value of ['restored','assumed','unknown','off']){await presence(value);await page.waitForTimeout(220);
    const last=slotDraw(await draws()).at(-1);if(value==='restored')assert(last,'withdraw the previous highlight');
    if(last)assert(last.present===0&&same(last.tint,base),`${value} must be neutral/inactive`);
    assert.equal(await marker.getAttribute('aria-description'),value==='off'?'Nicht anwesend':'Anwesenheit unbekannt');
    await clearDraws();await page.waitForTimeout(400);assert.deepEqual(await draws(),[],`${value} must not animate`);}
   await expectPresence();
   assert.equal(scopedReads.length,readCount,'presence updates must not add HA reads');
   await nav.getByRole('button',{name:'Habitus-Zonen',exact:true}).click();
   await host.locator('[data-ps-zone-overview], [data-ps-mini-brain]').first().waitFor();
   const overview=host.locator('[data-ps-zone-overview]');if(await overview.count())await overview.getByRole('button',{name:/^native presence 0(?:\s|$)/}).click();
   const mini=host.locator('[data-ps-mini-brain]');await mini.getByText(/Dieselbe anatomische Zone/).waitFor({timeout:30000});
   assert(await mini.evaluate(el=>el.open));assert(await mini.locator('canvas.brain-anatomy-underlay').isVisible());
   assert.equal(await mini.locator('.brain-overview-swatch[data-zone-key="'+row.anchor+'"] circle').getAttribute('fill'),exactFill);
   await page.waitForTimeout(300);const miniDraw=(await draws()).at(-1);assert.notEqual(miniDraw.context,fullContext);
   const miniFrames=(await draws()).filter(entry=>entry.context===miniDraw.context);
   const firstOccupied=miniFrames.findIndex(entry=>entry.present===1);
   assert(firstOccupied>=0&&miniFrames.every((entry,index)=>entry.offset===0&&entry.count===selectedCounts[slot]&&entry.mode===4&&entry.type===5123&&
     entry.present===(index<firstOccupied?0:1)&&same(entry.tint,index<firstOccupied?base:present)),
    'Mini paints the same occupied closed R48 volume (all exterior and interface triangles), only neutral before ready, static');
   await clearDraws();await page.waitForTimeout(600);assert.deepEqual(await draws(),[],'retired Full and stable Mini have no animation work');
   assert.equal(route(),'/pilotsuite-zone');assert.equal(page.context().pages().length,1);
   console.log(`PASS genuine Core ${data.version} ${width}px: steady exact presence tint, restored/assumed/unknown/off and historical static, reduced-motion static, bounded draws and disposal; Mini same slot static; zero extra reads`);
  }
  assert.deepEqual(serviceWrites,[],'no service commands during actual navigation');
  child.stdin.write('{"operation":"native_light_audit"}\n');const audit=await receive(row=>'native_light_calls'in row);assert.equal(audit.native_light_calls,0);
  await page.close();
 }finally{if(browser)await browser.close();try{child.stdin.write('{"operation":"stop"}\n');child.stdin.end();}catch{}lines.close();child.kill();}
})().catch(err=>{console.error(err);process.exitCode=1;});
