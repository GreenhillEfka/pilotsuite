'use strict';
// Newly reconstructed actual App utility open/close in isolation. No stock or target runtime claim.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/web/workspace.js'),'utf8');
const start=src.indexOf(' function closeAppUtility('),end=src.indexOf(' const toggle=',start);
const pref=src.indexOf(' const appUtilityRoutes='),prefEnd=src.indexOf(' function closeChatLocalStyx(',pref);
assert(start>=0&&end>start&&pref>=0&&prefEnd>pref);
const code=src.slice(pref,prefEnd)+src.slice(start,end);
function fixture({borrowed=false}={}){
 const attrs=new Map(),notes=[],pushes=[],events=[],classes=new Set(),mainChildren=[];
 const E=(tag,text='',cls='')=>({tag,textContent:text,className:cls,dataset:{},children:[],attrs:new Map(),isConnected:true,append(...x){this.children.push(...x)},remove(){this.isConnected=false},setAttribute(k,v){this.attrs.set(k,v)},getAttribute(k){return this.attrs.get(k)??null},removeAttribute(k){this.attrs.delete(k)},addEventListener(){},focus(){events.push(this.tag+':'+this.textContent)},showModal(){}});
 const B=(text,handler)=>Object.assign(E('button',text),{handler});
 const links=[['maintenance','Diagnose'],['maintenance#maintenance-updates','Version und Update'],['maintenance#maintenance-backups','Sicherungen'],['#ps-config','Einstellungen']].map(([href,name])=>{const a=E('a',name);a.setAttribute('href',href);return a;});links.at(-1).setAttribute('aria-current','page');
 const location={origin:'https://fixture.invalid',pathname:'/existing/',href:'https://fixture.invalid/existing/#ps-config'};
 const history={state:{existing:'unchanged'},pushState(state,title,url){this.state=state;pushes.push([state,url])},back(){events.push('back')}};
 const main={classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)},append:n=>mainChildren.push(n)},sidebar={querySelectorAll:()=>links};
 const stub=()=>{};const owner={actor:'owner',doc:{},socket:{},frame:{}},pick={anchor:'binary_sensor.fixture',room:null};let currentOwner=owner;
 const env={E,B,location,history,main,sidebar,document:{body:E('body')},localUtilities:true,nativeBase:location.origin+location.pathname,nativePanel:borrowed?{navigationLocation:()=>pick}:null,nativeFacade:borrowed?{connection:{connected:true},panelContract:{mode:'native',borrowedOriginalOnly:true}}:null,view:borrowed?'native-zones':'config',nativeRoutes:{'native-zones':'zones'},borrowedReadRoutes:new Set(['native-zones','native-brain','native-styx']),borrowedHost:()=>currentOwner,settingsReturnOwner:()=>currentOwner,borrowedAttempted:true,authReturnLocation:(_route,p)=>p,nativeLocation:()=>pick,nativeConnecting:null,cancelNativeRecovery:stub,clearStockView:stub,retireDirectOriginal:stub,retireBorrowedFacade:stub,updateSwaggerHandoff:stub,updateMaintenanceAttestation:stub,closeChatLocalStyx:stub,returnFromChatLocalStyx:()=>false,syncNativeRender:stub,openNativeView:(route,location)=>events.push(['reopen',route,location]),openNativeSwagger:stub,navigate:stub,dirty:()=>false,URL};
 const f=new Function(...Object.keys(env),'let appUtility=null;const oldRetire=retireBorrowedFacade;retireBorrowedFacade=()=>{oldRetire();nativeFacade=null;nativePanel=null;};'+code+';return {open:openAppUtility,close:closeAppUtility,back:returnFromAppUtility,current:()=>appUtility,attempted:()=>borrowedAttempted,setView:v=>view=v};')(...Object.values(env));
 return {f,events,pushes,links,location,history,classes,mainChildren,pick,replaceOwner:()=>{currentOwner={...owner,socket:{}};}};
}
for(const [section,label,href] of [['#maintenance-updates','Diagnose · Version und Update','maintenance#maintenance-updates'],['#maintenance-backups','Diagnose · Sicherungen','maintenance#maintenance-backups'],['','Diagnose','maintenance'],['#unrecognized','Diagnose','maintenance']]){
 test('actual embedded maintenance '+(section||'generic')+' exact outer/iframe title and previous return',()=>{
  const x=fixture(),opener=x.links.find(a=>a.getAttribute('href')===href);assert(x.f.open('maintenance',opener,{section}));
  const current=x.f.current(),recognized=section==='#maintenance-updates'||section==='#maintenance-backups';
  assert.equal(current.maintenanceOwnerBasis?.actor,section==='#maintenance-updates'?'owner':undefined);
  // Test actual heading, region and iframe together, same existing section/path.
  assert.deepEqual([current.label.tag,current.label.textContent,current.dialog.getAttribute('aria-label'),current.frame.title],['h2',label,label,label]);
  assert.equal(current.frame.src,new URL(href,x.location.origin+x.location.pathname).href);
  assert.deepEqual(x.pushes,[[{existing:'unchanged',psAppUtility:'maintenance',...(recognized?{psAppUtilitySection:section}:{})},x.location.href]]);
  assert(x.classes.has('ps-maintenance-in-flow'));assert.equal(x.mainChildren.length,1);assert.equal(x.links.filter(a=>a.getAttribute('aria-current')==='page')[0],opener);
  x.f.back();assert.equal(x.events.at(-1),'back');x.f.close();assert.equal(x.f.current(),null);assert(!x.classes.has('ps-maintenance-in-flow'));assert.equal(x.links.at(-1).getAttribute('aria-current'),'page');assert.equal(x.events.at(-1),'a:'+opener.textContent);
 });
}
test('ordinary Wiki route retains independent title and identical navigation contract',()=>{
 const x=fixture();assert(x.f.open('dokumentation',x.links[0],{section:'#aenderungsverlauf'}));const c=x.f.current();assert.deepEqual([c.label.textContent,c.dialog.getAttribute('aria-label'),c.frame.title],['Dokumentation','Dokumentation','Dokumentation']);assert.equal(c.frame.src,'https://fixture.invalid/existing/dokumentation#aenderungsverlauf');assert(!x.classes.has('ps-maintenance-in-flow'));
});

