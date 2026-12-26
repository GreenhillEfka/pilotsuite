'use strict';
// Exercise the real route function; no device commands or native bridge authority are mocked as available.
const {test}=require('node:test'),fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/workspace.js'),'utf8');
const routes=['native-brain','native-rules','native-scenes','native-settings','native-editor','native-styx'];
const owning=['native-brain','native-styx','native-settings','native-rules','native-scenes'];
async function run(next,{ingress=true,owner=false,phone=false,borrowed=false,pending=false,compatible=false,direct=false,guardExpected=false}={}){
 const events=[],node=(tag,text='')=>({tag,text,children:[],append(...args){this.children.push(...args)},setAttribute(){}});
 const host=node('host');host.hidden=false;host.replaceChildren=(...args)=>{host.children=args};
 const win={};win.parent=win;
 const s={view:next,nativeHost:host,nativeFacade:borrowed||compatible?{connection:{connected:true},panelContract:{mode:'native',borrowedOriginalOnly:borrowed}}:null,nativePanel:borrowed||compatible?{}:null,nativeConnecting:pending?Promise.resolve(null):null,stockView:null,nativeOpenSerial:0,ingressNative:ingress,directAppOverview:direct,borrowedNativeConfirmed:false,borrowedNativeGuardExpected:guardExpected,borrowedAttempted:pending,borrowedAppFrame:()=>owner,nativeLocation:()=>null,openDirectAppOverview:()=>events.push('cockpit'),beginBorrowedHost:()=>{events.push('borrow');s.borrowedAttempted=true;s.nativeConnecting=Promise.resolve(null);},retireBorrowedFacade:()=>{},updateConnectionSettings(){},clearStockView(){},companionEmbeddedPopupUnavailable:()=>phone,companionPopupNotice:'fixture mobile',nativeAuthError:null,nativeCloseDetail:null,window:win,isSecureContext:true,crypto:{subtle:{}},E:node,A:(text,target)=>({tag:'a',text,target}),B:(text,fn)=>({tag:'button',text,fn}),mountNativeSessionHandoff:()=>events.push('diagnostic'),startNativeAuth:()=>events.push('login'),openAppPanelView:()=>events.push('native view'),syncNativeRender(){},markNativeZoneSidebar(){},next};
 const start=src.indexOf(' async function openNativeView('),end=src.indexOf(' const topbar=',start),routeStart=src.indexOf(' const borrowedReadRoutes='),routeEnd=src.indexOf('\n',routeStart);assert(start>0&&end>start&&routeStart>0&&routeEnd>routeStart);
 await vm.runInNewContext(src.slice(routeStart,routeEnd)+'\n'+src.slice(start,end)+'\nopenNativeView(next)',s);await new Promise(ok=>setImmediate(ok));
 const walk=xs=>xs.flatMap(x=>[x,...walk(x.children??[])]),all=walk(host.children);
 return {events,buttons:all.filter(x=>x.tag==='button').map(x=>x.text),links:all.filter(x=>x.tag==='a').map(x=>x.target),notice:all.some(x=>x.text?.startsWith('Diese PilotSuite-Funktion'))};
}
for(const route of routes)for(const mode of [{},{phone:true},{owner:true},{borrowed:true},{owner:true,pending:true},{direct:true}]){
 test(`canonical ${route} with exact owning scoped route or otherwise neutral native route ${JSON.stringify(mode)} stays in App`,async()=>{
   const r=await run(route,mode);
   if(owning.includes(route)&&mode.borrowed){assert.equal(r.notice,false);assert.deepEqual(r.events,['native view']);assert.deepEqual(r.links,[]);}
   else{assert.equal(r.notice,true);assert.deepEqual(r.links,[mode.direct?'cockpit':'native-zones']);assert.deepEqual(r.events,owning.includes(route)&&mode.owner&&!mode.pending?['borrow']:[]);}
   assert.deepEqual(r.buttons,[]);
 });
}
test('noncanonical standalone retains existing explicit login; compatible authenticated facade still opens native view in App',async()=>{
 const stand=await run('native-brain',{ingress:false});assert(stand.buttons.includes('Mit Home Assistant verbinden'));assert(stand.events.includes('diagnostic'));
 const compatible=await run('native-brain',{compatible:true});assert.deepEqual(compatible.events,['native view']);assert.equal(compatible.notice,false);
});
test('settings guidance names App as shared entry, not native duplicate',()=>{
 assert(src.includes('Die PilotSuite-App ist der gemeinsame Bedienweg.'));
 assert(!src.includes('Der PilotSuite-Eintrag mit Haus-Symbol ist der vorgesehene gemeinsame Einstieg'));
});

test('observed owning retirement expectation with lost host remains neutral, never standalone login or cockpit',async()=>{
 for(const owner of [true,false]){
  const r=await run('native-zones',{owner,pending:true,direct:true,guardExpected:true});
  assert.deepEqual(r.events,[]);assert.deepEqual(r.buttons,['Bestehende HA-Sitzung erneut prüfen']);assert.deepEqual(r.links,[]);
 }
 const linked=await run('native-editor',{direct:true,guardExpected:true});assert(linked.notice);assert.deepEqual(linked.links,['native-zones']);assert.deepEqual(linked.events,[]);
});
