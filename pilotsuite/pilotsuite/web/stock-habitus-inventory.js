// Display-only zone name; same contract as the two classic UI hosts.
export function zoneNavigationName(name){
  return typeof name==='string'?name.replace(/^[\p{White_Space}\uFEFF\u200B\u2060]+/u,'').replace(/[\p{White_Space}\uFEFF\u200B\u2060.·•∙⋅‧․．。]+$/u,'').replace(/[\p{White_Space}\uFEFF\u200B\u2060.·•∙⋅‧․．。]+Zonenpräsenz$/iu,'').replace(/[\p{White_Space}\uFEFF\u200B\u2060.·•∙⋅‧․．。]+$/u,''):name;
}
/* Rebuilt stock inventory, using only existing Home Assistant UI read rights. */
 const ROOT='habitus_zone';
 const LIMIT={entities:8192,states:8192,labels:2048,areas:1024,zones:128,members:2048};
 const operations=Object.freeze({
  labels:'config/label_registry/list',areas:'config/area_registry/list',
  entities:'config/entity_registry/list',
 });
 const entityId=v=>typeof v==='string'&&/^[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}$/.test(v);
 const short=(value,n)=>typeof value==='string'?value.slice(0,n):'';
 const direct=row=>new Set(Array.isArray(row?.labels)?row.labels.filter(x=>typeof x==='string'):[]);
 function lookup(rows,key){
  const found=new Map(), collisions=new Set();
  for(const row of rows){
   const id=row?.[key];if(typeof id!=='string'||!id||id.length>256)continue;
   if(found.has(id)){collisions.add(id);continue;}
   found.set(id,row);
  }
  for(const id of collisions)found.delete(id);
  return found;
 }
 const fail=status=>({status,zones:[]});
// Keep the recorded representation; do not round, convert units, or accept
// non-decimal pseudo-numbers (including blank strings and Infinity).
const decimal=value=>typeof value==='string'&&value.length<=96&&
 /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)&&Number.isFinite(Number(value))?value:null;
