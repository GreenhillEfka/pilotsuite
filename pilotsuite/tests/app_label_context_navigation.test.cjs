'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/workspace.js'),'utf8');
const start=source.indexOf('event.preventDefault();event.stopImmediatePropagation();const next=route(a.hash);');
const end=source.indexOf('const sidebarUtility=a&&sidebar.contains(a),maintenanceSection=',start);
assert(start>=0&&end>start,'actual App hash menu handler');
const raw=source.slice(start,end),branchEnd=raw.lastIndexOf('return;');assert(branchEnd>0);
const branch='(function(a,event){'+raw.slice(0,branchEnd)+'return;})';
const a='binary_sensor.first',b='binary_sensor.other';
function fixture({width,view,selected}){
 const calls=[],historyPushes=[],menu=[],connection={connected:true},actor='fixture-owner',ownerDocument={};
 const facade={user:{id:actor,is_admin:true},connection,panelContract:{mode:'native',legacy:false}};
 const devices={hash:'#ps-native-editor',isConnected:true,ownerDocument},labels={...devices},sidebars=[devices,labels],toggle={isConnected:true,ownerDocument};
 const nativeRoutes={'native-zones':'zones','native-settings':'settings','native-rules':'rules','native-scenes':'rules','native-editor':'editor','native-brain':'brain'};
 const panel={seq:7,isConnected:true,ownerDocument,ha:facade,nativeView:nativeRoutes[view],nativeSection:view==='native-scenes'?'scenes':null,
  settingsAnchor:selected,rulesAnchor:selected,zoneEditorAnchor:null,workspaceLocation:()=>({anchor:a,room:null}),
  navigationLocation(which){return which==='editor'?{anchor:this.zoneEditorAnchor}:which==='settings'?{anchor:this.settingsAnchor}:which==='rules'?{anchor:this.rulesAnchor}:this.workspaceLocation();}};
 const ctx={view,nativePanel:panel,nativeFacade:facade,nativeRoutes,nativeHost:{hidden:false,contains:x=>x===panel},location:{hash:'#ps-'+view},
  smallScreen:{matches:width===320},sidebar:{contains:x=>sidebars.includes(x)},toggle,nav:{contains:()=>true},zoneNavOverview:{},connectionZonesLink:{},zoneLabelsMenuLink:labels,
  route:hash=>hash.slice(4),dirty:()=>false,exactZone:x=>typeof x==='string'&&/^binary_sensor[.][a-z0-9_]{1,128}$/.test(x)?x:null,
  operatorPreview:false,readBrief:()=>{throw Error('wrong route');},say:()=>{},
  navigate(next,options){
   calls.push([next,JSON.parse(JSON.stringify(options))]);
   // Emulate only the existing destination's normal in-panel location state.
   // The real hash-link handler chooses the argument before this callback.
   ctx.view=next;panel.nativeView=nativeRoutes[next];panel.zoneEditorAnchor=options.nativeZone.anchor;panel.nativeSection=options.nativeZone.section??null;return true;
  },
  zoneHistory:(_next,dst)=>dst,
  history:{pushState(data,_title,hash){historyPushes.push([JSON.parse(JSON.stringify(data)),hash]);}},setMenu(value){menu.push(value);}
 };
 const dispatch=vm.runInNewContext(branch,ctx);
 const click=link=>dispatch(link,{preventDefault(){},stopImmediatePropagation(){}});
 return {click,devices,labels,calls,historyPushes,panel,menu};
}
for(const width of [320,1280])for(const [view,selected] of [['native-settings',b],['native-rules',b],['native-scenes',b],['native-settings',null],['native-zones',a]])test('App outer selected Labels → Geräte '+view+' '+selected+' '+width,()=>{
 const f=fixture({width,view,selected});f.click(f.labels);f.click(f.devices);
 assert.deepEqual(f.calls,[
  ['native-editor',{focus:true,hash:false,connectionReturn:false,nativeZone:{anchor:selected,section:'labels'}}],
  ['native-editor',{focus:true,hash:false,connectionReturn:false,nativeZone:{anchor:selected}}]
 ]);
 assert.deepEqual(f.historyPushes,[[{anchor:selected,section:'labels'},'#ps-native-editor'],[{anchor:selected},'#ps-native-editor']]);
 assert.equal(f.panel.zoneEditorAnchor,selected);
 assert.deepEqual(f.menu,width===320?[false,false]:[]);
});

for(const width of [320,1280])test('App outer direct Geräte and absent-context fallback '+width,()=>{
 const direct=fixture({width,view:'native-settings',selected:b});direct.click(direct.devices);
 assert.deepEqual(direct.calls,[['native-editor',{focus:true,hash:false,connectionReturn:false,nativeZone:{anchor:b}}]]);
 const global=fixture({width,view:'native-settings',selected:null});global.click(global.devices);
 assert.deepEqual(global.calls,[['native-editor',{focus:true,hash:false,connectionReturn:false,nativeZone:{anchor:null}}]]);
 const fallback=fixture({width,view:'native-settings',selected:b});fallback.panel.navigationLocation=()=>undefined;fallback.click(fallback.labels);
 assert.deepEqual(fallback.calls,[['native-editor',{focus:true,hash:false,connectionReturn:false,nativeZone:{anchor:a,section:'labels'}}]]);
 const editor=fixture({width,view:'native-editor',selected:b});editor.panel.navigationLocation=()=>undefined;editor.click(editor.devices);
 assert.deepEqual(editor.calls,[['native-editor',{focus:true,hash:false,connectionReturn:false,nativeZone:{anchor:null}}]]);
});
