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
  anchor,entity,name='Kamera',loadSnapshot,loadStream,attachHls,showHeading=true,scopeCurrent,ownedMount=false,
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
  let current=null,closed=false,objectUrl=null,decodingImage=null,video=null,stopTransport=null,ownedStill=null;
  let localCleanupConfirmed=true,localDestroyStarted=false,localDestroyFinished=false;
  const mountRoot=ownedMount===true?host.getRootNode():null;
  // Direct App only: the exact owned region, media and actual media nodes
  // must remain on this mount, not merely connected somewhere in the document.
  const mountCurrent=()=>{
    if(ownedMount!==true)return true;
    try{
      if(closed||!localCleanupConfirmed||!host.isConnected||host.ownerDocument!==doc||host.getRootNode()!==mountRoot||
         !region.isConnected||region.parentNode!==host||region.ownerDocument!==doc||region.getRootNode()!==mountRoot||
         status.parentNode!==region||media.parentNode!==region||media.ownerDocument!==doc||media.hidden||current&&region.hidden||
         decodingImage&&(decodingImage.parentNode!==null||decodingImage.isConnected))return false;
      const expected=[ownedStill,video].filter(Boolean),actual=Array.from(media.children);
      return actual.length===expected.length&&expected.every((node,i)=>actual[i]===node&&node.parentNode===media&&node.isConnected&&node.ownerDocument===doc);
    }catch{return false;}
  };
  // Direct App cleanup is exact-node, best-effort and sticky. Failure to
  // confirm local retirement must never be treated as permission to remount.
  const attemptLocalCleanup=fn=>{try{if(fn()===false)localCleanupConfirmed=false;}catch{localCleanupConfirmed=false;}};
  const detachLocal=node=>{
    if(!node)return;
    attemptLocalCleanup(()=>node.remove());
    attemptLocalCleanup(()=>node.parentNode===null&&!node.isConnected);
  };
  const clearLocalSource=node=>{
    if(!node)return;
    attemptLocalCleanup(()=>node.removeAttribute('src'));
    attemptLocalCleanup(()=>node.getAttribute('src')===null);
  };
  const clearLocalVideo=node=>{
    if(!node)return;
    attemptLocalCleanup(()=>{node.onerror=null;});
    attemptLocalCleanup(()=>node.pause());
    clearLocalSource(node);
    attemptLocalCleanup(()=>node.load());
    detachLocal(node);
    attemptLocalCleanup(()=>node.getAttribute('src')===null);
  };
  const clearLocalTransport=()=>{
    const stop=stopTransport;stopTransport=null;
    if(stop)attemptLocalCleanup(()=>stop());
  };
  const clearLocalUrl=()=>{
    const url=objectUrl;objectUrl=null;
    if(url)attemptLocalCleanup(()=>URLApi.revokeObjectURL(url));
  };
  const clean=()=>{
    if(ownedMount===true){
      const previous=current;current=null;
      if(previous){
        attemptLocalCleanup(()=>previous.controller.abort());
        attemptLocalCleanup(()=>previous.controller.signal.aborted===true);
      }
      clearLocalTransport();
      const oldVideo=video;video=null;clearLocalVideo(oldVideo);
      const pending=decodingImage;decodingImage=null;
      const image=ownedStill;ownedStill=null;
      clearLocalSource(pending);detachLocal(pending);
      if(pending)attemptLocalCleanup(()=>pending.getAttribute('src')===null);
      if(image&&image!==pending){clearLocalSource(image);detachLocal(image);attemptLocalCleanup(()=>image.getAttribute('src')===null);}
      clearLocalUrl();
      return localCleanupConfirmed;
    }
    current?.controller.abort();current=null;
    try{stopTransport?.();}catch{}stopTransport=null;
    if(video){video.onerror=null;video.pause();video.removeAttribute('src');video.load();if(ownedMount===true)video.remove();video=null;}
    if(decodingImage){decodingImage.removeAttribute('src');if(ownedMount===true)decodingImage.remove();decodingImage=null;}
    if(ownedMount===true){ownedStill?.remove();ownedStill=null;}else media.replaceChildren();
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
      media.append(img);if(ownedMount===true)ownedStill=img;decoded=true;return true;
    }catch{return false;}
    finally{
      if(decodingImage===img)decodingImage=null;
      if(!decoded&&objectUrl===url){
        if(ownedMount===true){
          clearLocalSource(img);detachLocal(img);attemptLocalCleanup(()=>img.getAttribute('src')===null);clearLocalUrl();
          if(!localCleanupConfirmed)try{scopeCurrent?.();}catch{}
        }else{img.removeAttribute('src');URLApi.revokeObjectURL(url);objectUrl=null;}
      }
    }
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
    if(clean()===false){
      try{scopeCurrent?.();}catch{}return;
    }
    const cycle={key,controller:new AbortController()};
    current=cycle;
    const args={anchor,entity,revision,signal:cycle.controller.signal};
    const active=()=>{
      if(ownedMount===true&&current===cycle&&!cycle.controller.signal.aborted&&!closed&&!mountCurrent()){
        // The direct owner retires the exact renderer via its existing scope.
        try{scopeCurrent?.();}catch{}return false;
      }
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
        if(ownedMount===true){
          clearLocalTransport();video=null;clearLocalVideo(candidate);
          if(!localCleanupConfirmed){try{scopeCurrent?.();}catch{}return;}
        }else{
          try{stopTransport?.();}catch{}stopTransport=null;
          candidate.onerror=null;candidate.pause();candidate.removeAttribute('src');candidate.load();candidate.remove();
          video=null;
        }
        fallback();
      };
      if(ownedMount===true)video=candidate;
      if(native)candidate.src=path;
      else{
        // Synchronous attachment contract: must return disposal, honor abort,
        // and restrict requests to native same-origin HA HLS paths.
        disposer=attachHls(candidate,path,{signal:cycle.controller.signal});
        if(typeof disposer!=='function')return;
      }
      stopTransport=disposer;
      video=candidate;
      media.append(candidate);if(ownedMount===true&&!active())return;
      status.textContent=withStill('Live-Wiedergabe angefordert. Keine Aufzeichnung durch PilotSuite.');
      void candidate.play().then(()=>{
        if(active()&&video===candidate)status.textContent=withStill('Live-Wiedergabe gestartet. Keine Aufzeichnung durch PilotSuite.');
      },()=>{
        if(active()&&video===candidate)status.textContent=withStill('Live-Wiedergabe nicht bestätigt. Keine Aufzeichnung durch PilotSuite.');
      });
    }catch{
      if(active())fallback();
    }
  }

  const api={show,hide(){void show({depth:'outer'});},destroy(){
    if(ownedMount===true){
      if(localDestroyStarted){
        if(!localDestroyFinished)localCleanupConfirmed=false;
        return localDestroyFinished&&localCleanupConfirmed;
      }
      localDestroyStarted=true;closed=true;clean();
      detachLocal(status);detachLocal(media);detachLocal(region);
      localDestroyFinished=true;return localCleanupConfirmed;
    }
    closed=true;clean();region.remove();
  }};
  if(ownedMount===true)api.mountCurrent=mountCurrent;
  return api;
}

