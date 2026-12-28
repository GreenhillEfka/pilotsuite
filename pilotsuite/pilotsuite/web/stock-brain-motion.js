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
// The owner supplies the already admitted stock inventory and Recorder rows.
function overviewInputs(zones){
  if(!Array.isArray(zones)||zones.length>128)return null;
  const binary=id=>typeof id==='string'&&/^binary_sensor\.[a-z0-9_]{1,192}$/.test(id);
  const anchors=new Set(),seen=new Set(),inputs=new Map();
  let members=0;
  for(const zone of zones){
    if(!binary(zone?.id)||anchors.has(zone.id)||!Array.isArray(zone.members))return null;
    anchors.add(zone.id);
    for(const row of zone.members){
      if(++members>2048||typeof row?.id!=='string'||inputs.has(row.id))return null;
      if(row.motionEligible===true){
        if(!binary(row.id)||seen.has(row.id)||inputs.size>=48)return null;
        inputs.set(row.id,zone.id);
      }
      seen.add(row.id);
    }
  }
  for(const id of anchors)if(inputs.has(id))return null;
  return inputs;
}
export function summarizeStockMotion(raw,pair,start,end){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||!pair||typeof pair!=='object'||Array.isArray(pair)||
      !Number.isFinite(start)||!Number.isFinite(end))return null;
  const overview=Object.hasOwn(pair,'zones');
  if(end-start!==(overview?21600000:WINDOW))return null;
  if(overview&&(!Number.isSafeInteger(start)||start<0||end>8.64e15||'a' in pair||'b' in pair))return null;
  const inputs=overview?overviewInputs(pair.zones):new Map([[pair.a,'a'],[pair.b,'b']]);
  if(!inputs||(overview?Object.keys(raw).some(id=>!inputs.has(id)):inputs.size!==2))return null;
  const marks=[],coverage=new Map(),edges=new Map(),known=new Map();
  const time=v=>typeof v==='number'?v*1000:typeof v==='string'&&(!overview||/(?:Z|[+-]\d\d:\d\d)$/.test(v))?Date.parse(v):NaN;
  let recorded=0,total=0;
  for(const [id,zone] of inputs){
    const rows=Object.hasOwn(raw,id)?raw[id]:[];
    if(!Array.isArray(rows))return null;
    total+=rows.length;
    if(overview?total>25000:rows.length>LIMIT)return null;
    const points=new Map();
    for(const row of rows){
      const rawTime=row?.lu??row?.last_updated,at=time(rawTime);
      if(!Number.isFinite(at))return null;
      if(overview&&((row.ei!==undefined&&row.ei!==id)||(row.entity_id!==undefined&&row.entity_id!==id)||
          ('s' in row&&'state' in row)||('a' in row&&'attributes' in row)||
          ('lu' in row&&'last_updated' in row)||('lc' in row&&'last_changed' in row)))return null;
      if(at<start||at>=end)continue;
      const native=row.s??row.state,attrs=row.a??row.attributes;
      const changed=overview?time('lc' in row?row.lc:'last_changed' in row?row.last_changed:rawTime):at;
      const valid=(native==='on'||native==='off')&&(overview?
        attrs?.device_class==='motion'&&!Object.hasOwn(attrs,'entity_id')&&
        (!Object.hasOwn(attrs,'restored')||attrs.restored===false)&&
        (!Object.hasOwn(attrs,'assumed_state')||attrs.assumed_state===false)&&
        Number.isFinite(changed)&&changed<=at:
        !row.a?.restored&&!row.a?.assumed_state&&!row.attributes?.restored&&!row.attributes?.assumed_state);
      const old=points.get(at);
      points.set(at,valid&&(old===undefined||(old?.state===native&&old.changed===changed))?{state:native,changed}:null);
    }
    if(!overview&&!points.size)return null;
    if(points.size)recorded++;
    if(overview){
      const row=coverage.get(zone)??{anchor:zone,assigned:0,recorded:0,usable:0};
      row.assigned++;
      if(points.size)row.recorded++;
      if([...points.values()].some(Boolean))row.usable++;
      coverage.set(zone,row);
    }
    for(const [at,point] of points)marks.push({at,id,point});
  }
  // Missing series count towards coverage. Every recorded series must be
  // known on both sides of the timestamp before a rise can join a sequence.
  marks.sort((a,b)=>a.at-b.at);
  let previous=null,gaps=recorded<inputs.size,covered=false;
  for(let i=0;i<marks.length;){
    const at=marks[i].at,rises=[],wasKnown=known.size===recorded;
    do{
      const {id,point}=marks[i++],old=known.get(id);
      if(!point||(overview&&old&&(old.state===point.state?old.changed!==point.changed:point.changed!==at))){
        gaps=true;known.delete(id);continue;
      }
      if(old?.state==='off'&&point.state==='on')rises.push(inputs.get(id));
      known.set(id,point);
    }while(i<marks.length&&marks[i].at===at);
    if(overview&&rises.length&&(!wasKnown||rises.length>1))gaps=true;
    if(known.size!==recorded||rises.length>1){previous=null;continue;}
    covered=true;
    if(wasKnown&&rises.length===1){
      const zone=rises[0];
      if(previous&&previous.zone!==zone&&at-previous.at<=GAP){
        const [a,b]=[previous.zone,zone].sort(),key=a+'\0'+b;
        const edge=edges.get(key)??{a,b,confirmed:false,a_to_b:0,b_to_a:0};
        if(previous.zone===a)edge.a_to_b++;else edge.b_to_a++;
        edges.set(key,edge);
      }
      // Adjacent pairs share a rise. A second sensor in the same zone advances it.
      previous={zone,at};
    }
  }
  if(!overview){
    const edge=edges.get('a\0b');
    return covered?{aToB:edge?.a_to_b??0,bToA:edge?.b_to_a??0,gaps,fullCoverage:false}:null;
  }
  const ordered=map=>[...map.keys()].sort().map(key=>map.get(key));
  return {schema:'pilotsuite-motion-routes/1',window_start:start/1000,window_end:end/1000,window_hours:6,
    max_gap_seconds:GAP/1000,assigned_inputs:inputs.size,recorded_inputs:recorded,
    zone_coverage:ordered(coverage),zones:ordered(edges),places:[],gaps:gaps||!covered,fullCoverage:false};
}
// Dormant until the direct owner issues a frozen snapshot for an explicit read.
// active(facade) synchronously returns that same object, or permanently null on
// loss of the actor, socket, visible view, registry or selection revision.
// The owner proves exclusive membership against the full inventory and binds
// each relevant decision to the current platform + unique_id before filtering.
export async function readStockMotionOverview(facade,active,end=Date.now()){
  if(!Number.isSafeInteger(end)||end<21600000||end>8.64e15||typeof active!=='function')return null;
  let timer;
  try{
    // Freezing leaves accessors callable. Check descriptors before reading or iterating.
    const data=(obj,key)=>{
      const d=Object.getOwnPropertyDescriptor(obj,key);
      return d&&Object.hasOwn(d,'value')?d:null;
    };
    const record=(obj,...keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
      [null,Object.prototype].includes(Object.getPrototypeOf(obj))&&Object.isFrozen(obj)&&
      keys.every(k=>Object.hasOwn(obj,k))&&Reflect.ownKeys(obj).every(k=>data(obj,k));
    const dense=(list,max)=>{
      if(!Array.isArray(list)||Object.getPrototypeOf(list)!==Array.prototype||list.length>max||
         !Object.isFrozen(list)||Reflect.ownKeys(list).length!==list.length+1)return false;
      for(let i=0;i<list.length;i++)if(!data(list,i))return false;
      return true;
    };
    const sender=()=>data(facade,'callWS')?.value,send=sender();
    if(typeof send!=='function')return null;
    const grant=active(facade);
    if(sender()!==send||!record(grant,'facade','zones')||grant.facade!==facade)return null;
    const {zones}=grant,identities=new Set();
    if(!dense(zones,128))return null;
    for(const zone of zones){
      if(!record(zone,'id','members')||!dense(zone.members,48))return null;
      for(const row of zone.members){
        if(!record(row,'id','motionEligible','decision','platform','unique_id')||
           row.motionEligible!==true||row.decision!=='relevant'||
           typeof row.platform!=='string'||!row.platform.trim()||
           typeof row.unique_id!=='string'||!row.unique_id.trim())return null;
        const key=JSON.stringify([row.platform,row.unique_id]);
        if(identities.has(key))return null;
        identities.add(key);
      }
    }
    const inputs=overviewInputs(zones);
    if(!inputs||new Set(inputs.values()).size<2)return null;
    const start=end-21600000;
    const request={type:'history/history_during_period',
      start_time:new Date(start).toISOString(),end_time:new Date(end).toISOString(),
      entity_ids:[...inputs.keys()],include_start_time_state:true,minimal_response:false,
      no_attributes:false,significant_changes_only:false};
    const current=()=>active(facade)===grant&&sender()===send;
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),12000);});
    if(!current())return null;
    const raw=await Promise.race([Reflect.apply(send,facade,[request]),timeout]);
    if(!current())return null;
    // Recorder can omit restored even with attributes. Coverage stays limited.
    return summarizeStockMotion(raw,{zones},start,end);
  }catch{return null;}finally{clearTimeout(timer);}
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
