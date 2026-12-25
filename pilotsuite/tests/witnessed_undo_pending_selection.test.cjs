'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
class Node{
 constructor(tag,doc){this.tagName=tag;this.ownerDocument=doc;this.children=[];this.parentNode=null;this.disabled=false;this.checked=false;this._text='';this.attrs={};this.root=false;}
 get isConnected(){return this.root||!!this.parentNode?.isConnected;}
 get childElementCount(){return this.children.filter(n=>typeof n!=='string').length;}
 get textContent(){return this._text+this.children.map(n=>typeof n==='string'?n:n.textContent).join('');}
 set textContent(value){this._text=String(value);this.replaceChildren();}
 append(...nodes){for(const n of nodes){if(typeof n!=='string'){n.remove();n.parentNode=this;}this.children.push(n);}}
 replaceChildren(...nodes){for(const n of this.children)if(typeof n!=='string')n.parentNode=null;this.children=[];this.append(...nodes);}
 remove(){if(this.parentNode){this.parentNode.children=this.parentNode.children.filter(n=>n!==this);this.parentNode=null;}}
 setAttribute(name,value){this.attrs[name]=String(value);}
 getRootNode(){return this.ownerDocument;}
 contains(node){return this===node||this.children.some(n=>typeof n!=='string'&&n.contains(node));}
}
const walk=n=>[n,...n.children.filter(v=>typeof v!=='string').flatMap(walk)];
const flush=()=>new Promise(resolve=>setImmediate(resolve));
for(const [surface,file] of [
 ['Native','../../custom_components/pilotsuite_single_action/zone_activity_panel.js'],
 ['App','../pilotsuite/web/app-panel/zone-activity-v2.js']
])test(surface+' witnessed Undo consumes current selection until explicit fresh availability after settlement',async()=>{
 const source=fs.readFileSync(path.join(__dirname,file));
 const {mountZoneActivity}=await import('data:text/javascript;base64,'+source.toString('base64'));
 const doc={createElement(tag){return new Node(tag,doc);},activeElement:null};
 const host=new Node('host',doc);host.root=true;
 const anchor='binary_sensor.demo',rows=['A','B'].map((key,i)=>({id:key.repeat(32),entity:'light.demo_'+i,at:'2026-12-21T11:00:00Z',from:'on',to:'off'}));
 const calls=[];let release;
 const controller=mountZoneActivity(host,{
  readWitnessedUndo:async({zone,selected})=>{
   assert.equal(zone,anchor);calls.push(['read',selected??null]);
   return {status:selected?'preview_only':'observed',anchor,batch_execution_available:false,actions:selected?rows.filter(row=>selected.includes(row.id)):rows};
  },
  restoreWitnessedUndo:async({zone,receipt,confirmed})=>{
   assert.equal(zone,anchor);assert.equal(confirmed,true);calls.push(['restore',receipt]);
   return receipt===rows[0].id?new Promise(resolve=>release=resolve):{status:'unconfirmed'};
  }
 });
 const button=label=>walk(host).find(n=>n.tagName==='button'&&n.textContent===label);
 const inputs=()=>walk(host).filter(n=>n.tagName==='input'&&n.type==='checkbox');
 controller.update({zone:anchor,timeline:[],actions:[]});await flush();
 assert.deepEqual(calls,[['read',null]]);
 const load=button('Rückgängig-Verfügbarkeit prüfen'),check=button('Auswahl als Vorschau prüfen'),[first,second]=inputs();
 first.checked=true;first.onchange();await check.onclick();
 const original=button('Einzeln rückgängig machen');assert(original);
 const pending=original.onclick();await flush();assert.equal(typeof release,'function');
 const lockState={load:load.disabled,check:check.disabled,first:first.disabled,second:second.disabled};
 // A retained change/click handler is not an authority to open a new selection.
 first.checked=false;first.onchange();second.checked=true;second.onchange();await check.onclick();
 const concurrent=button('Einzeln rückgängig machen');
 if(concurrent&&concurrent!==original)await concurrent.onclick();
 const whilePending=calls.slice();
 release({status:'restored'});await pending;
 const textAfter=host.textContent;
 // Even after the result, the old list is spent until a deliberate fresh read.
 second.checked=true;second.onchange();await check.onclick();
 const afterSettlement=calls.slice(),oldInputs=[first.disabled,second.disabled];
 console.log(surface,JSON.stringify({lockState,pendingReads:whilePending.filter(c=>c[0]==='read').length,pendingRestores:whilePending.filter(c=>c[0]==='restore').length,afterSettlementReads:afterSettlement.filter(c=>c[0]==='read').length,afterSettlementRestores:afterSettlement.filter(c=>c[0]==='restore').length,outcomeRendered:/Zurückgesetzt und durch aktuellen Zustand bestätigt/.test(textAfter)}));
 assert.deepEqual(lockState,{load:true,check:true,first:true,second:true},'selection locked during held result');
 const expected=[['read',null],['read',[rows[0].id]],['restore',rows[0].id]];
 assert.deepEqual(whilePending,expected,'no competing read or restore while pending');
 assert.deepEqual(afterSettlement,expected,'settlement does not revive old selection');
 assert.deepEqual(oldInputs,[true,true]);
 assert.match(textAfter,/Zurückgesetzt und durch aktuellen Zustand bestätigt/);
 assert.equal(load.disabled,false);await load.onclick();assert.deepEqual(calls,[...expected,['read',null]]);
 const fresh=inputs();assert.notEqual(fresh[0],first);assert.deepEqual(fresh.map(n=>n.disabled),[false,false]);
 fresh[1].checked=true;fresh[1].onchange();await button('Auswahl als Vorschau prüfen').onclick();await button('Einzeln rückgängig machen').onclick();
 assert.deepEqual(calls,[...expected,['read',null],['read',[rows[1].id]],['restore',rows[1].id]]);
 assert.match(host.textContent,/Nicht bestätigt. Zustand prüfen/);
 controller.destroy();
});
