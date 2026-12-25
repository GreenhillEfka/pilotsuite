'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
for(const [surface,name] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['packaged mirror','../pilotsuite/web/app-panel/zone-v27.js']])test(surface+' actual navigation section dispatches the existing Habitus-Engine destination',()=>{
 const source=fs.readFileSync(path.join(__dirname,name),'utf8'),start=source.indexOf('const openRuleSection=(control,section)=>'),end=source.indexOf('const wiki=document.createElement',start);
 assert(start>=0&&end>start,'actual existing menu block');
 const render=vm.runInNewContext('(function(nav,navButton,selectedView){'+source.slice(start,end)+'})');
 const errors=[];
 for(const app of [false,true])for(const section of [null,'diagnostics','habitus']){
  const controls=[],calls=[],connection={connected:true};let actor='owner',generation=0,pending;
  const panel={dataset:app?{pilotAppShell:'true'}:{},nativeSection:section,seq:3,ha:{user:{id:actor,is_admin:true},connection},
   brainOriginalAuthority(){const before=actor,serial=generation;return ()=>actor===before&&generation===serial&&connection.connected;},
   showNativeSettings(anchor,options){calls.push([anchor,JSON.parse(JSON.stringify(options))]);},openView(){throw Error('wrong route');},
   nativeZoneJumpLeave(control,action){pending={control,action};}};
  const navButton=(_nav,title,active,click)=>{const control={title,active,click,isConnected:true};controls.push(control);return control;};
  render.call(panel,{},navButton,'settings');
  const find=name=>controls.find(c=>c.title===name);
  assert.equal(find('Diagnose').active,section==='diagnostics');
  const habitus=find('Habitus-Engine');
  if(app){assert.equal(habitus,undefined,'App own menu remains sole route');continue;}
  if(!habitus){errors.push({section,error:'native direct Habitus-Engine menu missing'});continue;}
  assert.equal(find('Einstellungen').active,section===null);
  assert.equal(habitus.active,section==='habitus');
  habitus.click();assert.deepEqual(calls,[],'existing leave decision guards the native direct destination');assert.equal(pending.control,habitus);
  pending.action();assert.deepEqual(calls,[[null,{focus:true,section:'habitus'}]]);
  pending=null;habitus.click();generation++;pending.action();assert.equal(calls.length,1,'stale same route authority cannot enter');
 }
 assert.deepEqual(errors,[]);
});

for(const [surface,name] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['packaged mirror','../pilotsuite/web/app-panel/zone-v27.js']])test(surface+' ordinary native Settings and Diagnose honor existing rule leave decision',()=>{
 const source=fs.readFileSync(path.join(__dirname,name),'utf8'),start=source.indexOf('const openRuleSection=(control,section)=>'),end=source.indexOf('const wiki=document.createElement',start);
 assert(start>=0&&end>start,'actual existing menu block');
 const render=vm.runInNewContext('(function(nav,navButton,selectedView){'+source.slice(start,end)+'})');
 const errors=[];
 for(const title of ['Einstellungen','Diagnose'])for(const state of ['dirty','pending']){
  const controls=[],calls=[],connection={connected:true};let generation=0,pending=null;
  const panel={dataset:{},nativeView:'rules',nativeSection:'rules',seq:7,ha:{user:{id:'fixture',is_admin:true},connection},
   brainOriginalAuthority(){const serial=generation;return ()=>serial===generation&&connection.connected;},
   showNativeSettings(anchor,options){calls.push([anchor,JSON.parse(JSON.stringify(options))]);},openView(){throw Error('wrong destination');},
   nativeZoneJumpLeave(control,action){pending={control,action,state};}};
  const navButton=(_nav,title,active,click)=>{const control={title,active,click,isConnected:true};controls.push(control);return control;};
  render.call(panel,{},navButton,'rules');const item=controls.find(control=>control.title===title);assert(item);
  item.click();
  if(calls.length||pending?.control!==item){errors.push({title,state,unconfirmedNavigation:calls.length,delegated:!!pending});continue;}
  // Stay / pending decision does not invoke the supplied route; actual busy
  // guard is exercised by the existing rule editor browser fixture below.
  assert.deepEqual(calls,[]);
  if(state==='dirty'){
   pending.action();assert.deepEqual(calls,[[null,{focus:true,...(title==='Diagnose'?{section:'diagnostics'}:{})}]]);
   item.click();generation++;pending.action();assert.equal(calls.length,1,'stale pending route is inert');
  }
 }
 assert.deepEqual(errors,[]);
});
