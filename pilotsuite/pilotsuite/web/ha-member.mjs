import {renderSourceComparison,renderThermostatHistory} from './zone-device-inventory-visual.mjs';
// Reuse the current member projection and the existing device history binding.
// Only a deliberate selection may request one series or open the HA original.
// Membership means the native, admitted current Area-reference roster,
// not another sensor's value, a guessed average or independent evidence.
export function climateReferenceMembership(zone,row){
  const kind=row?.domain==='sensor'?row.device_class:null;
  if(!['temperature','humidity'].includes(kind))return null;
  const scope=zone?.scope,input=zone?.input,metadata=input?.deviceContent?.entity_metadata;
  const declaration=input?.scopeAliasInput?.areaMeasurements?.declaration;
  const field=kind==='temperature'?'temperature_entity_id':'humidity_entity_id';
  if(!scope||!Array.isArray(metadata)||typeof declaration?.[field]!=='string'||
    !['zone_id','revision','snapshot_id'].every(k=>declaration.scope?.[k]===scope[k]))return null;
  const eid=declaration[field],oldRows=metadata.filter(r=>r.entity_id===eid);
  const old=oldRows.length===1?oldRows[0]:null;
  const history=zone.climateHistory?.get(kind),configured=zone.climateAlternatives?.get(kind)?.configured;
  const platform=old&&zone.platforms?.get(old.member_id);
  const group=['group','min_max'].includes(platform)||configured?.kind==='group'||history?.kind==='aggregate';
  // A direct single reporter has no group roster to classify. A derived
  // or unresolved reference can have one; do not infer its constituents.
  if(!group)return !old||['template','statistics','filter','average','trend','integration','derivative','utility_meter'].includes(platform)?'unknown':null;
  const local=r=>r&&metadata.includes(r)&&r.snapshot_id===scope.snapshot_id&&r.domain==='sensor'&&r.device_class===kind&&
    /^registry:[a-f0-9]{32}$/.test(r.member_id)&&metadata.filter(v=>v.entity_id===r.entity_id||v.member_id===r.member_id).length===1;
  if(!local(old)||!local(row))return 'unknown';
  if(row===old)return 'reference';
  const ids=history?.source_ids,rows=history?.sources;
  if(history?.kind!=='aggregate'||history.sources_complete!==true||history.zone_id!==scope.zone_id||
    history.label_id!==scope.tag||history.area_id!==declaration.area_id||history.row!==old||
    history.entity_id!==eid||history.member_id!==old.member_id||
    !Array.isArray(ids)||!Array.isArray(rows)||ids.length<2||ids.length!==rows.length||
    new Set(ids).size!==ids.length||new Set(rows.map(r=>r?.member_id)).size!==rows.length||
    rows.some((r,i)=>!local(r)||r===old||r.entity_id!==ids[i]))return 'unknown';
  if(configured&&(configured.kind!=='group'||configured.row!==old||configured.entity_id!==eid||
    configured.member_id!==old.member_id||configured.unit!==history.unit||!Array.isArray(configured.source_ids)||
    configured.source_ids.length!==ids.length||configured.source_ids.some((id,i)=>id!==ids[i])||
    !Array.isArray(configured.sources)||configured.sources.length!==rows.length||
    configured.sources.some((r,i)=>r!==rows[i])))return 'unknown';
  return rows.includes(row)?'member':'nonmember';
}
export function climateReferenceMembershipText(status){
  const captions={member:'Teil der aktuellen Referenz',nonmember:'Nicht Teil der aktuellen Referenz (Quellenliste vollständig belegt)',
    unknown:'Zugehörigkeit zur aktuellen Referenz offen',reference:'Aktuelle Sammelreferenz'};
  return Object.hasOwn(captions,status)?captions[status]:null;
}
// A temporarily unavailable observation has no numeric value or unit.
// The Recorder still belongs to the same sensor if its native binding is
// intact. Never borrow a neighbouring sensor's unit or invent a live value.
function historyUnit(zone,row){
  if(row?.domain==='climate')return zone.climateHistoryUnits?.get(row.member_id)??null;
  if(row?.domain!=='sensor')return null;
  const id=row.member_id,preparation=zone.input.scopeAliasInput.preparation;
  const link=preparation.registry_member_links.find(r=>r.member_id===id);
  const value=link?.stock_member;
  if(value?.unit)return value.unit;
  if(!['unknown','unavailable'].includes(value?.state))return null;
  const b=zone.liveReports?.get(id);
  if(!b?.metric||b.row!==row||b.link!==link||b.preparation!==preparation||
     row.snapshot_id!==zone.scope.snapshot_id||row.device_class!==b.metric||
     row.entity_id!==link.entity_id||value.id!==row.entity_id||
     zone.deviceLinks?.get(link)?.row!==row||
     zone.input.scopeAliasInput.native_observations?.records?.[b.recordAt]!==b.report)return null;
  return b.unit;
}

