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
function passiveDevice(id,state,attrs,temperatureUnit,directClimateUnit=false){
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
  // The direct stock controls already use the current HA config unit.
  // Do not label its raw numeric temperatures with a contradictory or
  // unknown State unit. Mode and reported HVAC activity remain readable.
  const readableUnit=!directClimateUnit||['°C','°F'].includes(temperatureUnit)&&
   (!Object.hasOwn(attrs,'unit_of_measurement')||attrs.unit_of_measurement===temperatureUnit);
  if(readableUnit){
   if(finite(attrs.current_temperature))add('Isttemperatur',attrs.current_temperature+unit);
   if(state!=='off'){
    if(finite(attrs.temperature))add('Solltemperatur',attrs.temperature+unit);
    else if(finite(attrs.target_temp_low)&&finite(attrs.target_temp_high)&&attrs.target_temp_low<=attrs.target_temp_high)
     add('Sollbereich',attrs.target_temp_low+' bis '+attrs.target_temp_high+unit);
   }
  }
 }else if(domain==='switch'&&attrs.device_class==='outlet'){
  add('Gerätetyp','Steckdose');
 }else if(domain==='vacuum'&&finite(attrs.battery_level)&&attrs.battery_level>=0&&attrs.battery_level<=100){
  add('Akku',attrs.battery_level+' %');
 }
 return {stateLabel:(domain==='climate'?'Modus: ':'')+states[state],details:rows};
}
export function stockBrightnessPct(raw){
 if(!Number.isInteger(raw)||raw<1||raw>255)return null;
 const pct=raw*100/255;
 return pct<1?pct:Math.round(pct);
}
// A display veto only. Preserve the admitted State and Original identity.
// Number rounds very precise decimal reports near 100. Only humidity's
// upper boundary needs an exact comparison of the already validated text.
function humidityAboveMaximum(value){
 const numeric=Number(value);
 if(numeric!==100)return numeric>100;
 const [mantissa,exponent='0']=value.replace(/^\+/,'').split(/[eE]/);
 const [whole,fraction='']=mantissa.split('.');
 const significant=(whole+fraction).replace(/^0+/,'');
 const order=significant.length-fraction.length+Number(exponent);
 return order>3||order===3&&!/^10*$/.test(significant);
}
export function invalidStockReading({deviceClass:kind,state,numeric,unit}){
 if(kind!=='illuminance'&&kind!=='temperature'&&kind!=='humidity')return false;
 const value=decimal(numeric),min=kind==='illuminance'?unit==='lx'?0:null:
   kind==='humidity'?unit==='%'?0:null:unit==='°C'?-273.15:unit==='°F'?-459.67:unit==='K'?0:null;
 return value===null||state!==numeric||min===null||Number(value)<min||kind==='humidity'&&humidityAboveMaximum(value)||
   Number(value)===0&&/[1-9]/.test(value.split(/[eE]/,1)[0]);
}
export function stockSnapshotText(member){
 if(member.passiveDevice)return member.passiveDevice.stateLabel;
 if(member.id.startsWith('light.')){
  if(member.state==='off')return 'Aus';
  if(member.state==='on'){
   const pct=member.brightnessPct;
   return 'Ein'+(Number.isFinite(pct)&&pct>0&&pct<1?' · <1 %':Number.isInteger(pct)&&pct>=1&&pct<=100?' · '+pct+' %':'');
  }
  return 'Unbekannt';
 }
 if(member.id.startsWith('sensor.')&&invalidStockReading(member))return 'Unbekannt';
 if(member.id.startsWith('sensor.')&&member.numeric!==null&&member.numeric!==undefined)
  return member.numeric+(member.unit?' '+member.unit:'');
 return member.state==='unknown'||member.state==='unavailable'?'Unbekannt':member.state;
}
export function projectStockHabitusInventory(source,directClimateUnit=false){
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
    brightnessPct:id.startsWith('light.')&&state.state==='on'&&!attrs.restored&&!attrs.assumed_state?
      stockBrightnessPct(attrs.brightness):null,
    motionEligible:id.startsWith('binary_sensor.')&&attrs.device_class==='motion'&&
      ['on','off'].includes(state.state)&&!attrs.restored&&!attrs.assumed_state&&
      [...tags].filter(tag=>claims.has(tag)).length===1};
   snapshot.passiveDevice=passiveDevice(id,snapshot.state,attrs,source.temperatureUnit,directClimateUnit===true);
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

 // App-owned stock input: retain only the fields used by the existing projector.
 // The three registry replies are a bounded in-memory scope receipt, never a
 // persistent registry, State cache, or grant. Stock HA owns all current State.
 const directSources=new WeakSet();
 const directFields={
  labels:['label_id'],
  areas:['area_id','labels'],
  entities:['entity_id','id','device_id','area_id','name','original_name','platform','translation_key','modified_at','labels','disabled_by','hidden_by']
 };
 const dataField=(row,key)=>{
  const d=Object.getOwnPropertyDescriptor(row,key);
  if(!d){if(key in row)throw Error('inherited stock field');return undefined;}
  if(!d.enumerable||!Object.hasOwn(d,'value'))throw Error('non-data stock field');
  return d.value;
 };
 const directArray=(rows,max,copy)=>{
  if(!Array.isArray(rows)||rows.length>max)throw Error('invalid stock rows');
  const out=[];
  for(let i=0;i<rows.length;i++){
   const row=dataField(rows,String(i));if(row===undefined)throw Error('sparse stock rows');
   out.push(copy(row));
  }
  return Object.freeze(out);
 };
 const directTags=tags=>directArray(tags,LIMIT.labels,tag=>{
  if(typeof tag!=='string'||!tag||tag.length>256)throw Error('invalid stock tag');
  return tag;
 });
 const directObject=row=>row!==null&&typeof row==='object'&&!Array.isArray(row);
 const scalar=value=>value===null||typeof value==='boolean'||typeof value==='string'&&value.length<=512||typeof value==='number'&&Number.isFinite(value);
 const directMotionUid=value=>typeof value==='string'&&value.length<=512&&value.trim().length>0&&!/[\x00-\x1f\x7f]/.test(value);
 function copyDirectRegistryRow(row,fields){
  if(!directObject(row))throw Error('invalid registry row');
  const out={};
  for(const key of fields){
   const value=dataField(row,key);if(value===undefined)continue;
   if(key==='labels'){out[key]=directTags(value);continue;}
   if(!scalar(value))throw Error('invalid registry field');
   out[key]=value;
  }
  // The actual selected rule/scene read can use the existing full registry
  // identity; the compact frontend registry has no unique_id. Retain only
  // this bounded optional field for those domains in the private snapshot.
  // It is never included in the public stock publication.
  if(fields===directFields.entities&&/^(automation|scene)\.[a-z0-9_]{1,192}$/.test(out.entity_id??'')){
   try{const id=dataField(row,'unique_id');if(typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id))out.unique_id=id;}catch{}
  }
  // Motion history admission can use the same private full Registry receipt.
  // Keep the opaque own uid of binary_sensor rows only, including hidden/other
  // rows for collision denial. Never add it to the public publication.
  if(fields===directFields.entities&&/^binary_sensor\.[a-z0-9_]{1,192}$/.test(out.entity_id??'')){
   try{const id=dataField(row,'unique_id');if(directMotionUid(id))out.unique_id=id;}catch{}
  }
  // A selected finished-run current-State relation may compare exactly the
  // already registered timer/light/switch identity. Same existing private
  // registry response only; retain own opaque identity even for hidden or
  // foreign rows so a collision or missing competitor denies disclosure.
  if(fields===directFields.entities&&(/^(timer|light|switch)\.[a-z0-9_]{1,192}$/.test(out.entity_id??'')||
     out.platform==='zwave_js'&&/^(fan|cover|siren|lock|climate|humidifier|valve|water_heater|vacuum|media_player|alarm_control_panel|lawn_mower|remote)\.[a-z0-9_]{1,192}$/.test(out.entity_id??''))){
   // Z-Wave light capture additionally denies another actuator on the
   // same primary node; these other UIDs are private peer-denial only.
   try{const id=dataField(row,'unique_id');if(directMotionUid(id)&&id.length<=192)out.unique_id=id;}catch{}
  }
  if(fields===directFields.entities&&out.platform==='zwave_js'&&/^light\.[a-z0-9_]{1,192}$/.test(out.entity_id??'')){
   // An omitted/non-normal category is not an ordinary light-capture grant.
   try{if(dataField(row,'entity_category')===null)out.entity_category=null;}catch{}
  }
  // For the role-only existing Original script, the same full registry
  // row reports its category. Missing/accessor does not nominate a role.
  if(fields===directFields.entities&&/^script\.[a-z0-9_]{1,192}$/.test(out.entity_id??'')){
   try{if(dataField(row,'entity_category')===null)out.entity_category=null;}catch{}
  }
  return Object.freeze(out);
 }
 export async function readDirectStockRegistrySnapshot(facade,active=()=>true){
  if(typeof facade?.callWS!=='function'||!active())return null;
  let timer;
  try{
   const reads=Promise.all(Object.entries(operations).map(async([key,type])=>[key,await facade.callWS({type})]));
   const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),12000);});
   const pairs=await Promise.race([reads,deadline]);
   if(!active())return null;
   const source=Object.freeze(Object.fromEntries(pairs.map(([key,rows])=>[key,directArray(rows,LIMIT[key],row=>copyDirectRegistryRow(row,directFields[key]))])));
   if(!active())return null;
   directSources.add(source);return source;
  }catch{return null;}finally{clearTimeout(timer);}
 }
 const directStateFields=['device_class','friendly_name','unit_of_measurement','brightness','media_title','source','volume_level','hvac_action','current_temperature','temperature','target_temp_low','target_temp_high','battery_level'];
 const directWrapperFields=['entity_id','entity_ids','group','is_group','group_members'];
 function directStockStates(source,states){
  if(!directObject(states))return null;
  const rows=[],seen=new Set(),registryIds=new Map(),automationKeys=new Map();
  for(const row of source.entities){
   registryIds.set(row.id,(registryIds.get(row.id)??0)+1);
   if(row.platform==='automation'&&row.entity_id?.startsWith('automation.')&&typeof row.unique_id==='string')
    automationKeys.set(row.unique_id,(automationKeys.get(row.unique_id)??0)+1);
  }
  for(const registered of source.entities){
   const id=registered.entity_id;if(!entityId(id)||seen.has(id))continue;seen.add(id);
   try{
    const row=dataField(states,id);if(!directObject(row)||dataField(row,'entity_id')!==id)continue;
    const state=dataField(row,'state'),attrs=dataField(row,'attributes');if(typeof state!=='string'||state.length>96||!directObject(attrs))continue;
    const attributes={};
    for(const field of directStateFields){const value=dataField(attrs,field);if(value!==undefined&&scalar(value))attributes[field]=value;}
    // An explicitly invalid own climate unit must not become an omitted
    // unit when the direct State copy discards non-scalar/undefined values.
    if(id.startsWith('climate.')&&Object.hasOwn(attrs,'unit_of_measurement')&&!Object.hasOwn(attributes,'unit_of_measurement'))attributes.unit_of_measurement=null;
    for(const field of ['restored','assumed_state'])if(field in attrs)attributes[field]=dataField(attrs,field)!==false;
    for(const field of directWrapperFields)if(field in attrs){dataField(attrs,field);attributes[field]=true;}
    // A noncausal reported run count is presentation only. This optional
    // own field cannot make an unreadable or uncertain State authoritative.
    // The full Registry identity stays private; a malformed optional count
    // must not remove an otherwise readable member.
    let automationCurrent;
    if(id.startsWith('automation.')&&registered.platform==='automation'&&
       registered.hidden_by===null&&registered.disabled_by===null&&
       typeof registered.id==='string'&&/^[a-f0-9]{32}$/.test(registered.id)&&registryIds.get(registered.id)===1&&
       typeof registered.unique_id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(registered.unique_id)&&automationKeys.get(registered.unique_id)===1&&
       ['on','off'].includes(state)&&!attributes.restored&&!attributes.assumed_state){
     try{
      const count=dataField(attrs,'current');
      if(dataField(attrs,'id')===registered.unique_id&&Number.isSafeInteger(count)&&count>=0&&count<=1024)automationCurrent=count;
     }catch{}
    }
    rows.push({entity_id:id,state,attributes,...(automationCurrent===undefined?{}:{automationCurrent})});
   }catch{/* An unreadable current State never becomes a member or anchor. */}
  }
  return rows;
 }
 function uniqueRows(rows,key){
  const found=new Set();
  return rows.every(row=>typeof row[key]==='string'&&!!row[key]&&!found.has(row[key])&&!!found.add(row[key]));
 }
 function freezeProjection(value){
  if(value&&typeof value==='object'&&!Object.isFrozen(value)){for(const child of Object.values(value))freezeProjection(child);Object.freeze(value);}
  return value;
 }
 // Existing zone-end role is presentation only. Count all declarations,
 // including hidden/disabled/unreadable and mis-tagged competitors, before
 // choosing any one current readable original. A name is never a role.
 function directZoneEndScripts(source,zones){
  const role='pilotsuite_zone_end';
  if(!source.labels.some(row=>row.label_id===role))return;
  const tags=new Set(zones.map(zone=>zone.tag)),allAreaTags=new Set(),areas=new Map(),candidates=new Map(),ids=new Map();
  for(const area of source.areas)for(const tag of area.labels){
   allAreaTags.add(tag);
   if(tags.has(tag)){const list=areas.get(tag)??[];list.push(area.area_id);areas.set(tag,list);}
  }
  for(const row of source.entities){
   ids.set(row.id,(ids.get(row.id)??0)+1);
   if(!row.labels.includes(role))continue;
   for(const tag of row.labels)if(tags.has(tag)){
    const list=candidates.get(tag)??[];list.push(row);candidates.set(tag,list);
   }
  }
  for(const zone of zones){
   const rows=candidates.get(zone.tag),owners=areas.get(zone.tag);
   if(rows?.length!==1||owners?.length!==1||zone.tag===role)continue;
   const row=rows[0],member=zone.members.find(item=>item.id===row.entity_id);
   if(!/^script\.[a-z0-9_]{1,192}$/.test(row.entity_id)||row.platform!=='script'||
      typeof row.id!=='string'||!/^[a-f0-9]{32}$/.test(row.id)||ids.get(row.id)!==1||
      row.hidden_by!==null||row.disabled_by!==null||row.device_id!==null||row.entity_category!==null||
      row.area_id!==null&&row.area_id!==owners[0]||row.labels.includes(ROOT)||
      row.labels.some(tag=>tag!==zone.tag&&allAreaTags.has(tag))||
      !member||!['on','off'].includes(member.state))continue;
   zone.endScript=member.id;
  }
 }
 // Complete means all declared roots, not merely the number that survived
 // filtering. A legitimate empty roster is complete; omitted/malformed roots,
 // unknown label metadata, duplicate identities and missing visuals are not.

  // Setup is navigation only, not a zone or a registry grant. A missing
  // root label is meaningful only in the same complete, genuine snapshot
  // with no dangling label references or ambiguous registry rows.
  export function classifyDirectStockZoneSetup(source,states){
   try{
    if(!directSources.has(source)||!directObject(states)||Object.getOwnPropertyNames(states).length>LIMIT.states||
       !uniqueRows(source.labels,'label_id')||!uniqueRows(source.areas,'area_id')||
       !uniqueRows(source.entities,'entity_id')||!uniqueRows(source.entities,'id')||
       source.entities.some(row=>!entityId(row.entity_id)||!/^[a-f0-9]{32}$/.test(row.id)))return null;
    const ids=new Set(source.labels.map(row=>row.label_id));
    if([...ids,...source.areas.map(row=>row.area_id)].some(id=>id.length>256||/[\x00-\x1f\x7f]/.test(id)))return null;
    const tagsValid=row=>Array.isArray(row.labels)&&new Set(row.labels).size===row.labels.length&&row.labels.every(tag=>ids.has(tag));
    if(!source.areas.every(tagsValid)||!source.entities.every(tagsValid))return null;
    const roots=source.entities.some(row=>row.labels.includes(ROOT));
    return ids.has(ROOT)?roots?'available':'no_zone':roots?null:'missing_root_label';
   }catch{return null;}
  }

 export function projectDirectStockHabitus(source,states,temperatureUnit){
  if(!directSources.has(source))return null;
  const current=directStockStates(source,states);if(!current)return null;
  const result=projectStockHabitusInventory({...source,states:current,temperatureUnit},true);
  if(result.status!=='current')return null;
  const labels=new Set(source.labels.map(row=>row.label_id)),rootRows=source.entities.filter(row=>row.labels?.includes(ROOT));
  const tagsValid=row=>Array.isArray(row.labels)&&new Set(row.labels).size===row.labels.length&&row.labels.every(tag=>labels.has(tag));
  const completeRoster=uniqueRows(source.labels,'label_id')&&uniqueRows(source.areas,'area_id')&&uniqueRows(source.entities,'entity_id')&&
   source.areas.every(tagsValid)&&source.entities.every(row=>entityId(row.entity_id)&&tagsValid(row))&&rootRows.length===result.zones.length&&
   rootRows.every(row=>/^binary_sensor\.[a-z0-9_]{1,128}$/.test(row.entity_id))&&
   result.zones.every(zone=>typeof zone.visual_id==='string'&&/^registry:[a-f0-9]{32}$/.test(zone.visual_id))&&
   new Set(result.zones.map(zone=>zone.visual_id)).size===result.zones.length;
  // Retain just the measurement and window classes needed for the direct
  // overview. The admitted current State and existing delivery already own
  // these attributes; no label/name guess, second read or new State model.
  const classes=new Map(),contacts=new Map();for(const row of current){
   const kind=row.attributes.device_class;
   if(completeRoster&&row.entity_id.startsWith('binary_sensor.')&&Object.hasOwn(row.attributes,'device_class')&&
      kind==='window'&&!directWrapperFields.some(key=>Object.hasOwn(row.attributes,key)))classes.set(row.entity_id,kind);
   if(row.entity_id.startsWith('sensor.')&&(kind==='illuminance'||kind==='temperature'||kind==='humidity'))classes.set(row.entity_id,kind);
  }
  const reported=new Map();
  if(completeRoster)for(const row of current)if(row.automationCurrent!==undefined)reported.set(row.entity_id,row.automationCurrent);
  for(const zone of result.zones)for(const member of zone.members){
   const kind=classes.get(member.id);
   if(kind==='window')contacts.set(member.id,contacts.has(member.id)?null:member);
   else if(kind)member.deviceClass=kind;
   if(reported.has(member.id))member.automationCurrent=reported.get(member.id);
  }
  // Only one admitted zone may claim a contact. Use its existing sanitized
  // member.state on every delivery, including unknown for restored/assumed.
  for(const member of contacts.values())if(member)member.windowContact=true;
  if(completeRoster)directZoneEndScripts(source,result.zones);
  return freezeProjection({status:'current',zones:result.zones,completeRoster});
 }

 // Private, synchronous at-read proof for an existing owning App. The
 // caller supplies its exact current lease and local own State-map reader
 // (no I/O). No registry rows, unique_id, transport, permission or History
 // operation are exported to a public publication. The opaque uid can only
 // be compared to one separately supplied exact three-field identity.
 export function readDirectStockMotionIdentity(source,anchor,entity,current,readCurrentStates){
  let retired=false,bound=null;
  const deny=()=>{retired=true;return null;};
  try{
   if(!directSources.has(source)||typeof current!=='function'||typeof readCurrentStates!=='function'||
      current()!==true||typeof anchor!=='string'||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor)||
      !entityId(entity)||!entity.startsWith('binary_sensor.')||anchor===entity)return null;
   // Inspect the entire original admitted registry (even rows not rendered or
   // currently readable). Stock Registry IDs are not names or device IDs.
   if(!uniqueRows(source.entities,'entity_id')||!uniqueRows(source.entities,'id')||
      source.entities.some(row=>!(/^[a-f0-9]{32}$/.test(row.id))))return null;
   const keys=new Set();let selected=null;
   for(const row of source.entities){
    if(!row.entity_id.startsWith('binary_sensor.'))continue;
    if(typeof row.platform!=='string'||!/^[a-z0-9_]{1,128}$/.test(row.platform)||!directMotionUid(row.unique_id))return null;
    const key=JSON.stringify([row.platform,row.unique_id]);if(keys.has(key))return null;
    keys.add(key);if(row.entity_id===entity)selected=row;
   }
   if(!selected||selected.hidden_by!==null||selected.disabled_by!==null)return null;
   const verify=()=>{
    if(retired)return null;
    try{
     if(current()!==true)return deny();
     const states=readCurrentStates();if(current()!==true)return deny();
     const publication=projectDirectStockHabitus(source,states);
     if(publication?.completeRoster!==true)return deny();
     const zone=publication.zones.find(row=>row.id===anchor);
     const occurrences=publication.zones.flatMap(row=>row.members.filter(member=>member.id===entity));
     if(!zone||occurrences.length!==1||zone.members.find(member=>member.id===entity)!==occurrences[0]||
        occurrences[0].motionEligible!==true||!selected.labels.includes(zone.tag)||
        bound&&(zone.tag!==bound.tag||zone.visual_id!==bound.visual_id))return deny();
     // A synchronous owner/map change must never mint or revive an old result.
     if(current()!==true||readCurrentStates()!==states||current()!==true)return deny();
     return zone;
    }catch{return deny();}
   };
   const zone=verify();if(!zone)return null;
   bound={tag:zone.tag,visual_id:zone.visual_id};
   return Object.freeze({anchor,tag:bound.tag,visual_id:bound.visual_id,entity_id:entity,
    platform:selected.platform,registry_id:selected.id,current:()=>!!verify(),
    matchesIdentity(candidate){
     if(!verify())return false;
     let same=false;
     try{
      same=directObject(candidate)&&Reflect.ownKeys(candidate).length===3&&
       dataField(candidate,'entity_id')===entity&&dataField(candidate,'platform')===selected.platform&&
       dataField(candidate,'unique_id')===selected.unique_id;
     }catch{}
     const fresh=verify();return same&&!!fresh;
    }});
  }catch{return deny();}
 }

 // One private, bounded motion batch for the actual owning App. The existing
 // owner supplies its already-admitted full roster key and inexpensive
 // synchronous owner/physical/watch check, plus only current local raw maps.
 // A validation performs exactly one fresh stock projection (not per member).
 // No raw UID, State, Registry row, aggregate projection or transport leaves
 // this receipt. The original source is already immutable and owner-scoped.
 export function readDirectStockMotionBatch(source,pairs,current,readCurrentMaps,expectedRoster){
 return directStockMotionBatch(source,pairs,current,readCurrentMaps,expectedRoster,null);
}

