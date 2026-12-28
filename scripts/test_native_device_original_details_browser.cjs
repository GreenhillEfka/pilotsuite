'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:860}});
   page.setDefaultTimeout(7500);
   const routes=[];
   await page.route('**/*',route=>{routes.push(route.request().url());return route.abort();});
   await page.setContent('<ps-zone-action></ps-zone-action>');
   await page.addScriptTag({path:path.join(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
   await page.locator('ps-zone-action').evaluate(host=>{
    const anchor='binary_sensor.test_zone';
    const thermostat='climate.fixture',vacuum='vacuum.fixture',speaker='media_player.mapped',coordinator='media_player.neighbor';
    const toggle='switch.soundcloud';
    const state=(entity_id,value,attributes={})=>({entity_id,state:value,attributes,last_changed:'fixture'});
    const groups=[coordinator,speaker];
    const states={
     [thermostat]:state(thermostat,'heat',{friendly_name:'Test-Thermostat',temperature:21,supported_features:1}),
     [vacuum]:state(vacuum,'docked',{friendly_name:'Test-Sauger'}),
     [speaker]:state(speaker,'playing',{friendly_name:'Zonen-Sonos',group_members:groups,media_title:'Aktueller Titel'}),
     [coordinator]:state(coordinator,'playing',{friendly_name:'Nachbarlautsprecher',group_members:groups}),
     [toggle]:state(toggle,'off')
    };
    window.fixture={calls:[],originals:[],requestsAtMount:0};
    host.ha={user:{id:'fixture'},config:{unit_system:{temperature:'°C'}},states:{...states}};host.anchor=anchor;
    host.offline=false;host.workspace=true;
    host.call=async(command,body)=>{
     fixture.calls.push({command,body});
     if(command==='vacuum')return {status:'submitted'};
     if(command==='zone_buttons'){
      if(!body.kind)return {actions:['soundcloud'],soundcloud:{entity:toggle,player:speaker,shared:true}};
      if(body.proof)return {status:'submitted'};
      return {proof:'fixture',media_scope:{playing:true,shared:true,group_reported:2}};
     }
     throw Error(command);
    };
    document.addEventListener('hass-more-info',event=>fixture.originals.push({
     entity:event.detail.entityId,source:event.composedPath()[0].getAttribute('aria-label')
    }));
    fixture.update=(entity,variant)=>{
     const next={...host.ha.states};
     if(variant==='hidden')delete next[entity];
     else if(variant==='renamed')next[entity]={...states[entity],attributes:{...states[entity].attributes,friendly_name:'Sonos im Raum'}};
     else if(variant==='restored')next[entity]={...states[entity],attributes:{...states[entity].attributes,restored:true}};
     else if(variant==='unavailable')next[entity]={...states[entity],state:'unavailable'};
     else if(['dual','range','invalid','dual_assumed'].includes(variant))next[entity]=state(entity,'heat_cool',{
      current_temperature:20.5,temperature:variant==='range'?null:21,supported_features:variant==='range'?2:3,
      target_temp_low:18,target_temp_high:variant==='invalid'?17:24,hvac_action:'idle',assumed_state:variant==='dual_assumed'});

     else next[entity]=states[entity];
     host.ha.states=next;
     host.shadowRoot.querySelector('[data-ps-climate-card]').syncState(next);
     host.shadowRoot.querySelector('[data-ps-vacuum-card]').syncState(next);
     host.shadowRoot.querySelector('[data-ps-soundcloud]').syncState(next);
    };
    fixture.advance=()=>host.seq++;
    host.draw('Meine Testzone','');
    host.mountThermostat(anchor,{entity:thermostat,name:'Test-Thermostat',revision:'r1'},host.seq,host.shadowRoot);
    host.mountVacuum(anchor,{entity:vacuum,name:'Test-Sauger',revision:'r1',actions:['start']},host.seq);
    const quick=document.createElement('div'),media=document.createElement('div');
    host.shadowRoot.append(quick,media);
    void host.mountZoneDashboardButtons(anchor,quick,host.seq,null,media);
   });
   const vacuumCard=page.locator('[data-ps-vacuum-card]'),mediaCard=page.locator('[data-ps-soundcloud]');
   const vacuum=vacuumCard.getByRole('button',{name:'Details in Home Assistant: Test-Sauger',exact:true});
   const sonos=mediaCard.getByRole('button',{name:'Details in Home Assistant: Zonen-Sonos',exact:true});
   const thermostat=page.locator('[data-ps-climate-card]').getByRole('button',{name:'Details in Home Assistant: Test-Thermostat',exact:true});
   await thermostat.waitFor();await vacuum.waitFor();await sonos.waitFor();
   for(const button of [thermostat,vacuum,sonos]){
    assert.equal(await button.textContent(),'Details in Home Assistant');
    const rect=await button.boundingBox();
    assert.ok(rect.height>=44&&rect.x>=0&&rect.x+rect.width<=width,'details action is touch-sized and stays within the card');
   }
   await thermostat.click();await vacuum.click();await sonos.click();
   assert.deepEqual(await page.evaluate(()=>fixture.originals),[
    {entity:'climate.fixture',source:'Details in Home Assistant: Test-Thermostat'},
    {entity:'vacuum.fixture',source:'Details in Home Assistant: Test-Sauger'},
    {entity:'media_player.mapped',source:'Details in Home Assistant: Zonen-Sonos'}
   ]);
   assert.deepEqual(await page.evaluate(()=>fixture.calls),[{command:'zone_buttons',body:{anchor:'binary_sensor.test_zone'}}],
    'opening native details did not read or execute a device command');
   await page.evaluate(()=>fixture.update('media_player.mapped','renamed'));
   assert.equal(await sonos.count(),0);
   const renamed=mediaCard.getByRole('button',{name:'Details in Home Assistant: Sonos im Raum',exact:true});
   assert.equal(await renamed.textContent(),'Details in Home Assistant');
   await page.evaluate(()=>fixture.update('media_player.mapped','visible'));
   await sonos.waitFor();
   const climate=page.locator('[data-ps-climate-card]');
   await page.evaluate(()=>fixture.update('climate.fixture','dual'));
   for(const t of ['20,5 °C','21 °C','18 °C – 24 °C','Gemeldeter Sollwert','Gemeldeter Sollbereich','Modus: Heizen/Kühlen · Betrieb: Wartet'])
    await climate.getByText(t,{exact:true}).waitFor();
   await page.evaluate(()=>fixture.update('climate.fixture','range'));
   await climate.getByText('18 °C – 24 °C',{exact:true}).waitFor();
   assert.equal(await climate.getByText('Gemeldeter Sollbereich',{exact:true}).isVisible(),false);
   await page.evaluate(()=>fixture.update('climate.fixture','invalid'));
   assert.equal(await climate.getByText('Gemeldeter Sollbereich',{exact:true}).isVisible(),false);
   assert.equal(await climate.getByText('21 °C',{exact:true}).isVisible(),true);
   await page.evaluate(()=>fixture.update('climate.fixture','dual_assumed'));
   assert.equal(await climate.getByText('Gemeldeter Sollbereich',{exact:true}).isVisible(),false);
   assert.equal(await climate.getByText('21 °C',{exact:true}).count(),0);
   await page.evaluate(()=>fixture.update('climate.fixture','restored'));
   assert.equal(await thermostat.count(),0);
   await page.evaluate(()=>fixture.update('climate.fixture','visible'));
   await page.evaluate(()=>fixture.update('media_player.mapped','hidden'));
   assert.equal(await mediaCard.getByRole('button',{name:/Home-Assistant-Details|Details in Home Assistant/}).count(),0,'no fallback to group coordinator');
   await page.evaluate(()=>fixture.update('vacuum.fixture','restored'));
   assert.equal(await vacuum.count(),0,'restored but not current entity is hidden');
   await page.evaluate(()=>fixture.update('vacuum.fixture','unavailable'));
   assert.equal(await vacuum.count(),0,'no original details action on an unreachable device');
   await page.evaluate(()=>{fixture.update('media_player.mapped','visible');fixture.update('vacuum.fixture','visible');});
   await vacuumCard.getByRole('button',{name:'Reinigung starten',exact:true}).click();
   await vacuumCard.getByRole('button',{name:'Jetzt bestätigen',exact:true}).click();
   await mediaCard.getByRole('button',{name:'SoundCloud starten',exact:true}).click();
   await mediaCard.getByRole('button',{name:'SoundCloud starten bestätigen',exact:true}).click();
   await mediaCard.getByText('SoundCloud angefordert.',{exact:true}).waitFor();
   const operations=await page.evaluate(()=>fixture.calls.slice(1));
   assert.deepEqual(operations,[
    {command:'vacuum',body:{anchor:'binary_sensor.test_zone',entity:'vacuum.fixture',revision:'r1',action:'start',expected_state:'docked'}},
    {command:'zone_buttons',body:{anchor:'binary_sensor.test_zone',kind:'soundcloud',intent:'turn_on'}},
    {command:'zone_buttons',body:{anchor:'binary_sensor.test_zone',kind:'soundcloud',proof:'fixture',intent:'turn_on'}}
   ]);
   await page.evaluate(()=>fixture.advance());
   await thermostat.evaluate(el=>el.click());await sonos.evaluate(el=>el.click());await vacuum.evaluate(el=>el.click());
   assert.equal(await page.evaluate(()=>fixture.originals.length),3,'stale previous zone cannot open original dialogs');
   assert.deepEqual(routes,[]);
   console.log(width+': same HA details channel, exact thermostat-Sonos-vacuum scope, no commands from details, normal explicit controls intact');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
