'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{test}=require('node:test');
const native=path.join(__dirname,'../../custom_components/pilotsuite_single_action');
const read=name=>fs.readFileSync(path.join(native,name),'utf8');
const marker=id=>({panels:{[id]:{config:{pilotsuite_workspace_retired:true}}}});
const active={panels:{'pilotsuite-zone':{config:{pilotsuite_control_protocol:3}}}};
const realm={HTMLElement:class{},customElements:{get:()=>true},setTimeout,clearTimeout,console};
const Native=vm.runInNewContext(read('zone.js')+'\n;PilotSuiteAction',realm);
function panel({current=active,old=null}={}){
 const nodes=[],events=[],root={hass:current},doc={querySelector:s=>s==='home-assistant'?root:null,createElement:tag=>({tag,setAttribute(){}})};
 const p=Object.create(Native.prototype);Object.assign(p,{ownerDocument:doc,shadowRoot:{replaceChildren(...args){nodes.splice(0,nodes.length,...args);}},seq:0,ha:old,isConnected:true,disposeWorkspaceRuntime(){events.push('dispose');this.seq++;},syncNativeAppearance(){events.push('appearance');},watch(){events.push('watch');}});
 return {p,root,nodes,events};
}
test('late old native module reads current retired descriptor before start and stays inert if active map restored',async()=>{
 const {p,root,nodes,events}=panel({current:marker('pilotsuite-zone')});
 p.hass=active;assert.equal(p.nativeWorkspaceRetired,true);assert.equal(p.ha,null);assert.equal(p.offline,true);assert.deepEqual(events,[]);assert.match(nodes[0].textContent,/deaktiviert/);
 root.hass=active;p.hass=active;p.connectedCallback();p.route={};p.start();assert.deepEqual(events,[]);
 assert.equal(p.openNativeEntity('light.test'),false);await assert.rejects(p.call('workspace',{}),/deaktiviert/);assert.equal(p.draw('stale','stale')().tag,'button');assert.match(nodes[0].textContent,/deaktiviert/);
});
test('retired current map while an old native read is held rejects stale completion and tears down exactly once',async()=>{
 let deliver,wire=0;const ha={...active,callWS:()=>{wire++;return new Promise(ok=>deliver=ok);}};
 const {p,root,events,nodes}=panel({current:ha,old:ha});const result=p.call('workspace',{});assert.equal(wire,1);
 root.hass=marker('pilotsuite-zone');deliver({zones:['stale']});await assert.rejects(result,/deaktiviert/);
 assert.deepEqual(events,['dispose']);assert.equal(p.ha,null);assert.match(nodes[0].textContent,/deaktiviert/);p.disconnectedCallback();assert.deepEqual(events,['dispose']);
});
test('old Wiki and Swagger current native retirement marker prevents mount/fetch or retained authority',()=>{
 const Wiki=vm.runInNewContext(read('native_wiki.js')+'\n;PilotSuiteNativeWiki',realm),Swagger=vm.runInNewContext(read('native_swagger.js')+'\n;NativeSwagger',realm);
 const root={hass:marker('pilotsuite-zone')};const doc={querySelector:()=>root,createElement:tag=>({tag,setAttribute(){}})};
 const wiki=Object.create(Wiki.prototype),wikiNodes=[];Object.assign(wiki,{ownerDocument:doc,shadowRoot:{replaceChildren(...args){wikiNodes.splice(0,wikiNodes.length,...args);}},generation:0});
 wiki.hass=active;wiki.connectedCallback();assert.equal(wiki.retired,true);assert.match(wikiNodes[0].textContent,/deaktiviert/);
 const swagger=Object.create(Swagger.prototype),nodes=[];Object.assign(swagger,{ownerDocument:doc,replaceChildren(...args){nodes.splice(0,nodes.length,...args);},generation:0});
 swagger.panel={config:{pilotsuite_native_light_http:true}};swagger.hass=active;swagger.connectedCallback();assert.equal(swagger.retired,true);assert.equal(swagger.ha,null);assert.match(nodes[0].textContent,/deaktiviert/);
});
test('new inert neutral custom element ignores stock panel/hass inputs and mounts only status',()=>{
 let Type;vm.runInNewContext(read('native_workspace_retired.js'),{HTMLElement:class{},customElements:{get:()=>null,define:(tag,ctor)=>{assert.equal(tag,'ps-native-workspace-retired');Type=ctor;}}});
 const el=new Type(),nodes=[];el.ownerDocument={createElement:tag=>({tag,setAttribute(){}})};el.replaceChildren=(...args)=>nodes.push(...args);el.hass={callWS(){throw Error('forbidden')}};el.panel={config:{}};el.connectedCallback();assert.equal(el.hass,undefined);assert.equal(el.panel,undefined);assert.equal(nodes.length,1);assert.equal(nodes[0].tag,'p');assert.match(nodes[0].textContent,/deaktiviert/);
});
