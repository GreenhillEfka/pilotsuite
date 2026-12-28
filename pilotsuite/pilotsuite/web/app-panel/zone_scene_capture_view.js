
const directCaptureField=(record,key)=>{
 const d=record&&typeof record==='object'&&Object.getOwnPropertyDescriptor(record,key);
 return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;
};
const directCaptureArray=(array,min,max)=>{
 if(!Array.isArray(array)||!Object.isFrozen(array)||array.length<min||array.length>max||
    Reflect.ownKeys(array).length!==array.length+1)return null;
 const result=[];
 for(let i=0;i<array.length;i++){
  const d=Object.getOwnPropertyDescriptor(array,String(i));
  if(!d?.enumerable||!Object.hasOwn(d,'value'))return null;
  result.push(d.value);
 }
 return result;
};
const directCaptureRecord=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.isFrozen(value)&&
 Reflect.ownKeys(value).every(key=>typeof key==='string'&&Object.getOwnPropertyDescriptor(value,key)?.enumerable===true&&
 Object.hasOwn(Object.getOwnPropertyDescriptor(value,key),'value'));
const directCaptureMode=Object.freeze({
 onoff:null,brightness:'brightness',white:'brightness',color_temp:'color_temp_kelvin',
 hs:'hs_color',xy:'xy_color',rgb:'rgb_color',rgbw:'rgbw_color',rgbww:'rgbww_color'
});
const directCaptureColorLength=Object.freeze({hs_color:2,xy_color:2,rgb_color:3,rgbw_color:4,rgbww_color:5});
function directCaptureState(state){
 if(!directCaptureRecord(state)||!['on','off'].includes(directCaptureField(state,'state')))return null;
 if(state.state==='off')return Reflect.ownKeys(state).length===1?{state:'off'}:null;
 const mode=directCaptureField(state,'color_mode'),target={state:'on'};
 if(mode!==undefined&&(typeof mode!=='string'||!Object.hasOwn(directCaptureMode,mode)))return null;
 const attr=mode===undefined?null:directCaptureMode[mode],expected=new Set(['state']);
 if(mode!==undefined){target.color_mode=mode;expected.add('color_mode');}
 const level=directCaptureField(state,'brightness');
 if(level!==undefined){
  if(mode==='onoff'||!Number.isInteger(level)||level<1||level>255)return null;
  target.brightness=level;expected.add('brightness');
 }
 if(attr&&attr!=='brightness'){
  const value=directCaptureField(state,attr);
  if(attr==='color_temp_kelvin'){
   if(!Number.isSafeInteger(value)||value<1||value>100000)return null;
   target[attr]=value;
  }else{
   const n=directCaptureColorLength[attr],values=directCaptureArray(value,n,n);
   if(!values||!values.every((v,i)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&
      (attr==='xy_color'?v<=1:attr==='hs_color'?v<=(i===0?360:100):Number.isInteger(v)&&v<=255)))return null;
   target[attr]=values;
  }
  expected.add(attr);
 }
 if(attr==='brightness'&&level===undefined)return null;
 if(Reflect.ownKeys(state).some(key=>!expected.has(key)))return null;
 return target;
}
function directCaptureRows(capture){
 if(!directCaptureRecord(capture)||directCaptureField(capture,'status')!=='captured-at-read'||
    typeof directCaptureField(capture,'scopeCurrent')!=='function')return null;
 const rows=directCaptureArray(directCaptureField(capture,'rows'),1,128),result=[],seen=new Set();
 if(!rows)return null;
 for(const row of rows){
  if(!directCaptureRecord(row))return null;
  const entity=directCaptureField(row,'entity'),name=directCaptureField(row,'name'),state=directCaptureState(directCaptureField(row,'state'));
  if(typeof entity!=='string'||!/^light\.[a-z0-9_]{1,192}$/.test(entity)||seen.has(entity)||
     typeof name!=='string'||!name.trim()||name.length>160||!state)return null;
  seen.add(entity);result.push({entity,name,state});
 }
 return result;
}
function directCaptureCurrent(capture,isCurrent){
 try{
  return typeof isCurrent==='function'&&isCurrent()===true&&
   typeof directCaptureField(capture,'scopeCurrent')==='function'&&
   Reflect.apply(directCaptureField(capture,'scopeCurrent'),capture,[])===true&&isCurrent()===true;
 }catch{return false;}
}
const directCaptureName=name=>typeof name==='string'&&name.trim()&&name.trim().length<=120&&!/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(name.trim())?name.trim():null;
// A presentation-only draft for the official new Scene editor. JSON syntax
// is valid YAML. Never include a persistent ID, device/area target, action,
// arbitrary State attributes or any of the unselected entities.
export function prepareDirectStockSceneDraft(capture,selection,name,isCurrent){
 try{
  const title=directCaptureName(name);
  if(!title||!directCaptureCurrent(capture,isCurrent))return null;
  const rows=directCaptureRows(capture),selected=directCaptureArray(selection,1,128);
  if(!rows||!selected||selected.some(id=>typeof id!=='string')||new Set(selected).size!==selected.length)return null;
  const chosen=rows.filter(row=>selected.includes(row.entity));if(chosen.length!==selected.length)return null;
  const entities=Object.fromEntries(chosen.map(row=>[row.entity,row.state])),
   metadata=Object.fromEntries(chosen.map(row=>[row.entity,{entity_only:true}]));
  const yaml=JSON.stringify({name:title,entities,metadata},null,2);
  return directCaptureCurrent(capture,isCurrent)?yaml:null;
 }catch{return null;}
}

