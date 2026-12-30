/**
 * Shared passive App read view – compose already-produced zone module views,
 * never re-project W02, rule flows, parameters, learning or the existing DOM.
 *
 * The caller supplies one explicit snapshot and already composed zone views.
 * Mounting/rendering and actual data acquisition remain outside this module.
 */
import { projectHouseState } from './house-state-overview.mjs';
import { projectMeasurementHistory } from './measurement-history-projection.mjs';
import { projectTemplateOffer } from './template_offer.mjs';
import { projectStyxModuleContext } from './styx-module-context.mjs';
import { projectZoneNativeInventory } from './zone-native-inventory.mjs';
import { resolveNativeAnchorOccupancy, resolveAreaMeasurementReferences } from './zone-role-reference.mjs';

const VERSION='pilotsuite.passive-app-view/2';
const ROLES=Object.freeze(['presence','light','lux']);
const SCOPE_KEYS=Object.freeze(['zone_id','revision','snapshot_id','module_id']);
const LIMIT='Gemeinsame beschreibende Ansicht der ausdrücklich übergebenen Zone-/Modulansichten und dieses Snapshots. Quellen, Regel-/Lernbelege, Verläufe und optionale Angebote bleiben getrennte Aussagen; kein neuer Zustand, keine Regelübernahme, keine Ausführung.';
const freeze=Object.freeze;
const own=(x,k)=>Object.hasOwn(x,k);
const fail=(where,reason)=>{throw new TypeError(where+': '+reason);};

