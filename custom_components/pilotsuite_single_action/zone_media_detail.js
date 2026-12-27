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

// Display-only relation from an already admitted physical-device projection
// and the current authenticated HA display registry. No opaque registry ID
// exists in this frontend map; never persist or use this relation as a grant.
const physicalDevice=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
function mediaGroupRegistrySnapshot(entity,device,label,entities){
  if(!entities||typeof entities!=='object'||Array.isArray(entities)||!Object.hasOwn(entities,entity))return null;
  const entry=entities[entity],labels=entry?.labels;
  if(!entry||typeof entry!=='object'||Array.isArray(entry)||entry.entity_id!==entity||entry.device_id!==device||
    entry.hidden||entry.hidden_by||entry.disabled||entry.disabled_by||
    !Array.isArray(labels)||labels.length>32||labels.some(id=>typeof id!=='string'||!/^[a-z0-9_]{1,128}$/.test(id))||
    new Set(labels).size!==labels.length||!labels.includes(label)||labels.includes('habitus_zone'))return null;
  // The actual stock display row has no opaque registry ID. Retain the
  // exact observed row object and marker only for this short presentation;
  // optional identity fields are corroboration, never a durable binding.
  const optional=['area_id','platform','id','registry_id'];
  if(optional.some(key=>Object.hasOwn(entry,key)&&entry[key]!=null&&
    (typeof entry[key]!=='string'||!entry[key].trim()||entry[key].length>128||/[\x00-\x1f\x7f]/.test(entry[key]))))return null;
  const fields=['entity_id','device_id',...optional,'hidden','hidden_by','disabled','disabled_by'];
  const marker=fields.map(key=>[Object.hasOwn(entry,key),entry[key]]);
  return {entry,labels:[...labels].sort(),marker};
}
function currentMediaGroupRow(row,device,entities){
  const current=row&&mediaGroupRegistrySnapshot(row.entity,device,row.label,entities),prior=row?.registry;
  return !!current&&!!prior&&current.entry===prior.entry&&Array.isArray(prior.labels)&&
    current.labels.length===prior.labels.length&&current.labels.every((id,index)=>id===prior.labels[index])&&
    Array.isArray(prior.marker)&&current.marker.length===prior.marker.length&&
    current.marker.every(([present,value],index)=>present===prior.marker[index]?.[0]&&Object.is(value,prior.marker[index]?.[1]));
}
export function mediaSiblingGroupCurrent(group,entities){
  return !!group&&physicalDevice(group.device)&&Array.isArray(group.rows)&&group.rows.length>=2&&group.rows.length<=16&&
    new Set(group.rows.map(row=>row?.entity)).size===group.rows.length&&
    group.rows.every(row=>currentMediaGroupRow(row,group.device,entities));
}
export function scopedMediaSiblingGroups(scope,visible,entities){
  const ds=scope?.device_scope,players=ds?.players,devices=ds?.devices,standalone=ds?.standalone,labels=scope?.label_membership;
  if(!entities||typeof entities!=='object'||Array.isArray(entities)||!Array.isArray(visible)||visible.length>16||
    !Array.isArray(players)||players.length>16||players.some(id=>typeof id!=='string'||!PLAYER.test(id))||new Set(players).size!==players.length||
    !Array.isArray(devices)||devices.length>768||!Array.isArray(standalone)||standalone.length>768||
    !Array.isArray(scope?.members)||scope.members.length>128||labels?.truncated!==false||!Array.isArray(labels.items)||labels.items.length>512||
    devices.some(group=>typeof group?.id!=='string'||!Array.isArray(group.entities)||group.entities.length>768||
      group.entities.some(id=>typeof id!=='string'))||standalone.some(id=>typeof id!=='string')||
    devices.reduce((n,group)=>n+group.entities.length,standalone.length)>768)return [];
  const counts=new Map(),groups=new Map();
  for(const id of standalone)counts.set(id,(counts.get(id)??0)+1);
  for(const group of devices){
    groups.set(group.id,(groups.get(group.id)??0)+1);
    for(const id of group.entities)counts.set(id,(counts.get(id)??0)+1);
  }
  const admitted=new Set(players),visibleSet=new Set(visible);
  if(visibleSet.size!==visible.length)return [];
  const result=[];
  for(const group of devices){
    if(!physicalDevice(group.id)||groups.get(group.id)!==1)continue;
    const siblings=group.entities.filter(id=>admitted.has(id)&&visibleSet.has(id));
    if(siblings.length<2||new Set(siblings).size!==siblings.length)continue;
    const rows=[];
    for(const entity of siblings){
      const members=scope.members.filter(row=>row?.entity===entity),membership=labels.items.filter(row=>row?.entity===entity);
      const item=membership[0],tag=item?.label_ids;
      if(counts.get(entity)!==1||members.length!==1||membership.length!==1||item.relation!=='service_zone'||
        !Array.isArray(tag)||tag.length!==1||typeof tag[0]!=='string'||!/^[a-z0-9_]{1,128}$/.test(tag[0]))break;
      const registry=mediaGroupRegistrySnapshot(entity,group.id,tag[0],entities);
      if(!registry)break;
      rows.push({entity,name:safeText(members[0].name,160)||entity,label:tag[0],registry});
    }
    if(rows.length===siblings.length)result.push({device:group.id,rows});
  }
  return result;
}
function mediaSiblingStatus(row,states){
  const sample=Object.hasOwn(states??{},row.entity)?states[row.entity]:null,attrs=sample?.attributes;
  if(sample?.entity_id!==row.entity||!attrs||typeof attrs!=='object'||Array.isArray(attrs))return 'Zustand nicht bestätigt.';
  if(attrs.assumed_state===true)return 'Zustand nur angenommen.';
  if(attrs.restored===true)return 'Zustand wiederhergestellt – nicht aktuell bestätigt.';
  if(['assumed_state','restored'].some(key=>Object.hasOwn(attrs,key)&&attrs[key]!==false))return 'Zustand nicht bestätigt.';
  if(!owns(STATUS,sample.state))return 'Zustand nicht verfügbar.';
  const title=['playing','paused','buffering'].includes(sample.state)?safeText(attrs.media_title):'';
  const mask=attrs.supported_features,features=[];
  if(Number.isSafeInteger(mask)&&mask>=0){
    if(mask&16384)features.push(mask&1?'Wiedergabe/Pause':'Wiedergabe');else if(mask&1)features.push('Pause');
    if(mask&4)features.push(mask&1024?'Lautstärke (Wert/Schritte)':'Lautstärke-Wert');else if(mask&1024)features.push('Lautstärke-Schritte');
    if(mask&2048)features.push('Quelle');
    if(mask&128)features.push(mask&256?'Ein/Aus':'Einschalten');else if(mask&256)features.push('Ausschalten');
  }
  return STATUS[sample.state]+(title?' · '+title:'')+' · '+(features.length?'Gemeldet: '+features.join(', '):'Keine dieser Funktionen bestätigt');
}
export function mountMediaSiblingSummary(host,{group,entities,current,focusOriginal}={}){
  if(!mediaSiblingGroupCurrent(group,entities)||current?.()!==true)return null;
  const doc=host.ownerDocument,root=doc.createElement('section'),title=doc.createElement('h4'),list=doc.createElement('ul');
  root.className='ps-media-siblings';root.setAttribute('aria-label','Originalentitäten dieses Geräts');
  root.style.cssText='min-width:0;overflow-wrap:anywhere;border-block-start:1px solid var(--divider-color,#9baeb9);padding-block-start:.4rem;margin-block:.4rem;';
  title.textContent='Originalentitäten dieses Geräts';title.style.margin='.2rem 0';
  const note=doc.createElement('p');note.textContent='Angezeigte Originale · getrennte Steuerung.';
  note.style.margin='.2rem 0';list.style.cssText='list-style:none;padding:0;margin:0;display:grid;gap:.45rem;min-width:0;';
  root.append(title,note,list);
  let closed=false;
  const valid=()=>!closed&&root.isConnected&&current?.()===true&&mediaSiblingGroupCurrent(group,entities);
  const destroy=()=>{closed=true;root.remove();};
  const slots=group.rows.map(row=>{
    const item=doc.createElement('li'),name=doc.createElement('strong'),id=doc.createElement('code'),
      status=doc.createElement('span'),button=doc.createElement('button');
    item.dataset.mediaSibling=row.entity;item.style.cssText='display:grid;gap:.15rem;min-width:0;overflow-wrap:anywhere;';
    name.textContent=row.name;id.textContent=row.entity;status.setAttribute('data-media-sibling-status','');
    button.type='button';button.textContent='Zur Originalkarte';button.style.cssText='min-height:44px;min-width:0;white-space:normal;';
    button.setAttribute('aria-label','Zur Originalkarte: '+row.entity);
    button.onclick=()=>{if(!valid()){destroy();return;}focusOriginal?.(row.entity);};
    item.append(name,id,status,button);list.append(item);return {row,status};
  });
  host.append(root);
  return {update(states){if(!valid()){destroy();return;}
    for(const {row,status} of slots){const text=mediaSiblingStatus(row,states);if(status.textContent!==text)status.textContent=text;}
  },destroy};
}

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
  let artwork=null,artworkKey=null,availableHeading=null;
  const clearArtwork=()=>{if(artwork){artwork.onerror=null;artwork.remove();}artwork=null;artworkKey=null;};

  async function send(view,action){
    if(closed||pending||view!==snapshot||view.universalReadOnly||typeof onAction!=='function')return;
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
    // A sibling jump focuses this heading. Leave it in place during a valid
    // readback instead of removing it and trying to reclaim focus later.
    const retain=view?.available&&availableHeading&&active===availableHeading&&
      root.isConnected&&root.parentNode===host&&active.parentNode===root;
    const heading=retain?active:make('h3'),name=view?.name||'Mediengerät';
    if(heading.textContent!==name)heading.textContent=name;
    if(!retain)heading.tabIndex=-1;
    availableHeading=view?.available?heading:null;
    // HA may advance the action revision on unrelated readbacks. Rebuild
    // all revision-bound controls as before; retain only an unchanged local
    // artwork node in this same authorized card (not a response cache).
    const nextArtwork=view?.available&&view.cover?JSON.stringify([view.cover,view.title,view.source]):null;
    if(!nextArtwork||artworkKey!==nextArtwork||artwork?.parentNode!==root)clearArtwork();
    for(const child of [...root.childNodes])if(child!==artwork&&child!==heading)child.remove();
    if(!retain)root.prepend(heading);
    const restore=()=>{
      if(!keep)return;
      const matching=[...root.querySelectorAll('[data-media-control]')].find(el=>el.dataset.mediaControl===keep);
      (matching&&!matching.disabled?matching:heading).focus({preventScroll:true});
    };
    const universalNote=()=>{if(view?.universalReadOnly)root.append(make('p','Konfigurierter Universal-Medienplayer: Steuerung im Home-Assistant-Originaldialog.'));};
    if(!view||!view.available){root.append(make('p','Medienstatus nicht verfügbar.'));universalNote();restore();return;}
    const description=make('p',view.status+(view.title?' · '+view.title:'')
      +(view.source?' · Quelle: '+view.source:''));
    root.insertBefore(description,artwork);
    if(view.cover&&!artwork){
      const cover=make('img');cover.src=view.cover;cover.alt='Albumcover';
      cover.referrerPolicy='no-referrer';cover.loading='lazy';cover.width=108;cover.height=108;
      cover.style.objectFit='contain';cover.style.maxInlineSize='100%';
      artwork=cover;artworkKey=nextArtwork;
      cover.onerror=()=>{if(artwork===cover)clearArtwork();};root.append(cover);
    }
    if(view.universalReadOnly){
      if(view.volume!==null)root.append(make('p','Lautstärke '+Math.round(view.volume*100)+' %'));
      universalNote();restore();return;
    }
    const group=make('div');group.setAttribute('role','group');
    const actionable=view.powerOn&&['off','standby'].includes(view.playback)||
      view.powerOff&&!['off','standby'].includes(view.playback)||
      view.play&&view.playback!=='playing'||view.pause&&view.playback==='playing'||view.stop||
      view.volumeSet&&view.volume!==null||view.volumeUp||view.volumeDown||view.mute!==null||view.sources.length>0||view.remoteKeys.length>0;
    const enabled=typeof onAction==='function'&&Boolean(view.revision)&&actionable;
    group.setAttribute('aria-label',enabled?'Mediensteuerung':'Medienstatus');
    if(!enabled)root.append(make('p','Für den aktuellen Zustand sind keine direkten Medienbefehle bestätigt.'));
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
    if(view.stop)button('Stoppen (HA-Funktion)',{kind:'stop'});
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
    if(view.mute!==null)button(view.mute?'Ton einschalten':'Stumm schalten',{kind:'mute',muted:!view.mute});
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
        node.onclick=()=>void send(view,{kind:'remote',key,remote_entity:view.remoteEntity,remote_registry_id:view.remoteRegistryId});remote.append(node);
      }
      root.append(remote);
    }else if(view.remoteUnavailable)root.append(make('p','Fernbedienung nicht verfügbar. Originalgerät in Home Assistant öffnen.'));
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
      const previous=snapshot?.playback;
      snapshot=null;
      if(payload?.anchor===anchor&&payload.entity===entity&&payload.readable===true){
        const {state,capabilities}=payload;
        const attrs=state?.attributes;
        const available=!!state&&typeof state==='object'&&!Array.isArray(state)&&owns(state,'entity_id')&&state.entity_id===entity&&
          owns(state,'state')&&typeof state.state==='string'&&owns(STATUS,state.state)&&owns(state,'attributes')&&
          !!attrs&&typeof attrs==='object'&&!Array.isArray(attrs)&&
          ['restored','assumed_state'].every(key=>!(key in attrs)||owns(attrs,key)&&attrs[key]===false);
        const universalReadOnly=capabilities?.universal_read_only===true;
        const remote=capabilities?.remote;
        const remoteKeys=remote?.authorized===true&&remote.anchor===anchor&&remote.player===entity&&
          typeof remote.entity==='string'&&REMOTE.test(remote.entity)&&/^[a-f0-9]{32}$/.test(remote.registry_id??'')&&
          Array.isArray(remote.keys)?[...new Set(remote.keys.filter(key=>typeof key==='string'&&owns(KEY_LABELS,key)))]:[];
        const playing=available&&['playing','paused','buffering'].includes(state.state);
        const singleton=capabilities?.sonos_group_singleton!==true||
          Array.isArray(attrs?.group_members)&&attrs.group_members.length===1&&attrs.group_members[0]===entity;
        const direct=attrs?.group_members==null||Array.isArray(attrs.group_members)&&attrs.group_members.length===1&&attrs.group_members[0]===entity;
        const volumeStep=available&&singleton&&direct&&!['off','standby'].includes(state.state)&&
          Number.isSafeInteger(attrs.supported_features)&&attrs.supported_features>=0&&(attrs.supported_features&1024)!==0;
        snapshot={name:safeText(payload.name),available,universalReadOnly,
          revision:safeText(payload.revision,160)===payload.revision?payload.revision:'',
          status:available?STATUS[state.state]:'',playback:state?.state,
          title:playing?safeText(attrs.media_title):'',
          source:available&&state.state!=='off'?safeText(attrs.source):'',
          cover:playing?mediaArtwork(entity,attrs.entity_picture):null,
          volume:available&&safeVolume(attrs.volume_level)?attrs.volume_level:null,
          mute:available&&Object.hasOwn(capabilities??{},'mute')&&capabilities.mute===true&&Object.hasOwn(capabilities,'sonos_group_singleton')&&capabilities.sonos_group_singleton===true&&singleton&&owns(attrs,'group_members')&&
            !['off','standby'].includes(state.state)&&owns(attrs,'supported_features')&&Number.isSafeInteger(attrs.supported_features)&&attrs.supported_features>=0&&
            (attrs.supported_features&8)!==0&&owns(attrs,'is_volume_muted')&&Object.hasOwn(Object.getOwnPropertyDescriptor(attrs,'is_volume_muted'),'value')&&typeof attrs.is_volume_muted==='boolean'?attrs.is_volume_muted:null,
          volumeSet:capabilities?.volume===true,volumeUp:volumeStep&&capabilities?.volume_up===true,
          volumeDown:volumeStep&&capabilities?.volume_down===true,play:singleton&&capabilities?.play===true,
          pause:singleton&&capabilities?.pause===true,
          stop:available&&singleton&&direct&&playing&&Number.isSafeInteger(attrs.supported_features)&&attrs.supported_features>=0&&(attrs.supported_features&4096)!==0&&capabilities?.stop===true,powerOn:singleton&&capabilities?.turn_on===true,powerOff:singleton&&capabilities?.turn_off===true,
          sources:available&&singleton&&capabilities?.source===true?safeSources(attrs.source_list):[],currentSource:attrs?.source,remoteKeys,remoteEntity:remote?.entity,remoteRegistryId:remote?.registry_id,
          remoteUnavailable:capabilities?.remote_unavailable===true||remote?.authorized===true&&!remoteKeys.length};
      }
      if(sourceDraft&&(!snapshot?.available||snapshot.universalReadOnly||!snapshot.revision||snapshot.currentSource!==sourceDraft.base||
        !snapshot.sources.includes(sourceDraft.choice)))sourceDraft=null;
      const next=snapshot?.playback;
      if(!snapshot?.available||(previous!==next&&[previous,next].some(state=>state==='standby'||state==='off'))){
        scopeVersion++;notice.textContent='';
      }
      render();
    },
    destroy(){closed=true;snapshot=null;sourceDraft=null;clearArtwork();root.remove();notice.remove();}
  };
}
