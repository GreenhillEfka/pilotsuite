// The only saved schedule lives in Home Assistant. Input changes discard the preview.
import {exchange} from './ha-actions.mjs';
import {helperRoles} from './ha-zone-data.mjs';

export function ruleChoices(zone){
  const targets=[],sensors=[];
  const members=zone.input.scopeAliasInput.preparation.registry_member_links;
  for(const row of zone.input.deviceContent.entity_metadata){
    const {entity_id:eid,label,domain}=row;
    const name=label===eid?eid:label+' · '+eid;
    if(domain==='scene')targets.push({name:'Szene aktivieren · '+name,target:eid,action:'scene.turn_on'});
    if(domain==='script'){
      const role=row===zone.endScript?'Zonenabschluss':'Skript starten';
      targets.push({name:role+' · '+name,target:eid,action:'script.turn_on'});
    }
    if(domain==='light')for(const [verb,id] of [['Licht an','turn_on'],['Licht aus','turn_off']])
      targets.push({name:verb+' · '+name,target:eid,action:'light.'+id});
    if(domain==='sensor'&&row.device_class==='illuminance'){
      const source=members.find(m=>m.entity_id===eid)?.stock_member;
      if(source?.unit==='lx')sensors.push({name,eid});
      else if(['unknown','unavailable'].includes(source?.state)&&zone.unreportedLux?.has(eid))
        sensors.push({name:name+' · Messwert fehlt',eid});
    }
  }
  return {targets,sensors};
}

// A matching unit offers a choice, never a binding. Unknown reports do not prove absence.
export function helperAvailability(zone,role,rule=null,choices=ruleHelperChoices(zone)){
  if(!Object.hasOwn(helperRoles,role))return 'uncertain';
  const scope=zone.scope;
  if(rule){
    const p=rule.program;
    if(!zone.programs.includes(p)||p.row!==rule.row||rule.row.snapshot_id!==scope.snapshot_id||
       !p.graph||p.graph.rule_revision!==rule.revision||p.graph.rule_id!==rule.id)return 'uncertain';
    if(p.parameters.some(field=>field.role===role&&field.helper))return 'bound';
    if(rule.partial||!p.parameters.some(field=>field.role===role))return 'uncertain';
  }
  if(choices[role].size)return 'present';
  const unresolved={duration:['nachlauf','maximalnachlauf'],threshold:['lux_grenze_entitaet']};
  if(zone.incomplete||zone.hintsIncomplete||
     zone.helperHints?.some(h=>unresolved[role]?.includes(h.role)))return 'uncertain';
  const rows=zone.input.deviceContent.entity_metadata;
  const links=zone.input.scopeAliasInput.preparation.registry_member_links;
  for(const row of rows){
    if(row.domain!=='input_number')continue;
    const link=links.find(r=>r.member_id===row.member_id&&r.entity_id===row.entity_id);
    const v=link?.stock_member;
    if(!v?.unit||v.unit===helperRoles[role][0])return 'uncertain';
  }
  return 'offer';
}


export function ruleHelperChoices(zone){
  const options={duration:new Map(),threshold:new Map(),brightness:new Map()};
  const links=zone.input.scopeAliasInput.preparation.registry_member_links;
  const rows=zone.input.deviceContent.entity_metadata;
  for(const row of rows){
    if(row.domain!=='input_number'||row.snapshot_id!==zone.scope.snapshot_id||
       !/^input_number\.[a-z0-9_]+$/.test(row.entity_id)||!row.member_id)continue;
    const matches=links.filter(link=>link.entity_id===row.entity_id&&link.member_id===row.member_id);
    const v=matches.length===1?matches[0].stock_member:null;
    if(!Number.isSafeInteger(v?.numeric)||typeof v.state!=='string'||!v.state.trim()||
       Number(v.state)!==v.numeric)continue;
    for(const [role,[unit,min,max]] of Object.entries(helperRoles)){
      if(v.unit!==unit||v.numeric<min||v.numeric>max)continue;
      options[role].set(row.entity_id,{value:v.numeric,
        text:row.label+' · '+v.numeric+' '+unit+' · '+row.entity_id});
    }
  }
  return options;
}

function presenceGroups(zone){
  const links=zone.input.scopeAliasInput.preparation.registry_member_links;
  return [...(zone.aggregates??[])].filter(([r,a])=>r.domain==='binary_sensor'&&r.snapshot_id===zone.scope.snapshot_id&&
    a.kind==='presence'&&a.total>=2&&a.reported===a.total&&zone.input.deviceContent.entity_metadata.includes(r)&&
    links.some(l=>l.member_id===r.member_id&&l.entity_id===r.entity_id&&['on','off'].includes(l.stock_member?.state)))
    .map(([r])=>r);
}
const clockValue=s=>typeof s==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);
export function ruleInput(zone,ref,selection){
  const {targets,sensors}=ruleChoices(zone);
  const target=targets.find(t=>t.target===selection.target&&t.action===selection.action);
  const {when,lux}=selection;
  let {minutes,below}=selection;
  const helpers={};
  if(Object.hasOwn(selection,'helpers')){
    const picked=selection.helpers,options=ruleHelperChoices(zone);
    if(!picked||Array.isArray(picked)||typeof picked!=='object'||!Object.keys(picked).length)throw Error('invalid');
    for(const [role,eid] of Object.entries(picked)){
      if(!Object.hasOwn(options,role)||!options[role].has(eid)||role==='threshold'&&!lux||
         role==='brightness'&&target?.action!=='light.turn_on')throw Error('invalid');
      if(role==='duration')minutes=options[role].get(eid).value;
      if(role==='threshold')below=options[role].get(eid).value;
      helpers[role]=eid;
    }
  }
  if(!target||!['entered','left'].includes(when)||!Number.isInteger(minutes)||minutes<0||minutes>1440||
    (lux!==null&&(!sensors.some(s=>s.eid===lux)||!Number.isInteger(below)||below<1||below>200000)))throw Error('invalid');
  const opts={};
  if(Object.hasOwn(selection,'time_window')){
    const w=selection.time_window;
    if(!w||Object.keys(w).length!==2||!clockValue(w.after)||!clockValue(w.before)||w.after===w.before)throw Error('invalid');
    opts.time_window={after:w.after,before:w.before};
  }
  if(Object.hasOwn(selection,'music_script')){
    const s=selection.music_script;
    if(when!=='entered'||target.action!=='light.turn_on'||!targets.some(t=>t.target===s&&t.action==='script.turn_on'))throw Error('invalid');
    opts.music_script=s;
  }
  if(Object.hasOwn(selection,'presence_source')){
    if(!presenceGroups(zone).some(row=>row.entity_id===selection.presence_source))throw Error('invalid');
    opts.presence_source=selection.presence_source;
  }
  return {...opts,zone_id:zone.scope.zone_id,label_id:zone.scope.tag,ref,when,minutes,
    target:target.target,action:target.action,lux,below:lux===null?null:below,
    ...(Object.keys(helpers).length?{helpers}:{})};
}