function record(value,required,optional,where){
  if(!value||typeof value!=='object'||Array.isArray(value)||
      ![Object.prototype,null].includes(Object.getPrototypeOf(value))||
      required.some(k=>!own(value,k))||
      Object.keys(value).some(k=>!required.includes(k)&&!optional.includes(k)))
    fail(where,'unexpected or missing composition fields');
  return value;
}
function list(value,where){
  if(!Array.isArray(value)||Array.from(value).some((_,i)=>!own(value,i)))
    fail(where,'expected an explicit complete list');
  return value;
}
function id(value,where){
  if(typeof value!=='string'||value.length===0||value.trim()!==value)
    fail(where,'expected existing exact identifier');
  return value;
}
function revision(value,where){
  if(Number.isSafeInteger(value)&&value>=0)return value;
  return id(value,where);
}
function scopeOf(value,where){
  const s=record(value,SCOPE_KEYS,[],where);
  id(s.zone_id,where+'.zone_id');revision(s.revision,where+'.revision');
  id(s.snapshot_id,where+'.snapshot_id');id(s.module_id,where+'.module_id');
  return s; // original declared scope; no new or normalized identity
}
function sameScope(a,b){return SCOPE_KEYS.every(k=>a[k]===b[k]);}
function requireScope(scope,expected,where){
  if(!sameScope(scopeOf(scope,where),expected))fail(where,'scope differs from owned module view');
}
function unique(map,key,value,where){
  if(map.has(key))fail(where,'duplicate identity');
  map.set(key,value);
}
function referenceList(provided,expected,where){
  const supplied=list(provided,where);
  const a=new Set(supplied),b=new Set(expected);
  if(a.size!==supplied.length||b.size!==expected.length||a.size!==b.size||
      Array.from(a).some(value=>!b.has(value)))
    fail(where,'projection list does not contain exactly the existing module view references');
}
function noteRule(index,rule_id,rule_revision,zone_id,where){
  const r=id(rule_id,where+'.rule_id'), rev=revision(rule_revision,where+'.rule_revision');
  let zones=index.get(r);
  if(!zones){zones=new Map();index.set(r,zones);}
  // Composer already owns its exact per-module graph/parameter consistency.
  // This additional audit concerns *different zones in the same App snapshot*
  // only. Do not equate independent module contexts or merge their evidence.
  for(const [other,revisions] of zones){
    if(other!==zone_id&&Array.from(revisions).some(previous=>previous!==rev))
      fail(where,'conflicting declared native rule revision across zone views in this snapshot');
  }
  let revisions=zones.get(zone_id);
  if(!revisions){revisions=new Set();zones.set(zone_id,revisions);}
  revisions.add(rev);
}
function validateZoneView(value,snapshot,ruleIndex,where){
  const view=record(value,['projection','moduleViews','ruleProjections','parameterProjections','learningProjections','element'],[],where);
  const p=record(view.projection,['zone_id','revision','snapshot_id','memberships','members','references','presence','modules'],['presence_anchor_report','area_measurements'],where+'.projection');
  const zone_id=id(p.zone_id,where+'.projection.zone_id');
  const zone_revision=revision(p.revision,where+'.projection.revision');
  if(id(p.snapshot_id,where+'.projection.snapshot_id')!==snapshot)fail(where,'mixed zone snapshot');
  // Admit only the shared separate declaration, not an ordinary row or a
  // new interpretation of presence. Preserve the original zone view.
  if(own(p,'presence_anchor_report'))resolveNativeAnchorOccupancy(p);
  resolveAreaMeasurementReferences(p);
  // Do not inspect/mount/freeze the already-rendered detached DOM element.
  // Its identity stays inside the original composed view object.
  if(view.element===null||typeof view.element!=='object')fail(where,'missing composed detached element');
  const declared=new Map(),moduleIndex=new Map();
  for(const row of list(p.modules,where+'.projection.modules')){
    const m=record(row,['module_id','roles'],[],where+'.projection.module');
    const key=id(m.module_id,where+'.projection.module.module_id');
    unique(declared,key,m,where+'.projection.modules');
  }
  const learningWrappers=new Map();
  for(const raw of list(view.learningProjections,where+'.learningProjections')){
    const wrapper=record(raw,['scope','result'],[],where+'.learningProjection');
    const s=scopeOf(wrapper.scope,where+'.learningProjection.scope');
    if(s.zone_id!==zone_id||s.revision!==zone_revision||s.snapshot_id!==snapshot||!declared.has(s.module_id))
      fail(where,'foreign learning attachment scope');
    unique(learningWrappers,s.module_id,wrapper,where+'.learningProjections');
  }
  const usedRules=[],usedParams=[];
  for(const raw of list(view.moduleViews,where+'.moduleViews')){
    const module=record(raw,['scope','ruleProjection','parameterProjections','learningResult'],[],where+'.moduleView');
    const scope=scopeOf(module.scope,where+'.moduleView.scope');
    if(scope.zone_id!==zone_id||scope.revision!==zone_revision||scope.snapshot_id!==snapshot||!declared.has(scope.module_id))
      fail(where,'foreign composed module scope');
    unique(moduleIndex,scope.module_id,module,where+'.moduleViews');
    const r=module.ruleProjection;
    if(r!==null){
      if(!r||r.schema!=='pilotsuite.passive-rule-flow/1')fail(where,'unexpected rule projection');
      requireScope(r.scope,scope,where+'.module.ruleProjection.scope');
      usedRules.push(r);
      for(const rule of list(r.rules,where+'.module.ruleProjection.rules'))
        noteRule(ruleIndex,rule.rule_id,rule.rule_revision,zone_id,where+'.module.ruleProjection');
    }
    const slots=record(module.parameterProjections,ROLES,[],where+'.module.parameterProjections');
    for(const role of ROLES){
      const params=slots[role];
      if(params===null)continue;
      if(!params||params.module_role!==role)fail(where,'foreign projected parameter role');
      requireScope(params.scope,scope,where+'.module.parameterProjection.scope');
      usedParams.push(params);
      for(const binding of list(params.bindings,where+'.module.parameterProjection.bindings')){
        if(binding.binding_kind==='rule')
          noteRule(ruleIndex,binding.rule_id,binding.rule_revision,zone_id,where+'.module.parameterProjection');
        else if(binding.binding_kind!=='helper')fail(where,'unexpected existing parameter binding identity');
      }
    }
    const wrapper=learningWrappers.get(scope.module_id);
    if(wrapper){
      requireScope(wrapper.scope,scope,where+'.module.learning.scope');
      if(wrapper.result!==module.learningResult)fail(where,'learning result differs from existing attachment object');
    }else if(module.learningResult!==null)fail(where,'module learning attachment is not in the original composed view');
  }
  if(moduleIndex.size!==declared.size)fail(where,'composed modules do not match projected zone modules');
  referenceList(view.ruleProjections,usedRules,where+'.ruleProjections');
  referenceList(view.parameterProjections,usedParams,where+'.parameterProjections');
  return {view,projection:p,zone_id,revision:zone_revision,modules:moduleIndex};
}
function ownedModule(zones,rawScope,where){
  const s=scopeOf(rawScope,where);
  const z=zones.get(s.zone_id);
  if(!z)fail(where,'undeclared app zone');
  const m=z.modules.get(s.module_id);
  if(!m)fail(where,'undeclared app module');
  requireScope(s,m.scope,where);
  return {zone:z,module:m};
}
function optionalList(input,key){
  const value=own(input,key)?input[key]:null;
  if(value===null||value===undefined)return {status:'not_provided',requests:[]};
  const requests=list(value,key);
  return {status:requests.length?'provided':'empty',requests};
}
function requestIdentity(ids,semantic,key,scopeKey,where){
  const requestId=id(key,where+'.request_id');
  if(ids.has(requestId)||semantic.has(scopeKey))fail(where,'duplicate explicit app request identity or scope');
  ids.add(requestId);semantic.add(scopeKey);
  return requestId;
}
function exactTick(n,where){
  if(!Number.isSafeInteger(n)||n<0)fail(where,'expected explicit normalized integer history tick');
  return n;
}
function historyPlan(requests,zones){
  const out=[],ids=new Set(),semantic=new Set();
  for(const [i,raw] of requests.entries()){
    const where='historyRequests['+i+']';
    const req=record(raw,['request_id','context','window','coverage','samples','carry_in'],[],where);
    const c=record(req.context,['scope','member_id','reference_id','source_id','unit','time_basis'],[],where+'.context');
    const owner=ownedModule(zones,c.scope,where+'.context.scope');
    const win=record(req.window,['start_us','end_us'],[],where+'.window');
    // Explicit request identity is supplied by the caller. A separate exact
    // tuple guards duplicate requests for the same context/window before
    // invoking the history projector, not a replacement identity.
    const semanticKey=JSON.stringify([
      ...SCOPE_KEYS.map(k=>owner.module.scope[k]),id(c.member_id,where+'.member_id'),
      c.reference_id===null?null:id(c.reference_id,where+'.reference_id'),
      id(c.source_id,where+'.source_id'),id(c.unit,where+'.unit'),id(c.time_basis,where+'.time_basis'),
      exactTick(win.start_us,where+'.start_us'),exactTick(win.end_us,where+'.end_us')
    ]);
    const request_id=requestIdentity(ids,semantic,req.request_id,semanticKey,where);
    out.push({request_id,owner,req});
  }
  return out;
}
function templatePlan(requests,zones){
  const out=[],ids=new Set(),semantic=new Set();
  for(const [i,raw] of requests.entries()){
    const where='templateRequests['+i+']';
    const req=record(raw,['request_id','scope','module_role','coverage'],[],where);
    const owner=ownedModule(zones,req.scope,where+'.scope');
    if(!ROLES.includes(req.module_role))fail(where,'undeclared template role');
    const semanticKey=JSON.stringify([...SCOPE_KEYS.map(k=>owner.module.scope[k]),req.module_role]);
    const request_id=requestIdentity(ids,semantic,req.request_id,semanticKey,where);
    if(req.coverage!==null){
      const c=record(req.coverage,['scope','module_role','result'],[],where+'.coverage');
      requireScope(c.scope,owner.module.scope,where+'.coverage.scope');
      if(c.module_role!==req.module_role)fail(where,'foreign template coverage role');
    }
    out.push({request_id,owner,req});
  }
  return out;
}
function nativeInventoryPlan(requests,zones){
  const out=[],ids=new Set(),semantic=new Set();
  for(const [i,raw] of requests.entries()){
    const where='nativeInventoryRequests['+i+']';
    const req=record(raw,['request_id','scope','records','associations','rule_links'],[],where);
    const scope=record(req.scope,['zone_id','revision','snapshot_id'],[],where+'.scope');
    const zone=zones.get(id(scope.zone_id,where+'.scope.zone_id'));
    if(!zone||zone.revision!==revision(scope.revision,where+'.scope.revision')||
        zone.projection.snapshot_id!==id(scope.snapshot_id,where+'.scope.snapshot_id'))
      fail(where,'inventory scope differs from owned zone view');
    const key=JSON.stringify([zone.zone_id,zone.revision,zone.projection.snapshot_id]);
    const request_id=requestIdentity(ids,semantic,req.request_id,key,where);
    const links=list(req.rule_links,where+'.rule_links').map((rawLink,j)=>{
      const linkWhere=where+'.rule_links['+j+']';
      // The requester names only the explicit relationship, never supplies a
      // new or alternative graph object. Resolve the graph already owned by
      // this exact composed module; no re-projection or guessed identity.
      const link=record(rawLink,['scope','native_id','native_revision'],[],linkWhere);
      const owner=ownedModule(zones,link.scope,linkWhere+'.scope');
      if(owner.zone!==zone)fail(linkWhere,'inventory link belongs to another owned zone');
      if(owner.module.ruleProjection===null)fail(linkWhere,'no owned rule graph for explicit inventory link');
      return {scope:link.scope,native_id:id(link.native_id,linkWhere+'.native_id'),
        native_revision:revision(link.native_revision,linkWhere+'.native_revision'),
        graphProjection:owner.module.ruleProjection};
    });
    out.push({request_id,zone,req,links});
  }
  return out;
}
function sameNativeRecord(a,b){
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(key=>{
    if(!own(b,key))return false;
    const first=a[key],second=b[key];
    return Array.isArray(first)
      ? Array.isArray(second)&&first.length===second.length&&first.every((item,i)=>Object.is(item,second[i]))
      : Object.is(first,second);
  });
}
function nativeInventoryView(plan,status){
  const supplied=new Map();
  const entries=plan.map(({request_id,zone,req,links})=>{
    const result=projectZoneNativeInventory({zone_projection:zone.projection,scope:req.scope,
      records:req.records,associations:req.associations,rule_links:links});
    // Native metadata comes from its own explicit existing association.
    // Only actually projected local records are audited across zones of
    // this same snapshot. Do not select, overwrite, merge, or infer native
    // records from foreign rows, missing metadata, graph or aliases.
    for(const row of [...result.scenes,...result.automations,...(result.scripts??[])]){
      const key=JSON.stringify([row.native.kind,row.native.native_id]);
      const previous=supplied.get(key);
      if(previous&&!sameNativeRecord(previous,row.native))
        fail('nativeInventories','conflicting supplied native record across associated zones in this snapshot');
      if(!previous)supplied.set(key,row.native);
    }
    return freeze({request_id,scope:result.scope,result});
  });
  return freeze({status,entries:freeze(entries)});
}
function styxPlan(selection,zones){
  if(selection===null||selection===undefined)return null;
  const req=record(selection,['scope'],['documentRequest','historySelection','profileQuestion'],'styxSelection');
  const owner=ownedModule(zones,req.scope,'styxSelection.scope');
  // The actual Styx projector owns optional document provenance semantics.
  // Keep the original supplied request and the same selected module context.
  const selected=own(req,'documentRequest')?{...owner,documentRequest:req.documentRequest}:owner;
  if(!own(req,'historySelection')&&!own(req,'profileQuestion'))return selected;
  // Do not invoke accessors in new optional questions. They are explicit
  // declarations, never permission to acquire or choose any context.
  const question=key=>{
    const d=Object.getOwnPropertyDescriptor(req,key);
    return d?.enumerable&&own(d,'value')?{valid:true,value:d.value}:{valid:false};
  };
  return {...selected,...(own(req,'historySelection')?{historyQuestion:question('historySelection')}:{}),
    ...(own(req,'profileQuestion')?{profileQuestion:question('profileQuestion')}:{})};
}
const questionRecord=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(value))&&Reflect.ownKeys(value).length===keys.length&&
  keys.every(key=>{
    const d=Object.getOwnPropertyDescriptor(value,key);
    return d?.enumerable&&own(d,'value');
  });