// Direct owning App adapter for the existing camera detail renderer. The
// owning host supplies the exact current registry/State/lease and the three
// fixed stock operations; neither a system token nor a generic RPC is exposed.
const cameraOwn=(o,k)=>{try{
  const d=o&&typeof o==='object'&&Object.getOwnPropertyDescriptor(o,k);
  return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;
}catch{return undefined;}};
const stockCameraEntity=id=>typeof id==='string'&&/^camera\.[a-z0-9_]{1,192}$/.test(id);
function directStockCameraBasis(raw,anchor,entity){
  try{
    if(!raw||Reflect.ownKeys(raw).length!==5||cameraOwn(raw,'anchor')!==anchor||cameraOwn(raw,'entity')!==entity)return null;
    const registry=cameraOwn(raw,'registry'),sample=cameraOwn(raw,'sample'),lease=cameraOwn(raw,'lease'),attrs=cameraOwn(sample,'attributes');
    if(!registry||typeof registry!=='object'||Array.isArray(registry)||cameraOwn(registry,'entity_id')!==entity||
       typeof cameraOwn(registry,'platform')!=='string'||!cameraOwn(registry,'platform')||
       ['hidden','hidden_by','disabled','disabled_by','entity_category'].some(k=>k in registry&&(!Object.hasOwn(registry,k)||Object.getOwnPropertyDescriptor(registry,k)?.get!==undefined||cameraOwn(registry,k)!==null&&cameraOwn(registry,k)!==false))||
       !sample||typeof sample!=='object'||Array.isArray(sample)||cameraOwn(sample,'entity_id')!==entity||!['idle','streaming','recording'].includes(cameraOwn(sample,'state'))||
       !attrs||typeof attrs!=='object'||Array.isArray(attrs)||['restored','assumed_state'].some(k=>k in attrs&&cameraOwn(attrs,k)!==false)||
       !lease||!['object','function'].includes(typeof lease))return null;
    const features=cameraOwn(attrs,'supported_features');
    if('supported_features' in attrs&&(!Number.isSafeInteger(features)||features<0||features>0x7fffffff))return null;
    return {registry,lease,canStream:Number.isSafeInteger(features)&&(features&2)!==0};
  }catch{return null;}
}
function stockCameraHlsCapability(answer){
  try{
    if(!answer||Reflect.ownKeys(answer).length!==2||typeof cameraOwn(answer,'two_way_audio')!=='boolean')return false;
    const a=cameraOwn(answer,'frontend_stream_types');
    if(!Array.isArray(a)||a.length<1||a.length>2||Reflect.ownKeys(a).length!==a.length+1)return false;
    const types=Array.from({length:a.length},(_,i)=>cameraOwn(a,String(i)));
    return new Set(types).size===types.length&&types.every(v=>v==='hls'||v==='web_rtc')&&types.includes('hls');
  }catch{return false;}
}
// An owning direct App may ask for a separate, signal-bound terminal receipt.
// A resolved fetch alone is not body settlement. No raw response is published.
const stockCameraCancellation=invoke=>{
  try{return Promise.prototype.then.call(invoke(),()=>true,()=>false);}
  catch{return Promise.resolve(false);}
};
const discardStockCameraBody=(response,confirm=false,body,bodyCurrent)=>{
  if(!confirm){
    try{void Promise.resolve(response?.body?.cancel()).catch(()=>{});}catch{}
    return null;
  }
  try{
    // Never switch cleanup to a new body (including null) after acquisition.
    // Still attempt cancellation of the first observed exact body.
    const intact=bodyCurrent();
    if(body===null)return Promise.resolve(intact);
    if(!body)return Promise.resolve(false);
    let unlocked=false;try{unlocked=body.locked===false;}catch{}
    return stockCameraCancellation(()=>body.cancel()).then(ok=>{
      try{return bodyCurrent()&&intact&&unlocked&&ok&&body.locked===false;}catch{return false;}
    });
  }catch{return Promise.resolve(false);}
};
async function readDirectStockStill(response,expectedUrl,active,BlobType,signal,settled){
  const confirm=typeof settled==='function';
  let body=null,bodyCaptured=false,bodyLost=false,acquisitionUnconfirmed=false;
  let reader=null,finished=false,cancelled=false,cancellation=null,discarded=false,discarding=null,readWitness=true;
  const bodyCurrent=()=>{
    if(bodyLost||!bodyCaptured)return false;
    try{if(response?.body===body)return true;}catch{}
    bodyLost=true;return false;
  };
  const firstLock=expected=>{try{return body?.locked===expected;}catch{return false;}};
  const ownedReaderCurrent=()=>{
    const same=bodyCurrent();
    if(!firstLock(true))acquisitionUnconfirmed=true;
    return same&&!acquisitionUnconfirmed;
  };
  const discard=()=>{
    if(discarded)return;discarded=true;
    discarding=discardStockCameraBody(response,confirm,body,bodyCurrent);
  };
  const cancel=()=>{
    if(!reader||cancelled)return;cancelled=true;
    if(confirm){
      ownedReaderCurrent();
      cancellation=stockCameraCancellation(()=>reader.cancel());
    }
    else try{void Promise.resolve(reader.cancel()).catch(()=>{});}catch{}
  };
  try{
    if(confirm){body=response?.body;bodyCaptured=true;}
    if(!active()||!response||response.ok!==true||response.status!==200||response.redirected!==false||response.url!==expectedUrl){discard();return null;}
    const type=response.headers.get('content-type'),length=response.headers.get('content-length');
    if(!MIME.has(type)||length!==null&&(!/^[1-9]\d{0,6}$/.test(length)||Number(length)>8_000_000)||typeof BlobType!=='function'){
      discard();return null;
    }
    if(!confirm)body=response.body;
    else if(!bodyCurrent()){discard();return null;}
    if(confirm&&body!=null&&!firstLock(false)){
      acquisitionUnconfirmed=true;discard();return null;
    }
    try{reader=body?.getReader();}
    catch(error){if(confirm)acquisitionUnconfirmed=true;throw error;}
    if(!reader){
      if(confirm&&body!=null)acquisitionUnconfirmed=true;
      discard();return null;
    }
    if(confirm&&!firstLock(true)){
      // The first body did not acquire this reader. Do not touch a possibly
      // foreign reader; only discard the exact captured first body.
      acquisitionUnconfirmed=true;reader=null;discard();return null;
    }
    if(confirm&&!ownedReaderCurrent())return null;
    signal.addEventListener('abort',cancel,{once:true});if(signal.aborted){cancel();return null;}
    const chunks=[];let total=0;
    while(active()){
      if(confirm&&!ownedReaderCurrent())return null;
      // Exactly one reader.read is in flight. If a cancellation is started by
      // abort while it is pending, neither promise alone proves settlement.
      let pending;
      try{
        pending=reader.read();
        if(confirm)pending=Promise.prototype.then.call(pending,value=>value);
      }catch(error){readWitness=false;throw error;}
      const row=await pending;
      if(confirm&&!ownedReaderCurrent())return null;
      if(!active()||!row||typeof row.done!=='boolean')return null;
      if(row.done){
        if(!total)return null;
        const blob=new BlobType(chunks,{type});if(blob.size!==total||blob.type!==type)return null;
        finished=true;return blob;
      }
      const bytes=row.value;
      if(!ArrayBuffer.isView(bytes)||Object.prototype.toString.call(bytes)!=='[object Uint8Array]'||
         !Number.isSafeInteger(bytes.byteLength)||bytes.byteLength<1||chunks.length>=4096||total+bytes.byteLength>8_000_000)return null;
      total+=bytes.byteLength;chunks.push(new Uint8Array(bytes));
    }
    return null;
  }catch{if(!reader)discard();return null;}
  finally{
    let terminal=false;
    try{
      if(reader){
        signal.removeEventListener('abort',cancel);
        if(!finished)cancel();
        // The outstanding read has settled before control can reach finally.
        // On the opt-in path, also await the exact cancel promise and confirm
        // the reader no longer owns the exact acquired response body.
        if(confirm){
          ownedReaderCurrent();
          const drained=cancelled?await cancellation===true:finished;
          terminal=ownedReaderCurrent()&&readWitness&&drained;
        }
        try{
          if(confirm)ownedReaderCurrent();
          reader.releaseLock();
          if(confirm)terminal=bodyCurrent()&&terminal&&!acquisitionUnconfirmed&&firstLock(false);
        }catch{terminal=false;}
      }else if(confirm&&discarded){
        const drained=await discarding===true;
        terminal=drained&&!acquisitionUnconfirmed;
      }
    }finally{if(confirm)settled(terminal);}
  }
}