// A distinct exact one-zone selected relevance hypothesis, not a way to
// weaken the original multi-zone Recorder coverage or expose raw identity.
export function readDirectStockZoneRelevanceBatch(source,anchor,pairs,current,readCurrentMaps,expectedRoster){
 if(typeof anchor!=='string')return null;
 return directStockMotionBatch(source,pairs,current,readCurrentMaps,expectedRoster,anchor);
}

function directStockMotionBatch(source,pairs,current,readCurrentMaps,expectedRoster,selectedAnchor){
  let retired=false,bound=null,liveRefs=null;
  const deny=()=>{retired=true;return null;};
  const exact=(value,keys)=>directObject(value)&&Object.isFrozen(value)&&
   [Object.prototype,null].includes(Object.getPrototypeOf(value))&&Reflect.ownKeys(value).length===keys.length&&
   keys.every(key=>Object.hasOwn(value,key));
  const dense=(value,min,max)=>Array.isArray(value)&&Object.getPrototypeOf(value)===Array.prototype&&
   Object.isFrozen(value)&&value.length>=min&&value.length<=max&&Reflect.ownKeys(value).length===value.length+1;
  const anchorId=id=>typeof id==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(id);
  const motionId=id=>entityId(id)&&id.startsWith('binary_sensor.');
  const validUid=value=>{
   if(!directMotionUid(value))return false;
   for(let i=0;i<value.length;i++){
    const c=value.charCodeAt(i);
    if(c>=0xd800&&c<=0xdbff){const n=value.charCodeAt(++i);if(!(n>=0xdc00&&n<=0xdfff))return false;}
    else if(c>=0xdc00&&c<=0xdfff)return false;
   }
   return true;
  };
  const registryId=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
  const rosterKey=zones=>JSON.stringify(zones.map(zone=>[zone.id,zone.tag,zone.visual_id??null,zone.members.map(row=>row.id).sort()]).sort((a,b)=>a[0].localeCompare(b[0])));
  try{
   if(!directSources.has(source)||typeof current!=='function'||typeof readCurrentMaps!=='function'||
      typeof expectedRoster!=='string'||!expectedRoster||expectedRoster.length>1000000||
     selectedAnchor!==null&&!anchorId(selectedAnchor)||!dense(pairs,selectedAnchor===null?2:1,48))return null;
   const requested=[],anchors=new Set(),members=new Set();
   for(let i=0;i<pairs.length;i++){
    const pair=dataField(pairs,String(i));if(!exact(pair,['anchor','entity']))return null;
    const anchor=dataField(pair,'anchor'),entity=dataField(pair,'entity');
    if(!anchorId(anchor)||!motionId(entity)||anchor===entity||members.has(entity))return null;
    anchors.add(anchor);members.add(entity);requested.push({anchor,entity});
   }
   if((selectedAnchor===null?anchors.size<2:anchors.size!==1||!anchors.has(selectedAnchor))||
     [...anchors].some(id=>members.has(id))||current()!==true)return null;
   // Check all immutable original registry identities, including hidden and
   // unrendered competitors. Retain only the selected leaf references.
   if(!uniqueRows(source.entities,'entity_id')||!uniqueRows(source.entities,'id')||
      source.entities.some(row=>!registryId(row.id)))return null;
   const needed=new Set([...anchors,...members]),saved=new Map(),allKeys=new Set();
   for(const row of source.entities){
    if(row.entity_id.startsWith('binary_sensor.')){
     if(typeof row.platform!=='string'||!/^[a-z0-9_]{1,128}$/.test(row.platform)||!validUid(row.unique_id))return null;
     const key=JSON.stringify([row.platform,row.unique_id]);if(allKeys.has(key))return null;allKeys.add(key);
    }
    if(needed.has(row.entity_id)){
     if(row.hidden_by!==null||row.disabled_by!==null)return null;
     saved.set(row.entity_id,row);
    }
   }
   if(saved.size!==needed.size)return null;
   const selectedIds=new Map([...saved].map(([id,row])=>[row.id,id]));
   const selectedKeys=new Map([...saved].map(([id,row])=>[JSON.stringify([row.platform,row.unique_id]),id]));
   const maps=()=>{
    const value=readCurrentMaps();if(!exact(value,['states','entities']))return null;
    const states=dataField(value,'states'),entities=dataField(value,'entities');
    return directObject(states)&&directObject(entities)?{states,entities}:null;
   };
   const optional=(row,key,value)=>{
    const d=Object.getOwnPropertyDescriptor(row,key);
    return d?d.enumerable===true&&Object.hasOwn(d,'value')&&d.value===value:!(key in row);
   };
   const visible=row=>['hidden','hidden_by','disabled','disabled_by'].every(key=>{
    const d=Object.getOwnPropertyDescriptor(row,key);
    return d?d.enumerable===true&&Object.hasOwn(d,'value')&&(d.value===null||d.value===false||key==='hidden'&&d.value===undefined):!(key in row);
   });
   const leaves=({states,entities},baseline=null)=>{
    const refs=new Map();
    for(const [id,row] of saved){
     const live=dataField(entities,id),state=dataField(states,id);
     if(!directObject(live)||!directObject(state)||baseline&&baseline.get(id)!==live||
        dataField(live,'entity_id')!==id||dataField(live,'platform')!==row.platform||!visible(live)||
        !optional(live,'id',row.id)||!optional(live,'registry_id',row.id)||!optional(live,'unique_id',row.unique_id))return null;
     const labels=directTags(dataField(live,'labels'));
     if(new Set(labels).size!==labels.length||JSON.stringify([...labels].sort())!==JSON.stringify([...row.labels].sort()))return null;
     const attrs=dataField(state,'attributes'),value=dataField(state,'state');
     if(dataField(state,'entity_id')!==id||!directObject(attrs)||typeof value!=='string'||
        ['restored','assumed_state'].some(field=>field in attrs&&dataField(attrs,field)!==false))return null;
     const kind=dataField(attrs,'device_class');
     if(members.has(id)?kind!=='motion'||!['on','off'].includes(value)||directWrapperFields.some(field=>field in attrs):
        !['presence','occupancy'].includes(kind))return null;
     refs.set(id,live);
    }
    return refs;
   };
   const compactNoCollision=entities=>{
    const ids=Object.keys(entities);if(ids.length>LIMIT.entities)return false;
    for(const id of ids){
     const row=dataField(entities,id);if(!directObject(row))return false;
     for(const field of ['id','registry_id']){
      const value=dataField(row,field);if(selectedIds.has(value)&&selectedIds.get(value)!==id)return false;
     }
     if(id.startsWith('binary_sensor.')){
      const platform=dataField(row,'platform'),uid=dataField(row,'unique_id');
      if(typeof platform==='string'&&validUid(uid)){
       const key=JSON.stringify([platform,uid]);if(selectedKeys.has(key)&&selectedKeys.get(key)!==id)return false;
      }
     }
    }
    return true;
   };
   const verify=()=>{
    if(retired)return null;
    try{
     if(current()!==true)return deny();
     const first=maps();if(!first||current()!==true)return deny();
     const refs=leaves(first,liveRefs);if(!refs)return deny();
     const publication=projectDirectStockHabitus(source,first.states);
     if(publication?.completeRoster!==true||rosterKey(publication.zones)!==expectedRoster)return deny();
     const zones=new Map(),occurrences=new Map();
     for(const zone of publication.zones){
      if(anchors.has(zone.id))zones.set(zone.id,zone);
      for(const row of zone.members)if(members.has(row.id)){
       if(occurrences.has(row.id))return deny();
       occurrences.set(row.id,{zone,row});
      }
     }
     if(selectedAnchor!==null){
      const cohort=zones.get(selectedAnchor)?.members.filter(row=>row.motionEligible===true);
      if(!cohort||cohort.length!==members.size||cohort.some(row=>!members.has(row.id)))return deny();
     }
     const rows=[];
     for(const {anchor,entity} of requested){
      const zone=zones.get(anchor),member=occurrences.get(entity),row=saved.get(entity);
      if(!zone||member?.zone!==zone||member.row.motionEligible!==true||!row.labels.includes(zone.tag))return deny();
      rows.push(Object.freeze({anchor,tag:zone.tag,visual_id:zone.visual_id,entity_id:entity,platform:row.platform,registry_id:row.id}));
     }
     if(current()!==true)return deny();
     const last=maps();if(!last||last.states!==first.states||last.entities!==first.entities||current()!==true)return deny();
     // Same raw map/leaf ownership and all supplied compact identity fields
     // must still agree after the projection. No second projection or cache.
     if(!leaves(last,refs)||!compactNoCollision(last.entities))return deny();
     if(!bound){bound=Object.freeze(rows);liveRefs=refs;}
     return bound;
    }catch{return deny();}
   };
   if(!verify())return null;
   return Object.freeze({rows:bound,current:()=>!!verify(),matchesIdentities(candidates){
    let same=false;
    try{
     if(dense(candidates,requested.length,requested.length)){
      same=requested.every(({entity},i)=>{
       const candidate=dataField(candidates,String(i)),row=saved.get(entity);
       return exact(candidate,['entity_id','platform','unique_id'])&&dataField(candidate,'entity_id')===entity&&
        dataField(candidate,'platform')===row.platform&&dataField(candidate,'unique_id')===row.unique_id;
      });
     }
    }catch{}
    return !!verify()&&same;
   }});
  }catch{return deny();}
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

 // The normal owning App receives its already-admitted publication. It does
 // not call the old stock reader again, create a second dashboard, or mint a
 // stock/native action. Older standalone read-only views retain their path.
// Existing selected stock card only. Publication and transport authority stay
// with its direct owning App; this binds no HA data, service or subscription.
// The selected camera card is the only camera presentation owner. A camera
// mount must be attached and currently visible before the owner can read a
// still; unlike a plain control, it has an explicit local media lifetime.
function directStockCameraCardVisible(card){
 try{
  const doc=card.ownerDocument,win=doc.defaultView,r=card.getBoundingClientRect();
  if(!card.isConnected||doc.hidden||doc.visibilityState==='hidden'||card.closest('[hidden],[aria-hidden="true"]')||
     !Number.isFinite(win.innerWidth)||!Number.isFinite(win.innerHeight)||win.innerWidth<=0||win.innerHeight<=0||
     ![r.width,r.height,r.top,r.right,r.bottom,r.left].every(Number.isFinite)||r.width<=0||r.height<=0||
     r.bottom<=0||r.top>=win.innerHeight||r.right<=0||r.left>=win.innerWidth)return false;
  for(let n=card.parentNode;n&&n!==doc;n=n.parentNode??n.host)if(n.localName==='details'&&n.open!==true)return false;
  const style=win.getComputedStyle(card);return style.display!=='none'&&style.visibility==='visible';
 }catch{return false;}
}
export function bindDirectStockMemberActions(owner,card,{facade,publication,anchor,member,active,layoutCurrent,claimCamera,cameraVisibility,presentationName,identityNotice,originalOnly=false}={}){
  const own=(o,k)=>{try{const d=o&&typeof o==='object'&&Object.getOwnPropertyDescriptor(o,k);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;}catch{return undefined;}};
  const dense=(a,n)=>Array.isArray(a)&&a.length<=n&&Reflect.ownKeys(a).length===a.length+1&&
    Array.from({length:a.length},(_,i)=>own(a,String(i))).every(v=>v!==undefined);
  const match=(p,entity,verify=false)=>{
    try{
      const current=own(p,'current'),zones=own(p,'zones');
      if(own(p,'status')!=='current'||own(p,'completeRoster')!==true||typeof current!=='function'||verify&&current()!==true||!dense(zones,128))return null;
      const rows=zones.filter(z=>own(z,'id')===anchor);if(rows.length!==1)return null;
      const zone=rows[0],tag=own(zone,'tag'),members=own(zone,'members');
      if(typeof tag!=='string'||!tag||!dense(members,2048))return null;
      const found=members.filter(r=>own(r,'id')===entity);if(found.length!==1)return null;
      const row=found[0],name=own(row,'name');
      if(typeof name!=='string'||!name.trim()||name.length>128)return null;
      return {row,name,tag,visual:own(zone,'visual_id')};
    }catch{return null;}
  };
  const doc=owner?.ownerDocument,win=doc?.defaultView,root=owner?.getRootNode?.(),
    outer=owner?.parentNode,parent=card?.parentNode,entity=own(member,'id'),contract=own(facade,'panelContract'),
    read=own(facade,'readDirectStockPublication'),mount=own(facade,'mountDirectStockControl'),open=own(facade,'openDirectStockOriginal'),
    cameraMount=own(facade,'mountDirectStockCamera'),isCamera=typeof entity==='string'&&entity.startsWith('camera.'),camera=isCamera&&typeof cameraMount==='function'&&typeof claimCamera==='function'&&typeof cameraVisibility==='function',
    actionMount=originalOnly===true?null:isCamera?(camera?cameraMount:null):mount;
  if(!doc||!win||!root||!outer||!parent||card?.localName!=='details'||typeof active!=='function'||
     !/^binary_sensor[.][a-z0-9_]{1,192}$/.test(anchor??'')||!entityId(entity)||own(contract,'mode')!=='stock'||own(contract,'appDirect')!==true||
     typeof read!=='function'||typeof actionMount!=='function'&&typeof open!=='function')return null;
  const lease=own(publication,'current'),before=match(publication,entity);if(!before||before.row!==member)return null;
  let retired=false,physicalLost=false,control=null,attempt=null,operation=null,latestOperation=null,epoch=0,wasOpen=false,latest=null,cameraLife=null,cameraRelease=null;
  const slot=doc.createElement('div'),status=doc.createElement('p');
  status.setAttribute('role','status');status.hidden=true;
  const original=typeof open==='function'?doc.createElement('button'):null;
  let originalLabel=null;
  const refreshOriginalLabel=()=>{
    if(!original)return;
    let label=before.name;
    try{const value=typeof presentationName==='function'?presentationName():null;if(typeof value==='string'&&value.trim()&&value.length<=512)label=value;}catch{}
    if(originalLabel!==label){originalLabel=label;original.setAttribute('aria-label',original.textContent+': '+label);}
  };
  if(original){original.type='button';original.textContent='Original in Home Assistant öffnen';refreshOriginalLabel();original.disabled=true;}
  const physical=()=>owner.isConnected&&card.isConnected&&owner.ownerDocument===doc&&card.ownerDocument===doc&&
    owner.parentNode===outer&&card.parentNode===parent&&owner.getRootNode()===root&&card.getRootNode()===root&&owner.contains(card)&&doc.defaultView===win;
  const localOwnerPresent=()=>{
    try{
      return !doc.hidden&&doc.visibilityState!=='hidden'&&physical()&&active()===true&&own(facade,'panelContract')===contract&&
         own(contract,'mode')==='stock'&&own(contract,'appDirect')===true&&own(facade,'readDirectStockPublication')===read&&
         own(facade,'mountDirectStockControl')===mount&&own(facade,'openDirectStockOriginal')===open&&(!camera||own(facade,'mountDirectStockCamera')===cameraMount);
    }catch{return false;}
  };
  const localCurrent=()=>{
    if(retired)return false;
    if(physicalLost||!localOwnerPresent()){stop();return false;}
    return true;
  };
  const ownerCurrent=()=>{
    if(!localCurrent())return false;
    try{
      if(!match(publication,entity,true)){stop();return false;}
      const value=Reflect.apply(read,facade,[]),next=match(value,entity,true);
      if(!localCurrent()||own(value,'current')!==lease||!next){stop();return false;}
      if(typeof layoutCurrent==='function'&&(layoutCurrent(value)!==true||!localCurrent())){stop();return false;}
      if(next.tag!==before.tag||next.visual!==before.visual||next.name!==before.name){stop('identity');return false;}
      latest=next.row;return true;
    }catch{stop();return false;}
  };
  const visible=node=>{
    try{const r=node.getBoundingClientRect(),style=win.getComputedStyle(node);
      return node.isConnected&&node.ownerDocument===doc&&!node.closest('[hidden],[aria-hidden="true"]')&&
        Number.isFinite(r.width)&&Number.isFinite(r.height)&&r.width>0&&r.height>0&&style.display!=='none'&&style.visibility==='visible';
    }catch{return false;}
  };
  const cameraReady=()=>{try{return camera&&directStockCameraCardVisible(card)&&cameraVisibility()===true;}catch{return false;}};
  const mounted=()=>slot.parentNode===card&&status.parentNode===card&&(!original||original.parentNode===card);
  const present=()=>{
    if(!localCurrent())return false;if(!mounted()){stop();return false;}
    if(card.open!==true||!visible(card)){if(wasOpen)clear();return false;}
    return ownerCurrent();
  };
  function dropCamera(){
    // Invalidate before invoking the exact local disposer. Keep the claim
    // until teardown completes, and poison this camera lane if cleanup
    // cannot be confirmed. A late callback never owns a subsequent card.
    if(!camera)return;
    const token=attempt,life=cameraLife,node=control,release=cameraRelease;
    if(token)token.closed=true;cameraLife=null;cameraRelease=null;control=null;
    let clean=true;try{if(life)clean=Reflect.apply(life.dispose,life.owner,[])===true;}catch{clean=false;}
    finally{
      try{if(node)node.remove();}catch{clean=false;}
      if(release)release(clean);
    }
  }
  function clear(){
    if(camera)dropCamera();
    epoch++;wasOpen=false;attempt=null;operation=null;latestOperation=null;
    if(control?.parentNode===slot)control.remove();control=null;
    if(original){original.disabled=true;original.setAttribute('aria-busy','false');}
    status.hidden=true;status.textContent='';
  }
  function stop(reason){
    if(retired)return;retired=true;clear();card.removeEventListener('toggle',sync);
    // Only the selected inventory offers this return path. Actions stay retired.
    if(reason==='identity'&&identityNotice&&!physicalLost&&mounted()&&localOwnerPresent()&&
       !physicalLost&&!doc.hidden&&doc.visibilityState!=='hidden'&&physical()&&mounted()){
      status.textContent=identityNotice;status.hidden=false;
    }else if(status.parentNode===card)status.remove();
    if(slot.parentNode===card)slot.remove();
    if(original?.parentNode===card){original.onclick=null;original.remove();}
  }
  function sync(){
    // The existing route delivery already checked the complete publication.
    // Closed cards stay disabled without projecting the whole stock again.
    if(!localCurrent())return false;
    if(!mounted()){stop();return false;}
    // Existing draw supplies the same current presentation label. Do not
    // re-project a closed card or change its technical before.name receipt.
    refreshOriginalLabel();
    if(card.open!==true||!visible(card)){if(wasOpen)clear();return true;}
    if(!ownerCurrent())return false;
    if(control&&control.parentNode!==slot){stop();return false;}
    if(!wasOpen){wasOpen=true;epoch++;}
    if(original)original.disabled=!visible(original);
    // A formerly unavailable projected State may now be fresh. Retry only a
    // pure mount on the changed current State, never an action or a read.
    const state=own(latest,'state');if(!camera&&attempt?.closed&&attempt.state!==state)attempt=null;
    if(camera){
      if(!cameraReady()){if(cameraLife)dropCamera();return true;}
      if(cameraLife){
        const life=cameraLife;try{if(!life.current()||Reflect.apply(life.sync,life.owner,[])!==true||!life.current()){if(cameraLife===life)dropCamera();}}catch{if(cameraLife===life)dropCamera();}
        return !retired;
      }
    }
    if(typeof actionMount==='function'&&!attempt){
      const token={epoch,state,mounted:false,closed:false};attempt=token;
      const current=()=>{
        if(attempt!==token||token.closed||epoch!==token.epoch||!present())return false;
        if(token.mounted&&(!control||control.parentNode!==slot||!control.isConnected)){stop();return false;}
        if(camera&&!cameraReady()){dropCamera();return false;}
        return true;
      };
      try{
        if(camera){
          const release=claimCamera(card,()=>{card.open=false;clear();});
          if(typeof release!=='function'){token.closed=true;return true;}cameraRelease=release;
          const value=Reflect.apply(cameraMount,facade,[{anchor,entity,name:before.name,isCurrent:current}]);
          const node=own(value,'node'),activate=own(value,'activate'),dispose=own(value,'dispose'),refresh=own(value,'sync');
          if(!value||!Object.isFrozen(value)||Reflect.ownKeys(value).length!==4||typeof activate!=='function'||typeof dispose!=='function'||typeof refresh!=='function'){
            dropCamera();return true;
          }
          // No transport may start until activate, after insertion.
          // An already-connected foreign node is not our mount and its
          // lifecycle is not ours to dispose. A validated detached
          // lifecycle is disposed if current ownership then races.
          const detached=()=>typeof win.HTMLElement==='function'&&node instanceof win.HTMLElement&&node.ownerDocument===doc&&node.isConnected===false&&node.parentNode===null;
          if(!detached()){dropCamera();return true;}
          cameraLife={owner:value,dispose,sync:refresh,current};
          if(!current()||!detached()){dropCamera();return true;}
          control=node;slot.append(node);token.mounted=true;
          if(!current()||Reflect.apply(activate,value,[])!==true||!current())dropCamera();
        }else{
          const node=Reflect.apply(mount,facade,[{anchor,entity,name:before.name,isCurrent:current}]);
          if(typeof win.HTMLElement==='function'&&node instanceof win.HTMLElement&&current()&&node.ownerDocument===doc&&node.isConnected===false&&node.parentNode===null){
            control=node;slot.append(node);token.mounted=true;
            if(!current())stop();
          }else token.closed=true;
        }
      }catch{token.closed=true;if(camera)dropCamera();else{if(control?.parentNode===slot)control.remove();control=null;}}
    }
    return true;
  }
  if(!localCurrent())return null;
  if(original)card.append(original);card.append(slot,status);
  if(original)original.onclick=async event=>{
    if(event?.isTrusted!==true||event.currentTarget!==original||operation||original.disabled||!present()||!visible(original))return;
    // Keep the actual opener focusable for the stock dialog's return. The
    // exact operation token, not a disabled button, denies repeated clicks.
    const token={epoch,opened:false};operation=latestOperation=token;original.setAttribute('aria-busy','true');
    // Settlement ends command authority immediately, but the latest result
    // may still describe this same open card (and only this same attempt).
    const latestNotice=()=>latestOperation===token&&epoch===token.epoch&&present()&&visible(original)&&latestOperation===token&&epoch===token.epoch;
    const current=()=>operation===token&&latestNotice()&&operation===token;
    const onSettled=()=>{if(operation!==token)return;operation=null;original.setAttribute('aria-busy','false');if(present())original.disabled=!visible(original);};
    status.hidden=true;status.textContent='';
    try{
      const result=await Reflect.apply(open,facade,[{anchor,entity,opener:original,event,isCurrent:current,onSettled}]);
      if(latestNotice()){
        token.opened=result==='opened';
        const text=result==='opened'?'':result==='uncertain'?'Home-Assistant-Originaldialog nicht bestätigt. Kein weiterer Dialog geöffnet.':'Home-Assistant-Originaldialog nicht verfügbar.';
        status.textContent=text;status.hidden=!text;
      }
    }catch{if(latestNotice()){status.textContent='Home-Assistant-Originaldialog nicht bestätigt.';status.hidden=false;}}
    finally{if(!token.opened)onSettled();}
  };
  // A caller which already observes its physical route may deliver the
  // same removal records. Only our exact outer camera custody can retire
  // this card; internal still/video replacement is not a lost outer mount.
  const observePhysical=records=>{
    if(retired||physicalLost)return false;
    if(isCamera)for(const record of records)for(const removed of record.removedNodes){
      const owns=target=>!!target&&(removed===target||removed?.nodeType===1&&typeof removed.contains==='function'&&removed.contains(target));
      if([owner,card,slot,status,original,control].some(owns)){physicalLost=true;return false;}
    }
    return !retired&&!physicalLost;
  };
  card.addEventListener('toggle',sync);sync();
  return retired?null:Object.freeze(isCamera?{sync,stop,observePhysical}:{sync,stop});
}

// Optional owner-projected device grouping: presentation only, never a
// device command or an admission. Reject the entire plan rather than infer
// a missing member or use a label/name as a physical identity.
const directPlanOwn=(o,k)=>{try{
 const d=o&&typeof o==='object'&&Object.getOwnPropertyDescriptor(o,k);
 return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;
}catch{return undefined;}};
function directPlanArray(value,max){
 try{
  if(!Array.isArray(value)||value.length>max||Reflect.ownKeys(value).length!==value.length+1)return null;
  const rows=[];for(let i=0;i<value.length;i++){const row=directPlanOwn(value,String(i));if(row===undefined)return null;rows.push(row);}
  return rows;
 }catch{return null;}
}
export function directStockDeviceLayout(zone,completeRoster){
 if(completeRoster!==true)return null;
 const plain=value=>{if(!value||typeof value!=='object'||Array.isArray(value))return false;const proto=Object.getPrototypeOf(value);return proto===null||Object.getPrototypeOf(proto)===null;};
 try{
  const members=directPlanArray(directPlanOwn(zone,'members'),2048),plan=directPlanOwn(zone,'devicePlan');
  if(!members||!plain(plan)||Reflect.ownKeys(plan).length!==2)return null;
  const ids=members.map(member=>directPlanOwn(member,'id'));
  if(ids.some(id=>!entityId(id))||new Set(ids).size!==ids.length)return null;
  const groups=directPlanArray(directPlanOwn(plan,'devices'),128),ungrouped=directPlanArray(directPlanOwn(plan,'ungrouped'),2048);
  if(!groups||!ungrouped)return null;
  const allowed=new Set(ids),used=new Set(),deviceIds=new Set(),devices=[];
  for(const row of groups){
   if(!plain(row)||Reflect.ownKeys(row).length!==3)return null;
   const id=directPlanOwn(row,'id'),name=directPlanOwn(row,'name'),entities=directPlanArray(directPlanOwn(row,'entities'),128);
   if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)||deviceIds.has(id)||
      typeof name!=='string'||!name||name!==name.trim()||name.length>128||/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(name)||
      !entities||entities.length<2)return null;
   deviceIds.add(id);
   for(const entity of entities){if(!allowed.has(entity)||used.has(entity))return null;used.add(entity);}
   devices.push(Object.freeze({id,name,entities:Object.freeze(entities)}));
  }
  const remaining=ids.filter(id=>!used.has(id));
  if(ungrouped.length!==remaining.length||ungrouped.some((id,i)=>id!==remaining[i]))return null;
  return Object.freeze({devices:Object.freeze(devices),ungrouped:Object.freeze(remaining)});
 }catch{return null;}
}
const directDeviceLayoutKey=plan=>plan?.devices.length?plan.devices.map(g=>[g.id,g.name,[...g.entities].sort()]).sort((a,b)=>a[0].localeCompare(b[0])):null;
const directZoneLayoutKey=(zone,plan)=>JSON.stringify([zone.id,zone.members.map(member=>member.id).sort(),directDeviceLayoutKey(plan)]);

