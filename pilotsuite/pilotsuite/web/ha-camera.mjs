// One camera selection on the existing zone card. No player or request on mount.
import {exchange} from './ha-actions.mjs';
import {cardLabels} from './ha-member.mjs';

export function master(reply,id){
  const path=reply?.path;
  return reply?.status==='live'&&reply.entity_id===id&&typeof path==='string'&&
    /^\/api\/hls\/[a-f0-9]{64}\/master_playlist\.m3u8$/.test(path)&&path.trim()===path?path:null;
}
export function disposeVideo(video){
  video.onerror=video.onplaying=video.onwaiting=video.onended=null;
  video.pause();video.srcObject=null;video.removeAttribute('src');video.load();video.remove();
}
function el(box,tag,text=''){
  const n=box.ownerDocument.createElement(tag);n.textContent=text;box.append(n);return n;
}
function btn(box,label,click){
  const b=el(box,'button',label);b.type='button';b.onclick=click;return b;
}
const unavailable='Bitte „In Home Assistant öffnen“ auf dieser Karte verwenden.';
export function cameraView(root,zone,view,current,read=exchange){
  if(!view.layout_ref||!root.querySelectorAll)return ()=>{};
  const metadata=zone.input.deviceContent.entity_metadata;
  const cameras=metadata.filter(m=>m.domain==='camera');
  if(!cameras.length)return ()=>{};
  const names=cardLabels(metadata);
  const cards=new Map([...root.querySelectorAll('li.ps-device-inventory__member-row[data-member-id]')].map(n=>[n.getAttribute('data-member-id'),n]));
  let removed=false,release=()=>{};
  const dismiss=[];
  for(const row of cameras){
    const card=cards.get(row.member_id);
    const tools=card?.querySelector('.ps-tools');
    if(!tools)continue;
    const label=names.get(row)??row.label;
    const box=el(card,'section');box.className='ps-camera';
    box.setAttribute('aria-label',label+' · Kamera');
    card.insertBefore(box,tools);
    const picture=el(box,'figure'),note=el(box,'p');
    note.setAttribute('role','status');
    note.textContent='Kein Standbild geladen. Livevideo öffnet sich nur im Detail.';
    const buttons=el(box,'div');buttons.className='ps-tools';
    const fields={ref:view.layout_ref,zone_id:zone.scope.zone_id,label_id:zone.scope.tag,
      member_id:row.member_id,entity_id:row.entity_id};
    let attempt=null,source=null;
    const usable=()=>!removed&&current()&&box.isConnected;
    const clear=()=>{
      attempt?.abort();attempt=null;
      picture.replaceChildren();
      if(source)URL.revokeObjectURL(source);
      source=null;
    };
    dismiss.push(clear);
    const still=btn(buttons,'Standbild laden',async()=>{
      if(!usable()||attempt)return;
      clear();
      const job=attempt=new AbortController();
      const valid=()=>usable()&&job===attempt;
      still.disabled=true;note.textContent='Standbild wird abgerufen …';
      try{
        const r=await read('camera-still',fields,AbortSignal.any([job.signal,AbortSignal.timeout(30000)]));
        if(!valid())return;
        if(r?.status!=='still'||r.entity_id!==row.entity_id||!['image/jpeg','image/png'].includes(r.type)||
          !Number.isSafeInteger(r.received_ms)||r.received_ms<=0||!Number.isFinite(new Date(r.received_ms).valueOf())||
          typeof r.image!=='string'||r.image.length>2796204)throw Error();
        const body=Uint8Array.from(atob(r.image),c=>c.charCodeAt(0));
        source=URL.createObjectURL(new Blob([body],{type:r.type}));
        const img=el(picture,'img');img.alt='Standbild · '+label;img.src=source;
        await img.decode();
        if(!valid())return;
        el(picture,'figcaption','Standbild · abgerufen '+new Date(r.received_ms).toLocaleString('de-DE')+
          ' · Aufnahmezeit unbekannt.');
        note.textContent='';still.textContent='Standbild erneuern';still.setAttribute('aria-label',label+' · Standbild erneuern');
      }catch{
        if(valid()){
          clear();still.textContent='Standbild laden';still.setAttribute('aria-label',label+' · Standbild laden');
          note.textContent='Kein Standbild verfügbar. '+unavailable;
        }
      }finally{
        if(usable()&&(job===attempt||!attempt)){attempt=null;still.disabled=false;}
      }
    });
    const opener=btn(buttons,'Livebild öffnen',async()=>{
      if(!usable())return;
      release();
      const modal=el(box,'dialog');
      modal.className='ps-camera-view';modal.setAttribute('aria-label',label+' · Livebild');
      const status=el(modal,'p',label+' · Verbinden …');status.setAttribute('role','status');
      const video=el(modal,'video');video.playsInline=true;video.muted=true;video.controls=true;
      const job=new AbortController();
      let active=true,attached=true;
      const valid=()=>active&&usable()&&modal.open&&modal.isConnected;
      const detach=()=>{
        if(!attached)return;
        attached=false;job.abort();disposeVideo(video);
      };
      const end=(back=false)=>{
        if(!active)return;
        active=false;detach();
        if(modal.open)modal.close();
        modal.remove();
        if(back&&usable())opener.focus();
      };
      release=end;
      const back=btn(modal,'Zurück zur Kamera',()=>end(true));
      modal.oncancel=e=>{e.preventDefault();end(true);};
      modal.onclose=()=>end(true);
      modal.showModal();back.focus();
      const failed=()=>{
        if(valid()&&attached){detach();status.textContent='Livebild nicht verfügbar. '+unavailable;}
      };
      if(!video.canPlayType('application/vnd.apple.mpegurl')){failed();return;}
      try{
        const r=await read('camera-live',fields,AbortSignal.any([job.signal,AbortSignal.timeout(30000)]));
        if(!valid())return;
        const path=master(r,row.entity_id);
        if(!path)throw Error();
        video.onplaying=()=>{if(valid()&&attached)status.textContent=label+' · Livevideo';};
        video.onwaiting=()=>{if(valid()&&attached)status.textContent=label+' · Puffern …';};
        video.onerror=video.onended=failed;
        video.src=path;
        await video.play();
      }catch{failed();}
    });
    for(const b of [still,opener])b.setAttribute('aria-label',label+' · '+b.textContent);
  }
  return ()=>{
    removed=true;release();
    for(const clear of dismiss)clear();
  };
}
