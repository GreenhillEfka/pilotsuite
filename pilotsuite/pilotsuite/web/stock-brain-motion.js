/* Reconstructed, read-only temporal comparison. No learned/topological edges. */
import {zoneNavigationName,readStockHabitusInventory} from './stock-habitus-inventory.js';

const WINDOW=7200000, GAP=45000, LIMIT=1500;
export function motionPair(zones,a,b){
  if(typeof a!=='string'||typeof b!=='string'||!a||!b||a===b)return null;
  const one=id=>{
    const candidates=zones.find(zone=>zone.id===id)?.members?.filter(row=>row.motionEligible===true)??[];
    return candidates.length===1?candidates[0].id:null;
  };
  const ai=one(a),bi=one(b);
  return ai&&bi&&ai!==bi?{a:ai,b:bi}:null;
}
export function summarizeStockMotion(raw,pair,start,end){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||!pair||
      !Number.isFinite(start)||!Number.isFinite(end)||end-start!==WINDOW)return null;
  const marks=[];
  for(const [side,id] of Object.entries(pair)){
    const rows=raw[id];
    if(!Object.hasOwn(raw,id)||!Array.isArray(rows)||!rows.length||rows.length>LIMIT)return null;
    const points=new Map();
    for(const row of rows){
      const rawTime=row?.lu??row?.last_updated;
      const at=typeof rawTime==='number'?rawTime*1000:typeof rawTime==='string'?Date.parse(rawTime):NaN;
      if(!Number.isFinite(at))return null;
      if(at<start||at>end)continue;
      const native=row.s??row.state;
      const state=native==='on'||native==='off'?native:null;
      points.set(at,points.has(at)&&points.get(at)!==state?null:state);
    }
    if(!points.size)return null;
    for(const [at,state] of points)marks.push({side,at,state});
  }
  marks.sort((a,b)=>a.at-b.at);
  const known={a:null,b:null};
  let previous=null,aToB=0,bToA=0,gaps=false,covered=false;
  for(let i=0;i<marks.length;){
    const at=marks[i].at,rises=[];
    do{
      const {side,state}=marks[i++];
      if(state===null){gaps=true;previous=null;}
      if(known[side]==='off'&&state==='on')rises.push(side);
      known[side]=state;
    }while(i<marks.length&&marks[i].at===at);
    if(known.a===null||known.b===null||rises.length>1){previous=null;continue;}
    covered=true;
    if(rises.length===1){
      const side=rises[0];
      if(previous&&previous.side!==side&&at-previous.at<=GAP){
        if(previous.side==='a')aToB++;else bToA++;
        previous=null;
      }else previous={side,at};
    }
  }
  return covered?{aToB,bToA,gaps,fullCoverage:false}:null;
}
export async function readStockMotionComparison(facade,active,a,b,now=Date.now()){
  if(!active()||!a||!b||a===b||!Number.isFinite(now))return null;
  let timer;
  try{
    const before=await readStockHabitusInventory(facade,active);
    const pair=before.status==='current'?motionPair(before.zones,a,b):null;
    if(!pair||!active())return null;
    const start=now-WINDOW;
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),12000);});
    const rows=await Promise.race([facade.callWS({type:'history/history_during_period',
      start_time:new Date(start).toISOString(),end_time:new Date(now).toISOString(),
      entity_ids:[pair.a,pair.b],include_start_time_state:false,minimal_response:true,
      no_attributes:true,significant_changes_only:false}),timeout]);
    if(!active())return null;
    const after=await readStockHabitusInventory(facade,active);
    const verified=after.status==='current'?motionPair(after.zones,a,b):null;
    return active()&&verified?.a===pair.a&&verified?.b===pair.b?
      summarizeStockMotion(rows,pair,start,now):null;
  }catch{return null;}finally{clearTimeout(timer);}
}