// Presentation-only association badge. Use the same already delivered
// complete immutable publication; no State, physical device, location or
// permission inference. The caller owns currentness/retirement of that view.
export function directStockSharedMediaSwitchIds(publication){
 const none=Object.freeze([]);
 try{
  if(!Object.isFrozen(publication)||directPlanOwn(publication,'status')!=='current'||
     directPlanOwn(publication,'completeRoster')!==true||typeof directPlanOwn(publication,'current')!=='function')return none;
  const rawZones=directPlanOwn(publication,'zones'),zones=directPlanArray(rawZones,128);
  if(!zones||!Object.isFrozen(rawZones))return none;
  const anchors=new Set(),tags=new Set(),counts=new Map();let total=0;
  for(const zone of zones){
   const id=directPlanOwn(zone,'id'),tag=directPlanOwn(zone,'tag'),rawMembers=directPlanOwn(zone,'members'),
    members=directPlanArray(rawMembers,2048);
   if(!Object.isFrozen(zone)||!entityId(id)||!id.startsWith('binary_sensor.')||anchors.has(id)||
      typeof tag!=='string'||!tag||tags.has(tag)||!members||!Object.isFrozen(rawMembers)||(total+=members.length)>2048)return none;
   anchors.add(id);tags.add(tag);const seen=new Set();
   for(const member of members){
    const entity=directPlanOwn(member,'id');
    if(!Object.isFrozen(member)||!entityId(entity)||seen.has(entity))return none;
    seen.add(entity);
    if(entity.startsWith('media_player.')||entity.startsWith('switch.'))counts.set(entity,(counts.get(entity)??0)+1);
   }
  }
  return Object.freeze([...counts].filter(([,n])=>n>1).map(([id])=>id).sort());
 }catch{return none;}
}

