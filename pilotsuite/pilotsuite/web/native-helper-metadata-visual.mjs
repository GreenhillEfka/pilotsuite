/**
 * Optional detached native helper metadata beside the existing module's
 * Parameter presentation. Only an independently projected companion and the
 * same original scope, Param objects and W02 report identities are accepted.
 * No lookup, append to another pane, controls, value editing or calculation.
 */
const SCOPE=['zone_id','revision','snapshot_id','module_id'];
const ROLES=['presence','light','lux'];
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(v));
const id=v=>typeof v==='string'&&v.length>0&&v.trim()===v;
const rev=v=>id(v)||(Number.isSafeInteger(v)&&v>=0);
const own=(o,k)=>Object.hasOwn(o,k);
const arr=v=>Array.isArray(v)&&Array.from({length:v.length},(_,i)=>i).every(i=>own(v,i));
const exact=(v,k)=>plain(v)&&Object.keys(v).length===k.length&&k.every(x=>own(v,x));
const scopeOk=v=>exact(v,SCOPE)&&id(v.zone_id)&&rev(v.revision)&&id(v.snapshot_id)&&id(v.module_id);
const sameScope=(a,b)=>scopeOk(a)&&scopeOk(b)&&SCOPE.every(k=>a[k]===b[k]);
const nullableUnit=v=>v===null||id(v);
const finiteOrNull=v=>v===null||(typeof v==='number'&&Number.isFinite(v));
const numberText=v=>Object.is(v,-0)?'-0':String(v);
const LIMIT='Zusätzlich gemeldete native Helferangaben; getrennt von den deklarierten Parametern. Keine Prüfung eines neuen Werts und keine berechnete Restzeit.';
function indexed(list,field){
  if(!arr(list))return null;
  const result=new Map();
  for(const item of list)if(!plain(item)||!id(item[field])||result.has(item[field]))return null;
  else result.set(item[field],item);
  return result;
}
function identityCheck(attachment,scope,zone,parameters){
  if(!plain(attachment)||attachment.schema!=='pilotsuite.passive-native-helper-metadata/1'||
    !sameScope(attachment.scope,scope)||!sameScope(parameters?.scope,scope)||
    !ROLES.includes(attachment.module_role)||attachment.module_role!==parameters.module_role||
    !plain(zone)||!SCOPE.slice(0,3).every(k=>zone[k]===scope[k])||
    !arr(zone.modules)||zone.modules.filter(m=>m?.module_id===scope.module_id).length!==1||
    !arr(parameters.bindings)||!arr(attachment.links))return null;
  const helpers=indexed(attachment.helpers,'helper_id'),members=indexed(zone.members,'id'),
    memberships=indexed(zone.memberships,'id');
  const ruleBindings=indexed(parameters.bindings.filter(b=>b?.binding_kind==='rule'),'rule_id');
  const helperBindings=indexed(parameters.bindings.filter(b=>b?.binding_kind==='helper'),'helper_id');
  if(!helpers||!members||!memberships||!ruleBindings||!helperBindings)return null;
  const referenced=new Set(),linkKeys=new Set();
  for(const link of attachment.links){
    if(!plain(link)||!id(link.rule_id)||!rev(link.rule_revision)||!id(link.reference_parameter_id)||!id(link.helper_id))return null;
    const r=ruleBindings.get(link.rule_id),h=helpers.get(link.helper_id);
    const candidates=arr(r?.parameters)?r.parameters.filter(p=>p?.parameter_id===link.reference_parameter_id):[];
    const f=candidates.length===1?candidates[0]:null;
    const key=JSON.stringify([link.rule_id,link.reference_parameter_id]);
    if(linkKeys.has(key)||!r||r.rule_revision!==link.rule_revision||!h||f===null||
        f!==link.configured_reference||f.kind!=='reference'||f.status!=='konfiguriert'||f.value!==link.helper_id)return null;
    linkKeys.add(key);referenced.add(link.helper_id);
  }
  if(referenced.size!==helpers.size)return null;
  for(const helper of helpers.values()){
    const b=helperBindings.get(helper.helper_id);
    if(!b||helper.configured_binding!==b||!id(helper.member_id)||!memberships.has(helper.member_id)||
      !['input_number','timer'].includes(helper.helper_kind)||!helper.helper_id.startsWith(helper.helper_kind+'.')||
      !nullableUnit(helper.own_unit)||(helper.helper_kind==='timer'&&helper.own_unit!==null))return null;
    if(helper.report===null){
      if(!['not_supplied','conflicting'].includes(helper.report_status)||helper.native_metadata!==null)return null;
    }else{
      const report=members.get(helper.member_id);
      if(!report||helper.report!==report||report.snapshot_id!==scope.snapshot_id||
        !(report.state===null||typeof report.state==='string')||!plain(helper.native_metadata)||
        helper.native_metadata.kind!==helper.helper_kind)return null;
      const expected=report.state===null||report.state===''||report.state==='unknown'?'unknown':
        report.state==='unavailable'?'unavailable':'supplied';
      if(helper.report_status!==expected)return null;
    }
  }
  return helpers;
}
function attributeOK(record){
  return exact(record,['status','value'])&&
    (record.status==='supplied'?id(record.value):
      ['not_supplied','invalid'].includes(record.status)&&record.value===null);
}
// Only these captions have not already been rendered by Parameter display.
// Configured binding labels, reported input-number value, and configured
// value/unit are deliberately not copied into this optional section.
function additionalRows(helpers,zone){
  // RendererV4 already formats the report for the existing known zone or
  // module role. Do not repeat that exact report's State in this adjunct.
  const shown=new Set([zone.presence,...zone.modules.flatMap(m=>[m?.roles?.light,m?.roles?.lux])]
    .filter(b=>b?.status==='known').map(b=>b.report_member_id));
  const out=[];
  for(const helper of helpers.values()){
    const metadata=helper.native_metadata;
    if(metadata===null)continue;
    const fields=[];
    if(helper.helper_kind==='input_number'){
      const bounds=metadata.bounds;
      if(!exact(metadata,['kind','bounds'])||!exact(bounds,['status','own_unit','values'])||
        bounds.own_unit!==helper.own_unit||!nullableUnit(bounds.own_unit))return null;
      if(bounds.status==='supplied'){
        if(!id(bounds.own_unit)||!exact(bounds.values,['min','max','step'])||
          !Object.values(bounds.values).every(finiteOrNull)||!Object.values(bounds.values).some(v=>v!==null)||
          (bounds.values.min!==null&&bounds.values.max!==null&&bounds.values.min>bounds.values.max))return null;
        fields.push(['own_unit','Eigene Einheit der Grenzen',bounds.own_unit]);
        for(const [key,label] of [['min','Gemeldetes Minimum'],['max','Gemeldetes Maximum'],['step','Gemeldete Schrittweite']])
          if(bounds.values[key]!==null)fields.push([key,label,numberText(bounds.values[key])]);
      }else if(!['not_supplied','own_unit_not_declared','invalid','conflicting'].includes(bounds.status)||
        bounds.values!==null)return null;
    }else{
      if(!exact(metadata,['kind','reported_duration','reported_remaining'])||
        !attributeOK(metadata.reported_duration)||!attributeOK(metadata.reported_remaining))return null;
      // Timer State is a reported literal, not a rule's current evidence.
      // No remaining caption unless the distinct native attribute was supplied.
      const state=helper.report.state;
      if(!shown.has(helper.member_id)&&typeof state==='string'&&state!=='')
        fields.push(['timer_state','Gemeldeter Timerzustand',state]);
      if(metadata.reported_duration.status==='supplied')
        fields.push(['reported_duration','Gemeldete Dauer (Timer-Attribut)',metadata.reported_duration.value]);
      if(metadata.reported_remaining.status==='supplied')
        fields.push(['reported_remaining','Gemeldete Restdauer (Timer-Attribut)',metadata.reported_remaining.value]);
    }
    if(fields.length)out.push({helper,fields});
  }
  return out;
}
function create(document,tag,cls,value){
  const e=document.createElement(tag);e.className=cls;
  if(value!==undefined)e.textContent=value;
  return e;
}
/**
 * renderNativeHelperMetadata(document,attachment,expectedScope,
 *   {zoneProjection,parameterProjection}) -> detached HTMLElement or null.
 *
 * The exact original selected module's objects are supplied by its caller.
 * A malformed, missing, foreign, or no-additional-data attachment is neutral
 * (null). The returned single section is not attached by this component.
 */
