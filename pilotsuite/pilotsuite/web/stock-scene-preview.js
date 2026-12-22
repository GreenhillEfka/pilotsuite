/* Reconstructed snapshot only: no scene generation/export/activation. */
import {readStockHabitusInventory} from './stock-habitus-inventory.js';
const ordinaryLight=id=>typeof id==='string'&&/^light\.[a-z0-9_]{1,192}$/.test(id);
function currentState(facade,id){
 const states=facade.states;
 if(Array.isArray(states)){
  const matches=states.filter(row=>row?.entity_id===id);
  return matches.length===1?matches[0]:null;
 }
 return states&&Object.hasOwn(states,id)&&states[id]?.entity_id===id?states[id]:null;
}
function observed(state){
 const attrs=state?.attributes;
 if(!attrs||attrs.restored||attrs.assumed_state||!['on','off'].includes(state.state)||
   ['entity_id','entity_ids','group','is_group','group_members'].some(key=>Object.hasOwn(attrs,key)))return null;
 const brightness=attrs.brightness;
 if(state.state==='on'&&brightness!==undefined&&(!Number.isInteger(brightness)||brightness<1||brightness>255))return null;
 try{
   const exact=JSON.stringify(state);
   if(exact.length>16384)return null;
   // Compare locally, never render or export the raw state.
   return JSON.stringify([state.state,state.state==='on'?brightness??null:null,exact]);
 }catch{return null;}
}
export function stockSceneCandidates(zone){
 return (zone?.members??[]).filter(row=>ordinaryLight(row.id)&&typeof row.scenePreviewProof==='string');
}
export async function readStockScenePreview(facade,active,anchor,ids){
 if(!active()||!Array.isArray(ids)||ids.length<1||ids.length>5||new Set(ids).size!==ids.length||!ids.every(ordinaryLight))return null;
 ids=[...ids];
 const initial=ids.map(id=>{const state=currentState(facade,id);return {id,state,value:observed(state)};});
 const unchanged=()=>active()&&initial.every(({id,state,value})=>value!==null&&
   currentState(facade,id)===state&&observed(state)===value);
 const resolve=async()=>{
  if(!unchanged())return null;
  const fresh=await readStockHabitusInventory(facade,unchanged,anchor);
  if(!unchanged()||fresh.status!=='current'||fresh.selected?.anchor!==anchor)return null;
  const zone=fresh.zones.find(row=>row.id===anchor);
  const scope=new Map(stockSceneCandidates(zone).map(row=>[row.id,row]));
  return ids.every(id=>scope.has(id))?{key:zone.tag,rows:ids.map(id=>scope.get(id))}:null;
 };
 const before=await resolve();if(!before)return null;
 const after=await resolve();if(!after||before.key!==after.key||!unchanged()||
   before.rows.some((row,i)=>row.scenePreviewProof!==after.rows[i].scenePreviewProof))return null;
 return initial.map(({id,value},i)=>{
   const [state,brightness]=JSON.parse(value);
   return {id,name:after.rows[i].name,state,brightness};
 });
}
export function mountStockScenePreview(host,{zone,facade,active}){
 const candidates=stockSceneCandidates(zone);
 if(!candidates.length)return;
 const doc=host.ownerDocument,el=(tag,text='')=>{const node=doc.createElement(tag);node.textContent=text;return node;};
 const block=el('details');block.append(el('summary','Szenenvorschau · nur Lichtzustände'));
 const note=el('p','Wähle bis zu fünf eindeutig einzeln zugeordnete Leuchten. Zeigt nur den gelesenen Zustand. Keine Szene wird gespeichert oder geschaltet.');
 const controls=el('div'),action=el('button','Momentaufnahme prüfen'),status=el('p'),output=el('ul');
 action.type='button';action.disabled=true;status.setAttribute('role','status');
 block.append(note,controls,action,status,output);host.replaceChildren(block);
 const checkboxes=[];let pending=false,generation=0;
 const selection=()=>checkboxes.filter(el=>el.checked).map(el=>el.value);
 const sync=()=>{const count=selection().length;action.disabled=pending||!count||count>5;};
 for(const item of candidates){
   const label=el('label',item.name+' '),check=el('input');check.type='checkbox';check.value=item.id;
   label.prepend(check);controls.append(el('p'));controls.lastElementChild.append(label);
   check.onchange=()=>{generation++;output.replaceChildren();status.textContent=selection().length>5?'Höchstens fünf Leuchten wählen.':'';sync();};
   checkboxes.push(check);
 }
 block.ontoggle=()=>{if(!block.open){generation++;output.replaceChildren();status.textContent='';}};
 action.onclick=async()=>{
  if(action.disabled||!active()||!block.open)return;
  const ids=selection(),request=++generation;
  const current=()=>request===generation&&active()&&block.isConnected&&block.open;
  pending=true;sync();output.replaceChildren();status.textContent='Aktueller Bestand und Lichtzustände werden zweimal geprüft …';
  try{
   const preview=await readStockScenePreview(facade,current,zone.id,ids);
   if(!current())return;
   status.textContent=preview?'Geprüfte Momentaufnahme. Nichts verändert.':'Nicht bestätigt. Kein Teilstand wird angezeigt.';
   for(const row of preview??[])output.append(el('li',row.name+' · '+(row.state==='off'?'Aus':'Ein')+
    (row.brightness!==null?' · '+Math.round(row.brightness*100/255)+' %':'')));
  }finally{pending=false;sync();}
 };
}