// Visible measured values from one unambiguous admitted sensor class.
// A dimmer percentage is never room illuminance; unavailable is never zero.
function directStockZoneReadingInputs(zone){
 const members=directPlanArray(directPlanOwn(zone,'members'),2048);if(!members)return null;
 const seen=new Set(),readings={illuminance:[],temperature:[],humidity:[]},lights=[];
 for(const member of members){
  const id=directPlanOwn(member,'id'),kind=directPlanOwn(member,'deviceClass');
  if(!entityId(id)||seen.has(id))return null;seen.add(id);
  const typed=kind==='illuminance'||kind==='temperature'||kind==='humidity';
  if('deviceClass' in member&&(!id.startsWith('sensor.')||!typed))return null;
  if(typed)readings[kind].push(member);
  if(id.startsWith('light.'))lights.push(directPlanOwn(member,'state'));
 }
 return {members,readings,lights};
}
function directStockTypedReading(candidates,kind,completeRoster){
 if(!candidates.length)return {status:'absent'};
 if(candidates.length!==1)return {status:'ambiguous'};
 const member=candidates[0],id=directPlanOwn(member,'id'),numeric=directPlanOwn(member,'numeric'),unit=directPlanOwn(member,'unit'),state=directPlanOwn(member,'state');
 return completeRoster===true&&!invalidStockReading({deviceClass:kind,state,numeric,unit})?
  {status:'known',sample:{id,state,numeric,unit}}:{status:'unavailable'};
}
export function directStockZoneSummary(zone,completeRoster){
 try{
  const input=directStockZoneReadingInputs(zone);if(!input)return [];
  const {readings,lights}=input,lines=[];
  for(const [kind,label] of [['illuminance','Helligkeit'],['temperature','Temperatur'],['humidity','Luftfeuchte']]){
   const reading=directStockTypedReading(readings[kind],kind,completeRoster);
   if(reading.status==='absent')continue;
   lines.push(label+': '+(reading.status==='known'?stockSnapshotText(reading.sample):
    reading.status==='ambiguous'?'Nicht eindeutig':'Unbekannt'));
  }
  if(lights.length)lines.push('Lesbare Lichter: '+(lights.includes('on')?'Ein gemeldet':
    completeRoster===true&&lights.every(state=>state==='off')?'Aus gemeldet':'Unbekannt'));
  return lines;
 }catch{return [];}
}


// House readout is the same current direct publication, not a second model.
// Count HA control reports; a known Device Registry group is not proof of
// electrical independence, physical power, occupancy, scene coverage or
// execution. Hidden/unreadable declarations are only a bounded count.
export function readDirectStockHouseSummary(publication,active,readPublication){
 try{
  if(typeof active!=='function'||typeof readPublication!=='function'||active()!==true)return null;
  const control=id=>typeof id==='string'&&/^(?:light|switch)\.[a-z0-9_]{1,192}$/.test(id);
  const own=directPlanOwn,exact=(value,keys)=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.isFrozen(value)&&
   Reflect.ownKeys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
  const read=value=>{
   if(own(value,'status')!=='current'||!Object.isFrozen(value))return null;
   const complete=own(value,'completeRoster'),lease=own(value,'current'),zones=directPlanArray(own(value,'zones'),128);
   if(typeof complete!=='boolean'||typeof lease!=='function'||!zones)return null;
   const anchors=new Set(),tags=new Set(),visuals=new Set(),all=new Map(),scope=[];let total=0;
   for(const zone of zones){
    const anchor=own(zone,'id'),tag=own(zone,'tag'),visual=own(zone,'visual_id'),presence=own(zone,'presence'),
     members=directPlanArray(own(zone,'members'),2048);
    if(!/^binary_sensor\.[a-z0-9_]{1,192}$/.test(typeof anchor==='string'?anchor:'')||anchors.has(anchor)||
       typeof tag!=='string'||!tag||tag.length>256||tag==='habitus_zone'||tags.has(tag)||
       complete&&(!/^registry:[a-f0-9]{32}$/.test(typeof visual==='string'?visual:'')||visuals.has(visual))||
       !['on','off','unknown'].includes(presence)||!members||(total+=members.length)>2048)return null;
    anchors.add(anchor);tags.add(tag);if(visual!==undefined)visuals.add(visual);
    const ids=new Set(),points=[];
    for(const member of members){
     const id=own(member,'id'),state=own(member,'state');
     if(!entityId(id)||ids.has(id))return null;ids.add(id);
     if(!control(id))continue;
     if(typeof state!=='string'||!state.length||state.length>96)return null;
     const prior=all.get(id);
     if(prior&&prior.raw!==state)return null;
     const row=prior??{raw:state,state:['on','off'].includes(state)?state:'unknown',zones:0};
     row.zones++;all.set(id,row);points.push(id);
    }
    scope.push({anchor,tag,visual,presence,ids:[...ids].sort(),points});
   }
   const witness=own(value,'houseWitness'),links=new Map(),omitted=new Map();let omittedUnion=null;
   if(witness!==undefined){
    const controls=directPlanArray(own(witness,'controls'),2048),byZone=directPlanArray(own(witness,'omittedByZone'),128);
    if(!complete||!exact(witness,['controls','omittedByZone','omittedUnion'])||!controls||!Object.isFrozen(own(witness,'controls'))||
       !byZone||!Object.isFrozen(own(witness,'omittedByZone'))||controls.length!==all.size||byZone.length!==scope.length)return null;
    const groups=new Set();
    for(const row of controls){
     const entity=own(row,'entity'),group=own(row,'group');
     if(!exact(row,['entity','group'])||!all.has(entity)||links.has(entity)||
        !(group===null||Number.isSafeInteger(group)&&group>=1&&group<=controls.length))return null;
     links.set(entity,group);if(group!==null)groups.add(group);
    }
    if([...groups].some(g=>g>groups.size))return null;
    let sum=0,max=0;
    for(const row of byZone){
     const anchor=own(row,'anchor'),count=own(row,'count');
     if(!exact(row,['anchor','count'])||!anchors.has(anchor)||omitted.has(anchor)||!Number.isSafeInteger(count)||count<0||
        (sum+=count)>8192)return null;
     omitted.set(anchor,count);max=Math.max(max,count);
    }
    omittedUnion=own(witness,'omittedUnion');
    if(!Number.isSafeInteger(omittedUnion)||omittedUnion<max||omittedUnion>sum)return null;
   }else if(Object.hasOwn(value,'houseWitness'))return null;
   return {lease,complete,witness,scope,all,links,omitted,omittedUnion,
    key:JSON.stringify([complete,scope.map(z=>[z.anchor,z.tag,z.visual??null,z.ids]).sort((a,b)=>a[0].localeCompare(b[0]))])};
  };
  const initial=read(publication);
  if(!initial||initial.lease()!==true||active()!==true)return null;
  const current=read(readPublication());
  if(!current||current.lease!==initial.lease||current.key!==initial.key||current.witness!==initial.witness||active()!==true)return null;
  const counts=(ids,omitted)=>{
   const controls={total:ids.length,on:0,off:0,unknown:0,unmapped:0,shared:0},groups=new Map();
   for(const id of ids){
    const row=current.all.get(id),group=current.links.get(id);
    controls[row.state]++;if(row.zones>1)controls.shared++;
    if(group===undefined||group===null){controls.unmapped++;continue;}
    const summary=groups.get(group)??{on:false,unknown:false};summary.on ||=row.state==='on';summary.unknown ||=row.state==='unknown';groups.set(group,summary);
   }
   // These are groups OF REPORTED CONTROL POINTS, not device power.
   const registeredGroups={total:groups.size,withReportedOn:0,withOnlyReportedOff:0,withUnknownWithoutOn:0};
   for(const group of groups.values())registeredGroups[group.on?'withReportedOn':group.unknown?'withUnknownWithoutOn':'withOnlyReportedOff']++;
   return Object.freeze({controls:Object.freeze(controls),registeredGroups:Object.freeze(registeredGroups),omitted,
    incomplete:!current.complete||omitted===null||omitted>0||controls.unknown>0||controls.unmapped>0||controls.total===0});
  };
  const presenceSignals={on:0,off:0,unknown:0};
  const zones=current.scope.map(zone=>{
   presenceSignals[zone.presence]++;
   return Object.freeze({anchor:zone.anchor,presenceSignal:zone.presence,...counts(zone.points,current.omitted.get(zone.anchor)??null)});
  });
  const result=Object.freeze({status:'at-read',basis:'readable-direct-light-switch-control-points-only',rootRosterComplete:current.complete,
   presenceSignals:Object.freeze(presenceSignals),zones:Object.freeze(zones),
   union:counts([...current.all.keys()],current.omittedUnion),wholeHouseComplete:false});
  return active()===true&&current.lease()===true&&active()===true?result:null;
 }catch{return null;}
}

// Typed local Styx inquiry only. Existing owner supplies the same current
// publication lease and its synchronous, no-I/O local reader; this is not
// a free-text parser, service grant, new registry read or provider request.
export function readDirectStockStyxMeasurement(publication,anchor,kind,active,readPublication){
 const reply=(code,answer)=>Object.freeze({code,answer:answer+' Kein Geräteauftrag.',choices:Object.freeze([])});
 const unavailable=()=>reply('measurement_unavailable','Kein eindeutiger aktueller Messwert bestätigt.');
 const denied=()=>reply('read_denied','Die aktuelle Home-Assistant-Zuordnung ist nicht bestätigt.');
 const anchorId=id=>typeof id==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(id);
 if(!['illuminance','temperature','humidity','presence'].includes(kind))return reply('type','Bitte wähle genau einen aktuellen Messwert oder das Präsenzsignal.');
 if(!anchorId(anchor))return reply('unknown','Bitte wähle zuerst eine Habitus-Zone.');
 try{
  const lease=directPlanOwn(publication,'current');
  const live=()=>typeof active==='function'&&active()===true&&typeof lease==='function'&&lease()===true&&active()===true;
  if(!live()||typeof readPublication!=='function')return denied();
  const select=value=>{
   if(directPlanOwn(value,'status')!=='current'||directPlanOwn(value,'current')!==lease||directPlanOwn(value,'completeRoster')!==true)return null;
   const zones=directPlanArray(directPlanOwn(value,'zones'),128);if(!zones)return null;
   const ids=new Set(),tags=new Set(),visuals=new Set(),owners=new Map();let total=0,selected=null;
   for(const zone of zones){
    const id=directPlanOwn(zone,'id'),tag=directPlanOwn(zone,'tag'),visual=directPlanOwn(zone,'visual_id');
    if(!anchorId(id)||typeof tag!=='string'||!tag||tag.length>256||tag===ROOT||typeof visual!=='string'||!/^registry:[a-f0-9]{32}$/.test(visual)||
       ids.has(id)||tags.has(tag)||visuals.has(visual))return null;
    ids.add(id);tags.add(tag);visuals.add(visual);
    const members=directPlanArray(directPlanOwn(zone,'members'),2048),seen=new Set();
    if(!members||(total+=members.length)>2048)return null;
    for(const member of members){
     const key=directPlanOwn(member,'id');if(!entityId(key)||seen.has(key))return null;
     seen.add(key);owners.set(key,(owners.get(key)??0)+1);
    }
    if(id===anchor)selected={zone,id,tag,visual};
   }
   if(!selected)return null;
   const rawName=directPlanOwn(selected.zone,'name');
   if(typeof rawName!=='string'||!rawName.trim()||rawName.length>128)return null;
   const name=/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(rawName)?'Ausgewählte Zone':zoneNavigationName(rawName)||'Ausgewählte Zone';
   const scope=[selected.id,selected.tag,selected.visual];
   if(kind==='presence'){
    const state=directPlanOwn(selected.zone,'presence');
    return {scope,name,value:['on','off'].includes(state)?state:null};
   }
   const input=directStockZoneReadingInputs(selected.zone);if(!input)return null;
   const candidates=input.readings[kind],keys=candidates.map(row=>directPlanOwn(row,'id')).sort();
   scope.push(keys.map(id=>[id,owners.get(id)]));
   const reading=directStockTypedReading(candidates,kind,true);
   const shared=keys.some(id=>owners.get(id)!==1);
   return {scope,name,value:shared?{status:'ambiguous'}:reading};
  };
  const initial=select(publication);if(!initial||!live())return denied();
  const read=()=>{if(!live())return null;const fresh=readPublication();return live()?select(fresh):null;};
  const first=read();if(!first||JSON.stringify(first.scope)!==JSON.stringify(initial.scope))return denied();
  const last=read();if(!last||JSON.stringify(last.scope)!==JSON.stringify(first.scope)||!live())return denied();
  if(last.name!==first.name||JSON.stringify(last.value)!==JSON.stringify(first.value))return unavailable();
  if(kind==='presence')return last.value===null?reply('measurement_unavailable',last.name+': Kein belastbares Präsenzsignal bestätigt.'):
   reply('presence',last.name+': Das Präsenzsignal war beim Lesen '+(last.value==='on'?'aktiv':'inaktiv')+'. Das ist kein sicherer Nachweis über Personen.');
  if(last.value.status==='ambiguous')return reply('ambiguous',last.name+': Kein eindeutiger Messwert unter den aktuell lesbaren, direkt zugeordneten Sensoren.');
  if(last.value.status!=='known')return unavailable();
  const {numeric,unit}=last.value.sample;
  return reply('measurement',last.name+': '+(kind==='illuminance'?'Beleuchtungsstärke':kind==='humidity'?'Luftfeuchtigkeit':'Temperatur')+' '+numeric.replace('.',',')+' '+unit+
   '. Beim Lesen gemeldeter Einzelmesswert eines aktuell lesbaren, direkt zugeordneten Sensors.');
 }catch{return denied();}
}