export function renderNativeHelperMetadata(document,attachment,expectedScope,options){
  if(!document||typeof document.createElement!=='function')throw new TypeError('Expected injected document.');
  if(!scopeOk(expectedScope)||!exact(options,['zoneProjection','parameterProjection']))return null;
  const helpers=identityCheck(attachment,expectedScope,options.zoneProjection,options.parameterProjection);
  const items=helpers?additionalRows(helpers,options.zoneProjection):null;
  if(!items?.length)return null;
  const section=create(document,'section','ps-native-helper-meta');
  section.setAttribute('aria-label','Zusätzliche native Helferangaben');
  section.setAttribute('data-zone-id',expectedScope.zone_id);
  section.setAttribute('data-revision',String(expectedScope.revision));
  section.setAttribute('data-revision-type',typeof expectedScope.revision);
  section.setAttribute('data-snapshot-id',expectedScope.snapshot_id);
  section.setAttribute('data-module-id',expectedScope.module_id);
  section.setAttribute('data-parameter-role',attachment.module_role);
  section.append(create(document,'h5','ps-native-helper-meta__heading','Zusätzliche native Helferangaben'),
    create(document,'p','ps-native-helper-meta__note',LIMIT));
  for(const {helper,fields} of items){
    const row=create(document,'article','ps-native-helper-meta__helper');
    row.setAttribute('data-helper-id',helper.helper_id);
    row.setAttribute('data-helper-kind',helper.helper_kind);
    row.append(create(document,'h6','ps-native-helper-meta__helper-id',helper.helper_id));
    // Bounds may be genuinely supplied while the existing native report is
    // unknown or unavailable. The configured parameter shown above is not
    // that report. Add only its already supplied neutral status to this
    // existing bounds row; never repeat a numeric value or create an empty row.
    if(helper.helper_kind==='input_number'&&['unknown','unavailable'].includes(helper.report_status)){
      const status=create(document,'p','ps-native-helper-meta__report-status',helper.report_status==='unknown'?
        'Vorhandener Helferbezug · native Meldung unbekannt':
        'Vorhandener Helferbezug · native Meldung nicht verfügbar');
      status.setAttribute('data-helper-report-status',helper.report_status);
      row.append(status);
    }
    const list=create(document,'dl','ps-native-helper-meta__fields');
    for(const [key,label,value] of fields){
      const name=create(document,'dt','ps-native-helper-meta__label',label),
        text=create(document,'dd','ps-native-helper-meta__value',value);
      text.setAttribute('data-helper-field',key);
      list.append(name,text);
    }
    row.append(list);section.append(row);
  }
  return section;
}
