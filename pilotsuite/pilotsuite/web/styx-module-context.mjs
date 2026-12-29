/**
 * Selected-module passive context for the common Styx consumer.
 * Consumes already projected, appropriately supplied domain results.
 * No prompts, acquisition, rule evaluation, learning calculation or action.
 */
import {resolveNativeAnchorOccupancy} from './zone-role-reference.mjs';
import {currentReport} from './measurement-history-projection.mjs';

const SCOPE = ['zone_id', 'revision', 'snapshot_id', 'module_id'];
const ROLE = ['presence', 'light', 'lux'];
const BINDING = ['role', 'status', 'reason', 'reference_ids', 'reference_id', 'report_member_id'];
const W08_SCOPE = ['zone_id', 'revision', 'module_id', 'presence_reference_id',
  'observed_role', 'observed_reference_id', 'observed_member_id', 'source_id', 'time_basis'];
const LIMIT = 'Nur zugeordnete gemeldete Zustände und Belegzusammenfassungen. ' +
  'Referenzeingänge sind keine zusammengefasste Zonenmeldung; historische Belegverknüpfungen sind keine Anzahl von Läufen. ' +
  'Keine Aussage über physische Anwesenheit, vollständige Regelausführung, Ursache oder Gerätewirkung. ' +
  'W08 beschreibt vorgelegte Fenster; Eignung und Herkunft werden nicht ermittelt. ' +
  'Spätere Beobachtung und freiwillige Rückmeldung sind getrennt. Unbekannt bedeutet weder Aus noch Null.';
const ROLE_REASONS={known:['REPORTED'],unavailable:['REPORT_NOT_DECLARED','REPORT_NOT_SUPPLIED','REPORT_UNAVAILABLE'],
  absent:['NO_DECLARATION'],ambiguous:['MULTIPLE_REFERENCES']};
const W08_REASONS=new Set(['scope_invalid','scope_mismatch','membership_unverified','reference_unverified',
  'zone_revision_unverified','module_unverified','member_reference_mismatch','window_invalid',
  'observation_invalid','observation_outside_requested_window','observation_identity_conflict','basis_invalid',
  'proposal_invalid','proposal_unverified','proposal_scope_mismatch','history_invalid','history_window_conflict',
  'history_not_prior_comparable','observation_window_identity_conflict','later_invalid','later_window_invalid',
  'feedback_invalid','context_unverified','history_not_provided','proposal_not_provided','later_not_provided',
  'feedback_not_provided','declared_history','explicit_observation_question','coverage_unknown',
  'declared_expectation_comparison','voluntary_feedback']);

const object = value => value !== null && typeof value === 'object' &&
  !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const exact = (value, keys) => object(value) && keys.length === Object.keys(value).length &&
  keys.every(key => Object.hasOwn(value, key));
const id = value => typeof value === 'string' && value.length > 0 && value.trim() === value;
const revision = value => id(value) || (Number.isSafeInteger(value) && value >= 0);
const list = (a, b) => Array.isArray(a) && Array.isArray(b) &&
  a.length === b.length && a.every((v,i) => v === b[i]);
const scopeOK = value => exact(value,SCOPE) && revision(value.revision) &&
  ['zone_id','snapshot_id','module_id'].every(key => id(value[key]));
const sameScope = (a,b) => scopeOK(a) && scopeOK(b) && SCOPE.every(k=>a[k]===b[k]);
const pickOne = (rows,key,value) => {
  if (!Array.isArray(rows) || !rows.every(object)) return null;
  const matches = rows.filter(row => row[key] === value);
  return matches.length === 1 ? matches[0] : null;
};
const unique = values => Array.isArray(values) && values.every(id) &&
  new Set(values).size === values.length;
const samePresence = (a,b) => exact(a,BINDING) && exact(b,BINDING) &&
  BINDING.filter(k=>k!=='reference_ids').every(k=>a[k]===b[k]) &&
  list(a.reference_ids,b.reference_ids);

