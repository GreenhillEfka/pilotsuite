// HA resolves service names and effects. The browser never receives an API key.
const paths=new Set(['catalog','events','records','preview','execute','styx','rule-preview','rule-create']);
export async function exchange(path,body,signal){
  if(!paths.has(path))throw Error('invalid_request');
  const r=await fetch('./'+path,{method:'POST',credentials:'same-origin',mode:'same-origin',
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
    ' Zuletzt gemeldeter Zustand '+display(state.state)+' '+(state.unit||'')+
     (state.updated?' · '+new Date(state.updated).toLocaleString('de-DE'):''):
    ' Die Gerätewirkung ist offen.');
}
const messages=new Map([
  ['owner_required','Nur das aktive HA-Eigentümerkonto kann Aktionen bestätigen.'],
  ['admin_required','Bitte mit einem aktiven Administratorkonto in Home Assistant öffnen.'],
  ['open_in_ha','Bitte direkt im Home-Assistant-Menü über eine sichere Verbindung öffnen.'],
  ['invalid_request','Ziel und Daten müssen gültige JSON-Objekte sein. Prüfe die Zielauswahl.'],
  ['unlisted','Wähle eine aktuell von Home Assistant angebotene Aktion.'],
  ['expired','Die Vorschau ist abgelaufen oder hat sich geändert. Bitte neu prüfen.'],
  ['target_changed','Ziel fehlt oder wurde geändert. Bitte aktualisieren.'],
  ['app_access','HA hat den App-Zugriff noch nicht bestätigt. Prüfe das App-Update.']
]);
const failure=e=>messages.get(e?.message)||'Home Assistant liefert gerade keine bestätigte Antwort.';

export function startActions(doc,request=exchange,refresh=null){
  const el=id=>doc.getElementById('ha-'+id),panel=el('tools');
  const action=el('action'),target=el('target'),params=el('params'),entity=el('entity');
  const notice=el('notice'),confirm=el('confirm'),preview=el('preview'),check=el('check');
  const history=el('history'),reading=el('reading'),events=el('events');
  let scope=0,edit=0,selection=0,data=null,ticket=null,submitting=false,unclear=false;
  let fromZone=null;
  const alive=n=>scope===n&&panel.open&&!doc.hidden&&panel.isConnected;
  function discard(){
    ++edit;ticket=null;confirm.hidden=true;preview.textContent='';
    if(!submitting&&!unclear)notice.textContent='';
  }
  function reset(){
    ++scope;++selection;discard();data=null;
    for(const id of ['entities','actions','fields','reading','history','events','info'])el(id).textContent='';
    action.value=entity.value='';target.value=params.value='{}';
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
    ++selection;discard();history.textContent='';
    const row=data&&Object.hasOwn(data.entities,entity.value)?data.entities[entity.value]:null;
    el('records').disabled=el('choose').disabled=!row;
    reading.textContent=row?row.name+' · '+display(row.state)+' '+(row.unit||'')+
      (row.updated?' · '+new Date(row.updated).toLocaleString('de-DE'):''):'';
  }
  function changed(){
    discard();
    const meta=data&&Object.hasOwn(data.actions,action.value)?data.actions[action.value]:null;
    el('fields').textContent=meta?('Datenfelder · '+(meta.fields.join(', ')||'keine angegeben')):'';
    check.disabled=!meta||!data?.can_execute||submitting;
  }
  async function load(){
    if(submitting)return;
    reset();
    if(!alive(scope))return;
    const n=scope;
    el('info').textContent='HA-Bestand wird geladen …';
    try{
      const answer=await request('catalog',{},AbortSignal.timeout(30000));
      if(!alive(n))return;
      if(answer.status!=='catalog')throw Error('ha_unavailable');
      data=answer;
      choices('entities',data.entities);choices('actions',data.actions);
      events.textContent=eventReport(data.events);
      el('info').textContent=Object.keys(data.entities).length+' Entitäten · '+
        Object.keys(data.actions).length+' Aktionen'+(data.can_execute?'':' · Ausführen nur als HA-Eigentümer');
      el('area').hidden=false;pick();changed();
      if(fromZone){
        const {row,current}=fromZone,live=data.entities[row.entity_id];
        if(!current()||!live||live.member!==row.member_id)throw Error('target_changed');
        entity.value=row.entity_id;pick();
        target.value=JSON.stringify({entity_id:row.entity_id});
        const suggested=fromZone.suggested??(row.domain==='scene'?'scene.turn_on':row.domain==='script'?'script.turn_on':null);
        if(suggested&&Object.hasOwn(data.actions,suggested))action.value=suggested;
        changed();action.focus();
      }
    }catch(e){if(alive(n))el('info').textContent=failure(e);}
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
  async function review(){
    if(!alive(scope)||!data?.can_execute||submitting)return;
    unclear=false;discard();
    const n=scope,v=edit;
    try{
      const spec=input();
      notice.textContent='Home Assistant prüft die Auswahl …';
      const result=await request('preview',spec,AbortSignal.timeout(30000));
      if(!alive(n)||v!==edit)return;
      if(result.status!=='preview'||!result.ticket||JSON.stringify(spec)!==JSON.stringify(result.action))throw Error('expired');
      ticket={id:result.ticket,spec:JSON.stringify(spec)};
      preview.textContent=result.action.action+'\nZiel · '+(Object.keys(result.action.target).length?
        JSON.stringify(result.action.target,null,2):'Kein separates Ziel. Kann mehrere oder alle Geräte betreffen.')+
        '\nDaten · '+JSON.stringify(result.action.data,null,2);
      notice.textContent='Bitte prüfen. Deine Bestätigung führt die Aktion einmalig über die HA-App aus. 60 Sekunden gültig.';
      confirm.hidden=false;
    }catch(e){if(alive(n)&&v===edit)notice.textContent=failure(e);}
  }
  async function send(){
    const n=scope,t=ticket;
    if(!alive(n)||!t||submitting||!data?.can_execute)return;
    if(fromZone&&!fromZone.current()){discard();notice.textContent=failure(Error('expired'));return;}
    discard();
    try{if(JSON.stringify(input())!==t.spec)throw Error('expired');}
    catch{notice.textContent=failure(Error('expired'));return;}
    submitting=true;check.disabled=true;el('inputs').disabled=true;
    notice.textContent='An Home Assistant gesendet. Antwort steht aus.';
    try{
      const result=await request('execute',{ticket:t.id,action:JSON.parse(t.spec)},AbortSignal.timeout(55000));
      if(alive(n)){
        notice.textContent=outcome(result);unclear=result.status==='uncertain';
        if(result.status==='completed'){
          fromZone=null;
          const returned=el('return');if(returned)returned.hidden=true;
          // Re-read the same zone and household, retaining the command receipt.
          // Don't interpret an acknowledgement as an observed change.
          history.textContent='';reading.textContent='Stand nach Aktion neu abrufen.';
          if(result.observed)reading.textContent=outcome(result);
          refresh?.();
        }
      }
    }catch(e){
      if(alive(n)){unclear=!messages.has(e.message);notice.textContent=unclear?outcome(null):failure(e);}
    }finally{
      if(scope===n){
        submitting=false;el('inputs').disabled=false;
        check.disabled=!data?.can_execute;check.focus();
      }
    }
  }
  const back=el('return');
  function releaseZone(){
    if(!fromZone)return;
    fromZone=null;
    if(back)back.hidden=true;
    reset();panel.open=false;
  }
  function openEntity(row,current,origin,suggested=null){
    if(submitting||!current())return;
    fromZone={row,current,origin,suggested};
    if(back)back.hidden=false;
    if(panel.open)return load();
    panel.open=true;
  }
  if(back)back.onclick=()=>{
    const source=fromZone;
    releaseZone();
    if(source?.current()&&source.origin?.isConnected)source.origin.focus();
  };
  panel.addEventListener('toggle',()=>{
    if(panel.open)void load();
    else{fromZone=null;if(back)back.hidden=true;reset();}
  });
  doc.addEventListener('visibilitychange',()=>doc.hidden?reset():panel.open&&void load());
  doc.defaultView?.addEventListener('pagehide',reset);
  doc.defaultView?.addEventListener('pageshow',e=>{if(e.persisted&&panel.open)void load();});
  el('reload').onclick=load;
  el('choose').onclick=()=>{discard();target.value=JSON.stringify({entity_id:entity.value});};
  entity.oninput=pick;el('records').onclick=records;
  action.oninput=changed;target.oninput=params.oninput=discard;
  check.onclick=review;confirm.onclick=send;el('cancel').onclick=discard;
  return {load,reset,openEntity,releaseZone};
}