const stockDeviceStates={
 media_player:{off:'Aus',on:'Ein',idle:'Bereit',standby:'Standby',playing:'Wiedergabe',paused:'Pausiert',buffering:'Puffert'},
 climate:{off:'Aus',heat:'Heizen',cool:'Kühlen',heat_cool:'Heizen/Kühlen',auto:'Automatik',dry:'Entfeuchten',fan_only:'Lüften'},
 switch:{on:'Ein',off:'Aus'},
 vacuum:{off:'Aus',on:'Ein',cleaning:'Reinigt',docked:'An der Station',idle:'Bereit',paused:'Pausiert',returning:'Kehrt zurück',error:'Fehler'},
};
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const plain=value=>typeof value==='string'?value.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,128):'';
function passiveDevice(id,state,attrs,temperatureUnit){
 const domain=id.split('.')[0];
 if(!Object.hasOwn(stockDeviceStates,domain))return null;
 const states=stockDeviceStates[domain];
 if(!Object.hasOwn(states,state))return {stateLabel:'Unbekannt',details:[]};
 const rows=[];
 const add=(label,value)=>{if(value!=='')rows.push({label,value});};
 if(domain==='media_player'){
  if(state==='playing'||state==='paused'){
   add('Titel',plain(attrs.media_title));add('Quelle',plain(attrs.source));
  }
  if(state!=='off'&&finite(attrs.volume_level)&&attrs.volume_level>=0&&attrs.volume_level<=1)
   add('Lautstärke',Math.round(attrs.volume_level*100)+' %');
 }else if(domain==='climate'){
  const supplied=attrs.unit_of_measurement??temperatureUnit;
  const unit=['°C','°F','K'].includes(supplied)?' '+supplied:'';
  const actions={heating:'Heizt',cooling:'Kühlt',drying:'Entfeuchtet',fan:'Lüftet',idle:'Wartet',off:'Aus',
   preheating:'Heizt vor',defrosting:'Taut ab'};
  if(Object.hasOwn(actions,attrs.hvac_action))add('Gemeldete Aktivität',actions[attrs.hvac_action]);
  if(finite(attrs.current_temperature))add('Isttemperatur',attrs.current_temperature+unit);
  if(state!=='off'){
   if(finite(attrs.temperature))add('Solltemperatur',attrs.temperature+unit);
   else if(finite(attrs.target_temp_low)&&finite(attrs.target_temp_high)&&attrs.target_temp_low<=attrs.target_temp_high)
    add('Sollbereich',attrs.target_temp_low+' bis '+attrs.target_temp_high+unit);
  }
 }else if(domain==='switch'&&attrs.device_class==='outlet'){
  add('Gerätetyp','Steckdose');
 }else if(domain==='vacuum'&&finite(attrs.battery_level)&&attrs.battery_level>=0&&attrs.battery_level<=100){
  add('Akku',attrs.battery_level+' %');
 }
 return {stateLabel:(domain==='climate'?'Modus: ':'')+states[state],details:rows};
}
export function stockSnapshotText(member){
 if(member.passiveDevice)return member.passiveDevice.stateLabel;
 if(member.id.startsWith('light.')){
  if(member.state==='off')return 'Aus';
  if(member.state==='on')return 'Ein'+(Number.isInteger(member.brightnessPct)?' · '+member.brightnessPct+' %':'');
  return 'Unbekannt';
 }
 if(member.id.startsWith('sensor.')&&member.numeric!==null&&member.numeric!==undefined)
  return member.numeric+(member.unit?' '+member.unit:'');
 return member.state==='unknown'||member.state==='unavailable'?'Unbekannt':member.state;
}
export function projectStockHabitusInventory(source){
  if(!source||Object.keys(operations).some(key=>!Array.isArray(source[key])))return fail('unavailable');
  const current=source.states;
  if(!current||typeof current!=='object')return fail('unavailable');
  const statesRows=Array.isArray(current)?current:Object.values(current);
  if(statesRows.length>LIMIT.states||Object.keys(operations).some(key=>source[key].length>LIMIT[key]))return fail('limit_exceeded');
  const labels=lookup(source.labels,'label_id'),areas=lookup(source.areas,'area_id');
  const entries=lookup(source.entities,'entity_id'),states=lookup(statesRows,'entity_id');
  const visualRows=lookup(source.entities,'id'); // Existing permitted registry list only.
  const visualId=row=>typeof row.id==='string'&&/^[0-9a-f]{32}$/.test(row.id)&&visualRows.get(row.id)===row?'registry:'+row.id:null;
  if(!labels.has(ROOT))return fail('label_missing');
  const candidates=[], claims=new Map();
  for(const row of source.entities){
   const id=row?.entity_id,tags=direct(row);
   // All registry roots, not merely visible roots, may make a tag ambiguous.
   if(!entityId(id)||!id.startsWith('binary_sensor.')||!tags.has(ROOT))continue;
   for(const tag of tags)if(tag!==ROOT&&labels.has(tag)){const found=claims.get(tag)??new Set();found.add(id);claims.set(tag,found);}
   if(entries.get(id)!==row||row.disabled_by||row.hidden_by)continue;
   const state=states.get(id), attrs=state?.attributes;
   if(!state||!['presence','occupancy'].includes(attrs?.device_class)||
        attrs?.restored||attrs?.assumed_state)continue;
   const matches=[...direct(areas.get(row.area_id))].filter(tag=>tag!==ROOT&&tags.has(tag)&&labels.has(tag));
   if(matches.length!==1)continue;
   const tag=matches[0];
   const visual=visualId(row);
   candidates.push({id,tag,name:short(row.name||attrs.friendly_name||row.original_name,128)||id,
    ...(visual?{visual_id:visual}:{}),
    presence:['on','off'].includes(state.state)?state.state:'unknown',members:[]});
  }
  const zones=candidates.filter(z=>claims.get(z.tag)?.size===1);
  // One directly declared tag must also name one area; never select a winner.
  const areaMatches=new Map();
  for(const area of areas.values())for(const tag of direct(area))areaMatches.set(tag,(areaMatches.get(tag)??0)+1);
  const unique=zones.filter(z=>areaMatches.get(z.tag)===1);
  if(unique.length>LIMIT.zones)return fail('limit_exceeded');
  const byTag=new Map(unique.map(zone=>[zone.tag,zone]));
  let members=0;
  for(const [id,row] of entries){
   if(!entityId(id)||row.disabled_by||row.hidden_by)continue;
   const tags=direct(row),state=states.get(id);
   if(!state||tags.has(ROOT))continue;
   const attrs=state.attributes??{};
   const snapshot={id,name:short(row.name||attrs.friendly_name||row.original_name,128)||id,
    state:attrs.restored||attrs.assumed_state?'unknown':short(state.state,96)||'unknown',
    unit:attrs.restored||attrs.assumed_state?'':short(attrs.unit_of_measurement,16),
    numeric:id.startsWith('sensor.')&&!attrs.restored&&!attrs.assumed_state?decimal(state.state):null,
    brightnessPct:id.startsWith('light.')&&state.state==='on'&&!attrs.restored&&!attrs.assumed_state&&
      Number.isInteger(attrs.brightness)&&attrs.brightness>=1&&attrs.brightness<=255?Math.round(attrs.brightness*100/255):null,
    motionEligible:id.startsWith('binary_sensor.')&&attrs.device_class==='motion'&&
      ['on','off'].includes(state.state)&&!attrs.restored&&!attrs.assumed_state&&
      [...tags].filter(tag=>claims.has(tag)).length===1};
   snapshot.passiveDevice=passiveDevice(id,snapshot.state,attrs,source.temperatureUnit);
   // Core's stock registry list exposes registry ID, device ID, platform
   // and translation key, not integration-private unique_id. Hue v2 gives
   // the individual HueLight class its own exact key; refuse unproven types.
   const identity=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value);
   const oneZone=[...tags].filter(tag=>claims.has(tag)).length===1;
   if(id.startsWith('light.')&&oneZone&&row.platform==='hue'&&row.translation_key==='hue_light'&&
      identity(row.id)&&identity(row.device_id)&&Number.isFinite(row.modified_at)&&
      ['on','off'].includes(state.state)&&!attrs.restored&&!attrs.assumed_state&&
      !['entity_id','entity_ids','group','is_group','group_members'].some(key=>Object.hasOwn(attrs,key))){
     snapshot.scenePreviewProof=JSON.stringify([row.id,row.device_id,row.platform,row.translation_key,
       row.modified_at,row.area_id??null,[...tags].sort()]);
   }
   for(const tag of tags){
    const zone=byTag.get(tag);
    if(zone){if(++members>LIMIT.members)return fail('limit_exceeded');zone.members.push({...snapshot});}
   }
  }
  const sort=(a,b)=>a.name.localeCompare(b.name,'de')||a.id.localeCompare(b.id);
  for(const zone of unique)zone.members.sort(sort);
  const requested=source.selected;
  const zone=unique.find(row=>row.id===(typeof requested==='string'?requested:requested?.anchor));
  const member=zone&&requested?.entity?zone.members.find(row=>row.id===requested.entity):null;
  return {status:'current',zones:unique.sort(sort),
    selected:zone&&(!requested?.entity||member)?{anchor:zone.id,tag:zone.tag,member:member??null,
      ...(zone.visual_id?{visual_id:zone.visual_id}:{})}:null};
 }