function selectedReferences(zone,module) {
  const roleFacts=[], memberRoles=new Map();
  if (!object(module.roles) || !samePresence(module.roles.presence,zone.presence)) return null;
  for (const role of ROLE) {
    const b=module.roles[role];
    if (!exact(b,BINDING) || b.role!==role ||
        !Object.hasOwn(ROLE_REASONS,b.status) || !ROLE_REASONS[b.status].includes(b.reason)) return null;
    const fact={role,status:b.status,reason:b.reason,reference_id:null,
      report_member_id:null,input_member_ids:[]};
    if (b.status==='absent' || b.status==='ambiguous') {
      if (b.reference_id!==null || b.report_member_id!==null ||
          !unique(b.reference_ids) || (b.status==='absent' ? b.reference_ids.length!==0
            : b.reference_ids.length<2)) return null;
    } else {
      if (!id(b.reference_id) || !list(b.reference_ids,[b.reference_id])) return null;
      const ref=pickOne(zone.references,'reference_id',b.reference_id);
      if (!ref || !unique(ref.member_ids) || ref.report_member_id!==b.report_member_id ||
          (ref.report_member_id!==null && !id(ref.report_member_id))) return null;
      fact.reference_id=ref.reference_id;
      fact.report_member_id=ref.report_member_id;
      fact.input_member_ids=[...ref.member_ids];
      for (const member of new Set([...ref.member_ids,
          ...(ref.report_member_id===null ? [] : [ref.report_member_id])])) {
        if (!pickOne(zone.memberships,'id',member)) return null;
        if (!memberRoles.has(member)) memberRoles.set(member,new Set());
        memberRoles.get(member).add(role);
      }
    }
    roleFacts.push(fact);
  }
  return {roleFacts,memberRoles};
}

function memberFacts(zone,memberRoles) {
  const facts=[];
  if (!Array.isArray(zone.members) || !zone.members.every(object)) return null;
  for (const [member,roles] of memberRoles) {
    const found=zone.members.filter(row=>row.id===member);
    if (found.length>1 || (found.length===1 && found[0].snapshot_id!==zone.snapshot_id)) return null;
    const m=found[0];
    const value={member_id:member,reported_state:null,reported_lux:null,brightness_pct:null,
      summary_status:'not_supplied'};
    if (m) {
      // Only already typed ordinary state forms are copied, not arbitrary
      // State text or source/time fields. Input members are never a group result.
      value.summary_status=m.state==='unavailable' ? 'unavailable'
        : m.state===null || m.state==='' || m.state==='unknown' ? 'unknown' : 'not_summarized';
      if ((roles.has('presence') || roles.has('light')) && ['on','off'].includes(m.state)) {
        value.reported_state=m.state;
        if (roles.has('light') && Number.isFinite(m.brightnessPct) &&
            m.brightnessPct>=0 && m.brightnessPct<=100) value.brightness_pct=m.brightnessPct;
        value.summary_status='reported';
      }
      if (roles.has('lux') && typeof m.state==='string' && !['','unknown','unavailable'].includes(m.state) &&
          m.unit==='lx' && Number.isFinite(m.numeric) && m.numeric>=0) {
        value.reported_lux={value:m.numeric,unit:'lx'};
        value.summary_status='reported';
      }
    }
    facts.push(value);
  }
  return facts;
}

function graphElement(element) {
  if (!object(element) || element.configured!==true ||
      !unique(element.historical_evidence) || !object(element.current) ||
      !['active_evidenced','unknown'].includes(element.current.state) ||
      !unique(element.current.evidence_ids) ||
      (element.current.state==='active_evidenced' && !element.current.evidence_ids.length)) return null;
  return {configured:true,current:element.current.state,
    historical_evidence_links:element.historical_evidence.length};
}

