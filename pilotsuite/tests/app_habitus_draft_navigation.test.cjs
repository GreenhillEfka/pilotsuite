'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/workspace.js'),'utf8');
const start=source.indexOf('event.preventDefault();event.stopImmediatePropagation();const next=route(a.hash);');
const end=source.indexOf('const sidebarUtility=a&&sidebar.contains(a),maintenanceSection=',start);
assert(start>=0&&end>start,'actual App hash menu handler');
// Extract only the existing hash-link branch body, including route selection
// and enter/leave dispatch; do not model or duplicate the route itself.
const raw=source.slice(start,end),branchEnd=raw.lastIndexOf('return;');assert(branchEnd>0);
const branch='(function(a,event){'+raw.slice(0,branchEnd)+'return;})';
function fixture({width,state,next='native-settings',accepted=true}){
 const calls=[],historyPushes=[],menu=[],connection={connected:true},actor='fixture-owner',ownerDocument={};
 const a={hash:'#ps-'+next,isConnected:true,ownerDocument},toggle={isConnected:true,ownerDocument};
 const panel={seq:7,isConnected:true,ownerDocument,ha:{user:{id:actor,is_admin:true},connection},nativeView:'rules',nativeSection:'rules',rulesAnchor:'binary_sensor.office',
  shadowRoot:{querySelector:()=>state==='clean'?null:{}},navigationLocation:()=>({anchor:'binary_sensor.office'}),workspaceLocation:()=>({anchor:'binary_sensor.office'})};
 const facade=panel.ha;facade.panelContract={mode:'native',legacy:false};let pending=null;
 panel.nativeZoneJumpLeave=(opener,enter)=>{if(state==='clean'){enter();return;}pending={opener,enter};};
 const ctx={view:'native-rules',nativePanel:panel,nativeFacade:facade,nativeHost:{hidden:false,contains:x=>x===panel},location:{hash:'#ps-native-rules'},smallScreen:{matches:width===320},sidebar:{contains:x=>x===a},toggle,nav:{contains:()=>true},zoneNavOverview:{},connectionZonesLink:{},zoneLabelsMenuLink:{},
  route:hash=>hash.slice(4),dirty:()=>false,exactZone:x=>x,operatorPreview:false,readBrief:()=>{throw Error('wrong route');},say:()=>{},
  navigate(next,options){calls.push([next,JSON.parse(JSON.stringify(options))]);if(!accepted)return false;ctx.view=next;return true;},zoneHistory:(_next,dst)=>dst,
  history:{pushState(data,_title,hash){historyPushes.push([JSON.parse(JSON.stringify(data)),hash]);}},setMenu(value){menu.push(value);}};
 const sidebar=source.slice(source.indexOf(' function jumpNativeSidebarZone('),source.indexOf(' let connectionStatusNode,'));
 const dispatch=vm.runInNewContext(sidebar+branch,ctx);
 const click=()=>dispatch(a,{preventDefault(){},stopImmediatePropagation(){}});
 return {ctx,panel,facade,connection,a,toggle,calls,historyPushes,menu,pending:()=>pending,click};
}
const expected=['native-settings',{focus:true,hash:false,connectionReturn:false,nativeZone:{anchor:null,section:'habitus'}}];
for(const width of [320,1280])test('App outer Habitus dirty/pending route '+width+' preserves current rule until actual leave choice',()=>{
 const errors=[];
 for(const state of ['dirty','pending','clean']){
  const f=fixture({width,state});f.click();
  if(state==='clean'){assert.deepEqual(f.calls,[expected]);assert.deepEqual(f.historyPushes,[[{anchor:null,section:'habitus'},'#ps-native-settings']]);continue;}
  if(f.calls.length||f.historyPushes.length||!f.pending()){errors.push({state,navigation:f.calls.length,history:f.historyPushes.length,delegated:!!f.pending()});continue;}
  assert.equal(f.pending().opener,width===320?f.toggle:f.a,'wide exact link or narrow menu toggle is restored by existing editor guard');
  if(width===320)assert.deepEqual(f.menu,[false]);
  else assert.deepEqual(f.menu,[]);
  // Stay/pending: the real leave guard does not call the route. No read or
  // write replay is dispatched merely by showing its decision UI.
  assert.deepEqual(f.calls,[]);assert.deepEqual(f.historyPushes,[]);
  if(state==='dirty'){
   f.pending().enter();assert.deepEqual(f.calls,[expected]);assert.deepEqual(f.historyPushes,[[{anchor:null,section:'habitus'},'#ps-native-settings']]);
   for(const stale of ['actor','connection','panel','view','sequence']){
    const old=fixture({width,state});old.click();assert(old.pending());
    if(stale==='actor')old.panel.ha.user={id:'foreign',is_admin:true};
    else if(stale==='connection')old.panel.ha.connection={connected:true};
    else if(stale==='panel')old.ctx.nativePanel={...old.panel};
    else if(stale==='view')old.ctx.view='native-brain';
    else old.panel.seq++;
    old.pending().enter();assert.deepEqual(old.calls,[],stale+' stale guard route must stay inert');assert.deepEqual(old.historyPushes,[]);
   }
  }
 }
 assert.deepEqual(errors,[]);
});

for(const width of [320,1280])test('App rejected effective navigation '+width+' preserves rule view and history',()=>{
 const f=fixture({width,state:'clean',accepted:false});f.click();
 assert.deepEqual(f.calls,[expected]);assert.equal(f.ctx.view,'native-rules');assert.deepEqual(f.historyPushes,[]);
});
