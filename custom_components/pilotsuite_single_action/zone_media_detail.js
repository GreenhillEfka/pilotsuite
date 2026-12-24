/** Device detail only. No HA requests apart from optional same-origin artwork. */
const PLAYER=/^media_player\.[a-z0-9_]+$/;
const REMOTE=/^remote\.[a-z0-9_]+$/;
const KEY_LABELS={up:'Oben',down:'Unten',left:'Links',right:'Rechts',
  select:'OK',back:'Zurück',home:'Home',menu:'Menü'};
const STATUS={playing:'Wiedergabe',paused:'Pausiert',idle:'Bereit',
  buffering:'Wird geladen',off:'Aus',on:'Ein',standby:'Standby'};
const owns=(object,key)=>Object.hasOwn(object,key);
const safeText=(x,max=120)=>typeof x==='string'?x.trim().slice(0,max):'';
const safeSources=rows=>Array.isArray(rows)&&rows.length>0&&rows.length<=64&&rows.every(value=>typeof value==='string'&&value.trim()&&value.length<=120&&!/[\x00-\x1f]/.test(value))&&new Set(rows).size===rows.length?rows:[];
const safeVolume=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;

export function mediaArtwork(entity,picture){
  if(typeof entity!=='string'||!PLAYER.test(entity)||typeof picture!=='string'||
    picture.length>1800||!/^[^#\\\s]+$/.test(picture))return null;
  const [path]=picture.split('?');
  if(path!=='/api/media_player_proxy/'+entity)return null;
  const url=new URL(picture,'https://home-assistant.invalid');
  const used=new Set();
  for(const [key,value] of url.searchParams){
    if(used.has(key)||!['token','cache'].includes(key)||!/^[a-zA-Z0-9_.-]{1,512}$/.test(value))return null;
    used.add(key);
  }
  return url.pathname+url.search;
}

export function mountZoneMediaDetail(host,{anchor,entity,onAction}={}){
  if(typeof anchor!=='string'||!anchor||typeof entity!=='string'||!PLAYER.test(entity))
    throw new TypeError('Invalid media target');
  const doc=host.ownerDocument;
  const make=(tag,label='')=>{const el=doc.createElement(tag);el.textContent=label;return el;};
  const root=make('section');root.className='ps-media-detail';
  const notice=make('p');notice.setAttribute('role','status');
  host.append(root,notice);
  let snapshot=null,pending=false,closed=false,scopeVersion=0,sourceDraft=null;
  let artwork=null,artworkKey=null;
  const clearArtwork=()=>{if(artwork){artwork.onerror=null;artwork.remove();}artwork=null;artworkKey=null;};

  async function send(view,action){
    if(closed||pending||view!==snapshot||typeof onAction!=='function')return;
    pending=true;render();notice.textContent='Befehl wird geprüft …';
    const version=scopeVersion;
    const current=()=>!closed&&version===scopeVersion&&snapshot?.available;
    try{
      const answer=await onAction({anchor,entity,revision:view.revision,...action});
      if(current())notice.textContent=answer?.submitted===true?'Befehl gesendet.':
        'Befehl ohne Bestätigung. Zustand bitte prüfen.';
    }catch{if(current())notice.textContent='Befehl ohne Bestätigung. Zustand bitte prüfen.';}
    finally{pending=false;if(!closed)render();}
  }

  function render(){
    const view=snapshot,active=root.getRootNode()?.activeElement;
    const keep=root.contains(active)?active?.dataset?.mediaControl:null;
    const heading=make('h3',view?.name||'Mediengerät');heading.tabIndex=-1;
    // HA may advance the action revision on unrelated readbacks. Rebuild
    // all revision-bound controls as before; retain only an unchanged local
    // artwork node in this same authorized card (not a response cache).
    const nextArtwork=view?.available&&view.cover?JSON.stringify([view.cover,view.title,view.source]):null;
    if(!nextArtwork||artworkKey!==nextArtwork||artwork?.parentNode!==root)clearArtwork();
    for(const child of [...root.childNodes])if(child!==artwork)child.remove();
    root.prepend(heading);
    const restore=()=>{
      if(!keep)return;
      const matching=[...root.querySelectorAll('[data-media-control]')].find(el=>el.dataset.mediaControl===keep);
      (matching&&!matching.disabled?matching:heading).focus({preventScroll:true});
    };
    if(!view||!view.available){root.append(make('p','Medienstatus nicht verfügbar.'));restore();return;}
    const description=make('p',view.status+(view.title?' · '+view.title:'')
      +(view.source?' · Quelle: '+view.source:''));
    root.insertBefore(description,artwork);
    if(view.cover&&!artwork){
      const cover=make('img');cover.src=view.cover;cover.alt='Albumcover';
      cover.referrerPolicy='no-referrer';cover.loading='lazy';cover.width=108;cover.height=108;
      artwork=cover;artworkKey=nextArtwork;
      cover.onerror=()=>{if(artwork===cover)clearArtwork();};root.append(cover);
    }
    const group=make('div');group.setAttribute('role','group');
    const actionable=view.powerOn&&['off','standby'].includes(view.playback)||
      view.powerOff&&!['off','standby'].includes(view.playback)||
      view.play&&view.playback!=='playing'||view.pause&&view.playback==='playing'||
      view.volumeSet&&view.volume!==null||view.volumeUp||view.volumeDown||view.sources.length>0||view.remoteKeys.length>0;
    const enabled=typeof onAction==='function'&&Boolean(view.revision)&&actionable;
    group.setAttribute('aria-label',enabled?'Mediensteuerung':'Medienstatus');
    const mark=(node,key)=>{
      node.dataset.mediaControl=key;node.disabled=!enabled;
      if(pending&&enabled)node.setAttribute('aria-disabled','true');
    };
    const button=(label,action)=>{
      const node=make('button',label);node.type='button';mark(node,action.kind);
      node.onclick=()=>void send(view,action);group.append(node);
    };
    if(view.powerOn&&['off','standby'].includes(view.playback))button('Einschalten',{kind:'turn_on'});
    if(view.powerOff&&!['off','standby'].includes(view.playback))button('Ausschalten',{kind:'turn_off'});
    if(view.play&&view.playback!=='playing')button('Wiedergabe',{kind:'play'});
    if(view.pause&&view.playback==='playing')button('Pause',{kind:'pause'});
    if(view.volume!==null&&view.volumeSet){
      const label=make('label','Lautstärke ');
      const slider=make('input');slider.type='range';slider.min='0';slider.max='100';
      const reported=String(Math.round(view.volume*100));
      slider.step='1';slider.value=reported;mark(slider,'volume');
      const number=make('span');number.setAttribute('aria-hidden','true');
      const describe=()=>{
        number.textContent=slider.value+' %';
        slider.setAttribute('aria-valuetext',slider.value+' Prozent');
      };
      describe();
      slider.oninput=()=>{if(pending)slider.value=reported;describe();};
      slider.onchange=()=>{
        if(pending)return;
        const value=slider.valueAsNumber/100;
        if(safeVolume(value))void send(view,{kind:'volume',value});
      };
      label.append(slider,' ',number);group.append(label);
    }else if(view.volume!==null)group.append(make('p','Lautstärke '+Math.round(view.volume*100)+' %'));
    if(view.volumeDown)button('Leiser',{kind:'volume_down'});
    if(view.volumeUp)button('Lauter',{kind:'volume_up'});
    if(view.sources.length){
      const label=make('label','Quelle '),select=make('select'),initial=view.sources.includes(view.currentSource)?view.currentSource:'';
      label.append(select);const placeholder=make('option','Quelle auswählen');placeholder.value='';placeholder.disabled=true;select.append(placeholder);
      for(const source of view.sources){const option=make('option',source);option.value=source;select.append(option);}
      select.value=sourceDraft?.choice??initial;mark(select,'source-select');
      const apply=make('button','Quelle übernehmen');apply.type='button';mark(apply,'source');
      const selectable=()=>enabled&&!pending&&select.value!==initial&&view.sources.includes(select.value);
      apply.disabled=!selectable();
      select.onchange=()=>{
        // Recreate only a local choice, never a command or a past authorization.
        // Unrelated playback readbacks may refresh the same card before Apply.
        if(view!==snapshot||pending)return;
        sourceDraft=selectable()?{choice:select.value,base:view.currentSource}:null;
        apply.disabled=!selectable();
      };
      apply.onclick=()=>{
        if(view!==snapshot||!selectable())return;
        const source=select.value;sourceDraft=null;
        void send(view,{kind:'source',source});
      };
      group.append(label,apply);
    }
    if(group.childNodes.length)root.append(group);
    if(view.remoteKeys.length){
      const remote=make('div');remote.setAttribute('role','group');remote.setAttribute('aria-label','Fernbedienung');
      for(const key of view.remoteKeys){
        const node=make('button',KEY_LABELS[key]);node.type='button';mark(node,'remote:'+key);
        node.onclick=()=>void send(view,{kind:'remote',key});remote.append(node);
      }
      root.append(remote);
    }
    restore();
  }

  render();
  return {
    /** Supply native authorized state and opaque capability/readback revision.
     * Adapter must reauthorize requests against this binding immediately
     * before action; reported status/capabilities are not permission grants.
     */
    update(payload){
      if(closed)return;
      snapshot=null;
      if(payload?.anchor===anchor&&payload.entity===entity&&payload.readable===true){
        const {state,capabilities}=payload;
        const attrs=state?.attributes;
        const available=state?.entity_id===entity&&typeof state.state==='string'&&
          owns(STATUS,state.state)&&attrs&&!attrs.restored&&!attrs.assumed_state;
        const remote=capabilities?.remote;
        const remoteKeys=remote?.authorized===true&&remote.anchor===anchor&&remote.player===entity&&
          typeof remote.entity==='string'&&(REMOTE.test(remote.entity)||remote.entity===entity)&&
          Array.isArray(remote.keys)?[...new Set(remote.keys.filter(key=>typeof key==='string'&&owns(KEY_LABELS,key)))]:[];
        const playing=available&&['playing','paused','buffering'].includes(state.state);
        const singleton=capabilities?.sonos_group_singleton!==true||
          Array.isArray(attrs?.group_members)&&attrs.group_members.length===1&&attrs.group_members[0]===entity;
        const direct=attrs?.group_members==null||Array.isArray(attrs.group_members)&&attrs.group_members.length===1&&attrs.group_members[0]===entity;
        const volumeStep=available&&singleton&&direct&&!['off','standby'].includes(state.state)&&
          Number.isSafeInteger(attrs.supported_features)&&attrs.supported_features>=0&&(attrs.supported_features&1024)!==0;
        snapshot={name:safeText(payload.name),available,
          revision:safeText(payload.revision,160)===payload.revision?payload.revision:'',
          status:available?STATUS[state.state]:'',playback:state?.state,
          title:playing?safeText(attrs.media_title):'',
          source:available&&state.state!=='off'?safeText(attrs.source):'',
          cover:playing?mediaArtwork(entity,attrs.entity_picture):null,
          volume:available&&safeVolume(attrs.volume_level)?attrs.volume_level:null,
          volumeSet:capabilities?.volume===true,volumeUp:volumeStep&&capabilities?.volume_up===true,
          volumeDown:volumeStep&&capabilities?.volume_down===true,play:singleton&&capabilities?.play===true,
          pause:singleton&&capabilities?.pause===true,powerOn:singleton&&capabilities?.turn_on===true,powerOff:singleton&&capabilities?.turn_off===true,
          sources:available&&singleton&&capabilities?.source===true?safeSources(attrs.source_list):[],currentSource:attrs?.source,remoteKeys};
      }
      if(sourceDraft&&(!snapshot?.available||!snapshot.revision||snapshot.currentSource!==sourceDraft.base||
        !snapshot.sources.includes(sourceDraft.choice)))sourceDraft=null;
      if(!snapshot?.available){scopeVersion++;notice.textContent='';}
      render();
    },
    destroy(){closed=true;snapshot=null;sourceDraft=null;clearArtwork();root.remove();notice.remove();}
  };
}