function ruleSummary(graph,scope,members) {
  if (!object(graph) || graph.schema!=='pilotsuite.passive-rule-flow/1' ||
      !sameScope(graph.scope,scope) || !Array.isArray(graph.rules)) return null;
  let coverage=null;
  if (graph.coverage!==null) {
    if (!object(graph.coverage) || !['passt','unklar','belegte Lücke'].includes(graph.coverage.zustand)) return null;
    coverage=graph.coverage.zustand;
  }
  const rules=[], ruleIds=new Set();
  for (const rule of graph.rules) {
    if (!object(rule) || !id(rule.rule_id) || ruleIds.has(rule.rule_id) ||
        !revision(rule.rule_revision) || !Array.isArray(rule.nodes) || !Array.isArray(rule.edges)) return null;
    ruleIds.add(rule.rule_id);
    const nodes=[], edges=[], nodeIds=new Set(), edgeIds=new Set();
    for (const n of rule.nodes) {
      const status=graphElement(n);
      if (!status || !id(n.node_id) || nodeIds.has(n.node_id) ||
          !['trigger','condition','action'].includes(n.kind)) return null;
      nodeIds.add(n.node_id);
      nodes.push({node_id:n.node_id,kind:n.kind,
        member_id:members.has(n.member_id) ? n.member_id : null,...status});
    }
    for (const edge of rule.edges) {
      const status=graphElement(edge);
      if (!status || !id(edge.edge_id) || edgeIds.has(edge.edge_id) ||
          !nodeIds.has(edge.from_node_id) || !nodeIds.has(edge.to_node_id)) return null;
      edgeIds.add(edge.edge_id);
      edges.push({edge_id:edge.edge_id,from_node_id:edge.from_node_id,
        to_node_id:edge.to_node_id,...status});
    }
    rules.push({rule_id:rule.rule_id,rule_revision:rule.rule_revision,nodes,edges});
  }
  return {coverage,rules};
}

const integer = n => Number.isSafeInteger(n) && n>=0;
function countSummary(counts) {
  const keys=['hits','misses','unknown_with_b','unknown_without_b','eligible'];
  if (!object(counts) || !keys.every(key=>integer(counts[key]))) return null;
  const share=counts.observed_share;
  if (share!==null && (!exact(share,['numerator','denominator']) ||
      !integer(share.numerator) || !integer(share.denominator) || share.denominator===0)) return null;
  return {...Object.fromEntries(keys.map(key=>[key,counts[key]])),
    observed_share:share===null ? null : {...share}};
}
const neutral = section => exact(section,['status','reason']) &&
  ['unknown','not_provided'].includes(section.status) && W08_REASONS.has(section.reason);
const basic = section => ({status:section.status,reason:section.reason});

function marginal(section) {
  if (!object(section) || !['not_established','explicitly_unsuitable','externally_qualified'].includes(section.binomial_basis) ||
      !['no_eligible_trials','basis_not_established','basis_unsuitable','no_numeric_interval','nominal_95'].includes(section.interval_status)) return null;
  const counts=countSummary(section.counts);
  if (!counts) return null;
  // Preserve the actual supplied coverage/interval status. Do not copy raw
  // observations or restate/recalculate numerical interval endpoints here.
  return {counts,binomial_basis:section.binomial_basis,interval_status:section.interval_status};
}

