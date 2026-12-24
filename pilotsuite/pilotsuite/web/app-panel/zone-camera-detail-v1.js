/** Scoped camera detail. Never starts recording, turns cameras on, or logs URLs. */
const CAMERA=/^camera\.[a-z0-9_]+$/;
const NATIVE_HLS=/^\/api\/hls\/[a-f0-9]{32,128}\/master_playlist\.m3u8$/;
const MIME=new Set(['image/jpeg','image/png','image/webp','image/avif']);

// Only these exact registry dependency IDs are retained for the open detail.
// The server already proved membership; this data is invalidation-only.
export function cameraWatchScope(raw,anchor,entity){
  if(raw?.schema!=='pilotsuite/camera-watch/1')return null;
  const valid=(list,min,max)=>Array.isArray(list)&&list.length>=min&&list.length<=max&&
    new Set(list).size===list.length&&list.every(id=>typeof id==='string'&&/^[a-zA-Z0-9_.:-]{1,128}$/.test(id));
  if(!valid(raw.entity_ids,2,2)||!raw.entity_ids.includes(anchor)||!raw.entity_ids.includes(entity)||
     !valid(raw.registry_ids,2,2)||!valid(raw.area_ids,1,2)||!valid(raw.device_ids,0,1)||
     !valid(raw.label_ids,2,2)||!raw.label_ids.includes('habitus_zone'))return null;
  return Object.fromEntries(['entity_ids','registry_ids','area_ids','device_ids','label_ids'].map(key=>[key,[...raw[key]].sort()]));
}
export function cameraScopeAffected(scope,type,data){
  if(!scope||!data||typeof data!=='object')return false;
  const matches=(ids,...values)=>values.some(value=>typeof value==='string'&&ids.includes(value));
  const affected=fields=>{
    if(data.action!=='update')return true;
    if(!data.changes||typeof data.changes!=='object'||Array.isArray(data.changes))return true;
    return Object.keys(data.changes).some(key=>fields.includes(key));
  };
  if(type==='entity_registry_updated'){
    if(matches(scope.entity_ids,data.entity_id,data.old_entity_id)||matches(scope.registry_ids,data.id,data.registry_id))
      return affected(['entity_id','area_id','device_id','labels','disabled_by','hidden_by','unique_id','config_entry_id']);
    // Another directly marked zone anchor may create ambiguous ownership.
    // Only inspect label metadata present in this event, not the global registry.
    if(!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(data.entity_id??''))return false;
    const tag=scope.label_ids.find(value=>value!=='habitus_zone');
    const labels=data.changes?.labels;
    return [data.labels,data.old_labels,data.new_labels,labels,labels?.old,labels?.new,labels?.old_value,labels?.new_value]
      .some(values=>Array.isArray(values)&&values.length<=128&&values.includes(tag));
  }
  if(type==='area_registry_updated')return matches(scope.area_ids,data.area_id,data.old_area_id)&&affected(['labels','area_id']);
  if(type==='device_registry_updated')return matches(scope.device_ids,data.device_id,data.old_device_id)&&affected(['area_id','disabled_by']);
  if(type==='label_registry_updated')return matches(scope.label_ids,data.label_id,data.old_label_id);
  return false;
}

export function nativeCameraStreamPath(value) {
  return typeof value==='string'&&NATIVE_HLS.test(value)?value:null;
}

// Browser receive time only: HA's camera proxy and entity revision do not
// identify the camera's actual capture time (including cached camera frames).
function stillReceipt(value){
  if(!Number.isSafeInteger(value)||value<946684800000||value>Date.now())return 'Abrufzeit im Browser unbekannt';
  try{return 'Abruf im Browser: '+new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'medium'}).format(new Date(value));}
  catch{return 'Abrufzeit im Browser unbekannt';}
}

