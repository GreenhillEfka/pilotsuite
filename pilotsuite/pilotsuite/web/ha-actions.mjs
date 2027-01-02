// HA resolves service names and effects. The browser never receives an API key.
import {discovery} from './ha-profile.mjs';
const paths=new Set(['camera-still','camera-live','insights','zone-services','catalog','events','records','preview','execute','styx','rule-preview','rule-create','helper-preview','helper-create']);
export async function exchange(path,body,signal){
  if(!paths.has(path))throw Error('invalid_request');
  const r=await fetch('./'+path,{method:'POST',credentials:'same-origin',mode:'same-origin',
    referrerPolicy:globalThis.location?.protocol==='http:'?'strict-origin':'',
    headers:{'X-PilotSuite-View':'zones','Content-Type':'application/json'},
    body:JSON.stringify(body),redirect:'error',cache:'no-store',signal});
  const data=await r.json();
  if(!r.ok)throw Error(data.status||'ha_unavailable');
  return data;
}

const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const display=x=>x==null?'–':String(x);
const stamp=s=>new Date(s*1000).toLocaleString('de-DE');
export function actionInput(actions,name,target,data){
  if(!Object.hasOwn(actions,name))throw Error('unlisted');
  let t,d;
  try{t=JSON.parse(target);d=JSON.parse(data);}catch{throw Error('invalid_request');}
  if(!object(t)||!object(d))throw Error('invalid_request');
  return {action:name,target:t,data:d};
}
export function eventReport(events){
  if(!events?.connected)return 'Ereignisstrom unterbrochen oder noch nicht bestätigt.';
  return 'WebSocket verbunden · '+events.count+' Ereignisse seit '+stamp(events.since)+
    (events.last?' · Zuletzt '+events.last:'')+(events.gap?' · Frühere Unterbrechung.':'');
}
export function outcome(data){
  if(data?.status==='action_error')return 'HA meldet einen Fehler. Bitte Zustand prüfen.';
  if(data?.status!=='completed')return 'Ausführung unklar. In Home Assistant prüfen. Kein automatischer Neuversuch.';
  const state=data.observed;
  return 'Home Assistant hat die Aktion abgeschlossen.'+(state?
    ' Bei der Bestätigung gemeldeter Zustand '+display(state.state)+' '+(state.unit||'')+
     (state.updated?' · '+new Date(state.updated).toLocaleString('de-DE'):''):
    ' Die Gerätewirkung ist offen.');
}
const messages=new Map([
  ['room_pilot_read_only','Lesender Raum-Pilot aktiv. Zonen-Konfiguration nicht freigegeben. Pilot bewusst beenden und neu auswählen.'],
  ['owner_required','Nur das aktive HA-Eigentümerkonto kann Aktionen bestätigen.'],
  ['admin_required','Bitte mit einem aktiven Administratorkonto in Home Assistant öffnen.'],
  ['open_in_ha','Die Herkunft des Aufrufs ist unklar. Öffne PilotSuite erneut im Home-Assistant-Menü. Falls das im WLAN weiter auftritt, verwende die sichere HA-Adresse.'],
  ['invalid_request','Ziel und Daten müssen gültige JSON-Objekte sein. Prüfe die Zielauswahl.'],
  ['unlisted','Wähle eine aktuell von Home Assistant angebotene Aktion.'],
  ['expired','Die Vorschau ist abgelaufen oder hat sich geändert. Bitte neu prüfen.'],
  ['target_changed','Ziel fehlt oder wurde geändert. Bitte aktualisieren.'],
  ['app_access','Beim Start der App fehlte der Zugang zu Home Assistant.'],
  ['app_handshake','Beim Verbindungsaufbau erhielt PilotSuite eine unerwartete Antwort von Home Assistant.'],
  ['app_rejected','Home Assistant hat die App-Verbindung verweigert.']
]);
const failure=e=>messages.get(e?.message)||'Home Assistant liefert gerade keine bestätigte Antwort.';
const houseReadChanged=e=>['target_changed','selection_expired'].includes(e?.message);
const houseRefreshMessage='Gruppenbezug oder Auswahl hat sich geändert. Bitte Zonen aktualisieren und erneut prüfen.';
const houseFailure=(e,houseLight)=>houseLight&&houseReadChanged(e)?houseRefreshMessage:failure(e);
const countValid=n=>Number.isSafeInteger(n)&&n>=1&&n<=255;
function houseLightValid(row,guide){
  const light=guide?.houseLight,sel=light?.selection,house=guide?.house;
  return object(light)&&countValid(light.count)&&object(sel)&&
    Object.keys(sel).length===5&&typeof sel.ref==='string'&&sel.ref.length>0&&
    sel.zone_id===house?.zone_id&&typeof sel.zone_id==='string'&&sel.zone_id.length>0&&
    sel.label_id===house?.tag&&typeof sel.label_id==='string'&&sel.label_id.length>0&&
    sel.member_id===row.member_id&&sel.entity_id===row.entity_id&&
    ['ref','zone_id','label_id','member_id','entity_id'].every(k=>Object.hasOwn(sel,k));
}


