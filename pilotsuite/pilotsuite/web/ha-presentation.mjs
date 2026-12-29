import {memberTools,readMeasurement,selectedMeasurement} from './ha-member.mjs';
import {collectHaZones} from './ha-zone-data.mjs';
import {composeSelectedStockZonePane} from './stock-selected-zone-pane.mjs';
import {mountPilotSuitePresentation} from './passive-presentation-entry.mjs';
import {BRAIN_DESIGN_MESH} from './brain-semantic-mesh.mjs';

const view_id='selected-stock-zone-pane';
const names=new Map([['on','Ein'],['off','Aus'],['playing','Wiedergabe'],['paused','Pausiert'],
  ['unavailable','Nicht verfügbar'],['unknown','Unbekannt'],['standby','Standby'],['idle','Inaktiv']]);
export function reportText(member){
  const value=names.get(member.state)??member.state;
  if(!value)return 'Keine Meldung';
  if(member.state==='on'&&Number.isFinite(member.brightnessPct))return value+' · '+member.brightnessPct+' %';
  return member.numeric!=null&&member.unit?value+' '+member.unit:value;
}

const messages=new Map([
  ['configuration','Trage in der HA-App-Konfiguration einmalig die HTTPS-Adresse deines Home Assistant ein und starte die App neu.'],
  ['approval_required','Verbinde PilotSuite einmalig mit deinem Home-Assistant-Konto. Die Freigabe erfolgt in einem eigenen HA-Tab.'],
  ['disconnected','Verbindung getrennt. Es werden keine Hausdaten angezeigt.'],
  ['owner_unknown','Öffne PilotSuite über Home Assistant. Die aktuelle Benutzerzuordnung fehlt.'],
  ['owner_mismatch','Das freigegebene HA-Konto passt nicht zum aktiven Nutzer.'],
  ['origin_mismatch','Öffne die App über dieselbe HTTPS-Adresse wie in der App-Konfiguration.'],
  ['read_unavailable','Home Assistant hat die benötigten Bestandsdaten nicht bereitgestellt.'],
  ['marker_missing','Das konfigurierte Kennzeichen für Habituszonen fehlt in den HA-Labels.'],
  ['no_matching_zones','Keine eindeutige Habituszone gefunden. Prüfe Kennzeichen, Zonenlabel und Anwesenheitssensor in HA.'],
  ['inconsistent_data','Home Assistant hat widersprüchliche Zuordnungen gemeldet.'],
  ['ha_unavailable','Home Assistant ist gerade nicht erreichbar. Es werden keine alten Werte angezeigt.'],
  ['display','Die Daten konnten keiner sicheren gemeinsamen Ansicht zugeordnet werden.']
]);
export async function post(path, signal){
  if(path!=='./snapshot'&&path!=='./disconnect')throw new Error('invalid_request');
  const r=await fetch(path,{method:'POST',credentials:'same-origin',mode:'same-origin',
    headers:{'X-PilotSuite-View':'zones'},redirect:'error',cache:'no-store',signal});
  const data=await r.json();
  if(!r.ok)throw new Error(messages.has(data?.status)?data.status:'ha_unavailable');
  return data;
}

// Identity is the HA anchor registry ID and the selected label together.
// Only current, explicit, non-conflicting choices can claim a design shape.
const shapes=BRAIN_DESIGN_MESH.slots;
const slotName=id=>{
  const [side,part,height]=id.split(':')[1].split('-');
  if(side==='C')return 'Mitte oben';
  return [side==='L'?'Links':'Rechts',({front:'vorne',mid:'mittig',rear:'hinten'})[part],
    height==='upper'?'oben':'unten'].join(' · ');
};
export function designFor({zones,slots}){
  if(!Array.isArray(slots)||!slots.length||slots.length>shapes.length||!zones.length)return null;
  const snapshot_id=zones[0].scope.snapshot_id;
  const valid=slots.filter(c=>c&&typeof c==='object'&&shapes.some(s=>s.shape_id===c.shape_id));
  const result=[];
  for(const slot of shapes){
    const hits=valid.filter(c=>c.shape_id===slot.shape_id);
    if(hits.length!==1)continue;
    const {zone_id,label_id}=hits[0];
    if(valid.filter(c=>c.zone_id===zone_id).length!==1)continue;
    const match=zones.filter(({scope})=>scope.zone_id===zone_id&&scope.tag===label_id&&
      scope.snapshot_id===snapshot_id&&scope.revision===snapshot_id);
    if(match.length!==1)continue;
    result.push({scope:{snapshot_id,revision:match[0].scope.revision,zone_id},geometry:slot.geometry});
  }
  return result.length?{snapshot_id,zones:result}:null;
}

export async function saveLayout(data,signal){
  const res=await fetch('./layout',{method:'POST',credentials:'same-origin',mode:'same-origin',
    headers:{'X-PilotSuite-View':'zones','Content-Type':'application/json'},
    body:JSON.stringify(data),redirect:'error',cache:'no-store',signal});
  const result=await res.json();
  if(!res.ok||result.status!=='saved'||!Array.isArray(result.slots)||!result.layout_ref)
    throw new Error('layout_expired');
  return result;
}