export async function readStockHabitusInventory(facade,active=()=>true,selected=null){
  if(typeof facade?.callWS!=='function'||!active())return fail('unavailable');
  let timer;
  try{
   const reads=Promise.all(Object.entries(operations).map(async([key,type])=>[key,await facade.callWS({type})]));
   const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),12000);});
   const pairs=await Promise.race([reads,deadline]);
   if(!active())return fail('unavailable');
   return projectStockHabitusInventory({...Object.fromEntries(pairs),states:facade.states,temperatureUnit:facade.config?.unit_system?.temperature,selected});
  }catch{return fail('unavailable');}finally{clearTimeout(timer);}
 }
const makeOriginalLink=(origin,entity)=>{
  if(!entityId(entity)||typeof origin!=='string')return null;
  try{
    const base=new URL(origin);
    if(!['http:','https:'].includes(base.protocol)||base.origin!==origin)return null;
    const url=new URL('/',origin);
    url.searchParams.set('more-info-entity-id',entity);
    return url.href;
  }catch{return null;}
};
export async function resolveStockOriginal(facade,active,anchor,entity,origin,sceneProof=null){
  const href=makeOriginalLink(origin,entity);
  if(!href||!active())return null;
  const fresh=await readStockHabitusInventory(facade,active,{anchor,entity});
  const member=fresh.selected?.member;
  return active()&&member?.id===entity&&(!sceneProof||member.scenePreviewProof===sceneProof)?href:null;
}
// Reserve the tab in the click turn (Safari blocks a post-read window.open).
// The blank tab never keeps its opener and receives no entity information.
export async function openStockOriginal(doc,facade,active,anchor,entity,sceneProof=null){
  if(!active())return '';
  let tab;
  try{tab=doc.defaultView.open('about:blank','_blank');if(tab)tab.opener=null;}
  catch{try{tab?.close();}catch{}tab=null;}
  if(!tab)return 'Der Browser hat den neuen Tab blockiert.';
  try{
    const meta=tab.document.createElement('meta');meta.name='referrer';meta.content='no-referrer';
    tab.document.head.append(meta);tab.document.body.textContent='Home-Assistant-Zuordnung wird geprüft …';
    const href=await resolveStockOriginal(facade,active,anchor,entity,doc.location.origin,sceneProof);
    if(!active()||!href||tab.closed){
      if(!tab.closed)tab.close();
      return 'Original im aktuellen Bestand nicht bestätigt.';
    }
    const link=tab.document.createElement('a');
    link.href=href;link.rel='noopener noreferrer';link.referrerPolicy='no-referrer';
    tab.document.body.append(link);link.click();
    return 'Original in einem neuen Tab geöffnet.';
  }catch{if(!tab.closed)tab.close();return 'Original konnte nicht geöffnet werden.';}
}
export function normalizeStockLightHistory(data,entity,start,end){
  if(!data||typeof data!=='object'||Array.isArray(data)||!Object.hasOwn(data,entity)||!Array.isArray(data[entity]))return null;
  const rows=data[entity];if(rows.length>1500)return null;
  const points=[];
  for(const row of rows){
    const stamp=row?.lu??row?.last_updated;
    const ms=typeof stamp==='number'?stamp*1000:typeof stamp==='string'?Date.parse(stamp):NaN;
    if(!Number.isFinite(ms)||ms<start||ms>end)continue;
    const state=row.s??row.state;
    const value=state==='on'||state==='off'?state:null;
    points.push({at:ms,state:value});
  }
  points.sort((a,b)=>a.at-b.at);
  return points;
}
export function normalizeStockSensorHistory(data,entity,start,end){
  if(!data||typeof data!=='object'||Array.isArray(data)||!Object.hasOwn(data,entity)||!Array.isArray(data[entity]))return null;
  const rows=data[entity];if(rows.length>1500)return null;
  const points=[];
  for(const row of rows){
    const stamp=row?.lu??row?.last_updated;
    const at=typeof stamp==='number'?stamp*1000:typeof stamp==='string'?Date.parse(stamp):NaN;
    if(!Number.isFinite(at)||at<start||at>end)continue;
    points.push({at,value:decimal(row.s??row.state)});
  }
  return points.sort((a,b)=>a.at-b.at);
}
async function readStockHistory(facade,active,anchor,entity,now,numeric){
  if(!entityId(entity)||!entity.startsWith(numeric?'sensor.':'light.')||!active()||!Number.isFinite(now))return null;
  const selected={anchor,entity},start=now-7200000;
  let timer;
  try{
    const check=async()=>{
      if(!active())return null;
      const chosen=(await readStockHabitusInventory(facade,active,selected)).selected;
      return active()&&chosen?.member?.id===entity&&(!numeric||chosen.member.numeric!==null)?chosen:null;
    };
    const before=await check();
    if(!before||!active())return null;
    const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),12000);});
    const result=await Promise.race([facade.callWS({type:'history/history_during_period',
      start_time:new Date(start).toISOString(),end_time:new Date(now).toISOString(),
      entity_ids:[entity],include_start_time_state:false,minimal_response:true,
      no_attributes:true,significant_changes_only:false}),deadline]);
    const after=await check();
    if(!after||after.tag!==before.tag)return null;
    return (numeric?normalizeStockSensorHistory:normalizeStockLightHistory)(result,entity,start,now);
  }catch{return null;}finally{clearTimeout(timer);}
}
export const readStockLightHistory=(facade,active,anchor,entity,now=Date.now())=>readStockHistory(facade,active,anchor,entity,now,false);
export const readStockSensorHistory=(facade,active,anchor,entity,now=Date.now())=>readStockHistory(facade,active,anchor,entity,now,true);
export function mountStockHabitusInventory(host,{facade,active=()=>true}={}){
  const doc=host.ownerDocument, element=(tag,text='')=>{const el=doc.createElement(tag);el.textContent=text;return el;};
  const action=element('button','Bestand aus Home Assistant lesen');action.type='button';
  const status=element('p','Nur Zuordnungen über direkte Labels. Keine Steuerung.');status.setAttribute('role','status');
  const content=element('div');let disposed=false,detailPending=false;
  host.replaceChildren(action,status,content);
  action.onclick=async()=>{
   if(disposed||action.disabled||detailPending||!active())return;
   action.disabled=true;content.replaceChildren();status.textContent='Aktueller Bestand wird gelesen …';
   const result=await readStockHabitusInventory(facade,()=>!disposed&&active());
   if(disposed||!active()||!host.contains(action))return;
   action.disabled=false;
   status.textContent=({current:'Geladene Habitus-Zonen: '+result.zones.length+'.',
    unavailable:'Bestand nicht verfügbar oder nicht freigegeben.',label_missing:'Habitus-Rollenlabel nicht gefunden.',
    limit_exceeded:'Leselimit überschritten. Kein Teilbestand angezeigt.'})[result.status];
   for(const zone of result.zones){
    const details=element('details'), title=element('summary',zoneNavigationName(zone.name)+' · '+
      ({on:'Anwesend',off:'Nicht anwesend',unknown:'Unbekannt'})[zone.presence]);
    title.style.color=zone.presence==='on'?'var(--ps-accent,currentColor)':'var(--ps-text,currentColor)';
    const list=element('ul');details.append(title,list);
    for(const member of zone.members){
     const li=element('li'), card=element('details'), name=element('summary',member.name);
     card.append(name);
     if(member.id.startsWith('camera.')){
      card.append(element('p','Kamera nur in Home Assistant öffnen. Keine Vorschau in PilotSuite.'));
     }else{
      card.append(element('p','Momentaufnahme: '+stockSnapshotText(member)));
      if(member.passiveDevice?.details.length){
       const readings=element('dl');
       for(const row of member.passiveDevice.details)readings.append(element('dt',row.label),element('dd',row.value));
       card.append(readings);
      }
     }
     card.append(element('code',member.id));
     const prepare=element('button','Original in Home Assistant öffnen');prepare.type='button';
     const actions=element('div'), detail=element('div');detail.setAttribute('role','status');
     const relevant=()=>!disposed&&active()&&card.isConnected&&card.open;
     prepare.onclick=async()=>{
      if(detailPending||!relevant())return;
      actions.replaceChildren();
      detailPending=true;prepare.disabled=true;
      try{
       const message=await openStockOriginal(doc,facade,relevant,zone.id,member.id);
       if(relevant())detail.textContent=message;
      }
      finally{detailPending=false;prepare.disabled=false;}
     };
     card.append(prepare,actions,detail);
     const numeric=member.numeric!==null;
     if(member.id.startsWith('light.')||numeric){
      const history=element('button',numeric?'Sensorverlauf der letzten 2 Stunden lesen':'Lichtverlauf der letzten 2 Stunden lesen');history.type='button';
      history.onclick=async()=>{
       if(detailPending||!relevant())return;
       detailPending=true;history.disabled=true;actions.replaceChildren();detail.textContent='Verlauf wird gelesen …';
       try{
        const points=await (numeric?readStockSensorHistory:readStockLightHistory)(facade,relevant,zone.id,member.id);
        if(!relevant())return;
        detail.textContent=points===null?'Verlauf nicht verfügbar.':numeric?'Aufgezeichnete Rohwerte ohne historische Einheit. Lücken werden nicht aufgefüllt; keine durchgehende Messung belegt.':'Recorder-Meldungen. Kein Nachweis für Ursache oder Gerätewirkung.';
        if(!points?.length){if(points)detail.append(element('p','Keine Meldungen im Zeitraum.'));return;}
        const timeline=element('ol');
        for(const row of points)timeline.append(element('li',new Date(row.at).toLocaleString('de-DE')+
          ' · '+((numeric?row.value:({on:'Ein',off:'Aus'})[row.state])??'Lücke')));
        detail.append(timeline);
       }finally{detailPending=false;history.disabled=false;}
      };
      card.append(history);
     }
     li.append(card);list.append(li);
    }
    if(!zone.members.length)details.append(element('p','Keine direkt zugeordneten, lesbaren Entitäten.'));
    content.append(details);
   }
  };
  return ()=>{disposed=true;if(host.contains(action))host.replaceChildren();};
 }
