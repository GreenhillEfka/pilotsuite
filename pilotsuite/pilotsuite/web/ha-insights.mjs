// The current app view owns the selection. Only a deliberate click reads Recorder.
import {exchange} from './ha-actions.mjs';
import {cardLabels} from './ha-member.mjs';

const clock=us=>new Date(us/1000).toLocaleTimeString('de-DE');
export function insightWindow(r){
  const at=t=>new Date(t/1000).toLocaleString('de-DE');
  const interval=at(r.start_us)+' – '+at(r.end_us)+' · '+r.streams+' Quellen · '+
    (r.coverage==='gaps'?'Lücken oder unklare Meldungen':'Abdeckung begrenzt');
  if(r.mode!=='habitus')return interval;
  const gaps=(r.timeline??[]).filter(([,kind])=>kind==='gap');
  const times=gaps.length?' · Lückenzeiten (Abdeckung ungewiss) · '+
    gaps.slice(-3).map(([time])=>at(time)).join(', ')+(gaps.length>3?' · weitere Lücken ausgeblendet':''):'';
  return interval+(r.first_common_us==null?' · Keine gemeinsame Ausgangsmeldung':
    ' · Gemeinsamer Ausgangsstand ab '+at(r.first_common_us))+times+
    (r.omitted?' · '+r.omitted+' ältere '+(r.omitted===1?'Meldung':'Meldungen')+' ausgeblendet':'');
}
const count=n=>Number.isSafeInteger(n)&&n>=0;
const describe=name=>name==='motion'?'Bewegung':'Präsenz und Licht';
const el=(parent,tag,text='',css='')=>{
  const node=parent.ownerDocument.createElement(tag);
  node.textContent=text;
  if(css)node.className=css;
  parent.append(node);return node;
};
const button=(parent,label,fn)=>{
  const b=el(parent,'button',label);
  b.type='button';b.onclick=fn;return b;
};
const meta=z=>z.input.deviceContent.entity_metadata;

export function candidates(view,zone){
  const admitted=new Set(view.eligible??[]),motion=[],lights=[],counts=new Map();
  for(const z of view.zones)for(const m of meta(z))counts.set(m.member_id,(counts.get(m.member_id)??0)+1);
  for(const z of view.zones){
    const labels=cardLabels(meta(z));
    for(const m of meta(z)){
      if(!admitted.has(m.member_id)||counts.get(m.member_id)!==1)continue;
      const item={id:m.member_id,zone:z.scope.zone_id,name:labels.get(m)??m.label,title:z.title};
      if(m.domain==='binary_sensor'&&m.device_class==='motion')motion.push(item);
      if(z===zone&&m.domain==='light')lights.push(item);
    }
  }
  return {motion,lights};
}

const returnPattern=[['presence','off'],['light','off'],['presence','on'],['light','on']];
function validLightReturn(r){
  if(!Object.hasOwn(r,'last_light_return_us'))return true;
  const times=r.last_light_return_us;
  if(!Array.isArray(times)||times.length!==4||r.first_common_us==null||
     !times.every((t,i)=>count(t)&&t>(i?times[i-1]:r.first_common_us)&&t<=r.end_us)||
     !r.return_seconds.includes((times[2]-times[0])/1e6))return false;
  // The timeline is a suffix. Match the entire visible part, even when
  // the four changes straddle its cut, and reject a superseded sequence.
  const log=r.timeline;
  if(!log.length||(r.omitted&&log.length!==60))return false;
  const hidden=times.filter(t=>t<log[0][0]).length;
  if(hidden>r.omitted)return false;
  const matches=(row,i)=>row[1]===returnPattern[i][0]&&row[2]===returnPattern[i][1];
  let i=hidden;
  for(const row of log){
    if(row[0]<times[0])continue;
    if(row[0]>times[3])break;
    if(row[0]!==times[i]||!matches(row,i))return false;
    i++;
  }
  return i===4&&!log.some(([t],j)=>t>times[0]&&j+4<=log.length&&
    returnPattern.every((_,k)=>matches(log[j+k],k)));
}