/** Snapshot chooser. With no authorized callback this is a read-only export. */
export function drawZoneSceneCapture(host,capture={}, {selectionChanged,directCurrent}={}){
  const direct=directCurrent!==undefined;
  const {rows=[],excluded=0}=direct?{}:capture;
  const doc=host.ownerDocument;
  const make=(tag,text)=>{const el=doc.createElement(tag);el.textContent=text;return el;};
  let initial=null;
  if(direct)try{if(typeof selectionChanged!=='function'&&directCaptureCurrent(capture,directCurrent))initial=directCaptureRows(capture);}catch{}
  if(direct&&!initial){host.replaceChildren(make('p','Keine aktuelle Licht-Momentaufnahme bestätigt.'));return null;}
  const form=doc.createElement('fieldset');
  form.append(make('legend','Lichtzustände für die Vorschau auswählen'));
  const managed=typeof selectionChanged==='function';
  const info=make('p',direct
    ?'So gefällt’s mir: Wähle Leuchten aus der gelesenen Momentaufnahme. PilotSuite speichert oder schaltet hier nichts.'
    :managed
    ?'Wähle die Leuchten aus. Das Speichern der Szene schaltet nichts.'
    :'PilotSuite speichert oder startet hier keine Szene. Du kannst einen Entwurf für den YAML-Editor in Home Assistant übernehmen.');
  const result=make('p','');result.setAttribute('role','status');
  const draft=doc.createElement('details');
  draft.append(make('summary','YAML-Entwurf anzeigen'));
  const name=doc.createElement('input');
  const initialName='Lichtszene';
  name.type='text';name.maxLength=120;name.value=initialName;
  const nameLabel=make('label','Szenenname ');nameLabel.append(name);
  const output=doc.createElement('textarea');
  output.readOnly=true;output.rows=8;output.style.width='100%';output.style.boxSizing='border-box';
  output.setAttribute('aria-label','Szenenentwurf für Home Assistant');
  const help=make('p',direct?'Für eine neue Szene: Entwurf kopieren, „Szene in Home Assistant erstellen“ wählen, dort zunächst im Menü auf YAML wechseln. Vollständigen Entwurf einfügen, Name und Zonenlabel prüfen und in Home Assistant selbst speichern. Der neue HA-Editor startet im Live-Modus; nicht Geräte hinzufügen oder schalten. Kein automatisches Speichern und keine automatische Rückkehr.':'Für eine neue Szene im YAML-Editor. „Live Edit“ brauchst du dafür nicht.');
  const selectCopy=direct?make('button','YAML-Entwurf zum Kopieren markieren'):null;
  if(selectCopy){selectCopy.type='button';selectCopy.disabled=true;}
  const resetDraft=direct?make('button','Entwurf zurücksetzen'):null;
  if(resetDraft){resetDraft.type='button';resetDraft.disabled=true;}
  draft.append(...(managed?[]:[nameLabel]),help,output,...(selectCopy?[selectCopy]:[]));
  const controls=[],seen=new Set(),lights=[],nameCounts=new Map();
  const keys=['color_mode','brightness','color_temp_kelvin','hs_color','xy_color','rgb_color','rgbw_color','rgbww_color'];
  for(const row of (direct?initial:rows.slice(0,128))){
    if(!/^light\.[a-z0-9_]+$/.test(row?.entity)||seen.has(row.entity)||
        !['on','off'].includes(row.state?.state)||typeof row.name!=='string')continue;
    seen.add(row.entity);
    // Match Brain inventory names, counting only the admitted snapshot rows.
    const key=row.name.normalize('NFC').replace(/\s+/gu,' ').trim();
    nameCounts.set(key,(nameCounts.get(key)??0)+1);
    lights.push({row,key});
  }
  for(const {row,key} of lights){
    const input=doc.createElement('input');input.type='checkbox';input.checked=!direct;
    const percent=Number.isInteger(row.state.brightness)?' · '+(direct&&row.state.brightness>0&&row.state.brightness*100/255<1?'<1':Math.round(row.state.brightness*100/255))+' %':'';
    const label=make('label',''),duplicate=nameCounts.get(key)>1;
    const caption=duplicate?row.name+' ('+row.entity+')':row.name;
    if(duplicate){label.style.whiteSpace='normal';label.style.overflowWrap='anywhere';}
    label.append(input,' '+caption+' · '+(row.state.state==='off'?'Aus':'Ein'+percent));
    const item=make('p','');item.append(label);form.append(item);
    const state={state:row.state.state};
    if(state.state==='on')for(const key of keys){
      const value=row.state[key];
      if(typeof value==='number'&&Number.isFinite(value)||key==='color_mode'&&typeof value==='string'||
         Array.isArray(value)&&value.length>=2&&value.length<=5&&value.every(Number.isFinite))state[key]=value;
    }
    controls.push({input,entity:row.entity,state,label,item});
  }
  let directRetired=false;
  const directNodes=()=>host.ownerDocument===doc&&host.isConnected===true&&form.parentNode===host&&
    draft.parentNode===host&&info.parentNode===host&&result.parentNode===host&&resetDraft.parentNode===host&&output.parentNode===draft&&
    selectCopy.parentNode===draft&&nameLabel.parentNode===draft&&name.parentNode===nameLabel&&
    controls.every(entry=>entry.input.parentNode===entry.label&&entry.label.parentNode===entry.item&&entry.item.parentNode===form&&
      entry.input.ownerDocument===doc&&entry.label.ownerDocument===doc&&entry.item.ownerDocument===doc);
  const stillDirect=()=>{
    if(directRetired)return false;
    try{if(directNodes()&&typeof directCurrent==='function'&&directCurrent()===true)return true;}catch{}
    directRetired=true;return false;
  };
  const withdrawDirect=()=>{
    directRetired=true;output.value='';selectCopy.disabled=true;resetDraft.disabled=true;name.disabled=true;name.value=initialName;
    for(const entry of controls){entry.input.disabled=true;entry.input.checked=false;}
    result.textContent='Aktuelle Zuordnung nicht mehr bestätigt. Momentaufnahme neu prüfen.';
    return false;
  };
  // The actual current controls are the only local draft. Collapsing the
  // YAML disclosure or copying the text does not reset this edit.
  const locallyEdited=()=>name.value!==initialName||controls.some(row=>row.input.checked===true);
  const hasUnsavedChanges=()=>{
    if(!stillDirect()||!directCaptureCurrent(capture,stillDirect))return withdrawDirect();
    return locallyEdited();
  };
  let copyRevision=0;
  const updateDirect=()=>{
    copyRevision++;
    if(!stillDirect())return withdrawDirect();
    const chosen=controls.filter(row=>row.input.checked),title=directCaptureName(name.value);
    const yaml=chosen.length&&title?prepareDirectStockSceneDraft(capture,Object.freeze(chosen.map(row=>row.entity)),title,stillDirect):null;
    if(chosen.length&&title?!yaml:!directCaptureCurrent(capture,stillDirect))return withdrawDirect();
    result.textContent=chosen.length+' von '+controls.length+' Leuchten ausgewählt · Stand der Momentaufnahme.'+
      (!title?' Bitte einen gültigen Szenennamen eingeben.':'');
    const next=draft.open===true?yaml??'':'';
    if(output.value!==next)output.value=next;
    selectCopy.disabled=!output.value;resetDraft.disabled=!locallyEdited();
    return true;
  };
  const update=()=>{if(direct)return updateDirect();result.textContent=controls.length?
    controls.filter(row=>row.input.checked).length+' von '+controls.length+' Leuchten ausgewählt.':
    'Keine zuverlässig wiederherstellbaren Leuchten verfügbar.';
    const selected=controls.filter(row=>row.input.checked);
    const title=name.value.trim();
    output.value=selected.length&&title?JSON.stringify({
      name:title,entities:Object.fromEntries(selected.map(row=>[row.entity,row.state]))
    },null,2):'';
    if(managed)selectionChanged({name:title,selected:selected.map(row=>row.entity)});};
  form.addEventListener('change',update);if(!direct)update();
  if(Number.isSafeInteger(excluded)&&excluded>0)form.append(make('p',excluded+' Leuchte(n) nicht sicher wiederherstellbar.'));
  name.addEventListener('input',update);
  host.replaceChildren(info,...(managed?[nameLabel]:[]),form,result,...(resetDraft?[resetDraft]:[]),draft);
  if(direct){
    const resetVisible=()=>{
      try{return !doc.hidden&&!resetDraft.hidden&&resetDraft.checkVisibility?.({visibilityProperty:true})!==false&&
        Array.from(resetDraft.getClientRects()).some(rect=>Number.isFinite(rect.width)&&Number.isFinite(rect.height)&&rect.width>0&&rect.height>0);}catch{return false;}
    };
    resetDraft.onclick=event=>{
      if(event?.isTrusted!==true||event.type!=='click'||event.currentTarget!==resetDraft||
         ![2,3].includes(event.eventPhase)||typeof event.composedPath!=='function'||
         !event.composedPath().includes(resetDraft)||!event.composedPath().includes(host)||resetDraft.disabled||
         !resetVisible()||!hasUnsavedChanges())return;
      for(const row of controls)row.input.checked=false;name.value=initialName;
      updateDirect();
    };
    draft.addEventListener('toggle',updateDirect);
    const copyCurrent=()=>draft.open===true&&updateDirect()&&!!output.value;
    const view=doc.defaultView;
    let browser=null,pending=false;
    try{
      const nav=view?.navigator;
      if(view?.isSecureContext===true&&nav?.userActivation&&typeof nav.permissions?.query==='function'&&'clipboard' in nav){
        browser=nav;selectCopy.textContent='YAML kopieren';
      }
    }catch{}
    selectCopy.onclick=async event=>{
      if(event?.isTrusted!==true||event.type!=='click'||event.currentTarget!==selectCopy||
         ![2,3].includes(event.eventPhase)||typeof event.composedPath!=='function'||
         !event.composedPath().includes(selectCopy)||pending||selectCopy.disabled||!copyCurrent())return;
      const revision=copyRevision,text=output.value,focus=doc.activeElement;
      const current=()=>revision===copyRevision&&draft.open===true&&!selectCopy.disabled&&output.value===text&&
        doc.defaultView===view&&!doc.hidden&&doc.hasFocus?.()!==false&&
        [draft,selectCopy,output].every(el=>!el.hidden&&el.checkVisibility?.({visibilityProperty:true})!==false&&el.getClientRects?.().length!==0)&&
        prepareDirectStockSceneDraft(capture,Object.freeze(controls.filter(c=>c.input.checked).map(c=>c.entity)),name.value,stillDirect)===text;
      if(!current())return;
      if(browser?.userActivation.isActive===true){
        pending=true;
        try{
          // Inspect the local grant only. Never request permission or read the clipboard.
          const grant=await browser.permissions.query({name:'clipboard-write'});
          if(grant.state==='granted'&&browser.userActivation.isActive===true){
            if(!current()||doc.activeElement!==focus)return;
            const written=browser.clipboard.writeText(text);
            if(written instanceof view.Promise){
              await written;
              if(current())result.textContent+=' YAML kopiert.';
              return;
            }
          }
        }catch{}finally{pending=false;}
      }
      if(!current()||doc.activeElement!==focus)return;
      output.focus();if(!current())return;
      output.select();if(current())result.textContent+=' Bitte den YAML-Entwurf manuell kopieren.';
    };
    output.addEventListener('copy',event=>{if(!copyCurrent())event.preventDefault();});
    updateDirect();
    return Object.freeze({sync:updateDirect,hasUnsavedChanges,destroy(){
      const owned=directNodes();withdrawDirect();
      if(owned)host.replaceChildren();
    }});
  }
}