// Reduce one selected dashboard in this call. Never follow an action, use
// card names for membership or retain dashboard objects in the projection.
export function directStockSubrooms(config,publication,zone,actor){
 try{
  const own=directPlanOwn,views=directPlanArray(own(config,'views'),256),index=new Map(),tag=zone.tag,
   pathOK=path=>typeof path==='string'&&/^[a-z0-9][a-z0-9_-]{0,95}$/.test(path)&&!Number.isFinite(Number(path))&&path!=='hass-unused-entities';
  if(!views||'strategy' in config||!pathOK(tag)||publication.completeRoster!==true||
     !publication.zones.includes(zone)||publication.zones.filter(z=>z.tag===tag).length!==1)return [];
  for(const view of views){
   if(!view||typeof view!=='object'||Array.isArray(view))return [];
   const path=own(view,'path');
   if(!('path' in view))continue;
   if(typeof path!=='string'||index.has(path))return [];
   index.set(path,view);
  }
  const visible=view=>{
   if(!view||'strategy' in view||'visibility' in view||'conditions' in view)return false;
   const allowed=own(view,'visible');
   if(!('visible' in view)||allowed===true)return true;
   const users=directPlanArray(allowed,128);
   return users?.every(u=>typeof own(u,'user')==='string'&&Reflect.ownKeys(u).length===1)&&users.some(u=>own(u,'user')===actor);
  };
  const parent=index.get(tag),base='/habitus-zonen/'+tag;
  if(!visible(parent))return [];
  let budget=10000;
  // Only follow stock card containers and explicit display fields. Never
  // infer room membership from action targets, arbitrary IDs or custom UI.
  const single=new Set(['tile','button','entity','light','sensor','thermostat','gauge']);
  const walk=(view,visit)=>{
   const cards=(nodes,section=false,depth=0)=>{
    if(depth>32)throw Error();
    for(const node of directPlanArray(nodes,512)){
     if(--budget<0)throw Error();
     if(!node||typeof node!=='object'||'strategy' in node||'visibility' in node||'conditions' in node||'visible' in node)continue;
     const type=own(node,'type');
     if(type==='grid'||!section&&(type==='vertical-stack'||type==='horizontal-stack')){
      if('cards' in node)cards(own(node,'cards'),false,depth+1);
     }else if(!section&&(single.has(type)||type==='entities'))visit(node,type);
    }
   };
   // Only a stock view determines which collection actually displays cards.
   const type='type' in view?own(view,'type'):'sections' in view?'sections':'masonry';
   if(type!=='sections'&&type!=='masonry'||'panel' in view&&own(view,'panel')!==false)return;
   const sections=type==='sections',other=sections?'cards':'sections';
   if(other in view&&!directPlanArray(own(view,other),0))return;
   const nodes=own(view,sections?'sections':'cards');
   if(Array.isArray(nodes))cards(nodes,sections);
  };
  const paths=new Set(),members=new Set(zone.members.map(m=>m.id)),rooms=[];
  walk(parent,(node,type)=>{
   if(type!=='button'&&type!=='tile')return;
   const tap=own(node,'tap_action'),target=own(tap,'navigation_path');
   if(own(tap,'action')!=='navigate'||typeof target!=='string'||!target.startsWith(base+'-'))return;
   const path=target.slice('/habitus-zonen/'.length);
   if(pathOK(path)&&path.length>tag.length+1&&index.has(path)&&!path.endsWith('-')&&
      !/-(?:geraete|config|diagnose|dokumentation|optionen|auswertung-detail)$/.test(path))paths.add(path);
  });
  if(paths.size>32)return [];
  for(const path of paths){
   const child=index.get(path);
   if(!visible(child)||'back_path' in child&&own(child,'back_path')!==base||
      'subview' in child&&own(child,'subview')!==true||
      publication.zones.some(z=>z!==zone&&(z.tag===path||path.startsWith(z.tag+'-'))))continue;
   const ids=new Set(),add=id=>{if(members.has(id))ids.add(id);};
   walk(child,(node,type)=>{
    if(single.has(type)){add(own(node,'entity'));return;}
    for(const row of directPlanArray(own(node,'entities'),512)??[]){
     if(typeof row==='string')add(row);
     else if(row&&typeof row==='object'&&!('type' in row||'visibility' in row||'visible' in row||'conditions' in row))add(own(row,'entity'));
    }
   });
   if(ids.size>256)return [];
   if(!ids.size)continue;
   const title=own(child,'title'),name=typeof title==='string'&&title.trim()&&title.length<=120&&
    !/[\p{Cc}\p{Cf}]/u.test(title)?title.trim():path;
   rooms.push({path,name,ids});
  }
  // Duplicate captions must not make distinct navigation targets ambiguous.
  if(new Set(rooms.map(r=>directSearchKey(r.name))).size!==rooms.length)for(const room of rooms)room.name=room.path;
  return rooms;
 }catch{return [];}
}