export function validResult(r,mode,chosen){
  if(!r||r.status!=='insights'||r.mode!==mode||r.complete!==false||
     !['limited','gaps'].includes(r.coverage)||!count(r.start_us)||!count(r.end_us)||
     r.end_us-r.start_us!==(mode==='motion'?21600:900)*1e6||
     r.streams!==(mode==='motion'?chosen.length:2))return false;
  const first=r.first_common_us;
  if(first!==null&&(!count(first)||first<r.start_us||first>r.end_us))return false;
  if(mode==='motion'){
    const zones=new Set(chosen.map(x=>x.zone));
    if(zones.size<2||!r.rises||!Array.isArray(r.pairs))return false;
    if(Array.isArray(r.rises)||typeof r.rises!=='object'||
       (first===null&&(r.pairs.length||Object.keys(r.rises).length)))return false;
    const seen=new Set(),departures=new Map(),arrivals=new Map();
    return Object.entries(r.rises).every(([id,n])=>zones.has(id)&&count(n))&&
      r.pairs.every(p=>{
        if(!Array.isArray(p)||p.length!==3)return false;
        const [a,b,n]=p,k=JSON.stringify([a,b]);
        if(!zones.has(a)||!zones.has(b)||a===b||!count(n)||!n||seen.has(k))return false;
        departures.set(a,(departures.get(a)??0)+n);
        arrivals.set(b,(arrivals.get(b)??0)+n);
        seen.add(k);
        return departures.get(a)<=r.rises[a]&&arrivals.get(b)<=r.rises[b];
      });
  }
  return mode==='habitus'&&chosen.length===1&&r.eligible===0&&
    [r.starts,r.with_light,r.reference,r.omitted].every(count)&&r.with_light<=r.starts&&r.reference<=r.starts&&
    Array.isArray(r.return_seconds)&&(first!==null||(!r.starts&&!r.return_seconds.length))&&
    r.return_seconds.every(s=>Number.isFinite(s)&&s>0&&s<=900&&Math.round(s*1e6)/1e6===s)&&
    Array.isArray(r.timeline)&&r.timeline.length<=60&&r.timeline.every((x,j)=>Array.isArray(x)&&(!j||x[0]>r.timeline[j-1][0])&&x.length===3&&
      count(x[0])&&x[0]>=r.start_us&&x[0]<=r.end_us&&
      (x[1]==='gap'&&x[2]===null||['presence','light'].includes(x[1])&&['on','off'].includes(x[2])))&&
    validLightReturn(r);
}

function showMap(box,r,chosen,selectZone){
  const names=new Map(chosen.map(x=>[x.zone,x.title]));
  el(box,'h3','Sensorfolgen · 6 Stunden');
  if(r.first_common_us!=null)el(box,'p','Gemeinsamer Ausgangsstand ab '+clock(r.first_common_us)+' Uhr. Lücken trennen die Folgen.');
  el(box,'p','Bis zu 45 Sekunden zwischen zwei Impulsen. Gezeigt wird nur die zeitliche Reihenfolge der ausgewählten Melder. Personen und Laufwege bleiben unbekannt.');
  const summary=el(box,'div','','insight-zones');
  for(const [id,title] of names){
    const link=button(summary,title+' · '+(r.first_common_us===null?'Keine gemeinsame Basis':(r.rises[id]??0)+' gezählte Impulse'),()=>selectZone(id));
    link.title='Zur Zone '+title;
  }
  if(!r.pairs.length){
    el(box,'p',r.first_common_us==null?'Es fehlt eine gemeinsame Ausgangsmeldung.':'Keine eindeutige Folge zwischen den ausgewählten Zonen belegt.');
    return;
  }
  const max=Math.max(...r.pairs.map(row=>row[2]));
  const done=new Set(),routes=el(box,'ol','','insight-pairs');
  for(const [a,b,n] of r.pairs){
    if(done.has(a+'|'+b))continue;
    done.add(b+'|'+a);
    const item=el(routes,'li');
    const back=r.pairs.find(([from,to])=>from===b&&to===a)?.[2]??0;
    for(const [from,to,value] of [[a,b,n],[b,a,back]]){
      const lane=el(item,'div','','insight-lane');
      const name=names.get(from)+' → '+names.get(to);
      const label=el(lane,'span',name);
      label.setAttribute('aria-label',names.get(from)+' nach '+names.get(to));
      el(lane,'strong',String(value));
      const bar=el(lane,'meter');bar.min=0;bar.max=max;bar.value=value;
      bar.setAttribute('aria-label','Gezählte Folgen · '+name);
    }
  }
}