export function selectedMeasurement(zone,member,reply){
  const {zone_id,snapshot_id,revision}=zone.scope;
  const raw=zone.input;
  const row=raw.deviceContent.entity_metadata.find(x=>x.member_id===member);
  const unit=historyUnit(zone,row);
  const {start_us,end_us}=reply?.window??{};
  if(!row||row.domain!=='sensor'||reply?.status!=='history'||reply.entity_id!==row.entity_id||
     !unit||reply.unit!==unit||!Array.isArray(reply.samples)||reply.samples.length>1500||
     !Number.isSafeInteger(start_us)||!Number.isSafeInteger(end_us)||end_us-start_us!==7200000000)
    throw new Error('history_unavailable');
  const module_id='Messverlauf',request_id='history:'+member;
  const context={scope:{zone_id,revision,snapshot_id,module_id},member_id:member,
    reference_id:null,source_id:'HA Recorder',time_basis:'unix_epoch_us',unit};
  const samples=reply.samples.map(({timestamp_us,status,value,unit},i)=>({
    context,sample_id:request_id+'-'+i,timestamp_us,status,value,unit}));
  const request={request_id,context,window:{start_us,end_us},carry_in:null,
    coverage:[{context,start_us,end_us,status:'unknown'}],samples};
  return {...raw,scopeAliasInput:{...raw.scopeAliasInput,module_ids:[...raw.scopeAliasInput.module_ids,module_id]},
    appRequests:{...raw.appRequests,historyRequests:[request],
      styxSelection:{scope:context.scope,historySelection:{member_id:member,request_id}}},
    deviceContent:{...raw.deviceContent,historyBindings:[{member_id:member,request_id}]}};
}

export function selectedClimateMeasurement(document,zone,member,reply){
  const row=zone.input.deviceContent.entity_metadata.find(x=>x.member_id===member);
  if(!row||row.domain!=='climate'||row.snapshot_id!==zone.scope.snapshot_id)throw new Error('history_unavailable');
  const figure=renderThermostatHistory(document,reply,{entity_id:row.entity_id,unit:historyUnit(zone,row)});
  return {member_id:member,figure};
}

export async function readMeasurement(body, signal){
  const r=await fetch('./history',{method:'POST',credentials:'same-origin',mode:'same-origin',
    referrerPolicy:globalThis.location?.protocol==='http:'?'strict-origin':'',
    headers:{'X-PilotSuite-View':'zones','Content-Type':'application/json'},
    body:JSON.stringify(body),redirect:'error',cache:'no-store',signal});
  const data=await r.json();
  if(!r.ok||!['history','history_climate'].includes(data.status))throw new Error(data.status||'history_unavailable');
  return data;
}

// Reserve real names first, including names that already look like a suffix.
export function cardLabels(metadata){
  const fold=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
  const reserved=new Set(),duplicates=new Set();
  for(const {label} of metadata){
    const key=fold(label);
    if(reserved.has(key))duplicates.add(key);
    reserved.add(key);
  }
  const names=new Map();
  for(const row of metadata){
    if(!duplicates.has(fold(row.label)))continue;
    const base=row.label+' ('+row.entity_id+')';
    let value=base;
    for(let i=2;reserved.has(fold(value));i++)value=base+' · '+i;
    reserved.add(fold(value));
    names.set(row,value);
  }
  return names;
}

