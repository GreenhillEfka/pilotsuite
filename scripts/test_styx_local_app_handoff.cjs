const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const workspace=read('pilotsuite/pilotsuite/web/workspace.js');
const chat=read('pilotsuite/pilotsuite/web/chat.js');
const native=read('custom_components/pilotsuite_single_action/zone.js');
const localBlock=raw=>{
 const begin='// BEGIN SHARED STYX LOCAL MOUNT\n',end='// END SHARED STYX LOCAL MOUNT\n';
 if(!raw.includes(begin)&&!raw.includes(end))return '';
 assert.equal(raw.split(begin).length,2);assert.equal(raw.split(end).length,2);
 const a=raw.indexOf(begin)+begin.length,b=raw.indexOf(end,a);assert(b>a);return raw.slice(a,b);
};
function segment(source,first,last){
 const a=source.indexOf(first),b=source.indexOf(last,a+first.length);
 assert.ok(a>=0&&b>a);return source.slice(a,b);
}
function el(tag,text=''){
 return {tag,textContent:text,children:[],dataset:{},style:{},isConnected:true,
  attributes:{},setAttribute(key,value){this.attributes[key]=String(value);},append(...nodes){this.children.push(...nodes);},
  replaceChildren(...nodes){this.children=[...nodes];},
  remove(){this.isConnected=false;},focus(){this.focused=true;}};
}
test('classified chat creates a same-App blank route with no user content or popup',()=>{
 const code=segment(chat,"    if(result?.mode==='zone_review'",'    const provider = ')+'\n';
 const row=el('div'),input={value:'private local prompt'},status={};
 const log={lastElementChild:row};
 vm.runInNewContext(`(()=>{${code}})()`,{result:{mode:'zone_review',answer:'Auskunft ist lokal'},
  location:{href:'https://fixture.invalid/api/hassio_ingress/synthetic/chat'},URL,append(){},
  text:input.value,input,status,log,document:{createElement:el}});
 assert.equal(row.children.length,1);
 assert.equal(row.children[0].href,'https://fixture.invalid/api/hassio_ingress/synthetic/#ps-native-styx');
 assert.equal(row.children[0].dataset.psStyxLocal,'true');
 assert.equal(input.value,'');
 assert.match(status.textContent,/nicht weitergegeben/);
 assert.doesNotMatch(code,/window\.open|postMessage|fetch\(/);
});
function overlay(mode){
 let loadResolve;
 const opened=[];
 const home=el('iframe');home.contentWindow={focus(){home.focused=true;}};
 const appUtility={route:'chat',dialog:el('dialog'),frame:home,label:el('strong'),back:el('button')};
 appUtility.dialog.setAttribute('aria-label','Styx');appUtility.label.textContent='Styx';
 const opener=el('a'),calls=[],draft={text:'kept in original private chat document'};
 home.originalDraft=draft;
 const facade={connection:{connected:true},panelContract:{mode}};
 const history={state:{psAppUtility:'chat'},pushState(state){this.state=state;calls.push({...state});},back(){calls.push('back');}};
 const ctx={appUtility,history,nativeFacade:facade,location:{href:'https://fixture.invalid/ingress/'},
  E:el,loadAppNativePanel:()=>new Promise(resolve=>{loadResolve=resolve;}),
  createAppNativePanel:({localStyx})=>{assert.equal(localStyx,true);const panel={};opened.push(panel);return panel;}};
 const code=segment(workspace,' const localStyxHash=', ' function closeAppUtility({switching=false}={})');
 const api=vm.runInNewContext(code+';({openChatLocalStyx,closeChatLocalStyx,returnFromChatLocalStyx})',ctx);
 return {api,appUtility,opener,facade,history,calls,home,draft,opened,release:()=>loadResolve?.()};
}
test('explicit overlay retains chat document and restores focus without putting its contents in history',async()=>{
 const x=overlay('native');
 assert.equal(x.api.openChatLocalStyx(x.opener),true);
 assert.equal(x.home.hidden,true);assert.equal(x.home.originalDraft,x.draft);assert.equal(x.opened.length,0);
 assert.deepEqual(x.calls,[{psAppUtility:'chat',psChatLocalStyx:true}]);
 x.release();await Promise.resolve();await Promise.resolve();
 assert.equal(x.opened.length,1);assert.equal(x.opened[0].hass,x.facade);
 assert.equal(x.api.returnFromChatLocalStyx(),true);assert.equal(x.calls.at(-1),'back');
 x.api.closeChatLocalStyx();
 assert.equal(x.home.hidden,false);assert.equal(x.home.originalDraft,x.draft);
 assert.equal(x.opener.focused,true);
});
test('local Styx dialog accessible name follows the existing visible header on opening and Back',async()=>{
 const x=overlay('native');assert.equal(x.appUtility.dialog.attributes['aria-label'],'Styx');
 x.api.openChatLocalStyx(x.opener);assert.equal(x.appUtility.label.textContent,'Styx · Zonenauskunft');assert.equal(x.appUtility.dialog.attributes['aria-label'],x.appUtility.label.textContent);
 assert.equal(x.appUtility.back.textContent,'Zurück zum Chat');x.api.closeChatLocalStyx();assert.equal(x.appUtility.label.textContent,'Styx');assert.equal(x.appUtility.dialog.attributes['aria-label'],x.appUtility.label.textContent);assert.equal(x.appUtility.back.textContent,'Zurück zu PilotSuite');assert.equal(x.home.originalDraft,x.draft);
 x.release();await Promise.resolve();await Promise.resolve();assert.equal(x.opened.length,0);
});
test('stock never loads a native view; a dismissed overlay ignores a delayed module',async()=>{
 const stock=overlay('stock');stock.api.openChatLocalStyx(stock.opener);
 assert.match(stock.appUtility.localStyx.section.children[0].textContent,/benötigt die PilotSuite-Anbindung/);
 assert.equal(stock.opened.length,0);assert.equal(stock.release(),undefined);
 const closed=overlay('native');closed.api.openChatLocalStyx(closed.opener);
 closed.api.closeChatLocalStyx();closed.release();await Promise.resolve();await Promise.resolve();
 assert.equal(closed.opened.length,0);
});
test('App native form starts empty, no scope reads, model or submission until explicit form submit',async()=>{
 const calls=[],root=el('div');
 const local={dataset:{pilotAppShell:'true'},seq:0,anchor:'binary_sensor.private_fixture',
  ha:{user:{id:'known-actor'},connection:{}},draw(){},shadowRoot:root,setNativeWorkspaceView(view){this.nativeView=view;},
  call:async(type,payload)=>{calls.push({type,payload:{...payload}});return {answer:'Belegt',choices:[]};}};
 const shared=segment(native,'  mountNativeStyxLocal(parent,','  showNativeStyx({draft=');
 const body=segment(native,'  showNativeStyx({draft=','  mountBrainAssistant(slot,');
 const methods=vm.runInNewContext(localBlock(native)+'({'+shared+','+body+'})',{document:{createElement:el}});
 local.mountNativeStyxLocal=methods.mountNativeStyxLocal;
 methods.showNativeStyx.call(local);
 const form=root.children[0].children[0],input=form.children[1];
 assert.equal(input.value,'');assert.deepEqual(calls,[]);
 const help=root.children.find(row=>Object.hasOwn(row.dataset,'psHermesManualBoundary'));
 assert.match(help.textContent,/Hermes \(lokal\) · API-Passwort/);
 assert.match(help.textContent,/Modellkatalog, nicht den Chat.*gesperrt/);
 assert.match(help.textContent,/Einstellungen → PilotSuite & Verbindung → Styx auf „Modellliste testen“ klicken/);
 assert.equal(help.children.length,0);
 input.value='Ist die Präsenz im Labor aktiv?';form.onsubmit({preventDefault(){}});
 await Promise.resolve();
 assert.deepEqual(calls,[{type:'dialog',payload:{question:'Ist die Präsenz im Labor aktiv?'}}]);
});
