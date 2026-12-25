'use strict';
// Exercise the real route function; no device commands or native bridge authority are mocked as available.
const {test}=require('node:test'),fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/workspace.js'),'utf8');
const routes=['native-brain','native-rules','native-scenes','native-settings','native-editor','native-styx'];
async function run(next,{ingress=true,owner=false,phone=false,borrowed=false,pending=false,compatible=false,direct=false}={}){
 const events=[],node=(tag,text='')=>({tag,text,children:[],append(...args){this.children.push(...args)},setAttribute(){}});
 const host=node('host');host.hidden=false;host.replaceChildren=(...args)=>{host.children=args};
 const win={};win.parent=win;
 const s={view:next,nativeHost:host,nativeFacade:borrowed||compatible?{connection:{connected:true},panelContract:{mode:'native',borrowedOriginalOnly:borrowed}}:null,nativePanel:borrowed||compatible?{}:null,nativeConnecting:pending?Promise.resolve(null):null,stockView:null,nativeOpenSerial:0,ingressNative:ingress,directAppOverview:direct,borrowedAttempted:pending,borrowedAppFrame:()=>owner,nativeLocation:()=>null,openDirectAppOverview:()=>events.push('cockpit'),beginBorrowedHost:()=>events.push('borrow'),retireBorrowedFacade:()=>{},updateConnectionSettings(){},clearStockView(){},companionEmbeddedPopupUnavailable:()=>phone,companionPopupNotice:'fixture mobile',nativeAuthError:null,nativeCloseDetail:null,window:win,isSecureContext:true,crypto:{subtle:{}},E:node,A:(text,target)=>({tag:'a',text,target}),B:(text,fn)=>({tag:'button',text,fn}),mountNativeSessionHandoff:()=>events.push('diagnostic'),startNativeAuth:()=>events.push('login'),openAppPanelView:()=>events.push('native view'),syncNativeRender(){},markNativeZoneSidebar(){},next};
 const start=src.indexOf(' async function openNativeView('),end=src.indexOf(' const topbar=',start);assert(start>0&&end>start);
 await vm.runInNewContext(src.slice(start,end)+'\nopenNativeView(next)',s);
 const walk=xs=>xs.flatMap(x=>[x,...walk(x.children??[])]),all=walk(host.children);
 return {events,buttons:all.filter(x=>x.tag==='button').map(x=>x.text),links:all.filter(x=>x.tag==='a').map(x=>x.target),notice:all.some(x=>x.text?.startsWith('Diese PilotSuite-Funktion'))};
}
for(const route of routes)for(const mode of [{},{phone:true},{owner:true},{borrowed:true},{owner:true,pending:true},{direct:true}]){
 test(`canonical ${route} without compatible unrestricted native facade ${JSON.stringify(mode)} stays in App`,async()=>{
   const r=await run(route,mode);assert.equal(r.notice,true);assert.deepEqual(r.links,[mode.direct?'cockpit':'native-zones']);assert.deepEqual(r.events,[]);assert.deepEqual(r.buttons,[]);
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