function learningSummary(result,scope,roleFacts) {
  if (!object(result) || result.status!=='linked' || result.binding_snapshot_id!==scope.snapshot_id ||
      !exact(result.context,W08_SCOPE) ||
      !['zone_id','revision','module_id'].every(key=>result.context[key]===scope[key])) return null;
  const c=result.context;
  if (!W08_SCOPE.filter(key=>key!=='revision').every(key=>id(c[key]))) return null;
  const presence=roleFacts.find(role=>role.role==='presence');
  const observed=roleFacts.find(role=>role.role===c.observed_role);
  if (!presence || !observed || presence.reference_id!==c.presence_reference_id ||
      observed.reference_id!==c.observed_reference_id ||
      ![...observed.input_member_ids,observed.report_member_id].includes(c.observed_member_id)) return null;
  const {history,proposal,later,feedback}=result;
  let historyFact, proposalFact, laterFact, feedbackFact;
  if (neutral(history)) historyFact=basic(history);
  else {
    if (!object(history) || history.status!=='provided' || history.reason!=='declared_history') return null;
    const episodes=marginal(history.episodes),reference=marginal(history.reference);
    if (!episodes || !reference) return null;
    historyFact={...basic(history),episodes,reference};
  }
  if (neutral(proposal)) proposalFact=basic(proposal);
  else {
    if (!object(proposal) || proposal.status!=='provided' || proposal.reason!=='explicit_observation_question' ||
        !object(proposal.request) || !id(proposal.request.proposal_id) ||
        !exact(proposal.request.scope,W08_SCOPE) ||
        !W08_SCOPE.every(key=>proposal.request.scope[key]===c[key]) ||
        !['observed','not_observed'].includes(proposal.request.expected) ||
        !['same_scope_records_provided','not_established'].includes(proposal.historical_record_link)) return null;
    proposalFact={...basic(proposal),proposal_id:proposal.request.proposal_id,
      expected:proposal.request.expected,historical_record_link:proposal.historical_record_link};
  }
  if (neutral(later)) laterFact=basic(later);
  else {
    if (proposalFact.status!=='provided' || !object(later) ||
        !['corresponds','differs','unknown'].includes(later.status) ||
        later.reason!==(later.status==='unknown' ? 'coverage_unknown' : 'declared_expectation_comparison')) return null;
    const counts=countSummary(later.counts);
    if (!counts) return null;
    laterFact={...basic(later),counts};
  }
  if (neutral(feedback)) feedbackFact=basic(feedback);
  else {
    if (proposalFact.status!=='provided' || !object(feedback) || feedback.status!=='provided' ||
        feedback.reason!=='voluntary_feedback' || !['helpful','not_helpful','unsure'].includes(feedback.choice)) return null;
    feedbackFact={...basic(feedback),choice:feedback.choice};
  }
  return {observed_role:c.observed_role,observed_reference_id:c.observed_reference_id,
    observed_member_id:c.observed_member_id,history:historyFact,proposal:proposalFact,
    later:laterFact,feedback:feedbackFact};
}

// Optional document provenance is an explicit caller-supplied description,
// never a native State report or a verified document/retrieval result.
const DOCUMENT_KEYS=['document_id','document_type','source_label','source_reference','declared_validity'];
const DOCUMENT_DATES=['document_date','as_of'];
const DOCUMENT_VALIDITY=new Set(['declared_valid','declared_invalid','unknown','conflict','unavailable']);
const DOCUMENT_LIMIT='Nur ausdrücklich vorgelegte Dokument-Metadaten. Geltungsangaben stammen aus der Vorlage; ' +
  'keine Quellenprüfung, kein aktueller Home-Assistant-Zustand und keine Handlungsempfehlung.';

// Exact normalized caller date or UTC timestamp; no date conversion, recency
// comparison or validity inference. Absence and explicit null stay distinct.
function documentDate(value) {
  if (value===null) return true;
  if (typeof value!=='string') return false;
  const m=/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?Z)?$/.exec(value);
  if (!m || m[0]!==value) return false;
  const year=Number(m[1]), month=Number(m[2]), day=Number(m[3]);
  const leap=year%4===0&&(year%100!==0||year%400===0);
  const days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
  return year>=1&&month>=1&&month<=12&&day>=1&&day<=days[month-1]&&
    (m[4]===undefined||(Number(m[4])<=23&&Number(m[5])<=59&&Number(m[6])<=59));
}