export function mountZoneCameraDetail(host,{
  anchor,entity,name='Kamera',loadSnapshot,loadStream,attachHls,showHeading=true,scopeCurrent,
}={}) {
  if(typeof anchor!=='string'||!anchor||typeof entity!=='string'||!CAMERA.test(entity))
    throw new TypeError('Invalid camera target');
  const doc=host.ownerDocument;
  const URLApi=doc.defaultView.URL;
  const make=(tag,label='')=>{const el=doc.createElement(tag);el.textContent=label;return el;};
  const region=make('section');region.className='ps-camera-detail';
  const status=make('p');status.setAttribute('role','status');
  const media=make('div');
  if(showHeading)region.append(make('h3',typeof name==='string'?name.slice(0,120):'Kamera'));
  region.append(status,media);
  host.append(region);
  let current=null,closed=false,objectUrl=null,decodingImage=null,video=null,stopTransport=null;
  const clean=()=>{
    current?.controller.abort();current=null;
    try{stopTransport?.();}catch{}stopTransport=null;
    if(video){video.onerror=null;video.pause();video.removeAttribute('src');video.load();video=null;}
    if(decodingImage){decodingImage.removeAttribute('src');decodingImage=null;}
    media.replaceChildren();
    if(objectUrl){URLApi.revokeObjectURL(objectUrl);objectUrl=null;}
  };
  const still=async(blob,active)=>{
    if(!blob||!MIME.has(blob.type)||!Number.isSafeInteger(blob.size)||blob.size<1||blob.size>8_000_000)
      return false;
    const url=URLApi.createObjectURL(blob);objectUrl=url;
    const img=make('img');img.alt='Standbild der Kamera';
    img.referrerPolicy='no-referrer';decodingImage=img;img.src=url;
    let decoded=false;
    try{
      await img.decode();
      if(!active()||objectUrl!==url||!img.naturalWidth||!img.naturalHeight)return false;
      media.append(img);decoded=true;return true;
    }catch{return false;}
    finally{if(decodingImage===img)decodingImage=null;if(!decoded&&objectUrl===url){img.removeAttribute('src');URLApi.revokeObjectURL(url);objectUrl=null;}}
  };
  region.hidden=true;

  async function show({depth,authorized,revision,canStream=false}={}){
    if(closed)return;
    const live=depth==='camera-detail';
    const advanced=live||depth==='camera-preview';
    region.hidden=!advanced;
    if(!advanced||authorized!==true||typeof revision!=='string'||!revision||revision.length>200){
      clean();status.textContent=advanced?'Kamera hier nicht verfügbar.':'';return;
    }
    const key=JSON.stringify([depth,revision,canStream===true]);
    if(current?.key===key)return;
    clean();
    const cycle={key,controller:new AbortController()};
    current=cycle;
    const args={anchor,entity,revision,signal:cycle.controller.signal};
    const active=()=>{
      if(current!==cycle||cycle.controller.signal.aborted||closed||!region.isConnected)return false;
      try{return typeof scopeCurrent!=='function'||scopeCurrent()===true;}catch{return false;}
    };
    if(!active()){clean();status.textContent='';return;}
    status.textContent='Kameradetail wird geladen …';
    let hasImage=false,allowed=false,receipt=null;
    try{
      const answer=typeof loadSnapshot==='function'?await loadSnapshot(args):null;
      if(!active())return;
      allowed=answer?.anchor===anchor&&answer.entity===entity&&answer.revision===revision&&answer.authorized===true;
      if(allowed){
        hasImage=await still(answer.blob,active);
        if(!active())return;
        if(hasImage)receipt=stillReceipt(answer.receivedAt);
      }
    }catch{if(!active())return;}
    // Neither a successful fetch nor the HA state revision proves capture
    // freshness or a currently connected physical camera.
    const stillText=hasImage?'Standbild (kein Livebild) · '+receipt+' · Aufnahmezeit unbekannt.':'Kein Kamerabild verfügbar.';
    const withStill=message=>hasImage?stillText+' '+message:message;
    const fallback=()=>{status.textContent=hasImage?withStill('Livebild nicht verfügbar.'):stillText;};
    if(live)fallback();else status.textContent=stillText;
    if(!live||!allowed||canStream!==true||typeof loadStream!=='function')return;
    const candidate=make('video');
    const native=Boolean(candidate.canPlayType('application/vnd.apple.mpegurl'));
    if(!native&&typeof attachHls!=='function')return;

    try{
      const answer=await loadStream(args);
      if(!active()||answer?.anchor!==anchor||answer.entity!==entity||answer.revision!==revision||
        answer.authorized!==true)return;
      const path=nativeCameraStreamPath(answer.path);
      if(!path)return;
      let disposer=null;
      candidate.controls=true;candidate.muted=true;candidate.playsInline=true;
      candidate.setAttribute('aria-label','Kamera-Livebild');
      candidate.onerror=()=>{
        if(!active()||video!==candidate)return;
        try{stopTransport?.();}catch{}stopTransport=null;
        candidate.onerror=null;candidate.pause();candidate.removeAttribute('src');candidate.load();candidate.remove();
        video=null;fallback();
      };
      if(native)candidate.src=path;
      else{
        // Synchronous attachment contract: must return disposal, honor abort,
        // and restrict requests to native same-origin HA HLS paths.
        disposer=attachHls(candidate,path,{signal:cycle.controller.signal});
        if(typeof disposer!=='function')return;
      }
      stopTransport=disposer;
      video=candidate;
      media.append(candidate);status.textContent=withStill('Live-Wiedergabe angefordert. Keine Aufzeichnung durch PilotSuite.');
      void candidate.play().then(()=>{
        if(active()&&video===candidate)status.textContent=withStill('Live-Wiedergabe gestartet. Keine Aufzeichnung durch PilotSuite.');
      },()=>{
        if(active()&&video===candidate)status.textContent=withStill('Live-Wiedergabe nicht bestätigt. Keine Aufzeichnung durch PilotSuite.');
      });
    }catch{
      if(active())fallback();
    }
  }

  return {show,hide(){void show({depth:'outer'});},destroy(){closed=true;clean();region.remove();}};
}
