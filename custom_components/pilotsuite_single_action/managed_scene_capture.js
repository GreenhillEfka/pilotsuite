import {drawZoneSceneCapture} from './zone_scene_capture_view.js';
import {mountManagedSceneSaveStatus} from './managed_scene_save_status.js';

const TOKEN=/^[a-zA-Z0-9_-]{32}$/;
const exactState=(left,right)=>left&&right&&typeof left==='object'&&typeof right==='object'&&
  !Array.isArray(left)&&!Array.isArray(right)&&Object.keys(left).length===Object.keys(right).length&&
  Object.keys(left).every(key=>Object.hasOwn(right,key)&&JSON.stringify(left[key])===JSON.stringify(right[key]));
export function matchingManagedSceneReview(answer,ask,initialRows){
  const ids=ask.selected;
  if(answer?.anchor!==ask.anchor||answer?.status!=='ready'||typeof answer.receipt!=='string'||
    !TOKEN.test(answer.receipt)||answer.name!==ask.name||!Array.isArray(answer.selected)||
    !Array.isArray(answer.rows)||answer.selected.length!==ids.length||answer.rows.length!==ids.length)return false;
  const initial=new Map(initialRows.map(row=>[row?.entity,row?.state]));
  return ids.every((id,i)=>answer.selected[i]===id&&answer.rows[i]?.entity===id&&
    exactState(initial.get(id),answer.rows[i].state));
}

/** Assemble preview, server preparation, explicit save and read-only status. */
export function mountManagedSceneCapture(host,{anchor,preview,prepare,submit,read,isCurrent}={}){
  if(typeof isCurrent!=='function'||typeof prepare!=='function'||typeof submit!=='function'||
      preview?.anchor!==anchor||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??''))return null;
  const doc=host.ownerDocument;
  const capture=doc.createElement('div'), prepared=doc.createElement('div'), status=doc.createElement('p');
  const button=doc.createElement('button');button.type='button';button.textContent='Auswahl prüfen';
  status.setAttribute('role','status');
  host.replaceChildren(capture,button,status,prepared);
  const receipts=mountManagedSceneSaveStatus(prepared,{submit,read});
  let selection=null,generation=0,pending=false,closed=false;
  const current=()=>!closed&&host.isConnected&&isCurrent();
  const invalid=()=>!selection?.selected.length||!selection.name;
  const update=()=>{
    button.disabled=invalid();
    if(pending&&!button.disabled)button.setAttribute('aria-disabled','true');
    else button.removeAttribute('aria-disabled');
  };
  drawZoneSceneCapture(capture,preview,{selectionChanged(value){
    selection=value;generation++;if(receipts.canReplace()){receipts.close();status.textContent='';}update();
  }});
  button.onclick=async()=>{
    if(!current()||pending||invalid())return;
    if(!receipts.canReplace()){status.textContent='Speicherstatus zuerst prüfen.';return;}
    const seq=++generation;
    pending=true;update();receipts.close();status.textContent='Auswahl wird geprüft …';
    const ask={anchor,name:selection.name,selected:[...selection.selected]};
    let answer;
    try{answer=await prepare(ask);}catch{}
    finally{pending=false;if(current())update();}
    if(!current()||generation!==seq)return;
    if(!matchingManagedSceneReview(answer,ask,preview.rows)){
      status.textContent='Auswahl nicht bestätigt. Bitte Vorschau neu prüfen.';return;
    }
    status.textContent='Geprüft: '+answer.name+' · '+answer.selected.length+' Leuchte(n).';
    receipts.open({anchor,receipt:answer.receipt});
  };
  return {canRefresh(){return current()&&!pending&&receipts.canReplace();},destroy(){closed=true;generation++;receipts.destroy();host.replaceChildren();}};
}