const choices=['Hilfreich','Unklar','Nicht hilfreich'];
// Keep one explicit response only in the open comparison. Never retain a
// series, persist a judgement or treat an answer as an observed outcome.
function questionKey(scope,light){
  return JSON.stringify([scope.zone_id,scope.revision,scope.snapshot_id,scope.anchor,scope.tag,light.id]);
}
function eligibleQuestion(r){
  return r.coverage==='limited'&&r.first_common_us!=null&&r.with_light>=2;
}
export function feedbackFor(scope,light,r,answer){
  if(scope.zone_id!==light.zone||!choices.includes(answer)||!eligibleQuestion(r)||
     !validResult(r,'habitus',[light]))return null;
  return {key:questionKey(scope,light),end:r.end_us,window:insightWindow(r),
    starts:r.starts,lit:r.with_light,answer};
}
function laterWindow(previous,scope,light,r){
  if(!previous||scope.zone_id!==light.zone||previous.key!==questionKey(scope,light)||
     !validResult(r,'habitus',[light])||r.end_us<=previous.end)return null;
  return r.coverage!=='limited'||r.first_common_us==null||r.timeline.some(([,kind])=>kind==='gap')?
    'unavailable':'reported';
}
export function feedbackUnavailable(previous,scope,light,r){
  return laterWindow(previous,scope,light,r)==='unavailable'?
    'Spätere Beobachtung nicht bewertbar. Es fehlen eine gemeinsame Ausgangsmeldung oder eindeutige Verlaufsdaten.':'';
}
export function feedbackCaption(previous,scope,light,r){
  if(laterWindow(previous,scope,light,r)!=='reported')return '';
  const summary='Frühere Prüffrage · '+light.name+' nach Zonenpräsenz · '+previous.window+
    ' · Licht in '+previous.lit+' von '+previous.starts+' Fenstern. Deine Einschätzung · '+previous.answer+'. ';
  if(r.start_us<=previous.end){
    // Within a single selection the rolling windows normally overlap. Only
    // show an actual new change. The two totals cannot be compared directly.
    const last=r.timeline.at(-1);
    if(!last||last[0]<=previous.end||last[0]<r.first_common_us)return '';
    return summary+'Die Zeitfenster überlappen. Letzte neue Meldung um '+clock(last[0])+' · '+
      (last[1]==='presence'?'Zonenpräsenz':light.name)+(last[2]==='on'?' · Ein':' · Aus')+'. Ursache offen.';
  }
  return r.starts?summary+'Spätere Beobachtung · Licht in '+r.with_light+' von '+r.starts+
    ' Fenstern. Die Zahlen allein belegen keine Wirkung.':'';
}
function lightReturnCaption(r,light){
  if(!r.last_light_return_us)return '';
  const [left,off,back,on]=r.last_light_return_us;
  const duration=us=>{
    const minutes=Math.floor(us/60e6),seconds=(us%60e6)/1e6;
    return [minutes&&minutes+' min',seconds&&seconds.toLocaleString('de-DE',{maximumFractionDigits:6})+' s']
      .filter(Boolean).join(' ');
  };
  return 'Letzte beobachtete Folge · '+light.name+' · '+new Date(left/1000).toLocaleString('de-DE')+
    ' · Zonenpräsenz aus, dann Licht aus. Erneute Präsenzmeldung '+duration(back-left)+
    ' nach der Freimeldung, Licht ein '+duration(on-back)+' später. Zwischen Licht aus und ein lagen '+
    duration(on-off)+'. Ursache offen.';
}
// Recorder emits complete presence intervals as integer microseconds / 1e6.
// Compare the same intervals twice, without rounding a boundary into a success.
export function timingStats(intervals,presence,afterrun=0){
  const p=presence*60e6,n=afterrun*60e6;
  const stats={presence,afterrun,presenceHold:0,additionalHold:0,presenceCovered:0,presenceBoundary:0,covered:0,boundary:0,total:0};
  for(const us of intervals){
    const upstream=Math.min(us,p),downstream=Math.min(Math.max(0,us-p),n);
    if(us<p)stats.presenceCovered++;else if(us===p)stats.presenceBoundary++;
    if(us<p+n)stats.covered++;else if(us===p+n)stats.boundary++;
    stats.presenceHold+=upstream;stats.additionalHold+=downstream;stats.total+=upstream+downstream;
  }
  return stats;
}
function afterrunStats(intervals,minutes){
  const {covered,boundary,total}=timingStats(intervals,0,minutes);
  return {minutes,covered,boundary,total};
}
function modelCaption(base,draft,count){
  const signed=n=>(n>0?'+':n<0?'−':'')+Math.abs(n).toLocaleString('de-DE',{maximumFractionDigits:6});
  return 'Zeitmodell · '+base.minutes+' → '+draft.minutes+' min. Je Freimeldung bis zur Rückkehr oder zum Ablauf. '+
    'Rückkehr vor Ablauf '+
    base.covered+'/'+count+' → '+draft.covered+'/'+count+' ('+signed(draft.covered-base.covered)+'). '+
    'Genau an der Grenze '+base.boundary+' → '+draft.boundary+
    (base.boundary||draft.boundary?' (Reihenfolge offen)':'')+'. '+
    'Änderung der theoretischen Nachlaufzeit insgesamt '+signed((draft.total-base.total)/1e6)+
    ' s. Keine Lichtdauer oder Prognose.';
}
function showLearning(box,r,chosen,reveal,previous,answerQuestion,afterrun,selectModel){
  const light=chosen[0];
  let comparison='';
  el(box,'h3','Zonenpräsenz und Licht · 15 Minuten');
  button(box,light.name+' · Zur Gerätekarte',event=>reveal(light.id,event.currentTarget));
  el(box,'p',r.starts===1?'Ein beobachtetes Zeitfenster · Einschaltmeldung des Lichts in der Minute nach der Präsenzmeldung '+
    (r.with_light?'beobachtet':'nicht beobachtet')+', in der Minute davor '+(r.reference?'beobachtet':'nicht beobachtet')+'.':
    r.starts?'Licht an in der Minute nach einer Ein-Meldung der Zone in '+r.with_light+
    ' von '+r.starts+' beobachteten Zeitfenstern. In der Minute davor in '+r.reference+'.':
    'Keine vergleichbaren Präsenzwechsel mit je einer Minute davor und danach.');
  el(box,'p','Aufzeichnungen können fehlen. Ein Einschalten belegt weder eine manuelle Aktion noch eine bestimmte Regel. Keine gesicherte Erfolgsquote.');
  const sequence=lightReturnCaption(r,light);
  if(sequence)el(box,'p',sequence);
  if(r.return_seconds.length){
    const sim=el(box,'details');
    const single=r.return_seconds.length===1;
    el(sim,'summary','Nachlauf vergleichen · '+(single?'Ein beobachteter Aus–Ein-Abstand':
      r.return_seconds.length+' beobachtete Aus–Ein-Abstände')+' der Zonenpräsenz');
    const basis='Die Zonenmeldung kann bereits vorgefiltert oder verzögert sein. Ein vorgelagerter Timer lässt sich damit nicht bewerten.';
    el(sim,'p','Gezählt werden Rückkehrmeldungen vor Ablauf der Vergleichszeit. Genau an der Grenze bleibt die Reihenfolge offen. '+basis);
    const intervals=r.return_seconds.map(s=>Math.round(s*1e6));
    const compare=(list,{minutes:n,covered,boundary},caption='')=>{
      return el(list,'li',n+' Min. · '+(single?covered+' von 1 · '+(covered?'Rückkehr vor Ablauf':boundary?'Reihenfolge offen':'Rückkehr nach Ablauf'):
        covered+' von '+intervals.length+' Abständen')+caption+
        (boundary?' · '+boundary+' genau an der Grenze':''));
    };
    const bound=r.coverage==='limited'&&r.first_common_us!=null&&!r.timeline.some(([,kind])=>kind==='gap')&&afterrun?.(light);
    if(bound){
      const status=bound.state==='on'?'aktiviert':bound.state==='off'?'deaktiviert':'Status offen';
      el(sim,'p','Nachlauf ab Freimeldung · '+bound.rule+' ('+status+') · '+bound.helper+' · beim Vergleich gemeldet '+bound.minutes+' min');
      const list=el(sim,'ul');
      const base=afterrunStats(intervals,bound.minutes);
      const variants=bound.variants.filter(v=>v.valid).map(v=>afterrunStats(intervals,v.minutes));
      const values=[base,...variants].sort((a,b)=>a.minutes-b.minutes);
      const counts=values.map(row=>{
        const item=compare(list,row,row===base?' · beim Vergleich gemeldeter Wert':'');
        if(row!==base&&!base.boundary&&!row.boundary){
          const delta=row.covered-base.covered;
          item.textContent+=delta===0?' · gleich viele vor Ablauf':' · '+Math.abs(delta)+(delta>0?' mehr':' weniger')+' vor Ablauf';
        }
        return row.minutes+' min '+row.covered+'/'+intervals.length+(row.boundary?' ('+row.boundary+' genau an der Grenze)':'');
      });
      comparison=' '+basis+' Nachlauf beim Vergleich · '+bound.helper+' · gemeldet '+bound.minutes+' min · '+
        bound.rule+' ('+status+'). Hypothetisch ab Freimeldung für die Präsenzabstände · '+
        counts.join(', ')+(values.some(v=>v.boundary)?'. Reihenfolge am Grenzwert offen':'')+'. Keine Wirkung belegt.';
      if(variants.length){
        const select=el(el(sim,'label','Nachlaufzeit im Modell vergleichen'),'select');
        el(select,'option','Variante wählen').value='';
        for(const row of variants)el(select,'option',row.minutes+' min').value=String(row.minutes);
        const detail=el(sim,'p');detail.setAttribute('aria-live','polite');
        select.onchange=()=>{
          const draft=variants.find(v=>String(v.minutes)===select.value);
          detail.textContent=draft?modelCaption(base,draft,intervals.length):'';
          selectModel(select,detail.textContent);
        };
      }
    }
    const label=el(sim,'label',bound?'Freier Vergleichswert in Minuten':'Vergleichswert in Minuten');
    const minutes=el(label,'input');
    minutes.type='number';minutes.min='1';minutes.max='120';minutes.step='1';
    const result=el(sim,'ul');result.setAttribute('aria-live','polite');
    minutes.oninput=()=>{
      result.replaceChildren();
      if(!minutes.checkValidity()||!Number.isInteger(minutes.valueAsNumber))return;
      for(const delta of [-2,-1,0,1,2]){
        const n=minutes.valueAsNumber+delta;
        if(n<1||n>120)continue;
        compare(result,afterrunStats(intervals,n),delta===0?' · Vergleichswert':'');
      }
    };
    el(sim,'p','Reine Zeitrechnung. Ein fehlender Wechsel kann das Ergebnis ändern. Kein Timer und keine Regel werden geändert.');
  }
  const log=el(box,'details');el(log,'summary','Zeitfolge ansehen');
  if(r.omitted)el(log,'p',r.omitted+' ältere Meldungen ausgeblendet.');
  const list=el(log,'ol','','insight-log');
  for(const [t,who,state] of [...r.timeline].reverse()){
    const item=el(list,'li');el(item,'time',clock(t));
    el(item,'span',who==='gap'?'Lücke oder unklare Meldung':
      (who==='light'?light.name:'Zonenpräsenz')+(state==='on'?' · Ein':' · Aus'));
  }
  if(!r.timeline.length)el(log,'p','Keine verwertbaren Wechsel aufgezeichnet.');
  if(previous)el(box,'p',previous);
  if(eligibleQuestion(r)){
    const feedback=el(box,'fieldset');
    el(feedback,'legend','Prüffrage · Folgt dieses Licht öfter der Zonenpräsenz?');
    el(feedback,'p',light.name+' · '+insightWindow(r)+'. Die Bewertung gilt nur für dieses Zeitfenster in dieser Ansicht.');
    const answer=el(feedback,'div','','ps-tools');
    const note=el(feedback,'p');note.setAttribute('role','status');
    for(const choice of choices){
      button(answer,choice,e=>{
        if(!answerQuestion(choice,e.currentTarget))return;
        for(const b of answer.children)b.setAttribute('aria-pressed',String(b===e.currentTarget));
        note.textContent='Deine Einschätzung · '+choice+'. Keine Regel übernommen. Bei erneutem Vergleich werden spätere Meldungen getrennt angezeigt. Beim Schließen oder Wechsel der Auswahl endet dieser Vergleich.';
      }).setAttribute('aria-pressed','false');
    }
  }
  return (sequence?' '+sequence:'')+comparison;
}

