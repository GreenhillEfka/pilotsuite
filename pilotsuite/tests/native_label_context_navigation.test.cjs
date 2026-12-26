'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const sources=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'];
const a='binary_sensor.first',b='binary_sensor.other';
for(const file of sources){
 const source=fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8');
 const start=source.indexOf("          if(this.ha.user?.is_admin===true)navButton(editor,'Labels verwalten'");
 const end=source.indexOf("          nav.append(editor);",start);
 assert(start>=0&&end>start);
 const install=vm.runInNewContext('(function(navButton,editor,selectedView){'+source.slice(start,end)+'})');
 const directStart=source.indexOf('  openView(id,location=null){');
 const directEnd=source.indexOf('  mountNativeEditorHabitusDraft(',directStart);
 const locationStart=source.indexOf('  workspaceLocation(){'),locationEnd=source.indexOf('  navigationLocation(',locationStart);
 assert(directStart>=0&&directEnd>directStart&&locationStart>=0&&locationEnd>locationStart);
 const methods=vm.runInNewContext('(class {'+source.slice(locationStart,locationEnd)+source.slice(directStart,directEnd)+'})').prototype,direct=methods.openView;
 const helperStart=source.indexOf('  nativeEditorContextAnchor(){');
 let helper;
 if(helperStart>=0){
  const helperEnd=source.indexOf('\n  }',helperStart);
  helper=vm.runInNewContext('(function(){'+source.slice(helperStart+'  nativeEditorContextAnchor(){'.length,helperEnd)+'})');
 }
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
}