// Filter text only, scoped to the current direct roster lease. No State,
// controls or search text in history. A different owner starts empty.
const directOverviewSearch=new WeakMap();
// Same normalization as workspaceSearchKey in the bundled zone panel.
const directSearchKey=value=>String(value??'').toLocaleLowerCase('de-DE').normalize('NFD')
 .replace(/\p{M}/gu,'').replaceAll('ß','ss');

 export function mountDirectStockHabitusInventory(host,{facade,active=()=>true,selectedAnchor=null,onSelect,onHouseReview,mini=null,roomSource=null}={}){
  const doc=host.ownerDocument,element=(tag,text='')=>{const el=doc.createElement(tag);el.textContent=text;return el;};
  // Canonical App markup already loads this bundled presentation helper
  // before workspace.js. Only labels/order, never admission or command identity.
  const layout=directPlanOwn(doc.defaultView,'PilotSuiteNativeHabitusLayout'),memberLabels=directPlanOwn(layout,'memberLabels'),
   deviceEntryOrder=directPlanOwn(layout,'deviceEntryOrder');
  const displayDeviceOrder=entries=>{
   try{
    if(!Object.isFrozen(layout)||typeof deviceEntryOrder!=='function'||directPlanOwn(doc.defaultView,'PilotSuiteNativeHabitusLayout')!==layout||
       directPlanOwn(layout,'deviceEntryOrder')!==deviceEntryOrder)return entries;
    const projected=Reflect.apply(deviceEntryOrder,layout,[Object.freeze(entries.map(entry=>entry.entities))]);
    const indexes=directPlanArray(projected,2048);
    if(!Object.isFrozen(projected)||!indexes||indexes.length!==entries.length||
       indexes.some(i=>!Number.isSafeInteger(i)||i<0||i>=entries.length)||new Set(indexes).size!==entries.length)return entries;
    return indexes.map(i=>entries[i]);
   }catch{return entries;}
  };
  const displayLabels=zone=>{
   try{
    if(typeof memberLabels!=='function'||directPlanOwn(doc.defaultView,'PilotSuiteNativeHabitusLayout')!==layout||
       directPlanOwn(layout,'memberLabels')!==memberLabels)return null;
    const table=Reflect.apply(memberLabels,layout,[zone.members]);
    return table instanceof Map?table:null;
   }catch{return null;}
  };
  const displayName=(table,member)=>{
   try{const label=table?Map.prototype.get.call(table,member.id):null;return typeof label==='string'&&label.trim()&&label.length<=512?label:member.name;}
   catch{return member.name;}
  };
  const status=element('p','Aktueller Home-Assistant-Bestand');status.setAttribute('role','status');
  const content=element('div');host.replaceChildren(status,content);
  let disposed=false,layoutKey='',layoutLease=null,mounted=[],byZone=new Map(),delivery=null,retired=false,
   cameraOwner=null,cameraPoisoned=false,cameraObserver=null,cameraAutoUsed=false,cameraObservationFailed=false,miniMount=null,miniRetired=false;
  let finder=null,favoriteMount=null;
  const stopFavorites=()=>favoriteMount?.stop();
  const mountFinder=zones=>{
   const overview=selectedAnchor===null,prior=directOverviewSearch.get(layoutLease);
   const transfer=!overview&&prior?.next===selectedAnchor;
   if(prior)prior.next=null;
   const rooms=!overview&&roomSource&&roomSource.path==='habitus-zonen'?roomSource:null;
   if(!overview&&!rooms&&!transfer&&zones[0].members.length<=4)return;
   const tools=element('div'),label=element('label',overview?'Habitus-Zonen suchen':'Geräte und Sensoren suchen'),
    input=element('input'),reset=element('button','Filter zurücksetzen'),count=element('span'),
    only=overview?element('button','Nur anwesende Zonen'):null,
    windows=overview?element('button','Nur offene Fenster'):null;
   tools.className='selection-tools';tools.setAttribute('data-ps-stock-search','true');
   input.type='search';input.autocomplete='off';input.maxLength=96;
   input.placeholder=overview?'Zone, Gerät oder Entität':'Name oder Entitäts-ID';
   input.value=(overview||transfer)?prior?.query??'':'';
   label.append(input);tools.append(label);
   let present=overview&&prior?.present===true,openOnly=overview&&prior?.openOnly===true,unfiltered=false;
   if(only){only.type=windows.type='button';tools.append(only,windows);}
   reset.type='button';count.setAttribute('aria-live','polite');tools.append(reset,count);content.append(tools);
   // The outer route can outlive this finder. Once an edge is lost, its
   // retained callbacks must never update a later mount on the same lease.
   const edges=[[status,host],[content,host],[tools,content],[label,tools],[input,label],[count,tools],[reset,tools]];
   if(only)edges.push([only,tools],[windows,tools]);
   for(let n=host;n&&n!==doc&&edges.length<128;n=n.parentNode)edges.push([n,n.parentNode]);
   let lost=edges.at(-1)?.[1]!==doc;
   const attached=()=>{
    if(lost||disposed||retired)return false;
    if(active()&&!disposed&&!retired&&edges.every(([node,parent])=>node.parentNode===parent&&
     node.isConnected===true&&node.ownerDocument===doc&&node.getRootNode()===doc))return true;
    lost=true;return false;
   };
   let room=null,refreshRooms=null,stopRooms=null;
   const filter=()=>{
    if(!attached())return;
    refreshRooms?.();
    const terms=directSearchKey(input.value).trim().split(/\s+/u).filter(Boolean);
    // Never start a camera preview just because filtering brought it into view.
    if(!overview&&(input.value||room))cameraAutoUsed=true;
    const idle=!present&&!openOnly&&!input.value&&!room;
    if(idle&&unfiltered)return;
    unfiltered=idle;
    let zonesShown=0,cardsShown=0,total=0,unclear=0;
    const mark=(row,hit)=>{
     if(overview){
      if(!hit&&doc.activeElement&&row.contains(doc.activeElement))input.focus();
      if(Boolean(row.hidden)===hit)row.hidden=!hit;
     }else if(row.getAttribute?.('data-ps-stock-miss')!==String(!hit))row.setAttribute('data-ps-stock-miss',String(!hit));
    };
    for(const item of mounted){
     const zone=directSearchKey(item.displayTitle),rest=terms.filter(term=>!zone.includes(term));
     if(openOnly&&item.windowUnknown)unclear++;
     const admitted=(!present||item.present)&&(!openOnly||item.windowOpen),groups=new Set();let matches=0;
     for(const card of item.cards){
      const key=rest.length?directSearchKey([card.group?.name,card.displayName,card.entity].join(' ')):'';
      const hit=admitted&&(!room||room.ids.has(card.entity))&&rest.every(term=>key.includes(term));
      if(hit){matches++;if(card.group)groups.add(card.group);}
      mark(card.li,hit);
     }
     for(const group of item.groups)mark(group.node,groups.has(group));
     const shown=admitted&&(!rest.length||matches>0);
     if(overview){if(item.pin)mark(item.pin,shown);mark(item.details,shown);}
     total+=item.cards.length;cardsShown+=matches;if(shown)zonesShown++;
    }
    const text=(overview?zonesShown+' von '+mounted.length+(mounted.length===1?' Zone':' Zonen')+' · ':'')+
     cardsShown+' von '+total+(total===1?' Karte':' Karten')+
     (unclear?' · In '+unclear+' von '+mounted.length+(mounted.length===1?' Zone':' Zonen')+' fehlen eindeutige Fenstermeldungen.':'')+
     (!overview&&cardsShown<total?' · Geöffnete Karten bleiben sichtbar.':'');
    if(count.textContent!==text)count.textContent=text;
    if(only&&only.getAttribute?.('aria-pressed')!==String(present))only.setAttribute('aria-pressed',String(present));
    if(windows&&windows.getAttribute?.('aria-pressed')!==String(openOnly))windows.setAttribute('aria-pressed',String(openOnly));
    if(reset.hidden!==idle)reset.hidden=idle;
   };
   const change=()=>{
    if(!attached())return;
    if(overview)directOverviewSearch.set(layoutLease,{query:input.value,present,openOnly,next:null});
    filter();
   };
   input.oninput=change;
   if(only)only.onclick=()=>{if(attached()){present=!present;change();}};
   if(windows)windows.onclick=()=>{if(attached()){openOnly=!openOnly;change();}};
   reset.onclick=()=>{if(attached()){input.value='';present=false;openOnly=false;room=null;change();input.focus();}};
   if(rooms){
    const load=element('button','Teilräume anzeigen'),note=element('span','HA-Dashboard „'+rooms.path+'“'),
     options=new Map(),checkEdges=[[load,tools],[note,tools],...edges.filter(([node])=>node!==reset)];
    load.type='button';load.setAttribute('aria-description',note.textContent);note.setAttribute('aria-live','polite');tools.append(load,note);
    let stale=false,busy=false,observer=null;
    const disconnect=()=>{observer?.disconnect();observer=null;};
    const initialEdges=checkEdges.length;
    const clear=()=>{
     disconnect();checkEdges.length=initialEdges;room=null;
     for(const button of options.keys()){
      button.disabled=true;button.textContent='';button.removeAttribute('aria-pressed');button.remove();
     }
     options.clear();
    };
    stopRooms=()=>{
     if(stale)return;
     const filtered=!!room;
     stale=true;clear();load.disabled=true;load.textContent='Teilräume anzeigen';
     note.textContent='Teilräume nicht mehr bestätigt.';
     if(filtered)filter();
    };
    const valid=()=>{
     if(stale)return false;
     try{
      if(attached()&&rooms.current()&&groupedMountCurrent(byZone.get(selectedAnchor))&&
         (!observer||!miniMoved({edges:checkEdges},observer.takeRecords()))&&
         checkEdges.every(([node,parent])=>node.isConnected&&node.ownerDocument===doc&&node.parentNode===parent&&
          !node.hidden&&!node.inert&&node.getAttribute?.('aria-hidden')!=='true'))return true;
     }catch{}
     stopRooms();return false;
    };
    refreshRooms=()=>{
     if(valid())for(const [button,option] of options)button.setAttribute('aria-pressed',String(option===room));
    };
    const clicked=(button,event)=>event?.isTrusted===true&&event.type==='click'&&event.currentTarget===button&&
     event.target===button&&event.eventPhase===2&&event.composedPath?.().includes(tools)&&!button.disabled&&valid();
    load.onclick=async event=>{
     if(busy||!clicked(load,event))return;
     if(options.size){clear();load.textContent='Teilräume anzeigen';note.textContent='HA-Dashboard „'+rooms.path+'“';filter();return;}
     busy=true;load.setAttribute('aria-busy','true');note.textContent='Teilräume werden geprüft …';
     let rows;
     try{
      // Retain these exact edges through selection, including same-turn moves.
      const item=byZone.get(selectedAnchor);
      checkEdges.push([item.details,content],[item.title,item.details],[item.label,item.title]);
      observer=new doc.defaultView.MutationObserver(records=>{if(observer&&miniMoved({edges:checkEdges},records))stopRooms();});
      for(const owner of new Set(checkEdges.map(([,owner])=>owner)))observer.observe(owner,{childList:true});
      rows=await rooms.read(load,event,valid);
     }catch{}
     const ok=valid();busy=false;load.setAttribute('aria-busy','false');
     if(!ok)return;
     if(!rows?.length){clear();note.textContent='Keine eindeutigen Teilräume bestätigt · HA-Dashboard „'+rooms.path+'“';return;}
     note.textContent='Zuordnung beim Abruf. Präsenz und Übersichtswerte gelten für die Gesamtzone.';
     load.textContent='Teilräume ausblenden';
     for(const option of rows){
      const button=element('button','Teilraum: '+option.name);button.type='button';options.set(button,option);tools.append(button);
      checkEdges.push([button,tools]);
      button.onclick=e=>{
       if(options.get(button)===option&&clicked(button,e)){
        room=room===option?null:option;filter();
       }
      };
     }
     refreshRooms();
    };
   }
   return {attached,filter,edges,stopRooms};
  };
  // Same local store and anchor IDs as workspaceFavorites in zone-v27.
  // Only the current overview supplies buttons. Never turn a saved ID into
  // a zone, or prune another currently unreadable zone on a local toggle.
  const mountFavorites=()=>{
   const user=facade.user,actor=user?.id,lease=layoutLease,Observer=doc.defaultView?.MutationObserver;
   if(facade.panelContract.mode!=='stock'||!Object.isFrozen(facade)||!Object.isFrozen(user)||user?.is_admin!==true||typeof actor!=='string'||
      !/^[a-f0-9]{32}$/.test(actor)||typeof Observer!=='function'||!mounted.length||!finder?.attached())return;
   const key='pilotsuite.zone-favorites.v1:'+actor;
   let store,get,set,storeBound=false,pinsAttached=false,painted=false;
   let lost=false,observer=null,record=null,saved=new Set();
   // The existing zone detail and finder/host edges are the initial owner,
   // before *any* storage getter, method lookup or read can run. New pins
   // extend that witness only after our first deliberate local paint.
   const rows=mounted.map(item=>({item,details:item.details,pin:null})),textNodes=new Set(),baseEdges=finder.edges.slice();
   const storeCurrent=()=>{
    try{return doc.defaultView.localStorage===store&&store.getItem===get&&store.setItem===set;}catch{return false;}
   };
   const baseCurrent=()=>{
    try{return !lost&&finder.attached()&&facade.user===user&&layoutLease===lease&&lease()===true&&
     !lost&&doc.defaultView.MutationObserver===Observer&&(!storeBound||storeCurrent());}catch{return false;}
   };
   const read=()=>{
    try{
     if(!storeBound||!intact())return null;
     const raw=Reflect.apply(get,store,[key]);
     if(!intact())return null;
     if(raw===null)return new Set();
     if(typeof raw!=='string'||raw.length>20000)return null;
     const ids=JSON.parse(raw);
     return Array.isArray(ids)&&ids.every(id=>entityId(id)&&id.startsWith('binary_sensor.'))?new Set(ids):null;
    }catch{return null;}
   };
   const clearText=()=>{for(const node of textNodes){node.textContent='';node.remove();}textNodes.clear();};
   const disconnect=()=>{try{observer?.disconnect();}catch{}observer=null;};
   const stop=()=>{
    if(lost)return;lost=true;disconnect();saved.clear();clearText();
    // Retire the captured owned controls, wherever they moved. Never
    // reclaim a displaced device/zone or clear unrelated foreign nodes.
    for(const {item,pin} of rows)if(pin){
     pin.disabled=pin.hidden=true;pin.textContent='';pin.removeAttribute('aria-label');pin.removeAttribute('aria-pressed');pin.remove();
     if(item.pin===pin)item.pin=null;
    }
    content.removeAttribute('data-ps-stock-favorites');
    // Remove preference-derived ordering from the remaining owned rows.
    // Only the original exact zone-detail nodes still in this content move.
    if(painted){
     const order=rows.map(({details})=>details).filter(node=>node.parentNode===content),present=[...content.children].filter(node=>order.includes(node));
     for(let i=0;i<order.length;i++)if(order[i]!==present[i]){
      content.insertBefore(order[i],present[i]);present.splice(present.indexOf(order[i]),1);present.splice(i,0,order[i]);
     }
    }
    if(favoriteMount===record)favoriteMount=null;
   };
   const edges=()=>[...baseEdges,...rows.map(({details})=>[details,content]),...(pinsAttached?rows.flatMap(({pin})=>
    [[pin,content],...[...(pin.childNodes??[])].filter(node=>textNodes.has(node)).map(node=>[node,pin])]):[])];
   const physical=()=>(!pinsAttached||rows.every(({item,pin})=>item.pin===pin&&[...(pin.childNodes??[])].every(node=>textNodes.has(node)))&&
    [...textNodes].every(node=>rows.some(({pin})=>node.parentNode===pin)))&&edges().every(([node,parent])=>
     node.parentNode===parent&&node.isConnected===true&&node.ownerDocument===doc&&node.getRootNode()===doc);
   const moved=(changes,witness)=>Array.from(changes).some(change=>change.type==='childList'&&
    witness.some(([node,parent])=>change.target===parent&&Array.from(change.removedNodes??[]).includes(node)));
   let watched=[];
   const intact=()=>{
    if(lost)return false;
    try{if(observer&&baseCurrent()&&!moved(observer.takeRecords(),watched)&&physical()&&!lost)return true;}catch{}
    stop();return false;
   };
   const arm=()=>{
    // Re-arm the physical edges *before* any owner/store getter in
    // intact(); deliberate local sorting does not create an observation gap.
    if(lost||!physical()){stop();return false;}
    try{
     watched=edges();const witness=watched;
     const next=new Observer(changes=>{if(observer===next&&(moved(changes,witness)||!intact()))stop();});observer=next;
     for(const parent of new Set(witness.map(([,parent])=>parent)))next.observe(parent,{childList:true});
     return intact();
    }catch{stop();return false;}
   };
   const paint=()=>{
    if(!intact()){stop();return false;}
    // These are our synchronous moves, not an external ABA. Drain the
    // preceding witness first; reattach a fresh observer before returning.
    disconnect();clearText();painted=true;
    for(const {item,pin,details} of [...rows].sort((a,b)=>Number(saved.has(b.item.id))-Number(saved.has(a.item.id)))){
     const on=saved.has(item.id);pin.setAttribute('aria-pressed',String(on));pin.textContent=on?'★':'☆';
     for(const node of pin.childNodes??[])if(node.nodeType===3)textNodes.add(node);
     content.append(details,pin);
    }
    pinsAttached=true;return arm();
   };
   record={current:intact,stop};favoriteMount=record;
   if(!arm())return;
   try{
    if(!intact())return;store=doc.defaultView.localStorage;
    if(!intact())return;get=store?.getItem;
    if(!intact())return;set=store?.setItem;
    if(!intact())return;
    if(typeof get!=='function'||typeof set!=='function'){stop();return;}
    storeBound=true;if(!intact())return;
   }catch{stop();return;}
   const initial=read();if(!initial){stop();return;}saved=initial;
   content.setAttribute('data-ps-stock-favorites','true');
   for(const row of rows){
    const {item}=row,pin=row.pin=item.pin=element('button');pin.type='button';pin.className='ps-zone-favorite-toggle';
    const current=()=>intact()&&!doc.hidden&&!item.details.hidden&&!pin.hidden&&!pin.disabled;
    pin.onclick=event=>{
     if(event?.isTrusted!==true||event.currentTarget!==pin||!current())return;
     try{
      const next=read();if(!next){stop();return;}
      if(saved.has(item.id))next.delete(item.id);else next.add(item.id);
      const value=JSON.stringify([...next]);if(value.length>20000)throw Error();
      if(!current())return;
      Reflect.apply(set,store,[key,value]);if(!current())return;
      saved=next;if(paint())pin.focus({preventScroll:true});
     }catch{if(current())status.textContent='Favorit konnte auf diesem Gerät nicht gespeichert werden.';}
    };
   }
   paint();
  };
  const CameraObserver=doc.defaultView?.IntersectionObserver;
  const cameraVisibility=entry=>!cameraObservationFailed&&doc.defaultView?.IntersectionObserver===CameraObserver&&
   (typeof CameraObserver!=='function'||cameraObserver!==null&&entry.cameraIntersecting===true);
  const stopCameraObserver=()=>{cameraObserver?.disconnect();cameraObserver=null;};
  const claimCamera=(card,retireCamera)=>{
   if(disposed||retired||cameraPoisoned||!card.isConnected)return null;
   if(cameraOwner){const previous=cameraOwner;previous.retire();if(cameraOwner||cameraPoisoned||disposed||retired)return null;}
   cameraAutoUsed=true;const token={card,retire:retireCamera};cameraOwner=token;
   return clean=>{if(cameraOwner===token){cameraOwner=null;if(clean!==true)cameraPoisoned=true;}};
  };
  const observeCamera=entry=>{
   if(selectedAnchor===null||typeof directPlanOwn(facade,'mountDirectStockCamera')!=='function'||cameraObservationFailed||typeof CameraObserver!=='function')return;
   try{
    if(!cameraObserver)cameraObserver=new CameraObserver(rows=>{
     if(disposed||retired||cameraPoisoned||cameraObservationFailed)return;
     const item=byZone.get(selectedAnchor);if(!item)return;
     const changed=[];
     for(const row of rows){
      const candidate=item.cards.find(card=>card.card===row.target&&card.camera);
      if(!candidate)continue;
      // Same observed clipping threshold as the original selected-zone
      // camera cards, not merely a positive viewport bounding rectangle.
      candidate.cameraIntersecting=row.isIntersecting===true&&Number.isFinite(row.intersectionRatio)&&row.intersectionRatio>=.01&&row.intersectionRatio<=1;
      if(candidate.cameraIntersecting&&directStockCameraCardVisible(candidate.card)&&candidate.actions&&cardMountCurrent(item,candidate))changed.push(candidate);
     }
     const current=cameraOwner,activeCard=current&&item.cards.find(card=>card.card===current.card);
     if(activeCard&&(!cameraVisibility(activeCard)||!directStockCameraCardVisible(activeCard.card)))activeCard.actions?.sync();
     // A deliberate open may have preceded the first intersection report.
     // Start only that one now-confirmed card; do not activate every row.
     const pending=changed.find(card=>card.card.open===true&&card.card!==cameraOwner?.card);
     if(pending&&!cameraPoisoned){pending.actions.sync();return;}
     if(cameraOwner||cameraAutoUsed||cameraPoisoned)return;
     const next=changed[0];if(!next)return;
     cameraAutoUsed=true;next.card.open=true;next.actions.sync();
    },{threshold:[0,.01]});
    cameraObserver.observe(entry.card);
   }catch{cameraObservationFailed=true;stopCameraObserver();cameraOwner?.retire();}
  };
  const clearSharedNote=card=>{
   const note=card.sharedNote;
   if(note){note.textContent='';note.remove();}
   card.sharedNote=null;
  };
  const paintSharedNote=(item,card,shared)=>{
   if(card.sharedNote&&card.sharedNote.parentNode!==card.li){clearSharedNote(card);card.sharedNoteRetired=true;}
   if(!shared||card.sharedNoteRetired||disposed||retired||status.parentNode!==host||content.parentNode!==host||!cardMountCurrent(item,card)){clearSharedNote(card);return;}
   if(!card.sharedNote){
    const note=element('small','In mehreren Zonen genutzt');note.className='ps-muted';
    note.setAttribute('data-ps-stock-shared-membership','true');card.li.append(note);card.sharedNote=note;
   }
  };
  const stopActions=()=>{for(const item of mounted)for(const card of item.cards){clearSharedNote(card);card.actions?.stop();}};
  const discardGroups=()=>{
   for(const item of mounted)if(item.groups.length){
    for(const card of item.cards)card.li.remove();
    for(const group of item.groups){group.heading.remove();group.list.remove();group.node.remove();}
   }
  };
  // Null-anchor overview only. One passive readout of the exact synchronous
  // publication being drawn; no new renderer, State poll or action control.
  let housePanel=null,houseRetired=false;
  const stopHouse=()=>{
   if(houseRetired)return;houseRetired=true;
   if(housePanel){
    for(const node of [housePanel.title,...housePanel.values,housePanel.scope])node.textContent='';
    if(housePanel.review){
     const review=housePanel.review;
     for(const entry of review.entries.values()){
      entry.eligible=false;entry.button.hidden=entry.button.disabled=true;entry.button.textContent='';entry.button.setAttribute('aria-label','');
      entry.button.remove();entry.row.remove();
     }
     for(const child of [review.heading,review.note,review.status])child.textContent='';
     review.node.hidden=true;review.node.remove();
    }
    housePanel.node.hidden=true;housePanel.node.remove();
   }
   for(const item of mounted)if(item.houseLine){item.houseLine.textContent='';item.houseLine.hidden=true;item.houseLine.remove();}
  };
  const makeHouse=()=>{
   if(selectedAnchor!==null||houseRetired)return;
   const node=element('section'),title=element('h2','Hausübersicht · beim Lesen gemeldet'),presence=element('p'),
    points=element('p'),groups=element('p'),coverage=element('p'),
    scope=element('p','Nur aktuelle HA-Meldungen der zugeordneten Zonen. Kein Nachweis, dass das Haus leer oder ausgeschaltet ist; keine Szenenausführung geprüft.');
   node.setAttribute('data-ps-stock-house-overview','true');node.setAttribute('aria-label','Hausübersicht · gemeldete Zustände');
   const values=[presence,points,groups,coverage];node.append(title,...values,scope);content.append(node);
   const review=typeof onHouseReview==='function'?{
    node:element('div'),heading:element('h3','Haus verlassen · Ein-Meldungen prüfen'),
    note:element('p','Öffnet nur die jeweilige Zone. Dort kannst du bestätigte Geräte, ein vorhandenes Abschaltskript im HA-Original oder Szenen prüfen. Es wird nichts geschaltet.'),
    status:element('p'),list:element('ul'),entries:new Map()
   }:null;
   if(review){
    review.node.setAttribute('data-ps-stock-house-review','true');review.heading.tabIndex=-1;
    review.status.setAttribute('role','status');review.list.hidden=true;
    review.node.append(review.heading,review.note,review.status,review.list);node.append(review.node);
   }
   const edges=[];
   for(let item=node;item&&item!==doc&&edges.length<128;item=item.parentNode??item.host)edges.push([item,item.parentNode??item.host]);
   housePanel={node,title,values,scope,edges,review};
   if(edges.at(-1)?.[1]!==doc)stopHouse();
  };
  const houseCurrent=()=>{
   if(!housePanel||houseRetired||disposed||retired)return false;
   try{
    const {node,title,values,scope,edges,review}=housePanel;
    if(!doc.hidden&&doc.visibilityState!=='hidden'&&host.isConnected===true&&host.ownerDocument===doc&&host.getRootNode()===doc&&
       status.parentNode===host&&content.parentNode===host&&node.parentNode===content&&node.ownerDocument===doc&&node.getRootNode()===doc&&
       edges.every(([item,parent])=>item.ownerDocument===doc&&item.isConnected===true&&(item.parentNode??item.host)===parent&&
        !item.hidden&&!item.inert&&item.getAttribute?.('aria-hidden')!=='true')&&
       node.children.length===values.length+2+(review?1:0)&&[title,...values,scope].every(child=>child.parentNode===node)&&
       (!review||review.node.parentNode===node&&review.node.ownerDocument===doc&&review.node.children.length===4&&
        [review.heading,review.note,review.status,review.list].every(child=>child.parentNode===review.node&&child.ownerDocument===doc)&&
        review.entries.size===mounted.length&&review.list.children.length===mounted.length&&mounted.every(item=>{
         const entry=review.entries.get(item.id);
         return entry?.row.parentNode===review.list&&entry.row.ownerDocument===doc&&entry.button.parentNode===entry.row&&
          entry.row.children.length===1&&entry.button.ownerDocument===doc&&entry.button.getRootNode()===doc;
        }))&&
       mounted.every(item=>item.houseLine?.ownerDocument===doc&&item.houseLine.parentNode===item.title&&
        item.title.parentNode===item.details&&item.details.parentNode===content))return true;
   }catch{}
   stopHouse();return false;
  };
  const houseReviewButtonCurrent=entry=>{
   try{
    if(disposed||retired||!active()){stopHouse();return false;}
    if(!entry.eligible||!houseCurrent()||entry.button.disabled||entry.button.hidden||
       ![entry.button,entry.row,housePanel.review.list,housePanel.review.node].every(n=>n.ownerDocument===doc&&n.isConnected===true&&
         !n.hidden&&!n.inert&&n.getAttribute?.('aria-hidden')!=='true'))return false;
    const style=doc.defaultView.getComputedStyle(entry.button);
    return style.display!=='none'&&style.visibility==='visible'&&[...entry.button.getClientRects()].some(r=>
      Number.isFinite(r.width)&&Number.isFinite(r.height)&&r.width>0&&r.height>0);
   }catch{return false;}
  };
  const makeHouseReview=zone=>{
   const review=housePanel?.review;if(!review||houseRetired)return;
   const row=element('li'),button=element('button');
   row.hidden=button.hidden=button.disabled=true;button.type='button';
   button.setAttribute('data-ps-stock-house-review-zone',zone.id);
   row.append(button);review.list.append(row);
   const entry={row,button,eligible:false};review.entries.set(zone.id,entry);
   button.onclick=event=>{
    if(event?.isTrusted!==true||event.type!=='click'||event.currentTarget!==button||![2,3].includes(event.eventPhase)||
       typeof event.composedPath!=='function')return;
    try{
     const isCurrent=()=>houseReviewButtonCurrent(entry),path=event.composedPath();
     if(!Array.isArray(path)||!path.includes(button)||!path.includes(review.node)||!path.includes(host)||
        !isCurrent())return;
     if(layoutLease()!==true){stopHouse();return;}
     if(!isCurrent())return;
     if(onHouseReview(zone.id,Object.freeze({opener:button,event,isCurrent}))===false)stopHouse();
    }catch{stopHouse();}
   };
  };
  const paintHouseReview=(zone,title,row)=>{
   const review=housePanel?.review,entry=review?.entries.get(zone.id);
   if(!entry||houseRetired)return;
   const eligible=!!row&&row.controls.on>0;
   if(!eligible&&entry.eligible&&doc.activeElement===entry.button&&houseCurrent())review.heading.focus();
   entry.eligible=eligible;entry.row.hidden=entry.button.hidden=entry.button.disabled=!eligible;
   const caption=eligible?'Zone prüfen: '+title+' · '+row.controls.on+' Ein gemeldet':'';
   if(entry.button.textContent!==caption)entry.button.textContent=caption;
   entry.button.setAttribute('aria-label',caption);
  };
  const housePoints=counts=>'Schaltpunkte: '+counts.on+' Ein · '+counts.off+' Aus · '+counts.unknown+' Unbekannt';
  const displayHouse=summary=>{
   if(!houseCurrent())return null;
   const values=summary?[
    'Präsenzsignale der sichtbaren Zonen: '+summary.presenceSignals.on+' aktiv · '+summary.presenceSignals.off+' inaktiv · '+summary.presenceSignals.unknown+' unbekannt.',
    summary.union.controls.total?housePoints(summary.union.controls)+
     (summary.union.controls.shared?' · '+summary.union.controls.shared+' gemeinsam zugeordnet (einmal gezählt)':'')+'.':'Keine lesbaren Schaltpunkte gemeldet.',
    (summary.union.registeredGroups.total?'HA-Gerätegruppen (Schaltpunkte): '+summary.union.registeredGroups.withReportedOn+' mit Ein-Meldung · '+
      summary.union.registeredGroups.withOnlyReportedOff+' nur mit Aus-Meldungen · '+summary.union.registeredGroups.withUnknownWithoutOn+' unklar. ':
      'Keine bestätigte HA-Gerätegruppierung. ')+(summary.union.controls.unmapped===1?'1 Schaltpunkt':summary.union.controls.unmapped+' Schaltpunkte')+' ohne bestätigte Gerätezuordnung.',
    (summary.rootRosterComplete?'':'Zonenbestand nicht vollständig bestätigt. ')+
     (summary.union.omitted===null?'Umfang weiterer zugeordneter Schaltpunkte nicht bestimmbar.':
      'Nicht gelesene direkt registrierte Schaltpunkte: '+summary.union.omitted+'.')]:
    ['Hausübersicht aktuell nicht verfügbar.','','',''];
   for(let i=0;i<values.length;i++)if(housePanel.values[i].textContent!==values[i])housePanel.values[i].textContent=values[i];
   if(housePanel.review){
    const affected=summary?.zones.filter(row=>row.controls.on>0).length??0,review=housePanel.review;
    const message=!summary?'Aktuelle Ein-Meldungen nicht verfügbar.':affected?
     'Zonen mit lesbaren Ein-Meldungen: '+affected+'. Gemeinsam zugeordnete Schaltpunkte können mehrere Zonen betreffen.':
     'Keine Ein-Meldung unter den lesbaren Schaltpunkten. Unbekannte oder nicht gelesene Zustände bleiben offen.';
    if(review.status.textContent!==message)review.status.textContent=message;
    // Keep the list visible while its per-zone focus is revalidated below.
    if(affected)review.list.hidden=false;
   }
   return summary?new Map(summary.zones.map(row=>[row.anchor,row])):null;
  };
  const neutral=()=>{retired=true;finder?.stopRooms?.();stopFavorites();directOverviewSearch.delete(layoutLease);if(selectedAnchor===null)stopHouse();stopMini();stopCameraObserver();stopActions();discardGroups();mounted=[];byZone.clear();layoutKey='';layoutLease=null;content.replaceChildren();status.textContent='Aktueller Home-Assistant-Bestand nicht mehr bestätigt.';};
  const groupCurrent=(item,group)=>group.node.parentNode===item.list&&group.heading.parentNode===group.node&&group.heading.textContent===group.name&&group.list.parentNode===group.node;
  const cardMountCurrent=(item,card)=>item.details.parentNode===content&&item.list.parentNode===item.details&&
    (card.group?groupCurrent(item,card.group)&&card.list===card.group.list:card.list===item.list)&&card.li.parentNode===card.list&&card.card.parentNode===card.li;
  const groupedMountCurrent=item=>item.groups.every(group=>groupCurrent(item,group))&&item.cards.every(card=>cardMountCurrent(item,card));
  // Mini is a presentation child of the selected inventory, not another
  // stock owner or subscription. Only the exact publication already being
  // drawn is handed to the renderer. Pending module load follows the newest
  // delivery on this same mount; it can never reopen a retired mount.
  const miniMoved=(record,records)=>Array.from(records).some(change=>change.type==='childList'&&
   record.edges.some(([node,owner])=>change.target===owner&&Array.from(change.removedNodes??[]).includes(node)));
  const stopPendingMiniObserver=record=>{
   record.pending=false;
   try{record.observer?.disconnect();}catch{}
   record.observer=null;
  };
  const stopMini=()=>{
   if(miniRetired)return;miniRetired=true;
   const record=miniMount;if(!record)return;
   stopPendingMiniObserver(record);
   try{record.handle?.dispose();}catch{}
   if(record.node.parentNode===record.item.details){
    record.node.replaceChildren(element('p','Brain dieser Zone nicht mehr bestätigt.'));
   }else record.node.remove();
  };
  const miniCurrent=record=>{
   if(miniRetired||miniMount!==record||disposed||retired)return false;
   try{
    // B owns its actual mounted renderer. Before that owner exists, the
    // pending placeholder must also witness any removal, even a same-turn
    // detach/reinsert, before the async module continuation can mount it.
    if(record.pending&&(!record.observer||doc.defaultView?.MutationObserver!==record.Observer||
       miniMoved(record,record.observer.takeRecords()))){stopMini();return false;}
    if(active()===true&&!doc.hidden&&doc.visibilityState!=='hidden'&&
       record.lease===layoutLease&&directPlanOwn(record.publication,'current')===record.lease&&
       record.edges.every(([node,owner])=>node.isConnected===true&&node.ownerDocument===doc&&(node.parentNode??node.host)===owner)&&
       record.node.getRootNode()===doc&&record.item.details.parentNode===content&&
       status.parentNode===host&&content.parentNode===host&&groupedMountCurrent(record.item))return true;
   }catch{}
   stopMini();return false;
  };
  const updateMini=(publication,item,zone)=>{
   if(miniRetired||selectedAnchor===null||item.id!==selectedAnchor)return;
   const load=directPlanOwn(mini,'load'),openFull=directPlanOwn(mini,'openFull');
   if(typeof load!=='function'||typeof openFull!=='function')return;
   const visual=directPlanOwn(zone,'visual_id'),lease=directPlanOwn(publication,'current');
   if(!Object.isFrozen(publication)||!Object.isFrozen(zone)||directPlanOwn(publication,'completeRoster')!==true||
      typeof visual!=='string'||!/^registry:[a-f0-9]{32}$/.test(visual)||typeof lease!=='function'){
    if(miniMount)stopMini();return;
   }
   if(miniMount){
    const record=miniMount;
    if(record.visual!==visual||record.lease!==lease||record.tag!==zone.tag||record.item!==item){stopMini();return;}
    record.publication=publication;if(!miniCurrent(record))return;
    if(record.handle)try{if(record.handle.update(publication)!==true)stopMini();}catch{stopMini();}
    return;
   }
   const node=element('section'),edges=[];node.setAttribute('data-ps-stock-selected-mini','true');
   node.setAttribute('aria-label','Brain dieser Zone');node.append(element('p','Brain dieser Zone wird geladen …'));
   item.details.append(node);
   for(let n=node,i=0;n&&n!==doc&&i<128;i++){const owner=n.parentNode??n.host;edges.push([n,owner]);n=owner;}
   const Observer=doc.defaultView?.MutationObserver;
   const record={node,item,visual,tag:zone.tag,lease,publication,edges,handle:null,used:false,pending:true,Observer,observer:null};miniMount=record;
   const current=()=>miniCurrent(record);
   if(!edges.length||edges.at(-1)[1]!==doc||typeof Observer!=='function')return stopMini();
   try{
    record.observer=new Observer(records=>{if(record.pending&&!miniRetired&&miniMoved(record,records))stopMini();});
    for(const owner of new Set(edges.map(([,owner])=>owner)))record.observer.observe(owner,{childList:true});
   }catch{return stopMini();}
   const usable=()=>{
    try{if(!current()||item.details.open!==true)return false;if(lease()===true)return current();}catch{}
    stopMini();return false;
   };
   if(!current())return stopMini();
   const onOpenFull=request=>{
    if(record.used||!request||typeof request!=='object'||!Object.isFrozen(request)||Reflect.ownKeys(request).length!==2||
       directPlanOwn(request,'anchor')!==selectedAnchor||!Object.hasOwn(request,'pose')||!usable())return false;
    record.used=true;
    // W owns the optional local camera receipt and validates its five
    // fields. The navigation still carries only the exact selected anchor.
    try{
     if(openFull(Object.freeze({anchor:selectedAnchor,pose:directPlanOwn(request,'pose')??null}),record.publication,usable)===true)return true;
    }catch{}
    record.used=false;return false;
   };
   // The Mini camera offer owns only the exact existing card title. A
   // temporary physical witness spans the synchronous lease/input checks;
   // observed title displacement (even reattachment) is not recoverable.
   const retiredCameraTitles=new WeakSet();
   const focusCamera=(entity,controlCurrent)=>{
    const entry=item.byMember.get(entity),title=entry?.name,publication=record.publication;
    if(!entry?.camera||!title||retiredCameraTitles.has(title)||publication.completeRoster!==true||
       publication.zones.filter(zone=>zone.members.some(member=>member.id===entity)).length!==1||
       typeof controlCurrent!=='function')return false;
    const physical=()=>entry.name===title&&title.parentNode===entry.card&&title.isConnected&&
     title.ownerDocument===doc&&title.getRootNode()===doc&&item.byMember.get(entity)===entry&&cardMountCurrent(item,entry);
    if(!physical()){retiredCameraTitles.add(title);return false;}
    let probe=null;
    const remains=()=>{
     try{
      if(doc.defaultView?.MutationObserver===Observer&&physical()&&
         !Array.from(probe.takeRecords()).some(change=>change.type==='childList'&&change.target===entry.card&&
          Array.from(change.removedNodes??[]).includes(title)))return true;
     }catch{}
     retiredCameraTitles.add(title);return false;
    };
    try{
     if(doc.defaultView?.MutationObserver!==Observer)return false;
     probe=new Observer(()=>{});probe.observe(entry.card,{childList:true});
     const first=usable();
     if(!remains()||!first)return false;
     const clicked=controlCurrent()===true;
     if(!remains()||!clicked)return false;
     const last=usable();
     if(!remains()||!last||record.publication!==publication||
        title.closest('[hidden],[inert],[aria-hidden="true"]'))return false;
     // This is local navigation only. The existing camera owner chooses
     // a visible still and requires an explicit Livebild action.
     entry.card.open=true;title.focus();
     return doc.activeElement===title;
    }catch{if(probe)remains();return false;}
    finally{try{probe?.disconnect();}catch{}}
   };
   const onFocusDevices=(anchor,entity,controlCurrent)=>{
    if(anchor!==selectedAnchor)return false;
    if(typeof entity==='string'&&/^camera\.[a-z0-9_]{1,192}$/.test(entity))return focusCamera(entity,controlCurrent);
    if(!usable())return false;
    if(entity!==undefined){
     const entry=item.byMember.get(entity);
     if(!entry||entry.name.parentNode!==entry.card)return false;
     if(/^(?:light|switch)\.[a-z0-9_]+$/.test(entity)){
      if(typeof controlCurrent!=='function'||controlCurrent()!==true||entry.name.closest('[hidden],[inert],[aria-hidden="true"]'))return false;
     }else if(!/^(?:binary_)?sensor\./.test(entity))return false;
     entry.card.open=true;entry.name.focus();
     return doc.activeElement===entry.name;
    }
    // Deliberate focus stays on the already mounted device area. There is
    // no second list, hidden full viewer, or automatic card action.
    item.list.tabIndex=-1;item.list.focus();item.list.scrollIntoView?.({block:'start'});
    return doc.activeElement===item.list;
   };
   void (async()=>{
    try{
     const module=await load();
     if(!current()||lease()!==true||!current())return stopMini();
     if(typeof module?.mountDirectStockMini!=='function')return stopMini();
     const take=directPlanOwn(mini,'takeReturnPose');
     const handle=module.mountDirectStockMini(node,{facade,active:current,selectedAnchor,onOpenFull,onFocusDevices,
      ...(typeof take==='function'?{takeReturnPose:()=>usable()?take(record.publication,usable):null}:{})});
     if(!handle||typeof handle.update!=='function'||typeof handle.dispose!=='function')return stopMini();
     if(!current()){handle.dispose();return;}
     record.handle=handle;
     if(handle.update(record.publication)!==true||!current())stopMini();
     else stopPendingMiniObserver(record);
    }catch{stopMini();}
   })();
  };
  const groupedLayoutCurrent=(item,value)=>{
   if(disposed||retired)return false;
   if(!groupedMountCurrent(item)){neutral();return false;}
   try{
    const zones=directPlanArray(directPlanOwn(value,'zones'),128),found=zones?.filter(zone=>directPlanOwn(zone,'id')===item.id);
    if(found?.length===1){const plan=directStockDeviceLayout(found[0],directPlanOwn(value,'completeRoster')===true);
     if(plan&&directZoneLayoutKey(found[0],plan)===item.groupKey&&groupedMountCurrent(item))return true;
    }
   }catch{}
   neutral();return false;
  };
  const roleMember=(zone,complete)=>{
   const id=directPlanOwn(zone,'endScript'),members=directPlanArray(directPlanOwn(zone,'members'),2048);
   return complete===true&&typeof id==='string'&&/^script\.[a-z0-9_]{1,192}$/.test(id)&&
    members?.filter(row=>directPlanOwn(row,'id')===id&&['on','off'].includes(directPlanOwn(row,'state'))).length===1?id:null;
  };
  const roleCurrent=(item,card,value)=>{
   if(card.roleRetired)return false;
   try{
    const zones=directPlanArray(directPlanOwn(value,'zones'),128),found=zones?.filter(zone=>directPlanOwn(zone,'id')===item.id);
    if(found?.length===1&&cardMountCurrent(item,card)&&roleMember(found[0],directPlanOwn(value,'completeRoster'))===card.entity)return true;
   }catch{}
   card.roleRetired=true;return false;
  };
  const draw=publication=>{
   if(disposed||retired||!active()||!host.contains(status)||publication?.status!=='current'||typeof publication.current!=='function'||publication.current()!==true){if(!disposed&&host.contains(status))neutral();else{finder?.stopRooms?.();stopFavorites();if(selectedAnchor===null)stopHouse();stopMini();stopActions();}return;}
   favoriteMount?.current();
   if(disposed||retired)return;
   const zones=selectedAnchor===null?publication.zones:publication.zones.filter(zone=>zone.id===selectedAnchor);
   if(selectedAnchor!==null&&zones.length!==1){neutral();return;}
   const complete=directPlanOwn(publication,'completeRoster')===true;
   status.textContent=complete?'Aktuelle Habitus-Zonen: '+publication.zones.length+'.':'Aktuell zugeordnete, lesbare Habitus-Zonen: '+publication.zones.length+' (Bestand nicht vollständig bestätigt).';
   const plans=zones.map(zone=>directStockDeviceLayout(zone,complete));
   // A State-only reorder does not move existing cards. A changed partition
   // or lease is not an invitation to bind fresh controls on the old mount.
   const key=JSON.stringify([complete,zones.map((zone,i)=>[zone.id,zone.members.map(member=>member.id).sort(),directDeviceLayoutKey(plans[i])]).sort((a,b)=>a[0].localeCompare(b[0]))]);
   if(layoutKey&&(key!==layoutKey||publication.current!==layoutLease)){neutral();return;}
   if(!layoutKey){
    layoutKey=key;layoutLease=publication.current;content.replaceChildren();
    if(selectedAnchor===null)makeHouse();
    finder=mountFinder(zones);
    for(const [index,zone] of zones.entries()){
     const details=element('details'),title=element('summary'),label=element('span'),coverage=element('span'),list=element('ul');
     label.setAttribute('data-ps-stock-zone-title','true');coverage.className='ps-habitus-coverage';coverage.setAttribute('data-ps-stock-zone-summary','true');
     coverage.setAttribute('aria-label','Aktuell gemeldete Werte');coverage.hidden=true;coverage.style.display='none';
     title.append(label,coverage);
     const houseLine=selectedAnchor===null&&!houseRetired?element('span'):null;
     if(houseLine){
      houseLine.setAttribute('data-ps-stock-house-zone','true');houseLine.setAttribute('aria-label','Gemeldete Schaltpunkte dieser Zone');
      houseLine.className='ps-habitus-coverage';houseLine.hidden=true;houseLine.style.display='none';title.append(houseLine);
     }
     if(selectedAnchor===null)makeHouseReview(zone);
     details.open=selectedAnchor===zone.id;details.append(title);
     const open=selectedAnchor===null&&typeof onSelect==='function'?element('button','Zone öffnen'):null;
     if(open){
      open.type='button';details.append(open);
      open.onclick=event=>{
       if(event?.isTrusted!==true||event.currentTarget!==open||disposed||retired||doc.hidden||!active()||
          open.disabled||open.hidden||!open.isConnected||open.ownerDocument!==doc||details.hidden||!details.open||open.parentNode!==details||
          details.parentNode!==content||content.parentNode!==host||layoutLease()!==true)return;
       const search=finder?.attached()?directOverviewSearch.get(layoutLease):null;
       if(search?.query)search.next=zone.id;
       try{onSelect(zone.id);}finally{if(search&&!disposed)search.next=null;}
      };
     }
     details.append(list);
     const cards=[],byMember=new Map(),groups=[];
     // Construct each entity card in its first and only physical parent,
     // before the existing per-member action callbacks can be mounted.
     for(const member of zone.members){
      const li=element('li'),card=element('details'),name=element('summary'),value=element('p'),readings=element('dl'),identity=element('code',member.id);
      card.append(name,value,readings,identity);li.append(card);
      const lightState=member.id.startsWith('light.')?element('span'):null;
      if(lightState){
       lightState.setAttribute('data-ps-stock-light-state','true');lightState.setAttribute('aria-hidden','true');li.append(lightState);
      }
      const entry={card,li,name,value,readings,lightState,list:null,group:null,entity:member.id,camera:member.id.startsWith('camera.')};cards.push(entry);byMember.set(member.id,entry);
     }
     const append=(entry,target,group=null)=>{target.append(entry.li);entry.list=target;entry.group=group;};
     const plan=plans[index],ungrouped=plan?.ungrouped??zone.members.map(member=>member.id);
     // Keep the existing entity card and its Original button; simply place
     // the exact selected role first, before binding any physical actions.
     // Overview and ordinary members retain their existing layout.
     const endId=selectedAnchor===zone.id?roleMember(zone,complete):null;
     const endCard=endId&&ungrouped.includes(endId)?byMember.get(endId):null;
     if(endCard){endCard.zoneEnd=true;endCard.roleRetired=false;endCard.card.open=true;append(endCard,list);}
     // Rank physical groups together with singletons by their first known
     // action domain, so a sensor-only group cannot bury light/media/climate.
     // The first and only card parent is still chosen before binding actions;
     // later State, search and favorites do not move or open these cards.
     const entries=[
      ...(plan?.devices??[]).map(device=>({device,entities:device.entities})),
      ...ungrouped.filter(id=>!endCard||id!==endId).map(id=>({device:null,entities:Object.freeze([id])})),
     ];
     for(const {device,entities} of displayDeviceOrder(entries)){
      if(!device){append(byMember.get(entities[0]),list);continue;}
      const node=element('li'),heading=element('h4',device.name),inner=element('ul');node.setAttribute('data-ps-stock-device-group','true');node.append(heading,inner);list.append(node);
      const group={node,heading,list:inner,name:device.name};groups.push(group);
      for(const id of entities)append(byMember.get(id),inner,group);
     }
     if(!zone.members.length)details.append(element('p','Keine direkt zugeordneten, lesbaren Entitäten.'));
     content.append(details);const item={id:zone.id,title,label,coverage,open,summaryKey:null,cards,byMember,details,list,groups,groupKey:directZoneLayoutKey(zone,plan),...(houseLine?{houseLine}:{})};mounted.push(item);byZone.set(zone.id,item);
    }
    if(selectedAnchor===null&&complete)mountFavorites();
   }
   let houseRows=null;
   if(selectedAnchor===null&&houseCurrent()){
    // The existing owning reader or delivery has just supplied this exact
    // immutable current snapshot to this synchronous draw. Read from it
    // only during this call (not a retained snapshot or new owner read).
    const result=readDirectStockHouseSummary(publication,houseCurrent,()=>publication);
    if(disposed||retired)return;
    if(!active()){neutral();return;}
    houseRows=displayHouse(result);
   }
   const labels=doc.defaultView?.PilotSuiteWorkspaceModel?.zoneNavigationLabels?.(publication.zones.map(({id,name})=>({id,name})));
   for(const zone of zones){
    const item=byZone.get(zone.id);if(!item||item.groups.length&&!groupedMountCurrent(item)){neutral();return;}
    const title=labels?.get(zone.id)||zoneNavigationName(zone.name)||zone.id;
    item.displayTitle=title;item.present=zone.presence==='on';
    item.open?.setAttribute('aria-label','Zone öffnen: '+title);
    item.pin?.setAttribute('aria-label','Favorit: '+title);
    item.label.textContent=title+' · '+({on:'Anwesend',off:'Nicht anwesend',unknown:'Unbekannt'})[zone.presence];
    item.title.style.color=zone.presence==='on'?'var(--ps-accent,currentColor)':'var(--ps-text,currentColor)';
    const summary=directStockZoneSummary(zone,complete);
    if(selectedAnchor===null){
     const contacts=complete?zone.members.filter(m=>m.id.startsWith('binary_sensor.')&&directPlanOwn(m,'windowContact')===true):[];
     item.windowOpen=contacts.some(m=>m.state==='on');
     item.windowUnknown=!contacts.length||contacts.some(m=>m.state!=='on'&&m.state!=='off');
     if(item.windowOpen)summary.push('Fenster offen gemeldet');
    }
    const summaryKey=JSON.stringify(summary);
    if(item.summaryKey!==summaryKey){item.summaryKey=summaryKey;item.coverage.replaceChildren();for(const line of summary)item.coverage.append(element('span',line));
     item.coverage.hidden=!summary.length;item.coverage.style.display=summary.length?'':'none';}
    if(item.houseLine&&!houseRetired){
     const row=houseRows?.get(zone.id),line=row?housePoints(row.controls)+(row.omitted>0?' · Nicht gelesen: '+row.omitted:''):'';
     if(item.houseLine.textContent!==line)item.houseLine.textContent=line;
     item.houseLine.hidden=!line;item.houseLine.style.display=line?'':'none';
    }
    if(selectedAnchor===null)paintHouseReview(zone,title,houseRows?.get(zone.id));
    const names=displayLabels(zone),shared=selectedAnchor===zone.id?new Set(directStockSharedMediaSwitchIds(publication)):null;
    for(const member of zone.members){
     const card=item.byMember.get(member.id);if(!card){neutral();return;}
     if(card.zoneEnd&&!roleCurrent(item,card,publication))card.actions?.stop();
     const name=displayName(names,member);
     card.displayName=card.zoneEnd?(card.roleRetired?'Zone beenden · Originalskript nicht mehr bestätigt':'Zone beenden · '+name):name;
     if(card.name.textContent!==card.displayName)card.name.textContent=card.displayName;
     if(shared&&(member.id.startsWith('media_player.')||member.id.startsWith('switch.')))paintSharedNote(item,card,shared.has(member.id));
     const lightText=card.lightState?stockSnapshotText(member):null;
     if(card.lightState&&card.lightState.textContent!==lightText){
      card.lightState.textContent=lightText;card.name.setAttribute('aria-description',lightText);
     }
     card.value.textContent=card.zoneEnd?(card.roleRetired?'Zone erneut öffnen. Keine Aussage zur Skriptausführung.':
      'Vorhandenes HA-Originalskript. Öffnen startet es nicht. Aktuell gemeldet: '+stockSnapshotText(member)):
      member.id.startsWith('camera.')?'Kamera · Status aus Home Assistant':'Aktuell gemeldet: '+(lightText??stockSnapshotText(member));
     const rows=member.passiveDevice?.details??[];
     const text=JSON.stringify(rows);
     if(card.readingKey!==text){card.readingKey=text;card.readings.replaceChildren();for(const row of rows)card.readings.append(element('dt',row.label),element('dd',row.value));}
     if(selectedAnchor===zone.id&&!card.actionBound){
      card.actionBound=true;
      card.actions=bindDirectStockMemberActions(host,card.card,{facade,publication,anchor:zone.id,member,
       active:()=>!disposed&&!retired&&!card.roleRetired&&active()&&status.parentNode===host&&content.parentNode===host&&cardMountCurrent(item,card),
       identityNotice:'Bedienung und Original nicht mehr bestätigt. Zone über die Zonenübersicht erneut öffnen.',
       layoutCurrent:item.groups.length||card.zoneEnd?value=>(!item.groups.length||groupedLayoutCurrent(item,value))&&(!card.zoneEnd||roleCurrent(item,card,value)):undefined,
       originalOnly:card.zoneEnd===true,claimCamera:card.camera?claimCamera:undefined,
       cameraVisibility:card.camera?()=>cameraVisibility(card):undefined,presentationName:()=>card.displayName});
      if(card.camera&&card.actions)observeCamera(card);
      // A local publication read can synchronously retire the entire owner.
      if(disposed||retired){card.actions?.stop();return;}
     }else card.actions?.sync();
     if(disposed||retired)return;
    }
    updateMini(publication,item,zone);
   }
   finder?.filter();
   if(housePanel?.review&&!houseRetired)housePanel.review.list.hidden=![...housePanel.review.entries.values()].some(entry=>entry.eligible);
  };
  if(facade?.panelContract?.appDirect!==true||typeof facade.readDirectStockPublication!=='function'||typeof facade.watchDirectStockPublication!=='function'){neutral();return ()=>{disposed=true;if(host.contains(status))host.replaceChildren();};}
  draw(facade.readDirectStockPublication());
  if(!retired)delivery=facade.watchDirectStockPublication(draw,()=>{if(!disposed&&host.contains(status))neutral();else{finder?.stopRooms?.();stopFavorites();if(selectedAnchor===null)stopHouse();stopMini();stopActions();}});
  if(!delivery&&!retired)neutral();
  return ()=>{disposed=true;finder?.stopRooms?.();stopFavorites();if(selectedAnchor===null)stopHouse();stopMini();stopCameraObserver();stopActions();discardGroups();delivery?.stop();if(host.contains(status))host.replaceChildren();};
 }

export function mountStockHabitusInventory(host,{facade,active=()=>true,selectedAnchor=null}={}){
  if(facade?.panelContract?.appDirect===true)return mountDirectStockHabitusInventory(host,{facade,active,selectedAnchor});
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