// Home Assistant listens for hass-more-info on the enclosing app panel.
// Use only our own live iframe as the event source, never a service or a
// mirrored dialog. Other hosts keep the existing HA form deep link.
function appFrame(doc){
  try{
    const view=doc.defaultView,frame=view?.frameElement;
    return frame?.localName==='iframe'&&frame.isConnected&&frame.contentWindow===view&&
      frame.getRootNode()?.host?.localName==='ha-panel-app'?frame:null;
  }catch{return null;}
}
// Keep just a visible button's coordinates for this gesture. No layout
// reference or device state is retained. A canvas still uses the viewport
// after verification, since the user can continue to navigate the model.
const originalPress=new WeakMap();
function visibleAnchor(win,origin){
  const rect=origin?.getBoundingClientRect?.();
  return rect&&rect.bottom>0&&rect.top<win.innerHeight?
    {top:rect.top,width:win.innerWidth,height:win.innerHeight}:null;
}
function trackOriginalPress(doc){
  if(!doc?.addEventListener||originalPress.has(doc)||!appFrame(doc))return;
  const state={epoch:0,buttons:new WeakMap()};
  originalPress.set(doc,state);
  const cancel=()=>{state.epoch++;};
  doc.addEventListener('pointerdown',event=>{
    cancel();
    const button=event.target?.closest?.('button[data-original-launch],button[data-brain-original]');
    if(button)state.buttons.set(button,{epoch:state.epoch,at:performance.now(),
      member:button.dataset.brainOriginal,anchor:visibleAnchor(doc.defaultView,button)});
  },true);
  for(const name of ['wheel','touchmove','keydown','pointercancel','visibilitychange'])
    doc.addEventListener(name,cancel,{capture:true,passive:true});
  doc.defaultView.addEventListener('pagehide',cancel);
}
// The host may restore the iframe but leave its inner focus on BODY.
// Bridge a single dialog return, including transient frame focus. Any
// intervening interaction or change of view takes priority over restoration.
function returnToOpener(doc,origin,current,anchor,button){
  const win=doc.defaultView;
  if(!origin?.isConnected||!win?.addEventListener)return;
  const lifetime=new AbortController(),{signal}=lifetime;
  let settling=null,settled=false;
  const stop=()=>{win.clearTimeout(opening);win.clearTimeout(settling);lifetime.abort();};
  const opening=win.setTimeout(stop,5000);
  for(const name of ['pointerdown','keydown','wheel','touchstart','touchmove','submit','visibilitychange'])
    doc.addEventListener(name,stop,{capture:true,signal});
  doc.addEventListener('focusin',event=>{
    if(event.target!==origin&&event.target!==doc.body&&event.target!==doc.documentElement)stop();
  },{capture:true,signal});
  win.addEventListener('pagehide',stop,{signal});
  win.addEventListener('blur',()=>{
    win.clearTimeout(opening);
    // HA may briefly focus the iframe between two dialog layers. In that
    // case wait for the real return. Never move focus out of the host or
    // claim it from a different control, even for a single animation frame.
    const restore=(retry,final=false)=>{
      if(signal.aborted||!doc.hasFocus())return;
      if((doc.activeElement!==doc.body&&doc.activeElement!==doc.documentElement&&doc.activeElement!==origin)||
         !current()||!origin.isConnected||origin.disabled||origin.closest?.('[hidden],[inert]')||
         origin.checkVisibility?.()===false)return stop();
      // A late layout change can move a focused opener after two paints.
      // A final position correction must not take focus back a second time.
      if(final&&settled&&doc.activeElement!==origin)return stop();
      if(doc.activeElement!==origin)origin.focus({preventScroll:true});
      if(doc.activeElement===origin&&anchor){
        // Keep the visible opener at its original height, even if HA moved
        // the frame or refocused it itself. Recheck once after layout.
        const y=origin.getBoundingClientRect().top;
        if(win.innerWidth===anchor.width&&win.innerHeight===anchor.height&&
           Number.isFinite(y)&&Math.abs(y-anchor.top)>0.5)
          win.scrollBy?.({top:y-anchor.top,behavior:'instant'});
        if(retry)return win.requestAnimationFrame(()=>restore(false));
        if(button&&!final){settled=true;return;}
      }
      if(doc.activeElement===origin||!retry)return stop();
      win.requestAnimationFrame(()=>restore(false));
    };
    win.addEventListener('focus',()=>{
      // A busy WebView can deliver the first paint after the deadline.
      // Give the very same guards one last chance, then retire this return.
      settling??=win.setTimeout(()=>{restore(false,true);stop();},600);
      win.requestAnimationFrame(()=>restore(true));
    },{signal});
  },{once:true,signal});
}
export function inlineOriginal(doc,selection,current,origin){
  const frame=appFrame(doc);
  if(!frame)return null;
  const {entity_id}=selection;
  const attached=()=>!doc.hidden&&current()&&frame===appFrame(doc);
  const valid=()=>attached()&&(!origin||doc.activeElement===origin);
  return (async()=>{
    try{
      if(!valid())return false;
      const win=doc.defaultView;
      const button=origin?.dataset?.originalLaunch!==undefined||origin?.dataset?.brainOriginal!==undefined;
      const state=button&&originalPress.get(doc),epoch=state?.epoch;
      const press=state?.buttons?.get(origin);
      if(press)state.buttons.delete(origin);
      const early=button&&(press&&press.epoch===epoch&&press.member===origin.dataset.brainOriginal&&
        performance.now()-press.at<1000?press.anchor:visibleAnchor(win,origin));
      const r=await fetch('./original',{method:'POST',mode:'same-origin',
        referrerPolicy:globalThis.location?.protocol==='http:'?'strict-origin':'',credentials:'same-origin',
        redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),
        headers:{'Content-Type':'application/json','X-PilotSuite-View':'zones'},
        body:JSON.stringify(selection)});
      if(!r.ok)return false;
      const data=await r.json();
      if(data?.status!=='verified'||data.entity_id!==entity_id||!valid())return false;
      // An input during verification may still be coasting at dispatch.
      // Never restore a partial scroll recorded in the middle of that gesture.
      const anchor=button?(state?.epoch===epoch?early:null):visibleAnchor(win,origin);
      returnToOpener(doc,origin,attached,anchor,button);
      frame.dispatchEvent(new CustomEvent('hass-more-info',{bubbles:true,composed:true,
        detail:{entityId:entity_id}}));
      return true;
    }catch{return false;}
  })();
}
export function memberTools(root,zone,view,current,load,selected,pointCheck){
  let opening=0,historyJob=0,activeFigure=null;
  if(!root.querySelectorAll)return;
  const doc=root.ownerDocument;
  trackOriginalPress(doc);
  const metadata=zone.input.deviceContent.entity_metadata;
  const rows=new Map(metadata.map(r=>[r.member_id,r]));
  const controls=new Map(),names=cardLabels(metadata);
  for(const card of root.querySelectorAll('li.ps-device-inventory__member-row[data-member-id]')){
    const member_id=card.getAttribute('data-member-id'), row=rows.get(member_id);
    if(!row||controls.has(member_id))continue;
    const label=names.get(row)??row.label;
    const title=card.querySelector('.ps-device-inventory__member-title');
    if(title&&names.has(row))title.textContent=label;
    const value=zone.cardReadings?.get(row);
    if(value){
      const report=card.querySelector('.ps-device-inventory__report-value');
      if(report)report.textContent=value;
    }
    const membership=climateReferenceMembership(zone,row),caption=climateReferenceMembershipText(membership);
    const previous=card.querySelector('[data-climate-reference-membership]');
    if(caption){
      const note=previous??doc.createElement('div');note.className='ps-z-meta';
      note.dataset.climateReferenceMembership=membership;note.textContent=caption+' · Stand beim Einlesen';
      if(!previous)card.append(note);
    }else previous?.remove?.();
    if(!view.layout_ref)continue;
    const entity_id=row.entity_id;
    const fields=()=>({ref:view.layout_ref,zone_id:zone.scope.zone_id,label_id:zone.scope.tag,member_id,entity_id});
    const tools=doc.createElement('div'),form=doc.createElement('form'),submit=doc.createElement('button');
    tools.className='ps-tools';
    if(names.has(row)){tools.setAttribute('role','group');tools.setAttribute('aria-label',label);}
    form.method='post';form.target='_blank';form.rel='noopener';form.action='./original';
    for(const [name,value] of Object.entries(fields())){
      const input=doc.createElement('input');input.type='hidden';input.name=name;input.value=value;
      form.append(input);
    }
    form.onsubmit=e=>{
      if(!current()||!card.isConnected||doc.hidden){e.preventDefault();return;}
      // WebKit doesn't focus a clicked button. Keep the actual opener
      // available for HA's normal focus return, including keyboard use.
      // requestSubmit() from a zone or the Brain has its own visible origin.
      if(e.submitter===submit&&appFrame(doc))submit.focus({preventScroll:true});
      const ticket=++opening,origin=doc.activeElement,point=pointCheck?.();
      // The Brain reuses one button as the selected entity changes.
      const attached=()=>ticket===opening&&current()&&card.isConnected&&form.isConnected&&
        (!point||point(origin,member_id,entity_id))&&
        (origin?.dataset?.brainOriginal===undefined||origin.dataset.brainOriginal===member_id);
      const valid=()=>attached()&&doc.activeElement===origin;
      if(point&&!valid()){e.preventDefault();return;}
      const request=inlineOriginal(doc,fields(),attached,origin);
      if(!request)return;
      e.preventDefault();
      const note=doc.getElementById?.('ps-live');
      // Opening an HA dialog must not collapse the live status above
      // the zone. Announce progress on the opener, not in that row.
      const previous=note?.textContent;
      origin?.setAttribute?.('aria-busy','true');
      request.then(opened=>{
        origin?.removeAttribute?.('aria-busy');
        if(!note||ticket!==opening||!valid()||opened||note.textContent!==previous)return;
        note.hidden=false;
        note.textContent='HA-Karte nicht geöffnet. Bitte Zuordnung und Verbindung prüfen.';
      });
    };
    submit.type='submit';submit.textContent='In Home Assistant öffnen';
    submit.setAttribute('aria-label',label+' · In Home Assistant öffnen'+(appFrame(doc)?'':' (neuer Tab)'));
    form.append(submit);tools.append(form);controls.set(member_id,submit);
    if(historyUnit(zone,row)){
      const b=doc.createElement('button'),note=doc.createElement('span');
      b.type='button';b.textContent='Verlauf · 2 Stunden';
      b.setAttribute('aria-label',label+' · Messverlauf der letzten zwei Stunden');
      note.setAttribute('role','status');
      b.onclick=async()=>{
        if(!current()||!card.isConnected||b.getAttribute('aria-busy')==='true')return;
        b.focus({preventScroll:true});
        if(doc.activeElement!==b)return;
        const request=fields(),job=++historyJob;
        let left=false;
        const leave=()=>{left=true;};
        b.addEventListener?.('blur',leave,{once:true});
        const active=()=>!left&&job===historyJob&&current()&&doc.activeElement===b&&
          request.ref===view.layout_ref&&card.isConnected&&card.contains(b)&&
          card.getAttribute('data-member-id')===member_id;
        b.setAttribute('aria-busy','true');note.textContent='Verlauf wird geladen …';
        let message='';
        try{
          const next=await load(request,b,active);
          if(!active())return;
          if(!next?.figure||next.member_id!==member_id)throw new Error('history_unavailable');
          // Only one selected series. Keep the opener, original controls,
          // return link and any surrounding dialog in their existing DOM.
          if(activeFigure?.parentNode)activeFigure.parentNode.removeChild(activeFigure);
          activeFigure=next.figure;
          card.append(activeFigure);
          // A thermostat has no single-series evidence for Styx: clear
          // the previous sensor instead of attributing it to the new graph.
          selected?.(next.styxContext);
          message='Verlauf in der Gerätekarte geladen.';
        }catch{
          if(active())message='Verlauf nicht bestätigt. Bitte aktualisiere die Ansicht.';
        }finally{
          b.removeEventListener?.('blur',leave);
          b.setAttribute('aria-busy','false');note.textContent=message;
        }
      };
      controls.set(member_id,b);tools.append(b,note);
    }
    const figure=card.querySelector('.ps-device-inventory__history');
    if(figure)card.insertBefore(tools,figure);else card.append(tools);
  }
  return controls;
}