export function editLayout(doc,editor,view,current,save,apply){
  const {box,fields,suggest,save:submit,note}=editor;
  const selected=new Map(designFor(view)?.zones.map(x=>[x.scope.zone_id,x.geometry.shape_id]));
  const controls=[];
  const option=(parent,text,value)=>{
    const opt=doc.createElement('option');
    opt.textContent=text;opt.value=value;parent.append(opt);
  };
  fields.textContent='';note.textContent='';submit.disabled=false;suggest.disabled=false;
  for(const {title,scope} of view.zones){
    const label=doc.createElement('label'),select=doc.createElement('select');
    label.textContent=title;
    option(select,'Ohne Form','');
    for(const shape of shapes)option(select,slotName(shape.shape_id),shape.shape_id);
    select.value=selected.get(scope.zone_id)??'';
    label.append(select);fields.append(label);controls.push({select,scope});
  }
  box.hidden=false;
  suggest.onclick=()=>{
    if(!current())return;
    const used=new Set(controls.map(c=>c.select.value));
    const free=shapes.filter(s=>!used.has(s.shape_id));
    for(const {select} of controls)if(!select.value&&free.length)select.value=free.shift().shape_id;
    note.textContent='Vorschlag zur Prüfung. Erst beim Speichern wird er übernommen.';
  };
  const disable=value=>{
    submit.disabled=suggest.disabled=value;
    for(const {select} of controls)select.disabled=value;
  };
  submit.onclick=async()=>{
    if(!current()||submit.disabled)return;
    const slots=controls.filter(c=>c.select.value).map(({select,scope})=>({
      zone_id:scope.zone_id,label_id:scope.tag,shape_id:select.value}));
    if(new Set(slots.map(x=>x.shape_id)).size!==slots.length){
      note.textContent='Eine Form ist mehrfach belegt. Bitte wähle für jede Zone eine eigene Form.';
      return;
    }
    disable(true);note.textContent='Zuordnung wird gespeichert …';
    try{
      const data=await save({ref:view.layout_ref,slots});
      if(!current())return;
      view.slots=data.slots;view.layout_ref=data.layout_ref;
      note.textContent='Zuordnung gespeichert.';
      apply(designFor(view));
    }catch{
      if(current())note.textContent='Speichern nicht bestätigt. Bitte aktualisiere die Hausansicht und prüfe die Zuordnung.';
    }finally{if(current())disable(false);}
  };
}