const DRAFT_LIGHT=/^light\.[a-z0-9_]{1,128}$/;
const brightness=value=>Number.isInteger(value)&&value>=1&&value<=255;
const dimModes=new Set(['brightness','color_temp','hs','xy','rgb','rgbw','rgbww','white']);
export function sceneDraftState(value){
  if(!value||!['on','off'].includes(value.state))return null;
  if(Object.hasOwn(value,'brightness')&&(value.state!=='on'||!brightness(value.brightness)))return null;
  return {state:value.state,...(value.state==='on'&&brightness(value.brightness)?{brightness:value.brightness}:{})};
}
// A local light-only draft, constructed from exact existing server projections.
// No new IDs, no inferred eligibility and no implicit copy of colour/effects.
export function sceneDraftRows(rows,live={},copy=false){
  if(!Array.isArray(rows)||!rows.length||rows.length>128)return null;
  const seen=new Set(),result=[];
  for(const row of rows){
    if(!DRAFT_LIGHT.test(row?.entity??'')||seen.has(row.entity)||
      typeof row.name!=='string'||!row.name.trim())return null;
    seen.add(row.entity);
    const current=sceneDraftState(copy?row.current:row.state),target=sceneDraftState(copy?row.target:row.state);
    if(!current||!target||copy&&!['changed','unchanged','unknown'].includes(row.status))return null;
    const sample=Object.hasOwn(live,row.entity)?live[row.entity]:null,a=sample?.attributes;
    const same=sample?.entity_id===row.entity&&sample.state===current.state&&!a?.restored&&!a?.assumed_state&&!a?.entity_id&&
      (current.brightness===undefined||current.brightness===a?.brightness);
    const canDim=brightness(current.brightness)||same&&Array.isArray(a?.supported_color_modes)&&
      a.supported_color_modes.some(mode=>dimModes.has(mode));
    result.push({entity:row.entity,name:row.name.slice(0,160),current,target,canDim:!!canDim});
  }
  return result;
}
export function compareSceneDraft(current,target){
  const before=sceneDraftState(current),after=sceneDraftState(target);
  if(!before||!after)return 'unknown';
  if(before.state!==after.state)return 'changed';
  if(after.state==='off'||after.brightness===undefined)return 'unchanged';
  return before.brightness===undefined?'unknown':before.brightness===after.brightness?'unchanged':'changed';
}

