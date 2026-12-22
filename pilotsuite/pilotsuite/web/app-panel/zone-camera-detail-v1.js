/** Scoped camera detail. Never starts recording, turns cameras on, or logs URLs. */
const CAMERA=/^camera\.[a-z0-9_]+$/;
const NATIVE_HLS=/^\/api\/hls\/[a-f0-9]{32,128}\/master_playlist\.m3u8$/;
const MIME=new Set(['image/jpeg','image/png','image/webp','image/avif']);

export function nativeCameraStreamPath(value) {
  return typeof value==='string'&&NATIVE_HLS.test(value)?value:null;
}

export function mountZoneCameraDetail(host,{
  anchor,entity,name='Kamera',loadSnapshot,loadStream,attachHls,
}={}) {
  if(typeof anchor!=='string'||!anchor||typeof entity!=='string'||!CAMERA.test(entity))
    throw new TypeError('Invalid camera target');
  const doc=host.ownerDocument;
  const URLApi=doc.defaultView.URL;
  const make=(tag,label='')=>{const el=doc.createElement(tag);el.textContent=label;return el;};
  const region=make('section');region.className='ps-camera-detail';
  const status=make('p');status.setAttribute('role','status');
  const media=make('div');
  region.append(make('h3',typeof name==='string'?name.slice(0,120):'Kamera'),status,media);
  host.append(region);
  let current=null,closed=false,objectUrl=null,video=null,stopTransport=null;
  const clean=()=>{
    current?.controller.abort();current=null;
    try{stopTransport?.();}catch{}stopTransport=null;
    if(video){video.onerror=null;video.pause();video.removeAttribute('src');video.load();video=null;}
    media.replaceChildren();
    if(objectUrl){URLApi.revokeObjectURL(objectUrl);objectUrl=null;}
  };
  const still=(blob)=>{
    if(!blob||!MIME.has(blob.type)||!Number.isSafeInteger(blob.size)||blob.size<1||blob.size>8_000_000)
      return false;
    objectUrl=URLApi.createObjectURL(blob);
    const img=make('img');img.src=objectUrl;img.alt='Standbild der Kamera';
    img.referrerPolicy='no-referrer';media.append(img);
    return true;
  };
  region.hidden=true;

  async function show({depth,authorized,revision,canStream=false}={}){
    if(closed)return;
    const advanced=depth==='camera-detail';
    region.hidden=!advanced;
    if(!advanced||authorized!==true||typeof revision!=='string'||!revision||revision.length>200){
      clean();status.textContent=advanced?'Kamera hier nicht verfügbar.':'';return;
    }
    const key=JSON.stringify([revision,canStream===true]);
    if(current?.key===key)return;
    clean();
    const cycle={key,controller:new AbortController()};
    current=cycle;
    const args={anchor,entity,revision,signal:cycle.controller.signal};
    const active=()=>current===cycle&&!cycle.controller.signal.aborted&&!closed;
    status.textContent='Kameradetail wird geladen …';
    let hasImage=false,allowed=false;
    try{
      const answer=typeof loadSnapshot==='function'?await loadSnapshot(args):null;
      if(!active())return;
      allowed=answer?.anchor===anchor&&answer.entity===entity&&answer.revision===revision&&answer.authorized===true;
      if(allowed)hasImage=still(answer.blob);
    }catch{if(!active())return;}
    status.textContent=hasImage?'Standbild. Livebild nicht verfügbar.':'Kein Kamerabild verfügbar.';
    if(!allowed||canStream!==true||typeof loadStream!=='function')return;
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
        video=null;status.textContent=hasImage?'Standbild. Livebild nicht verfügbar.':'Kein Kamerabild verfügbar.';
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
      media.append(candidate);status.textContent='Live-Wiedergabe geöffnet. Keine Aufzeichnung.';
      void candidate.play().catch(()=>{});
    }catch{
      if(active())status.textContent=hasImage?'Standbild. Livebild nicht verfügbar.':'Kein Kamerabild verfügbar.';
    }
  }

  return {show,hide(){void show({depth:'outer'});},destroy(){closed=true;clean();region.remove();}};
}