function documentReference(row) {
  if (!object(row)||!DOCUMENT_KEYS.every(k=>Object.hasOwn(row,k))||
      Object.keys(row).some(k=>!DOCUMENT_KEYS.includes(k)&&!DOCUMENT_DATES.includes(k))||
      !id(row.document_id)||!id(row.document_type)||
      ![row.source_label,row.source_reference].every(v=>v===null||id(v))||
      !DOCUMENT_VALIDITY.has(row.declared_validity)||
      (['declared_valid','declared_invalid'].includes(row.declared_validity)&&
        row.source_label===null&&row.source_reference===null)||
      DOCUMENT_DATES.some(k=>Object.hasOwn(row,k)&&!documentDate(row[k]))) return null;
  // Copy only the explicit metadata fields. Source references are opaque
  // literal text, never followed, resolved or used to select another context.
  return {...Object.fromEntries(DOCUMENT_KEYS.map(k=>[k,row[k]])),
    ...Object.fromEntries(DOCUMENT_DATES.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]))};
}

function documentKnowledge(request, scope) {
  const section=(status,reason,references=[])=>({status,reason,references,statement_limit:DOCUMENT_LIMIT});
  if (request===null) return section('not_provided','explicit_not_provided');
  if (!exact(request,['scope','references'])||
      !Array.isArray(request.references)||
      Array.from(request.references).some((_,i)=>!Object.hasOwn(request.references,i)))
    return section('unknown','invalid_document_request');
  if (!sameScope(request.scope,scope)) return section('unknown','document_scope_mismatch');
  const references=request.references.map(documentReference);
  if (references.some(r=>r===null)) return section('unknown','invalid_document_reference');
  if (new Set(references.map(r=>r.document_id)).size!==references.length)
    return section('unknown','duplicate_document_identity');
  return references.length?section('provided','explicit_references',references):section('empty','explicit_empty');
}


/* New opt-in compact evidence, only from the actual already-composed App
 * result. No raw samples, unrelated identities, source-reference text,
 * second history calculation, playback inference or source lookup.
 */
const CURRENT_FIELDS=['id','snapshot_id','state','numeric','unit','brightnessPct','source_id','reported_at'];
const HISTORY_CONTEXT=['scope','member_id','reference_id','source_id','unit','time_basis'];
const ZONE_SCOPE=['zone_id','revision','snapshot_id'];
const HISTORY_LIMIT='Nur der ausdrücklich gewählte vorgelegte Messverlauf und die getrennte aktuelle Meldung. ' +
  'Recorderquelle ist erklärt, nicht geprüft. Keine Zwischenwerte, Hochrechnung oder Gerätewirkung.';
const PROFILE_LIMIT='Freiwillig ausdrücklich gewähltes Profil und getrennt der gemeldete zugeordnete Zustand. ' +
  'Keine Aussage über tatsächliche Wiedergabe, persönliche Stimmung, Änderung oder Wirkung.';
const PROFILE_REASONS={
  selected:['EXPLICIT_PROFILE_SELECTED'],not_supplied:['NO_PROFILE_SELECTION_SUPPLIED'],
  not_selected:['EXPLICIT_NO_PROFILE_SELECTED'],invalid:['INVALID_PROFILE_SELECTION','INVALID_PROFILE_SELECTION_LIST'],
  ambiguous:['MULTIPLE_PROFILE_SELECTIONS'],context_mismatch:['PROFILE_SELECTION_SCOPE_MISMATCH','PROFILE_MEDIA_MEMBER_NOT_LOCAL']
};
const HISTORY_NEUTRAL=new Set(['explicit_not_provided','invalid_history_selection','history_request_not_owned',
  'history_scope_or_member_mismatch','invalid_history_evidence']);
const PROFILE_NEUTRAL=new Set(['explicit_not_provided','invalid_profile_question','profile_question_scope_mismatch',
  'profile_not_supplied','invalid_profile_evidence']);
