/* Genuine isolated Core frontend + original label registry; no household or device command. */
'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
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
  const registry=entity=>page.evaluate(async entity=>{const h=document.querySelector('home-assistant').hass;
    const row=await h.callWS({type:'config/entity_registry/get',entity_id:entity});return {labels:row.labels.slice().sort(),area:row.area_id,state:h.states[entity].state};},entity);
  const labelsFor=entity=>registry(entity);
  const nav=host.getByRole('navigation',{name:'PilotSuite',exact:true});
  const branch=nav.locator('[data-ps-nav-branch="editor"]');
  const openBranch=async()=>{if(!await branch.evaluate(el=>el.open))await branch.locator('summary').click();};
  // Actual Recorder source is seeded by the disposable lab; add one more inert
  // sensor sample before opening the zone. No automatic history trigger button.
  child.stdin.write(JSON.stringify({operation:'native_workspace_reading',scope:'zone',value:'valid'})+'\n');
  await receive(row=>row.native_workspace_reading==='valid');
  for(const [width,index] of [[320,1],[1280,2]]){
   await page.setViewportSize({width,height:900});
   await nav.getByRole('button',{name:'Habitus-Zonen',exact:true}).click();
   await host.getByRole('button',{name:/^native presence 0(?:\s|$)/}).first().click();
   await host.getByRole('heading',{name:'native presence 0',exact:true}).waitFor();
   const graph=host.getByRole('button',{name:'Verlauf: Fixture zone temperature',exact:true});
   await graph.scrollIntoViewIfNeeded();await graph.locator('svg').waitFor({timeout:30000});
   assert(await graph.evaluate(el=>{const box=el.getBoundingClientRect();return box.left>=0&&box.right<=innerWidth;}));
   const candidate=data.native[index].light,before=await labelsFor(candidate);
   const target=await labelsFor(data.native[0].light);const tag='native_zone_00';
   assert(target.labels.includes(tag)&&!before.labels.includes(tag)&&before.state==='off');
   await openBranch();await branch.getByRole('button',{name:'Geräte verwalten',exact:true}).click();
   assert.equal(await host.getByRole('heading',{name:'Labels verwalten',exact:true}).count(),0);
   await host.getByRole('button',{name:'Geräte und Entitäten öffnen',exact:true}).click();
   const members=host.getByRole('region',{name:'Entitäten und Zonen-Tags',exact:true});await members.waitFor();
   assert.equal(await members.getByRole('combobox',{name:'Zuordnung zur Zone'}).inputValue(),'new');
   await members.getByRole('searchbox',{name:'Name oder Entitäts-ID'}).fill(candidate);
   const pick=members.getByRole('button',{name:new RegExp(candidate.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$')});
   await pick.click();await members.getByRole('button',{name:'Native Tag-Zuordnung prüfen'}).click();
   await members.getByRole('button',{name:'Hinzufügen vorbereiten'}).click();
   await members.getByText('Vorschau: '+candidate+' · direkten Tag '+tag+' hinzufügen. Andere Tags und Geräte-Zuordnungen bleiben erhalten.',{exact:true}).waitFor();
   assert.deepEqual(await labelsFor(candidate),before,'preview leaves original HA registry unchanged');
   await members.getByRole('button',{name:'Tag-Änderung in Home Assistant speichern'}).click();
   const confirmed=host.getByText('Native Tag-Zuordnung bestätigt. Mitgliederliste neu gelesen.',{exact:true});
   const interrupted=members.getByText('Speicherung nicht bestätigt. Bitte native Zuordnung erneut prüfen.',{exact:true});
   await confirmed.or(interrupted).waitFor();
   const after=await labelsFor(candidate);
   if(await interrupted.isVisible()){
    // The genuine HA frontend may deliver the registry update before the
    // save response. No prior proof survives; an explicit fresh inspect
    // confirms the native tag, then a deliberate selected-zone reload.
    assert.equal(await members.getByRole('button',{name:'Tag-Änderung in Home Assistant speichern'}).count(),0);
    await members.getByRole('button',{name:'Native Tag-Zuordnung prüfen'}).click();
    await members.getByText(candidate+' · '+tag+' ist zugeordnet.',{exact:true}).waitFor();
    await host.getByRole('button',{name:'Andere Zone auswählen',exact:true}).click();
    await host.locator('[data-ps-section="zone-editor-devices"]').getByRole('button',{name:/^native presence 0(?:\s|$)/}).click();await members.waitFor();
   }
   assert.deepEqual(after,{labels:[...before.labels,tag].sort(),area:before.area,state:before.state});
   await members.getByRole('combobox',{name:'Zuordnung zur Zone'}).selectOption('existing');
   await members.getByRole('searchbox',{name:'Name oder Entitäts-ID'}).fill(candidate);await pick.waitFor();
   await openBranch();await branch.getByRole('button',{name:'Labels verwalten',exact:true}).click();
   await host.getByRole('heading',{name:'Labels verwalten',exact:true}).waitFor();
   assert.equal(await host.getByRole('heading',{name:'Geräte und Entitäten',exact:true}).count(),0);
   await host.getByRole('button',{name:'Vorhandene HA-Labels lesen',exact:true}).click();
   await host.getByRole('searchbox',{name:'HA-Labels suchen'}).fill(tag);
   await host.getByRole('list',{name:'Vorhandene HA-Labels'}).getByText('Native Zone 00 · '+tag,{exact:true}).waitFor();
   assert.equal(route(),'/pilotsuite-zone');assert.equal(page.context().pages().length,1);
   console.log(`PASS genuine Core ${data.version} ${width}px: original label add preview/save/readback retains previous tags, location and state; distinct in-panel label registry; auto Recorder graph`);
  }
  child.stdin.write('{"operation":"native_light_audit"}\n');const audit=await receive(row=>'native_light_calls'in row);assert.equal(audit.native_light_calls,0);
  await page.close();
 }finally{if(browser)await browser.close();try{child.stdin.write('{"operation":"stop"}\n');child.stdin.end();}catch{}lines.close();child.kill();}
})().catch(err=>{console.error(err);process.exitCode=1;});
