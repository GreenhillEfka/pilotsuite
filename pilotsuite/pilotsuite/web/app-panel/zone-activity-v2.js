/** Shared scoped observation renderer: no timeline controls, reads or persistence. */
export function renderHabitusObserved(observation,value,{timeZone,maxHours=2}={}){
    const d=observation.ownerDocument;
    const el=(tag,text='')=>{const node=d.createElement(tag);node.textContent=text;return node;};
    const format=new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeStyle:'short',...(timeZone?{timeZone}:{})});
    const stamp=at=>{const node=el('time',format.format(new Date(at)));node.dateTime=at;return node;};
    observation.replaceChildren();observation.hidden=true;
    const fields=['light_entities','series_with_known_gaps','presence_starts','light_ons','starts_with_near_light_on','near_light_ons'];
    if(value?.schema!=='pilotsuite/habitus-observed-recorder/1'||value.source!=='ha_recorder'||
      value.coverage_confirmed!==false||value.origin!=='unknown'||fields.some(k=>!Number.isSafeInteger(value[k])||value[k]<0||value[k]>4000)||
      value.light_entities<1||value.light_entities>127||value.series_with_known_gaps>value.light_entities+1||
      value.starts_with_near_light_on>Math.min(value.presence_starts,value.near_light_ons)||value.near_light_ons>value.light_ons||
      ![value.start,value.end].every(v=>typeof v==='string'&&/(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v)))||
      Date.parse(value.end)<=Date.parse(value.start)||Date.parse(value.end)-Date.parse(value.start)>(maxHours===6?6:2)*3600000)return false;
    observation.hidden=false;
    const window=el('p','Quelle: Home Assistant Recorder · ');
    window.append(stamp(value.start),' – ',stamp(value.end));
    observation.append(el('h3','Habitus · Historische Beobachtung'),window,
      el('p',`${value.presence_starts} beobachtete Anwesenheitsbeginne · ${value.light_ons} beobachtete Licht-Einschaltungen.`),
      el('p',`${value.starts_with_near_light_on} Anwesenheitsbeginne mit einer beobachteten Einschaltung innerhalb von 120 Sekunden (${value.near_light_ons} Licht-Einschaltungen).`),
      el('p',`${value.light_entities} Licht-Entitäten im Lesebereich (einschließlich möglicher Gruppen). ${value.series_with_known_gaps} Reihen ohne gültigen Anfangswert oder mit erkannten Lücken.`),
      el('p','Vollständigkeit und Ursprung nicht bestätigt. Zeitliche Nähe belegt keine Automation oder manuelle Handlung. Fehlende Ereignisse sind keine Gegenbeispiele und keine Empfehlung.'),
      el('p','Musterhäufigkeit: nicht bewertbar. Historische Recorder-Daten allein belegen keine vollständige Lernbeobachtung.'));
    const pattern=value.light_patterns;
    const rows=pattern?.lights;
    const integer=n=>Number.isSafeInteger(n)&&n>=0&&n<=4000;
    if(maxHours===6&&pattern?.schema==='pilotsuite/habitus-arrival-light-patterns/1'&&
      typeof pattern.arrival_series_known_gap==='boolean'&&Array.isArray(rows)&&
      rows.length===value.light_entities&&rows.length<=31&&new Set(rows.map(r=>r?.entity)).size===rows.length&&
      rows.every(r=>typeof r?.entity==='string'&&/^light\.[a-z0-9_]{1,128}$/.test(r.entity)&&
        typeof r.light_series_known_gap==='boolean'&&integer(r.light_ons)&&integer(r.near_light_ons)&&
        integer(r.arrival_starts_with_near_light_on)&&r.near_light_ons<=r.light_ons&&
        r.arrival_starts_with_near_light_on<=Math.min(value.presence_starts,r.near_light_ons)&&
        r.arrival_starts_with_near_light_on<=value.starts_with_near_light_on)&&
      rows.reduce((a,r)=>a+r.light_ons,0)===value.light_ons&&
      rows.reduce((a,r)=>a+r.near_light_ons,0)===value.near_light_ons&&
      rows.filter(r=>r.light_series_known_gap).length+Number(pattern.arrival_series_known_gap)===value.series_with_known_gaps){
      const section=el('section');section.append(el('h4','Beobachtete Lichtmuster je Entität'),
        el('p','Wiederholung bedeutet mindestens zwei verschiedene beobachtete Anwesenheitsbeginne mit einer zeitnahen Einschaltung. Keine Trefferquote oder Aussage über Ursache, manuelle Bedienung oder fehlende Einschaltungen.'));
      const list=el('ul');
      for(const row of rows){
        const li=el('li'),heading=el('strong',row.entity);
        const distinct=row.arrival_starts_with_near_light_on;
        li.append(heading,el('p',distinct+' verschiedene beobachtete Anwesenheitsbeginne · '+
          row.near_light_ons+' zeitnahe Einschaltungen · '+row.light_ons+' beobachtete Einschaltungen insgesamt.'),
          el('p',(distinct>=2?'Wiederholt beobachtete zeitliche Nähe. ':'Keine Wiederholung nachgewiesen. ')+
            (pattern.arrival_series_known_gap||row.light_series_known_gap?'Bekannte Lücken in Anwesenheits- oder Lichtreihe.':'Keine Lücke erkannt; Vollständigkeit nicht belegt.')));
        list.append(li);
      }
      section.append(list);observation.append(section);
    }
    return true;
}