const COVERAGE_STATES=new Set(['covered','unknown','unavailable','not_declared']);
const HISTORY_GAP_STATES=new Set(['unknown','unavailable','missing']);
const MEDIA_STATES=new Set(['on','off','playing','paused','idle','buffering','standby']);
function dataRecord(value,keys){
  return object(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(key=>{
    const d=Object.getOwnPropertyDescriptor(value,key);
    return d?.enumerable&&Object.hasOwn(d,'value');
  });
}
function dataRows(value){
  if(!Array.isArray(value))return false;
  for(let i=0;i<value.length;i++){
    const d=Object.getOwnPropertyDescriptor(value,String(i));
    if(!d?.enumerable||!Object.hasOwn(d,'value'))return false;
  }
  return true;
}
const matchesFields=(a,b,keys)=>dataRecord(a,keys)&&dataRecord(b,keys)&&
  keys.every(key=>Object.is(a[key],b[key]));
const tick=value=>Number.isSafeInteger(value)&&value>=0;
const optId=value=>value===null||id(value);
function localReport(zone,scope,member_id){
  if(!Array.isArray(zone.memberships)||zone.memberships.filter(row=>row?.id===member_id).length!==1||
    !Array.isArray(zone.members))return {valid:false};
  const rows=zone.members.filter(row=>row?.id===member_id);
  if(rows.length>1)return {valid:false};
  if(!rows.length)return {valid:true,report:null};
  const report=rows[0];
  if(!dataRecord(report,CURRENT_FIELDS)||report.snapshot_id!==scope.snapshot_id||
    !(report.state===null||typeof report.state==='string')||
    !(report.numeric===null||Number.isFinite(report.numeric))||!optId(report.unit)||
    !optId(report.source_id)||!optId(report.reported_at))return {valid:false};
  return {valid:true,report};
}
function neutralHistory(status,reason){
  return {status,reason,request_id:null,member_id:null,recorder:null,window:null,recorded:null,current:null,
    statement_limit:HISTORY_LIMIT};
}
function historyKnowledge(evidence,zone,scope){
  if(dataRecord(evidence,['status','reason'])&&HISTORY_NEUTRAL.has(evidence.reason)&&
      ['unknown','not_provided'].includes(evidence.status))
    return neutralHistory(evidence.status,evidence.reason);
  const invalid=()=>neutralHistory('unknown','invalid_history_evidence');
  if(!dataRecord(evidence,['status','reason','entry'])||evidence.status!=='provided'||
      evidence.reason!=='same_scope_existing_history')return invalid();
  const entry=evidence.entry;
  if(!dataRecord(entry,['request_id','scope','result'])||!id(entry.request_id)||
      !matchesFields(entry.scope,scope,SCOPE))return invalid();
  const r=entry.result,c=r?.context,w=r?.window;
  if(!object(r)||r.schema!=='pilotsuite.passive-measurement-history/1'||
      !dataRecord(c,HISTORY_CONTEXT)||!matchesFields(c.scope,scope,SCOPE)||
      !id(c.member_id)||!optId(c.reference_id)||!id(c.source_id)||!id(c.unit)||
      c.time_basis!=='unix_epoch_us'||!dataRecord(w,['start_us','end_us'])||
      !tick(w.start_us)||!tick(w.end_us)||w.start_us>=w.end_us||
      !dataRows(r.points)||!dataRows(r.gaps)||!dataRows(r.coverage)||
      !dataRecord(r.current_report,['status','same_unit','report']))return invalid();
  const local=localReport(zone,scope,c.member_id);
  if(!local.valid)return invalid();
  const reported=r.current_report.report,canon=local.report;
  if(canon===null?reported!==null:!matchesFields(reported,canon,CURRENT_FIELDS))return invalid();
  const actualCurrent=currentReport(canon,c.unit);
  if(actualCurrent.status!==r.current_report.status||actualCurrent.same_unit!==r.current_report.same_unit)
    return invalid();
  const inside=value=>tick(value)&&value>=w.start_us&&value<=w.end_us;
  if(!r.points.every((p,i)=>dataRecord(p,['sample_id','timestamp_us','value','unit'])&&id(p.sample_id)&&
        inside(p.timestamp_us)&&Number.isFinite(p.value)&&p.unit===c.unit&&
        (i===0||r.points[i-1].timestamp_us<=p.timestamp_us))||
     !r.gaps.every(g=>dataRecord(g,['sample_id','timestamp_us','status','unit'])&&id(g.sample_id)&&
        inside(g.timestamp_us)&&HISTORY_GAP_STATES.has(g.status)&&(g.unit===null||g.unit===c.unit))||
     new Set([...r.points,...r.gaps].map(row=>row.sample_id)).size!==r.points.length+r.gaps.length||
     !r.coverage.length||!r.coverage.every((span,i)=>dataRecord(span,['start_us','end_us','status'])&&inside(span.start_us)&&
        inside(span.end_us)&&span.start_us<span.end_us&&COVERAGE_STATES.has(span.status)&&
        span.start_us===(i===0?w.start_us:r.coverage[i-1].end_us))||
     r.coverage.at(-1).end_us!==w.end_us)return invalid();
  const last=r.last_recorded_point,final=r.points.at(-1);
  if(final===undefined?last!==null:(!dataRecord(last,['timestamp_us','value','unit','sample_ids'])||
      !Object.is(last.timestamp_us,final.timestamp_us)||!Object.is(last.value,final.value)||last.unit!==final.unit))
    return invalid();
  // Count only the already supplied points, gap records and declared spans.
  // No reconstruction of segments, intervals, absence, or event windows.
  return {status:'provided',reason:'same_scope_existing_history',request_id:entry.request_id,
    member_id:c.member_id,recorder:{source_declared:true,time_basis:c.time_basis,unit:c.unit},
    window:{start_us:w.start_us,end_us:w.end_us},
    recorded:{supplied_point_count:r.points.length,gap_record_count:r.gaps.length,
      unproven_span_count:r.coverage.filter(span=>span.status!=='covered').length,
      last_recorded:last===null?null:{value:last.value,unit:last.unit,timestamp_us:last.timestamp_us}},
    current:{status:r.current_report.status,same_unit:r.current_report.same_unit,
      value:['reported_numeric','unit_mismatch'].includes(r.current_report.status)?canon?.numeric??null:null,
      unit:canon?.unit??null,reported_at:canon?.reported_at??null,
      source_declared:canon!==null&&canon.source_id!==null},statement_limit:HISTORY_LIMIT};
}
function neutralProfile(status,reason){
  return {status,reason,selection:null,media_report:null,statement_limit:PROFILE_LIMIT};
}
function profileKnowledge(evidence,zone,scope){
  if(dataRecord(evidence,['status','reason'])&&PROFILE_NEUTRAL.has(evidence.reason)&&
      ['unknown','not_provided'].includes(evidence.status))
    return neutralProfile(evidence.status,evidence.reason);
  const invalid=()=>neutralProfile('unknown','invalid_profile_evidence');
  if(!dataRecord(evidence,['status','reason','profile'])||evidence.status!=='provided'||
      evidence.reason!=='same_zone_existing_profile')return invalid();
  const p=evidence.profile;
  if(!dataRecord(p,['status','reason','profile_id','label','media_member_id'])||
      !Object.hasOwn(PROFILE_REASONS,p.status)||!PROFILE_REASONS[p.status].includes(p.reason))return invalid();
  if(p.status!=='selected'){
    if(p.profile_id!==null||p.label!==null||p.media_member_id!==null)return invalid();
    return neutralProfile(p.status,p.reason);
  }
  if(!id(p.profile_id)||typeof p.label!=='string'||p.label.trim().length===0||
      !optId(p.media_member_id))return invalid();
  let media_report=null;
  if(p.media_member_id!==null){
    const local=localReport(zone,scope,p.media_member_id);
    if(!local.valid)return invalid();
    const m=local.report;
    // The voluntary profile declares a member relation, not media capability.
    // Copy only bounded literal standard reported states, not arbitrary text,
    // and never infer physical playback or actual device/scene effects.
    const status=m===null?'not_supplied':m.state==='unavailable'?'unavailable':
      m.state===null||m.state===''||m.state==='unknown'?'unknown':
      MEDIA_STATES.has(m.state)?'reported':'not_summarized';
    media_report={status,reported_state:status==='reported'?m.state:null,
      reported_at:m?.reported_at??null,source_declared:m!==null&&m.source_id!==null};
  }
  return {status:p.status,reason:p.reason,
    selection:{profile_id:p.profile_id,label:p.label,media_member_id:p.media_member_id},
    media_report,statement_limit:PROFILE_LIMIT};
}
function additionalKnowledge(evidence,zone,scope){
  if(!object(evidence))return {};
  const out={};
  if(Object.hasOwn(evidence,'history')){
    const d=Object.getOwnPropertyDescriptor(evidence,'history');
    out.history_knowledge=d?.enumerable&&Object.hasOwn(d,'value')?
      historyKnowledge(d.value,zone,scope):neutralHistory('unknown','invalid_history_evidence');
  }
  if(Object.hasOwn(evidence,'profile')){
    const d=Object.getOwnPropertyDescriptor(evidence,'profile');
    out.profile_knowledge=d?.enumerable&&Object.hasOwn(d,'value')?
      profileKnowledge(d.value,zone,scope):neutralProfile('unknown','invalid_profile_evidence');
  }
  return out;
}

function freeze(value) {
  if (value && typeof value==='object') {
    for (const v of Object.values(value)) freeze(v);
    Object.freeze(value);
  }
  return value;
}

/**
 * Consume one current common moduleView. Optional graph and W08 inputs must
 * be their entire already-matched original producer outputs from composition.
 * Return null if the current module binding cannot be identified; optional
 * absent/mismatched components produce null instead of an invented state.
 * An optional explicit document-reference request belongs to this same
 * selected scope only; it is separate provenance, not native evidence.
 * Optional fourth argument is the App-owned expressly requested matching
 * history entry and local House profile selection (or independent absence).
 * The result copies only compact existing evidence, never raw samples.
 */
export function projectStyxModuleContext(projection,moduleView,documentRequest,evidence) {
  const scope=moduleView?.scope;
  if (!object(projection) || !scopeOK(scope) ||
      !['zone_id','revision','snapshot_id'].every(k=>projection[k]===scope[k])) return null;
  const module=pickOne(projection.modules,'module_id',scope.module_id);
  if (!module) return null;
  let nativeOccupancy;
  try { nativeOccupancy=resolveNativeAnchorOccupancy(projection); }
  catch(error) { if(error instanceof TypeError) return null; throw error; }
  const selected=selectedReferences(projection,module);
  if (!selected) return null;
  const members=memberFacts(projection,selected.memberRoles);
  if (!members) return null;
  for (const role of selected.roleFacts.filter(r=>r.status==='known')) {
    const member=members.find(m=>m.member_id===role.report_member_id);
    if (!member || (role.role==='lux' ? member.reported_lux===null : member.reported_state===null)) return null;
  }
  return freeze({scope:{...scope},roles:selected.roleFacts,members,
    rule_flow:ruleSummary(moduleView.ruleProjection,scope,selected.memberRoles),
    learning:learningSummary(moduleView.learningResult,scope,selected.roleFacts),
    statement_limit:LIMIT,
    // The native anchor's reported occupancy is distinct from the ordinary
    // presence role. No raw report, graph links or learning facts are added.
    ...(nativeOccupancy.declared?{zone_occupancy:{source:'native_anchor',
      status:nativeOccupancy.status,display_state:nativeOccupancy.display_state}}:{}),
    ...(documentRequest===undefined?{}:{document_knowledge:documentKnowledge(documentRequest,scope)}),
    ...(evidence===undefined?{}:additionalKnowledge(evidence,projection,scope))});
}