const literalId=value=>typeof value==='string'&&value.length>0&&value.trim()===value;
const optionalEvidence=(status,reason)=>({status,reason});
const localScopeKeys=['zone_id','revision','snapshot_id'];
function matchedQuestionScope(given,expected,keys){
  return questionRecord(given,keys)&&keys.every(key=>Object.is(given[key],expected[key]));
}
function styxHistoryEvidence(question,owner,histories){
  if(!question.valid)return optionalEvidence('unknown','invalid_history_selection');
  const req=question.value;
  if(req===null)return optionalEvidence('not_provided','explicit_not_provided');
  if(!questionRecord(req,['member_id','request_id'])||!literalId(req.member_id)||!literalId(req.request_id))
    return optionalEvidence('unknown','invalid_history_selection');
  const matches=histories.entries.filter(entry=>entry.request_id===req.request_id);
  if(matches.length!==1)return optionalEvidence('unknown','history_request_not_owned');
  const entry=matches[0],scope=owner.module.scope,ctx=entry.result.context;
  if(entry.scope!==scope||!matchedQuestionScope(ctx.scope,scope,SCOPE_KEYS)||
      ctx.member_id!==req.member_id||
      owner.zone.projection.memberships.filter(member=>member.id===req.member_id).length!==1)
    return optionalEvidence('unknown','history_scope_or_member_mismatch');
  // The App itself produced this exact entry once from its owned request.
  // Do not pick a different history or copy/recompute any of its data.
  return {status:'provided',reason:'same_scope_existing_history',entry};
}
function styxProfileEvidence(question,owner,houseState){
  if(!question.valid)return optionalEvidence('unknown','invalid_profile_question');
  const req=question.value;
  if(req===null)return optionalEvidence('not_provided','explicit_not_provided');
  if(!questionRecord(req,['scope'])||!questionRecord(req.scope,localScopeKeys))
    return optionalEvidence('unknown','invalid_profile_question');
  const scope=owner.module.scope;
  if(!matchedQuestionScope(req.scope,scope,localScopeKeys))
    return optionalEvidence('unknown','profile_question_scope_mismatch');
  const matches=houseState.zones.filter(zone=>zone.zone_id===scope.zone_id);
  if(matches.length!==1||!localScopeKeys.every(key=>Object.is(matches[0][key],scope[key])))
    return optionalEvidence('unknown','profile_question_scope_mismatch');
  if(!own(matches[0],'selected_profile'))return optionalEvidence('not_provided','profile_not_supplied');
  // Reuse the actual existing House selection result, not a second selection
  // policy. The Styx consumer reads only its explicitly associated local row.
  return {status:'provided',reason:'same_zone_existing_profile',profile:matches[0].selected_profile};
}
function historyView(plan,status){
  const entries=plan.map(({request_id,owner,req})=>{
    const result=projectMeasurementHistory({
      zone:owner.zone.projection,context:req.context,window:req.window,coverage:req.coverage,
      samples:req.samples,carry_in:req.carry_in});
    return freeze({request_id,scope:owner.module.scope,result});
  });
  return freeze({status,entries:freeze(entries)});
}
function templateView(plan,status){
  const entries=plan.map(({request_id,owner,req})=>{
    const scope=owner.module.scope;
    const moduleRuleCoverage=owner.module.ruleProjection===null?null:owner.module.ruleProjection.coverage;
    const declaredCoverage=req.coverage;
    const base={request_id,scope,module_role:req.module_role,declaredCoverage,moduleRuleCoverage};
    if(declaredCoverage===null)
      return freeze({...base,status:'coverage_not_provided',result:null});
    const roleState=declaredCoverage.result?.zustand;
    // The assessments have different scopes (module vs expressly supplied
    // role). Never use module coverage to infer the role assessment. Preserve
    // both actual records; if their supplied statuses appear contradictory,
    // a template offer is withheld rather than resolving or rewriting them.
    if(moduleRuleCoverage!==null&&['passt','unklar','belegte Lücke'].includes(roleState)&&
        moduleRuleCoverage.zustand!==roleState)
      return freeze({...base,status:'coverage_conflict',result:null});
    const result=projectTemplateOffer({scope:req.scope,module_role:req.module_role,
      zone_projection:owner.zone.projection,coverage:declaredCoverage});
    return freeze({...base,status:'projected',result});
  });
  return freeze({status,entries:freeze(entries)});
}
function styxView(owner,histories,houseState){
  if(owner===null)return freeze({status:'not_selected',scope:null,result:null});
  let result;
  if(own(owner,'historyQuestion')||own(owner,'profileQuestion')){
    const evidence={...(own(owner,'historyQuestion')?{history:styxHistoryEvidence(owner.historyQuestion,owner,histories)}:{}),
      ...(own(owner,'profileQuestion')?{profile:styxProfileEvidence(owner.profileQuestion,owner,houseState)}:{})};
    result=projectStyxModuleContext(owner.zone.projection,owner.module,owner.documentRequest,evidence);
  }else{
    result=own(owner,'documentRequest')?
      projectStyxModuleContext(owner.zone.projection,owner.module,owner.documentRequest):
      projectStyxModuleContext(owner.zone.projection,owner.module);
  }
  return freeze({status:result===null?'unavailable':'projected',scope:owner.module.scope,result});
}