test('owning diagnosis same-document deliberate Back restores exact prior location via fresh same owner only',()=>{const x=fixture({borrowed:true});assert(x.f.open('maintenance',x.links[0]));assert.equal(x.events.filter(v=>Array.isArray(v)).length,0);x.f.close();assert.deepEqual(x.events.filter(v=>Array.isArray(v)),[['reopen','native-zones',x.pick]]);assert.equal(x.f.attempted(),false);assert.equal(x.f.current(),null);});
test('owning diagnosis Back with changed socket or route, and switching utility, never revives prior scope',()=>{for(const scenario of ['socket','route','switching']){const x=fixture({borrowed:true});assert(x.f.open('maintenance',x.links[0]));if(scenario==='socket')x.replaceOwner();if(scenario==='route')x.f.setView('native-brain');x.f.close({switching:scenario==='switching'});assert.equal(x.events.filter(v=>Array.isArray(v)).length,0);assert.equal(x.f.attempted(),true);}});
test('same-owner successive maintenance sections retain one safe return, no reentry until final Close',()=>{const x=fixture({borrowed:true});assert(x.f.open('maintenance',x.links[0]));assert(x.f.open('maintenance',x.links[1],{section:'#maintenance-updates'}));assert.equal(x.events.filter(v=>Array.isArray(v)).length,0);x.f.close();assert.deepEqual(x.events.filter(v=>Array.isArray(v)),[['reopen','native-zones',x.pick]]);});
