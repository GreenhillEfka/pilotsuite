'use strict';
// Deliberately separate authored renderer fixture. This is not a HA owner,
// stock topology response, device command, actual timer or App ingress.
const RULES=Object.freeze([{key:'automation.r0',name:'Sichtbare Laufregel',number:'1'},{key:'automation.r1',name:'Zweite sichtbare Laufregel',number:'2'}].map(Object.freeze));
const anchor='binary_sensor.layout_room';
const inputs=[{entity:'sensor.fixture_lux',name:'Helligkeit',unit:'lx'},{entity:'binary_sensor.other_input',name:'Zweiter Eingang'}];
const timers=['timer.running','timer.other_running'],outputs=['light.unlinked','light.other_light'];
const members=[...timers,...outputs].map(entity=>({entity,name:entity}));
const rules=RULES.map((row,i)=>({entity:row.key,name:row.name,incomplete:false,sources:[{kind:'state',entity:inputs[i].entity}],targets:[timers[i],outputs[i]],timer_targets:[timers[i]],steps:[{path:'action/0',targets:[timers[i]]},{path:'action/1',targets:[outputs[i]]}]}));
const deviceScope={devices:[],players:[],cameras:[],parameters:[],inventoryCoverage:{sensorsIncomplete:false,topologyUnavailable:false,denseScopeWatched:true}};
const spec={anchor,zoneName:'Layoutzone',inputs,timers,outputs,members,rules,deviceScope};
function authoredLayoutHTML(){
 return '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main id="mount"></main><script type="module">\n'+
 'import {mountNativeBrain} from "/native_brain.js";\n'+
 'const spec='+JSON.stringify(spec)+';\n'+
 'const host=document.querySelector("#mount");let brain,lease=null,drills=0;\n'+
 'const states={};const enabledAt=new Date(Date.now()-60000).toISOString();\n'+
 'for(const r of spec.rules)states[r.entity]={entity_id:r.entity,state:"on",last_changed:enabledAt,attributes:{id:r.entity.split(".")[1]}};\n'+
 'for(const [i,row] of spec.inputs.entries())states[row.entity]={entity_id:row.entity,state:i===0?"20":"on",attributes:{}};\n'+
 'for(const id of spec.timers)states[id]={entity_id:id,state:"idle",attributes:{}};for(const id of spec.outputs)states[id]={entity_id:id,state:"off",attributes:{}};\n'+
 'const current=anchor=>lease!==null&&lease.anchor===spec.anchor&&lease.scope===spec.deviceScope&&anchor===spec.anchor&&host.isConnected&&!document.hidden;\n'+
 'brain=mountNativeBrain(host,[{anchor:spec.anchor,name:spec.zoneName}],{selectionScopeCurrent:current,onOverview:()=>{lease=null;},onDrill:anchor=>{if(anchor!==spec.anchor||lease!==null||drills!==0)throw Error("unexpected authored drill");drills++;lease={anchor,scope:spec.deviceScope};brain.showZone(anchor,spec.rules,spec.inputs,true,false,spec.members,spec.deviceScope);brain.updateSensors({...states});},memberName:id=>[...spec.inputs,...spec.members,...spec.rules].find(r=>r.entity===id)?.name??id});\n'+
 'let phase=0;window.layoutReceipt=Object.freeze({status:()=>({drills,phase,current:current(spec.anchor)}),publish:()=>{if(!current(spec.anchor)||phase!==0)throw Error("unexpected authored publish");phase=1;const reported=new Date().toISOString(),ends=new Date(Date.now()+60000).toISOString();for(const id of spec.timers)states[id]={entity_id:id,state:"active",last_updated:reported,attributes:{finishes_at:ends}};for(const id of spec.outputs)states[id]={entity_id:id,state:"on",attributes:{},context:{id:"layout-authored"}};brain.updateSensors({...states});return brain.showActivePaths(spec.anchor,spec.rules.map((r,i)=>({input:spec.inputs[i].entity,rule:r.entity,timer:spec.timers[i],light:spec.outputs[i],finishes_at:ends,timer_updated:reported})));},retireFirst:()=>{if(!current(spec.anchor)||phase!==1)throw Error("unexpected authored withdrawal");phase=2;const id=spec.outputs[0];states[id]={...states[id],state:"off"};brain.updateSensors({...states});}});\n'+
 '</script>';
}
module.exports={RULES,spec,authoredLayoutHTML};
