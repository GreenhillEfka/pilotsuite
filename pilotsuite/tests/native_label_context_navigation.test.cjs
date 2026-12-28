'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const sources=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'];
const a='binary_sensor.first',b='binary_sensor.other';
for(const file of sources){
 const source=fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8');
 const start=source.indexOf("          if(this.ha.user?.is_admin===true)navButton(editor,'Labels verwalten'");
 const end=source.indexOf("          nav.append(editor);",start);
 assert(start>=0&&end>start);
 const install=vm.runInNewContext('(function(navButton,editor,selectedView){'+source.slice(start,end)+'})');
 const helperStart=source.indexOf('  nativeEditorContextAnchor(');
 const directStart=source.indexOf('  openView(id,location=null){');
 const directEnd=source.indexOf('  mountNativeEditorHabitusDraft(',directStart);
 const locationStart=source.indexOf('  workspaceLocation(){'),locationEnd=source.indexOf('  navigationLocation(',locationStart);
 assert(helperStart>=0&&helperStart<directStart&&directEnd>directStart&&locationStart>=0&&locationEnd>locationStart);
 const methods=vm.runInNewContext('(class {'+source.slice(locationStart,locationEnd)+source.slice(helperStart,directEnd)+'})').prototype,direct=methods.openView;
 const helper=methods.nativeEditorContextAnchor;
 function host(view,historyAnchor,admin=true){
  let history={view,anchor:historyAnchor},click,shown=[];
  const h={ha:{user:{is_admin:admin}},nativeView:view,nativeSection:null,anchor:view==='brain'?historyAnchor:a,zoneEditorAnchor:null,brainNavigationReceipt:view==='brain'?{anchor:historyAnchor,current:()=>true}:null,workspaceLocation:methods.workspaceLocation,
   nativeZoneEditorAvailable:()=>true,nativeZoneHistoryWindow:()=>({history:{state:history}}),nativeZoneHistoryState:value=>value,
   nativeEditorContextAnchor:helper,navigationLocation:()=>({anchor:a}),
   showNativeZoneEditor(anchor,options){
    shown.push({anchor,labels:options?.focusLabels===true,explicit:options?.managementExplicit===true});
    this.zoneEditorAnchor=anchor;this.nativeSection=options?.focusLabels?'labels':null;this.nativeView='editor';
    history={view:'editor',anchor};
   }};
  const menu=()=>{install.call(h,(_editor,caption,_active,open)=>{assert.equal(caption,'Labels verwalten');click=open;return {dataset:{}};},{},h.nativeView);return click;};
  return {h,menu,shown};
 }
 for(const view of ['settings','rules','brain']){
  const current=host(view,b);current.menu()();direct.call(current.h,'editor');
  assert.equal(current.shown[0].anchor,b,file+' '+view+' Labels retains current history anchor');
  assert.equal(current.shown[0].labels,true);assert.equal(current.shown[0].explicit,true);
  assert.equal(current.shown[1].anchor,b,file+' '+view+' Geräte retains Labels context');
  assert.equal(current.shown[1].labels,false);
 }
 const retired=host('brain',b);retired.h.brainNavigationReceipt.current=()=>false;retired.h.zoneEditorAnchor=a;direct.call(retired.h,'editor');assert.equal(retired.shown[0].anchor,null,'retired Brain never follows previous editor or history hint');
 const overview=host('zones',null);overview.menu()();assert.equal(overview.shown[0].anchor,null,'global Labels keeps no zone');
 const fallback=host('settings',b);fallback.h.nativeZoneHistoryState=()=>null;fallback.menu()();assert.equal(fallback.shown[0].anchor,a,'supported absent-history fallback');
 const editor=host('editor',b);editor.h.zoneEditorAnchor=b;editor.h.nativeZoneHistoryState=()=>null;editor.menu()();assert.equal(editor.shown[0].anchor,b,'already selected editor context remains');
 const reader=host('settings',b,false);assert.equal(reader.menu(),undefined);assert.equal(reader.shown.length,0);
 console.log('PASS '+file+' selected native Labels→Geräte context, global, fallback, existing editor and reader');

 // Use the real native history decoder here, not the earlier deliberately
 // narrow Labels menu fixture. A matching null is a confirmed global
 // navigation context; it is not the absence of a context.
 const historyStart=source.indexOf('  nativeZoneHistoryWindow(){');
 const historyEnd=source.indexOf('  restoreNativeZoneHistory(',historyStart);
 assert(historyStart>=0&&historyEnd>historyStart);
 const actual=vm.runInNewContext('(class {'+
  source.slice(locationStart,locationEnd)+source.slice(historyStart,historyEnd)+
  source.slice(helperStart,directEnd)+'})').prototype;
 const state=(view,anchor,actor='owner',room=null,section=null)=>({psNativeHostZone:{
  view,anchor,room,actor,...(section?{section}:{})
 }});
 function actualHost(view,saved,{workspace=a,prior=b,receipt=null,available=true}={}){
  const shown=[],ordinary=[],forbidden=()=>assert.fail('navigation cannot request or modify HA');
  const ownerDocument={defaultView:{location:{pathname:'/pilotsuite-zone',search:''},history:{state:saved}}};
  const h=Object.assign(Object.create(actual),{nativeView:view==='zones'?null:view,nativeSection:null,
   anchor:workspace,room:null,zoneEditorAnchor:prior,brainNavigationReceipt:receipt,
   ha:{user:{id:'owner',is_admin:true},callWS:forbidden,callService:forbidden},
   dataset:{},ownerDocument,call:forbidden,nativeZoneEditorAvailable:()=>available,
   showNativeZoneEditor(anchor,options){shown.push([anchor,options]);},
   showWorkspace(options){ordinary.push(options);}
  });
  return {h,shown,ordinary};
 }
 const label=file.includes('app-panel')?'App mirror':'Native';
 for(const [view,section] of [['settings','habitus'],['rules','rules'],['rules','scenes'],['zones',null],['editor',null]]){
  test(label+' Geräte keeps confirmed global '+(section??view)+' instead of former zone',()=>{
   const f=actualHost(view,state(view,null,'owner',null,section));
   assert.equal(f.h.nativeEditorContextAnchor(),null);
   f.h.openView('editor');
   assert.deepEqual(f.shown,[[null,undefined]]);
   assert.equal(f.ordinary.length,0);
  });
  test(label+' Geräte keeps exact selected '+(section??view)+' context',()=>{
   const picked='binary_sensor.current';
   const f=actualHost(view,state(view,picked,'owner',null,section));
   assert.equal(f.h.nativeEditorContextAnchor(),picked);
   f.h.openView('editor');
   assert.deepEqual(f.shown,[[picked,undefined]]);
  });
 }
 for(const [name,saved] of [
  ['absent history',null],
  ['foreign actor',state('settings',null,'other')],
  ['wrong current view',state('rules',null)],
  ['invalid global shape',state('settings',null,'owner','room')],
  ['invalid anchor',state('settings','light.foreign')],
 ]){
  test(label+' Geräte retains existing fallback, not '+name,()=>{
   const f=actualHost('settings',saved);
   assert.equal(f.h.nativeEditorContextAnchor(),a);
   f.h.openView('editor');
   assert.deepEqual(f.shown,[[a,undefined]]);
  });
 }
 test(label+' absent native history retains established previous-editor fallback only when workspace missing',()=>{
  const f=actualHost('settings',null,{workspace:null});
  assert.equal(f.h.nativeEditorContextAnchor(),null,'ordinary Labels helper retains prior null behavior');
  f.h.openView('editor');
  assert.deepEqual(f.shown,[[b,undefined]]);
 });
 test(label+' only a current Brain receipt supplies a selected zone; retired receipt stays neutral',()=>{
  for(const current of [true,false]){
   const f=actualHost('brain',state('brain',a),{receipt:{anchor:a,current:()=>current}});
   f.h.openView('editor');
   assert.deepEqual(f.shown,[[current?a:null,undefined]]);
  }
 });
 test(label+' unavailable editor does not mount even with exact valid global history',()=>{
  const f=actualHost('settings',state('settings',null),{available:false});
  f.h.openView('editor');
  assert.deepEqual(f.shown,[]);
  assert.equal(f.ordinary.length,1);
 });
}