const numericState=v=>(typeof v==='string'&&v.trim()||typeof v==='number')&&Number.isFinite(Number(v))?Number(v):null;
function helperGuideValid(row,guide,action,parameters){
  const h=guide?.helper;
  return object(h)&&row.domain==='input_number'&&action==='input_number.set_value'&&object(parameters)&&
    Object.keys(parameters).length===1&&parameters.value===h.desired&&typeof guide.bound==='function'&&guide.bound()&&
    h.entity_id===row.entity_id&&h.member_id===row.member_id&&h.before===numericState(guide.state)&&h.before!==h.desired&&
    [h.before,h.desired,h.min,h.max,h.step].every(Number.isFinite)&&h.min<h.max&&h.step>0&&
    h.before>=h.min&&h.before<=h.max&&h.desired>=h.min&&h.desired<=h.max&&
    (h.unit===null||typeof h.unit==='string')&&typeof h.zone_id==='string'&&typeof h.tag==='string'&&
    typeof h.anchor==='string'&&typeof h.ref==='string'&&h.ref.length>0&&typeof h.rule_id==='string'&&/^[a-f0-9]{64}$/.test(h.revision);
}
function helperBaselineMatches(h,b){
  return object(b)&&b.entity_id===h.entity_id&&b.member===h.member_id&&numericState(b.state)===h.before&&
    (b.unit??null)===h.unit&&b.min===h.min&&b.max===h.max&&b.step===h.step;
}
function helperReading(h,observed,prefix){
  const value=observed&&(observed.unit??null)===h.unit?numericState(observed.state):null;
  const target=h.desired+(h.unit?' '+h.unit:'');
  if(value===null)return prefix+' · Wert offen. Soll '+target+'.';
  const actual=value+(h.unit?' '+h.unit:'');
  return prefix+' · Gemeldet '+actual+' · Soll '+target+' · '+(value===h.desired?'Wertübereinstimmung.':'Abweichung.');
}

const thermalFields=['unit','mode','min','max','step','target','step_source'];
const sameProfile=(a,b)=>a&&b&&thermalFields.every(k=>a[k]===b[k]);
const temperatureText=(v,unit)=>v.toLocaleString('de-DE',{maximumFractionDigits:6})+' '+unit;
const thermostatChanged='Gerät, Betriebsart oder Sollwertgrenzen nicht mehr eindeutig. Bitte die Zone aktualisieren oder das Original in Home Assistant öffnen.';
function onGrid(v,t){
  const pos=(v-t.min)/t.step;
  return Number.isFinite(v)&&v>=t.min&&v<=t.max&&Number.isFinite(pos)&&Math.abs(pos-Math.round(pos))<=1e-8;
}
function climateBaseline(row,source,live,requested){
  const id=source?.selection,t=live?.thermostat,s=source?.thermostat;
  return id?.entity_id===row.entity_id&&id.member_id===row.member_id&&id.ref&&s?.device_id&&
    live?.device_id===s.device_id&&live.member===row.member_id&&t&&t.target===s.target&&t.target===requested&&
    t.unit===s.unit&&['°C','°F'].includes(t.unit)&&t.mode===live.state&&t.mode===s.mode&&
    ['heat','cool','auto'].includes(t.mode)&&[t.min,t.max,t.step].every(Number.isFinite)&&
    (!Object.hasOwn(t,'step_source')||t.step_source==='ha_ui'&&t.mode==='heat'&&t.step===(t.unit==='°C'?0.5:1))&&
    t.min<t.max&&t.step>0&&t.step<=t.max-t.min&&onGrid(t.target,t);
}
function climateReceipt(t,observed){
  const {before,desired}=t;
  const reported=observed?.thermostat;
  const prefix='Home Assistant hat den Auftrag angenommen. Gewünscht: '+temperatureText(desired,before.unit)+'. ';
  if(!reported||!sameProfile({...reported,target:before.target},before)||
    !Number.isFinite(reported.target)||reported.target<before.min||reported.target>before.max||
    observed.state!==before.mode||!(Date.parse(observed.updated)>Date.parse(t.updated)))
    return prefix+'Noch kein neuer Sollwert bestätigt. Bitte am Gerät prüfen. Kein automatischer Neuversuch.';
  return prefix+'Am Thermostat gemeldeter Sollwert: '+temperatureText(reported.target,before.unit)+
    (reported.target===desired?' (stimmt überein).':' (abweichend).')+' Keine Aussage über Raumtemperatur oder Heizwirkung.';
}