function equalJson(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equalJson(a[k],b[k]));
}
const grid=(n,p)=>Number.isSafeInteger(n)&&n>=0&&n<=1440&&n>=p.min&&n<=p.max&&
  Math.abs((n-p.min)/p.step-Math.round((n-p.min)/p.step))<=Number.EPSILON*Math.max(1,Math.abs((n-p.min)/p.step))*4;
export function timingCandidates(view,zone){
  if(!Array.isArray(view.timing_models)||!view.timing_models.length)return [];
  const rows=meta(zone),links=zone.input.scopeAliasInput?.preparation?.registry_member_links;
  if(!Array.isArray(links)||!Array.isArray(zone.programs))return [];
  const byId=id=>rows.find(r=>r.member_id===id&&r.snapshot_id===zone.scope.snapshot_id&&
    view.zones.filter(z=>meta(z).some(m=>m.member_id===id)).length===1);
  return (Array.isArray(view.timing_models)?view.timing_models:[]).filter(model=>{
    const {stages,members}=model??{};
    if(model?.zone_id!==zone.scope.zone_id||!Array.isArray(stages)||!Array.isArray(members)||
       ![2,3].includes(members.length)||stages.length!==members.length-1||new Set(members).size!==members.length||
       byId(members[0])?.domain!=='binary_sensor'||byId(members[0])?.device_class!=='motion'||
       byId(members[1])?.domain!=='input_boolean'||(members.length===3&&byId(members[2])?.domain!=='light'))return false;
    return stages.every((s,i)=>{
      const p=s?.parameter,r=byId(s?.rule_member_id),row=byId(p?.member_id);
      const link=links.find(l=>l.member_id===row?.member_id&&l.entity_id===row?.entity_id),limit=zone.limits?.get(row);
      if(s?.zone_id!==zone.scope.zone_id||s.role!==(i?'afterrun':'presence')||s.source!==members[i]||s.target!==members[i+1]||
         r?.domain!=='automation'||r.entity_id!==s.rule_id||!zone.programs.some(program=>program.row===r&&program.startRevision===s.revision)||
         row?.domain!=='input_number'||row.entity_id!==p?.entity_id||!limit||!['min','max','step'].every(k=>Number.isFinite(p[k])&&p[k]===limit[k])||
         p.min>=p.max||p.step<=0||p.unit!=='min'||link?.stock_member.unit!=='min'||link.stock_member.numeric!==p.minutes||
         !grid(p.minutes,p)||!equalJson(p.variants,[-2,-1,0,1,2].map(d=>p.minutes+d).filter(n=>grid(n,p))))return false;
      return stages.filter(other=>other.parameter?.member_id===p.member_id).length===1;
    });
  });
}
export function validTimingResult(r,model){
  return r?.mode==='timing'&&r.status==='insights'&&r.complete===false&&equalJson(r.model,model)&&
    [r.start_us,r.end_us,r.common_us].every(count)&&r.end_us-r.start_us===900e6&&r.common_us<=900e6&&
    ['limited','gaps'].includes(r.coverage)&&r.streams===model.members.length&&
    (r.first_common_us===null?r.common_us===0:count(r.first_common_us)&&r.first_common_us>=r.start_us&&r.first_common_us<=r.end_us)&&
    r.excluded&&['left_edge','right_edge','broken','early_end','unset_target'].every(k=>count(r.excluded[k]))&&
    Array.isArray(r.windows)&&r.windows.length<=1500&&r.windows.every((pair,i)=>Array.isArray(pair)&&pair.length===2&&
      pair.every(count)&&pair[0]>=r.first_common_us&&pair[1]<=r.end_us&&pair[1]>pair[0]&&(!i||pair[0]>r.windows[i-1][1]))&&
    (r.first_common_us!==null||!r.windows.length)&&r.windows.reduce((sum,[a,b])=>sum+b-a,0)<=r.common_us;
}
function showTiming(box,r,model){
  el(box,'p',insightWindow(r)+' · Gemeinsamer Meldestand '+(r.common_us/1e6).toLocaleString('de-DE',{maximumFractionDigits:2})+
    ' von 900 s (Recorder kann Lücken verschweigen). '+r.windows.length+' geschlossene Freifenster.');
  const x=r.excluded;
  el(box,'p','Nicht verrechnet · linker Rand '+x.left_edge+' · laufender rechter Rand '+x.right_edge+' · gebrochene Fenster '+x.broken+
    ' · früheres Aus/Sonderende '+x.early_end+' · Ausgang nicht ein/eindeutig '+x.unset_target+'.');
  el(box,'p','Nur Modell der gemeldeten Bewegungspausen mit heutiger Konfiguration. Die Meldung ist keine echte Abwesenheit. Manuelle Eingriffe, Sonderlogik, Meldeverzögerungen und fehlende Ereignisse können die Wirkung verändern. Keine Laufzeitprognose oder Energieeinsparung.');
  if(!r.windows.length)return;
  const list=el(box,'div');
  const controls=model.stages.map((s,i)=>{
    const p=s.parameter,title=i?'Lichtnachlauf':'Präsenz-Haltezeit';
    el(list,'p',title+' · '+s.rule_id+' · '+p.entity_id+' · Ist bei Lesung '+p.minutes+' min · '+p.min+'–'+p.max+' / Schritt '+p.step+' min');
    const input=el(el(list,'label',title+' im Modell '),'select');
    for(const n of p.variants){const option=el(input,'option',n+' min'+(n===p.minutes?' · Ist':''));option.value=String(n);}
    input.value=String(p.minutes);return input;
  });
  const intervals=r.windows.map(([a,b])=>b-a),base=timingStats(intervals,...model.stages.map(s=>s.parameter.minutes));
  const report=el(box,'p');report.setAttribute('aria-live','polite');
  function update(){
    const values=controls.map(c=>Number(c.value));
    if(!values.every((n,i)=>model.stages[i].parameter.variants.includes(n))){report.textContent='';return;}
    const variant=timingStats(intervals,...values),duration=us=>(us/1e6).toLocaleString('de-DE',{maximumFractionDigits:6})+' s';
    const change=k=>duration(base[k])+' → '+duration(variant[k]);
    report.textContent='Präsenz-Haltezeit im Modell '+change('presenceHold')+' · Rückkehr strikt vor Ablauf '+base.presenceCovered+' → '+variant.presenceCovered+
      ' von '+intervals.length+' · genau an der Grenze '+base.presenceBoundary+' → '+variant.presenceBoundary+
      (controls.length>1?' · zusätzlicher Lichtnachlauf '+change('additionalHold')+' · insgesamt ohne Doppelzählung '+change('total')+
        ' · Rückkehr vor Gesamtgrenze '+base.covered+' → '+variant.covered+' · genau gleich '+base.boundary+' → '+variant.boundary:'')+
      '. Grenzfälle: Reihenfolge offen. Keine Gerätewirkung belegt.';
  }
  for(const input of controls)input.onchange=update;
  update();
}

