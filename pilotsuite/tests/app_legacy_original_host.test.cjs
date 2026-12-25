'use strict';
// Actual dispatch/host admission closures, stock-shaped synthetic presentation only.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const files=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'];
for(const file of files){
 const src=fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8');
 const start=src.indexOf('  appOwnedEntityHost('),end=src.indexOf('  closeAppEntityDetails(',start);assert(start>=0&&end>start);
 const helperStart=src.indexOf('async function openAppOwnedOriginalHost('),helperEnd=src.indexOf('class PilotSuiteAction extends HTMLElement',helperStart);assert(helperStart>=0&&helperEnd>helperStart);
 const C=vm.runInNewContext(src.slice(helperStart,helperEnd)+'\nclass X{'+src.slice(start,end)+'}; X',{URL,Date,setTimeout,clearTimeout});
 function fixture(entity,{legacy=true,foreign=false,blocked=false,role=false}={}){
  const actor='fixture-actor',c=new C(),connection={connected:true},user={id:actor,is_admin:true};
  c.ha={user,panelContract:{legacy},connection,states:{[entity]:{entity_id:entity}}};
  const events=[];let modal=null;
  const root={isConnected:true,shadowRoot:{querySelector(){return modal}},hass:{connection,user:{id:foreign?'other':actor,is_admin:!role},config:{version:'2026.12.3'},states:blocked?{}:{[entity]:{entity_id:entity}}}};
  const doc={querySelector(q){assert.equal(q,'home-assistant');return root}};
  const parent={location:{origin:'https://fixture.test',pathname:'/fixture_app',href:'https://fixture.test/fixture_app'},document:doc,history:{state:{}},addEventListener(){},removeEventListener(){},CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;this.bubbles=options.bubbles;this.composed=options.composed;}}};
  const view={parent,top:parent,location:{origin:parent.location.origin},addEventListener(){},removeEventListener(){}};
  const panel={localName:'ha-panel-app',isConnected:true,shadowRoot:{querySelector(){return source}},panel:{url_path:'fixture_app',component_name:'app',config:{addon:'fixture'}}};
  const source={localName:'iframe',contentWindow:view,ownerDocument:doc,getRootNode(){return {host:panel}},dispatchEvent(event){
   events.push({type:event.type,entityId:event.detail.entityId,bubbles:event.bubbles,composed:event.composed});
   modal={_entityId:entity,shadowRoot:{querySelector(tag){assert.equal(tag,'ha-adaptive-dialog[open]');return {};}}};
  }};
  view.frameElement=source;c.ownerDocument={defaultView:view};
  return {c,actor,events,view};
 }
 for(const entity of ['light.fixture','switch.fixture','media_player.fixture'])test(file+' exact legacy scoped original '+entity,async()=>{
  const {c,actor,events,view}=fixture(entity);
  assert(c.appOwnedEntityHost(view,actor,entity));
  const operation={};try{
   assert.equal(await c.openAppOwnedOriginal({entity,actor,operation,current:()=>true}),'opened');
   assert.deepEqual(events,[{type:'hass-more-info',entityId:entity,bubbles:true,composed:true}]);
  }finally{operation.hostCleanup?.();}
 });
 test(file+' legacy special scopes, mismatched host or retired scope never dispatch',async()=>{
  for(const [entity,options,operation,current] of [
   ['light.fixture',{}, {originalOnlyPending:true},true],
   ['input_boolean.fixture',{}, {helperPending:true},true],
   ['sensor.fixture',{}, {},true],
   ['light.fixture',{foreign:true},{},true],
   ['light.fixture',{role:true},{},true],
   ['light.fixture',{blocked:true},{},true],
   ['light.fixture',{}, {},false],
  ]){
   const {c,actor,events}=fixture(entity,options);
   try{assert.equal(await c.openAppOwnedOriginal({entity,actor,operation,current:()=>current}),'unavailable');assert.deepEqual(events,[]);}
   finally{operation.hostCleanup?.();}
  }
 });
}