function ruleHint(zone,{when,action,minutes,presence_source,target,music_script}){
  const end=zone.endScript;
  if(end&&zone.input.deviceContent.entity_metadata.includes(end)){
    if(music_script===end.entity_id)
      return ' Achtung, der Zonenabschluss läuft laut Entwurf parallel zum Licht. Er kann das Licht wieder ausschalten. Skript in HA prüfen.';
    if(action==='script.turn_on'&&target===end.entity_id)
      return ' Ziel ist der Zonenabschluss. Prüfe vor der Übernahme, welche Geräte das Skript betrifft.';
  }
  if(when!=='left'||action!=='light.turn_off'||minutes<=0)return '';
  const source=presence_source?'die Sammelpräsenz '+presence_source:'der Zonenanker '+zone.scope.anchor;
  return ' Erneutes Einschalten des Lichts unterbricht den Nachlauf nicht. Meldet '+source+
    ' weiter keine Präsenz und sind alle Bedingungen erfüllt, kann die Regel das Licht trotzdem ausschalten.';
}

// Use the sample's local clock at condition evaluation, after the trigger delay.
export function ruleWalk(zone,fields,sample){
  const stages=['pending','pending','pending','pending'];
  const stop=(index,status,mode='unknown')=>{stages[index]=mode;return {status,stages};};
  try{fields=ruleInput(zone,null,fields);}catch{return stop(0,'unknown');}
  if(fields.time_window)stages.push('pending');
  if(!['entered','left','unchanged'].includes(sample?.transition))return stop(0,'unknown');
  if(sample.transition!==fields.when)return stop(0,'different','stop');
  stages[0]='ok';
  if(!Number.isFinite(sample.elapsed)||sample.elapsed<0)return stop(1,'unknown');
  if(sample.elapsed<fields.minutes)return stop(1,'waiting','wait');
  stages[1]='ok';
  if(fields.lux!==null){
    if(!Number.isFinite(sample.light)||sample.light<0)return stop(2,'unknown');
    if(sample.light>=fields.below)return stop(2,'blocked','stop');
  }
  stages[2]=fields.lux===null?'skipped':'ok';
  if(fields.time_window){
    const {after,before}=fields.time_window,t=sample.time;
    if(!clockValue(t))return stop(3,'unknown');
    if(!(after<before?t>=after&&t<before:t>=after||t<before))return stop(3,'outside','stop');
    stages[3]='ok';
  }
  return stop(stages.length-1,'would_run','example');
}

export function simulateRule(zone,fields,sample){
  return ruleWalk(zone,fields,sample).status;
}

// Current HA runs are separate from start events, enabled state and outcomes.
export function windowRuns(programs,rows,elapsed){
  const runs=new Map(),seen=new Set();
  if(!Array.isArray(rows)||!Number.isFinite(elapsed)||elapsed<0||elapsed>=35000)return runs;
  const local=new Map(programs.filter(p=>p.row.domain==='automation'&&(p.hasGraph||p.startRevision))
    .map(p=>[p.row.entity_id,p.revision??p.startRevision]));
  for(const item of rows){
    const id=item?.entity_id;
    if(seen.has(id)){runs.delete(id);continue;}
    seen.add(id);
    if(!local.has(id)||typeof item?.revision!=='string'||!/^[a-f0-9]{64}$/.test(item.revision)||
       local.get(id)!==item.revision||!Number.isSafeInteger(item.current)||item.current<=0)continue;
    runs.set(id,{revision:item.revision,current:item.current,remaining:35000-elapsed,
      text:'Laufend laut HA · '+item.current+(item.current===1?' Lauf':' Läufe · ggf. inklusive Warteschlange')});
  }
  return runs;
}

export function windowStarts(programs,rows,elapsed){
  const starts=new Map(),seen=new Set();
  if(!Array.isArray(rows)||!Number.isFinite(elapsed)||elapsed<0)return starts;
  const local=new Map(programs.filter(p=>p.row.domain==='automation'&&(p.hasGraph||p.startRevision))
    .map(p=>[p.row.entity_id,p.revision??p.startRevision]));
  for(const item of rows){
    const id=item?.entity_id;
    if(seen.has(id)){starts.delete(id);continue;}
    seen.add(id);
    if(!local.has(id)||!/^([a-f0-9]{64})$/.test(item.revision)||local.get(id)!==item.revision||
       !Number.isSafeInteger(item.started_ms)||item.started_ms<=0||!Number.isFinite(new Date(item.started_ms).getTime())||
       !Number.isSafeInteger(item.age_ms)||item.age_ms<0||item.age_ms+elapsed>=20000)continue;
    starts.set(id,{remaining:20000-item.age_ms-elapsed,started:item.started_ms,revision:item.revision});
  }
  return starts;
}
// A single in-document return from the helper editor. Labels and option
// indexes cannot identify a device or a rule across the snapshot refresh.
function draftMember(zone,id){
  const rows=zone.input.deviceContent.entity_metadata.filter(row=>row.entity_id===id);
  const links=zone.input.scopeAliasInput.preparation.registry_member_links.filter(link=>link.entity_id===id);
  const row=rows[0],link=links[0];
  if(rows.length!==1||links.length!==1||row.snapshot_id!==zone.scope.snapshot_id||
     !/^registry:[a-f0-9]{32}$/.test(row.member_id)||row.member_id!==link.member_id||
     row.member_id!=='registry:'+link.registry_row?.id||link.registry_row.entity_id!==id||
     !link.registry_row.labels?.includes(zone.scope.tag))return null;
  return row;
}
function draftKey(zone,view,data){
  const {zone_id,tag,anchor}=zone.scope;
  const root=zone.input.scopeAliasInput.preparation.anchor_registry_row;
  if(!/^[a-f0-9]{64}$/.test(view.draft_scope)||!root||root.entity_id!==anchor||
     zone_id!=='ha-zone-'+root.id||!root.labels?.includes(tag))return null;
  const members=[data.target,data.lux,data.presence_source,data.music_script,data.edit?.entity_id,
    ...Object.values(data.helpers??{})].filter(Boolean).map(id=>draftMember(zone,id));
  if(!members.every(Boolean))return null;
  return JSON.stringify([view.draft_scope,zone_id,tag,anchor,members.map(r=>[r.member_id,r.device_id])]);
}

