/**
 * Shared detached passive local device inventory section.
 * The existing DeviceInventory projection and selected zone scope are the
 * sole ordinary data inputs; grouping rows are references, never repeated State rows.
 * Optional explicitly bound existing App history entries add only passive figures.
 * The exact existing House membership relation may add a local shared badge.
 */
import {validateCameraPreviewMetadata} from './zone-device-inventory.mjs';
import {currentReport,projectSourceComparison,projectThermostatHistory} from './measurement-history-projection.mjs';

const SCOPE=['zone_id','revision','snapshot_id'];
const ROLE={presence:'Anwesenheit',light:'Licht',lux:'Helligkeit'};
const BINDING={known:'Eindeutiger gemeldeter Bezug',unavailable:'Bezug ohne geeignete Meldung',
  absent:'Kein Bezug deklariert',ambiguous:'Mehrere deklarierte Bezüge, keine Auswahl'};
const REPORT={supplied:'Meldung geliefert',unknown:'Meldung unbekannt',
  unavailable:'Meldung nicht verfügbar',not_supplied:'Keine Meldung vorgelegt'};
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(v));
const id=v=>typeof v==='string'&&v.length>0&&v.trim()===v;
const rev=v=>id(v)||(Number.isSafeInteger(v)&&v>=0);
const arr=v=>Array.isArray(v)&&Array.from({length:v.length},(_,i)=>i).every(i=>Object.hasOwn(v,i));
const exact=(v,k)=>plain(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const scopeOK=v=>exact(v,SCOPE)&&id(v.zone_id)&&rev(v.revision)&&id(v.snapshot_id);
const sameScope=(a,b)=>scopeOK(a)&&scopeOK(b)&&SCOPE.every(k=>a[k]===b[k]);
const nullableId=v=>v===null||id(v);
const literal=v=>v===null||typeof v==='string';
const uniqueIds=a=>arr(a)&&a.every(id)&&new Set(a).size===a.length;

function checkRows(projection,expectedScope){
  if(!plain(projection)||projection.schema!=='pilotsuite.passive-zone-device-inventory/1'||
      !sameScope(projection.scope,expectedScope)||!arr(projection.rows))return null;
  const rows=new Map(),entities=new Set();
  for(const row of projection.rows){
    if(!plain(row)||!id(row.member_id)||!id(row.entity_id)||rows.has(row.member_id)||entities.has(row.entity_id)||
        !plain(row.membership)||row.membership.id!==row.member_id||!uniqueIds(row.membership.basis)||
        row.membership.basis.some(v=>!['direct','effective'].includes(v))||
        !Object.hasOwn(REPORT,row.report_status))return null;
    if(row.report===null){if(row.report_status!=='not_supplied')return null;}
    else{
      if(!plain(row.report)||row.report.id!==row.member_id||row.report.snapshot_id!==expectedScope.snapshot_id||
          !literal(row.report.state)||row.report_status==='not_supplied')return null;
      // Validate the supplied report status in both directions. No substitution
      // or classification of additional state values happens in this renderer.
      const state=row.report.state;
      const expectedStatus=state===null||state===''||state==='unknown'?'unknown':
        state==='unavailable'?'unavailable':'supplied';
      if(row.report_status!==expectedStatus)return null;
    }
    const n=row.native;
    if(n!==null&&(!plain(n)||n.member_id!==row.member_id||n.entity_id!==row.entity_id||
        n.snapshot_id!==expectedScope.snapshot_id||!nullableId(n.device_id)||!literal(n.device_label)||
        (n.device_id===null&&n.device_label!==null)||!nullableId(n.domain)||!nullableId(n.device_class)||!literal(n.label)||
        !arr(n.aliases)||!n.aliases.every(v=>typeof v==='string'&&v.trim().length>0)||
        !nullableId(n.original_target)))return null;
    if(n!==null){
      try{validateCameraPreviewMetadata(n);}catch{return null;}
    }
    rows.set(row.member_id,row);entities.add(row.entity_id);
  }
  return rows;
}

// Check only supplied group index/identity consistency. Never create or
// choose a category, device, role or reference on behalf of the producer.
function checkGroups(p,rows){
  const hasRefs=ids=>uniqueIds(ids)&&ids.every(id=>rows.has(id));
  if(!arr(p.domain_groups)||!arr(p.device_groups)||!arr(p.role_groups)||
      !hasRefs(p.unassigned_device_member_ids)||!hasRefs(p.unassigned_role_member_ids))return false;
  const domainKeys=new Set(), domainMembers=new Set();
  for(const g of p.domain_groups){
    if(!plain(g)||!nullableId(g.domain)||domainKeys.has(g.domain)||!arr(g.classes))return false;
    domainKeys.add(g.domain);
    const classKeys=new Set();
    for(const c of g.classes){
      if(!plain(c)||!nullableId(c.device_class)||classKeys.has(c.device_class)||!hasRefs(c.member_ids)||!c.member_ids.length)return false;
      classKeys.add(c.device_class);
      for(const mid of c.member_ids){
        const row=rows.get(mid);
        if(domainMembers.has(mid)||(row.native?.domain??null)!==g.domain||
            (row.native?.device_class??null)!==c.device_class)return false;
        domainMembers.add(mid);
      }
    }
  }
  if(domainMembers.size!==rows.size)return false;
  const deviceKeys=new Set(),deviceMembers=new Set();
  for(const g of p.device_groups){
    if(!plain(g)||!id(g.device_id)||deviceKeys.has(g.device_id)||!literal(g.label)||!hasRefs(g.member_ids)||!g.member_ids.length)return false;
    deviceKeys.add(g.device_id);
    let suppliedLabel=false;
    for(const mid of g.member_ids){
      const native=rows.get(mid).native;
      if(deviceMembers.has(mid)||native?.device_id!==g.device_id)return false;
      if(native.device_label!==null){
        if(native.device_label!==g.label)return false;
        suppliedLabel=true;
      }
      deviceMembers.add(mid);
    }
    if(g.label!==null&&!suppliedLabel)return false;
  }
  for(const mid of p.unassigned_device_member_ids){
    if(deviceMembers.has(mid)||(rows.get(mid).native?.device_id??null)!==null)return false;
    deviceMembers.add(mid);
  }
  if(deviceMembers.size!==rows.size)return false;
  const roleKeys=new Set(),declaredRoleMembers=new Set();
  for(const g of p.role_groups){
    if(!plain(g)||!Object.hasOwn(ROLE,g.role)||
        (g.role==='presence'?g.module_id!==null:!id(g.module_id))||
        !plain(g.binding)||g.binding.role!==g.role||!Object.hasOwn(BINDING,g.binding.status)||
        !arr(g.references)||!hasRefs(g.member_ids))return false;
    const key=JSON.stringify([g.module_id,g.role]);
    if(roleKeys.has(key))return false;
    roleKeys.add(key);
    const refs=new Set(),groupMembers=new Set();
    for(const r of g.references){
      if(!plain(r)||!id(r.reference_id)||refs.has(r.reference_id)||!hasRefs(r.member_ids)||
          (r.report_member_id!==null&&!rows.has(r.report_member_id)))return false;
      refs.add(r.reference_id);
      r.member_ids.forEach(mid=>groupMembers.add(mid));
      if(r.report_member_id!==null)groupMembers.add(r.report_member_id);
    }
    if(!uniqueIds(g.binding.reference_ids)||g.binding.reference_ids.length!==refs.size||
        !g.binding.reference_ids.every(ref=>refs.has(ref))||
        !(g.member_ids.length===groupMembers.size&&g.member_ids.every(mid=>groupMembers.has(mid))))return false;
    if(['absent','ambiguous'].includes(g.binding.status)){
      if(g.binding.reference_id!==null||g.binding.report_member_id!==null||
          (g.binding.status==='absent'?g.references.length!==0:g.references.length<2))return false;
    }else{
      const selected=g.references.find(r=>r.reference_id===g.binding.reference_id);
      if(!selected||g.references.length!==1||selected.report_member_id!==g.binding.report_member_id||
          (g.binding.status==='known'&&(g.binding.report_member_id===null||
            rows.get(g.binding.report_member_id)?.report_status!=='supplied')))return false;
    }
    g.member_ids.forEach(mid=>declaredRoleMembers.add(mid));
  }
  // Every actual inventory includes the single zone-wide presence declaration,
  // even when absent. Existing roleKeys rejects any duplicate of this group.
  if(!roleKeys.has(JSON.stringify([null,'presence'])))return false;
  for(const mid of p.unassigned_role_member_ids){
    if(declaredRoleMembers.has(mid))return false;
    declaredRoleMembers.add(mid);
  }
  return declaredRoleMembers.size===rows.size;
}

const STYLE={
  section:'display:grid;gap:.75rem;min-width:0;overflow-wrap:anywhere',
  grid:'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.5rem;list-style:none;padding:0;margin:0',
  list:'display:grid;gap:.35rem;list-style:none;padding:0;margin:0',
  card:'border:1px solid var(--divider-color,#8886);border-radius:.65rem;padding:.65rem;min-width:0;overflow-wrap:anywhere;display:grid;gap:.45rem',
  compactCard:'border-bottom:1px solid var(--divider-color,#8886);padding:.45rem .15rem;min-width:0;overflow-wrap:anywhere;display:grid;gap:.2rem',
  memberGroup:'display:grid;gap:.4rem;min-width:0;margin:.55rem 0',
  summary:'display:flex;gap:.2rem .65rem;align-items:baseline;justify-content:space-between;flex-wrap:wrap;min-width:0',
  metadata:'display:flex;gap:.1rem .7rem;align-items:baseline;flex-wrap:wrap;min-width:0',
  subgroupTitle:'font-size:.92rem;font-weight:600;margin:.05rem 0;overflow-wrap:anywhere',
  group:'border:1px solid var(--divider-color,#8886);border-radius:.4rem;padding:.45rem;min-width:0',
  title:'font-weight:600;margin:.05rem 0',
  muted:'font-size:.86rem;margin:.05rem 0;overflow-wrap:anywhere',
  value:'font-weight:600;margin:.2rem 0;overflow-wrap:anywhere',
};
function create(document,tag,cls,content,style){
  const el=document.createElement(tag);el.className=cls;
  if(content!==undefined)el.textContent=content;
  if(style)el.setAttribute('style',style);
  return el;
}
function itemText(document,cls,value){
  return create(document,'p',cls,value,STYLE.muted);
}
const displayLiteral=(value,fallback)=>typeof value==='string'&&value.trim()!==''?value:fallback;
const unknown='nicht angegeben';
const basisText=b=>b.length?b.map(v=>v==='direct'?'direkt angegeben':'wirksam angegeben').join(' · ')
  :'nicht angegeben';
function referenceList(document,ids,rows){
  const result=create(document,'ul','ps-device-inventory__member-refs',undefined,STYLE.list);
  for(const mid of ids){
    const row=rows.get(mid);
    const label=displayLiteral(row.native?.label,mid);
    const item=create(document,'li','ps-device-inventory__member-ref',
      label===mid?mid:label+' ('+mid+')',STYLE.muted);
    item.setAttribute('data-member-ref',mid);
    result.append(item);
  }
  return result;
}
// Optional history figures consume only existing explicitly bound App
// history results. Never obtain a sample, re-project coverage or use a
// current report as a recorded point.
const HISTORY_SCOPE=[...SCOPE,'module_id'];
const HISTORY_KEYS=['schema','context','binding','window','coverage','carry_in','points',
  'segments','gaps','last_recorded_point','current_report','statement_limit'];
const HISTORY_CONTEXT=['scope','member_id','reference_id','source_id','unit','time_basis'];
const REPORT_KEYS=['id','snapshot_id','state','numeric','unit','brightnessPct','source_id','reported_at'];
const tick=v=>Number.isSafeInteger(v)&&v>=0;
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const primitive=v=>v===null||typeof v==='string'||finite(v);
const sameModuleScope=(a,b)=>exact(a,HISTORY_SCOPE)&&exact(b,HISTORY_SCOPE)&&
  id(a.module_id)&&id(b.module_id)&&HISTORY_SCOPE.every(k=>a[k]===b[k]);
const localModuleScope=(s,z)=>exact(s,HISTORY_SCOPE)&&id(s.module_id)&&SCOPE.every(k=>s[k]===z[k]);
const sameReport=(a,b)=>a===null&&b===null||
  exact(a,REPORT_KEYS)&&exact(b,REPORT_KEYS)&&REPORT_KEYS.every(k=>primitive(a[k])&&Object.is(a[k],b[k]));
const GAP_STATUS=['unknown','unavailable','missing'];

// Check the supplied closed presentation record and membership only. A
// contradictory segment is withheld; no substitute segment is constructed.
function checkedHistory(entry,mid,row,scope){
  if(!exact(entry,['request_id','scope','result'])||!id(entry.request_id)||
      !localModuleScope(entry.scope,scope))return null;
  const r=entry.result,c=r?.context,w=r?.window;
  if(!exact(r,HISTORY_KEYS)||r.schema!=='pilotsuite.passive-measurement-history/1'||
      !exact(c,HISTORY_CONTEXT)||!sameModuleScope(c.scope,entry.scope)||c.member_id!==mid||
      !nullableId(c.reference_id)||!id(c.source_id)||!id(c.unit)||c.time_basis!=='unix_epoch_us'||
      r.binding!==(c.reference_id===null?'declared_zone_member':'declared_module_reference')||
      !exact(w,['start_us','end_us'])||!tick(w.start_us)||!tick(w.end_us)||w.start_us>=w.end_us||
      !arr(r.coverage)||!r.coverage.length||!arr(r.points)||!arr(r.gaps)||!arr(r.segments)||
      typeof r.statement_limit!=='string')return null;
  const current=r.current_report;
  if(!exact(current,['status','same_unit','report'])||!sameReport(current.report,row.report))return null;
  const expectedCurrent=currentReport(row.report,c.unit);
  if(current.status!==expectedCurrent.status||current.same_unit!==expectedCurrent.same_unit)return null;
  // The actual current report is a separate canonical copy; its native source
  // and unit may legitimately differ from the historical context.
  let boundary=w.start_us;
  for(const s of r.coverage){
    if(!exact(s,['start_us','end_us','status'])||s.start_us!==boundary||!tick(s.end_us)||
        s.end_us<=s.start_us||s.end_us>w.end_us||
        !['covered','unknown','unavailable','not_declared'].includes(s.status))return null;
    boundary=s.end_us;
  }
  if(boundary!==w.end_us)return null;
  const inWindow=t=>tick(t)&&t>=w.start_us&&t<=w.end_us;
  const ids=new Set(),times=new Map();
  let prev=null;
  for(const p of r.points){
    if(!exact(p,['sample_id','timestamp_us','value','unit'])||!id(p.sample_id)||
        !inWindow(p.timestamp_us)||!finite(p.value)||p.unit!==c.unit||ids.has(p.sample_id)||
        (prev&&(p.timestamp_us<prev.timestamp_us||
          (p.timestamp_us===prev.timestamp_us&&
            (!Object.is(p.value,prev.value)||p.sample_id<=prev.sample_id)))))return null;
    prev=p;ids.add(p.sample_id);times.set(p.timestamp_us,p);
  }
  prev=null;
  for(const g of r.gaps){
    if(!exact(g,['sample_id','timestamp_us','status','unit'])||!id(g.sample_id)||
        !inWindow(g.timestamp_us)||!GAP_STATUS.includes(g.status)||(g.unit!==null&&g.unit!==c.unit)||
        ids.has(g.sample_id)||times.has(g.timestamp_us)||
        (prev&&(g.timestamp_us<prev.timestamp_us||
          (g.timestamp_us===prev.timestamp_us&&
            (g.status!==prev.status||g.unit!==prev.unit||g.sample_id<=prev.sample_id)))))return null;
    prev=g;ids.add(g.sample_id);
  }
  const carry=r.carry_in;
  if(carry!==null&&(!exact(carry,['sample_id','timestamp_us','status','value','unit'])||
      !id(carry.sample_id)||ids.has(carry.sample_id)||!tick(carry.timestamp_us)||carry.timestamp_us>=w.start_us||
      (carry.status==='recorded'?(!finite(carry.value)||carry.unit!==c.unit):
        (!GAP_STATUS.includes(carry.status)||carry.value!==null||(carry.unit!==null&&carry.unit!==c.unit)))))return null;
  const last=r.last_recorded_point;
  if(!r.points.length){if(last!==null)return null;}
  else {
    const p=r.points[r.points.length-1];
    if(!exact(last,['timestamp_us','value','unit','sample_ids'])||
        !Object.is(last.timestamp_us,p.timestamp_us)||!Object.is(last.value,p.value)||
        last.unit!==p.unit||!uniqueIds(last.sample_ids))return null;
    let first=r.points.length-1;
    while(first>0&&r.points[first-1].timestamp_us===p.timestamp_us)first--;
    const same=r.points.slice(first);
    if(last.sample_ids.length!==same.length||!same.every((x,i)=>last.sample_ids[i]===x.sample_id))return null;
  }
  // Accept only supplied ordered point index segments, and reject a segment
  // that crosses an explicitly supplied missing-coverage span or gap record.
  // This is a negative consistency check, not a reconstruction of segments.
  const breaks=r.coverage.filter(s=>s.status!=='covered');
  let next=0,bi=0,gi=0;
  for(const segment of r.segments){
    if(!exact(segment,['point_indices'])||!arr(segment.point_indices)||!segment.point_indices.length)return null;
    let previous=null;
    for(const i of segment.point_indices){
      if(!tick(i)||i!==next||i>=r.points.length)return null;
      next++;
      const point=r.points[i];
      if(previous){
        const a=previous.timestamp_us,b=point.timestamp_us;
        while(bi<breaks.length&&breaks[bi].end_us<=a)bi++;
        if(a<b&&bi<breaks.length&&breaks[bi].start_us<b)return null;
        while(gi<r.gaps.length&&r.gaps[gi].timestamp_us<a)gi++;
        if(gi<r.gaps.length&&r.gaps[gi].timestamp_us<=b)return null;
      }
      previous=point;
    }
  }
  if(next!==r.points.length)return null;
  return r;
}

function localHistories(bindings,rows,scope){
  const found=new Map(),requests=new Set();
  if(bindings===undefined||!arr(bindings))return found;
  for(const b of bindings){
    if(!exact(b,['member_id','request_id','entry'])||!id(b.member_id)||!id(b.request_id)||
        !rows.has(b.member_id)||found.has(b.member_id)||requests.has(b.request_id)||
        b.entry?.request_id!==b.request_id||!checkedHistory(b.entry,b.member_id,rows.get(b.member_id),scope))
      return new Map(); // optional group is invalid; ordinary cards remain
    found.set(b.member_id,b.entry);
    requests.add(b.request_id);
  }
  return found;
}

const numberText=v=>Object.is(v,-0)?'-0':String(v);
function timeText(us){
  const remainder=us%1000, ms=(us-remainder)/1000;
  const iso=new Date(ms).toISOString().replace(/Z$/,String(remainder).padStart(3,'0')+'Z');
  return iso.replace(/(\.\d*?[1-9])0+Z$/,'$1Z').replace(/\.0+Z$/,'Z').replace('T',' ').replace('Z',' UTC');
}
const SVG_NS='http://www.w3.org/2000/svg';
function svgNode(document,tag,klass,attrs){
  const element=document.createElementNS(SVG_NS,tag);
  element.setAttribute('class',klass);
  for(const [k,v] of Object.entries(attrs))element.setAttribute(k,String(v));
  return element;
}
const coord=v=>String(Math.round(v*1000)/1000);

// Bind a single figure to the normalized report of the already mounted row.
// Keep exactly the chart and membership checks used by the full inventory.
export function renderSelectedHistory(document,scope,report,binding){
  if(!scopeOK(scope)||!id(report?.id)||report.snapshot_id!==scope.snapshot_id)return null;
  const rows=new Map([[report.id,{report}]]);
  const entry=localHistories([binding],rows,scope).get(report.id);
  return entry?historyFigure(document,entry):null;
}

function historyFigure(document,entry){
  const r=entry.result,prefix='ps-device-inventory__history';
  const figure=create(document,'figure',prefix,undefined,'margin:.55rem 0 0;display:grid;gap:.2rem;min-width:0;max-width:100%;overflow-wrap:anywhere');
  figure.setAttribute('data-history-request-id',entry.request_id);
  const hasGaps=r.gaps.length>0||r.coverage.some(c=>c.status!=='covered');
  const status=r.points.length?(hasGaps?'recorded_with_gaps':'recorded'):(hasGaps?'unknown':'empty_covered');
  figure.setAttribute('data-history-status',status);
  figure.append(create(document,'figcaption',prefix+'-title','Messverlauf (aufgezeichnet)',STYLE.title),
    itemText(document,prefix+'-window','Zeitraum: '+timeText(r.window.start_us)+' – '+timeText(r.window.end_us)));
  if(!r.points.length){
    figure.append(itemText(document,prefix+'-availability',hasGaps?
      'Keine vorgelegten Messpunkte; Zeitabdeckung oder Messwerte nicht vollständig belegt.':
      'Keine Messpunkte im als abgedeckt gemeldeten Zeitraum vorgelegt.'));
  }else{
    if(typeof document.createElementNS==='function'){
      // Map original finite values and actual timestamps to a small fixed
      // viewBox. Scale first to avoid overflow for opposite extreme values.
      let min=Infinity,max=-Infinity,scale=0;
      for(const p of r.points){min=Math.min(min,p.value);max=Math.max(max,p.value);scale=Math.max(scale,Math.abs(p.value));}
      const low=scale===0?0:min/scale,high=scale===0?0:max/scale;
      const duration=r.window.end_us-r.window.start_us;
      // Only the selected Recorder card. Uniform unknown coverage describes
      // the window, not a missing reading. Never annotate past a real gap.
      const end=r.last_recorded_point,value=numberText(end.value)+' '+end.unit;
      const uncertain=r.coverage.length===1&&r.coverage[0].status==='unknown';
      const lines=[];
      if(r.context.source_id==='HA Recorder'&&entry.scope.module_id==='Messverlauf'&&
          value.length<=11&&/^-?\d+(?:\.\d+)? [a-zA-Z0-9°µμΩ%²³/·]+$/.test(value)&&
          !r.gaps.some(g=>g.timestamp_us>end.timestamp_us)&&
          (uncertain||!r.coverage.some(c=>c.end_us>end.timestamp_us&&c.status!=='covered'))){
        if(uncertain)lines.push('zuletzt',value,'· '+timeText(end.timestamp_us).slice(11,16)+' UTC');
        else lines.push(value);
      }
      // Reserve a column beyond every point, scaling the time axis uniformly.
      const width=lines.length?192-9*Math.max(...lines.map(s=>s.length)):196;
      const xy=r.points.map(p=>{
        const x=12+width*((p.timestamp_us-r.window.start_us)/duration);
        const ratio=low===high ? .5 : ((p.value/scale-low)/(high-low));
        return {x:coord(x),y:coord(10+64*(1-ratio))};
      });
      const svg=svgNode(document,'svg',prefix+'-plot',{viewBox:'0 0 220 84',role:'img',focusable:'false',
        'aria-label':'Aufgezeichnete Messpunkte: '+r.points.length+'; Segmente: '+r.segments.length,
        style:'display:block;width:100%;height:auto;max-height:6rem;min-width:0'});
      for(const segment of r.segments){
        if(segment.point_indices.length>1){
          svg.append(svgNode(document,'polyline',prefix+'-segment',{
            points:segment.point_indices.map(i=>xy[i].x+','+xy[i].y).join(' '),
            fill:'none',stroke:'var(--primary-text-color,#555)','stroke-width':'1.4','stroke-linecap':'round','stroke-linejoin':'round'}));
        }
      }
      for(let i=0;i<xy.length;i++){
        const last=i===xy.length-1;
        svg.append(svgNode(document,'circle',prefix+'-point'+(last?' '+prefix+'-latest':''),{
          cx:xy[i].x,cy:xy[i].y,r:last?'4':'1.7',fill:last?'var(--primary-color,#1489b8)':'var(--primary-text-color,#555)',
          stroke:last?'var(--card-background-color,#fff)':'none','stroke-width':last?'1.2':'0',
          'data-point-index':i,...(last?{'data-latest-recorded':'true'}:{})}));
      }
      if(lines.length){
        const point=xy.at(-1),offset=lines.length===1?0:17;
        const top=Math.max(15,Math.min(79-offset*2,Number(point.y)+5-offset));
        lines.forEach((text,i)=>{
          const label=svgNode(document,'text',prefix+'-annotation',{
            x:coord(Number(point.x)+10),y:coord(top+17*i),fill:'var(--ps-text,currentColor)',
            'font-family':'monospace','font-size':'14','font-weight':text===value?'bold':'normal',
            textLength:9*text.length,lengthAdjust:'spacingAndGlyphs','aria-hidden':'true'});
          label.textContent=text;
          svg.append(label);
        });
      }
      figure.append(svg);
    }else{
      figure.append(itemText(document,prefix+'-unavailable-plot','Diagrammdarstellung nicht verfügbar.'));
    }
    const last=r.last_recorded_point;
    figure.append(create(document,'p',prefix+'-latest-value',
      'Letzter aufgezeichneter Messpunkt: '+numberText(last.value)+' '+last.unit,
      STYLE.value+';color:var(--primary-color,#1489b8)'),
      itemText(document,prefix+'-latest-time','Messzeit: '+timeText(last.timestamp_us)));
  }
  if(hasGaps)figure.append(itemText(document,prefix+'-gap-note',
    'Lücken und unbelegte Zeitabschnitte bleiben getrennt; keine Zwischenwerte.'));
  if(r.carry_in!==null)figure.append(itemText(document,prefix+'-carry-note',
    'Eine frühere Meldung vor dem Zeitraum bleibt getrennt und wird nicht eingezeichnet.'));
  figure.append(itemText(document,prefix+'-limit','Aktuelle Gerätemeldung bleibt separat; keine Hochrechnung.'));
  return figure;
}

// Classify presentation solely from the already validated explicit domain and
// membership basis. A role, entity name or native prefix cannot make a row
// a directly assigned light, a sensor or any other category.
const isDirectLight=row=>row.native?.domain==='light'&&row.membership.basis.includes('direct');
const isSensor=row=>row.native?.domain==='sensor'||row.native?.domain==='binary_sensor';
const inventoryLabels={automation:'Automationen',scene:'Szenen',script:'Skripte',timer:'Timer',
  input_number:'Zahlenhelfer',input_boolean:'Schalthelfer',input_select:'Auswahlhelfer',input_datetime:'Datums- und Zeithelfer'};
const domainHeading=(domain,folded)=>{
  if(folded&&Object.hasOwn(inventoryLabels,domain))return inventoryLabels[domain];
  const labels={light:'Weitere Leuchten',climate:'Klima',media_player:'Medien',
    switch:'Schalter',vacuum:'Reinigungsgeräte',camera:'Kameras',
    cover:'Beschattung',fan:'Ventilatoren',humidifier:'Luftfeuchte-Geräte'};
  return Object.hasOwn(labels,domain)?labels[domain]:'Weitere Geräte · '+domain;
};

// House already reconciled the one supplied snapshot. Use only its explicit
// membership relation for a local badge; neither a global State value nor
// a device label/ID proves another membership. Optional malformed data is
// neutral and never hides the existing local card or changes its formatter.
function sharedZoneMemberships(house,rows,scope){
  const none=new Map();
  if(!exact(house,['schema','snapshot_id','zones','members','statement_limit'])||
      house.schema!=='pilotsuite.passive-house-state/1'||house.snapshot_id!==scope.snapshot_id||
      !arr(house.zones)||!arr(house.members))return none;
  const validBasis=b=>uniqueIds(b)&&b.every(v=>v==='direct'||v==='effective');
  const sameBasis=(a,b)=>validBasis(a)&&validBasis(b)&&a.length===b.length&&a.every(v=>b.includes(v));
  const zones=new Map(),members=new Map();
  for(const z of house.zones){
    if(!plain(z)||!id(z.zone_id)||!rev(z.revision)||z.snapshot_id!==scope.snapshot_id||
        zones.has(z.zone_id)||!arr(z.memberships))return none;
    const local=new Map();
    for(const m of z.memberships){
      if(!exact(m,['id','basis'])||!id(m.id)||local.has(m.id)||!validBasis(m.basis))return none;
      local.set(m.id,m.basis);
    }
    zones.set(z.zone_id,{revision:z.revision,local});
  }
  const selected=zones.get(scope.zone_id);
  if(!selected||!Object.is(selected.revision,scope.revision)||
      selected.local.size!==rows.size||
      [...rows].some(([mid,row])=>!selected.local.has(mid)||
        !sameBasis(selected.local.get(mid),row.membership.basis)))return none;
  for(const m of house.members){
    if(!exact(m,['id','snapshot_id','memberships','report'])||!id(m.id)||
        m.snapshot_id!==scope.snapshot_id||members.has(m.id)||!arr(m.memberships))return none;
    members.set(m.id,m);
  }
  const shared=new Map();
  for(const [mid,row] of rows){
    const m=members.get(mid);
    if(!m)return none;
    const actual=new Set();
    for(const link of m.memberships){
      if(!exact(link,['zone_id','revision','basis','report_supplied'])||!id(link.zone_id)||
          !rev(link.revision)||typeof link.report_supplied!=='boolean'||actual.has(link.zone_id))return none;
      const z=zones.get(link.zone_id);
      if(!z||!Object.is(z.revision,link.revision)||!z.local.has(mid)||
          !sameBasis(z.local.get(mid),link.basis)||
          (link.zone_id===scope.zone_id&&link.report_supplied!==(row.report!==null)))return none;
      actual.add(link.zone_id);
    }
    if(!actual.has(scope.zone_id)||
        [...zones].some(([z,v])=>v.local.has(mid)!==actual.has(z)))return none;
    if(actual.size>1)shared.set(mid,actual.size);
  }
  return shared;
}

// The caller admits the live reading against the current zone and member.
// Update both pieces of the report in place, including an initially
// unavailable member for which rowCard did not create a value element.
export function refreshInventoryReport(card,id,state,text){
  if(!card?.isConnected||card.getAttribute('data-member-id')!==id)return;
  const status=card.querySelector('.ps-device-inventory__report-status');
  if(!status)return;
  const kind=state==null||state===''||state==='unknown'?'unknown':
    state==='unavailable'?'unavailable':'supplied';
  let value=card.querySelector('.ps-device-inventory__report-value');
  if(kind==='supplied'){
    if(!value){
      value=create(card.ownerDocument,'p','ps-device-inventory__report-value',text,STYLE.value);
      status.before(value);
    }else value.textContent=text;
  }else value?.remove();
  card.setAttribute('data-report-status',kind);
  status.textContent=REPORT[kind];
}

function rowCard(document,row,formatter,history,sharedCount){
  const card=create(document,'li','ps-device-inventory__member-row',undefined,
    isSensor(row)?STYLE.compactCard:STYLE.card);
  card.setAttribute('data-member-id',row.member_id);
  card.setAttribute('data-report-status',row.report_status);
  const title=displayLiteral(row.native?.label,row.entity_id);
  const summary=create(document,'div','ps-device-inventory__member-summary',undefined,STYLE.summary);
  summary.append(create(document,'h5','ps-device-inventory__member-title',title,STYLE.title));
  if(row.report_status==='supplied'){
    if(typeof formatter!=='function')throw new TypeError('Expected existing passive state formatter.');
    const value=formatter(row.report);
    if(typeof value!=='string')throw new TypeError('Expected literal formatted passive state.');
    summary.append(create(document,'p','ps-device-inventory__report-value',value,STYLE.value));
  }
  summary.append(itemText(document,'ps-device-inventory__report-status',REPORT[row.report_status]));
  if(sharedCount!==undefined){
    const badge=itemText(document,'ps-device-inventory__shared-zones',
      'In mehreren Zonen genutzt · '+sharedCount+' ausdrücklich zugeordnete Zonen in dieser Ansicht; kein Nachweis aktueller Nutzung.');
    badge.setAttribute('data-zone-membership-count',String(sharedCount));
    summary.append(badge);
  }
  const metadata=create(document,'div','ps-device-inventory__member-metadata',undefined,STYLE.metadata);
  metadata.append(itemText(document,'ps-device-inventory__entity-id','Entität: '+row.entity_id),
    itemText(document,'ps-device-inventory__stable-member','Mitglied: '+row.member_id),
    itemText(document,'ps-device-inventory__basis','Mitgliedschaft: '+basisText(row.membership.basis)));
  if(row.native===null)metadata.append(itemText(document,'ps-device-inventory__native-unknown','Keine Zusatzmetadaten vorgelegt.'));
  else {
    const n=row.native;
    metadata.append(itemText(document,'ps-device-inventory__category','Domäne: '+(n.domain??unknown)),
      itemText(document,'ps-device-inventory__device-class','Geräteklasse: '+(n.device_class??unknown)),
      itemText(document,'ps-device-inventory__device-id','Geräte-ID: '+(n.device_id??unknown)));
    metadata.append(itemText(document,'ps-device-inventory__device-label','Gerätebezeichnung: '+(n.device_label??unknown)));
    if(n.aliases.length)metadata.append(itemText(document,'ps-device-inventory__aliases','Weitere Namen: '+n.aliases.join(' · ')));
    if(Object.hasOwn(n,'camera_preview')){
      const p=n.camera_preview;
      metadata.append(itemText(document,'ps-device-inventory__camera-preview-kind',
        'Vorschauart: '+(p.preview_kind==='still'?'Standbild gemeldet':'unbekannt')),
        itemText(document,'ps-device-inventory__camera-captured-at',
          'Aufnahmezeit: '+(p.captured_at===null?'unbekannt':p.captured_at+' (gemeldet)')));
      if(p.reported_at!==null)metadata.append(itemText(document,'ps-device-inventory__camera-reported-at',
        'Zeit der Vorschau-Meldung: '+p.reported_at+' (gemeldet)'));
      if(p.fetched_at!==null)metadata.append(itemText(document,'ps-device-inventory__camera-fetched-at',
        'Abrufzeit laut Metadaten: '+p.fetched_at));
      metadata.append(itemText(document,'ps-device-inventory__camera-preview-limit',
        'Vorschau-Metadaten; kein Nachweis des Bildinhalts oder seiner Aktualität.'));
    }
  }
  metadata.append(itemText(document,'ps-device-inventory__original-target','Original-Ziel (nur Referenz): '+(row.native?.original_target??unknown)));
  card.append(summary,metadata);
  if(history!==undefined)card.append(historyFigure(document,history));
  return card;
}
function groupBox(document,label,cls,count=null){
  const section=create(document,count===null?'section':'details',cls,undefined,STYLE.group);
  section.append(create(document,count===null?'h4':'summary','ps-device-inventory__group-heading',
    count===null?label:label+' · '+count,STYLE.title));
  return section;
}

// Prepare the existing canonical rows in producer order first. This retains
// exact formatter-call order and identity. The presentation groups move the
// existing detached row objects; they never create a second State row.
function memberGroups(document,projection,stockSnapshotText,histories,shared,folded){
  const cards=new Map(projection.rows.map(row=>[
    row.member_id,rowCard(document,row,stockSnapshotText,histories.get(row.member_id),shared.get(row.member_id))
  ]));
  const box=groupBox(document,'Geräte und Sensoren','ps-device-inventory__members');
  const used=new Set();
  function appendGroup(kind,label,ids,compact=false,domain=null){
    if(!ids.length)return;
    const group=create(document,folded?'details':'section','ps-device-inventory__member-group',
      undefined,folded?undefined:STYLE.memberGroup);
    group.setAttribute('data-device-group-kind',kind);
    group.setAttribute('aria-label',label);
    if(domain!==null)group.setAttribute('data-domain',domain);
    group.append(create(document,folded?'summary':'p','ps-device-inventory__member-group-title',
      folded?label+' · '+ids.length:label,STYLE.subgroupTitle));
    const list=create(document,'ul','ps-device-inventory__rows',undefined,compact?STYLE.list:STYLE.grid);
    list.setAttribute('aria-label',label);
    for(const mid of ids){used.add(mid);list.append(cards.get(mid));}
    group.append(list);box.append(group);
  }
  appendGroup('direct-light','Direkt zugeordnete Beleuchtung',
    projection.rows.filter(isDirectLight).map(row=>row.member_id),false,'light');
  appendGroup('sensors','Sensoren und Binärsensoren',
    projection.rows.filter(isSensor).map(row=>row.member_id),true);
  // Preserve the supplied domain grouping order and the producer's row order
  // inside each remaining domain. Null domain stays visibly unspecified.
  for(const domain of projection.domain_groups){
    const members=new Set(domain.classes.flatMap(c=>c.member_ids));
    const remaining=projection.rows.filter(row=>members.has(row.member_id)&&!used.has(row.member_id))
      .map(row=>row.member_id);
    appendGroup(domain.domain===null?'unclassified':'domain',
      domain.domain===null?'Keine Domäne angegeben':domainHeading(domain.domain,folded),remaining,false,domain.domain);
  }
  return box;
}

/** One canonical local member card, optional original reference text only. */
export function renderZoneDeviceInventory(document,projection,expectedScope,{stockSnapshotText,historyBindings,houseState}={}){
  if(!document||typeof document.createElement!=='function')throw new TypeError('Expected injected document.');
  const outer=create(document,'section','ps-device-inventory',undefined,STYLE.section);
  outer.setAttribute('aria-label','Geräte und Entitäten');
  const rows=checkRows(projection,expectedScope);
  const valid=rows&&checkGroups(projection,rows);
  // The HA zone already provides quick controls and search. Keep its full
  // inventory mounted, so direct links can reveal the same card and its form.
  const folded=valid&&rows.size>0&&!!document.getElementById?.('ps-jumps');
  const content=folded?create(document,'details','ps-inventory-fold'):outer;
  if(folded){
    content.append(create(document,'summary','ps-inventory-summary',
      'Zoneninventar · '+rows.size+(rows.size===1?' Entität':' Entitäten'),STYLE.title));
    outer.append(content);
  }else outer.append(create(document,'h3','ps-device-inventory__heading','Geräte und Entitäten',STYLE.title));
  content.append(itemText(document,'ps-device-inventory__limit',
      'Lokale Mitgliedschaften und ausdrücklich gelieferte Metadaten. Mehrere lokale Bezüge zu einer Geräte-ID sind kein Nachweis zusätzlicher Geräte oder anderer Zonen. Gruppen verweisen auf die Mitgliedseinträge; sie zeigen keine weitere Zustandsmessung.'));
  if(!valid){
    outer.setAttribute('data-inventory-status','unavailable');
    outer.append(itemText(document,'ps-device-inventory__neutral','Kein zugeordnetes Geräteinventar verfügbar.'));
    return outer;
  }
  outer.setAttribute('data-inventory-status','supplied');
  const histories=localHistories(historyBindings,rows,expectedScope);
  if(!rows.size)outer.append(itemText(document,'ps-device-inventory__neutral','Keine lokalen Mitgliedseinträge vorgelegt.'));
  else content.append(memberGroups(document,projection,stockSnapshotText,histories,
    sharedZoneMemberships(houseState,rows,expectedScope),folded));

  if(projection.device_groups.length||projection.unassigned_device_member_ids.length){
  const count=projection.device_groups.length,unassigned=projection.unassigned_device_member_ids.length;
  const devices=groupBox(document,'Gerätebezüge','ps-device-inventory__devices',
    folded?count+(count===1?' Gerät':' Geräte')+(unassigned?' · '+unassigned+' ohne Geräte-ID':''):null);
  for(const g of projection.device_groups){
    const box=create(document,'div','ps-device-inventory__device-group',undefined,STYLE.group);
    box.append(create(document,'h5','ps-device-inventory__device-heading',displayLiteral(g.label,g.device_id),STYLE.title),
      itemText(document,'ps-device-inventory__group-device-id','Geräte-ID: '+g.device_id),
      itemText(document,'ps-device-inventory__member-count','Explizit zugeordnete lokale Mitglieder: '+g.member_ids.length),
      referenceList(document,g.member_ids,rows));
    if(g.member_ids.length>1)box.append(itemText(document,'ps-device-inventory__shared-local',
      'Mehrere Entitäten desselben Geräts: lokale Mitgliedsbezüge zu derselben ausdrücklich gelieferten Geräte-ID.'));
    devices.append(box);
  }
  if(projection.unassigned_device_member_ids.length)
    devices.append(itemText(document,'ps-device-inventory__unassigned-device','Keine Geräte-ID angegeben für:'),
      referenceList(document,projection.unassigned_device_member_ids,rows));
  content.append(devices);
  }

  if(projection.domain_groups.length){
  const categories=groupBox(document,'Domänen und Geräteklassen','ps-device-inventory__categories',
    folded?projection.domain_groups.length:null);
  for(const domain of projection.domain_groups){
    const box=create(document,'div','ps-device-inventory__domain-group',undefined,STYLE.group);
    box.append(create(document,'h5','ps-device-inventory__domain-heading','Domäne: '+(domain.domain??unknown),STYLE.title));
    for(const c of domain.classes)box.append(itemText(document,'ps-device-inventory__class-heading',
      'Geräteklasse: '+(c.device_class??unknown)),referenceList(document,c.member_ids,rows));
    categories.append(box);
  }
  content.append(categories);
  }

  const roles=groupBox(document,'Deklarierte Modul- und Zonenbezüge','ps-device-inventory__roles',
    folded?projection.role_groups.length:null);
  for(const g of projection.role_groups){
    const box=create(document,'div','ps-device-inventory__role-group',undefined,STYLE.group);
    box.setAttribute('data-role',g.role);
    box.setAttribute('data-binding-status',g.binding.status);
    box.append(create(document,'h5','ps-device-inventory__role-heading',
      (g.module_id===null?'Zonenweit':'Modul '+g.module_id)+': '+ROLE[g.role],STYLE.title),
      itemText(document,'ps-device-inventory__role-status',BINDING[g.binding.status]),
      itemText(document,'ps-device-inventory__selected-reference','Ausgewählter Bezug: '+(g.binding.reference_id??unknown)));
    for(const ref of g.references){
      box.append(itemText(document,'ps-device-inventory__declared-reference','Deklarierter Bezug: '+ref.reference_id),
        itemText(document,'ps-device-inventory__reference-inputs','Deklarierte Eingangsmitglieder:'),
        referenceList(document,ref.member_ids,rows),
        itemText(document,'ps-device-inventory__reference-report','Designiertes meldendes Mitglied: '+(ref.report_member_id??unknown)));
    }
    roles.append(box);
  }
  if(projection.unassigned_role_member_ids.length)
    roles.append(itemText(document,'ps-device-inventory__unassigned-role','In keiner Rollendeklaration genannt:'),
      referenceList(document,projection.unassigned_role_member_ids,rows));
  content.append(roles);
  return outer;
}

// The regular history renderer remains unchanged. This optional comparison
// uses the same SVG/time/number helpers and only the validated comparison DTO.
export function renderSourceComparison(document,reply,candidate){
  const r=projectSourceComparison(reply,candidate);
  const pref='ps-device-inventory__history';
  const fig=create(document,'figure',pref+' ps-source-comparison',undefined,
    'margin:.55rem 0 0;display:grid;gap:.45rem;min-width:0;max-width:100%;overflow-wrap:anywhere');
  fig.dataset.sourceComparison='';
  const num=v=>typeof v==='number'?Number(v.toPrecision(8)).toLocaleString('de-DE')+' '+r.unit:'–';
  const clock=us=>us===null?'Keine Meldung':timeText(us);
  fig.append(create(document,'figcaption',pref+'-title',
    candidate?.zone_id&&['temperature','humidity'].includes(candidate.role)?'Vergleich der heute konfigurierten Quellen':'Vergleich der heute gewählten Quellen',STYLE.title),
    itemText(document,pref+'-window',clock(r.window.start_us)+' – '+clock(r.window.end_us)),
    itemText(document,pref+'-limit','Je 5 Minuten die letzte tatsächliche Meldung pro Quelle. Gleichgewichteter Mittelwert und Min–Max nur bei allen Quellen, höchstens zwei Minuten Messzeitabstand und ohne gemeldete Lücke im Fenster. Kein Zeitmittel, keine früher belegte Gruppenmitgliedschaft.'));
  const all=r.bins.flatMap(b=>b.values.filter(v=>v.status==='recorded').map(v=>v.value))
    .concat(r.native.points.filter(v=>v.status==='recorded').map(v=>v.value));
  const scale=Math.max(1,...all.map(Math.abs)),low=all.length?Math.min(...all)/scale:0,high=all.length?Math.max(...all)/scale:1;
  const x=us=>12+296*(us-r.window.start_us)/(r.window.end_us-r.window.start_us);
  const y=v=>low===high?54:12+84*(1-(v/scale-low)/(high-low));
  const svg=(label)=>svgNode(document,'svg',pref+'-plot',{viewBox:'0 0 320 108',role:'img',focusable:'false','aria-label':label,
    style:'display:block;width:100%;height:auto;max-height:12rem;min-width:0;overflow:visible'});
  const graph=svg('Mittelwert und Min–Max je Vergleichsfenster. Einzelwerte bei fehlender Vergleichbarkeit.');
  const colors={stroke:'var(--primary-color,#1489b8)',fill:'var(--primary-color,#1489b8)'};
  const mark=(kind,attrs)=>graph.append(svgNode(document,kind,pref+'-comparison-'+kind,attrs));
  const n=r.bins.length,w=296/n;
  const finalMean=r.bins.findLastIndex(b=>b.comparable);
  let previous=null;
  for(const [i,b] of r.bins.entries()){
    const mid=x((b.start_us+b.end_us)/2);
    if(b.comparable){
      mark('rect',{x:mid-w/2+.5,width:w-1,y:y(b.max),height:Math.max(1,y(b.min)-y(b.max)),fill:colors.fill,opacity:'.20','data-comparison-band':i});
      if(previous)mark('line',{x1:previous.x,y1:previous.y,x2:mid,y2:y(b.mean),stroke:colors.stroke,'stroke-width':'1.8','data-mean-line':''});
      mark('circle',{cx:mid,cy:y(b.mean),r:i===finalMean?4:2.5,fill:colors.fill,
        ...(i===finalMean?{'data-latest-comparison':'true',stroke:'var(--card-background-color,#fff)','stroke-width':'1.2'}:{}),'data-comparison-mean':i});
      previous={x:mid,y:y(b.mean)};
    }else{
      previous=null;
      for(const v of b.values.filter(v=>v.status==='recorded'))
        mark('circle',{cx:x(v.timestamp_us),cy:y(v.value),r:2,fill:'none',stroke:'currentColor','data-single-measurement':i});
    }
    // A generous transparent target makes the bin selectable with touch.
    mark('rect',{x:mid-w/2,width:w,y:0,height:108,fill:'transparent','data-bin-select':i});
  }
  fig.append(graph,itemText(document,pref+'-legend','Linie = Mittel der ausgewählten Quellen · Band = Min–Max · leere Kreise = Einzelmeldungen ohne Vergleich'));
  const reported=r.bins.filter(b=>b.comparable).at(-1);
  if(reported)fig.append(create(document,'p',pref+'-latest-value',
    'Letzter vergleichbarer Mittelwert: '+num(reported.mean)+' · '+clock(reported.start_us)+' – '+clock(reported.end_us),
    STYLE.value+';color:var(--primary-color,#1489b8)'));
  else fig.append(itemText(document,pref+'-gap-note','Kein vollständiger Vergleich belegt.'));
  const selector=create(document,'input',pref+'-selector');selector.type='range';selector.min='0';selector.max=String(n-1);selector.step='1';
  selector.setAttribute('aria-label','Vergleichsfenster auswählen');selector.style.width='100%';
  const detail=create(document,'div',pref+'-selection');
  const currentLabel=create(document,'p',pref+'-selection-line');
  currentLabel.setAttribute('role','status');
  const values=create(document,'ul',pref+'-selection-values',undefined,'margin:.2rem 0;padding-inline-start:1.2rem');
  const set=(i)=>{
    const b=r.bins[i];if(!b)return;
    selector.value=String(i);
    const spread=b.spread_us===null?'': ' · Meldespanne '+(b.spread_us/1000000).toFixed(1)+' s';
    currentLabel.textContent=clock(b.start_us)+' – '+clock(b.end_us)+' · '+b.count+'/'+r.expected+' Quellen'+spread+
      (b.comparable?' · Mittel '+num(b.mean)+' · Min '+num(b.min)+' · Max '+num(b.max):' · Kein vergleichbares Band');
    selector.setAttribute('aria-valuetext',currentLabel.textContent);
    values.replaceChildren();
    for(const v of b.values){
      values.append(create(document,'li','',v.name+' ('+v.entity_id+') · '+(v.status==='recorded'?num(v.value):v.status==='missing'?'Kein Wert':v.status==='unknown'?'Unbekannt':'Nicht verfügbar')+
        ' · '+clock(v.timestamp_us)+(v.gap?' · Meldelücke im Fenster':'')));
    }
  };
  selector.addEventListener('input',()=>set(Number(selector.value)));
  graph.addEventListener('click',event=>{const i=event.target?.getAttribute?.('data-bin-select');if(i!==null&&i!==undefined)set(Number(i));});
  detail.append(currentLabel,values);
  fig.append(selector,detail);
  const initial=Math.max(0,r.bins.findLastIndex(b=>b.count>0));set(initial);
  fig.append(create(document,'strong',pref+'-title','HA-Aggregat · Originalaufzeichnung',STYLE.title));
  if(!r.native.points.some(v=>v.status==='recorded')){
    fig.append(itemText(document,pref+'-gap-note','Keine Originalmesspunkte geliefert.'));
  }else{
    const original=svg('Separat aufgezeichnete HA-Aggregatwerte; kein nachträglich berechneter Mittelwert.');
    for(const p of r.native.points.filter(p=>p.status==='recorded')){
      original.append(svgNode(document,'circle',pref+'-native-point',{cx:x(p.timestamp_us),cy:y(p.value),r:'1.7',fill:'currentColor'}));
    }
    const last=r.native.points.filter(p=>p.status==='recorded').at(-1);
    original.append(svgNode(document,'circle',pref+'-latest',{cx:x(last.timestamp_us),cy:y(last.value),r:'3.2',fill:colors.fill}));
    fig.append(original,itemText(document,pref+'-latest-time','Letzter aufgezeichneter Originalwert: '+num(last.value)+' · '+clock(last.timestamp_us)+
      (r.native.points.some(p=>p.timestamp_us>last.timestamp_us)?' · danach Meldelücke':'')));
  }
  fig.append(itemText(document,pref+'-limit','Zeitabdeckung des Recorders nicht bestätigt. Keine Werte vor- oder fortgeschrieben. Zeitliche Glättung (z. B. ein 15-Minuten-Statistiksensor) bleibt eine getrennte Quelle.'));
  return fig;
}

// Native thermostat attribute history; shares the neutral existing chart
// helpers and never substitutes the area mean for the selected device.
export function renderThermostatHistory(document,reply,member){
  const r=projectThermostatHistory(reply,member),pref='ps-device-inventory__history';
  const fig=create(document,'figure',pref+' ps-thermostat-history',undefined,'margin:.55rem 0 0;display:grid;gap:.45rem;min-width:0;max-width:100%;overflow-wrap:anywhere');
  fig.dataset.thermostatHistory='';
  const actual='var(--ps-accent,#075f71)',target='var(--ps-learn,#5d3985)';
  const series=[['actual','Ist am Thermostat',actual],['target','Sollwert',target],
    ['target_low','Sollbereich unten',target],['target_high','Sollbereich oben',target]];
  const modes={heat:'Heizen',cool:'Kühlen',heat_cool:'Heizen/Kühlen',auto:'Automatik',dry:'Entfeuchten',fan_only:'Lüften',off:'Aus'};
  const num=v=>typeof v==='number'?Number(v.toPrecision(8)).toLocaleString('de-DE')+' '+r.unit:'–';
  fig.append(create(document,'figcaption',pref+'-title','Thermostat · Soll/Ist-Verlauf (aufgezeichnet)',STYLE.title),
    itemText(document,pref+'-window',timeText(r.window.start_us)+' – '+timeText(r.window.end_us)),
    itemText(document,pref+'-limit','Messwerte am Gerät, nicht der Raumdurchschnitt. Der Modus allein belegt keinen Heizvorgang.'));
  const vals=r.points.flatMap(p=>series.map(([k])=>p[k]).filter(v=>v!==null));
  if(!vals.length){fig.append(itemText(document,pref+'-gap-note','Keine belegten Temperaturwerte in diesem Zeitraum.'));return fig;}
  const scale=Math.max(1,...vals.map(Math.abs)),lo=Math.min(...vals)/scale,hi=Math.max(...vals)/scale;
  const x=us=>12+296*(us-r.window.start_us)/(r.window.end_us-r.window.start_us),y=v=>lo===hi?54:12+84*(1-(v/scale-lo)/(hi-lo));
  const graph=svgNode(document,'svg',pref+'-plot',{viewBox:'0 0 320 108',role:'img',focusable:'false','aria-label':'Gemeldete Gerätewerte, Ist und Soll getrennt',
    style:'display:block;width:100%;height:auto;max-height:12rem;min-width:0'});
  for(const [key,title,color] of series){
    let before=null;
    for(const [i,p] of r.points.entries()){
      if(p[key]===null){before=null;continue;}
      // Only a visual guide between close reports. Never synthesize a
      // sample or extend a step beyond its next recorded endpoint.
      if(before&&p.timestamp_us-before.timestamp_us<=900000000){
        const path='M'+x(before.timestamp_us)+' '+y(before[key])+(key==='actual'?
          ' L'+x(p.timestamp_us)+' '+y(p[key]):' H'+x(p.timestamp_us)+' V'+y(p[key]));
        graph.append(svgNode(document,'path',pref+'-thermostat-segment',{d:path,stroke:color,fill:'none',
          'stroke-width':'1.4',...(key==='actual'?{}:{'stroke-dasharray':'4 3'}),'data-climate-line':key}));
      }
      graph.append(svgNode(document,'circle',pref+'-thermostat-point',{cx:x(p.timestamp_us),cy:y(p[key]),r:2,fill:color,'data-climate-point':key,'data-point-index':i}));
      before=p;
    }
    const last=r.points.findLast(p=>p[key]!==null);
    if(last){
      graph.append(svgNode(document,'circle',pref+'-thermostat-latest',{cx:x(last.timestamp_us),cy:y(last[key]),r:'3.4',fill:color,
        'data-point-index':r.points.indexOf(last),stroke:'var(--card-background-color,#fff)','stroke-width':'1'}));
      const latest=itemText(document,pref+'-latest-value',title+' · zuletzt '+num(last[key])+' · '+timeText(last.timestamp_us)+
        (last!==r.points.at(-1)?' · danach kein Wert belegt':''));
      latest.style.borderInlineStart='4px '+(key==='actual'?'solid ':'dashed ')+color;
      fig.append(latest);
    }
  }
  fig.append(graph,itemText(document,pref+'-legend','Ist: durchgezogen. Soll: gestrichelte Stufen. Linien dienen nur zur Orientierung zwischen Meldungen mit höchstens 15 Minuten Abstand. Lücken sind möglich.'));
  const slider=create(document,'input',pref+'-selector');slider.type='range';slider.min='0';slider.max=String(r.points.length-1);slider.step='1';
  slider.style.width='100%';slider.style.margin='0';slider.style.minWidth='0';
  slider.setAttribute('aria-label','Aufgezeichnete Thermostatmeldung auswählen');
  const details=create(document,'p',pref+'-selection');details.setAttribute('role','status');
  const select=i=>{
    const p=r.points[i];if(!p)return;
    slider.value=String(i);
    const entries=series.filter(([key])=>key==='actual'||(p.target_low===null?key==='target':key!=='target'))
      .map(([key,title])=>title+' '+num(p[key]));
    details.textContent=timeText(p.timestamp_us)+' · '+(p.mode?'Modus '+modes[p.mode]+' · '+entries.join(' · '):
      'Meldung '+(p.status==='unavailable'?'nicht verfügbar':p.status==='unknown'?'unbekannt':'offen'));
    slider.setAttribute('aria-valuetext',details.textContent);
  };
  slider.addEventListener('input',()=>select(Number(slider.value)));
  graph.addEventListener('click',e=>{const i=e.target?.getAttribute?.('data-point-index');if(i!==null&&i!==undefined)select(Number(i));});
  fig.append(slider,details);select(r.points.length-1);
  return fig;
}