export function mountDirectStockCameraDetail(host,{
  anchor,entity,name='Kamera',haOrigin,readCurrent,isCurrent,fetchSnapshot,readCapabilities,requestStream,allowLive,onSnapshotSettled,
}={}){
  if(typeof anchor!=='string'||!/^binary_sensor\.[a-z0-9_]{1,192}$/.test(anchor)||!stockCameraEntity(entity)||
     typeof readCurrent!=='function'||typeof isCurrent!=='function'||typeof fetchSnapshot!=='function'||
     onSnapshotSettled!==undefined&&typeof onSnapshotSettled!=='function')return null;
  const doc=host?.ownerDocument,win=doc?.defaultView,parent=host?.parentNode,root=host?.getRootNode?.();
  let origin;try{const u=new URL(haOrigin);if(!['http:','https:'].includes(u.protocol)||u.origin!==haOrigin||win?.location.origin!==haOrigin)return null;origin=u.origin;}catch{return null;}
  // Bind the composed ancestry as mounted, including shadow-root hosts.
  const mountChain=[];try{
    for(let node=host;node!==doc;){const next=node?.parentNode??node?.host;if(!next||mountChain.length>=128)return null;mountChain.push([node,next]);node=next;}
  }catch{return null;}
  const physical=()=>{
    try{return mountChain.every(([node,next])=>(node.parentNode??node.host)===next)&&host.isConnected&&host.parentNode===parent&&host.getRootNode()===root&&host.ownerDocument===doc&&doc.defaultView===win&&
      !!parent&&!!root&&win.location.origin===origin&&new URL(doc.baseURI).origin===origin&&!doc.hidden&&doc.visibilityState!=='hidden'&&
      !host.closest('[hidden],[aria-hidden="true"]')&&win.getComputedStyle(host).display!=='none'&&win.getComputedStyle(host).visibility==='visible';
    }catch{return false;}
  };
  let initial;try{if(!physical()||isCurrent()!==true)return null;initial=directStockCameraBasis(readCurrent(),anchor,entity);if(!initial||!physical()||isCurrent()!==true)return null;}catch{return null;}
  let view=null,retired=false,cycle=null,serial=0,disposalConfirmed=false,disposalPending=false,disposalUnconfirmed=false;
  // Do not turn an earlier failed or reentrant unconfirmed retirement into success.
  const destroy=()=>{
    if(retired){
      if(disposalPending)disposalUnconfirmed=true;
      return disposalConfirmed;
    }
    retired=true;cycle=null;const old=view;view=null;disposalPending=true;
    try{disposalConfirmed=old?.destroy()===true&&!disposalUnconfirmed;}catch{}
    finally{disposalPending=false;}
    return disposalConfirmed;
  };
  const owned=()=>{
    if(retired)return null;
    try{
      if(!physical()||view?.mountCurrent()!==true||isCurrent()!==true){destroy();return null;}
      const basis=directStockCameraBasis(readCurrent(),anchor,entity);
      if(retired||!basis||basis.registry!==initial.registry||basis.lease!==initial.lease||!physical()||view?.mountCurrent()!==true||isCurrent()!==true||
         retired||!physical()||view?.mountCurrent()!==true||cycle?.depth==='camera-detail'&&!basis.canStream){destroy();return null;}
      return basis;
    }catch{destroy();return null;}
  };
  const path='/api/camera_proxy/'+entity;
  const requestCurrent=(c,args)=>!!c&&cycle===c&&!retired&&args?.anchor===anchor&&args.entity===entity&&args.revision===c?.revision&&
    args.signal&&!args.signal.aborted&&!!owned()&&cycle===c;
  view=mountZoneCameraDetail(host,{anchor,entity,name,ownedMount:true,scopeCurrent:()=>!!cycle&&!!owned(),
    loadSnapshot:async args=>{
      const c=cycle;if(!requestCurrent(c,args)||c.snapshotStarted)return null;c.snapshotStarted=true;
      const active=()=>requestCurrent(c,args);
      let confirmed=false;
      try{
        const response=await fetchSnapshot({path,signal:args.signal,method:'GET',redirect:'error',cache:'no-store',credentials:'same-origin'});
        const blob=await readDirectStockStill(response,origin+path,active,win.Blob,args.signal,
          onSnapshotSettled&&((terminal)=>{confirmed=terminal===true;}));
        if(!blob||onSnapshotSettled&&!confirmed||!active())return null;
        c.snapshotAdmitted=true;
        return {anchor,entity,revision:c.revision,authorized:true,blob,receivedAt:Date.now()};
      }catch{return null;}
      finally{
        if(onSnapshotSettled){
          // This is local fetch/body terminal evidence ONLY, not an upstream
          // stream-stop claim or a new grant. The owner matches the signal.
          try{onSnapshotSettled(Object.freeze({signal:args.signal,confirmed}));}catch{}
        }
      }
    },
    loadStream:async args=>{
      const c=cycle;if(!requestCurrent(c,args)||c.depth!=='camera-detail'||!c.snapshotAdmitted||c.streamStarted||
        typeof readCapabilities!=='function'||typeof requestStream!=='function')return null;
      c.streamStarted=true;
      try{
        // Standard stock capabilities and HLS grant are requested only after
        // the existing renderer chose native HLS and a deliberate live intent.
        const caps=await readCapabilities({entity,signal:args.signal});
        if(!requestCurrent(c,args)||!stockCameraHlsCapability(caps))return null;
        const result=await requestStream({entity,format:'hls',signal:args.signal});
        if(!requestCurrent(c,args)||!result||Reflect.ownKeys(result).length!==1)return null;
        const streamPath=nativeCameraStreamPath(cameraOwn(result,'url'));if(!streamPath)return null;
        return {anchor,entity,revision:c.revision,authorized:true,path:streamPath};
      }catch{return null;}
    },
  });
  const begin=depth=>{
    const basis=owned();if(retired||!view||!basis||cycle?.depth===depth||depth==='camera-detail'&&!basis.canStream)return false;
    cycle={depth,revision:'direct-stock-view-'+(++serial),snapshotStarted:false,snapshotAdmitted:false,streamStarted:false};
    // This revision is a local view-generation key, not camera capture time.
    void view.show({depth,authorized:true,revision:cycle.revision,canStream:basis.canStream});
    return !retired;
  };
  const preview=()=>begin('camera-preview');
  const live=(event,opener)=>{
    if(retired||cycle?.depth!=='camera-preview'||typeof allowLive!=='function'||typeof readCapabilities!=='function'||typeof requestStream!=='function')return false;
    try{
      const prior=cycle,openerParent=opener?.parentNode;
      const openerCurrent=()=>{
        const rect=opener?.getBoundingClientRect?.(),style=win.getComputedStyle(opener);
        return !!openerParent&&opener.isConnected&&opener.parentNode===openerParent&&opener.ownerDocument===doc&&opener.getRootNode()===root&&!opener.closest('[hidden],[aria-hidden="true"]')&&
          Number.isFinite(rect?.width)&&Number.isFinite(rect?.height)&&rect.width>0&&rect.height>0&&style.display!=='none'&&style.visibility==='visible';
      };
      if(event?.isTrusted!==true||event.currentTarget!==opener||!['click','keydown','wheel'].includes(event.type)||!openerCurrent()||
         !owned()?.canStream||allowLive({event,opener})!==true||cycle!==prior||!openerCurrent())return false;
      return begin('camera-detail');
    }catch{return false;}
  };
  return Object.freeze({preview,live,sync:()=>!!owned(),hide(){
    if(retired)return;
    if(!physical()||view?.mountCurrent()!==true){destroy();return;}
    cycle=null;view.hide();if(view?.mountCurrent()!==true)destroy();
  },destroy});
}