function homeKitDestination(d){
  if(typeof d?.view!=='string'||!/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(d.view)||
     typeof d.configurable!=='boolean'||!Array.isArray(d.pool)||!d.pool.length||
     !Array.isArray(d.topics)||!d.topics.some(t=>t==='homekit'||t==='kopplung')||
     !d.topics.every(t=>['homekit','sprache','kopplung'].includes(t)))return false;
  const seen=new Set();
  for(const row of d.pool){
    const id=row?.entity_id;
    if(typeof id!=='string'||!/^[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}$/.test(id)||
       /^(?:camera|lock)\./.test(id)||seen.has(id)||typeof row.label!=='string'||
       !row.label.trim()||/[\p{C}\p{Zl}\p{Zp}]/u.test(row.label))return false;
    seen.add(id);
  }
  return true;
}

// The dashboard owns the selection and pairing. A pool is only a list of candidates.
export function homeKitModule(host,destination,local){
  const doc=host.ownerDocument;
  const add=(parent,tag,cls='',text='')=>{
    const el=doc.createElement(tag);
    if(cls)el.className=cls;
    if(text)el.textContent=text;
    parent.append(el);
    return el;
  };
  const panel=add(host,'section','ps-homekit');
  panel.setAttribute('aria-label','HomeKit');
  const valid=homeKitDestination(destination);
  const notes=[];
  if(valid){
    const check=destination.version_check;
    if(!destination.configurable||check==='mismatch')notes.push('Nur Anzeige.');
    if(check==='mismatch')notes.push('Die Auswahl ist für die installierte Home-Assistant-Version nicht geprüft.');
    else if(check==='unknown')notes.push('Versionsprüfung nicht belegt. Die Bearbeitung hängt von Home Assistant ab.');
    notes.push('Die Liste bestätigt weder Freigabe noch Kopplung.');
  }else notes.push('Für diese Zone ist kein eindeutiges HomeKit-Ziel bekannt.');
  add(panel,'p','ps-z-meta',notes.join(' '));
  const actions=add(panel,'div','ps-z-actions');
  const link=(title,path)=>{
    const a=add(actions,'a','',title);
    a.href=path;a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';
    a.setAttribute('aria-label',title+' (neuer Tab)');
  };
  if(valid){
    const path='/habitus-zonen/'+destination.view;
    if(destination.topics.includes('homekit'))link('Auswahl öffnen',path+'#homekit');
    if(destination.topics.includes('kopplung'))link('Kopplung öffnen',path+'#kopplung');
  }
  link('HomeKit Bridge verwalten','/config/integrations/integration/homekit');
  if(!valid)return false;
  const details=add(panel,'details','ps-homekit-pool');
  add(details,'summary','','Kandidaten ('+destination.pool.length+')');
  const filter=add(details,'div','ps-homekit-filter');
  const query=add(filter,'input');
  query.type='search';query.value='';query.autocomplete='off';
  query.setAttribute('aria-label','HomeKit-Kandidaten filtern');
  query.placeholder='Name oder Entitäts-ID';
  const count=add(filter,'output');
  count.setAttribute('aria-live','polite');
  const fold=s=>s.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');
  // Resolve names across the whole pool. Filtering must not change identities
  // or turn a local detail link into a statement about bridge membership.
  const names=cardLabels(destination.pool);
  const grouped=[[],[]];
  for(const row of destination.pool){
    const id=row.entity_id,open=local instanceof Map?local.get(id):undefined;
    grouped[typeof open==='function'?0:1].push({row,id,open});
  }
  const groups=[];
  for(const [i,items] of grouped.entries()){
    if(!items.length)continue;
    const box=add(details,'section');
    const title=add(box,'h4');
    const list=add(box,'ul');
    const rows=items.map(({row,id,open})=>{
      const name=names.get(row)??row.label;
      const li=add(list,'li');
      if(i===0){
        const button=add(li,'button','',name);
        button.type='button';
        button.setAttribute('aria-label',name+' · Details öffnen');
        button.onclick=()=>{
          if(button.isConnected&&!li.hidden&&local.get(id)===open)open(button);
        };
      }else li.textContent=name;
      return {li,key:fold(name+' '+id)};
    });
    groups.push({box,title,rows,label:i===0?'Mit Zonendetail':'Weitere Kandidaten'});
  }
  const update=()=>{
    const term=fold(query.value);
    let total=0;
    for(const {box,title,rows,label} of groups){
      let shown=0;
      for(const {li,key} of rows){
        li.hidden=!key.includes(term);
        if(!li.hidden)shown++;
      }
      box.hidden=shown===0;
      title.textContent=label+' · '+shown;
      total+=shown;
    }
    count.textContent=total?total+' von '+destination.pool.length:'Keine Treffer';
  };
  query.oninput=update;update();
  return true;
}

