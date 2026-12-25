/* #246 · native overview. No local membership, grants or service calls. */
window.PilotSuiteRooms = (() => {
  const node=(tag,text='',cls='')=>{const el=document.createElement(tag);el.className=cls;el.textContent=text;return el};
  const types={light:'Licht',switch:'Schalter',fan:'Ventilator',media_player:'Medien',sensor:'Messwert',binary_sensor:'Sensor',climate:'Klima',cover:'Abdeckung',vacuum:'Reinigung',timer:'Timer',input_number:'Helfer'};
  const labels={on:'Ein',off:'Aus',playing:'Wiedergabe',idle:'Bereit',paused:'Pausiert',open:'Offen',closed:'Geschlossen',active:'Läuft'};
  const issues={unknown:'Zustand unbekannt',missing:'Keine Rückmeldung',unavailable:'Offline · nicht erreichbar',unsupported:'Kein typisierter Messwert'};
  const direct=e=>e.relations.some(r=>r.kind==='native_membership');
  const part=e=>e.relations.some(r=>r.kind==='device_part');
  function present(e){
    const r=e.reading||e.device_part_reading, s=e.reading_status||e.device_part_reading_status;
    if(e.disabled)return 'Deaktiviert';
    if(!r||s!=='reported')return issues[s]||'Zuordnung unklar';
    let value=labels[r.state]??r.state;
    if(e.id.startsWith('binary_sensor.'))value=({on:'Aktiv',off:'Inaktiv'})[r.state]||value;
    if(r.unit)value+=` ${r.unit}`;
    if(r.temperature_unit){if(r.current_temperature!=null)value+=` · Ist ${r.current_temperature} ${r.temperature_unit}`;if(r.temperature!=null)value+=` · Soll ${r.temperature} ${r.temperature_unit}`;}
    return value;
  }
  function control(z,e){
    if(!e.native_review)return null;
    return node('small','Bedienung hier noch nicht verfügbar','ps-room-control-status');
  }
  function reason(e){
    if(e.disabled)return 'In Home Assistant deaktiviert';
    if(!direct(e))return part(e)?'Geräteteil · nicht direkt zugeordnet':'Zuordnung nicht eindeutig';
    if(e.reading_status!=='reported')return issues[e.reading_status]||'Kein bestätigter Zustand';
    if(e.id.startsWith('sensor.')||e.id.startsWith('binary_sensor.'))return 'Nur Anzeige · Sensor';
    return e.review_reason||'Nur Anzeige · keine bestätigte Bedienfunktion';
  }
  function render(data,linkTo,selected,originalButton=null){
    const host=node('section','','ps-rooms');host.setAttribute('aria-label','Zonen und Geräte');
    const top=node('div','','ps-room-top');top.append(node('small','HABITUS'),node('h2','Zonen und Geräte'),node('p','Wähle eine Zone, um die wichtigsten Geräte und ihre aktuellen Zustände zu sehen.'));
    const grid=node('div','','ps-room-grid'),nav=node('nav'),main=node('section');nav.setAttribute('aria-label','Zonenauswahl');main.tabIndex=-1;
    nav.append(node('h3','Alle Zonen'),node('p',`${data.items.length} Zonenanker · ${new Date(data.observed_at).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})} Uhr`));
    const buttons=new Map();let active,dispose;
    function choose(z,button,focus){
      dispose?.();dispose=null;
      active?.removeAttribute('aria-current');active=button;button.setAttribute('aria-current','true');host.dataset.chosen=z.anchor_id;
      main.replaceChildren();const back=node('button','← Alle Zonen','ps-room-back');back.type='button';back.onclick=()=>{dispose?.();dispose=null;main.replaceChildren();delete host.dataset.chosen;button.removeAttribute('aria-current');active=null;showPlaceholder();button.focus()};main.append(back);
      const head=node('header','','ps-room-detail-head');head.append(node('h3',z.name));main.append(head);
      if(z.native_anchor_valid&&z.status!=='ambiguous'&&z.area_labels?.some(tag=>tag.status==='confirmed')&&typeof linkTo==='function'){
        const documentLink=linkTo('Zonendokumentation öffnen',z.anchor_id,null,true);
        documentLink.classList.add('ps-native-zone-link');head.append(documentLink);
      }
      const p=z.physical_inventory;
      if(!z.native_anchor_valid||!z.covered_area_ids?.length||z.status==='ambiguous')main.append(node('p','Zuordnung unklar. Bitte Anker und Zonenlabel in HA prüfen.'));
      else if(p?.status!=='current')main.append(node('p','Gerätebestand nicht vollständig lesbar. Bitte neu lesen.'));
      else{
        const enter=node('button','Zonenlogik ansehen','ps-open-logic');enter.type='button';
        enter.onclick=()=>{main.replaceChildren(node('h3',z.name));dispose=showLogic(main,z,()=>{choose(z,button,false);main.querySelector('.ps-open-logic').focus()})};
        head.append(enter);
        const areas=new Map([[z.area_id,z.area_name||z.name],...(z.covered_subareas||[]).map(a=>[a.area_id,a.name])]);
        const groups=new Map(),devices=new Map(p.devices.map(d=>[d.id,d]));
        const rows=p.entities.filter(e=>e.id!==z.anchor_id&&(direct(e)||part(e)||e.relations.some(r=>r.kind==='unresolved_label_context')));
        for(const e of [...p.devices.filter(d=>direct(d)),...rows]){
          const name=areas.get(e.area_id)||'Weitere Zuordnungen';if(!groups.has(name))groups.set(name,[]);groups.get(name).push(e);
        }
        if(!groups.size)main.append(node('p','Keine bestätigten Geräte oder Entitäten. Bereichsnachbarn werden nicht übernommen.'));
        const priority=['light','media_player','climate','cover','switch','fan','binary_sensor','sensor'];
        const highlights=rows.filter(e=>direct(e)&&!e.disabled&&e.reading_status==='reported'&&priority.includes(e.id.split('.')[0]))
          .sort((a,b)=>priority.indexOf(a.id.split('.')[0])-priority.indexOf(b.id.split('.')[0])).slice(0,6);
        if(highlights.length){
          const overview=node('section','','ps-room-summary');overview.append(node('h4','Auf einen Blick'));
          const cards=node('div','','ps-room-cards');overview.append(cards);main.append(overview);
          for(const e of highlights){
            const card=node('div','','ps-room-card');card.dataset.summaryMember=e.id;
            card.append(node('strong',e.name),node('b',present(e)));cards.append(card);
          }
        }
        const inventory=node('details','','ps-room-inventory');
        if(typeof originalButton==='function')inventory.open=true;
        inventory.append(node('summary','Geräte und Messwerte im Detail'));main.append(inventory);
        for(const [name,entries] of groups){
          const section=node('section');section.append(node('h4',name));inventory.append(section);
          for(const e of entries){
            const device=devices.get(e.id)===e,domain=e.id.split('.')[0];
            const row=node('div','','ps-room-item'),info=node('div'),action=node('div','','ps-room-value');row.dataset.member=e.id;
            const parent=devices.get(e.device_id);info.append(node('strong',e.name));const type=device?'Gerät':`${types[domain]||domain}${parent&&direct(parent)?' · '+parent.name:''}`;if(type!==e.name)info.append(node('small',type));
            if(device)action.append(node('small',e.disabled?'Deaktiviert':'Gerätezuordnung'));
            else {
              action.append(node('b',present(e)));
              const original=typeof originalButton==='function'&&!e.disabled&&typeof e.id==='string'&&/^[a-z_]+\.[a-z0-9_]{1,248}$/.test(e.id)?originalButton(e.id,e.name):null;
              const link=original||control(z,e);if(link)action.append(link);else if(reason(e)!==present(e))info.append(node('small',reason(e)));
            }
            row.append(info,action);section.append(row);
          }
        }
      }
      if(focus){main.focus({preventScroll:true});main.scrollIntoView({block:'start'});}
    }
    for(const z of data.items){
      const b=node('button','','ps-room-tile');b.type='button';b.dataset.room=z.anchor_id;
      const ok=z.native_anchor_valid&&z.covered_area_ids?.length&&z.status!=='ambiguous';
      const p=z.physical_inventory,count=p?.status==='current'?p.entities.filter(e=>e.id!==z.anchor_id&&direct(e)).length:null;
      const status=!ok?'Zuordnung prüfen':count===null?'Bestand unvollständig':`${count} direkt zugeordnet`;
      const label=node('span');label.append(node('strong',z.name),node('small',status));b.append(label,node('span','→'));b.onclick=()=>choose(z,b,true);nav.append(b);buttons.set(z.anchor_id,b);
    }
    function showPlaceholder(){main.append(node('h3','Zone auswählen'),node('p','Hier erscheinen Teilbereiche, Geräte und Messwerte.'));}
    showPlaceholder();grid.append(nav,main);host.append(top,grid);
    const current=data.items.find(z=>z.anchor_id===selected);if(current)choose(current,buttons.get(selected),false);
    return host;
  }
  function showLogic(main,z,leave){
    const host=node('section','','ps-rulemap');main.append(host);
    const button=(text,action,cls='')=>{const b=node('button',text,cls);b.type='button';b.onclick=action;return b};
    const bar=node('div','','ps-logic-bar'),body=node('div'),status=node('p');status.setAttribute('role','status');
    const refresh=button('Neu lesen',load),heading=node('h4','Was steuert diese Zone?');heading.tabIndex=-1;
    bar.append(button('Zurück zu den Geräten',leave),refresh);host.append(bar,heading,status,body);heading.focus();
    let controller;
    async function load(){
      controller?.abort();const req=controller=new AbortController();refresh.disabled=true;
      status.textContent='Regeln und Helfer werden in Home Assistant gelesen …';body.replaceChildren();delete body.dataset.rulesReady;
      try{
        const query=new URLSearchParams({zone:z.anchor_id,view:'logic'});
        const response=await fetch(`api/v1/habitus-rule-graph?${query}`,{cache:'no-store',redirect:'error',signal:AbortSignal.any([req.signal,AbortSignal.timeout(32000)])});
        if(!response.ok)throw Error(response.status);
        const d=await response.json();if(req.signal.aborted||!host.isConnected)return;
        if(d.zone!==z.anchor_id||d.status!=='current'||d.execution_proven!==false||!Array.isArray(d.helpers)||!Array.isArray(d.rules))throw Error('scope');
        status.textContent=`Home Assistant · ${new Date(d.observed).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})} Uhr · Regelstand, keine Ausführungsbestätigung.`;
        draw(d);body.dataset.rulesReady='';
      }catch(error){
        if(req.signal.aborted||!host.isConnected)return;
        body.replaceChildren();status.textContent=error.message==='409'?'Zuordnung nicht bestätigt. Bitte Zonenübersicht neu lesen.':'Daten nicht bestätigt. Quelle nicht erreichbar oder Leselimit erreicht.';
      }finally{if(req===controller)refresh.disabled=false}
    }
    function draw(d){
      const config=d.configuration||{},timer=config.afterrun||{},shared=timer.shared_minutes;
      const rules=new Map(d.rules.map(r=>[r.rule,r])),helpers=new Map(d.helpers.map(h=>[h.id,h]));
      const list=node('div','','ps-logic-options'),detail=node('section','','ps-logic-detail');detail.tabIndex=-1;
      const helperList=node('div','','ps-logic-options'),info=node('div','','ps-logic-note');
      const problem={missing:'Fehlt',disabled:'Deaktiviert',unavailable:'Nicht verfügbar',ambiguous:'Mehrdeutig',dynamic:'Dynamisch · nicht aufgelöst',unknown:'Unbekannt',unconfirmed:'Zuordnung offen',unregistered:'Nicht registriert',identity_missing:'Identität offen',unsupported:'Nicht lesbar'};
      const value=h=>h.reading?`${labels[h.reading.state]||h.reading.state} ${h.reading.unit||''}`.trim():problem[h.status]||'Nicht bestätigt';
      const title=h=>h.name||h.id;
      const state=r=>r.status!=='current'?(r.status==='disabled'?'Deaktiviert':'Definition nicht lesbar'):r.rule.startsWith('script.')?({on:'Läuft',off:'Inaktiv'})[r.state]||'Zustand offen':({on:'Aktiviert',off:'Ausgeschaltet'})[r.state]||'Status offen';
      const lookup=id=>d.names[id]||rules.get(id)?.name||id;
      const slot=s=>({'data.duration.seconds':'Dauer in Sekunden','data.duration.minutes':'Dauer in Minuten','target.entity_id':'Ziel',below:'unter',above:'über',at:'Zeitpunkt',shared_minutes:'Minutenbasis',setting:'Einstellung',entity_id:'Entität'})[s]||s;
      const pathLabel=s=>{const parts=Array.from(s.matchAll(/choose\[(\d+)\]/g),m=>`Zweig ${Number(m[1])+1}`);if(s.includes('.default'))parts.push('Sonst');if(s.includes('.then'))parts.push('Dann');if(s.includes('.else'))parts.push('Andernfalls');return parts.join(' / ')};
      const tabs=new Map();let selected;
      function select(key,focus=true){
        selected?.removeAttribute('aria-pressed');selected=tabs.get(key);selected?.setAttribute('aria-pressed','true');detail.replaceChildren();if(focus)detail.focus();
      }
      function helperView(h){
        select(h.id);detail.append(node('small','HA-HELFER'),node('h5',title(h)),node('b',value(h),'ps-logic-number'));
        if(h.limits){const {min,max,step}=h.limits,u=h.reading.unit;detail.append(node('p',`Bereich ${min}–${max} ${u} · Schritt ${step} ${u}`))}
        detail.append(node('small',`Quelle: Home Assistant · ${h.id}`));
        if(h.reference_only)detail.append(node('p','Nur als Verweis im Template erkannt. Eine Wirkung ist nicht bestätigt.'));
        if(shared?.helper===h.id)detail.append(node('p','Minutenbasis für eine variable Dauer. Kein fester Timerwert.'));
        detail.append(node('h6','Verwendungen in den gelesenen Regeln'));
        for(const u of h.uses){const r=rules.get(u.rule);if(!r){detail.append(node('p',`${u.rule} · Definition nicht belegt`));continue}
          const use=button(`${r.name} · ${state(r)} ↗`,()=>ruleView(r,true,u.path),'ps-logic-use');use.dataset.use=r.rule;
          use.append(node('small',[pathLabel(u.path),slot(u.slot),u.path,u.form==='template_literal'?'Template-Verweis, Wirkung offen':''].filter(Boolean).join(' · ')));detail.append(use)}
      }
      function ruleView(r,focus=true,target){
        select(r.rule,focus);const script=r.rule.startsWith('script.');
        detail.append(node('small',`${script?'SKRIPT':'AUTOMATION'} · ${state(r)}`),node('h5',r.name));
        if(!r.steps){detail.append(node('p','Keine aktuelle Definition belegt.'));return}
        if(!script && r.state==='on'){
          const result=node('p','');result.setAttribute('role','status');
          const actions=node('div',''), feedbackStatus=node('p','');
          feedbackStatus.setAttribute('role','status');
          const inspect=button('Nachlaufvorschlag prüfen',async()=>{
            if(inspect.getAttribute('aria-disabled')==='true')return;
            actions.replaceChildren();feedbackStatus.textContent='';
            inspect.setAttribute('aria-disabled','true');result.textContent='Geprüfte Belege werden gelesen …';
            try{
              const query=new URLSearchParams({zone:z.anchor_id,rule:r.rule});
              const response=await fetch('api/v1/habitus-follow-on-review?'+query,
                {cache:'no-store',redirect:'error',signal:AbortSignal.timeout(17000)});
              const data=await response.json();
              if(!result.isConnected)return;
              const statuses={disabled:'Keine lokalen Nachlaufbelege freigegeben.',
                binding_unverified:'Für diese Regel ist keine feste, direkt belegte Nachlaufzeit bestätigt.',
                binding_changed:'Die Regel oder Zuordnung hat sich geändert. Bitte neu lesen.',
                scope_unreviewed:'Für diese Regelrevision liegen keine passenden geprüften Episoden vor.'};
              if(response.ok&&data.status==='review_candidate'&&data.executable===false&&
                 [data.current_seconds,data.candidate_seconds,data.holdout_count,data.holdout_dispatch_delta_seconds].every(Number.isFinite)){
                result.textContent=`Vorschlag: ${data.candidate_seconds} statt ${data.current_seconds} Sekunden. In ${data.holdout_count} späteren Vergleichsfällen lag der modellierte Abschaltbefehl im Median ${data.holdout_dispatch_delta_seconds} Sekunden früher. Keine künftige Gerätereaktion vorhergesagt. Nichts geändert.`;
                const choices={accepted:'Für spätere Prüfung merken',rejected:'Verwerfen',later:'Später entscheiden',unset:'Bewertung zurücknehmen'};
                const showFeedback=(f)=>{
                  actions.replaceChildren();
                  if(!f||!/^[a-f0-9]{64}$/.test(f.candidate)||!Number.isSafeInteger(f.revision)||
                     !Object.hasOwn(choices,f.decision))return;
                  feedbackStatus.textContent=f.decision==='unset'?'Noch nicht bewertet.':
                    'Aktuelle Bewertung: '+choices[f.decision]+'. Keine Hausregel geändert.';
                  for(const [decision,label] of Object.entries(choices)){
                    if(decision===f.decision)continue;
                    actions.append(button(label,async()=>{
                      for(const control of actions.children)control.disabled=true;
                      inspect.setAttribute('aria-disabled','true');
                      try{
                        const saved=await fetch('api/v1/habitus-follow-on-review?'+query,{
                          method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(17000),
                          headers:{'Content-Type':'application/json','X-PilotSuite-Intent':'follow-on-feedback'},
                          body:JSON.stringify({candidate:f.candidate,revision:f.revision,decision})});
                        const receipt=await saved.json();
                        if(!actions.isConnected)return;
                        if(saved.ok&&receipt.feedback?.candidate===f.candidate&&receipt.feedback?.decision===decision){
                          showFeedback(receipt.feedback);
                        }else{
                          actions.replaceChildren();
                          feedbackStatus.textContent='Bewertung nicht bestätigt. Bitte Vorschlag erneut prüfen.';
                        }
                      }catch{if(actions.isConnected){actions.replaceChildren();feedbackStatus.textContent=
                        'Speicherung nicht bestätigt. Bitte Vorschlag erneut prüfen.';}}
                      finally{inspect.removeAttribute('aria-disabled');}
                    },'secondary'));
                  }
                };
                showFeedback(data.feedback);
              }else result.textContent=statuses[data.status]||'Kein belastbarer Nachlaufvorschlag verfügbar.';
            }catch{if(result.isConnected)result.textContent='Nachlaufprüfung derzeit nicht erreichbar.';}
            finally{inspect.removeAttribute('aria-disabled');}
          },'secondary');
          detail.append(inspect,result,feedbackStatus,actions);
        }
        const flow=node('ol','','ps-logic-flow');detail.append(flow);
        const kinds={state:'Zustand',numeric_state:'Zahlenwert',event:'Ereignis',trigger:'Je nach Auslöser',choose:'Auswahl',if:'Wenn',stop:'Ende',or:'Oder',and:'Und',not:'Nicht',template:'Vorlage',time:'Uhrzeit',sun:'Sonnenstand',delay:'Pause',unsupported:'Nicht aufgelöst',repeat:'Wiederholung',parallel:'Parallel'};
        const services={'timer.start':'Timer starten','light.turn_on':'Licht einschalten','light.turn_off':'Licht ausschalten','script.*':'Skript aufrufen'};
        const stepNode=(label,title)=>{const li=node('li');li.append(node('small',label),node('strong',title));flow.append(li);return li};
        function renderStep(s){
          const phase=({trigger:'Auslöser',condition:'Bedingung',action:'Aktion'})[s.section];
          const label=[phase,pathLabel(s.path),s.availability==='unavailable'?'Deaktiviert':s.availability==='unknown'?'Aktivierung offen':''].filter(Boolean).join(' · ');
          const number=triggers.indexOf(s)+1;
          const li=stepNode(number?`Auslöser ${number}${label.slice(8)}`:label,s.trigger_number?`Wenn Auslöser ${s.trigger_number} zutrifft`:services[s.service]||s.service||kinds[s.kind]||s.kind);
          if(s.path===target){li.className='ps-logic-highlight';li.tabIndex=-1}
          if(shared&&s.kind==='stop'&&s.path.startsWith(shared.without_start+'.'))li.append(node('span',' · ohne Timerstart'));
          for(const ref of s.references){
            if(helpers.has(ref.id))continue;
            if(ref.resolution==='literal'){li.append(node('span',` · ${slot(ref.slot)}: Festwert`));continue}
            if(ref.resolution==='registered'&&rules.has(ref.id)&&ref.form!=='template_literal'){
              const link=button(lookup(ref.id)+' ↗',()=>ruleView(rules.get(ref.id)));link.dataset.linkedRule=ref.id;li.append(link);continue;
            }
            const bound=ref.relations?.includes('native_membership')||ref.id===d.zone;
            const note=ref.resolution==='registered'?(bound?'':'Zonenbezug offen'):problem[ref.resolution]||'Ungeklärt';
            const text=[ref.id?lookup(ref.id):slot(ref.slot),ref.form==='template_literal'?'Template-Verweis':'',note].filter(Boolean).join(' · ');
            li.append(node('span',' · '+text));
          }
          if(s.state_hint)li.append(node('span',' · '+s.state_hint));
          for(const h of helpers.values())for(const u of h.uses){
            if(u.rule!==r.rule||u.path!==s.path)continue;
            li.append(button(`${slot(u.slot)} · ${title(h)}: ${value(h)}${u.form==='template_literal'?' (Vorlage)':''} ↗`,()=>helperView(h),'ps-logic-param'));
          }
        }
        const triggers=r.steps.filter(s=>s.section==='trigger');triggers.forEach(renderStep);
        if(!triggers.length)stepNode('Auslöser',script?'Aufruf aus einer anderen Regel möglich':'Kein Auslöser belegt');
        if(script){for(const caller of rules.values()){
          if(caller.steps?.some(step=>step.references.some(ref=>ref.id===r.rule&&ref.role==='target'&&ref.resolution==='registered'&&ref.form==='fixed'))){
            flow.firstElementChild.append(button(`Aufruf in ${caller.name} ↗`,()=>ruleView(caller)));
          }
        }}
        const top=s=>s.section==='condition'&&!/^actions?\[/.test(s.path);
        r.steps.filter(top).forEach(renderStep);
        if(!r.steps.some(s=>s.section==='condition'))stepNode('Bedingungen','Keine Bedingung belegt');
        stepNode(script?'Skript':'Automation',r.name);
        for(const s of r.steps)if(!top(s)&&s.section!=='trigger')renderStep(s);
        if(!r.steps.some(s=>s.section==='action'))stepNode('Ziel','Keine eindeutige Aktion belegt');
        if(r.limitations?.length)detail.append(node('p','Teilweise aufgelöst. Vorlagen, indirekte Aufrufe und Abläufe sind keine bestätigte Wirkung.'));
        detail.append(node('small',`${r.rule} · Definition ${r.definition_fingerprint.slice(0,12)}`));
        if(target)detail.querySelector('.ps-logic-highlight')?.focus();
      }
      for(const r of rules.values()){
        const b=button(r.name,()=>ruleView(r));b.dataset.rule=r.rule;b.append(node('small',state(r)));list.append(b);tabs.set(r.rule,b)
      }
      for(const h of helpers.values()){
        const b=button(title(h),()=>helperView(h));b.dataset.helper=h.id;b.append(node('small',`${value(h)} · ${h.uses.length} ${h.uses.length===1?'Verwendung':'Verwendungen'}${h.reference_only?' · Template':''}`));helperList.append(b);tabs.set(h.id,b)
      }
      const routineStatus=node('p','');routineStatus.setAttribute('role','status');
      const routineReceipts=node('div','');
      const routine=button('Neue Routinen prüfen',async()=>{
        routineReceipts.replaceChildren();
        routine.disabled=true;routineStatus.textContent='Geprüfte Beobachtungen werden gelesen …';
        try{
          const query=new URLSearchParams({zone:z.anchor_id});
          const response=await fetch('api/v1/habitus-routine-review?'+query,
            {cache:'no-store',redirect:'error',signal:AbortSignal.timeout(32000)});
          if(!response.ok)throw Error(response.status);
          const review=await response.json();
          if(!routine.isConnected||review.execution_allowed!==false)return;
          const items=(review.reviews||[]).filter(row=>row.status==='reviewable');
          for(const row of (review.reviews||[]).filter(row=>row.feedback)){
            let feedback=row.feedback;
            const receipt=node('section','');
            const title=node('p','');
            const decisions={accepted:'Angenommen',rejected:'Abgelehnt',later:'Zurückgestellt',unset:'Offen'};
            receipt.append(title);
            function draw(){
              title.textContent=lookup(row.output_id)+' · '+decisions[feedback.decision]+' · Keine Automation geändert.';
              for(const [decision,label] of Object.entries({accepted:'Annehmen',rejected:'Ablehnen',later:'Später',unset:'Rückmeldung zurücknehmen'})){
                if(decision===feedback.decision || (row.status!=='reviewable' && decision!=='unset'))continue;
                const action=button(label,async()=>{
                  for(const child of receipt.querySelectorAll('button'))child.disabled=true;
                  try{
                    const saved=await fetch('api/v1/habitus-routine-review?'+query,{method:'POST',cache:'no-store',
                      redirect:'error',headers:{'Content-Type':'application/json','X-PilotSuite-Intent':'routine-feedback'},
                      body:JSON.stringify({candidate:feedback.candidate,revision:feedback.revision,decision})});
                    const body=await saved.json();
                    if(!saved.ok || !body.feedback || body.execution_allowed!==false)throw Error();
                    if(!receipt.isConnected)return;
                    feedback=body.feedback;
                    receipt.replaceChildren(title);draw();
                  }catch{title.textContent='Rückmeldung nicht bestätigt. Bitte Vorschläge erneut lesen.';}
                });
                receipt.append(action);
              }
            }
            draw();routineReceipts.append(receipt);
          }
          routineStatus.textContent=items.length?items.map(row=>{
            const phase={morning:'Morgen',midday:'Mittag',afternoon:'Nachmittag',evening:'Abend',night:'Nacht'}[row.period]||'Tagesphase';
            return phase+' · '+lookup(row.input_id)+' → '+lookup(row.output_id)+': '+row.question+' '+row.cohorts.earlier.manual_on+' frühere und '+row.cohorts.later.manual_on+' spätere bestätigte Tage.';
          }).join(' '):(review.status==='disabled'?'Keine geprüfte Datenquelle eingerichtet.':'Kein ausreichend belegter neuer Vorschlag.');
        }catch{routineStatus.textContent='Belegstand nicht bestätigt.'}
        finally{routine.disabled=false}
      });
      body.append(routine,routineStatus,routineReceipts);
      body.append(node('h6','Regeln und Skripte'),list);
      if(!rules.size)body.append(node('p','Keine direkt zugeordnete Regel bestätigt. Eine gemeinsame Bereichslage reicht nicht aus.'));
      if(helpers.size)body.append(node('h6','Helfer und Einstellungen'),helperList);
      if(shared)info.append(node('strong',`Variable Dauer · Basis ${shared.value} min`),node('small','Die Regel verarbeitet zusätzlich Impulse. Laufdauer unbekannt.'));
      if(timer.timer)info.append(node('span','Restzeit beim Abruf: '+(Number.isSafeInteger(timer.remaining_seconds)?timer.remaining_seconds+' s':timer.state==='idle'?'inaktiv':'unbekannt')));
      if(info.childNodes.length)body.append(info);
      if(config.entries?.length||timer.timer){const preview=button('Vorschauen öffnen',()=>{
        select('preview');const content=window.PilotSuiteLightDependencies.render({light_configuration:config});detail.append(content);detail.querySelector('details').open=true;
      });body.append(preview)}
      if(rules.size){body.append(detail);ruleView(d.rules[0],false)}
      if(d.rules.some(r=>r.status!=='current'))body.append(node('p','Einzelne Definitionen fehlen. Die Verwendungen sind unvollständig.'));
    }
    load();return ()=>controller?.abort();
  }  return {render,control,reason};
})();