export function bindInsights(doc,view,zone,current,selectZone,reveal,evidence,afterrun){
  const panel=doc.getElementById?.('ps-insights');if(!panel)return;
  panel.hidden=true;panel.open=false;panel.replaceChildren();
  if(!view.layout_ref)return;
  const {motion,lights}=candidates(view,zone);
  const routes=new Set(motion.map(x=>x.zone)).size>=2;
  const models=timingCandidates(view,zone);
  if(!routes&&!lights.length&&!models.length)return;
  panel.hidden=false;
  el(panel,'summary',routes&&lights.length?'Wegkarte und Habitus':routes?'Wegkarte · 6 Stunden':'Habitus · 15 Minuten');
  const sections=el(panel,'div','','insight-sections');
  const cancel=[];
  let lightSelect,openAfterrun=()=>false,openTiming=()=>false;
  panel.ontoggle=()=>{if(!panel.open)for(const stop of cancel)stop();};
  function block(mode,setup){
    const card=el(sections,'section');el(card,'h2',mode==='motion'?'Wegkarte · 6 Stunden':'Habitus · '+zone.title);
    let request=null,feedback=null,back,source=null;
    const reset=()=>{
      feedback=null;source=null;
      if(back)back.hidden=true;
      request?.abort();request=null;result.replaceChildren();note.textContent='';
      evidence(mode,'');go.disabled=!ready();go.removeAttribute('aria-busy');
    };
    const selected=setup(card,reset);
    const ready=()=>{
      const rows=selected();
      return mode==='motion'?rows.length<=32&&new Set(rows.map(r=>r.zone)).size>=2:rows.length===1;
    };
    const go=button(card,mode==='motion'?'Sensorfolgen ansehen':'Präsenz und Licht vergleichen',async()=>{
      if(!current()||!panel.open||request||!ready()||!go.isConnected)return;
      const rows=selected(),job=new AbortController();
      request=job;
      const valid=()=>request===job&&current()&&go.isConnected&&panel.open;
      result.replaceChildren();evidence(mode,'');go.disabled=true;go.setAttribute('aria-busy','true');
      note.textContent='Recorder wird gelesen …';
      try{
        const r=await exchange('insights',{ref:view.layout_ref,mode,members:rows.map(x=>x.id)},
          AbortSignal.any([job.signal,AbortSignal.timeout(45000)]));
        if(!valid())return;
        if(!validResult(r,mode,rows))throw Error('history_unavailable');
        const text=insightWindow(r);
        note.textContent=text;
        const summary=describe(mode)+' · '+text+' · '+(mode==='motion'?
          r.pairs.reduce((n,x)=>n+x[2],0)+' gerichtete Sensorfolgen in der Auswahl. Keine Personen- oder Wegerkennung.':
          rows[0].name+' · '+r.with_light+' Fenster mit Licht danach, '+r.reference+' davor, '+r.starts+' betrachtet. Ursache unklar.');
        let comparison='';
        const publish=model=>evidence(mode,summary+comparison+(model?' '+model:''));
        if(mode==='motion')showMap(result,r,rows,id=>{if(current())selectZone(id);});
        else comparison=showLearning(result,r,rows,(id,opener)=>{if(current())reveal(id,opener);},
          feedbackCaption(feedback,zone.scope,rows[0],r)||feedbackUnavailable(feedback,zone.scope,rows[0],r),(choice,button)=>{
            if(!current()||!panel.open||!button.isConnected||selected()[0]!==rows[0])return false;
            feedback=feedbackFor(zone.scope,rows[0],r,choice);
            return !!feedback;
          },afterrun,(select,model)=>{
            if(current()&&panel.open&&select.isConnected&&!request&&selected()[0]===rows[0])publish(model);
          });
        publish('');
      }catch(error){
        if(valid()){
          result.replaceChildren();note.textContent=error.message==='selection_expired'?'Auswahl abgelaufen. Bitte die Zonen aktualisieren.':'Verlauf nicht eindeutig verfügbar.';
        }
      }finally{if(valid()){request=null;go.disabled=!ready();go.removeAttribute('aria-busy');}}
    });
    go.disabled=!ready();
    if(mode==='habitus'){
      back=button(card,'Zurück zum Nachlaufhelfer',()=>{
        if(!source||!current()||!panel.open||!back.isConnected)return;
        const {memberId,origin,visit,wasOpen}=source;
        if(lightSelect.value===memberId&&origin.isConnected&&visit(origin)){
          reset();
          if(!wasOpen)panel.open=false;
          return;
        }
        // Redrawing a module can remove the opener during a read. Stay in
        // the current comparison and keep its return link until focus lands.
        if(visit(go.disabled?lightSelect:go)){source=null;back.hidden=true;}
      });
      back.hidden=true;
      // Reuse the same selector and comparison. Only the explicit go button
      // reads history, and a previous light's pending request cannot repaint it.
      openAfterrun=(memberId,origin,visit)=>{
        if(!current()||!origin?.isConnected||!go.isConnected||panel.hidden||
           typeof visit!=='function'||!lights.some(light=>light.id===memberId))return false;
        const wasOpen=source?.wasOpen??panel.open;
        lightSelect.value=memberId;
        reset();
        if(!ready())return false;
        panel.open=true;
        source={memberId,origin,visit,wasOpen};
        back.hidden=false;
        if(visit(go))return true;
        reset();
        if(!wasOpen)panel.open=false;
        return false;
      };
    }
    const note=el(card,'p');note.setAttribute('role','status');
    const result=el(card,'div','','insight-report');
    cancel.push(reset);
  }
  if(routes)block('motion',(box,reset)=>{
    el(box,'p','Wähle für diese Auswertung bis zu 32 eindeutige Bewegungsmelder aus mindestens zwei Zonen. Geteilte Melder bleiben außen vor.');
    const fields=el(box,'fieldset','','insight-sensors');el(fields,'legend','Relevante Melder');
    const rows=motion.map(m=>{
      const label=el(fields,'label'),input=el(label,'input');
      input.type='checkbox';input.onchange=()=>{
        for(const [,control] of rows)control.disabled=!control.checked&&selected().length>=32;
        reset();
      };
      el(label,'span',m.title+' · '+m.name);return [m,input];
    });
    const selected=()=>rows.filter(([,input])=>input.checked).map(([m])=>m);
    return selected;
  });
  if(lights.length)block('habitus',(box,reset)=>{
    el(box,'p','Vergleiche die letzten 15 Minuten im Recorder. Es wird nur das ausgewählte Licht mit der Zonenpräsenz verglichen.');
    const label=el(box,'label','Licht für die Auswertung');
    const select=el(label,'select');el(select,'option','Licht wählen').value='';
    for(const r of lights)el(select,'option',r.name).value=r.id;
    lightSelect=select;
    select.onchange=reset;
    return ()=>lights.filter(x=>x.id===select.value);
  });
  if(models.length){
    const box=el(sections,'section');el(box,'h2','Was wäre wenn · Präsenz und Nachlauf');
    el(box,'p','Ein unabhängiger Melder, exakt gebundene native Zeithelfer. Nur direkte belegte Kette. Mehrfachmelder, Vorfilter, adaptive Regeln und Sonderpfade benötigen eine eigene Modellgrundlage.');
    const select=el(el(box,'label','Zeitkette wählen'),'select');
    el(select,'option','Zeitkette wählen').value='';
    for(const [i,m] of models.entries())el(select,'option',m.stages.map(s=>s.parameter.entity_id).join(' → ')).value=String(i);
    const chosen=()=>select.value===''?null:models[Number(select.value)];
    let source=null,job=null;
    const ready=()=>chosen()&&timingCandidates(view,zone).includes(chosen());
    const go=button(box,'Meldepausen vergleichen',async()=>{
      if(!current()||!panel.open||!go.isConnected||job||!ready())return;
      const model=chosen(),request=new AbortController();job=request;
      go.disabled=true;report.replaceChildren();note.textContent='Recorder wird gelesen …';
      const still=()=>job===request&&current()&&panel.open&&go.isConnected&&chosen()===model;
      try{
        const r=await exchange('insights',{ref:view.layout_ref,mode:'timing',members:model.members},AbortSignal.any([request.signal,AbortSignal.timeout(45000)]));
        if(!still())return;
        if(!ready()||!validTimingResult(r,model))throw Error('selection_expired');
        note.textContent='Vergleich auf Basis der Werte beim expliziten Lesen.';
        showTiming(report,r,model);
      }catch(error){if(still())note.textContent=error.message==='selection_expired'?'Auswahl oder Istwert geändert. Bitte aktualisieren.':'Verlauf nicht eindeutig verfügbar.';}
      finally{if(still()){job=null;go.disabled=!ready();}}
    });
    const back=button(box,'Zurück zum Zeithelfer',()=>{
      if(!source||!current())return;const {origin,visit,wasOpen}=source;
      if(origin.isConnected&&visit(origin)){reset();if(!wasOpen)panel.open=false;}
    });back.hidden=true;
    const note=el(box,'p');note.setAttribute('role','status');const report=el(box,'div','','insight-report');
    function reset(){job?.abort();job=null;source=null;back.hidden=true;report.replaceChildren();note.textContent='';go.disabled=!ready();}
    select.onchange=reset;reset();cancel.push(reset);
    openTiming=(ruleId,memberId,origin,visit)=>{
      if(!current()||!origin?.isConnected||!go.isConnected)return false;
      const eligible=timingCandidates(view,zone);
      const model=eligible.filter(m=>m.stages.some(s=>s.rule_id===ruleId&&s.parameter.member_id===memberId)).sort((a,b)=>b.stages.length-a.stages.length)[0];
      if(!model)return false;
      const wasOpen=panel.open;select.value=String(models.indexOf(model));reset();
      if(!ready())return false;
      panel.open=true;source={origin,visit,wasOpen};back.hidden=false;
      if(visit(go))return true;
      reset();if(!wasOpen)panel.open=false;return false;
    };
  }
  return {lights,openAfterrun,timings:models,openTiming};
}