// A deliberate click in the currently selected owner house context. No
// fetching when rendering, no source selection by name, and no retry on drift.
export function mountHistoryComparison(parent,candidate,layoutRef,current,zoneContext=null){
  const zonal=zoneContext!==null;
  const contextKeys=['zone_id','label_id','area_id','role'];
  if(zonal&&(!zoneContext||Object.keys(zoneContext).length!==contextKeys.length||
     !contextKeys.every(k=>typeof zoneContext[k]==='string'&&zoneContext[k]&&zoneContext[k]===candidate?.[k])||
     !(zoneContext.role==='temperature'?['°C','°F'].includes(candidate?.unit):
       zoneContext.role==='humidity'&&candidate?.unit==='%')))return null;
  if(candidate?.kind!=='aggregate'||candidate.sources_complete!==true||
     !Array.isArray(candidate.source_ids)||candidate.source_ids.length<2||candidate.source_ids.length>8||
     typeof layoutRef!=='string'||!layoutRef||typeof current!=='function')return null;
  const doc=parent.ownerDocument,box=doc.createElement('section'),button=doc.createElement('button'),
    notice=doc.createElement('p'),output=doc.createElement('div');
  if(zonal)box.dataset.zoneComparison=zoneContext.role;
  else box.dataset.houseComparison='';
  button.type='button';button.textContent=zonal?'Konfigurierten Quellenverlauf vergleichen · 2 Stunden':'Quellenverlauf vergleichen · 2 Stunden';
  notice.setAttribute('role','status');
  box.append(button,notice,output);parent.append(box);
  const selected={...candidate,source_ids:[...candidate.source_ids]};
  const selection={...(zonal?zoneContext:{}),entity_id:selected.entity_id,member_id:selected.member_id,revision:selected.revision};
  const attached=()=>box.isConnected&&button.isConnected&&current()&&
    Object.keys(selection).every(k=>candidate[k]===selection[k])&&(!zonal||candidate.unit===selected.unit)&&
    candidate.kind===selected.kind&&candidate.sources_complete===true&&
    Array.isArray(candidate.source_ids)&&candidate.source_ids.join('\n')===selected.source_ids.join('\n');
  button.onclick=async()=>{
    if(!attached()||button.getAttribute('aria-busy')==='true')return;
    button.focus({preventScroll:true});if(doc.activeElement!==button)return;
    const controller=new AbortController();
    const leave=()=>controller.abort();
    button.addEventListener('blur',leave,{once:true});
    button.setAttribute('aria-busy','true');notice.textContent='Verlauf wird geladen …';output.replaceChildren();
    try{
      const data=await fetch('./history',{method:'POST',credentials:'same-origin',mode:'same-origin',
        referrerPolicy:globalThis.location?.protocol==='http:'?'strict-origin':'',
        headers:{'X-PilotSuite-View':'zones','Content-Type':'application/json'},
        body:JSON.stringify({ref:layoutRef,[zonal?'zone_comparison':'comparison']:selection}),redirect:'error',cache:'no-store',
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(45000)])});
      const result=await data.json();
      if(!attached()||controller.signal.aborted||doc.activeElement!==button)return;
      if(!data.ok||zonal&&result?.unit!==selected.unit)throw new Error('history_unavailable');
      output.append(renderSourceComparison(doc,result,selected));
      notice.textContent='Quellenvergleich geladen.';
    }catch{if(attached()&&!controller.signal.aborted)notice.textContent='Verlauf nicht bestätigt. Bitte Auswahl und Quelle aktualisieren.';}
    finally{
      button.removeEventListener('blur',leave);button.setAttribute('aria-busy','false');
      if(controller.signal.aborted&&attached())notice.textContent='Verlaufsabruf verlassen.';
    }
  };
  return box;
}