/** Native zonal Activity UI; the owner supplies permission-scoped data and guarded callbacks. */
export function mountZoneActivity(host, {timeZone, onUndo, onRangePreview, onRangeConfirm, proofFactory, readRunReceipt, originalFactory, readWitnessedUndo, restoreWitnessedUndo} = {}) {
  const d = host.ownerDocument;
  const format = new Intl.DateTimeFormat('de-DE', {
    dateStyle: 'medium', timeStyle: 'short', ...(timeZone ? {timeZone} : {})
  });
  const el = (tag, value='') => {
    const node=d.createElement(tag);node.textContent=value;return node;
  };
  const makeButton=(label,fn)=>{
    const node=el('button',label);node.type='button';node.onclick=fn;return node;
  };
  const stamp=at=>{
    if(typeof at!=='string'||!/(?:Z|[+-]\d\d:\d\d)$/.test(at)||!Number.isFinite(Date.parse(at)))
      return el('span','Zeitpunkt unbekannt');
    const node=el('time',format.format(new Date(at)));node.dateTime=at;return node;
  };
  const root=el('section');root.className='ps-zone-activity';
  const observation=el('section'), timeline=el('section'), log=el('section'), status=el('p');
  observation.hidden=true;
  log.className='ps-zone-activity-log';
  status.setAttribute('role','status');
  const witnessed=el('section');
  root.append(observation,timeline,log,witnessed,status);host.append(root);
  let snapshot=null,pending=false,closed=false,review=null,timelineRows=[];
  const mountedProofs=new Set();
  const disposeProofs=()=>{
    for(const proof of mountedProofs)proof.dispose?.();
    mountedProofs.clear();
  };
  // Matching displayed rows is for keyboard focus ONLY. It neither finds nor
  // verifies any evidence, and a duplicate identity is not matched.
  const rowFocusKey=row=>JSON.stringify([row.at,row.label,row.kind]);
  const nativeReceipt=token=>typeof token==='string'&&/^[A-Za-z0-9_-]{32}$/.test(token)?token:null;
  function timelineFocus(zone){
    if(typeof zone!=='string'||zone!==snapshot?.zone)return null;
    const active=timeline.getRootNode().activeElement;
    if(!active||!timeline.contains(active))return null;
    const row=timelineRows.find(entry=>entry.item.contains(active));
    const key=row?.key;
    return {key:key!==undefined&&timelineRows.filter(entry=>entry.key===key).length===1?key:null};
  }

  async function submit(rows, batch, view){
    if(closed||pending||view!==snapshot||typeof onUndo!=='function')return;
    if(!rows.length||rows.some(row=>row.reversible!==true))return;
    pending=true;review=null;status.textContent='Rückgängig wird geprüft …';renderLog();
    try{
      const answer=await onUndo({zone:view.zone,ids:rows.map(row=>row.id),batch,
        revision:view.revision});
      if(!closed)status.textContent=answer?.message||
        (answer?.applied===true?'Rückgängig gemacht.':'Nicht angewendet. Verlauf bitte prüfen.');
    }catch{
      if(!closed)status.textContent='Ergebnis nicht bestätigt. Bitte erst den Zustand prüfen.';
    }finally{
      pending=false;if(!closed)renderLog();
    }
  }

  function renderWitnessed(view){
    witnessed.replaceChildren();
    if(typeof readWitnessedUndo!=='function'||typeof restoreWitnessedUndo!=='function')return;
    const valid=()=>!closed&&view===snapshot;
    const message=el('p','Nur nachgewiesene eigene Ein/Aus-Aktionen derselben Sitzung. Keine Wiederherstellung aus dem Recorder.');
    const content=el('div'),load=makeButton('Rückgängig-Verfügbarkeit prüfen',async()=>{
      if(!valid()||load.disabled)return;
      load.disabled=true;content.replaceChildren(el('p','Aktuelle Freigaben werden geprüft …'));
      try{
        const result=await readWitnessedUndo({zone:view.zone});
        if(!valid())return;
        if(!validResult(result,'observed'))throw Error('scope');
        const rows=result.actions;
        if(!rows.length){content.replaceChildren(el('p','Keine aktuell nachgewiesene rückgängig machbare Aktion.'),...(result.partial===true?[el('p','Weitere ältere Nachweise wurden im begrenzten Abruf nicht geprüft.')]:[]));return;}
        const list=el('ol'),preview=el('div'),selected=new Set();
        let generation=0,spent=false;const inputs=[];
        const check=makeButton('Auswahl als Vorschau prüfen',async()=>{
          if(spent||!valid()||!check.isConnected||check.disabled||!selected.size)return;
          const ids=[...selected],request=++generation;
          preview.replaceChildren(el('p','Aktuelle Gegenaktionen werden geprüft …'));
          try{
            const answer=await readWitnessedUndo({zone:view.zone,selected:ids});
            if(!valid()||request!==generation)return;
            if(!validResult(answer,'preview_only')||answer.actions.length!==ids.length||
                 answer.actions.some(row=>!ids.includes(row.id)||!rows.some(old=>old.id===row.id&&old.entity===row.entity&&old.at===row.at)))throw Error('selection');
            const steps=el('ol');
            for(const row of answer.actions){const li=el('li');li.append(stamp(row.at),' · ',row.entity,' · Ein → Aus');steps.append(li);}
            preview.replaceChildren(el('p',ids.length>1?'Nur Vorschau; mehrere Aktionen werden nicht gemeinsam ausgeführt.':'Einzelne Gegenaktion bewusst bestätigen:'),steps);
            if(ids.length===1){
              const confirm=makeButton('Einzeln rückgängig machen',async()=>{
                if(spent||!valid()||!confirm.isConnected||request!==generation||confirm.disabled)return;
                // The exact current list is consumed by this deliberate
                // restore, even if delivery becomes uncertain. Only a fresh
                // explicit availability read can mount another selection.
                spent=true;confirm.disabled=true;check.disabled=true;load.disabled=true;
                for(const input of inputs)input.disabled=true;
                generation++;
                try{
                  const outcome=await restoreWitnessedUndo({zone:view.zone,receipt:ids[0],confirmed:true});
                  if(valid())preview.replaceChildren(el('p',outcome?.status==='restored'?'Zurückgesetzt und durch aktuellen Zustand bestätigt.':'Nicht bestätigt. Zustand prüfen; kein automatischer Wiederholungsversuch.'));
                }catch{if(valid())preview.replaceChildren(el('p','Nicht bestätigt. Zustand zuerst prüfen.'));}
                finally{if(valid())load.disabled=false;}
              });preview.append(confirm);
            }
          }catch{if(valid()&&request===generation)preview.replaceChildren(el('p','Auswahl nicht mehr verfügbar. Erneut prüfen.'));}
        });
        check.disabled=true;
        for(const row of rows){
          const li=el('li'),label=el('label'),input=el('input');input.type='checkbox';
          inputs.push(input);
          input.onchange=()=>{if(spent||!valid()||!input.isConnected)return;generation++;preview.replaceChildren();if(input.checked)selected.add(row.id);else selected.delete(row.id);check.disabled=!selected.size;};
          label.append(input,' ',stamp(row.at),' · ',row.entity,' · Ein → Aus');li.append(label);list.append(li);
        }
        content.replaceChildren(list,check,preview,...(result.partial===true?[el('p','Weitere ältere Nachweise wurden im begrenzten Abruf nicht geprüft.')]:[]));
      }catch{if(valid())content.replaceChildren(el('p','Rückgängig-Verfügbarkeit nicht bestätigt.'));}
      finally{if(valid())load.disabled=false;}
    });
    function validResult(result,kind){
      return result?.status===kind&&result.anchor===view.zone&&result.batch_execution_available===false&&
        Array.isArray(result.actions)&&result.actions.length<=5&&new Set(result.actions.map(row=>row?.id)).size===result.actions.length&&
        result.actions.every(row=>typeof row?.id==='string'&&/^[A-Za-z0-9_-]{32}$/.test(row.id)&&
          /^light\.[a-z0-9_]{1,128}$/.test(row.entity??'')&&typeof row.at==='string'&&Number.isFinite(Date.parse(row.at))&&row.from==='on'&&row.to==='off');
    }
    witnessed.append(el('h3','Nachgewiesene Rückgängig-Aktionen (bis zu fünf)'),message,load,content);
    void load.onclick();
  }

  function renderTimeline(restore){
    const view=snapshot;
    disposeProofs();
    timelineRows=[];
    const items=el('ol'),heading=el('h3','Ereigniszeitleiste');
    for(const row of view.timeline){
      const item=el('li');item.append(stamp(row.at),' · ',row.label);
      if(row.kind)item.append(' · ',row.kind);
      const entry={key:rowFocusKey(row),item,trigger:null};
      if(row.receipt&&typeof proofFactory==='function'&&typeof readRunReceipt==='function'){
        const active=()=>!closed&&view===snapshot&&item.isConnected;
        const proof=proofFactory({document:d,receipt:row.receipt,active,
          read:({receipt}={})=>active()&&receipt===row.receipt?
            readRunReceipt({receipt}):Promise.resolve({status:'unavailable'})});
        if(proof?.element){
          item.append(proof.element);
          entry.trigger=proof.element.querySelector('button[aria-controls]');
          mountedProofs.add(proof);
        }
      }
      if(row.original&&typeof originalFactory==='function'){
        const original=originalFactory({ref:row.original,isCurrent:()=>!closed&&view===snapshot&&item.isConnected});
        if(original)item.append(original);
      }
      timelineRows.push(entry);items.append(item);
    }
    timeline.replaceChildren(heading,items.childElementCount?items:el('p','Keine Ereignisse im gewählten Zeitraum.'));
    if(restore){
      const rows=restore.key===null?[]:timelineRows.filter(entry=>entry.key===restore.key);
      const row=rows.length===1?rows[0]:null;
      const focus=row?.trigger??row?.item??heading;
      if(focus===heading||focus===row?.item)focus.tabIndex=-1;
      focus.focus({preventScroll:true});
    }
  }

  function renderLog(){
    const view=snapshot;
    if(!view)return;
    const items=el('ol');
    const canOfferUndo=typeof onUndo==='function';
    const available=!pending&&canOfferUndo&&Boolean(view.revision)&&Boolean(view.zone);
    log.replaceChildren(el('h3','Letzte fünf Schaltaktionen'));
    if(!view.actions.length){
      log.append(el('p','Noch keine Schaltaktionen.'));return;
    }
    for(const row of view.actions){
      const item=el('li');
      const undo=makeButton('↶',()=>submit([row],false,view));
      undo.setAttribute('aria-label','Rückgängig: '+row.label);
      undo.disabled=!available||row.reversible!==true;
      item.append(stamp(row.at),' · ',row.label);
      if(canOfferUndo){
        item.append(' ',undo);
        if(row.reversible!==true)item.append(' ',el('span',row.reason||'Nicht rückgängig machbar'));
      }
      items.append(item);
    }
    log.append(items);
    if(!canOfferUndo&&typeof onRangePreview==='function'&&view.actions.length>=2){
      const size=el('input');size.type='range';size.min='2';size.max=String(view.actions.length);size.value='2';
      const count=el('span',size.value),label=el('label','Anzahl der letzten Aktionen: ');
      const projected=el('div');let attempt=0,spent=false;
      count.setAttribute('aria-hidden','true');
      const describeSize=()=>size.setAttribute('aria-valuetext','Letzte '+size.value+' Aktionen');
      describeSize();
      label.append(size,' ',count);
      size.oninput=()=>{attempt++;count.textContent=size.value;describeSize();projected.replaceChildren();};
      const check=makeButton('Sammel-Undo prüfen',async()=>{
        if(spent)return;
        const run=++attempt, ids=view.actions.slice(0,Number(size.value)).map(row=>row.id);
        projected.replaceChildren(el('p','Vorschau wird geprüft …'));
        try{
          const answer=await onRangePreview({zone:view.zone,ids});
          if(closed||view!==snapshot||run!==attempt)return;
          const displayOnly=answer?.status==='preview_only'&&answer.execution_available===false;
          const ready=answer?.status==='confirmation_ready'&&answer.execution_available===true&&
            typeof onRangeConfirm==='function'&&answer.atomic===false&&answer.confirmation_required===true&&
            typeof answer.receipt==='string'&&/^[A-Za-z0-9_-]{32}$/.test(answer.receipt)&&
            typeof answer.fingerprint==='string'&&/^[0-9a-f]{64}$/.test(answer.fingerprint);
          if(!(displayOnly||ready)||!Array.isArray(answer.actions)||answer.actions.length!==ids.length||
            answer.actions.some((row,i)=>row?.id!==ids[i]||typeof row.entity!=='string'))throw Error('preview');
          const list=el('ol');
          for(const row of answer.actions){
            const item=el('li');item.append(stamp(row.at),' · ',row.entity,' · Ein → Aus');list.append(item);
          }
          if(!ready){
            projected.replaceChildren(el('p','Nur Vorschau. Sammel-Undo ist nicht freigeschaltet.'),list);
            return;
          }
          const apply=makeButton('Letzte '+ids.length+' Aktionen rückgängig machen',async()=>{
            if(spent||closed||view!==snapshot||run!==attempt)return;
            const hadFocus=apply.getRootNode()?.activeElement===apply;
            spent=true;apply.disabled=size.disabled=check.disabled=true;
            const progress=el('p','Bestätigt. Gerätezustände werden geprüft …');
            progress.tabIndex=-1;progress.setAttribute('role','status');
            projected.replaceChildren(progress);
            if(hadFocus)progress.focus();
            const unknown='Ergebnis nicht bestätigt. Bitte erst den Zonenverlauf neu öffnen und Zustände prüfen.';
            try{
              const outcome=await onRangeConfirm({zone:view.zone,receipt:answer.receipt,
                fingerprint:answer.fingerprint,confirmed:true});
              if(closed||view!==snapshot||run!==attempt)return;
              const states={restored:'Zurückgesetzt und geprüft',changed:'Nicht ausgeführt: Zustand oder Freigabe geändert',
                unconfirmed:'Wirkung nicht bestätigt',not_attempted:'Nicht versucht'};
              if(outcome?.status==='refused'&&outcome.atomic===false){
                progress.textContent='Nicht freigegeben. Bitte erst den Zonenverlauf neu öffnen.';
                return;
              }
              if(!['restored','stopped'].includes(outcome?.status)||outcome.atomic!==false||
                !Array.isArray(outcome.items)||outcome.items.length!==ids.length||
                outcome.items.some((row,i)=>row?.id!==ids[i]||row.entity!==answer.actions[i].entity||
                  !Object.hasOwn(states,row.status)))throw Error('outcome');
              const results=el('ol');
              for(const [i,row] of outcome.items.entries()){
                const item=el('li');item.append(stamp(answer.actions[i].at),' · ',row.entity,' · ',states[row.status]);
                results.append(item);
              }
              progress.textContent=outcome.status==='restored'?
                'Ausgewählte Aktionen wurden zurückgesetzt.':'Rückgängig gestoppt. Zustände zuerst prüfen.';
              projected.append(results);
            }catch{
              if(!closed&&view===snapshot&&run===attempt)progress.textContent=unknown;
            }
          });
          const cancel=makeButton('Abbrechen',()=>{
            attempt++;projected.replaceChildren();check.focus();
          });
          projected.replaceChildren(el('p','Die Aktionen laufen einzeln. Bei einer Abweichung wird gestoppt.'),
            list,apply,cancel);
        }catch{
          if(!closed&&view===snapshot&&run===attempt)projected.replaceChildren(
            el('p','Für diese Auswahl ist keine sichere Vorschau verfügbar.'));
        }
      });
      log.append(label,check,projected);return;
    }
    if(!canOfferUndo||view.actions.length<2)return;
    const chooser=el('input');chooser.type='range';chooser.min='2';chooser.step='1';
    chooser.max=String(view.actions.length);chooser.value=String(review?.length??2);
    chooser.disabled=!available;
    const label=el('label','Anzahl der letzten Aktionen: ');
    const count=el('span',chooser.value);count.setAttribute('aria-hidden','true');
    const describeSize=()=>chooser.setAttribute('aria-valuetext','Letzte '+chooser.value+' Aktionen');
    describeSize();
    label.append(chooser,' ',count);
    chooser.oninput=()=>{count.textContent=chooser.value;describeSize();review=null;confirmation.replaceChildren();};
    const confirmation=el('div');confirmation.className='ps-zone-undo-confirmation';
    const preview=makeButton('Sammel-Undo prüfen',()=>{
      review=view.actions.slice(0,Number(chooser.value));showConfirmation();});
    preview.disabled=!available;
    log.append(label,preview,confirmation);
    function showConfirmation(){
      if(!review)return;
      const expected=review, rows=el('ol');
      for(const row of expected){
        const li=el('li');
        li.append(stamp(row.at),' · ',row.label);
        if(row.reversible!==true)li.append(' · ',row.reason||'Nicht rückgängig machbar');
        rows.append(li);
      }
      const apply=makeButton('Letzte '+expected.length+' Aktionen rückgängig machen',()=>{
        if(review===expected)void submit(expected,true,view);});
      apply.disabled=!available||expected.some(row=>row.reversible!==true);
      const cancel=makeButton('Abbrechen',()=>{
        review=null;confirmation.replaceChildren();preview.focus();
      });
      confirmation.replaceChildren(el('p','Auswahl prüfen und bestätigen:'),rows,apply,cancel);
      (apply.disabled?cancel:apply).focus();
    }
    if(review)showConfirmation();
  }



  return {
    /** Each update cancels stale confirmation and may switch the scoped zone. */
    update({zone,revision,timeline:events=[],actions=[],habitus_observed}={}){
      if(closed)return;
      const restore=timelineFocus(zone);
      const approved=new Set();
      snapshot={zone,revision,
        timeline:events.filter(row=>row&&typeof row.label==='string').slice(0,200)
          .map(({at,label,kind,run_receipt,original})=>({at,label,kind:typeof kind==='string'?kind:'',
           receipt:nativeReceipt(run_receipt),
           original:typeof originalFactory==='function'&&original&&/^light[.][a-z0-9_]{1,128}$/.test(original.entity??'')&&
             typeof original.registry==='string'&&original.registry.length>0&&original.registry.length<=128
             ?{entity:original.entity,registry:original.registry}:null})),
        actions:actions.filter(row=>row&&typeof row.label==='string'&&typeof row.id==='string'&&row.id&&
          !approved.has(row.id)&&approved.add(row.id)).slice(0,5)
          .map(({at,label,id,reversible,reason})=>({at,label,id,reversible,reason}))
      };
      if(review){
        status.textContent='Verlauf geändert. Bitte Sammelauswahl erneut prüfen.';
        review=null;
      }
      renderHabitusObserved(observation,habitus_observed,{timeZone});renderTimeline(restore);renderLog();renderWitnessed(snapshot);
    },
    destroy(){closed=true;review=null;disposeProofs();timelineRows=[];root.remove();}
  };
}