export function startHaPresentation({root,status,picker,connect,disconnect,refresh,plan,request=post,editor=null,save=saveLayout,readSeries=readMeasurement}){
  const doc=root.ownerDocument;
  let active=null,session=null,choice=null,selected=null,seq=0,stopped=false,disconnecting=false;
  const clear=()=>{
    active?.abort();
    active=null;
    session?.release();
    session=null;choice=null;
    root.textContent='';picker.textContent='';picker.disabled=true;root.hidden=true;
    connect.hidden=true;disconnect.hidden=true;
    if(editor){
      editor.box.hidden=true;editor.box.open=false;editor.fields.textContent='';
      editor.suggest.onclick=null;editor.save.onclick=null;editor.note.textContent='';
    }
  };
  function inform(code){
    status.textContent=messages.get(code)??messages.get('ha_unavailable');
    connect.hidden=!['approval_required','disconnected'].includes(code);
    disconnect.hidden=!['marker_missing','no_matching_zones','owner_mismatch','read_unavailable','inconsistent_data','display'].includes(code);
  }

  function display(result){
    const {zones}=result;
    let brainLayout=designFor(result);
    if(!zones.length){inform(result.reason);return;}
    const titles=new Map(zones.map(z=>[z.scope.zone_id,z.title]));
    const otherViews=new Map();
    const formatZone=id=>titles.get(id)??id;
    const generationId=active;
    let generation=0;
    for(const z of zones){
      const o=doc.createElement('option');
      o.value=z.scope.zone_id;o.textContent=z.title;picker.append(o);
    }
    let detailSeq=0;
    function choose(id,history=null){
      if(generationId!==active||stopped||!root.isConnected)return;
      const zone=zones.find(z=>z.scope.zone_id===id);
      if(!zone)throw new Error('display');
      const context={view_id,...zone.scope,...zone.input.layout};
      const otherZoneViews=zones.filter(z=>z!==zone).map(z=>{
        if(!otherViews.has(z)){
          const view=composeSelectedStockZonePane(doc,z.input,{plan,stockSnapshotText:reportText});
          if(view.status!=='assembled')throw new Error('display');
          otherViews.set(z,view.appView.zoneViews[0]);
        }
        return otherViews.get(z);
      });
      const input={...(history?.input??zone.input),otherZoneViews};
      detailSeq++;
      generation++;
      if(session.select({generation,context}).status!=='selected')throw new Error('display');
      const out=session.deliver({delivery:{generation,context,input},brainLayout});
      if(out.status!=='mounted'||out.presentation?.house_status!=='presented'||
          out.result.device_content_status!=='included')throw new Error('display');
      // Never carry a measurement request or its transient module to another zone.
      if(!history)otherViews.set(zone,out.result.appView.zoneViews[0]);
      selected=picker.value=id;
      const ticket=generation;
      const current=()=>generationId===active&&ticket===generation&&!stopped&&!doc.hidden&&
        root.isConnected&&selected===id&&picker.value===id;
      const buttons=memberTools(root,zone,result,current,async (fields,opener)=>{
        const job=++detailSeq;
        let reply;
        try{
          reply=await readSeries(fields,AbortSignal.any([generationId.signal,AbortSignal.timeout(45000)]));
        }catch(e){
          if(current()&&['approval_required','owner_mismatch','owner_unknown','selection_expired'].includes(e.message)){
            clear();inform(e.message==='selection_expired'?'read_unavailable':e.message);
          }
          throw e;
        }
        if(!current()||detailSeq!==job||!opener.isConnected)throw new Error('selection_expired');
        const requested=selectedMeasurement(zone,fields.member_id,reply);
        if(doc.activeElement!==opener)throw new Error('selection_expired');
        picker.focus({preventScroll:true});
        if(doc.activeElement!==picker||!current())throw new Error('selection_expired');
        try{choose(id,{input:requested,member:fields.member_id});}
        catch{choose(id);throw new Error('history_unavailable');}
      });
      if(history)buttons?.get(history.member)?.focus({preventScroll:true});
      const time=new Date(zone.scope.snapshot_id.split(' · ')[0]).toLocaleTimeString('de-DE');
      status.textContent=zones.length+(zones.length===1?' Zone · ':' Zonen · ')+zone.title+' · Abgerufen um '+time+
        (result.incomplete?' · Weitere Zuordnungen unklar.':result.excluded?' · '+result.excluded+' nicht eindeutig zugeordnet.':'')+
        (brainLayout?' · Brain mit '+brainLayout.zones.length+' von '+zones.length+' Zonen.':
          editor?' · Unter „Brain anordnen“ kannst du die Formen zuweisen.':'');
    }
    choice=id=>{
      try{choose(id);}
      catch{clear();inform('display');}
    };
    root.hidden=false;
    session=mountPilotSuitePresentation(root);
    session.bindPresentationInputs({view_id,plan,stockSnapshotText:reportText,formatZone,
      reducedMotion:doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true,
      requestBrainSelection(intent){
        if(intent.kind!=='zone'||generationId!==active||!titles.has(intent.scope.zone_id))return;
        picker.focus({preventScroll:true});
        if(doc.activeElement===picker)choice(intent.scope.zone_id);
      }});
    picker.disabled=false;disconnect.hidden=false;
    choose(titles.has(selected)?selected:zones[0].scope.zone_id);
    if(editor&&result.layout_ref)editLayout(doc,editor,result,
      ()=>generationId===active&&!stopped&&!doc.hidden&&root.isConnected,
      body=>save(body,AbortSignal.any([generationId.signal,AbortSignal.timeout(15000)])),
      next=>{brainLayout=next;choice(selected);});
  }

  async function load(){
    if(stopped||disconnecting||doc.hidden)return;
    clear();
    const local=active=new AbortController(),n=++seq;
    const current=()=>active===local&&!stopped&&!doc.hidden&&root.isConnected;
    const timeout=setTimeout(()=>local.abort(),45000);
    status.textContent='Home Assistant wird gelesen …';
    try{
      const data=await collectHaZones(path=>request(path,local.signal),current,new Date().toISOString()+' · '+n);
      if(current())display(data);
    }catch(error){
      if(current()){clear();inform(error.message);}
    }finally{clearTimeout(timeout);}
  }
  async function forget(){
    if(disconnecting||stopped)return;
    clear();selected=null;disconnecting=true;
    status.textContent='Verbindung wird getrennt …';
    try{
      const result=await request('./disconnect',AbortSignal.timeout(15000));
      if(!stopped)inform(result.status);
    }catch{
      if(!stopped){
        status.textContent='Trennung nicht bestätigt. Bitte erneut versuchen oder in Home Assistant widerrufen.';
        disconnect.hidden=false;
      }
    }finally{disconnecting=false;}
  }
  const life=new AbortController(),opt={signal:life.signal};
  picker.addEventListener('change',()=>choice?.(picker.value),opt);
  refresh.addEventListener('click',load,opt);
  disconnect.addEventListener('click',forget,opt);
  const hide=()=>{clear();status.textContent='Anzeige pausiert.';};
  doc.addEventListener('visibilitychange',()=>doc.hidden?hide():void load(),opt);
  doc.defaultView?.addEventListener('pagehide',hide,opt);
  doc.defaultView?.addEventListener('pageshow',e=>{if(e.persisted&&!active)void load();},opt);
  return {ready:load(),refresh:load,stop(){stopped=true;life.abort();clear();}};
}
