/** Persistent, admin-authorized native scene editor adapter, not scene.create.
 *
 * Integration must provide fresh permission-checked preview and a verified
 * scenes.yaml backup. In their absence saving stays disabled. All outbound
 * traffic goes through the current HA user's standard authenticated API.
 */
const entityId=/^light\.[a-z0-9_]+$/;
const keys=new Set(['state','color_mode','brightness','color_temp_kelvin',
  'hs_color','xy_color','rgb_color','rgbw_color','rgbww_color']);
const canonical=value=>JSON.stringify(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)));
const normalizedState=value=>{
  if(!value||typeof value!=='object'||Array.isArray(value)||!['on','off'].includes(value.state)||
    Object.keys(value).some(key=>!keys.has(key)))return null;
  if(value.state==='off')return Object.keys(value).length===1?{state:'off'}:null;
  return structuredClone(value);
};
function snapshot(rows, selected){
  const found=new Map(), required=new Set(selected);
  for(const row of Array.isArray(rows)?rows:[]){
    if(!required.has(row?.entity))continue;
    if(found.has(row.entity))return null;
    const value=normalizedState(row.state);
    if(!value)return null;
    found.set(row.entity,value);
  }
  return found.size===required.size?Object.fromEntries(found):null;
}
const matches=(actual,expected)=>actual&&actual.name===expected.name&&actual.id===expected.id&&
  Object.keys(actual.entities??{}).length===Object.keys(expected.entities).length&&
  Object.entries(expected.entities).every(([key,state])=>actual.entities?.[key]&&
    canonical(actual.entities[key])===canonical(state));

export function makeSceneSaver({
  hass, readPreview, verifyBackup, checkLoaded=async()=>false,
  newId=()=>globalThis.crypto.randomUUID().replaceAll('-',''),
}={}){
  let pending=false;
  return async function save({anchor,name,rows,selected,confirmed}={}){
    const targetName=typeof name==='string'?name.trim():'';
    if(pending)return {status:'busy'};
    if(confirmed!==true||hass?.user?.is_admin!==true||typeof hass.callApi!=='function'||
      typeof readPreview!=='function'||typeof verifyBackup!=='function')return {status:'unavailable'};
    if(typeof anchor!=='string'||!anchor||!targetName||targetName.length>120||/[\u0000-\u001f]/.test(targetName)||
      !Array.isArray(selected)||selected.length<1||selected.length>128||
      selected.some(id=>typeof id!=='string'||!entityId.test(id))||new Set(selected).size!==selected.length)
      return {status:'invalid_selection'};
    const expected=snapshot(rows,selected);
    if(!expected)return {status:'invalid_selection'};
    pending=true;
    try{
      const id=newId();
      if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id))return {status:'unavailable'};
      const sceneId='pilotsuite_'+id, path='config/scene/config/'+sceneId;
      // This native endpoint upserts. Never use a user-supplied ID or edit an
      // existing scene. A cryptorandom new key and exact native 404 are required.
      try{await hass.callApi('GET',path);return {status:'id_in_use'};}
      catch(err){if(err?.status_code!==404||err?.body?.message!=='Resource not found')return {status:'unavailable'};}
      const backup=await verifyBackup({file:'scenes.yaml',anchor});
      if(backup?.verified!==true)return {status:'backup_missing'};
      const freshness=await readPreview(anchor);
      if(freshness?.anchor!==anchor)return {status:'changed'};
      const fresh=snapshot(freshness.rows,selected);
      if(!fresh||selected.some(key=>canonical(fresh[key])!==canonical(expected[key])))return {status:'changed'};
      // The backup and preview are asynchronous. Recheck the current editor
      // user before sending a write; the native endpoint checks authorization too.
      if(hass.user?.is_admin!==true)return {status:'unavailable'};
      const payload={id:sceneId,name:targetName,entities:fresh};
      // Native async reload is not proof that the entity exists yet. Even if
      // POST transport fails, GET may verify a persisted change; never retry POST.
      try{await hass.callApi('POST',path,payload);}catch{}
      let stored;
      try{stored=await hass.callApi('GET',path);}catch{return {status:'unconfirmed',sceneId};}
      if(!matches(stored,payload))return {status:'unconfirmed',sceneId};
      let loaded=false;
      try{loaded=await checkLoaded(sceneId)===true;}catch{}
      return {status:loaded?'saved_and_loaded':'saved_loading_unconfirmed',sceneId};
    }catch{
      return {status:'unavailable'};
    }finally{pending=false;}
  };
}