export async function readLegacyMotionComparison(callWS,resolve,active,a,b,now=Date.now()){
  if(!active()||!a||!b||a===b||!Number.isSafeInteger(now)||now<WINDOW||now>8.64e15)return null;
  try{
    const before=await resolve(a,b,active);
    if(!before||!active()||before.a===before.b||!before.identity)return null;
    const start=now-WINDOW;
    const raw=await callWS({type:'history/history_during_period',
      start_time:new Date(start).toISOString(),end_time:new Date(now).toISOString(),
      entity_ids:[before.a,before.b],include_start_time_state:false,minimal_response:false,
      no_attributes:false,significant_changes_only:false});
    if(!active()||!raw||typeof raw!=='object'||Array.isArray(raw)||
       Object.keys(raw).some(id=>id!==before.a&&id!==before.b))return null;
    const after=await resolve(a,b,active);
    if(!active()||after?.a!==before.a||after?.b!==before.b||after.identity!==before.identity)return null;
    const scoped={};
    for(const id of [before.a,before.b]){
      const rows=raw[id];
      if(!Array.isArray(rows)||rows.length>LIMIT)return null;
      let previous=0;
      scoped[id]=[];
      for(const row of rows){
        const timestamp=row?.lu??row?.last_updated;
        const at=typeof timestamp==='number'?timestamp*1000:typeof timestamp==='string'&&/(?:Z|[+-]\d\d:\d\d)$/.test(timestamp)?
          Date.parse(timestamp):NaN;
        if(!Number.isFinite(at)||at<start||at>now||at<previous||
           (row.ei!==undefined&&row.ei!==id)||(row.entity_id!==undefined&&row.entity_id!==id))return null;
        previous=at;
        const attrs=row.a??row.attributes,value=row.s??row.state;
        const changed=row.lc??row.last_changed??timestamp;
        const changedAt=typeof changed==='number'?changed*1000:typeof changed==='string'&&/(?:Z|[+-]\d\d:\d\d)$/.test(changed)?
          Date.parse(changed):NaN;
        const valid=attrs?.device_class==='motion'&&!attrs.restored&&!attrs.assumed_state&&
          !Object.hasOwn(attrs,'entity_id')&&Number.isFinite(changedAt)&&changedAt<=at;
        const prior=scoped[id].at(-1)?.s;
        scoped[id].push({lu:at/1000,s:valid&&(changedAt===at||prior===value)?value:null});
      }
    }
    return summarizeStockMotion(scoped,{a:before.a,b:before.b},start,now);
  }catch{return null;}
}
export function mountStockMotionComparison(host,{zones,facade,active,read=(a,b,current)=>readStockMotionComparison(facade,current,a,b)}){
  const doc=host.ownerDocument,el=(tag,text='')=>{const node=doc.createElement(tag);node.textContent=text;return node;};
  const box=el('details');box.className='stock-motion-directions';
  box.append(el('summary','Wegkarte · Beobachtete Sensorfolgen'));
  const note=el('p','Zwei Zonen, letzte zwei Stunden. Gezählt werden beobachtete Sensorwechsel innerhalb von 45 Sekunden. Die Pfeile zeigen nur deren Reihenfolge, keine Live-Aktivität, Wege von Personen oder Regelverbindungen.');
  const chooser=name=>{
    const label=el('label',name+' '), select=el('select');label.append(select);box.append(label);
    const blank=el('option','Zone wählen');blank.value='';select.append(blank);
    for(const zone of zones){const option=el('option',zoneNavigationName(zone.name));option.value=zone.id;select.append(option);}
    return select;
  };
  box.append(note);const a=chooser('Erste Zone'),b=chooser('Zweite Zone');
  const go=el('button','Vergleich lesen'), result=el('p'), directions=el('ul');
  go.type='button';go.disabled=true;directions.hidden=true;
  directions.className='stock-motion-direction-pairs';directions.setAttribute('aria-label','Beobachtete Folgen je Richtung');
  const map=el('figure');map.className='stock-motion-history-map';map.hidden=true;
  const caption=el('figcaption','Historischer Vergleich · keine Live-Pfade');
  const diagram=el('div');diagram.setAttribute('aria-hidden','true');
  const names=el('div'), lanes=el('div');
  names.className='stock-motion-map-names';lanes.className='stock-motion-map-lanes';
  diagram.append(names,lanes);map.append(caption,diagram);
  function showHistoricalPair(first,second,counts){
    names.replaceChildren(el('strong',first),el('strong',second));
    lanes.replaceChildren();
    for(const [direction,count] of [['forward',counts.aToB],['reverse',counts.bToA]]){
      const lane=el('div'),svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');
      lane.dataset.motionDirection=direction;
      svg.setAttribute('viewBox','0 0 100 14');svg.setAttribute('preserveAspectRatio','none');
      if(count>0){
        const line=doc.createElementNS(svg.namespaceURI,'path'),tip=doc.createElementNS(svg.namespaceURI,'path');
        line.setAttribute('d','M 4 7 H 96');line.setAttribute('stroke-dasharray','4 3');
        tip.setAttribute('d',direction==='forward'?'M 89 2 L 96 7 L 89 12':'M 11 2 L 4 7 L 11 12');
        for(const glyph of [line,tip]){
          glyph.setAttribute('fill','none');glyph.setAttribute('stroke','currentColor');
          glyph.setAttribute('stroke-width','2');glyph.setAttribute('vector-effect','non-scaling-stroke');
        }
        svg.append(line,tip);
      }
      lane.append(svg,el('b',String(count)));lanes.append(lane);
    }
    map.hidden=false;
  }
  const clear=()=>{
    result.textContent='';directions.hidden=map.hidden=true;
    directions.replaceChildren();names.replaceChildren();lanes.replaceChildren();
  };
  function showDirection(from,to,count){
    const row=el('li'), route=el('span'), arrow=el('span','→'), badge=el('strong',
      count===1?'1 beobachtete Folge':count+' beobachtete Folgen');
    arrow.setAttribute('role','img');arrow.setAttribute('aria-label','gefolgt von');
    route.append(el('span',from),arrow,el('span',to));row.append(route,badge);directions.append(row);
  }
  result.setAttribute('role','status');
  let pending=false,generation=0;
  box.ontoggle=()=>{if(!box.open){generation++;clear();}};
  const sync=()=>{go.disabled=pending||!a.value||!b.value||a.value===b.value;};
  for(const select of [a,b])select.onchange=()=>{generation++;clear();sync();};
  go.onclick=async()=>{
    if(go.disabled||!active()||!box.open)return;
    const ax=a.value,bx=b.value,request=++generation,
      current=()=>request===generation&&box.isConnected&&box.open&&active()&&a.value===ax&&b.value===bx;
    pending=true;sync();clear();result.textContent='Freigaben und Recorder-Meldungen werden geprüft …';
    try{
      const counts=await read(ax,bx,current);
      if(!current())return;
      if(!counts){
        result.textContent='Kein auswertbarer Vergleich: je Zone muss genau ein exklusiver lesbarer Bewegungssensor mit auswertbaren Meldungen vorliegen.';
        return;
      }
      const first=a.selectedOptions[0].text,second=b.selectedOptions[0].text;
      showDirection(first,second,counts.aToB);
      showDirection(second,first,counts.bToA);
      showHistoricalPair(first,second,counts);
      directions.hidden=false;
      result.textContent=(counts.gaps?'Datenlücken vorhanden. ':'')+
        'Vollständige Abdeckung und nicht erkannte Bewegungen sind unbekannt. Null bedeutet: keine passende Folge in den verfügbaren Meldungen.';
    }finally{pending=false;sync();}
  };
  box.append(go,map,directions,result);host.replaceChildren(box);
  return ()=>{generation++;clear();};
}