/**
 * Input: {snapshot_id, zoneViews: [existing composeZoneModuleView results],
 *         historyRequests?, templateRequests?, nativeInventoryRequests?,
 *         profile_selections?, styxSelection?:{scope,documentRequest?,
 *           historySelection?:null|{member_id,request_id},
 *           profileQuestion?:null|{scope:{zone_id,revision,snapshot_id}}}}
 *
 * Returns one App read object referencing the exact original composed zone
 * views (including their detached DOM and domain result references), House
 * state over their exact W02 projections, and optional explicitly scoped
 * domain projections. Freeze only the new containers, not the original
 * zone views or their DOM or declared caller-owned coverage records. The
 * caller owns successful handoff/mounting and existing input provenance.
 */
export function composeAppReadView(input){
  const x=record(input,['snapshot_id','zoneViews'],['historyRequests','templateRequests','nativeInventoryRequests','styxSelection','profile_selections'],'app');
  const snapshot_id=id(x.snapshot_id,'app.snapshot_id');
  const original=list(x.zoneViews,'app.zoneViews');
  const zones=new Map(),ruleIndex=new Map();
  for(const [i,value] of original.entries()){
    const where='app.zoneViews['+i+']';
    const z=validateZoneView(value,snapshot_id,ruleIndex,where);
    unique(zones,z.zone_id,z,where);
  }
  const h=optionalList(x,'historyRequests'),t=optionalList(x,'templateRequests');
  const histories=historyPlan(h.requests,zones),templates=templatePlan(t.requests,zones);
  const native=optionalList(x,'nativeInventoryRequests');
  const inventories=nativeInventoryPlan(native.requests,zones);
  const styx=styxPlan(x.styxSelection,zones);

  // The actual independently reviewed House component receives only the
  // owned, already composed W02 projections. No W02 call here.
  const houseState=projectHouseState({snapshot_id,zones:original.map(value=>value.projection),
    ...(own(x,'profile_selections')?{profile_selections:x.profile_selections}:{})});
  const historyProjections=historyView(histories,h.status);
  return freeze({schema:VERSION,snapshot_id,zoneViews:freeze(original.slice()),houseState,
    historyProjections,templateOffers:templateView(templates,t.status),
    styxContext:styxView(styx,historyProjections,houseState),nativeInventories:nativeInventoryView(inventories,native.status),statement_limit:LIMIT});
}
