'use strict';
// Actual production App and native panel, synthetic HA only. No provider or writes.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {once}=require('node:events');
const fs=require('node:fs/promises');
const path=require('node:path');
const {tmpdir}=require('node:os');
const {chromium,webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const root=path.resolve(__dirname,'..');
const output=process.env.PILOTSUITE_SCREENSHOTS;
const palette={light:['#f3f6fb','#fff','#17617e','#6747ae','#135b49','#d8f2e7','#e2f3f8'],dark:['#0a152c','#111d37','#43e7ff','#d89aff','#a4ebd0','#224536','#173b52']};
const names=['--ps-bg','--ps-panel','--ps-accent','--ps-brand-violet','--ps-status-active','--ps-status-active-bg','--ps-tint'];
const colorValues=(el,n)=>n.map(k=>getComputedStyle(el).getPropertyValue(k).trim().toLowerCase());
async function snapshot(page,label){
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${label} overflow`);
 if(output)await page.screenshot({path:path.join(output,`${label}.png`),fullPage:true});
}
(async()=>{
 const dir=await fs.mkdtemp(path.join(tmpdir(),'ps-premium-theme-'));
 if(output)await fs.mkdir(output,{recursive:true});
 const child=spawn(process.env.PYTHON||'python',['scripts/r3_recorder_settings_browser_fixture.py',dir],{cwd:root,env:{...process.env,PILOTSUITE_TEST_UNWIRED_RECORDER:'1',PYTHONDONTWRITEBYTECODE:'1',PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const exit=once(child,'close');const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
 let browser,terminal;
 try{
  const {value}=await lines.next(),{url}=JSON.parse(value),origin=new URL(url).origin;
  browser=process.env.PILOTSUITE_BROWSER_ENGINE==='webkit'?await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH}):await chromium.launch({executablePath:process.env.PILOTSUITE_CHROMIUM_PATH,args:['--no-sandbox']});
  for(const width of [320,1280])for(const mode of ['light','dark']){
   const page=await browser.newPage({viewport:{width,height:900},colorScheme:mode==='light'?'dark':'light',reducedMotion:'reduce'});
   const outside=[];await page.route('**/*',r=>{if(new URL(r.request().url()).origin!==origin||r.request().method()!=='GET'){outside.push(r.request().url());return r.abort()}return r.continue()});
   await page.addInitScript(theme=>localStorage.setItem('pilotsuite.workspace.v1',JSON.stringify({theme})),mode);
   await page.goto(url);await page.locator('body.ps-workspace-ready').waitFor();
   await page.waitForFunction(theme=>document.documentElement.dataset.psTheme===theme,mode);
   assert.deepEqual(await page.locator('html').evaluate(colorValues,names),palette[mode]);
   assert.equal(await page.locator('.ps-brand small').textContent(),'Beyond Smart Home');
   await snapshot(page,`app-${mode}-${width}`);
   await page.goto(new URL('chat#styx-settings',url).href);
   await page.getByRole('region',{name:'Hermes Agent (lokal) · OpenAI-kompatibel'}).waitFor();
   assert.deepEqual(await page.locator('html').evaluate(colorValues,names),palette[mode]);
   await snapshot(page,`styx-${mode}-${width}`);assert.deepEqual(outside,[]);await page.close();
   const native=await browser.newPage({viewport:{width,height:900},colorScheme:mode==='light'?'dark':'light',reducedMotion:'reduce'});
   await native.route('**/*',r=>r.abort());await native.setContent('<ps-zone-action></ps-zone-action>');
   await native.addScriptTag({path:path.join(root,'custom_components/pilotsuite_single_action/zone.js')});
   await native.locator('ps-zone-action').evaluate((host,mode)=>{
    const connection=Object.assign(new EventTarget(),{connected:true});window.nativeCalls=[];
    host.call=async(operation,args)=>{nativeCalls.push({operation,args});if(operation==='workspace')return {zones:[{anchor:'binary_sensor.demo',name:'Arbeitsbereich',presence:'on'},{anchor:'binary_sensor.other',name:'Außenbereich',presence:'off'}]};throw Error(operation);};
    host.hass={user:{id:'fixture',is_admin:true},config:{},themes:{darkMode:mode==='dark'},connection,states:{'binary_sensor.demo':{entity_id:'binary_sensor.demo',state:'on',attributes:{}},'binary_sensor.other':{entity_id:'binary_sensor.other',state:'off',attributes:{}}},panels:{}};
   },mode);
   await native.getByText('Arbeitsbereich',{exact:true}).waitFor();
   const host=native.locator('ps-zone-action');assert.deepEqual(await host.evaluate(colorValues,names),palette[mode]);
   assert.equal(await host.evaluate(el=>getComputedStyle(el).getPropertyValue('--ps-accent-soft').trim().toLowerCase()),palette[mode][6]);
   assert(await native.locator('.ps-zone-open').first().evaluate(el=>el.getBoundingClientRect().height>=44));
   const present=native.locator('.ps-zone-presence[data-state="on"]').first();
   assert.equal(await present.textContent(),'Anwesend');
   assert(await present.evaluate(el=>{
    const word=el.ownerDocument.createRange();word.selectNodeContents(el);
    const lines=[...word.getClientRects()].filter(rect=>rect.width>0);
    return lines.length===1&&lines[0].right<=el.getBoundingClientRect().right;
   }),'Anwesend remains an unsplit single-line label');

   assert(await native.evaluate(()=>nativeCalls.every(x=>x.operation==='workspace')));
   await native.evaluate(()=>{document.body.style.backgroundColor=getComputedStyle(document.querySelector('ps-zone-action')).getPropertyValue('--ps-bg')});
   await snapshot(native,`native-${mode}-${width}`);
   // Theme is genuinely HA-controlled on native host, with no view reset.
   await host.evaluate(el=>{el.hass={...el.ha,themes:{darkMode:!el.ha.themes.darkMode}}});
   assert.deepEqual(await host.evaluate(colorValues,names),palette[mode==='light'?'dark':'light']);
   await native.close();console.log(`${width} ${mode}: actual App & native theme, explicit preference, scope-only, zero horizontal overflow`);
  }
 }finally{await browser?.close();child.stdin.end();const kill=setTimeout(()=>child.kill('SIGKILL'),3000);try{terminal=await exit}finally{clearTimeout(kill);await fs.rm(dir,{recursive:true,force:true})}}
 assert.deepEqual(terminal,[0,null]);
 console.log('RETAINED_OWNER_COMPLETE premium-theme');
})().catch(err=>{console.error(err);process.exitCode=1;});
