'use strict';
// Actual read branch and existing shared member helper, snapshot only.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'../..');
for(const [surface,file] of [['Native','custom_components/pilotsuite_single_action/zone.js'],['App mirror','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']]){
 const s=fs.readFileSync(path.join(repo,file),'utf8'),helperStart=s.indexOf('function workspaceMemberPresentation('),helperEnd=s.indexOf('function singleTargetClimate(',helperStart),readStart=s.indexOf('  async read(receipt,prior,preservedFeedback,returnFocus=false){'),readEnd=s.indexOf('    this.draw(this.embedded?.name||prior?.name',readStart);
 assert(helperStart>0&&helperEnd>helperStart&&readStart>helperEnd&&readEnd>readStart);
 const read=new Function(s.slice(helperStart,helperEnd)+'\nreturn ({'+s.slice(readStart,readEnd)+'}}).read')();
 const scope=(entity,states,config={})=>({scope:{entity},ha:{panelContract:{borrowedOriginalOnly:true},states,config},embedded:{inline:true,name:'Gerät'},seq:0,ordinaryDevice:()=>false,draw(name,status){this.drawn=[name,status]},call(){throw Error('must never perform a request')},inspectOrdinary(){throw Error('must never inspect')}});
 const sample=(entity,state,attrs)=>({entity_id:entity,state,attributes:attrs});
 const m='media_player.fixture',c='climate.fixture';
 const show=async(entity,state,config)=>{const context=scope(entity,{[entity]:state},config);await read.call(context);assert.equal(context.seq,1);return context.drawn[1];};
 test(surface+' borrowed media exact snapshot localized, bounded title/source and no stale metadata',async()=>{
  assert.equal(await show(m,sample(m,'playing',{media_title:'Fixture Titel',source:'HDMI 1'})),'HA-Zustand beim Abruf: Wiedergabe · Titel: Fixture Titel · Quelle: HDMI 1');
  assert.equal(await show(m,sample(m,'off',{media_title:'Alt',source:'Alt'})),'HA-Zustand beim Abruf: Aus');
  assert.equal(await show(m,sample(m,'paused',{media_title:'X'.repeat(161),source:'A\nB'})),'HA-Zustand beim Abruf: Pausiert');
  for(const bad of [sample('media_player.foreign','playing',{media_title:'Fremd'}),sample(m,'unavailable',{source:'Alt'}),sample(m,{toString(){return 'playing'}},{media_title:'Alt'}),sample(m,'playing',{restored:true,media_title:'Alt'}),sample(m,'playing',Object.create({media_title:'Fremd',assumed_state:false})),Object.assign([],{entity_id:m,state:'playing',attributes:{media_title:'Alt'}})])
   assert.equal(await show(m,bad),'HA-Zustand beim Abruf: Nicht verfügbar');
 });
 test(surface+' borrowed climate only exact reported unit and separate mode/action',async()=>{
  assert.equal(await show(c,sample(c,'heat',{current_temperature:21.5,temperature:23,hvac_action:'heating',temperature_unit:'°C'})),'HA-Zustand beim Abruf: Heizen · Aktivität: Heizt · Ist 21,5 °C · Soll 23 °C');
  assert.equal(await show(c,sample(c,'heat',{current_temperature:21.5,temperature:23,hvac_action:'idle'})),'HA-Zustand beim Abruf: Heizen · Aktivität: Wartet');
  assert.equal(await show(c,sample(c,'heat',{current_temperature:70,temperature:72}),{unit_system:{temperature:'°F'}}),'HA-Zustand beim Abruf: Heizen · Ist 70 °F · Soll 72 °F');
  assert.equal(await show(c,sample(c,'heat',{current_temperature:21,temperature:22,temperature_unit:'°C'}),{unit_system:{temperature:'°F'}}),'HA-Zustand beim Abruf: Heizen');
  assert.equal(await show(c,sample(c,'heat',{current_temperature:21,temperature:22,temperature_unit:undefined,hvac_action:{toString(){return 'heating'}}}),{unit_system:{temperature:'°C'}}),'HA-Zustand beim Abruf: Heizen');
  assert.equal(await show(c,sample(c,'off',{restored:true,current_temperature:21,temperature_unit:'°C'})),'HA-Zustand beim Abruf: Nicht verfügbar');
 });
 test(surface+' original-only existing chip labels media and climate, generic card unchanged',async()=>{
  assert.match(s,/borrowedInlineDeviceCaption\(this\.scope\?\.entity\)/);
  assert.match(s,/details.setAttribute\('aria-label','Entitätsdetails: '\+title\);if\(this\.ha\?\.panelContract\?\.borrowedOriginalOnly===true\)details.setAttribute\('aria-description','Home-Assistant-Originaldialog öffnen'\)/);
  assert.match(s,/\.device-note\{[^}]*min-inline-size:0;overflow-wrap:anywhere\}/);
  assert.match(s,/function borrowedPassiveDeviceKind\(entity\)\{[^}]*'media_player'[^}]*'Medien'[^}]*'climate'[^}]*'Klima'/);
  for(const domain of ['light','switch','fan','input_boolean']){
   for(const [state,label] of [['on','Ein'],['off','Aus']])assert.equal(await show(domain+'.fixture',sample(domain+'.fixture',state,{})),'HA-Zustand beim Abruf: '+label);
   assert.equal(await show(domain+'.fixture',sample(domain+'.fixture','unavailable',{})),'HA-Zustand beim Abruf: Nicht verfügbar');
  }
  assert.equal(await show('automation.fixture',sample('automation.fixture','on',{})),'HA-Zustand beim Abruf: on');
 });
}