export function bindRules(doc,zone,view,current,actions,visit,refresh,ask=exchange,labels){
  const panel=doc.getElementById?.('ps-rules');
  if(!panel)return;
  panel.open=false;panel.hidden=false;panel.textContent='';
  const el=(parent,tag,text='')=>{
    const n=doc.createElement(tag);n.textContent=text;parent.append(n);return n;
  };
  const button=(parent,text,fn)=>{
    const b=el(parent,'button',text);b.type='button';b.onclick=fn;return b;
  };
  const rules=zone.programs.filter(p=>p.row.domain==='automation');
  const owned=rules.filter(p=>p.managed),prior=rules.filter(p=>!p.managed);
  const ruleName=row=>labels?.get(row.member_id)??row.label;
  el(panel,'summary','Eigene Regeln · '+zone.title+' · '+owned.length);
  const list=el(panel,'div');list.className='ps-tools';
  for(const item of owned){
    const {row}=item;
    button(list,ruleName(row),()=>{if(current())visit(row);});
    const live=zone.input.scopeAliasInput.preparation.registry_member_links.find(r=>r.member_id===row.member_id)?.stock_member;
    if(actions&&['on','off'].includes(live?.state)){
      const on=live.state==='on';
      button(list,(on?'Deaktivieren':'Aktivieren')+' prüfen · '+ruleName(row),
        e=>{if(current())actions.openEntity(row,current,e.currentTarget,on?'automation.turn_off':'automation.turn_on');});
    }
  }
  if(prior.length){
    const old=el(panel,'details');
    el(old,'summary','Altbestand und extern geänderte Regeln · '+prior.length);
    const links=el(old,'div');links.className='ps-tools';
    for(const {row} of prior)button(links,row.label+' · '+row.entity_id,()=>{if(current())visit(row);});
  }
  const title=el(panel,'h2','Neue HA-Automation');title.tabIndex=-1;
  const {targets,sensors}=ruleChoices(zone);
  if(!targets.length){el(panel,'p','Diese Zone hat kein direkt zugeordnetes Licht, Skript oder Szenenziel.');return;}
  const fields=el(panel,'fieldset');
  const group=text=>{
    const box=el(fields,'fieldset');el(box,'legend',text);return box;
  };
  const presence=group('Präsenz & Dauer'),conditions=group('Helligkeit & Zeit'),effect=group('Aktion & Medien');
  const select=(parent,name,rows)=>{
    const c=el(el(parent,'label',name),'select');
    for(const [key,title] of rows)el(c,'option',title).value=key;
    return c;
  };
  const number=(parent,name,min,max,value)=>{
    const c=el(el(parent,'label',name),'input');c.type='number';c.min=min;c.max=max;c.value=value;return c;
  };
  const when=select(presence,'Auslöser',[['entered','Präsenz beginnt · Aus → Ein'],['left','Präsenz endet · Ein → Aus']]);
  const groups=presenceGroups(zone);
  const trigger=groups.length?select(presence,'Präsenzquelle',[
    ['','Zonenanker · '+zone.scope.anchor],...groups.map(r=>[r.entity_id,'Sammelsensor · '+r.label+' · '+r.entity_id])]):null;
  if(!trigger)el(presence,'small',zone.scope.anchor);
  const minutes=number(presence,'Zustand bleibt bestehen (Minuten, 0 für sofort)',0,1440,0);
  const target=select(effect,'Ziel und Aktion',[['','Bitte auswählen'],...targets.map((x,i)=>[String(i),x.name])]);
  const lux=select(conditions,'Helligkeit',[['','Ohne Lux-Bedingung'],...sensors.map(s=>[s.eid,s.name])]);
  const below=number(conditions,'Nur unter diesem Luxwert',1,200000,30);below.parentElement.hidden=true;
  let choices=ruleHelperChoices(zone);
  const controls={};
  const sections={duration:presence,threshold:conditions,brightness:effect};
  function addPicker(role,options){
    const caption=helperRoles[role][3]+' · Quelle';
    const fallback=role==='brightness'?'Ohne Helligkeitsvorgabe':'Fester Wert';
    const pick=select(sections[role],caption,[['',fallback],...Array.from(options,([id,o])=>[id,o.text])]);
    pick.dataset.ruleHelper=role;
    controls[role]=pick;
  }
  for(const [role,options] of Object.entries(choices))if(options.size)addPicker(role,options);
  if(Object.keys(controls).length)
    el(fields,'small','Ein verknüpfter Zahlenhelfer liefert den Wert bei der Ausführung in Home Assistant. Die Simulation nutzt die aktuelle Meldung.');
  function clock(parent,label){
    const c=el(el(parent,'label',label),'input');c.type='time';c.step=60;c.value='';return c;
  }
  const after=clock(conditions,'Tageszeit · ab (optional)'),before=clock(conditions,'Bis (ausschließlich)');
  el(conditions,'small','HA-Ortszeit nach der Wartezeit. Für den ganzen Tag beide Felder leer lassen. Über Mitternacht z. B. 22:00 bis 06:00.');
  const scripts=targets.filter(t=>t.action==='script.turn_on');
  const music=scripts.length?select(effect,'Parallel zum Einschalten des Lichts',[
    ['','Kein zusätzliches Skript'],...scripts.map(t=>[t.target,t.name])]):null;
  const scriptInfo=el(effect,'small','Wähle z. B. dein SoundCloud-Skript. Prüfe seine Ziele in HA. Beide Zweige starten unabhängig voneinander.');
  const musicContext=el(effect,'small');
  const describe=(r,role,fallback='')=>{
    const id=r.helpers?.[role],option=choices[role].get(id);
    return id?option?.text??id+' · Wert offen':fallback;
  };
  let requestHelper=null;
  const offers=el(fields,'div');offers.className='ps-z-actions';
  const hints=[];
  const caption=el(offers,'small','Nach der Helferanlage lädt die Zone neu. Nur ein vollständiger, eindeutig zugeordneter Entwurf kann hier fortgesetzt werden.');
  function updateOffers(){
    let shown=0;
    for(const {hint,role} of hints){
      hint.hidden=!requestHelper||role==='threshold'&&!lux.value||
        role==='brightness'&&targets[target.value]?.action!=='light.turn_on';
      if(!hint.hidden)shown++;
    }
    caption.hidden=offers.hidden=shown===0;
  }
  const existing=el(panel,'div');existing.className='ps-rule-existing';
  const byMember=new Map(zone.input.scopeAliasInput.preparation.registry_member_links.map(link=>[link.member_id,link.stock_member]));
  // The zone view already qualifies the reverse scene memberships. Never
  // expand an indirect reference into another target or synthetic graph edge.
  let localLamps=[],controllers=[];
  function onModules(entries,routes=[]){
    localLamps=entries;
    // This is a reference for comparison, never a new executable target.
    // A controller call with HA parameters is not a bare script.turn_on.
    controllers=[...new Set(routes.filter(r=>r.to==='soundcloud'&&r.mediaVia==='controller').map(r=>r.program))];
    compareTarget();
  }
  function compareTarget(){
    existing.textContent='';existing.hidden=true;
    musicContext.textContent='';musicContext.hidden=true;
    const selected=targets[target.value]?.target;
    if(!selected)return;
    const parallel=music&&!music.parentElement.hidden&&scripts.some(s=>s.target===music.value)?music.value:null;
    if(when.value==='entered'&&targets[target.value]?.action==='light.turn_on'&&controllers.length){
      musicContext.hidden=false;
      const references=controllers.map(r=>{
        const state=byMember.get(r.row.member_id)?.state;
        return r.row.entity_id+' ('+(state==='on'?'aktiviert':state==='off'?'deaktiviert':'Status offen')+')';
      });
      musicContext.textContent='Zentrale SoundCloud-Steuerung in dieser Zone: '+references.join(', ')+
        '. Bestehende Automationen bleiben getrennt.'+(parallel?' Zusätzlichen Skriptstart auf Doppelsteuerung prüfen.':
          ' Kein zusätzliches Musikskript im Entwurf.');
    }
    const lightRef=parallel?' · Licht '+selected:'';
    const scenes=localLamps.find(e=>e.row.entity_id===selected)?.scenes??[];
    const related=[];
    for(const rule of rules){
      if(rule===editing)continue;
      const main=rule.references?.some(r=>r.entity_id===selected);
      const extra=parallel&&rule.references?.some(r=>r.entity_id===parallel);
      const via=scenes.filter(s=>s.rules.includes(rule.row)&&rule.references.includes(s.row))
        .map(s=>s.row.entity_id+(s.partial?' (Ausschnitt)':''));
      if(!main&&!extra&&!via.length)continue;
      const state=byMember.get(rule.row.member_id)?.state;
      related.push((rule.managed?'PilotSuite':'HA-Bestand')+' · '+rule.row.entity_id+' · '+
        (state==='on'?'aktiviert':state==='off'?'deaktiviert':'Status offen')+
        (main?lightRef:'')+(via.length?' · '+(main?'auch ':'')+'über Szene · '+via.join(', '):'')+
        (extra?' · Paralleles Skript '+parallel:''));
    }
    for(const hint of zone.hints??[])if(hint.lights.some(r=>r.entity_id===selected))
      related.push('Zonenzuordnung prüfen · '+hint.entity_id+' · '+(hint.state==='on'?'aktiviert':'deaktiviert')+lightRef);
    const partial=zone.hintsIncomplete||zone.anchorReview||zone.incomplete||rules.some(r=>r.partial)||
      zone.programs.some(p=>p.row.domain==='scene'&&p.partial);
    if(!related.length&&!partial)return;
    existing.hidden=false;
    if(related.length){
      el(existing,'strong',parallel?'Vorhandene Bezüge im Entwurf':'Vorhandene Bezüge zu '+selected);
      const list=el(existing,'ul');
      for(const text of related)el(list,'li',text);
      el(existing,'small','Prüfe zuerst die vorhandenen Regelpfade und Helfer. Der Bezug allein belegt keine Schaltung.');
    }
    if(partial)el(existing,'small',zone.anchorReview?
      'Vergleich unvollständig. Die vertiefte Labelprüfung unter Verwalten kann weitere Zonenbezüge zeigen.':
      'Vergleich unvollständig. Weitere Regeln oder Szenen sind möglich.');
  }
  const note=el(panel,'p');note.setAttribute('role','status');
  const pre=el(panel,'pre');
  const confirmed=el(panel,'label');
  const consent=el(confirmed,'span');
  const accept=el(confirmed,'input');accept.type='checkbox';
  const notice=doc.getElementById('ps-rule-receipt');
  const bar=el(panel,'div');bar.className='ps-tools';
  let ticket=null,seq=0,saving=false;
  const check=button(bar,'Regel prüfen',review),save=button(bar,'In HA anlegen und aktivieren',create);
  let editing=null,source=null,dirty=false;
  const session=el(panel,'div');session.className='ps-rule-sim';
  const head=el(session,'div');head.className='ps-tools';
  const back=button(head,'Zurück zur Auswahl',()=>{
    if(!current()||!source?.isConnected)return;
    source.focus();source.scrollIntoView({block:'center'});
  });
  const reset=button(head,'Neuer Entwurf',()=>open(null,null));
  back.hidden=reset.hidden=true;
  const intro=el(session,'p');
  const sim=el(session,'details');
  el(sim,'summary','Simulation · ohne Schalten');
  el(sim,'p','Wähle ein Beispiel für die ausgewählte Zone. Es wird keine Meldung erzeugt und nichts gespeichert.');
  const sample=el(sim,'fieldset');
  const transition=el(el(sample,'label','Beispiel für Präsenz'),'select');
  for(const [key,text] of [['entered','Aus → Ein'],['left','Ein → Aus'],['unchanged','Unverändert'],['unknown','Unbekannt']]){
    el(transition,'option',text).value=key;
  }
  const elapsed=number(sample,'Dauer des Zustands in Minuten',0,1440,0);
  const reading=number(sample,'Helligkeit im Beispiel (lx)',0,10000000,'');reading.step='any';
  const sampleTime=clock(sample,'Beispiel · HA-Ortszeit bei Prüfung');
  const trail=el(sim,'ol');trail.className='ps-rule-walk';trail.hidden=true;
  let projection=null;
  function clearWalk(){
    trail.hidden=true;trail.textContent='';
    verdict.textContent='';
    if(verdict.dataset)delete verdict.dataset.outcome;
    projection?.(null);
  }
  const verdict=el(sim,'output');verdict.setAttribute('aria-live','polite');
  const simulate=button(sim,'Beispiel durchspielen',()=>{
    if(saving||!current())return;
    invalidate();
    let data;
    try{data=input();}catch{verdict.textContent='Wähle zuerst ein gültiges Ziel und prüfe die Eingaben.';return;}
    const {status:result,stages}=ruleWalk(zone,data,{transition:transition.value,elapsed:elapsed.valueAsNumber,light:reading.valueAsNumber,time:sampleTime.value});
    const states={stop:'Stopp',ok:'Erfüllt',skipped:'Ohne Bedingung',wait:'Wartet',unknown:'Angabe fehlt',
      example:'Würde anfordern',pending:'Nicht erreicht'};
    const labels=[data.when==='entered'?'Präsenz beginnt':'Präsenz endet',
      data.minutes?data.minutes+' Min. am Stück':'Sofort',data.lux?'Unter '+data.below+' lx':'Helligkeit',
      targets[target.value].name];
    if(data.presence_source)labels[0]+=' · '+data.presence_source;
    if(data.music_script)labels[3]+=' · parallel '+data.music_script;
    if(data.time_window)labels.splice(3,0,'HA-Ortszeit · '+data.time_window.after+' bis vor '+data.time_window.before);
    for(const [role,index] of [['duration',1],['threshold',2],['brightness',labels.length-1]]){
      if(data.helpers?.[role])labels[index]+=' · '+describe(data,role);
    }
    for(const [index,stage] of stages.entries()){
      const row=el(trail,'li');
      row.dataset.step=stage;
      el(row,'strong',labels[index]);el(row,'span',states[stage]);
    }
    trail.hidden=false;
    const message={unknown:'Nicht beurteilbar. Eine Angabe fehlt oder ist unklar.',
      different:'Kein passender Wechsel der Präsenz.',
      waiting:'Noch '+(data.minutes-elapsed.valueAsNumber)+' Min. bis zur Prüfung der Bedingungen.',
      blocked:'Die Helligkeit muss unter '+data.below+' lx liegen. Gleichheit reicht nicht.',
      outside:'Die Beispielzeit liegt außerhalb des eingestellten Zeitfensters.',
      would_run:data.music_script?'Licht und Skript würden parallel angefordert. Die Wirkung bleibt offen.':
        'Der Ablauf würde die Aktion anfordern. Die Gerätewirkung bleibt offen.'};
    if(verdict.dataset)verdict.dataset.outcome=result;
    if(editing)projection?.({item:editing,data,result,message:message[result]});
    verdict.textContent='Simulation · '+zone.title+' · '+targets[target.value].name+' — '+message[result]+
      ' Keine Aktion ausgeführt. Aktivierung und laufende Automationen sind im Beispiel nicht berücksichtigt.'+ruleHint(zone,data);
  });
  simulate.className='ps-simulate';
  sample.oninput=sample.onchange=clearWalk;
  if(panel.insertBefore)panel.insertBefore(session,note);
  function canEdit(item){
    const r=item?.recipe;
    return !!r&&owned.includes(item)&&targets.some(t=>t.target===r.target&&t.action===r.action)&&
      (!r.lux||sensors.some(s=>s.eid===r.lux))&&
      (!r.presence_source||groups.some(g=>g.entity_id===r.presence_source))&&
      (!r.music_script||scripts.some(s=>s.target===r.music_script))&&
      Object.entries(r.helpers??{}).every(([role,eid])=>choices[role]?.has(eid));
  }
  const selections=new Map();
  function showOption(pick,key){
    if(!pick)return;
    const previous=selections.get(pick);
    if(previous?.key!==key){
      const values=previous?.values??new Map();
      if(previous?.key)values.set(previous.key,pick.value);
      if(!key)pick.value='';
      else if(previous?.key||values.has(key))pick.value=values.get(key)??'';
      selections.set(pick,{key,values});
    }
    pick.parentElement.hidden=!key;
  }
  let returnButton=null,returnHint=null;
  function open(item,origin,preset=null,resumed=null){
    if(saving||!current()||item&&!canEdit(item))return false;
    if(item&&editing===item&&dirty){
      source=origin;panel.open=true;title.focus?.();title.scrollIntoView?.({block:'start'});return true;
    }
    const r=resumed??item?.recipe;
    const idx=targets.findIndex(t=>t.target===(r?.target??preset)&&(!r||t.action===r.action));
    if(dirty&&!(doc.defaultView?.confirm?.('Den ungespeicherten Entwurf verwerfen?')))return false;
    editing=item;source=origin;
    selections.clear();
    panel.open=true;dirty=!!resumed;
    title.textContent=item?'Regel anpassen · '+ruleName(item.row):'Neue HA-Automation';
    intro.textContent=item?'Diese eigene Regel behält Zone, Wechsel und Ziel. Dauer, Helligkeit und Lichtaktion kannst du ändern.':
      'Lege den Wechsel, die Wartezeit und das Ziel fest. Die Helligkeitsgrenze ist optional.';
    back.hidden=!origin;reset.hidden=!item;
    when.value=transition.value=r?.when??'entered';when.disabled=!!item;
    if(trigger){trigger.value=r?.presence_source??'';trigger.disabled=!!item;}
    if(music)music.value=r?.music_script??'';
    after.value=r?.time_window?.after??'';before.value=r?.time_window?.before??'';sampleTime.value='';
    for(const [role,pick] of Object.entries(controls))pick.value=r?.helpers?.[role]??'';
    minutes.value=elapsed.value=choices.duration.get(r?.helpers?.duration)?.value??r?.minutes??0;
    target.value=idx<0?'':String(idx);
    for(const opt of target.children)opt.disabled=!!item&&targets[opt.value]?.target!==r.target;
    lux.value=r?.lux??'';below.value=choices.threshold.get(r?.helpers?.threshold)?.value??r?.below??30;reading.value='';
    sim.open=true;invalidate();title.focus?.();title.scrollIntoView?.({block:'start'});
    return true;
  }
  for(const item of owned)if(canEdit(item))
    button(list,'Anpassen und simulieren · '+ruleName(item.row),e=>open(item,e.currentTarget));
  // Read only from the accepted local bindings. Keep the actual select and
  // option objects so an unavailable helper never becomes a fixed value.
  const helperIds=new Map(zone.input.deviceContent.entity_metadata
    .filter(row=>row.domain==='input_number'&&row.snapshot_id===zone.scope.snapshot_id)
    .map(row=>[row.member_id,row.entity_id]));
  function readings(changes){
    if(!current()||!panel.isConnected||!helperIds.size)return;
    const changed=new Set();
    for(const member of changes.keys())if(helperIds.has(member))changed.add(helperIds.get(member));
    if(!changed.size)return;
    const next=ruleHelperChoices(zone);
    // A fresh timestamp alone does not invalidate a matching simulation.
    for(const id of changed)if(Object.keys(next).every(role=>
      choices[role].get(id)?.value===next[role].get(id)?.value))changed.delete(id);
    if(!changed.size)return;
    choices=next;
    let affected=false;
    for(const [role,options] of Object.entries(choices)){
      if(!controls[role]&&options.size){
        addPicker(role,options);
        if(role==='threshold')showOption(controls[role],lux.value||null);
        if(role==='brightness')showOption(controls[role],
          targets[target.value]?.action==='light.turn_on'?targets[target.value].target:null);
      }
      const pick=controls[role];
      if(!pick)continue;
      if((!pick.parentElement.hidden&&changed.has(pick.value))||
         changed.has(editing?.recipe?.helpers?.[role]))affected=true;
      for(const id of changed){
        const choice=options.get(id);
        let option=Array.from(pick.children).find(o=>o.value===id);
        if(!option&&!choice)continue;
        if(!option){option=el(pick,'option');option.value=id;}
        option.textContent=choice?.text??id+' · Wert offen';
        option.disabled=!choice;
      }
    }
    if(!affected||saving)return;
    invalidate();
    note.textContent='Helfermeldung geändert. Der Entwurf bleibt erhalten. Bitte die Regel erneut prüfen.';
  }
  function invalidate(){
    if(saving)return;
    ++seq;ticket=null;accept.checked=false;confirmed.hidden=save.hidden=true;
    clearWalk();reading.parentElement.hidden=!lux.value;
    sampleTime.parentElement.hidden=!after.value&&!before.value;
    if(sampleTime.parentElement.hidden)sampleTime.value='';
    const light=targets[target.value]?.action==='light.turn_on'?targets[target.value].target:null;
    const parallel=when.value==='entered'?light:null;
    scriptInfo.hidden=!music||!parallel||controllers.length>0;
    showOption(music,parallel);
    showOption(controls.threshold,lux.value||null);
    showOption(controls.brightness,light);
    // A close event from the previous details pane may arrive after mounting.
    if(returnButton&&(dirty||editing||panel.open))returnHint.hidden=returnButton.hidden=true;
    minutes.parentElement.hidden=!!controls.duration?.value;
    below.parentElement.hidden=!lux.value||!!controls.threshold?.value;
    pre.textContent=note.textContent='';save.disabled=true;updateOffers();compareTarget();
  }
  invalidate();fields.oninput=fields.onchange=()=>{dirty=true;invalidate();};
  accept.onchange=()=>{save.disabled=!ticket||!accept.checked;};
  const valid=n=>n===seq&&current()&&panel.open&&save.isConnected;
  panel.ontoggle=()=>{if(!panel.open)invalidate();};
  const input=()=>{
    const helpers=Object.fromEntries(Object.entries(controls).filter(([,pick])=>!pick.parentElement.hidden&&pick.value)
      .map(([role,pick])=>[role,pick.value]));
    const fields=ruleInput(zone,view.layout_ref,{...targets[target.value],when:when.value,
      minutes:minutes.valueAsNumber,lux:lux.value||null,below:below.valueAsNumber,
      ...(trigger?.value?{presence_source:trigger.value}:{}),
      ...(music&&!music.parentElement.hidden&&music.value?{music_script:music.value}:{}),
      ...(after.value||before.value?{time_window:{after:after.value,before:before.value}}:{}),
      ...(Object.keys(helpers).length?{helpers}:{})});
    if(editing)fields.edit={entity_id:editing.row.entity_id,revision:editing.revision};
    return fields;
  };
  function failure(error){
    const cause=error.message;
    return cause==='owner_required'?'Nur das HA-Eigentümerkonto kann Regeln anlegen.':
      cause==='unlisted'?'HA meldet die gewählte Aktion nicht mehr. Prüfe das Ziel und die Aktion.':
      ['rule_unavailable','read_unavailable'].includes(cause)?'HA konnte den aktuellen Stand nicht liefern. Prüfe die Regel erneut.':
      cause==='expired'?'Die Vorschau ist abgelaufen oder nicht mehr aktuell. Prüfe die Regel erneut.':
      cause==='rule_receipt_mismatch'?'Der frühere lokale Beleg passt nicht zu diesem Entwurf. Prüfe die Automationen in HA. Es wird nichts überschrieben.':
      cause==='rule_exists'?'Diese Kombination aus Zone, Auslöser und Ziel ist bereits vergeben. Prüfe die vorhandene Automation in HA.':
      cause==='invalid'?'Prüfe Ziel, Minuten, Lux und das Zeitfenster. Beide Uhrzeiten angeben oder beide leer lassen.':
      'Die Regel konnte nicht bestätigt werden. Aktualisiere die Zone und prüfe das Ziel.';
  }
  async function review(){
    if(saving||!current())return;
    invalidate();
    const n=seq;
    try{
      const data=input();
      if(data.helpers?.threshold){
        const lux=zone.input.scopeAliasInput.preparation.registry_member_links.find(l=>l.entity_id===data.lux)?.stock_member;
        if(lux?.unit!=='lx'||!Number.isFinite(lux.numeric)||lux.numeric<0){
          note.textContent='Für die verknüpfte Luxgrenze fehlt der aktuelle Messwert. Aktualisiere die Zone. Ein hypothetisches Beispiel ist weiterhin möglich.';
          return;
        }
      }
      note.textContent='Zuordnung wird geprüft …';
      const reply=await ask('rule-preview',data,AbortSignal.timeout(35000));
      if(!valid(n)||JSON.stringify(input())!==JSON.stringify(data))return;
      if(reply.status!=='rule_preview'||!reply.ticket)throw Error('invalid');
      if(reply.editing!==data.edit?.entity_id)throw Error('expired');
      if(Object.entries(data.helpers??{}).some(([role,id])=>
        reply.helper_values?.[role]!==choices[role].get(id)?.value))throw Error('expired');
      const recreate=reply.recreate===true;
      ticket={id:reply.ticket,data:JSON.stringify(data),recreate};
      consent.textContent=recreate?
        'Ich habe HA geprüft und möchte diese frühere Regel erneut anlegen und aktivieren.':
        'Ich habe das Ziel und mögliche Überschneidungen mit bestehenden Regeln geprüft.';
      save.textContent=recreate?'In HA erneut anlegen und aktivieren':'In HA anlegen und aktivieren';
      note.textContent=(recreate?'Diese Regel wurde bereits gespeichert. HA meldet sie nicht mehr. Prüfe vor der Neuanlage, ob sie unter anderem Namen vorhanden ist. ':'')+
        'Vorschau · '+reply.legacy_count+' bestehende Zonenregeln. Andere Automationen können dasselbe Ziel steuern. '+
        'HA legt diese Regel aktiv an und vergibt das Zonenlabel. Der Auslöser gilt erst beim nächsten Wechsel. '+
        'Laufende Wartezeiten können bei Neustart oder Neuladen verloren gehen.';
      const parameters=r=>describe(r,'duration',r.minutes+' Min.')+' · '+
        (r.lux?r.lux+' < '+describe(r,'threshold',r.below+' lx'):'ohne Luxgrenze')+
        (r.helpers?.brightness?'\nHelligkeit · '+describe(r,'brightness'):'')+
        (r.time_window?'\nHA-Ortszeit · ab '+r.time_window.after+' bis vor '+r.time_window.before:'')+
        (r.music_script?'\nParallel · script.turn_on · '+r.music_script:'');
      pre.textContent=reply.definition.alias+'\n'+(data.presence_source??zone.scope.anchor)+' · '+when.selectedOptions[0].textContent+
        '\n'+parameters(data)+'\n→ '+data.action+' · '+data.target+'\nZonenlabel · '+data.label_id;
      if(editing){
        const old=editing.recipe;
        pre.textContent='Bisher · '+parameters(old)+' · '+old.action+'\nEntwurf · '+pre.textContent;
        consent.textContent='Ich möchte nur diese eigene Regel in Home Assistant ändern.';
        save.textContent='Änderung in HA speichern';
        note.textContent='Änderung an '+editing.row.entity_id+'. Nicht gleichzeitig in HA bearbeiten. Beim Neuladen können Wartezeiten enden.';
      }
      note.textContent+=ruleHint(zone,data);
      save.hidden=confirmed.hidden=false;
    }catch(error){if(valid(n))note.textContent=failure(error);}
  }
  async function create(){
    if(saving||!valid(seq)||!accept.checked||!ticket)return;
    if(ticket.data!==JSON.stringify(input())){invalidate();return;}
    const request={ticket:ticket.id};
    if(ticket.recreate)request.recreate=true;
    if(editing)request.edit=true;
    ticket=null;saving=save.disabled=fields.disabled=check.disabled=accept.disabled=true;
    note.textContent=editing?'HA verarbeitet die Änderung …':'HA verarbeitet die neue Automation …';
    const uncertain=editing?'Änderung nicht bestätigt. Bitte zuerst die gespeicherte Regel in HA prüfen.':'Anlage oder Zuordnung unklar. Prüfe zuerst die Automationen in HA. Keine automatische Wiederholung.';
    let result;
    try{
      result=await ask('rule-create',request,AbortSignal.timeout(65000));
    }catch(error){
      if(!current()||!save.isConnected)return;
      // Only explicit refusals before the HA write allow another manual preview.
      if(['rule_exists','rule_receipt_mismatch','selection_expired','owner_required','expired',
          'unlisted','rule_unavailable','read_unavailable','invalid_request','admin_required'].includes(error.message)){
        saving=fields.disabled=check.disabled=accept.disabled=false;
        invalidate();
        note.textContent=failure(error);
      }else note.textContent=uncertain;
      return;
    }
    if(!current()||!save.isConnected)return;
    if(editing&&result?.status==='rule_updated'&&result.entity_id===editing.row.entity_id){
      notice.textContent='HA hat die geänderte Definition bestätigt · '+result.entity_id+'. Prüfe den aktuellen Zustand.';
      refresh();return;
    }
    if(!editing&&result?.status==='rule_created'){
      notice.textContent='In Home Assistant angelegt und der Zone zugeordnet · '+result.entity_id+
        '. Prüfe den gemeldeten Schalterstand in „Eigene Regeln“.';
      refresh();return;
    }
    note.textContent=result?.status==='rule_saved_unverified'?
      'In HA gespeichert. Aktivierung oder Zonenlabel ausstehend. Bitte in HA prüfen · '+result.rule_id:uncertain;
  }
  // Shared one-refresh receipt. Neither a success message nor a matching
  // display name can substitute for the new registry member in the next view.
  function createdReturn(role,context){
    const n=seq;
    return created=>{
      if(!current()||saving||n!==seq||created?.status!=='helper_created'||created.kind!==role||
         !/^input_number\.[a-z0-9_]+$/.test(created.entity_id)||!/^registry:[a-f0-9]{32}$/.test(created.member_id)||
         zone.input.deviceContent.entity_metadata.some(r=>r.entity_id===created.entity_id||r.member_id===created.member_id))return;
      return {...context,role,id:created.entity_id,member:created.member_id};
    };
  }
  function returnedHelper({role,id,member}){
    const helper=draftMember(zone,id),limits=zone.limits?.get(helper);
    const [,min,max]=helperRoles[role]??[];
    if(choices[role]?.has(id)&&helper?.member_id===member&&
       limits?.min===min&&limits?.max===max&&limits?.step===1)return helper;
  }
  // A fixed step is not an editable draft. Re-read its exact revision,
  // parameter and local registry identities before showing either shortcut.
  function fixedContext(rule,role){
    const item=rule?.program;
    if(!item||!rules.includes(item)||!rule.revision||rule.revision!==item.revision||
       !['offer','present'].includes(helperAvailability(zone,role,rule,choices)))return;
    const entries=item.parameters.filter(p=>p.role===role);
    const field=entries[0];
    if(entries.length!==1||field.helper||!Number.isSafeInteger(field.value))return;
    const key=draftKey(zone,view,{edit:{entity_id:rule.id}});
    if(key)return {key:JSON.stringify([key,rule.id,rule.revision,field.node,field.entity,field.value]),field};
  }
  function fixedHandoff(rule,role){
    if(!current()||helperAvailability(zone,role,rule,choices)!=='offer')return;
    const origin=fixedContext(rule,role);
    if(origin)return createdReturn(role,{fixed:rule.id,key:origin.key});
  }
  function fixedReturn(receipt,localRules){
    if(!current()||!receipt?.fixed)return;
    const matches=localRules.filter(r=>r.id===receipt.fixed);
    if(matches.length!==1)return;
    const rule=matches[0],context=fixedContext(rule,receipt.role);
    if(!context||receipt.key!==context.key)return;
    const helper=returnedHelper(receipt);
    if(helper&&!rule.refs.includes(helper))return {rule,helper,field:context.field};
  }
  function handoff(role){
    let data;
    try{data=input();}catch{return;}
    const key=draftKey(zone,view,data);
    if(!key)return;
    delete data.ref;
    return createdReturn(role,{data,key});
  }
  function offerDraft(host,draft){
    if(!draft||returnButton)return;
    const {key,data,role,id}=draft;
    const matches=data.edit?owned.filter(p=>p.row.entity_id===data.edit.entity_id):[];
    const item=matches[0]??null;
    const ready=()=>{
      if(!current()||dirty||editing||saving||panel.open||!key||key!==draftKey(zone,view,data)||
         !returnedHelper(draft)||
         (data.edit&&(matches.length!==1||!canEdit(item)||!item.revision||item.revision!==data.edit.revision)))return false;
      try{ruleInput(zone,null,data);return true;}catch{return false;}
    };
    if(!ready())return;
    returnButton=button(host,'Entwurf fortsetzen',()=>{
      if(returnButton.hidden||!returnButton.isConnected||!ready())return;
      if(open(item,null,null,data)){
        note.textContent='Entwurf wieder geöffnet. Prüfe die Werte und wähle den neuen Helfer bei Bedarf selbst aus.';
        controls[role].focus?.();
      }
    });
    returnHint=el(host,'small','Helfer angelegt · '+id+' · Noch nicht mit dem Entwurf verknüpft.');
    returnHint.className='ps-rule-return-hint';
  }
  function onHelpers(fn){
    if(requestHelper||typeof fn!=='function')return;
    requestHelper=fn;
    for(const [role,[unit,,,title]] of Object.entries(helperRoles)){
      if(helperAvailability(zone,role,null,choices)!=='offer')continue;
      const hint=button(offers,title+' als Helfer vorbereiten',()=>{
        if(!requestHelper||saving||!current())return;
        invalidate();requestHelper(role,handoff(role));
      });
      hint.title='Kein passender Zahlenhelfer mit Einheit '+unit+' für diese Zone gemeldet';
      hints.push({hint,role});
    }
    updateOffers();
  }
  return {open,canEdit,readings,offerDraft,fixedHandoff,fixedReturn,canLeave:()=>!saving&&(!dirty||doc.defaultView?.confirm?.('Den ungespeicherten Regelentwurf beim Zonenwechsel verwerfen?')===true),onSimulation:fn=>{projection=fn;},onHelpers,onModules};
}