export function startActions(doc,request=exchange,refresh=null){
  const el=id=>doc.getElementById('ha-'+id),panel=el('tools');
  const action=el('action'),target=el('target'),params=el('params'),entity=el('entity');
  const notice=el('notice'),confirm=el('confirm'),preview=el('preview'),check=el('check');
  const history=el('history'),reading=el('reading'),events=el('events');
  let scope=0,edit=0,selection=0,data=null,ticket=null,submitting=false,unclear=false;
  let fromZone=null,picked='',readIndex=()=>null;
  const finder=el('discovery'),back=el('return');
  const guided=el('guided'),cancel=el('cancel');
  // Keep the original confirmation/cancel owner. Only its placement changes
  // in the fixed house guide, ensuring the same controls stay reachable.
  const footer=confirm.parentElement,footerHome=footer?.parentElement,footerNext=footer?.nextSibling;
  const normalLabels=[confirm.textContent,cancel.textContent];
  let locate=null,after=null,showHints=null,climateUI=null;
  function openHints(current,title){
    if(!finder||submitting||sending||!current())return;
    fromZone=null;showHints={current,title};
    if(panel.open)return load();
    panel.open=true;
  }
  function showGuided(source){
    if(!guided)return;
    const guide=source?.guide;
    panel.classList.toggle('ps-guided',!!guide);
    panel.classList.toggle('ps-house-guided',!!guide?.house);
    guided.hidden=!guide;
    guided.textContent=guide?(guide.house?guide.name:guide.name+' · '+guide.title):'';
    if(footerHome&&footer?.contains(cancel)){
      if(guide?.house){
        if(footer.parentElement!==panel)panel.append(footer);
        footer.dataset.houseFooter='';
      }else if(footer.parentElement!==footerHome){
        footerHome.insertBefore(footer,footerNext?.parentElement===footerHome?footerNext:null);
        delete footer.dataset.houseFooter;
      }
    }
    confirm.textContent=guide?.house?'Jetzt in HA ausführen':normalLabels[0];
    cancel.textContent=guide?.house?'Abbrechen':normalLabels[1];
  }
  function retire(){
    if(!after)return;
    after=null;
    back.hidden=!fromZone;
    back.textContent='Zurück zur Zone';
  }
  // Readings belong to this catalog only. Keep the identity even when a value goes stale.
  const readings=new Map();
  const alive=n=>scope===n&&panel.open&&!doc.hidden&&panel.isConnected;
  function discard(){
    retire();
    ++edit;ticket=null;confirm.hidden=true;preview.textContent='';
    if(!submitting&&!unclear)notice.textContent='';
  }
  function reset(){
    climateUI?.remove();climateUI=null;
    if(finder){finder.ontoggle=null;finder.open=false;finder.replaceChildren();}
    ++scope;++selection;discard();data=null;readings.clear();
    showGuided(null);
    for(const id of ['entities','actions','fields','reading','history','events','info'])el(id).textContent='';
    action.value=entity.value=picked='';target.value=params.value='{}';
    el('area').hidden=true;el('inputs').disabled=false;
    if(submitting)unclear=true;
    submitting=false;
    notice.textContent=unclear?outcome(null):'';
  }
  function choices(id,items){
    const list=el(id);list.textContent='';
    for(const key of Object.keys(items).sort()){
      const option=doc.createElement('option');
      option.value=key;option.label=items[key].name||key;list.append(option);
    }
  }
  function pick(){
    picked=entity.value;++selection;discard();history.textContent='';
    const row=data&&Object.hasOwn(data.entities,entity.value)?data.entities[entity.value]:null;
    el('records').disabled=el('choose').disabled=!row;
    showReading();
  }
  function showReading(){
    const id=entity.value,sample=readings.get(id);
    if(!data||!Object.hasOwn(data.entities,id)){reading.textContent='';return;}
    reading.textContent=data.entities[id].name+' · '+(sample?display(sample.state)+' '+(sample.unit||'')+
      (sample.updated?' · '+new Date(sample.updated).toLocaleString('de-DE'):''):'Stand nach Aktion neu abrufen.');
  }
  function canCheck(){
    return data?.can_execute&&Object.hasOwn(data.actions,action.value)&&target.value.trim()&&!submitting;
  }
  function changed(){
    discard();
    const meta=data&&Object.hasOwn(data.actions,action.value)?data.actions[action.value]:null;
    el('fields').textContent=meta?('Datenfelder · '+(meta.fields.join(', ')||'keine angegeben')):'';
    check.disabled=!canCheck();
  }
  async function load(){
    if(submitting)return;
    reset();
    if(!alive(scope))return;
    const n=scope,hints=showHints;
    showHints=null;
    showGuided(fromZone);
    if(fromZone?.guide&&guided){
      guided.focus({preventScroll:true});
      if(!fromZone.guide.house)guided.scrollIntoView({block:'center'});
    }
    el('info').textContent='HA-Bestand wird geladen …';
    try{
      const climate=fromZone?.guide?.thermostat;
      const climateSelection=climate&&locate?.(fromZone.row)?.selection;
      if(climate&&!climateSelection)throw Error('target_changed');
      const answer=await request('catalog',climate?{module_climate:climateSelection}:{},AbortSignal.timeout(30000));
      if(!alive(n))return;
      if(answer.status!=='catalog')throw Error('ha_unavailable');
      data=answer;
      for(const [id,row] of Object.entries(data.entities))readings.set(id,row);
      discovery(finder,data.entities,()=>readIndex(),id=>{
        entity.value=id;pick();entity.focus();
      },()=>alive(n));
      choices('entities',data.entities);choices('actions',data.actions);
      events.textContent=eventReport(data.events);
      el('info').textContent=Object.keys(data.entities).length+' Entitäten · '+
        Object.keys(data.actions).length+' Aktionen'+(data.can_execute?'':' · Ausführen nur als HA-Eigentümer');
      el('area').hidden=false;pick();changed();
      if(hints?.current()&&finder?.isConnected){
        const filter=finder.querySelector('select'),input=finder.querySelector('input');
        finder.open=true;filter.value='suggestions';input.value=hints.title;
        filter.onchange();input.focus();finder.scrollIntoView({block:'start'});
      }
      if(fromZone){
        const {row,current}=fromZone,live=data.entities[row.entity_id];
        if(!current()||!live||!row.member_id||live.member!==row.member_id)throw Error('target_changed');
        entity.value=row.entity_id;pick();
        target.value=JSON.stringify({entity_id:row.entity_id});
        const suggested=fromZone.suggested??(row.domain==='scene'?'scene.turn_on':row.domain==='script'?'script.turn_on':null);
        if(suggested){
          if(!Object.hasOwn(data.actions,suggested))throw Error('unlisted');
          action.value=suggested;
          params.value=fromZone.parameters;
        }
        changed();
        if(fromZone.guide&&guided){
          if(fromZone.guide.thermostat){
            el('info').textContent='Ziel · '+row.entity_id;
            showClimate(fromZone.guide.thermostat,row,live);return;
          }
          if(!suggested||fromZone.guide.state!==live.state||!current()||
             fromZone.guide.house&&!houseReady()||fromZone.guide.helper&&
             ((live.unit??null)!==fromZone.guide.helper.unit||!helperReady()))throw Error('target_changed');
          if(data.can_execute!==true)throw Error('owner_required');
          el('info').textContent='Ziel · '+row.entity_id+' · '+suggested;
          await review();
        }else action.focus();
      }
    }catch(e){if(alive(n)){
      discard();el('info').textContent=fromZone?.guide?.thermostat&&houseReadChanged(e)?
        thermostatChanged:houseFailure(e,fromZone?.guide?.houseLight);
    }}
  }
  async function records(){
    const n=scope,s=++selection,eid=entity.value;
    if(!alive(n)||!data||!Object.hasOwn(data.entities,eid))return;
    history.textContent='Verlauf wird geladen …';
    try{
      const result=await request('records',{entity_id:eid},AbortSignal.timeout(45000));
      if(!alive(n)||selection!==s||entity.value!==eid)return;
      if(result.status!=='records'||result.entity_id!==eid)throw Error();
      history.textContent=(result.limited?'Letzte 500 Einträge. ':'')+
        (result.rows.length?'Gespeicherte Meldungen. Abdeckung kann Lücken haben.':'Keine gespeicherten Meldungen im Zeitraum.');
      for(const row of result.rows.slice().reverse()){
        const line=doc.createElement('div');
        line.textContent=stamp(row.at)+' · '+display(row.value)+(row.unit?' '+row.unit:'')+(row.gap?' · ungesichert':'');
        history.append(line);
      }
    }catch(e){if(alive(n)&&selection===s)history.textContent=failure(e);}
  }
  const input=()=>actionInput(data.actions,action.value.trim(),target.value,params.value);
  // A house guide is a fixed single-entity request, not the general
  // editor. Its current view and native reported state must still match.
  function climateCurrent(t){
    if(!t||!fromZone?.current()||!t.field?.isConnected)return false;
    const source=locate?.(fromZone.row);
    return source?.key===t.key&&source.selection?.ref===t.selection.ref&&
      climateBaseline(fromZone.row,source,data?.entities[fromZone.row.entity_id],t.before.target);
  }
  function climateReady(t){
    return climateCurrent(t)&&t.field.checkValidity()&&t.field.valueAsNumber===t.desired&&
      t.desired!==t.before.target&&onGrid(t.desired,t.before);
  }
  function showClimate(t,row,live){
    const source=locate?.(row),before=live?.thermostat;
    if(data?.can_execute!==true)throw Error('owner_required');
    if(!data.actions['climate.set_temperature']?.fields?.includes('temperature')||
       !data.actions['climate.set_temperature'].target||!climateBaseline(row,source,live,t.requested))
      throw Error('target_changed');
    Object.assign(t,{key:source.key,selection:{...source.selection},before:{...before},updated:live.updated});
    const fmt=v=>temperatureText(v,before.unit);
    const box=doc.createElement('fieldset'),hint=doc.createElement('legend'),label=doc.createElement('label');
    climateUI=box;box.dataset.climateEditor='';
    const mode={heat:'Heizen',cool:'Kühlen',auto:'Automatik'}[before.mode];
    hint.textContent='Ein Thermostat · '+mode+' · bisher '+fmt(before.target);
    label.textContent='Neuer Sollwert ('+before.unit+')';
    const field=t.field=doc.createElement('input');
    Object.assign(field,{type:'number',inputMode:'decimal',required:true,min:String(before.min),
      max:String(before.max),step:String(before.step),value:String(before.target)});
    label.append(field);
    const details=doc.createElement('p');
    details.textContent='Bereich '+fmt(before.min)+' bis '+fmt(before.max)+' · '+
      (before.step_source==='ha_ui'?'HA-Bedienschritt '+fmt(before.step)+' (kein Geräteschritt gemeldet)':
        'Geräteschritt '+fmt(before.step))+'. Die Zonentemperatur ist nur ein Vergleichswert.';
    const buttons=doc.createElement('div');buttons.className='ps-tools';
    const minus=doc.createElement('button'),plus=doc.createElement('button'),reviewBtn=doc.createElement('button');
    for(const b of [minus,plus,reviewBtn])b.type='button';
    minus.textContent='− '+fmt(before.step);plus.textContent='+ '+fmt(before.step);
    reviewBtn.textContent='Vorschau prüfen';
    const editValue=()=>{
      if(submitting||fromZone?.guide?.thermostat!==t||!box.isConnected)return;
      discard();t.desired=field.valueAsNumber;
      const valid=field.checkValidity()&&onGrid(t.desired,before);
      minus.disabled=!valid||t.desired<=before.min;plus.disabled=!valid||t.desired+before.step>before.max+1e-9;
      params.value=valid?JSON.stringify({temperature:t.desired}):'{}';
      reviewBtn.disabled=!valid||!climateReady(t);
      if(!valid)notice.textContent='Bitte einen Sollwert im erlaubten Bereich und in der Geräteschrittweite eingeben.';
    };
    field.oninput=editValue;
    minus.onclick=()=>{field.stepDown();editValue();};plus.onclick=()=>{field.stepUp();editValue();};
    reviewBtn.onclick=()=>{if(climateReady(t))void review();};
    buttons.append(minus,plus,reviewBtn);box.append(hint,label,buttons,details);
    preview.parentElement.insertBefore(box,preview);editValue();
  }
  function houseReady(){
    if(!fromZone?.guide?.house)return true;
    try{return fromZone.current()&&fromZone.guide.ready?.()===true;}catch{return false;}
  }
  function helperReady(){
    if(!fromZone?.guide?.helper)return true;
    try{return fromZone.current()&&fromZone.guide.bound()===true;}catch{return false;}
  }
  function houseStateChanged(){
    const t=fromZone?.guide?.thermostat;
    if(t&&climateUI&&!submitting&&!climateCurrent(t)){
      discard();climateUI.disabled=true;notice.textContent=thermostatChanged;return;
    }
    if(fromZone?.guide?.helper&&!submitting&&!helperReady()){
      discard();check.disabled=true;notice.textContent='Helfermeldung oder Entwurf geändert. Bitte zur aktuellen Konfiguration zurück und erneut prüfen.';return;
    }
    // A changed accepted HA report retires an unconfirmed proposal at
    // once. An already-sent command is never repeated or reclassified by
    // a later observation; the existing execute response owns the receipt.
    if(!fromZone?.guide?.house||submitting||houseReady())return;
    discard();check.disabled=true;notice.textContent=houseFailure(Error('target_changed'),fromZone?.guide?.houseLight);
  }
  function houseSpec(spec){
    const t=fromZone?.guide?.thermostat;
    if(t)return climateReady(t)&&spec.action==='climate.set_temperature'&&
      Object.keys(spec.target).length===1&&spec.target.entity_id===t.selection.entity_id&&
      Object.keys(spec.data).length===1&&spec.data.temperature===t.desired;
    if(fromZone?.guide?.helper){
      const h=fromZone.guide.helper;
      return helperReady()&&spec.action==='input_number.set_value'&&Object.keys(spec.target).length===1&&
        spec.target.entity_id===h.entity_id&&Object.keys(spec.data).length===1&&spec.data.value===h.desired;
    }
    if(!fromZone?.guide?.house)return true;
    return houseReady()&&spec.action===fromZone.suggested&&Object.keys(spec.target).length===1&&
      spec.target.entity_id===fromZone.row.entity_id&&!Object.keys(spec.data).length;
  }
  async function review(){
    if(!alive(scope)||!syncSelection()||!canCheck())return;
    unclear=false;discard();
    const n=scope,v=edit;
    try{
      const spec=input(),started=Date.now(),houseLight=fromZone?.guide?.houseLight;
      if(!houseSpec(spec))throw Error('target_changed');
      notice.textContent='Home Assistant prüft die Auswahl …';
      // Never use a general preview as a fallback for a house-light
      // request. The server rechecks the original selected leaf identities.
      const h=fromZone?.guide?.helper;
      const selection=h?{ref:h.ref,zone_id:h.zone_id,label_id:h.tag,member_id:h.member_id,entity_id:h.entity_id,
        rule_id:h.rule_id,revision:h.revision}:null;
      const thermo=fromZone?.guide?.thermostat;
      const result=await request('preview',thermo?{module_climate:thermo.selection,action:spec}:houseLight?{house:houseLight.selection,action:spec}:
        h?{module_helper:selection,action:spec}:spec,AbortSignal.timeout(30000));
      if(!alive(n)||v!==edit||!syncSelection())return;
      if(houseLight&&houseReadChanged({message:result?.status}))throw Error(result.status);
      if(result.status!=='preview'||!result.ticket||JSON.stringify(spec)!==JSON.stringify(result.action))throw Error('expired');
      if(thermo&&(!sameProfile(thermo.before,result.thermostat)||!result.module_climate||
        Object.keys(result.module_climate).length!==5||Object.entries(thermo.selection).some(([k,v])=>result.module_climate[k]!==v)))
        throw Error('target_changed');
      const returned=result.module_helper;
      if(!houseSpec(spec)||houseLight&&(!countValid(result.house_light_count)||result.house_light_count!==houseLight.count)||
         h&&(!helperBaselineMatches(h,result.helper_baseline)||!returned||Object.keys(returned).length!==7||
           Object.entries(selection).some(([k,v])=>returned[k]!==v)))throw Error('target_changed');
      // Client-side deadline is conservative; the server's one-time
      // confirmation ticket remains the authoritative expiration.
      const deadline=fromZone?.guide?.house||h||thermo?started+60000:null;
      if(deadline!==null&&Date.now()>=deadline)throw Error('expired');
      ticket={id:result.ticket,spec:JSON.stringify(spec),deadline};
      preview.textContent=result.action.action+'\nZiel · '+(Object.keys(result.action.target).length?
        JSON.stringify(result.action.target,null,2):'Kein separates Ziel. Kann mehrere oder alle Geräte betreffen.')+
        '\nDaten · '+JSON.stringify(result.action.data,null,2);
      if(fromZone?.guide&&guided)preview.textContent=fromZone.guide.house?fromZone.guide.title:
        fromZone.guide.title+' · '+fromZone.guide.name+
        (fromZone.row.domain==='scene'?' · Die Szene kann mehrere Geräte betreffen.':'');
      if(thermo)preview.textContent=thermo.selection.entity_id+' · Nur den Sollwert dieses Thermostats ändern: '+
        temperatureText(thermo.before.target,thermo.before.unit)+' → '+temperatureText(thermo.desired,thermo.before.unit)+
        (thermo.before.step_source==='ha_ui'?'. HA-Bedienschritt, Geräteauflösung unbekannt':'')+
        '. Kein Befehl für andere Geräte, Betriebsart oder Raumreferenz. Folgeregeln sind möglich.';
      if(houseLight)preview.textContent='Diese HA-Lichtgruppe ausschalten · Erneut geprüft: '+result.house_light_count+
        (result.house_light_count===1?' Lichtziel.':' Lichtziele.')+
        ' Keine bestätigte Gesamtrolle. Der Gruppenbezug wird bei Bestätigung erneut geprüft.'+
        (houseLight.shared?' Auch andere Zonen können betroffen sein.':'')+
        ' Gerätewirkung und Wiederaktivierung durch Regeln bleiben offen.';
      notice.textContent='Bitte prüfen. Deine Bestätigung führt die Aktion einmalig über die HA-App aus. 60 Sekunden gültig.';
      confirm.hidden=false;
      if(thermo)preview.scrollIntoView({block:'nearest'});
    }catch(e){if(alive(n)&&v===edit)notice.textContent=houseFailure(e,fromZone?.guide?.houseLight);}
  }
  function singleTarget({target,data:args}){
    const id=target.entity_id;
    if(typeof id!=='string'||id==='all'||Object.keys(target).length!==1||
       ['entity_id','device_id','area_id','floor_id','label_id'].some(k=>Object.hasOwn(args,k)))return null;
    return Object.hasOwn(data.entities,id)?id:null;
  }
  function observation(id,sample,previous){
    if(!id||sample?.entity_id!==id||!sample.member||sample.member!==data.entities[id].member)return null;
    if(!(typeof sample.state==='string'&&sample.state.trim()&&!['unknown','unavailable'].includes(sample.state))&&
       !Number.isFinite(sample.state))return null;
    if(previous?.updated&&!(Date.parse(sample.updated)>=Date.parse(previous.updated)))return null;
    return sample;
  }
  async function send(){
    const n=scope,t=ticket;
    if(!alive(n)||!t||submitting||!data?.can_execute||!syncSelection())return;
    if(fromZone&&!fromZone.current()||t.deadline!==null&&Date.now()>=t.deadline){
      discard();notice.textContent=failure(Error('expired'));return;
    }
    const thermo=fromZone?.guide?.thermostat;
    const house=fromZone?.guide?.house??null,houseLight=fromZone?.guide?.houseLight,helper=fromZone?.guide?.helper??null;
    discard();
    try{if(JSON.stringify(input())!==t.spec)throw Error('expired');
      if(!houseSpec(JSON.parse(t.spec)))throw Error('target_changed');}
    catch(e){notice.textContent=houseFailure(houseLight?e:Error('expired'),houseLight);return;}
    const spec=JSON.parse(t.spec),id=singleTarget(spec),previous=readings.get(id)??data.entities[id];
    const v=edit,selected=entity.value;
    submitting=true;check.disabled=true;el('inputs').disabled=true;
    if(thermo&&climateUI)climateUI.disabled=true;
    ++selection;history.textContent='';
    if(id)readings.delete(id);else readings.clear();
    showReading();
    notice.textContent='An Home Assistant gesendet. Antwort steht aus.';
    try{
      const result=await request('execute',{ticket:t.id,action:spec},AbortSignal.timeout(55000));
      if(!alive(n))return;
      if(!syncSelection()||edit!==v||selected!==entity.value||(fromZone&&!(helper?fromZone.guide.bound():fromZone.current()))){
        unclear=true;notice.textContent=outcome(null);return;
      }
      if(thermo&&(houseReadChanged({message:result?.status})||result?.status==='expired')){
        unclear=false;notice.textContent=result.status==='expired'?failure(Error('expired')):thermostatChanged;return;
      }
      if((houseLight||helper)&&houseReadChanged({message:result?.status})){
        unclear=false;notice.textContent=helper?'Regel-/Helferbezug geändert. Bitte Modul aktualisieren und neu prüfen.':houseRefreshMessage;return;
      }
      if(helper&&['expired','rule_unavailable'].includes(result?.status)){
        unclear=false;notice.textContent='Regel-/Helferbezug nicht mehr aktuell oder nicht vollständig lesbar. Bitte Modul neu prüfen.';return;
      }
      unclear=!['completed','action_error'].includes(result?.status);
      if(result?.status!=='completed'){notice.textContent=outcome(result);return;}
      const observed=observation(id,result.observed,previous);
      if(observed)readings.set(id,observed);
      showReading();
      const commandReceipt=thermo?climateReceipt(thermo,observed):(observed?id+' · ':'')+outcome({status:'completed',observed});
      const helperReceipt=helper?'Home Assistant hat die Aktion abgeschlossen. '+helperReading(helper,observed,'Bei der Bestätigung')+
        ' Keine Aussage über die Gerätewirkung nachgelagerter Regeln.':'';
      notice.textContent=helper?helperReceipt+' Erneute Lesung läuft …':commandReceipt;
      // A completed action redraws the zone. Do not retain or refocus its old
      // DOM. Rebind the explicit return only for this one fresh rendering.
      const row=fromZone?.row,origin=fromZone?.origin;
      const source=back&&id&&selected===id&&id===row?.entity_id&&
        data.entities[id]?.member===row.member_id&&locate?.(row,house,helper);
      const prior=source&&{key:source.key,shape:source.shape};
      fromZone=null;
      if(back)back.hidden=true;
      const fresh=house&&source?.refreshHouse?source.refreshHouse(origin):helper&&source?.refreshHelper?source.refreshHelper(origin):refresh?.();
      if(helper&&(!prior||!fresh))notice.textContent=helperReceipt+' Erneute Lesung nicht eindeutig zuordenbar.';
      if(prior&&fresh)Promise.resolve(fresh).then(mounted=>{
        const same=()=>alive(n)&&edit===v&&selected===entity.value&&!fromZone&&
          locate?.(row,house,helper)?.key===prior.key;
        if(!mounted||!same()){
          if(helper&&alive(n)&&edit===v&&!fromZone)notice.textContent=helperReceipt+' Erneute Lesung nicht eindeutig zuordenbar.';
          return;
        }
        if(house&&mounted.unfolded)locate(row,house)?.restoreHouse?.(mounted.unfolded);
        if(helper)notice.textContent=helperReceipt+' '+helperReading(helper,locate(row,house,helper)?.reading?.(),'Neu eingelesen');
        if(guided&&!guided.hidden)preview.textContent='';
        after=()=>{
          if(!same())return;
          const destination=locate(row,house,helper);
          reset();panel.open=false;
          destination.visit(prior.shape);
        };
        back.textContent=house?'Zurück zur Hausübersicht':helper?'Zurück zum aktuellen Helfer':'Zurück zur aktuellen Karte';back.hidden=false;
      }).catch(()=>{if(alive(n)&&edit===v){retire();if(helper)notice.textContent=helperReceipt+' Erneute Lesung nicht verfügbar.';}});
    }catch(e){
      if(alive(n)){
        if(thermo&&houseReadChanged(e)){unclear=false;notice.textContent=thermostatChanged;}
        else if(houseLight&&houseReadChanged(e)){unclear=false;notice.textContent=houseRefreshMessage;}
        else{unclear=!messages.has(e.message);notice.textContent=unclear?outcome(null):failure(e);}
      }
    }finally{
      if(scope===n){
        submitting=false;el('inputs').disabled=false;
        check.disabled=!!(helper||thermo)||!canCheck();if(!check.disabled&&!house)check.focus();
      }
    }
  }
  function releaseZone(){
    retire();
    if(!fromZone)return;
    fromZone=null;
    if(back)back.hidden=true;
    reset();panel.open=false;
  }
  function releaseHouse(){
    if(!fromZone?.guide?.house&&!panel.classList.contains?.('ps-house-guided'))return;
    if(fromZone)return releaseZone();
    reset();panel.open=false;
  }
  function openEntity(row,current,origin,suggested=null,parameters=null,guide=null){
    if(submitting||!current())return;
    if(parameters!==null&&!object(parameters))return;
    const {entity_id,member_id,domain}=row;
    if(suggested==='climate.set_temperature'){
      if(!guided||guide||domain!=='climate'||!Number.isFinite(parameters?.temperature)||sending||!origin?.isConnected)return;
      guide={name:row.label||entity_id,title:'Solltemperatur einstellen',thermostat:{requested:parameters.temperature}};
    }
    if(guide?.helper&&(guide.house||sending||!origin?.isConnected||!helperGuideValid(row,guide,suggested,parameters)))return;
    if(guide?.helper)guide={...guide,helper:{...guide.helper}};
    if(guide?.house&&(sending||!origin?.isConnected||guide.house.member_id!==member_id||
      guide.house.entity_id!==entity_id||typeof guide.ready!=='function'||!guide.ready()||Object.keys(parameters??{}).length||
      !(domain==='light'&&suggested==='light.turn_off'&&guide.state==='on'&&guide.house.role==='light'||
        domain==='script'&&suggested==='script.turn_on'&&guide.state==='off'&&guide.house.role==='end')))return;
    if(guide?.house&&domain==='light'){
      // Missing qualification is not an implicit request for ordinary HA
      // actions. Keep the approved selection immutable through the preview.
      if(!houseLightValid(row,guide))return;
      guide={...guide,houseLight:{count:guide.houseLight.count,shared:guide.houseLight.shared===true,
        selection:{...guide.houseLight.selection}}};
    }else if(guide?.houseLight!==undefined)return;
    fromZone={row:{entity_id,member_id,domain},current,origin,suggested,guide,parameters:JSON.stringify(parameters??{})};
    if(back){back.hidden=false;back.textContent=guide?.house?'Zurück zur Hausübersicht':'Zurück zur Zone';}
    if(panel.open)return load();
    panel.open=true;
  }
  // The user's named button is the intent. Opening a card or selecting a
  // point never reaches this function. One target, one round trip, no retry.
  let sending=false;
  async function sendDevice(row,current,origin,name,parameters,guide){
    if(submitting||sending||doc.hidden||!current()||!origin?.isConnected)return;
    const source=locate?.(row);
    if(!source?.selection||source.selection.member_id!==row.member_id||
       source.selection.entity_id!==row.entity_id)return;
    const brain=!!origin.closest?.('.ps-brain-3d'),part=origin.dataset?.directPart;
    const pending=doc.createElement('span');
    pending.className='ps-device-result';pending.setAttribute('role','status');
    const attach=button=>{
      const host=button?.parentElement;
      if(!host?.isConnected)return;
      host.querySelector('.ps-device-result')?.remove();
      host.append(pending);
    };
    // Mouse activation on WebKit can leave focus on the preceding control.
    // Capture the actual command here, then respect any subsequent focus move.
    origin.focus?.({preventScroll:true});
    attach(origin);
    pending.textContent=guide.name+' · Wird an Home Assistant gesendet …';
    origin.setAttribute('aria-busy','true');
    sending=true;
    discard();
    try{
      const payload={direct:source.selection,state:guide.state,...(guide.group?{group:guide.group}:{}),
        action:{action:name,target:{entity_id:row.entity_id},data:parameters}};
      const answer=await request('execute',payload,AbortSignal.timeout(55000));
      if(!current()||doc.hidden)return;
      const observed=answer?.observed;
      const exact=observed?.entity_id===row.entity_id&&observed?.member===row.member_id;
      pending.textContent=guide.name+' · '+outcome(answer?.status==='completed'?
        {status:'completed',observed:exact?observed:null}:answer);
      if(answer?.status!=='completed'||!origin.isConnected||!refresh)return;
      const from=doc.activeElement;
      if(from!==origin&&from!==doc.body&&!origin.contains(from))return;
      const message=pending.textContent;
      if(source.refreshDevice)pending.textContent=guide.name+' · Befehl bestätigt. Zustand wird aktualisiert …';
      const view=source.refreshDevice?await source.refreshDevice(origin):null;
      pending.textContent=message;
      const mounted=source.refreshDevice?!!view:await refresh();
      const next=mounted&&locate?.(row);
      if(next?.key===source.key&&!doc.hidden)next.resume?.({brain,part,attach,view});
    }catch(error){
      if(current())pending.textContent=guide.name+' · '+(messages.has(error.message)?failure(error):outcome(null));
    }finally{
      sending=false;
      if(origin.isConnected)origin.removeAttribute('aria-busy');
    }
  }
  function openQuick(row,current,origin,suggested,parameters,guide){
    if(!guide||!suggested||!current()||!origin?.isConnected)return;
    if(['light','switch','input_boolean','fan','media_player'].includes(row.domain))
      return sendDevice(row,current,origin,suggested,parameters,guide);
    return openEntity(row,current,origin,suggested,parameters,guide);
  }
  if(back)back.onclick=()=>{
    if(after){const go=after;retire();go();return;}
    const source=fromZone;
    releaseZone();
    if(source?.guide?.house){
      const destination=locate?.(source.row,source.guide.house);
      if(destination)destination.visit(source.guide.house.y);
      else if(source.current()&&source.origin?.isConnected&&!source.origin.disabled)
        source.origin.focus({preventScroll:true});
    }else if(source?.guide?.helper&&source.guide.bound()&&source.origin?.isConnected){
      const destination=locate?.(source.row,null,source.guide.helper);
      if(destination)destination.visit(destination.shape);
      else source.origin.focus();
    }else if(source?.current()&&source.origin?.isConnected)source.origin.focus();
  };
  panel.addEventListener('toggle',()=>{
    if(panel.open)void load();
    else{fromZone=null;if(back)back.hidden=true;reset();}
  });
  doc.addEventListener('visibilitychange',()=>doc.hidden?reset():panel.open&&void load());
  doc.defaultView?.addEventListener('pagehide',reset);
  doc.defaultView?.addEventListener('pageshow',e=>{if(e.persisted&&panel.open)void load();});
  el('reload').onclick=load;
  el('choose').onclick=()=>{
    syncSelection();
    if(!data||!Object.hasOwn(data.entities,entity.value))return;
    target.value=JSON.stringify({entity_id:entity.value});changed();
  };
  function syncSelection(){
    if(picked===entity.value)return true;
    // {} may apply to all devices. Require a deliberate target after a change.
    target.value='';params.value='{}';pick();check.disabled=true;
    if(!submitting&&!unclear&&!el('choose').disabled)notice.textContent='Übernimm die Entität als Ziel oder gib das Ziel als JSON ein.';
    return false;
  }
  entity.oninput=entity.onchange=syncSelection;
  el('records').onclick=records;
  action.oninput=target.oninput=changed;params.oninput=discard;
  check.onclick=review;confirm.onclick=send;el('cancel').onclick=()=>{
    if(submitting)return;
    if(guided&&!guided.hidden){
      if(back&&!back.hidden){back.click();return;}
      if(!fromZone){panel.open=false;reset();return;}
    }
    discard();
  };
  function membership(reader,resolve=null){
    retire();locate=resolve;readIndex=reader;
    if(finder){finder.open=false;finder.querySelector('ul')?.replaceChildren();}
  }
  return {load,reset,openEntity,openQuick,openHints,releaseZone,releaseHouse,houseStateChanged,membership};
}