// Separate from current-snapshot saving: edited receipts are advertised only
// by an enrolled backend and never accept an existing scene UID or activation.
export function mountZoneSceneDraft(host,{initialRows,liveStates={},copy=false,readCurrent,isCurrent,draftOverlap=null,save=null,live=null}={}){
  if(typeof readCurrent!=='function'||typeof isCurrent!=='function')return null;
  const rows=sceneDraftRows(initialRows,liveStates,copy);
  if(!rows)return null;
  const doc=host.ownerDocument,make=(tag,text='')=>{const el=doc.createElement(tag);el.textContent=text;return el;};
  const details=make('details'),summary=make('summary',copy?'Als Entwurf bearbeiten · Original unverändert':'Szenenentwurf bearbeiten · Nur Vorschau');
  details.dataset.psSceneDraft='';
  const form=make('fieldset');form.append(make('legend','Lichtzustände im Entwurf'));
  const canSave=!!save&&typeof save.prepare==='function'&&typeof save.submit==='function'&&typeof save.read==='function'&&typeof save.mountStatus==='function';
  const canLive=!!live&&typeof live.prepare==='function'&&typeof live.submit==='function'&&typeof live.undo==='function';
  const note=make('p',(canSave?'Entwurf nur für Ein/Aus und Helligkeit. Speichern erstellt eine neue Szene, keine Originalszene wird geändert. Eingeschaltete Dimmer benötigen eine explizite Helligkeit und bestätigten Helligkeitsmodus; Farblicht-Modi ohne eindeutigen Zielmodus werden abgelehnt.':'Entwurf nur für Ein/Aus und Helligkeit. Farben und Effekte sind nicht Bestandteil dieses Entwurfs. Speichern des bearbeiteten Entwurfs ist noch nicht verfügbar. Die separate Momentaufnahme-Speicherung bezieht sich nicht auf diesen Entwurf.')+(canLive?' Live-Test ist separat und nur für eine eindeutig umkehrbare Ein/Aus-Leuchte verfügbar.':' Live-Test ist noch nicht verfügbar.')+' Beim Bearbeiten und Speichern wird nichts geschaltet.');
  const compare=make('button','Entwurf mit aktuellem Licht vergleichen');compare.type='button';
  const reset=make('button','Entwurf zurücksetzen');reset.type='button';
  const status=make('p');status.setAttribute('role','status');
  const results=make('ul');results.setAttribute('aria-label','Soll-Ist-Vergleich des Szenenentwurfs');
  details.append(summary,note,form,reset,compare,status,results);host.append(details);
  const overlapSlot=typeof draftOverlap?.current==='function'&&/^[a-f0-9]{64}$/.test(draftOverlap.scopeRevision??'')?make('section'):null;
  if(overlapSlot){overlapSlot.dataset.psScopeDry='';overlapSlot.setAttribute('aria-label','Statischer Regelabgleich des Entwurfs');details.append(overlapSlot);}

  let generation=0,pending=false,comparing=false,closed=false,submitted=false,liveExecuting=false;
  const current=()=>!closed&&details.isConnected&&details.open&&isCurrent()===true;
  const controls=[];
  let saveName,saveReview,saveSlot,saveStatus,liveReview,liveStatus,liveConfirm,undoButton,liveTicket,undoTicket,liveExpiry,liveTimer;
  const liveDesired=()=>controls.filter(e=>e.include.checked).map(e=>({entity:e.row.entity,...sceneDraftState(desired(e))}));
  const validLive=rows=>rows.length===1&&rows[0].state==='on'&&Object.keys(rows[0]).length===2;
  const clearLive=()=>{liveTicket=null;if(liveConfirm)liveConfirm.hidden=true;};
  const stopUndo=()=>{undoTicket=null;clearTimeout(liveTimer);if(undoButton)undoButton.hidden=true;};
  if(canLive){
    const area=make('fieldset');area.append(make('legend','Live-Test · getrennt vom Speichern'));
    liveReview=make('button','Live-Test prüfen');liveReview.type='button';
    liveConfirm=make('button','Live-Test bestätigen · Licht einschalten');liveConfirm.type='button';liveConfirm.hidden=true;
    undoButton=make('button','Rückgängig bestätigen · Licht ausschalten');undoButton.type='button';undoButton.hidden=true;
    liveStatus=make('p');liveStatus.setAttribute('role','status');
    area.append(liveReview,liveConfirm,undoButton,liveStatus);details.append(area);
  }
  if(canSave){
    saveName=make('input');saveName.type='text';saveName.maxLength=120;saveName.value='Meine Lichtszene';
    const label=make('label','Name der neuen Szene ');label.append(saveName);
    saveReview=make('button','Entwurf als neue Szene prüfen');saveReview.type='button';
    saveSlot=make('div');saveSlot.hidden=true;
    details.append(label,saveReview,saveSlot);
    saveStatus=save.mountStatus(saveSlot,{
      submit:async fields=>{
        if(!current()||submitted)throw Error('scope');
        submitted=true;update();return save.submit(fields);
      },read:fields=>{if(!current())throw Error('scope');return save.read(fields);},
    });
    saveName.addEventListener('input',()=>{clear();update();});
  }
  const describe=value=>{
    if(!value)return 'Nicht vergleichbar';
    if(value.state==='off')return 'Aus';
    return 'Ein'+(brightness(value.brightness)?' · '+Math.round(value.brightness*100/255)+' %':' · Helligkeit nicht vorgegeben');
  };
  let overlapWatching=false,overlapObserver=null;
  const stopOverlapWatch=()=>{if(!overlapWatching)return;overlapWatching=false;doc.removeEventListener('visibilitychange',overlapVisibility);overlapObserver?.disconnect();overlapObserver=null;};
  const invalidateOverlap=()=>{if(!overlapWatching)return;generation++;stopOverlapWatch();overlapSlot.replaceChildren();if(comparing)status.textContent='Aktueller Vergleich nicht bestätigt. Nichts geschaltet.';};
  const overlapVisibility=()=>{if(doc.visibilityState==='hidden')invalidateOverlap();};
  const watchOverlap=()=>{if(!overlapSlot||!draftOverlap.current()||overlapWatching)return;overlapWatching=true;doc.addEventListener('visibilitychange',overlapVisibility);
    overlapObserver=new MutationObserver(()=>{if(!details.isConnected||!details.open)invalidateOverlap();});
    // Observe only ancestor child lists, including the shadow host's removal.
    // No subtree-wide observer for unrelated sensor/status updates.
    for(let node=details.parentNode;node;node=node.parentNode??node.host)overlapObserver.observe(node,{childList:true});};
  const clear=()=>{generation++;clearLive();results.replaceChildren();stopOverlapWatch();overlapSlot?.replaceChildren();status.textContent='';if(!submitted){saveStatus?.close();if(saveSlot)saveSlot.hidden=true;}};
  if(overlapSlot)overlapSlot.syncDryComparison=()=>{if(!draftOverlap.current())invalidateOverlap();};
  const initialName=saveName?.value;
  const update=()=>{
    // Local edits only. Submission and storage confirmation are separate.
    let changed=saveName?.value.trim()!==initialName;
    for(const entry of controls){
      const on=entry.state.value==='on',selected=entry.include.checked;
      const value=desired(entry),target=entry.row.target;
      if(!selected||value.state!==target.state||value.brightness!==target.brightness)changed=true;
      entry.include.disabled=submitted||liveExecuting;entry.state.disabled=submitted||liveExecuting||!selected;
      entry.levelSet.disabled=submitted||liveExecuting||!selected||!on||!entry.row.canDim;
      entry.level.disabled=entry.levelSet.disabled||!entry.levelSet.checked;
      entry.levelText.textContent=Math.round(Number(entry.level.value)*100/255)+' %';
      entry.level.setAttribute('aria-valuetext',entry.levelText.textContent);
    }
    details.toggleAttribute('data-ps-scene-dirty',changed);
    // A read temporarily blocks activation, but must not remove focus from
    // the comparison button or push the keyboard back to the page start.
    compare.disabled=submitted||!comparing&&(pending||!controls.some(entry=>entry.include.checked));
    if(comparing)compare.setAttribute('aria-disabled','true');else compare.removeAttribute('aria-disabled');
    if(liveReview){liveReview.disabled=submitted||pending||!!undoTicket||!validLive(liveDesired());liveConfirm.disabled=submitted||pending||!liveTicket;undoButton.disabled=pending||!undoTicket;}
    reset.disabled=submitted||liveExecuting;if(saveReview){saveName.disabled=submitted;saveReview.disabled=submitted||pending||compare.disabled||!saveName.value.trim();}
  };
  for(const row of rows){
    const box=make('section');box.dataset.sceneDraftEntity=row.entity;box.style.minWidth='0';
    const include=make('input');include.type='checkbox';include.checked=true;
    const choose=make('label');choose.append(include,' '+row.name);include.setAttribute('aria-label','Im Entwurf: '+row.name);
    const state=make('select');for(const [id,title] of [['off','Aus'],['on','Ein']]){
      const option=make('option',title);option.value=id;state.append(option);
    }state.value=row.target.state;state.setAttribute('aria-label','Sollzustand: '+row.name);
    const stateLabel=make('label','Sollzustand ');stateLabel.append(state);
    const levelSet=make('input');levelSet.type='checkbox';levelSet.checked=brightness(row.target.brightness);
    levelSet.setAttribute('aria-label','Helligkeit vorgeben: '+row.name);
    const levelLabel=make('label');levelLabel.append(levelSet,' Helligkeit vorgeben');
    const level=make('input');level.type='range';level.min='1';level.max='255';level.step='1';
    level.value=String(row.target.brightness??128);level.setAttribute('aria-label','Sollhelligkeit: '+row.name);
    level.style.maxWidth='100%';
    const levelText=make('span'),valueLabel=make('label','Sollhelligkeit ');valueLabel.append(level,levelText);
    const start=make('p','Ausgangswert: '+describe(row.current));
    box.append(choose,start,stateLabel);
    if(row.canDim)box.append(levelLabel,valueLabel);
    else if(brightness(row.target.brightness))box.append(make('p','Gespeicherte Helligkeit: '+Math.round(row.target.brightness*100/255)+' %. Bearbeitung derzeit nicht bestätigt.'));
    else box.append(make('p','Dimmbarkeit derzeit nicht bestätigt.'));
    form.append(box);controls.push({row,include,state,levelSet,level,levelText});
  }
  const desired=entry=>({state:entry.state.value,...(entry.state.value==='on'&&entry.levelSet.checked?
    {brightness:entry.row.canDim?Number(entry.level.value):entry.row.target.brightness}:{})});
  form.addEventListener('change',()=>{clear();update();});
  form.addEventListener('input',()=>{clear();update();});
  reset.onclick=()=>{
    if(!current()||submitted||liveExecuting)return;
    clear();if(saveName)saveName.value=initialName;
    for(const e of controls){
      e.include.checked=true;e.state.value=e.row.target.state;e.levelSet.checked=brightness(e.row.target.brightness);
      e.level.value=String(e.row.target.brightness??128);
    }update();
  };
  details.addEventListener('toggle',()=>{if(!details.open){clear();stopUndo();if(liveStatus)liveStatus.textContent='';}});
  compare.onclick=async()=>{
    if(!current()||pending||compare.disabled)return;
    const targets=controls.filter(e=>e.include.checked).map(e=>({entity:e.row.entity,name:e.row.name,target:sceneDraftState(desired(e))}));
    if(targets.some(row=>!row.target))return;
    const request=++generation;pending=comparing=true;update();results.replaceChildren();stopOverlapWatch();overlapSlot?.replaceChildren();watchOverlap();status.textContent='Aktuelle Lichtzustände werden erneut geprüft …';
    try{
      const desiredRows=targets.map(row=>({entity:row.entity,...row.target}));
      const answer=await readCurrent(desiredRows);
      if(!current()||request!==generation)return;
      const rows=Array.isArray(answer)?answer:answer?.rows;
      if(!Array.isArray(rows)||rows.length>128)throw Error('scope');
      const map=new Map();
      for(const row of rows){
        if(!DRAFT_LIGHT.test(row?.entity??'')||map.has(row.entity))throw Error('scope');
        map.set(row.entity,sceneDraftState(copy?row.current:row.state));
      }
      for(const row of targets){
        const before=map.get(row.entity),verdict=compareSceneDraft(before,row.target);
        const item=make('li',row.name+': '+describe(before)+' → '+describe(row.target)+' · '+
          ({changed:'Ändert sich',unchanged:'Unverändert',unknown:'Nicht vergleichbar'})[verdict]);
        results.append(item);
      }
      if(overlapSlot&&overlapWatching&&draftOverlap.current()){
        const review=answer?.overlap,exact=(l,r)=>l&&r&&Object.keys(l).length===Object.keys(r).length&&Object.keys(l).every(k=>Object.hasOwn(r,k)&&l[k]===r[k]);
        const valid=review?.status==='observed'&&review.scope_revision===draftOverlap.scopeRevision&&review.coverage==='literal_zone_rules_only'&&typeof review.truncated==='boolean'&&
          Array.isArray(review.desired)&&review.desired.length===desiredRows.length&&review.desired.every((r,i)=>exact(r,desiredRows[i]))&&
          Array.isArray(review.rows)&&review.rows.length<=3&&review.rows.every(r=>/^automation[.][a-z0-9_]{1,128}$/.test(r?.rule??'')&&
            typeof r.rule_name==='string'&&['on','off'].includes(r.direction)&&desiredRows.some(d=>d.entity===r.entity&&d.state!==r.direction));
        overlapSlot.append(make('strong','Statischer Regelabgleich · keine Ausführungsprognose'));
        if(valid){
          const list=make('ul');for(const row of review.rows){const title=targets.find(r=>r.entity===row.entity).name;
            list.append(make('li',row.rule_name+' · '+title+' · Regelziel '+(row.direction==='on'?'Ein':'Aus')));}
          overlapSlot.append(make('p',review.rows.length?'Direkt belegte gegensätzliche Regelziele'+(review.truncated?' (Auszug)':'')+'.':'Keine direkt belegten gegensätzlichen Regelziele. Keine Aussage über andere Regeln.'),list);
        }else overlapSlot.append(make('p','Regelabgleich nicht bestätigt.'));
      }
      status.textContent='Nur Vorschau des Entwurfs. Nichts geschaltet oder gespeichert.';
    }catch{if(current()&&request===generation){stopOverlapWatch();status.textContent='Aktueller Vergleich nicht bestätigt. Nichts geschaltet.';}}
    finally{pending=comparing=false;if(!closed)update();}
  };
  if(liveReview)liveReview.onclick=async()=>{
    const selection=liveDesired();if(!current()||pending||submitted||undoTicket||!validLive(selection))return;
    const request=++generation;clearLive();pending=true;update();liveStatus.textContent='Vorheriger Zustand und beide Freigaben werden geprüft …';
    try{
      if(copy)await readCurrent();if(!current()||request!==generation)return;
      const answer=await live.prepare({desired:selection});
      if(!current()||request!==generation)return;
      if(answer?.status!=='ready'||answer.anchor!==live.anchor||answer.entity!==selection[0].entity||answer.from!=='off'||answer.to!=='on'||
        !/^[A-Za-z0-9_-]{32}$/.test(answer.receipt??'')||!/^[a-f0-9]{64}$/.test(answer.fingerprint??'')||answer.seconds!==10)throw Error('scope');
      liveTicket={selection,receipt:answer.receipt,fingerprint:answer.fingerprint,deadline:performance.now()+answer.seconds*1000};
      liveConfirm.hidden=false;liveStatus.textContent='Geprüft: Aus → Ein. Beide Richtungen separat freigegeben. Bestätige den Test innerhalb von 10 Sekunden. Noch nichts geschaltet.';
    }catch{if(current()&&request===generation)liveStatus.textContent='Live-Test nicht verfügbar. Eine eindeutig umkehrbare, ausgeschaltete Ein/Aus-Leuchte und beide Freigaben sind erforderlich.';}
    finally{pending=false;if(!closed)update();}
  };
  if(liveConfirm)liveConfirm.onclick=async()=>{
    const ticket=liveTicket;if(!current()||pending||submitted||!ticket)return;
    clearLive();if(performance.now()>=ticket.deadline||JSON.stringify(liveDesired())!==JSON.stringify(ticket.selection)){
      liveStatus.textContent='Prüfung abgelaufen oder Entwurf geändert. Bitte neu prüfen.';update();return;}
    const request=++generation;pending=true;liveExecuting=true;update();liveStatus.textContent='Live-Test wird bestätigt; keine automatische Wiederholung …';
    try{
      const answer=await live.submit({desired:ticket.selection,receipt:ticket.receipt,fingerprint:ticket.fingerprint,confirmed:true});
      if(!current()||request!==generation)return;
      if(answer?.status==='observed'&&answer.entity===ticket.selection[0].entity&&/^[A-Za-z0-9_-]{32}$/.test(answer.undo??'')&&answer.seconds===60){
        undoTicket=answer.undo;liveExpiry=performance.now()+60000;undoButton.hidden=false;
        liveStatus.textContent='Lichtzustand bestätigt: Ein. Rückgängig ist für 60 Sekunden verfügbar; nichts gespeichert.';
        liveTimer=setTimeout(()=>{if(!current())return;stopUndo();liveStatus.textContent='Zeitfenster für Rückgängig abgelaufen. Geräte bleiben unverändert.';update();},60000);
      }else liveStatus.textContent=({unavailable:'Live-Test abgelehnt. Neu prüfen.',observed_no_undo:'Ein bestätigt, aber Rückgängig ist nicht mehr sicher verfügbar.',submitted_unconfirmed:'Ausführung nicht bestätigt. Nichts automatisch wiederholt.'})[answer?.status]??'Ausführung nicht bestätigt. Nichts automatisch wiederholt.';
    }catch{if(current()&&request===generation)liveStatus.textContent='Ausführung nicht bestätigt. Nichts automatisch wiederholt.';}
    finally{pending=false;liveExecuting=false;if(!closed)update();}
  };
  if(undoButton)undoButton.onclick=async()=>{
    const ticket=undoTicket;if(!current()||pending||!ticket)return;
    stopUndo();if(performance.now()>=liveExpiry){liveStatus.textContent='Zeitfenster abgelaufen. Nichts geschaltet.';update();return;}
    pending=true;liveExecuting=true;update();liveStatus.textContent='Rückgängig wird bestätigt …';
    try{const answer=await live.undo({receipt:ticket,confirmed:true});if(current())liveStatus.textContent=answer?.status==='restored'?'Vorheriger Zustand bestätigt: Aus. Keine Szene geändert.':answer?.status==='unavailable'?'Rückgängig abgelehnt: Zustand oder Freigabe nicht mehr gültig.':'Rückgängig nicht bestätigt; nichts wiederholt.';}
    catch{if(current())liveStatus.textContent='Rückgängig nicht bestätigt; nichts wiederholt.';}
    finally{pending=false;liveExecuting=false;if(!closed)update();}
  };
  if(saveReview)saveReview.onclick=async()=>{
    if(!current()||pending||submitted||saveReview.disabled)return;
    const rows=controls.filter(e=>e.include.checked).map(e=>({entity:e.row.entity,...sceneDraftState(desired(e))}));
    if(!rows.length||rows.some(row=>!['on','off'].includes(row.state)))return;
    const ask={name:saveName.value.trim(),desired:rows},request=++generation;
    pending=true;update();saveStatus.close();saveSlot.hidden=true;results.replaceChildren();status.textContent='Neue Szene und aktuelle Zuordnung werden geprüft …';
    try{
      if(copy)await readCurrent();
      if(!current()||request!==generation)return;
      const answer=await save.prepare(ask);
      if(!current()||request!==generation)return;
      const expected=row=>row.state==='off'?{state:'off'}:row.brightness===undefined?{state:'on',color_mode:'onoff'}:{state:'on',color_mode:'brightness',brightness:row.brightness};
      const exact=(left,right)=>left&&right&&Object.keys(left).length===Object.keys(right).length&&Object.keys(left).every(key=>Object.hasOwn(right,key)&&left[key]===right[key]);
      if(answer?.status!=='ready'||answer.anchor!==save.anchor||answer.name!==ask.name||!(/^[a-f0-9]{64}$/.test(answer.digest??''))||
        !(/^[A-Za-z0-9_-]{32}$/.test(answer.receipt??''))||!Array.isArray(answer.rows)||answer.rows.length!==rows.length||
        answer.rows.some((row,i)=>row.entity!==rows[i].entity||!exact(row.desired,rows[i])||!exact(row.state,expected(rows[i]))||!sceneDraftState(row.current)))throw Error('draft');
      for(const row of answer.rows){const title=controls.find(e=>e.row.entity===row.entity)?.row.name||row.entity;
        results.append(make('li',title+': '+describe(sceneDraftState(row.current))+' → '+describe(sceneDraftState(row.state))));}
      status.textContent='Geprüfte neue Szene: '+answer.name+'. Speichern schaltet nichts; das Original bleibt unverändert.';
      saveSlot.hidden=false;saveStatus.open({anchor:save.anchor,receipt:answer.receipt});
    }catch{if(current()&&request===generation)status.textContent='Speichern nicht bestätigt. Nur eindeutiges Aus, Ein (Ein/Aus-Gerät) oder Ein mit expliziter Helligkeit im bestätigten Helligkeitsmodus sind unterstützt.';}
    finally{pending=false;if(!closed)update();}
  };
  update();
  return {destroy(){closed=true;generation++;stopOverlapWatch();stopUndo();saveStatus?.destroy();details.remove();}};
}
