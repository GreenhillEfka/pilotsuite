/* Native Home Assistant panel: only hass.callWS, never app/service credentials. */
const PILOT_STATIC_STYLES=new Map();
// Closed presentation enum only; never display raw transport text or infer a score.
const NATIVE_HABITUS_REASON_LABELS=new Map([
  ['unresolved_rule_scope','Regelumfang oder Lernfreigabe nicht bestätigt.'],
  ['not_candidate','Keine zusätzliche Leuchte zur geprüften Regel.'],
  ['incomplete_holdout','Aktueller vollständiger Prüffall fehlt.'],
  ['incomplete_day_evidence','Nicht alle Beobachtungen sind einem UTC-Tag zugeordnet.'],
  ['insufficient_prior_hit_days','Weniger als zwei getrennte frühere UTC-Tage mit Einschaltung.'],
  ['negative_holdout','Letzter vollständiger Prüffall ohne bestätigte Einschaltung.'],
  ['insufficient_manual_share','Anteil bestätigter manueller Einschaltungen unter 75 %.'],
  ['verification_pending','Unabhängige Mehrtagesprüfung steht noch aus.']
]);
function nativeHabitusReadinessReason(status,reason){
  if(status==='evaluated')return null; // retain the established legacy score/proposal rendering.
  return 'Grund ohne Lernhinweis: '+(NATIVE_HABITUS_REASON_LABELS.get(reason)??'Nicht verfügbar.');
}
// Closed current-reading comparison contract. No automatic pairing or
// measurement/diagnosis inference; the server authenticates every choice.
const PS_COMPARE_UNITS=Object.freeze({temperature:['°C','°F'],humidity:['%'],illuminance:['lx','lux']});
function psSensorComparisonRoster(sensors,membership){
  if(sensors?.truncated!==false||membership?.truncated!==false||!Array.isArray(sensors.items)||sensors.items.length>512||
     !Array.isArray(membership.items)||membership.items.length>512)return null;
  const roster=new Map(),seen=new Set(),counts=new Map(),byEntity=new Map();
  for(const row of membership.items){
    if(typeof row?.entity!=='string')return null;
    counts.set(row.entity,(counts.get(row.entity)??0)+1);byEntity.set(row.entity,row);
  }
  for(const row of sensors.items){
    if(!/^(sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(row?.entity??'')||seen.has(row.entity))return null;
    seen.add(row.entity);
    const kind=Object.keys(PS_COMPARE_UNITS).find(key=>PS_COMPARE_UNITS[key].includes(row.unit));
    const membershipRow=byEntity.get(row.entity);
    if(row.entity.startsWith('sensor.')&&kind&&counts.get(row.entity)===1&&
       ['assignment','shared_assignment'].includes(membershipRow?.relation)&&Array.isArray(membershipRow.label_ids)&&membershipRow.label_ids.length===1&&
       /^[a-z0-9_]{1,128}$/.test(membershipRow.label_ids[0]??'')&&typeof row.name==='string'&&row.name.trim()&&row.name.length<=120&&!/[\x00-\x1f\x7f]/.test(row.name))
      roster.set(row.entity,{entity:row.entity,name:row.name,unit:row.unit,kind});
  }
  return roster;
}
function psSensorComparisonChoices(value,roster){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==1||
     !Object.hasOwn(value,'choices')||!Array.isArray(value.choices)||value.choices.length>512)return null;
  const choices=new Map();
  for(const row of value.choices){
    const original=roster.get(row?.entity);
    if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==4||!original||
       choices.has(row.entity)||row.kind!==original.kind||row.unit!==original.unit||
       typeof row.proof!=='string'||!/^[a-f0-9]{64}$/.test(row.proof))return null;
    choices.set(row.entity,{...original,proof:row.proof});
  }
  return choices;
}
function psSensorReportInstant(stamp){
    const match=typeof stamp==='string'&&stamp.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(?:Z|([+-])(\d{2}):(\d{2}))$/);
    if(!match)return null;
    const [,year,month,day,h,m,sec,,sign,offsetH,offsetM]=match;
    const local=new Date(Date.UTC(+year,+month-1,+day,+h,+m,+sec));
    if(local.toISOString().slice(0,19)!==year+'-'+month+'-'+day+'T'+h+':'+m+':'+sec||sign&&(+offsetH>23||+offsetM>59))return null;
    const parsed=Date.parse(stamp);
    if(!Number.isFinite(parsed))return null;
    return {millis:parsed,submillis:(match[7]??'').padEnd(6,'0').slice(3)};
}
// Departure coverage is a deliberate read-only scene comparison, not a
// device inventory, permission or execution recommendation. Only the
// existing selected-zone roster supplies names and candidate IDs.
function psDepartureRegistryRow(registry,entity,tag,ownerId=null){
  if(!registry||typeof registry!=='object'||Array.isArray(registry)||!Object.hasOwn(registry,entity))return null;
  const row=registry[entity];
  if(!row||typeof row!=='object'||row.entity_id!==entity||row.disabled_by||row.hidden_by||row.disabled===true||row.hidden===true||
     !Array.isArray(row.labels)||!row.labels.includes(tag)||ownerId&&(!row.labels.includes('habitus_zone')||
       ['id','registry_id'].some(key=>Object.hasOwn(row,key)&&row[key]!==ownerId)))return null;
  const marker=JSON.stringify([row.entity_id,row.id,row.registry_id,row.device_id,row.area_id,row.platform,row.disabled_by,row.hidden_by,
    row.disabled,row.hidden,[...row.labels].sort()]);
  return {row,marker};
}
function psDeparturePool(data,anchor,registry,appScope=null){
  const membership=data?.label_membership,ownerId=typeof data?.visual_id==='string'&&data.visual_id.match(/^registry:([a-f0-9]{32})$/)?.[1];
  if(data?.departure_review_supported!==true||!ownerId||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')||
     (appScope?appScope.kind!=='app'||appScope.active()!==true||!appScope.current(anchor):registry==null)||
     registry!=null&&(typeof registry!=='object'||Array.isArray(registry))||!Array.isArray(data.members)||data.members.length>128||
     membership?.truncated!==false||!Array.isArray(membership.items)||membership.items.length>512)return null;
  const byMember=new Map(),seen=new Set(),pool=new Map();
  for(const item of membership.items){
    if(!item||typeof item.entity!=='string'||byMember.has(item.entity))return null;
    byMember.set(item.entity,item);
  }
  for(const item of data.members){
    if(!item||typeof item.entity!=='string'||seen.has(item.entity))return null;
    seen.add(item.entity);
    if(!/^(light|switch)\.[a-z0-9_]{1,128}$/.test(item.entity))continue;
    const match=byMember.get(item.entity),tag=match?.label_ids?.[0];
    if(match?.relation!=='assignment'||!Array.isArray(match.label_ids)||match.label_ids.length!==1||
       typeof tag!=='string'||!tag||appScope&&tag==='habitus_zone'||
       registry!=null&&!psDepartureRegistryRow(registry,anchor,tag,ownerId))continue;
    const registryRow=psDepartureRegistryRow(registry,item.entity,tag);
    if(registry!=null&&!registryRow||appScope&&!appScope.registryCurrent(item.entity))continue;
    pool.set(item.entity,{entity:item.entity,name:typeof item.name==='string'&&item.name.trim()?item.name.slice(0,160):item.entity,tag,registryRow});
  }
  if(!pool.size||new Set([...pool.values()].map(item=>item.tag)).size!==1)return null;
  const tag=pool.values().next().value.tag,owner=psDepartureRegistryRow(registry,anchor,tag,ownerId);
  const names=new Map();for(const item of pool.values())names.set(item.name,(names.get(item.name)??0)+1);
  for(const item of pool.values())if(names.get(item.name)>1)item.name+=' ('+item.entity+')';
  return {pool,tag,ownerId,owner,registry,membership:byMember};
}
function psDepartureSceneTargets(row,values){
  if(!Array.isArray(values?.rows)||!Number.isInteger(row?.targets)||row.targets<1||row.targets>32||values.rows.length!==row.targets)return null;
  const targets=new Set();
  for(const item of values.rows){
    if(!item||!/^(light|switch)\.[a-z0-9_]{1,128}$/.test(item.entity??'')||targets.has(item.entity)||item.target?.state!=='off')return null;
    targets.add(item.entity);
  }
  return targets;
}
function psDepartureChoices(result,scope,candidates){
  const value=result?.departure_choices;
  if(!result||Object.keys(result).length!==3||result.entity!==scope.entity||result.revision!==scope.revision||
     !value||Object.keys(value).length!==4||value.schema!=='pilotsuite/departure-choices/1'||
     typeof value.scene_proof!=='string'||!/^([a-f0-9]{32})\.([0-9]{1,16})\.([a-f0-9]{64})$/.test(value.scene_proof)||
     !Number.isInteger(value.expires_in_seconds)||value.expires_in_seconds<1||value.expires_in_seconds>120||
     !Array.isArray(value.choices)||value.choices.length>candidates.size)return null;
  const choices=new Map(),proofSet=new Set();
  for(const row of value.choices){
    if(!row||Object.keys(row).length!==2||!candidates.has(row.entity)||choices.has(row.entity)||
       typeof row.proof!=='string'||!/^[a-f0-9]{64}$/.test(row.proof)||proofSet.has(row.proof))return null;
    choices.set(row.entity,row.proof);proofSet.add(row.proof);
  }
  return {choices,sceneProof:value.scene_proof,ttl:value.expires_in_seconds};
}
function psDepartureCoverage(result,scope,selected,targets){
  const value=result?.departure_coverage;
  if(!result||Object.keys(result).length!==3||result.entity!==scope.entity||result.revision!==scope.revision||
     !value||Object.keys(value).length!==3||value.schema!=='pilotsuite/departure-coverage/1'||value.basis!=='explicit_selected_zone_leaves_only'||
     !Array.isArray(value.rows)||value.rows.length!==selected.size)return null;
  const items=new Map();
  for(const row of value.rows){
    if(!row||Object.keys(row).length!==4||!selected.has(row.entity)||items.has(row.entity)||
       !['on','off',null].includes(row.current_state)||row.scene_target!==(targets.has(row.entity)?'off':null))return null;
    const role=selected.get(row.entity),expected=role==='exempt'?'exempt':targets.has(row.entity)?'covered':
      row.current_state==='on'?'outside-on':row.current_state==='off'?'outside-off':'unknown';
    if(row.status!==expected||role==='exempt'&&targets.has(row.entity))return null;
    items.set(row.entity,row);
  }
  return items;
}

function psZoneSensorReportTimes(data,anchor,registry,appScope=null){
  const report=data?.sensor_report_times,roster=data?.sensors,membership=data?.label_membership;
  const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
  const hex=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
  const sensor=value=>typeof value==='string'&&/^(?:sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(value);
  const canonical=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}\+00:00$/.test(value)?psSensorReportInstant(value):null;
  if(!object(report)||Object.keys(report).length!==8||report.schema!=='pilotsuite/zone-sensor-report-times/1'||
     report.basis!=='ha_state_machine_timestamps_only'||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')||report.anchor!==anchor||
     !hex(report.owner_registry_id)||data.visual_id!=='registry:'+report.owner_registry_id||report.truncated!==false||
     !['complete_authorized_roster','partial_authorized_roster'].includes(report.coverage)||
     !object(roster)||roster.truncated!==false||!Array.isArray(roster.items)||roster.items.length>512||
     !object(membership)||membership.truncated!==false||!Array.isArray(membership.items)||membership.items.length>512||
     !Array.isArray(report.items)||report.items.length>roster.items.length)return null;
  const evaluated=canonical(report.evaluated_at);if(!evaluated)return null;
  const rows=new Map(),members=new Map(),ids=new Set([report.owner_registry_id]),items=new Map();
  for(const row of roster.items){if(!object(row)||!sensor(row.entity)||row.entity===anchor||rows.has(row.entity))return null;rows.set(row.entity,row);}
  for(const row of membership.items){
    if(!object(row)||typeof row.entity!=='string')return null;
    if(members.has(row.entity)){members.set(row.entity,null);continue;}members.set(row.entity,row);
  }
  // Existing HA frontend registry display rows may omit the registry ID.
  // Never infer it: only the exact authorized server-side sidecar establishes
  // identity; an exposed current contradictory ID or label invalidates it.
  function registryRow(entity,id,tag,owner=false){
    if(appScope&&(appScope.kind!=='app'||!(owner?appScope.active():appScope.current(entity))))return false;
    if(registry==null)return !!appScope;
    if(!object(registry)||!Object.hasOwn(registry,entity))return false;
    const row=registry[entity];if(!object(row)||row.entity_id!==entity)return false;
    for(const key of ['id','registry_id'])if(Object.hasOwn(row,key)&&row[key]!==id)return false;
    if(row.disabled_by||row.hidden_by||row.disabled===true||row.hidden===true)return false;
    if(Array.isArray(row.labels)&&(!row.labels.includes(tag)||owner&&!row.labels.includes('habitus_zone')))return false;
    return true;
  }
  let appTag=null;
  for(const row of report.items){
    if(!object(row)||Object.keys(row).length!==7||!rows.has(row.entity)||items.has(row.entity)||
       !hex(row.registry_id)||ids.has(row.registry_id)||
       !['reported','unknown','unavailable'].includes(row.state_status)||!['observed','partial','unknown'].includes(row.time_status))return null;
    const member=members.get(row.entity),source=rows.get(row.entity);
    if(!member||!['assignment','shared_assignment'].includes(member.relation)||!Array.isArray(member.label_ids)||member.label_ids.length!==1||
       typeof member.label_ids[0]!=='string'||!member.label_ids[0]||appScope&&member.label_ids[0]==='habitus_zone'||
       !registryRow(anchor,report.owner_registry_id,member.label_ids[0],true)||!registryRow(row.entity,row.registry_id,member.label_ids[0]))return null;
    if(appScope){if(appTag!==null&&appTag!==member.label_ids[0])return null;appTag=member.label_ids[0];}
    const state=source.state,expected=state==='unknown'?'unknown':state==='unavailable'?'unavailable':typeof state==='string'&&state.trim()?'reported':'unknown';
    if(row.state_status!==expected)return null;
    const fields=['last_changed','last_updated','last_reported'],kept=[];
    for(const field of fields){
      if(row[field]===null)continue;
      const at=canonical(row[field]);if(!at||psSensorInstantOrder(at,evaluated)>0||kept.length&&psSensorInstantOrder(kept.at(-1),at)>0)return null;
      kept.push(at);
    }
    const status=kept.length===3?'observed':kept.length?'partial':'unknown';
    if(row.time_status!==status||row.state_status==='unknown'&&kept.length)return null;
    ids.add(row.registry_id);items.set(row.entity,{source,...row,tag:member.label_ids[0]});
  }
  if((report.coverage==='complete_authorized_roster')!==(items.size===rows.size))return null;
  return {evaluated_at:report.evaluated_at,coverage:report.coverage,owner:report.owner_registry_id,items,registryRow};
}
function psSensorComparisonReport(value,reference,peer){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==9||
     value.schema!=='pilotsuite/sensor-comparison/1'||value.basis!=='ha_state_machine_reports_only'||
     value.location_basis!=='same_effective_registered_area'||!reference||!peer||reference.entity===peer.entity||
     value.kind!==reference.kind||peer.kind!==reference.kind||value.comparison_unit!==reference.unit||
     !Number.isFinite(value.difference_peer_minus_reference)||!Number.isFinite(value.report_skew_seconds)||
     value.report_skew_seconds<0||value.report_skew_seconds>60)return null;
  const reading=(row,choice)=>{
    if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==4||row.entity!==choice.entity||
       row.unit!==choice.unit||!Number.isFinite(row.value)||value.kind==='humidity'&&(row.value<0||row.value>100)||
       value.kind==='illuminance'&&row.value<0)return null;
    return psSensorReportInstant(row.last_reported);
  };
  const first=reading(value.reference,reference),second=reading(value.peer,peer);
  if(first===null||second===null||Math.abs(Math.abs(first.millis-second.millis+Number(first.submillis)/1000-Number(second.submillis)/1000)/1000-value.report_skew_seconds)>.002)return null;
  let converted=value.peer.value;
  if(reference.unit==='°C'&&peer.unit==='°F')converted=(converted-32)*(5/9);
  else if(reference.unit==='°F'&&peer.unit==='°C')converted=converted*(9/5)+32;
  const difference=converted-value.reference.value;
  if(!Number.isFinite(difference)||Math.abs(difference-value.difference_peer_minus_reference)>Math.max(1e-9,Math.abs(difference)*1e-12))return null;
  return {kind:value.kind,reference:{...value.reference},peer:{...value.peer},comparison_unit:value.comparison_unit,
    difference_peer_minus_reference:value.difference_peer_minus_reference,report_skew_seconds:value.report_skew_seconds};
}
function psSensorInstantOrder(first,second){
  return first.millis-second.millis||Number(first.submillis)-Number(second.submillis);
}
function psSensorComparisonWitness(value,report){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==4||!report||
     value.schema!=='pilotsuite/sensor-comparison-witness/1'||value.basis!=='ha_state_machine_change_timestamps_only')return null;
  const rows={};
  for(const role of ['reference','peer']){
    const row=value[role],reading=report[role];
    if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==3||!reading||row.entity!==reading.entity)return null;
    const canonical=stamp=>typeof stamp==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}\+00:00$/.test(stamp)?psSensorReportInstant(stamp):null;
    const changed=canonical(row.last_changed),updated=canonical(row.last_updated),reported=psSensorReportInstant(reading.last_reported);
    if(!changed||!updated||!reported||psSensorInstantOrder(changed,updated)>0||psSensorInstantOrder(updated,reported)>0)return null;
    rows[role]={entity:row.entity,last_changed:row.last_changed,last_updated:row.last_updated};
  }
  return rows;
}
function psSensorComparisonChoiceLease(value,choices){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==6||
     value.schema!=='pilotsuite/sensor-comparison-choices-witness/1'||value.basis!=='ha_state_machine_change_timestamps_only'||
     typeof value.lease!=='string'||!(/^[0-9a-f]{64}$/).test(value.lease)||value.expires_in_seconds!==60||
     typeof value.truncated!=='boolean'||!Array.isArray(value.items)||!choices?.size||value.items.length!==choices.size||value.items.length>128)return null;
  const rows=new Map(),canonical=stamp=>typeof stamp==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}\+00:00$/.test(stamp)?psSensorReportInstant(stamp):null;
  for(const row of value.items){
    if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==3||
       !choices.has(row.entity)||rows.has(row.entity))return null;
    const changed=canonical(row.last_changed),updated=canonical(row.last_updated);
    if(!changed||!updated||psSensorInstantOrder(changed,updated)>0)return null;
    rows.set(row.entity,{entity:row.entity,last_changed:row.last_changed,last_updated:row.last_updated});
  }
  return {lease:value.lease,truncated:value.truncated,rows};
}
function psSensorComparisonWitnessMatches(first,second){
  return !!first&&!!second&&first.entity===second.entity&&first.last_changed===second.last_changed&&first.last_updated===second.last_updated;
}
function psSensorComparisonCorroborates(sample,witness,coarse=false){
  if(!sample||witness?.entity!==sample.entity_id)return false;
  const matches=(cached,exact)=>{
    const a=psSensorReportInstant(cached),b=psSensorReportInstant(exact);
    if(!a||!b)return false;
    if(psSensorInstantOrder(a,b)===0)return true;
    // Stock HA Native's compressed state projection converts the timestamps
    // to three-digit UTC ISO strings. This is corroboration only: the exact
    // canonical server choice/pair witnesses must independently match.
    return coarse&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(cached)&&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}\+00:00$/.test(exact)&&
      cached===exact.replace(/(\.\d{3})\d{3}\+00:00$/,'$1Z');
  };
  return matches(sample.last_changed,witness.last_changed)&&matches(sample.last_updated,witness.last_updated);
}
function psSensorComparisonStateMarker(states,reading,kind,confirmed=true,witness=null,coarse=false){
  const sample=Object.hasOwn(states??{},reading.entity)?states[reading.entity]:null,a=sample?.attributes;
  if(sample?.entity_id!==reading.entity||!a||typeof a!=='object'||Array.isArray(a)||a.device_class!==kind||
     a.unit_of_measurement!==reading.unit||['restored','assumed_state'].some(key=>Object.hasOwn(a,key)&&a[key]!==false)||
     typeof sample.state!=='string'||!(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i).test(sample.state)||!Number.isFinite(Number(sample.state))||confirmed&&Number(sample.state)!==reading.value)return null;
  const changed=psSensorReportInstant(sample.last_changed),updated=psSensorReportInstant(sample.last_updated),
    hasReported=Object.hasOwn(sample,'last_reported'),cachedReported=hasReported?psSensorReportInstant(sample.last_reported):null;
  if(!changed||!updated||psSensorInstantOrder(changed,updated)>0||
     hasReported&&(!cachedReported||psSensorInstantOrder(updated,cachedReported)>0))return null;
  if(confirmed){
    const reported=psSensorReportInstant(reading.last_reported),
      serverChanged=psSensorReportInstant(witness?.last_changed),serverUpdated=psSensorReportInstant(witness?.last_updated);
    if(witness?.entity!==reading.entity||!reported||!serverChanged||!serverUpdated||
       !psSensorComparisonCorroborates(sample,witness,coarse)||
       psSensorInstantOrder(serverUpdated,reported)>0||cachedReported&&psSensorInstantOrder(cachedReported,reported)>0)return null;
  }
  // Browser state markers only correlate/withdraw a server snapshot. Exact
  // HA state-change timestamps are mandatory; an omitted last_reported is not
  // inferred. The cached report may lag a same-value server report only with
  // matching change witness and no observed change since the explicit click.
  return JSON.stringify([sample.entity_id,sample.state,a.device_class,a.unit_of_measurement,
    sample.last_changed,sample.last_updated,sample.last_reported??null,sample.context?.id??null]);
}

// Native stock compresses last_updated to milliseconds. The optional receipt
// is an exact server State authorization witness, not a reconstruction of
// the timestamp; observed replacement irrevocably retires this local binding.
function psNativeMediaWitnessRequired(panel,scope){
  return panel.dataset?.pilotAppShell!=='true'&&((panel.ha?.user?.is_admin===true&&
    panel.ha?.panels?.['pilotsuite-zone']?.config?.pilotsuite_media_exact_witness===true)||
    panel.nativeMediaWitnessRequiredScopes?.has(scope)===true||panel.nativeMediaWitnessProofs?.has(scope)===true);
}
function psNativeMediaWitnessHost(panel){
  const ha=panel.ha,doc=panel.ownerDocument,host=doc?.querySelector('home-assistant'),conn=ha?.connection,v=ha?.config?.version;
  if(panel.dataset?.pilotAppShell==='true'||ha?.panelContract?.legacy===true||ha?.user?.is_admin!==true||
     !ha?.user?.id||!['2026.12.2','2026.12.3'].includes(v)||conn?.haVersion!==v||
     conn.connected!==true||ha?.panels?.['pilotsuite-zone']?.config?.pilotsuite_media_exact_witness!==true||
     host?.isConnected!==true||host.hass?.connection!==conn||host.hass?.config?.version!==v||
     host.hass?.user?.id!==ha.user.id||host.hass?.user?.is_admin!==true)return false;
  for(let n=panel;n;n=n.parentNode??n.host??null)if(n===host)return true;
  return false;
}
function psNativeMediaWitnessRead(panel,anchor){
  if(!psNativeMediaWitnessHost(panel)||!/^binary_sensor[.][a-z0-9_]{1,128}$/.test(anchor??''))return null;
  const ha=panel.ha,registry=ha.entities,actor=ha.user.id,conn=ha.connection,doc=panel.ownerDocument,win=doc.defaultView,
    seq=panel.seq,generation=panel.historyScopeGeneration??0,registryGeneration=panel.nativeZoneMenuRegistry??0,
    deadline=performance.now()+60000;
  if(!registry||typeof registry!=='object'||Array.isArray(registry))return null;
  const reads=panel.nativeMediaWitnessReads??=new Set(),proofs=panel.nativeMediaWitnessProofs??=new WeakMap();
  for(const old of reads)old.sync();
  if(reads.size>=4)return null;
  const reg=id=>{const row=registry[id];return row?.entity_id===id&&!row.hidden&&!row.hidden_by&&!row.disabled&&!row.disabled_by&&
    Array.isArray(row.labels)?{row,sig:JSON.stringify([row.entity_id,row.device_id,row.area_id,row.platform,row.registry_id,row.id,[...row.labels].sort()])}:null;};
  const sameReg=(id,old)=>{const row=reg(id);return !!old&&!!row&&old.row===row.row&&old.sig===row.sig;};
  const owner=reg(anchor);if(!owner)return null;
  const iso=value=>{
    const m=typeof value==='string'&&/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/.exec(value);
    if(!m)return null;const t=Date.parse(m[1]+'Z');
    return Number.isFinite(t)&&new Date(t).toISOString().slice(0,19)===m[1]?m[1]+'.'+(m[2]??'').padEnd(6,'0')+'Z':null;
  };
  const ms=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&new Date(Date.parse(value)).toISOString()===value?Date.parse(value):null;
  const facts=a=>[a.state,a.attributes?.supported_features,a.attributes?.volume_level??null,a.attributes?.source??null,a.attributes?.source_list??null,a.attributes?.group_members??null];
  const marker=id=>{
    const sample=Object.hasOwn(panel.ha?.states??{},id)?panel.ha.states[id]:null,a=sample?.attributes;
    if(sample?.entity_id!==id||typeof sample.state!=='string'||['unknown','unavailable'].includes(sample.state)||
      !a||['restored','assumed_state'].some(k=>Object.hasOwn(a,k)&&a[k]!==false)||
      !Number.isSafeInteger(a.supported_features)||a.supported_features<0||
      typeof sample.context?.id!=='string'||!sample.context.id||!iso(sample.last_updated))return null;
    const f=facts(sample);
    if((f[2]!==null&&(!Number.isFinite(f[2])||f[2]<0||f[2]>1))||
       (f[3]!==null&&(typeof f[3]!=='string'||f[3].length>120))||
       (f[4]!==null&&(!Array.isArray(f[4])||f[4].length>64||f[4].some(v=>typeof v!=='string'||v.length>120)))||
       (f[5]!==null&&(!Array.isArray(f[5])||f[5].length>32||f[5].some(v=>typeof v!=='string'||!/^media_player[.][a-z0-9_]{1,128}$/.test(v)))))return null;
    return {sample,reg:reg(id),facts:JSON.stringify(f),sig:JSON.stringify([id,sample.last_updated,sample.last_changed,sample.context.id,f])};
  };
  const entries=new Map(),listeners=new Set();let closed=false,timer=null;
  const notify=()=>{for(const callback of listeners)try{callback();}catch{}};
  for(const id of Object.keys(ha.states??{})){
    if(!/^media_player[.][a-z0-9_]{1,128}$/.test(id))continue;
    if(entries.size>=128)return null;
    const row=marker(id);if(row?.reg)entries.set(id,row);
  }
  if(!entries.size)return null;
  const current=()=>!closed&&performance.now()<deadline&&panel.isConnected&&panel.seq===seq&&
    panel.ha?.connection===conn&&panel.ha?.user?.id===actor&&panel.ha?.entities===registry&&
    (panel.historyScopeGeneration??0)===generation&&(panel.nativeZoneMenuRegistry??0)===registryGeneration&&
    !panel.offline&&!doc.hidden&&doc.visibilityState!=='hidden'&&sameReg(anchor,owner)&&psNativeMediaWitnessHost(panel);
  const clear=()=>{if(closed)return;closed=true;entries.clear();reads.delete(proof);clearTimeout(timer);
    doc.removeEventListener('visibilitychange',sync);win?.removeEventListener('pagehide',clear);conn.removeEventListener?.('disconnected',clear);notify();listeners.clear();};
  const sync=()=>{
    if(!current()){clear();return;}
    let changed=false;for(const [id,before] of entries){const now=marker(id);if(!now||now.sample!==before.sample||now.sig!==before.sig||
        !sameReg(id,before.reg)||before.receipt&&JSON.stringify(before.receipt)!==before.receiptSig){entries.delete(id);changed=true;}}
    if(!entries.size)clear();else if(changed)notify();
  };
  const proof={sync,clear,onChange(callback){if(!closed&&typeof callback==='function'&&listeners.size<32)listeners.add(callback);},bind(scope){
    if(scope&&typeof scope==='object')proofs.set(scope,proof);
    sync();if(closed)return;
    const side=scope?.device_scope?.native_media_witnesses,players=scope?.device_scope?.players;
    if(side?.schema!=='pilotsuite/native-media-witnesses/1'||side.anchor!==anchor||Object.keys(side).length!==3||
       !side.rows||typeof side.rows!=='object'||Array.isArray(side.rows)||Object.keys(side.rows).length>16||
       !Array.isArray(players)||players.length>16){clear();return;}
    for(const [id,before] of entries){
      const row=Object.hasOwn(side.rows,id)?side.rows[id]:null,sample=before.sample,stamp=iso(row?.revision),local=iso(sample.last_updated);
      const millis=ms(sample.last_updated);
      const canonical=stamp&&Date.parse(stamp),seconds=stamp&&Date.parse(stamp.slice(0,19)+'Z')/1000,micros=stamp?.slice(-7,-1);
      const coherent=Number.isSafeInteger(canonical)&&canonical>0&&Number.isSafeInteger(seconds)&&seconds>=0&&
        Math.trunc(Number(String(seconds)+'.'+micros)*1000)===row?.native_ms&&
        (canonical===row.native_ms||micros.endsWith('000')&&canonical===row.native_ms+1);
      if(!row||Object.keys(row).length!==6||row.entity!==id||players.filter(x=>x===id).length!==1||
         !/^[a-f0-9]{64}$/.test(row.token??'')||!stamp||row.context!==sample.context.id||
         !Number.isSafeInteger(row.native_ms)||row.native_ms<=0||row.native_ms>8640000000000000||!coherent||
         (stamp!==local&&millis!==row.native_ms)||JSON.stringify(row.facts)!==before.facts){entries.delete(id);continue;}
      before.receipt=row;before.receiptSig=JSON.stringify(row);
    }
    if(!entries.size){clear();return;}
    proofs.set(scope,proof);
  },get(id){
    sync();const row=entries.get(id);return row?.receipt??null;
  },take(id){
    const row=proof.get(id);if(!row)return null;
    entries.delete(id);if(!entries.size)clear();else notify();return row;
  }};
  reads.add(proof);timer=setTimeout(clear,60000);
  doc.addEventListener('visibilitychange',sync);win?.addEventListener('pagehide',clear);conn.addEventListener?.('disconnected',clear);
  return proof;
}

// Generated package expectation. The frontend field identifies this loaded zone entry module.
const PS_NATIVE_BUILD=Object.freeze({"version":"0.1.15","protocol":3,"backend":"5e92fc2bc13e3ac723bc8e7fdeae13c6a10a321694a7ca8f500670dc8c375a94","frontend":"fe469c1e2ce89b6c83e1d59907f1f748a76b4941388c9ee5811ad8c1ef86fa9c"});
// Generated from the workspace.css token blocks; parity tested. Scoped to PilotSuite, not HA dialogs.
const PILOT_WORKSPACE_THEME=`:host([data-ps-native-theme]){--ps-bg:#F3F6FB;--ps-panel:#FFF;--ps-soft:#E9EFF9;--ps-line:#BAC8DF;--ps-text:#162238;--ps-muted:#4C5F7B;--ps-accent:#17617E;--ps-tint:#E2F3F8;--ps-brand-violet:#6747AE;--ps-warn:#82430b;--ps-warning-bg:#fff1dd;--ps-shadow:0 6px 28px #16223808;--ps-gap:20px;--ps-pad:24px;}:host([data-ps-native-theme="dark"]){--ps-bg:#0A152C;--ps-panel:#111D37;--ps-soft:#1A2946;--ps-line:#425574;--ps-text:#F6F8FF;--ps-muted:#B9C9E2;--ps-accent:#43E7FF;--ps-tint:#173B52;--ps-brand-violet:#D89AFF;--ps-warn:#ffcf8d;--ps-warning-bg:#443321;--ps-shadow:0 6px 28px #0002;}:host([data-ps-native-theme]){--ps-title:clamp(1.55rem,2.5vw,2.1rem);--ps-section-title:1.15rem;--ps-card-title:1rem;
 --ps-weight-heading:750;--ps-weight-action:650;--ps-line-height:1.55;
 --ps-radius-panel:18px;--ps-radius-control:11px;--ps-radius-inset:12px;
 --ps-accent-ink:#fff;--ps-status-active:#135b49;--ps-status-active-bg:#d8f2e7;
 --ps-status-info:#24536f;--ps-status-info-bg:#e8f2f8;
 --ps-status-muted:var(--ps-muted);--ps-status-muted-bg:var(--ps-soft);
 --ps-status-warning:var(--ps-warn);--ps-status-warning-bg:var(--ps-warning-bg);
 --ps-status-danger:#891e34;--ps-status-danger-bg:#ffedf1;--ps-path-rule:#6858b0;}:host([data-ps-native-theme="dark"]){--ps-accent-ink:#0A152C;--ps-status-active:#a4ebd0;--ps-status-active-bg:#224536;
 --ps-status-info:#b3def8;--ps-status-info-bg:#253c4a;
 --ps-status-danger:#ffc0ce;--ps-status-danger-bg:#522a37;--ps-path-rule:#b8a8fa;}:host([data-ps-native-theme]){--primary-text-color:var(--ps-text);--secondary-text-color:var(--ps-muted);
 --primary-color:var(--ps-accent);--text-primary-color:var(--ps-accent-ink);
 --card-background-color:var(--ps-panel);--secondary-background-color:var(--ps-soft);
 --divider-color:var(--ps-line);--ps-accent-soft:var(--ps-tint);background:linear-gradient(90deg,var(--ps-accent),var(--ps-brand-violet)) top/100% 2px no-repeat,var(--ps-bg);border-radius:var(--ps-radius-panel);}`;
// BEGIN SHARED ENTITY GLYPHS
// Canonical presentation-only glyph contract, embedded into Zone and Brain.
// A caller has already selected the exact entity from its own admitted scope.
// No discovery, authorization, state interpretation or control is performed.
const PS_ENTITY_GLYPHS=Object.freeze({
  device:'◇',sensor:'◉',temperature:'🌡︎',humidity:'💧︎',illuminance:'☀',coverage:'◐',
  power:'⚡︎',energy:'▤',carbon_dioxide:'CO₂',presence:'◎',opening:'▯',
  light:'💡︎',switch:'⏻',outlet:'🔌︎',media:'🔊︎',camera:'📷︎',fan:'🌀︎',climate:'🌡︎',vacuum:'🧹︎',cover:'▥',
});
function psEntityGlyph(entity,sample,expectedUnit=null,expectedKind=null){
  if(typeof entity!=='string'||!/^[a-z0-9_]+\.[a-z0-9_]+$/.test(entity))return 'device';
  const domain=entity.split('.')[0],a=sample?.attributes;
  const sensor=domain==='sensor'||domain==='binary_sensor';
  if(sample?.entity_id!==undefined&&sample.entity_id!==entity)return sensor?'sensor':'device';
  if(sensor){
    if(!a||a.restored||a.assumed_state)return 'sensor';
    if(domain==='binary_sensor')return ['motion','occupancy','presence'].includes(a.device_class)?'presence':
      ['door','garage_door','window','opening'].includes(a.device_class)?'opening':'sensor';
    const kind=a.device_class,unit=a.unit_of_measurement;
    if(typeof expectedUnit==='string'&&expectedUnit!==unit)return 'sensor';
    if(expectedKind==='coverage'&&!kind&&unit==='%')return 'coverage';
    if(expectedKind&&kind!==expectedKind)return 'sensor';
    const units={temperature:['°C','°F'],humidity:['%'],illuminance:['lx','lux'],power:['W','kW'],
      energy:['Wh','kWh'],carbon_dioxide:['ppm']};
    return Object.hasOwn(units,kind)&&units[kind].includes(unit)?kind:'sensor';
  }
  if(domain==='switch')return sample?.entity_id===entity&&['on','off'].includes(sample.state)&&
    !a?.restored&&!a?.assumed_state&&a?.device_class==='outlet'?'outlet':'switch';
  return ({light:'light',media_player:'media',camera:'camera',fan:'fan',climate:'climate',vacuum:'vacuum',cover:'cover'})[domain]??'device';
}
function psSetEntityGlyph(node,kind){
  const key=Object.hasOwn(PS_ENTITY_GLYPHS,kind)?kind:'device',symbol=PS_ENTITY_GLYPHS[key];
  if(node.dataset.psEntityGlyph!==key)node.dataset.psEntityGlyph=key;
  if(node.dataset.psGlyphSymbol!==symbol)node.dataset.psGlyphSymbol=symbol;
}
// Observed values only; no inferred position or capability from state/class.
function psCoverReport(row,sample){
  const a=sample?.attributes;
  if(!row||sample?.entity_id!==row.entity||a?.device_class!==row.kind||
    !['blind','curtain','shade','shutter'].includes(row.kind)||a.restored||a.assumed_state||
    !['open','closed','opening','closing'].includes(sample.state))return '';
  const text={open:'Offen',closed:'Geschlossen',opening:'Öffnet',closing:'Schließt'}[sample.state];
  return text+(Number.isInteger(a.current_position)&&a.current_position>=0&&a.current_position<=100?' · '+a.current_position+' %':'');
}
function psCoverRows(rows){
  if(!Array.isArray(rows)||rows.length>32)return [];
  return rows.filter(row=>row&&/^cover\.[a-z0-9_]{1,128}$/.test(row.entity??'')&&typeof row.name==='string'&&
    ['blind','curtain','shade','shutter'].includes(row.kind)&&typeof row.revision==='string'&&/^[a-f0-9]{64}$/.test(row.revision)&&
    rows.filter(other=>other?.entity===row.entity).length===1);
}

// A timeline is admissible only for a currently readable exact unitless
// binary report of the reviewed classes. Labels never infer a person.
function psBinaryHistoryKind(entity,sample,unit){
  const a=sample?.attributes;
  if(!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(entity??'')||unit!==null||
    sample?.entity_id!==entity||!['on','off'].includes(sample.state)||
    !a||a.restored||a.assumed_state||a.unit_of_measurement!=null||
    !['motion','occupancy','presence'].includes(a.device_class))return null;
  return a.device_class;
}
// Strict bounded projection of the existing manually labelled helper; this
// only identifies the scope and optional current binding, never a grant.
function psManualLighting(raw){
  if(!raw||!/^input_boolean\.[a-z0-9_]{1,128}$/.test(raw.helper??'')||!Array.isArray(raw.targets)||!raw.targets.length||raw.targets.length>128||
    raw.targets.some(id=>typeof id!=='string'||!/^light\.[a-z0-9_]{1,128}$/.test(id))||new Set(raw.targets).size!==raw.targets.length)return null;
  const c=raw.control;
  const control=c&&/^[a-f0-9]{64}$/.test(c.revision??'')&&['on','off'].includes(c.value)&&typeof c.reported==='string'&&c.reported.length<=64&&
    Number.isFinite(Date.parse(c.reported))?{revision:c.revision,value:c.value,reported:c.reported}:null;
  return {helper:raw.helper,targets:[...raw.targets].sort(),control};
}
function psManualValue(mapping,sample){
  return sample?.entity_id===mapping?.helper&&['on','off'].includes(sample.state)&&!sample.attributes?.restored&&!sample.attributes?.assumed_state?sample.state:null;
}
// END SHARED ENTITY GLYPHS
function psZoneGlyph(){
  const icon=document.createElement('span');icon.className='ps-entity-glyph';icon.setAttribute('aria-hidden','true');return icon;
}
// Presentation only for a row already selected from the current workspace.
// This neither discovers entities nor authorizes controls or history. Those
// remain with the existing scoped adapters and their current-state checks.
function workspaceMemberPresentation(row,states){
  const entity=row?.entity;
  if(typeof entity!=='string'||!/^[a-z0-9_]+\.[a-z0-9_]+$/.test(entity))return null;
  const domain=entity.split('.')[0];
  const snapshot=Object.hasOwn(states??{},entity)?states[entity]:null;
  const attrs=snapshot?.attributes;
  const readable=snapshot?.entity_id===entity&&typeof snapshot.state==='string'&&
    !!snapshot.state.trim()&&!['unknown','unavailable'].includes(snapshot.state)&&!attrs?.restored&&!attrs?.assumed_state;
  let kind=['light','switch','sensor','binary_sensor','climate','vacuum','media_player','camera','fan'].includes(domain)?domain:'entity';
  if(domain==='switch'&&readable&&attrs?.device_class==='outlet')kind='outlet';
  const unit=readable&&typeof attrs?.unit_of_measurement==='string'&&attrs.unit_of_measurement.length<=12?attrs.unit_of_measurement:null;
  return {entity,kind,name:typeof row.name==='string'&&row.name.trim()?row.name:entity,
    readable,state:readable?snapshot.state:null,unit};
}
function singleTargetClimate(entity,states){
  const sample=Object.hasOwn(states??{},entity)?states[entity]:null,attrs=sample?.attributes;
  return sample?.entity_id===entity&&['off','heat','cool','heat_cool','auto','dry','fan_only'].includes(sample.state)&&
    !attrs?.restored&&!attrs?.assumed_state&&Number.isSafeInteger(attrs?.supported_features)&&attrs.supported_features>=0&&
    (attrs.supported_features&1)===1&&[attrs.min_temp,attrs.max_temp,attrs.temperature].every(Number.isFinite)&&
    attrs.min_temp<=attrs.temperature&&attrs.temperature<=attrs.max_temp;
}
function nativeOriginalEntities(scope){
  const ids=new Set(),add=id=>{if(typeof id==='string'&&/^[a-z0-9_]+\.[a-z0-9_]+$/.test(id))ids.add(id);};
  for(const rows of [scope?.members,scope?.sensors?.items,scope?.thermostats,scope?.vacuums,scope?.covers])
    if(Array.isArray(rows))for(const row of rows)add(row?.entity);
  for(const rows of [scope?.device_scope?.players,scope?.device_scope?.cameras])
    if(Array.isArray(rows))for(const id of rows)add(id);
  add(scope?.device_scope?.manual_lighting?.helper);
  if(Array.isArray(scope?.device_scope?.devices))for(const device of scope.device_scope.devices)
    if(Array.isArray(device?.entities))for(const id of device.entities)add(id);
  return ids;
}
// A sent Recorder request cannot be cancelled by the browser. Both the
// visible inline batch and deliberate Brain detail share one connection lease;
// waiters never inherit a prior view's scope, result or authority.
const psRecorderHistoryLeases=new WeakMap();
// Shared physical aggregate lease and cadence across overview replacements.
const psBrainOverviewFlights=new WeakMap();
const PS_RECORDER_HISTORY_DEADLINE=45000,PS_RECORDER_SAMPLE_LIMIT=20000;
function psHistoryWithin(promise,deadline){
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),Math.max(0,deadline-performance.now()));})])
    .finally(()=>clearTimeout(timer));
}
async function psWithRecorderHistory(connection,current,work){
  const deadline=performance.now()+PS_RECORDER_HISTORY_DEADLINE;
  const active=()=>current()&&connection?.connected===true&&performance.now()<deadline;
  while(active()){
    const previous=psRecorderHistoryLeases.get(connection);
    if(previous){await psHistoryWithin(previous.done,deadline);continue;}
    let release;const lease={done:new Promise(resolve=>{release=resolve;})};
    psRecorderHistoryLeases.set(connection,lease);
    // Deadline returns the caller to a truthful unavailable state, but an
    // outstanding raw WS read retains the lease until it actually settles.
    const running=Promise.resolve().then(()=>active()?work(active):null).finally(()=>{
      if(psRecorderHistoryLeases.get(connection)===lease)psRecorderHistoryLeases.delete(connection);
      release();
    });
    const result=await psHistoryWithin(running,deadline);
    if(current()&&performance.now()>=deadline)throw Error('timeout');
    return result;
  }
  if(current()&&performance.now()>=deadline)throw Error('timeout');
  return null;
}
async function psReadRecorderHistory(ha,ids,hours,active){
  if(!active()||!Array.isArray(ids)||ids.length<1||ids.length>8||new Set(ids).size!==ids.length||
    !ids.every(id=>typeof id==='string'&&/^(sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(id))||![6,24].includes(hours))return null;
  const end=Math.floor(Date.now()/1000)+1,start=end-hours*3600;
  const response=await ha.callWS({type:'history/history_during_period',entity_ids:ids,
    start_time:new Date(start*1000).toISOString(),end_time:new Date(end*1000).toISOString(),
    include_start_time_state:false,significant_changes_only:false,minimal_response:false,no_attributes:false});
  if(!active())return null;
  if(!response||Array.isArray(response)||typeof response!=='object'||
    Object.keys(response).some(id=>!ids.includes(id)||!Array.isArray(response[id]))||
    ids.reduce((n,id)=>n+(response[id]?.length??0),0)>PS_RECORDER_SAMPLE_LIMIT)throw Error('history');
  return {response,start,end};
}
// One optional comparison cursor for existing displayed numeric charts in
// this selected full zone. No request, persisted history, interpolation or rounding.
function mountZoneHistoryCursor(values,current,displayable){
  const doc=values.ownerDocument,root=doc.createElement('section'),toggle=doc.createElement('button'),
    controls=doc.createElement('div'),label=doc.createElement('label'),range=doc.createElement('input'),
    stamp=doc.createElement('time'),note=doc.createElement('p'),close=doc.createElement('button');
  root.className='ps-summary-history-cursor';root.setAttribute('aria-label','Gemeinsamer Messzeitpunkt');root.hidden=true;
  toggle.type='button';toggle.textContent='Messzeitpunkt vergleichen';toggle.disabled=true;toggle.setAttribute('aria-expanded','false');
  toggle.setAttribute('aria-description','Mindestens zwei angezeigte geladene Zahlen-Messreihen; keine zusätzliche Abfrage.');
  controls.hidden=true;label.textContent='Aufgezeichneter Messzeitpunkt';
  Object.assign(range,{type:'range',min:'0',max:'0',step:'1'});label.append(range);stamp.setAttribute('role','status');
  note.textContent='Zahlenwerte dieser Zone. Schritte durch geladene Messzeitpunkte, nicht gleichmäßige Zeitabstände. Fehlende Werte werden nicht geschätzt.';
  close.type='button';close.textContent='Vergleich beenden';controls.append(note,label,stamp,close);root.append(toggle,controls);values.before(root);
  const candidates=new Set(),charts=new Map(),painted=new Map();let sequence=0,times=[],selected=null,active=false,galleryMirror=null;
  const distinct=items=>new Set(items.map(item=>item.row.entity)).size;
  const shown=()=>[...charts].filter(([item])=>displayable(item));
  const paint=(item,chart,t)=>{
    if(t===null){if(painted.has(item)){chart.paint(null);painted.delete(item);}return;}
    if(painted.get(item)!==t){chart.paint(t);painted.set(item,t);}
  };
  const format=new Intl.DateTimeFormat('de-DE',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'short'});
  const describe=t=>{
    const fraction=String(t).split('.')[1]??'';
    return format.formatToParts(Math.floor(t)*1000).map(part=>part.value+(part.type==='second'&&fraction?','+fraction:'')).join('');
  };
  const syncGalleryMirror=()=>{
    if(!galleryMirror)return;
    const {detail,node,time}=galleryMirror,visible=active&&current()&&detail.open&&[...candidates].some(item=>item.detail===detail&&displayable(item));
    if(node.hidden===visible)node.hidden=!visible;
    if(visible){if(time.textContent!==stamp.textContent)time.textContent=stamp.textContent;if(time.dateTime!==stamp.dateTime)time.dateTime=stamp.dateTime;}
    else{if(time.textContent)time.textContent='';if(time.hasAttribute('datetime'))time.removeAttribute('datetime');}
  };
  const clear=(focus=false)=>{
    active=false;selected=null;controls.hidden=true;toggle.setAttribute('aria-expanded','false');
    if(stamp.textContent)stamp.textContent='';if(stamp.hasAttribute('datetime'))stamp.removeAttribute('datetime');
    if(range.hasAttribute('aria-valuetext'))range.removeAttribute('aria-valuetext');syncGalleryMirror();
    for(const [item,chart] of charts)paint(item,chart,null);
    if(focus&&!toggle.disabled&&toggle.isConnected)toggle.focus({preventScroll:true});
  };
  const choose=t=>{
    if(!current()||!active||!times.includes(t)){clear();return;}
    selected=t;const max=String(times.length-1),value=String(times.indexOf(t));
    if(range.max!==max)range.max=max;if(range.value!==value)range.value=value;
    const fraction=String(t).split('.')[1]??'',description=describe(t),dateTime=new Date(Math.floor(t)*1000).toISOString().replace('.000Z',fraction?'.'+fraction+'Z':'Z');
    if(stamp.dateTime!==dateTime)stamp.dateTime=dateTime;if(stamp.textContent!==description)stamp.textContent=description;
    if(range.getAttribute('aria-valuetext')!==description)range.setAttribute('aria-valuetext',description);syncGalleryMirror();
    for(const [item,chart] of charts)paint(item,chart,displayable(item)?t:null);
  };
  const refresh=()=>{
    const ready=shown();
    times=[...new Set(ready.flatMap(([,chart])=>chart.times))].sort((a,b)=>a-b);
    const disabled=!current()||distinct(ready.map(([item])=>item))<2||!times.length;
    if(toggle.disabled!==disabled)toggle.disabled=disabled;
    if(toggle.disabled||active&&!times.includes(selected)){clear();return;}
    if(active)choose(selected);
  };
  toggle.onclick=()=>{
    if(!current()||toggle.disabled)return;
    if(active){clear(true);return;}
    active=true;controls.hidden=false;toggle.setAttribute('aria-expanded','true');choose(times.at(-1));
    range.focus({preventScroll:true});
  };
  range.oninput=()=>choose(times[Number(range.value)]);
  close.onclick=()=>clear(true);
  root.addEventListener('keydown',event=>{if(active&&event.key==='Escape'){event.preventDefault();clear(true);}});
  return {
    connectGallery(detail,list){
      if(galleryMirror||detail.contains(root))return;
      const node=doc.createElement('div'),time=doc.createElement('time'),jump=doc.createElement('button');
      node.className='ps-history-cursor-gallery-context';node.setAttribute('role','group');node.setAttribute('aria-label','Messzeitpunkt für weitere Sensorwerte');node.hidden=true;
      jump.type='button';jump.textContent='Messzeitpunkt ändern';
      jump.onclick=()=>{if(current()&&active&&!node.hidden&&node.isConnected){range.focus({preventScroll:true});range.scrollIntoView({block:'nearest'});}};
      node.append('Vergleich: ',time,jump);list.before(node);galleryMirror={detail,node,time};syncGalleryMirror();
    },
    register(item){candidates.add(item);if(root.hidden&&distinct([...candidates])>=2)root.hidden=false;},
    ready(item,cursor){if(!current()||!candidates.has(item))return;cursor.setNoteId('ps-summary-cursor-note-'+(++sequence));charts.set(item,cursor);refresh();},
    forget(item){const chart=charts.get(item);if(!chart)return;paint(item,chart,null);charts.delete(item);if(active)clear();refresh();},
    viewChanged:refresh,
    visibility(){if(!current())clear();refresh();},
    dispose({preserveGeometry=false}={}){clear();charts.clear();candidates.clear();times=[];toggle.disabled=true;galleryMirror?.node.remove();galleryMirror=null;if(!preserveGeometry)root.remove();}
  };
}
// One finite display lease for the existing rule topology response. This
// does not update counts from the stream or request a new snapshot.
function psRuleOperationRead(panel,anchor,authority,{app,watchCurrent}){
  const doc=panel.ownerDocument,win=doc.defaultView,connection=panel.ha?.connection,registry=panel.ha?.entities;
  const samples=new Map(),notes=new Map(),deadline=performance.now()+15000;
  const nativeVersion=panel.ha?.config?.version,stockHost=!app?doc.querySelector('home-assistant'):null;
  const inStockHost=()=>{for(let node=panel;node;node=node.parentNode??node.host??null)if(node===stockHost)return true;return false;};
  const knownNative=()=>!app&&panel.dataset?.pilotAppShell!=='true'&&['2026.12.2','2026.12.3'].includes(nativeVersion)&&
    panel.ha?.config?.version===nativeVersion&&connection?.haVersion===nativeVersion&&stockHost?.isConnected===true&&
    doc.querySelector('home-assistant')===stockHost&&inStockHost()&&stockHost.hass?.connection===connection&&
    stockHost.hass?.config?.version===nativeVersion&&stockHost.hass?.user?.id===panel.ha?.user?.id&&stockHost.hass?.user?.is_admin===true;
  let closed=false,timer=null,notify=null,selectedPlan=null;
  const current=()=>!closed&&performance.now()<deadline&&authority()&&panel.ha?.user?.is_admin===true&&
    panel.ha?.connection===connection&&connection?.connected===true&&panel.ha?.entities===registry&&
    panel.ha?.panelContract?.legacy!==true&&(app||knownNative())&&!doc.hidden&&doc.visibilityState!=='hidden';
  const timestamp=value=>{
    const m=typeof value==='string'&&value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/);
    if(!m)return null;
    const parsed=Date.parse(m[1]+'Z');
    return Number.isFinite(parsed)&&new Date(parsed).toISOString().slice(0,19)===m[1]?m[1]+'.'+(m[2]??'').padEnd(6,'0')+'Z':null;
  };
  const nativeMillis=value=>{
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value))return null;
    const parsed=Date.parse(value);return Number.isSafeInteger(parsed)&&parsed>0&&new Date(parsed).toISOString()===value?parsed:null;
  };
  const regMarker=id=>{
    if(!registry)return null;
    const row=registry[id];
    if(row?.entity_id!==id||!Array.isArray(row.labels)||row.hidden||row.hidden_by||row.disabled||row.disabled_by)return null;
    return {row,sig:JSON.stringify([row.entity_id,row.device_id,row.area_id,row.platform,row.registry_id,row.id,[...row.labels].sort()])};
  };
  const owner=regMarker(anchor),sameReg=(id,old)=>{
    if(!registry)return app;
    const now=regMarker(id);return !!old&&!!now&&now.row===old.row&&now.sig===old.sig;
  };
  const marker=id=>{
    const sample=Object.hasOwn(panel.ha?.states??{},id)?panel.ha.states[id]:null,a=sample?.attributes;
    const at=app?timestamp(sample?.last_updated):nativeMillis(sample?.last_updated),mode=a?.mode,count=a?.current,max=a?.max;
    const bounded=['parallel','queued'].includes(mode);
    if(sample?.entity_id!==id||!['on','off'].includes(sample.state)||!at||typeof a?.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(a.id)||
       ['restored','assumed_state'].some(k=>Object.hasOwn(a,k)&&a[k]!==false)||!['single','restart','parallel','queued'].includes(mode)||
       !Number.isSafeInteger(count)||count<0||(bounded?(!Number.isSafeInteger(max)||max<1||count>max):Object.hasOwn(a,'max')))return null;
    return {sample,at,mode,count,max,nativeId:a.id,sig:JSON.stringify([id,a.id,sample.state,mode,count,max,sample.last_changed,sample.last_updated,sample.context?.id])};
  };
  const same=(id,prior)=>{
    const m=marker(id);return !!m&&m.sample===prior.marker.sample&&m.sig===prior.marker.sig&&sameReg(id,prior.registry);
  };
  // Only a distinct dated Native server-at-read presentation may use the
  // stock compressed State's millisecond witness. It is not the exact
  // configured-time note and never applies to the App or historical receipt.
  const planSignature=plan=>plan&&typeof plan==='object'&&!Array.isArray(plan)&&
    Object.keys(plan).length===4&&['at','zone','evaluated_at','state_updated_at'].every(key=>Object.hasOwn(plan,key))&&
    [plan.at,plan.zone,plan.evaluated_at,plan.state_updated_at].every(value=>typeof value==='string')?
      JSON.stringify([plan.at,plan.zone,plan.evaluated_at,plan.state_updated_at]):null;
  // Canonical UTC microseconds and the independently admitted raw TimeClip
  // must be coherent. Stock Python truncates the binary64 timestamp*1000;
  // an exact millisecond boundary can round just below that integer (e.g.
  // 1.001*1000). Reconstruct that precise decimal, not a +/-1ms tolerance.
  // Ambiguous raw timestamps which cannot be reconstructed are omitted.
  const coherentPlanMillis=(serverAt,nativeMs)=>{
    const canonical=Date.parse(serverAt),seconds=Date.parse(serverAt.slice(0,19)+'Z')/1000,
      micros=serverAt.slice(-7,-1);
    if(!Number.isSafeInteger(canonical)||canonical<=0||!Number.isSafeInteger(seconds)||seconds<0)return false;
    const clipped=Math.trunc(Number(String(seconds)+'.'+micros)*1000);
    return Number.isSafeInteger(clipped)&&clipped===nativeMs&&
      (canonical===nativeMs||micros.endsWith('000')&&canonical===nativeMs+1);
  };
  const capturePlan=(prior,rule,serverAt,nativeMs)=>{
    const plan=rule.configured_next_time,sig=planSignature(plan),m=prior.marker;
    if(app||!knownNative()||!sig||rule.state!=='on'||serverAt===timestamp(m.sample.last_updated)||
       timestamp(plan.state_updated_at)!==serverAt||!coherentPlanMillis(serverAt,nativeMs)||!plan.zone||plan.zone.length>128)return;
    const at=timestamp(plan.at),evaluated=timestamp(plan.evaluated_at),end=Date.parse(at),start=Date.parse(evaluated);
    if(!at||!evaluated||evaluated>=at||!Number.isFinite(end)||!Number.isFinite(start)||
       end-start>26*3600000||end-start===26*3600000&&at.slice(-4,-1)>evaluated.slice(-4,-1)||
       end-Date.now()>26*3600000||end-Date.now()<=deadline-performance.now())return;
    try{
      const clock=new Intl.DateTimeFormat('de-DE',{timeZone:plan.zone,timeStyle:'medium'}),
        date=new Intl.DateTimeFormat('de-DE',{timeZone:plan.zone,dateStyle:'medium',timeStyle:'medium'});
      prior.plan={ref:plan,sig,end,text:'Konfigurierter Zeitpunkt beim Abruf (Stand '+clock.format(new Date(start))+'): '+
        date.format(new Date(end))+' ('+plan.zone+') · Native-Zeitabgleich auf Millisekunden begrenzt; keine Live-Prognose oder Ausführung bestätigt.'};
    }catch{}
  };
  const samePlan=prior=>!!prior.plan&&prior.rule.configured_next_time===prior.plan.ref&&
    planSignature(prior.plan.ref)===prior.plan.sig&&prior.rule.editor_id===prior.marker.nativeId&&
    prior.rule.state==='on'&&prior.rule.entity===prior.marker.sample.entity_id&&
    prior.plan.end-Date.now()>deadline-performance.now();
  const syncNotes=()=>{for(const [id,note] of notes){const value=samples.get(id)?.text??'';note.textContent=value;note.hidden=!value;}notify?.();};
  const clear=()=>{if(closed)return;closed=true;clearTimeout(timer);samples.clear();syncNotes();notes.clear();
    doc.removeEventListener('visibilitychange',sync);win?.removeEventListener('pagehide',clear);win?.removeEventListener('pageshow',pageShow);
    connection?.removeEventListener?.('disconnected',clear);if(panel.ruleOperationProof===proof)panel.ruleOperationProof=null;};
  const pageShow=e=>{if(e.persisted===true)clear();};
  let bound=false;
  const sync=()=>{
    if(!current()||!sameReg(anchor,owner)||bound&&!watchCurrent()){clear();return;}
    let changed=false;for(const [id,prior] of samples){
      if(!same(id,prior)){samples.delete(id);changed=true;}
      else if(prior.plan&&!samePlan(prior)){delete prior.plan;changed=true;}
    }
    if(changed)syncNotes();
  };
  const proof={anchor,clear,sync,bind(rules,sidecar){
    sync();if(closed||!watchCurrent()||!Array.isArray(rules)||rules.length>64||sidecar?.schema!=='pilotsuite/rule-operations/1'||
      Object.keys(sidecar).length!==2||!sidecar.rows||typeof sidecar.rows!=='object'||Array.isArray(sidecar.rows)||Object.keys(sidecar.rows).length>64){clear();return;}
    bound=true;
    for(const [id,prior] of samples){
      const matching=rules.filter(r=>r?.entity===id),rule=matching[0],op=Object.hasOwn(sidecar.rows,id)?sidecar.rows[id]:null,m=prior.marker;
      const hasMax=['queued','parallel'].includes(m.mode);
      if(matching.length!==1||rule.editor_id!==m.nativeId||rule.state!==m.sample.state||!op||typeof op!=='object'||Array.isArray(op)){samples.delete(id);continue;}
      const hasNativeMs=Object.hasOwn(op,'native_state_updated_ms'),nativeMs=op.native_state_updated_ms,serverAt=timestamp(op.state_updated_at);
      const validMs=Number.isSafeInteger(nativeMs)&&nativeMs>0&&nativeMs<=8640000000000000;
      if(Object.keys(op).length!==(hasMax?4:3)+Number(hasNativeMs)||hasNativeMs&&!validMs||!serverAt||
         op.mode!==m.mode||op.reported_runs!==m.count||
         (app?serverAt!==m.at:!hasNativeMs||!validMs||nativeMs!==m.at)||
         (hasMax?op.configured_max!==m.max:Object.hasOwn(op,'configured_max'))){samples.delete(id);continue;}
      prior.rule=rule;capturePlan(prior,rule,serverAt,nativeMs);prior.text=(app?'HA-Stand bei Strukturabruf · ':'HA-Serverstand bei Strukturabruf · ')+({single:'Einzelbetrieb',restart:'Neustart',parallel:'Parallelbetrieb',queued:'Warteschlange'}[m.mode])+': '+m.count+
        (m.mode==='queued'?' gemeldete Lauf-/Warteinstanz(en) zusammen':' gemeldete Laufinstanz(en)')+(hasMax?' · konfiguriertes Maximum '+m.max:'')+
        (app?'. Momentaufnahme, keine Aussage über Ausführungserfolg.':'. Native-Zeitabgleich auf Millisekunden begrenzt; keine lückenlose Aktualität oder Ausführung bestätigt.');
    }
    if(!samples.size)clear();
  },configuredTime(rule,invalidate=false){
    // Leaving an already selected rule irrevocably retires that rule's
    // dated plan. A fresh deliberate read creates a new lease.
    if(invalidate){for(const prior of samples.values())delete prior.plan;selectedPlan=null;return '';}
    if(selectedPlan&&selectedPlan!==rule){
      for(const prior of samples.values())if(prior.rule===selectedPlan)delete prior.plan;
    }
    selectedPlan=rule??null;
    if(!rule||app||closed||!bound)return '';
    if(!current()||!watchCurrent()||!sameReg(anchor,owner)){for(const prior of samples.values())delete prior.plan;return '';}
    const prior=samples.get(rule.entity);
    if(!prior||prior.rule!==rule)return '';
    if(!same(rule.entity,prior)||!samePlan(prior)){delete prior.plan;return '';}
    return prior.plan.text;
  },text(rule){if(closed||!bound)return '';if(!current()||!watchCurrent()||!sameReg(anchor,owner)){clear();return '';}const prior=samples.get(rule?.entity);
    if(!prior||prior.rule!==rule)return '';if(!same(rule.entity,prior)){samples.delete(rule.entity);return '';}return prior.text;},mount(rule,note){notes.set(rule.entity,note);const text=this.text(rule);note.textContent=text;note.hidden=!text;},onChange(fn){notify=fn;}};
  if(!current()||!sameReg(anchor,owner))return proof;
  const ids=Object.keys(panel.ha?.states??{});if(ids.length>20000)return proof;
  const rules=ids.filter(id=>/^automation\.[a-z0-9_]{1,128}$/.test(id));if(rules.length>1024)return proof;
  for(const id of rules){const m=marker(id),r=regMarker(id);if(m&&sameReg(id,r))samples.set(id,{marker:m,registry:r});}
  if(!samples.size)return proof;
  panel.ruleOperationProof?.clear();panel.ruleOperationProof=proof;
  doc.addEventListener('visibilitychange',sync);win?.addEventListener('pagehide',clear);win?.addEventListener('pageshow',pageShow);
  connection?.addEventListener?.('disconnected',clear);timer=setTimeout(clear,15000);
  return proof;
}
function mountPsAdminDiscovery({host,anchor,capability,current,canChoose,read,choose}){
  const exactKeys=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).sort().join(',')===keys;
  if(!exactKeys(capability,'anchor,page_size,schema')||capability.schema!=='pilotsuite/admin-zone-discovery/1'||
     capability.anchor!==anchor||capability.page_size!==50||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')||!current())return null;
  const doc=host.ownerDocument,details=doc.createElement('details'),summary=doc.createElement('summary'),
    note=doc.createElement('p'),label=doc.createElement('label'),query=doc.createElement('input'),
    search=doc.createElement('button'),next=doc.createElement('button'),status=doc.createElement('p'),results=doc.createElement('ul');
  details.dataset.psAdminDiscovery='';query.dataset.psAdminDiscoveryQuery='';search.dataset.psAdminDiscoverySearch='';
  next.dataset.psAdminDiscoveryNext='';status.dataset.psAdminDiscoveryStatus='';
  summary.textContent='Weitere HA-Entitäten entdecken';
  note.textContent='Lesbare Entitäten aus dem Home-Assistant-Register suchen, auch ohne passende Zonen-Tags. Eine Auswahl füllt nur die Entitäts-ID aus; die Zuordnung wird erst bewusst geprüft.';
  label.textContent='Name oder Entitäts-ID';query.type='search';query.maxLength=160;query.autocomplete='off';label.append(query);
  search.type='button';search.textContent='Entitäten suchen';next.type='button';next.textContent='Nächste 50';
  status.setAttribute('role','status');results.setAttribute('aria-label','Lesbare Entitäten');
  details.append(summary,note,label,search,status,results,next);host.append(details);
  const dispositions={suggested:'Zuordnungsvorschlag',review:'Zuordnung prüfen',assigned:'Direkt zugeordnet',excluded:'Nicht vorgeschlagen · nur lesen',unrelated:'Kein bestätigter Zonenbezug in dieser Registerprüfung'};
  const reasons={direct_zone_tag:'Direktes Zonen-Tag',device_zone_tag:'Zonen-Tag am Gerät',unique_area:'Eindeutiger HA-Bereich',
    other_zone_tag:'Anderes Zonen-Tag',other_zone_area:'Anderer Zonenbereich',multiple_zone_tags:'Mehrere Zonen-Tags',
    ambiguous_area:'Bereich mehrdeutig',area_conflict:'Bereich widersprüchlich',area_unconfirmed:'Bereich nicht bestätigt',
    portable_service:'Mobiler/gemeinsam nutzbarer Dienst',marked_for_review:'Zur Überprüfung markiert',
    diagnostic_class:'Diagnoseentität',configured_relationship_review:'Konfigurierten Bezug prüfen',
    configured_cross_zone:'Konfigurierte Verweise über Zonen hinweg',configured_local_reference:'Konfigurierter Verweis mit lokalem Bezug',
    configured_other_reference:'Konfigurierter Verweis mit anderem Zonenbezug'};
  const roles=['trigger','condition','target','scene_member'];
  const positiveReasons=['configured_cross_zone','configured_local_reference','configured_other_reference'];
  const safeText=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
  const rowValid=row=>{
    if(!row||!exactKeys(row,Object.hasOwn(row,'configured_evidence')?'configured_evidence,disposition,domain,entity,name,reasons':'disposition,domain,entity,name,reasons')||
       typeof row.entity!=='string'||!(/^[a-z_]+\.[a-z0-9_]{1,248}$/).test(row.entity)||
       row.domain!==row.entity.split('.')[0]||!safeText(row.name,120)||!Object.hasOwn(dispositions,row.disposition)||
       !Array.isArray(row.reasons)||row.reasons.length>Object.keys(reasons).length||new Set(row.reasons).size!==row.reasons.length||
       row.reasons.some(reason=>typeof reason!=='string'||!Object.hasOwn(reasons,reason)))return false;
    const excluded=row.reasons.includes('marked_for_review')||row.reasons.includes('diagnostic_class');
    if(excluded!==(row.disposition==='excluded'))return false;
    const positive=row.reasons.filter(reason=>positiveReasons.includes(reason));
    if(!Object.hasOwn(row,'configured_evidence'))return positive.length===0;
    const e=row.configured_evidence;
    if(!exactKeys(e,'basis,complete,local,other,roles,runtime_proven,unresolved,zone_basis')||
       e.basis!=='literal_configured_subset'||e.zone_basis!=='registry_assignment_or_unique_area_candidate'||
       e.runtime_proven!==false||e.complete!==false||typeof e.unresolved!=='boolean'||
       !Number.isSafeInteger(e.local)||!Number.isSafeInteger(e.other)||e.local<0||e.other<0||e.local+e.other<1||e.local+e.other>128||
       !Array.isArray(e.roles)||!e.roles.length||e.roles.length>4||e.roles.length>e.local+e.other||
       e.roles.some((role,index)=>!roles.includes(role)||(index>0&&roles.indexOf(role)<=roles.indexOf(e.roles[index-1])))||
       !(row.domain==='scene'?e.roles.length===1&&e.roles[0]==='scene_member':row.domain==='automation'&&!e.roles.includes('scene_member')))return false;
    return ['excluded','review','unrelated'].includes(row.disposition)&&!(row.disposition==='unrelated'&&e.local>0)&&
      positive.length===1&&positive[0]===(e.local&&e.other?'configured_cross_zone':e.local?'configured_local_reference':'configured_other_reference');
  };
  const pageValid=(value,offset,priorTotal)=>{
    if(!exactKeys(value,'admin_zone_discovery'))return null;
    const page=value.admin_zone_discovery;
    if(!exactKeys(page,'anchor,items,next_offset,revision,schema,status,total')||page.schema!==capability.schema||
       page.anchor!==anchor||page.status!=='available'||!Number.isSafeInteger(page.total)||page.total<offset||page.total>20000||
       (priorTotal!==null&&page.total!==priorTotal)||!Array.isArray(page.items)||
       page.items.length!==Math.min(50,page.total-offset)||page.items.some(row=>!rowValid(row))||
       new Set(page.items.map(row=>row.entity)).size!==page.items.length)return null;
    const expected=offset+50<page.total?offset+50:null;
    if(page.next_offset!==expected||(expected===null?page.revision!==null:typeof page.revision!=='string'||!/^[a-f0-9]{64}$/.test(page.revision)))return null;
    return page;
  };
  let retired=false,generation=0,pending=null,shown=null,timer=0;
  let chooseButtons=[];
  const inScope=()=>!retired&&details.isConnected&&current();
  const livePage=()=>inScope()&&details.open&&shown&&performance.now()<shown.deadline;
  const controls=()=>{
    const active=inScope()&&details.open&&!pending;
    query.disabled=!inScope();search.disabled=!active;
    next.disabled=!active||!livePage()||shown.cursor===null;next.hidden=next.disabled;
    for(const button of chooseButtons)button.disabled=!active||!livePage()||!canChoose();
  };
  const clearPage=()=>{
    generation++;clearTimeout(timer);timer=0;shown=null;chooseButtons=[];results.replaceChildren();
  };
  const invalidate=(message='Ergebnis nicht mehr aktuell. Bitte bewusst neu suchen.')=>{
    clearPage();status.textContent=message;controls();
  };
  const sync=()=>{
    if(!inScope()){if(!retired){retired=true;invalidate('Aktuelle Admin-Freigabe nicht bestätigt. Geräte-Zuordnungen bewusst erneut prüfen.');}return;}
    if(shown&&performance.now()>=shown.deadline)invalidate();
    else controls();
  };
  const present=(page,offset,deadline,needle)=>{
    const view={deadline,cursor:page.next_offset===null?null:{offset:page.next_offset,revision:page.revision,total:page.total,needle}};
    shown=view;
    for(const row of page.items){
      const li=doc.createElement('li'),heading=doc.createElement(row.disposition==='excluded'||!/^[a-z0-9_]+\.[a-z0-9_]{1,128}$/.test(row.entity)?'span':'button');
      heading.textContent=row.name+' · '+row.entity;
      if(heading.tagName==='BUTTON'){
        heading.type='button';heading.dataset.psAdminDiscoveryChoose='';
        heading.onclick=()=>{sync();if(heading.isConnected&&!heading.disabled&&shown===view&&livePage()&&canChoose())choose({entity:row.entity,name:row.name});};
        chooseButtons.push(heading);
      }
      const disposition=doc.createElement('p');disposition.textContent=dispositions[row.disposition];
      li.append(heading,disposition);
      if(row.reasons.length){const why=doc.createElement('p');why.textContent=row.reasons.map(reason=>reasons[reason]).join(' · ');li.append(why);}
      if(row.configured_evidence){
        const e=row.configured_evidence,ref=doc.createElement('p');
        ref.textContent='Konfigurierte Verweise (Teilmenge): '+e.local+' mit Hinweis auf diese Zone, '+e.other+' auf andere Zonen.'+
          (e.unresolved?' Weitere Bezüge nicht aufgelöst.':'')+' Vollständige Zuordnung und Laufzeit nicht bestätigt.';
        li.append(ref);
      }
      results.append(li);
    }
    status.textContent=page.total?('Ergebnisse '+(offset+1)+'–'+(offset+page.items.length)+' von '+page.total+'.'):'Keine passenden lesbaren Entitäten.';
    timer=setTimeout(()=>{if(shown===view)invalidate();},Math.max(1,deadline-performance.now()));
  };
  const request=async continuation=>{
    sync();if(!inScope()||!details.open||pending)return;
    const needle=query.value.trim(),cursor=continuation&&livePage()?shown.cursor:null;
    if(continuation&&(!cursor||cursor.needle!==needle))return;
    if(typeof needle!=='string'||needle.length>160||/[\x00-\x1f\x7f]/.test(needle))return;
    const offset=cursor?.offset??0,priorTotal=cursor?.total??null,deadline=performance.now()+60000;
    // Remove the page and its opaque one-use cursor before any await. The
    // pending identity stays until that one read settles, even if input or
    // details changed, so no overlap or automatic retry.
    clearPage();const request={generation,deadline};pending=request;
    const options={query:needle,limit:50,...(cursor?{offset,revision:cursor.revision}:{})};
    status.textContent='Lesbare Entitäten werden geprüft …';controls();
    try{
      const data=await read(options);
      if(pending!==request||request.generation!==generation||!inScope()||!details.open||query.value.trim()!==needle)return;
      if(performance.now()>=deadline){invalidate();return;}
      const page=pageValid(data,offset,priorTotal);
      if(!page)throw Error('unexpected discovery response');
      present(page,offset,deadline,needle);
    }catch{if(pending===request&&request.generation===generation&&inScope()&&details.open)invalidate('Ergebnis nicht bestätigt. Bitte bewusst neu suchen.');}
    finally{if(pending===request)pending=null;sync();}
  };
  query.addEventListener('input',()=>invalidate('Suchbegriff geändert. Bitte bewusst suchen.'));
  summary.addEventListener('click',()=>{if(details.open)invalidate();});
  details.addEventListener('toggle',()=>{if(!details.open)invalidate();else sync();});
  search.onclick=()=>void request(false);next.onclick=()=>void request(true);controls();
  return {sync,dispose:()=>{retired=true;clearPage();controls();}};
}
class PilotSuiteAction extends HTMLElement {
  constructor(){super(); this.attachShadow({mode:'open'}); this.seq=0;
    this.shadowRoot.addEventListener('focusout',()=>queueMicrotask(()=>{this.queueDeviceRefresh();this.queueWorkspaceLabelRefresh();}));
    // Do not discard an edited draft or an in-progress action even after
    // focus leaves the card. A deliberate workspace navigation reads fresh.
    for(const event of ['input','change','click'])
      this.shadowRoot.addEventListener(event,()=>{if(this.workspace&&!this.nativeView)this.workspaceLabelInteracted=true;},true);
  }
  // Home Assistant passes narrow on a native custom panel when its own
  // sidebar becomes a drawer. Keep that host control separate from PilotSuite navigation.
  get narrow(){return this.hasAttribute('data-native-ha-narrow');}
  set narrow(value){this.toggleAttribute('data-native-ha-narrow',value===true);this.syncNativeHostExit?.();}
  set hass(hass){
    if(this.ha&&(this.ha.user?.id!==hass.user?.id||this.ha.connection!==hass.connection||
      this.ha.user?.is_admin!==hass.user?.is_admin||this.ha.panelContract?.legacy!==hass.panelContract?.legacy))
      this.historyScopeGeneration=(this.historyScopeGeneration??0)+1;
    if(this.ha&&(this.ha.user?.is_admin!==hass.user?.is_admin||this.ha.panelContract?.legacy!==hass.panelContract?.legacy)){
      this.invalidateGlobalZoneStatus?.();
      this.disposeInlineHistory?.();this.disposeInlineHistory=null;
      this.disposePresentationLayout?.();this.disposePresentationLayout=null;
      this.disposeSensorComparison?.();this.disposeNativeStoreStatus?.();this.disposeNativeStoreStatus=null;this.disposeSceneRecoveryStatus?.();this.disposeSceneRecoveryStatus=null;this.disposeManualObservationStatus?.();this.disposeManualObservationStatus=null;this.disposeWorkspaceMedia?.();this.disposeWorkspaceMedia=null;this.disposeWorkspaceCameras?.();this.disposeWorkspaceCameras=null;this.disposeZoneBrainReads?.();this.disposeZoneBrainReads=null;this.brainRegistryInvalidate?.();
    }
    if(this.ha&&(this.ha.user?.id!==hass.user?.id||this.ha.connection!==hass.connection)){
      this.disposePresentationLayout?.();this.disposePresentationLayout=null;
      this.disposeInlineHistory?.();this.disposeInlineHistory=null;
      this.disposeWorkspaceMedia?.();this.disposeWorkspaceMedia=null;this.disposeWorkspaceCameras?.();this.disposeWorkspaceCameras=null;
      this.disposeManualObservationStatus?.();this.disposeManualObservationStatus=null;
      this.disposeNativeStoreStatus?.();this.disposeNativeStoreStatus=null;this.disposeSceneRecoveryStatus?.();this.disposeSceneRecoveryStatus=null;
      this.disposeSettingsHabitus?.();this.disposeSettingsHabitus=null;
      this.disposeAiTaskCatalogue?.();this.disposeAiTaskCatalogue=null;
      this.disposeNativeZoneActivity?.();this.disposeNativeZoneActivity=null;this.disposeLegacyZoneActivity?.();this.disposeLegacyZoneActivity=null;
      this.disposeZoneBrainReads?.();this.disposeZoneBrainReads=null;this.disposeBrain?.();this.disposeBrain=null;this.disposeHandoverDraft?.();this.disposeHandoverDraft=null;
      this.disposeStyxText?.();this.disposeStyxText=null;
    }
    if(this.ha?.user?.id!==hass.user?.id){
      this.zoneMenuRows=null;this.nativeView=null;this.room=null;this.settingsAnchor=null;this.brainResume=null;this.zoneEditorAnchor=null;this.zoneSearchQuery='';this.zoneFilterOwner=undefined;this.zonePresenceOnly=false;this.zoneMediaOnly=false;this.zoneWindowsOnly=false;this.zoneFavoritesFallback=[];this.scenePins=new Map();this.deviceFinderSearch=new Map();this.ruleFilterQueries=new Map();
    }
    const old=this.ha;
    if(this.nativeUtility&&(old?.user?.id!==hass.user?.id||old?.connection!==hass.connection||hass.user?.is_admin!==true||hass.connection?.connected!==true||hass.panels?.[this.nativeUtility.id]?.url_path!==this.nativeUtility.id))this.closeNativeUtility(false);
    this.ha=hass;
    for(const read of this.nativeMediaWitnessReads??[])read.sync();
    this.nativeManagementLease?.sync();
    this.syncNativeHostExit?.();
    // In-flight House observations cannot capture a new registry after their
    // old request. See the exact reference even across absent→restored maps.
    this.pendingHouseObservation?.();this.pendingHousePresence?.sync();this.mountedHousePresence?.sync();this.pendingSensorReportTimes?.();this.pendingAppReportTimes?.sync();this.pendingDepartureScope?.sync();this.mountedDepartureScope?.sync();this.pendingHealthScope?.sync();this.mountedHealthScope?.sync();this.pendingScheduleWindows?.sync();
    this.pendingAnatomyOverview?.sync();
    if(old&&old.entities&&hass.entities&&old.entities!==hass.entities){
      this.nativeZoneMenuRegistry=(this.nativeZoneMenuRegistry??0)+1;
    }
    this.syncNativeZoneJumps?.();
    this.syncHouseWeatherChoices?.();
    if(this.nativeUtility?.content){
      this.nativeUtility.content.hass=hass;
      if(this.nativeUtility.id==='pilotsuite-swagger')this.nativeUtility.content.panel=hass.panels[this.nativeUtility.id];
    }
    this.start();
    this.syncNativeAppearance();
    if(old&&old.user?.id===hass.user?.id&&old.connection===hass.connection){
      if(old.entities&&hass.entities&&old.entities!==hass.entities)this.brainRegistryInvalidate?.();
      this.observeWorkspaceRegistryLabels(old.entities,hass.entities);
    }
    for(const evidence of this.shadowRoot.querySelectorAll('.ps-run-evidence,.ps-rule-runs'))evidence.syncScope?.();
    this.ruleStopReviewActive?.sync();
    this.ruleBlueprints?.sync();this.ruleOperationProof?.sync();
    this.pendingRuleFeedback?.sync();
    this.sceneOverlapActive?.sync();this.sceneAftercheckFlow?.sync();
    this.pendingHabitusPreview?.sync();this.syncHabitusPreview?.();
    this.syncMiniOriginalScope?.();this.brainSensorFeed?.(hass.states);this.syncSensorComparison?.();this.syncSensorReportTimes?.();this.syncScheduleWindows?.();
    this.nativeOriginalPresentation?.sync();
    if(this.appEntityDialog&&!this.appEntityDialog.current?.())this.closeAppEntityDetails();
    else this.appEntityDialog?.update?.(hass.states);
    this.syncDeviceTile();
    this.syncWorkspacePresence();this.syncNativeSensorOriginalScope?.();
    for(const impact of this.shadowRoot.querySelectorAll('[data-ps-sensor-failure-impact]'))impact.syncImpact?.();
    for(const comparison of this.shadowRoot.querySelectorAll('[data-ps-scope-dry]'))comparison.syncDryComparison?.();
    for(const value of this.shadowRoot.querySelectorAll('[data-ps-sensor-reading]'))value.syncReading(hass.states);
    for(const chart of this.shadowRoot.querySelectorAll('[data-ps-sensor-compact],.ps-inline-history-plot,[data-ps-history-detail],[data-ps-binary-detail]'))chart.syncReading?.(hass.states);
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-device-finder-status]'))node.syncState?.();
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-device-shortcut-scope]'))node.syncShortcutScope?.();
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-soundcloud]'))node.syncState?.(hass.states);
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-rule-enabled]'))node.syncState?.(hass.states);
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-nearby-cap]'))node.syncCap?.(hass.states);
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-legacy-gap-history]'))node.syncGapHistory?.(hass.states);
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-afterrun-comparison]'))node.syncAfterrun?.();
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-light-preference]'))node.syncState?.(hass.states);
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-label-registry]'))node.syncState?.();
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-membership-authority]'))node.syncMembership?.();
    for(const control of this.shadowRoot.querySelectorAll('ps-zone-action'))control.hass=hass;
    for(const card of this.shadowRoot.querySelectorAll('[data-ps-thermostat]'))card.hass=hass;
    for(const card of this.shadowRoot.querySelectorAll('[data-ps-climate-card]'))card.syncState?.(hass.states);
    for(const card of this.shadowRoot.querySelectorAll('[data-ps-vacuum-card],[data-ps-cover-card],[data-ps-manual-helper]'))card.syncState?.(hass.states);
    for(const card of this.shadowRoot.querySelectorAll('[data-ps-zone-media-card],[data-ps-zone-camera-card],[data-ps-shared-service]'))card.syncState?.(hass.states);
  }
  nativeAppearanceScope(){
    const ha=this.ha;
    return this.dataset.pilotAppShell!=='true'&&!this.embedded&&this.workspace&&!this.dialog&&
      ha?.user?.is_admin===true&&typeof ha.user.id==='string'&&ha.connection?.connected===true&&
      ha.panels?.['pilotsuite-zone']?.config?.pilotsuite_appearance_profile===true;
  }
  applyNativeAppearance(){
    // Embedded entity controls inherit the exact host palette, not a second
    // per-device theme. The standalone App keeps its own existing preferences.
    if(this.dataset.pilotAppShell==='true'||this.embedded||document.documentElement?.dataset?.psTheme){
      delete this.dataset.psNativeTheme;delete this.dataset.psNativeDensity;return;
    }
    const profile=this.nativeAppearance?.value;
    const mode=profile?.theme;
    if(mode==='dark'||mode==='light')this.dataset.psNativeTheme=mode;
    else if(typeof this.ha?.themes?.darkMode==='boolean')this.dataset.psNativeTheme=this.ha.themes.darkMode?'dark':'light';
    else delete this.dataset.psNativeTheme;
    if(profile?.density==='compact')this.dataset.psNativeDensity='compact';else delete this.dataset.psNativeDensity;
  }
  nativeAppearanceResult(value){
    return value?.schema==='pilotsuite/native-appearance/1'&&['auto','light','dark'].includes(value.theme)&&
      ['comfortable','compact'].includes(value.density)&&Number.isSafeInteger(value.revision)&&value.revision>=0&&value.revision<=1000000000?
      {theme:value.theme,density:value.density,revision:value.revision}:null;
  }
  resetNativeAppearance(){this.nativeAppearance=null;this.applyNativeAppearance();}
  syncNativeAppearance({refresh=false}={}){
    const actor=this.ha?.user?.id,connection=this.ha?.connection;
    if(!this.isConnected||!this.nativeAppearanceScope()||this.offline){this.resetNativeAppearance();return null;}
    let profile=this.nativeAppearance;
    if(!profile||profile.actor!==actor||profile.connection!==connection||refresh){
      const previous=profile?.actor===actor&&profile.connection===connection?profile.value:null;
      profile={actor,connection,value:previous,pending:null};this.nativeAppearance=profile;
      const current=()=>this.nativeAppearance===profile&&this.isConnected&&!this.offline&&this.nativeAppearanceScope()&&
        this.ha.user.id===actor&&this.ha.connection===connection;
      profile.pending=this.call('appearance_profile').then(value=>{
        if(!current())return null;
        profile.value=this.nativeAppearanceResult(value);this.applyNativeAppearance();return profile.value;
      }).catch(()=>{if(current()){profile.value=null;this.applyNativeAppearance();}return null;});
    }
    this.applyNativeAppearance();return profile;
  }
  mountNativeAppearanceSettings(seq){
    if(!this.nativeAppearanceScope())return;
    const {body}=this.workspaceSection('Persönliche Darstellung','native-appearance');
    const note=document.createElement('p'),status=document.createElement('p'),form=document.createElement('div'),save=document.createElement('button'),reload=document.createElement('button');
    note.textContent='Nur deine PilotSuite-Darstellung. Keine Geräte, Labels, Automationen oder Lernfreigaben werden geändert.';
    status.setAttribute('role','status');form.className='ps-appearance-profile ps-settings-fields';
    const make=(label,choices)=>{const wrapper=document.createElement('label'),select=document.createElement('select');wrapper.textContent=label;
      for(const [id,title] of choices){const option=document.createElement('option');option.value=id;option.textContent=title;select.append(option);}wrapper.append(select);form.append(wrapper);return select;};
    const theme=make('Farbschema',[['auto','Wie Home Assistant'],['light','Hell'],['dark','Dunkel']]);
    const density=make('Abstände',[['comfortable','Komfortabel'],['compact','Kompakt']]);
    save.type=reload.type='button';save.textContent='Darstellung speichern';reload.textContent='Darstellung erneut lesen';form.append(save,reload);body.append(note,form,status);
    const actor=this.ha.user.id,connection=this.ha.connection;
    const current=()=>seq===this.seq&&body.isConnected&&!this.offline&&this.nativeAppearanceScope()&&this.ha.user.id===actor&&this.ha.connection===connection;
    let busy=false,version=null,points=[],preview=null,pointsReady=false,pointsGeneration=0;
    const supportsPoints=this.ha.panels?.['pilotsuite-zone']?.config?.pilotsuite_appearance_savepoints===true;
    const pointsBox=document.createElement('section'),pointsTitle=document.createElement('h3'),pointsNote=document.createElement('p'),pointsStatus=document.createElement('p'),pointsLabel=document.createElement('label'),pointSelect=document.createElement('select'),newPoint=document.createElement('button'),showPoint=document.createElement('button'),confirmPoint=document.createElement('button'),cancelPoint=document.createElement('button'),previewText=document.createElement('p');
    pointsTitle.textContent='Darstellungspunkte';pointsNote.textContent='Sichert nur dein Farbschema und deine Abstände. Kein Home-Assistant-Backup, keine Geräte- oder Lernkonfiguration. Maximal acht Punkte.';
    pointsLabel.textContent='Gespeicherter Darstellungspunkt';pointsLabel.append(pointSelect);pointsStatus.setAttribute('role','status');previewText.setAttribute('role','status');
    for(const [button,label] of [[newPoint,'Darstellungspunkt erstellen'],[showPoint,'Wiederherstellung prüfen'],[confirmPoint,'Darstellung jetzt wiederherstellen'],[cancelPoint,'Vorschau abbrechen']]){button.type='button';button.textContent=label;}
    pointsBox.className='ps-appearance-savepoints';pointsBox.append(pointsTitle,pointsNote,newPoint,pointsLabel,showPoint,previewText,confirmPoint,cancelPoint,pointsStatus);if(supportsPoints)body.append(pointsBox);
    const labels={auto:'Wie Home Assistant',light:'Hell',dark:'Dunkel',comfortable:'Komfortabel',compact:'Kompakt'};
    const dirty=()=>!!version&&(theme.value!==version.theme||density.value!==version.density);
    const resetPreview=()=>{preview=null;previewText.textContent='';};
    const controls=()=>{
      theme.disabled=density.disabled=busy||!version;save.disabled=busy||!version||!dirty();reload.disabled=busy;
      newPoint.disabled=busy||!version||dirty()||!pointsReady||version.revision===0||points.length>=8;
      pointSelect.disabled=showPoint.disabled=busy||!version||dirty()||!pointsReady||!points.length;
      confirmPoint.hidden=cancelPoint.hidden=!preview;confirmPoint.disabled=busy||dirty()||!preview?.changed;cancelPoint.disabled=busy;
    };
    const checkedPoints=(answer)=>{
      const value=this.nativeAppearanceResult(answer?.profile);
      if(answer?.schema!=='pilotsuite/native-appearance-savepoints/1'||!value||answer.limit!==8||!Array.isArray(answer.points)||answer.points.length>8||new Set(answer.points.map(row=>row?.id)).size!==answer.points.length||
        answer.points.some(row=>!row||!/^[a-f0-9]{32}$/.test(row.id??'')||!['auto','light','dark'].includes(row.theme)||!['comfortable','compact'].includes(row.density)||!Number.isSafeInteger(row.source_revision)||row.source_revision<1||row.source_revision>value.revision||typeof row.created_at!=='string'||row.created_at.length>40||!Number.isFinite(Date.parse(row.created_at))))return null;
      return {value,points:answer.points};
    };
    const renderPoints=rows=>{const selected=pointSelect.value;points=rows;pointSelect.replaceChildren();for(const point of rows){const option=document.createElement('option');option.value=point.id;option.textContent=new Date(point.created_at).toLocaleString('de-DE')+' · '+labels[point.theme]+' / '+labels[point.density];pointSelect.append(option);}if(rows.some(point=>point.id===selected))pointSelect.value=selected;pointsReady=true;};
    const listPoints=async()=>{
      if(!supportsPoints||!current())return;const request=++pointsGeneration;pointsReady=false;controls();
      try{const answer=checkedPoints(await this.call('appearance_savepoints',{operation:'list'}));if(!current()||request!==pointsGeneration)return;if(!answer||!version||answer.value.revision!==version.revision)throw Error('changed');renderPoints(answer.points);pointsStatus.textContent=points.length===1?'1 Darstellungspunkt vorhanden.':points.length?points.length+' Darstellungspunkte vorhanden.':'Noch kein Darstellungspunkt.';}
      catch{if(current()&&request===pointsGeneration)pointsStatus.textContent='Darstellungspunkte nicht bestätigt. Bitte Darstellung erneut lesen.';}finally{if(current()&&request===pointsGeneration)controls();}
    };
    const pointOperation=async(operation)=>{
      if(!supportsPoints||!current()||busy||!version||dirty()||!pointsReady)return;
      const profile=this.nativeAppearance,expected=version.revision,selected=pointSelect.value;
      if(operation==='create'&&newPoint.disabled||operation==='preview'&&showPoint.disabled||operation==='restore'&&confirmPoint.disabled)return;
      const receipt={expected_revision:expected,...(operation!=='create'?{point:selected}:{}),...(operation==='restore'?{token:preview.token,confirmed:true}:{})};
      ++pointsGeneration;if(operation!=='restore')resetPreview();busy=true;controls();pointsStatus.textContent='Darstellungspunkt wird geprüft …';
      try{const raw=await this.call('appearance_savepoints',{operation,receipt});if(!current()||profile!==this.nativeAppearance)return;
        const answer=checkedPoints(raw);if(!answer)throw Error('point');
        if(operation==='restore'){
          if(raw.restored!==selected||answer.value.theme!==preview?.to.theme||answer.value.density!==preview?.to.density||answer.value.revision!==expected+1)throw Error('restore');
          version=answer.value;profile.value=version;profile.pending=Promise.resolve(version);theme.value=version.theme;density.value=version.density;this.applyNativeAppearance();resetPreview();renderPoints(answer.points);status.textContent='Persönliche Darstellung wiederhergestellt.';pointsStatus.textContent='Darstellungspunkt wiederhergestellt. Keine HA-Konfiguration geändert.';
        }else{
          if(answer.value.revision!==expected||answer.value.theme!==version.theme||answer.value.density!==version.density)throw Error('changed');renderPoints(answer.points);
          if(operation==='create'){
            if(!points.some(row=>row.id===raw.created))throw Error('created');pointSelect.value=raw.created;pointsStatus.textContent='Darstellungspunkt erstellt.';
          }else{
            const item=points.find(row=>row.id===selected),proposal=raw.preview;
            if(!item||proposal?.point!==selected||!/^[a-f0-9]{32}$/.test(proposal.token??'')||proposal.from?.theme!==version.theme||proposal.from?.density!==version.density||proposal.to?.theme!==item.theme||proposal.to?.density!==item.density||proposal.changed!==(item.theme!==version.theme||item.density!==version.density))throw Error('preview');
            preview=proposal;previewText.textContent='Farbschema: '+labels[proposal.from.theme]+' → '+labels[proposal.to.theme]+' · Abstände: '+labels[proposal.from.density]+' → '+labels[proposal.to.density]+(proposal.changed?'':' · Keine Änderung.');pointsStatus.textContent='Vorschau: Noch nichts geändert.';
          }
        }
      }catch{if(current()){resetPreview();pointsReady=false;pointsStatus.textContent='Darstellungspunkt nicht bestätigt oder geändert. Bitte Darstellung erneut lesen.';}}
      finally{if(current()){busy=false;controls();}}
    };
    newPoint.onclick=()=>void pointOperation('create');showPoint.onclick=()=>void pointOperation('preview');confirmPoint.onclick=()=>void pointOperation('restore');cancelPoint.onclick=()=>{resetPreview();controls();};pointSelect.onchange=()=>{resetPreview();controls();};
    const read=async(refresh=false)=>{if(!current()||busy)return;busy=true;version=null;pointsReady=false;pointsGeneration++;resetPreview();controls();status.textContent='Darstellung wird gelesen …';
      const profile=this.syncNativeAppearance({refresh});const value=profile?await profile.pending:null;
      if(!current()||profile!==this.nativeAppearance)return;
      version=value;busy=false;if(value){theme.value=value.theme;density.value=value.density;status.textContent='Persönliche Darstellung geladen.';}
      else status.textContent='Persönliche Darstellung nicht verfügbar. Home-Assistant-Standard bleibt erhalten.';controls();if(value)void listPoints();};
    theme.onchange=density.onchange=()=>{resetPreview();controls();};reload.onclick=()=>void read(true);
    save.onclick=async()=>{if(!current()||busy||save.disabled||!version)return;const profile=this.nativeAppearance;
      const requested={theme:theme.value,density:density.value,expected_revision:version.revision};busy=true;pointsReady=false;pointsGeneration++;resetPreview();controls();status.textContent='Darstellung wird gespeichert …';
      try{const value=this.nativeAppearanceResult(await this.call('appearance_profile',{save:requested}));
        if(!current()||profile!==this.nativeAppearance)return;
        if(!value||value.theme!==requested.theme||value.density!==requested.density||value.revision<=requested.expected_revision)throw Error('changed');
        profile.value=value;profile.pending=Promise.resolve(value);version=value;this.applyNativeAppearance();status.textContent='Persönliche Darstellung gespeichert.';resetPreview();void listPoints();
      }catch{if(current()){version=null;status.textContent='Darstellung nicht bestätigt oder geändert. Bitte erneut lesen.';}}
      finally{if(current()){busy=false;controls();}}};
    void read();
  }
  set route(route){this.start();this.syncNativeAppearance()}
  connectedCallback(){this.start();this.syncNativeAppearance()}
  disconnectedCallback(){this.nativeManagementLease?.stop(false);this.disposeNativeHostExit?.();this.disposeNativeHostExit=null;this.syncNativeHostExit=null;this.ruleOperationProof?.clear();this.pendingRuleFeedback?.clear();this.ruleBlueprints?.clear();this.nativeOriginalPresentation?.cancel();this.sceneAftercheckFlow?.clear();this.disposeSensorComparison?.();this.withdrawSensorReportTimes();this.withdrawScheduleWindows();this.withdrawDepartureScope();this.withdrawSensorHealth();this.withdrawHousePresence();this.pendingAnatomyOverview?.cancel();this.disposeLabelMetadata?.();this.disposeLabelMetadata=null;this.disposeAtmospherePreview?.();this.disposeAtmospherePreview=null;this.pendingHabitusPreview?.invalidate();this.disposeHabitusPreview?.();for(const comparison of this.shadowRoot.querySelectorAll('details[data-ps-scope-dry]'))comparison.syncDryComparison?.();this.disposeHandoverDraft?.();this.disposeHandoverDraft=null;this.ruleStopReviewActive?.clear();this.sceneOverlapActive?.clear();this.disposeRuleRunOverview?.();this.disposeRuleRunOverview=null;this.disposePresentationLayout?.();this.disposePresentationLayout=null;this.resetNativeAppearance();this.closeNativeUtility(false);this.closeAppEntityDetails();this.disposeHouseWeatherChoices?.();this.disposeAiTaskCatalogue?.();this.disposeAiTaskCatalogue=null;this.disposeNativeZoneActivity?.();this.disposeNativeZoneActivity=null;this.disposeSettingsHabitus?.();this.disposeSettingsHabitus=null;this.disposeNativeSensorOriginalScope?.();this.disposeInlineHistory?.();this.disposeInlineHistory=null;this.disposeWorkspaceMedia?.();this.disposeWorkspaceMedia=null;this.disposeWorkspaceCameras?.();this.disposeWorkspaceCameras=null;this.disposeManualObservationStatus?.();this.disposeManualObservationStatus=null;this.disposeNativeStoreStatus?.();this.disposeNativeStoreStatus=null;this.disposeSceneRecoveryStatus?.();this.disposeSceneRecoveryStatus=null;this.disposeLegacyZoneActivity?.();this.disposeLegacyZoneActivity=null;this.disposeLegacyScenePreview?.();this.disposeLegacyScenePreview=null;this.disposeLegacyHabitusPreparation?.();this.disposeLegacyHabitusPreparation=null;clearTimeout(this.deviceRefresh);clearTimeout(this.workspaceLabelTimer);this.workspaceLabelPending=null;this.nativeHistoryCleanup?.();this.nativeHistoryCleanup=null;this.yamlReturnCleanup?.();this.disposeZoneBrainReads?.();this.disposeZoneBrainReads=null;this.disposeBrain?.();this.disposeBrain=null;this.disposeStyxText?.();this.disposeStyxText=null;this.stopDialog();this.seq++;this.key=null;this.last=null;this.unwatch()}
  unwatch(){
    if(!this.connection)return;
    this.connection.removeEventListener('disconnected',this.lost);
    this.connection.removeEventListener('ready',this.ready);
    this.connection=null;
  }
  watch(connection){
    if(connection===this.connection)return;
    this.unwatch();this.nativeManagementWriteUnknown=null;clearTimeout(this.workspaceLabelTimer);this.workspaceLabelPending=null;this.connection=connection;this.key=null;this.zoneMenuRows=null;this.scopedNativeZoneMenu=null;
    const deepActive=()=>{let node=this.ownerDocument.activeElement;while(node?.shadowRoot?.activeElement)node=node.shadowRoot.activeElement;return node;};
    let zoneFocus=null;
    this.lost=()=>{
      this.closeNativeUtility(false);
      if(this.connection!==connection)return;
      const managementUnknown=this.nativeManagementLease?.pendingWrite?.()===true;
      if(managementUnknown)this.nativeManagementWriteUnknown={actor:this.ha?.user?.id,connection};
      this.nativeManagementLease?.stop(false);
      if(this.nativeManagementStaged()&&this.nativeView==='editor'&&this.nativeSection==='labels')this.retireNativeManagementHistory();
      const restoreZoneFocus=this.workspace&&!this.nativeView&&!!this.anchor&&!!this.shadowRoot.activeElement;
      this.zoneMenuRows=null;this.scopedNativeZoneMenu=null;this.resetNativeAppearance();
      if(this.endInFlight)this.endOutcomeUnknown=true;
      this.endInFlight=false;
      clearTimeout(this.deviceRefresh);clearTimeout(this.workspaceLabelTimer);this.workspaceLabelPending=null;this.stopDialog();this.seq++;this.offline=true;
      this.draw('Verbindung getrennt',managementUnknown?'Speicherung nicht bestätigt. Bitte Register erneut prüfen, nicht erneut speichern.':this.endOutcomeUnknown?'Voriger Skriptaufruf nicht bestätigt. Kein erneuter Aufruf.':
        this.last?`Zuletzt bekannt: ${this.last}. Kein aktueller Nachweis.`:'Kein aktueller Nachweis.');
      zoneFocus=restoreZoneFocus?{actor:this.ha.user?.id,anchor:this.anchor,room:this.room,element:deepActive()}:null;
    };
    this.ready=()=>{
      if(this.connection!==connection||!this.offline)return;
      const resume=zoneFocus;zoneFocus=null;
      this.offline=false;this.syncNativeAppearance();
      if(this.workspace){
        // Re-read the destination after the same connection returns, not a command, draft, or live observer.
        // Keep the passive editor destination and settings section on a
        // same-connection resume. Neither stores an action, draft or grant.
        // The editor still needs an explicit inventory read and Settings
        // always issues its fresh scoped read before showing any result.
        if(this.nativeView==='editor'){
          if(this.nativeZoneEditorAvailable())this.showNativeZoneEditor(this.zoneEditorAnchor??null,
            {focusLabels:this.nativeSection==='labels'&&this.ha.user?.is_admin===true});
          else this.showWorkspace({focus:true});
          const unknown=this.nativeManagementWriteUnknown;this.nativeManagementWriteUnknown=null;
          if(unknown?.actor===this.ha?.user?.id&&unknown.connection===connection){
            const status=this.shadowRoot.querySelector('[data-ps-section="zone-editor-devices"] [role="status"]');
            if(status)status.textContent='Speicherung nicht bestätigt. Bitte Register erneut prüfen, nicht erneut speichern.';
          }
          return;
        }
        if(this.nativeView==='rules'){
          this.showNativeRules(this.rulesAnchor??null,null,null,{section:this.nativeSection});return;
        }
        if(this.nativeView==='settings'){
          const section=this.nativeSection==='diagnostics'&&this.ha.user?.is_admin!==true?null:this.nativeSection;
          this.showNativeSettings(this.settingsAnchor??null,{focus:true,section});return;
        }
        // Only restore the safe selected-zone heading if PilotSuite owned
        // focus before the outage and the user has not moved it elsewhere.
        const sameFocus=()=>resume&&resume.actor&&this.ha.user?.id===resume.actor&&this.connection===connection&&
          this.workspace&&!this.nativeView&&this.anchor===resume.anchor&&this.room===resume.room&&deepActive()===resume.element;
        if(sameFocus()){this.showWorkspace({focus:true,focusGuard:sameFocus});return;}
        this.openView(this.nativeView,this.nativeView==='brain'?this.brainResume:null);return;
      }
      if(this.dialog){this.draw('Styx','Bitte stelle die Frage nach dem Verbindungswechsel erneut.');return}this.read();
    };
    connection.addEventListener('disconnected',this.lost);
    connection.addEventListener('ready',this.ready);
    this.offline=!connection.connected;
  }
  start(){
    if(!this.isConnected||!this.ha)return;
    this.watch(this.ha.connection);
    // App-owned chat handoff mounts the local form with the exact existing
    // facade; no URL context, workspace bootstrap or provider route.
    if(this.dataset.pilotLocalStyx==='true'){
      const key='app-local-styx:'+this.ha.user?.id;
      if(this.key===key)return;
      this.key=key;this.workspace=true;this.anchor=null;this.last=null;
      if(this.offline)this.lost();else this.showNativeStyx();
      return;
    }
    const utilityReturn=this.consumeUtilityReturn();
    const q=new URLSearchParams(location.search),anchor=this.embedded?.anchor??q.get('zone'),entity=this.embedded?.entity??q.get('device');
    if(!this.embedded&&q.get('dialog')==='1'){
      const key='dialog:'+this.ha.user?.id;
      if(this.key===key)return;
      this.seq++;this.key=key;this.dialog=true;this.workspace=false;this.last=null;this.stopDialog();this.listen();return;
    }
    this.dialog=false;this.stopDialog();
    this.workspace=!entity;
    if(this.workspace){
      const key=JSON.stringify(['workspace',anchor,this.ha.user?.id]);
      if(this.key===key)return;
      this.last=null;this.key=key;this.anchor=anchor;this.nativeView=null;
      const nativeWindow=this.nativeZoneHistoryWindow();
      if(nativeWindow){
        this.mountNativeZoneHistory(nativeWindow);
        const saved=utilityReturn??this.nativeZoneHistoryState(nativeWindow.history.state);
        if(saved&&!this.offline){
          if(utilityReturn)try{
            nativeWindow.history.replaceState({...nativeWindow.history.state,
              psNativeHostZone:{...saved,actor:this.ha.user.id}},'',nativeWindow.location.href);
          }catch{/* direct return remains usable */}
          this.restoreNativeZoneHistory(saved);return;
        }
      }
      if(this.offline)this.lost();else this.showWorkspace();return;
    }
    const key=JSON.stringify([anchor,entity,this.ha.user?.id]);
    if(this.key===key)return;
    this.last=null;this.key=key;this.scope={anchor,entity};
    if(this.offline)this.lost();else this.read();
  }
  setNativeWorkspaceView(view,anchor=null,detail=null){
    const previous=this.nativeView??'zones';
    this.nativeView=view==='zones'?null:view;
    this.nativeSection=this.nativeHistorySection(view,detail?.section);
    if(previous!==view&&!this.embedded&&this.isConnected&&typeof CustomEvent==='function'){
      this.dispatchEvent(new CustomEvent('ps-native-workspace-view',{detail:view}));
    }
    if(!this.nativeHistoryRestoring){
      const win=this.nativeZoneHistoryWindow();
      if(!win)return;
      const before=this.nativeZoneHistoryState(win.history.state)??{view:previous,...this.workspaceLocation()};
      const after=view==='zones'?{view,...this.workspaceLocation()}:{view,anchor,room:null};
      if(this.nativeSection)after.section=this.nativeSection;
      if(view==='brain'&&anchor){
        const rule=this.nativeHistoryRule(detail?.rule);
        const sensor=rule?null:this.nativeHistorySensor(detail);
        if(rule)after.rule=rule;
        if(sensor)after.sensor=sensor;
      }
      this.rememberNativeZoneHistory(before,after);
    }
  }
  syncWorkspacePresence(){
    for(const node of this.shadowRoot.querySelectorAll('[data-ps-presence-anchor]')){
      const anchor=node.dataset.psPresenceAnchor,states=this.ha?.states;
      const row=states&&Object.hasOwn(states,anchor)?states[anchor]:null;
      // The authorized anchor roster alone does not attest a live sample.
      // An absent or mismatched identity must never inflate known coverage.
      const verified=!this.offline&&row&&typeof row==='object'&&!Array.isArray(row)&&
        Object.hasOwn(row,'entity_id')&&row.entity_id===anchor&&Object.hasOwn(row,'state')&&
        Object.hasOwn(row,'attributes')&&row.attributes&&typeof row.attributes==='object'&&!Array.isArray(row.attributes)&&
        !row.attributes.restored&&!row.attributes.assumed_state;
      const state=verified&&(row.state==='on'||row.state==='off')?row.state:'unknown';
      const label=state==='on'?'Anwesend':state==='off'?'Nicht anwesend':'Anwesenheit unbekannt';
      if(node.textContent!==label)node.textContent=label;
      if(node.dataset.state!==state)node.dataset.state=state;
    }
    for(const node of this.shadowRoot.querySelectorAll('.ps-zone-media-status,.ps-zone-window-status'))node.syncState?.(this.ha?.states);
    this.shadowRoot.querySelector('[data-ps-zone-overview]')?.applyPresenceFilter?.();
    this.shadowRoot.querySelector('[data-ps-house-weather]')?.syncState?.(this.ha?.states);
    this.shadowRoot.querySelector('[data-ps-zone-sensor-health]')?.syncState?.(this.ha?.states);
  }
  workspacePresence(anchor){
    const status=document.createElement('span');
    status.className='ps-zone-presence';status.dataset.psPresenceAnchor=anchor;
    return status;
  }
  brainDirectHelperIdentity(scope,anchor,entity){
    if(typeof entity!=='string'||!/^(input_boolean|input_number)\.[a-z0-9_]{1,128}$/.test(entity)||
       typeof scope?.zone!=='string'||!scope.zone.trim()||!Array.isArray(scope?.members)||scope.members.length>128||
       scope.members.filter(row=>row?.entity===entity).length!==1||
       scope.label_membership?.truncated!==false||!Array.isArray(scope.label_membership.items)||
       scope.label_membership.items.length>512||!scope.device_scope||typeof scope.device_scope!=='object'||Array.isArray(scope.device_scope)||
       scope.device_scope.manual_lighting?.helper===entity)return null;
    const matches=scope.label_membership.items.filter(row=>row?.entity===entity);
    const row=matches.length===1?matches[0]:null;
    if(row?.relation!=='assignment'||!Array.isArray(row.label_ids)||row.label_ids.length!==1||
       typeof row.label_ids[0]!=='string'||!/^[a-z0-9_]{1,128}$/.test(row.label_ids[0]))return null;
    const identities=scope.device_scope.helper_original_identities;
    if(identities?.schema!=='pilotsuite/helper-original-identities/1'||identities.anchor!==anchor||
       !/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')||typeof identities.owner_registry_id!=='string'||
       !/^[a-f0-9]{32}$/.test(identities.owner_registry_id)||!Array.isArray(identities.items)||identities.items.length>128)return null;
    const entries=identities.items.filter(item=>item?.entity===entity);
    const entry=entries.length===1?entries[0]:null;
    if(entry?.label_id!==row.label_ids[0]||typeof entry.registry_id!=='string'||!/^[a-f0-9]{32}$/.test(entry.registry_id)||
       entry.registry_id===identities.owner_registry_id||identities.items.filter(item=>item?.registry_id===entry.registry_id).length!==1)return null;
    return {registry_id:entry.registry_id,label_id:entry.label_id,owner_registry_id:identities.owner_registry_id};
  }
  brainDeviceOriginalIdentity(scope,anchor,deviceId,entity){
    const hex=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
    if(!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')||!hex(deviceId)||
       !/^(light|switch|fan|sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(entity??'')||
       typeof scope?.zone!=='string'||!scope.zone.trim()||!Array.isArray(scope.members)||scope.members.length>128||
       scope.sensors?.truncated!==false||!Array.isArray(scope.sensors.items)||scope.sensors.items.length>512||
       scope.label_membership?.truncated!==false||!Array.isArray(scope.label_membership.items)||scope.label_membership.items.length>512)
      return null;
    const memberCount=scope.members.filter(row=>row?.entity===entity).length,
      sensorCount=scope.sensors.items.filter(row=>row?.entity===entity).length;
    if(memberCount+sensorCount!==1||(/^(sensor|binary_sensor)\./.test(entity)?sensorCount:memberCount)!==1)return null;
    const direct=scope.label_membership.items.filter(row=>row?.entity===entity),labels=direct[0]?.label_ids;
    if(direct.length!==1||direct[0]?.relation!=='assignment'||!Array.isArray(labels)||labels.length!==1||
       typeof labels[0]!=='string'||!/^[a-z0-9_]{1,128}$/.test(labels[0]))return null;
    const grouping=scope.device_scope,devices=grouping?.devices,standalone=grouping?.standalone,proof=grouping?.device_original_identities;
    if(!Array.isArray(devices)||devices.length>768||!Array.isArray(standalone)||standalone.length>768||
       standalone.some(id=>typeof id!=='string')||devices.some(row=>typeof row?.id!=='string'||!Array.isArray(row.entities)||
         row.entities.length>768||row.entities.some(id=>typeof id!=='string'))||
       devices.reduce((count,row)=>count+row.entities.length,standalone.length)>768)return null;
    const matching=devices.filter(row=>row.id===deviceId),group=matching[0];
    if(matching.length!==1||!devices.slice(0,128).includes(group)||!group.entities.slice(0,128).includes(entity)||
       standalone.includes(entity)||devices.reduce((count,row)=>count+row.entities.filter(id=>id===entity).length,0)!==1)return null;
    if(proof?.schema!=='pilotsuite/device-original-identities/1'||proof.anchor!==anchor||!hex(proof.owner_registry_id)||
       scope.visual_id!=='registry:'+proof.owner_registry_id||!Array.isArray(proof.items)||proof.items.length>640)return null;
    const matches=proof.items.filter(row=>row?.entity===entity),identity=matches[0];
    if(matches.length!==1||!hex(identity?.registry_id)||identity.registry_id===proof.owner_registry_id||identity.device_id!==deviceId||
       identity.label_id!==labels[0]||proof.items.filter(row=>row?.registry_id===identity.registry_id).length!==1)return null;
    return {registry_id:identity.registry_id,device_id:deviceId,label_id:identity.label_id,owner_registry_id:proof.owner_registry_id};
  }
  brainDeviceOriginalStateCurrent(entity){
    const sample=Object.hasOwn(this.ha?.states??{},entity)?this.ha.states[entity]:null;
    if(sample?.entity_id!==entity||typeof sample.state!=='string'||!sample.state.trim()||
       ['unknown','unavailable'].includes(sample.state)||!sample.attributes||typeof sample.attributes!=='object'||Array.isArray(sample.attributes)||
       ['restored','assumed_state'].some(key=>Object.hasOwn(sample.attributes,key)&&sample.attributes[key]!==false))return false;
    return /^sensor\./.test(entity)||/^(light|switch|fan|binary_sensor)\./.test(entity)&&['on','off'].includes(sample.state);
  }
  brainHelperStateCurrent(entity){
    const sample=Object.hasOwn(this.ha?.states??{},entity)?this.ha.states[entity]:null;
    if(sample?.entity_id!==entity||typeof sample.state!=='string'||!sample.attributes||typeof sample.attributes!=='object'||
       Array.isArray(sample.attributes)||['restored','assumed_state'].some(key=>Object.hasOwn(sample.attributes,key)&&sample.attributes[key]!==false))return false;
    return entity.startsWith('input_boolean.')?['on','off'].includes(sample.state):
      /^input_number\.[a-z0-9_]{1,128}$/.test(entity)&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(sample.state.trim())&&Number.isFinite(Number(sample.state));
  }
  openNativeEntity(entity,origin=this,presentation=null,scopeCurrent=null){
    if(this.dataset?.pilotAppShell==='true'||this.offline||!origin?.isConnected||typeof entity!=='string'||
       !/^[a-z0-9_]+\.[a-z0-9_]+$/.test(entity)||!Object.hasOwn(this.ha?.states??{},entity))return false;
    const sample=this.ha.states[entity];
    if(!sample||sample.entity_id!==undefined&&sample.entity_id!==entity)return false;
    const event=new CustomEvent('hass-more-info',{detail:{entityId:entity},bubbles:true,composed:true});
    let observation=null;
    if(presentation)try{observation=this.observeNativeOriginalPresentation(entity,origin,event,presentation,scopeCurrent);}catch{try{presentation.cancel?.();}catch{}}
    // The existing one synchronous original dispatch remains independent of
    // optional presentation proof (including inability to bind a stock modal).
    origin.dispatchEvent(event);
    try{observation?.sync();}catch{observation?.cancel();}return true;
  }
  observeNativeOriginalPresentation(entity,origin,event,presentation,scopeCurrent){
    this.nativeOriginalPresentation?.cancel();
    const doc=this.ownerDocument,win=doc.defaultView,root=doc.querySelector('home-assistant'),hass=root?.hass;
    const actor=this.ha?.user?.id,admin=this.ha?.user?.is_admin,connection=this.ha?.connection;
    const inRoot=node=>{for(let value=node;value;value=value.parentNode??value.host??null)if(value===root)return true;return false;};
    const modalTag='ha-more-info-dialog',modalElement=()=>root?.shadowRoot?.querySelector(modalTag),
      modalOpen=modal=>!!modal?.shadowRoot?.querySelector('ha-adaptive-dialog[open]');
    const url=win?.location.href,path=win?.location.pathname;
    const currentHost=()=>{try{return !!win&&doc===this.ownerDocument&&doc.querySelector('home-assistant')===root&&root?.isConnected&&
      root?.shadowRoot&&inRoot(this)&&origin.isConnected&&this.isConnected&&this.dataset?.pilotAppShell!=='true'&&
      !this.offline&&!doc.hidden&&win.location.pathname===path&&!!actor&&this.ha?.user?.id===actor&&this.ha?.user?.is_admin===admin&&
      this.ha?.connection===connection&&connection?.connected===true&&root.hass?.user?.id===actor&&root.hass?.user?.is_admin===admin&&
      root.hass?.connection===connection&&root.hass?.states?.[entity]?.entity_id===entity&&
      ['2026.12.2','2026.12.3'].includes(root.hass?.config?.version)&&scopeCurrent?.()===true&&presentation.current?.()===true;}
      catch{return false;}};
    if(!currentHost()||modalOpen(modalElement())||new URL(url).searchParams.has('more-info-entity-id')||
      new URL(url).searchParams.has('more-info-view')||win.history.state?.dialog){presentation.cancel?.();return null;}
    let stopped=false,bound=null,observed=null,openTimer=null,closingTimer=null,closing=false,closeEvent=false,modalWatch=null;
    const cleanup=restore=>{
      if(stopped)return;stopped=true;clearTimeout(openTimer);clearTimeout(closingTimer);
      rootWatch.disconnect();panelWatch.disconnect();parentWatch.disconnect();modalWatch?.disconnect();
      win.removeEventListener('hass-more-info',request,true);win.removeEventListener('dialog-closed',closed,true);
      win.removeEventListener('popstate',historySettled);
      doc.removeEventListener('visibilitychange',sync);
      if(this.nativeOriginalPresentation===operation)this.nativeOriginalPresentation=null;
      try{if(restore)presentation.closed?.();else presentation.cancel?.();}catch{}
    };
    const request=other=>{if(other!==event)cleanup(false);};
    const openedURL=()=>{try{const next=new URL(win.location.href),ids=next.searchParams.getAll('more-info-entity-id');
      if(ids.length!==1||ids[0]!==entity||next.searchParams.getAll('more-info-view').length>1)return false;
      next.searchParams.delete('more-info-entity-id');next.searchParams.delete('more-info-view');return next.href===url;}catch{return false;}};
    const stockCleared=modal=>!!modal&&(modal._entityId??modal.entityId)==null;
    const proof=()=>!stopped&&currentHost()&&modalElement()===bound&&modalOpen(bound)&&
      (bound._entityId??bound.entityId)===entity&&openedURL();
    // Stock HA first removes open, then emits its exact close event after
    // the transition, then settles dialog history asynchronously. None of
    // those intermediate states alone permits restoration.
    const closingIdentity=()=>((bound._entityId??bound.entityId)===entity&&openedURL())||
      (stockCleared(bound)&&win.location.href===url);
    const historySettled=()=>queueMicrotask(sync);
    const beginClosing=()=>{
      if(closing)return;closing=true;try{presentation.pause?.();}catch{}
      win.addEventListener('popstate',historySettled);
      closingTimer=setTimeout(()=>cleanup(false),5000);
    };
    const settle=()=>{
      if(!closeEvent||stopped)return;
      if(!currentHost()||modalElement()!==bound||modalOpen(bound)||!stockCleared(bound)||win.location.href!==url){cleanup(false);return;}
      if(!win.history.state?.dialog)cleanup(true);
    };
    const closed=e=>{
      // A stale event from a reused still-open node is not this closure.
      // Entity ID is cleared by stock at close, so use the prior bound node.
      if(!bound||e.detail?.dialog!==modalTag||!e.composedPath().includes(bound)||modalOpen(bound)||closeEvent)return;
      // Both supported stock bundles clear the ID before emitting close.
      // This is a negative guard, never a substitute for the prior binding.
      if(!currentHost()||modalElement()!==bound||!stockCleared(bound)||win.location.href!==url){cleanup(false);return;}
      beginClosing();closeEvent=true;queueMicrotask(sync);
    };
    function inspect(){
      if(stopped)return;if(!currentHost()){cleanup(false);return;}
      const modal=modalElement();
      if(bound){
        if(modal!==bound){cleanup(false);return;}
        if(modalOpen(bound)){if(closing||!proof())cleanup(false);}
        else{if(!closingIdentity()){cleanup(false);return;}beginClosing();settle();}
        return;
      }
      if(modal!==observed){
        modalWatch?.disconnect();modalWatch=null;observed=modal;
        if(modal?.updateComplete?.then)Promise.resolve(modal.updateComplete).then(sync,()=>cleanup(false));
      }
      if(modal?.shadowRoot&&!modalWatch){modalWatch=new win.MutationObserver(sync);modalWatch.observe(modal.shadowRoot,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});}
      if(!modalOpen(modal))return;
      if((modal._entityId??modal.entityId)!==entity||!openedURL()){cleanup(false);return;}
      bound=modal;clearTimeout(openTimer);try{presentation.opened?.(proof);}catch{cleanup(false);}
    }
    const sync=()=>{try{inspect();}catch{cleanup(false);}};
    const rootWatch=new win.MutationObserver(sync),panelWatch=new win.MutationObserver(sync),parentWatch=new win.MutationObserver(sync);
    const operation={sync,cancel:()=>cleanup(false)};this.nativeOriginalPresentation=operation;
    try{
      rootWatch.observe(root.shadowRoot,{childList:true});panelWatch.observe(this.shadowRoot,{childList:true,subtree:true});
      if(root.parentNode)parentWatch.observe(root.parentNode,{childList:true});
      win.addEventListener('hass-more-info',request,true);win.addEventListener('dialog-closed',closed,true);
      doc.addEventListener('visibilitychange',sync);openTimer=setTimeout(()=>cleanup(false),5000);return operation;
    }catch{cleanup(false);return null;}
  }
  appOwnedEntityHost(view,actor,entity){
    // Only the actual direct, same-origin HA App iframe may hand a verified
    // exact entity to its own host. Read identity/state only, never auth.
    try{
      if(!view||view.parent===view||view.parent!==view.top||view.parent.location.origin!==view.location.origin)return null;
      const parent=view.parent,source=view.frameElement,panel=source?.getRootNode()?.host;
      const root=parent.document.querySelector('home-assistant'),hass=root?.hass;
      if(source?.localName!=='iframe'||source.contentWindow!==view||source.ownerDocument!==parent.document||
         panel?.localName!=='ha-panel-app'||!panel.isConnected||panel.shadowRoot?.querySelector('iframe')!==source||
         !root?.isConnected||!root.shadowRoot||!actor||hass?.connection?.connected!==true||hass.user?.id!==actor||
         hass.user?.is_admin!==this.ha.user?.is_admin||!['2026.12.2','2026.12.3'].includes(hass.config?.version)||
         !Object.hasOwn(hass.states??{},entity)||hass.states[entity]?.entity_id!==entity)return null;
      const path=parent.location.pathname;
      if(!/^\/[a-zA-Z0-9_-]+$/.test(path)||panel.panel?.url_path!==path.slice(1)||
         panel.panel?.component_name!=='app'||!panel.panel?.config?.addon)return null;
      return {parent,source,panel,root,path,url:parent.location.href,connection:hass.connection};
    }catch{return null;}
  }
  async openAppOwnedOriginal({entity,actor,operation,current}){
    if(!current())return 'unavailable';
    // The legacy workspace schema can still verify ordinary scoped members.
    // Only the exact owning stock host may open their original dialog;
    // helper and device-identity-only proofs require the modern contract.
    if(this.ha.panelContract?.legacy===true&&
       (operation?.helperPending||operation?.originalOnlyPending||!/^(light|switch|media_player)\.[a-z0-9_]{1,128}$/.test(entity)))return 'unavailable';
    const view=this.ownerDocument.defaultView,host=this.appOwnedEntityHost(view,actor,entity);
    if(!host)return 'unavailable';
    const {parent,source,panel,root,path,url,connection:hostConnection}=host;
    const modalTag='ha-more-info-dialog';
    const modalElement=()=>root.shadowRoot.querySelector(modalTag);
    const opened=modal=>!!modal?.shadowRoot?.querySelector('ha-adaptive-dialog[open]');
    // Do not replace an existing host dialog or navigate another host route.
    try{
      if(new URL(url).searchParams.has('more-info-entity-id')||new URL(url).searchParams.has('more-info-view')||
         parent.history.state?.dialog||opened(modalElement()))return 'unavailable';
    }catch{return 'unavailable';}
    const sameHost=()=>{
      const next=this.appOwnedEntityHost(view,actor,entity);
      return next?.parent===parent&&next.source===source&&next.panel===panel&&next.root===root&&next.path===path;
    };
    // Presentation additionally binds the actual host socket object. Keep
    // the existing original-dialog dispatch and ordinary focus contract.
    const samePresentationHost=()=>sameHost()&&root.hass?.connection===hostConnection;
    return new Promise(resolve=>{
      let bound=null,pollTimer,focusTimer,settled=false,stopped=false,dispatched=false;
      const finish=value=>{if(settled)return;settled=true;resolve(value);};
      const cleanup=()=>{
        if(stopped)return;stopped=true;clearTimeout(pollTimer);clearTimeout(focusTimer);
        try{operation.presentation?.cancel?.();}catch{}
        parent.removeEventListener('dialog-closed',closed);
        parent.removeEventListener('hass-more-info',otherRequest,true);
        parent.removeEventListener('pointerdown',cancelFocus,true);
        parent.removeEventListener('keydown',cancelFocus,true);
        view.removeEventListener('pointerdown',cancelFocus,true);
        view.removeEventListener('keydown',cancelFocus,true);
        finish(dispatched?'uncertain':'unavailable');
      };
      const cancelFocus=()=>{clearTimeout(focusTimer);if(settled)cleanup();};
      const closed=event=>{
        if(!bound||event.detail?.dialog!==modalTag||!event.composedPath().includes(bound))return;
        parent.removeEventListener('dialog-closed',closed);
        // Native HA owns the modal history/URL. Restore only our own exact
        // opener after stock teardown and only while this scope still lives.
        focusTimer=setTimeout(()=>{
          if(stopped||!current()||!sameHost()||parent.location.href!==url||parent.history.state?.dialog){cleanup();return;}
          const target=operation.origin?.isConnected?operation.origin:operation.restoreFocus?.();
          if(operation.presentation&&!samePresentationHost())try{operation.presentation.cancel?.();}catch{}
          this.closeAppEntityDetails(false,operation);
          if(target?.isConnected){view.focus();source.focus({preventScroll:true});target.focus({preventScroll:true});}
        },100);
        parent.addEventListener('pointerdown',cancelFocus,true);
        parent.addEventListener('keydown',cancelFocus,true);
        view.addEventListener('pointerdown',cancelFocus,true);
        view.addEventListener('keydown',cancelFocus,true);
      };
      const event=new parent.CustomEvent('hass-more-info',{detail:{entityId:entity},bubbles:true,composed:true});
      const otherRequest=other=>{if(other!==event)cleanup();};
      const deadline=Date.now()+5000;
      const check=()=>{
        if(stopped)return;
        if(!current()||!sameHost()){cleanup();return;}
        const modal=modalElement();
        if(opened(modal)){
          if((modal._entityId??modal.entityId)!==entity){cleanup();return;}
          bound=modal;
          try{operation.presentation?.opened?.(()=>current()&&samePresentationHost()&&modalElement()===bound&&opened(bound)&&
            (bound._entityId??bound.entityId)===entity);}catch{}finish('opened');return;
        }
        if(Date.now()>=deadline){cleanup();return;}
        pollTimer=setTimeout(check,40);
      };
      operation.hostCleanup=cleanup;
      parent.addEventListener('dialog-closed',closed);
      parent.addEventListener('hass-more-info',otherRequest,true);
      if(!current()||!sameHost()||parent.location.href!==url){cleanup();return;}
      try{
        dispatched=true;
        source.dispatchEvent(event);
        check();
      }catch{cleanup();}
    });
  }
  closeAppEntityDetails(restore=false,confirmedHostOperation=null){
    const previous=this.appEntityDialog;if(!previous)return;
    let restorePresentation=false;
    try{restorePresentation=!!previous.presentation&&(confirmedHostOperation===previous||restore&&previous.dialog)&&previous.current?.()===true;}catch{}
    this.appEntityDialog=null;
    try{if(restorePresentation)previous.presentation?.closed?.();else previous.presentation?.cancel?.();}catch{}
    previous.hostCleanup?.();previous.cleanup?.();previous.mediaView?.destroy();previous.dialog?.close();previous.dialog?.remove();
    if(previous.status?.isConnected){previous.status.hidden=true;previous.status.textContent='';}
    if(restore&&!this.offline){
      const target=previous.origin?.isConnected?previous.origin:previous.restoreFocus?.();
      if(target?.isConnected)target.focus({preventScroll:true});
    }
  }
  openAppEntityDetails({anchor,entity,origin,owner=origin,restoreFocus=null,status=null,current:scopeCurrent,verify,originalHelper=false,originalOnly=false,presentation=null}){
    const helper=originalHelper===true&&/^(input_boolean|input_number)\.[a-z0-9_]{1,128}$/.test(entity??'');
    const deviceOnly=originalOnly===true&&/^(light|switch|fan|sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(entity??'');
    const stockOnly=helper||deviceOnly;
    if(originalOnly===true&&!deviceOnly)return;
    if(this.dataset?.pilotAppShell!=='true'||this.offline||!origin?.isConnected||!owner?.isConnected||!scopeCurrent?.()||
       typeof verify!=='function'||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')||
       (!helper&&!/^(light|switch|sensor|binary_sensor|media_player|climate|vacuum|fan)\.[a-z0-9_]{1,128}$/.test(entity??''))||
       (stockOnly&&(this.ha.panelContract?.legacy===true||this.appEntityDialog?.helperPending||this.appEntityDialog?.helperOriginalOpened||
         this.appEntityDialog?.originalOnlyPending||this.appEntityDialog?.originalOnlyOpened)))return;
    this.closeAppEntityDetails();
    if(!status){status=owner.psLocalDetailStatus;if(!status?.isConnected){status=document.createElement('p');status.setAttribute('role','status');status.hidden=true;owner.after(status);owner.psLocalDetailStatus=status;}}
    const actor=this.ha.user?.id,connection=this.ha.connection,seq=this.seq,admin=this.ha.user?.is_admin,legacy=this.ha.panelContract?.legacy;
    if(!actor||connection?.connected!==true)return;
    const operation={origin,restoreFocus,status,presentation,dialog:null,mediaView:null,update:null,helperPending:helper,helperOriginalOpened:false,originalOnlyPending:deviceOnly,originalOnlyOpened:false};this.appEntityDialog=operation;
    const current=()=>this.appEntityDialog===operation&&this.seq===seq&&this.isConnected&&owner.isConnected&&
      !this.offline&&!document.hidden&&this.ha.user?.id===actor&&this.ha.user?.is_admin===admin&&this.ha.panelContract?.legacy===legacy&&
      this.ha.connection===connection&&connection.connected===true&&scopeCurrent()===true;
    const report=text=>{if(status?.isConnected){status.hidden=!text;status.textContent=text;}};
    report('Entität wird geprüft …');
    void (async()=>{
      try{
        const media=/^media_player\./.test(entity),climate=/^climate\./.test(entity),vacuum=/^vacuum\./.test(entity);
        const vacuumFeatures=vacuum?this.ha.states?.[entity]?.attributes?.supported_features:undefined;
        const access=await verify({anchor,entity,isCurrent:current,...(media?{mediaCard:true}:climate?{climateCard:true}:vacuum?{vacuumCard:true}:{})});
        if(!current())return;
        if(!access||(media||climate||vacuum)&&(access.anchor!==anchor||access.entity!==entity)){report('Diese Entität ist in der aktuellen Zone nicht bestätigt.');return;}
        const sample=this.ha.states?.[entity];if(sample?.entity_id!==entity){report('Die Entität ist nicht lesbar.');return;}
        const original=await this.openAppOwnedOriginal({entity,actor,operation,current});
        if(!current())return;
        if(original==='opened'){operation.helperOriginalOpened=helper;operation.originalOnlyOpened=deviceOnly;report('');return;}
        if(original==='uncertain'){operation.helperOriginalOpened=helper;operation.originalOnlyOpened=deviceOnly;report('Home-Assistant-Originaldialog nicht bestätigt. Kein zweiter Dialog geöffnet.');return;}
        if(stockOnly){report('Home-Assistant-Originaldialog hier nicht verfügbar.');return;}
        const dialog=document.createElement('dialog');dialog.className='ps-entity-detail-dialog';
        const title=document.createElement('h2'),description=document.createElement('p'),id=document.createElement('p'),
          value=document.createElement('p'),notice=document.createElement('p'),close=document.createElement('button');
        title.textContent='Entitätsdetails in PilotSuite';title.tabIndex=-1;dialog.setAttribute('aria-label',title.textContent);
        const name=typeof sample.attributes?.friendly_name==='string'?sample.attributes.friendly_name:entity;
        description.textContent=name.slice(0,160);id.textContent=entity;
        notice.textContent='Integrierte PilotSuite-Karte · Der native Home-Assistant-Originaldialog ist in diesem App-Zugang nicht eingebettet.';
        const updateValue=states=>{const state=states?.[entity],unit=state?.attributes?.unit_of_measurement;
          const reliable=state?.entity_id===entity&&typeof state.state==='string'&&state.state.length<=160&&!['unknown','unavailable'].includes(state.state)&&
            !state.attributes?.restored&&!state.attributes?.assumed_state;
          value.textContent='Aktueller Home-Assistant-Zustand: '+(reliable?state.state+(typeof unit==='string'&&unit.length<=24?' '+unit:''):'Nicht verfügbar');};
        updateValue(this.ha.states);operation.update=updateValue;
        const exactDialog=()=>this.appEntityDialog===operation&&operation.dialog===dialog&&dialog.isConnected;
        close.type='button';close.textContent='Details schließen';close.onclick=()=>{if(exactDialog()&&close.isConnected)this.closeAppEntityDetails(true);};
        dialog.append(title,description,id,value,notice);
        if(/^(light|switch|fan)\./.test(entity)){
          // Opening the exact scoped entity is the deliberate inspect gesture.
          // The existing device card still requires an explicit action to write.
          const slot=document.createElement('div');dialog.append(slot);
          const device=this.createWorkspaceDeviceControl(anchor,{entity,name:name.slice(0,160)},current,{guardParent:true});
          if(device){device.dataset.pilotAppShell='true';slot.append(device);}else slot.textContent='Gerätesteuerung nicht bestätigt.';
        }else if(climate&&access.climate?.entity===entity&&/^[a-f0-9]{64}$/.test(access.climate.revision??'')&&
          this.ha.panelContract?.legacy!==true&&singleTargetClimate(entity,this.ha.states)){
          this.mountThermostat(anchor,{entity,name:name.slice(0,160),revision:access.climate.revision},seq,dialog,
            {scopeCurrent:current,singleOnly:true,showOriginal:false});
        }else if(vacuum&&access.vacuum?.entity===entity&&/^[a-f0-9]{64}$/.test(access.vacuum.revision??'')&&
          this.ha.panelContract?.legacy!==true&&Array.isArray(access.vacuum.actions)&&access.vacuum.actions.length>0&&
          access.vacuum.actions.length<=3&&new Set(access.vacuum.actions).size===access.vacuum.actions.length&&
          access.vacuum.actions.every(action=>['start','pause','return_to_base'].includes(action))&&
          Number.isSafeInteger(vacuumFeatures)&&vacuumFeatures>0&&sample.attributes?.supported_features===vacuumFeatures&&
          !sample.attributes?.restored&&!sample.attributes?.assumed_state){
          const features=sample.attributes.supported_features;
          this.mountVacuum(anchor,{entity,name:name.slice(0,160),revision:access.vacuum.revision,actions:[...access.vacuum.actions]},seq,dialog,
            {scopeCurrent:current,showOriginal:false,capabilityCurrent:state=>state?.entity_id===entity&&state.attributes?.supported_features===features});
        }else if(media){
          const slot=document.createElement('div'),loading=document.createElement('p');dialog.append(loading,slot);
          loading.textContent='Mediengerät wird geprüft …';
          const module=await import('./zone-media-detail-v1.js');if(!current())return;
          const cap=access.capabilities,writable=this.ha.panelContract?.legacy!==true&&!!cap&&cap.universal_read_only!==true&&
            (['play','pause','stop','volume','volume_up','volume_down','source','turn_on','turn_off'].some(key=>cap[key]===true)||cap.remote?.authorized===true);
          const card=module.mountZoneMediaDetail(slot,{anchor,entity,onAction:writable?request=>{
            const row=this.ha.states?.[entity];
            return current()&&request.anchor===anchor&&request.entity===entity&&row?.entity_id===entity&&row.last_updated===request.revision&&
              !row.attributes?.restored&&!row.attributes?.assumed_state&&this.ha.panelContract?.legacy!==true&&
              (!['volume_up','volume_down'].includes(request.kind)||cap[request.kind]===true&&
                Number.isSafeInteger(row.attributes?.supported_features)&&row.attributes.supported_features>=0&&
                (row.attributes.supported_features&1024)!==0&&!['off','standby'].includes(row.state)&&
                (row.attributes.group_members==null||Array.isArray(row.attributes.group_members)&&row.attributes.group_members.length===1&&row.attributes.group_members[0]===entity))&&
              (request.kind!=='remote'||this.remoteBindingMatches(cap.remote,anchor,entity,request))&&
              (cap.sonos_group_singleton!==true||request.kind==='volume'||this.sonosGroupMembers(this.ha.states,entity)?.length===1)?this.call('zone_media_command',request):null;
          }:undefined});
          let prior;operation.mediaView=card;
          operation.update=states=>{updateValue(states);const row=states?.[entity];if(row===prior&&prior!==undefined)return;prior=row;
            card.update({anchor,entity,readable:row?.entity_id===entity,name:row?.attributes?.friendly_name??name,state:row,revision:row?.last_updated,
              capabilities:writable?{play:cap.play===true,pause:cap.pause===true,stop:cap.stop===true,volume:cap.volume===true,volume_up:cap.volume_up===true,volume_down:cap.volume_down===true,source:cap.source===true,turn_on:cap.turn_on===true,turn_off:cap.turn_off===true,remote:cap.remote,remote_unavailable:cap.remote_unavailable===true,sonos_group_singleton:cap.sonos_group_singleton===true} :{remote_unavailable:cap?.remote_unavailable===true,universal_read_only:cap?.universal_read_only===true}});};
          operation.update(this.ha.states);loading.textContent=writable||cap?.universal_read_only===true?'':'Nur lesen: Mediensteuerung nicht bestätigt.';
        }else dialog.append(document.createTextNode('Nur lesen: Direkte Steuerung ist für diese Ansicht nicht bestätigt.'));
        if(!current())return;
        operation.dialog=dialog;dialog.append(close);dialog.addEventListener('cancel',event=>{event.preventDefault();if(exactDialog())this.closeAppEntityDetails(true);});
        dialog.addEventListener('close',()=>{if(exactDialog())this.closeAppEntityDetails(true);});
        this.shadowRoot.append(dialog);dialog.showModal();
        if(dialog.open&&current())try{operation.presentation?.opened?.(()=>current()&&operation.dialog===dialog&&dialog.open);}catch{}
        dialog.querySelector('[data-ps-climate-card]')?.syncState?.(this.ha.states);
        title.focus({preventScroll:true});report('');
      }catch{if(current())report('Diese Entität ist in der aktuellen Zone nicht bestätigt.');}
      finally{operation.helperPending=false;operation.originalOnlyPending=false;}
    })();
    operation.current=current;
    const hidden=()=>{if(document.hidden)this.closeAppEntityDetails();};
    document.addEventListener('visibilitychange',hidden);operation.cleanup=()=>document.removeEventListener('visibilitychange',hidden);
  }
  nativeCardEntityDetails(entity,caption,current){
    if(typeof entity!=='string'||!/^(vacuum|media_player|climate)\.[a-z0-9_]{1,128}$/.test(entity))return null;
    const link=document.createElement('button');
    link.type='button';link.className='ps-device-original-detail';link.textContent='Details in Home Assistant';
    link.setAttribute('aria-label','Home-Assistant-Details: '+caption);
    const appShell=this.dataset?.pilotAppShell==='true';
    const actor=this.ha.user?.id,connection=this.ha.connection;
    const sameContext=()=>!!actor&&this.ha.user?.id===actor&&this.ha.connection===connection&&connection?.connected!==false;
    if(appShell){link.disabled=typeof this.ha.verifyZoneDetails!=='function';link.textContent=link.disabled?'Originaldialog im App-Zugang nicht verfügbar':'Details in PilotSuite';link.setAttribute('aria-description','Integrierte PilotSuite-Details ohne neuen Tab');}
    const resolved=states=>{
      const state=Object.hasOwn(states??{},entity)?states[entity]:null;
      return typeof state?.state==='string'&&!['unknown','unavailable'].includes(state.state)&&
        !state.attributes?.restored&&!state.attributes?.assumed_state;
    };
    link.hidden=true;
    link.syncDetail=(states,name=caption)=>{
      link.hidden=!current()||!sameContext()||!resolved(states);
      const label=(appShell&&!link.disabled?'Details in PilotSuite: ':'Home-Assistant-Details: ')+name;
      if(link.getAttribute('aria-label')!==label)link.setAttribute('aria-label',label);
    };
    let localStatus=null;
    link.onclick=()=>{
      if(!link.isConnected||link.hidden||!current()||!sameContext()||!resolved(this.ha?.states))return;
      if(appShell){
        const anchor=this.anchor;if(!localStatus){localStatus=document.createElement('p');localStatus.setAttribute('role','status');link.after(localStatus);}
        this.openAppEntityDetails({anchor,entity,origin:link,status:localStatus,current:()=>current()&&sameContext()&&this.anchor===anchor,
          verify:req=>this.ha.verifyZoneDetails(req)});
      }else this.openNativeEntity(entity,link);
    };
    return link;
  }
  workspaceSensorSample(states,entity){
    if(!states||!Object.hasOwn(states,entity))return null;
    const sample=states[entity];
    if(!sample||typeof sample!=='object'||Array.isArray(sample))return null;
    // Both the native HA state map and the App facade carry this identity.
    // A matching map key alone is not evidence that the row is this sensor.
    return sample.entity_id===entity&&Object.hasOwn(sample,'entity_id')?sample:null;
  }
  mountWorkspaceReading(node,row,{metric=false,stampNode=null,hideInvalid=null,glyphNode=null}={}){
    if(!/^(sensor|binary_sensor)\.[a-z0-9_]+$/.test(row.entity))return;
    node.dataset.psSensorReading=row.entity;
    const format=new Intl.NumberFormat('de-DE',{maximumFractionDigits:metric?1:3});
    let previous;
    node.syncReading=states=>{
      const sample=this.workspaceSensorSample(states,row.entity);
      if(glyphNode)psSetEntityGlyph(glyphNode,psEntityGlyph(row.entity,sample,row.unit,metric?row.kind:null));
      if(previous===sample&&node.textContent)return;
      previous=sample;
      const attrs=sample?.attributes??{}, state=sample?.state;
      const unavailable=state==='unavailable';
      let text=unavailable?'Nicht verfügbar':'Nicht bestätigt',confirmed=false;
      if(typeof state==='string'&&!unavailable&&state!=='unknown'&&!attrs.restored&&!attrs.assumed_state){
        const unit=attrs.unit_of_measurement??'';
        const harmonized=metric||['°C','°F','%','lx','lux'].includes(unit);
        if(unit!==(row.unit??''))text='Einheit geändert';
        else if(harmonized){
          const expected=!metric||(row.kind==='coverage'?(!attrs.device_class):attrs.device_class===row.kind);
          const number=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(state)?Number(state):NaN;
          if(expected&&Number.isFinite(number)&&(!metric||row.kind!=='illuminance'||number>=0)&&
             (!metric||row.kind!=='humidity'||number>=0&&number<=100)&&
             (!metric||row.kind!=='temperature'||number>=(unit==='°C'?-273.15:-459.67))&&
             (row.kind!=='coverage'||number>=0&&number<=100)){
            confirmed=true;text=format.format(number)+(unit?' '+unit:'');
          }
        }else if(state){
          const display={on:'Ein',off:'Aus'};
          confirmed=true;
          text=Object.hasOwn(display,state)?display[state]:state.slice(0,96)+(unit?' '+unit:'');
        }
      }
      if(node.textContent!==text)node.textContent=text;
      if(hideInvalid)hideInvalid.hidden=!confirmed;
      if(stampNode){
        const stamp=confirmed?Date.parse(sample?.last_updated):NaN;
        stampNode.hidden=!Number.isFinite(stamp);
        if(Number.isFinite(stamp)){const date=new Date(stamp);
          const iso=date.toISOString();
          if(stampNode.dateTime!==iso){stampNode.dateTime=iso;stampNode.textContent='· Letzte Datenaktualisierung: '+date.toLocaleString('de-DE');}
        }else{stampNode.removeAttribute('datetime');stampNode.textContent='';}
      }
    };
    node.syncReading(this.ha.states);
  }
  workspaceSearchKey(value){
    return String(value??'').toLocaleLowerCase('de-DE').normalize('NFD')
      .replace(/\p{M}/gu,'').replaceAll('ß','ss');
  }
  workspaceFavorites(rows){
    const allowed=new Set(rows.map(row=>row.anchor));
    const actor=this.ha?.user?.id;
    const storeKey=typeof actor==='string'&&actor?'pilotsuite.zone-favorites.v1:'+actor:null;
    let storage=null, value=this.zoneFavoritesFallback??[];
    if(storeKey){
      try{
        storage=this.ownerDocument.defaultView.localStorage;
        const raw=storage.getItem(storeKey);
        if(raw&&raw.length<=20000)value=JSON.parse(raw);
      }catch{storage=null;}
    }
    const selected=new Set(Array.isArray(value)?value.filter(anchor=>allowed.has(anchor)):[]);
    return {selected,save:()=>{
      this.zoneFavoritesFallback=[...selected];
      if(!storage)return;
      try{storage.setItem(storeKey,JSON.stringify([...selected]));}catch{ /* keep this session */ }
    }};
  }
  workspaceZoneFilterSession(){
    const actor=this.ha?.user?.id;
    const key=typeof actor==='string'&&actor?'pilotsuite.zone-filters.v1:'+actor:null;
    let storage=null;
    if(key)try{storage=this.ownerDocument.defaultView.sessionStorage;}catch{ /* no persistent filters */ }
    if(this.zoneFilterOwner!==key){
      this.zoneFilterOwner=key;
      let saved=null;
      try{
        const raw=storage?.getItem(key);
        if(raw&&raw.length<=128)saved=JSON.parse(raw);
      }catch{ /* ignore unavailable or invalid preferences */ }
      this.zonePresenceOnly=saved?.presence===true;
      this.zoneMediaOnly=saved?.music===true;
      this.zoneWindowsOnly=saved?.windows===true;
    }
    return ()=>{
      if(!storage)return;
      try{
        if(!this.zonePresenceOnly&&!this.zoneMediaOnly&&!this.zoneWindowsOnly)storage.removeItem(key);
        else storage.setItem(key,JSON.stringify({presence:this.zonePresenceOnly,
          music:this.zoneMediaOnly,windows:this.zoneWindowsOnly}));
      }catch{ /* keep changes on this view */ }
    };
  }
  workspaceZoneMenuName(name){
    // Strip only the helper suffix from zone-navigation labels, never an entity name.
    return typeof name==='string'?name.replace(/^[\p{White_Space}\uFEFF\u200B\u2060]+/u,'').replace(/[\p{White_Space}\uFEFF\u200B\u2060.·•∙⋅‧․．。]+$/u,'').replace(/[\p{White_Space}\uFEFF\u200B\u2060.·•∙⋅‧․．。]+Zonenpräsenz$/iu,'').replace(/[\p{White_Space}\uFEFF\u200B\u2060.·•∙⋅‧․．。]+$/u,''):name;
  }
  nativeZoneJumpHost(){
    return !!this.nativeZoneHistoryWindow()&&this.ha?.panels?.['pilotsuite-zone']?.title==='PilotSuite';
  }
  nativeZoneJumpBasis(){
    const actor=this.ha?.user?.id,connection=this.ha?.connection;
    return this.nativeZoneJumpHost()&&actor&&connection?.connected===true&&!this.offline?
      {actor,connection,scope:this.historyScopeGeneration??0,registry:this.nativeZoneMenuRegistry??0}:null;
  }
  matchesZoneJumpBasis(basis){
    const current=this.nativeZoneJumpBasis();
    return !!basis&&!!current&&Object.keys(current).every(key=>basis[key]===current[key]);
  }
  setNativeZoneMenuRows(rows,basis){
    this.zoneMenuRows=rows;
    if(!this.matchesZoneJumpBasis(basis))return;
    const valid=Array.isArray(rows)&&rows.length<=128?rows.filter(row=>
      typeof row?.name==='string'&&typeof row.anchor==='string'&&/^binary_sensor[.][a-z0-9_]{1,128}$/.test(row.anchor)):[];
    const counts=new Map();
    for(const row of valid)counts.set(row.anchor,(counts.get(row.anchor)??0)+1);
    const entries=valid.filter(row=>counts.get(row.anchor)===1).map(row=>({anchor:row.anchor,
      name:this.workspaceZoneMenuName(row.name)})).filter(row=>row.name);
    this.scopedNativeZoneMenu={basis,entries};
    this.syncNativeZoneJumps?.();
  }
  routeFromNativeZoneMenu(control,enter){
    if(!control.isConnected||this.offline)return;
    if(this.nativeView==='rules'){
      if(this.nativeZoneJumpLeave)this.nativeZoneJumpLeave(control,enter);
      else if(!this.shadowRoot.querySelector('[data-rule-saving],[data-rule-draft]'))enter();
    }else enter();
  }
  mountNativeZoneJumps(nav,overview){
    const doc=nav.ownerDocument,group=doc.createElement('div'),menu=doc.createElement('details'),
      summary=doc.createElement('summary'),destinations=doc.createElement('nav');
    group.className='ps-native-zone-jumps';group.dataset.psNativeZoneNav='';group.setAttribute('role','group');
    group.setAttribute('aria-label','Habitus-Zonen');
    summary.textContent='▾';summary.setAttribute('aria-label','Habitus-Zonen direkt wählen');summary.title='Habitus-Zonen direkt wählen';
    destinations.setAttribute('aria-label','Direkt zur Habitus-Zone');
    menu.hidden=true;menu.append(summary,destinations);group.append(overview,menu);nav.prepend(group);
    let shown=null;
    this.syncNativeZoneJumps=()=>{
      if(!group.isConnected)return;
      const snapshot=this.scopedNativeZoneMenu;
      const valid=snapshot&&this.matchesZoneJumpBasis(snapshot.basis)&&snapshot.entries.length?snapshot:null;
      if(shown===valid)return;
      if(menu.contains(this.shadowRoot.activeElement))overview.focus({preventScroll:true});
      shown=valid;destinations.replaceChildren();menu.hidden=!valid;
      if(!valid){menu.open=false;return;}
      for(const row of valid.entries){
        const item=doc.createElement('button');item.type='button';item.textContent=row.name;
        if(!this.nativeView&&this.anchor===row.anchor&&!this.room)item.setAttribute('aria-current','location');
        item.onclick=()=>{
          const current=()=>item.isConnected&&menu.open&&shown===valid&&this.scopedNativeZoneMenu===valid&&
            this.matchesZoneJumpBasis(valid.basis)&&!doc.hidden;
          if(!current())return;
          if(item.getAttribute('aria-current')==='location'){
            const title=this.shadowRoot.querySelector('h1');
            if(title){title.tabIndex=-1;title.focus({preventScroll:true});}
            menu.open=false;return;
          }
          const enter=()=>{if(current())this.openView('zones',{anchor:row.anchor,room:null});};
          this.routeFromNativeZoneMenu(item,enter);
        };
        destinations.append(item);
      }
    };
    this.syncNativeZoneJumps();
  }
  mountHouseWeather(observation,{sourceCurrent=true,houseWitness=null}={}){
    if(observation?.basis!=='explicit_native_house_weather_reference'||!['unknown','observed'].includes(observation.status))return;
    const descriptions={
      'clear-night':['☾','Nachts klar'],cloudy:['☁','Bewölkt'],exceptional:['⚠','Außergewöhnliche Wetterlage'],
      fog:['≋','Nebel'],hail:['◆','Hagel'],lightning:['ϟ','Gewitter'],'lightning-rainy':['ϟ','Gewitter mit Regen'],
      partlycloudy:['⛅','Teilweise bewölkt'],pouring:['☂','Starkregen'],rainy:['☂','Regen'],snowy:['❄','Schnee'],
      'snowy-rainy':['❄','Schneeregen'],sunny:['☀','Sonnig'],windy:['≋','Windig'],'windy-variant':['≋','Windig']
    };
    const reported=observation.status==='observed'&&/^weather[.][a-z0-9_]{1,128}$/.test(observation.entity??'')&&
      Object.hasOwn(descriptions,observation.condition)?observation.entity:null;
    const actor=this.ha?.user?.id,connection=this.ha?.connection,scope=this.historyScopeGeneration??0,
      registry=this.nativeZoneMenuRegistry??0,entities=this.ha?.entities,sequence=this.seq;
    let withdrawn=!sourceCurrent;
    const row=document.createElement('p'),condition=document.createElement('span'),label=document.createElement('strong'),glyph=document.createElement('span'),value=document.createElement('span'),
      stamp=document.createElement('span'),when=document.createElement('time'),unknown=document.createElement('span');
    row.dataset.psHouseWeather='';condition.className='ps-house-weather-condition';condition.setAttribute('role','status');
    label.textContent='Wetterreferenz · gemeldet:';glyph.setAttribute('aria-hidden','true');condition.append(label,glyph,value);
    // HA's state-object update time is not the meteorological measurement
    // time or a freshness/quality verdict. Display only the exact existing
    // timestamp, and never keep it after the condition/source is unconfirmed.
    stamp.className='ps-house-weather-time';stamp.hidden=true;unknown.textContent='Zeitpunkt unbekannt';
    stamp.title='Letzte Aktualisierung des HA-Zustands, nicht Messzeit der Wetterstation.';
    stamp.append('HA-Aktualisierung: ',when,unknown);row.append(condition,stamp);
    const formatOptions={year:'2-digit',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'short'};
    let formatter;try{formatter=new Intl.DateTimeFormat('de-DE',{...formatOptions,timeZone:this.ha.config?.time_zone??'UTC'});}
    catch{formatter=new Intl.DateTimeFormat('de-DE',{...formatOptions,timeZone:'UTC'});}
    const reportTime=sample=>{
      const raw=sample&&Object.hasOwn(sample,'last_updated')?sample.last_updated:null;
      if(typeof raw!=='string')return null;
      const fields=raw.match(/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/);
      if(!fields)return null;
      const day=new Date(fields[1]+'T00:00:00Z'),instant=Date.parse(raw);
      if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==fields[1]||!Number.isFinite(instant))return null;
      return {raw,text:formatter.format(instant).replace(/ (?=\S+$)/,'\u00a0')};
    };
    row.syncState=states=>{
      const current=(!houseWitness||houseWitness.current()===true)&&!this.anchor&&!this.offline&&this.seq===sequence&&actor&&this.ha?.user?.id===actor&&
        this.ha.connection===connection&&connection?.connected===true&&this.ha?.entities===entities&&
        (this.historyScopeGeneration??0)===scope&&(this.nativeZoneMenuRegistry??0)===registry;
      if(!current)withdrawn=true;
      const sample=!withdrawn&&reported?this.workspaceSensorSample(states,reported):null,attrs=sample?.attributes;
      const observed=sample&&Object.hasOwn(sample,'state')&&Object.hasOwn(sample,'attributes')&&
        attrs&&typeof attrs==='object'&&!Array.isArray(attrs)&&!attrs.restored&&!attrs.assumed_state&&
        Object.hasOwn(descriptions,sample.state)?descriptions[sample.state]:null;
      const text=observed?.[1]??'Nicht verfügbar';
      if(value.textContent!==text)value.textContent=text;
      if(glyph.textContent!==(observed?.[0]??''))glyph.textContent=observed?.[0]??'';
      if(glyph.hidden===!!observed)glyph.hidden=!observed;
      const time=observed?reportTime(sample):null;
      if(stamp.hidden===!!observed)stamp.hidden=!observed;
      if(when.hidden===!!time)when.hidden=!time;
      const timeUnknown=!!observed&&!time;if(unknown.hidden===timeUnknown)unknown.hidden=!timeUnknown;
      if(time){if(when.dateTime!==time.raw)when.dateTime=time.raw;if(when.textContent!==time.text)when.textContent=time.text;}
      else{if(when.hasAttribute('datetime'))when.removeAttribute('datetime');if(when.textContent)when.textContent='';}
    };
    row.syncState(this.ha?.states);this.shadowRoot.append(row);
    return sourceCurrent&&reported!==null;
  }
  workspaceZoneCards(rows,{onSelect=null,presenceObservation=null,presenceWitness=null}={}){
    const overview=!onSelect;
    const actor=this.ha?.user?.id,connection=this.ha?.connection,scope=this.historyScopeGeneration??0,
      registry=this.nativeZoneMenuRegistry??0,entities=this.ha?.entities,sequence=this.seq;
    let presenceWithdrawn=false;
    const reported={on:0,off:0,unknown:0},anchors=new Set();
    const scopedPresence=overview&&presenceObservation?.basis==='authorized_workspace_presence_anchors_only'&&
      rows.length>0&&rows.length<=128&&presenceObservation.visible_anchors===rows.length&&
      rows.every(row=>{
        if(!/^binary_sensor[.][a-z0-9_]{1,128}$/.test(row?.anchor??'')||anchors.has(row.anchor)||
           !Object.hasOwn(reported,row.state))return false;
        anchors.add(row.anchor);reported[row.state]++;return true;
      })&&presenceObservation.present===reported.on&&presenceObservation.absent===reported.off&&
      presenceObservation.unknown===reported.unknown&&presenceObservation.status===
        (reported.unknown===rows.length?'unknown':reported.unknown?'partial':'observed');
    const presenceCurrent=()=>{
      const current=scopedPresence&&(!presenceWitness||presenceWitness.current()===true)&&!this.offline&&this.seq===sequence&&
        actor&&this.ha?.user?.id===actor&&this.ha.connection===connection&&connection?.connected===true&&this.ha?.entities===entities&&
        (this.historyScopeGeneration??0)===scope&&(this.nativeZoneMenuRegistry??0)===registry;
      if(!current)presenceWithdrawn=true;
      return !presenceWithdrawn&&current;
    };
    const saveFilters=overview?this.workspaceZoneFilterSession():()=>{};
    const favorites=overview?this.workspaceFavorites(rows):null;
    const entries=[];
    const sortCards=()=>{
      if(!favorites)return;
      for(const row of [...entries].sort((a,b)=>Number(favorites.selected.has(b.anchor))-Number(favorites.selected.has(a.anchor)))){
        list.append(row.entry);
      }
    };
    const list=document.createElement('ul');list.className='ps-zone-list';
    list.setAttribute('aria-label','Habitus-Zonen');list.dataset.psZoneOverview='';
    for(const row of rows){
      const entry=document.createElement('li'), card=document.createElement('button'),
        title=document.createElement('strong'), arrow=document.createElement('span');
      card.type='button';title.textContent=this.workspaceZoneMenuName(row.name);arrow.textContent='›';
      arrow.className='ps-zone-chevron';arrow.setAttribute('aria-hidden','true');
      const presence=this.workspacePresence(row.anchor);
      card.append(title,presence,arrow);
      const players=overview&&Array.isArray(row.players)?[...new Set(row.players
        .filter(entity=>typeof entity==='string'&&/^media_player\.[a-z0-9_]{1,128}$/.test(entity)))].slice(0,16):[];
      if(players.length){
        const playback=document.createElement('span');playback.className='ps-zone-media-status';playback.hidden=true;
        playback.syncState=states=>{
          const active=(!this.offline?players:[]).flatMap(entity=>{
            const sample=states&&typeof states==='object'&&!Array.isArray(states)&&Object.hasOwn(states,entity)?states[entity]:null;
            if(!sample||typeof sample!=='object'||Array.isArray(sample)||!Object.hasOwn(sample,'entity_id')||sample.entity_id!==entity||
               !Object.hasOwn(sample,'state')||sample.state!=='playing'||!Object.hasOwn(sample,'attributes'))return [];
            const attrs=sample.attributes;
            return attrs&&typeof attrs==='object'&&!Array.isArray(attrs)&&
              ['restored','assumed_state'].every(key=>!(key in attrs)||Object.hasOwn(attrs,key)&&attrs[key]===false)?[sample]:[];
          });
          const title=active.length===1&&Object.hasOwn(active[0].attributes,'media_title')&&typeof active[0].attributes.media_title==='string'
            ?active[0].attributes.media_title.trim().slice(0,120):'';
          const message=active.length?'Wiedergabe gemeldet'+(title?' · '+title:active.length>1?' · '+active.length+' Lautsprecher':''):'';
          if(playback.textContent!==message)playback.textContent=message;
          playback.hidden=!message;
        };
        card.append(playback);
      }
      const windows=overview&&Array.isArray(row.windows)?[...new Set(row.windows.filter(entity=>
        typeof entity==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(entity)))].slice(0,32):[];
      if(windows.length){
        const open=document.createElement('span');open.className='ps-zone-window-status';open.hidden=true;
        open.syncState=states=>{
          const count=(!this.offline?windows:[]).filter(entity=>{
            const row=states&&typeof states==='object'&&!Array.isArray(states)&&Object.hasOwn(states,entity)?states[entity]:null;
            if(!row||typeof row!=='object'||Array.isArray(row)||!Object.hasOwn(row,'entity_id')||row.entity_id!==entity||
               !Object.hasOwn(row,'state')||row.state!=='on'||!Object.hasOwn(row,'attributes'))return false;
            const attrs=row.attributes;return !!attrs&&typeof attrs==='object'&&!Array.isArray(attrs)&&
              Object.hasOwn(attrs,'device_class')&&attrs.device_class==='window'&&
              ['restored','assumed_state'].every(key=>!(key in attrs)||Object.hasOwn(attrs,key)&&attrs[key]===false);
          }).length;
          const text=count>1?count+' Fenster offen':count?'Fenster offen':'';
          if(open.textContent!==text)open.textContent=text;
          open.hidden=!text;
        };
        card.append(open);
      }
      if(overview&&Array.isArray(row.climate_summary)){
        const climate=document.createElement('span');climate.className='ps-zone-climate-summary';
        for(const [kind,label] of [['temperature','Temperatur'],['humidity','Luftfeuchte']]){
          const reading=row.climate_summary.find(item=>item?.kind===kind&&typeof item.entity==='string');
          if(!reading)continue;
          const item=document.createElement('span'),caption=document.createElement('span'),value=document.createElement('span');
          item.className='ps-zone-climate-item';caption.className='ps-zone-climate-label';
          value.className='ps-zone-climate-value';caption.textContent=label;
          const glyph=psZoneGlyph();caption.prepend(glyph);item.append(caption,' ',value);climate.append(item);
          this.mountWorkspaceReading(value,reading,{metric:true,hideInvalid:item,glyphNode:glyph});
        }
        if(climate.childElementCount)card.append(climate);
      }
      card.onclick=()=>{if(!card.isConnected||this.offline)return;(onSelect??(anchor=>this.selectWorkspaceLocation(anchor)))(row.anchor);};
      const name=this.workspaceSearchKey(row.name),rooms=[],devices=[];
      entry.append(card);list.append(entry);entries.push({entry,presence,anchor:row.anchor,name,rooms,devices});
      if(overview)for(const {items,kind,labelText,cardType,pattern} of [
        {items:row.search_lights,kind:'light',labelText:'Licht',cardType:'Lichtkarte',pattern:/^light\.[a-z0-9_]{1,128}$/},
        {items:row.search_outlets,kind:'outlet',labelText:'Steckdosen',cardType:'Steckdosenkarte',pattern:/^switch\.[a-z0-9_]{1,128}$/},
        {items:row.search_history,kind:'history',labelText:'Sensorverlauf',cardType:'Verlauf',pattern:/^sensor\.[a-z0-9_]{1,128}$/},
        {items:row.search_scenes,kind:'scene',labelText:'Szenen',cardType:'Szenenkarte',pattern:/^scene\.[a-z0-9_]{1,128}$/},
        {items:row.search_thermostats,kind:'climate',labelText:'Raumklima',cardType:'Thermostatkarte',pattern:/^climate\.[a-z0-9_]{1,128}$/},
        {items:row.search_vacuums,kind:'vacuum',labelText:'Reinigung',cardType:'Saugerkarte',pattern:/^vacuum\.[a-z0-9_]{1,128}$/},
      ]){
        if(!Array.isArray(items))continue;
        const links=document.createElement('div');links.className='ps-zone-search-rooms ps-zone-search-devices';
        links.dataset.searchDeviceKind=kind;links.hidden=true;
        const seen=new Set(), group=[];
        for(const device of items.slice(0,64)){
          if(typeof device?.name!=='string'||!device.name.trim()||typeof device.entity!=='string'||
            !pattern.test(device.entity)||seen.has(device.entity)||kind==='history'&&!this.historySource(device))continue;
          seen.add(device.entity);
          const link=document.createElement('button');link.type='button';link.textContent=device.name;link.hidden=true;
          link.setAttribute('aria-label',cardType+' öffnen: '+device.name+' · '+row.name);
          link.onclick=()=>{
            if(!link.isConnected||this.offline)return;
            if(kind==='history')this.showNativeBrain(row.anchor,null,{entity:device.entity,unit:device.unit,room:null});
            else this.selectWorkspaceLocation(row.anchor,null,device.entity);
          };
          group.push({link,links,name:this.workspaceSearchKey(device.name)});
          links.append(link);
        }
        if(group.length){
          const label=document.createElement('span');label.className='ps-zone-search-rooms-label';
          label.textContent=labelText;links.prepend(label);entry.append(links);devices.push(group);
        }
      }
      if(overview&&Array.isArray(row.search_rooms)){
        const links=document.createElement('div');links.className='ps-zone-search-rooms';links.hidden=true;
        const paths=new Set();
        for(const room of row.search_rooms.slice(0,32)){
          if(typeof room?.name!=='string'||!room.name.trim()||typeof room.path!=='string'||
            !/^[a-z0-9][a-z0-9_-]{0,95}$/.test(room.path)||paths.has(room.path))continue;
          paths.add(room.path);
          const link=document.createElement('button');link.type='button';link.textContent=room.name;
          link.setAttribute('aria-label','Teilraum öffnen: '+room.name);
          link.hidden=true;
          link.onclick=()=>{if(link.isConnected&&!this.offline)this.selectWorkspaceLocation(row.anchor,room.path);};
          rooms.push({link,links,name:this.workspaceSearchKey(room.name)});
          links.append(link);
        }
        if(rooms.length){
          const roomLabel=document.createElement('span');roomLabel.className='ps-zone-search-rooms-label';
          roomLabel.textContent='Teilräume';links.prepend(roomLabel);entry.append(links);
        }
      }
      if(favorites){
        entry.className='ps-zone-favorite-entry';card.className='ps-zone-open';
        const pin=document.createElement('button');
        pin.className='ps-zone-favorite-toggle';pin.type='button';
        pin.setAttribute('aria-label','Favorit: '+row.name);
        const update=()=>{
          const saved=favorites.selected.has(row.anchor);
          pin.setAttribute('aria-pressed',String(saved));
          pin.textContent=saved?'★':'☆';
        };
        pin.onclick=()=>{
          if(!pin.isConnected||this.offline)return;
          if(favorites.selected.has(row.anchor))favorites.selected.delete(row.anchor);
          else favorites.selected.add(row.anchor);
          favorites.save();update();sortCards();
          pin.focus({preventScroll:true});
        };
        update();entry.append(pin);
      }
    }
    sortCards();
    const mediaFilterAvailable=overview&&entries.some(({entry})=>entry.querySelector('.ps-zone-media-status'));
    const windowFilterAvailable=overview&&entries.some(({entry})=>entry.querySelector('.ps-zone-window-status'));
    if(!mediaFilterAvailable&&overview)this.zoneMediaOnly=false;
    if(!windowFilterAvailable&&overview)this.zoneWindowsOnly=false;
    const filteredOverview=entries.length>4||mediaFilterAvailable||windowFilterAvailable;
    const renderPresence=(node)=>{
      const counts={on:0,off:0,unknown:0};
      for(const row of entries)counts[row.presence.dataset.state??'unknown']++;
      const signature=JSON.stringify(counts);
      if(node.dataset.psPresenceSummary===signature)return;
      node.dataset.psPresenceSummary=signature;
      const scopeLabel=document.createElement('span');scopeLabel.textContent='Sichtbare Zonen:';
      node.replaceChildren(scopeLabel);
      for(const [state,text] of [['on','mit gemeldeter Anwesenheit'],['off','ohne gemeldete Anwesenheit'],['unknown','unbekannt']]){
        const token=document.createElement('span');token.dataset.presenceSummaryState=state;
        token.textContent=counts[state]+' '+text;node.append(token);
      }
      // Only current reports within the verified visible anchor roster.
      // This numerical coverage is not physical occupancy, device health or
      // an automation-quality score. Unknown reports remain unknown.
      const total=counts.on+counts.off+counts.unknown,known=counts.on+counts.off;
      const coverage=document.createElement('span'),label=document.createElement('span'),
        track=document.createElement('span'),fill=document.createElement('span');
      coverage.className='ps-presence-coverage';coverage.dataset.psPresenceCoverage='';
      label.textContent='Datenabdeckung: '+known+'/'+total+' sichtbare Zonen mit bekanntem Anwesenheitszustand';
      track.className='ps-presence-coverage-track';track.setAttribute('aria-hidden','true');
      fill.className='ps-presence-coverage-fill';fill.style.width=(100*known/total)+'%';
      track.append(fill);coverage.append(label,track);node.append(coverage);
    };
    if(filteredOverview){
      const search=document.createElement('div'),label=document.createElement('label'),input=document.createElement('input'),
        actions=document.createElement('div'),clear=document.createElement('button'),current=document.createElement('button'),
        reset=document.createElement('button'),
        chips=document.createElement('div'),music=document.createElement('button'),openWindows=document.createElement('button'),
        count=document.createElement('p');
      search.className='zone-rule-search ps-zone-search';
      label.textContent='Habitus-Zonen suchen';
      input.type='search';input.autocomplete='off';input.maxLength=96;input.placeholder=overview?(entries.some(row=>row.devices.length)?'Zone, Teilraum oder Gerät':'Zone oder Teilraum'):'Zonenname';
      input.value=overview?(this.zoneSearchQuery??''):'';
      label.append(input);clear.type='button';clear.textContent='Suche leeren';
      current.type='button';current.textContent='Nur anwesende Zonen';
      current.setAttribute('aria-pressed',String(!!this.zonePresenceOnly));
      music.type='button';music.textContent='Nur Zonen mit Wiedergabe';
      music.setAttribute('aria-pressed',String(!!this.zoneMediaOnly));
      openWindows.type='button';openWindows.textContent='Nur offene Fenster';
      openWindows.setAttribute('aria-pressed',String(!!this.zoneWindowsOnly));
      const statusBadge=(button,label)=>{
        const value=document.createElement('span');value.className='ps-zone-filter-count';value.hidden=true;
        value.setAttribute('aria-hidden','true');button.append(value);
        return (total)=>{
          const description=total ? label(total) : null;
          if(button.getAttribute('aria-description')!==description){
            if(description)button.setAttribute('aria-description',description);
            else button.removeAttribute('aria-description');
          }
          if(total&&value.textContent!==String(total))value.textContent=String(total);
          value.hidden=!total;
        };
      };
      const countPresence=statusBadge(current,n=>n===1?'1 Zone meldet Anwesenheit':n+' Zonen melden Anwesenheit');
      const countMusic=statusBadge(music,n=>n===1?'1 Zone meldet Wiedergabe':n+' Zonen melden Wiedergabe');
      const countWindows=statusBadge(openWindows,n=>n===1?'1 Zone hat offene Fenster':n+' Zonen haben offene Fenster');
      const updateBadgeCounts=()=>{
        let present=0,playing=0,opened=0;
        for(const {entry,presence} of entries){
          if(presence.dataset.state==='on')present++;
          if(entry.querySelector('.ps-zone-media-status')?.hidden===false)playing++;
          if(entry.querySelector('.ps-zone-window-status')?.hidden===false)opened++;
        }
        // A retired scoped aggregate must not reappear as a filter count
        // from the ordinary retained cards; unscoped reports stay useful.
        countPresence((scopedPresence&&!presenceCurrent())||Object.hasOwn(count.dataset,'psPresenceSummary')?0:present);countMusic(playing);countWindows(opened);
      };
      count.setAttribute('role','status');chips.className='ps-zone-filter-chips';
      actions.className='ps-zone-search-status';actions.append(count);
      if(overview){
        chips.append(current);
        if(mediaFilterAvailable)chips.append(music);
        if(windowFilterAvailable)chips.append(openWindows);
        actions.append(chips);
      }
      reset.type='button';reset.textContent='Filter zurücksetzen';reset.className='ps-zone-reset-filters';
      if(overview)actions.append(reset);
      actions.append(clear);search.append(label,actions);
      const filter=()=>{
        if(overview)this.zoneSearchQuery=input.value;
        const presenceOnly=overview&&this.zonePresenceOnly;
        const musicOnly=mediaFilterAvailable&&this.zoneMediaOnly;
        const windowsOnly=windowFilterAvailable&&this.zoneWindowsOnly;
        reset.hidden=!(presenceOnly||musicOnly||windowsOnly);
        const terms=this.workspaceSearchKey(input.value).trim().split(/\s+/).filter(Boolean);
        let matches=0,unconfirmed=0,deviceMatchesClipped=false;
        for(const {entry,presence,name,rooms,devices} of entries){
          const zoneMatched=terms.every(term=>name.includes(term));
          const matchedRooms=terms.length?rooms.filter(room=>terms.every(term=>
            name.includes(term)||room.name.includes(term))&&terms.some(term=>room.name.includes(term))):[];
          for(const row of rooms)row.link.hidden=!matchedRooms.includes(row);
          if(rooms.length)rooms[0].links.hidden=!matchedRooms.length;
          let hasDeviceMatch=false;
          for(const group of devices){
            const deviceMatches=terms.length&&terms.join('').length>=3?group.filter(device=>
              terms.every(term=>name.includes(term)||device.name.includes(term))&&
              terms.some(term=>!name.includes(term)&&device.name.includes(term))):[];
            deviceMatchesClipped||=deviceMatches.length>6;
            const matchedDevices=deviceMatches.slice(0,6);
            for(const row of group)row.link.hidden=!matchedDevices.includes(row);
            group[0].links.hidden=!matchedDevices.length;
            hasDeviceMatch||=!!matchedDevices.length;
          }
          const named=zoneMatched||matchedRooms.length>0||hasDeviceMatch;
          const playing=entry.querySelector('.ps-zone-media-status')?.hidden===false;
          const windowOpen=entry.querySelector('.ps-zone-window-status')?.hidden===false;
          const shown=named&&(!presenceOnly||presence.dataset.state==='on')&&(!musicOnly||playing)&&(!windowsOnly||windowOpen);
          if(!shown&&entry.contains?.(this.shadowRoot.activeElement)){
            if(windowsOnly&&!windowOpen)openWindows.focus({preventScroll:true});
            else if(musicOnly&&!playing)music.focus({preventScroll:true});
            else if(presenceOnly)current.focus({preventScroll:true});
          }
          if(!shown&&named&&(!musicOnly||playing)&&(!windowsOnly||windowOpen)&&presence.dataset.state==='unknown')unconfirmed++;
          if(entry.hidden===shown)entry.hidden=!shown;
          if(shown)matches++;
        }
        const label=windowsOnly?
          (matches?matches+' '+(matches===1?'Zone':'Zonen')+' mit offenen Fenstern':'Keine passende Zone mit offenen Fenstern')+
            (musicOnly?' und gemeldeter Wiedergabe':'')+
            (presenceOnly&&unconfirmed?' · '+unconfirmed+' mit unbekannter Anwesenheit':matches?'':'.'):
          musicOnly?
          (matches?matches+' '+(matches===1?'Zone':'Zonen')+' mit gemeldeter Wiedergabe':'Keine passende Zone mit gemeldeter Wiedergabe.')+
            (presenceOnly&&unconfirmed?' · '+unconfirmed+' mit unbekannter Anwesenheit':''):
          presenceOnly?
          (matches?matches+' anwesende '+(matches===1?'Zone':'Zonen'):'Keine passende Zone mit bestätigter Anwesenheit.')+
            (unconfirmed?' · '+unconfirmed+' mit unbekannter Anwesenheit':''):
          (!matches?'Keine passende Habitus-Zone.':
            (terms.length?matches+' von '+entries.length+' Zonen':entries.length+' Habitus-Zonen'));
        const limitNote=deviceMatchesClipped?' · Weitere Gerätetreffer: Suche genauer eingrenzen.':
          overview&&terms.length&&rows.some(row=>row.search_cards_partial===true)?
            ' · Weitere Gerätekarten findest du in den Zonen.':'';
        if(presenceCurrent()&&!presenceOnly&&!musicOnly&&!windowsOnly&&!terms.length)renderPresence(count);
        else{
          delete count.dataset.psPresenceSummary;
          if(count.textContent!==label+limitNote||count.childElementCount)count.textContent=label+limitNote;
        }
        updateBadgeCounts();
        clear.hidden=!input.value;
      };
      current.onclick=()=>{
        this.zonePresenceOnly=!this.zonePresenceOnly;
        current.setAttribute('aria-pressed',String(this.zonePresenceOnly));
        saveFilters();filter();
      };
      music.onclick=()=>{
        this.zoneMediaOnly=!this.zoneMediaOnly;
        music.setAttribute('aria-pressed',String(this.zoneMediaOnly));saveFilters();filter();
      };
      openWindows.onclick=()=>{
        this.zoneWindowsOnly=!this.zoneWindowsOnly;
        openWindows.setAttribute('aria-pressed',String(this.zoneWindowsOnly));saveFilters();filter();
      };
      reset.onclick=()=>{
        this.zonePresenceOnly=this.zoneMediaOnly=this.zoneWindowsOnly=false;
        for(const toggle of [current,music,openWindows])toggle.setAttribute('aria-pressed','false');
        saveFilters();filter();input.focus({preventScroll:true});
      };
      if(overview)list.applyPresenceFilter=()=>{
        if(scopedPresence||this.zonePresenceOnly||this.zoneMediaOnly||this.zoneWindowsOnly)filter();
        else updateBadgeCounts();
      };
      input.addEventListener('input',filter);
      clear.onclick=()=>{input.value='';filter();input.focus();};
      filter();this.shadowRoot.append(search);
    }
    if(!filteredOverview&&scopedPresence){
      const summary=document.createElement('p');summary.setAttribute('role','status');
      list.applyPresenceFilter=()=>{summary.hidden=!presenceCurrent();if(summary.hidden){delete summary.dataset.psPresenceSummary;summary.replaceChildren();}else renderPresence(summary);};
      this.shadowRoot.append(summary);
    }
    this.shadowRoot.append(list);this.syncWorkspacePresence();
    return scopedPresence;
  }
  mountWorkspaceRooms(anchor,rooms){
    if(!Array.isArray(rooms)||!rooms.length)return;
    const block=document.createElement('section'),title=document.createElement('h2'),
      note=document.createElement('p'),list=document.createElement('ul');
    block.className='ps-workspace-section ps-subrooms';block.setAttribute('aria-label','Teilräume');
    title.textContent='Teilräume';note.textContent='Messwerte und Geräte je Teilraum.';
    list.className='ps-zone-list ps-subroom-list';
    const paths=new Set();
    for(const room of rooms){
      if(typeof room?.name!=='string'||!room.name.trim()||typeof room.path!=='string'||
         !/^[a-z0-9][a-z0-9_-]{0,95}$/.test(room.path)||paths.has(room.path))continue;
      paths.add(room.path);
      const item=document.createElement('li'),choose=document.createElement('button'),
        name=document.createElement('strong'),arrow=document.createElement('span');
      choose.type='button';name.textContent=room.name;
      arrow.textContent='›';arrow.className='ps-zone-chevron';arrow.setAttribute('aria-hidden','true');
      choose.append(name,arrow);choose.onclick=()=>{if(choose.isConnected)this.selectWorkspaceLocation(anchor,room.path);};
      item.append(choose);list.append(item);
    }
    if(paths.size){block.append(title,note,list);this.shadowRoot.append(block);}
  }
  workspaceZoneContext(anchor,data,room,{defer=false}={}){
    const context=document.createElement('section'), label=document.createElement('p'),
      evidence=document.createElement('details'), summary=document.createElement('summary'),
      note=document.createElement('p'), title=document.createElement('h2'), presence=document.createElement('div');
    context.className='ps-zone-context ps-zone-summary';context.setAttribute('aria-label','Auf einen Blick');
    title.textContent='Auf einen Blick';presence.className='ps-zone-summary-presence';
    label.textContent=room?`Teilraum von ${data.zone} · Anwesenheit der Gesamtzone`:'Anwesenheit dieser Zone';
    const indicator=this.workspacePresence(anchor);indicator.setAttribute('role','status');
    summary.textContent='Woher kommt der Status?';
    note.textContent='Quelle: „'+data.zone+'“, der zugeordnete Anwesenheitssensor in Home Assistant. Sein Zustand zeigt nicht, welcher Auslöser ihn gesetzt hat.';
    evidence.append(summary,note);presence.append(label,indicator);
    if(defer)context.append(title,evidence);
    else{context.append(title,presence,evidence);this.shadowRoot.append(context);this.syncWorkspacePresence();}
    return {context,evidence,presence};
  }
  mountZoneSensorHealth(anchor,sensors,seq,parent,before=null,{scope=null,data=null}={}){
    // Only the exact existing selected-zone sensor roster; not a diagnostic
    // of hardware or all household devices. App uses the existing shared
    // authenticated membership witness, not a second query or State snapshot.
    const rows=sensors?.items,ids=new Set();
    if(this.ha?.panelContract?.legacy===true||sensors?.truncated!==false||!Array.isArray(rows)||!rows.length||rows.length>512||
       !rows.every(row=>{
         if(!/^(sensor|binary_sensor)[.][a-z0-9_]{1,128}$/.test(row?.entity??'')||ids.has(row.entity)||
            typeof row.state!=='string')return false;
         ids.add(row.entity);return true;
       }))return null;
    const app=this.dataset?.pilotAppShell==='true';
    let membershipCurrent=()=>true;
    if(app){
      const membership=data?.label_membership,ownerId=typeof data?.visual_id==='string'&&data.visual_id.match(/^registry:([a-f0-9]{32})$/)?.[1];
      if(scope?.kind!=='app'||scope.feature!=='health'||!scope.active()||!ownerId||ids.has(anchor)||membership?.truncated!==false||
         !Array.isArray(membership.items)||membership.items.length>512)return null;
      const members=new Map();
      for(const row of membership.items){if(!row||typeof row.entity!=='string'||members.has(row.entity))return null;members.set(row.entity,row);}
      let tag=null;
      for(const id of ids){const row=members.get(id);if(!row||!['assignment','shared_assignment'].includes(row.relation)||
        !Array.isArray(row.label_ids)||row.label_ids.length!==1||typeof row.label_ids[0]!=='string'||!row.label_ids[0]||row.label_ids[0]==='habitus_zone'||
        tag!==null&&tag!==row.label_ids[0])return null;tag=row.label_ids[0];}
      const display=this.ha.entities;
      // Do not infer identity from the App state map. The ordinary server
      // roster and exact membership are authoritative; a present display
      // registry must corroborate them and may not contradict an exposed ID.
      const receipt=data?.sensor_report_times,receiptIds=new Map();
      if(receipt!=null){
        if(receipt.schema!=='pilotsuite/zone-sensor-report-times/1'||receipt.anchor!==anchor||receipt.owner_registry_id!==ownerId||
          !Array.isArray(receipt.items)||receipt.items.length>512)return null;
        const seen=new Set([ownerId]);
        for(const row of receipt.items){if(!row||!ids.has(row.entity)||receiptIds.has(row.entity)||typeof row.registry_id!=='string'||!(/^[a-f0-9]{32}$/).test(row.registry_id)||seen.has(row.registry_id))return null;
          seen.add(row.registry_id);receiptIds.set(row.entity,row.registry_id);}
      }
      const displayCurrent=(id,known=null,owner=false)=>{
        if(!scope.registryCurrent(id))return false;
        if(display==null)return true;const row=Object.hasOwn(display,id)?display[id]:null;
        if(row?.entity_id!==id||row.hidden||row.hidden_by||row.disabled||row.disabled_by||!Array.isArray(row.labels)||!row.labels.includes(tag)||
          owner&&!row.labels.includes('habitus_zone'))return false;
        const exposed=['id','registry_id'].filter(key=>Object.hasOwn(row,key)).map(key=>row[key]);
        return exposed.every(value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value)&&(!known||value===known))&&new Set(exposed).size<=1;
      };
      membershipCurrent=()=>{
        if(!scope.active()||this.ha.entities!==display||!displayCurrent(anchor,ownerId,true)||![...ids].every(id=>displayCurrent(id,receiptIds.get(id))))return false;
        if(display!=null){const seen=new Set([ownerId]);for(const id of ids){const row=display[id],value=row.id??row.registry_id;if(value!=null){if(seen.has(value))return false;seen.add(value);}}}
        return true;
      };
      if(!membershipCurrent())return null;
    }
    const roster=rows.map(row=>({entity:row.entity,unit:row.unit,name:row.name}));
    const authority=this.workspaceHistoryAuthority(seq),registry=this.nativeZoneMenuRegistry??0,
      node=document.createElement('p'),label=document.createElement('strong'),text=document.createElement('span'),
      detail=document.createElement('span');
    node.dataset.psZoneSensorHealth='';node.className='ps-zone-sensor-health';node.setAttribute('role','status');
    label.textContent='Sensorzustände dieser Zone:';node.append(label,text,detail);
    const current=()=>authority.current()&&this.anchor===anchor&&!this.room&&!this.nativeView&&
      (this.nativeZoneMenuRegistry??0)===registry&&node.isConnected&&membershipCurrent();
    let invalidated=false,rendered=false;
    const withdraw=()=>{
      if(invalidated)return;invalidated=true;
        // As with the existing cleared history charts, withdraw the old
        // evidence immediately without moving a user's reading position.
        // A fresh deliberate view owns new geometry and a fresh roster.
        const height=rendered?node.getBoundingClientRect().height:0;
        if(Number.isFinite(height)&&height>0&&height<=512)node.style.minBlockSize=height+'px';
        node.hidden=!rendered;label.textContent='Sensorstatus nicht mehr aktuell.';
        text.textContent='';detail.textContent='';
        if(app){if(this.mountedHealthScope===scope)this.mountedHealthScope=null;scope.dispose();}
    };
    node.syncState=states=>{
      if(invalidated)return;
      if(!current()){withdraw();return;}
      let unavailable=0,unknown=0,ruleHint=false;
      for(const row of roster){
        const sample=Object.hasOwn(states??{},row.entity)?states[row.entity]:null,attrs=sample?.attributes;
        const verified=sample?.entity_id===row.entity&&attrs&&!attrs.restored&&!attrs.assumed_state&&
          typeof sample.state==='string'&&!!sample.state.trim();
        const state=!verified||sample.state==='unknown'?'unknown':sample.state==='unavailable'?'unavailable':'reported';
        if(state==='unavailable')unavailable++;
        if(state==='unknown')unknown++;
        if(state!=='reported'&&sample?.entity_id===row.entity&&this.historySource(row)&&
           (row.entity.startsWith('binary_sensor.')||attrs?.unit_of_measurement===row.unit)&&
           this.ha.user?.is_admin===true&&this.ha.panelContract?.legacy!==true)ruleHint=true;
      }
      const message=(roster.length-unavailable-unknown)+' gemeldet · '+unavailable+' nicht verfügbar · '+unknown+' unbekannt ('+roster.length+' zugeordnete Sensoren).';
      const hint='Nur gemeldete Zustände, keine Geräte- oder Automationsdiagnose.'+
        (ruleHint?' Im vorhandenen Sensorverlauf kannst du im Brain „Wenn dieser Sensor ausfällt“ prüfen.':'');
      if(text.textContent!==message)text.textContent=message;
      if(detail.textContent!==hint)detail.textContent=hint;
      rendered=true;
    };
    if(app){if(!scope.take(withdraw,new Set([anchor,...ids])))return null;this.mountedHealthScope=scope;}
    parent.insertBefore(node,before);node.syncState(this.ha?.states);return node;
  }
  async workspaceRuns(anchor){return (await this.workspaceBrainSnapshot(anchor)).runs;}
  async workspaceBrainSnapshot(anchor,{historicalPinRule=null,historicalPinNonce=null}={}){
    const pin=typeof historicalPinRule==='string'&&/^automation\.[a-z0-9_]{1,128}$/.test(historicalPinRule)?historicalPinRule:null;
    const response=await this.call('brain_runs',{anchor,...(pin?{historical_pin_rule:pin,...(/^[a-f0-9]{32}$/.test(historicalPinNonce??'')?{historical_pin_nonce:historicalPinNonce}:{})}:{})});
    if(!Array.isArray(response?.runs))throw Error('Regelspuren nicht verfügbar');
    const runs=response.runs.filter(row=>row?.status==='confirmed_run'&&
      /^(binary_sensor|sensor)\.[a-z0-9_]+$/.test(row.input)&&/^automation\.[a-z0-9_]+$/.test(row.rule)&&
      /^action\/\d+(?:\/[a-z_0-9]+)*$/.test(row.action_path)&&Number.isFinite(Date.parse(row.started))&&
      row.action_dispatch==='unconfirmed'&&row.effect==='unconfirmed').slice(0,4)
      .map(row=>({status:row.status,input:row.input,rule:row.rule,action_path:row.action_path,started:row.started,
        action_dispatch:row.action_dispatch,effect:row.effect,resolved_targets:(Array.isArray(row.resolved_targets)?row.resolved_targets:[])
        .filter(entity=>typeof entity==='string'&&/^[a-z_]+\.[a-z0-9_]+$/.test(entity)).slice(0,8),
        ...(pin&&row.rule===pin&&/^[a-f0-9]{64}$/.test(row.historical_pin_revision??'')&&
          (row.resolved_targets===undefined||Array.isArray(row.resolved_targets)&&row.resolved_targets.length<=8&&
            row.resolved_targets.every(entity=>typeof entity==='string'&&/^[a-z_]+\.[a-z0-9_]+$/.test(entity)))?
          {historical_pin_revision:row.historical_pin_revision}:{})}));
    return {runs,activePaths:Array.isArray(response.active_paths)&&response.active_paths.length<=64?response.active_paths:null};
  }
  currentBrainActivePaths(paths,states){
    if(!Array.isArray(paths)||paths.length>64)return [];
    const stamp=value=>typeof value==='string'&&value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/);
    const matches=(entity,report,context,domain)=>{
      if(typeof entity!=='string'||!entity.startsWith(domain+'.')||typeof context!=='string'||!context)return false;
      const state=states?.[entity],expected=stamp(report),live=stamp(state?.last_updated);
      if(!expected||!live||expected[1]!==live[1]||state?.context?.id!==context)return false;
      // The native HA frontend can truncate fractional seconds to milliseconds.
      // Compare at that precision only after the actual authorized state context matches.
      const places=(live[2]?.length??0)>3?6:3;
      return (expected[2]??'').padEnd(6,'0').slice(0,places)===(live[2]??'').padEnd(6,'0').slice(0,places);
    };
    return paths.filter(row=>row&&matches(row.timer,row.timer_updated,row.timer_context,'timer')&&
      (row.light&&!row.switch?matches(row.light,row.light_updated,row.light_context,'light'):
       row.switch&&!row.light?matches(row.switch,row.switch_updated,row.switch_context,'switch'):false));
  }
  brainTimerEventMarkers(timers,states,now=Date.now()){
    const current=new Map();
    for(const entity of timers){
      const state=states?.[entity],ctx=state?.context?.id;
      if(state?.state!=='active'||state.attributes?.restored||state.attributes?.assumed_state||
          typeof ctx!=='string'||!ctx)continue;
      const due=Date.parse(state.attributes?.finishes_at);
      if(!Number.isFinite(due)||due<=now)continue;
      current.set(entity,ctx+':'+due);
    }
    return current;
  }
  sameWorkspaceRun(a,b){
    return !!a&&!!b&&['started','input','rule','action_path'].every(key=>a[key]===b[key]);
  }
  mountSelectedRunEvidence(parent,anchor,row,current,read){
    // Existing native brain_runs receipt only. Never request a raw trace or
    // the separate App archive/Atlas, and never turn evidence into control.
    const actor=this.ha.user?.id,connection=this.ha.connection,doc=parent.ownerDocument;
    const details=doc.createElement('details'),summary=doc.createElement('summary'),status=doc.createElement('p'),content=doc.createElement('div'),refresh=doc.createElement('button');
    details.className='ps-run-evidence';summary.textContent='Laufbeleg ansehen';status.setAttribute('role','status');
    refresh.type='button';refresh.textContent='Laufbeleg erneut prüfen';refresh.hidden=true;
    details.append(summary,status,content,refresh);parent.append(details);
    let generation=0,timer=null,watching=false,observer=null;
    const allowed=()=>details.isConnected&&details.open&&current()&&!this.offline&&!doc.hidden&&!!actor&&
      this.ha.user?.id===actor&&this.ha.user?.is_admin===true&&this.ha.connection===connection&&connection?.connected===true;
    const stopWatch=()=>{if(!watching)return;watching=false;doc.removeEventListener('visibilitychange',visibility);
      connection?.removeEventListener?.('disconnected',invalidate);observer?.disconnect();observer=null;};
    const clear=(message='')=>{generation++;clearTimeout(timer);timer=null;content.replaceChildren();status.textContent=message;
      refresh.disabled=false;refresh.hidden=!message||!details.open;};
    const invalidate=()=>{clear('Laufbeleg nicht mehr aktuell. Bitte erneut prüfen.');stopWatch();};
    const visibility=()=>{if(doc.hidden)invalidate();};
    details.syncScope=()=>{if(details.open&&!allowed())invalidate();};
    const watch=()=>{
      if(watching)return;watching=true;doc.addEventListener('visibilitychange',visibility);connection?.addEventListener?.('disconnected',invalidate);
      observer=new MutationObserver(()=>{if(!details.isConnected||!details.open){clear();stopWatch();}else if(!allowed())invalidate();});
      observer.observe(details.getRootNode(),{subtree:true,childList:true});
    };
    const readFresh=async()=>{
      if(!allowed()||refresh.disabled)return;
      clear();watch();const request=generation,started=performance.now(),valid=()=>request===generation&&allowed();
      status.textContent='Exakter Laufbeleg wird erneut geprüft …';refresh.disabled=true;
      try{
        const snapshot=await read(anchor);
        if(!valid())return;
        if(performance.now()-started>=15000)throw Error('expired');
        const targets=values=>JSON.stringify([...values].sort());
        const matches=snapshot?.runs?.filter(candidate=>this.sameWorkspaceRun(candidate,row)&&
          targets(candidate.resolved_targets)===targets(row.resolved_targets))??[];
        if(matches.length!==1)throw Error('changed');
        const evidence=matches[0],fields=doc.createElement('dl');fields.className='ps-run-fields';
        const field=(label,value)=>{const term=doc.createElement('dt'),definition=doc.createElement('dd');term.textContent=label;definition.textContent=value;fields.append(term,definition);};
        field('Quelle','Bestätigte Home-Assistant-Regelspur');
        field('Laufbeginn',new Date(evidence.started).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'medium'}));
        field('Auslöser',this.workspaceRunName(evidence.input)+' · '+evidence.input);
        field('Automation',this.workspaceRunName(evidence.rule)+' · '+evidence.rule);
        field('Erreichter Regelschritt',evidence.action_path);
        field('Ziel aus Regelspur',evidence.resolved_targets.length?evidence.resolved_targets.map(entity=>this.workspaceRunName(entity)+' · '+entity).join(', '):'Nicht eindeutig belegt');
        field('Gerätebefehl','Nicht bestätigt');field('Gerätewirkung','Nicht bestätigt');
        const note=doc.createElement('p');note.className='ps-run-caveat';note.textContent='Die Regelspur belegt den erreichten Schritt, nicht eine erfolgreiche Schaltung oder ihre tatsächliche Wirkung. Keine Aussage über die aktuelle Anwesenheit.';
        content.replaceChildren(fields,note);status.textContent='Laufbeleg bestätigt · Momentaufnahme.';refresh.hidden=false;
        timer=setTimeout(()=>{if(request===generation){if(details.isConnected)invalidate();else{clear();stopWatch();}}},Math.max(0,15000-(performance.now()-started)));
      }catch{if(valid()){clear('Dieser Laufbeleg ist nicht mehr eindeutig bestätigt oder nicht lesbar.');stopWatch();}}
      finally{if(valid())refresh.disabled=false;}
    };
    details.addEventListener('toggle',()=>{if(details.open)void readFresh();else{clear();stopWatch();}});
    refresh.onclick=()=>void readFresh();
  }
  workspaceRunObservation(){
    let last=null,baseline=false,newestSeen=-Infinity;
    return {
      get hasBaseline(){return baseline;},
      lost(){baseline=false;last=null;},
      observe:row=>{
        const started=Date.parse(row?.started);
        if(!Number.isFinite(started)){baseline=true;last=null;return 'empty';}
        const same=this.sameWorkspaceRun(row,last),isNew=baseline&&started>newestSeen;
        last=row;baseline=true;newestSeen=Math.max(started,newestSeen);
        return same?'unchanged':isNew?'live':'history';
      },
    };
  }
  workspaceRunName(entity){return this.ha.states?.[entity]?.attributes?.friendly_name||entity;}
  workspaceRunText(row){
    const targets=row.resolved_targets.map(entity=>this.workspaceRunName(entity));
    return this.workspaceRunName(row.input)+' → '+this.workspaceRunName(row.rule)+
      (targets.length?' · Ziel aus Regelspur: '+targets.join(', '):'')+' · Gerätebefehl und Wirkung nicht belegt.';
  }
  zoneBrainReadScope(anchor,seq){
    const actor=this.ha.user?.id,connection=this.ha.connection;
    let generation=0,disposed=false,snapshot=null,pending=null,deviceProjection=null,registryWatch=null;
    const listeners=new Set(),app=this.dataset?.pilotAppShell==='true';
    const current=()=>!disposed&&this.isConnected&&this.seq===seq&&this.anchor===anchor&&!this.room&&!this.offline&&
      !!actor&&this.ha.user?.id===actor&&this.ha.user?.is_admin===true&&this.ha.connection===connection&&
      connection?.connected===true&&this.ha.panelContract?.legacy!==true&&!document.hidden;
    const stopRegistry=()=>{const prior=registryWatch;registryWatch=null;try{prior?.handle?.stop();}catch{}prior?.settle(false);};
    const invalidate=(reason='lifecycle')=>{stopRegistry();generation++;snapshot=null;deviceProjection=null;for(const listener of listeners)listener(reason);};
    const startRegistry=()=>{
      if(!app||!current()||registryWatch||typeof this.ha.watchNativeBrainScope!=='function')return;
      let resolveReady;const ready=new Promise(resolve=>{resolveReady=resolve;});
      const ticket={handle:null,ready,settle:value=>{clearTimeout(ticket.timeout);resolveReady(value);},confirmed:false,timeout:null};registryWatch=ticket;
      ticket.timeout=setTimeout(()=>{if(registryWatch===ticket)stopRegistry();},2500);
      try{
        const handle=this.ha.watchNativeBrainScope(()=>{if(registryWatch===ticket&&current())invalidate('registry');});ticket.handle=handle;
        if(registryWatch!==ticket){handle?.stop();return;}
        void Promise.resolve(handle?.ready).then(ok=>{
          if(registryWatch!==ticket)return;
          if(ok!==true||!current()){stopRegistry();return;}
          ticket.confirmed=true;ticket.settle(true);
        },()=>{if(registryWatch===ticket)stopRegistry();});
      }catch{if(registryWatch===ticket)stopRegistry();}
    };
    // The existing one shared device read may start with a media/camera
    // consumer, so arm the App registry watch at the owner, not after Mini.
    startRegistry();
    const visibility=()=>{if(document.hidden)invalidate();};
    document.addEventListener('visibilitychange',visibility);
    connection?.addEventListener?.('disconnected',invalidate);
    // Mini, regular media and camera cards need the identical scoped device projection
    // when the selected view opens. Share only between these independent
    // initial consumers; a repeated Mini request (reopen) always gets a fresh
    // projection. No cache crosses the actor/connection/view or lease.
    const readDeviceScope=async (consumer,{retryRegistry=false,onDenseReceipt=null,onRegistryReady=null}={})=>{
      if(!current()||!['mini','media','camera'].includes(consumer))throw Error('scope');
      const ticket=generation;
      if(consumer==='mini'&&retryRegistry===true)startRegistry();
      const watch=registryWatch,witnessed=watch?await watch.ready:false;
      if(ticket!==generation||!current())throw Error('scope changed');
      const registry=witnessed&&registryWatch===watch&&watch.confirmed?watch:null;
      // Mini topology belongs to the same watch-before-read epoch as its
      // shared workspace, never to an earlier Promise.all sibling.
      if(consumer==='mini'&&typeof onRegistryReady==='function')onRegistryReady();
      if(ticket!==generation||!current())throw Error('scope changed');
      if(!deviceProjection||!deviceProjection.authority()||Date.now()>=deviceProjection.expires||deviceProjection.consumers.has(consumer)||deviceProjection.registry!==registry){
        deviceProjection={consumers:new Set(),expires:Date.now()+15000,authority:this.brainOriginalAuthority(seq),registry,
          promise:this.call('workspace',{anchor,include_device_scope:true,include_rule_parameters:true})};
      }
      const projection=deviceProjection;projection.consumers.add(consumer);
      try{
        const value=await projection.promise;
        if(ticket!==generation||!current()||!projection.authority()||Date.now()>=projection.expires)throw Error('scope changed');
        if(consumer==='mini'&&typeof onDenseReceipt==='function')onDenseReceipt(()=>!app||!!projection.registry&&
          registryWatch===projection.registry&&projection.registry.confirmed&&ticket===generation&&current()&&projection.authority());
        return value;
      }catch(error){if(deviceProjection===projection)deviceProjection=null;throw error;}
    };
    // Capture only the owner watch that already exists for this zone view.
    // The intent consumer cannot start or replace a registry subscription.
    const captureRegistryWitness=()=>{
      const ticket=registryWatch,epoch=generation;
      if(!app||!current()||!ticket)return null;
      return {ready:ticket.ready,current:()=>{try{return registryWatch===ticket&&generation===epoch&&ticket.confirmed&&
        current()&&ticket.handle?.current?.()===true;}catch{return false;}}};
    };
    return {current,readDeviceScope,captureRegistryWitness,onInvalidate:listener=>{listeners.add(listener);return ()=>listeners.delete(listener);},
      stopDenseRegistry:()=>{if(app&&registryWatch)invalidate();},read:async({fresh=false}={})=>{
      if(!current())throw Error('scope');
      if(!fresh&&snapshot&&Date.now()<snapshot.expires)return snapshot.value;
      // A deliberate revalidation failure must never leave the older receipt
      // available to another consumer through the shared initial-read cache.
      if(fresh)snapshot=null;
      if(pending)return pending;
      const ticket=generation;
      const promise=this.workspaceBrainSnapshot(anchor).then(value=>{
        if(ticket!==generation||!current())throw Error('scope changed');
        snapshot={value:{...value,expiresAt:Date.now()+15000},expires:Date.now()+15000};return snapshot.value;
      }).finally(()=>{if(pending===promise)pending=null;});
      pending=promise;return promise;
    },dispose:()=>{disposed=true;invalidate();document.removeEventListener('visibilitychange',visibility);
      connection?.removeEventListener?.('disconnected',invalidate);listeners.clear();}};
  }
  mountWorkspaceRuns(anchor,seq,shared=null,{editor=false}={}){
    const actor=this.ha.user?.id,connection=this.ha.connection,doc=this.ownerDocument;
    if(editor&&(!actor||!this.ha.user?.is_admin||connection?.connected!==true||this.ha.panelContract?.legacy===true))return;
    const details=document.createElement('details'), summary=document.createElement('summary'),
      note=document.createElement('p'), result=document.createElement('div'), refresh=document.createElement('button'),
      checked=document.createElement('p'),message=document.createElement('p');
    details.className='ps-zone-context ps-zone-runs'+(editor?' ps-rule-runs':'');
    summary.textContent=editor?'Laufübersicht dieser Zone':'Was ist in dieser Zone gelaufen?';
    note.textContent='Bestätigte Sensor-Regelspuren für die 15 Minuten vor dem Abruf. Kein Nachweis für aktuelle Anwesenheit.';
    checked.className='ps-run-check';checked.hidden=true;
    message.className='ps-run-message';message.setAttribute('role','status');
    refresh.type='button';refresh.textContent='Regelspuren aktualisieren';
    let request=0;
    const editorScope=()=>this.nativeView==='rules'&&this.rulesAnchor===anchor&&
      !!actor&&this.ha.user?.id===actor&&this.ha.user?.is_admin===true&&this.ha.connection===connection&&
      connection?.connected===true&&this.ha.panelContract?.legacy!==true&&!doc.hidden;
    const invalidate=(text='')=>{
      request++;checked.hidden=true;checked.replaceChildren();result.replaceChildren();
      message.textContent=text;refresh.removeAttribute('aria-disabled');
    };
    if(editor){
      const onDisconnect=()=>invalidate('Regelspuren nicht aktuell.');
      const onVisibility=()=>{if(doc.hidden)onDisconnect();};
      connection.addEventListener?.('disconnected',onDisconnect);doc.addEventListener('visibilitychange',onVisibility);
      details.syncScope=()=>{if(!editorScope()){
        onDisconnect();details.open=false;details.hidden=true;
      }};
      this.disposeRuleRunOverview=()=>{
        invalidate();connection.removeEventListener?.('disconnected',onDisconnect);doc.removeEventListener('visibilitychange',onVisibility);
      };
    }
    const load=async()=>{
      const id=++request;
      const active=()=>id===request&&this.seq===seq&&details.isConnected&&details.open&&!this.offline&&(!shared||shared.current())&&(!editor||editorScope());
      if(!active())return;
      refresh.setAttribute('aria-disabled','true');checked.hidden=true;checked.replaceChildren();
      result.replaceChildren();message.textContent='Regelspuren werden gelesen …';
      try{
        const rows=shared?(await shared.read()).runs:await this.workspaceRuns(anchor);
        if(!active())return;
        const now=new Date(),timestamp=document.createElement('time');
        timestamp.dateTime=now.toISOString();
        timestamp.textContent=now.toLocaleString('de-DE',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
        checked.append('Abgerufen: ',timestamp,' Uhr · '+(rows.length===1?'1 Spur angezeigt':rows.length+' Spuren angezeigt'));
        checked.hidden=false;
        if(!rows.length){message.textContent='Keine bestätigte Regelspur in den letzten 15 Minuten.';return;}
        message.textContent=rows.length===1?'Eine bestätigte Regelspur geladen.':rows.length+' bestätigte Regelspuren geladen.';
        const list=document.createElement('ul');list.className='ps-run-list';
        for(const row of rows){
          const item=document.createElement('li'), time=document.createElement('time');
          time.dateTime=row.started;
          time.textContent=new Date(row.started).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
          const jump=document.createElement('button');
          jump.type='button';jump.textContent='Regelschritt im Brain ansehen';
          jump.setAttribute('aria-label','Regelschritt im Brain ansehen · '+this.workspaceRunName(row.rule));
          jump.onclick=()=>{if(active()&&jump.isConnected)this.showNativeBrain(anchor,row);};
          const evidence=document.createElement('dl'), caveat=document.createElement('p');
          evidence.className='ps-run-fields';
          const field=(label,value)=>{
            const term=document.createElement('dt'), description=document.createElement('dd');
            term.textContent=label;description.textContent=value;evidence.append(term,description);
          };
          field('Sensor',this.workspaceRunName(row.input));
          field('Regel',this.workspaceRunName(row.rule));
          if(row.resolved_targets.length)field('Ziel aus Regelspur',row.resolved_targets.map(entity=>this.workspaceRunName(entity)).join(', '));
          caveat.className='ps-run-caveat';caveat.textContent='Gerätebefehl und Wirkung nicht belegt.';
          item.append(time,evidence,caveat);if(!editor)item.append(jump);list.append(item);
          this.mountSelectedRunEvidence(item,anchor,row,active,()=>shared?shared.read({fresh:true}):this.workspaceBrainSnapshot(anchor));
        }
        result.replaceChildren(list);
      }catch{if(active())message.textContent='Regelspuren für diese Zone konnten nicht abgerufen werden.';}
      finally{if(active())refresh.removeAttribute('aria-disabled');}
    };
    shared?.onInvalidate(()=>{request++;refresh.removeAttribute('aria-disabled');checked.hidden=true;result.replaceChildren();message.textContent='Regelspuren nicht aktuell.';});
    details.addEventListener('toggle',()=>{
      if(details.open)load();else if(editor)invalidate();else{
        request++;
        // Closing the outer disclosure is not a childList mutation. Release
        // any exact nested receipt watcher now, including pending reads.
        for(const evidence of result.querySelectorAll('.ps-run-evidence'))evidence.syncScope?.();
      }
    });
    refresh.onclick=()=>{if(refresh.getAttribute('aria-disabled')!=='true')load();};
    details.append(summary,note,checked,refresh,message,result);this.shadowRoot.append(details);
    if(shared?.current())details.open=true;
  }
  workspaceSection(title,kind,{hidden=false,grid=false}={}){
    const section=document.createElement('section'),heading=document.createElement('h2'),body=document.createElement('div');
    heading.textContent=title;section.className='ps-workspace-section';section.dataset.psSection=kind;
    section.setAttribute('aria-label',title);section.hidden=hidden;
    if(grid)body.className='device-grid';
    section.append(heading,body);this.shadowRoot.append(section);
    return {section,body};
  }
  mountWorkspaceJumps(seq,room){
    const nav=document.createElement('nav'),list=document.createElement('ul'),back=document.createElement('button');
    back.type='button';back.className='ps-zone-jump-return';back.textContent='Zur Bereichsauswahl';
    nav.className='ps-zone-jumps';nav.hidden=true;
    nav.setAttribute('aria-label',room?'Bereiche dieses Teilraums':'Bereiche dieser Zone');
    nav.append(list);this.shadowRoot.append(nav);
    const entries=new Map();
    let source=null,target=null;
    const available=()=>seq===this.seq&&nav.isConnected&&!this.offline;
    back.onclick=()=>{
      if(!available()||nav.hidden||!source?.isConnected||source.parentElement.hidden)return;
      source.focus({preventScroll:true});
      source.scrollIntoView({block:'start',inline:'nearest'});
      back.remove();source=null;target=null;
    };
    return ()=>{
      if(!available())return;
      let count=0;
      const sections=[...this.shadowRoot.querySelectorAll('.ps-workspace-section,.ps-workspace-sensors'),
        ...this.shadowRoot.querySelectorAll('.ps-zone-runs')];
      for(const section of sections){
        if(section.dataset.psSection==='scene-favorite')continue;
        const sensorList=section.matches('.ps-workspace-sensors'),runList=section.matches('.ps-zone-runs');
        const heading=section.querySelector(sensorList||runList?'summary':'h2');
        if(!heading)continue;
        let item=entries.get(section);
        if(!item){
          item=document.createElement('li');
          const button=document.createElement('button');button.type='button';
          button.textContent=sensorList?'Sensorwerte':runList?'Regelspuren':heading.textContent;
          button.onclick=()=>{
            if(!available()||!section.isConnected||section.hidden)return;
            if(sensorList||runList)section.open=true;
            else heading.tabIndex=-1;
            source=button;target=section;section.after(back);back.hidden=false;
            heading.focus({preventScroll:true});
            heading.scrollIntoView({block:'start',inline:'nearest'});
          };
          item.append(button);list.append(item);entries.set(section,item);
        }
        item.hidden=section.hidden;
        if(!item.hidden&&!sensorList&&!runList)count++;
      }
      nav.hidden=count<3;
      if(target)back.hidden=nav.hidden||target.hidden;
    };
  }
  workspaceLocation(){return {anchor:this.anchor??null,room:this.room??null};}
  navigationLocation(view){
    if(view==='editor')return {anchor:this.zoneEditorAnchor??null,...(this.nativeSection==='labels'?{section:'labels'}:{})};
    if(view==='settings')return {anchor:this.settingsAnchor??null,...(this.nativeSection==='habitus'?{section:'habitus'}:{})};
    if(view==='rules')return {anchor:this.rulesAnchor??null,...(this.nativeSection?{section:this.nativeSection}:{})};
    return this.workspaceLocation();
  }
  consumeUtilityReturn(){
    const win=this.ownerDocument?.defaultView;
    if(this.embedded||this.dataset?.pilotAppShell==='true'||win?.location.pathname!=='/pilotsuite-zone')return null;
    const token=/^\?ps-return=([a-f0-9]{32})$/.exec(win.location.search)?.[1];
    if(!token||!this.ha?.user?.id)return null;
    try{
      // The fixed URL holds only an opaque token. No permission, draft or action is restored.
      win.history.replaceState(win.history.state,'','/pilotsuite-zone');
      const key='ps-native-utility-return';
      const handoff=JSON.parse(win.sessionStorage.getItem(key)??'null');
      if(handoff?.token!==token)return null;
      win.sessionStorage.removeItem(key);
      const age=Date.now()-handoff.created;
      if(this.ha.user.is_admin!==true||!Number.isFinite(age)||age<0||age>30*60*1000)return null;
      return this.nativeZoneHistoryState({psNativeHostZone:handoff.location});
    }catch{return null;}
  }
  keepUtilityReturn(event,path){
    const win=this.nativeZoneHistoryWindow();
    if(!win||event.defaultPrevented||event.button!==0||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||
      this.ha?.user?.is_admin!==true||!['/pilotsuite-dokumentation','/pilotsuite-swagger','/pilotsuite-dokumentation#aenderungsverlauf'].includes(path))return;
    const saved=this.nativeZoneHistoryState(win.history.state);
    const actor=this.ha.user?.id;
    const candidate=saved??{view:'zones',...this.workspaceLocation()};
    // Deliberately keep only the workspace destination, never an editor draft,
    // a selected control, or an unfinished Swagger/zone action.
    const {view,anchor,room}=candidate;
    const location={view,anchor,room,actor,...(candidate.rule?{rule:candidate.rule}:{}),
      ...(candidate.sensor?{sensor:candidate.sensor}:{}),...(candidate.section?{section:candidate.section}:{})};
    if(!this.nativeZoneHistoryState({psNativeHostZone:location})||(!anchor&&view==='zones'))return;
    try{
      const token=Array.from(win.crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
      win.sessionStorage.setItem('ps-native-utility-return',JSON.stringify({token,created:Date.now(),location}));
      event.preventDefault();
      const [base,fragment]=path.split('#');win.location.assign(base+'?ps-return='+token+(fragment?'#'+fragment:''));
    }catch{/* ordinary link remains a valid navigation */}
  }
  nativeZoneHistoryWindow(){
    const win=this.ownerDocument?.defaultView;
    // The app shell already owns its own history. Only the normal, same-session
    // HA sidebar panel should create these local zone navigation entries.
    return !this.embedded&&this.dataset?.pilotAppShell!=='true'&&
      /^\/pilotsuite-zone\/?$/.test(win?.location.pathname??'')&&!win.location.search?win:null;
  }
  nativeHistoryRule(rule){
    return typeof rule==='string'&&/^automation\.[a-z0-9_]{1,128}$/.test(rule)?rule:null;
  }
  nativeHistorySensor(detail){
    if(typeof detail?.entity!=='string'||!/^(sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(detail.entity)||
      !(detail.unit===null||this.historySource(detail)))return null;
    const room=detail.room??null;
    if(room!==null&&(typeof room!=='string'||!/^[a-z0-9][a-z0-9_-]{0,95}$/.test(room)))return null;
    return {entity:detail.entity,unit:detail.unit,room};
  }
  nativeHistorySection(view,section){
    return view==='editor'&&section==='labels'&&this.ha?.user?.is_admin===true?section:view==='settings'&&['diagnostics','habitus'].includes(section)?section:view==='rules'&&['rules','scenes'].includes(section)?section:null;
  }
  nativeZoneHistoryState(state){
    const value=state?.psNativeHostZone;
    const actor=this.ha?.user?.id;
    if(typeof actor!=='string'||!actor||!value||value.actor!==actor)return null;
    const view=value.view??'zones';
    if(!['zones','brain','rules','editor','settings','styx'].includes(view)||(view==='editor'&&!this.nativeZoneEditorAvailable()))return null;
    const section=this.nativeHistorySection(view,value.section);
    if(value.anchor===null&&value.room===null)return {view,anchor:null,room:null,...(section?{section}:{})};
    if(typeof value.anchor!=='string'||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(value.anchor))return null;
    if(value.room!==null&&(typeof value.room!=='string'||!/^[a-z0-9][a-z0-9_-]{0,95}$/.test(value.room)))return null;
    if(view!=='zones'&&value.room!==null)return null;
    const location={view,anchor:value.anchor,room:value.room,...(section?{section}:{})};
    const rule=view==='brain'?this.nativeHistoryRule(value.rule):null;
    const sensor=view==='brain'&&!rule?this.nativeHistorySensor(value.sensor):null;
    if(rule)location.rule=rule;
    if(sensor)location.sensor=sensor;
    return location;
  }
  restoreNativeZoneHistory(state){
    this.nativeHistoryRestoring=true;
    try{
      this.anchor=state.anchor;this.room=state.room;
      if(state.view==='brain')this.showNativeBrain(state.anchor,null,state.rule?{rule:state.rule}:state.sensor??null);
      else if(state.view==='rules')this.showNativeRules(state.anchor,null,null,{section:state.section});
      else if(state.view==='editor')this.showNativeZoneEditor(state.anchor,{focusLabels:state.section==='labels'});
      else if(state.view==='settings')this.showNativeSettings(state.anchor,{focus:true,section:state.section});
      else if(state.view==='styx')this.showNativeStyx({focus:true});
      else this.showWorkspace({focus:true});
    }finally{this.nativeHistoryRestoring=false;}
  }
  mountNativeZoneHistory(win){
    if(this.nativeHistoryCleanup)return;
    this.nativeHistoryLocation=this.nativeZoneHistoryState(win.history.state);
    const restore=event=>{
      if(!this.isConnected||this.offline||this.nativeZoneHistoryWindow()!==win)return;
      let state=this.nativeZoneHistoryState(event.state);
      if(!state)return;
      const deviceLease=this.nativeManagementStaged()&&this.nativeManagementLease?.kind==='devices'?this.nativeManagementLease:null;
      const deviceWriteUnknown=deviceLease?.pendingWrite?.()===true;
      deviceLease?.stop(false);
      if(this.nativeManagementStaged()&&state.view==='editor'&&state.section==='labels'&&!this.nativeManagementLease?.current(state.anchor,'labels')){
        const {section,...neutral}=state;state=neutral;
      }
      // A former admin's historical Labels destination is now the passive
      // Devices editor. Replace only this validated same-actor entry so a
      // restored role cannot revive the revoked navigation automatically.
      const withdrawnLabels=state.view==='editor'&&event.state?.psNativeHostZone?.section==='labels'&&!state.section;
      if(withdrawnLabels){
        try{win.history.replaceState({...event.state,psNativeHostZone:{...state,actor:this.ha.user.id}},'',win.location.href);}catch{/* current passive view still works */}
      }
      // HA's original-entity dialog can use its own browser-history entry.
      // Returning to the same PilotSuite destination must not redraw the map.
      // A withdrawn Labels entry must redraw its navigation for the new role.
      if(!deviceLease&&!withdrawnLabels&&JSON.stringify(state)===JSON.stringify(this.nativeHistoryLocation))return;
      this.nativeHistoryLocation=state;
      if(this.nativeView==='rules'){
        for(const card of this.shadowRoot.querySelectorAll('[data-rule-draft]'))card.keepNativeHistoryDraft?.();
      }
      this.restoreNativeZoneHistory(state);
      if(deviceWriteUnknown&&state.view==='editor'){
        const status=this.shadowRoot.querySelector('[data-ps-section="zone-editor-devices"] [role="status"]');
        if(status)status.textContent='Speicherung nicht bestätigt. Bitte Register erneut prüfen, nicht erneut speichern.';
      }
    };
    win.addEventListener('popstate',restore);
    this.nativeHistoryCleanup=()=>win.removeEventListener('popstate',restore);
  }
  rememberNativeZoneHistory(before,after){
    const win=this.nativeZoneHistoryWindow(),actor=this.ha?.user?.id;
    const beforeView=before.view??'zones',afterView=after.view??'zones';
    if(!win||typeof actor!=='string'||!actor||!['zones','brain','rules','editor','settings','styx'].includes(afterView)||
      beforeView===afterView&&before.anchor===after.anchor&&before.room===after.room&&before.rule===after.rule&&before.section===after.section&&
        before.sensor?.entity===after.sensor?.entity&&before.sensor?.unit===after.sensor?.unit&&
        before.sensor?.room===after.sensor?.room)return;
    const value=location=>({...win.history.state,psNativeHostZone:{...location,actor}});
    try{
      // Write read-only navigation only, never actions, authentication data or drafts.
      win.history.replaceState(value(before),'',win.location.href);
      win.history.pushState(value(after),'',win.location.href);
      this.nativeHistoryLocation=this.nativeZoneHistoryState(win.history.state);
    }catch{ /* navigation still works if browser history is unavailable */ }
  }
  selectWorkspaceLocation(anchor,room=null,device=null){
    if(this.offline)return;
    const before=this.workspaceLocation();
    this.anchor=anchor;this.room=room;
    if(!this.nativeView)this.rememberNativeZoneHistory(before,this.workspaceLocation());
    if((before.anchor!==anchor||before.room!==room)&&!this.nativeView&&!this.embedded&&this.isConnected&&typeof CustomEvent==='function')
      this.dispatchEvent(new CustomEvent('ps-native-workspace-location',{detail:{before,after:this.workspaceLocation()}}));
    this.showWorkspace({focus:true,device});
  }
  mountWorkspaceLocationNav(anchor,data,room){
    const navigation=document.createElement('nav'),back=document.createElement('div');
    navigation.className='ps-location-nav';
    navigation.setAttribute('aria-label',room?'Navigation im Teilraum':'Navigation in dieser Zone');
    back.className='ps-location-back';navigation.append(back);
    const add=(parent,label,open)=>{
      const button=document.createElement('button');button.type='button';button.textContent=label;
      button.onclick=()=>{if(button.isConnected&&!button.disabled&&!this.offline){button.disabled=true;open();}};
      parent.append(button);
    };
    if(room)add(back,'Zur ganzen Zone: '+this.workspaceZoneMenuName(data.zone),()=>this.selectWorkspaceLocation(anchor));
    add(back,'Alle Zonen',()=>this.selectWorkspaceLocation(null));
    if(!room){
      const views=document.createElement('div');views.className='ps-location-views';
      views.setAttribute('role','group');views.setAttribute('aria-label','Ansichten dieser Zone');
      add(views,'Diese Zone im Brain',()=>this.showNativeBrain(anchor));
      add(views,'Automationen und Szenen dieser Zone',()=>this.showNativeRules(anchor));
      const hasLighting=Object.values(data.lighting_preferences??{}).some(Boolean);
      if(this.ha.user?.is_admin===true||hasLighting)
        add(views,'Einstellungen dieser Zone',()=>this.showNativeSettings(anchor,{focus:true}));
      navigation.append(views);
    }
    this.shadowRoot.append(navigation);
  }
  workspaceShortcutInstance(data,scope,primaryCurrent){
    if(!data||!scope||typeof data!=='object'||typeof scope!=='object')return false;
    const ownData=Object.hasOwn(data,'visual_instance_id'),ownScope=Object.hasOwn(scope,'visual_instance_id');
    if(ownData&&ownScope)return typeof data.visual_instance_id==='string'&&
      /^[a-f0-9]{64}$/.test(data.visual_instance_id)&&data.visual_instance_id===scope.visual_instance_id;
    // No persistent identity is needed for an App-only session shortcut, but
    // both actual responses must omit the optional field (not null/inherited)
    // and the original ordinary read's authenticated witness must survive.
    return !ownData&&!ownScope&&!('visual_instance_id' in data)&&!('visual_instance_id' in scope)&&
      this.dataset?.pilotAppShell==='true'&&this.ha?.user?.is_admin===true&&this.ha?.panelContract?.mode==='native'&&
      this.ha.panelContract.legacy!==true&&primaryCurrent?.()===true;
  }
  captureWorkspaceShortcutPrimary(anchor,seq,reportScope,ordinaryCurrent,onWithdraw){
    const ha=this.ha,doc=this.ownerDocument,actor=ha?.user?.id,connection=ha?.connection;
    const base=()=>this.dataset?.pilotAppShell==='true'&&this.isConnected&&this.seq===seq&&this.anchor===anchor&&
      !this.room&&!this.nativeView&&!this.offline&&this.ownerDocument===doc&&!doc.hidden&&doc.visibilityState!=='hidden'&&
      this.ha===ha&&!!actor&&ha.user?.id===actor&&ha.user?.is_admin===true&&ha.connection===connection&&connection?.connected===true&&
      ha.panelContract?.mode==='native'&&ha.panelContract.legacy!==true&&ordinaryCurrent()===true&&reportScope.current()===true;
    // Capture only handles already ACKed before the ordinary workspace read.
    // Never install a watch, borrow a later handle, or revive a lost witness.
    let handles=base()?[reportScope.health,reportScope.appReport,reportScope.departure,reportScope.schedule]
      .filter(handle=>handle?.kind==='app'&&handle.active?.()===true&&typeof handle.onDispose==='function'):[];
    let closed=!handles.length;const release=[];
    const withdraw=()=>{
      if(closed)return;closed=true;handles=[];
      for(const remove of release.splice(0))remove();
      onWithdraw?.();
    };
    const current=()=>{
      if(closed)return false;
      if(!base()){withdraw();return false;}
      handles=handles.filter(handle=>handle.active?.()===true);
      if(closed)return false;
      if(!handles.length){withdraw();return false;}
      return true;
    };
    for(const handle of handles)release.push(handle.onDispose(current));
    return current;
  }
  workspaceShortcutIdentity(data,anchor,row,receipt){
    const scope=receipt?.scope,entity=row?.entity,proof=scope?.device_scope?.device_original_identities;
    if(receipt?.current?.()!==true||!/^(?:light|switch)\.[a-z0-9_]{1,128}$/.test(entity??'')||
       data?.visual_id!==scope?.visual_id||!this.workspaceShortcutInstance(data,scope,receipt.primaryCurrent)||
       !Array.isArray(data?.members)||data.members.length>128||data.members.filter(item=>item?.entity===entity).length!==1||
       data.label_membership?.truncated!==false||!Array.isArray(data.label_membership.items)||data.label_membership.items.length>512||
       !Array.isArray(proof?.items)||proof.items.length>640)return null;
    const entries=proof.items.filter(item=>item?.entity===entity);
    if(entries.length!==1)return null;
    const identity=this.brainDeviceOriginalIdentity(scope,anchor,entries[0].device_id,entity);
    const members=data.label_membership.items.filter(item=>item?.entity===entity);
    if(!identity||members.length!==1||members[0].relation!=='assignment'||
       !Array.isArray(members[0].label_ids)||members[0].label_ids.length!==1||members[0].label_ids[0]!==identity.label_id)return null;
    const registry=this.ha?.entities;
    if(registry==null)return this.dataset?.pilotAppShell==='true'?identity:null;
    const owner=registry[anchor],device=registry[entity],matches=(entry,id,expected)=>entry?.entity_id===id&&
      !entry.hidden&&!entry.hidden_by&&!entry.disabled&&!entry.disabled_by&&Array.isArray(entry.labels)&&entry.labels.includes(identity.label_id)&&
      ['id','registry_id'].every(key=>!Object.hasOwn(entry,key)||entry[key]===expected);
    if(!matches(owner,anchor,identity.owner_registry_id)||!owner.labels.includes('habitus_zone')||
       !matches(device,entity,identity.registry_id)||device.device_id!==identity.device_id)return null;
    return identity;
  }
  mountWorkspaceDeviceFinder(section,caption,rows,open,shortcuts=null){
    const key=JSON.stringify([this.anchor,this.room??null,caption]);
    const detail=document.createElement('details'),captionNode=document.createElement('summary'),
      label=document.createElement('label'),input=document.createElement('input'),status=document.createElement('p'),
      results=document.createElement('ul'),tools=document.createElement('div'),clear=document.createElement('button'),
      hint=document.createElement('small');
    detail.className='zone-rule-search ps-device-finder';
    hint.className='ps-device-finder-enter-hint';hint.textContent='Mit Enter zur Karte';hint.hidden=true;
    captionNode.textContent='Gerät finden';
    label.textContent='Gerät suchen · '+caption;
    input.type='search';input.autocomplete='off';input.maxLength=96;input.placeholder='Gerätename';
    input.value=this.deviceFinderSearch?.get(key)??'';
    detail.open=!!input.value;
    label.append(input);status.setAttribute('role','status');
    clear.type='button';clear.textContent='Suche zurücksetzen';
    tools.className='ps-device-finder-status';tools.append(status,clear);
    const pinsBox=document.createElement('div'),pinsNote=document.createElement('small'),pinsList=document.createElement('ul'),resetPins=document.createElement('button');
    pinsBox.dataset.psDeviceShortcuts='';pinsBox.hidden=true;resetPins.type='button';resetPins.textContent='Sprungmarken zurücksetzen';
    pinsNote.textContent='Geräte-Sprungmarken für diese Ansicht. Nicht gespeichert. ';
    pinsBox.append(pinsNote,pinsList,resetPins);
    detail.append(captionNode,pinsBox,label,tools,hint,results);
    const candidates=rows.map(row=>({row,key:this.workspaceSearchKey(row.name)}));
    let singleResult=null,pins=[],activeReceipt=null,revokedReceipt=null;
    const sameView=()=>shortcuts&&this.isConnected&&detail.isConnected&&this.seq===shortcuts.seq&&this.anchor===shortcuts.anchor&&!this.room&&!this.nativeView&&!this.offline;
    const identity=row=>sameView()&&activeReceipt!==revokedReceipt?this.workspaceShortcutIdentity(shortcuts.data,shortcuts.anchor,row,activeReceipt):null;
    const keyOf=row=>{const proof=identity(row);return proof?proof.registry_id:null;};
    const clearPins=()=>{pins=[];pinsList.replaceChildren();resetPins.hidden=true;pinsBox.hidden=true;};
    const getReceipt=()=>sameView()?shortcuts.receipt.get():null;
    const syncPins=()=>{
      const next=getReceipt();
      if(activeReceipt&&(!sameView()||activeReceipt.current?.()!==true))revokedReceipt=activeReceipt;
      if(next!==activeReceipt){activeReceipt=next;clearPins();}
      if(!activeReceipt||activeReceipt===revokedReceipt||activeReceipt.current?.()!==true){if(activeReceipt)revokedReceipt=activeReceipt;clearPins();return false;}
      const valid=candidates.some(({row})=>!!keyOf(row));
      if(!valid){clearPins();return false;}
      if(pins.some(item=>keyOf(item.row)!==item.key)){revokedReceipt=activeReceipt;clearPins();return false;}
      pinsBox.hidden=false;resetPins.hidden=!pins.length;
      return true;
    };
    const drawPins=()=>{
      if(!syncPins())return;
      pinsList.replaceChildren();
      for(const pin of pins){
        const li=document.createElement('li'),jump=document.createElement('button'),remove=document.createElement('button');
        jump.type=remove.type='button';jump.textContent=pin.row.name;remove.textContent='Lösen';
        remove.setAttribute('aria-label',pin.row.name+' Sprungmarke lösen');
        jump.onclick=()=>{if(jump.isConnected&&syncPins()&&pins.includes(pin)&&keyOf(pin.row)===pin.key)open(pin.row);};
        remove.onclick=()=>{if(!remove.isConnected)return;if(syncPins()){pins=pins.filter(item=>item!==pin);show();input.focus();}};
        li.append(jump,remove);pinsList.append(li);
      }
    };
    resetPins.onclick=()=>{if(resetPins.isConnected&&syncPins()){pins=[];show();input.focus();}};
    const show=()=>{
      const priorFocus=this.shadowRoot.activeElement,restoreFocus=results.contains(priorFocus)||pinsBox.contains(priorFocus);
      const terms=this.workspaceSearchKey(input.value).trim().split(/\s+/).filter(Boolean);
      singleResult=null;hint.hidden=true;
      drawPins();results.replaceChildren();clear.hidden=!input.value;results.hidden=true;
      if(!terms.length){status.textContent='Tippe einen Gerätenamen, um direkt zur Karte zu springen.';if(restoreFocus&&!priorFocus?.isConnected)input.focus({preventScroll:true});return;}
      const matches=candidates.filter(item=>terms.every(term=>item.key.includes(term)));
      const limit=12;
      status.textContent=!matches.length?'Kein passendes Gerät in dieser Gruppe.':
        matches.length>limit?`Die ersten ${limit} von ${matches.length} Treffern. Suche genauer eingrenzen.`:
        matches.length===1?'1 Gerät gefunden.':matches.length+' Geräte gefunden.';
      results.hidden=matches.length===0;
      for(const {row} of matches.slice(0,limit)){
        const item=document.createElement('li'),choose=document.createElement('button'),
          name=document.createElement('span'),arrow=document.createElement('span'),notice=document.createElement('small');
        choose.type='button';name.textContent=row.name;arrow.textContent='›';arrow.className='ps-device-finder-arrow';
        notice.dataset.psDeviceFinderStatus='';
        notice.syncState=()=>{
          const observation=this.deviceObservation(row.entity);
          notice.hidden=observation.current;
          if(!notice.hidden&&notice.textContent!==observation.text)notice.textContent=observation.text;
        };
        notice.syncState();name.append(notice);
        arrow.setAttribute('aria-hidden','true');choose.append(name,arrow);
        choose.onclick=()=>{if(choose.isConnected&&!this.offline)open(row);};
        item.append(choose);
        const id=keyOf(row);
        if(id){
          const pin=document.createElement('button');pin.type='button';pin.dataset.psDeviceShortcutPin='';
          pin.textContent=pins.some(value=>value.key===id)?'Lösen':'Anheften';pin.setAttribute('aria-pressed',String(pins.some(value=>value.key===id)));
          pin.setAttribute('aria-label',row.name+' für diese Ansicht anheften oder lösen');
          pin.onclick=()=>{if(!pin.isConnected||!syncPins()||keyOf(row)!==id)return;
            pins=pins.some(value=>value.key===id)?pins.filter(value=>value.key!==id):pins.length<8?[...pins,{key:id,row}]:pins;
            show();input.focus({preventScroll:true});};
          item.append(pin);
        }
        results.append(item);
        if(matches.length===1){singleResult=choose;hint.hidden=false;}
      }
      if(restoreFocus&&!priorFocus?.isConnected)input.focus({preventScroll:true});
    };
    const change=()=>{
      const history=this.deviceFinderSearch??=new Map();
      history.delete(key);
      if(input.value.trim()){
        history.set(key,input.value);
        if(history.size>32)history.delete(history.keys().next().value);
      }
      show();
    };
    clear.onclick=()=>{input.value='';change();input.focus();};
    input.addEventListener('keydown',event=>{
      if(event.isComposing||event.altKey||event.ctrlKey||event.metaKey||!detail.open||this.offline)return;
      if(event.key==='Enter'&&singleResult?.isConnected){
        event.preventDefault();singleResult.click();
      }else if(event.key==='ArrowDown'&&!results.hidden&&results.firstElementChild){
        event.preventDefault();results.firstElementChild.querySelector('button').focus();
      }
    });
    results.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();input.focus();}
    });
    section.insertBefore(detail,section.children[1]);show();input.addEventListener('input',change);
    if(shortcuts){shortcuts.receipt.listen(()=>{if(detail.isConnected)show();});
      detail.dataset.psDeviceShortcutScope='';detail.syncShortcutScope=()=>{if(activeReceipt&&activeReceipt!==revokedReceipt&&(!sameView()||activeReceipt.current?.()!==true||pins.some(pin=>keyOf(pin.row)!==pin.key)))show();};}

  }
  historyDescriptor(row){
    const entity=row?.entity,unit=row?.unit;
    // Exact metadata, no conversion or inferred meaning. Binary rows
    // require the separately confirmed current unitless HA device class.
    const binaryClass=psBinaryHistoryKind(entity,this.workspaceSensorSample(this.ha?.states,entity),unit);
    if(binaryClass&&(!row.binaryClass||row.binaryClass===binaryClass))
      return {entity,unit:null,binaryClass,name:typeof row.name==='string'&&row.name.trim()?row.name:entity};
    if(row?.binaryClass)return null;
    if(typeof entity!=='string'||!/^sensor\.[a-z0-9_]{1,128}$/.test(entity)||
      typeof unit!=='string'||unit!==unit.trim()||!/^[-+\p{L}\p{N}\p{Sc}°%‰·/^. *_]{1,16}$/u.test(unit))return null;
    return {entity,unit,name:typeof row.name==='string'&&row.name.trim()?row.name:entity};
  }
  historySource(row){return !!this.historyDescriptor(row);}
  historyInScope(data,row,room=null,anchor=null){
    const entry=this.historyDescriptor(row);
    if(!entry||!data)return false;
    let rows=Object.hasOwn(data,'history_sources')?data.history_sources:null;
    if('display_history_sources' in Object(data)){
      if(!Object.hasOwn(data,'display_history_sources'))return false;
      const scope=data.display_history_sources;
      if(!scope||typeof scope!=='object'||Array.isArray(scope)||Object.keys(scope).length!==3||
        !Object.hasOwn(scope,'schema')||scope.schema!=='pilotsuite/display-history-sources/1'||
        !Object.hasOwn(scope,'anchor')||typeof anchor!=='string'||scope.anchor!==anchor||
        !Object.hasOwn(scope,'items')||!Array.isArray(scope.items)||scope.items.length>512)return false;
      const ids=new Set();
      for(const item of scope.items){
        if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).length!==2||
          !Object.hasOwn(item,'entity')||typeof item.entity!=='string'||!/^(sensor|binary_sensor)\.[a-z0-9_]{1,248}$/.test(item.entity)||ids.has(item.entity)||
          !Object.hasOwn(item,'unit')||(item.unit!==null&&(typeof item.unit!=='string'||item.unit.length>16)))return false;
        ids.add(item.entity);
      }
      rows=scope.items;
    }
    return Array.isArray(rows)&&rows.length<=512&&rows
      .filter(item=>item?.entity===entry.entity).length===1&&rows
      .some(item=>item?.entity===entry.entity&&item.unit===entry.unit)&&
      (room===null||(Array.isArray(data?.subrooms)&&data.subrooms.filter(item=>item?.path===room).length===1&&
        data.subrooms.some(item=>item?.path===room&&Array.isArray(item.entities)&&item.entities.filter(entity=>entity===entry.entity).length===1)));
  }
  workspaceHistoryButton(anchor,room,row){
    if(!this.historySource(row))return null;
    const link=document.createElement('button');
    link.type='button';link.className='ps-sensor-history-link';link.textContent='Verlauf';
    link.setAttribute('aria-label','Verlauf: '+row.name);
    if(this.ha.user?.is_admin===true&&this.ha.panelContract?.legacy!==true)
      link.setAttribute('aria-description','Direkte Regelverwendung kann im Brain-Sensordetail geprüft werden.');
    link.onclick=()=>{
      if(link.isConnected&&!this.offline&&this.anchor===anchor&&(this.room??null)===(room??null))
        this.showNativeBrain(anchor,null,{entity:row.entity,unit:row.unit,room});
    };
    return link;
  }
  workspaceHistoryAuthority(seq){
    const actor=this.ha?.user?.id,connection=this.ha?.connection,generation=this.historyScopeGeneration??0;
    return {connection,current:()=>this.isConnected&&!this.offline&&this.seq===seq&&!!actor&&
      this.ha?.user?.id===actor&&this.ha?.connection===connection&&connection?.connected===true&&
      (this.historyScopeGeneration??0)===generation};
  }
  brainOriginalAuthority(seq){
    const authority=this.workspaceHistoryAuthority(seq),admin=this.ha?.user?.is_admin,registry=this.nativeZoneMenuRegistry??0,
      entities=this.ha?.entities,doc=this.ownerDocument;
    return ()=>authority.current()&&this.ha?.user?.is_admin===admin&&(this.nativeZoneMenuRegistry??0)===registry&&
      this.ha?.entities===entities&&!doc.hidden&&doc.visibilityState!=='hidden';
  }
  workspaceHistoryHydrator(anchor,seq,room=null){
    if(this.inlineHistoryHydrator?.anchor===anchor&&this.inlineHistoryHydrator.seq===seq&&this.inlineHistoryHydrator.room===room)return this.inlineHistoryHydrator;
    if(typeof IntersectionObserver!=='function')return null;
    this.disposeInlineHistory?.();
    const authority=this.workspaceHistoryAuthority(seq),connection=authority.connection,doc=this.ownerDocument;
    const items=[],visible=new Set();let disposed=false,frame=0,busy=false,epoch=0,zoneCursor=null;
    const current=()=>!disposed&&authority.current()&&this.anchor===anchor&&(this.room??null)===room&&!doc.hidden;
    const displayable=item=>item.target.isConnected&&item.chart.isConnected&&!item.target.closest('[hidden]')&&(!item.detail||item.detail.open);
    const shown=item=>displayable(item)&&visible.has(item.target);
    const key=row=>row.entity+'\0'+row.unit;
    const updateCurrent=(item,states)=>{
      if(!item.reading)return;
      const sample=this.workspaceSensorSample(states,item.row.entity),attrs=sample?.attributes??{},stamp=Date.parse(sample?.last_updated),last=item.endpoint;
      const same=!!last&&typeof sample?.state==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(sample.state.trim())&&
        Number(sample.state)===last.value&&attrs.unit_of_measurement===last.unit&&!attrs.restored&&!attrs.assumed_state&&
        (!item.row.kind||attrs.device_class===item.row.kind)&&
        (item.row.kind!=='illuminance'||Number(sample.state)>=0)&&
        (item.row.kind!=='humidity'||Number(sample.state)>=0&&Number(sample.state)<=100)&&
        (item.row.kind!=='temperature'||Number(sample.state)>=(item.row.unit==='°C'?-273.15:-459.67))&&
        Number.isFinite(stamp)&&Math.abs(stamp-last.t*1000)<1;
      if(item.reading.hidden!==same)item.reading.hidden=same;
      const distinct=!same&&!!item.chart.querySelector('[data-ps-history-end-point]');
      if(distinct!==Object.hasOwn(item.reading.dataset,'psHistoryDistinct')){
        if(distinct)item.reading.dataset.psHistoryDistinct='';else delete item.reading.dataset.psHistoryDistinct;
      }
    };
    const message=(item,text)=>{zoneCursor?.forget(item);item.chart.clearHistorySummary?.();item.endpoint=null;item.chart.replaceChildren(document.createTextNode(text));updateCurrent(item,this.ha?.states);};
    const schedule=()=>{if(!frame&&!busy&&current())frame=requestAnimationFrame(()=>{frame=0;void pump();});};
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){if(entry.isIntersecting)visible.add(entry.target);else visible.delete(entry.target);}
      schedule();
    });
    // Serialise sent history across ordinary zone changes on the same connection.
    // An in-flight WS read cannot be cancelled by the browser; it is discarded
    // when stale and the next view starts only after that read settles.
    const pump=async()=>{
      if(busy||!current())return;
      const wanted=new Set(items.filter(item=>item.state==='waiting'&&shown(item)).map(item=>key(item.row)).slice(0,8));
      if(!wanted.size)return;
      const batch=items.filter(item=>item.state==='waiting'&&wanted.has(key(item.row)));
      busy=true;
      const revision=epoch,currentBatch=()=>current()&&epoch===revision;
      for(const item of batch){item.state='loading';message(item,'Verlauf wird geladen …');}
      try{
        await psWithRecorderHistory(connection,currentBatch,async active=>{
          const [ui,scope]=await Promise.all([import('./brain-v7.js'),this.call('workspace',{anchor,include_history_sources:true})]);
          if(!active())return;
          const eligible=batch.filter(item=>shown(item)&&this.historyInScope(scope,item.row,room,anchor)&&item.state==='loading');
          for(const item of batch.filter(item=>shown(item)&&!eligible.includes(item)&&item.state==='loading')){item.state='done';message(item,'Verlauf nicht bestätigt');}
          if(!eligible.length)return;
          const ids=[...new Set(eligible.map(item=>item.row.entity))];
          const result=await psReadRecorderHistory(this.ha,ids,6,active);
          if(!result||!active())return;
          const latest=await this.call('workspace',{anchor,include_history_sources:true});
          if(!active())return;
          for(const item of eligible){
            if(item.state!=='loading'||!displayable(item))continue;
            item.state='done';
            if(!this.historyInScope(latest,item.row,room,anchor)){message(item,'Verlauf nicht bestätigt');continue;}
            item.endpoint=ui.drawCompactSensorHistory(item.chart,result.response[item.row.entity]??[],item.row,result.start,result.end,
              item.cursorEligible&&zoneCursor?cursor=>zoneCursor.ready(item,cursor):null);
            updateCurrent(item,this.ha?.states);
          }
        });
      }catch{if(currentBatch())for(const item of batch.filter(item=>item.state==='loading'&&displayable(item))){item.state='done';message(item,'Verlauf nicht verfügbar');}}
      finally{
        for(const item of batch.filter(item=>item.state==='loading')){
          item.state=disposed?'done':'waiting';if(!disposed)message(item,'Verlauf beim Anzeigen');
        }
        busy=false;schedule();
      }
    };
    const visibility=()=>{epoch++;zoneCursor?.visibility();if(doc.hidden){if(frame)cancelAnimationFrame(frame);frame=0;}else schedule();};
    doc.addEventListener('visibilitychange',visibility);
    const register=entry=>{
      if(!this.historyDescriptor(entry.row))return;
      const item={...entry,state:'waiting'};items.push(item);
      if(item.cursorEligible)zoneCursor?.register(item);
      item.chart.syncReading=states=>{
        const sample=this.workspaceSensorSample(states,item.row.entity);
        if(!sample||(item.row.binaryClass?!this.historyDescriptor(item.row):sample.attributes?.unit_of_measurement!==item.row.unit)){
          if(item.invalidated)return;item.invalidated=true;item.state='done';message(item,'Verlauf nicht bestätigt');
        }else updateCurrent(item,states);
      };
      item.chart.syncReading(this.ha?.states);
      if(!item.invalidated)observer.observe(item.target);
    };
    const hydrator={anchor,seq,room,register,schedule,viewChanged(){zoneCursor?.viewChanged();},
      attachZoneCursor(values){if(room===null&&!zoneCursor)zoneCursor=mountZoneHistoryCursor(values,current,item=>displayable(item)&&!item.chart.closest('[hidden]'));},
      connectGallery(detail,list){zoneCursor?.connectGallery(detail,list);}};this.inlineHistoryHydrator=hydrator;
    this.disposeInlineHistory=({preserveGeometry=false}={})=>{
      disposed=true;epoch++;observer.disconnect();if(frame)cancelAnimationFrame(frame);frame=0;
      doc.removeEventListener('visibilitychange',visibility);zoneCursor?.dispose({preserveGeometry});zoneCursor=null;
      // A label change may invalidate charts while the reader remains in
      // this view. Keep only the neutral block geometry; remove every old
      // sample immediately. Ordinary route disposal does not reserve space.
      const reserves=new Map();
      if(preserveGeometry){
        for(const item of items){
          if(!item.chart.isConnected||!item.chart.querySelector('svg'))continue;
          for(const node of [item.chart,item.target]){
            if(reserves.has(node))continue;
            const rect=node.getBoundingClientRect(),style=doc.defaultView.getComputedStyle(node);
            let height=rect.height;
            if(style.boxSizing!=='border-box')for(const prop of ['paddingTop','paddingBottom','borderTopWidth','borderBottomWidth'])height-=parseFloat(style[prop])||0;
            if(Number.isFinite(height)&&height>0&&height<=(node===item.chart?512:4096))reserves.set(node,height);
          }
        }
      }
      for(const [node,height] of reserves)node.style.minBlockSize=height+'px';
      for(const item of items)message(item,'Verlauf nicht bestätigt');
      if(this.inlineHistoryHydrator===hydrator)this.inlineHistoryHydrator=null;
    };
    return hydrator;
  }
  mountWorkspaceInlineHistory(anchor,values,items,seq){
    // The existing reference cards share one target and one bounded batch.
    if(!items.length||items.length>4)return;
    const hydrator=this.workspaceHistoryHydrator(anchor,seq);
    hydrator?.attachZoneCursor(values);
    for(const item of items)hydrator?.register({...item,target:values,cursorEligible:true});
  }
  mountWorkspaceSensorComparison(anchor,data,seq){
    const roster=psSensorComparisonRoster(data.sensors,data.label_membership);
    if(!roster||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')||this.ha.panelContract?.legacy===true)return;
    const counts=new Map();
    for(const row of roster.values())counts.set(row.kind,(counts.get(row.kind)??0)+1);
    if(![...counts.values()].some(total=>total>=2))return;
    const doc=this.ownerDocument,authority=this.brainOriginalAuthority(seq),connection=this.ha.connection,
      details=doc.createElement('details'),summary=doc.createElement('summary'),note=doc.createElement('p'),
      read=doc.createElement('button'),form=doc.createElement('div'),referenceLabel=doc.createElement('label'),
      reference=doc.createElement('select'),peerLabel=doc.createElement('label'),peer=doc.createElement('select'),
      compare=doc.createElement('button'),status=doc.createElement('p'),result=doc.createElement('div');
    details.className='ps-zone-context ps-sensor-comparison';details.dataset.psSensorComparison='';
    summary.textContent='Sensorwerte vergleichen';
    note.textContent='Wähle zwei Messfühler derselben Messgröße bewusst aus. Home Assistant prüft die gemeinsame registrierte Bereichszuordnung. Kein Kalibrierungs- oder Fehlernachweis.';
    read.type=compare.type='button';read.textContent='Sensoren auswählen';compare.textContent='Vergleichen';
    compare.dataset.psActionPrimary='';form.className='ps-settings-fields';form.hidden=true;
    referenceLabel.textContent='Referenz';peerLabel.textContent='Vergleichssensor';reference.setAttribute('aria-label','Referenz');peer.setAttribute('aria-label','Vergleichssensor');referenceLabel.append(reference);peerLabel.append(peer);
    form.append(referenceLabel,peerLabel,compare);status.setAttribute('role','status');result.hidden=true;
    details.append(summary,note,read,form,status,result);this.shadowRoot.append(details);
    let disposed=false,withdrawn=false,generation=0,selectionVersion=0,choices=new Map(),watch=null,inFlight=null,pendingPair=null,shown=null,expiry=null,choiceLease=null,choiceExpiry=null;
    const coarse=this.dataset.pilotAppShell!=='true';
    const localChoiceMarker=(row,witness)=>{
      const sample=this.ha.states?.[row.entity];
      return psSensorComparisonCorroborates(sample,witness,coarse)?psSensorComparisonStateMarker(this.ha.states,row,row.kind,false):null;
    };
    const scopeCurrent=()=>!disposed&&!withdrawn&&authority()&&details.isConnected&&this.anchor===anchor&&!this.room&&!this.nativeView&&this.ha.panelContract?.legacy!==true;
    const current=()=>scopeCurrent()&&details.open;
    const clearResult=()=>{clearTimeout(expiry);expiry=null;shown=null;result.hidden=true;result.replaceChildren();};
    const stopWatch=()=>{const prior=watch;watch=null;prior?.stop?.();};
    const consumeChoices=()=>{clearTimeout(choiceExpiry);choiceExpiry=null;choiceLease=null;choices.clear();reference.replaceChildren();peer.replaceChildren();form.hidden=true;};
    const clearChoices=()=>{generation++;selectionVersion++;consumeChoices();clearResult();stopWatch();};
    const controls=()=>{
      const active=current(),ref=choices.get(reference.value),other=choices.get(peer.value);
      read.disabled=!active;
      read.setAttribute('aria-disabled',String(!active||inFlight!==null));
      reference.disabled=!active||choices.size===0;
      peer.disabled=!active||!ref;
      const cannotCompare=!active||!choiceLease||!ref||!other||ref.entity===other.entity||ref.kind!==other.kind;
      compare.disabled=cannotCompare;compare.setAttribute('aria-disabled',String(cannotCompare||inFlight!==null));
    };
    const withdraw=()=>{
      if(disposed||withdrawn)return;withdrawn=true;clearChoices();
      status.textContent='Zuordnung nicht mehr bestätigt. Öffne die Zone bei Bedarf erneut.';controls();
    };
    const hidden=()=>{if(doc.hidden||doc.visibilityState==='hidden')withdraw();};
    const sync=()=>{
      if(disposed||withdrawn)return;
      if(!scopeCurrent()){withdraw();return;}
      if(choiceLease){
        if(performance.now()>=choiceLease.until){clearChoices();status.textContent='Sensorauswahl abgelaufen. Sensoren bei Bedarf erneut auswählen.';controls();return;}
        for(const [entity,marker] of choiceLease.markers){
          if(localChoiceMarker(choices.get(entity),choiceLease.rows.get(entity))!==marker)choiceLease.changed.add(entity);
        }
      }
      if(pendingPair){
        const {ref,other,markers}=pendingPair;
        if(psSensorComparisonStateMarker(this.ha.states,ref,ref.kind,false)!==markers[0]||
           psSensorComparisonStateMarker(this.ha.states,other,other.kind,false)!==markers[1])pendingPair.changed=true;
      }
      if(shown){
        const {report,witness,markers,until}=shown;
        if(!details.open||performance.now()>=until||
           psSensorComparisonStateMarker(this.ha.states,report.reference,report.kind,true,witness.reference,coarse)!==markers[0]||
           psSensorComparisonStateMarker(this.ha.states,report.peer,report.kind,true,witness.peer,coarse)!==markers[1]){
          clearResult();stopWatch();status.textContent='Die Zustandsmeldung ist nicht mehr aktuell. Sensoren bei Bedarf erneut auswählen.';
        }
      }
    };
    const dispose=()=>{
      if(disposed)return;disposed=true;clearChoices();controls();status.textContent='';doc.removeEventListener('visibilitychange',hidden);
      connection?.removeEventListener?.('disconnected',withdraw);
      if(this.disposeSensorComparison===dispose){this.disposeSensorComparison=null;this.syncSensorComparison=null;}
    };
    this.disposeSensorComparison=dispose;this.syncSensorComparison=sync;
    doc.addEventListener('visibilitychange',hidden);connection?.addEventListener?.('disconnected',withdraw);
    details.addEventListener('toggle',()=>{
      if(!details.open){clearChoices();status.textContent='';}
      if(!scopeCurrent())withdraw();controls();
    });
    const addOptions=(select,placeholder,items)=>{
      select.replaceChildren();const blank=doc.createElement('option');blank.value='';blank.textContent=placeholder;select.append(blank);
      const rows=[...items],names=new Map();
      for(const row of rows)names.set(row.name,(names.get(row.name)??0)+1);
      for(const row of rows){const option=doc.createElement('option');option.value=row.entity;option.textContent=row.name+' ('+row.unit+')'+(names.get(row.name)>1?' · '+row.entity:'');select.append(option);}
    };
    const populate=()=>{
      addOptions(reference,'Referenz auswählen',choices.values());
      addOptions(peer,'Vergleichssensor auswählen',[]);form.hidden=choices.size===0;controls();
    };
    reference.addEventListener('change',()=>{
      selectionVersion++;clearResult();const ref=choices.get(reference.value);
      addOptions(peer,'Vergleichssensor auswählen',[...choices.values()].filter(row=>ref&&row.kind===ref.kind&&row.entity!==ref.entity));
      status.textContent='';controls();
    });
    peer.addEventListener('change',()=>{selectionVersion++;clearResult();status.textContent='';controls();});
    read.onclick=async()=>{
      if(!current()||inFlight!==null)return;
      const focus=details.getRootNode()?.activeElement===read;
      clearChoices();const ticket=++generation;inFlight=ticket;controls();status.textContent='Lesbare Sensorzuordnung wird geprüft …';
      try{
        watch=this.scopedCameraAdapter(()=>false,()=>ticket).watch(withdraw);
        if(await watch.ready!==true||!current()||generation!==ticket)throw Error('scope');
        const started=performance.now(),raw=await this.call('workspace',{anchor,sensor_comparison_choices:true,sensor_comparison_choices_witness:true});
        if(!current()||generation!==ticket)return;
        const checked=raw&&Object.hasOwn(raw,'sensor_comparison_choices')?psSensorComparisonChoices(raw.sensor_comparison_choices,roster):null;
        if(!checked)throw Error('response');
        if(!checked.size&&Object.keys(raw).length===1){clearChoices();status.textContent='Keine Vergleichspaare im bestätigten Umfang.';return;}
        const lease=Object.keys(raw).length===2?psSensorComparisonChoiceLease(raw.sensor_comparison_choices_witness,checked):null;
        if(!lease||performance.now()>=started+60000)throw Error('lease');
        choices=checked;const markers=new Map();
        for(const [entity,row] of choices)markers.set(entity,localChoiceMarker(row,lease.rows.get(entity)));
        choiceLease={...lease,markers,changed:new Set(),until:started+60000};
        const activeLease=choiceLease,expire=()=>{
          if(choiceLease!==activeLease)return;
          const remaining=activeLease.until-performance.now();
          if(remaining>0){choiceExpiry=setTimeout(expire,Math.ceil(remaining));return;}
          sync();
        };choiceExpiry=setTimeout(expire,Math.ceil(activeLease.until-performance.now()));
        populate();status.textContent='Wähle beide Sensoren selbst aus.'+(lease.truncated?' Nur '+choices.size+' Sensoren bestätigt, weitere nicht geladen.':'');
        if(focus&&choices.size&&details.getRootNode()?.activeElement===read)reference.focus({preventScroll:true});
      }catch{
        if(current()&&generation===ticket){clearChoices();status.textContent='Sensorzuordnung nicht bestätigt. Keine automatische Wiederholung.';}
      }finally{if(inFlight===ticket)inFlight=null;controls();}
    };
    const formatter=new Intl.NumberFormat('de-DE',{maximumSignificantDigits:6}),signed=new Intl.NumberFormat('de-DE',{maximumSignificantDigits:6,signDisplay:'exceptZero'});
    function drawReport(report,ref,other){
      const values=doc.createElement('dl'),heading=doc.createElement('h3'),basis=doc.createElement('p');
      values.className='metric-grid';heading.textContent='Bestätigte Momentaufnahme der HA-Meldungen';heading.tabIndex=-1;
      for(const [label,reading,choice] of [['Referenz',report.reference,ref],['Vergleichssensor',report.peer,other]]){
        const card=doc.createElement('div'),dt=doc.createElement('dt'),dd=doc.createElement('dd'),time=doc.createElement('time'),stamp=doc.createElement('dd');
        dt.textContent=label+': '+choice.name;dd.textContent=formatter.format(reading.value)+' '+reading.unit;
        time.dateTime=reading.last_reported;time.textContent=new Date(reading.last_reported).toLocaleString('de-DE');stamp.append('HA-Meldung: ',time);
        card.append(dt,dd,stamp);values.append(card);
      }
      const delta=doc.createElement('div'),dt=doc.createElement('dt'),dd=doc.createElement('dd');
      dt.textContent='Differenz Vergleich − Referenz';dd.textContent=signed.format(report.difference_peer_minus_reference)+' '+(report.comparison_unit==='%'?'Prozentpunkte':report.comparison_unit);
      delta.append(dt,dd);values.append(delta);
      basis.textContent='Gleicher registrierter Bereich · Abstand der HA-Meldungen: '+formatter.format(report.report_skew_seconds)+' s. Zustandsmeldungen bei diesem Abruf, keine physikalische Gleichort- oder Genauigkeitsbestätigung. Keine Qualitätsbewertung.';
      result.replaceChildren(heading,values,basis);result.hidden=false;return heading;
    }
    compare.onclick=async()=>{
      const ref=choices.get(reference.value),other=choices.get(peer.value),lease=choiceLease;
      if(!current()||inFlight!==null||!lease||!ref||!other||ref.entity===other.entity||ref.kind!==other.kind)return;
      const focus=details.getRootNode()?.activeElement===compare;
      clearResult();
      const choiceWitnesses=[lease.rows.get(ref.entity),lease.rows.get(other.entity)];
      const markers=[localChoiceMarker(ref,choiceWitnesses[0]),localChoiceMarker(other,choiceWitnesses[1])];
      // The form is one-use even for a rejected or expired selected pair.
      consumeChoices();
      if(focus)read.focus({preventScroll:true});
      if(performance.now()>=lease.until||markers.some((marker,index)=>marker===null||marker!==lease.markers.get(index?other.entity:ref.entity))||
         lease.changed.has(ref.entity)||lease.changed.has(other.entity)){
        stopWatch();controls();status.textContent='Aktuelle Sensorzustände nicht bestätigt. Sensoren bei Bedarf erneut auswählen.';return;
      }
      const ticket=++generation,selection=selectionVersion,pair={ref,other,markers,changed:false};pendingPair=pair;inFlight=ticket;controls();
      status.textContent='Die zwei aktuellen HA-Meldungen werden verglichen …';
      try{
        const raw=await this.call('workspace',{anchor,sensor_comparison:{reference:{entity:ref.entity,proof:ref.proof},peer:{entity:other.entity,proof:other.proof}},sensor_comparison_witness:true,sensor_comparison_lease:lease.lease});
        if(!current()||generation!==ticket||selectionVersion!==selection)return;
        const report=raw&&Object.keys(raw).length===2&&Object.hasOwn(raw,'sensor_comparison')&&Object.hasOwn(raw,'sensor_comparison_witness')?
          psSensorComparisonReport(raw.sensor_comparison,ref,other):null;
        const witness=psSensorComparisonWitness(raw?.sensor_comparison_witness,report);
        if(!report||!witness||!psSensorComparisonWitnessMatches(choiceWitnesses[0],witness.reference)||
           !psSensorComparisonWitnessMatches(choiceWitnesses[1],witness.peer))throw Error('unavailable');
        const received=[psSensorComparisonStateMarker(this.ha.states,report.reference,report.kind,true,witness.reference,coarse),psSensorComparisonStateMarker(this.ha.states,report.peer,report.kind,true,witness.peer,coarse)];
        if(performance.now()>=lease.until||pair.changed||received.some((marker,index)=>marker===null||marker!==markers[index])){
          stopWatch();status.textContent='Die Zustandsmeldung hat sich während des Abrufs geändert oder ist nicht bestätigt. Sensoren bei Bedarf erneut auswählen.';return;
        }
        shown={report,witness,markers,until:performance.now()+30000};
        const heading=drawReport(report,ref,other);
        status.textContent='Server-Momentaufnahme geprüft, keine dauerhaft aktuelle Anzeige. Bei beobachteter Änderung oder nach 30 Sekunden wird sie zurückgezogen.';
        const renderedLease=shown,expire=()=>{
          if(shown!==renderedLease)return;
          const remaining=renderedLease.until-performance.now();
          if(remaining>0){expiry=setTimeout(expire,Math.ceil(remaining));return;}
          sync();
        };expiry=setTimeout(expire,30000);
        if(focus&&details.getRootNode()?.activeElement===read)heading.focus({preventScroll:true});
      }catch{
        if(current()&&generation===ticket&&selectionVersion===selection){
          clearChoices();status.textContent='Keine eindeutig bestätigte Vergleichsmeldung. Sensoren bei Bedarf erneut auswählen.';
        }
      }finally{if(pendingPair===pair)pendingPair=null;if(inFlight===ticket)inFlight=null;controls();}
    };
    controls();
  }
  captureAppHousePresence(seq){
    // Only the optional live aggregate needs a continuous owner-roster
    // witness. The normal authorized workspace listing and zone cards remain
    // available when the App registry watch cannot be established.
    const ha=this.ha,authority=this.workspaceHistoryAuthority(seq),connection=authority.connection,
      actor=ha?.user?.id,doc=this.ownerDocument,registry=ha?.entities,pageWindow=doc.defaultView;
    let closed=false,primed=false,taken=false,watch=null,callback=null,timer=null,settle;
    const base=()=>!closed&&authority.current()&&!this.anchor&&!this.nativeView&&
      this.ha?.user?.id===actor&&!!actor&&this.ha.user?.is_admin===true&&this.ha.entities===registry&&
      this.ha.panelContract?.mode==='native'&&this.ha.panelContract.legacy!==true&&!doc.hidden&&doc.visibilityState!=='hidden';
    if(this.dataset?.pilotAppShell!=='true'||!base()||typeof ha.watchNativeBrainScope!=='function')return null;
    const ready=new Promise(resolve=>{settle=resolve;});
    const finish=value=>{clearTimeout(timer);settle(value);};
    const dispose=()=>{
      if(closed)return;closed=true;finish(false);
      const old=watch;watch=null;try{old?.stop();}catch{}
      connection.removeEventListener?.('disconnected',dispose);doc.removeEventListener('visibilitychange',sync);pageWindow?.removeEventListener('pagehide',dispose);
      if(this.pendingHousePresence===scope)this.pendingHousePresence=null;
      if(this.mountedHousePresence===scope)this.mountedHousePresence=null;
      const mounted=callback;callback=null;try{mounted?.();}catch{}
    };
    const current=()=>{try{return base()&&primed&&watch?.current?.()===true;}catch{return false;}};
    const sync=()=>{if(!base()||primed&&!current())dispose();};
    const scope={ready,current,sync,dispose,taken:()=>taken,take:mounted=>{
      if(taken||!current()||typeof mounted!=='function'){dispose();return false;}
      taken=true;callback=mounted;this.mountedHousePresence=scope;return true;
    }};
    this.pendingHousePresence=scope;
    connection.addEventListener?.('disconnected',dispose);doc.addEventListener('visibilitychange',sync);pageWindow?.addEventListener('pagehide',dispose);
    timer=setTimeout(dispose,2500);
    try{
      const handle=ha.watchNativeBrainScope(dispose);watch=handle;
      if(closed){handle?.stop();return scope;}
      void Promise.resolve(handle?.ready).then(ok=>{
        if(closed)return;
        if(ok!==true){dispose();return;}
        primed=true;if(!current()){dispose();return;}finish(true);
      },dispose);
    }catch{dispose();}
    return scope;
  }
  withdrawHousePresence(){this.pendingHousePresence?.dispose();this.mountedHousePresence?.dispose();}
  captureAppWorkspaceStateScope(anchor,seq,requestScope,feature){
    // App intentionally has no HA frontend registry map. Use the existing
    // own authenticated socket's shared registry-event witness BEFORE the
    // ordinary workspace read; never invent or borrow a registry projection.
    const ha=this.ha,connection=ha?.connection,actor=ha?.user?.id,doc=this.ownerDocument;
    const departure=feature==='departure',health=feature==='health',displayScoped=departure||health,ruleView=departure&&this.nativeView==='rules',section=this.nativeSection;
    const pageWindow=departure?doc.defaultView:null;
    const displayRegistry=displayScoped?ha?.entities:null,displayMarker=row=>JSON.stringify([row?.entity_id,row?.id,row?.registry_id,row?.labels,row?.area_id,row?.device_id,row?.platform,row?.hidden,row?.hidden_by,row?.disabled,row?.disabled_by]);
    const admittedId=id=>typeof id==='string'&&(health?(id===anchor||/^(?:sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(id)):departure?(id===anchor||/^(?:scene|light|switch)\.[a-z0-9_]{1,128}$/.test(id)):feature==='schedule'?/^schedule\.[a-z0-9_]{1,128}$/.test(id):/^(?:sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(id));
    const stateMarker=row=>JSON.stringify([row?.entity_id,row?.state,row?.attributes?.next_event,row?.attributes?.restored,
      row?.attributes?.assumed_state,row?.last_changed,row?.last_updated,row?.last_reported,row?.context?.id,
      ...(feature==='report'?[row?.attributes?.unit_of_measurement,row?.attributes?.device_class]:departure?[row?.attributes?.device_class,row?.attributes?.entity_id,row?.attributes?.group,row?.attributes?.is_hue_group]:[])]);
    const snapshot=()=>{
      if(health){
        // Missing/changed live State is a health result, never membership
        // withdrawal. If the App exposes registry rows, retain only their
        // exact pre-read identities; the usual absent-map App has none.
        const rows=new Map();if(displayRegistry==null)return rows;
        if(typeof displayRegistry!=='object'||Array.isArray(displayRegistry))return null;
        const keys=Object.keys(displayRegistry);if(keys.length>8192)return null;
        for(const id of keys){if(!admittedId(id))continue;const display=displayRegistry[id];if(display?.entity_id===id)rows.set(id,{display,displayMarker:displayMarker(display)});}
        return rows;
      }
      const states=ha?.states;
      if(!states||typeof states!=='object'||Array.isArray(states))return null;
      const keys=Object.keys(states);if(keys.length>8192)return null;
      const entries=new Map();
      for(const id of keys){
        if(!admittedId(id)||feature==='report'&&id===anchor)continue;
        if(entries.size>=(feature==='schedule'?256:8192))return null;
        const sample=states[id];
        if(sample?.entity_id!==id)continue;
        const display=displayRegistry?.[id];if(departure&&displayRegistry!=null&&display?.entity_id!==id)continue;
        entries.set(id,{sample,marker:stateMarker(sample),...(departure&&displayRegistry!=null?{display,displayMarker:displayMarker(display)}:{})});
      }
      return entries.size?entries:null;
    };
    let closed=false,primed=false,taken=false,watch=null,entries=new Map(),healthAdmitted=null,callback=null,timer=null,settle;
    const disposalCallbacks=new Set();
    const onDispose=callback=>{if(closed){callback();return ()=>{};}disposalCallbacks.add(callback);return ()=>disposalCallbacks.delete(callback);};
    const base=()=>!closed&&requestScope.current()&&this.isConnected&&this.seq===seq&&(ruleView?this.nativeView==='rules'&&this.rulesAnchor===anchor&&this.nativeSection===section:this.anchor===anchor&&!this.room&&!this.nativeView)&&!this.offline&&
      this.ha===ha&&(!displayScoped||ha.entities===displayRegistry)&&!!actor&&ha.user?.id===actor&&ha.user?.is_admin===true&&ha.connection===connection&&connection?.connected===true&&
      ha.panelContract?.mode==='native'&&ha.panelContract.legacy!==true&&!doc.hidden&&doc.visibilityState!=='hidden';
    const watchFeature=departure?ha.watchDepartureScope:ha.watchNativeBrainScope;
    if(!base()||typeof watchFeature!=='function'||!snapshot())return null;
    const ready=new Promise(resolve=>{settle=resolve;});
    const finish=value=>{clearTimeout(timer);settle(value);};
    const dispose=()=>{
      if(closed)return;closed=true;entries.clear();healthAdmitted=null;finish(false);
      const old=watch;watch=null;try{old?.stop();}catch{}
      connection.removeEventListener?.('disconnected',dispose);doc.removeEventListener('visibilitychange',visibility);pageWindow?.removeEventListener('pagehide',dispose);
      const mounted=callback;callback=null;
      try{mounted?.();}
      finally{for(const listener of disposalCallbacks)try{listener();}catch{}disposalCallbacks.clear();}
    };
    const visibility=()=>{if(doc.hidden||doc.visibilityState==='hidden')dispose();};
    const live=()=>base()&&primed&&watch?.current?.()===true;
    // Departure leaves have a registry/membership witness independent of
    // power state. The backend HMAC binds leaf identity, then the explicit
    // discovery/coverage operations capture their current State separately.
    // Do not permanently disqualify an eligible leaf merely for reporting
    // a new state before the next deliberate operation.
    const registryCurrent=id=>{
      if(!live()){if(primed||!base())dispose();return false;}
      if(health&&displayRegistry==null)return admittedId(id)&&(!healthAdmitted||healthAdmitted.has(id));
      const entry=entries.get(id);
      if(!entry||displayScoped&&displayRegistry!=null&&(displayRegistry[id]!==entry.display||displayMarker(displayRegistry[id])!==entry.displayMarker)){entries.delete(id);return false;}
      return true;
    };
    const current=id=>{
      if(!registryCurrent(id))return false;if(health)return true;
      const entry=entries.get(id),sample=ha.states?.[id];
      if(sample!==entry.sample||stateMarker(sample)!==entry.marker){entries.delete(id);return false;}
      return true;
    };
    const departureLeaf=id=>departure&&/^(?:light|switch)\./.test(id);
    const sync=()=>{
      if(!base()||primed&&watch?.current?.()!==true){dispose();return;}
      if(primed)for(const id of entries.keys())(health||departureLeaf(id)?registryCurrent:current)(id);
    };
    connection.addEventListener?.('disconnected',dispose);doc.addEventListener('visibilitychange',visibility);
    // The existing departure witness can also authorize an ordinary saved
    // scene comparison. A visible pagehide must retire it, even if a cached
    // document later resumes without delivering visibilitychange.
    pageWindow?.addEventListener('pagehide',dispose);
    timer=setTimeout(dispose,2500);
    try{
      const handle=watchFeature.call(ha,dispose);watch=handle;
      if(closed){handle?.stop();return {kind:'app',feature,ready,current,registryCurrent,active:live,sync,dispose,onDispose,taken:()=>false,take:()=>false};}
      void Promise.resolve(handle?.ready).then(ok=>{
        if(closed)return;
        if(ok!==true||!base()||handle?.current?.()!==true){dispose();return;}
        const samples=snapshot();
        if(!samples){dispose();return;}
        entries=samples;primed=true;finish(true);
      },dispose);
    }catch{dispose();}
    return {kind:'app',feature,ready,current,registryCurrent,active:live,sync,dispose,onDispose,taken:()=>taken,take:(mounted,admitted=null)=>{
      if(taken||!live()||typeof mounted!=='function'){dispose();return false;}
      if(health&&admitted)healthAdmitted=new Set(admitted);
      if(admitted)for(const id of entries.keys())if(!admitted.has(id))entries.delete(id);
      taken=true;callback=mounted;return true;
    }};
  }
  withdrawScheduleWindows(){
    this.pendingScheduleWindows?.dispose?.();this.disposeScheduleWindows?.();
  }
  withdrawSensorReportTimes(){this.pendingAppReportTimes?.dispose();this.disposeSensorReportTimes?.();}
  withdrawDepartureScope(){this.pendingDepartureScope?.dispose();this.mountedDepartureScope?.dispose();}
  withdrawSensorHealth(){this.pendingHealthScope?.dispose();this.mountedHealthScope?.dispose();}
  captureWorkspaceScheduleScope(anchor,requestScope){
    if(this.dataset?.pilotAppShell==='true')return this.captureAppWorkspaceStateScope(anchor,this.seq,requestScope,'schedule');
    const registry=requestScope.entities,owner=registry?.[anchor],entries=new Map();
    const registryMarker=row=>JSON.stringify([row?.entity_id,row?.id,row?.registry_id,row?.labels,row?.area_id,row?.device_id,
      row?.disabled,row?.disabled_by,row?.hidden,row?.hidden_by]);
    const stateMarker=row=>JSON.stringify([row?.entity_id,row?.state,row?.attributes?.next_event,row?.attributes?.restored,
      row?.attributes?.assumed_state,row?.last_changed,row?.last_updated,row?.last_reported,row?.context?.id]);
    const ownerMarker=registryMarker(owner);
    if(owner?.entity_id!==anchor||!Array.isArray(owner.labels)||!owner.labels.includes('habitus_zone')||!requestScope.current())return null;
    const tags=owner.labels.filter(tag=>tag!=='habitus_zone');
    for(const [id,row] of Object.entries(registry)){
      if(!id.startsWith('schedule.')||!Array.isArray(row?.labels)||!row.labels.some(tag=>tags.includes(tag)))continue;
      if(entries.size>=16)return null;
      const sample=this.ha.states?.[id];if(!sample)continue;
      entries.set(id,{row,sample,reg:registryMarker(row),state:stateMarker(sample)});
    }
    const current=id=>{
      const entry=entries.get(id),row=registry[id],state=this.ha.states?.[id];
      return !!entry&&requestScope.current()&&this.ha.entities===registry&&registry[anchor]===owner&&registryMarker(owner)===ownerMarker&&
        row===entry.row&&state===entry.sample&&registryMarker(row)===entry.reg&&stateMarker(state)===entry.state;
    };
    const sync=()=>{for(const id of entries.keys())if(!current(id))entries.delete(id);};
    return {current,sync};
  }
  mountWorkspaceScheduleWindows(anchor,data,seq,requestScope,container,before){
    const value=data?.schedule_windows,doc=this.ownerDocument,registry=requestScope.entities,
      app=this.dataset?.pilotAppShell==='true',appScope=app&&requestScope.schedule?.kind==='app';
    const hex=v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
    const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?\+00:00$/.test(v)?Date.parse(v):NaN;
    if(!value||value.schema!=='pilotsuite/zone-schedule-windows/1'||value.anchor!==anchor||!hex(value.owner_registry_id)||
      data.visual_id!=='registry:'+value.owner_registry_id||!Array.isArray(value.items)||!value.items.length||value.items.length>16||
      (app?!appScope:!registry)||!requestScope.schedule||!requestScope.current()||this.room||doc.hidden)return null;
    const evaluated=stamp(value.evaluated_at),age=Date.now()-evaluated;
    const conservativeAge=Math.max(0,age)+2000;
    if(!Number.isFinite(age)||age < -2000||age>5000)return null;
    if(app){
      const membership=data?.label_membership,identities=new Set([value.owner_registry_id]),entities=new Set();
      if(Object.keys(value).length!==5||membership?.truncated!==false||
        !Array.isArray(membership.items)||membership.items.length>512)return null;
      for(const row of value.items){
        if(!row||Object.keys(row).length!==9||!/^schedule\.[a-z0-9_]{1,128}$/.test(row.entity)||
          !hex(row.registry_id)||identities.has(row.registry_id)||entities.has(row.entity)||
          typeof row.tag!=='string'||!row.tag||row.tag==='habitus_zone')return null;
        const matches=membership.items.filter(item=>item?.entity===row.entity);
        if(matches.length!==1||matches[0].relation!=='assignment'||!Array.isArray(matches[0].label_ids)||
          matches[0].label_ids.length!==1||matches[0].label_ids[0]!==row.tag)return null;
        identities.add(row.registry_id);entities.add(row.entity);
      }
    }
    const ids=new Set(),nodes=new Map(),connection=this.ha.connection,actor=this.ha.user?.id,admin=this.ha.user?.is_admin;
    const registryRow=(entity,id,tag,owner=false)=>{
      const row=registry[entity];
      return row?.entity_id===entity&&!row.disabled_by&&!row.hidden_by&&row.disabled!==true&&row.hidden!==true&&
        ['id','registry_id'].every(key=>!Object.hasOwn(row,key)||row[key]===id)&&
        (!Array.isArray(row.labels)||(row.labels.includes(tag)&&(!owner||row.labels.includes('habitus_zone'))));
    };
    const source=row=>{
      const sample=this.ha.states?.[row.entity],attrs=sample?.attributes;
      if(!requestScope.schedule.current(row.entity)||!sample||sample.entity_id!==row.entity||sample.state!==row.state||!attrs||
        !Object.hasOwn(attrs,'next_event')||['restored','assumed_state'].some(key=>Object.hasOwn(attrs,key)&&attrs[key]!==false))return null;
      const observed=attrs.next_event===null?null:typeof attrs.next_event==='string'?Date.parse(attrs.next_event):NaN;
      if(observed!==(row.stock_boundary===null?null:stamp(row.stock_boundary)))return null;
      if(!app&&(!registryRow(anchor,value.owner_registry_id,row.tag,true)||!registryRow(row.entity,row.registry_id,row.tag)))return null;
      return sample;
    };
    const section=doc.createElement('section'),heading=doc.createElement('h3');
    section.dataset.psZoneScheduleWindows='';heading.textContent='Zonen-Zeitfenster';section.append(heading);
    for(const row of value.items){
      if(!row||!/^schedule\.[a-z0-9_]{1,128}$/.test(row.entity)||ids.has(row.entity)||!hex(row.registry_id)||
        typeof row.name!=='string'||!row.name.trim()||typeof row.tag!=='string'||!row.tag||
        !['on','off'].includes(row.state))continue;
      const cutoff=stamp(row.valid_until),change=stamp(row.next_change),boundary=stamp(row.stock_boundary);
      if(!Number.isFinite(cutoff)||cutoff<=evaluated+conservativeAge||cutoff>evaluated+300000)continue;
      const empty=row.next_change===null&&row.next_state===null&&row.stock_boundary===null&&row.state==='off';
      if(!empty&&(!Number.isFinite(change)||!Number.isFinite(boundary)||change<boundary||boundary<cutoff||
        change>evaluated+7*86400000||row.next_state!==(row.state==='on'?'off':'on')))continue;
      const sample=source(row);if(!sample)continue;
      ids.add(row.entity);
      const node=doc.createElement('p');node.textContent=row.name+' · '+(row.state==='on'?'Ein':'Aus')+' · ';
      if(empty)node.append('Beim Abruf kein Zeitfenster eingerichtet');
      else{
        const time=doc.createElement('time');time.dateTime=row.next_change;
        time.textContent=new Date(change).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'});
        node.append('Nächster geplanter Wechsel: '+(row.next_state==='on'?'Ein':'Aus')+' · ',time);
      }
      section.append(node);nodes.set(row.entity,{node,row,sample,deadline:performance.now()+cutoff-evaluated-conservativeAge});
    }
    if(!nodes.size)return null;
    const note=doc.createElement('small');note.textContent='Zeitplan beim Abruf · Browser-Ortszeit · keine Ausführungsbestätigung';section.append(note);
    let timer=null,closed=false;
    const current=()=>!closed&&requestScope.current()&&this.seq===seq&&this.anchor===anchor&&!this.room&&!this.nativeView&&
      !doc.hidden&&this.ha.connection===connection&&this.ha.user?.id===actor&&this.ha.user?.is_admin===admin;
    const dispose=()=>{if(closed)return;closed=true;clearTimeout(timer);connection?.removeEventListener?.('disconnected',dispose);
      doc.removeEventListener('visibilitychange',sync);section.remove();nodes.clear();if(app)requestScope.schedule.dispose();
      if(this.disposeScheduleWindows===dispose){this.disposeScheduleWindows=null;this.syncScheduleWindows=null;}};
    const sync=()=>{
      if(!current()||!section.isConnected){dispose();return;}
      clearTimeout(timer);
      for(const [id,item] of nodes)if(performance.now()>=item.deadline||source(item.row)!==item.sample){item.node.remove();nodes.delete(id);}
      if(!nodes.size){dispose();return;}
      timer=setTimeout(sync,Math.max(1,Math.min(...Array.from(nodes.values(),item=>item.deadline-performance.now()))));
    };
    this.disposeScheduleWindows?.();
    if(app&&!requestScope.schedule.take(dispose)){dispose();return null;}
    this.disposeScheduleWindows=dispose;this.syncScheduleWindows=sync;
    container.insertBefore(section,before);connection?.addEventListener?.('disconnected',dispose);doc.addEventListener('visibilitychange',sync);sync();
    return section;
  }
  mountWorkspaceReportTimes(anchor,data,seq,requestScope,removeVisibility){
    const app=this.dataset?.pilotAppShell==='true',appScope=app?requestScope.appReport:null;
    if(app&&appScope?.active()!==true)return null;
    const checked=psZoneSensorReportTimes(data,anchor,requestScope.entities,appScope),doc=this.ownerDocument;
    if(!checked?.items.size||!requestScope.current())return null;
    const nodes=new Set();let disposed=false,withdrawOrder=null;
    const current=()=>!disposed&&(!app||appScope.active())&&requestScope.current()&&this.anchor===anchor&&!this.room&&!this.nativeView&&!doc.hidden&&doc.visibilityState!=='hidden';
    const sampleMarker=(row)=>{
      const sample=this.workspaceSensorSample(this.ha.states,row.entity),attrs=sample?.attributes;
      if(!sample)return row.state_status==='unknown'?{sample:null,marker:'unknown'}:null;
      const unknown=!attrs||attrs.restored||attrs.assumed_state||typeof sample.state!=='string'||!sample.state.trim()||sample.state==='unknown';
      const status=unknown?'unknown':sample.state==='unavailable'?'unavailable':'reported';
      if(status!==row.state_status||status!=='unknown'&&(sample.state.slice(0,96)!==row.source.state||(attrs.unit_of_measurement??'')!==(row.source.unit??'')))return null;
      if(app&&status!=='unknown'){
        for(const key of ['last_changed','last_updated'])if(row[key]!==null){
          const actual=psSensorReportInstant(sample[key]),expected=psSensorReportInstant(row[key]);
          if(!actual||!expected||psSensorInstantOrder(actual,expected)!==0)return null;
        }
        if(row.last_reported!==null&&Object.hasOwn(sample,'last_reported')){
          const actual=psSensorReportInstant(sample.last_reported),expected=psSensorReportInstant(row.last_reported);
          if(!actual||!expected||psSensorInstantOrder(actual,expected)>0)return null;
        }
      }
      return {sample,marker:JSON.stringify([sample.entity_id,sample.state,attrs?.unit_of_measurement,attrs?.device_class,attrs?.restored,attrs?.assumed_state,
        sample.last_changed,sample.last_updated,sample.last_reported,sample.context?.id])};
    };
    const exactRegistry=(row)=>checked.registryRow(anchor,checked.owner,row.tag,true)&&checked.registryRow(row.entity,row.registry_id,row.tag);
    const dispose=()=>{
      if(disposed)return;disposed=true;withdrawOrder?.();withdrawOrder=null;for(const entry of nodes)entry.node.remove();nodes.clear();checked.items.clear();removeVisibility();appScope?.dispose();
      if(this.disposeSensorReportTimes===dispose){this.disposeSensorReportTimes=null;this.syncSensorReportTimes=null;}
    };
    const sync=()=>{
      if(!current()){dispose();return;}
      for(const entry of nodes){
        const next=sampleMarker(entry.row);
        if(!next||next.sample!==entry.initial.sample||next.marker!==entry.initial.marker||!exactRegistry(entry.row)){
          entry.node.remove();nodes.delete(entry);withdrawOrder?.();withdrawOrder=null;
        }
      }
      if(!nodes.size)dispose();
    };
    if(app&&!appScope.take(dispose,checked.items)){dispose();return null;}
    this.disposeSensorReportTimes=dispose;this.syncSensorReportTimes=sync;
    const append=(card,row,{reference=false}={})=>{
      const proof=checked.items.get(row.entity);
      if(!proof||!current()||!exactRegistry(proof)||row.unit!==proof.source.unit)return;
      if(reference&&(!Number.isFinite(row.value)||Number(proof.source.state)!==row.value||proof.state_status!=='reported'))return;
      if(!reference&&row.state!==proof.source.state)return;
      const initial=sampleMarker(proof);if(!initial)return;
      const node=doc.createElement('dd'),details=doc.createElement('details'),summary=doc.createElement('summary'),status=doc.createElement('p'),list=doc.createElement('dl'),note=doc.createElement('p');
      node.dataset.psSensorReportTimes='';node.className='ps-sensor-report-times';summary.textContent='HA-Meldestand beim Abruf';
      status.textContent=({observed:'Zeitpunkte belegt',partial:'Teilweise belegt',unknown:'Nicht bestätigt'})[proof.time_status]+
        (proof.state_status==='unavailable'?' · Zustand nicht verfügbar beim Abruf':proof.state_status==='unknown'?' · Zustand unbekannt':'');
      const add=(label,value)=>{
        const dt=doc.createElement('dt'),dd=doc.createElement('dd');dt.textContent=label;
        if(value){const time=doc.createElement('time');time.dateTime=value;time.textContent=value.replace('T',' ').replace('+00:00',' UTC');dd.append(time);}
        else dd.textContent='Nicht bestätigt';
        list.append(dt,dd);
      };
      add('Abruf',checked.evaluated_at);add('Letzte HA-Meldung',proof.last_reported);add('Letzte Datenaktualisierung',proof.last_updated);add('Letzter Zustandswechsel',proof.last_changed);
      note.textContent='Zeitpunkte aus Home Assistant, kein Nachweis einer physischen Messung.'+(checked.coverage==='partial_authorized_roster'?' Nur ein bestätigter Teil der zugeordneten Sensoren ist enthalten.':'');
      details.append(summary,status,list,note);node.append(details);card.append(node);nodes.add({node,row:proof,initial});
    };
    return {append,dispose,finish(){if(!nodes.size)dispose();},current,
      onOrderWithdraw(callback){if(current())withdrawOrder=callback;else callback();}};
  }
  mountWorkspaceSensors(rows,{anchor,room,additional,truncated,reportTimes=null}){
    const detail=document.createElement('details'), summary=document.createElement('summary'),
      list=document.createElement('dl');
    detail.className='ps-workspace-sensors';
    summary.textContent=additional?'Weitere Sensorwerte':'Alle Sensorwerte';
    detail.append(summary);
    if(truncated){
      const note=document.createElement('p');note.textContent='Zu viele zugeordnete Sensoren für eine vollständige Anzeige.';
      detail.append(note);
    }
    const items=[],charts=[],nativeDetails=[];
    const seq=this.seq;
    for(const row of rows){
      const item=document.createElement('div'), label=document.createElement('dt'),value=document.createElement('dd');
      const glyph=psZoneGlyph();label.textContent=row.name;label.prepend(glyph);this.mountWorkspaceReading(value,row,{glyphNode:glyph});item.append(label,value);
      const link=this.workspaceHistoryButton(anchor,room,row);
      const action=document.createElement('dd'),details=document.createElement('button');
      action.className='ps-sensor-history-action';
      details.type='button';details.textContent='Details';details.className='ps-native-entity-details';
      details.setAttribute('aria-label','Home-Assistant-Details: '+row.name);
      const actor=this.ha.user?.id,connection=this.ha.connection,seq=this.seq;
      const nativeAuthority=this.dataset?.pilotAppShell!=='true'?this.brainOriginalAuthority(seq):null;
      let retired=false;
      const retire=()=>{retired=true;details.disabled=true;details.title='Zonenzuordnung nicht mehr bestätigt. Öffne die Zone erneut.';};
      const nativeCurrent=()=>{if(nativeAuthority&&!retired&&!nativeAuthority())retire();return !retired;};
      if(nativeAuthority){details.syncNativeSensorOriginalScope=nativeCurrent;details.retireNativeSensorOriginalScope=retire;nativeDetails.push(details);}
      if(this.dataset?.pilotAppShell==='true'){details.disabled=this.ha.panelContract?.legacy===true||typeof this.ha.verifyZoneDetails!=='function';details.textContent=details.disabled?'Originaldialog hier nicht verfügbar':'Details in PilotSuite';if(!details.disabled)details.setAttribute('aria-label','Details in PilotSuite: '+row.name);details.setAttribute('aria-description',details.textContent);}
      details.onclick=()=>{
        const current=()=>this.seq===seq&&actor&&this.ha.user?.id===actor&&this.ha.connection===connection&&connection?.connected!==false&&
          this.anchor===anchor&&(this.room??null)===(room??null)&&details.isConnected&&nativeCurrent();
        if(!current())return;
        if(this.dataset?.pilotAppShell==='true'&&!details.disabled)this.openAppEntityDetails({anchor,entity:row.entity,origin:details,current:()=>!!current(),verify:req=>this.ha.verifyZoneDetails(req)});
        else this.openNativeEntity(row.entity,details);
      };
      action.append(details);item.append(action);
      if(link){item.dataset.historyAvailable='';action.append(link);}
      const descriptor=this.historyDescriptor(row);
      const numeric=typeof row.state==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(row.state.trim())&&Number.isFinite(Number(row.state));
      // A temporarily missing current measurement does not erase its real
      // prior Recorder samples. Keep current unknown/unavailable separate
      // from the history and retain the same exact unit/scope checks.
      const missingNumeric=descriptor&&!descriptor.binaryClass&&['unknown','unavailable'].includes(row.state);
      if(descriptor&&(numeric||missingNumeric||descriptor.binaryClass)){
        if(room)item.dataset.subroomHistory='';
        item.dataset.compactHistory='';
        const plot=document.createElement('dd'),chart=document.createElement('span'),caption=document.createElement('span');
        plot.className='ps-sensor-compact-history';
        chart.className='ps-sensor-compact-plot';chart.setAttribute('role','status');
        chart.setAttribute('aria-label','Letzte sechs Stunden · '+descriptor.name);
        chart.dataset.psSensorCompact=descriptor.entity;
        chart.textContent='Verlauf beim Anzeigen';
        caption.className='ps-inline-history-caption';caption.textContent='Letzte 6 Stunden · Details ›';
        link.classList.add('ps-sensor-inline-link');link.replaceChildren(chart,caption);
        plot.append(link);item.append(plot);
        charts.push({row:descriptor,chart,reading:value,target:item,detail});
      }
      reportTimes?.append(item,row);
      list.append(item);
      items.push({item,name:this.workspaceSearchKey(row.name)});
    }
    if(items.length>6){
      const search=document.createElement('div'), label=document.createElement('label'),
        input=document.createElement('input'), clear=document.createElement('button'), count=document.createElement('p');
      search.className='zone-rule-search ps-sensor-search';
      label.textContent='Sensorwerte suchen';
      Object.assign(input,{type:'search',autocomplete:'off',maxLength:96,placeholder:'Sensorname'});
      label.append(input);
      clear.type='button';clear.textContent='Suche leeren';
      count.setAttribute('role','status');
      search.append(label,clear,count);detail.append(search);
      const filter=()=>{
        const terms=this.workspaceSearchKey(input.value).trim().split(/\s+/).filter(Boolean);
        let matches=0;
        for(const row of items){row.item.hidden=terms.some(term=>!row.name.includes(term));if(!row.item.hidden)matches++;}
        this.inlineHistoryHydrator?.viewChanged();this.inlineHistoryHydrator?.schedule();
        clear.hidden=!input.value;
        count.textContent=!matches?'Keine passenden Sensorwerte.':matches+' von '+items.length+' Sensorwerten';
      };
      input.addEventListener('input',filter);
      clear.onclick=()=>{input.value='';filter();input.focus();};
      filter();
    }
    if(items.length)detail.append(list);
    detail.open=true;
    this.shadowRoot.append(detail);
    if(nativeDetails.length){
      this.disposeNativeSensorOriginalScope?.();
      const doc=this.ownerDocument,connection=this.ha.connection;
      const sync=()=>{for(const control of nativeDetails)control.syncNativeSensorOriginalScope?.();};
      const retire=()=>{for(const control of nativeDetails)control.retireNativeSensorOriginalScope?.();};
      const dispose=()=>{retire();doc.removeEventListener('visibilitychange',sync);connection?.removeEventListener?.('disconnected',retire);
        if(this.disposeNativeSensorOriginalScope===dispose)this.disposeNativeSensorOriginalScope=this.syncNativeSensorOriginalScope=null;};
      this.syncNativeSensorOriginalScope=sync;this.disposeNativeSensorOriginalScope=dispose;
      doc.addEventListener('visibilitychange',sync);connection?.addEventListener?.('disconnected',retire);sync();
    }
    if(charts.length){
      const fullZone=room==null,hydrator=this.workspaceHistoryHydrator(anchor,seq,room??null);
      if(fullZone&&charts.some(item=>!item.row.binaryClass)){hydrator?.attachZoneCursor(list);hydrator?.connectGallery(detail,list);}
      for(const item of charts)hydrator?.register({...item,cursorEligible:fullZone&&!item.row.binaryClass});
      detail.addEventListener('toggle',()=>{hydrator?.viewChanged();if(detail.open)hydrator?.schedule();});
    }
  }
  async prepareNativeAnatomy(data,current,{full=false,signal}={}){
    const actor=this.ha?.user?.id,connection=this.ha?.connection,instance=data?.visual_instance_id;
    const validId=value=>typeof value==='string'&&/^registry:[0-9a-f]{32}$/.test(value);
    const active=()=>current?.()===true&&!signal?.aborted&&!this.offline&&connection?.connected===true&&
      this.ha?.connection===connection&&this.ha?.user?.id===actor&&this.ha?.user?.is_admin===true;
    if(!active()||typeof actor!=='string'||!/^([a-zA-Z0-9._-]{1,128})$/.test(actor)||
       typeof instance!=='string'||!/^([0-9a-f]{64})$/.test(instance)||this.ha.panelContract?.legacy===true)return null;
    const rows=full?data?.zones:null;
    if(full&&(!Array.isArray(rows)||!rows.length||rows.length>100))return null;
    if(!full&&!validId(data?.visual_id))return null;
    try{
      const module=await import('./brain-anatomy-preferences-v1.js');
      if(!active())return null;
      const segments=await module.loadBrainAnatomySegments({signal});
      if(!active())return null;
      const shared=Object.hasOwn(data,'visual_slot_mapping');
      // A server-attested shared projection and browser-local allocation are
      // mutually exclusive. In particular a failed/conflicting shared record
      // cannot cause a second local assignment.
      const browserPrefs=()=>{
        const win=this.ownerDocument.defaultView;
        return module.createBrowserAnatomyPreferences({storage:win.localStorage,locks:win.navigator?.locks,
          actorId:actor,instanceId:instance,segments,isCurrent:active});
      };
      if(!full){
        const loaded=shared?module.readSharedAnatomyMapping(data.visual_slot_mapping,{instanceId:instance,
          visibleIds:[data.visual_id],segments,isCurrent:active}):browserPrefs().load();
        const slots=await import('./brain-anatomy-slots-v1.js');
        if(!loaded||!loaded.record||!shared&&loaded.status!=='ready'||!active())return null;
        const assigned=slots.readZoneSlot(loaded.record,data.visual_id,segments);
        if(!assigned.assigned)return null;
        return {record:loaded.record,selectedVisualId:data.visual_id,selectedColor:assigned.color,
          source:shared?'shared':'browser',revision:shared?loaded.revision:null};
      }
      const anchors=new Set(),counts=new Map();
      let complete=true;
      for(const row of rows){
        if(!row||typeof row.anchor!=='string'||!/^binary_sensor\.[a-z0-9_]{1,160}$/.test(row.anchor)||
           typeof row.name!=='string'||!row.name.trim()||anchors.has(row.anchor))return null;
        anchors.add(row.anchor);
        if(!validId(row?.visual_id))complete=false;
        else counts.set(row.visual_id,(counts.get(row.visual_id)??0)+1);
      }
      const visualIds=[...counts].filter(([,n])=>n===1).map(([id])=>id);
      complete=complete&&visualIds.length===rows.length;
      // Only a positively complete current roster may initialize/extend
      // the browser-local record. Partial/ambiguous data can merely read.
      let loaded;
      if(shared)loaded=module.readSharedAnatomyMapping(data.visual_slot_mapping,{instanceId:instance,visibleIds:visualIds,segments,isCurrent:active});
      else{
        const prefs=browserPrefs();
        loaded=complete?await prefs.reconcileCompleteRoster(visualIds,{source:'complete-overview',signal}):prefs.load();
      }
      if(!active())return null;
      if(shared&&(!loaded||!loaded.record||!visualIds.length)){
        const neutral=segments.find(row=>row.id===13)?.color;
        return {record:null,visualIds:[],palette:rows.map(row=>[row.anchor,neutral]),source:'shared-unavailable'};
      }
      if(!loaded||!['ready','read-only'].includes(loaded.status)&&!shared||!loaded.record||!visualIds.length)return null;
      const slots=await import('./brain-anatomy-slots-v1.js');
      if(!active())return null;
      const neutral=segments.find(row=>row.id===13)?.color;
      const verified=new Set(visualIds);
      const palette=rows.filter(row=>typeof row?.anchor==='string'&&/^binary_sensor\.[a-z0-9_]{1,160}$/.test(row.anchor))
        .map(row=>[row.anchor,verified.has(row.visual_id)?slots.readZoneSlot(loaded.record,row.visual_id,segments).color:neutral]);
      const presenceSlots=rows.flatMap(row=>{
        if(!verified.has(row.visual_id))return [];
        const assigned=slots.readZoneSlot(loaded.record,row.visual_id,segments);
        return assigned.assigned?[[row.anchor,assigned.slot]]:[];
      });
      return {record:loaded.record,visualIds,palette,presenceSlots,source:shared?'shared':'browser',revision:shared?loaded.revision:null};
    }catch{return null;}
  }
  createWorkspaceDeviceControl(anchor,row,current,{guardParent=false,requireState=true,openDetails=false}={}){
    const presentation=workspaceMemberPresentation(row,this.ha.states);
    if(!current()||!presentation||(requireState&&!Object.hasOwn(this.ha.states??{},row.entity)))return null;
    const control=document.createElement('ps-zone-action');
    const entity=presentation.entity;
    control.embedded={anchor,entity,name:presentation.name,inline:true,...(guardParent?{scopeCurrent:current}:{})};
    if(openDetails){
      const app=this.dataset?.pilotAppShell==='true';
      if(!app||typeof this.ha.verifyZoneDetails==='function')control.embedded.openDetails=origin=>{
        if(!current()||!origin.isConnected)return;
        if(app)this.openAppEntityDetails({anchor,entity,origin,owner:control,
          // Normal state readback redraws a card's button. The stable scoped
          // card, not a transient button, owns its exact integrated dialog.
          current:()=>current()&&control.isConnected&&control.embedded?.anchor===anchor&&control.embedded?.entity===entity,
          restoreFocus:()=>control.shadowRoot.querySelector('.ps-device-original-detail'),verify:req=>this.ha.verifyZoneDetails(req)});
        else this.openNativeEntity(entity,origin);
      };
    }
    control.dataset.psDeviceCard='';
    control.dataset.psDeviceKind=presentation.kind;
    control.setAttribute('role','group');control.setAttribute('aria-label',presentation.name);
    control.hass=this.ha;
    return control;
  }
  // Identical local binding for Zone, Full and Mini; the authoritative
  // native media command still checks permissions, features and revision.
  scopedMediaCapabilities(scope,entity){
    if(this.ha.panelContract?.legacy===true||!/^media_player\.[a-z0-9_]{1,128}$/.test(entity??'')||
      !Array.isArray(scope?.device_scope?.players)||scope.device_scope.players.filter(id=>id===entity).length!==1||
      !Object.hasOwn(scope.device_scope.media_capabilities??{},entity))return null;
    const caps=scope.device_scope.media_capabilities[entity];
    if(psNativeMediaWitnessRequired(this,scope)&&caps?.universal_read_only!==true&&
       !this.nativeMediaWitnessProofs?.get(scope)?.get(entity))return null;
    return caps&&typeof caps==='object'&&!Array.isArray(caps)?caps:null;
  }
  remoteBindingMatches(remote,anchor,entity,request){
    return remote?.authorized===true&&remote.anchor===anchor&&remote.player===entity&&
      /^remote\.[a-z0-9_]{1,128}$/.test(remote.entity??'')&&/^[a-f0-9]{32}$/.test(remote.registry_id??'')&&
      request.remote_entity===remote.entity&&request.remote_registry_id===remote.registry_id&&
      Array.isArray(remote.keys)&&remote.keys.includes(request.key);
  }
  scopedMediaCommand(anchor,scope,current,request){
    const entity=request?.entity,caps=this.scopedMediaCapabilities(scope,entity),sample=this.ha.states?.[entity];
    if(!current()||this.offline||document.hidden||request?.anchor!==anchor||!caps||caps.universal_read_only===true||sample?.entity_id!==entity||
      typeof sample.state!=='string'||['unknown','unavailable'].includes(sample.state)||
      typeof request.revision!=='string'||!request.revision||sample.last_updated!==request.revision||
      sample.attributes?.restored||sample.attributes?.assumed_state)return null;
    const kind=request.kind;
    if(['volume_up','volume_down'].includes(kind)&&(!Number.isSafeInteger(sample.attributes?.supported_features)||
      sample.attributes.supported_features<0||(sample.attributes.supported_features&1024)===0||['off','standby'].includes(sample.state)||
      !(sample.attributes.group_members==null||Array.isArray(sample.attributes.group_members)&&sample.attributes.group_members.length===1&&sample.attributes.group_members[0]===entity)))return null;
    if(kind==='stop'&&(!Number.isSafeInteger(sample.attributes?.supported_features)||
      sample.attributes.supported_features<0||(sample.attributes.supported_features&4096)===0||!['playing','paused','buffering'].includes(sample.state)||
      !(sample.attributes.group_members==null||Array.isArray(sample.attributes.group_members)&&sample.attributes.group_members.length===1&&sample.attributes.group_members[0]===entity)))return null;
    if(kind==='remote'){
      const remote=caps.remote;
      if(!this.remoteBindingMatches(remote,anchor,entity,request))return null;
    }else if(!['play','pause','stop','volume','volume_up','volume_down','source','turn_on','turn_off'].includes(kind)||caps[kind]!==true||
      caps.sonos_group_singleton===true&&kind!=='volume'&&this.sonosGroupMembers(this.ha.states,entity)?.length!==1)return null;
    if(psNativeMediaWitnessRequired(this,scope)){
      const receipt=this.nativeMediaWitnessProofs?.get(scope)?.take(entity);
      if(!receipt)return null;
      return this.call('zone_media_command',{...request,revision:receipt.revision,native_media_witness:receipt.token});
    }
    return this.call('zone_media_command',request);
  }
  scopedCameraAdapter(current,scopeIdentity=()=>this.seq){
    const app=this.dataset?.pilotAppShell==='true',actor=this.ha.user?.id,connection=this.ha.connection,admin=this.ha.user?.is_admin;
    const sessionCurrent=()=>!document.hidden&&!this.offline&&!!actor&&this.ha.user?.id===actor&&
      this.ha.user?.is_admin===admin&&this.ha.connection===connection&&connection?.connected===true&&
      (!app||admin===true&&this.ha.panelContract?.legacy!==true);
    const allowed=(anchor,entity)=>sessionCurrent()&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')&&
      /^camera\.[a-z0-9_]{1,128}$/.test(entity??'')&&current(anchor,entity);
    const access=async(anchor,entity)=>{
      if(!allowed(anchor,entity))return null;
      const result=await this.call('zone_camera_access',{anchor,entity});
      return allowed(anchor,entity)&&result?.anchor===anchor&&result.entity===entity&&result.authorized===true?result:null;
    };
    // One registry transport per *current* adapter view/projection, not per
    // camera. Each consumer still owns its independently attested dependency
    // filter, image access, generation and teardown. No data/proofs cached.
    let registryHub=null;
    const hubCurrent=hub=>!hub.stopped&&sessionCurrent()&&scopeIdentity()===hub.scope;
    const stopHub=hub=>{
      if(hub.stopped)return;hub.stopped=true;if(registryHub===hub)registryHub=null;
      connection?.removeEventListener?.('disconnected',hub.disconnected);
      try{hub.appWatch?.stop?.();}catch{}for(const unsubscribe of hub.unsubscribes)try{unsubscribe();}catch{}
      hub.unsubscribes.clear();hub.listeners.clear();
    };
    const dispatch=(hub,type,data)=>{
      if(hub.stopped)return;
      const valid=hubCurrent(hub)&&type!=='disconnected';
      for(const listener of [...hub.listeners])if(hub.listeners.has(listener))try{
        listener(valid?type:'disconnected',valid?data:null);
      }catch{/* One consumer cannot suppress another consumer's revocation. */}
      if(!valid)stopHub(hub);
    };
    const watch=invalidate=>{
      const scope=scopeIdentity();
      if(registryHub&&!hubCurrent(registryHub))dispatch(registryHub,'disconnected',null);
      if(!sessionCurrent()||scope==null||typeof invalidate!=='function')return {ready:Promise.resolve(false),stop(){}};
      let hub=registryHub;
      if(hub&&hub.scope!==scope){dispatch(hub,'disconnected',null);hub=null;}
      const fresh=!hub;
      if(fresh){
        hub={scope,stopped:false,listeners:new Set(),unsubscribes:new Set(),appWatch:null,ready:null};
        registryHub=hub;hub.disconnected=()=>dispatch(hub,'disconnected',null);
        connection?.addEventListener?.('disconnected',hub.disconnected);
      }
      let stopped=false;const listener=(type,data)=>{if(!stopped)invalidate(type,data);};hub.listeners.add(listener);
      const stop=()=>{if(stopped)return;stopped=true;hub.listeners.delete(listener);if(!hub.listeners.size)stopHub(hub);};
      if(fresh){
        let ready;
        if(app){
          try{
            hub.appWatch=this.ha.watchCameraRegistry?.((type,data)=>dispatch(hub,type,data));
            if(hub.stopped)hub.appWatch?.stop?.();
            ready=hub.appWatch?.ready??Promise.resolve(false);
          }catch{ready=Promise.resolve(false);}
        }else if(typeof connection?.subscribeEvents==='function'){
          const types=['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated'];
          ready=Promise.all(types.map(type=>Promise.resolve().then(async()=>{
            if(!hubCurrent(hub))return;
            const unsubscribe=await connection.subscribeEvents(event=>dispatch(hub,type,event?.data),type);
            if(typeof unsubscribe!=='function')throw Error('camera watch');
            if(hub.stopped)unsubscribe();else hub.unsubscribes.add(unsubscribe);
          }))).then(()=>true);
        }else ready=Promise.resolve(false);
        hub.ready=Promise.resolve(ready).then(ok=>{if(ok!==true||!hubCurrent(hub)){stopHub(hub);return false;}return true;},()=>{stopHub(hub);return false;});
      }
      return {ready:hub.ready.then(ok=>ok&&!stopped&&hubCurrent(hub)),current:()=>!stopped&&hubCurrent(hub)&&app&&hub.appWatch?.current?.()===true,stop};
    };
    // One staged actor-bound server watch replaces the old stock reload
    // subscription. Its own registry invalidation is server-side; existing
    // camera consumers retain the shared registry hub, never duplicate it.
    let historicalWatch=null;
    const watchHistoricalPin=(anchor,rule,nonce,invalidate)=>{
      const valid=()=>admin===true&&sessionCurrent()&&scopeIdentity()===scope&&!stopped;
      const scope=scopeIdentity();let stopped=false,reload=null,unsubscribe=null;
      if(historicalWatch||!valid()||typeof invalidate!=='function'||
        !/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')||!/^automation\.[a-z0-9_]{1,128}$/.test(rule??'')||!(/^[a-f0-9]{32}$/.test(nonce??'')))
        return {ready:Promise.resolve(false),stop(){}};
      const remove=fn=>{try{void Promise.resolve(fn?.()).catch(()=>{});}catch{}};
      const stop=()=>{
        if(stopped)return;stopped=true;if(historicalWatch===stop)historicalWatch=null;
        connection?.removeEventListener?.('disconnected',notice);
        try{reload?.stop?.();}catch{}remove(unsubscribe);unsubscribe=null;
      };
      const notice=()=>{if(!stopped){stop();invalidate();}};
      historicalWatch=stop;connection?.addEventListener?.('disconnected',notice);
      let watchReady;
      try{
        if(app){reload=this.ha.watchHistoricalPin?.({anchor,rule,nonce},notice);watchReady=reload?.ready??false;}
        else if(typeof connection?.subscribeMessage==='function')watchReady=Promise.resolve(connection.subscribeMessage(notice,
          {type:'pilotsuite_single_action/historical_pin_watch',anchor,rule,nonce},{resubscribe:false,preCheck:valid})).then(removeWatch=>{
          if(typeof removeWatch!=='function')return false;if(stopped){remove(removeWatch);return false;}unsubscribe=removeWatch;return true;
        });
        else watchReady=false;
      }catch{watchReady=false;}
      const ready=Promise.resolve(watchReady).then(ok=>{
        if(ok!==true||!valid()){stop();return false;}return true;
      },()=>{stop();return false;});
      return {ready,stop};
    };
    return {current:allowed,access,watch,watchHistoricalPin,
      snapshot:async ({anchor,entity,revision,signal,verifyAccess})=>{
        if(!allowed(anchor,entity)||signal.aborted)return null;
        if(app){
          if(typeof this.ha.readScopedCameraSnapshot!=='function')return null;
          return this.ha.readScopedCameraSnapshot({anchor,entity,revision,signal,isCurrent:()=>allowed(anchor,entity),verifyAccess});
        }
        if(typeof this.ha.fetchWithAuth!=='function')return null;
        const record=await access(anchor,entity);
        if(!allowed(anchor,entity)||signal.aborted||record?.revision!==revision||verifyAccess&&verifyAccess(record)!==true)return null;
        const response=await this.ha.fetchWithAuth('/api/camera_proxy/'+entity,{signal,cache:'no-store',redirect:'error'});
        if(!response?.ok||signal.aborted||!allowed(anchor,entity))return null;
        const blob=await response.blob(),receivedAt=Date.now();
        if(verifyAccess&&!signal.aborted&&allowed(anchor,entity)){
          const fresh=await access(anchor,entity);if(fresh?.revision!==revision||verifyAccess(fresh)!==true)return null;
        }
        return signal.aborted||!allowed(anchor,entity)?null:{anchor,entity,revision,authorized:true,blob,receivedAt};
      },
      stream:async({anchor,entity,revision,signal})=>{
        if(signal.aborted||!allowed(anchor,entity))return null;
        const result=await this.call('zone_camera_stream',{anchor,entity,revision});
        return !signal.aborted&&allowed(anchor,entity)?result:null;
      },
    };
  }
  async openCoverOriginal(anchor,row,origin,scopeCurrent,status){
    const actor=this.ha.user?.id,connection=this.ha.connection,
      sample=this.ha.states?.[row.entity];
    const current=()=>scopeCurrent()&&origin.isConnected&&!this.offline&&!!actor&&this.ha.user?.id===actor&&
      this.ha.connection===connection&&connection?.connected===true&&this.ha.panelContract?.legacy!==true&&
      this.dataset?.pilotAppShell!=='true'&&row.original===true&&this.ha.states?.[row.entity]===sample&&!!psCoverReport(row,sample);
    if(!current())return;
    origin.disabled=true;
    try{
      const fresh=await this.call('workspace',{anchor});
      if(!current())return;
      const matches=psCoverRows(fresh?.covers).filter(item=>item.entity===row.entity&&item.kind===row.kind&&item.revision===row.revision&&item.original===true&&item.state===sample.state&&
        (item.position??null)===(Number.isInteger(sample.attributes.current_position)&&sample.attributes.current_position>=0&&sample.attributes.current_position<=100?sample.attributes.current_position:null));
      if(matches.length!==1){status.textContent='Zuordnung oder Berechtigung nicht mehr bestätigt.';status.hidden=false;return;}
      if(!this.openNativeEntity(row.entity,origin)){status.textContent='Originaldialog nicht verfügbar.';status.hidden=false;}
    }catch{if(current()){status.textContent='Zuordnung oder Berechtigung nicht mehr bestätigt.';status.hidden=false;}}
    finally{if(origin.isConnected)origin.disabled=!scopeCurrent()||!psCoverReport(row,this.ha.states?.[row.entity]);}
  }
  mountCoverReading(anchor,row,seq,body){
    const card=document.createElement('article'),title=document.createElement('h3'),glyph=psZoneGlyph(),value=document.createElement('p'),status=document.createElement('p');
    card.dataset.psCoverCard=row.entity;card.className='ps-device-card';title.textContent=row.name;title.prepend(glyph);
    card.append(title,value,status);status.setAttribute('role','status');body.append(card);
    const actor=this.ha.user?.id,connection=this.ha.connection;
    const current=()=>seq===this.seq&&this.anchor===anchor&&card.isConnected&&!this.offline&&!!actor&&
      this.ha.user?.id===actor&&this.ha.connection===connection&&connection?.connected===true;
    let action=null;
    if(row.original===true&&this.dataset?.pilotAppShell!=='true'&&this.ha.panelContract?.legacy!==true){
      action=document.createElement('button');action.type='button';action.textContent='Originalentität öffnen';
      action.onclick=()=>this.openCoverOriginal(anchor,row,action,current,status);card.append(action);
    }else{const note=document.createElement('small');note.textContent='Nur Zustandsanzeige';card.append(note);}
    card.syncState=states=>{
      const report=current()?psCoverReport(row,states?.[row.entity]):'';
      const label=report||'Nicht verfügbar';if(value.textContent!==label)value.textContent=label;
      if(action)action.disabled=!report;
      psSetEntityGlyph(glyph,'cover');
    };
    card.syncState(this.ha.states);return card;
  }
  async openManualHelper(anchor,mapping,origin,slot,status,scopeCurrent){
    const selected=psManualLighting(mapping),actor=this.ha.user?.id,connection=this.ha.connection;
    if(!selected||!selected.control)return;
    const sample=this.ha.states?.[selected.helper],control=selected.control;
    const stamp=value=>typeof value==='string'?value.replace(/Z$/,'+00:00'):null;
    const active=()=>scopeCurrent()&&origin.isConnected&&slot.isConnected&&!this.offline&&!!actor&&
      this.ha.user?.id===actor&&this.ha.connection===connection&&connection?.connected===true&&this.ha.panelContract?.legacy!==true;
    const freshSample=()=>active()&&this.ha.states?.[selected.helper]===sample&&psManualValue(selected,sample)===control.value&&
      Number.isFinite(Date.parse(sample?.last_updated))&&stamp(sample.last_updated)===stamp(control.reported);
    const message=text=>{if(active()){status.hidden=false;status.textContent=text;}};
    const same=raw=>{
      const row=psManualLighting(raw);
      return row?.helper===selected.helper&&JSON.stringify(row.targets)===JSON.stringify(selected.targets)&&
        row.control?.revision===control.revision&&row.control.value===control.value&&stamp(row.control.reported)===stamp(control.reported);
    };
    if(!freshSample()){message('Zuordnung oder Zustand nicht mehr bestätigt. Öffne die Zone erneut.');return;}
    origin.disabled=true;slot.replaceChildren();
    try{
      const scope=await this.call('workspace',{anchor});
      if(!freshSample())return;
      if(!same(scope?.manual_lighting)){message('Zuordnung oder Zustand nicht mehr bestätigt. Öffne die Zone erneut.');return;}
      const inspected=await this.call('inspect',{anchor,entity:selected.helper});
      if(!freshSample())return;
      const direction=control.value==='on'?'turn_off':'turn_on';
      const actions=inspected?.actions;
      if(inspected?.entity!==selected.helper||inspected.revision!==control.revision||inspected.value!==control.value||
        stamp(inspected.reported)!==stamp(control.reported)||!Array.isArray(actions)||!actions.includes(direction)){
        message('Nur Zustandsanzeige. Keine passende Freigabe bestätigt.');return;
      }
      const latest=await this.call('workspace',{anchor});
      if(!freshSample())return;
      if(!same(latest?.manual_lighting)){message('Zuordnung oder Zustand nicht mehr bestätigt. Öffne die Zone erneut.');return;}
      if(this.dataset?.pilotAppShell!=='true'&&['turn_on','turn_off'].every(action=>actions.includes(action))){
        if(this.openNativeEntity(selected.helper,origin))message('Original-Helfer geöffnet.');
        else message('Originaldialog nicht verfügbar.');return;
      }
      // Do not hand a generic original toggle a direction that was not granted.
      // Existing per-entity control rechecks scope and separate confirmation.
      let card=null,mounted=true;
      const cardCurrent=()=>active()&&mounted&&(!card||card.isConnected);
      card=this.createWorkspaceDeviceControl(anchor,{entity:selected.helper,name:'Manueller Modus'},cardCurrent,{guardParent:true});
      if(!card){message('Nur Zustandsanzeige.');return;}
      const close=document.createElement('button');close.type='button';close.textContent='Helfer schließen';
      close.onclick=()=>{mounted=false;slot.replaceChildren();if(active())origin.focus({preventScroll:true});};
      slot.append(card,close);message('Nur ausdrücklich freigegebene Helfer-Aktionen. Keine Aussage über die Ursache einer Lichtschaltung.');
    }catch{message('Zuordnung oder Freigabe nicht mehr bestätigt.');}
    finally{if(origin.isConnected)origin.disabled=false;}
  }
  mountManualModeReading(anchor,raw,seq,body){
    const mapping=psManualLighting(raw);if(!mapping)return null;
    const card=document.createElement('article'),title=document.createElement('h3'),value=document.createElement('p'),status=document.createElement('p'),slot=document.createElement('div');
    card.className='ps-device-card';card.dataset.psManualHelper=mapping.helper;title.textContent='Manueller Modus';status.setAttribute('role','status');
    card.append(title,value,status,slot);body.append(card);
    const actor=this.ha.user?.id,connection=this.ha.connection;
    const current=()=>seq===this.seq&&this.anchor===anchor&&card.isConnected&&!this.offline&&!!actor&&this.ha.user?.id===actor&&this.ha.connection===connection&&connection?.connected===true;
    let action=null;
    if(mapping.control&&this.ha.panelContract?.legacy!==true){
      action=document.createElement('button');action.type='button';action.textContent='Manuellen Helfer öffnen';
      action.onclick=()=>this.openManualHelper(anchor,mapping,action,slot,status,current);card.insertBefore(action,slot);
    }else{const note=document.createElement('small');note.textContent='Nur Zustandsanzeige';card.append(note);}
    card.syncState=states=>{const state=current()?psManualValue(mapping,states?.[mapping.helper]):null,text=state==='on'?'Ein':state==='off'?'Aus':'Nicht verfügbar';
      if(value.textContent!==text)value.textContent=text;if(action)action.disabled=!state;};
    card.syncState(this.ha.states);return card;
  }
  async openBrainRuleHelper(ui,anchor,binding,origin,camera,selected,status,source){
    const actor=this.ha.user?.id,connection=this.ha.connection;
    const current=()=>selected()&&origin?.isConnected&&!this.offline&&!!actor&&
      this.ha.user?.id===actor&&this.ha.user?.is_admin===true&&this.ha.connection===connection&&
      connection?.connected===true&&this.ha.panelContract?.legacy!==true;
    const sample=this.ha.states?.[binding.helper],lux=binding.kind==='lux_condition',target=binding.kind==='percent_trigger',
      unit=target?'%':lux?'lx':'min',expected=target?binding.percent:lux?binding.lx:binding.minutes;
    const valueMatches=()=>{
      const a=sample?.attributes;
      return this.ha.states?.[binding.helper]===sample&&sample?.entity_id===binding.helper&&
        a?.unit_of_measurement===unit&&!a.restored&&!a.assumed_state&&(!target||a.editable===true)&&
        typeof sample.state==='string'&&/^\d+(?:\.0+)?$/.test(sample.state)&&Number(sample.state)===expected;
    };
    const message=text=>{if(current()){status.hidden=false;status.textContent=text;}};
    if(!current())return;
    if(!valueMatches()){message('Helferwert nicht mehr bestätigt. Öffne die Regel erneut.');return;}
    origin.disabled=true;
    try{
      const [scope,topology]=await Promise.all([
        this.call('workspace',{anchor,include_rule_parameters:true}),this.call('brain_topology',{anchor})]);
      if(!current()||!valueMatches())return;
      const rules=(topology?.rules??[]).filter(rule=>rule?.entity===binding.rule);
      const fresh=rules.length===1?(target?ui.brainPercentTriggerBindings(rules[0],scope?.rule_parameters).find(row=>row.helper===binding.helper):
        lux?ui.brainLuxConditionBindings(rules[0],scope?.rule_parameters).find(row=>row.helper===binding.helper):
        ui.brainRuleDetailBinding(rules[0],scope?.rule_parameters)):null;
      if(!fresh||fresh.helper!==binding.helper||fresh.path!==binding.path||
        (target?!['percent','configRevision','bindingRevision'].every(key=>fresh[key]===binding[key]):
         lux?!['lx','sensor','bound','configRevision','bindingRevision'].every(key=>fresh[key]===binding[key]):fresh.minutes!==binding.minutes)){
        message('Zuordnung des Original-Helfers nicht mehr bestätigt.');return;
      }
      if(this.dataset?.pilotAppShell==='true'){
        this.showNativeRules(anchor,{entity:binding.helper,rule:binding.rule,path:binding.path,...(target?{expectedPercent:binding}:lux?{expectedLux:binding}:{expectedMinutes:binding.minutes}),camera,source:'brain',fromMini:source==='mini'},binding.rule);
      }else if(this.openNativeEntity(binding.helper,origin))message('Original-Helfer geöffnet.');
      else message('Original-Helfer nicht verfügbar.');
    }catch{message('Zuordnung des Original-Helfers nicht mehr bestätigt.');}
    finally{if(origin?.isConnected)origin.disabled=false;}
  }
  mountNativeMiniBrain(anchor,data,seq,shared=null,baseAuthority=this.brainOriginalAuthority(seq),publishShortcuts=null){
    const actor=this.ha.user?.id,connection=this.ha.connection;
    const details=document.createElement('details'),summary=document.createElement('summary');
    const body=document.createElement('div'),status=document.createElement('p'),expand=document.createElement('button'),
      graph=document.createElement('button'),trace=document.createElement('button');
    details.dataset.psMiniBrain='';
    summary.textContent='Mini-Brain für diese Zone';
    expand.type='button';expand.textContent='Im großen Brain öffnen';
    graph.type='button';graph.textContent='Regelstruktur und Gerätegruppen laden';
    trace.type='button';trace.textContent='Aktive Regelspuren lesen';
    trace.hidden=graph.hidden=expand.hidden=true;
    const samePanel=()=>seq===this.seq&&details.isConnected&&!this.offline&&this.anchor===anchor&&
      !this.room&&!!actor&&this.ha.user?.id===actor&&this.ha.connection===connection&&connection?.connected===true;
    expand.onclick=()=>{if(details.open&&samePanel())void this.showNativeBrain(anchor);};
    status.setAttribute('role','status');
    details.append(summary,expand,graph,trace,status,body);this.shadowRoot.append(details);
    let load=0,view=null,feed=null,anatomyController=null,initialController=null,traceCleanup=null,
      assigned=null,interacted=false,automaticOpen=false,renderAuthority=null,needsRead=false;
    const unmount=()=>{
      publishShortcuts?.(null);
      this.closeAppEntityDetails();traceCleanup?.();traceCleanup=null;trace.onclick=null;trace.disabled=false;trace.hidden=true;
      anatomyController?.abort();anatomyController=null;
      if(feed&&this.brainSensorFeed===feed)this.brainSensorFeed=null;
      feed=null;view?.dispose();view=null;
    };
    const invalidateOriginal=()=>{
      const active=this.shadowRoot.activeElement,ownedFocus=!!active&&(body.contains(active)||active===trace);
      // Withdraw all stale Brain data immediately, but do not collapse an
      // already open view above a reader's current sensor/card position.
      // Keep only neutral block geometry until deliberate close or reread.
      if(details.open&&body.childNodes.length&&!details.style.minBlockSize){
        const rect=details.getBoundingClientRect(),style=details.ownerDocument.defaultView.getComputedStyle(details);
        let height=rect.height;
        if(style.boxSizing!=='border-box')for(const prop of ['paddingTop','paddingBottom','borderTopWidth','borderBottomWidth'])height-=parseFloat(style[prop])||0;
        // Only a preceding, offscreen disclosure needs the reserve. An
        // invalidated Mini-Brain in view collapses to its neutral reread hint.
        if(rect.bottom<=0&&Number.isFinite(height)&&height>0&&height<=32768)details.style.minBlockSize=height+'px';
      }
      needsRead=true;renderAuthority=null;++load;initialController?.abort();assigned=null;unmount();body.replaceChildren();
      graph.textContent='Zonenstruktur neu lesen';graph.hidden=!details.open;
      status.textContent=details.open?'Zonenzuordnung nicht mehr aktuell. Bitte erneut lesen.':'';
      // The old focused node was retired with its authority. Hand focus to
      // the existing neutral recovery, never to a stale card or a new read.
      // Do not steal focus from another control, a hidden/disconnected view,
      // or a focus transfer that unmount already performed.
      const doc=details.ownerDocument,remaining=this.shadowRoot.activeElement,outer=doc.activeElement;
      const lost=!remaining||remaining===active&&!remaining.isConnected||remaining===trace&&trace.hidden;
      if(ownedFocus&&lost&&samePanel()&&!doc.hidden&&doc.visibilityState!=='hidden'&&
         (!outer||outer===this||outer===doc.body||outer===doc.documentElement)){
        const target=details.open?graph:summary;
        if(target.isConnected&&!target.hidden)target.focus({preventScroll:true});
      }
    };
    const appBrain=this.dataset?.pilotAppShell==='true';
    const removeSharedRegistry=appBrain?shared?.onInvalidate(()=>{if(details.open&&samePanel())invalidateOriginal();}):null;
    const syncOriginal=()=>{if(renderAuthority&&!renderAuthority())invalidateOriginal();};
    const hidden=()=>{if(document.hidden||document.visibilityState==='hidden')invalidateOriginal();};
    this.syncMiniOriginalScope=syncOriginal;
    document.addEventListener('visibilitychange',hidden);connection?.addEventListener?.('disconnected',invalidateOriginal);
    const pauseMini=()=>{this.disposeAtmospherePreview?.();this.sceneAftercheckFlow?.clear();this.closeAppEntityDetails();view?.pauseCameras?.();shared?.stopDenseRegistry?.();};
    if(this.dataset?.pilotAppShell==='true')this.pauseBrainActivity=pauseMini;
    this.disposeBrain=()=>{removeSharedRegistry?.();if(this.pauseBrainActivity===pauseMini)this.pauseBrainActivity=null;if(this.syncMiniOriginalScope===syncOriginal)this.syncMiniOriginalScope=null;
      document.removeEventListener('visibilitychange',hidden);connection?.removeEventListener?.('disconnected',invalidateOriginal);
      this.closeAppEntityDetails();load++;renderAuthority=null;initialController?.abort();assigned=null;unmount();body.replaceChildren();status.textContent='';};
    const render=async(deep,deliberate=false)=>{
      const request=++load;
      const hadFocus=body.contains(this.shadowRoot.activeElement);
      details.style.removeProperty('min-block-size');
      unmount();body.replaceChildren();expand.hidden=!details.open;graph.hidden=true;
      if(!details.open){renderAuthority=null;status.textContent='';if(hadFocus&&samePanel())summary.focus();return;}
      if(!deep&&!baseAuthority()){invalidateOriginal();return;}
      deep=deep||needsRead;
      const authority=this.brainOriginalAuthority(seq),activeShared=shared?.current()?shared:null;
      const current=()=>request===load&&details.open&&samePanel()&&authority()&&(!assigned||this.ha.user?.is_admin===true)&&(!activeShared||activeShared.current());
      renderAuthority=authority;
      if(!current())return;
      status.textContent=deep?'Zonenstruktur wird geladen …':'Zonensegment wird geladen …';
      try{
        let denseReceipt=null,watchedTopology=null;
        const readTopology=()=>deep?(this.ha.user?.is_admin?this.call('brain_topology',{anchor}).catch(()=>null):{rules:[]}):null;
        const shareWatchedTopology=appBrain&&deep&&!!activeShared;
        const workspace=deep?(activeShared?activeShared.readDeviceScope('mini',{retryRegistry:deliberate,
          onDenseReceipt:receipt=>{denseReceipt=receipt;},onRegistryReady:shareWatchedTopology?()=>{watchedTopology=readTopology();}:null}):
          this.call('workspace',{anchor,include_device_scope:true,include_rule_parameters:true})):data;
        const [ui,scope,topology]=await Promise.all([
          import('./brain-v7.js'),workspace,shareWatchedTopology?workspace.then(()=>watchedTopology):readTopology()
        ]);
        if(!current())return;
        if(!scope||typeof scope.zone!=='string')throw Error('scope');
        // Only exact modern grouping and direct readable workspace membership
        // participate. The ordinary card still inspects current authority and
        // the backend validates membership/revision on every explicit action.
        const miniControlCurrent=(id,row)=>{
          if(!current()||id!==anchor||this.ha.panelContract?.legacy===true||!Array.isArray(scope.members)||
            !Array.isArray(scope.device_scope?.devices)||scope.members.filter(item=>item.entity===row.entity).length!==1||
            scope.device_scope.devices.filter(device=>Array.isArray(device.entities)&&device.entities.includes(row.entity)).length!==1)return false;
          if(/^light\.[a-z0-9_]{1,128}$/.test(row.entity))return true;
          const state=this.ha.states?.[row.entity];
          return /^switch\.[a-z0-9_]{1,128}$/.test(row.entity)&&state?.entity_id===row.entity&&
            state.attributes?.device_class==='outlet'&&!state.attributes?.restored&&!state.attributes?.assumed_state;
        };
        const mediaAdmin=this.ha.user?.is_admin;
        const mediaCurrent=()=>current()&&this.ha.user?.is_admin===mediaAdmin;
        const canReadPaths=deep&&this.ha.user?.is_admin===true&&this.ha.panelContract?.legacy!==true&&
          Array.isArray(topology?.rules)&&topology.rules.length>0;
        view=ui.mountNativeBrain(body,[{anchor,name:this.workspaceZoneMenuName(scope.zone)}],{
          embedded:true,observePaths:canReadPaths,
          passiveTimerScopeCurrent:id=>id===anchor&&current(),
          selectionScopeCurrent:id=>id===anchor&&current(),
          inlineEntityDetailsMode:this.dataset?.pilotAppShell==='true'?'app':'native',
          onInlineDetailClosed:origin=>{if(this.appEntityDialog?.origin===origin)this.closeAppEntityDetails();},
          canMediaAction:(id,entity)=>id===anchor&&mediaCurrent()&&!!this.scopedMediaCapabilities(scope,entity),
          mediaSiblingScope:id=>id===anchor&&mediaCurrent()&&this.ha.panelContract?.legacy!==true?{scope,entities:this.ha.entities}:null,
          onMediaAction:request=>this.scopedMediaCommand(anchor,scope,mediaCurrent,request),
          cameraAdapter:this.scopedCameraAdapter((id,entity)=>current()&&id===anchor&&Array.isArray(scope.device_scope?.cameras)&&
            scope.device_scope.cameras.filter(key=>key===entity).length===1,()=>scope),
          createDeviceControl:(id,row)=>this.createWorkspaceDeviceControl(id,row,()=>miniControlCurrent(id,row),{guardParent:true}),
          memberName:id=>this.ha.states?.[id]?.attributes?.friendly_name||id,
          onSelect:()=>{},onDrill:()=>{},
          embeddedZoneControlTarget:id=>{
            if(id!==anchor||!current()||!['on','off'].includes(data.presence))return null;
            const section=[...this.shadowRoot.querySelectorAll('.ps-workspace-section')].find(item=>
              ['quick','media','climate','manual','cover','camera','light','switch','other','vacuum','scene-favorite','scene'].includes(item.dataset.psSection)&&
              !item.hidden&&item.children[1]?.childElementCount>0&&item.getClientRects().length>0);
            return section?.querySelector('h2')??null;
          },
          onManualMode:(id,mapping,origin,slot,message,selected)=>this.openManualHelper(id,mapping,origin,slot,message,
            ()=>current()&&id===anchor&&selected()),
          onRuleHelper:(id,binding,origin,camera,selected)=>this.openBrainRuleHelper(ui,id,binding,origin,camera,
            ()=>current()&&id===anchor&&selected(),status,'mini'),
          onOriginalEntity:(id,origin,presentation=null)=>{
            if(!current())return;
            if(this.dataset?.pilotAppShell==='true'){status.textContent='Originaldialog im App-Zugang nicht verfügbar.';return;}
            if(/^(input_boolean|input_number)\./.test(id)||id===scope.device_scope?.manual_lighting?.helper)return;
            if(id.startsWith('cover.')){
              const rows=psCoverRows(scope.covers).filter(row=>row.entity===id);
              if(rows.length===1)this.openCoverOriginal(anchor,rows[0],origin??summary,current,status);return;
            }
            if(nativeOriginalEntities(scope).has(id))this.openNativeEntity(id,origin??summary,presentation,current);
          },
          canEntityDetails:id=>current()&&this.dataset?.pilotAppShell==='true'&&typeof this.ha.verifyZoneDetails==='function'&&
            nativeOriginalEntities(scope).has(id)&&/^(light|switch|sensor|binary_sensor|media_player|climate|vacuum|fan)\./.test(id)&&
            (this.ha.panelContract?.legacy!==true||/^(light|switch|media_player)\./.test(id)),
          onEntityDetails:(id,origin,presentation)=>this.openAppEntityDetails({anchor,entity:id,origin,status,presentation,current:()=>current()&&nativeOriginalEntities(scope).has(id),
            verify:req=>this.ha.verifyZoneDetails(req)}),
          canOpenOriginalEntity:key=>current()&&!/^(input_boolean|input_number)\./.test(key)&&nativeOriginalEntities(scope).has(key)&&key!==scope.device_scope?.manual_lighting?.helper&&this.dataset?.pilotAppShell!=='true'&&(!key.startsWith('cover.')||psCoverRows(scope.covers).some(row=>row.entity===key&&row.original===true)),
          onSensorDetail:(id,row,host,options)=>current()&&id===anchor?
            this.showBrainSensorDetail(anchor,row,host,ui,seq,options):undefined,
        });
        const exactMediaView=view;this.nativeMediaWitnessProofs?.get(scope)?.onChange(()=>{if(current()&&view===exactMediaView)view.refreshMedia?.();});
        view.showZone(anchor,topology?.rules??[],scope.sensors?.items??[],false,false,scope.members??[],
          {...scope.device_scope,parameters:scope.rule_parameters??[],covers:scope.covers??[],inventoryScenes:scope.scenes,inventoryThermostats:scope.thermostats,inventoryVacuums:scope.vacuums,inventoryCoverage:{sensorsIncomplete:scope.sensors?.truncated===true||!Array.isArray(scope.sensors?.items),topologyUnavailable:!Array.isArray(topology?.rules),denseScopeWatched:!appBrain||deep&&denseReceipt?.()===true,denseScopeCurrent:appBrain?()=>current()&&denseReceipt?.()===true:null}});
        if(data.visual_id===scope.visual_id&&data.visual_instance_id===scope.visual_instance_id&&
          Object.hasOwn(data,'visual_slot_mapping')===Object.hasOwn(scope,'visual_slot_mapping')){
          anatomyController=new AbortController();
          const presentation=!deep?assigned:await this.prepareNativeAnatomy(scope,current,{signal:anatomyController.signal});
          if(!current())return;
          // An inconsistent shared color for the same stable identity is a
          // conflict, never silently change the displayed selected segment.
          const conflict=assigned?.source==='shared'&&presentation?.source==='shared'&&assigned.selectedColor!==presentation.selectedColor;
          if(presentation&&!conflict)view?.showMiniAnatomy?.(presentation,current);
          else {if(deep)assigned=null;view?.showMiniAnatomy?.(null,current);}
        }else {if(deep)assigned=null;view?.showMiniAnatomy?.(null,current);}
        feed=states=>{
          if(current()){
            view?.updateSensors(states);
            if(canReadPaths&&(this.ha.user?.is_admin!==true||this.ha.panelContract?.legacy===true)){
              traceCleanup?.();view?.clearActivePaths();trace.hidden=true;
            }
          }
          else if(request===load){unmount();body.replaceChildren();status.textContent='';}
        };
        this.brainSensorFeed=feed;feed(this.ha.states);
        // Reuse only the normal Mini's already received exact direct-device proof.
        // Do not request a device projection for shortcuts.
        if(deep&&activeShared&&denseReceipt?.()===true&&current())
          publishShortcuts?.({scope,current:()=>current()&&denseReceipt?.()===true});
        needsRead=false;graph.textContent='Regelstruktur und Gerätegruppen laden';graph.hidden=deep;trace.hidden=!canReadPaths;
        if(canReadPaths){
          let generation=0,leaseTimer;
          const authority=()=>current()&&this.ha.user?.is_admin===true&&this.ha.panelContract?.legacy!==true&&!document.hidden;
          const invalidate=()=>{generation++;clearTimeout(leaseTimer);trace.disabled=false;view?.clearActivePaths();};
          const visibility=()=>{if(document.hidden)invalidate();};
          document.addEventListener('visibilitychange',visibility);connection.addEventListener?.('disconnected',invalidate);
          traceCleanup=()=>{generation++;clearTimeout(leaseTimer);document.removeEventListener('visibilitychange',visibility);connection.removeEventListener?.('disconnected',invalidate);};
          trace.onclick=async()=>{
            if(!authority()||trace.disabled||trace.hidden)return;
            const run=++generation;trace.disabled=true;const mounted=view;mounted.clearActivePaths();mounted.beginActivePaths(anchor);
            try{
              const snapshot=activeShared?await activeShared.read():await this.workspaceBrainSnapshot(anchor);
              if(run!==generation||!authority()||view!==mounted)return;
              if(snapshot.activePaths===null||snapshot.expiresAt<=Date.now())mounted.clearActivePaths();
              else {mounted.showActivePaths(anchor,this.currentBrainActivePaths(snapshot.activePaths,this.ha.states),{snapshotHadPaths:!!snapshot.activePaths.length});
                clearTimeout(leaseTimer);if(snapshot.expiresAt)leaseTimer=setTimeout(()=>{if(view===mounted)mounted.clearActivePaths();},Math.max(0,snapshot.expiresAt-Date.now()));}
            }catch{if(run===generation&&authority()&&view===mounted)mounted.clearActivePaths();}
            finally{if(run===generation&&view===mounted)trace.disabled=false;}
          };
          if(activeShared?.current())void trace.onclick();
        }
        status.textContent=deep?(topology?(canReadPaths?'Zonenstruktur und aktuelle Entitäten. Aktive Regelspuren sind separat als Momentaufnahme lesbar.':'Zonenstruktur und aktuelle Entitäten. Keine bestätigten Laufspuren.'): 'Regelstruktur nicht verfügbar. Lesbare Entitäten bleiben sichtbar.'):
          'Aktuelle Entitäten dieser Zone. Regelstruktur erst nach Auswahl; keine bestätigten Laufspuren.';
      }catch{if(current()){unmount();status.textContent='Mini-Brain konnte nicht geladen werden.';graph.hidden=deep;}}
    };
    graph.onclick=()=>{if(details.open&&samePanel()&&!graph.hidden)void render(true,true);};
    details.addEventListener('toggle',()=>{
      interacted=true;
      // The exact stored anatomy makes the already loaded zone visible. Old
      // or unsupported identity keeps the existing explicit graph disclosure.
      const initial=automaticOpen;automaticOpen=false;
      if(initial&&(needsRead||!baseAuthority())){invalidateOriginal();return;}
      void render(!!shared||needsRead||(!assigned&&!initial),!initial);
    });
    // Read a verified local visual preference against the existing zone
    // response. No new workspace/topology/history or graph-run request.
    const openDefault=()=>{if(samePanel()&&!interacted){automaticOpen=true;details.open=true;}};
    if(shared?.current())openDefault();
    else if(this.ha.user?.is_admin===true&&typeof data.visual_id==='string'&&typeof data.visual_instance_id==='string'){
      initialController=new AbortController();
      void this.prepareNativeAnatomy(data,()=>samePanel()&&!interacted,{signal:initialController.signal}).then(presentation=>{
        if(interacted||!samePanel())return;
        assigned=presentation;openDefault();
      });
    }else openDefault();
    return ()=>view?.refreshZoneControl();
  }

  mountLegacyZoneActivity(anchor,seq){
    const ha=this.ha,connection=ha?.connection,actor=ha?.user?.id;
    if(typeof ha?.readLegacyZoneActivity!=='function'||!connection||!actor||
       !/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor))return;
    this.disposeLegacyZoneActivity?.();
    const details=document.createElement('details'),summary=document.createElement('summary'),
      note=document.createElement('p'),read=document.createElement('button'),status=document.createElement('p'),
      body=document.createElement('div');
    summary.textContent='Beobachteter Zonenverlauf';
    note.textContent='Aufgezeichnete Zustandswechsel der letzten zwei Stunden. Keine Aussage über Ursachen oder Schaltaufträge. Rückgängig ist mit dieser Anbindung nicht verfügbar.';
    read.type='button';read.textContent='Zonenverlauf aktualisieren';status.setAttribute('role','status');
    details.open=true;details.append(summary,note,read,status,body);this.shadowRoot.append(details);
    let load=0,view=null,selectedLight=null;
    const clear=(preserveSelection=false)=>{
      ++load;view?.destroy();view=null;read.disabled=false;body.replaceChildren();status.textContent='';
      if(preserveSelection!==true)selectedLight=null;
    };
    const active=request=>seq===this.seq&&request===load&&this.anchor===anchor&&details.isConnected&&details.open&&
      !this.offline&&connection.connected===true&&this.ha?.connection===connection&&this.ha?.user?.id===actor&&
      this.ha?.panelContract?.legacy===true&&document.visibilityState!=='hidden';
    const visible=()=>{if(document.visibilityState==='hidden')clear();};
    const observer=new MutationObserver(records=>{
      if(!details.isConnected){dispose();return;}
      const toggles=records.filter(record=>record.target===details&&record.attributeName==='open');
      if(toggles.some(record=>record.oldValue!==null))clear();
      if(toggles.length&&details.open)void loadTimeline();
    });
    const dispose=()=>{
      observer.disconnect();
      document.removeEventListener('visibilitychange',visible);
      connection.removeEventListener?.('disconnected',clear);
      clear();
      if(this.disposeLegacyZoneActivity===dispose)this.disposeLegacyZoneActivity=null;
    };
    this.disposeLegacyZoneActivity=dispose;
    observer.observe(this.shadowRoot,{subtree:true,childList:true});
    observer.observe(details,{attributes:true,attributeFilter:['open'],attributeOldValue:true});
    document.addEventListener('visibilitychange',visible);
    connection.addEventListener?.('disconnected',clear);
    const loadTimeline=async()=>{
      if(!active(load)||read.disabled)return;
      clear(true);const request=load;read.disabled=true;status.textContent='Letzte zwei Stunden werden gelesen …';
      try{
        const payload=await ha.readLegacyZoneActivity({anchor,isCurrent:()=>active(request)});
        if(!active(request))return;
        if(payload?.zone!==anchor||!Array.isArray(payload.timeline)||payload.timeline.length>160||
           !Array.isArray(payload.actions)||payload.actions.length||!Number.isSafeInteger(payload.gaps)||payload.gaps<0||
           typeof payload.truncated!=='boolean'||(payload.omitted!==undefined&&
            (!Number.isSafeInteger(payload.omitted)||payload.omitted<1||payload.omitted>32||payload.omitted>payload.gaps)))throw Error('scope');
        const timeline=payload.timeline.map(row=>{
          if(typeof row?.at!=='string'||!/(?:Z|[+-]\d\d:\d\d)$/.test(row.at)||!Number.isFinite(Date.parse(row.at))||
             typeof row.label!=='string'||!row.label.trim()||row.label.length>160||row.kind!=='Beobachtet')throw Error('row');
          return {at:row.at,label:row.label,kind:'Beobachtet',original:row.original};
        });
        if(timeline.length){
          const ui=await import('./zone-activity-v2.js');
          if(!active(request))return;
          let opening=false;
          const originalFactory=typeof ha.openLegacyTimelineOriginal==='function'?({ref,isCurrent})=>{
            const item=document.createElement('div'),button=document.createElement('button'),outcome=document.createElement('span');
            button.type='button';button.className='ps-device-original-detail';
            button.textContent='Aktuelles Original in Home Assistant öffnen';
            outcome.setAttribute('role','status');item.append(button,outcome);
            const current=()=>active(request)&&isCurrent()&&button.isConnected;
            button.onclick=async()=>{
              if(!current()||opening)return;
              const hadFocus=this.shadowRoot.activeElement===button;
              opening=true;button.disabled=true;outcome.textContent='';
              try{
                const result=await ha.openLegacyTimelineOriginal({anchor,entity:ref.entity,registry:ref.registry,isCurrent:current});
                if(current())outcome.textContent=result==='opened'?'Original in einem neuen Tab geöffnet.':
                  result==='blocked'?'Der Browser hat den neuen Tab blockiert.':'Aktuelle Zuordnung nicht bestätigt.';
              }catch{if(current())outcome.textContent='Aktuelle Zuordnung nicht bestätigt.';}
              finally{
                opening=false;
                if(current()){button.disabled=false;if(hadFocus&&!this.shadowRoot.activeElement)button.focus({preventScroll:true});}
              }
            };
            return item;
          }:null;
          view=ui.mountZoneActivity(body,{timeZone:this.ha.config?.time_zone,originalFactory});
          view.update({zone:anchor,timeline,actions:[]});
          body.querySelector('.ps-zone-activity > .ps-zone-activity-log')?.setAttribute('hidden','');
        }
        if(typeof ha.readLegacyDimHistory==='function'&&Array.isArray(payload.dimLights)&&
           payload.dimLights.length>0&&payload.dimLights.length<=32&&new Set(payload.dimLights.map(row=>row?.entity)).size===payload.dimLights.length&&
           payload.dimLights.every(row=>/^light[.][a-z0-9_]{1,128}$/.test(row?.entity??'')&&
             typeof row.registry==='string'&&row.registry.length>0&&row.registry.length<=128&&
             typeof row.name==='string'&&row.name.length>0&&row.name.length<=128)){
          const add=(tag,text='')=>{const el=document.createElement(tag);el.textContent=text;return el;};
          const section=add('section'),picker=add('select'),label=add('label','Leuchte wählen '),
            inspect=add('button','Dimmänderungen prüfen'),message=add('p'),rows=add('ul');
          const compare=typeof ha.readLegacyHabitusHistory==='function'?add('button','Präsenz und Lichteinschaltung vergleichen'):null;
          const format=new Intl.NumberFormat('de-DE',{maximumFractionDigits:1,style:'percent'});
          let pending=false,selection=0;
          section.setAttribute('aria-label','Aufgezeichnete Dimmänderungen');
          inspect.type='button';inspect.disabled=true;message.setAttribute('role','status');
          picker.add(new Option('Bitte eine Leuchte wählen',''));
          const choices=new Map(payload.dimLights.map(row=>[row.entity,row]));
          for(const row of choices.values())picker.add(new Option(row.name,row.entity));
          const verifiedChoice=selectedLight&&choices.get(selectedLight.entity);
          if(verifiedChoice&&verifiedChoice.registry===selectedLight.registry)picker.value=verifiedChoice.entity;
          else selectedLight=null;
          label.append(picker);
          section.append(add('h3','Aufgezeichnete Dimmänderungen'),
            add('p','Letzte zwei Stunden, nur für die gewählte Leuchte. Zeigt aufgezeichnete Helligkeitsänderungen bei eingeschaltetem Licht, keine Schaltursachen.'),label,inspect,message,rows);
          if(compare){
            compare.type='button';compare.disabled=true;inspect.after(compare);
            compare.after(add('p','Verknüpft nur aufgezeichnete Ereignisse in zeitlicher Folge (bis zu 120 Sekunden). Kein Nachweis einer Regel, Ursache oder Trefferquote.'));
          }
          body.append(section);
          const updateButtons=()=>{
            inspect.disabled=pending||!choices.has(picker.value);
            if(compare)compare.disabled=inspect.disabled;
          };
          updateButtons();
          picker.onchange=()=>{
            selectedLight=choices.get(picker.value)??null;
            selection++;rows.replaceChildren();message.textContent='';updateButtons();
          };
          const readLightHistory=async association=>{
            const choice=choices.get(picker.value),revision=selection;
            const current=()=>active(request)&&section.isConnected&&revision===selection&&choice?.entity===picker.value;
            if(!choice||pending||!current())return;
            const trigger=association?compare:inspect;
            const restoreFocus=this.shadowRoot.activeElement===trigger;
            pending=true;updateButtons();rows.replaceChildren();
            message.textContent=association?'Präsenz und Aufzeichnungen der Leuchte werden gelesen …':'Dimmverlauf wird gelesen …';
            try{
              const args={anchor,entity:choice.entity,registry:choice.registry,isCurrent:current};
              const result=association?await ha.readLegacyHabitusHistory(args):await ha.readLegacyDimHistory(args);
              if(!current())return;
              if(association){
                if(result?.entity!==choice.entity||!Number.isSafeInteger(result.paired)||result.paired<0||
                   !Number.isSafeInteger(result.gaps)||result.gaps<0)throw Error('scope');
                message.textContent=(result.paired?'Aufgezeichnete Präsenzstarts mit nachfolgender Einschaltung: '+result.paired+'.':
                  'Keine auswertbare zeitliche Folge belegt.')+(result.gaps?' Datenlücken erkannt.':'');
                return;
              }
              if(result?.entity!==choice.entity||!Array.isArray(result.changes)||result.changes.length>80||
                 !Number.isSafeInteger(result.gaps)||result.gaps<0||typeof result.truncated!=='boolean')throw Error('scope');
              const dates=new Intl.DateTimeFormat('de-DE',{timeZone:ha.config?.time_zone,dateStyle:'short',timeStyle:'short'});
              const rendered=result.changes.map(row=>{
                if(!Number.isFinite(Date.parse(row?.at))||![row.before,row.after].every(n=>Number.isInteger(n)&&n>=1&&n<=255)||
                   row.before===row.after)throw Error('sample');
                return add('li',dates.format(new Date(row.at))+' · '+format.format(row.before/255)+' → '+format.format(row.after/255));
              });
              rows.replaceChildren(...rendered);
              message.textContent=(rendered.length?'Aufgezeichnete Dimmänderungen.':'Keine auswertbaren Dimmänderungen belegt.')+
                (result.gaps?' Datenlücken erkannt.':'')+(result.truncated?' Nur die jüngsten Einträge werden angezeigt.':'');
            }catch{if(current())message.textContent=association?'Aufzeichnungen oder aktuelle Zuordnung nicht bestätigt.':'Dimmverlauf oder aktuelle Zuordnung nicht bestätigt.';}
            finally{
              pending=false;
              if(active(request)&&section.isConnected)updateButtons();
              // Enabling a temporary disabled button does not restore WebKit
              // focus. Never steal focus if the user moved to another control.
              const outerFocus=this.ownerDocument.activeElement;
              if(restoreFocus&&current()&&trigger&&!trigger.disabled&&!this.shadowRoot.activeElement&&
                 (outerFocus===this||outerFocus===this.ownerDocument.body))trigger.focus({preventScroll:true});
            }
          };
          inspect.onclick=()=>void readLightHistory(false);
          if(compare)compare.onclick=()=>void readLightHistory(true);
        }else selectedLight=null;
        status.textContent=(timeline.length?'Aufgezeichnete Zustandswechsel.':'Keine auswertbaren Zustandswechsel belegt.')+
          (payload.gaps?' Datenlücken erkannt.':'')+
          (payload.omitted?(' '+payload.omitted+' derzeit nicht verfügbare '+(payload.omitted===1?'Leuchte':'Leuchten')+' ausgelassen.'):'')+
          (payload.truncated?' Nur die jüngsten Einträge werden angezeigt.':'')+
          ' Vollständigkeit des Verlaufs ist nicht bestätigt.';
      }catch{if(active(request)){selectedLight=null;status.textContent='Der Zonenverlauf ist gerade nicht verfügbar.';}}
      finally{if(active(request))read.disabled=false;}
    };
    read.onclick=()=>void loadTimeline();
    void loadTimeline();
  }
  mountNativeZoneActivity(anchor,data,seq){
    if(this.ha?.panelContract?.legacy===true){this.mountLegacyZoneActivity(anchor,seq);return;}
    const actor=this.ha?.user?.id,connection=this.ha?.connection;
    if(!actor||!connection||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor))return;
    this.disposeNativeZoneActivity?.();
    const details=document.createElement('details'),summary=document.createElement('summary');
    const body=document.createElement('div'),status=document.createElement('p'),read=document.createElement('button');
    summary.textContent='Ereigniszeitleiste und Schaltaktionen';summary.tabIndex=0;
    status.setAttribute('role','status');
    read.type='button';read.textContent='Zonenverlauf aktualisieren';
    details.open=true;details.append(summary,read,status,body);this.shadowRoot.append(details);
    let load=0,view=null;
    const reset=()=>{
      load++;view?.destroy();view=null;read.disabled=false;body.replaceChildren();status.textContent='';
    };
    const active=()=>seq===this.seq&&this.anchor===anchor&&connection.connected===true&&
      this.ha?.connection===connection&&this.ha?.user?.id===actor&&details.isConnected&&details.open&&!this.offline&&
      document.visibilityState!=='hidden';
    const open=async({proofs=false}={})=>{
      if(!active()||read.disabled)return;reset();const request=load;
      const current=()=>request===load&&active();read.disabled=true;
      status.textContent='Letzte zwei Stunden werden gelesen …';
      try{
        const wantsProof=proofs&&this.dataset?.pilotAppShell!=='true'&&data?.timeline_run_preview===true&&this.ha.user?.is_admin===true;
        const [payload,ui,proof]=await Promise.all([
          this.call('zone_activity',wantsProof?{anchor,run_proofs:true}:{anchor}),
          import('./zone-activity-v2.js'),
          wantsProof?import('./zone-timeline-run-proof-v1.js').catch(()=>null):null,
        ]);
        if(!current())return;
        if(payload?.zone!==anchor)throw Error('zone scope');
        const undoMode=payload.witnessed_undo_mode,witnessedAvailable=payload.witnessed_undo_available===true&&
          (undoMode===undefined||undoMode==='direct_only');
        view=ui.mountZoneActivity(body,{timeZone:this.ha.config?.time_zone,
          proofFactory:proof?.createZoneTimelineRunProof,
          readWitnessedUndo:witnessedAvailable?async({zone,selected})=>{
            if(zone!==anchor||!current())throw Error('zone scope');
            const answer=await this.call('zone_witnessed_undo',selected?{anchor,selected}:{anchor});
            if(!current())throw Error('zone scope');
            return answer;
          }:undefined,
          restoreWitnessedUndo:witnessedAvailable?async({zone,receipt,confirmed})=>{
            if(zone!==anchor||!current()||confirmed!==true)throw Error('zone scope');
            const answer=await this.call(undoMode==='direct_only'?'zone_witnessed_undo_confirm':'scene_live_undo',{anchor,receipt,confirmed});
            if(!current())throw Error('zone scope');
            return answer;
          }:undefined,
          readRunReceipt:proof?async({receipt})=>{
            if(!current())return {status:'unavailable'};
            const result=await this.call('timeline_run_receipt',{receipt});
            return current()?result:{status:'unavailable'};
          }:undefined,
          onRangePreview:payload.undo_range_preview===true?async({zone,ids})=>{
            if(zone!==anchor||!current())throw Error('zone scope');
            const preview=await this.call('zone_undo_range_preview',{anchor,ids});
            if(!current())throw Error('zone scope');
            return preview;
          }:undefined,
          onRangeConfirm:payload.undo_range_preview===true?async({zone,receipt,fingerprint,confirmed})=>{
            if(zone!==anchor||!current()||confirmed!==true)throw Error('zone scope');
            const result=await this.call('zone_undo_range_confirm',{anchor,receipt,fingerprint,confirmed});
            if(!current())throw Error('zone scope');
            return result;
          }:undefined});
        view.update(payload);
        status.textContent='Letzte zwei Stunden · Aufgezeichnete Zustandswechsel';
      }catch{if(current())status.textContent='Der Zonenverlauf ist gerade nicht verfügbar.';}
      finally{if(current())read.disabled=false;}
    };
    // A close and reopen can be coalesced into one toggle event.
    const observer=new MutationObserver(records=>{
      if(!details.isConnected)return;
      if(records.some(record=>record.oldValue!==null))reset();
      if(details.open)void open({proofs:true});
    });
    const visible=()=>{if(document.visibilityState==='hidden')reset();};
    this.disposeNativeZoneActivity=()=>{observer.disconnect();document.removeEventListener('visibilitychange',visible);connection.removeEventListener?.('disconnected',reset);reset();};
    observer.observe(details,{attributes:true,attributeFilter:['open'],attributeOldValue:true});
    document.addEventListener('visibilitychange',visible);connection.addEventListener?.('disconnected',reset);
    read.onclick=()=>void open({proofs:true});
    // Initial selected-zone display performs exactly one bounded read;
    // optional run receipt hydration remains a deliberate refresh.
    void open();
  }

  mountLegacyHabitusObservation(anchor,data,seq){
    const ha=this.ha,connection=ha?.connection,actor=ha?.user?.id;
    const prepare=ha?.prepareLegacyHabitusObservation;
    const members=new Set(Array.isArray(data?.members)?data.members.map(row=>row?.entity):[]);
    const validated=ids=>Array.isArray(ids)&&ids.length>0&&ids.length<=32&&new Set(ids).size===ids.length&&
      ids.every(id=>typeof id==='string'&&/^light\.[a-z0-9_]{1,128}$/.test(id)&&members.has(id))?
      Object.freeze([...ids]):null;
    let eligible=validated(data?.legacy_habitus_lights);
    if(ha?.panelContract?.legacy!==true||typeof ha.beginLegacyHabitusObservation!=='function'||
      !connection||!actor||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor)||
      (!eligible&&typeof prepare!=='function'))return;
    this.disposeLegacyHabitusPreparation?.();
    const {body}=this.workspaceSection('Habitus · Beobachtung','legacy-habitus-observation');
    const introduction=document.createElement('p'),label=document.createElement('label'),duration=document.createElement('select'),
      start=document.createElement('button'),cancel=document.createElement('button'),status=document.createElement('p');
    introduction.textContent='Erfasst nur Zustandswechsel dieser Zone während des gewählten Zeitraums. Keine Schaltung, keine Empfehlung.';
    label.textContent='Dauer der Beobachtung ';label.append(duration);
    for(const minutes of [5,15,30])duration.add(new Option(minutes+' Minuten',String(minutes)));
    start.type=cancel.type='button';start.textContent='Beobachtung starten';cancel.textContent='Beobachtung abbrechen';
    const verify=document.createElement('button');verify.type='button';verify.textContent='Zugeordnete Leuchten prüfen';
    const showOptions=()=>{label.hidden=start.hidden=!eligible;verify.hidden=!!eligible||typeof prepare!=='function';};
    showOptions();
    cancel.hidden=true;status.setAttribute('role','status');body.append(introduction,verify,label,start,cancel,status);
    let active=null,proofGeneration=0;
    const current=()=>seq===this.seq&&body.isConnected&&!this.offline&&connection.connected===true&&
      actor===this.ha?.user?.id&&connection===this.ha?.connection&&
      this.ha?.panelContract?.legacy===true&&document.visibilityState!=='hidden';
    const clearProof=()=>{
      ++proofGeneration;eligible=null;verify.disabled=false;showOptions();
    };
    verify.onclick=async()=>{
      if(active||!current()||verify.hidden||verify.disabled)return;
      const generation=++proofGeneration;
      verify.disabled=true;status.textContent='Direkt zugeordnete Leuchten werden geprüft …';
      const valid=()=>generation===proofGeneration&&current();
      const lose=()=>{clearProof();status.textContent='Zuordnung bitte erneut prüfen.';};
      const hidden=()=>{if(!current())lose();};
      document.addEventListener('visibilitychange',hidden);
      connection.addEventListener?.('disconnected',lose);
      let ids;
      try{ids=await prepare.call(ha,{anchor,isCurrent:valid});}catch{/* No safe preparation. */}
      finally{
        document.removeEventListener('visibilitychange',hidden);
        connection.removeEventListener?.('disconnected',lose);
      }
      if(!valid()){if(generation===proofGeneration)lose();return;}
      eligible=validated(ids);verify.disabled=false;showOptions();
      status.textContent=eligible?eligible.length+' direkt zugeordnete Leuchten bestätigt.':
        'Keine eindeutig direkt zugeordneten Leuchten verfügbar.';
      if(eligible)duration.focus();
    };
    const losePrepared=()=>{
      if(!current()){
        clearProof();
        if(!body.isConnected)dispose();
      }
    };
    const scopeObserver=new MutationObserver(losePrepared);
    const dispose=()=>{
      document.removeEventListener('visibilitychange',losePrepared);
      connection.removeEventListener?.('disconnected',clearProof);
      scopeObserver.disconnect();clearProof();
      if(active)discard(active,'Beobachtung verworfen.');
      if(this.disposeLegacyHabitusPreparation===dispose)this.disposeLegacyHabitusPreparation=null;
    };
    this.disposeLegacyHabitusPreparation=dispose;
    scopeObserver.observe(this.shadowRoot,{subtree:true,childList:true});
    document.addEventListener('visibilitychange',losePrepared);
    connection.addEventListener?.('disconnected',clearProof);
    const discard=(run,message='')=>{
      if(run!==active)return;
      active=null;clearTimeout(run.timer);run.observer?.disconnect();
      document.removeEventListener('visibilitychange',run.check);
      connection.removeEventListener?.('disconnected',run.lost);
      try{run.handle?.cancel();}catch{/* Already invalidated. */}
      if(body.isConnected){start.disabled=duration.disabled=false;cancel.hidden=true;status.textContent=message;}
    };
    const showAggregate=result=>{
      const fields=['presenceStarts','lightOns','completePresenceWindows','windowsWithLightOn'];
      if(!result||!fields.every(key=>Number.isSafeInteger(result[key])&&result[key]>=0&&result[key]<=4096)||
        result.completePresenceWindows>result.presenceStarts||
        result.windowsWithLightOn>Math.min(result.completePresenceWindows,result.lightOns))
        return 'Keine vollständige Beobachtung verfügbar.';
      const withoutSwitch=result.completePresenceWindows-result.windowsWithLightOn;
      const incomplete=result.presenceStarts-result.completePresenceWindows;
      return 'Beobachtung abgeschlossen. Anwesenheitsbeginn: '+result.presenceStarts+
        ' · Gemeldete Licht-Einschaltungen insgesamt: '+result.lightOns+
        ' · Vollständige 120-Sekunden-Fenster: '+result.completePresenceWindows+
        ' · Davon mit beobachteter Einschaltung: '+result.windowsWithLightOn+
        ' · Davon ohne beobachtete Einschaltung (Gegenbeispiele): '+withoutSwitch+
        ' · Nicht vollständig beobachtete Fenster (unklar): '+incomplete+
        '. Ohne beobachtete Einschaltung heißt nicht, dass es dunkel war. Keine Aussage über die Ursache und keine automatische Empfehlung.';
    };
    cancel.onclick=()=>{if(active)discard(active,'Beobachtung abgebrochen.');};
    start.onclick=async()=>{
      if(active||!eligible||!current())return;
      const minutes=Number(duration.value);
      if(![5,15,30].includes(minutes))return;
      const run={};active=run;start.disabled=duration.disabled=true;cancel.hidden=false;
      status.textContent='Beobachtung wird gestartet …';
      const valid=()=>active===run&&current();
      run.check=()=>{if(!valid())discard(run,'Beobachtung verworfen.');};
      run.lost=()=>discard(run,'Beobachtung verworfen.');
      document.addEventListener('visibilitychange',run.check);
      connection.addEventListener?.('disconnected',run.lost);
      run.observer=new MutationObserver(run.check);
      run.observer.observe(this.shadowRoot,{subtree:true,childList:true});
      const durationMs=minutes*60000;
      let handle;
      try{handle=await ha.beginLegacyHabitusObservation({anchor,ids:eligible,durationMs,isCurrent:valid});}
      catch{/* No observation to display. */}
      if(!valid()){try{handle?.cancel?.();}catch{/* Already invalidated. */}run.check();return;}
      if(typeof handle?.finish!=='function'||typeof handle?.cancel!=='function'){
        try{handle?.cancel?.();}catch{/* An invalid handle cannot be reused. */}
        clearProof();discard(run,'Beobachtung ist nicht verfügbar. Zuordnung bitte erneut prüfen.');return;
      }
      run.handle=handle;status.textContent='Beobachtung läuft · gewählte Dauer ab Start: '+minutes+' Minuten.';
      run.timer=setTimeout(async()=>{
        if(!valid()){run.check();return;}
        let result;
        try{result=await handle.finish();}catch{/* An incomplete result stays unavailable. */}
        if(!valid()){run.check();return;}
        discard(run,showAggregate(result));
      },durationMs);
    };
  }

  mountManualLightObservation(anchor,data,seq,{editor=false}={}){
    if(this.ha?.panelContract?.legacy===true){this.mountLegacyHabitusObservation(anchor,data,seq);return;}
    const actor=this.ha.user?.id,connection=this.ha.connection;
    if(data?.manual_light_observation!==true||this.ha.user?.is_admin!==true||!actor||!connection||
       !/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor))return;
    this.disposeManualObservationStatus?.();
    const {body}=this.workspaceSection('Habitus · Beobachtung','manual-light-observation');
    const introduction=document.createElement('p'),controls=document.createElement('div'),status=document.createElement('p');
    introduction.textContent='Beobachtet 15 Minuten lang Ankünfte und belegte manuelle Einschaltungen in dieser Zone. Es wird nichts geschaltet oder aus fehlenden Ereignissen abgeleitet.';
    status.setAttribute('role','status');
    const confirmations=document.createElement('p'),arrival=document.createElement('p');
    confirmations.hidden=true;arrival.hidden=true;
    const review=document.createElement('div'),draft=document.createElement('label');
    const yaml=document.createElement('textarea'),draftStatus=document.createElement('p');
    draft.textContent='Ungespeicherter Lichtregel-Entwurf';yaml.readOnly=true;yaml.rows=14;
    draft.append(yaml);draft.hidden=true;draftStatus.setAttribute('role','status');
    const assigned=new Set((Array.isArray(data.members)?data.members:[]).map(row=>row?.entity));
    let draftRequest=0;
    const resetDraft=()=>{draftRequest++;review.replaceChildren();draft.hidden=true;yaml.value='';draftStatus.textContent='';};
    const readyTargets=answer=>{
      const proof=answer?.arrival_draft_readiness;
      if(answer?.status!=='observing'||answer.complete_coverage!==false||
        !Number.isSafeInteger(answer.positive_count)||answer.positive_count<0||
        proof?.minimum_distinct_completed_arrivals!==3||!Array.isArray(proof.targets)||proof.targets.length>32||
        !/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor))return [];
      const seen=new Set(),allowed=[];
      for(const row of proof.targets){
        const id=row?.entity,n=row?.attested_completed_arrivals;
        if(typeof id!=='string'||!/^light\.[a-z0-9_]{1,128}$/.test(id)||seen.has(id))return [];
        seen.add(id);
        if(assigned.has(id)&&row.ready_for_review===true&&Number.isSafeInteger(n)&&n>=3&&n<=answer.positive_count)
          allowed.push({id,n});
      }
      return allowed;
    };
    const prepareDraft=(answer)=>{
      const targets=readyTargets(answer);
      if(!targets.length){
        const hint=document.createElement('p');
        hint.textContent='Noch kein Lichtentwurf verfügbar. Ein fehlender Beleg sagt nicht, dass kein Licht eingeschaltet wurde. '+
          'Für „Entwurf prüfen“ braucht dieselbe Lampe drei getrennte, abgeschlossene Ankünfte mit belegtem manuellem Einschalten. '+
          'Prüfe erneut, solange die Beobachtung läuft.';
        review.append(hint);
        return;
      }
      for(const {id,n} of targets){
        const button=document.createElement('button');button.type='button';
        const label=this.ha.states?.[id]?.attributes?.friendly_name||id;
        button.textContent='Entwurf prüfen: '+label+' · '+n+' belegte Ankünfte';
        button.onclick=async()=>{
          if(!current()||button.disabled)return;
          const request=++draftRequest;
          button.disabled=true;draft.hidden=true;yaml.value='';
          draftStatus.textContent='Beleg und Zonenzuordnung werden erneut geprüft …';
          try{
            const fresh=await readExisting(()=>current()&&request===draftRequest);
            if(!current()||request!==draftRequest)return;
            if(!readyTargets(fresh).some(row=>row.id===id&&row.n>=n)){
              draftStatus.textContent='Beleg nicht mehr bestätigt. Kein Entwurf vorbereitet.';return;
            }
            yaml.value=['alias: Habitus - Licht nach Ankunft','triggers:',
              '  - trigger: state','    entity_id: '+anchor,'    from: "off"','    to: "on"',
              'conditions:','  - condition: state','    entity_id: '+id,'    state: "off"',
              'actions:','  - action: light.turn_on','    target:','      entity_id: '+id,
              'mode: single',''].join('\n');
            draft.hidden=false;yaml.focus();
            draftStatus.textContent='Nur prüfen oder kopieren. Keine Automation gespeichert oder aktiviert.';
          }catch{if(current()&&request===draftRequest)draftStatus.textContent='Entwurf nicht bestätigt. Nichts geändert.';}
          finally{if(current()&&button.isConnected)button.disabled=false;}
        };
        review.append(button);
      }
    };
    const doc=body.ownerDocument;
    let generation=0,pending=false,disposed=false,connectionLost=false;
    const current=()=>!disposed&&!connectionLost&&seq===this.seq&&!this.offline&&body.isConnected&&!doc.hidden&&connection.connected===true&&
      (editor?this.nativeView==='rules'&&this.rulesAnchor===anchor:this.anchor===anchor&&!this.room)&&
      this.ha.user?.id===actor&&this.ha.connection===connection&&this.ha.user?.is_admin===true&&this.ha.panelContract?.legacy!==true;
    // One scoped, positive-only status read at a time on this connection.
    // A rapid zone change queues only the still-current destination; an
    // in-flight native WS reply is never reused across route/actor changes.
    const readExisting=async valid=>{
      while(this.manualObservationReadInFlight?.connection===connection){
        await this.manualObservationReadInFlight.done;
        if(!valid())return null;
      }
      if(!valid())return null;
      let finish;const done=new Promise(resolve=>{finish=resolve;});
      const lease={connection,done};this.manualObservationReadInFlight=lease;
      try{return await this.call('manual_light_observation',{anchor,operation:'read'});}
      finally{if(this.manualObservationReadInFlight===lease)this.manualObservationReadInFlight=null;finish();}
    };
    const buttons=[];
    const clearResults=()=>{for(const row of [confirmations,arrival]){row.hidden=true;row.textContent='';}resetDraft();};
    const invalidate=()=>{
      generation++;pending=false;clearResults();status.textContent='Beobachtungsstatus nicht aktuell.';
      for(const item of buttons)item.disabled=!current();
    };
    const visibility=()=>{if(doc.hidden)invalidate();else for(const item of buttons)item.disabled=!current();};
    const disconnected=()=>{connectionLost=true;invalidate();};
    this.disposeManualObservationStatus=()=>{disposed=true;invalidate();doc.removeEventListener('visibilitychange',visibility);
      connection.removeEventListener?.('disconnected',disconnected);};
    doc.addEventListener('visibilitychange',visibility);connection.addEventListener?.('disconnected',disconnected);
    async function run(operation){
      if(!current()||pending)return;
      pending=true;const request=++generation,valid=()=>current()&&request===generation;
      for(const item of buttons)item.disabled=true;clearResults();
      if(operation==='read')status.textContent='Beobachtungsstatus wird gelesen …';
      try{
        const answer=operation==='read'?await readExisting(valid):await this.call('manual_light_observation',{anchor,operation});
        if(!valid())return;
        if(operation==='start'&&answer?.status==='observing'&&answer.minutes===15)status.textContent='Beobachtung läuft für 15 Minuten.';
        else if(operation==='stop'&&answer?.status==='stopped')status.textContent='Beobachtung beendet.';
        else if(operation==='read'&&answer?.status==='observing'&&answer.complete_coverage===false&&Number.isSafeInteger(answer.positive_count)&&answer.positive_count>=0){
          const n=answer.positive_count;
          status.textContent='Beobachtung beim letzten Abruf aktiv.';
          confirmations.textContent='Bisher in dieser Beobachtung bestätigt: '+n+
            (n===1?' manuelle Einschaltung.':' manuelle Einschaltungen.');
          confirmations.hidden=false;
          const count=answer.attested_arrival_count;
          if(Number.isSafeInteger(count)&&count>=0&&count<=n){
            arrival.textContent='Diagnose: '+count+(count===1?' belegte Ankunft':' belegte Ankünfte')+
              ' mit manueller Lichtaktion. Keine Aussage über andere Ankünfte.';
            arrival.hidden=false;
          }
          prepareDraft(answer);
        }else status.textContent='Keine laufende Beobachtung bestätigt.';
      }catch{if(valid())status.textContent='Keine laufende Beobachtung bestätigt.';}
      finally{if(valid()){pending=false;for(const item of buttons)item.disabled=false;}}
    }
    for(const [operation,label] of [['start','Beobachtung starten'],['read','Beobachtung prüfen'],['stop','Beobachtung beenden']]){
      const button=document.createElement('button');button.type='button';button.textContent=label;
      button.onclick=()=>void run.call(this,operation);
      controls.append(button);buttons.push(button);
    }
    body.append(introduction,controls,status,confirmations,arrival,review,draftStatus,draft);
    // Only the ordinary Zone auto-reads an existing observation. Neither a
    // silent start nor renewal/stop, a history expansion or polling is made.
    if(!editor)void run.call(this,'read');
  }

  beginHabitusPreviewScope(anchor,seq,editor=false){
    this.pendingHabitusPreview?.invalidate();
    if(!anchor||!this.ha?.user?.id||this.ha.user.is_admin!==true)return null;
    const authority=this.workspaceHistoryAuthority(seq),connection=authority.connection,doc=this.ownerDocument,
      registry=this.nativeZoneMenuRegistry??0,entities=this.ha.entities;
    let closed=false,section=null,clear=null;
    const current=()=>!closed&&authority.current()&&this.ha.user?.is_admin===true&&
      (this.nativeZoneMenuRegistry??0)===registry&&this.ha.entities===entities&&!doc.hidden&&doc.visibilityState!=='hidden'&&
      (editor?this.nativeView==='rules'&&this.rulesAnchor===anchor:!this.nativeView&&this.anchor===anchor&&!this.room)&&(!section||section.isConnected);
    const invalidate=()=>{if(closed)return;closed=true;doc.removeEventListener('visibilitychange',sync);connection?.removeEventListener?.('disconnected',invalidate);
      if(this.pendingHabitusPreview===scope)this.pendingHabitusPreview=null;
      if(this.disposeHabitusPreview===invalidate){this.disposeHabitusPreview=null;this.syncHabitusPreview=null;}
      clear?.();};
    const sync=()=>{if(!current())invalidate();};
    const scope={current,invalidate,sync,attach:(node,withdraw)=>{
      if(!current()){invalidate();return false;}
      section=node;clear=withdraw;this.disposeHabitusPreview=invalidate;this.syncHabitusPreview=sync;return true;
    },finish:()=>{if(this.pendingHabitusPreview===scope)this.pendingHabitusPreview=null;if(!section)invalidate();}};
    this.pendingHabitusPreview=scope;
    doc.addEventListener('visibilitychange',sync);connection?.addEventListener?.('disconnected',invalidate);
    if(!current())invalidate();
    return scope;
  }
  mountWorkspaceHabitusPreview(anchor,data,seq,scope){
    const cap=data?.habitus_preview;
    const actor=this.ha.user?.id;
    if(!scope?.current()||this.ha.user?.is_admin!==true||typeof actor!=='string'||!actor||cap?.schema!=='pilotsuite/habitus-preview/1'||
      cap.anchor!==anchor||cap.actor!==actor||cap.authorized!==true||typeof cap.revision!=='string'||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(cap.revision)||cap.preview?.status!=='preview'||cap.preview.apply_supported!==false)return;
    const panel=this.workspaceSection('Habitus-Vorschläge','habitus-preview',{hidden:true});
    let card=null;
    const current=()=>scope.current();
    if(!scope.attach(panel.section,()=>{card?.invalidate();panel.body.replaceChildren();panel.section.hidden=true;})){panel.section.remove();return;}
    void (async()=>{
      try{
        const ui=await import('./habitus-native-preview-v1.js');
        if(!current())return;
        card=ui.mountHabitusNativePreview(panel.body,{
          getCurrentZone:()=>current()?anchor:null,
          labelFor:id=>this.ha.states?.[id]?.attributes?.friendly_name||id,
          readPreview:async ({zone,suggestion})=>current()&&zone===anchor&&suggestion===cap.revision?cap.preview:null,
        });
        if(await card.show(anchor,cap.revision)&&current())panel.section.hidden=false;
        else card.invalidate();
      }catch{scope.invalidate();}
    })();
  }
  mountWorkspaceSharedServices(anchor,data,seq,actor,connection){
    // Use the existing server-projected label membership, never a physical
    // area inference or a second media/control inventory.
    if(this.dataset?.pilotAppShell==='true'||this.ha.panelContract?.legacy===true||!actor||
       this.ha.user?.id!==actor||this.ha.connection!==connection||connection?.connected!==true)return;
    const rowsFor=scope=>{
      const membership=scope?.label_membership;
      if(membership?.truncated!==false||!Array.isArray(membership.items)||membership.items.length>512)return [];
      const rows=membership.items.filter(row=>row?.relation==='shared_service');
      if(rows.length>32||rows.some(row=>!(/^(media_player|vacuum)\.[a-z0-9_]{1,128}$/.test(row.entity??'')&&
        Array.isArray(row.label_ids)&&row.label_ids.length===1&&/^[a-z0-9_]{1,128}$/.test(row.label_ids[0])&&
        membership.items.filter(item=>item?.entity===row.entity).length===1)))return [];
      return rows;
    };
    const visibleState=(states,entity)=>{
      const state=Object.hasOwn(states??{},entity)?states[entity]:null;
      return state?.entity_id===entity&&typeof state.state==='string'&&!['unknown','unavailable'].includes(state.state)&&
        !state.attributes?.restored&&!state.attributes?.assumed_state?state:null;
    };
    const rows=rowsFor(data);if(!rows.length)return;
    const existing=new Set([...(data.members??[]),...(data.vacuums??[])].map(row=>row.entity));
    const eligible=rows.filter(row=>!existing.has(row.entity)&&visibleState(this.ha.states,row.entity));if(!eligible.length)return;
    const {section,body}=this.workspaceSection('In mehreren Zonen genutzt','shared-service',{grid:true,hidden:true});
    const note=document.createElement('p');
    note.textContent='Gemeinsam zugeordnet · kein zusätzlicher Schaltzugriff. Die physische Gerätezuordnung bleibt unverändert.';
    section.insertBefore(note,body);
    const admin=this.ha.user?.is_admin;
    const current=()=>seq===this.seq&&section.isConnected&&!this.offline&&!this.nativeView&&this.workspace&&
      this.anchor===anchor&&!this.room&&this.ha.user?.id===actor&&this.ha.user?.is_admin===admin&&
      this.ha.connection===connection&&connection.connected===true;

    let pending=false;
    const syncSection=()=>{section.hidden=![...body.children].some(card=>!card.hidden);};
    for(const row of eligible){
      const entity=row.entity,tag=row.label_ids[0];
      const card=document.createElement('section'),title=document.createElement('h3'),glyph=psZoneGlyph(),name=document.createElement('span'),
        id=document.createElement('p'),open=document.createElement('button'),status=document.createElement('p');
      card.dataset.psSharedService=entity;card.className='ps-device-frame';id.textContent=entity;
      title.append(glyph,name);open.type='button';open.textContent='Original-Entität öffnen';
      open.setAttribute('aria-label','Original-Entität öffnen: '+entity);status.setAttribute('role','status');
      card.append(title,id,open,status);body.append(card);
      let withdrawn=false;
      const valid=()=>current()&&card.isConnected&&!withdrawn&&!!visibleState(this.ha.states,entity);
      card.syncState=states=>{
        const state=visibleState(states,entity);
        if(!current()||withdrawn||!state){card.remove();syncSection();return;}
        const friendly=state.attributes?.friendly_name;
        const label=typeof friendly==='string'&&friendly.trim()&&friendly.length<=160?friendly:entity;
        if(name.textContent!==label)name.textContent=label;
        psSetEntityGlyph(glyph,psEntityGlyph(entity,state));
        open.disabled=pending;
        syncSection();
      };
      open.onclick=async()=>{
        if(pending||!valid())return;
        pending=true;for(const item of [...body.children])item.syncState?.(this.ha.states);
        status.textContent='Gemeinsame Zuordnung wird geprüft …';
        try{
          const fresh=await this.call('workspace',{anchor});
          if(!valid())return;
          if(!rowsFor(fresh).some(item=>item.entity===entity&&item.label_ids[0]===tag)){
            withdrawn=true;return;
          }
          if(!this.openNativeEntity(entity,open))throw Error('original');
          status.textContent='';
        }catch{if(valid())status.textContent='Originaldialog oder Zuordnung nicht bestätigt.';}
        finally{
          pending=false;if(current())for(const item of [...body.children])item.syncState?.(this.ha.states);
        }
      };
      this.workspaceLabelScope?.add(entity);
      card.syncState(this.ha.states);
    }
    syncSection();
  }
  mountWorkspaceMediaCards(anchor,rows,parent,seq,room,initial,shared=null,baseAuthority=this.brainOriginalAuthority(seq)){
    const eligible=rows.filter(row=>/^media_player\.[a-z0-9_]{1,128}$/.test(row?.entity??'')&&
      rows.filter(item=>item?.entity===row.entity).length===1).slice(0,16);
    if(!eligible.length)return new Set();
    const connection=this.ha.connection,doc=this.ownerDocument,authority=this.brainOriginalAuthority(seq);
    let withdrawn=!baseAuthority();
    const current=()=>!withdrawn&&baseAuthority()&&authority()&&this.anchor===anchor&&
      (this.room??null)===room&&parent.isConnected;
    const cards=eligible.map(row=>{
      const slot=document.createElement('section'),status=document.createElement('p');
      slot.dataset.psZoneMediaCard=row.entity;slot.className='ps-device-frame ps-zone-media-card';status.setAttribute('role','status');status.textContent='Mediengerät wird geprüft …';
      const glyph=psZoneGlyph();psSetEntityGlyph(glyph,psEntityGlyph(row.entity,this.ha.states?.[row.entity]));
      const details=this.nativeCardEntityDetails(row.entity,row.name,()=>current()&&slot.isConnected);
      if(details){details.prepend(glyph);slot.append(details);}else slot.append(glyph);slot.append(status);parent.append(slot);
      return {row,slot,status,details,glyph,view:null,siblings:null};
    });
    const withdraw=()=>{
      withdrawn=true;
      for(const {row,slot,status,details,view,siblings} of cards){
        siblings?.destroy();details?.syncDetail(this.ha.states,row.name);view?.destroy();
        status.textContent='Medienzuordnung nicht mehr bestätigt. Zone bei Bedarf erneut öffnen.';
        slot.syncState=undefined;
      }
    };
    const sync=()=>{if(!current())withdraw();};
    const hidden=()=>{if(doc.hidden||doc.visibilityState==='hidden')withdraw();};
    for(const {slot} of cards)slot.syncState=sync;
    this.disposeWorkspaceMedia=()=>{withdraw();doc.removeEventListener('visibilitychange',hidden);
      connection?.removeEventListener?.('disconnected',withdraw);};
    doc.addEventListener('visibilitychange',hidden);connection?.addEventListener?.('disconnected',withdraw);
    if(!current()){withdraw();return new Set(eligible.map(row=>row.entity));}
    void (async()=>{
      try{
        // At most one existing bounded zone-device projection, only when this
        // zone actually contains visible media members. No polling or actions.
        const [module,scope]=await Promise.all([import('./zone-media-detail-v1.js'),
          this.ha.panelContract?.legacy===true?null:initial.device_scope?initial:
            (shared?shared.readDeviceScope('media'):this.call('workspace',{anchor,include_device_scope:true})).catch(()=>null)]);
        if(!current()){withdraw();return;}
        for(const card of cards){
          const {row,slot,status,details,glyph}=card;
          const entity=row.entity;
          const confirmed=this.ha.panelContract?.legacy!==true&&scope?.zone===initial.zone&&
            Array.isArray(scope.members)&&scope.members.filter(item=>item?.entity===entity).length===1&&
            Array.isArray(scope.device_scope?.players)&&scope.device_scope.players.filter(id=>id===entity).length===1;
          const initialCaps=confirmed?this.scopedMediaCapabilities(scope,entity):null;
          const available=caps=>!!caps&&caps.universal_read_only!==true&&(['play','pause','stop','volume','volume_up','volume_down','source','turn_on','turn_off'].some(key=>caps[key]===true)||caps.remote?.authorized===true);
          const writable=available(initialCaps);
          const valid=()=>current()&&slot.isConnected;
          status.textContent=writable||initialCaps?.universal_read_only===true?'':'Nur lesen: Mediensteuerung für diese Zuordnung nicht bestätigt.';
          const view=card.view=module.mountZoneMediaDetail(slot,{anchor,entity,onAction:writable?request=>
            request.entity===entity?this.scopedMediaCommand(anchor,scope,valid,request):null:undefined});
          let prior,priorCaps;
          slot.syncState=states=>{
            if(!valid()){withdraw();return;}
            card.siblings?.update(states);
            const sample=states?.[entity];details?.syncDetail(states,row.name);psSetEntityGlyph(glyph,psEntityGlyph(entity,sample));
            const caps=confirmed?this.scopedMediaCapabilities(scope,entity):null;
            status.textContent=available(caps)||caps?.universal_read_only===true?'':psNativeMediaWitnessRequired(this,scope)?'Aktueller Medienstand für direkte Steuerung nicht bestätigt. Zone erneut öffnen oder Original-Entität verwenden.':'Nur lesen: Mediensteuerung für diese Zuordnung nicht bestätigt.';
            if(sample===prior&&prior!==undefined&&caps===priorCaps)return;prior=sample;priorCaps=caps;
            view.update({anchor,entity,name:row.name,readable:sample?.entity_id===entity,state:sample,
              revision:sample?.last_updated,capabilities:caps??{}});
          };
          this.nativeMediaWitnessProofs?.get(scope)?.onChange(()=>{if(valid())slot.syncState(this.ha.states);});
          slot.syncState(this.ha.states);
        }
        // Display-only grouping: the request's exact current physical registry
        // group AND the authenticated display registry must agree. The App
        // facade currently may lack this map; ordinary originals stay intact.
        const entities=this.ha.entities;
        for(const group of module.scopedMediaSiblingGroups(scope,cards.map(card=>card.row.entity),entities)){
          const owner=cards.find(card=>card.row.entity===group.rows[0].entity);
          if(!owner||!current())continue;
          owner.siblings=module.mountMediaSiblingSummary(owner.slot,{group,entities,
            current:()=>current()&&this.ha.entities===entities&&owner.slot.isConnected,
            focusOriginal:entity=>{
              const card=cards.find(item=>item.row.entity===entity);
              if(!current()||this.ha.entities!==entities||!card?.slot.isConnected)return;
              const heading=card.slot.querySelector('.ps-media-detail h3');if(!heading?.isConnected)return;
              heading.scrollIntoView({block:'nearest'});heading.focus({preventScroll:true});
            }});
          owner.siblings?.update(this.ha.states);
        }
      }catch{if(current())for(const {status} of cards)status.textContent='Medienstatus nicht verfügbar.';else withdraw();}
    })();
    return new Set(eligible.map(row=>row.entity));
  }
  mountWorkspaceCameraCards(anchor,initial,seq,shared,onReady){
    // Camera identities are not general workspace members. The already
    // scheduled Mini device projection supplies the bounded exact roster;
    // never scan the entity state map or fan out from the house overview.
    if(!shared?.current())return;
    const {section,body}=this.workspaceSection('Kameras','camera',{grid:true,hidden:true});
    const doc=this.ownerDocument,entries=[];let disposed=false,observer=null,activeEntry=null,pending=false;
    const current=()=>!disposed&&shared.current()&&seq===this.seq&&section.isConnected;
    const adapter=this.scopedCameraAdapter((zone,entity)=>current()&&zone===anchor&&entries.some(entry=>entry.entity===entity),()=>current()?initial:null);
    const visible=entry=>{
      if(!entry.card.isConnected||doc.hidden||!current())return false;
      if(observer)return entry.visible;
      const rect=entry.card.getBoundingClientRect();return rect.bottom>0&&rect.top<doc.defaultView.innerHeight&&rect.right>0&&rect.left<doc.defaultView.innerWidth;
    };
    const stateAvailable=entry=>{
      const sample=this.ha.states?.[entry.entity];
      return adapter.current(anchor,entry.entity)&&sample?.entity_id===entry.entity&&typeof sample.state==='string'&&
        !['unknown','unavailable'].includes(sample.state)&&!sample.attributes?.restored&&!sample.attributes?.assumed_state;
    };
    const clear=(entry,message)=>{
      entry.generation++;entry.stopWatch?.();entry.stopWatch=null;entry.watchCurrent=null;entry.view?.destroy();entry.view=null;
      if(activeEntry===entry)activeEntry=null;
      entry.expand.hidden=true;entry.expand.setAttribute('aria-pressed','false');entry.expand.textContent='Standbild vergrößern';entry.card.removeAttribute('data-expanded');
      entry.status.textContent=message;entry.open.hidden=false;entry.open.disabled=!visible(entry)||!stateAvailable(entry);
    };
    const clearAll=message=>{for(const entry of entries){entry.attempted=true;clear(entry,message);}};
    async function open(entry){
      if(!visible(entry)||!stateAvailable(entry)||activeEntry===entry||pending)return;
      // At most one private image/registry watch in the visible zone cards.
      if(activeEntry)clear(activeEntry,'Standbild geschlossen. Bei Bedarf erneut anzeigen.');
      activeEntry=entry;pending=true;entry.attempted=true;const generation=++entry.generation;
      const valid=()=>activeEntry===entry&&entry.generation===generation&&visible(entry)&&stateAvailable(entry);
      entry.open.hidden=true;entry.status.textContent='Kamerazugriff wird geprüft …';
      try{
        const [module,access]=await Promise.all([import('./zone-camera-detail-v1.js'),adapter.access(anchor,entry.entity)]);
        if(!valid())return;
        const watchScope=module.cameraWatchScope(access?.scope_watch,anchor,entry.entity);
        // Unlike an explicitly chosen older Brain camera, automatic private
        // previews require confirmed invalidation dependencies, without fallback.
        if(!access?.authorized||!watchScope||typeof access.revision!=='string')throw Error('camera scope');
        const watch=adapter.watch((type,data)=>{
          const identifier={entity_registry_updated:['entity_id','old_entity_id','id','registry_id'],area_registry_updated:['area_id','old_area_id'],device_registry_updated:['device_id','old_device_id'],label_registry_updated:['label_id','old_label_id']}[type];
          const fields=data?.changes&&typeof data.changes==='object'&&!Array.isArray(data.changes)?Object.keys(data.changes):[];
          const entityName=id=>typeof id==='string'&&/^[a-z0-9_]+\.[a-z0-9_]+$/.test(id);
          const identified=type==='entity_registry_updated'?entityName(data?.entity_id)&&(data?.old_entity_id===undefined||entityName(data.old_entity_id)):
            Array.isArray(identifier)&&identifier.some(key=>typeof data?.[key]==='string'&&data[key]);
          const known=Array.isArray(identifier)&&data&&typeof data==='object'&&!Array.isArray(data)&&
            ['create','update','remove'].includes(data.action)&&identified&&(data.action!=='update'||fields.length>0);
          // HA registry changes report the *old* values. A foreign binary
          // sensor or area can acquire a competing owner marker/association
          // even when its previous labels were unrelated. A cosmetic name
          // change proves no such transition; uncertain ownership does not.
          const potentialAnchor=type==='entity_registry_updated'&&[data?.entity_id,data?.old_entity_id]
            .some(id=>typeof id==='string'&&/^binary_sensor\./.test(id));
          const ownershipUncertain=(potentialAnchor||type==='area_registry_updated')&&
            (data?.action==='create'||data?.action==='update'&&fields.some(field=>!['name','icon','aliases'].includes(field)));
          if(activeEntry===entry&&entry.generation===generation&&(!known||ownershipUncertain||module.cameraScopeAffected(watchScope,type,data)))
            clear(entry,'Kamerazugriff oder Zuordnung geändert. Standbild bei Bedarf erneut anzeigen.');
        });
        entry.stopWatch=watch.stop;
        if(!await watch.ready||!valid())throw Error('camera watch');
        entry.watchCurrent=watch.current;
        entry.view=module.mountZoneCameraDetail(entry.picture,{anchor,entity:entry.entity,name:entry.name,showHeading:false,scopeCurrent:valid,
          loadSnapshot:request=>valid()?adapter.snapshot({...request,verifyAccess:record=>JSON.stringify(module.cameraWatchScope(record?.scope_watch,anchor,entry.entity))===JSON.stringify(watchScope)}):null});
        await entry.view.show({depth:'camera-preview',authorized:true,revision:access.revision});
        if(!valid())return;
        if(!entry.picture.querySelector('img'))throw Error('camera picture');
        entry.status.textContent='';entry.expand.hidden=false;
      }catch{if(activeEntry===entry&&entry.generation===generation)clear(entry,'Standbild nicht verfügbar.');}
      finally{pending=false;pump();}
    }
    function pump(){
      if(!observer||!current()||activeEntry||pending)return;
      const next=entries.find(entry=>visible(entry)&&!entry.attempted&&stateAvailable(entry));
      if(next)void open(next);
    }
    const hide=()=>{if(doc.hidden)clearAll('Standbild geschlossen. Bei Bedarf erneut anzeigen.');
      else for(const entry of entries)entry.open.disabled=observer?!visible(entry)||!stateAvailable(entry):!stateAvailable(entry);};
    doc.addEventListener('visibilitychange',hide);
    shared.onInvalidate(reason=>{
      if(disposed)return;
      if(reason!=='registry'){clearAll('Kamerazugriff nicht mehr bestätigt.');return;}
      // A grouped projection retirement is not a camera authorization. Only
      // an already mounted image with its own current exact dependency watch
      // may survive this generic notice; that same hub still delivers the
      // actual event to its scoped listener (relevant/unknown clears there).
      for(const entry of entries){
        entry.attempted=true;
        if(entry===activeEntry&&entry.view&&entry.picture.querySelector('img')&&entry.watchCurrent?.()===true&&visible(entry)&&stateAvailable(entry))continue;
        clear(entry,'Kamerazugriff nicht mehr bestätigt.');
      }
    });
    this.disposeWorkspaceCameras=()=>{disposed=true;observer?.disconnect();doc.removeEventListener('visibilitychange',hide);clearAll('Standbild geschlossen.');};
    void (async()=>{
      try{
        const projection=await shared.readDeviceScope('camera');
        if(!current()||projection?.zone!==initial.zone||!Array.isArray(projection.device_scope?.cameras)||projection.device_scope.cameras.length>16)return;
        const ids=projection.device_scope.cameras.filter(id=>typeof id==='string'&&/^camera\.[a-z0-9_]{1,128}$/.test(id)&&
          projection.device_scope.cameras.filter(other=>other===id).length===1);
        if(!ids.length)return;
        if(typeof IntersectionObserver==='function')observer=new IntersectionObserver(rows=>{
          if(!current())return;
          for(const row of rows){const entry=entries.find(item=>item.card===row.target);if(!entry)continue;
            entry.visible=row.isIntersecting&&row.intersectionRatio>=.01;
            if(!entry.visible&&activeEntry===entry)clear(entry,'Standbild geschlossen. Bei Bedarf erneut anzeigen.');
            entry.open.disabled=!visible(entry)||!stateAvailable(entry);
          }pump();
        },{threshold:[0,.01]});
        for(const entity of ids){
          const name=this.ha.states?.[entity]?.attributes?.friendly_name||entity,card=doc.createElement('article'),title=doc.createElement('h3'),glyph=psZoneGlyph(),
            status=doc.createElement('p'),picture=doc.createElement('div'),action=doc.createElement('button'),expand=doc.createElement('button');
          card.dataset.psZoneCameraCard=entity;card.className='ps-device-frame ps-zone-camera-card';
          title.textContent=name;psSetEntityGlyph(glyph,psEntityGlyph(entity,this.ha.states?.[entity]));title.prepend(glyph);
          status.textContent='Standbild beim Anzeigen';status.setAttribute('role','status');
          action.type=expand.type='button';action.textContent='Standbild anzeigen';action.disabled=true;
          expand.textContent='Standbild vergrößern';expand.hidden=true;expand.setAttribute('aria-pressed','false');
          const entry={entity,name,card,status,picture,open:action,expand,visible:false,attempted:false,generation:0,view:null,stopWatch:null,watchCurrent:null};
          entries.push(entry);action.onclick=()=>void open(entry);
          expand.onclick=()=>{if(!visible(entry)||!entry.view||!picture.querySelector('img'))return;
            const large=card.toggleAttribute('data-expanded');expand.setAttribute('aria-pressed',String(large));expand.textContent=large?'Standbild verkleinern':'Standbild vergrößern';};
          card.syncState=()=>{if(!stateAvailable(entry)&&activeEntry===entry)clear(entry,'Kamera derzeit nicht verfügbar.');
            else if(!action.hidden)action.disabled=observer?!visible(entry)||!stateAvailable(entry):!stateAvailable(entry);};
          card.append(title,status,picture,action,expand);body.append(card);if(observer)observer.observe(card);else action.disabled=!stateAvailable(entry);
        }
        section.hidden=false;onReady?.();
      }catch{/* No confirmed selected-zone camera inventory. */}
    })();
  }
  mountWorkspaceMetricOrder(values,readings,reportTimes){
    // Session-local presentation of the existing concrete metric nodes only.
    // The existing report lifecycle is the authority and withdrawal signal;
    // no separate registry read, listener, timer or persisted profile.
    if(!reportTimes?.current()||readings.length<2||readings.length>4)return;
    const original=[...values.children],doc=this.ownerDocument,kinds=new Set(),ids=new Set();
    if(original.length!==readings.length||original.some((card,i)=>{
      const row=readings[i];
      if(!['temperature','humidity','illuminance','coverage'].includes(row.kind)||kinds.has(row.kind)||ids.has(row.entity)||
         !/^sensor\.[a-z0-9_]{1,128}$/.test(row.entity??'')||card.dataset.psMetricKind!==row.kind||
         card.querySelector('[data-ps-sensor-reading]')?.dataset.psSensorReading!==row.entity||
         card.querySelectorAll('[data-ps-sensor-report-times]').length!==1||
         [...card.querySelectorAll('*')].some(node=>node.localName.includes('-')))return true;
      kinds.add(row.kind);ids.add(row.entity);return false;
    }))return;
    const note=doc.createElement('p'),reset=doc.createElement('button'),controls=new Map();
    note.className='ps-metric-order-note';note.dataset.psMetricOrder='';
    note.textContent='Messwertreihenfolge für diese Ansicht. Nicht gespeichert. ';
    reset.type='button';reset.textContent='Messwertansicht zurücksetzen';note.append(reset);
    let pins=[],closed=false;
    const current=()=>!closed&&values.isConnected&&reportTimes.current()&&original.every(card=>
      card.parentElement===values&&card.querySelector('[data-ps-sensor-report-times]'));
    const arrange=()=>{
      const active=this.shadowRoot.activeElement,desired=[...pins,...original.filter(card=>!pins.includes(card))];
      if(desired.some((card,i)=>values.children[i]!==card))for(const card of desired)if(card.parentElement===values)values.append(card);
      if(active?.isConnected&&values.contains(active))active.focus({preventScroll:true});
      for(const [card,{pin,up,down}] of controls){
        const index=pins.indexOf(card),selected=index>=0;
        pin.setAttribute('aria-pressed',String(selected));pin.textContent=selected?'Lösen':'Anheften';
        up.hidden=down.hidden=!selected;
        up.setAttribute('aria-disabled',String(index<=0));down.setAttribute('aria-disabled',String(index<0||index>=pins.length-1));
      }
      reset.setAttribute('aria-disabled',String(!pins.length));
    };
    const dispose=()=>{
      if(closed)return;closed=true;pins=[];
      const active=this.shadowRoot.activeElement,activeCard=original.find(card=>controls.get(card)?.row.contains(active));
      if(values.isConnected)arrange();
      for(const {row} of controls.values())row.remove();note.remove();
      if(activeCard?.isConnected)activeCard.querySelector('.ps-inline-history')?.focus({preventScroll:true});
    };
    const move=(card,step)=>{
      if(!current()){dispose();return;}
      const index=pins.indexOf(card),next=index+step;
      if(index<0||next<0||next>=pins.length)return;
      [pins[index],pins[next]]=[pins[next],pins[index]];arrange();
    };
    for(const card of original){
      const row=doc.createElement('dd'),pin=doc.createElement('button'),up=doc.createElement('button'),down=doc.createElement('button');
      row.className='ps-metric-order-actions';pin.type=up.type=down.type='button';
      const name=card.querySelector('dt')?.textContent?.trim()||card.dataset.psMetricKind;
      pin.dataset.psMetricPin=card.dataset.psMetricKind;
      pin.setAttribute('aria-label',name+' für diese Ansicht anheften oder lösen');
      up.setAttribute('aria-label',name+' nach oben');down.setAttribute('aria-label',name+' nach unten');up.textContent='↑';down.textContent='↓';
      pin.onclick=()=>{
        if(!current()){dispose();return;}
        pins=pins.includes(card)?pins.filter(item=>item!==card):[...pins,card];arrange();
      };
      up.onclick=()=>move(card,-1);down.onclick=()=>move(card,1);
      row.append(pin,up,down);card.append(row);controls.set(card,{row,pin,up,down});
    }
    reset.onclick=()=>{if(!current()){dispose();return;}pins=[];arrange();};
    values.before(note);arrange();reportTimes.onOrderWithdraw(dispose);
  }
  mountPresentationLayout(values,{anchor,seq,offered}){
    // The App cannot supply an entity, label, action, selector or URL. It may
    // only reorder the already rendered native metric cards and select one
    // of two host-owned spacing variants. No read is made on legacy or App
    // surfaces, and the default layout is immediately usable while waiting.
    if(offered!==true||this.dataset.pilotAppShell==='true'||this.ha?.user?.is_admin!==true||this.ha?.panelContract?.legacy===true)return;
    this.disposePresentationLayout?.();
    const ha=this.ha,connection=ha.connection,actor=ha.user?.id,doc=this.ownerDocument;
    const original=[...values.children],kinds=['temperature','humidity','illuminance','coverage'];
    if(!actor||!connection||!original.length||original.some(card=>!kinds.includes(card.dataset.psMetricKind)))return;
    let closed=false;
    const current=()=>!closed&&this.isConnected&&values.isConnected&&!this.offline&&!doc.hidden&&this.seq===seq&&this.anchor===anchor&&!this.room&&
      this.ha?.user?.id===actor&&this.ha?.user?.is_admin===true&&this.ha?.connection===connection&&connection.connected===true&&this.ha?.panelContract?.legacy!==true;
    const restore=()=>{
      const active=this.shadowRoot.activeElement;
      if(values.dataset.psPresentationVersion){
        if(values.isConnected)for(const card of original)if(card.parentElement===values)values.append(card);
        delete values.dataset.psPresentationVersion;delete values.dataset.psSummaryDensity;
        if(active?.isConnected&&values.contains(active))active.focus({preventScroll:true});
      }
    };
    const dispose=()=>{if(closed)return;closed=true;connection.removeEventListener?.('disconnected',dispose);doc.removeEventListener('visibilitychange',visibility);restore();};
    const visibility=()=>{if(doc.hidden)dispose();};
    this.disposePresentationLayout=dispose;
    connection.addEventListener?.('disconnected',dispose);doc.addEventListener('visibilitychange',visibility);
    if(!current()){dispose();return;}
    void (async()=>{
      try{
        const result=await this.call('presentation_zone_layout',{});
        if(!current()||!result||Object.keys(result).sort().join(',')!=='layout,version'||typeof result.version!=='string'||!/^0\.1\.0-alpha\.[1-9][0-9]{0,3}$/.test(result.version))return;
        const layout=result.layout;
        if(!layout||Object.keys(layout).sort().join(',')!=='density,order,schema'||layout.schema!=='pilotsuite/zone-summary-layout/1'||
          !Array.isArray(layout.order)||layout.order.length!==4||new Set(layout.order).size!==4||layout.order.some(key=>!kinds.includes(key))||!['standard','compact'].includes(layout.density))return;
        // Never interrupt a user's focused chart or move a card once the
        // current view has changed. Only the original DOM nodes are moved.
        if(values.contains(this.shadowRoot.activeElement)||values.children.length!==original.length||original.some(card=>card.parentElement!==values))return;
        const sorted=original.slice().sort((a,b)=>layout.order.indexOf(a.dataset.psMetricKind)-layout.order.indexOf(b.dataset.psMetricKind));
        if(sorted.some((card,i)=>values.children[i]!==card))for(const card of sorted)values.append(card);
        values.dataset.psSummaryDensity=layout.density;values.dataset.psPresentationVersion=result.version;
      }catch{/* Default native rendering remains intact. */}
    })();
  }
  async showWorkspace({focus=false,device=null,focusGuard=null}={}){
    this.setNativeWorkspaceView('zones');
    const seq=++this.seq,anchor=this.anchor,scopeActor=this.ha.user?.id,scopeConnection=this.ha.connection,basis=this.nativeZoneJumpBasis();
    clearTimeout(this.workspaceLabelTimer);
    this.workspaceLabelPending=null;this.workspaceLabelInteracted=false;this.workspaceLabelScope=null;
    this.draw('Habitus-Zonen','Zonen und Geräte werden geprüft …');
    const habitusPreviewScope=this.beginHabitusPreviewScope(anchor,seq),miniReadAuthority=this.brainOriginalAuthority(seq),doc=this.ownerDocument;
    let miniReadHidden=false,reportTimes=null;
    const reportAuthority=this.workspaceHistoryAuthority(seq),reportEntities=this.ha?.entities,reportRegistry=this.nativeZoneMenuRegistry??0;
    let reportWithdrawn=false;
    const reportCurrent=()=>{
      if(miniReadHidden||!reportAuthority.current()||this.ha?.entities!==reportEntities||(this.nativeZoneMenuRegistry??0)!==reportRegistry)reportWithdrawn=true;
      return !reportWithdrawn;
    };
    const reportScope={entities:reportEntities,current:reportCurrent};
    if(anchor){this.pendingSensorReportTimes=reportCurrent;reportScope.schedule=this.captureWorkspaceScheduleScope(anchor,reportScope);this.pendingScheduleWindows=reportScope.schedule;
      if(this.dataset?.pilotAppShell==='true'){reportScope.appReport=this.captureAppWorkspaceStateScope(anchor,seq,reportScope,'report');this.pendingAppReportTimes=reportScope.appReport;reportScope.departure=this.captureAppWorkspaceStateScope(anchor,seq,reportScope,'departure');this.pendingDepartureScope=reportScope.departure;reportScope.health=this.captureAppWorkspaceStateScope(anchor,seq,reportScope,'health');this.pendingHealthScope=reportScope.health;}}
    const hideMiniRead=()=>{if(doc.hidden||doc.visibilityState==='hidden'){miniReadHidden=true;this.pendingAnatomyOverview?.sync();reportTimes?.dispose();}};
    const miniOriginalAuthority=()=>!miniReadHidden&&miniReadAuthority();
    let shortcutReceipt=null,shortcutOrdinary=null,shortcutPrimary=null;
    const shortcutConsumers=new Set();
    const shortcuts={get:()=>shortcutReceipt,listen:callback=>shortcutConsumers.add(callback)};
    const publishShortcuts=receipt=>{
      if(receipt){
        const missing=!Object.hasOwn(shortcutOrdinary??{},'visual_instance_id')&&!Object.hasOwn(receipt.scope??{},'visual_instance_id');
        if(!this.workspaceShortcutInstance(shortcutOrdinary,receipt.scope,shortcutPrimary))receipt=null;
        else if(missing){const original=receipt.current;receipt={...receipt,primaryCurrent:shortcutPrimary,
          current:()=>shortcutPrimary?.()===true&&original()===true,requiresPrimary:true};}
      }
      shortcutReceipt=receipt;
      for(const callback of shortcutConsumers)try{callback();}catch{/* Keep the normal Mini independent of optional presentation. */}
    };

    if(anchor)doc.addEventListener('visibilitychange',hideMiniRead);
    // The House roster/observation projection belongs to the source used
    // before this asynchronous read, not whatever registry exists at mount.
    const houseAuthority=!anchor?this.workspaceHistoryAuthority(seq):null,
      houseRegistry=this.nativeZoneMenuRegistry??0,houseEntities=this.ha?.entities;
    let houseWithdrawn=false;
    const houseRead=houseAuthority?()=>{
      if(!houseAuthority.current()||this.anchor||this.nativeView||this.ha?.entities!==houseEntities||
        (this.nativeZoneMenuRegistry??0)!==houseRegistry)houseWithdrawn=true;
      return !houseWithdrawn;
    }:null;
    if(houseRead)this.pendingHouseObservation=houseRead;
    const appHousePresence=!anchor&&this.dataset?.pilotAppShell==='true'?this.captureAppHousePresence(seq):null;
    // The Habitus overview already has the complete authorized roster. Seed
    // the same browser-local anatomical preference here, rather than forcing
    // a first visit to the separate Brain tab. Never allocate from a Mini.
    let anatomyOverview=null;
    if(!anchor&&this.ha.user?.is_admin===true&&this.ha.panelContract?.legacy!==true){
      const controller=new AbortController();
      let finish;
      const withdrawn=new Promise(resolve=>{finish=resolve;});
      const current=()=>!controller.signal.aborted&&miniOriginalAuthority()&&houseRead?.()===true;
      const cancel=()=>{controller.abort();finish(null);};
      anatomyOverview={controller,withdrawn,current,cancel,sync:()=>{if(!current())cancel();}};
      this.pendingAnatomyOverview=anatomyOverview;
      doc.addEventListener('visibilitychange',hideMiniRead);hideMiniRead();
    }
    // Preserve a deliberate focus move away from the loading view.
    const expectedFocus=focus?this.ownerDocument?.activeElement:null;
    const focusLocation=()=>{
      if(!expectedFocus||this.ownerDocument.activeElement!==expectedFocus||(focusGuard&&!focusGuard()))return;
      const title=this.shadowRoot.querySelector('h1');
      if(!title?.getClientRects().length)return;
      title.tabIndex=-1;title.dataset.psLocationHeading='zone';
      title.focus({preventScroll:true});title.scrollIntoView({block:'start'});
    };
    try{
      // The App's already shared registry witness is confirmed before this
      // exact ordinary request. Denied/timeout only withholds each feature.
      if(reportScope.schedule?.ready||reportScope.appReport?.ready||reportScope.departure?.ready||reportScope.health?.ready)await Promise.all([reportScope.schedule?.ready,reportScope.appReport?.ready,reportScope.departure?.ready,reportScope.health?.ready]);
      if(appHousePresence)await appHousePresence.ready;
      if(seq!==this.seq||this.offline)return;
      if(anchor&&this.dataset?.pilotAppShell==='true')shortcutPrimary=this.captureWorkspaceShortcutPrimary(anchor,seq,reportScope,miniOriginalAuthority,
        ()=>{if(shortcutReceipt?.requiresPrimary)publishShortcuts(null);});
      const data=await this.call('workspace',anchor?{anchor}:{include_overview_context:true});
      shortcutOrdinary=data;
      if(seq!==this.seq||this.offline)return;
      this.workspaceLabelScope=anchor?new Set([anchor,...(data.members??[]).map(row=>row.entity),...psCoverRows(data.covers).map(row=>row.entity)]):
        new Set((data.zones??[]).map(row=>row.anchor));
      if(!anchor){
        if(anatomyOverview){
          // Do not delay a usable overview indefinitely for local assets or
          // another tab's Web Lock. Cancellation also makes a late lock
          // callback ineligible to write through the preference's own gate.
          const timeout=setTimeout(anatomyOverview.cancel,1200);
          try{
            await Promise.race([anatomyOverview.withdrawn,this.prepareNativeAnatomy(data,anatomyOverview.current,
              {full:true,signal:anatomyOverview.controller.signal})]);
          }finally{clearTimeout(timeout);anatomyOverview.cancel();
            if(this.pendingAnatomyOverview===anatomyOverview)this.pendingAnatomyOverview=null;}
          if(seq!==this.seq||this.offline)return;
        }
        this.setNativeZoneMenuRows(data.zones,basis);
        if(this.dataset.pilotAppShell==='true')this.dispatchEvent(new CustomEvent('ps-native-zone-menu',{detail:data.zones}));
        this.draw('Habitus-Zonen',data.zones.length?'Anwesenheit auf einen Blick. Öffne eine Zone für Geräte und Messwerte.':
          'Keine bestätigten Habitus-Zonen verfügbar.');
        if(!data.zones.length&&this.ha.user?.is_admin===true){
          const help=document.createElement('p');
          help.textContent='Prüfe in Home Assistant die Bereichszuordnung des Präsenzsensors und die Habitus-Labels. PilotSuite legt hier keine Zone an.';
          if(this.ha.panels?.['pilotsuite-dokumentation']?.url_path==='pilotsuite-dokumentation'){
            const link=document.createElement('a');
            link.href='/pilotsuite-dokumentation';link.textContent='PilotSuite-Dokumentation öffnen';
            if(this.dataset.pilotAppShell!=='true')link.onclick=event=>{
              event.preventDefault();if(link.isConnected&&seq===this.seq)void this.openNativeUtility('pilotsuite-dokumentation',link);
            };
            help.append(' ',link,' und im Inhaltsverzeichnis „Zonen, Geräte und Labels“ wählen.');
          }
          this.shadowRoot.append(help);
        }
        const observationsCurrent=houseRead?.()===true;
        const appPresence=this.dataset?.pilotAppShell==='true';
        const presenceCurrent=observationsCurrent&&(!appPresence||appHousePresence?.current()===true);
        // Both existing House axes share the ONE already confirmed roster
        // witness. A still-updating weather State alone cannot prove that
        // its reserved reference marker remains unique/current.
        const weatherMounted=this.mountHouseWeather(data.weather_observation,{sourceCurrent:presenceCurrent,houseWitness:appHousePresence});
        const presenceMounted=this.workspaceZoneCards(data.zones,{presenceObservation:presenceCurrent?data.presence_observation:null,
          presenceWitness:appHousePresence});
        if(presenceCurrent&&(presenceMounted||weatherMounted)&&appHousePresence){
          appHousePresence.take(()=>this.syncWorkspacePresence());
          this.syncWorkspacePresence();
        }
        focusLocation();
        this.workspaceLabelReady=seq;this.queueWorkspaceLabelRefresh();
        return;
      }
      const room=(data.subrooms??[]).find(row=>row.path===this.room);
      const roomUnavailable=!!this.room&&!room;
      if(roomUnavailable)this.room=null;
      const allowed=room?new Set(room.entities):null;
      const inRoom=row=>!allowed||allowed.has(row.entity);
      const notice=this.endOutcomeUnknown?' Voriger Skriptaufruf nicht bestätigt. Es wurde nichts erneut ausgeführt.':'';
      const button=this.draw(room?.name||this.workspaceZoneMenuName(data.zone),(roomUnavailable?'Dieser Teilraum ist nicht mehr bestätigt. Du siehst die Gesamtzone. ':'')+(data.presence==='unknown'?'Anwesenheit unbekannt. Bedienung erst nach aktueller Bestätigung.':
        'Messwerte und Geräte dieser Zone.')+notice);
      if(room)this.mountWorkspaceLocationNav(anchor,data,room);
      const shared=!room&&this.ha.user?.is_admin===true&&this.ha.panelContract?.legacy!==true?this.zoneBrainReadScope(anchor,seq):null;
      if(shared)this.disposeZoneBrainReads=shared.dispose;
      const overview=this.workspaceZoneContext(anchor,data,room,{defer:!room});
      let syncMiniControl=null;
      if(!room){
        overview.presence.classList.add('ps-zone-presence-first');
        this.shadowRoot.append(overview.presence);this.syncWorkspacePresence();
        syncMiniControl=this.mountNativeMiniBrain(anchor,data,seq,shared,miniOriginalAuthority,publishShortcuts);
        this.mountWorkspaceLocationNav(anchor,data,room);
        this.shadowRoot.append(overview.context);
      }
      focusLocation();
      if(!room&&this.ha.user?.is_admin)this.mountWorkspaceRuns(anchor,seq,shared);
      const refreshJumps=data.presence==='unknown'?null:this.mountWorkspaceJumps(seq,room);
      const syncJumps=refreshJumps?()=>{refreshJumps();syncMiniControl?.();}:null;
      if(!room)this.mountWorkspaceScheduleWindows(anchor,data,seq,reportScope,overview.context,overview.evidence);
      if(!room)reportTimes=this.mountWorkspaceReportTimes(anchor,data,seq,reportScope,()=>doc.removeEventListener('visibilitychange',hideMiniRead));
      const readouts={temperature:'Temperatur',humidity:'Luftfeuchte',illuminance:'Helligkeit',coverage:'Ausleuchtungsgrad · Ist'};
      const readings=(room?[]:data.readings??[]).filter(row=>Object.hasOwn(readouts,row.kind)&&Number.isFinite(row.value));
      if(readings.length){
        const values=document.createElement('dl'),inline=[];values.className='metric-grid';values.setAttribute('aria-label',
          data.readings_origin==='existing_zone_summary'?'Zusammengefasste Zonenwerte':'Zonenwerte');
        const observation=data.light_observation;
        for(const row of readings){
          const card=document.createElement('div'), label=document.createElement('dt'),value=document.createElement('dd'),
            icon=psZoneGlyph(),caption=document.createElement('span');
          card.dataset.psMetricKind=row.kind;caption.textContent=readouts[row.kind];label.append(icon,caption);
          this.mountWorkspaceReading(value,row,{metric:true,glyphNode:icon});
          value.title=row.name;card.append(label,value);
          const link=this.workspaceHistoryButton(anchor,null,row);
          if(link){
            const action=document.createElement('dd');action.append(link);card.append(action);
            const units={temperature:['°C','°F'],humidity:['%'],illuminance:['lx','lux'],coverage:['%']};
            if(Object.hasOwn(units,row.kind)&&units[row.kind].includes(row.unit)){
              const chart=document.createElement('span'),caption=document.createElement('span');
              chart.className='ps-inline-history-plot';chart.textContent='Verlauf beim Anzeigen';
              caption.className='ps-inline-history-caption';caption.textContent='Letzte 6 Stunden · Details ›';
              link.classList.add('ps-inline-history');link.replaceChildren(chart,caption);inline.push({row,chart,reading:value});
            }
          }
          const observed=observation?.basis==='workspace_reference_readings_only'&&
            (row.kind==='illuminance'||row.kind==='coverage')?observation[row.kind]:null;
          if(observed?.status==='observed'&&observed.entity===row.entity&&observed.unit===row.unit&&
             observed.value===row.value&&typeof row.name==='string'&&row.name.trim()&&
             readings.filter(item=>item.kind===row.kind).length===1){
            const reference=document.createElement('dd');reference.className='ps-light-reference';
            reference.textContent='Referenz: '+row.name+(row.kind==='coverage'?' · Messwert, kein Sollwert':'');
            card.append(reference);
          }
          reportTimes?.append(card,row,{reference:true});
          values.append(card);
        }
        overview.context.insertBefore(values,overview.evidence);
        this.mountWorkspaceInlineHistory(anchor,values,inline,seq);
        this.mountPresentationLayout(values,{anchor,seq,offered:data.presentation_zone_layout});
        if(data.presentation_zone_layout!==true)this.mountWorkspaceMetricOrder(values,readings,reportTimes);
      }
      if(!room)this.mountZoneSensorHealth(anchor,data.sensors,seq,overview.context,overview.evidence,{scope:reportScope.health,data});
      if(!room)this.mountWorkspaceRooms(anchor,data.subrooms);
      if(!room)this.mountNativeZoneActivity(anchor,data,seq);
      if(!room)this.mountWorkspaceHabitusPreview(anchor,data,seq,habitusPreviewScope);
      if(!room)this.mountManualLightObservation(anchor,data,seq);

      const summaryIds=new Set(readings.map(row=>row.entity).filter(Boolean));
      const assignedSensors=(data.sensors?.items??[]).filter(inRoom);
      const visibleSensors=assignedSensors.filter(row=>!summaryIds.has(row.entity));
      if(visibleSensors.length||data.sensors?.truncated)
        this.mountWorkspaceSensors(visibleSensors,{anchor,room:room?.path??null,
          additional:assignedSensors.length>visibleSensors.length,truncated:!!data.sensors?.truncated,reportTimes});
      reportTimes?.finish();
      if(!room)this.mountWorkspaceSensorComparison(anchor,data,seq);
      if(!room)this.mountWorkspaceSharedServices(anchor,data,seq,scopeActor,scopeConnection);
      if(data.presence==='unknown'){
        button('Bedienung erneut prüfen',()=>this.showWorkspace());
        this.workspaceLabelReady=seq;this.queueWorkspaceLabelRefresh();
        return;
      }
      const quick=this.workspaceSection(room?'Aktionen im Teilraum':'Schnellaktionen','quick',{hidden:true});
      quick.body.className='ps-action-grid';
      const media=this.workspaceSection('Wiedergabe','media',{hidden:true,grid:true});
      this.mountZoneDashboardButtons(anchor,quick.body,seq,room?.path,media.body).then(syncJumps);
      const scenes=(data.scenes??[]).filter(inRoom);
      const dryScenes=!room?(data.dry_scenes??[]).filter(row=>row?.dry_only===true):[];
      const departureContext=!room?this.departureWorkspaceContext(anchor,data,reportEntities,reportCurrent,reportScope.departure):null;
      const ordinaryDryScope=!room?this.ordinarySavedSceneDryScope(data,reportCurrent,reportScope.departure):undefined;
      const favorites=scenes.some(row=>row.from_dashboard===true)
        ?this.workspaceSection('Szenenfavoriten','scene-favorite',{grid:true,hidden:true}):null;
      let openedDevice=false;
      const thermostats=(data.thermostats??[]).filter(inRoom);
      if(thermostats.length){
        const {body}=this.workspaceSection('Raumklima','climate',{grid:true});
        for(const row of thermostats){
          const card=this.mountThermostat(anchor,row,seq,body);
          if(row.entity===device&&card?.isConnected){
            card.tabIndex=-1;card.focus({preventScroll:true});card.scrollIntoView({block:'start'});openedDevice=true;
          }
        }
      }
      const controlRow=(parent,row,caption)=>{
        const details=document.createElement('details'),summary=document.createElement('summary');
        summary.textContent=caption;details.append(summary);parent.append(details);
        details.addEventListener('toggle',()=>{
          if(!details.open){details.querySelector('ps-zone-action')?.remove();return}
          if(!details.isConnected||details.querySelector('ps-zone-action'))return;
          if(row.entity.startsWith('fan.')&&this.ha.panelContract?.legacy!==true){
            if(data.members.filter(item=>item.entity===row.entity).length!==1)return;
            const control=this.createWorkspaceDeviceControl(anchor,row,()=>seq===this.seq&&!this.offline&&details.isConnected&&details.open,
              {guardParent:true,requireState:false,openDetails:true});if(control)details.append(control);return;
          }
          const control=document.createElement('ps-zone-action');
          control.embedded={anchor,entity:row.entity};control.hass=this.ha;details.append(control);
        });
      };
      const shown=new Set();
      if(!room&&psManualLighting(data.manual_lighting)){
        const {body}=this.workspaceSection('Manueller Modus','manual',{grid:true});
        const card=this.mountManualModeReading(anchor,data.manual_lighting,seq,body);if(card)shown.add(data.manual_lighting.helper);
      }
      if(!room)for(const role of ['dynamic','mood']){
        const row=data.lighting_preferences?.[role];
        if(row?.entity?.startsWith('input_boolean.'))shown.add(row.entity);
      }
      const covers=psCoverRows(data.covers).filter(inRoom);
      if(covers.length){const {body}=this.workspaceSection('Beschattung','cover',{grid:true});
        for(const row of covers)this.mountCoverReading(anchor,row,seq,body);}
      if(!room&&shared)this.mountWorkspaceCameraCards(anchor,data,seq,shared,syncJumps);
      if(!data.members.some(inRoom)&&!thermostats.length&&!(data.vacuums??[]).some(inRoom)&&!covers.length){
        const p=document.createElement('p');p.textContent='Keine bestätigten Geräte zur Bedienung verfügbar.';this.shadowRoot.append(p);
      }
      const groups=[['Licht','light',row=>row.entity.startsWith('light.')],['Schalter und Steckdosen','switch',row=>row.entity.startsWith('switch.')],['Weitere Bedienung','other',()=>true]];
      let inlineBudget=8;
      for(const [caption,kind,include] of groups){
        const rows=data.members.filter(row=>inRoom(row)&&!shown.has(row.entity)&&include(row));
        if(!rows.length)continue;
        const {section,body}=this.workspaceSection(caption,kind,{grid:kind!=='other'});
        if(caption==='Weitere Bedienung'){
          const media=this.mountWorkspaceMediaCards(anchor,rows,body,seq,room?.path??null,data,shared,miniOriginalAuthority);
          let fanBudget=4;
          for(const row of rows){shown.add(row.entity);if(media.has(row.entity))continue;
            if(fanBudget>0&&row.entity.startsWith('fan.')&&this.ha.panelContract?.legacy!==true&&data.members.filter(item=>item.entity===row.entity).length===1){
              const control=this.createWorkspaceDeviceControl(anchor,row,()=>seq===this.seq&&!this.offline&&body.isConnected,
                {guardParent:true,requireState:false,openDetails:true});
              if(control){fanBudget--;body.append(control);if(row.entity===device){control.tabIndex=-1;control.focus({preventScroll:true});openedDevice=true;}continue;}
            }
            controlRow(body,row,row.name);
          }
          continue;
        }
        for(const row of rows)shown.add(row.entity);
        const grid=body,order=new Map(rows.map((row,index)=>[row.entity,index])),mounted=new Map();
        const queue=rows.slice(),more=document.createElement('button');
        const active=()=>seq===this.seq&&!this.offline&&section.isConnected;
        const updateMore=()=>{
          more.hidden=queue.length===0;
          more.textContent=`Weitere Geräte anzeigen (${queue.length})`;
        };
        const single=row=>{
          const existing=mounted.get(row.entity);
          if(existing)return existing;
          const control=this.createWorkspaceDeviceControl(anchor,row,active,{requireState:false,openDetails:true});
          if(!control)return null;
          const next=[...mounted.values()].filter(item=>order.get(item.embedded.entity)>order.get(row.entity))
            .sort((a,b)=>order.get(a.embedded.entity)-order.get(b.embedded.entity))[0];
          if(next)grid.insertBefore(control,next);else grid.append(control);
          mounted.set(row.entity,control);return control;
        };
        const reveal=control=>{
          if(!control?.isConnected)return;
          control.tabIndex=-1;control.focus({preventScroll:true});control.scrollIntoView({block:'start'});
        };
        const mount=(count,moveFocus=false)=>{
          if(!active())return 0;
          const controls=queue.splice(0,count).map(single);
          updateMore();
          if(moveFocus)reveal(controls[0]);
          return controls.length;
        };
        more.type='button';more.onclick=()=>mount(8,true);section.append(more);
        inlineBudget-=mount(caption==='Licht'?Math.min(6,inlineBudget):inlineBudget);
        if((kind==='light'||kind==='switch')&&device){
          const target=rows.find(row=>row.entity===device);
          if(target){
            const index=queue.indexOf(target);
            if(index>=0)queue.splice(index,1);
            const control=single(target);updateMore();reveal(control);openedDevice=true;
          }
        }
        if(queue.length)this.mountWorkspaceDeviceFinder(section,caption,rows,row=>{
          if(!active())return;
          const index=queue.indexOf(row);
          if(index>=0)queue.splice(index,1);
          const control=single(row);updateMore();reveal(control);
        },!room&&shared?{data,anchor,seq,receipt:shortcuts}:null);
      }

      const vacuums=(data.vacuums??[]).filter(inRoom);
      if(vacuums.length){
        const {body}=this.workspaceSection('Reinigung','vacuum',{grid:true});
        for(const row of vacuums){
          const card=this.mountVacuum(anchor,row,seq,body);
          if(row.entity===device&&card?.isConnected){
            card.tabIndex=-1;card.focus({preventScroll:true});card.scrollIntoView({block:'start'});openedDevice=true;
          }
        }
      }
      const captureHere=!room&&this.ha.user?.is_admin===true;
      if(scenes.length||dryScenes.length||captureHere){
        const {section,body}=this.workspaceSection('Szenen','scene',{grid:true});
        const capture=captureHere?this.mountNativeSceneCapture(anchor,seq,data,section):null;
        const sceneIds=new Set(),sceneCards=new Map();let sceneTarget=null;
        const moveFavorites=()=>{
          if(!favorites){section.hidden=!body.childElementCount&&!capture;return;}
          const cards=[...body.children,...favorites.body.children].sort((a,b)=>
            Number(a.dataset.psSceneOrder)-Number(b.dataset.psSceneOrder));
          for(const [target,requested] of [[body,false],[favorites.body,true]]){
            const wanted=cards.filter(card=>(card.dataset.psScenePinned==='true')===requested);
            if(wanted.length!==target.children.length||wanted.some((card,i)=>target.children[i]!==card))
              for(const card of wanted)target.append(card);
          }
          section.hidden=!body.childElementCount&&!capture;favorites.section.hidden=!favorites.body.childElementCount;
          syncJumps?.();
        };
        if(room)scenes.sort((a,b)=>Number(b.view===room.path)-Number(a.view===room.path));
        for(const row of scenes)if(!sceneIds.has(row.entity)){
          sceneIds.add(row.entity);
          const card=this.mountScene(anchor,row,seq,body,{onPinChange:moveFavorites,draftSave:data.managed_scene_edited_save===true,departureContext:row.from_dashboard===true?null:departureContext,ordinaryDryCurrent:ordinaryDryScope?.(row)});
          sceneCards.set(row.entity,card);
          if(row.entity===device)sceneTarget=card;
        }
        for(const row of dryScenes)this.mountScene(anchor,row,seq,body,{departureContext});
        moveFavorites();
        if(!room)this.mountAtmosphereScenePreview(anchor,seq,section,body,scenes,sceneCards,miniOriginalAuthority,shared);
        if(sceneTarget?.isConnected){
          sceneTarget.tabIndex=-1;sceneTarget.focus({preventScroll:true});sceneTarget.scrollIntoView({block:'start'});openedDevice=true;
        }
      }
      if(device&&!openedDevice){
        const note=document.createElement('p');note.setAttribute('role','status');
        note.textContent=(device.startsWith('scene.')?'Die Szenenkarte':'Die Gerätekarte')+' ist in dieser Zone nicht mehr verfügbar.';
        this.shadowRoot.append(note);
      }
      if(!room){
        const {body}=this.workspaceSection('Zonenende','end');
        this.zoneEndStatus(anchor,body,seq);
      }
      syncJumps?.();
      this.workspaceLabelReady=seq;this.queueWorkspaceLabelRefresh();

    }catch{
      if(seq!==this.seq||this.offline)return;
      const button=this.draw('Habitus-Zonen','Keine bestätigte Zuordnung. Prüfe Verbindung und Freigabe.');
      button('Erneut versuchen',()=>this.showWorkspace());
      if(anchor)button('Alle Zonen',()=>this.selectWorkspaceLocation(null));
      focusLocation();
    }finally{habitusPreviewScope?.finish();if(this.pendingSensorReportTimes===reportCurrent)this.pendingSensorReportTimes=null;if(this.pendingScheduleWindows===reportScope.schedule)this.pendingScheduleWindows=null;if(this.pendingAppReportTimes===reportScope.appReport)this.pendingAppReportTimes=null;if(this.pendingDepartureScope===reportScope.departure)this.pendingDepartureScope=null;if(this.pendingHealthScope===reportScope.health)this.pendingHealthScope=null;if(reportScope.health&&!reportScope.health.taken())reportScope.health.dispose();if(reportScope.departure&&!reportScope.departure.taken())reportScope.departure.dispose();if(reportScope.appReport&&!reportScope.appReport.taken())reportScope.appReport.dispose();if(reportScope.schedule?.kind==='app'&&!reportScope.schedule.taken())reportScope.schedule.dispose();if((anchor||anatomyOverview)&&!reportTimes?.current())doc.removeEventListener('visibilitychange',hideMiniRead);
      if(shortcutReceipt?.requiresPrimary&&shortcutPrimary?.()!==true)publishShortcuts(null);
      anatomyOverview?.cancel();if(this.pendingAnatomyOverview===anatomyOverview)this.pendingAnatomyOverview=null;
      if(this.pendingHouseObservation===houseRead)this.pendingHouseObservation=null;
      if(this.pendingHousePresence===appHousePresence)this.pendingHousePresence=null;
      if(appHousePresence&&!appHousePresence.taken())appHousePresence.dispose();}
  }
  sceneFavorites(anchor){
    const actor=this.ha?.user?.id;
    if(typeof actor!=='string'||!actor||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor))return null;
    this.scenePins??=new Map();
    if(this.scenePins.has(anchor))return this.scenePins.get(anchor);
    const key='pilotsuite.scene-favorites.v1:'+actor+':'+anchor;
    let storage=null,data=[];
    try{
      storage=this.ownerDocument.defaultView.localStorage;
      const raw=storage.getItem(key);
      if(raw&&raw.length<=10000)data=JSON.parse(raw);
    }catch{storage=null;}
    const entries=new Set(Array.isArray(data)?data.filter(value=>
      typeof value==='string'&&/^scene\.[a-z0-9_]{1,128}$/.test(value)).slice(0,64):[]);
    const cache={entries,save:()=>{
      if(!storage)return;
      try{storage.setItem(key,JSON.stringify([...entries]));}catch{ /* keep this session */ }
    }};
    this.scenePins.set(anchor,cache);
    return cache;
  }
  mountLegacySceneCapture(anchor,seq,data,parent=this.shadowRoot){
    const ha=this.ha,connection=ha?.connection,actor=ha?.user?.id;
    const entityId=id=>typeof id==='string'&&/^light\.[a-z0-9_]{1,128}$/.test(id);
    const members=new Map();
    for(const row of Array.isArray(data?.members)?data.members:[]){
      if(entityId(row?.entity))members.set(row.entity,members.has(row.entity)?null:row);
    }
    if(typeof ha?.captureLegacyScene!=='function'||!connection||!actor||ha.user?.is_admin!==true||
       !/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor)||
       ![...members.values()].some(Boolean))return;
    this.disposeLegacyScenePreview?.();
    const details=document.createElement('details'),summary=document.createElement('summary'),
      note=document.createElement('p'),read=document.createElement('button'),status=document.createElement('p'),
      results=document.createElement('ul'),compare=document.createElement('button'),
      comparisonStatus=document.createElement('p'),differences=document.createElement('ul');
    summary.textContent='So gefällt’s mir · Szenenvorschau';
    note.textContent='Hier zeigt PilotSuite nur die aktuellen Zustände direkt zugeordneter Leuchten. In dieser Ansicht lässt sich keine neue Szene speichern. Nichts wird geschaltet.';
    read.type='button';read.textContent='Aktuelle Lichtzustände anzeigen';
    status.setAttribute('role','status');comparisonStatus.setAttribute('role','status');
    compare.type='button';compare.textContent='Mit aktuellem Licht vergleichen';compare.hidden=true;
    differences.setAttribute('aria-label','Momentaufnahme und aktuelle Lichtzustände');
    details.append(summary,note,read,status,results,compare,comparisonStatus,differences);parent.append(details);
    let load=0,capture=null;
    const clear=()=>{
      ++load;capture=null;read.disabled=false;compare.disabled=false;compare.hidden=true;
      status.textContent='';comparisonStatus.textContent='';results.replaceChildren();differences.replaceChildren();
    };
    const active=request=>seq===this.seq&&request===load&&this.anchor===anchor&&details.isConnected&&details.open&&
      !this.offline&&connection.connected===true&&this.ha?.connection===connection&&this.ha?.user?.id===actor&&
      this.ha?.user?.is_admin===true&&this.ha?.panelContract?.legacy===true&&document.visibilityState!=='hidden';
    const visible=()=>{if(document.visibilityState==='hidden')clear();};
    const observer=new MutationObserver(records=>{
      if(!details.isConnected){dispose();return;}
      if(records.some(record=>record.target===details&&record.attributeName==='open'&&record.oldValue!==null))clear();
    });
    const dispose=()=>{
      observer.disconnect();
      document.removeEventListener('visibilitychange',visible);
      connection.removeEventListener?.('disconnected',clear);
      clear();
      if(this.disposeLegacyScenePreview===dispose)this.disposeLegacyScenePreview=null;
    };
    this.disposeLegacyScenePreview=dispose;
    observer.observe(this.shadowRoot,{subtree:true,childList:true});
    observer.observe(details,{attributes:true,attributeFilter:['open'],attributeOldValue:true});
    document.addEventListener('visibilitychange',visible);
    connection.addEventListener?.('disconnected',clear);
    read.onclick=async()=>{
      if(!active(load)||read.disabled)return;
      clear();const request=load;read.disabled=true;status.textContent='Lichtzustände werden geprüft …';
      try{
        const result=await ha.captureLegacyScene({anchor,isCurrent:()=>active(request)}),rows=result?.rows;
        if(!active(request))return;
        if(!Array.isArray(rows)||!rows.length||rows.length>32)throw Error('scope');
        const seen=new Set(),items=[];
        for(const row of rows){
          const id=row?.entity,member=members.get(id);
          const live=entityId(id)&&Object.hasOwn(this.ha?.states??{},id)?this.ha.states[id]:null;
          const state=row?.state,level=row?.brightness;
          if(result.displayOnly===true){
            if(!member||seen.has(id)||!['current','aggregate','shared','ambiguous','unconfirmed','unavailable'].includes(row.availability))throw Error('scope');
            const reported=['current','aggregate','shared'].includes(row.availability);
            if(reported&&(!live||live.entity_id!==id||live.state!==state||!['on','off'].includes(state)||live.attributes?.restored||live.attributes?.assumed_state||
              (level!==undefined&&(state!=='on'||!Number.isInteger(level)||level<1||level>255||live.attributes?.brightness!==level))))throw Error('scope');
            if(!reported&&(state!==undefined||level!==undefined))throw Error('scope');
            seen.add(id);
            const name=typeof member.name==='string'&&member.name.trim()&&member.name.length<=160?member.name:id;
            const item=document.createElement('li');
            const value=reported?(state==='off'?'Aus':level===undefined?'Ein':'Ein · '+Math.max(1,Math.round(level*100/255))+' %'):
              ({ambiguous:'Mehrfachzuordnung nicht eindeutig',unconfirmed:'Zustand nicht bestätigt',unavailable:'Nicht verfügbar'})[row.availability];
            item.textContent=name+' · '+value+(row.availability==='aggregate'?' · Gruppe / abgeleitet':row.availability==='shared'?' · Mehreren Zonen zugeordnet':'');items.push(item);continue;
          }
          if(!member||seen.has(id)||!live||live.state!==state||(state!=='on'&&state!=='off')||
             live.attributes?.restored||live.attributes?.assumed_state||
             (level!==undefined&&(state!=='on'||!Number.isInteger(level)||level<1||level>255||
               live.attributes?.brightness!==level)))throw Error('scope');
          seen.add(id);
          const name=typeof member.name==='string'&&member.name.trim()&&member.name.length<=160?member.name:id;
          const item=document.createElement('li');
          item.textContent=name+' · '+(state==='off'?'Aus':level===undefined?'Ein':'Ein · '+Math.max(1,Math.round(level*100/255))+' %');
          items.push(item);
        }
        results.replaceChildren(...items);status.textContent=result.displayOnly===true?'Aktuelle Lichtzustände · '+items.length+' Leuchten, '+rows.filter(row=>!['current','aggregate','shared'].includes(row.availability)).length+' nicht eindeutig verfügbar. Nur Anzeige; keine wiederherstellbare Szene.'+(result.truncated===true?' Anzeige auf 32 gelistete Leuchten begrenzt.':''):'Momentaufnahme · '+items.length+' Leuchten. Keine Szene gespeichert.';
        if(result.displayOnly!==true&&typeof result.compare==='function'){capture=result;compare.hidden=false;}
      }catch{if(active(request))status.textContent='Keine eindeutig bestätigte Szenenvorschau verfügbar.';}
      finally{if(active(request))read.disabled=false;}
    };
    compare.onclick=async()=>{
      const request=load,initial=capture,current=()=>active(request)&&capture===initial;
      if(!initial||!current()||compare.disabled)return;
      compare.disabled=true;differences.replaceChildren();comparisonStatus.textContent='Aktuelle Lichtzustände werden erneut geprüft …';
      try{
        const rows=await initial.compare();
        if(!current())return;
        if(!Array.isArray(rows)||rows.length!==initial.rows.length||rows.some((row,i)=>
           row?.entity!==initial.rows[i].entity||row.before!==initial.rows[i]||row.after?.entity!==row.entity||
           !['same','different','unknown'].includes(row.kind)))throw Error('scope');
        const text=row=>row.state==='off'?'Aus':row.brightness===undefined?'Ein':
          'Ein · '+new Intl.NumberFormat('de-DE',{style:'percent',maximumFractionDigits:1}).format(row.brightness/255);
        const items=rows.map(row=>{
          const item=document.createElement('li'),member=members.get(row.entity);
          item.textContent=(member?.name||row.entity)+' · '+text(row.before)+' → '+text(row.after)+' · '+
            ({same:'Unverändert',different:'Geändert',unknown:'Ein/Aus gleich, Helligkeit nicht belegt'})[row.kind];
          return item;
        });
        differences.replaceChildren(...items);
        comparisonStatus.textContent='Vergleich mit der Momentaufnahme. Keine gespeicherte Szene; nichts geschaltet.';
      }catch{if(current())comparisonStatus.textContent='Vergleich oder aktuelle Zuordnung nicht bestätigt.';}
      finally{if(current())compare.disabled=false;}
    };
    return details;
  }
  mountNativeSceneCapture(anchor,seq,data=null,parent=this.shadowRoot){
    if(this.ha?.panelContract?.legacy===true)return this.mountLegacySceneCapture(anchor,seq,data,parent);
    const details=document.createElement('details'),summary=document.createElement('summary');
    const status=document.createElement('p'),slot=document.createElement('div'),draftSlot=document.createElement('div');
    summary.textContent='So gefällt’s mir · Szenenvorschau';
    status.setAttribute('role','status');
    details.append(summary,status,slot,draftSlot);parent.append(details);
    let load=0,managed=null,draft=null;
    details.addEventListener('toggle',async()=>{
      const request=++load;
      managed?.destroy();managed=null;draft?.destroy();draft=null;
      if(!details.open){slot.replaceChildren();draftSlot.replaceChildren();status.textContent='';return;}
      const actor=this.ha?.user?.id,connection=this.connection;
      const active=()=>request===load&&seq===this.seq&&this.anchor===anchor&&
        this.connection===connection&&connection?.connected===true&&this.ha?.user?.id===actor&&this.ha?.user?.is_admin===true&&details.isConnected&&details.open&&!this.offline;
      status.textContent='Aktuelle Lichtzustände werden gelesen …';
      try{
        const [ui,preview]=await Promise.all([
          import('./zone-scene-capture-v1.js'),this.call('scene_capture_preview',{anchor})
        ]);
        if(!active())return;
        if(preview?.anchor!==anchor||!Array.isArray(preview.rows))throw Error('scope');
        // Only a positively enrolled native backend may advertise this.
        const capability=preview.managed_save;
        if(typeof actor==='string'&&actor&&capability?.schema==='pilotsuite/managed-scene-save/1'&&
           capability.authorized===true&&capability.anchor===anchor&&capability.actor===actor){
          const api=await import('./managed-scene-capture-v1.js');
          if(!active())return;
          const invoke=(op,fields)=>{
            if(!active())throw Error('scene capture no longer current');
            return this.call(op,fields);
          };
          managed=api.mountManagedSceneCapture(slot,{anchor,preview,isCurrent:active,
            prepare:fields=>invoke('managed_scene_prepare',fields),
            submit:fields=>invoke('managed_scene_confirm',fields),
            read:({anchor,receipt})=>invoke('managed_scene_status',{anchor,receipt}),
          });
        }
        if(!active())return;
        let editedSave=null;
        const offered=preview.managed_edited_save;
        if(offered?.schema==='pilotsuite/managed-scene-edited-save/1'&&offered.authorized===true&&offered.anchor===anchor&&offered.actor===actor){
          const saveUi=await import('./managed_scene_save_status.js');
          if(!active())return;
          editedSave=this.editedSceneSaveOptions(anchor,active,saveUi);
        }
        if(!managed)ui.drawZoneSceneCapture(slot,preview);
        const overlap=preview.draft_overlap_capability,authority=this.historyScopeGeneration??0,registry=this.nativeZoneMenuRegistry??0;
        const draftOverlap=overlap?.schema==='pilotsuite/draft-overlap/1'&&overlap.anchor===anchor&&overlap.actor===actor&&
          /^[a-f0-9]{64}$/.test(overlap.scope_revision??'')?{scopeRevision:overlap.scope_revision,
          current:()=>active()&&details.ownerDocument.visibilityState!=='hidden'&&(this.historyScopeGeneration??0)===authority&&(this.nativeZoneMenuRegistry??0)===registry}:null;
        draft=ui.mountZoneSceneDraft?.(draftSlot,{initialRows:preview.rows,liveStates:this.ha.states,isCurrent:active,draftOverlap,save:editedSave,live:this.sceneLiveTestOptions(preview.scene_live_test,anchor,actor,active),
          readCurrent:async desired=>{
            if(!active())throw Error('scope');
            const review=!!draftOverlap&&draftOverlap.current()&&Array.isArray(desired);
            const fresh=await this.call('scene_capture_preview',{anchor,...(review?{draft_overlap:desired,draft_overlap_scope:draftOverlap.scopeRevision}:{})});
            if(!active()||fresh?.anchor!==anchor||!Array.isArray(fresh.rows))throw Error('scope');
            if(review&&!draftOverlap.current())throw Error('scope');
            return review?{rows:fresh.rows,overlap:fresh.draft_overlap}:fresh.rows;
          }})??null;
        status.textContent='';
      }catch{if(active())status.textContent='Szenenvorschau derzeit nicht verfügbar.';}
    });
    return details;
  }
  sceneLiveTestOptions(offered,anchor,actor,current){
    if(offered?.schema!=='pilotsuite/scene-live-test/1'||offered.authorized!==true||offered.anchor!==anchor||offered.actor!==actor||!actor)return null;
    const invoke=(op,fields)=>{if(!current())throw Error('scene trial scope changed');return this.call(op,{anchor,...fields});};
    return {anchor,prepare:fields=>invoke('scene_live_prepare',fields),submit:fields=>invoke('scene_live_confirm',fields),undo:fields=>invoke('scene_live_undo',fields)};
  }
  editedSceneSaveOptions(anchor,current,module){
    const invoke=(op,fields)=>{if(!current())throw Error('draft scope changed');return this.call(op,{anchor,...fields});};
    return {anchor,mountStatus:module.mountManagedSceneSaveStatus,
      prepare:({name,desired})=>invoke('managed_scene_edited_prepare',{name,desired}),
      submit:({receipt,confirmed})=>invoke('managed_scene_edited_confirm',{receipt,confirmed}),
      read:({receipt})=>invoke('managed_scene_status',{receipt})};
  }
  mountAtmosphereScenePreview(anchor,seq,section,body,scenes,cards,baseAuthority=this.brainOriginalAuthority(seq),shared=null){
    if(this.ha?.panelContract?.legacy===true||!/^binary_sensor[.][a-z0-9_]{1,128}$/.test(anchor??''))return;
    const validScene=row=>row?.from_dashboard!==true&&/^scene[.][a-z0-9_]{1,128}$/.test(row?.entity??'')&&
      /^[a-f0-9]{64}$/.test(row?.revision??'')&&Number.isInteger(row?.targets)&&row.targets>=1&&row.targets<=32;
    if(!scenes.some(validScene))return;
    const admin=this.ha.user?.is_admin,connection=this.ha.connection,authority=this.brainOriginalAuthority(seq),doc=section.ownerDocument;
    const slot=doc.createElement('div'),action=doc.createElement('button'),intent=doc.createElement('button'),work=doc.createElement('button'),status=doc.createElement('p');
    slot.dataset.psScopeDry='';slot.className='ps-atmosphere-preview';
    action.type=intent.type=work.type='button';action.textContent='Atmosphäre-Vorschau prüfen';
    intent.textContent='Regen-Atmosphäre selbst wählen';work.textContent='Arbeit selbst wählen';status.setAttribute('role','status');
    slot.append(action,intent,work,status);section.insertBefore(slot,body);
    const actor=this.ha?.user?.id,app=this.dataset?.pilotAppShell==='true',root=slot.getRootNode(),
      witness=app?shared?.captureRegistryWitness?.():null,owned=new Map();
    let attempt=null,withdrawn=false,confirmed=!app,removeShared=null;
    const context=()=>!withdrawn&&baseAuthority()&&authority()&&slot.isConnected&&slot.getRootNode()===root&&!section.hidden&&
      this.ownerDocument===doc&&this.seq===seq&&this.anchor===anchor&&!this.room&&!this.nativeUtility&&
      !!actor&&this.ha.user?.id===actor&&this.ha.user?.is_admin===admin&&this.ha.connection===connection&&connection?.connected===true&&
      this.ha.panelContract?.legacy!==true&&!doc.hidden&&doc.visibilityState!=='hidden';
    const current=()=>context()&&(!app||confirmed&&witness?.current()===true);
    const unavailable='Keine eindeutig bestätigte Atmosphäre-Vorschau verfügbar. Es wird nichts gestartet.';
    const manualUnavailable='Keine eindeutig zugeordnete Regen-Atmosphäre verfügbar. Es wird nichts gestartet.';
    const buttons=[action,intent,work];
    const finish=(ticket,text)=>{
      if(attempt!==ticket)return;
      attempt=null;
      if(!current()){withdraw();return;}
      status.textContent=text;
      if(!withdrawn)for(const button of buttons)button.removeAttribute('aria-disabled');
    };
    const withdraw=()=>{
      if(withdrawn)return;withdrawn=true;attempt=null;
      for(const button of buttons){button.disabled=true;button.removeAttribute('aria-disabled');}
      status.textContent='Atmosphäre- oder Absichtszuordnung nicht mehr bestätigt. Zone bei Bedarf erneut öffnen. Es wird nichts gestartet.';
      // Retire only exact comparisons opened by this scope; an ordinary
      // already open scene must never be closed or claimed by this gesture.
      for(const [card,gate] of owned)card.psRetireDrySceneComparison?.(gate);
      owned.clear();removeShared?.();removeShared=null;
      doc.removeEventListener('visibilitychange',hidden);connection?.removeEventListener?.('disconnected',withdraw);
      doc.defaultView?.removeEventListener('pagehide',withdraw);doc.defaultView?.removeEventListener('pageshow',pageShow);
    };
    const hidden=()=>{if(doc.hidden||doc.visibilityState==='hidden')withdraw();};
    const pageShow=event=>{if(event.persisted===true)withdraw();};
    slot.syncDryComparison=()=>{if(!context()||confirmed&&!current())withdraw();};
    this.disposeAtmospherePreview=withdraw;
    doc.addEventListener('visibilitychange',hidden);connection?.addEventListener?.('disconnected',withdraw);
    doc.defaultView?.addEventListener('pagehide',withdraw);doc.defaultView?.addEventListener('pageshow',pageShow);
    if(app){
      if(!witness){withdraw();return;}
      removeShared=shared.onInvalidate(withdraw);
      // One existing ACK, never a new watch or a renewed witness.
      void Promise.resolve(witness.ready).then(ok=>{
        if(!context()||ok!==true||witness.current()!==true){withdraw();return;}
        confirmed=true;
      },withdraw);
    }
    slot.syncDryComparison();
    const choose=async selected=>{
      const manual=selected!==null,isWork=selected==='work';
      if(attempt||!context())return;
      const failure=isWork?'Keine eindeutig zugeordnete Arbeits-Szene verfügbar. Es wird nichts gestartet.'+(admin===true?' Ordne eine Originalszene mit dem Label „PilotSuite Absicht Arbeit“ in dieser Zone zu.':''):manual?manualUnavailable:unavailable;
      const ticket={};attempt=ticket;for(const button of buttons)button.setAttribute('aria-disabled','true');
      status.textContent=manual?'Zugeordnete Szene wird geprüft …':'Wetterbezug und Szene werden geprüft …';
      try{
        if(app&&!confirmed){
          const ready=await witness.ready;
          if(!context()||ready!==true||witness.current()!==true){withdraw();return;}
          confirmed=true;
        }
        if(!current()){withdraw();return;}
        const reply=await this.call('workspace',manual?{anchor,include_intent_preview:selected}:{anchor,include_atmosphere_preview:true});
        if(!current()){withdraw();return;}
        const offer=manual?reply?.intent_preview:reply?.atmosphere_preview,preview=offer?.preview;
        const matched=manual?offer?.basis==='explicit_selected_zone_intent'&&offer.intent===selected&&offer.status==='matched'&&
          Object.keys(offer).sort().join(',')==='basis,intent,name,preview,status':
          offer?.basis==='explicit_zone_rain_scene_reference'&&offer.status==='suggestion'&&['rainy','pouring'].includes(offer.condition);
        if(!matched||!preview||Object.keys(preview).sort().join(',')!=='anchor,entity,revision,type'||
           preview.type!=='pilotsuite_single_action/scene_difference'||preview.anchor!==anchor){
          finish(ticket,failure);return;
        }
        const rows=scenes.filter(row=>row.entity===preview.entity);
        const row=rows.length===1&&rows[0],card=cards.get(preview.entity);
        if(!row||!validScene(row)||row.name!==offer.name||row.revision!==preview.revision||!card?.isConnected||
           typeof card.psOpenDrySceneComparison!=='function'){
          finish(ticket,failure);return;
        }
        const basis=isWork?'Arbeit ausdrücklich gewählt. ':manual?'Regen-Atmosphäre ausdrücklich gewählt. Kein Wetterbezug erforderlich. ':
          'Bei der Prüfung meldete die Wetterreferenz '+(offer.condition==='rainy'?'Regen':'Starkregen')+'. Kein Nachweis einer lokalen Regenmessung. ';
        const entity=row.entity,revision=row.revision,name=row.name,targets=row.targets;
        const gate=()=>{
          if(!current()||!card.isConnected||cards.get(entity)!==card||
             scenes.filter(item=>item?.entity===entity).length!==1||!scenes.includes(row)||row.entity!==entity||
             row.revision!==revision||row.name!==name||row.targets!==targets||!validScene(row)){
            withdraw();return false;
          }
          return true;
        };
        status.textContent='Soll-Ist-Abgleich wird geprüft …';
        const opened=card.psOpenDrySceneComparison(gate,(_values,_out,live)=>{
          if(current()&&live())finish(ticket,basis+row.name+' · Nur Soll-Ist-Abgleich geöffnet. Es wird nichts gestartet.');
        },()=>finish(ticket,'Aktueller Soll-Ist-Abgleich nicht verfügbar. Es wird nichts gestartet.'));
        if(opened==='opened'){if(gate())owned.set(card,gate);else{card.psRetireDrySceneComparison?.(gate);withdraw();}}
        else if(opened==='already_open')finish(ticket,basis+row.name+' · Soll-Ist-Abgleich ist bereits geöffnet. Keine erneute Bestätigung. Es wird nichts gestartet.');
        else finish(ticket,failure);
      }catch{if(!current())withdraw();else finish(ticket,failure);}
    };
    action.onclick=()=>void choose(null);
    intent.onclick=()=>void choose('rain_atmosphere');
    work.onclick=()=>void choose('work');
  }
  beginSceneAftercheckFlow({anchor,row,seq,box,button,status,active,scope,scopeCurrent}){
    // A single client-side review receipt. The server owns the finite observer
    // and all current scope/arm/confirmation checks.
    const authority=this.workspaceHistoryAuthority(seq),connection=authority.connection,actor=this.ha?.user?.id,
      registry=this.nativeZoneMenuRegistry??0,entities=this.ha?.entities,view=this.nativeView,zone=this.anchor,
      room=this.room,rulesAnchor=this.rulesAnchor,doc=box.ownerDocument,root=box.getRootNode();
    const context=()=>active()&&authority.current()&&this.ha?.user?.id===actor&&this.ha?.user?.is_admin===true&&
      this.ha.panelContract?.legacy!==true&&(this.nativeZoneMenuRegistry??0)===registry&&this.ha?.entities===entities&&
      this.nativeView===view&&this.anchor===zone&&this.room===room&&this.rulesAnchor===rulesAnchor&&
      (scopeCurrent?scopeCurrent()===true:view==='rules'?rulesAnchor===anchor:zone===anchor)&&!doc.hidden&&doc.visibilityState!=='hidden';
    if(!context()||row.aftercheck_watch_supported!==true||row.dry_only===true||row.from_dashboard===true||row.copy===true||
      !/^scene\.[a-z0-9_]{1,128}$/.test(scope.entity??'')||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')||
      !/^[a-f0-9]{64}$/.test(scope.revision??'')||!Number.isInteger(row.targets)||row.targets<1||row.targets>32)return null;
    this.sceneAftercheckFlow?.clear();
    let phase='preview',deadline=performance.now()+10000,readyAt=0,timer=0,wakeAt=0,id=null,group=null,panel=null,review=null,output=null,stopped=false,
      watch=null,ackTimer=0,abortAck=null;
    const current=()=>!stopped&&this.sceneAftercheckFlow===flow&&context();
    const clear=(message)=>{
      if(stopped)return;
      const focused=context()&&(group?.contains(root.activeElement)||panel?.contains(root.activeElement));
      stopped=true;clearTimeout(timer);timer=0;wakeAt=0;id=null;
      clearTimeout(ackTimer);ackTimer=0;abortAck?.(false);abortAck=null;
      try{watch?.stop?.();}catch{}watch=null;
      group?.retirePreviewComparison?.();group?.remove();panel?.remove();group=panel=review=output=null;
      doc.removeEventListener('visibilitychange',sync);connection?.removeEventListener?.('disconnected',disconnect);
      doc.defaultView?.removeEventListener('pagehide',disconnect);doc.defaultView?.removeEventListener('pageshow',pageShow);
      if(this.sceneAftercheckFlow===flow)this.sceneAftercheckFlow=null;
      if(active()){
        // An unresolved confirm is not a new preview opportunity. Existing
        // recovery may explicitly re-read it; an invalidated card must not
        // invite another start while the initial call is still uncertain.
        button.disabled=phase==='submitting';
        if(message!==undefined){if(message)status.textContent=message;}
        else status.textContent=['preview','confirm'].includes(phase)?
          'Szenenvorschau nicht mehr aktuell. Es wurde nichts gestartet.':phase==='submitting'?
          'Voriger Szenenaufruf bleibt unbestätigt. Kein automatischer Neuversuch.':'Nachkontrolle nicht mehr aktuell. Gerätewirkung nicht bestätigt.';
        if(focused)button.focus({preventScroll:true});
      }
    };
    const disconnect=()=>clear();
    const pageShow=event=>{if(event.persisted===true)clear();};
    const watchReceipt=(reference)=>{
      // Only a fixed server invalidation notice; malformed messages fail
      // closed too. No event content reaches the UI or a second read.
      const notice=()=>clear();
      if(this.dataset?.pilotAppShell==='true')return this.ha.watchSceneAftercheck?.(reference,notice)??null;
      if(typeof connection?.subscribeMessage!=='function')return null;
      let stoppedWatch=false,unsubscribe=null;
      const remove=fn=>{try{void Promise.resolve(fn?.()).catch(()=>{});}catch{}};
      const stop=()=>{if(stoppedWatch)return;stoppedWatch=true;remove(unsubscribe);unsubscribe=null;};
      const valid=()=>!stoppedWatch&&current()&&phase==='watching'&&performance.now()<deadline;
      const ready=Promise.resolve(connection.subscribeMessage(()=>{if(!stoppedWatch){stop();notice();}},
        {type:'pilotsuite_single_action/scene_aftercheck_watch',...reference},{resubscribe:false,preCheck:valid})).then(removeWatch=>{
        if(typeof removeWatch!=='function'){stop();return false;}
        if(!valid()){remove(removeWatch);stop();return false;}
        unsubscribe=removeWatch;return true;
      },()=>{stop();return false;});
      return {ready,stop};
    };
    const sync=()=>{
      if(!current()){clear();return;}
      const now=performance.now();
      if(now>=deadline){
        clear(['preview','confirm'].includes(phase)?'Vorschau abgelaufen. Es wurde nichts gestartet.':phase==='submitting'?
          'Voriger Szenenaufruf bleibt unbestätigt. Kein automatischer Neuversuch.':
          'Zeitfenster für die Nachkontrolle abgelaufen. Gerätewirkung nicht bestätigt.');return;
      }
      if(phase==='waiting'&&now>=readyAt){phase='ready';review.disabled=false;}
      const nextWake=phase==='waiting'?Math.min(deadline,readyAt):deadline;
      if(timer&&wakeAt===nextWake)return;
      if(timer)clearTimeout(timer);
      wakeAt=nextWake;
      timer=setTimeout(function sceneAftercheckWake(){timer=0;wakeAt=0;sync();},Math.ceil(nextWake-now));
    };
    const showResult=value=>{
      const after=value?.aftercheck,names=new Map();
      if(value?.entity!==scope.entity||value?.revision!==scope.revision||!Array.isArray(value.rows)||
          value.rows.length!==row.targets||!after||after.aftercheck_id!==id||
          after.coverage!=='original_onoff_leaves_only'||!['observed','unknown'].includes(after.status)||
          !Array.isArray(after.rows)||after.rows.length!==row.targets)return false;
      for(const actual of value.rows){
        if(!/^light\.[a-z0-9_]{1,128}$/.test(actual?.entity??'')||names.has(actual.entity)||
           typeof actual.name!=='string'||!actual.name.trim()||actual.name.length>160)return false;
        names.set(actual.entity,actual.name);
      }
      const labels={reached_currently_target:'Ziel im kurzen HA-Beobachtungsfenster erreicht, beim Abruf entsprechend',
        reached_then_changed:'Ziel beobachtet, danach geändert',unknown:'Nicht belegt'};
      const seen=new Set(),list=doc.createElement('ul');
      for(const item of after.rows){
        if(!item||Object.keys(item).length!==2||!names.has(item.entity)||seen.has(item.entity)||!Object.hasOwn(labels,item.status))return false;
        seen.add(item.entity);const line=doc.createElement('li');line.textContent=names.get(item.entity)+': '+labels[item.status];list.append(line);
      }
      if((after.status==='observed')!==after.rows.every(item=>item.status!=='unknown'))return false;
      const note=doc.createElement('p');note.textContent='Kurzes beobachtetes HA-Zustandsfenster, kein Nachweis der physischen Gerätewirkung.';
      output.replaceChildren(note,list);return true;
    };
    const flow={clear,sync,current,
      preview:response=>{
        if(!current()||performance.now()>=deadline){sync();return false;}
        id=response.aftercheck_available===true&&typeof response.aftercheck_id==='string'&&
          /^[a-f0-9]{32}$/.test(response.aftercheck_id)&&response.targets===row.targets?response.aftercheck_id:null;
        phase='confirm';sync();return true;
      },
      setGroup:node=>{group=node;},
      idAvailable:()=>!!id,
      beginConfirm:()=>{
        if(!current()||phase!=='confirm'||performance.now()>=deadline){sync();return false;}
        group=null;phase='submitting';deadline=performance.now()+60000;sync();return true;
      },
      submitted:()=>{
        if(!current()||phase!=='submitting'){sync();return;}
        // Core starts its finite observer during confirm, not at the browser
        // click. Wait a full window from the actual submitted receipt, without
        // extending the conservative original click-based maximum deadline.
        readyAt=performance.now()+2000;
        if(readyAt>=deadline){phase='unobserved';clear('Szenenaufruf übergeben. Gerätewirkung nicht bestätigt. Nachkontrolle nicht mehr im Zeitfenster möglich.');return;}
        if(!id){phase='unobserved';clear('Szenenaufruf übergeben. Gerätewirkung nicht bestätigt. Nachkontrolle nicht verfügbar.');return;}
        panel=doc.createElement('div');panel.className='ps-scene-aftercheck';panel.dataset.psSceneAftercheck='';
        review=doc.createElement('button');review.type='button';review.textContent='Ergebnis prüfen';review.disabled=true;
        output=doc.createElement('div');output.setAttribute('role','status');
        output.textContent='Kurzes HA-Beobachtungsfenster. Nur auf deinen Klick wird einmal nachgesehen.';
        panel.append(review,output);box.append(panel);phase='waiting';
        review.onclick=async()=>{
          if(!current()||phase!=='ready'||performance.now()<readyAt||performance.now()>=deadline){sync();return;}
          phase='watching';review.disabled=true;output.textContent='Nachkontrolle wird einmal gelesen …';sync();
          try{
            const ackDeadline=Math.min(deadline,performance.now()+2500),reference={...scope,aftercheck_id:id},candidate=watchReceipt(reference);
            if(!current()){candidate?.stop?.();return;}
            watch=candidate;
            const remaining=ackDeadline-performance.now();
            const ready=watch&&remaining>0&&await Promise.race([Promise.resolve(watch.ready),new Promise(resolve=>{
              abortAck=resolve;ackTimer=setTimeout(()=>resolve(false),remaining);
            })]);
            clearTimeout(ackTimer);ackTimer=0;abortAck=null;
            if(!current())return;
            if(ready!==true||phase!=='watching'||performance.now()>=ackDeadline){
              clear('Nachkontrolle nicht bestätigt. Keine automatische Wiederholung.');return;
            }
            phase='reviewing';sync();
            const value=await this.call('scene_difference',{...scope,include_scene_aftercheck:true,aftercheck_id:reference.aftercheck_id});
            if(!current()||phase!=='reviewing'||performance.now()>=deadline){sync();return;}
            if(!showResult(value)){
              output.textContent='Nachkontrolle nicht bestätigt. Keine automatische Wiederholung.';
              watch?.stop?.();watch=null;
            }
          }catch{if(current()&&performance.now()<deadline){
            if(phase==='watching'){clear('Nachkontrolle nicht bestätigt. Keine automatische Wiederholung.');return;}
            output.textContent='Nachkontrolle nicht bestätigt. Keine automatische Wiederholung.';
            try{watch?.stop?.();}catch{}watch=null;
          }}
          finally{if(current()&&phase==='reviewing'){id=null;phase='reviewed';sync();}}
        };
        sync();
      }
    };
    this.sceneAftercheckFlow=flow;doc.addEventListener('visibilitychange',sync);connection?.addEventListener?.('disconnected',disconnect);
    doc.defaultView?.addEventListener('pagehide',disconnect);doc.defaultView?.addEventListener('pageshow',pageShow);
    sync();return flow;
  }
  departureWorkspaceContext(anchor,data,registry,authority,appScope=null){
    const app=this.dataset?.pilotAppShell==='true';
    if(app&&appScope?.active()!==true)return null;
    const checked=psDeparturePool(data,anchor,registry,appScope);
    if(!checked||!authority()||this.ha.panelContract?.legacy===true)return null;
    if(app){
      const admitted=new Set([anchor,...[...checked.membership.values()].filter(item=>item.relation==='assignment'&&item.label_ids?.length===1&&item.label_ids[0]===checked.tag).map(item=>item.entity)]);
      const scenes=[...(Array.isArray(data.scenes)&&data.scenes.length<=128?data.scenes:[]),...(Array.isArray(data.dry_scenes)&&data.dry_scenes.length<=128?data.dry_scenes:[])];
      if(!scenes.some(row=>/^scene\.[a-z0-9_]{1,128}$/.test(row?.entity??'')&&row.from_dashboard!==true&&!row.copy&&admitted.has(row.entity)&&appScope.current(row.entity)))return null;
      if(!appScope.take(()=>{if(this.mountedDepartureScope===appScope)this.mountedDepartureScope=null;for(const node of this.shadowRoot.querySelectorAll('details[data-ps-scope-dry]'))node.syncDryComparison?.();},admitted))return null;
      this.mountedDepartureScope=appScope;
    }
    return {...checked,anchor,appScope,current:()=>authority()&&(!app||appScope.active()&&appScope.current(anchor))&&this.ha?.entities===registry&&
      this.ha.panelContract?.legacy!==true&&((this.nativeView==='rules'&&this.rulesAnchor===anchor)||
        (!this.nativeView&&this.anchor===anchor&&!this.room))};
  }
  ordinarySavedSceneDryScope(data,authority,appScope){
    // Use the already ACKed selected-zone registry witness and the exact
    // ordinary response. Retain the existing handle, even when optional
    // departure coverage does not apply; never establish a second watch.
    if(this.dataset?.pilotAppShell!=='true'||this.ha?.user?.is_admin!==true||
       this.ha?.panelContract?.mode!=='native'||this.ha.panelContract.legacy===true)return undefined;
    const ordinary=row=>/^scene[.][a-z0-9_]{1,128}$/.test(row?.entity??'')&&row.from_dashboard!==true&&
      row.copy!==true&&row.dry_only!==true;
    const valid=row=>ordinary(row)&&typeof row.revision==='string'&&!!row.revision&&
      Number.isSafeInteger(row.targets)&&row.targets>=1&&row.targets<=32;
    const rows=new Map();
    if(Array.isArray(data?.scenes)&&data.scenes.length<=128)for(const row of data.scenes){
      if(!ordinary(row))continue;
      if(rows.has(row.entity)||!valid(row))rows.set(row.entity,null);
      else rows.set(row.entity,{row,revision:row.revision,targets:row.targets});
    }
    const active=()=>authority()===true&&appScope?.active()===true&&this.mountedDepartureScope===appScope;
    const retire=()=>{
      if(this.mountedDepartureScope===appScope)this.mountedDepartureScope=null;
      for(const node of this.shadowRoot.querySelectorAll('details[data-ps-scope-dry]'))node.syncDryComparison?.();
    };
    if([...rows.values()].some(Boolean)&&authority()===true&&appScope?.active()===true&&!appScope.taken()){
      if(appScope.take(retire))this.mountedDepartureScope=appScope;
    }
    return row=>{
      if(!ordinary(row))return undefined;
      const before=rows.get(row.entity);
      return ()=>!!before&&before.row===row&&before.revision===row.revision&&before.targets===row.targets&&active();
    };
  }
  mountSceneDepartureReview(parent,{row,scope,values,context,current,mixedDry}){
    if(!context||context.anchor!==scope.anchor||!context.current()||!current())return null;
    const targets=psDepartureSceneTargets(row,values),registry=context.registry,tag=context.tag;
    const appScope=context.appScope,admitted=entity=>{
      if(!appScope)return true;const member=context.membership.get(entity);
      return (/^(?:light|switch)\./.test(entity)?appScope.registryCurrent(entity):appScope.current(entity))&&member?.relation==='assignment'&&Array.isArray(member.label_ids)&&member.label_ids.length===1&&member.label_ids[0]===tag;
    };
    const sceneRegistry=psDepartureRegistryRow(registry,scope.entity,tag);
    if(!targets||!admitted(scope.entity)||registry!=null&&!sceneRegistry)return null;
    const ownerRegistry=context.owner, targetRegistry=new Map([...targets].map(entity=>[entity,psDepartureRegistryRow(registry,entity,tag)]));
    if([...targetRegistry].some(([entity,value])=>!admitted(entity)||registry!=null&&!value))return null;
    const sampleMarker=entity=>{
      const sample=this.ha.states?.[entity],attrs=sample?.attributes;
      if(!sample||sample.entity_id!==entity||typeof sample.state!=='string'||!attrs||typeof attrs!=='object'||Array.isArray(attrs))return null;
      return {sample,marker:JSON.stringify([sample.entity_id,sample.state,attrs.device_class,attrs.restored,attrs.assumed_state,
        attrs.entity_id,attrs.group,attrs.is_hue_group,sample.last_changed,sample.last_updated,sample.last_reported,sample.context?.id])};
    };
    const sceneSample=sampleMarker(scope.entity),anchorSample=sampleMarker(scope.anchor);
    if(!sceneSample||!anchorSample)return null;
    const same=(left,right)=>!!left&&!!right&&left.row===right.row&&left.marker===right.marker;
    const sameState=(entity,before)=>{
      const next=sampleMarker(entity);
      return !!next&&!!before&&next.sample===before.sample&&next.marker===before.marker;
    };
    const registryCurrent=(entity,prior,ownerId=null)=>(!appScope||(/^(?:light|switch)\./.test(entity)?appScope.registryCurrent(entity):appScope.current(entity)))&&(registry==null?!!appScope:same(prior,psDepartureRegistryRow(registry,entity,tag,ownerId)));
    const poolCurrent=ids=>[...ids].every(entity=>admitted(entity)&&registryCurrent(entity,context.pool.get(entity)?.registryRow));
    const section=document.createElement('section'),title=document.createElement('h4'),note=document.createElement('p'),
      open=document.createElement('button'),status=document.createElement('p'),slot=document.createElement('div');
    section.className='ps-departure-review';section.dataset.psDepartureReview='';
    title.textContent='Abschaltabdeckung der Szene';
    note.textContent='Nur bewusst ausgewählte Originalgeräte dieser Zone vergleichen. Kein Abschaltvorschlag und kein Nachweis für das ganze Haus.';
    open.type='button';open.textContent='Abschaltabdeckung prüfen';
    status.setAttribute('role','status');status.className='ps-device-note';
    section.append(title,note,open,status,slot);parent.append(section);
    let disposed=false,generation=0,pending=false,deadline=0,expiry=null,sceneProof=null,proofs=new Map(),roles=new Map(),
      watched=new Set(),pendingStates=null,resultStates=null;
    const base=()=>!disposed&&section.isConnected&&current()&&context.current()&&
      registryCurrent(scope.anchor,ownerRegistry,context.ownerId)&&
      registryCurrent(scope.entity,sceneRegistry)&&
      [...targetRegistry].every(([entity,prior])=>registryCurrent(entity,prior))&&
      sameState(scope.entity,sceneSample)&&sameState(scope.anchor,anchorSample);
    const clear=(message='')=>{
      generation++;pending=false;deadline=0;clearTimeout(expiry);expiry=null;sceneProof=null;proofs.clear();roles.clear();
      watched.clear();pendingStates=resultStates=null;slot.replaceChildren();status.textContent=message;
      open.disabled=!base();
    };
    const dispose=()=>{if(disposed)return;disposed=true;clear();section.remove();};
    const statesEqual=map=>!map||[...map].every(([entity,state])=>sameState(entity,state));
    const sync=()=>{
      if(disposed)return;
      if(!current()||!context.current()){dispose();return;}
      if(!base()){
        clear('Szenenstand oder Zuordnung geändert. Soll-Ist-Abgleich erneut öffnen.');
        return;
      }
      if(watched.size&&!poolCurrent(watched)||!statesEqual(pendingStates)||!statesEqual(resultStates)){
        clear('Zustand oder Zuordnung geändert. Bei Bedarf erneut prüfen.');
      }
    };
    const localPower=entity=>{
      const sample=this.ha.states?.[entity],attrs=sample?.attributes;
      if(!sample||sample.entity_id!==entity||!attrs||['restored','assumed_state'].some(key=>Object.hasOwn(attrs,key)&&attrs[key]!==false))return null;
      return ['on','off'].includes(sample.state)?sample.state:null;
    };
    const requestScope={...scope,...(mixedDry?{mixed_dry_only:true}:{})};
    const element=(tagName,text,container=slot)=>{const node=document.createElement(tagName);node.textContent=text;container.append(node);return node;};
    const buttonFor=(text,container=slot)=>{const node=element('button',text,container);node.type='button';return node;};
    const exact=()=>base()&&watched.size>0&&poolCurrent(watched)&&deadline>0&&performance.now()<deadline;
    const showResults=items=>{
      slot.replaceChildren();
      element('p','Momentaufnahme beim Abruf. Szenenziel und HA-Zustand sind getrennt. Nicht beobachtbare Inhaltsänderungen werden erst bei erneuter bewusster Prüfung erkannt.');
      const list=element('ul','');list.className='ps-departure-results';
      const labels={covered:'In der Szene enthalten',exempt:'Bewusst ausgenommen','outside-on':'Außerhalb der Szene · noch an',
        'outside-off':'Außerhalb der Szene · aus',unknown:'Außerhalb der Szene · Zustand unbekannt'};
      for(const [entity,item] of items){
        const li=element('li','',list),name=context.pool.get(entity).name;
        element('strong',name,li);
        element('p',labels[item.status]+' · HA-Zustand: '+(item.current_state==='on'?'Ein':item.current_state==='off'?'Aus':'Nicht bestätigt'),li);
        if(item.scene_target==='off')element('p','Szenenziel: Aus',li);
        const app=this.dataset?.pilotAppShell==='true';
        if(!app||typeof this.ha.verifyZoneDetails==='function'){
          const original=buttonFor('Original in Home Assistant',li);original.setAttribute('aria-label','Home-Assistant-Original: '+name);
          const valid=()=>exact()&&li.isConnected&&resultStates?.has(entity)&&statesEqual(resultStates)&&this.ha.states?.[entity]?.entity_id===entity;
          original.onclick=()=>{
            if(!valid())return;
            if(app)this.openAppEntityDetails({anchor:scope.anchor,entity,origin:original,current:valid,originalOnly:true,
              verify:req=>this.ha.verifyZoneDetails(req)});
            else if(!this.openNativeEntity(entity,original))status.textContent='Originaldialog nicht verfügbar.';
          };
        }
      }
      status.textContent='Vergleich für die ausgewählten Geräte bestätigt. Keine Schaltung ausgeführt.';
      open.disabled=false;
    };
    const submit=async()=>{
      if(pending||!exact()||!sceneProof||!roles.size)return;
      const selection=new Map(roles),ticket=++generation;
      // Record current selected HA state objects before the deliberate read.
      // Any observed replacement while awaiting the response withdraws it.
      pendingStates=new Map([...selection.keys()].map(entity=>[entity,sampleMarker(entity)]));
      if([...pendingStates.values()].some(value=>!value)){clear('Gerätezustand nicht mehr bestätigt.');return;}
      pending=true;open.disabled=true;for(const control of slot.querySelectorAll('input,button'))control.disabled=true;
      status.textContent='Ausgewählte Geräte werden verglichen …';
      try{
        const result=await this.call('scene_difference',{...requestScope,departure_coverage:{scene_proof:sceneProof,
          selected:[...selection].map(([entity,role])=>({entity,role,proof:proofs.get(entity)}))}});
        if(ticket!==generation)return;
        if(!exact()||!statesEqual(pendingStates)){clear('Gerätezustand oder Zuordnung geändert. Bei Bedarf erneut prüfen.');return;}
        const items=psDepartureCoverage(result,scope,selection,targets);
        if(!items||[...items].some(([entity,item])=>localPower(entity)!==item.current_state))throw Error('coverage');
        resultStates=pendingStates;pendingStates=null;proofs.clear();roles.clear();sceneProof=null;
        showResults(items);
      }catch{if(ticket===generation)clear('Abschaltabdeckung nicht aktuell bestätigt. Bei Bedarf erneut prüfen.');}
      finally{if(ticket===generation)pending=false;}
    };
    const showChoices=()=>{
      slot.replaceChildren();
      element('p','Wähle Geräte zum Vergleich oder ausdrücklich als Ausnahmen. Nichts ist vorausgewählt.');
      const list=element('div','');list.className='ps-departure-choices';
      const compare=buttonFor('Auswahl vergleichen');compare.disabled=true;
      for(const [entity] of proofs){
        const item=context.pool.get(entity),field=element('fieldset','',list);element('legend',item.name,field);
        const check=document.createElement('input'),exclude=document.createElement('input');
        check.type=exclude.type='checkbox';check.checked=exclude.checked=false;
        const label=element('label','',field);label.append(check,document.createTextNode(' Prüfen'));
        const exception=element('label','',field);exception.append(exclude,document.createTextNode(' Bewusst ausgenommen'));
        if(targets.has(entity)){exclude.disabled=true;exception.append(document.createTextNode(' · Bereits Szenenziel'));}
        const selection=(role,control,other)=>{
          if(!exact()||pending)return;
          if(control.checked){other.checked=false;roles.set(entity,role);}
          else roles.delete(entity);
          compare.disabled=!roles.size;
        };
        check.onchange=()=>selection('check',check,exclude);exclude.onchange=()=>selection('exempt',exclude,check);
      }
      compare.onclick=()=>void submit();
    };
    const discover=async(ids)=>{
      if(pending||!base()||!ids.length||ids.length>32)return;
      if(!poolCurrent(ids)){clear('Gerätezuordnung geändert. Soll-Ist-Abgleich erneut öffnen.');open.disabled=true;return;}
      clear();watched=new Set(ids);const ticket=++generation,started=performance.now();
      if(appScope){pendingStates=new Map(ids.map(entity=>[entity,sampleMarker(entity)]));if([...pendingStates.values()].some(value=>!value)){clear('Gerätezustand nicht mehr bestätigt.');return;}}
      pending=true;
      open.disabled=true;slot.replaceChildren();status.textContent='Zugeordnete Originalgeräte werden geprüft …';
      try{
        const result=await this.call('scene_difference',{...requestScope,departure_choices:{candidates:ids}});
        if(ticket!==generation)return;
        if(!base()||!poolCurrent(watched)||!statesEqual(pendingStates)){clear('Zuordnung geändert. Soll-Ist-Abgleich erneut öffnen.');return;}
        const admission=psDepartureChoices(result,scope,watched);
        if(!admission||!admission.choices.size)throw Error('choices');
        deadline=started+admission.ttl*1000;
        if(performance.now()>=deadline)throw Error('expired');
        sceneProof=admission.sceneProof;proofs=admission.choices;pendingStates=null;
        watched=new Set(proofs.keys());
        expiry=setTimeout(()=>{if(!disposed)clear('Prüfstand abgelaufen. Bei Bedarf erneut prüfen.');},Math.max(0,deadline-performance.now()));
        status.textContent='Bestätigte Originalgeräte zur Auswahl.'+(proofs.size<ids.length?' Nicht alle sichtbaren Geräte wurden bestätigt.':'');
        showChoices();
      }catch{if(ticket===generation)clear('Keine eindeutig bestätigte Abschaltabdeckung verfügbar.');}
      finally{if(ticket===generation){pending=false;open.disabled=false;}}
    };
    open.onclick=()=>{
      if(pending||!base())return;
      const ids=[...context.pool.keys()];
      if(ids.length<=32){void discover(ids);return;}
      // Larger local rosters require a deliberate bounded shortlist, not a
      // silent first-32 sample or arbitrary ID input.
      clear();element('p','Wähle bis zu 32 der sichtbaren Geräte für diese Prüfung.');
      const picked=new Set(),list=element('div','');list.className='ps-departure-choices';
      const load=buttonFor('Auswahl laden');load.disabled=true;
      for(const entity of ids){
        const label=element('label','',list),input=document.createElement('input');input.type='checkbox';
        label.append(input,document.createTextNode(' '+context.pool.get(entity).name));
        input.onchange=()=>{if(input.checked){if(picked.size>=32){input.checked=false;return;}picked.add(entity);}else picked.delete(entity);
          load.disabled=!picked.size;};
      }
      load.onclick=()=>void discover([...picked]);
    };
    return {dispose,sync};
  }

  mountScenePreviewComparison(parent,preview,scope,row,current,connection){
    const doc=parent.ownerDocument,node=doc.createElement('details'),caption=doc.createElement('summary'),out=doc.createElement('div');
    node.open=true;node.style.flexBasis='100%';node.dataset.psScopeDry='';caption.textContent='Aktueller Soll-Ist-Abgleich';
    out.setAttribute('role','status');node.append(caption,out);parent.append(node);
    const unavailable=()=>{out.replaceChildren();out.textContent='Soll-Ist-Abgleich nicht bestätigt. Keine Gerätewirkung belegt.';};
    const comparison=preview?.comparison,ids=new Set();
    const state=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&['on','off'].includes(value.state)&&
      (!Object.hasOwn(value,'brightness')||value.state==='on'&&Number.isInteger(value.brightness)&&value.brightness>=1&&value.brightness<=255);
    const empty=value=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===0;
    const valid=comparison?.entity===scope.entity&&comparison.revision===scope.revision&&Array.isArray(comparison.rows)&&
      Number.isInteger(row.targets)&&row.targets>=1&&row.targets<=32&&comparison.rows.length===row.targets&&comparison.rows.every(change=>{
      if(!/^light[.][a-z0-9_]{1,128}$/.test(change?.entity??'')||ids.has(change.entity)||typeof change.name!=='string'||
         change.name.length>160||!['changed','unchanged','unknown'].includes(change.status))return false;
      ids.add(change.entity);
      return change.status==='unknown'?(change.current===null||state(change.current))&&(empty(change.target)||state(change.target)):
        state(change.current)&&state(change.target);
    });
    let disposed=false,retired=false;
    const dispose=()=>{disposed=true;};
    const withdraw=()=>{if(retired)return;retired=true;unavailable();dispose();};
    const sync=()=>{if(!disposed&&(!node.isConnected||!current()||doc.hidden||doc.visibilityState==='hidden'))withdraw();};
    node.syncDryComparison=sync;dispose.sync=sync;
    if(!valid||!current()){withdraw();return dispose;}
    const description=doc.createElement('p'),list=doc.createElement('ul');
    description.textContent='Momentaufnahme: Ist → Szenenziel. Noch nicht gestartet; keine Gerätewirkung belegt.';
    const describe=value=>!state(value)?'Nicht vergleichbar':value.state==='off'?'Aus':'Ein'+
      (Number.isInteger(value.brightness)?' · '+Math.round(value.brightness*100/255)+' %':'')+
      (value.color_mode==='color_temp'&&Number.isInteger(value.color_temp_kelvin)&&value.color_temp_kelvin>=1&&value.color_temp_kelvin<=20000?' · '+value.color_temp_kelvin+' K':'');
    const labels={changed:'Weicht vom Ziel ab',unchanged:'Entspricht dem Ziel',unknown:'Nicht vergleichbar'};
    for(const change of comparison.rows){
      const item=doc.createElement('li');item.textContent=change.name+': '+describe(change.current)+' → '+describe(change.target)+' · '+labels[change.status];list.append(item);
    }
    out.replaceChildren(description,list);
    return dispose;
  }

  mountScene(anchor,row,seq,parent=this.shadowRoot,{replace=null,notice='',focusNotice=false,onPinChange=null,draftSave=false,scopeCurrent=null,departureContext=null,ordinaryDryCurrent=undefined}={}){
    const box=document.createElement('section'),button=document.createElement('button'),status=document.createElement('p');
    const title=document.createElement('h3');
    box.className='ps-device-frame';title.textContent=row.name;
    const mixedDry=row.dry_only===true;
    const existing=!mixedDry&&row.from_dashboard===true;
    const actionLabel=existing?'Szene starten':'Szenenvorschau öffnen';
    button.type='button';button.className=existing?'ps-scene-submit':'ps-scene-preview';button.textContent=actionLabel;
    button.setAttribute('aria-label',actionLabel+': '+row.name);status.setAttribute('role','status');
    status.className='ps-device-note';status.tabIndex=-1;
    const active=()=>seq===this.seq&&!this.offline&&box.isConnected&&(!scopeCurrent||scopeCurrent());
    const scope={anchor,entity:row.entity,revision:row.revision};
    const recover=(text,{previewOnly=false}={})=>{
      if(!active())return;
      const outcome=previewOnly?'Es wurde nichts gestartet.':'Der vorige Aufruf bleibt unbestätigt.';
      const recovery=previewOnly?outcome+' Öffne die Vorschau erneut.':'Der vorige Aufruf bleibt unbestätigt; nichts wurde wiederholt.';
      status.textContent=text;
      const review=document.createElement('button');review.type='button';review.textContent='Szene und Freigabe neu prüfen';
      let reading=false;
      review.onclick=async()=>{
        if(!active()||reading)return;
        reading=true;review.setAttribute('aria-disabled','true');status.textContent='Szene und Freigabe werden erneut gelesen …';
        try{
          const data=await this.call('workspace',{anchor});
          if(!active())return;
          const matches=(data.scenes??[]).filter(item=>item.entity===row.entity&&
            (item.from_dashboard===true)===existing&&(!existing||item.view===row.view));
          if(matches.length!==1||typeof matches[0].revision!=='string'||!matches[0].revision){
            status.textContent='Diese Szene ist hier nicht mehr eindeutig verfügbar. '+outcome;
            return;
          }
          if(matches[0].revision!==row.revision||(matches[0].aftercheck_watch_supported===true)!==(row.aftercheck_watch_supported===true)){
            this.mountScene(anchor,matches[0],seq,parent,{replace:box,
              notice:'Aktuelle Szene geladen. '+recovery,
              focusNotice:this.shadowRoot.activeElement===review,onPinChange,draftSave:data.managed_scene_edited_save===true,scopeCurrent,ordinaryDryCurrent:ordinaryDryCurrent===undefined?undefined:()=>false});
            return;
          }
          status.textContent='Szene und Freigabe erneut gelesen. '+recovery;
          if(this.shadowRoot.activeElement===review){button.disabled=false;button.focus();}
          review.remove();button.disabled=false;
        }catch{if(active())status.textContent='Szene konnte nicht neu gelesen werden. '+outcome;}
        finally{reading=false;if(active())review.removeAttribute('aria-disabled');}
      };
      box.append(review);
      if(this.shadowRoot.activeElement===status)review.focus({preventScroll:true});
    };
    const submit=async(operation,payload,flow=null)=>{
      try{
        const receipt=await this.call(operation,payload);
        if(!active()||(flow&&!flow.current()))return;
        if(receipt?.status!=='submitted'){
          flow?.clear('');recover('Auftrag nicht bestätigt. Kein automatischer Neuversuch.');return;
        }
        status.textContent='Szenenaufruf übergeben. Gerätewirkung nicht bestätigt.';
        button.disabled=false;
        if(this.shadowRoot.activeElement===status)button.focus({preventScroll:true});
        flow?.submitted();
      }catch{if(!flow||flow.current()){flow?.clear('');recover('Auftrag nicht bestätigt. Kein automatischer Neuversuch.');}}
    };
    button.onclick=async()=>{
      if(mixedDry||!active()||button.disabled)return;
      this.sceneAftercheckFlow?.clear();
      const focused=this.shadowRoot.activeElement===button;
      if(existing){
        button.disabled=true;status.textContent='Auftrag wird übergeben …';
        if(focused)status.focus({preventScroll:true});
        await submit('scene_existing',{...scope,view:row.view,execute:true});
        return;
      }
      const watchSupported=this.dataset?.pilotAppShell==='true'?typeof this.ha?.watchSceneAftercheck==='function':
        typeof this.ha?.connection?.subscribeMessage==='function';
      const offered=row.aftercheck_watch_supported===true&&row.copy!==true&&watchSupported;
      const flow=offered?this.beginSceneAftercheckFlow({anchor,row,seq,box,button,status,active,scope,scopeCurrent}):null;
      if(offered&&!flow){status.textContent='Szenenvorschau nicht bestätigt. Es wurde nichts gestartet.';return;}
      // Only the optional comparison receives this sticky operation scope.
      // Keep the existing confirmation/proof path independent of its lifecycle.
      const comparisonAuthority=this.workspaceHistoryAuthority(seq),comparisonAdmin=this.ha?.user?.is_admin,
        comparisonConnection=comparisonAuthority.connection,comparisonEntities=this.ha?.entities,
        comparisonGeneration=this.nativeZoneMenuRegistry??0,comparisonDoc=box.ownerDocument,
        comparisonView=this.nativeView,comparisonZone=this.anchor,comparisonRoom=this.room,comparisonRules=this.rulesAnchor;
      let comparisonRetired=false,comparisonMounted=false,comparisonObserver=null,mountedSync=null;
      const marker=comparisonDoc.createElement('details');marker.hidden=true;marker.dataset.psScopeDry='';box.append(marker);
      const comparisonCurrent=()=>!comparisonRetired&&active()&&comparisonAuthority.current()&&
        this.ha?.user?.is_admin===comparisonAdmin&&this.ha?.entities===comparisonEntities&&
        this.nativeView===comparisonView&&this.anchor===comparisonZone&&this.room===comparisonRoom&&this.rulesAnchor===comparisonRules&&
        this.ha?.panelContract?.legacy!==true&&(this.nativeZoneMenuRegistry??0)===comparisonGeneration&&
        !comparisonDoc.hidden&&comparisonDoc.visibilityState!=='hidden'&&
        (ordinaryDryCurrent===undefined?!(this.dataset?.pilotAppShell==='true'&&comparisonAdmin===true&&this.ha?.panelContract?.mode==='native'):
          ordinaryDryCurrent?.()===true);
      const retireComparison=()=>{
        if(comparisonRetired)return;comparisonRetired=true;comparisonObserver?.disconnect();comparisonObserver=null;
        comparisonDoc.removeEventListener('visibilitychange',syncComparison);
        comparisonDoc.defaultView?.removeEventListener('pagehide',retireComparison);
        comparisonConnection?.removeEventListener?.('disconnected',retireComparison);marker.remove();mountedSync?.();
      };
      const syncComparison=()=>{if(!comparisonCurrent())retireComparison();};
      marker.syncDryComparison=syncComparison;
      // The existing setter and ordinary App registry-witness callbacks sync
      // this hidden marker even before the held preview reply arrives.
      const comparisonAncestors=new Set([box]);
      comparisonObserver=new MutationObserver(records=>{
        if(records.some(record=>[...record.removedNodes].some(node=>comparisonAncestors.has(node))))retireComparison();
        else syncComparison();
      });
      for(let node=box;node;node=node.parentNode??node.host){comparisonAncestors.add(node);comparisonObserver.observe(node,{childList:true});}
      comparisonDoc.addEventListener('visibilitychange',syncComparison);
      comparisonDoc.defaultView?.addEventListener('pagehide',retireComparison);
      comparisonConnection?.addEventListener?.('disconnected',retireComparison);syncComparison();
      status.textContent='Szene und Freigabe werden geprüft …';
      if(focused)status.focus({preventScroll:true});
      button.disabled=true;
      try{
        const preview=await this.call('scene_preview',flow?{...scope,observe_aftercheck:true}:scope);
        if(!active()||(flow&&!flow.current()))return;
        if(typeof preview?.name!=='string'||typeof preview.proof!=='string'||!Number.isInteger(preview.targets)||preview.targets<1)throw Error('preview');
        if(flow&&!flow.preview(preview))return;
        status.textContent=`${preview.name}: ${preview.targets} Leuchten. Noch nicht gestartet.`+
          (flow?(flow.idAvailable()?' Nachkontrolle für diese Vorschau vorbereitet.':' Nachkontrolle nicht verfügbar.'):'');
        const group=document.createElement('div'),yes=document.createElement('button'),no=document.createElement('button');
        group.className='ps-scene-confirm';group.setAttribute('role','group');group.setAttribute('aria-label','Szenenvorschau');
        yes.type=no.type='button';yes.textContent='Jetzt starten';no.textContent='Abbrechen';
        yes.className='ps-scene-submit';no.className='ps-scene-cancel';
        group.append(no,yes);box.append(group);flow?.setGroup(group);
        comparisonAncestors.add(group);
        const disposeMounted=this.mountScenePreviewComparison(group,preview,scope,row,
          ()=>group.isConnected&&comparisonCurrent(),comparisonConnection);
        mountedSync=disposeMounted.sync;comparisonMounted=true;
        group.retirePreviewComparison=()=>{disposeMounted();retireComparison();};syncComparison();
        const expires=Date.now()+10000;
        const close=()=>{clearTimeout(timer);group.retirePreviewComparison?.();group.remove();};
        const finish=text=>{
          if(!active()||!group.isConnected)return;
          if(flow){flow.clear(text);return;}
          const restore=group.contains(this.shadowRoot.activeElement);
          close();button.disabled=false;status.textContent=text;
          if(restore)button.focus({preventScroll:true});
        };
        const expire=()=>finish('Vorschau abgelaufen.');
        const timer=flow?null:setTimeout(expire,10000);
        no.onclick=()=>finish('Nicht ausgeführt.');
        group.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();finish('Nicht ausgeführt.');}};
        if(this.shadowRoot.activeElement===status)no.focus({preventScroll:true});
        yes.onclick=async()=>{
          if(!active()||!yes.isConnected)return;
          if(flow?!flow.beginConfirm():Date.now()>=expires){if(!flow)expire();return;}
          const announce=group.contains(this.shadowRoot.activeElement);
          status.textContent='Auftrag wird übergeben …';
          if(announce)status.focus({preventScroll:true});
          close();
          await submit('confirm',{proof:preview.proof},flow);
        };
      }catch{
        if(!flow||flow.current()){flow?.clear('');recover('Szenenvorschau nicht bestätigt. Es wurde nichts gestartet.',{previewOnly:true});}
      }finally{if(!comparisonMounted)retireComparison();}
    };
    status.textContent=notice;
    // Keep favorites within each already-authorized scene group. Pinning never calls HA.
    const pinState=existing&&/^scene\.[a-z0-9_]{1,128}$/.test(row.entity)?this.sceneFavorites(anchor):null;
    const sorter=()=>{
      for(const child of [...parent.children].filter(child=>child.dataset.psSceneOrder!==undefined)
        .sort((a,b)=>Number(b.dataset.psScenePinned==='true')-Number(a.dataset.psScenePinned==='true')
          ||Number(a.dataset.psSceneOrder)-Number(b.dataset.psSceneOrder)))parent.append(child);
    };
    if(replace)box.dataset.psSceneOrder=replace.dataset.psSceneOrder;
    else{
      parent.psSceneOrder=(parent.psSceneOrder??0)+1;
      box.dataset.psSceneOrder=String(parent.psSceneOrder);
    }
    if(pinState){
      const header=document.createElement('header'),pin=document.createElement('button');
      header.className='ps-scene-card-head';pin.className='ps-scene-favorite-toggle';pin.type='button';
      pin.setAttribute('aria-label','Szenenfavorit: '+row.name);
      const sync=()=>{
        const pinned=pinState.entries.has(row.entity);box.dataset.psScenePinned=String(pinned);
        pin.setAttribute('aria-pressed',String(pinned));pin.textContent=pinned?'★':'☆';
      };
      pin.onclick=()=>{
        if(!active())return;
        if(pinState.entries.has(row.entity))pinState.entries.delete(row.entity);
        else if(pinState.entries.size<64)pinState.entries.add(row.entity);
        pinState.save();sync();sorter();onPinChange?.();pin.focus({preventScroll:true});
      };
      sync();header.append(title,pin);box.append(header);
    }else box.append(title);
    if(mixedDry){status.textContent='Nur Soll-Ist-Abgleich · keine Steuerung, kein Szenenentwurf.';box.append(status);}
    else box.append(button,status);
    if(!existing){
      const diff=document.createElement('details'),summary=document.createElement('summary'),out=document.createElement('div'),copySlot=document.createElement('div');
      summary.textContent='Aktueller Soll-Ist-Abgleich';
      out.setAttribute('role','status');diff.append(summary,out,copySlot);box.append(diff);
      let request=0,copyDraft=null,overlapClear=null,dryGate=null,dryResult=null,dryFailure=null,comparisonCurrent=null,stopWatch=null,departureReview=null;
      let ordinaryRetired=false;
      const ordinaryNote=ordinaryDryCurrent===undefined?null:document.createElement('p');
      if(ordinaryNote){ordinaryNote.className='ps-device-note';ordinaryNote.setAttribute('role','status');ordinaryNote.hidden=true;box.append(ordinaryNote);}
      const ordinaryCurrent=()=>{
        if(ordinaryDryCurrent===undefined)return true;
        if(!ordinaryRetired&&ordinaryDryCurrent?.()===true)return true;
        ordinaryRetired=true;
        if(ordinaryNote){ordinaryNote.hidden=false;ordinaryNote.textContent='Aktueller Soll-Ist-Abgleich nicht mehr bestätigt. Öffne die Zone erneut.';}
        return false;
      };
      const failDry=()=>{const failure=dryFailure;dryFailure=null;dryResult=null;failure?.();};
      const clearComparison=()=>{
        ++request;comparisonCurrent=null;stopWatch?.();stopWatch=null;
        overlapClear?.();overlapClear=null;copyDraft?.destroy();copyDraft=null;departureReview?.dispose();departureReview=null;
        out.replaceChildren();copySlot.replaceChildren();dryGate=null;dryResult=null;
        delete diff.dataset.psScopeDry;diff.open=false;failDry();
      };
      if(!mixedDry)box.psOpenDrySceneComparison=(gate,onResult=null,onFailure=null)=>{
        if(!active()||!gate())return false;
        if(diff.open){summary.focus({preventScroll:true});summary.scrollIntoView({block:'nearest'});return 'already_open';}
        dryGate=gate;dryResult=typeof onResult==='function'?onResult:null;dryFailure=typeof onFailure==='function'?onFailure:null;diff.dataset.psScopeDry='';diff.open=true;
        summary.focus({preventScroll:true});summary.scrollIntoView({block:'nearest'});return 'opened';
      };
      if(!mixedDry)box.psRetireDrySceneComparison=gate=>{if(dryGate===gate&&typeof gate==='function')clearComparison();};
      diff.syncDryComparison=()=>{
        if((comparisonCurrent&&!comparisonCurrent())||(dryGate&&!dryGate()))clearComparison();
        else departureReview?.sync();
      };
      const describe=value=>{
        if(!value||!['on','off'].includes(value.state))return 'Nicht vergleichbar';
        if(value.state==='off')return 'Aus';
        return 'Ein'+(Number.isInteger(value.brightness)?' · '+Math.round(value.brightness*100/255)+' %':'')+
      (value.color_mode==='color_temp'&&Number.isInteger(value.color_temp_kelvin)&&value.color_temp_kelvin>=1&&value.color_temp_kelvin<=20000?' · '+value.color_temp_kelvin+' K':'');
      };
      diff.addEventListener('toggle',async()=>{
        stopWatch?.();stopWatch=null;comparisonCurrent=null;
        overlapClear?.();overlapClear=null;departureReview?.dispose();departureReview=null;
        const id=++request;copyDraft?.destroy();copyDraft=null;copySlot.replaceChildren();out.replaceChildren();
        if(!diff.open){clearComparison();return;}
        if(mixedDry){
          const actor=this.ha?.user?.id,admin=this.ha?.user?.is_admin,connection=this.ha?.connection,scope=this.historyScopeGeneration??0,registry=this.nativeZoneMenuRegistry??0;
          dryGate=()=>!!actor&&this.ha.user?.id===actor&&this.ha.user?.is_admin===admin&&this.ha.connection===connection&&connection?.connected===true&&
            (this.nativeView==='rules'?this.rulesAnchor===anchor:this.anchor===anchor&&!this.room)&&
            (this.historyScopeGeneration??0)===scope&&(this.nativeZoneMenuRegistry??0)===registry&&!box.ownerDocument.hidden;
          diff.dataset.psScopeDry='';
        }
        const gate=dryGate,dryOnly=!!gate,received=dryResult,strictDry=typeof dryFailure==='function';
        const actor=this.ha?.user?.id,admin=this.ha?.user?.is_admin,
          authority=this.workspaceHistoryAuthority(seq),connection=authority.connection,registry=this.nativeZoneMenuRegistry??0,
          view=this.nativeView,zone=this.anchor,room=this.room,rulesAnchor=this.rulesAnchor,doc=box.ownerDocument;
        const current=()=>id===request&&active()&&diff.open&&authority.current()&&this.ha?.user?.is_admin===admin&&
          (this.nativeZoneMenuRegistry??0)===registry&&this.nativeView===view&&this.anchor===zone&&this.room===room&&this.rulesAnchor===rulesAnchor&&
          !doc.hidden&&doc.visibilityState!=='hidden'&&(!gate||gate())&&(dryOnly||ordinaryCurrent());
        if(!current()){clearComparison();return;}
        comparisonCurrent=current;diff.dataset.psScopeDry='';
        const invalidate=()=>clearComparison(),sync=()=>{if(!current())invalidate();};
        doc.addEventListener('visibilitychange',sync);connection?.addEventListener?.('disconnected',invalidate);
        // Only a removal from the comparison's ancestor chain can detach or
        // relocate this card. Other cards' sensor/status child mutations are
        // irrelevant; HA snapshot sync already checks authorization directly.
        const ancestors=new Set([diff]);
        const observer=new MutationObserver(records=>{
          if(records.some(record=>[...record.removedNodes].some(node=>ancestors.has(node))))invalidate();
          else sync();
        });
        for(let node=diff.parentNode;node;node=node.parentNode??node.host){ancestors.add(node);observer.observe(node,{childList:true});}
        stopWatch=()=>{observer.disconnect();doc.removeEventListener('visibilitychange',sync);connection?.removeEventListener?.('disconnected',invalidate);};
        const draftCurrent=()=>current()&&!!actor&&this.ha.user?.is_admin===true;
        out.textContent='Aktuelle Zustände werden mit den gespeicherten Zielen verglichen …';
        try{
          const values=await this.call('scene_difference',{...scope,...(mixedDry?{mixed_dry_only:true}:{}),...(!dryOnly&&this.dataset.pilotAppShell!=='true'&&this.ha.user?.is_admin===true?{include_overlap_review:true}:{})});
          if(!current()){if(id===request)clearComparison();return;}
          if(values?.entity!==row.entity||values?.revision!==row.revision||!Array.isArray(values.rows)||(mixedDry&&values.dry_only!==true))throw Error('scene');
          if(strictDry){
            // A typed intent navigation can announce success only after the
            // complete already-authorized comparison is actually returned.
            const lightState=value=>value&&typeof value==='object'&&!Array.isArray(value)&&['on','off'].includes(value.state);
            const ids=new Set();
            if(values.rows.length!==row.targets||values.rows.some(change=>{
              if(!/^light[.][a-z0-9_]{1,128}$/.test(change?.entity??'')||ids.has(change.entity)||typeof change.name!=='string'||
                 !['changed','unchanged','unknown'].includes(change.status))return true;
              ids.add(change.entity);
              if(change.status==='unknown')return !(change.current===null||lightState(change.current))||
                !(lightState(change.target)||change.target&&typeof change.target==='object'&&!Array.isArray(change.target)&&Object.keys(change.target).length===0);
              return !lightState(change.current)||!lightState(change.target);
            }))throw Error('scene rows');
          }
          const list=document.createElement('ul'),description=document.createElement('p');
          description.textContent='Momentaufnahme: Ist → Szenenziel. Dieser Vergleich startet nichts und belegt nicht, ob die Ziele nach einem Start erreicht wurden.';
          const statusLabels={changed:'Weicht vom Ziel ab',unchanged:'Entspricht dem Ziel',unknown:'Nicht vergleichbar'};
          for(const change of values.rows.slice(0,32)){
            if(!Object.hasOwn(statusLabels,change.status))continue;
            const item=document.createElement('li');
            item.textContent=change.name+': '+describe(change.current)+' → '+describe(change.target)+' · '+statusLabels[change.status];
            list.append(item);
          }
          out.replaceChildren(description,list);
          if(!received&&departureContext&&!scopeCurrent&&!row.copy)departureReview=this.mountSceneDepartureReview(out,{row,scope,values,context:departureContext,current,mixedDry});
          if(dryOnly){dryFailure=null;received?.(values,out,current);return;}
          overlapClear=this.mountSceneOverlapReview(out,scope,values,draftCurrent);
          if(draftCurrent()&&this.ha.panelContract?.legacy!==true){
            const ui=await import('./zone-scene-capture-v1.js').catch(()=>null);
            if(!draftCurrent())return;
            const saveUi=draftSave?await import('./managed_scene_save_status.js').catch(()=>null):null;
            if(!draftCurrent())return;
            const authority=this.historyScopeGeneration??0,registry=this.nativeZoneMenuRegistry??0;
            const copyOverlap=this.dataset.pilotAppShell!=='true'&&/^[a-f0-9]{64}$/.test(values.overlap_revision??'')?
              {scopeRevision:values.overlap_revision,current:()=>draftCurrent()&&!box.ownerDocument.hidden&&
                (this.historyScopeGeneration??0)===authority&&(this.nativeZoneMenuRegistry??0)===registry}:null;
            copyDraft=ui?.mountZoneSceneDraft?.(copySlot,{initialRows:values.rows,copy:true,liveStates:this.ha.states,isCurrent:draftCurrent,draftOverlap:copyOverlap,save:saveUi?this.editedSceneSaveOptions(anchor,draftCurrent,saveUi):null,live:this.sceneLiveTestOptions(values.scene_live_test,anchor,actor,draftCurrent),
              readCurrent:async desired=>{
                if(!draftCurrent())throw Error('scope');
                const review=!!copyOverlap&&Array.isArray(desired);
                if(review&&!copyOverlap.current())throw Error('scope');
                const fresh=await this.call('scene_difference',{...scope,...(review?{overlap_revision:copyOverlap.scopeRevision,draft_overlap:desired}:{})});
                if(!draftCurrent()||fresh?.entity!==row.entity||fresh?.revision!==row.revision||!Array.isArray(fresh.rows))throw Error('scope');
                // The original target must still be the same verified saved scene.
                const targets=new Map(values.rows.map(item=>[item.entity,JSON.stringify(ui.sceneDraftState(item.target))]));
                if(fresh.rows.length!==targets.size||fresh.rows.some(item=>!targets.has(item.entity)||
                  targets.get(item.entity)!==JSON.stringify(ui.sceneDraftState(item.target))))throw Error('scene changed');
                if(review&&!copyOverlap.current())throw Error('scope');
                return review?{rows:fresh.rows,overlap:fresh.draft_overlap}:fresh.rows;
              }})??null;
            if(!copyDraft)copySlot.textContent='Kein eindeutiger lokaler Entwurf verfügbar. Die Originalszene bleibt unverändert.';
          }
        }catch{if(current()){out.textContent='Aktueller Soll-Ist-Abgleich nicht verfügbar. Es wurde nichts gestartet.';if(strictDry)failDry();}}
      });
    }
    if(replace)replace.replaceWith(box);else parent.append(box);
    sorter();if(replace)onPinChange?.();
    if(focusNotice)status.focus({preventScroll:true});
    return box;
  }
  mountSceneOverlapReview(parent,scope,values,isCurrent){
    const revision=values?.overlap_revision,actor=this.ha.user?.id,connection=this.ha.connection,doc=this.ownerDocument;
    if(this.dataset.pilotAppShell==='true'||this.ha.user?.is_admin!==true||!actor||!isCurrent()||!/^[a-f0-9]{64}$/.test(revision??''))return null;
    const targets=new Map(values.rows.filter(row=>/^light[.][a-z0-9_]{1,160}$/.test(row.entity??'')&&['on','off'].includes(row.target?.state)).map(row=>[row.entity,row]));
    if(!targets.size||targets.size!==values.rows.length)return null;
    const button=doc.createElement('button');button.type='button';button.textContent='Wer steuert dieses Ziel noch?';
    const status=doc.createElement('p');status.setAttribute('role','status');status.hidden=true;parent.append(button,status);
    let cleanup=null;
    button.onclick=async()=>{
      if(!isCurrent()||button.disabled||doc.hidden||!this.ha.states?.[scope.entity])return;
      this.sceneOverlapActive?.clear();
      const sample=this.ha.states[scope.entity],registry=this.ha.entities,states=this.ha.states;
      let closed=false,timer=null;
      const current=()=>!closed&&isCurrent()&&parent.isConnected&&!doc.hidden&&this.ha.user?.id===actor&&this.ha.user?.is_admin===true&&
        this.ha.connection===connection&&connection?.connected===true&&this.ha.states?.[scope.entity]===sample&&this.ha.entities===registry&&
        [...targets.keys()].every(id=>this.ha.states?.[id]===states?.[id]);
      const clear=()=>{if(closed)return;closed=true;clearTimeout(timer);doc.removeEventListener('visibilitychange',sync);connection.removeEventListener?.('disconnected',clear);
        button.disabled=false;status.hidden=true;status.replaceChildren();if(this.sceneOverlapActive?.clear===clear)this.sceneOverlapActive=null;cleanup=null;};
      const sync=()=>{if(!current())clear();};cleanup=clear;this.sceneOverlapActive={clear,sync};
      doc.addEventListener('visibilitychange',sync);connection.addEventListener?.('disconnected',clear);button.disabled=true;
      status.hidden=false;status.textContent='Direkte konfigurierte Gegenrichtungen werden geprüft …';timer=setTimeout(clear,15000);
      try{
        const result=await this.call('scene_difference',{...scope,overlap_revision:revision});if(!current())return clear();
        const proof=result?.overlap_review,rows=proof?.rows;
        if(result?.entity!==scope.entity||result.revision!==scope.revision||proof?.revision!==revision||proof.coverage!=='literal_zone_rules_only'||
          !Array.isArray(rows)||rows.length>3||typeof proof.truncated!=='boolean'||rows.some(row=>!/^automation[.][a-z0-9_]{1,160}$/.test(row?.rule??'')||
          typeof row.rule_name!=='string'||!row.rule_name||!targets.has(row.entity)||!['on','off'].includes(row.direction)||row.direction===targets.get(row.entity).target.state))throw Error('scope');
        const note=doc.createElement('span');note.textContent=rows.length?'Konfigurierte Gegenrichtung, Zeitpunkt/Bedingungen nicht geprüft.':'Keine eindeutige direkte Gegenrichtung in den geprüften Regeln gefunden.';
        const list=doc.createElement('ul');for(const row of rows){const li=doc.createElement('li');li.textContent=`${targets.get(row.entity).name}: ${row.rule_name} → ${row.direction==='on'?'Ein':'Aus'}`;list.append(li);}
        const partial=doc.createElement('span');partial.textContent='Teilabdeckung: nur direkte eindeutig zugeordnete Lichtaktionen dieser Zone.'+(proof.truncated?' Weitere Treffer nicht angezeigt.':'');
        status.replaceChildren(note,list,partial);
      }catch{if(current())status.textContent='Gegenrichtungen konnten nicht bestätigt werden. Szene erneut vergleichen.';}
      finally{if(current())button.disabled=false;else clear();}
    };
    return ()=>{cleanup?.();button.remove();status.remove();};
  }
  mountVacuum(anchor,row,seq,parent=this.shadowRoot,{scopeCurrent=null,showOriginal=true,capabilityCurrent=null}={}){
    if(!/^vacuum\.[a-z0-9_]+$/.test(row.entity))return;
    const labels={start:'Reinigung starten',pause:'Pausieren',return_to_base:'Zur Ladestation'};
    const states={docked:'An der Ladestation',idle:'Bereit',cleaning:'Reinigt',paused:'Pausiert',returning:'Fährt zur Ladestation',error:'Fehler'};
    const box=document.createElement('section'),title=document.createElement('h3'),status=document.createElement('p'),
      feedback=document.createElement('p'),menu=document.createElement('div');
    box.className='ps-device-frame';box.dataset.psVacuumCard='';
    status.className='ps-device-switch-state';status.setAttribute('role','status');
    menu.className='ps-vacuum-actions';
    feedback.className='ps-device-note';feedback.setAttribute('role','status');
    const glyph=psZoneGlyph();title.textContent=row.name;title.prepend(glyph);box.append(title,status,menu,feedback);parent.append(box);
    const active=()=>seq===this.seq&&!this.offline&&box.isConnected&&(!scopeCurrent||scopeCurrent());
    const origin=showOriginal?this.nativeCardEntityDetails(row.entity,row.name,active):null;
    if(origin)box.append(origin);
    const read=items=>{
      const snapshot=items?.[row.entity];
      const exact=!!snapshot&&(!capabilityCurrent||snapshot.entity_id===row.entity);
      const verified=exact&&!snapshot.attributes?.restored&&!snapshot.attributes?.assumed_state;
      const state=verified&&Object.hasOwn(states,snapshot.state)?snapshot.state:null;
      const label=state?states[state]:exact&&snapshot.state==='unavailable'?'Nicht erreichbar':'Status nicht bestätigt';
      return {state,label,stamp:state?(snapshot.last_changed??null):null,permitted:!!state&&(!capabilityCurrent||capabilityCurrent(snapshot)===true)};
    };
    const outcomes={start:['cleaning'],pause:['paused'],return_to_base:['returning','docked']};
    let viewing=null,phase='ready',pending=null,timer,scopeRejected=false;
    const finish=(message='')=>{
      clearTimeout(timer);
      pending=null;phase='ready';feedback.textContent=message;
      showActions();
    };
    const settleLive=()=>{
      if(phase!=='receipt'||!pending||
         !(viewing.state!==pending.expected.state||viewing.stamp!==pending.expected.stamp)||
         !outcomes[pending.action].includes(viewing.state))return false;
      // The visible state is Home Assistant's report, not attribution to this request.
      finish();
      return true;
    };
    const actionButton=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;menu.append(b);return b;};
    const showActions=()=>{
      menu.replaceChildren();
      if(!viewing?.state||!viewing.permitted||scopeRejected)return;
      for(const action of row.actions??[])if(Object.hasOwn(labels,action))actionButton(labels[action],()=>{
        if(!active()||phase!=='ready'||!viewing?.state||!viewing.permitted||scopeRejected)return;
        const expected=viewing;
        phase='confirm';menu.replaceChildren();feedback.textContent=`${row.name}: ${labels[action]}?`;
        actionButton('Jetzt bestätigen',async()=>{
          if(!active()||phase!=='confirm')return;
          box.syncState(this.ha.states);
          if(phase!=='confirm'||viewing?.state!==expected.state||viewing.stamp!==expected.stamp||!viewing.permitted)return;
          phase='sending';pending={action,expected};menu.replaceChildren();feedback.textContent='Auftrag wird übergeben …';
          let submitted=false;
          try{
            const result=await this.call('vacuum',{anchor,entity:row.entity,revision:row.revision,action,expected_state:expected.state});
            submitted=result?.status==='submitted';
          }catch(error){
            if(active()&&error?.code==='changed'){
              if(scopeCurrent)scopeRejected=true;
              finish('Status oder Zuordnung hat sich geändert. Es wurde nichts ausgeführt.');
              return;
            }
            if(active()&&scopeCurrent&&error?.code==='unavailable'){
              scopeRejected=true;finish('Bedienung nicht bestätigt. Details erneut öffnen.');return;
            }
          }
          if(!active())return;
          phase='receipt';
          if(settleLive())return;
          feedback.textContent=submitted?'Warte auf Gerätestatus …':'Auftrag unklar. Warte auf Gerätestatus …';
          timer=setTimeout(()=>{
            if(active()&&phase==='receipt')finish('Keine passende Statusänderung gemeldet.');
          },12000);
        });
        actionButton('Abbrechen',()=>{phase='ready';feedback.textContent='Nicht ausgeführt.';showActions();});
      });
    };
    box.syncState=items=>{
      origin?.syncDetail(items);psSetEntityGlyph(glyph,psEntityGlyph(row.entity,items?.[row.entity]));
      // A changed device capability invalidates this exact integrated card
      // until the user deliberately opens and freshly verifies it again.
      if(capabilityCurrent&&capabilityCurrent(items?.[row.entity])!==true)scopeRejected=true;
      const next=read(items);
      if(scopeRejected)next.permitted=false;
      if(status.textContent!==next.label)status.textContent=next.label;
      status.dataset.state=['cleaning','returning'].includes(next.state)?'on':'idle';
      if(viewing?.state===next.state&&viewing.stamp===next.stamp&&viewing.permitted===next.permitted)return;
      viewing=next;
      if(phase==='confirm'){phase='ready';feedback.textContent='Gerätestatus geändert. Auftrag nicht ausgeführt.';}
      if(phase==='receipt'&&settleLive())return;
      if(phase==='ready')showActions();
    };
    box.syncState(this.ha?.states);
    return box;
  }
  mountThermostat(anchor,row,seq,parent,{scopeCurrent=null,singleOnly=false,showOriginal=true}={}){
    if(!/^climate\.[a-z0-9_]+$/.test(row.entity))return;
    const card=document.createElement('article'),slot=document.createElement('div'),open=document.createElement('button');
    const entry=document.createElement('div'),minus=document.createElement('button'),plus=document.createElement('button'),directNote=document.createElement('p');
    entry.className='ps-climate-actions';directNote.className='ps-device-note';directNote.setAttribute('role','status');
    minus.type=plus.type='button';minus.textContent='−';plus.textContent='+';
    minus.setAttribute('aria-label','Solltemperatur senken');plus.setAttribute('aria-label','Solltemperatur erhöhen');
    entry.append(minus,plus,open,directNote);
    const heading=document.createElement('h3'),state=document.createElement('dl'),mode=document.createElement('p'),nodes={};
    card.dataset.psClimateCard='';card.className='ps-device-frame';
    const glyph=psZoneGlyph();heading.textContent=row.name;heading.prepend(glyph);state.className='ps-device-readings';mode.className='ps-climate-mode';
    for(const [key,caption] of [['current_temperature','Ist'],['temperature','Soll']]){
      const group=document.createElement('div'),name=document.createElement('dt'),value=document.createElement('dd');
      name.textContent=caption;group.append(name,value);state.append(group);nodes[key]=value;if(key==='temperature')nodes.targetLabel=name;
    }
    const band=document.createElement('div'),bandName=document.createElement('dt'),bandValue=document.createElement('dd');
    bandName.textContent='Gemeldeter Sollbereich';band.append(bandName,bandValue);band.hidden=true;state.append(band);
    const format=new Intl.NumberFormat('de-DE',{maximumFractionDigits:2});
    const modes={off:'Aus',heat:'Heizen',cool:'Kühlen',heat_cool:'Heizen/Kühlen',auto:'Automatik',dry:'Entfeuchten',fan_only:'Lüften'};
    const actions={off:'Aus',idle:'Wartet',heating:'Heizt',cooling:'Kühlt',drying:'Entfeuchtet',fan:'Lüftet',defrosting:'Taut ab',preheating:'Heizt vor'};
    const put=(element,text)=>{if(element.textContent!==text)element.textContent=text;};
    const active=()=>seq===this.seq&&slot.isConnected&&!this.offline&&(scopeCurrent?scopeCurrent():this.anchor===anchor);
    const canEdit=()=>active()&&(!singleOnly||singleTargetClimate(row.entity,this.ha.states));
    const origin=showOriginal?this.nativeCardEntityDetails(row.entity,row.name,active):null;
    let generation=0,eligible=true,opening=false,stepBusy=false,blockedBasis=null,pendingDirectScope=null;
    const directActor=this.ha.user?.id,directAdmin=this.ha.user?.is_admin,directConnection=this.ha.connection;
    const directContext=()=>active()&&!document.hidden&&this.ha.panelContract?.legacy!==true&&!!directActor&&
      this.ha.user?.id===directActor&&this.ha.user?.is_admin===directAdmin&&this.ha.connection===directConnection&&directConnection?.connected===true;
    const stepBasis=()=>{
      if(!singleTargetClimate(row.entity,this.ha.states))return null;
      const sample=this.ha.states[row.entity],a=sample.attributes,unit=this.ha.config?.unit_system?.temperature;
      // Use the stock frontend's fallback for a missing step only. A
      // reported range or bad step is not a single-target capability.
      const step=a.target_temp_step??(unit==='°F'?1:unit==='°C'?.5:null);
      if(!['°C','°F'].includes(unit)||(a.supported_features&2)||!Number.isFinite(step)||step<=0||step>a.max_temp-a.min_temp)return null;
      const key=JSON.stringify([sample.state,a.min_temp,a.max_temp,a.temperature,unit,step,a.supported_features]);
      return {min:a.min_temp,max:a.max_temp,value:a.temperature,unit,step,mode:sample.state,key};
    };
    const syncDirect=()=>{
      const b=stepBasis();
      if(b&&blockedBasis!==null&&b.key!==blockedBasis&&!stepBusy&&!opening&&directContext())blockedBasis=null;
      const available=b&&directContext()&&!opening&&!stepBusy&&blockedBasis!==b.key;
      minus.hidden=plus.hidden=!b;minus.disabled=!available||b.value<=b.min;plus.disabled=!available||b.value>=b.max;
    };
    const openEntry=()=>{slot.replaceChildren(entry);syncDirect();};
    open.psClimateEntry=entry;open.psClimateEntryRestored=syncDirect;
    for(const [button,direction] of [[minus,-1],[plus,1]])button.onclick=async()=>{
      const b=stepBasis();if(!b||!directContext()||stepBusy||opening||button.disabled||!button.isConnected||!slot.contains(entry))return;
      const requested=Number(Math.min(b.max,Math.max(b.min,b.value+direction*b.step)).toFixed(12));
      if(requested===b.value)return;
      const epoch=generation,scope={anchor,entity:row.entity,revision:row.revision},authority=this.brainOriginalAuthority(seq);
      let withdrawn=false;
      const sync=()=>{if(!authority()||!directContext()||generation!==epoch||!slot.contains(entry))withdrawn=true;};
      const disconnect=()=>{withdrawn=true;};
      const current=()=>{sync();return !withdrawn;};
      const unchanged=()=>current()&&stepBasis()?.key===b.key;
      pendingDirectScope=sync;this.ownerDocument.addEventListener('visibilitychange',sync);directConnection.addEventListener?.('disconnected',disconnect);
      stepBusy=true;open.disabled=true;syncDirect();directNote.textContent='Solltemperatur wird geprüft …';
      try{
        const values=await this.call('temperature',scope);
        if(!unchanged())return;
        if(!values||['min','max','value','unit','step','mode'].some(k=>values[k]!==b[k])||
           typeof values.observed!=='string'||!values.observed)throw Error('bounds');
        // One deliberate click, one exact scoped write, never replay after
        // stale authority or an ambiguous submission.
        blockedBasis=b.key;
        const reply=await this.call('temperature',{...scope,temperature:requested,observed:values.observed,step_direction:direction});
        if(!current())return;
        let fresh;
        try{fresh=await this.call('temperature',scope);}catch{}
        if(!current())return;
        directNote.textContent=reply?.status==='submitted'&&fresh?.value===requested?
          'Solltemperatur: '+format.format(requested)+' '+b.unit+'.':'Auftrag unklar. Sollwert erneut prüfen.';
      }catch{
        if(current())directNote.textContent='Solltemperatur nicht bestätigt. Kein Auftrag wiederholt.';
      }finally{
        this.ownerDocument.removeEventListener('visibilitychange',sync);directConnection.removeEventListener?.('disconnected',disconnect);
        if(pendingDirectScope===sync)pendingDirectScope=null;
        if(generation===epoch){stepBusy=false;if(slot.contains(open))open.disabled=!canEdit();
          if(withdrawn)directNote.textContent='Zuordnung oder Verbindung geändert. Kein Auftrag wiederholt.';syncDirect();}
      }
    };
    card.syncState=states=>{
      pendingDirectScope?.();
      origin?.syncDetail(states);psSetEntityGlyph(glyph,psEntityGlyph(row.entity,states?.[row.entity]));
      if(singleOnly){
        const valid=singleTargetClimate(row.entity,states);
        if(!valid&&eligible){generation++;opening=false;stepBusy=false;openEntry();}
        eligible=valid;
        if(slot.contains(open))open.disabled=opening||stepBusy||!valid;
      }
      const snapshot=states?.[row.entity],attrs=snapshot?.attributes;
      const unit=this.ha.config?.unit_system?.temperature??'';
      const valid=attrs&&!['unknown','unavailable'].includes(snapshot.state)&&!attrs.restored&&!attrs.assumed_state;
      const temp=value=>Number.isFinite(value)?[format.format(value),unit].filter(Boolean).join(' '):'Nicht verfügbar';
      put(nodes.current_temperature,temp(valid?attrs.current_temperature:null));
      const range=valid&&Number.isFinite(attrs.target_temp_low)&&Number.isFinite(attrs.target_temp_high)
        &&attrs.target_temp_low<=attrs.target_temp_high;
      const scalar=valid&&Number.isFinite(attrs.temperature);
      const both=range&&scalar&&Number.isSafeInteger(attrs.supported_features)&&(attrs.supported_features&3)===3;
      const rangeText=range?temp(attrs.target_temp_low)+' – '+temp(attrs.target_temp_high):'Nicht verfügbar';
      put(nodes.temperature,range&&!scalar?rangeText:temp(valid?attrs.temperature:null));
      put(nodes.targetLabel,both?'Gemeldeter Sollwert':'Soll');band.hidden=!both;put(bandValue,both?rangeText:'');
      const chosen=valid&&Object.hasOwn(modes,snapshot.state)?modes[snapshot.state]:'nicht bestätigt';
      const running=valid&&Object.hasOwn(actions,attrs.hvac_action)?actions[attrs.hvac_action]:'nicht gemeldet';
      put(mode,valid?'Modus: '+chosen+' · Betrieb: '+running:'Klimastatus nicht bestätigt.');
      syncDirect();
    };
    open.type='button';open.textContent='Solltemperatur ändern';
    slot.append(entry);card.append(heading,state,mode,slot);if(origin)card.append(origin);parent.append(card);card.syncState(this.ha.states);
    open.onclick=async()=>{
      if(!canEdit()||opening||stepBusy||open.disabled)return;
      opening=true;open.disabled=true;syncDirect();
      const epoch=generation,guard=()=>canEdit()&&generation===epoch;
      try{
        const data=await this.call('workspace',{anchor});
        if(!guard())return;
        const matches=data.thermostats?.filter(r=>r.entity===row.entity);
        if(matches?.length!==1||matches[0].revision!==row.revision)throw Error('binding');
        const report=this.ha.states?.[row.entity],attrs=report?.attributes;
        const rangeOnly=attrs&&(Number(attrs.supported_features)&2)
          && (!(Number(attrs.supported_features)&1)||!Number.isFinite(attrs.temperature))
          && !['unknown','unavailable'].includes(report.state)&&!attrs.restored&&!attrs.assumed_state
          && Number.isFinite(attrs.target_temp_low)&&Number.isFinite(attrs.target_temp_high)
          && attrs.target_temp_low<=attrs.target_temp_high;
        if(!rangeOnly){await this.openTemperatureEditor(anchor,row,seq,slot,open,null,guard);return;}
        if(singleOnly)throw Error('single setpoint only');
        const helpers=await window.loadCardHelpers?.();
        if(!helpers)throw Error('frontend');
        const card=await helpers.createCardElement({type:'tile',entity:row.entity,name:row.name,
          tap_action:{action:'none'},icon_tap_action:{action:'none'},hold_action:{action:'none'},
          double_tap_action:{action:'none'},features:[{type:'target-temperature',style:'buttons'}]});
        if(!guard())return;
        if(!card||card.localName==='hui-error-card')throw Error('frontend');
        card.dataset.psThermostat=row.entity;card.hass=this.ha;
        const close=document.createElement('button');close.type='button';close.textContent='Temperatureinstellung schließen';
        close.onclick=()=>{open.disabled=false;openEntry();open.focus()};
        slot.replaceChildren(card,close);
      }catch{
        if(!guard())return;
        open.disabled=false;
        const message=document.createElement('p');message.setAttribute('role','status');
        message.textContent='Solltemperatur derzeit nicht verfügbar.';
        slot.replaceChildren(entry,message);
      }finally{
        if(generation===epoch){opening=false;if(slot.contains(open))open.disabled=!canEdit();syncDirect();}
      }
    };
    return card;
  }
  async openTemperatureEditor(anchor,row,seq,slot,open,reload=null,scopeGuard=null){
    const scope={anchor,entity:row.entity,revision:row.revision};
    const validValues=values=>values&&['min','max','value'].every(k=>Number.isFinite(values[k]))&&
      values.min<=values.value&&values.value<=values.max&&typeof values.observed==='string';
    const current=()=>seq===this.seq&&slot.isConnected&&!this.offline&&(scopeGuard?scopeGuard():this.anchor===anchor);
    if(!current())return;
    let values=await this.call('temperature',scope);
    if(!current()||(reload&&!slot.contains(reload)))return;
    if(!validValues(values))throw Error('bounds');
    const label=document.createElement('label'),input=document.createElement('input');
    const send=document.createElement('button'),close=document.createElement('button'),status=document.createElement('p');
    const form=document.createElement('div'),buttons=document.createElement('div');
    form.className='ps-climate-editor';buttons.className='ps-climate-actions';status.className='ps-device-note';
    status.setAttribute('role','status');
    const unit=this.ha.config?.unit_system?.temperature??'';
    const step=this.ha.states?.[row.entity]?.attributes?.target_temp_step;
    const validStep=Number.isFinite(step)&&step>0;
    label.textContent='Solltemperatur'+(unit?' · '+unit:'');
    Object.assign(input,{type:'number',step:validStep?step:'any',min:values.min,max:values.max,value:values.value,required:true});
    const range=document.createElement('small');range.className='ps-device-note';
    const format=new Intl.NumberFormat('de-DE',{maximumFractionDigits:12});
    const boundUnit=unit?' '+unit:'';
    const paintRange=()=>range.textContent=`Bereich ${format.format(values.min)}–${format.format(values.max)}${boundUnit}${validStep?' · Schritt '+format.format(step)+boundUnit:''}`;
    paintRange();
    label.append(input);
    send.type=close.type='button';send.textContent='Solltemperatur übernehmen';close.textContent='Temperatureinstellung schließen';
    close.onclick=()=>{open.disabled=false;slot.replaceChildren(open.psClimateEntry??open);open.psClimateEntryRestored?.();open.focus()};
    const editCurrent=async(requested,message)=>{
      // Read the authoritative setpoint once; never repeat an uncertain write.
      let fresh;
      try{fresh=await this.call('temperature',scope);}catch{}
      if(!current()||!slot.contains(send))return;
      if(!validValues(fresh)){
        status.textContent=message||'Solltemperatur konnte nicht gelesen werden.';
        return;
      }
      values=fresh;Object.assign(input,{min:fresh.min,max:fresh.max,value:fresh.value,disabled:false});
      paintRange();send.disabled=false;cardState();
      status.textContent=fresh.value===requested?'Solltemperatur: '+format.format(fresh.value)+boundUnit+'.':
        message||'Aktuell gemeldet: '+format.format(fresh.value)+boundUnit+'.';
    };
    const cardState=()=>slot.parentNode?.syncState?.(this.ha.states);
    send.onclick=async()=>{
      if(!current()||send.disabled||!input.reportValidity())return;
      const requested=input.valueAsNumber;
      send.disabled=true;input.disabled=true;status.textContent='Solltemperatur wird übernommen …';
      try{
        const reply=await this.call('temperature',{...scope,temperature:requested,observed:values.observed});
        if(!current()||!slot.contains(send))return;
        await editCurrent(requested,reply?.status==='submitted'?'':'Auftrag unklar.');
      }catch(err){
        if(!current()||!slot.contains(send))return;
        if(err.code!=='changed'){await editCurrent(requested,'Auftrag unklar.');return;}
        status.textContent='Sollwert oder Modus wurde inzwischen geändert. Dein Entwurf wurde nicht übernommen.';
        const reread=document.createElement('button');
        reread.type='button';reread.textContent='Aktuellen Sollwert laden';
        reread.onclick=async()=>{
          if(!current()||!slot.contains(reread)||reread.getAttribute('aria-disabled')==='true')return;
          reread.setAttribute('aria-disabled','true');status.textContent='Aktueller Sollwert wird gelesen …';
          try{await this.openTemperatureEditor(anchor,row,seq,slot,open,reread,scopeGuard);}
          catch{
            if(!current()||!slot.contains(reread))return;
            reread.removeAttribute('aria-disabled');status.textContent='Sollwert konnte nicht gelesen werden. Kein Auftrag gesendet.';
          }
        };
        send.after(reread);
      }
    };
    const focusReload=reload&&slot.getRootNode().activeElement===reload;
    if(reload)status.textContent='Aktueller Sollwert geladen. Der alte Entwurf wurde verworfen.';
    buttons.append(send,close);form.append(label,range,buttons,status);slot.replaceChildren(form);
    if(!reload||focusReload)input.focus({preventScroll:true});
  }
  showGrantReview(zones){
    const seq=++this.seq;
    const buttons=this.draw('Freigaben prüfen','Nur für dein angemeldetes HA-Admin-Konto. Die Prüfung schaltet nichts.');
    const current=()=>seq===this.seq&&this.isConnected&&!this.offline;
    buttons('Zurück zu Einstellungen',()=>this.showNativeSettings(null));
    const list=document.createElement('fieldset'),legend=document.createElement('legend'),form=[];
    legend.textContent='Habitus-Zonen auswählen';list.append(legend);
    for(const row of zones){
      const label=document.createElement('label'),check=document.createElement('input');
      label.style.display='block';check.type='checkbox';check.value=row.anchor;check.disabled=row.state==='unknown';
      label.append(check,document.createTextNode(' '+row.name));list.append(label);form.push(check);
    }
    const status=document.createElement('p');status.setAttribute('role','status');
    this.shadowRoot.append(list,status);
    const review=buttons('Auswahl prüfen',async()=>{
      const anchors=form.filter(e=>e.checked&&!e.disabled).map(e=>e.value);
      if(!anchors.length||anchors.length>13){status.textContent='Bitte 1 bis 13 Zonen auswählen.';review.disabled=false;return;}
      try{
        const data=await this.call('review_grants',{anchors});
        if(!current())return;
        if(!Array.isArray(data.rows)||!data.rows.length)throw Error('scope');
        const show=this.draw('Geprüfte Einzelaktionen','Nur bestätigte Leuchten und Steckdosen der gewählten Zonen. Andere Geräte bleiben unverändert.');
        const rows=document.createElement('ul');
        for(const row of data.rows){
          const line=document.createElement('li');
          line.textContent=row.zone+' · '+row.name+' ('+row.entity+') · '+(row.action==='turn_on'?'Ein':row.action==='set_brightness'?'Helligkeit einstellen':'Aus')+
            (row.existing?' · schon freigegeben':' · neu');
          rows.append(line);
        }
        this.shadowRoot.append(rows);
        const count=data.rows.filter(row=>!row.existing).length;
        const actionCount=count===1?'1 Aktion':count+' Aktionen';
        if(data.proof&&count)show(actionCount+' für mein Konto freigeben',async()=>{
          if(!current())return;
          const submit=++this.seq;
          this.draw('Freigaben speichern','Geprüfte Auswahl wird bestätigt. Keine Geräte werden geschaltet.');
          try{
            const reply=await this.call('confirm_grants',{proof:data.proof});
            if(submit!==this.seq||this.offline)return;
            if(reply.status!=='granted'||reply.actions!==count)throw Error('unconfirmed');
            this.draw('Freigaben gespeichert',actionCount+' freigegeben. Keine Geräte geschaltet.')('Zurück zu Einstellungen',()=>this.showNativeSettings(null));
          }catch{if(submit===this.seq&&!this.offline)this.draw('Freigabe nicht bestätigt','Bitte neu prüfen. Kein automatischer Neuversuch.')('Erneut prüfen',()=>this.showGrantReview(zones));}
        });
        show(data.proof?'Abbrechen':'Zurück',()=>this.showGrantReview(zones));
      }catch{if(current()){status.textContent='Keine vollständige Prüfung möglich. Bitte Auswahl und Verbindung prüfen.';review.disabled=false;}}
    });
  }
  sonosGroupMembers(states,player){
    const members=id=>{
      const row=states?.[id],attrs=row?.attributes;
      if(!row||['unknown','unavailable'].includes(row.state)||attrs?.restored||attrs?.assumed_state)return null;
      const list=attrs?.group_members;
      if(!Array.isArray(list)||list.length<1||list.length>32||
          !list.every(item=>typeof item==='string'&&/^media_player\.[a-z0-9_]+$/.test(item))||
          !list.includes(id)||new Set(list).size!==list.length)return null;
      return list;
    };
    const reported=members(player);
    if(!reported)return null;
    const ids=new Set(reported);
    for(const id of reported){
      const other=members(id);
      // The first entry is the coordinator. All visible members must agree.
      if(!other||other[0]!==reported[0]||other.length!==reported.length||other.some(id=>!ids.has(id)))return null;
    }
    for(const id of Object.keys(states??{})){
      if(!id.startsWith('media_player.')||ids.has(id))continue;
      if(members(id)?.some(id=>ids.has(id)))return null;
    }
    return reported.slice();
  }
  sonosGroupCount(states,player){return this.sonosGroupMembers(states,player)?.length??null;}
  async mountZoneDashboardButtons(anchor,slot,seq,room,mediaSlot=slot){
    const labels={start:'Zone ein',lights_off:'Alle Lichter aus',restore_light:'Vorheriges Licht wiederherstellen',
      accent:'Akzentlicht ein',soundcloud:'SoundCloud'};
    const active=()=>seq===this.seq&&slot.isConnected&&!this.offline;
    try{
      const scope=room?{anchor,room}:{anchor};
      const data=await this.call('zone_buttons',scope);
      if(!active())return;
      const available=new Set(data.actions??[]);
      for(const kind of Object.keys(labels)){
        if(!available.has(kind))continue;
        const media=kind==='soundcloud'?data.soundcloud:null;
        if(kind==='soundcloud'&&!media)continue;
        const row=document.createElement('div'),button=document.createElement('button'),text=document.createElement('p');
        const target=media?mediaSlot:slot;
        row.className='ps-zone-action';row.dataset.psAction=kind;
        row.append(button,text);target.append(row);
        if(target.parentNode?.dataset?.psSection)target.parentNode.hidden=false;
        button.type='button';button.textContent=labels[kind];text.setAttribute('role','status');
        let pending=false, mediaIntent=null;
        if(media){
          row.className='ps-device-frame ps-media-card';
          const heading=document.createElement('h3'),switchState=document.createElement('p'),
            playingNote=document.createElement('div'),track=document.createElement('strong'),sourceNote=document.createElement('span'),
            groupNote=document.createElement('p'),note=document.createElement('p');
          heading.textContent=media.player?'Sonos':'SoundCloud';switchState.className='ps-device-switch-state';
          switchState.setAttribute('role','status');
          const groupDetails=document.createElement('details'),groupSummary=document.createElement('summary'),
            groupMembers=document.createElement('ul');
          groupDetails.className='ps-media-group-details';groupSummary.textContent='Wiedergabedetails';
          note.className='ps-device-note ps-media-control-state';
          groupDetails.append(groupSummary,note,groupNote,groupMembers);
          row.prepend(heading,switchState,playingNote);
          row.append(groupDetails);text.className='ps-device-note';
          // Only the dashboard's exact mapped Sonos player, never a group
          // coordinator, neighboring player or the SoundCloud toggle itself.
          const original=this.nativeCardEntityDetails(
            /^media_player\.[a-z0-9_]{1,128}$/.test(media.player??'')?media.player:null,'Sonos',()=>active()&&row.isConnected);
          if(original)row.append(original);
          playingNote.className='ps-media-observation';playingNote.hidden=true;
          playingNote.append(track,sourceNote);
          groupNote.className='ps-media-group';groupNote.hidden=!media.player;
          groupMembers.hidden=true;
          const plain=value=>{
            if(typeof value!=='string')return '';
            const text=value.trim().replace(/\s+/g,' ');
            if(!text||/^(?:[a-z][a-z0-9+.-]*:\/\/|spotify:|x-sonos)/i.test(text))return '';
            return text.length>120?text.slice(0,119)+'…':text;
          };
          const nameFrom=state=>{
            const name=plain(state?.attributes?.friendly_name);
            return name&&!/^media_player\.[a-z0-9_]+$/i.test(name)?name:'';
          };
          let lastGroupDisplay='';
          row.dataset.psSoundcloud='';
          row.syncState=(states)=>{if(!active())return;
            const fresh=entity=>{
              const row=entity?states?.[entity]:null;
              return row&&!row.attributes?.restored&&!row.attributes?.assumed_state?row:null;
            };
            const state=fresh(media.entity)?.state,speaker=fresh(media.player),playing=speaker?.state;
            const statesByPlayer={playing:'Sonos spielt',paused:'Sonos pausiert',buffering:'Sonos lädt',
              idle:'Sonos spielt gerade nicht',off:'Sonos ist aus',standby:'Sonos im Standby'};
            const confirmed=Object.hasOwn(statesByPlayer,playing);
            const title=media.player?(confirmed&&nameFrom(speaker)||'Sonos'):'SoundCloud';
            original?.syncDetail(states,title);
            if(heading.textContent!==title)heading.textContent=title;
            const status=confirmed?statesByPlayer[playing]:playing==='unavailable'?'Sonos nicht erreichbar':'Wiedergabe unbekannt';
            if(switchState.textContent!==status)switchState.textContent=status;
            switchState.dataset.state=playing==='playing'?'on':playing==='unavailable'?'warning':'idle';
            const attrs=playing==='playing'?speaker.attributes??{}:{};
            const source=plain(attrs.source),trackTitle=plain(attrs.media_title),artist=trackTitle?plain(attrs.media_artist):'';
            const trackName=artist?trackTitle+' · '+artist:trackTitle;
            if(track.textContent!==trackName)track.textContent=trackName;
            track.hidden=!trackName;
            const sourceName=source?'Quelle: '+source:'';
            if(sourceNote.textContent!==sourceName)sourceNote.textContent=sourceName;
            sourceNote.hidden=!source;
            playingNote.hidden=!trackName&&!source;
            if(media.player){
              const members=this.sonosGroupMembers(states,media.player);
              const count=members?.length;
              const group=count===1?'Einzelner Lautsprecher':count?
                count+' Lautsprecher in einer Sonos-Gruppe':'Sonos-Gruppe nicht bestätigt';
              if(groupNote.textContent!==group)groupNote.textContent=group;
              const names=count>1?members.map((id,index)=>{
                const name=nameFrom(fresh(id));
                return name?{name,coordinator:index===0}:null;
              }):[];
              const knownNames=names.filter(Boolean),unknown=names.length-knownNames.length;
              const display=knownNames.length?JSON.stringify([knownNames,unknown]):'';
              if(display!==lastGroupDisplay){
                lastGroupDisplay=display;groupMembers.replaceChildren();
                if(display){
                  for(const {name,coordinator} of knownNames){
                    const item=document.createElement('li');
                    item.textContent=name+(coordinator?' · Gruppenkoordinator':'');groupMembers.append(item);
                  }
                  if(unknown){
                    const item=document.createElement('li');
                    item.textContent=unknown===1?'Ein Name nicht gemeldet.':unknown+' Namen nicht gemeldet.';
                    groupMembers.append(item);
                  }
                }
                groupMembers.hidden=!display;
              }
            }
            const controlStatus=(media.shared?'Geteilter Sonos · ':'')+'SoundCloud-Schalter: '+
              (state==='on'?'Ein':state==='off'?'Aus':'nicht verfügbar');
            if(note.textContent!==controlStatus)note.textContent=controlStatus;
            if(pending)return;
            button.textContent=state==='on'?'SoundCloud beenden':state==='off'?'SoundCloud starten':'SoundCloud nicht verfügbar';
            button.disabled=!['on','off'].includes(state);
            button.toggleAttribute('data-ps-action-primary',state==='off');
            mediaIntent=state==='on'?'turn_off':state==='off'?'turn_on':null;
          };
          row.syncState(this.ha?.states);
        }
        button.onclick=async()=>{
          if(!active()||button.disabled)return;
          const intent=media?{intent:mediaIntent}:{};
          const root=row.getRootNode(),doc=row.ownerDocument;
          const previousFocus=root.activeElement,previousDocumentFocus=doc.activeElement;
          button.disabled=true;pending=true;
          try{
            const preview=await this.call('zone_buttons',{...scope,kind,...intent});
            if(!active())return;
            const confirm=document.createElement('button'),stop=document.createElement('button');
            confirm.type=stop.type='button';confirm.dataset.psActionPrimary='';confirm.textContent=button.textContent+' bestätigen';stop.textContent='Abbrechen';
            const observed=preview.media_scope;
            const warnings=media?[
              observed?.playing?(intent.intent==='turn_on'?
                'Sonos spielt bereits. SoundCloud kann die laufende Quelle wechseln.':
                'Sonos spielt bereits. Diese Aktion kann die Wiedergabe beenden.'):'',
              observed?.shared?'Dieser Sonos wird in mehreren Habitus-Zonen bedient.':'',
              observed?.group_reported>1?'Weitere Lautsprecher der gemeldeten Gruppe können betroffen sein.':
                !observed?.group_reported?'Sonos-Gruppe nicht bestätigt.':'',
            ].filter(Boolean):[];
            text.textContent=[...(warnings.length?warnings:['Vorhandene Aktion aus dem Habitus-Dashboard.']),
              'Gültig für 10 Sekunden.'].join(' ');
            let timeout;
            const hasFocus=()=>root.activeElement===confirm||root.activeElement===stop;
            const close=()=>{clearTimeout(timeout);confirm.remove();stop.remove();};
            const finishPreview=message=>{
              if(!active()||!confirm.isConnected)return;
              const restoreFocus=hasFocus();
              close();pending=false;button.disabled=false;row.syncState?.(this.ha?.states);text.textContent=message;
              if(restoreFocus&&!button.disabled)button.focus({preventScroll:true});
            };
            const cancel=()=>finishPreview('Nicht ausgeführt.');
            stop.onclick=cancel;
            const onKey=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancel();}};
            stop.onkeydown=confirm.onkeydown=onKey;
            confirm.onclick=async()=>{
              if(!active()||!confirm.isConnected)return;
              const moveFocus=hasFocus();
              close();text.textContent=kind==='accent'?'Akzentlicht wird angefordert …':'Auftrag wird übergeben …';
              if(moveFocus){text.tabIndex=-1;text.focus({preventScroll:true});}
              try{
                const reply=await this.call('zone_buttons',{...scope,kind,proof:preview.proof,...intent},
                  kind==='accent'?35000:undefined);
                const outcomes={
                  accent_timeout:'Leuchten nicht rechtzeitig erreichbar. Die Akzentlicht-Szene wurde nicht angefordert.',
                  accent_scene_requested:'Akzentlicht-Szene angefordert. Lichtzustand nicht bestätigt.',
                  submitted:kind==='soundcloud'?'SoundCloud angefordert.':
                    kind==='accent'?'Szenenaufruf übergeben. Lichtzustand nicht bestätigt.':'Skriptaufruf übergeben. Gerätewirkung nicht bestätigt.',
                };
                if(active())text.textContent=Object.hasOwn(outcomes,reply.status)?outcomes[reply.status]:
                  'Status unklar. Kein erneuter Aufruf.';
              }catch(err){if(active())text.textContent=media&&err.code==='changed'?
                'Zustand oder Zuordnung hat sich geändert. Nicht ausgeführt; bitte neu prüfen.':
                'Auftrag nicht bestätigt. Kein erneuter Aufruf.';}
              finally{pending=false;if(active()){if(media)row.syncState(this.ha?.states);else if(kind==='accent')button.disabled=false;}}
            };
            row.append(stop,confirm);
            const stayed=root.activeElement===previousFocus&&doc.activeElement===previousDocumentFocus;
            const blurredTrigger=previousFocus===button&&!root.activeElement&&doc.activeElement===doc.body;
            if(stayed||blurredTrigger)stop.focus();
            timeout=setTimeout(()=>finishPreview('Vorschau abgelaufen.'),10000);
          }catch{if(active()){pending=false;button.disabled=false;row.syncState?.(this.ha?.states);text.textContent='Zuordnung oder Freigabe nicht bestätigt.';}}
        };
      }
    }catch{/* No ambiguous or unauthorized dashboard actions are mounted. */}
  }
  async zoneEndStatus(anchor,slot,seq){
    try{
      const data=await this.call('end_status',{anchor});
      if(seq!==this.seq||this.offline||!slot.isConnected)return;
      if(data.available){
        const button=document.createElement('button');button.type='button';button.textContent='Zone beenden';
        button.onclick=()=>{button.disabled=true;this.zoneEndPreview(anchor)};
        slot.append(button);return;
      }
      const reason=document.createElement('p');
      reason.textContent=data.name?'Zone beenden: Keine Ausführungsfreigabe.':
        data.dashboard_candidate?.name?'Zone beenden: '+data.dashboard_candidate.name+' im Habitus-Dashboard gefunden. Die PilotSuite-Abschaltrolle fehlt.':
        'Zone beenden: Kein bestätigtes Skript.';
      slot.append(reason);
      if(this.ha.user?.is_admin){
        const connection=this.ha.connection,actor=this.ha.user.id,review=document.createElement('button'),report=document.createElement('div');
        review.type='button';review.textContent='Vorhandenes Abschaltskript prüfen';report.setAttribute('role','status');
        slot.append(review,report);
        const current=()=>seq===this.seq&&slot.isConnected&&!this.offline&&this.anchor===anchor&&
          this.ha?.connection===connection&&connection?.connected===true&&this.ha.user?.id===actor&&this.ha.user?.is_admin===true;
        review.onclick=async()=>{
          if(review.disabled||!current())return;review.disabled=true;report.textContent='Vorhandenes Abschaltskript wird gelesen …';
          try{
            const result=await this.call('review_end_adoption',{anchors:[anchor]});
            if(!current())return;
            const row=result?.rows?.[0],messages={dashboard_action_not_verified:'Kein eindeutig zugeordnetes Abschaltskript im Habitus-Dashboard gefunden.',
              explicit_role_not_verified:'Native Abschaltrolle oder geladene Skriptidentität nicht bestätigt. Keine Ausführungsfreigabe abgeleitet.',
              dashboard_and_native_role_differ:'Dashboard und native Abschaltrolle verweisen auf unterschiedliche Skripte. Zuordnung prüfen.',
              review_stale:'Zuordnung hat sich während der Prüfung geändert. Erneut prüfen.',
              explicit_grant_required:'Native Rollen und geladene Skriptidentität bestätigt; persönliche Ausführungsfreigabe fehlt.',
              grant_present:'Native Rollen und persönliche Freigabe bei dieser Prüfung bestätigt. Vor Ausführung erneut prüfen.'};
            if(result?.read_only!==true||!Array.isArray(result.rows)||result.rows.length!==1||row?.anchor!==anchor||!Object.hasOwn(messages,row.status))throw Error('scope');
            report.replaceChildren();
            if(row.status!=='dashboard_action_not_verified'){
              if(!/^script\.[a-z0-9_]{1,128}$/.test(row.entity??'')||typeof row.name!=='string'||!row.name.trim()||row.name.length>160)throw Error('scope');
              const identity=document.createElement('p');identity.textContent=row.name+' ('+row.entity+')';report.append(identity);
              if(typeof row.registry_id==='string'&&row.registry_id.length>0&&row.registry_id.length<=128){
                const key=document.createElement('p');key.textContent='Registry-ID: '+row.registry_id;report.append(key);
              }
              if(Array.isArray(row.missing_roles)&&row.missing_roles.length<=2&&row.missing_roles.every(role=>['pilotsuite_zone_end','pilotsuite_control'].includes(role))){
                const roles=document.createElement('p');roles.textContent=row.missing_roles.length?'Fehlende Rollen: '+row.missing_roles.join(', '):'Beide Rollen am Skript vorhanden.';report.append(roles);
                if(row.missing_roles.length){
                  const next=document.createElement('p');next.textContent='Die Übernahme ergänzt ausschließlich fehlende registrierte Rollen und prüft eine persönliche Freigabe. Das Originalskript bleibt unverändert; es wird nicht gestartet.';report.append(next);
                  if(row.status==='explicit_role_not_verified'&&typeof row.registry_id==='string'&&row.registry_id.length>0&&row.registry_id.length<=128)
                    this.mountEndAdoption(anchor,row,report,current);
                }
              }
            }
            const text=document.createElement('p');text.textContent=messages[row.status]+' Nur Prüfung; kein Skript gestartet, keine Rolle oder Freigabe geändert.';report.append(text);
          }catch{if(current())report.textContent='Abschaltskript-Prüfung nicht bestätigt. Keine Änderung durchgeführt.';}
          finally{if(current())review.disabled=false;}
        };
      }
      const b=data.grant_binding;
      if(this.ha.user?.is_admin&&b?.zone===anchor&&b.entity?.startsWith('script.')&&
          typeof b.registry==='string'&&typeof b.revision==='string'){
        const button=document.createElement('button');button.textContent='Abschaltskript für mich freigeben';
        button.onclick=()=>this.previewEndGrant(anchor,b,data.name);slot.append(button);
      }
    }catch{if(seq===this.seq&&slot.isConnected)slot.textContent='Zone beenden: Status nicht bestätigt.'}
  }
  mountEndAdoption(anchor,row,host,current){
    const area=document.createElement('div'),start=document.createElement('button'),status=document.createElement('p');
    area.className='ps-end-adoption';start.type='button';start.textContent='Originalskript für diese Zone übernehmen';
    status.setAttribute('role','status');area.append(start,status);host.append(area);
    const active=()=>current()&&area.isConnected&&!document.hidden;
    const request={anchor,entity:row.entity,registry_id:row.registry_id};
    const showStatus=value=>{
      const messages={required_labels_missing:'Benötigte Rollenlabels fehlen im Home-Assistant-Register. Bitte die Rollen bewusst anlegen und erneut prüfen. Keine Änderung durchgeführt.',
        prior_grant_review_required:'Für dieses Originalskript sind ältere Freigaben hinterlegt. Übernahme aus Sicherheitsgründen nicht möglich; bestehende Freigaben prüfen. Keine Änderung durchgeführt.',
        changed:'Zuordnung, Rolle oder Freigabestand hat sich geändert. Bitte neu prüfen.',
        unavailable:'Übernahme nicht verfügbar. Keine automatische Änderung.',
        roles_unconfirmed:'Änderung der Rollen nicht bestätigt. Bitte Originalskript prüfen. Keine automatische Wiederholung.',
        roles_adopted_grant_unconfirmed:'Rollen übernommen; persönliche Ausführungsfreigabe nicht bestätigt. Keine automatische Wiederholung. Zone erneut prüfen.',
        adopted:'Originalskript übernommen und persönliche Ausführungsfreigabe bestätigt. Kein Skript gestartet.'};
      status.textContent=messages[value]??'Übernahmestand nicht bestätigt. Keine automatische Wiederholung.';
    };
    const refresh=()=>{
      const button=document.createElement('button');button.type='button';button.textContent='Zonenstatus neu laden';
      button.onclick=()=>{if(active())this.showWorkspace();};area.append(button);
    };
    start.onclick=async()=>{
      if(!active()||start.disabled)return;
      start.disabled=true;status.textContent='Originalskript und Rollen werden geprüft …';
      try{
        const plan=await this.call('end_adoption',{...request,operation:'preview'});
        if(!active())return;
        if(plan?.status!=='preview'){showStatus(plan?.status);start.disabled=false;return;}
        if(plan.anchor!==anchor||plan.entity!==row.entity||plan.registry_id!==row.registry_id||
           typeof plan.proof!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(plan.proof)||plan.seconds!==60||
           !Array.isArray(plan.missing_roles)||!plan.missing_roles.length||plan.missing_roles.length>2||
           new Set(plan.missing_roles).size!==plan.missing_roles.length||plan.missing_roles.some(role=>!row.missing_roles.includes(role))||
           plan.missing_roles.length!==row.missing_roles.length)throw Error('scope');
        const confirm=document.createElement('button'),cancel=document.createElement('button');
        confirm.type=cancel.type='button';confirm.textContent='Übernahme und persönliche Freigabe bestätigen';cancel.textContent='Abbrechen';
        status.textContent=row.name+' ('+row.entity+'): '+plan.missing_roles.join(', ')+' ergänzen und nur für dein Konto freigeben. Kein Skript starten.';
        area.append(confirm,cancel);const expires=performance.now()+60000;
        const finish=()=>{confirm.remove();cancel.remove();};
        cancel.onclick=()=>{if(active()){finish();status.textContent='Abgebrochen. Keine Änderung durchgeführt.';start.disabled=false;start.focus();}};
        confirm.onclick=async()=>{
          if(!active()||confirm.disabled)return;
          if(performance.now()>=expires){finish();status.textContent='Vorschau abgelaufen. Keine Änderung durchgeführt.';start.disabled=false;return;}
          confirm.disabled=cancel.disabled=true;status.textContent='Übernahme wird geprüft …';
          try{
            const result=await this.call('end_adoption',{...request,operation:'confirm',proof:plan.proof});
            if(!active())return;
            finish();
            const adopted=result?.status==='adopted'&&result.anchor===anchor&&result.entity===row.entity&&result.registry_id===row.registry_id;
            showStatus(result?.status==='adopted'&&!adopted?null:result?.status);
            refresh(); // never retry a partial or uncertain role/grant write
          }catch{if(active()){finish();showStatus(null);refresh();}}
        };
        confirm.focus({preventScroll:true});
      }catch{if(active()){showStatus('unavailable');start.disabled=false;}}
    };
  }
  previewEndGrant(anchor,b,name){
    const seq=++this.seq,user=this.ha.user?.id;
    const button=this.draw('Abschaltskript freigeben',`${name} (${b.entity}). Nur für dein Konto. Das Skript wird jetzt nicht gestartet.`);
    button('Freigabe bestätigen',async()=>{
      if(seq!==this.seq||this.offline||!this.ha.user?.is_admin||this.ha.user.id!==user)return;
      const send=++this.seq;this.draw('Abschaltskript','Freigabe wird geprüft …');
      try{
        await this.call('change',{operation:'grant',user_id:user,zone_id:anchor,member_id:b.entity,
          registry_id:b.registry,binding_revision:b.revision,action:'end_zone'});
        if(send===this.seq)this.showWorkspace();
      }catch{if(send===this.seq)this.draw('Freigabe nicht bestätigt','Es wird nichts automatisch wiederholt.')('Zurück zur Zone',()=>this.showWorkspace())}
    });
    button('Abbrechen',()=>this.showWorkspace());
  }
  async zoneEndPreview(anchor){
    const seq=++this.seq,deadline=performance.now()+10000;
    this.draw('Zone beenden','Zuordnung und Freigabe werden erneut geprüft …');
    const loadingFocus=this.ownerDocument.activeElement,loadingControl=this.shadowRoot.activeElement;
    try{
      const data=await this.call('end_preview',{anchor});
      if(seq!==this.seq||this.offline)return;
      const focusSafe=this.ownerDocument.activeElement===loadingFocus&&this.shadowRoot.activeElement===loadingControl;
      this.draw('Zone beenden',`Bestehendes Home-Assistant-Skript: ${data.name} (${data.entity}). Gültig für höchstens 10 Sekunden.`);
      const actions=document.createElement('section'),cancel=document.createElement('button'),
        confirm=document.createElement('button'),status=document.createElement('p');
      actions.setAttribute('aria-label','Zone beenden bestätigen');
      actions.className='ps-end-confirm';
      cancel.type=confirm.type='button';cancel.textContent='Abbrechen';confirm.textContent='Jetzt bestätigen';
      status.setAttribute('role','status');
      const current=()=>seq===this.seq&&actions.isConnected&&!this.offline;
      let timer=null,expired=false;
      const expire=()=>{
        if(expired||!current())return;
        expired=true;
        const replaceFocus=this.shadowRoot.activeElement===confirm;
        confirm.remove();cancel.textContent='Zurück zur Zone';
        status.textContent='Bestätigung abgelaufen. Kein Skriptaufruf gesendet.';
        if(replaceFocus)cancel.focus({preventScroll:true});
      };
      cancel.onclick=()=>{
        if(!current())return;
        clearTimeout(timer);this.showWorkspace({focus:true});
      };
      actions.onkeydown=event=>{
        if(event.key==='Escape'){event.preventDefault();cancel.click();}
      };
      confirm.onclick=async()=>{
        if(!current()||expired)return;
        if(performance.now()>=deadline){expire();return;}
        clearTimeout(timer);
        const send=++this.seq;this.endInFlight=true;this.endOutcomeUnknown=false;this.draw('Zone beenden','Auftrag wird geprüft …');
        try{
          const reply=await this.call('confirm',{proof:data.proof});
          if(send!==this.seq)return;
          this.endInFlight=false;
          this.draw('Zone beenden',reply.status==='submitted'?'Skriptaufruf übergeben. Ausführung und Wirkung nicht bestätigt.':'Auftragsstatus nicht bestätigt. Kein erneuter Aufruf.')('Zurück zur Zone',()=>this.showWorkspace());
        }catch{if(send===this.seq){this.endInFlight=false;this.endOutcomeUnknown=true;
          this.draw('Zone beenden','Auftrag nicht bestätigt. Kein erneuter Aufruf.')('Zurück zur Zone',()=>this.showWorkspace())}}
      };
      actions.append(status,cancel,confirm);this.shadowRoot.append(actions);
      if(focusSafe)cancel.focus({preventScroll:true});
      const remaining=deadline-performance.now();
      if(remaining<=0)expire();else timer=setTimeout(expire,remaining);
    }catch{if(seq===this.seq)this.draw('Zone beenden','Nicht freigegeben oder Zuordnung geändert.')('Zurück zur Zone',()=>this.showWorkspace())}
  }
  stopDialog(){
    if(this.receive)removeEventListener('message',this.receive);
    this.receive=null;
  }
  listen(){
    this.draw('Styx · Zonenauskunft','Frage bitte aus dem App-Chat öffnen. Nur lesend, keine Geräteaufträge.');
    if(!window.opener||this.offline)return;
    this.receive=event=>{
      if(event.origin!==location.origin||event.source!==window.opener||event.data?.kind!=='ps-dialog')return;
      const question=event.data.question;
      if(typeof question!=='string'||!question.trim()||question.length>2500)return;
      this.stopDialog();window.opener=null;
      const button=this.draw('Styx · Zonenauskunft',question);
      button('Auskunft prüfen',()=>this.inquire(question));
    };
    addEventListener('message',this.receive);window.opener.postMessage('ps-dialog-ready',location.origin);
  }
  mountZoneViewNavigation(anchor,name,otherLabel,selectOther,{protectYaml=false}={}){
    const navigation=document.createElement('nav'),actions=document.createElement('div');
    navigation.className='ps-location-nav';
    navigation.setAttribute('aria-label','Zonen-Navigation: '+this.workspaceZoneMenuName(name));
    actions.className='ps-location-back';navigation.append(actions);
    let request=(control,action)=>{if(control.isConnected&&!this.offline)action();};
    if(protectYaml){
      const alert=document.createElement('section'),message=document.createElement('p'),
        stay=document.createElement('button'),leave=document.createElement('button');
      alert.setAttribute('aria-label','Ungespeicherte Änderungen');
      alert.className='ps-editor-leave';alert.hidden=true;
      message.setAttribute('role','status');
      stay.type=leave.type='button';stay.textContent='Im Editor bleiben';
      leave.textContent='Entwürfe verwerfen und weiter';
      alert.append(message,stay,leave);navigation.append(alert);
      let pending;
      const saving=()=>!!this.shadowRoot.querySelector('[data-rule-saving]');
      const cancel=()=>{
        if(!pending)return;
        const {control}=pending;pending=null;alert.hidden=true;
        control.focus({preventScroll:true});
      };
      stay.onclick=cancel;
      alert.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();cancel();}};
      const show=(control,action)=>{
        pending={control,action};const busy=saving();
        alert.hidden=false;leave.hidden=busy;
        message.textContent=busy?'Eine Regel wird noch gespeichert. Warte auf die Bestätigung.':
          'Beim Verlassen gehen ungespeicherte YAML-Entwürfe verloren. Die Originalregeln bleiben unverändert.';
        stay.focus();
      };
      leave.onclick=()=>{
        if(!pending||!alert.isConnected||this.offline)return;
        if(saving()){show(pending.control,pending.action);return;}
        const {action}=pending;pending=null;alert.hidden=true;action();
      };
      request=(control,action)=>{
        if(!control.isConnected||!navigation.isConnected||this.offline)return;
        if(saving()||this.shadowRoot.querySelector('[data-rule-draft]')){show(control,action);return;}
        action();
      };
    }
    const add=(label,action)=>{
      const control=document.createElement('button');control.type='button';control.textContent=label;
      control.onclick=()=>request(control,action);actions.append(control);
    };
    add('Zur Zone',()=>this.selectWorkspaceLocation(anchor));
    add(otherLabel,selectOther);
    this.shadowRoot.append(navigation);
    return request;
  }
  showZoneReadFailure(title,anchor,retry,chooseLabel,choose){
    const button=this.draw(title,anchor?
      'Diese Zone konnte nicht geladen werden. Es werden keine alten oder leeren Ergebnisse angezeigt.':
      'Die Zonenliste konnte nicht geladen werden.');
    button('Erneut versuchen',retry);
    if(anchor)button('Zur Zone',()=>this.selectWorkspaceLocation(anchor));
    if(anchor)button(chooseLabel,choose);
  }
  mountLegacyZoneMembership(anchor,data,seq,{editor=false,scopedNative=false}={}){
    const {section,body}=this.workspaceSection('Entitäten und Zonen-Tags','zone-membership');
    const note=document.createElement('p'),label=document.createElement('label'),select=document.createElement('select'),
      verify=document.createElement('button'),status=document.createElement('p'),link=document.createElement('a');
    note.textContent='Diese native Anbindung bestätigt nur die vorhandenen Mitglieder. Neue Entitäten können hier noch nicht hinzugefügt werden. Dafür ist die aktuelle PilotSuite-Integration in Home Assistant und ihr bestätigter Zonen-Editor nötig. Die App-Aktualisierung allein aktualisiert diese Integration nicht.';
    status.setAttribute('role','status');
    label.textContent='Entität dieser Zone ';label.append(select);
    verify.type='button';verify.textContent='Originalentität prüfen';
    link.textContent='Originalentität in Home Assistant öffnen (neuer Tab)';link.target='_blank';link.rel='noopener';
    link.hidden=true;
    const entityId=id=>typeof id==='string'&&/^[a-z0-9_]{1,32}\.[a-z0-9_]{1,128}$/.test(id);
    const members=(payload,id)=>Array.isArray(payload?.members)?payload.members.filter(row=>row?.entity===id):[];
    const ha=this.ha,connection=ha?.connection,actor=ha?.user?.id;
    const readable=id=>Object.hasOwn(this.ha?.states??{},id);
    const current=()=>seq===this.seq&&section.isConnected&&!this.offline&&connection?.connected===true&&
      actor&&actor===this.ha?.user?.id&&connection===this.ha?.connection&&
      (this.ha?.panelContract?.legacy===true||scopedNative&&this.appNativeZoneEditorAvailable())&&
      (editor?this.zoneEditorAnchor===anchor:this.anchor===anchor);
    const ids=new Map();
    for(const row of Array.isArray(data?.members)?data.members:[]){
      if(entityId(row?.entity)&&readable(row.entity)&&members(data,row.entity).length===1)
        ids.set(row.entity,typeof row.name==='string'?row.name:row.entity);
    }
    body.append(note);
    if(!ids.size){status.textContent='Keine eindeutig lesbare Entität dieser Zone verfügbar.';body.append(status);return section;}
    select.add(new Option('Entität auswählen',''));
    for(const [id,name] of ids)select.add(new Option(name===id?id:name+' · '+id,id));
    verify.disabled=true;body.append(label,verify,status,link);
    let request=0;
    const reset=()=>{
      ++request;link.hidden=true;link.removeAttribute('href');status.textContent='';
      verify.disabled=!ids.has(select.value);
    };
    select.onchange=reset;
    const scoped=(id,token)=>current()&&token===request&&select.value===id&&readable(id);
    verify.onclick=async()=>{
      const id=select.value;
      if(!current()||!ids.has(id)||!readable(id)||verify.disabled)return;
      reset();const token=request;verify.disabled=true;status.textContent='Zonenmitglied wird geprüft …';
      try{
        const fresh=await this.call('workspace',{anchor});
        if(!scoped(id,token))return;
        if(typeof fresh?.zone!=='string'||!fresh.zone||members(fresh,id).length!==1)
          throw Error('membership');
        // Registry lookup is exact and only on explicit click. A denied or
        // unsupported lookup must not imply that tags are directly editable.
        let registered=false;
        if(this.ha.user.is_admin===true){
          try{
            const row=await ha.callWS({type:'config/entity_registry/get',entity_id:id});
            registered=row?.entity_id===id&&!row.disabled_by;
          }catch{/* Readable stock details remain available. */}
        }
        if(!scoped(id,token))return;
        link.href='/config/entities?'+new URLSearchParams({'more-info-entity-id':id});
        link.hidden=false;
        status.textContent=registered?'Entität im Home-Assistant-Register bestätigt.':'Nur Originaldetails bestätigt, keine Tag-Bearbeitung in PilotSuite.';
        link.onclick=event=>{if(!scoped(id,token))event.preventDefault();};
        link.focus();
      }catch{if(scoped(id,token))status.textContent='Die Entität gehört nicht mehr eindeutig zur gewählten Zone.';}
      finally{if(scoped(id,token))verify.disabled=false;}
    };
    return section;
  }
  mountNativeZoneMembership(anchor,data,seq,{reload=null,management=null}={}){
    if(this.ha?.panelContract?.legacy===true)return this.mountLegacyZoneMembership(anchor,data,seq);
    const {section,body}=this.workspaceSection('Entitäten und Zonen-Tags','zone-membership');
    const note=document.createElement('p');
    note.textContent='Die Zuordnungen stammen aus Home Assistant. Eine Entität kann zu mehreren Zonen gehören.'+
      (this.ha.user?.is_admin===true?' Suchen und Filtern ändert keine Zuordnung.':'');
    body.append(note);
    const members=Array.isArray(data.members)?data.members.filter(row=>
      typeof row?.entity==='string'&&/^[a-z0-9_]+\.[a-z0-9_]{1,128}$/.test(row.entity)):[];
    const details=document.createElement('details'),summary=document.createElement('summary');
    summary.textContent='Zugeordnete Entitäten · '+(Array.isArray(data.members)?members.length:'nicht bestätigt');
    details.append(summary);
    if(members.length){
      const list=document.createElement('ul');
      for(const row of members){
        const item=document.createElement('li');
        item.textContent=typeof row.name==='string'&&row.name!==row.entity?row.name+' · '+row.entity:row.entity;
        list.append(item);
      }
      details.append(list);
    }
    body.append(details);
    const staged=this.nativeManagementStaged();
    const manageCurrent=()=>!staged||this.nativeView==='editor'&&management?.current(anchor,'devices')===true;
    const exactReview=data.zone_membership_review?.schema==='pilotsuite/zone-membership-review/1'&&data.zone_membership_review.anchor===anchor;
    // The Settings duplicate remains a passive roster in staged Native.
    // Only the explicit watched Devices route may mount membership editing.
    if(this.ha.user?.is_admin!==true||typeof this.ha.user.id!=='string'||!this.ha.user.id||
       !manageCurrent()||staged&&!exactReview)return section;
    const label=document.createElement('label'), entity=document.createElement('input'), inspect=document.createElement('button');
    label.textContent='Entität hinzufügen oder Tag-Zuordnung ändern';entity.type='text';entity.maxLength=160;
    entity.autocomplete='off';entity.autocapitalize='none';entity.spellcheck=false;entity.placeholder='light.beispiel';
    label.append(entity);inspect.type='button';inspect.textContent='Native Tag-Zuordnung prüfen';
    const status=document.createElement('p'), actions=document.createElement('div');
    status.setAttribute('role','status');
    const review=data.zone_membership_review;
    const verified=review?.schema==='pilotsuite/zone-membership-review/1'&&review.anchor===anchor;
    const validRow=row=>typeof row?.entity==='string'&&/^[a-z0-9_]+\.[a-z0-9_]{1,128}$/.test(row.entity)
      &&typeof row.name==='string'&&row.name.length>0&&row.name.length<=160;
    const picker=document.createElement('details'), pickerTitle=document.createElement('summary');
    pickerTitle.textContent='Entität nach Namen oder Tag suchen';picker.open=true;picker.append(pickerTitle);
    const searchLabel=document.createElement('label'), search=document.createElement('input');
    searchLabel.textContent='Name oder Entitäts-ID';search.type='search';search.maxLength=160;
    search.autocomplete='off';searchLabel.append(search);
    const resultNote=document.createElement('p'),results=document.createElement('ul');
    resultNote.setAttribute('role','status');
    const choices=new Map(members.filter(validRow).map(row=>[row.entity,row]));
    for(const row of verified&&Array.isArray(review.candidates)?review.candidates.slice(0,512):[]){
      if(validRow(row))choices.set(row.entity,row);
    }
    const memberScope=document.createElement('label'), memberFilter=document.createElement('select');
    memberScope.append('Zuordnung zur Zone',memberFilter);
    const assigned=data.label_membership;
    const directKnown=assigned?.truncated===false&&Array.isArray(assigned?.items)&&
      assigned.items.length<=512&&assigned.items.every(row=>typeof row?.entity==='string'&&
        /^[a-z0-9_]+\.[a-z0-9_]{1,128}$/.test(row.entity));
    const memberIds=new Set((directKnown?assigned.items:members).map(row=>row.entity));
    memberFilter.add(new Option('Alle lesbaren Entitäten',''));
    memberFilter.add(new Option(directKnown?'Noch nicht direkt zugeordnet':'Nicht in der Mitgliederliste','new'));
    memberFilter.add(new Option(directKnown?'Bereits direkt zugeordnet':'In der Mitgliederliste','existing'));
    if(typeof reload==='function'&&verified)memberFilter.value='new';
    const filterLabel=document.createElement('label'), filter=document.createElement('select');
    filterLabel.append('Nach vorhandenem HA-Tag filtern',filter);
    const anyTag=document.createElement('option');anyTag.value='';anyTag.textContent='Alle vorhandenen Tags';filter.append(anyTag);
    const labelOptions=new Map(), byEntityLabels=new Map();
    for(const row of choices.values()){
      const keys=new Set();
      for(const tag of Array.isArray(row.labels)?row.labels.slice(0,32):[]){
        if(typeof tag?.id!=='string'||!/^[a-z0-9_]{1,128}$/.test(tag.id)||
           typeof tag.name!=='string'||!tag.name.trim()||tag.name.length>80)continue;
        labelOptions.set(tag.id,tag.name);keys.add(tag.id);
      }
      byEntityLabels.set(row.entity,keys);
    }
    const nameCounts=new Map();
    for(const name of labelOptions.values())nameCounts.set(name,(nameCounts.get(name)||0)+1);
    for(const [id,name] of [...labelOptions].sort((a,b)=>a[1].localeCompare(b[1],'de')||a[0].localeCompare(b[0]))){
      const option=document.createElement('option');option.value=id;
      option.textContent=nameCounts.get(name)>1?name+' ('+id+')':name;filter.append(option);
    }
    filterLabel.hidden=!labelOptions.size;
    const select=row=>{
      if(!viewCurrent()||saving)return;
      entity.value=row.entity;entity.dispatchEvent(new Event('input'));
      status.textContent=row.name+' ausgewählt. Die Zuordnung wird erst beim Prüfen gelesen.';
      inspect.focus();
    };
    const addRow=(list,row,reason='')=>{
      const li=document.createElement('li'),choose=document.createElement('button');
      choose.type='button';choose.textContent=row.name+' · '+row.entity;choose.onclick=()=>{if(choose.isConnected)select(row);};
      li.append(choose);
      if(reason){const caption=document.createElement('p');caption.textContent=reason;li.append(caption);}
      list.append(li);
    };
    const searchRows=()=>{
      const q=search.value.trim().toLocaleLowerCase('de');
      results.replaceChildren();
      const selectedTag=filter.value;
      const membership=memberFilter.value;
      const found=q||selectedTag||membership?[...choices.values()].filter(row=>(!q||(row.name+' '+row.entity).toLocaleLowerCase('de').includes(q))
        &&(!selectedTag||byEntityLabels.get(row.entity)?.has(selectedTag))
        &&(!membership||memberIds.has(row.entity)===(membership==='existing'))):[];
      for(const row of found.slice(0,12))addRow(results,row);
      const message=!q&&!selectedTag&&!membership?'Suche nach einer neuen oder bereits zugeordneten Entität.':!found.length?'Keine bestätigte lesbare Entität gefunden.':
        found.length>12?'Die ersten 12 passenden Entitäten. Suche bei Bedarf verfeinern.':found.length+' passende Entität(en).';
      resultNote.textContent=message+(verified&&review.truncated?' Die Serverliste ist begrenzt; eine vollständige Entitäts-ID kann unten gezielt geprüft werden.':'');
    };
    search.addEventListener('input',searchRows);filter.addEventListener('change',searchRows);memberFilter.addEventListener('change',searchRows);
    const filters=document.createElement('div');filters.className='ps-membership-filters';
    filters.append(searchLabel,memberScope,filterLabel);
    searchRows();picker.append(filters,resultNote,results);
    const suggestions=document.createElement('details'),suggestionTitle=document.createElement('summary');
    suggestionTitle.textContent='Zuordnungsvorschläge prüfen';suggestions.append(suggestionTitle);
    const proposed=document.createElement('ul');
    for(const row of verified&&Array.isArray(review.suggestions)?review.suggestions.slice(0,32):[]){
      if(validRow(row)&&typeof row.reason==='string'&&row.reason.length>0&&row.reason.length<=240&&
        choices.has(row.entity)&&!members.some(member=>member.entity===row.entity))addRow(proposed,row,row.reason);
    }
    if(proposed.childElementCount)suggestions.append(proposed);
    else{const none=document.createElement('p');none.textContent='Keine bestätigten Vorschläge für diese Zone.';suggestions.append(none);}
    body.append(picker,suggestions,label,inspect,status,actions);
    const actor=this.ha.user.id,connection=this.ha.connection,doc=section.ownerDocument,mountedView=this.nativeView;
    let retired=false;
    const viewCurrent=()=>manageCurrent()&&!retired&&seq===this.seq&&section.isConnected&&!this.offline&&!!actor&&
      this.ha.user?.id===actor&&this.ha.user?.is_admin===true&&this.ha.connection===connection&&connection?.connected===true&&
      this.nativeView===mountedView&&(mountedView==='editor'?this.zoneEditorAnchor===anchor&&this.nativeSection!=='labels':mountedView==='settings'&&this.settingsAnchor===anchor)&&
      !doc.hidden&&doc.visibilityState!=='hidden';
    let ticket=null,saving=false;
    if(staged&&management)management.pendingWrite=()=>saving&&ticket?.phase==='save';
    const controls=()=>{inspect.disabled=!viewCurrent()||saving||ticket?.phase==='inspect';entity.disabled=!viewCurrent()||saving;};
    const stop=()=>{ticket=null;};
    const unknown='Speicherung nicht bestätigt. Bitte native Zuordnung erneut prüfen.';
    const withdraw=()=>{const prior=ticket;if(!prior){controls();return;}
      stop();actions.replaceChildren();status.textContent=saving?unknown:'Zuordnung nicht mehr aktuell. Bitte native Zuordnung erneut prüfen.';controls();};
    const current=(request,id)=>ticket===request&&viewCurrent()&&request.authority.current()&&
      (this.nativeZoneMenuRegistry??0)===request.registry&&this.ha.entities===request.entities&&entity.value.trim()===id;
    const discoveryRegistry=this.nativeZoneMenuRegistry??0,discoveryEntities=this.ha.entities;
    const discovery=staged&&management&&mountedView==='editor'&&this.dataset?.pilotAppShell!=='true'&&
      management.current(anchor,'devices')===true?mountPsAdminDiscovery({host:body,anchor,capability:data.admin_zone_discovery_supported,
        current:()=>viewCurrent()&&this.nativeManagementLease===management&&
          (this.nativeZoneMenuRegistry??0)===discoveryRegistry&&this.ha.entities===discoveryEntities,
        canChoose:()=>!saving,read:options=>this.call('workspace',{anchor,admin_zone_discovery:options}),choose:select}):null;
    const sync=()=>{discovery?.sync();if(ticket&&!current(ticket,ticket.id))withdraw();else controls();};
    section.dataset.psMembershipAuthority='';section.syncMembership=sync;
    // One scoped mount watcher retains the ability to re-enable a deliberate
    // inspect on return from visibility loss. No network read is automatic.
    const visibility=()=>{discovery?.sync();if(doc.hidden||doc.visibilityState==='hidden')withdraw();else controls();};
    const disconnected=()=>{retired=true;withdraw();dispose();};
    const nodes=new Set([section]),observer=new MutationObserver(records=>{
      if(!section.isConnected||records.some(record=>[...record.removedNodes].some(node=>nodes.has(node)))){
        retired=true;withdraw();dispose();
      }else sync();
    });
    const dispose=()=>{discovery?.dispose();observer.disconnect();doc.removeEventListener('visibilitychange',visibility);connection?.removeEventListener?.('disconnected',disconnected);};
    for(let node=section.parentNode;node;node=node.parentNode??node.host){nodes.add(node);observer.observe(node,{childList:true});}
    doc.addEventListener('visibilitychange',visibility);connection?.addEventListener?.('disconnected',disconnected);
    const begin=id=>{
      stop();const request={id,phase:'inspect',authority:this.workspaceHistoryAuthority(seq),registry:this.nativeZoneMenuRegistry??0,entities:this.ha.entities};ticket=request;
      controls();return request;
    };
    const button=text=>{const el=document.createElement('button');el.type='button';el.textContent=text;actions.append(el);return el;};
    const matches=(row,id)=>row?.anchor===anchor&&row.entity===id&&typeof row.label==='string'&&
      typeof row.present==='boolean'&&typeof row.revision==='string'&&row.revision.length>0;
    entity.addEventListener('input',()=>{if(saving){withdraw();return;}stop();actions.replaceChildren();status.textContent='';controls();});
    inspect.onclick=async()=>{
      if(!inspect.isConnected||inspect.disabled||saving||!viewCurrent())return;
      const id=entity.value.trim();stop();actions.replaceChildren();
      if(!/^[a-z0-9_]+\.[a-z0-9_]{1,128}$/.test(id)){
        status.textContent='Bitte eine vollständige Home-Assistant-Entitäts-ID eingeben.';controls();return;
      }
      const request=begin(id);
      status.textContent='Native Tag-Zuordnung wird gelesen …';
      try{
        const row=await this.call('zone_label_membership',{anchor,entity:id,action:'inspect'});
        if(!current(request,id)){if(ticket===request)withdraw();return;}
        if(!matches(row,id))throw Error();
        request.phase='ready';
        status.textContent=id+' · '+row.label+(row.present?' ist zugeordnet.':' ist nicht zugeordnet.');
        const wanted=!row.present;
        const preview=button(wanted?'Hinzufügen vorbereiten':'Entfernen vorbereiten');
        preview.onclick=async()=>{
          if(!preview.isConnected||!current(request,id)||saving||preview.getAttribute('aria-disabled')==='true')return;
          preview.setAttribute('aria-disabled','true');request.phase='preview';
          const restoreReviewFocus=()=>{
            if(this.shadowRoot.activeElement!==preview)return;
            status.tabIndex=-1;status.focus();
          };
          try{
            const prospect=await this.call('zone_label_membership',{anchor,entity:id,action:'preview',present:wanted,revision:row.revision});
            if(!current(request,id)){if(ticket===request)withdraw();return;}
            if(!matches(prospect,id)||prospect.label!==row.label||prospect.revision!==row.revision||prospect.present!==row.present||
              prospect.desired!==wanted||typeof prospect.preview!=='string'||!prospect.preview)throw Error();
            request.phase='prepared';
            status.textContent='Vorschau: '+id+' · direkten Tag '+row.label+(wanted?' hinzufügen.':' entfernen.')+' Andere Tags und Geräte-Zuordnungen bleiben erhalten.';
            restoreReviewFocus();actions.replaceChildren();
            const save=button('Tag-Änderung in Home Assistant speichern');
            const cancel=button('Abbrechen');
            cancel.onclick=()=>{if(!cancel.isConnected||!current(request,id)||saving)return;stop();actions.replaceChildren();status.textContent='Abgebrochen. Nichts geändert.';controls();inspect.focus();};
            save.onclick=async()=>{
              if(!save.isConnected||!current(request,id)||saving||save.disabled)return;
              saving=true;request.phase='save';save.disabled=true;cancel.disabled=true;controls();
              try{
                const result=await this.call('zone_label_membership',{anchor,entity:id,action:'save',present:wanted,
                  revision:row.revision,preview:prospect.preview});
                // The original command may already have reached HA, including
                // a registry event caused by its own save. Never infer absence
                // of a write or replay it after the inspection authority ends.
                if(!current(request,id)){if(ticket===request)withdraw();return;}
                if(!matches(result,id)||result.label!==row.label||result.present!==wanted)throw Error();
                stop();actions.replaceChildren();status.textContent='Native Tag-Zuordnung bestätigt.';
                if(typeof reload==='function')void reload(id,wanted,row.label);
                else status.textContent+=' Einstellungen erneut öffnen, um die Mitgliederliste neu zu lesen.';
              }catch{if(ticket===request){stop();actions.replaceChildren();status.textContent=unknown;}}
              finally{saving=false;controls();}
            };
          }catch{if(current(request,id)){
            status.textContent='Vorschau nicht bestätigt. Bitte Zuordnung erneut prüfen.';
            restoreReviewFocus();stop();actions.replaceChildren();controls();
          }else if(ticket===request)withdraw();}
        };
      }catch{if(current(request,id)){stop();status.textContent='Native Tag-Zuordnung ist hier nicht bestätigt oder nicht verfügbar.';}else if(ticket===request)withdraw();}
      finally{controls();}
    };
    controls();
    return section;
  }
  mountNativeLabelAdministration({editor=false}={}){
    // Native HA owns label identities and assignment. Global edits beyond
    // creation still use its original register.
    if(this.ha.user?.is_admin!==true||
      (this.ha.panelContract?.legacy!==true&&!this.appNativeZoneEditorAvailable()&&this.ha.panels?.['pilotsuite-zone']?.title!=='PilotSuite'))return;
    const {body}=this.workspaceSection(editor?'Labels verwalten':'Allgemeine Home-Assistant-Tags','native-label-administration');
    const note=document.createElement('p'),links=document.createElement('ul');
    note.textContent=editor?'Vorhandene HA-Labels kannst du hier lesen, suchen und neue anlegen. Zonen-Zuordnungen verwaltest du im eigenen Menüpunkt Geräte verwalten. Für weitere globale Änderungen bleibt das Home-Assistant-Register verfügbar.':
      'Globale Tags werden in Home Assistant verwaltet. Einzelne Zonen-Zuordnungen sind im Zonen-Editor zu finden.';
    if(this.dataset.pilotAppShell==='true')note.textContent+=' Die optionalen Links zum Originalregister öffnen sich in einem neuen Tab; PilotSuite bleibt offen.';
    const connection=this.ha.connection,actor=this.ha.user.id;
    const management=editor&&this.nativeManagementStaged()?this.nativeManagementLease:null;
    if(editor&&this.nativeManagementStaged()&&!management?.current(undefined,'labels'))return;
    const manageCurrent=()=>!management||management.current(undefined,'labels');
    for(const [href,text] of [
      ['/config/labels','Tags in Home Assistant verwalten'],
      ['/config/entities','Tags an Home-Assistant-Entitäten zuweisen'],
    ]){
      const item=document.createElement('li'),link=document.createElement('a');
      link.href=href;link.textContent=text;
      if(management)link.onclick=event=>{if(!link.isConnected||!manageCurrent())event.preventDefault();};
      if(this.dataset.pilotAppShell==='true'){
        link.target='_blank';link.rel='noopener noreferrer';
        link.onclick=event=>{
          if(this.offline||!body.isConnected||!connection?.connected||this.ha.connection!==connection||
             this.ha.user?.id!==actor||this.ha.user?.is_admin!==true)event.preventDefault();
        };
      }
      item.append(link);links.append(item);
    }
    body.append(note);
    if(editor){
      // The existing HA session owns this registry. No local label database,
      // background reads, or alternate registry are introduced here.
      const picker=document.createElement('div'),read=document.createElement('button'),status=document.createElement('p'),
        filter=document.createElement('label'),query=document.createElement('input'),results=document.createElement('ul');
      picker.className='zone-rule-search ps-native-label-list';picker.dataset.psLabelRegistry='';
      read.type='button';read.textContent='Vorhandene HA-Labels lesen';status.setAttribute('role','status');
      filter.append('HA-Labels suchen ',query);filter.hidden=true;
      Object.assign(query,{type:'search',autocomplete:'off',maxLength:128,placeholder:'Name oder Label-ID'});
      results.setAttribute('aria-label','Vorhandene HA-Labels');
      const create=document.createElement('button'),form=document.createElement('form'),nameLabel=document.createElement('label'),
        nameInput=document.createElement('input'),save=document.createElement('button'),cancel=document.createElement('button'),
        createStatus=document.createElement('p'),createNote=document.createElement('p');
      create.type='button';create.textContent='Label anlegen';create.disabled=true;
      form.hidden=true;nameLabel.append('Labelname ',nameInput);
      Object.assign(nameInput,{type:'text',required:true,maxLength:128,autocomplete:'off'});
      createNote.textContent='Legt ein neues Label direkt in Home Assistant an. Geräte und bestehende Labels bleiben unverändert.';
      save.type='button';save.textContent='Label speichern';save.disabled=true;
      cancel.type='button';cancel.textContent='Abbrechen';createStatus.setAttribute('role','status');
      form.addEventListener('submit',event=>event.preventDefault());
      form.append(nameLabel,createNote,save,cancel);
      picker.append(read,status,filter,results,create,form,createStatus);body.append(picker);
      const seq=this.seq,current=()=>seq===this.seq&&body.isConnected&&!this.offline&&this.nativeView==='editor'&&
        !!actor&&connection?.connected===true&&this.ha.connection===connection&&this.ha.user?.id===actor&&this.ha.user?.is_admin===true&&manageCurrent();
      let rows=[],generation=0,busy=false,fresh=false,writing=false;
      const metadata=this.mountLabelMetadataEditor(picker,{current:()=>current()&&!busy&&form.hidden,seq,connection,onUnconfirmed:management?()=>management.stop():null});
      if(management)management.pendingWrite=()=>writing||metadata.saving();
      const clear=()=>{rows=[];fresh=false;filter.hidden=true;results.replaceChildren();metadata.choices([]);};
      const closeForm=()=>{form.hidden=true;nameInput.value='';};
      const labelName=()=>nameInput.value.trim();
      const validName=()=>labelName().length>0&&labelName().length<=128&&!/[\u0000-\u001f\u007f]/.test(labelName());
      const syncControls=()=>{
        read.disabled=!current()||busy||metadata.pending();create.disabled=!current()||busy||!fresh||metadata.pending();query.disabled=busy||metadata.pending();
        nameInput.disabled=cancel.disabled=!current()||busy;
        save.disabled=!current()||busy||!fresh||form.hidden||!validName();
      };
      const entry=row=>{
        const id=row?.label_id,name=row?.name;
        if(typeof id!=='string'||!id.trim()||id.length>256||typeof name!=='string'||!name.trim()||name.length>256)throw Error('label');
        return {id,name,key:this.workspaceSearchKey(name+' '+id)};
      };
      const validate=answer=>{
        if(!Array.isArray(answer)||answer.length>2048)throw Error('labels');
        const seen=new Set(),validated=[];
        for(const row of answer){
          const value=entry(row);
          if(seen.has(value.id))throw Error('label');
          seen.add(value.id);validated.push(value);
        }
        return validated.sort((a,b)=>a.name.localeCompare(b.name,'de')||a.id.localeCompare(b.id));
      };
      const bounded=async message=>{
        let timer;
        try{return await Promise.race([
          this.ha.callWS(message),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),13000);})
        ]);}finally{clearTimeout(timer);}
      };
      picker.syncState=()=>{
        const savingMetadata=metadata.saving();metadata.sync();
        if(current())return;
        ++generation;busy=false;clear();closeForm();query.value='';links.hidden=true;syncControls();
        status.textContent='Aktuelle Sitzung oder Admin-Freigabe nicht bestätigt.';createStatus.textContent=savingMetadata?'Speicherung nicht bestätigt. Bitte Metadaten erneut prüfen, nicht erneut speichern.':'';
      };
      const render=()=>{
        if(!current()||metadata.pending())return;
        const terms=this.workspaceSearchKey(query.value).trim().split(/\s+/).filter(Boolean);
        const matches=rows.filter(row=>terms.every(term=>row.key.includes(term)));
        results.replaceChildren(...matches.slice(0,100).map(row=>{
          const item=document.createElement('li');item.textContent=row.name+' · '+row.id;return item;
        }));
        metadata.choices(matches.slice(0,100));
        status.textContent=matches.length===0?(rows.length?'Keine passenden HA-Labels.':'Keine HA-Labels im Register.'):
          matches.length===1?'1 HA-Label gefunden.':matches.length+' HA-Labels gefunden.';
        if(matches.length>100)status.textContent+=' Die ersten 100 werden angezeigt. Suche bei Bedarf eingrenzen.';
      };
      query.addEventListener('input',render);
      read.onclick=async()=>{
        if(!current()||busy)return;
        const request=++generation;busy=true;clear();closeForm();syncControls();
        createStatus.textContent='';status.textContent='HA-Labels werden gelesen …';
        const active=()=>current()&&request===generation;
        try{
          const answer=await bounded({type:'config/label_registry/list'});
          if(!active())return;
          rows=validate(answer);fresh=true;filter.hidden=!rows.length;render();
        }catch{if(active()){if(management){management.stop();return;}clear();status.textContent='HA-Labels hier nicht verfügbar. Das Home-Assistant-Register bleibt erreichbar.';}}
        finally{if(active()){busy=false;syncControls();}}
      };
      create.onclick=()=>{
        if(!current()||busy||!fresh)return;
        metadata.clear();form.hidden=false;createStatus.textContent='';syncControls();nameInput.focus();
      };
      nameInput.addEventListener('input',syncControls);
      cancel.onclick=()=>{
        if(!current()||busy)return;
        closeForm();createStatus.textContent='';syncControls();create.focus();
      };
      save.onclick=async()=>{
        if(!current()||busy||!fresh||form.hidden||!validName())return;
        const name=labelName();
        if(rows.some(row=>row.name===name)){
          createStatus.textContent='Dieses Label ist bereits im Home-Assistant-Register vorhanden.';return;
        }
        const previousIds=new Set(rows.map(row=>row.id)),request=++generation;
        busy=true;writing=true;syncControls();
        createStatus.textContent='Neues HA-Label wird angelegt und geprüft …';
        const active=()=>current()&&request===generation;
        try{
          // Core owns the admin check, unique-name validation and ID allocation.
          // Only a deliberate Save sends one create; errors never retry it.
          const created=entry(await bounded({type:'config/label_registry/create',name}));
          if(!active())return;
          if(created.name!==name||previousIds.has(created.id))throw Error('unconfirmed create');
          const answer=await bounded({type:'config/label_registry/list'});
          if(!active())return;
          const confirmed=validate(answer);
          if(!confirmed.some(row=>row.id===created.id&&row.name===created.name))throw Error('unconfirmed readback');
          rows=confirmed;fresh=true;query.value='';filter.hidden=!rows.length;render();closeForm();
          createStatus.textContent='HA-Label angelegt: '+created.name+' · '+created.id;
        }catch{
          if(active()){
            if(management){management.stop();return;}
            clear();closeForm();status.textContent='HA-Labels erneut lesen.';
            createStatus.textContent='Labelanlage nicht bestätigt. Bitte Register erneut lesen und prüfen; nicht blind erneut speichern.';
          }
        }finally{if(active()){busy=false;writing=false;syncControls();}}
      };
      metadata.onChange(syncControls);syncControls();
    }
    body.append(links);
  }
  mountLabelMetadataEditor(picker,{current,seq,connection,onUnconfirmed=null}){
    const area=document.createElement('section'),title=document.createElement('h3'),label=document.createElement('label'),
      select=document.createElement('select'),inspect=document.createElement('button'),status=document.createElement('p'),
      form=document.createElement('div'),preview=document.createElement('button'),save=document.createElement('button'),cancel=document.createElement('button');
    area.hidden=true;title.textContent='Label-Metadaten bearbeiten';label.append('HA-Label für Metadaten ',select);
    inspect.type=preview.type=save.type=cancel.type='button';inspect.textContent='Metadaten prüfen';preview.textContent='Metadaten-Änderung vorbereiten';
    save.textContent='Metadaten: Änderung bestätigen';cancel.textContent='Metadaten-Bearbeitung abbrechen';status.setAttribute('role','status');
    const fields={},captions={description:'Beschreibung',icon:'Symbol (z. B. mdi:lightbulb)',color:'Farbe (HA-Farbname oder #RRGGBB)'};
    for(const key of Object.keys(captions)){
      const row=document.createElement('label'),input=document.createElement(key==='description'?'textarea':'input');
      input.maxLength=key==='description'?512:128;input.autocomplete='off';row.append(captions[key]+' ',input);form.append(row);fields[key]=input;
    }
    const explanation=document.createElement('p'),diff=document.createElement('p');
    explanation.textContent='Name, Label-ID und Zuordnungen bleiben unverändert. Leere Felder entfernen nur die jeweilige Metadatenangabe.';
    form.hidden=true;form.append(explanation,preview,diff,save,cancel);area.append(title,label,inspect,status,form);picker.append(area);
    const doc=this.ownerDocument,keys=Object.keys(fields);let generation=0,busy=false,operation=null,base=null,proof=null,gate=null,changed=()=>{};
    const isCurrent=()=>current()&&area.isConnected&&!doc.hidden&&doc.visibilityState!=='hidden'&&!!gate?.();
    const controls=()=>{inspect.disabled=!current()||busy||!select.value||doc.hidden||doc.visibilityState==='hidden';select.disabled=busy;
      for(const field of Object.values(fields))field.disabled=busy||!!proof;
      preview.disabled=busy||!!proof||!base||!Object.keys(changes()).length;save.hidden=!proof;save.disabled=busy||!proof;cancel.disabled=busy;changed();};
    const changes=()=>{const result={};if(base)for(const key of keys){const value=fields[key].value;
      if(value!==(base[key]??''))result[key]=(key==='description'?value:value.trim())||null;}
      return result;};
    const clear=(message='')=>{generation++;busy=false;operation=null;base=proof=gate=null;form.hidden=true;diff.textContent='';
      for(const field of Object.values(fields))field.value='';status.textContent=message;controls();};
    const withdraw=()=>{if(gate&&!isCurrent())clear(operation==='save'?'Speicherung nicht bestätigt. Bitte Metadaten erneut prüfen, nicht erneut speichern.':'Metadaten nicht mehr bestätigt. Bitte erneut prüfen.');};
    const sync=()=>{withdraw();controls();};
    const visibility=()=>{withdraw();controls();};const disconnected=()=>{if(gate)clear(operation==='save'?'Speicherung nicht bestätigt. Bitte Metadaten erneut prüfen, nicht erneut speichern.':'Verbindung geändert. Bitte Metadaten erneut prüfen.');};
    doc.addEventListener('visibilitychange',visibility);connection?.addEventListener?.('disconnected',disconnected);
    this.disposeLabelMetadata=()=>{doc.removeEventListener('visibilitychange',visibility);connection?.removeEventListener?.('disconnected',disconnected);clear();};
    const choices=rows=>{const before=select.value;clear();select.replaceChildren(new Option('Label auswählen',''));
      for(const row of rows)select.add(new Option(row.name+' · '+row.id,row.id));
      if(rows.some(row=>row.id===before))select.value=before;area.hidden=!rows.length;controls();};
    const valid=(row,id)=>row?.metadata_protocol===1&&row.label_id===id&&typeof row.name==='string'&&row.name.length<=256&&
      typeof row.revision==='string'&&/^[a-f0-9]{64}$/.test(row.revision)&&['created_at','modified_at'].every(key=>typeof row[key]==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}\+00:00$/.test(row[key]))&&
      keys.every(key=>Object.hasOwn(row,key)&&(row[key]===null||typeof row[key]==='string'&&row[key].length<=(key==='description'?512:128)));
    const same=(row,old)=>['label_id','name','created_at','modified_at','revision',...keys].every(key=>row[key]===old[key]);
    const sameChanges=(a,b)=>a&&typeof a==='object'&&Object.keys(a).length===Object.keys(b).length&&Object.keys(b).every(key=>Object.hasOwn(a,key)&&a[key]===b[key]);
    select.onchange=()=>clear();for(const field of Object.values(fields))field.addEventListener('input',controls);
    cancel.onclick=()=>{if(cancel.isConnected&&!busy){clear();inspect.focus();}};
    const run=async(action,request,accept)=>{
      if(!isCurrent()||busy)return;
      const task=++generation;busy=true;operation=action;controls();
      const active=()=>task===generation&&isCurrent();
      try{const row=await this.call('label_metadata',{label_id:select.value,action,...request});if(active())accept(row);}
      catch{if(active()){
        if(onUnconfirmed){onUnconfirmed();return;}
        clear(action==='save'?'Speicherung nicht bestätigt. Bitte Metadaten erneut prüfen, nicht erneut speichern.':'Metadaten-Bearbeitung hier nicht bestätigt. Das HA-Originalregister bleibt erreichbar.');}}
      finally{if(active()){busy=false;operation=null;controls();if(action==='inspect')fields.description.focus();if(action==='preview')save.focus();}else if(task===generation)withdraw();}
    };
    inspect.onclick=()=>{if(!inspect.isConnected||inspect.disabled||!current())return;clear();
      const authority=this.brainOriginalAuthority(seq),labels=this.ha?.labels;
      gate=()=>authority()&&this.ha?.labels===labels;status.textContent='Aktuelle HA-Metadaten werden geprüft …';
      void run('inspect',{},row=>{if(!valid(row,select.value))throw Error('metadata');base=row;form.hidden=false;
        for(const key of keys)fields[key].value=row[key]??'';status.textContent='Metadaten von '+row.name+' · '+row.label_id;});};
    preview.onclick=()=>{if(!preview.isConnected||preview.disabled||!base)return;const desired=changes();
      void run('preview',{revision:base.revision,changes:desired},row=>{if(!valid(row,select.value)||!same(row,base)||!sameChanges(row.changes,desired)||typeof row.preview!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(row.preview))throw Error('preview');
        proof={token:row.preview,changes:desired};diff.textContent=Object.entries(desired).map(([key,value])=>captions[key]+': '+(base[key]??'Nicht gesetzt')+' → '+(value??'Entfernen')).join(' · ');status.textContent='Änderung geprüft. Bestätigung erforderlich.';});};
    save.onclick=()=>{if(!save.isConnected||save.disabled||!proof||!base)return;
      const expected={...base,...proof.changes};void run('save',{revision:base.revision,preview:proof.token,changes:proof.changes},row=>{
        if(!valid(row,select.value)||!['label_id','name','created_at',...keys].every(key=>row[key]===expected[key]))throw Error('save');
        clear('Metadaten im HA-Register bestätigt. Name, Label-ID und Zuordnungen unverändert.');inspect.focus();});};
    controls();return {choices,clear,sync,pending:()=>busy,saving:()=>operation==='save',onChange:fn=>{changed=fn;}};
  }
  mountNativeSceneDeviceSetup(seq){
    const actor=this.ha.user?.id,connection=this.connection;
    const {body}=this.workspaceSection('Szenenaktionen','managed-scene-actions-setup');
    const status=document.createElement('p'),controls=document.createElement('div');
    status.setAttribute('role','status');body.append(status,controls);
    const active=()=>seq===this.seq&&body.isConnected&&!this.offline&&
      actor===this.ha.user?.id&&this.ha.user?.is_admin===true&&connection===this.connection;
    let request=0;
    const button=(label,action)=>{
      const node=document.createElement('button');node.type='button';node.textContent=label;
      node.onclick=()=>{if(active()&&node.isConnected&&!node.disabled){node.disabled=true;action();}};
      controls.append(node);return node;
    };
    const call=async(operation,fields={})=>{
      const id=++request;
      controls.replaceChildren();status.textContent='Einrichtung wird geprüft …';
      try{
        const result=await this.call('managed_scene_device_setup',{operation,...fields});
        if(!active()||id!==request)return;
        if(result.status==='provisioned'){
          status.textContent='PilotSuite-Szenenaktionsgerät vorhanden. Keine Szene wurde gestartet.';
        }else if(result.status==='not_provisioned'){
          status.textContent='Optionales Home-Assistant-Gerät für Szenenaktionen. Dabei wird nichts geschaltet.';
          button('Geräte-Einrichtung prüfen',()=>call('preview'));
        }else if(result.status==='preview'&&typeof result.proof==='string'){
          status.textContent='Nur das virtuelle Szenenaktionsgerät anlegen? Szenen, Regeln und Freigaben bleiben unverändert.';
          button('Virtuelles Gerät anlegen',()=>call('confirm',{proof:result.proof,confirmed:true})).focus();
          button('Abbrechen',()=>call('status'));
        }else{
          status.textContent=result.status==='conflict'?'Zuordnung nicht eindeutig. Kein Gerät wurde geändert.':
            'Einrichtung nicht bestätigt. Kein Auftrag wird automatisch wiederholt.';
          button('Status neu prüfen',()=>call('status'));
        }
      }catch{if(active()&&id===request){
        status.textContent='Keine Rückmeldung. Kein Auftrag wird automatisch wiederholt.';
        button('Status neu prüfen',()=>call('status'));
      }}
    };
    button('Szenenaktionsgerät prüfen',()=>call('status'));
  }

  appNativeZoneEditorAvailable(){
    return this.dataset?.pilotAppShell==='true'&&this.ha?.user?.is_admin===true&&
      this.ha?.panelContract?.mode==='native'&&this.ha?.panelContract?.nativeEntry===true;
  }
  nativeZoneEditorAvailable(){
    return !this.embedded&&(this.ha?.panelContract?.legacy===true||this.appNativeZoneEditorAvailable()||
      (this.dataset?.pilotAppShell!=='true'&&this.ha?.panels?.['pilotsuite-zone']?.title==='PilotSuite'));
  }
  nativeManagementStaged(){
    if(this.dataset?.pilotAppShell==='true'||this.embedded||this.dialog)return false;
    // The capability belongs to the native panel, not local browser-history
    // ownership. Utility return/query URLs must not bypass containment.
    if(this.ha?.panels?.['pilotsuite-zone']?.config?.pilotsuite_native_management_watch===true)this.nativeManagementOpted=true;
    return this.nativeManagementOpted===true;
  }
  retireNativeManagementHistory(){
    const win=this.nativeZoneHistoryWindow(),actor=this.ha?.user?.id;
    this.nativeSection=null;
    const previous=win?.history.state?.psNativeHostZone;
    if(!win||typeof actor!=='string'||!actor||previous?.actor!==actor||previous.view!=='editor'||previous.section!=='labels')return;
    const state=this.nativeZoneHistoryState(win.history.state);
    // Catalog removal rejects normal editor history admission. Retire only
    // the already-owned, exact current editor entry even in that case.
    let neutral;
    if(state?.view==='editor'){
      const {section,...location}=state;neutral=location;
    }else if(this.nativeManagementStaged()&&this.nativeView==='editor'&&previous.anchor===this.zoneEditorAnchor&&previous.room===null&&
      (previous.anchor===null||typeof previous.anchor==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(previous.anchor))){
      neutral={view:'editor',anchor:previous.anchor,room:null};
    }else return;
    try{win.history.replaceState({...win.history.state,psNativeHostZone:{...neutral,actor}},'',win.location.href);}catch{/* neutral view remains safe */}
    this.nativeHistoryLocation=neutral;
  }
  beginNativeManagementWatch(anchor,status,{kind='labels',ready=null}={}){
    if(!['labels','devices'].includes(kind))return;
    const sectionMatches=()=>kind==='labels'?this.nativeSection==='labels':this.nativeSection===null;
    const doc=this.ownerDocument,win=doc.defaultView,actor=this.ha?.user?.id,connection=this.ha?.connection,seq=this.seq;
    const deadline=performance.now()+600000;
    let alive=true,ack=false,unsub=null,timer=0,expiry=0;
    const remove=fn=>{try{void Promise.resolve(fn?.()).catch(()=>{});}catch{}};
    const present=()=>alive&&this.nativeManagementLease===lease&&this.isConnected&&seq===this.seq&&this.nativeView==='editor'&&sectionMatches()&&this.zoneEditorAnchor===anchor&&!this.offline&&(ack||status.isConnected)&&actor&&this.ha?.user?.id===actor&&this.ha?.user?.is_admin===true&&this.ha?.connection===connection&&connection?.connected===true&&this.ha.panels?.['pilotsuite-zone']?.config?.pilotsuite_native_management_watch===true&&!doc.hidden&&doc.visibilityState!=='hidden'&&performance.now()<deadline;
    const stop=(withdraw=true)=>{
      if(!alive)return;
      const uncertain=lease.pendingWrite?.()===true;
      alive=false;ack=false;clearTimeout(timer);clearTimeout(expiry);remove(unsub);unsub=null;
      doc.removeEventListener('visibilitychange',visibility);win?.removeEventListener('pagehide',pagehide);connection?.removeEventListener?.('disconnected',disconnect);
      if(this.nativeManagementLease!==lease)return;
      this.nativeManagementLease=null;
      if(withdraw&&this.isConnected&&this.nativeView==='editor'&&sectionMatches()&&this.zoneEditorAnchor===anchor&&this.ha?.user?.id===actor&&this.ha?.connection===connection){
        if(kind==='labels')this.retireNativeManagementHistory();
        if(!this.offline){
          const message=uncertain?'Speicherung nicht bestätigt. Bitte Register erneut prüfen, nicht erneut speichern.':kind==='labels'?'Admin-Freigabe nicht bestätigt. Labels bewusst erneut öffnen.':'Admin-Freigabe nicht bestätigt. Geräte-Zuordnungen bewusst erneut prüfen.';
          if(this.nativeZoneEditorAvailable()){
            this.showNativeZoneEditor(anchor);
            const note=this.shadowRoot.querySelector('[data-ps-section="zone-editor-devices"] [role="status"]');
            if(note)note.textContent=message;
          }else{
            // The same role change can remove the panel catalog. Do not call
            // the editor's availability-gated renderer and leave old admin
            // controls mounted. Retire the owned view without loading data.
            this.seq++;
            this.draw('Verwaltung nicht verfügbar',uncertain?message:'Die aktuelle Verwaltung ist nicht freigegeben. Keine Daten werden geladen.');
            const heading=this.shadowRoot.querySelector('h1');if(heading){heading.tabIndex=-1;heading.focus();}
          }
        }
      }
    };
    const visibility=()=>{if(doc.hidden||doc.visibilityState==='hidden')stop();};
    const pagehide=()=>stop();const disconnect=()=>stop();
    const lease={kind,current:(selected=anchor,expected=kind)=>ack&&selected===anchor&&expected===kind&&present(),pending:(selected=anchor,expected=kind)=>!ack&&selected===anchor&&expected===kind&&present(),sync:()=>{if(!present())stop();},stop,pendingWrite:null};
    this.nativeManagementLease=lease;
    if(!present()||typeof connection?.subscribeMessage!=='function'){stop();return;}
    doc.addEventListener('visibilitychange',visibility);win?.addEventListener('pagehide',pagehide);connection.addEventListener?.('disconnected',disconnect);
    timer=setTimeout(()=>stop(),13000);expiry=setTimeout(()=>stop(),Math.max(1,deadline-performance.now()));
    try{void Promise.resolve(connection.subscribeMessage(()=>stop(),{type:'pilotsuite_single_action/native_management_watch'},{resubscribe:false,preCheck:present})).then(handle=>{
      if(typeof handle!=='function'){stop();return;}
      if(!present()){remove(handle);stop();return;}
      unsub=handle;ack=true;clearTimeout(timer);
      if(kind==='labels'){status.closest('[data-ps-section="native-management-pending"]')?.remove();this.mountNativeLabelAdministration({editor:true});this.focusNativeLabelAdministration();}
      else if(typeof ready==='function')ready(lease);else stop();
    }).catch(()=>stop());}catch{stop();}
  }
  focusNativeLabelAdministration(){
    if(this.nativeView!=='editor'||this.offline||this.ha.user?.is_admin!==true)return false;
    const heading=this.shadowRoot.querySelector('[data-ps-section="native-label-administration"] h2');
    if(!heading)return false;
    this.nativeSection='labels';heading.tabIndex=-1;heading.focus();return true;
  }
  showNativeZoneEditor(anchor=null,{focusLabels=false,managementExplicit=false}={}){
    if(!this.nativeZoneEditorAvailable()||this.offline)return;
    const valid=typeof anchor==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor);
    const selected=valid?anchor:null,staged=this.nativeManagementStaged();
    if(staged&&focusLabels&&this.nativeManagementLease?.current(selected,'labels')){this.focusNativeLabelAdministration();return;}
    if(staged&&focusLabels&&this.nativeManagementLease?.pending(selected,'labels'))return;
    if(staged&&focusLabels&&!managementExplicit)this.retireNativeManagementHistory();
    this.zoneEditorAnchor=selected;
    const labelsView=focusLabels&&this.ha.user?.is_admin===true&&(!staged||managementExplicit);
    this.setNativeWorkspaceView('editor',this.zoneEditorAnchor,{section:labelsView?'labels':null});
    const seq=++this.seq;
    this.draw(labelsView?'Labelverwaltung':'Geräte verwalten',labelsView?'Vorhandene Home-Assistant-Labels prüfen und bearbeiten. Beim Öffnen wird nichts geändert.':'Zonenmitglieder und ihre Zuordnungen in Home Assistant prüfen. Beim Öffnen wird nichts geändert.');
    // Device assignments and the global HA label registry are different views.
    // Never leave stale device controls mounted behind the Labels menu.
    if(labelsView&&staged){
      const {body}=this.workspaceSection('Labels verwalten','native-management-pending');
      const status=document.createElement('p');status.setAttribute('role','status');status.textContent='Aktuelle Admin-Freigabe wird geprüft …';body.append(status);
      const heading=this.shadowRoot.querySelector('h1');if(heading){heading.tabIndex=-1;heading.focus();}
      this.beginNativeManagementWatch(selected,status);return;
    }
    if(labelsView){
      this.mountNativeLabelAdministration({editor:true});
      if(this.focusNativeLabelAdministration())return;
    }
    const {body}=this.workspaceSection('Geräte und Entitäten','zone-editor-devices');
    const note=document.createElement('p'),controls=document.createElement('div'),status=document.createElement('p');
    status.setAttribute('role','status');
    body.append(note,controls,status);
    const name=this.zoneMenuRows?.find(row=>row.anchor===this.zoneEditorAnchor)?.name;
    note.textContent=this.zoneEditorAnchor?
      (typeof name==='string'&&name?'Zone: '+name:'Die zuletzt geöffnete Zone ist vorausgewählt.'):'Wähle die Zone, deren Zuordnungen du prüfen möchtest.';
    const current=()=>seq===this.seq&&body.isConnected&&!this.offline&&this.nativeView==='editor';
    const action=(caption,run)=>{
      const el=document.createElement('button');el.type='button';el.textContent=caption;
      el.onclick=()=>{if(current()&&el.isConnected&&!el.disabled&&!(staged&&this.nativeManagementLease?.kind==='devices'&&this.nativeManagementLease.pendingWrite?.())){el.disabled=true;void run();}};
      controls.append(el);return el;
    };
    const load=async(selected,changed=null,management=null)=>{
      if(!current()||management&&!management.current(selected,'devices'))return;
      if(staged&&!management&&this.nativeManagementLease?.kind==='devices')this.nativeManagementLease.stop(false);
      const request=++this.zoneEditorRead;
      const matching=()=>current()&&request===this.zoneEditorRead&&(!management||management.current(selected,'devices'));
      controls.replaceChildren();
      this.shadowRoot.querySelector('[data-ps-section="zone-membership"]')?.remove();
      status.textContent=selected?'Zuordnungen werden gelesen …':'Zonen werden gelesen …';
      try{
        const payload=selected?{anchor:selected}:{};
        if(selected&&this.ha.user?.is_admin===true&&this.ha.panelContract?.legacy!==true&&(!staged||management?.current(selected,'devices')))payload.include_zone_membership_review=true;
        const data=await this.call('workspace',payload);
        if(!matching())return;
        if(!selected){
          if(!Array.isArray(data?.zones))throw Error();
          status.textContent=data.zones.length?'Zone auswählen:':'Keine bestätigten Zonen verfügbar.';
          for(const row of data.zones.filter(row=>typeof row?.name==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(row.anchor??'')))
            action(this.workspaceZoneMenuName(row.name),()=>load(row.anchor));
          if(this.zoneEditorAnchor)action('Zur gewählten Zone',()=>load(this.zoneEditorAnchor));
          return;
        }
        if(typeof data?.zone!=='string'||!data.zone)throw Error();
        const before=this.navigationLocation('editor');
        this.zoneEditorAnchor=selected;this.setNativeWorkspaceView('editor',selected);
        if(this.dataset?.pilotAppShell==='true'&&(before.anchor!==selected||before.section==='labels'))
          this.dispatchEvent(new CustomEvent('ps-native-editor-location',{detail:{before,after:this.navigationLocation('editor')}}));
        note.textContent='Zone: '+this.workspaceZoneMenuName(data.zone);
        const direct=data.label_membership;
        const confirmed=changed&&direct?.truncated===false&&Array.isArray(direct.items)&&
          direct.items.some(row=>row.entity===changed.entity&&row.label_ids?.includes(changed.label))===changed.present;
        status.textContent=changed?(confirmed?'Native Tag-Zuordnung bestätigt. Mitgliederliste neu gelesen.':
          'Native Tag-Zuordnung bestätigt. Der neue Mitgliederbestand ist noch nicht bestätigt. Bitte erneut lesen.') : '';
        const old=this.shadowRoot.querySelector('[data-ps-section="zone-membership"]');
        old?.remove();
        action('Andere Zone auswählen',()=>{this.shadowRoot.querySelector('[data-ps-section="zone-membership"]')?.remove();return load(null);});
        const scope=data.zone_membership_review;
        const modernApp=this.appNativeZoneEditorAvailable();
        const exactReview=scope?.schema==='pilotsuite/zone-membership-review/1'&&scope.anchor===selected;
        if(staged&&management&&!exactReview){management.stop();return;}
        const membership=this.ha.panelContract?.legacy===true||(modernApp&&!exactReview)?
          this.mountLegacyZoneMembership(selected,data,seq,{editor:true,scopedNative:modernApp}):
          this.mountNativeZoneMembership(selected,data,seq,{management,reload:(entity,present,label)=>{
            if(matching()&&this.zoneEditorAnchor===selected)return load(selected,{entity,present,label},management);
          }});
        if(staged&&!management&&this.ha.user?.is_admin===true&&this.ha.panelContract?.legacy!==true){
          action('Tag-Zuordnungen bearbeiten',()=>{
            if(!matching()||this.zoneEditorAnchor!==selected||this.nativeManagementLease)return;
            status.textContent='Aktuelle Admin-Freigabe wird geprüft …';
            this.beginNativeManagementWatch(selected,status,{kind:'devices',ready:lease=>{
              if(matching()&&lease.current(selected,'devices'))void load(selected,null,lease);
              else lease.stop();
            }});
          });
        }
        const title=membership.querySelector('h2');
        if(title){title.tabIndex=-1;title.focus();}
      }catch{
        if(!matching())return;
        if(management){management.stop();return;}
        status.textContent=changed?'Native Tag-Zuordnung bestätigt. Mitgliederliste konnte nicht neu gelesen werden; bitte erneut versuchen.':selected?'Diese Zuordnung ist nicht verfügbar. Es werden keine alten Ergebnisse angezeigt.':'Zonenliste nicht verfügbar.';
        action('Erneut versuchen',()=>load(selected));
        if(selected)action('Andere Zone auswählen',()=>load(null));
      }
    };
    this.zoneEditorRead=0;
    action(this.zoneEditorAnchor?'Geräte und Entitäten öffnen':'Zone auswählen',()=>load(this.zoneEditorAnchor));
    if(this.zoneEditorAnchor)action('Andere Zone auswählen',()=>load(null));
    const heading=this.shadowRoot.querySelector('h1');
    if(heading){heading.tabIndex=-1;heading.focus();}
  }
  mountSettingsGlobalZoneStatus(anchor,data,seq){
    if(data?.global_zone_status_ready!==true||this.ha.user?.is_admin!==true||this.ha.panelContract?.legacy===true)return;
    const {body}=this.workspaceSection('Globale Lesezugriffe für Automationen','settings-global-zone-status');
    const doc=body.ownerDocument,actor=this.ha.user.id,connection=this.ha.connection;
    const note=doc.createElement('p'),label=doc.createElement('label'),consent=doc.createElement('input'),
      status=doc.createElement('p'),read=doc.createElement('button'),enroll=doc.createElement('button'),revoke=doc.createElement('button');
    note.textContent='Die Freigabe gilt ausschließlich für das aktuelle Anwesenheitssignal dieser Zone, aber für ALLE Core-Systemaufrufer, auch von anderen Benutzern ausgelöste Automationen. PilotSuite gibt keine Geräte, Historie oder Daten an externe Modelle weiter. Eine andere Automation kann die Antwort selbst weiterverwenden. Keine Schaltrechte. Nach jedem Core-Neustart ist eine erneute bewusste Freigabe erforderlich.';
    consent.type='checkbox';label.append(consent,' Ich erlaube allen Core-Systemaufrufern das Lesen dieses einen Zonensignals.');
    status.setAttribute('role','status');
    for(const [button,text] of [[read,'Freigabestatus lesen'],[enroll,'Globale Lesezugriffe freigeben'],[revoke,'Globale Lesezugriffe widerrufen']]){
      button.type='button';button.textContent=text;
    }
    body.append(note,read,status,label,enroll,revoke);
    let disposed=false,lost=false,generation=0,pending=false,review=null;
    const current=()=>!disposed&&!lost&&seq===this.seq&&body.isConnected&&!this.offline&&!doc.hidden&&
      this.nativeView==='settings'&&this.settingsAnchor===anchor&&connection?.connected===true&&
      this.ha.connection===connection&&this.ha.user?.id===actor&&this.ha.user?.is_admin===true&&this.ha.panelContract?.legacy!==true;
    const controls=()=>{
      const active=current()&&!pending;
      read.disabled=!active;
      consent.disabled=!active||!review?.enroll_available;
      enroll.disabled=!active||!review?.enroll_available||!consent.checked||review.status==='active';
      revoke.disabled=!active||!review?.revoke_available;
    };
    const invalidate=()=>{generation++;pending=false;review=null;consent.checked=false;status.textContent='Freigabestatus nicht aktuell.';controls();};
    const hidden=()=>{if(doc.hidden)invalidate();else controls();};
    const disconnected=()=>{lost=true;invalidate();};
    const previous=this.disposeSettingsHabitus;
    const invalidateAuthority=()=>{lost=true;invalidate();};this.invalidateGlobalZoneStatus=invalidateAuthority;
    this.disposeSettingsHabitus=()=>{previous?.();disposed=true;invalidate();
      if(this.invalidateGlobalZoneStatus===invalidateAuthority)this.invalidateGlobalZoneStatus=null;doc.removeEventListener('visibilitychange',hidden);
      connection?.removeEventListener?.('disconnected',disconnected);};
    doc.addEventListener('visibilitychange',hidden);connection?.addEventListener?.('disconnected',disconnected);
    consent.onchange=controls;
    const invoke=async operation=>{
      if(!current()||pending||operation==='enroll'&&enroll.disabled||operation==='revoke'&&revoke.disabled)return;
      const request=++generation,revision=review?.revision;
      pending=true;review=null;consent.checked=false;controls();status.textContent='Freigabe wird geprüft …';
      try{
        const result=await this.call('global_zone_status',{anchor,operation,...(operation==='status'?{}:{revision,confirmed:true})});
        if(!current()||request!==generation)return;
        if(!result||!['active','reconfirm','not_enrolled'].includes(result.status)||result.global_system_access!==true||
            typeof result.revision!=='string'||!/^[a-f0-9]{64}$/.test(result.revision)||
            typeof result.enroll_available!=='boolean'||typeof result.revoke_available!=='boolean')throw Error('scope');
        review=result;
        status.textContent=result.status==='active'?'Globale Lesezugriffe für diese Zone aktiv.':
          result.status==='reconfirm'?'Gespeicherte Freigabe ist nicht aktiv. Erneut bestätigen oder widerrufen.':'Keine globale Freigabe für diese Zone.';
      }catch{if(current()&&request===generation)status.textContent='Freigabe nicht bestätigt. Bitte Status erneut lesen.';}
      finally{if(request===generation){pending=false;controls();}}
    };
    read.onclick=()=>void invoke('status');enroll.onclick=()=>void invoke('enroll');revoke.onclick=()=>void invoke('revoke');controls();
  }

  mountSettingsHabitusObservation(anchor,data,seq){
    const {body}=this.workspaceSection('Habitus-Engine','settings-habitus-observation');
    const actor=this.ha?.user?.id,connection=this.ha?.connection;
    const intro=document.createElement('p'),read=document.createElement('button'),status=document.createElement('p'),result=document.createElement('div');
    intro.textContent='Historische Beobachtung dieser Zone aus Home Assistant Recorder. Kein Lernen, keine Speicherung und keine Änderung einer Automation.';
    status.setAttribute('role','status');read.type='button';read.textContent='Historische Beobachtung lesen';
    const allowExtended=Array.isArray(data?.habitus_observation_hours)&&data.habitus_observation_hours.length===2&&
      data.habitus_observation_hours[0]===2&&data.habitus_observation_hours[1]===6;
    const period=document.createElement('select'),periodLabel=document.createElement('label');periodLabel.textContent='Zeitraum ';
    period.add(new Option('2 Stunden','2'));if(allowExtended)period.add(new Option('6 Stunden','6'));
    periodLabel.append(period);periodLabel.hidden=!allowExtended;
    body.append(intro,periodLabel,read,status,result);
    if(this.ha?.panelContract?.legacy===true||!actor||!connection){
      read.disabled=true;status.textContent='Recorder-Auswertung ist mit dieser Anbindung nicht verfügbar.';return;
    }
    let generation=0,pending=false,disposed=false,connectionLost=false;
    const current=()=>!disposed&&!connectionLost&&seq===this.seq&&this.nativeView==='settings'&&this.settingsAnchor===anchor&&body.isConnected&&
      !this.offline&&connection.connected===true&&this.ha?.connection===connection&&this.ha?.user?.id===actor&&document.visibilityState!=='hidden';
    const clear=()=>{generation++;result.replaceChildren();result.hidden=true;read.disabled=period.disabled=!current()||pending;read.removeAttribute('aria-disabled');status.textContent='Beobachtung bitte erneut lesen.';};
    period.onchange=()=>{if(!pending&&current())clear();};
    const visibility=()=>{if(document.visibilityState==='hidden')clear();else if(current()&&!pending)read.disabled=period.disabled=false;};
    const dispose=()=>{disposed=true;clear();document.removeEventListener('visibilitychange',visibility);connection.removeEventListener?.('disconnected',clear);};
    const learning=data?.habitus_finite_learning===true&&this.ha.user?.is_admin===true?
      this.mountFiniteLearning(anchor,body,seq):null;
    this.disposeSettingsHabitus=()=>{learning?.();dispose();};
    document.addEventListener('visibilitychange',visibility);connection.addEventListener?.('disconnected',clear);
    read.onclick=async()=>{
      if(!current()||pending)return;
      pending=true;const request=++generation;read.setAttribute('aria-disabled','true');period.disabled=true;result.replaceChildren();result.hidden=true;
      const hours=allowExtended&&period.value==='6'?6:2;
      status.textContent='Letzte '+(hours===6?'sechs':'zwei')+' Stunden werden gelesen …';
      const valid=()=>request===generation&&current();
      try{
        const [payload,ui]=await Promise.all([this.call('zone_activity',hours===6?{anchor,observation_hours:6}:{anchor}),import('./zone-activity-v2.js')]);
        if(!valid())return;
        if(payload?.zone!==anchor||(hours===6&&payload.observation_hours!==6)||!ui.renderHabitusObserved(result,payload.habitus_observed,{timeZone:this.ha.config?.time_zone,maxHours:hours}))throw Error('observation unavailable');
        status.textContent='Historische Beobachtung gelesen. Keine bestätigte Lernabdeckung.';
      }catch{if(valid())status.textContent='Keine auswertbare Recorder-Beobachtung für diese Zone verfügbar.';}
      finally{pending=false;if(current()){read.disabled=period.disabled=false;read.removeAttribute('aria-disabled');}}
    };
  }

  mountFiniteLearning(anchor,body,seq,{peer=null,scopeCurrent=null,onReviewZone=null}={}){
    const actor=this.ha?.user?.id,connection=this.ha?.connection;
    const section=document.createElement('section'),heading=document.createElement('h3'),note=document.createElement('p'),
      feedback=document.createElement('p'),result=document.createElement('div'),consent=document.createElement('input'),
      label=document.createElement('label');
    heading.textContent=peer?'Begrenzte Lernbeobachtung · Wegkarte':'Begrenzte Lernbeobachtung';
    note.textContent='Separate freiwillige Lernfreigabe für die angezeigte Zone und die aufgeführten Leuchten. Eine ausdrücklich gestartete 15-Minuten-Beobachtung gleicht den Core-Verlauf mit Recorder ab. Nur in derselben PilotSuite-Sitzung ausdrücklich bestätigte, nachgewiesene Lichteinschaltungen gelten als manuelle Treffer. Unklare Auslöser verhindern eine Bewertung. Nur abgeschlossene abgleichbare Summen werden lokal gespeichert. Die Lernbeobachtung sendet keine Gerätebefehle und verändert keine Regel.';
    if(peer)note.textContent='Dieselbe freiwillige Habitus-Lernfreigabe gilt hier ausschließlich für das ausgewählte Sensorpaar. Nur ausdrücklich gestartete 15 Minuten werden abgeglichen. Nur Summen bleiben gespeichert; keine Personenwege, Gerätebefehle oder automatische Regeländerungen.';
    feedback.setAttribute('role','status');consent.type='checkbox';
    label.append(consent,' Lernfreigabe für diese Zuordnung erteilen');
    const button=(text,operation)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=()=>void run(operation);return b;};
    const read=button('Lernstatus lesen','status'),enroll=button('Lernfreigabe speichern','enroll'),
      start=button('15 Minuten Lernbeobachtung starten','start'),stop=button('Beobachtung stoppen','stop'),
      revoke=button('Lernfreigabe widerrufen','revoke');
    section.append(heading,note,read,result,label,enroll,start,stop,revoke,feedback);body.append(section);
    let disposed=false,pending=false,revision=null,state=null,activeRevision=null,generation=0;
    const identity=()=>connection?.connected===true&&this.ha?.connection===connection&&this.ha?.user?.id===actor&&this.ha?.user?.is_admin===true&&!this.offline;
    const current=()=>!disposed&&identity()&&seq===this.seq&&(peer?scopeCurrent?.()===true:this.nativeView==='settings'&&this.settingsAnchor===anchor)&&section.isConnected&&document.visibilityState!=='hidden';
    const renderButtons=()=>{
      label.hidden=enroll.hidden=state!=='available';enroll.disabled=pending||!consent.checked||!revision;
      start.hidden=!(state==='enrolled'||state==='incomplete');start.disabled=pending||!revision;
      stop.hidden=state!=='observing';stop.disabled=pending||!revision;
      revoke.hidden=!(state==='enrolled'||state==='incomplete'||state==='observing');revoke.disabled=pending||!revision;
      read.disabled=pending||!current();
    };
    consent.onchange=renderButtons;
    const stopCurrent=token=>{if(token&&identity())void this.call('finite_learning',{anchor,...(peer?{peer}:{}),operation:'stop',revision:token}).catch(()=>{});};
    const clear=()=>{generation++;const token=activeRevision;activeRevision=null;state=revision=null;result.replaceChildren();consent.checked=false;stopCurrent(token);renderButtons();};
    const visibility=()=>{if(document.visibilityState==='hidden')clear();else renderButtons();};
    document.addEventListener('visibilitychange',visibility);
    connection.addEventListener?.('disconnected',clear);
    const validate=payload=>{
      const validCount=n=>Number.isSafeInteger(n)&&n>=0&&n<=131072;
      if(peer){
        const validId=id=>typeof id==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(id);
        const summary=payload?.summary,review=summary?.review;
        if(!['available','enrolled','observing','incomplete'].includes(payload?.status)||
           payload.kind!=='route'||typeof payload.revision!=='string'||!/^[a-f0-9]{64}$/.test(payload.revision)||
           payload.duration_seconds!==900||!Array.isArray(payload.pair)||payload.pair.length!==2||
           !payload.pair.includes(anchor)||!payload.pair.includes(peer)||!Array.isArray(payload.sensors)||
           payload.sensors.length!==2||new Set(payload.sensors).size!==2||!payload.sensors.every(validId)||
           payload.status==='observing'&&!Number.isFinite(Date.parse(payload.ends_at)))return false;
        if(summary!==undefined&&(!summary||!validCount(summary.windows)||summary.windows>64))return false;
        if(review==null)return true;
        if(payload.status==='available'||payload.status==='observing'||payload.status==='incomplete'||summary.windows<1||
           review.schema!=='pilotsuite-motion-proposals/1'||!Array.isArray(review.proposals))return false;
        if(review.status==='repetition_insufficient')return review.proposals.length===0;
        if(review.status!=='reconciled_observation'||!Number.isSafeInteger(review.observed_minutes)||
           review.observed_minutes<5||review.observed_minutes>15||review.max_gap_seconds!==45||
           review.proposals.length!==2)return false;
        return review.proposals.every(row=>row&&row.from!==row.to&&payload.pair.includes(row.from)&&payload.pair.includes(row.to)&&
          row.next_analysis==='review_existing_zone_rules'&&validCount(row.observed_follows)&&row.observed_follows>=3&&
          validCount(row.counterexamples)&&validCount(row.censored)&&validCount(row.distinct_minute_bins)&&row.distinct_minute_bins>=2&&
          row.distinct_minute_bins<=Math.min(row.observed_follows,review.observed_minutes+1))&&
          review.proposals[0].from===review.proposals[1].to&&review.proposals[0].to===review.proposals[1].from;
      }
      if(!['available','enrolled','observing','incomplete'].includes(payload?.status)||
        typeof payload.revision!=='string'||!/^[a-f0-9]{64}$/.test(payload.revision)||
        payload.duration_seconds!==900||!Array.isArray(payload.lights)||!payload.lights.length||payload.lights.length>32||
        new Set(payload.lights).size!==payload.lights.length||
        !payload.lights.every(key=>typeof key==='string'&&/^light\.[a-z0-9_]{1,128}$/.test(key)))return false;
      const summary=payload.summary;
      if(summary!==undefined&&(!summary||!validCount(summary.windows)||summary.windows>64||
        !validCount(summary.episodes)||summary.episodes>summary.windows*2048||
        !Array.isArray(summary.per_light)||summary.per_light.length!==payload.lights.length||
        new Set(summary.per_light.map(row=>row?.entity)).size!==payload.lights.length||
        !summary.per_light.every(row=>payload.lights.includes(row?.entity)&&validCount(row.attested_manual_arrivals)&&row.attested_manual_arrivals<=summary.episodes)))return false;
      const review=summary?.review;
      if(review!==undefined&&(!review||!['evaluated','observed_only','unresolved_rule_scope','awaiting_complete_holdout'].includes(review.status)||review.day_basis!=='UTC'||
        (review.training_hit_days_basis!==undefined&&review.training_hit_days_basis!=='distinct_prior_utc_days')||
        !Array.isArray(review.lights)||review.lights.length!==payload.lights.length||
        new Set(review.lights.map(row=>row?.entity)).size!==payload.lights.length||
        !review.lights.every(row=>payload.lights.includes(row?.entity)&&
          ['eligible_for_review','positive_holdout','recommend'].every(key=>typeof row[key]==='boolean')&&
          ['qualified_observations','manual','no_action','training_hit_days'].every(key=>validCount(row[key]))&&
          row.qualified_observations===summary.episodes&&row.manual+row.no_action===row.qualified_observations&&
          row.manual===summary.per_light.find(item=>item.entity===row.entity)?.attested_manual_arrivals&&
          row.training_hit_days<=Math.min(64,row.manual)&&
          (row.pattern_quality===undefined||(()=>{
            const q=row.pattern_quality;
            if(!q||q.basis!=='manual_arrival_share'||!['unresolved_scope','incomplete_holdout','incomplete_day_evidence','insufficient_evidence','verification_pending','evaluated'].includes(q.status)||
               !Number.isSafeInteger(q.training_days)||q.training_days<0||q.training_days>64)return false;
            if(review.training_hit_days_basis==='distinct_prior_utc_days'&&row.training_hit_days>q.training_days)return false;
            if(q.status!=='evaluated')return q.score===null;
            return review.status==='evaluated'&&row.eligible_for_review&&q.training_days>=2&&row.qualified_observations>=3&&
              q.training_days<row.qualified_observations&&q.score===1+Math.floor((18*row.manual+row.qualified_observations)/(2*row.qualified_observations));
          })())&&
          (!row.recommend||review.status==='evaluated'&&row.eligible_for_review&&row.positive_holdout&&
            row.training_hit_days>=2&&4*row.manual>=3*row.qualified_observations))))return false;
      if(payload.status==='observing'&&(typeof payload.ends_at!=='string'||!Number.isFinite(Date.parse(payload.ends_at))))return false;
      return true;
    };
    const display=payload=>{
      state=payload.status;revision=payload.revision;activeRevision=state==='observing'?revision:null;
      result.replaceChildren();const text=document.createElement('p');
      text.textContent=peer?'Exakt zugeordnete Bewegungssensoren: '+payload.sensors.join(', '):'Zugeordnete Leuchten: '+payload.lights.join(', ');result.append(text);
      if(peer&&payload.summary){
        const p=document.createElement('p');p.textContent=payload.summary.windows+' vollständig abgeglichene Beobachtungsfenster.';result.append(p);
        const review=payload.summary.review;
        if(review?.status==='reconciled_observation'){
          for(const row of review.proposals){
            const item=document.createElement('p');
            item.textContent=row.from+' → '+row.to+': '+row.observed_follows+' passende Folgen · '+row.counterexamples+' Gegenbeispiele · '+row.censored+' Randfälle nicht bewertbar.';
            result.append(item);
            if(typeof onReviewZone==='function'){
              const button=document.createElement('button');button.type='button';button.textContent='Vorhandene Regeln und Nachlauf-Helfer prüfen';
              const requestGeneration=generation;
              button.onclick=()=>{
                if(button.isConnected&&requestGeneration===generation&&!pending&&state==='enrolled'&&current())
                  onReviewZone(row.to,{from:row.from,to:row.to});
              };result.append(button);
            }
          }
        }else{
          const info=document.createElement('p');info.textContent='Kein aktueller Vorschlag'+(review?.status==='repetition_insufficient'?': Beidseitige Wiederholungen fehlen.':': vollständiger aktueller Nachweis fehlt.');result.append(info);
        }
      }
      if(!peer&&payload.summary){
        const summary=payload.summary,a=summary.observation_accounting;
        const count=value=>Number.isSafeInteger(value)&&value>=0&&value<=summary.episodes;
        const comparable=a?.basis==='accepted_scoped_finite_observations_only'&&a.enrolled_lights===payload.lights.length&&
          a.completed_windows===summary.windows&&a.accepted_arrival_episodes===summary.episodes&&
          count(a.utc_day_allocated_episodes)&&count(a.utc_day_unallocated_episodes)&&
          a.utc_day_allocated_episodes+a.utc_day_unallocated_episodes===summary.episodes&&
          (a.distinct_prior_utc_days===null?a.latest_utc_day_episodes===null:
            Number.isSafeInteger(a.distinct_prior_utc_days)&&a.distinct_prior_utc_days>=0&&a.distinct_prior_utc_days<=64&&
            count(a.latest_utc_day_episodes)&&a.latest_utc_day_episodes<=a.utc_day_allocated_episodes)&&
          a.continuous_coverage==='unavailable'&&a.performance_quality==='unavailable';
        if(comparable){
          const list=document.createElement('dl');list.className='ps-finite-accounting';list.setAttribute('aria-label','Abgeglichene Beobachtungen');
          const add=(name,value)=>{const entry=document.createElement('div'),label=document.createElement('dt'),data=document.createElement('dd');
            label.textContent=name;data.textContent=String(value);entry.append(label,data);list.append(entry);};
          add('Abgeglichene Fenster',summary.windows);add('Ausgewertete Anwesenheitsbeginne',summary.episodes);
          add('Frühere getrennte UTC-Tage',a.distinct_prior_utc_days??'Unbekannt');
          if(a.utc_day_unallocated_episodes)add('Anwesenheitsbeginne ohne UTC-Tag',a.utc_day_unallocated_episodes);
          const explanation=document.createElement('p');
          explanation.textContent='Nur abgeglichene Beobachtungen. Keine durchgehende Abdeckung und keine Aussage zur Qualität.';
          result.append(list,explanation);
        }else{
          const p=document.createElement('p');p.textContent=summary.windows+' abgeglichene Beobachtungsfenster · '+summary.episodes+' vollständig ausgewertete beobachtete Anwesenheitsbeginne.';result.append(p);
        }
        if(payload.summary.episodes){const list=document.createElement('ul');for(const row of payload.summary.per_light){const item=document.createElement('li');item.textContent=row.entity+': '+row.attested_manual_arrivals+' bestätigte manuelle Einschaltungen nach Anwesenheitsbeginn.';list.append(item);}result.append(list);}
        const review=payload.summary.review;
        if(review){
          const h=document.createElement('h4'),p=document.createElement('p');h.textContent='Geprüfte Lernhinweise';
          p.textContent={evaluated:'Nur vollständige, abgeglichene Beobachtungen. Vorschläge benötigen zwei verschiedene UTC-Trainingstage, einen späteren positiven Prüffall und mindestens 75 % bestätigte manuelle Einschaltungen.',
            observed_only:'Beobachtete Summen ohne Bewertung oder Vorschlag: Die mehrtägige unabhängige Prüfung und Darstellung sind noch nicht vollständig abgenommen.',
            unresolved_rule_scope:'Keine Vorschläge: Die direkt zugeordneten Regelziele sind nicht vollständig auflösbar oder die Lernfreigabe fehlt.',
            awaiting_complete_holdout:'Keine Vorschläge: Ein aktueller vollständiger Prüffall mit eindeutigem UTC-Tag fehlt.'}[review.status];
          result.append(h,p);
          const list=document.createElement('ul');
          for(const row of review.lights){
            const li=document.createElement('li');li.textContent=row.entity+': '+row.manual+' bestätigte manuelle Einschaltungen · '+row.no_action+' vollständige 30-Sekunden-Beobachtungen ohne Einschaltung · '+(review.training_hit_days_basis==='distinct_prior_utc_days'?row.training_hit_days+(row.training_hit_days===1?' getrennter UTC-Tag':' getrennte UTC-Tage')+' mit Einschaltung vor dem letzten bestätigten Prüftag. ':row.training_hit_days+' Trainingstage. ')+(row.recommend?'Vorschlag: Aufnahme in die geprüfte Zonen-Lichtautomatik prüfen.':row.eligible_for_review?'Noch kein Vorschlag.':'Nicht als zusätzliche Leuchte zur geprüften Regel ausgewertet.');
            const quality=document.createElement('p'),q=row.pattern_quality;
            const explanation={unresolved_scope:'Regelumfang oder Einwilligung nicht bestätigt.',incomplete_holdout:'Aktueller vollständiger Prüftag fehlt.',incomplete_day_evidence:'Nicht alle Beobachtungen haben bestätigte UTC-Tage.',insufficient_evidence:'Mindestens zwei Trainings-Tage und ein separater Prüftag nötig.',verification_pending:'Die mehrtägige unabhängige Prüfung und Darstellung sind noch nicht vollständig abgenommen.'};
            quality.textContent=q?.status==='evaluated'?'Musterhäufigkeit: '+q.score+'/10 · '+row.manual+' von '+row.qualified_observations+' vollständig abgeglichenen Anwesenheitsbeobachtungen mit bestätigter manueller Einschaltung; '+q.training_days+' getrennte Trainings-Tage. Skala: 1 = nie, 10 = immer. Kein Automationstrefferindex und keine Konfidenzaussage.':
              'Musterhäufigkeit: nicht bewertbar. '+(['observed_only','awaiting_complete_holdout'].includes(review.status)&&row.eligible_for_review===false&&row.readiness_reason==='not_candidate'&&q?.status==='unresolved_scope'&&q.score===null?'Im bestätigten Regelumfang bereits berücksichtigt; keine zusätzliche Leuchte.':(explanation[q?.status]??'Die Anbindung liefert keine bewertbare Evidenz.'));
            li.append(quality);
            const reason=nativeHabitusReadinessReason(review.status,row.readiness_reason);
            if(reason!==null){const note=document.createElement('p');note.textContent=reason;li.append(note);}
            list.append(li);
          }
          result.append(list);
        }
      }
      feedback.textContent={available:'Keine Lernfreigabe für diese Zuordnung.',enrolled:'Lernfreigabe vorhanden. Keine automatische Beobachtung.',
        observing:'Beobachtung läuft bis '+new Date(payload.ends_at??0).toLocaleTimeString('de-DE')+'. Zum Ergebnis Lernstatus erneut lesen.',
        incomplete:'Beobachtung konnte nicht vollständig abgeglichen werden. Keine neue Lernsumme gespeichert.'}[state];
    };
    async function run(operation){
      if(!current()||pending||operation!=='status'&&!revision||operation==='enroll'&&!consent.checked)return;
      const token=revision,request=++generation;pending=true;renderButtons();
      try{
        const args={anchor,...(peer?{peer}:{}),operation,...(operation==='status'?{}:{revision:token}),...(['enroll','revoke'].includes(operation)?{confirmed:true}:{})};
        const payload=await owner.call('finite_learning',args);
        if(!current()||request!==generation){if(operation==='start'&&payload?.status==='observing')stopCurrent(token);return;}
        if(!validate(payload)){clear();if(current())feedback.textContent='Lernbeobachtung oder Freigabe nicht verfügbar.';return;}
        display(payload);consent.checked=false;
      }catch{if(current()&&request===generation)feedback.textContent='Lernbeobachtung oder Freigabe nicht verfügbar.';}
      finally{pending=false;renderButtons();}
    }
    const owner=this;
    renderButtons();
    return ()=>{disposed=true;clear();connection.removeEventListener?.('disconnected',clear);document.removeEventListener('visibilitychange',visibility);};
  }

  mountHouseWeatherChoices(seq){
    if(this.ha?.user?.is_admin!==true||this.ha.panelContract?.legacy===true)return;
    const {body}=this.workspaceSection('Wetterreferenz','settings-house-weather');
    const doc=body.ownerDocument,actor=this.ha.user.id,connection=this.ha.connection,
      scope=this.historyScopeGeneration??0;
    const note=doc.createElement('p'),read=doc.createElement('button'),
      status=doc.createElement('p'),result=doc.createElement('div');
    note.textContent='PilotSuite zeigt die aktuelle Meldung genau einer zugeordneten Home-Assistant-Wetterreferenz. Sie belegt keine lokale Niederschlagsmessung. Andere Wetterquellen und Vorhersagen werden nicht als zusätzliche Belege ausgewertet. Das löst keine Automation aus.';
    read.type='button';read.textContent='Wetterquellen lesen';status.setAttribute('role','status');
    result.className='ps-weather-choices';body.append(note,read,status,result);
    let disposed=false,lost=false,pending=false,generation=0,editTimer=null,catalogueRegistry=null,saving=false;
    const resetEdit=()=>{clearTimeout(editTimer);editTimer=null;catalogueRegistry=null;saving=false;};
    const valid=()=>!disposed&&!lost&&body.isConnected&&seq===this.seq&&this.nativeView==='settings'&&this.settingsAnchor===null&&
      !!actor&&!this.offline&&!doc.hidden&&this.ha?.user?.id===actor&&this.ha.user.is_admin===true&&
      (this.historyScopeGeneration??0)===scope&&this.ha?.panelContract?.legacy!==true&&this.ha.connection===connection&&connection?.connected===true;
    const buttons=()=>read.disabled=!valid()||pending;
    const clear=message=>{generation++;pending=false;resetEdit();result.replaceChildren();status.textContent=message;buttons();};
    const visibility=()=>{if(doc.hidden)clear('Wetterquellen bitte erneut lesen.');else buttons();};
    const disconnected=()=>{lost=true;clear('Wetterquellen nicht mehr aktuell.');};
    const sync=()=>{
      if(!valid()&&!doc.hidden||!saving&&catalogueRegistry!==null&&catalogueRegistry!==(this.nativeZoneMenuRegistry??0))
        clear('Wetterquellen nicht mehr aktuell. Bitte erneut lesen.');
    };
    const dispose=()=>{
      disposed=true;generation++;resetEdit();result.replaceChildren();doc.removeEventListener('visibilitychange',visibility);
      connection?.removeEventListener?.('disconnected',disconnected);
      if(this.disposeHouseWeatherChoices===dispose){this.disposeHouseWeatherChoices=null;this.syncHouseWeatherChoices=null;}
    };
    this.disposeHouseWeatherChoices=dispose;this.syncHouseWeatherChoices=sync;
    doc.addEventListener('visibilitychange',visibility);connection?.addEventListener?.('disconnected',disconnected);
    const parse=value=>{
      if(value?.schema!=='pilotsuite/house-weather-choices/1'||value.status!=='observed'||
         !['missing','unassigned','selected','conflict'].includes(value.label_status)||!Array.isArray(value.items)||value.items.length>128)return null;
      const ids=new Set(),entities=new Set();let selected=0;
      for(const row of value.items){
        if(!row||!/^weather[.][a-z0-9_]{1,128}$/.test(row.entity??'')||!/^[a-f0-9]{32}$/.test(row.registry_id??'')||
           typeof row.name!=='string'||!row.name.trim()||row.name.length>120||typeof row.selected!=='boolean'||
           ids.has(row.registry_id)||entities.has(row.entity))return null;
        ids.add(row.registry_id);entities.add(row.entity);if(row.selected)selected++;
      }
      return selected===(value.label_status==='selected'?1:0)?value:null;
    };
    const mountEdit=catalogue=>{
      // Other Core versions may expose the read-only catalogue, but not a
      // proof-gated write. A compatible runtime still has to attest inspect.
      if(!['2026.12.2','2026.12.3'].includes(this.ha.config?.version))return;
      const desired=catalogue.label_status==='unassigned';
      const possible=desired?catalogue.items:catalogue.label_status==='selected'?catalogue.items.filter(row=>row.selected):[];
      if(!possible.length)return;
      const field=doc.createElement('label'),pick=doc.createElement('select'),actions=doc.createElement('div'),
        detail=doc.createElement('div'),inspect=doc.createElement('button');
      field.textContent=desired?'Wetterquelle auswählen ':'Zugeordnete Wetterquelle auswählen ';
      pick.add(new Option('Bitte auswählen',''));
      for(const row of possible)pick.add(new Option(row.name+' · '+row.entity,row.entity));
      field.append(pick);inspect.type='button';inspect.textContent='Zuordnung prüfen';inspect.disabled=true;
      actions.append(field,inspect,detail);actions.className='ps-weather-edit';result.append(actions);
      const safe=row=>valid()&&actions.isConnected&&catalogueRegistry===(this.nativeZoneMenuRegistry??0)&&
        possible.includes(row)&&pick.value===row.entity;
      const summary=(value,row,present)=>value?.entity===row.entity&&value.registry_id===row.registry_id&&
        value.present===present&&value.assign_available===!present&&value.remove_available===present&&
        typeof value.revision==='string'&&/^[a-f0-9]{64}$/.test(value.revision);
      const changeLabel=desired?'Wetterreferenz zuordnen':'Wetterreferenz entfernen';
      const resetChoice=()=>{clearTimeout(editTimer);editTimer=null;detail.replaceChildren();inspect.disabled=!pick.value;};
      pick.onchange=resetChoice;
      const invoke=async(row,origin,args,onSuccess)=>{
        if(pending||!safe(row)||!origin.isConnected)return;
        const request=++generation,focus=()=>this.shadowRoot.activeElement===origin;
        pending=true;saving=args.action==='save';const wasSaving=saving,started=performance.now();
        origin.setAttribute('aria-disabled','true');pick.disabled=true;buttons();
        status.textContent=wasSaving?'Zuordnung wird gespeichert …':'Zuordnung wird geprüft …';
        const active=()=>request===generation&&(wasSaving?valid()&&actions.isConnected&&pick.value===row.entity:safe(row));
        try{
          const reply=await this.call('weather_reference',{entity:row.entity,registry_id:row.registry_id,...args});
          if(!active())return;
          onSuccess(reply,focus(),started);
        }catch{
          if(active()){
            const keepFocus=focus();
            clear(wasSaving?'Speicherergebnis nicht bestätigt. Bitte Wetterquellen erneut lesen. Es wird nichts wiederholt.':
              'Zuordnung ist nicht mehr eindeutig oder nicht verfügbar. Bitte Wetterquellen erneut lesen.');
            if(keepFocus&&read.isConnected)read.focus({preventScroll:true});
          }
        }finally{
          if(request===generation){pending=false;saving=false;pick.disabled=false;origin.removeAttribute('aria-disabled');buttons();}
        }
      };
      inspect.onclick=()=>{
        const row=possible.find(item=>item.entity===pick.value);
        if(pending||!row)return;
        resetChoice();void invoke(row,inspect,{action:'inspect'},(checked,keepFocus)=>{
          if(!summary(checked,row,!desired))throw Error('changed');
          const preview=doc.createElement('button');preview.type='button';preview.textContent=changeLabel+' vorbereiten';
          detail.replaceChildren(preview);status.textContent='Zuordnung geprüft. Es wurde nichts gespeichert.';
          if(keepFocus)preview.focus({preventScroll:true});
          preview.onclick=()=>void invoke(row,preview,{action:'preview',present:desired,revision:checked.revision},(reply,restore,started)=>{
            if(!summary(reply,row,!desired)||reply.revision!==checked.revision||reply.desired!==desired||
               typeof reply.preview!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(reply.preview)||performance.now()-started>=60000)throw Error('invalid preview');
            const change=doc.createElement('p'),save=doc.createElement('button'),cancel=doc.createElement('button');
            change.textContent=(desired?'Hinzufügen':'Entfernen')+': Label „PilotSuite Wetterreferenz“ an '+row.name+' ('+row.entity+'). Alle anderen Labels bleiben unverändert.';
            save.type=cancel.type='button';save.textContent=changeLabel+' bestätigen';cancel.textContent='Abbrechen';
            detail.replaceChildren(change,save,cancel);status.textContent='Vorschau bereit. Es wurde nichts gespeichert.';
            if(restore)cancel.focus({preventScroll:true});
            const expire=()=>{
              if(!save.isConnected)return;
              const keep=[save,cancel].includes(this.shadowRoot.activeElement);resetChoice();
              status.textContent='Vorschau abgelaufen. Bitte Zuordnung erneut prüfen.';
              if(keep&&inspect.isConnected)inspect.focus({preventScroll:true});
            };
            editTimer=setTimeout(expire,Math.max(1,60000-(performance.now()-started)));
            cancel.onclick=()=>{if(pending)return;resetChoice();status.textContent='Abgebrochen. Es wurde nichts gespeichert.';inspect.focus({preventScroll:true});};
            let consumed=false;
            save.onclick=()=>{
              if(consumed||pending||!safe(row))return;
              if(performance.now()-started>=60000){expire();return;}
              consumed=true;clearTimeout(editTimer);editTimer=null;
              void invoke(row,save,{action:'save',present:desired,revision:reply.revision,preview:reply.preview},(result,kept)=>{
                if(!summary(result,row,desired))throw Error('save result');
                clear((desired?'Wetterreferenz zugeordnet.':'Wetterreferenz entfernt.')+' Für den aktuellen Stand Wetterquellen erneut lesen.');
                if(kept&&read.isConnected)read.focus({preventScroll:true});
              });
            };
          });
        });
      };
    };
    const show=catalogue=>{
      const texts={missing:'Das Home-Assistant-Label „PilotSuite Wetterreferenz“ fehlt.',unassigned:'Keine Wetterreferenz zugeordnet.',
        selected:'Eine Wetterreferenz ist zugeordnet.',conflict:'Die Wetterreferenz ist nicht eindeutig. Prüfe das Label im Zonen-Editor.'};
      status.textContent=texts[catalogue.label_status];
      if(catalogue.label_status==='missing'&&this.nativeZoneEditorAvailable()){
        const labels=doc.createElement('button');labels.type='button';labels.textContent='Labels im Zonen-Editor öffnen';
        labels.onclick=()=>{if(valid()&&labels.isConnected)this.showNativeZoneEditor(null,{focusLabels:true,managementExplicit:true});};
        result.append(labels);
      }
      if(!catalogue.items.length){
        const note=doc.createElement('p');note.textContent='Keine lesbaren Wetterquellen gefunden.';result.append(note);return;
      }
      const list=doc.createElement('ul');list.setAttribute('aria-label','Lesbare Home-Assistant-Wetterquellen');
      for(const row of catalogue.items){
        const item=doc.createElement('li'),name=doc.createElement('strong'),source=doc.createElement('span');
        name.textContent=row.name+(row.selected?' · Zugeordnet':'');source.textContent=row.entity;
        item.append(name,' · ',source);list.append(item);
      }
      catalogueRegistry=this.nativeZoneMenuRegistry??0;
      result.append(list);mountEdit(catalogue);
    };
    read.onclick=async()=>{
      if(!valid()||pending)return;
      const request=++generation,registry=this.nativeZoneMenuRegistry??0;
      resetEdit();pending=true;buttons();result.replaceChildren();status.textContent='Wetterquellen werden gelesen …';
      try{
        const reply=await this.call('workspace',{include_weather_choices:true});
        if(!valid()||request!==generation)return;
        if(registry!==(this.nativeZoneMenuRegistry??0))throw Error('registry changed');
        const catalogue=parse(reply?.weather_choices);
        if(!catalogue)throw Error('catalogue');
        show(catalogue);
      }catch{if(valid()&&request===generation)status.textContent='Die Wetterquellen sind mit dieser Anbindung nicht verfügbar.';}
      finally{if(request===generation){pending=false;buttons();}}
    };
    buttons();
  }
  mountNativeAiTaskCatalogue(seq){
    const {body}=this.workspaceSection('Styx · AI Task','settings-ai-task-catalogue');
    const actor=this.ha?.user?.id,connection=this.ha?.connection;
    const note=document.createElement('p'),read=document.createElement('button'),status=document.createElement('p'),choices=document.createElement('div'),local=document.createElement('div');
    note.textContent='Vorhandene Home-Assistant-AI-Task-Anbieter und ihre Fähigkeiten lesen. Auswahl zuerst prüfen, anschließend bewusst speichern, sofern die native Einrichtung dies unterstützt. Keine Aufgabe, keine Hausdaten, keine Standardanbieter oder automatische Ausführung. Lokale PilotSuite-Aufgaben werden separat freigegeben und sind nicht mit der privaten Anbieterauswahl verbunden.';
    read.type='button';read.textContent='AI-Task-Anbieter lesen';status.setAttribute('role','status');choices.className='ps-settings-fields';body.append(note,read,status,local,choices);
    if(this.ha?.panelContract?.legacy===true||!actor||!connection){read.disabled=true;status.textContent='AI-Task-Katalog mit dieser Anbindung nicht verfügbar.';return;}
    let generation=0,pending=false,disposed=false,connectionLost=false;
    const current=()=>!disposed&&!connectionLost&&seq===this.seq&&this.nativeView==='settings'&&this.settingsAnchor===null&&body.isConnected&&
      !this.offline&&connection.connected===true&&this.ha?.connection===connection&&this.ha?.user?.id===actor&&this.ha.user.is_admin===true&&document.visibilityState!=='hidden';
    const clear=()=>{generation++;choices.replaceChildren();local.replaceChildren();read.disabled=!current()||pending;status.textContent='Katalog bitte erneut lesen.';};
    const visibility=()=>{if(document.visibilityState==='hidden')clear();else if(current()&&!pending)read.disabled=false;};
    const dispose=()=>{disposed=true;clear();document.removeEventListener('visibilitychange',visibility);connection.removeEventListener?.('disconnected',clear);};
    this.disposeAiTaskCatalogue=dispose;
    document.addEventListener('visibilitychange',visibility);connection.addEventListener?.('disconnected',clear);
    const capabilities=[['generate_data','Daten erzeugen'],['generate_image','Bilder erzeugen'],['evaluate','Bewerten']];
    const allowed=new Set(capabilities.map(([id])=>id));
    const entity=id=>typeof id==='string'&&/^ai_task\.[a-z0-9_]{1,128}$/.test(id);
    const validate=payload=>{
      if(payload?.status!=='catalogue'||payload.execution_available!==false||!Array.isArray(payload.candidates)||payload.candidates.length>32)return null;
      const seen=new Set();
      for(const row of payload.candidates){
        if(!entity(row?.entity)||seen.has(row.entity)||row.provider!=='OpenAI'||typeof row.title!=='string'||!row.title||row.title.length>100||
          !Array.isArray(row.capabilities)||row.capabilities.length<1||row.capabilities.length>3||new Set(row.capabilities).size!==row.capabilities.length||!row.capabilities.every(value=>allowed.has(value)))return null;
        seen.add(row.entity);
      }
      return payload;
    };
    const showLocal=(profiles,candidates)=>{
      local.replaceChildren();
      if(profiles===undefined)return; // Older native interface has no local status.
      const states={not_enabled:'Noch nicht freigegeben',not_configured:'Noch nicht eingerichtet',unavailable:'Derzeit nicht verfügbar',provider_missing:'Keine eigene geprüfte Bildentität',available:'Native Entität verfügbar'};
      if(!Array.isArray(profiles)||profiles.length!==3||new Set(profiles.map(row=>row?.capability)).size!==3||
        profiles.some(row=>!allowed.has(row?.capability)||!Object.hasOwn(states,row?.status)||
          (row.status==='available'?!entity(row.entity):Object.hasOwn(row,'entity'))))return;
      const title=document.createElement('h3'),list=document.createElement('ul'),description=document.createElement('p');
      title.textContent='Lokale PilotSuite-KI-Aufgaben';
      for(const [key,label] of capabilities){const row=profiles.find(r=>r.capability===key),item=document.createElement('li');
        item.textContent=label+': '+states[row.status]+(row.status==='available'?' · '+row.entity:'');list.append(item);}
      description.textContent='Eigene native Entitäten für berechtigte Nutzer und Systemautomationen. Entscheidungen sind Modellschätzungen, keine Messwerte oder Schaltaufträge. Die bevorzugten Modelle werden nicht geändert.';
      local.append(title,list,description);
      const imageProfile=profiles.find(row=>row.capability==='generate_image');
      if(imageProfile?.status!=='available'){
        const imageBoundary=document.createElement('p');imageBoundary.dataset.psAiImageBoundary='';
        imageBoundary.textContent=candidates.some(row=>row.capabilities.includes('generate_image'))?
          'Ein vorhandener Home-Assistant-Bildanbieter kann direkt in den KI-Einstellungen ausgewählt werden. Die Auswahl hier ist nur Metadatenverwaltung: PilotSuite bietet noch keine eigene Bildentität. Der native Aufruf speichert das Ergebnis bereits in Home Assistant Medien.':
          'PilotSuite bietet noch keine eigene Bildentität. Für Bildaufgaben ist ein tatsächlich unterstützender Home-Assistant-Anbieter erforderlich.';
        local.append(imageBoundary);
      }
    };
    const render=payload=>{
      showLocal(payload.local_profiles,payload.candidates);
      const rows=payload.candidates,canPersist=payload.persistence_available===true;
      const fields=new Map(),verify=document.createElement('button'),save=document.createElement('button');
      verify.type=save.type='button';verify.textContent='Auswahl prüfen (nicht speichern)';save.textContent='Auswahl speichern (keine Ausführung)';
      verify.disabled=!canPersist;save.hidden=true;let reviewed=null;
      const draft=()=>Object.fromEntries([...fields].map(([key,field])=>[key,field.value||null]));
      const choicesMatch=(map,expected)=>map&&capabilities.every(([key])=>map[key]===expected[key]);
      const reset=()=>{reviewed=null;save.hidden=true;};
      const unlock=()=>{read.disabled=false;if(choices.contains(verify)){verify.disabled=!canPersist&&![...fields.values()].some(field=>field.value);for(const field of fields.values())field.disabled=field.options.length===1;}};
      const lock=()=>{pending=true;read.disabled=true;verify.disabled=true;save.disabled=true;for(const field of fields.values())field.disabled=true;};
      for(const [key,label] of capabilities){
        const field=document.createElement('label'),select=document.createElement('select');field.textContent=label+' ';field.append(select);
        select.add(new Option('Nicht ausgewählt',''));for(const row of rows.filter(row=>row.capabilities.includes(key)))select.add(new Option(row.title+' · '+row.entity,row.entity));
        const previous=canPersist?payload.saved?.[key]:null;
        if(typeof previous==='string'&&[...select.options].some(option=>option.value===previous))select.value=previous;
        select.disabled=select.options.length===1;
        select.onchange=()=>{reset();verify.disabled=!canPersist&&![...fields.values()].some(field=>field.value);status.textContent='Entwurf nicht geprüft. Nichts gespeichert.';};
        fields.set(key,select);choices.append(field);
      }
      choices.append(verify,save);
      verify.onclick=async()=>{
        if(!current()||pending||verify.disabled)return;
        reset();const selected=draft();lock();const request=++generation;status.textContent='Aktuelle Auswahl wird geprüft …';
        try{
          const answer=await this.call('ai_task_catalogue',{choices:selected});if(!current()||request!==generation)return;
          if(answer?.status!=='draft'||answer.execution_available!==false||!choicesMatch(answer.selected,selected))throw Error('draft');
          if(canPersist&&answer.persistence_available===true&&[answer.binding_revision,answer.selection_revision].every(value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value))){
            reviewed={selected,binding_revision:answer.binding_revision,selection_revision:answer.selection_revision};
            save.hidden=false;save.disabled=false;
          }
          status.textContent='Auswahl im aktuellen Katalog bestätigt. Nicht gespeichert, keine Ausführung freigegeben.';
        }catch{if(current()&&request===generation){clear();status.textContent='Auswahl nicht mehr bestätigt. Katalog bitte erneut lesen.';}}
        finally{pending=false;if(current())unlock();}
      };
      save.onclick=async()=>{
        if(!current()||pending||!reviewed||save.hidden||!choicesMatch(reviewed.selected,draft()))return;
        const {selected,binding_revision,selection_revision}=reviewed;reset();lock();const request=++generation;
        status.textContent='Auswahl wird in der PilotSuite-Konfiguration hinterlegt …';
        try{
          const answer=await this.call('ai_task_catalogue',{choices:selected,commit:{binding_revision,selection_revision,confirmed:true}});
          if(!current()||request!==generation)return;
          if(answer?.status!=='configuration_updated'||answer.execution_available!==false||!choicesMatch(answer.saved,selected))throw Error('not confirmed');
          status.textContent='Auswahl in der laufenden Home-Assistant-Konfiguration bestätigt. Nach Neustart noch nicht geprüft. Keine Ausführung freigegeben.';
        }catch{if(current()&&request===generation){clear();status.textContent='Konfigurationsänderung nicht bestätigt. Bitte erst neu lesen, nicht erneut speichern.';}}
        finally{pending=false;if(current())unlock();}
      };
    };
    read.onclick=async()=>{
      if(!current()||pending)return;
      pending=true;read.disabled=true;choices.replaceChildren();local.replaceChildren();status.textContent='AI-Task-Katalog wird gelesen …';const request=++generation;
      try{
        const payload=validate(await this.call('ai_task_catalogue'));if(!current()||request!==generation)return;
        if(!payload)throw Error('catalogue');render(payload);
        status.textContent=payload.candidates.length?'Vorhandene Fähigkeiten gelesen. Keine Aufgabe aufgerufen.':'Keine geprüften AI-Task-Anbieter gefunden.';
        if(payload.persistence_available===true){
          if(Array.isArray(payload.stale)&&payload.stale.some(key=>allowed.has(key)))status.textContent+=' Gespeicherte Zuordnung hat sich geändert. Bitte neu auswählen.';
          else if(payload.saved&&capabilities.some(([key])=>entity(payload.saved[key])))status.textContent+=' Zuvor ausdrücklich gespeicherte Auswahl angezeigt.';
        }
      }catch{if(current()&&request===generation)status.textContent='AI-Task-Katalog derzeit nicht verfügbar.';}
      finally{pending=false;if(current())read.disabled=false;}
    };
  }

  async showNativeSettings(anchor=this.anchor??null,{focus=false,section:destinationSection=null}={}){
    this.settingsAnchor=anchor;this.setNativeWorkspaceView('settings',anchor,{section:destinationSection});const seq=++this.seq;
    const diagnosticOnly=!anchor&&destinationSection==='diagnostics'&&!this.embedded&&this.dataset?.pilotAppShell!=='true'&&
      this.ha?.panelContract?.legacy!==true&&this.ha?.user?.is_admin===true&&this.ha?.panels?.['pilotsuite-zone']?.title==='PilotSuite';
    const title=diagnosticOnly?'Diagnose':'Einstellungen';
    const habitusDestination=destinationSection==='habitus',habitusAuthority=habitusDestination?this.brainOriginalAuthority(seq):null;
    const nextHabitusSettings=next=>{if(!habitusDestination||habitusAuthority())this.showNativeSettings(next,habitusDestination?{focus:true,section:'habitus'}:{});};
    const retryOptions=habitusDestination?{focus:true,section:'habitus'}:{focus:true};
    this.draw(title,diagnosticOnly?'PilotSuite-Status wird gelesen …':'Vorhandene Home-Assistant-Zuordnungen werden gelesen …');
    const before=this.ownerDocument.activeElement,within=this.shadowRoot.activeElement;
    const restoreFocus=heading=>{
      if(!focus||!heading||this.ownerDocument.activeElement!==before||this.shadowRoot.activeElement!==within)return;
      heading.tabIndex=-1;heading.dataset.psLocationHeading='';
      heading.focus({preventScroll:true});heading.scrollIntoView({block:'start'});
    };
    try{
      const data=await this.call('workspace',anchor?{anchor,include_rule_parameters:true,include_zone_membership_review:true}:{});
      if(seq!==this.seq||this.offline)return;
      const button=this.draw(title,diagnosticOnly?'Laufzeitstatus und technische Nachweise der aktuellen Installation. Lesen ändert nichts.':anchor?
        'Zone: '+data.zone+' · Entitäten, Tags und vorhandene Lichtautomatik.' :
        'Zone auswählen. Ein Öffnen oder Lesen ändert nichts.');
      if(!anchor){
        if(!diagnosticOnly)this.mountNativeAppearanceSettings(seq);
        // The native menu already contains the same global label registry.
        // Retain the Settings shortcut only for hosts without that destination.
        if(!diagnosticOnly&&this.ha.user?.is_admin===true&&this.nativeZoneEditorAvailable()&&
           !this.shadowRoot.querySelector('nav.shell-nav [data-ps-native-labels-destination]'))
          button('Labels im Zonen-Editor verwalten',()=>this.showNativeZoneEditor(null,{focusLabels:true,managementExplicit:true}));
        if(this.ha.user?.is_admin===true){
          if(!diagnosticOnly){this.mountHouseWeatherChoices(seq);this.mountNativeAiTaskCatalogue(seq);}
          const {body}=this.workspaceSection('Version und Sicherungen','native-diagnostics');
          const note=document.createElement('p'),open=document.createElement('button'),
            feedback=document.createElement('p'),result=document.createElement('div');
          note.textContent='Native Laufzeit, App und Store-Eintrag sind getrennte Nachweise. App und native Integration haben getrennte Updatewege. Die App-Verwaltung aktualisiert nur die App. Prüfe das native Paket im bestehenden PilotSuite-Marketplace-Eintrag; ein Core-Neustart kommt erst nach einer bestätigten Änderung des nativen Pakets infrage. Status lesen und App-Update allein erfordern keinen Core-Neustart. Die Paketkennung beschreibt den vorgesehenen Quellstand. Sie prüft nicht, welche weiteren Dateien der Browser geladen hat. Es wird keine Sicherung erstellt oder wiederhergestellt.';
          open.type='button';open.textContent='PilotSuite-Status prüfen';feedback.setAttribute('role','status');
          const actor=this.ha.user.id,connection=this.ha.connection,doc=body.ownerDocument;
          let disposed=false,lost=false,generation=0,pending=false;
          const current=()=>!disposed&&!lost&&seq===this.seq&&open.isConnected&&!this.offline&&!doc.hidden&&connection?.connected===true&&
            this.ha.user?.is_admin===true&&this.ha.user.id===actor&&this.ha.connection===connection;
          const invalidate=()=>{generation++;pending=false;open.removeAttribute('aria-disabled');result.replaceChildren();feedback.textContent='PilotSuite-Status nicht aktuell.';};
          const visibility=()=>{if(doc.hidden)invalidate();};
          const disconnected=()=>{lost=true;invalidate();};
          this.disposeNativeStoreStatus=()=>{disposed=true;invalidate();doc.removeEventListener('visibilitychange',visibility);
            connection?.removeEventListener?.('disconnected',disconnected);};
          doc.addEventListener('visibilitychange',visibility);connection?.addEventListener?.('disconnected',disconnected);
          const versionString=value=>typeof value==='string'&&/^[0-9A-Za-z.+_-]{1,80}$/.test(value)?value:null;
          const originalProof=status=>{
            if(this.dataset?.pilotAppShell==='true')return null;
            const proof=status?.app_store_original,store=status?.app_store_entry;
            if(proof?.schema!=='pilotsuite/native-store-original/1'||store?.source!=='ha_update_entity'||
              store.state!=='available'||proof.entity!==store.entity_id||!/^update\.[a-z0-9_]{1,128}$/.test(proof.entity??'')||
              !/^[0-9a-f]{32}$/.test(proof.registry_id??'')||!versionString(proof.installed_version)||!versionString(proof.latest_version)||
              proof.installed_version!==store.installed_version||proof.latest_version!==store.latest_version||proof.installed_version===proof.latest_version||
              !Number.isSafeInteger(proof.features)||proof.features<1||proof.features>2147483647||(proof.features&1)!==1||
              typeof proof.reported!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:\+00:00|Z)$/.test(proof.reported)||!Number.isFinite(Date.parse(proof.reported))||!/^[-a-zA-Z0-9._:]{1,128}$/.test(proof.context??''))return null;
            const sample=this.ha.states?.[proof.entity],attrs=sample?.attributes;
            if(sample?.entity_id!==proof.entity||sample.state!=='on'||!attrs||attrs.restored||attrs.assumed_state||
              attrs.installed_version!==proof.installed_version||attrs.latest_version!==proof.latest_version||attrs.supported_features!==proof.features||
              !(attrs.in_progress===false||attrs.in_progress===0)||sample.context?.id!==proof.context||
              Date.parse(sample.last_updated)!==Date.parse(proof.reported))return null;
            return [proof.entity,proof.registry_id,proof.installed_version,proof.latest_version,proof.features,proof.reported,proof.context];
          };
          const list=rows=>{
            const values=document.createElement('dl');
            for(const [label,value,title] of rows){
              const dt=document.createElement('dt'),dd=document.createElement('dd');
              dt.textContent=label;dd.textContent=value;if(title)dd.title=title;values.append(dt,dd);
            }
            return values;
          };
          open.onclick=async()=>{
            if(!current()||pending)return;
            const request=++generation,valid=()=>current()&&request===generation;
            pending=true;open.setAttribute('aria-disabled','true');
            result.replaceChildren();feedback.textContent='Status wird gelesen …';
            try{
              const status=await this.call('workspace_diagnostics');if(!valid())return;
              const nativeVersion=status.runtime_attested===true&&versionString(status.integration_version)&&Number.isSafeInteger(status.native_protocol)&&status.native_protocol>=1&&status.native_protocol<=999;
              const actualBuild=nativeVersion&&typeof status.native_backend_build==='string'&&/^[a-f0-9]{64}$/.test(status.native_backend_build)?status.native_backend_build:null;
              const buildState=actualBuild?(status.integration_version===PS_NATIVE_BUILD.version&&status.native_protocol===PS_NATIVE_BUILD.protocol&&actualBuild===PS_NATIVE_BUILD.backend?
                'Entspricht dem Paketstand dieses Panelmoduls':'Abweichender Build · Alter nicht belegt'):'Build nicht bestätigt · ältere Anbindung möglich';
              const store=status.app_store_entry,storeKnown=store?.source==='ha_update_entity'&&versionString(store.installed_version)&&versionString(store.latest_version);
              result.append(list([
                ['Native Integration · Laufzeit',nativeVersion?status.integration_version:'Native Anbindung erkannt · Laufzeitversion nicht bestätigt'],
                ['Natives Protokoll',nativeVersion?String(status.native_protocol):'Nicht bestätigt'],
                ['Backend-Build',buildState],
                [(this.dataset?.pilotAppShell==='true'?'Im App-Paket erwartete native Paketkennung':'Vom geladenen Einstieg gemeldete Paketkennung'), (this.dataset?.pilotAppShell==='true'?'App-Paket':'Natives Panel')+' · '+PS_NATIVE_BUILD.frontend.slice(0,12),PS_NATIVE_BUILD.frontend],
                ['App-Laufzeit', 'Nicht bestätigt · in der laufenden App-Diagnose prüfen'],
                ['App-Store-Eintrag · installiert laut Home Assistant',storeKnown?store.installed_version:'Nicht bestätigt'],
                ['App-Store-Eintrag · angeboten laut Home Assistant',storeKnown?store.latest_version:'Nicht bestätigt'],
                ['Home Assistant Core',status.core_version??'Unbekannt'],
                ['Sicherungsfunktion von Home Assistant',status.backup===true?'Geladen':
                  status.backup===false?'Nicht erkannt':'Unbekannt'],
              ]));
              const proof=originalProof(status);
              if(proof){
                const card=document.createElement('button'),cardStatus=document.createElement('p');
                card.type='button';card.textContent='Original-App-Updatekarte öffnen';cardStatus.setAttribute('role','status');
                cardStatus.textContent='Öffnet nur die originale Home-Assistant-Karte der App. Die Installation entscheidest du dort.';
                let checking=false;
                card.onclick=async()=>{
                  if(!valid()||!card.isConnected||checking)return;
                  checking=true;card.setAttribute('aria-disabled','true');cardStatus.textContent='Update-Zuordnung wird erneut geprüft …';
                  const stillCurrent=()=>valid()&&card.isConnected;
                  try{
                    const fresh=await this.call('workspace_diagnostics');if(!stillCurrent())return;
                    if(JSON.stringify(originalProof(fresh))!==JSON.stringify(proof))throw Error('changed');
                    card.removeAttribute('aria-disabled');
                    if(!this.openNativeEntity(proof[0],card))throw Error('original');
                    cardStatus.textContent='Original-App-Updatekarte geöffnet. Kein Update durch PilotSuite ausgelöst.';
                  }catch{if(stillCurrent()){card.disabled=true;cardStatus.textContent='Update-Zuordnung nicht mehr bestätigt. Status neu lesen oder App-Verwaltung öffnen.';}}
                  finally{checking=false;if(stillCurrent())card.removeAttribute('aria-disabled');}
                };
                result.append(card,cardStatus);
              }
              if(store?.source==='ha_update_entity'&&this.dataset?.pilotAppShell!=='true'&&
                (storeKnown||this.ha.config?.components?.includes('hassio'))){
                const apps=document.createElement('a');apps.textContent='Installierte Apps in Home Assistant öffnen';apps.href='/config/apps/installed';result.append(apps);
              }
              const backupNote=document.createElement('p');
              backupNote.textContent='Vorhandene Sicherungen, Umfang und Wiederherstellbarkeit wurden hier nicht geprüft.';
              result.append(backupNote);
              if(status.backup===true){
                const a=document.createElement('a');a.textContent='Sicherungen in Home Assistant öffnen';
                a.href='/config/backup/overview';result.append(a);
              }
              const details=document.createElement('details'),summary=document.createElement('summary');
              summary.textContent='Technische Details';
              details.append(summary,list([
                ['Backend-ID',actualBuild?actualBuild.slice(0,12):'Nicht bestätigt',actualBuild],
                ['Erwartete Backend-ID',PS_NATIVE_BUILD.backend.slice(0,12),PS_NATIVE_BUILD.backend],
                ['Einrichtung',status.native_entry?'Home Assistant · Integration':'Bestehende YAML-Einrichtung'],
                ['Dokumentation',status.wiki?'Verfügbar':'Nicht eingebunden'],
                ['API-Referenz',status.swagger?'Verfügbar':'Nicht eingebunden'],
                ['Licht-API',status.light_http?'Eingerichtet':'Nicht eingerichtet'],
                ['Verwaltete Szenen',status.managed_scenes?'Eingerichtet':'Optionale Szenenplattform nicht geladen'],
              ]));
              result.append(details);feedback.textContent='Status gelesen.';
            }catch{if(valid())feedback.textContent='PilotSuite-Status ist nicht verfügbar. Native Anbindung nicht bestätigt.';}
            finally{if(request===generation){pending=false;if(open.isConnected)open.removeAttribute('aria-disabled');}}
          };body.append(note,list([['Native Integration · Marketplace','Nicht geprüft: Zuständigkeit, installierte und angebotene Paketversion, ausstehender Neustart und Veröffentlichung.']]),open,feedback,result);
          if(destinationSection==='diagnostics')void open.onclick();
        }
        if(!diagnosticOnly){
          if(data.managed_scene_device_setup===true&&this.ha.user?.is_admin===true)this.mountNativeSceneDeviceSetup(seq);
          const {body:engineBody}=this.workspaceSection('Habitus-Engine','settings-habitus-overview');
          const engineNote=document.createElement('p');engineNote.textContent='Wähle unten eine Habituszone, um ihre historische Recorder-Beobachtung zu lesen. Noch keine bestätigte Lernabdeckung.';engineBody.append(engineNote);
          this.workspaceZoneCards(data.zones,{onSelect:nextHabitusSettings});
          if(this.ha.user?.is_admin&&data.zones.length)button('Licht und Steckdosen: Freigaben prüfen',()=>this.showGrantReview(data.zones));
        }
        if(this.ha.user?.is_admin===true&&this.ha.panels?.['pilotsuite-zone']?.title==='PilotSuite'
          &&this.ha.config?.components?.includes('hassio')){
          const {body}=this.workspaceSection('Wartung','app-maintenance');
          const note=document.createElement('p'),link=document.createElement('a');
          note.textContent='Installierte Apps und ihre Protokolle verwaltest du in Home Assistant.';
          link.href='/config/apps/installed';link.textContent='App-Verwaltung in Home Assistant öffnen';
          link.className='ps-app-maintenance-link';body.append(note,link);
          if(!diagnosticOnly&&!this.embedded&&this.dataset?.pilotAppShell!=='true'&&this.ha?.panelContract?.legacy!==true&&this.ha.panels['pilotsuite-zone']?.config?.pilotsuite_control_protocol===3){
            const hermes=document.createElement('p');hermes.dataset.psHermesSetupHelp='';
            hermes.textContent='Hermes (lokal) · https://homeassistant.local:8443. Öffne in der App-Verwaltung PilotSuite → Konfiguration → Hermes (lokal) · API-Passwort (gegebenenfalls optionale Einstellungen einblenden). Eigenes Hermes Access Password eingeben, nicht den separaten Assist-Schlüssel. Speichern und nur die PilotSuite-App neu starten. Danach in der PilotSuite-App unter Einstellungen → PilotSuite & Verbindung → Styx auf „Modellliste testen“ klicken. Der ausdrückliche Modelllistentest prüft HTTPS und Modellkatalog, nicht den Chat. Manuelle Hermes-Nachrichten sind noch gesperrt.';
            body.append(hermes);
          }
        }
        const target=destinationSection==='diagnostics'?'native-diagnostics':destinationSection==='habitus'?'settings-habitus-overview':null;
        restoreFocus((target&&this.shadowRoot.querySelector('[data-ps-section="'+target+'"] h2'))||this.shadowRoot.querySelector('h1'));
        return;
      }
      this.mountZoneViewNavigation(anchor,data.zone,'Andere Zone einstellen',()=>nextHabitusSettings(null));
      this.mountNativeZoneMembership(anchor,data,seq);
      this.mountSettingsHabitusObservation(anchor,data,seq);
      this.mountSettingsGlobalZoneStatus(anchor,data,seq);
      const {section,body}=this.workspaceSection('Lichtautomatik · '+data.zone,'lighting');
      const heading=section.querySelector('h2');
      const focusHeading=()=>habitusDestination?this.shadowRoot.querySelector('[data-ps-section="settings-habitus-observation"] h2')||heading:heading;
      if(data.presence==='unknown'){
        const note=document.createElement('p'),read=document.createElement('button');
        note.setAttribute('role','status');
        note.textContent='Anwesenheit nicht bestätigt. Die Licht-Einstellungen bleiben vorläufig gesperrt.';
        read.type='button';read.textContent='Licht-Einstellungen neu lesen';
        read.onclick=()=>{
          if(seq!==this.seq||!read.isConnected||this.offline||read.disabled)return;
          read.disabled=true;if(!habitusDestination||habitusAuthority())this.showNativeSettings(anchor,retryOptions);
        };
        body.append(note,read);restoreFocus(focusHeading());return;
      }
      const seen=new Set();
      for(const [role,label] of [['dynamic','Dynamische Lichtregelung'],['mood','Stimmungslicht']]){
        const row=data.lighting_preferences?.[role];
        const text=document.createElement('p');body.append(text);
        if(!/^input_boolean\.[a-z0-9_]+$/.test(row?.entity??'')||
            !['on','off'].includes(row.state)||seen.has(row.entity)){
          text.textContent=label+': kein aktuell bestätigter Helfer.';continue;
        }
        seen.add(row.entity);
        const badge=document.createElement('span');
        badge.className='ps-rule-enabled';text.dataset.psLightPreference=role;text.setAttribute('role','status');
        text.append(label+' · ',badge);
        text.syncState=states=>{
          const sample=states?.[row.entity],attrs=sample?.attributes;
          const state=!this.offline&&!attrs?.restored&&!attrs?.assumed_state&&['on','off'].includes(sample?.state)?
            sample.state:'unknown';
          if(badge.dataset.state===state)return;
          badge.dataset.state=state;
          badge.textContent=state==='on'?'Ein':state==='off'?'Aus':'Nicht bestätigt';
        };
        text.syncState(this.ha.states);
        const matches=(data.dashboard_parameters??[]).filter(helper=>helper.entity===row.entity&&helper.editable);
        if(matches.length){
          const edit=document.createElement('button');edit.type='button';edit.textContent=label+' im Automationseditor öffnen';
          edit.onclick=()=>{if(seq===this.seq&&edit.isConnected&&!this.offline)this.showNativeRules(anchor,
            matches.length===1?{entity:row.entity,rule:matches[0].rule??null}:null);};
          body.append(edit);continue;
        }
        const detail=document.createElement('details'),summary=document.createElement('summary');
        summary.textContent=label+' öffnen';detail.append(summary);text.after(detail);
        detail.ontoggle=()=>{
          if(!detail.open){detail.querySelector('ps-zone-action')?.remove();return;}
          if(seq!==this.seq||this.offline||!detail.isConnected||detail.querySelector('ps-zone-action'))return;
          const control=document.createElement('ps-zone-action');
          control.embedded={anchor,entity:row.entity,name:row.name,inline:true};control.hass=this.ha;detail.append(control);
        };
      }
      restoreFocus(focusHeading());
    }catch{if(seq===this.seq&&!this.offline){
      if(diagnosticOnly)this.draw(title,'PilotSuite-Status konnte nicht geladen werden.')('Erneut versuchen',()=>this.showNativeSettings(null,{focus:true,section:'diagnostics'}));
      else this.showZoneReadFailure('Einstellungen',anchor,()=>{if(!habitusDestination||habitusAuthority())this.showNativeSettings(anchor,retryOptions);},
        'Andere Zone einstellen',()=>nextHabitusSettings(null));
      restoreFocus(this.shadowRoot.querySelector('h1'));
    }}
  }
  nativeEditorContextAnchor(){
    const win=this.nativeZoneHistoryWindow(),view=this.nativeView??'zones';
    const location=this.nativeZoneHistoryState(win?.history.state);
    return location?.view===view?location.anchor:this.anchor;
  }
  openView(id,location=null){
    if(id==='styx'){this.showNativeStyx();return;}
    if(id==='brain'){
      const anchored=/^binary_sensor\.[a-z0-9_]{1,128}$/.test(location?.anchor??'');
      if(anchored&&/^automation\.[a-z0-9_]{1,128}$/.test(location?.rule??''))
        this.showNativeBrain(location.anchor,null,{rule:location.rule});
      else if(anchored&&this.historySource(location)&&
         (location.room===null||typeof location.room==='string'&&/^[a-z0-9][a-z0-9_-]{0,95}$/.test(location.room)))
        this.showNativeBrain(location.anchor,null,{entity:location.entity,unit:location.unit,room:location.room});
      else this.showNativeBrain(anchored?location.anchor:null);
      return;
    }
    if(id==='rules'){
      const anchored=/^binary_sensor\.[a-z0-9_]{1,128}$/.test(location?.anchor??'');
      this.showNativeRules(location&&Object.hasOwn(location,'anchor')?(anchored?location.anchor:null):
        this.nativeView==='rules'?this.rulesAnchor:this.anchor??null,null,null,{section:this.nativeHistorySection('rules',location?.section)});return;
    }
    if(id==='editor'&&this.nativeZoneEditorAvailable()){
      this.showNativeZoneEditor(this.nativeEditorContextAnchor()??this.zoneEditorAnchor);
      return;
    }
    if(id==='settings'){
      const anchor=location&&Object.hasOwn(location,'anchor')?(/^binary_sensor\.[a-z0-9_]{1,128}$/.test(location.anchor??'')?location.anchor:null):
        this.nativeView==='settings'?this.settingsAnchor:this.anchor??null;
      this.showNativeSettings(anchor,{focus:!!location?.section,section:this.nativeHistorySection('settings',location?.section)});return;
    }
    if(id==='zones'&&location&&
       (location.anchor===null||typeof location.anchor==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(location.anchor))){
      this.anchor=location.anchor;
      this.room=this.anchor&&typeof location.room==='string'&&/^[a-z0-9][a-z0-9_-]{0,95}$/.test(location.room)?location.room:null;
    }
    this.showWorkspace({focus:id==='zones'&&!!location});
  }
  mountNativeEditorHabitusDraft(anchor,data,seq,{focus=false,scope=null}={}){
    const actor=this.ha.user?.id;
    if(!scope?.current()||this.ha.user?.is_admin!==true||(!data?.habitus_preview&&!focus))return;
    const {section,body}=this.workspaceSection('Habitus-Entwurf prüfen','editor-habitus-draft');
    const status=document.createElement('p'),open=document.createElement('button');
    open.type='button';open.textContent='Geprüften Vorschlag öffnen';open.hidden=true;
    status.setAttribute('role','status');status.textContent='Vorschlag für diese Zone wird geprüft …';
    body.append(status,open);
    let card=null;
    const current=()=>scope.current();
    if(!scope.attach(section,()=>{card?.invalidate();open.disabled=true;open.hidden=true;body.replaceChildren();section.hidden=true;})){section.remove();return;}
    void (async()=>{
      try{
        const ui=await import('./habitus-native-preview-v1.js');
        if(!current())return;
        const draft=ui.scopedHabitusDraft(data.habitus_preview,{
          anchor,actor,members:data.members,sensors:data.sensors?.items
        });
        if(!draft){
          const availability=data?.habitus_availability;
          const noCoverage=availability?.schema==='pilotsuite/habitus-availability/1'&&
            availability.anchor===anchor&&availability.actor===actor&&availability.status==='coverage_unavailable';
          status.textContent=noCoverage
            ?(data.habitus_finite_learning===true?'Kein bestätigter historischer Entwurf für diese Zone. Eine bewusst gestartete begrenzte Lernbeobachtung ist in der Habitus-Engine verfügbar. Sie erzeugt keine automatische Regeländerung.':'Kein bestätigter historischer Entwurf für diese Zone. Eine durchgängige Auswertung von Ankünften mit und ohne anschließendes Schalten ist noch nicht verfügbar.')
            :'Kein bestätigter Entwurf für diese Zone. Bewegungswege allein sind kein Automationsvorschlag.';
          return;
        }
        status.textContent='Für diese Zone liegt ein geprüfter Entwurf vor. Öffnen speichert oder aktiviert nichts.';
        open.hidden=false;
        card=ui.mountHabitusNativePreview(body,{
          getCurrentZone:()=>current()?anchor:null,
          labelFor:id=>this.ha.states?.[id]?.attributes?.friendly_name||id,
          readPreview:async ({zone,suggestion})=>current()&&zone===anchor&&suggestion===draft.revision?draft.preview:null,
          recheckDraft:async ({zone,suggestion})=>{
            if(!current()||zone!==anchor||suggestion!==draft.revision)return null;
            const latest=await this.call('workspace',{anchor});
            if(!current())return null;
            const check=ui.scopedHabitusDraft(latest.habitus_preview,{
              anchor,actor,members:latest.members,sensors:latest.sensors?.items
            });
            return check?.revision===suggestion?check.preview:null;
          },
        });
        open.onclick=async()=>{
          if(!current()||open.disabled)return;
          open.disabled=true;
          try{await card.show(anchor,draft.revision);}finally{if(current())open.disabled=false;}
        };
      }catch{if(current())status.textContent='Die Vorschau konnte nicht geladen werden. Nichts wurde geändert.';}
    })();
  }
  afterrunHelperBasis(helper,minutes){
    const states=this.ha?.states,sample=states&&Object.hasOwn(states,helper)?states[helper]:null,a=sample?.attributes;
    const value=Number(sample?.state);
    if(sample?.entity_id!==helper||a?.unit_of_measurement!=='min'||a.restored||a.assumed_state||
       typeof sample.state!=='string'||!/^\d+(?:\.0+)?$/.test(sample.state)||!Number.isSafeInteger(value)||
       (minutes!==undefined&&value!==minutes)||
       typeof sample.last_updated!=='string'||!Number.isFinite(Date.parse(sample.last_updated))||
       ![a.min,a.max,a.step].every(Number.isSafeInteger)||a.step<=0||value<a.min||value>a.max||(value-a.min)%a.step)return null;
    return {helper,minutes:value,grid:[a.min,a.max,a.step],reported:sample.last_updated};
  }
  mountLegacyReturnGapComparison(group,{anchor,rule,helper,isCurrent}={}){
    const ha=this.ha;
    if(ha?.panelContract?.legacy!==true||typeof ha.beginLegacyReturnGapObservation!=='function')return null;
    const doc=this.ownerDocument;
    const create=(tag,text='')=>{const el=doc.createElement(tag);el.textContent=text;return el;};
    const panel=create('section');panel.setAttribute('aria-label','Rückkehrsignale zum Basiswert');
    const heading=create('h3','Rückkehrsignale zum Basiswert');
    const note=create('p','Vergleicht nur vollständig beobachtete Aus→Ein-Abstände des Präsenzsignals mit dem aktuellen Basiswert ±1 und ±2 Minuten. Keine Aussage über Timerende, Lichtwirkung, Qualität oder Übernahme. Nach einer Änderung des Reglers bitte neu beobachten.');
    const duration=create('select'),label=create('label','Beobachtungsdauer ');
    for(const n of [5,15,30])duration.add(new Option(n+' Minuten',String(n)));label.append(duration);
    const start=create('button','Rückkehrsignale beobachten'),stop=create('button','Beobachtung abbrechen');
    start.type=stop.type='button';stop.hidden=true;
    const status=create('p'),variants=create('ul');status.setAttribute('role','status');
    panel.append(heading,note,label,start,stop,status,variants);group.append(panel);
    let running=null,disposed=false;
    let clearHistory=()=>{};
    const current=()=>!disposed&&isCurrent()&&!doc.hidden&&panel.isConnected&&this.ha===ha;
    const render=(result,message=status,list=variants,recorded=false)=>{
      if(!Number.isSafeInteger(result?.observed)||result.observed<0||!Array.isArray(result.variants)||
         result.variants.length!==5||result.variants.some((row,i)=>row?.offset!==i-2||!Number.isSafeInteger(row?.minutes)||
          typeof row?.eligible!=='boolean'||(row?.covered!==null&&
           (!Number.isSafeInteger(row?.covered)||row.covered<0||row.covered>result.observed))))return false;
      message.textContent=recorded?
        (result.observed?'Geschlossene aufgezeichnete Intervalle: '+result.observed+'.':'Keine auswertbaren aufgezeichneten Intervalle.')+
          (result.gaps?' Erkannte Unterbrechungen wurden ausgeschlossen.':''):
        result.observed?'Vollständig beobachtete Rückkehrsignale: '+result.observed+'.':'Keine vollständigen Rückkehrsignale im gewählten Zeitraum beobachtet.';
      const baseline=result.variants[2];
      list.replaceChildren(...result.variants.map(row=>{
        const label=row.offset===0?(recorded?'Aktueller Basiswert':'Basiswert bei Beobachtung'):(row.offset>0?'+':'−')+Math.abs(row.offset)+' Min.';
        const measurement=!row.eligible?'Nicht im gültigen Helferraster':row.covered===null?'Keine auswertbaren Beispiele':row.covered+' von '+result.observed+' innerhalb';
        const item=create('li');
        const text=create('span',label+' · '+row.minutes+' Min. · '+measurement);
        text.dataset.psGapMeasurement='';item.append(text);
        if(row.offset!==0&&row.eligible&&baseline.eligible&&result.observed>0&&
           Number.isSafeInteger(row.covered)&&Number.isSafeInteger(baseline.covered)){
          const difference=row.covered-baseline.covered;
          const magnitude=Math.abs(difference);
          const change=create('small',difference===0?'Gleich viele wie beim Basiswert':
            magnitude+(magnitude===1?' beobachteter Abstand ':' beobachtete Abstände ')+
            (difference>0?'mehr':'weniger')+' innerhalb der Schwelle als beim Basiswert');
          change.dataset.psGapDelta='';item.append(' · ',change);
        }
        return item;
      }));
      return true;
    };
    const cleanup=run=>{
      if(running!==run)return;
      running=null;clearTimeout(run.timer);run.handle?.cancel();
      stop.hidden=true;start.disabled=duration.disabled=false;
    };
    const dispose=()=>{
      if(disposed)return;disposed=true;
      if(running)cleanup(running);
      doc.removeEventListener('visibilitychange',hidden);observer.disconnect();panel.remove();
    };
    const hidden=()=>{
      if(!current()&&running){cleanup(running);status.textContent='Beobachtung verworfen.';}
      if(doc.hidden){variants.replaceChildren();clearHistory();}
    };
    const observer=new MutationObserver(()=>{if(!panel.isConnected)dispose();});
    observer.observe(this.shadowRoot,{subtree:true,childList:true});
    doc.addEventListener('visibilitychange',hidden);
    stop.onclick=()=>{if(running){cleanup(running);status.textContent='Beobachtung abgebrochen.';}};
    start.onclick=async()=>{
      if(!current()||running)return;
      const minutes=Number(duration.value);
      if(![5,15,30].includes(minutes))return;
      const run={};running=run;start.disabled=duration.disabled=true;stop.hidden=false;variants.replaceChildren();
      status.textContent='Originalregler und Präsenzsignal werden geprüft …';
      const valid=()=>running===run&&current();
      try{
        const handle=await ha.beginLegacyReturnGapObservation({anchor,rule,helper,durationMs:minutes*60000,isCurrent:valid});
        if(!valid()){handle?.cancel();if(running===run)cleanup(run);return;}
        if(!handle){cleanup(run);status.textContent='Keine eindeutig bestätigte Beobachtung verfügbar.';return;}
        run.handle=handle;status.textContent='Rückkehrsignale werden '+minutes+' Minuten beobachtet.';
        run.timer=setTimeout(async()=>{
          if(!valid()){cleanup(run);return;}
          try{
            const result=await handle.finish();
            if(valid()&&!render(result))status.textContent='Beobachtung unvollständig oder Zuordnung geändert.';
          }finally{cleanup(run);}
        },minutes*60000);
      }catch{if(valid()){cleanup(run);status.textContent='Keine eindeutig bestätigte Beobachtung verfügbar.';}}
    };

    if(typeof ha.readLegacyReturnGapHistory==='function'){
      const archive=create('section');archive.setAttribute('aria-label','Aufgezeichnete Rückkehrsignale');
      const read=create('button','Letzte 2 Stunden vergleichen');read.type='button';
      const message=create('p'),list=create('ul');message.setAttribute('role','status');
      archive.dataset.psLegacyGapHistory='';
      archive.append(create('h4','Aufgezeichnete Rückkehrsignale'),create('p',
        'Vergleicht geschlossene Aus→Ein-Abstände im Präsenzverlauf mit dem heutigen Basiswert ±1 und ±2 Minuten. Keine Aussage über die damalige Einstellung, unaufgezeichnete Unterbrechungen, Timerende oder Lichtwirkung.'),read,message,list);
      panel.append(archive);
      let request=0,basis=null;
      clearHistory=()=>{
        request++;basis=null;read.disabled=false;message.textContent='';list.replaceChildren();
      };
      archive.syncGapHistory=states=>{
        if(basis!==null&&(!current()||states?.[helper]!==basis))clearHistory();
      };
      read.onclick=async()=>{
        if(!current()||read.disabled)return;
        clearHistory();const run=request;
        basis=ha.states?.[helper]??null;
        const valid=()=>current()&&request===run&&basis!==null&&ha.states?.[helper]===basis;
        if(!valid()){message.textContent='Aktueller Basiswert nicht bestätigt.';return;}
        read.disabled=true;message.textContent='Aktueller Regler und Präsenzverlauf werden geprüft …';
        try{
          const result=await ha.readLegacyReturnGapHistory({anchor,rule,helper,isCurrent:valid});
          if(!valid())return;
          if(!render(result,message,list,true))message.textContent='Kein belastbarer Vergleich für diesen Regler verfügbar.';
        }catch{if(valid())message.textContent='Kein belastbarer Vergleich für diesen Regler verfügbar.';}
        finally{if(request===run)read.disabled=false;}
      };
    }
    return {dispose};
  }

  mountRuleStopReview(anchor,rule,node,seq){
    const proof=rule.stop_review,actor=this.ha.user?.id,connection=this.ha.connection,doc=this.ownerDocument;
    if(this.dataset.pilotAppShell==='true'||this.ha.user?.is_admin!==true||!actor||
       !/^[a-f0-9]{64}$/.test(proof?.revision??'')||!/^(?:binary_sensor|sensor)[.][a-z0-9_]{1,160}$/.test(proof?.condition??''))return;
    const button=doc.createElement('button');button.type='button';button.textContent='Stoppgründe prüfen';
    const status=doc.createElement('p');status.setAttribute('role','status');status.hidden=true;
    const base=()=>seq===this.seq&&node.isConnected&&!node.hidden&&!this.offline&&!doc.hidden&&this.rulesAnchor===anchor&&
      this.ha.user?.id===actor&&this.ha.user?.is_admin===true&&this.ha.connection===connection&&connection?.connected===true&&
      this.ha.states?.[rule.entity]?.state==='on'&&!!this.ha.states?.[proof.condition];
    node.append(button,status);
    button.onclick=async()=>{
      if(!base()||button.disabled)return;
      this.ruleStopReviewActive?.clear();
      const sample=this.ha.states[rule.entity],registry=this.ha.entities;
      let timer=null,closed=false;
      const observer=new MutationObserver(()=>sync());
      observer.observe(node,{attributes:true,attributeFilter:['hidden']});
      const current=()=>!closed&&base()&&this.ha.states?.[rule.entity]===sample&&this.ha.entities===registry;
      const clear=()=>{if(closed)return;closed=true;clearTimeout(timer);observer.disconnect();doc.removeEventListener('visibilitychange',sync);
        connection.removeEventListener?.('disconnected',clear);button.disabled=false;status.hidden=true;status.textContent='';
        if(this.ruleStopReviewActive?.clear===clear)this.ruleStopReviewActive=null;};
      const sync=()=>{if(!current())clear();};
      this.ruleStopReviewActive={clear,sync};doc.addEventListener('visibilitychange',sync);connection.addEventListener?.('disconnected',clear);
      button.disabled=true;status.hidden=false;status.textContent='Verbliebene HA-Laufspuren werden geprüft …';
      timer=setTimeout(clear,15000);
      try{
        const result=await this.call('rule_stop_review',{anchor,rule:rule.entity,revision:proof.revision});
        if(!current())return clear();
        const exact=result?.anchor===anchor&&result.rule===rule.entity&&result.revision===proof.revision&&result.coverage==='retained_qualified_only';
        if(exact&&result.status==='observed'&&result.condition===proof.condition&&
          Number.isInteger(result.qualified)&&result.qualified>=1&&result.qualified<=5&&Number.isInteger(result.blocked)&&
          Number.isInteger(result.passed)&&result.blocked>=0&&result.passed>=0&&result.blocked+result.passed===result.qualified&&
          typeof result.oldest==='string'&&Number.isFinite(Date.parse(result.oldest))){
          const name=this.ha.states[proof.condition].attributes?.friendly_name||proof.condition;
          status.textContent=`${name}: ${result.blocked} blockiert · ${result.passed} Bedingung erfüllt (von ${result.qualified} eindeutig belegten, gespeicherten Laufspuren). Ältester Beleg: ${new Date(result.oldest).toLocaleString('de-DE')}. Momentaufnahme beim Abruf; keine vollständige Laufstatistik.`;
        }else status.textContent='Keine eindeutigen Stoppgründe aus gespeicherten HA-Laufspuren verfügbar.';
      }catch{if(current())status.textContent='Stoppgründe konnten nicht bestätigt werden.';}
      finally{if(current())button.disabled=false;else clear();}
    };
  }

  async showNativeRules(anchor=null,requestedHelper=null,returnRule=null,{habitusReview=false,handover=null,routeReturn=null,section=null}={}){
    // Combined zone/handover workflows retain their cross-links. The two
    // main destinations use the very same editor and existing scoped reads.
    section=habitusReview||handover||requestedHelper||returnRule?null:this.nativeHistorySection('rules',section);
    const actor=this.ha.user?.id,connection=this.ha.connection;
    this.rulesAnchor=anchor;this.setNativeWorkspaceView('rules',anchor,{section});const seq=++this.seq;
    const departureRegistry=this.ha?.entities,departureAuthority=this.brainOriginalAuthority(seq);
    // Capture only bounded identity markers before the existing async read.
    // This is local display-state corroboration, not another registry request.
    const blueprintRegistry=departureRegistry,blueprintBefore=new Map(),feedbackBefore=new Map();
    const registryMarker=id=>{
      if(!blueprintRegistry)return null;
      const row=blueprintRegistry[id];
      return row?.entity_id===id&&Array.isArray(row.labels)&&!row.hidden&&!row.hidden_by&&!row.disabled&&!row.disabled_by?
        {row,signature:JSON.stringify([row.entity_id,row.device_id,row.area_id,row.platform,row.registry_id,row.id,[...row.labels].sort()])}:null;
    };
    const ownerMarker=registryMarker(anchor);
    const sameRegistry=(id,prior)=>{
      if(!blueprintRegistry)return true; // App facade may omit display registry.
      const fresh=registryMarker(id);
      return !!prior&&!!fresh&&prior.row===fresh.row&&prior.signature===fresh.signature;
    };
    const stateMarker=(id,states)=>{
      const sample=Object.hasOwn(states??{},id)?states[id]:null,attrs=sample?.attributes;
      if(sample?.entity_id!==id||typeof attrs?.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(attrs.id)||
         !['on','off'].includes(sample.state)||['restored','assumed_state'].some(key=>Object.hasOwn(attrs,key)&&attrs[key]!==false))return null;
      return {id:attrs.id,signature:JSON.stringify([attrs.id,sample.state,sample.last_changed,sample.last_updated,sample.context?.id])};
    };
    const feedbackLeafMarker=(id,states)=>{
      const sample=Object.hasOwn(states??{},id)?states[id]:null,attrs=sample?.attributes;
      if(sample?.entity_id!==id||!attrs||!['on','off'].includes(sample.state)||
         ['restored','assumed_state'].some(key=>Object.hasOwn(attrs,key)&&attrs[key]!==false))return null;
      return {sample,signature:JSON.stringify([sample.entity_id,sample.state,sample.last_changed,sample.last_updated,sample.context?.id])};
    };
    const sameFeedbackLeaf=(id,prior)=>{
      const current=feedbackLeafMarker(id,this.ha.states);
      return !!prior&&!!current&&current.sample===prior.state.sample&&current.signature===prior.state.signature&&sameRegistry(id,prior.registry);
    };
    if(anchor&&this.ha.user?.is_admin===true&&section!=='scenes'){
      const ids=Object.keys(this.ha.states??{});
      if(ids.length<=20000){
        const automations=ids.filter(id=>/^automation[.][a-z0-9_]{1,128}$/.test(id));
        if(automations.length<=1024)for(const id of automations){
          const state=stateMarker(id,this.ha.states);
          if(state)blueprintBefore.set(id,{state,registry:registryMarker(id)});
        }
        const leaves=ids.filter(id=>/^(?:light|switch)[.][a-z0-9_]{1,128}$/.test(id));
        if(leaves.length<=1024)for(const id of leaves){
          const state=feedbackLeafMarker(id,this.ha.states);
          if(state)feedbackBefore.set(id,{state,registry:registryMarker(id)});
        }
      }
    }
    const title=section==='scenes'?'Szenen':section==='rules'?'Automationen':'Automationen und Szenen';
    this.draw(title,'Vorhandene Zuordnungen werden gelesen …');
    const departureScope=this.dataset?.pilotAppShell==='true'&&anchor&&section!=='rules'&&!handover&&!habitusReview&&!requestedHelper&&!returnRule?
      this.captureAppWorkspaceStateScope(anchor,seq,{current:departureAuthority},'departure'):null;
    this.pendingDepartureScope=departureScope;
    // One bounded pending latch for the existing topology read. Never revive
    // a leaf that was observed replaced (even identical state/attributes),
    // moved or hidden before the response, including a later restoration.
    const appRuleScope=this.dataset?.pilotAppShell==='true'&&!!anchor&&section!=='scenes'&&this.ha.user?.is_admin===true;
    const ruleScopeCurrent=()=>departureAuthority()&&this.rulesAnchor===anchor&&this.nativeView==='rules'&&
      this.nativeSection===section&&this.ha.user?.is_admin===true;
    let feedbackPending=null,ruleRegistryTicket=null,ruleRegistryReady=!appRuleScope,
      ruleRegistryWithdrawn=false,ruleRegistryCommitted=false,withdrawCommitted=null,operationRead=null;
    const stopRuleRegistry=()=>{
      const old=ruleRegistryTicket;ruleRegistryTicket=null;
      if(old){clearTimeout(old.timeout);try{old.handle?.stop();}catch{}old.settle(false);}
    };
    const withdrawRuleRegistry=()=>{
      if(!appRuleScope)return;
      ruleRegistryWithdrawn=true;ruleRegistryReady=false;blueprintBefore.clear();feedbackBefore.clear();operationRead?.clear();stopRuleRegistry();
    };
    if(feedbackBefore.size||appRuleScope){
      const doc=this.ownerDocument;
      const detach=()=>{doc.removeEventListener('visibilitychange',sync);connection?.removeEventListener?.('disconnected',clear);
        if(this.pendingRuleFeedback===feedbackPending)this.pendingRuleFeedback=null;};
      const clear=()=>{feedbackBefore.clear();withdrawRuleRegistry();detach();};
      const sync=()=>{
        if(!departureAuthority()||!sameRegistry(anchor,ownerMarker)||appRuleScope&&!ruleScopeCurrent()){clear();return;}
        for(const [id,prior] of feedbackBefore)if(!sameFeedbackLeaf(id,prior))feedbackBefore.delete(id);
        if(!feedbackBefore.size&&!appRuleScope)detach();
      };
      // The exact watch survives only the synchronous handoff from the
      // pending capture to its committed provenance/feedback cards.
      feedbackPending={sync,clear,finish(){sync();detach();}};this.pendingRuleFeedback=feedbackPending;
      doc.addEventListener('visibilitychange',sync);connection?.addEventListener?.('disconnected',clear);
    }
    operationRead=anchor&&section!=='scenes'&&this.ha.user?.is_admin===true?psRuleOperationRead(this,anchor,ruleScopeCurrent,{app:appRuleScope,watchCurrent:()=>!appRuleScope||ruleRegistryReady&&!ruleRegistryWithdrawn&&ruleRegistryTicket?.handle?.current?.()===true}):null;
    const habitusPreviewScope=this.beginHabitusPreviewScope(anchor,seq,true);
    const loadingFocus=returnRule?this.ownerDocument.activeElement:null;
    try{
      if(appRuleScope){
        if(ruleScopeCurrent()&&this.ha.panelContract?.legacy!==true&&typeof this.ha.watchNativeRuleScope==='function'){
          let resolveReady;const ready=new Promise(resolve=>{resolveReady=resolve;});
          const ticket={handle:null,timeout:null,settle:value=>{clearTimeout(ticket.timeout);resolveReady(value);}};ruleRegistryTicket=ticket;
          ticket.timeout=setTimeout(()=>{if(ruleRegistryTicket===ticket)withdrawRuleRegistry();},2500);
          try{
            const handle=this.ha.watchNativeRuleScope(()=>{
              if(ruleRegistryTicket!==ticket||!ruleScopeCurrent())return;
              withdrawRuleRegistry();withdrawCommitted?.();
            });ticket.handle=handle;
            if(ruleRegistryTicket!==ticket)handle?.stop();
            else void Promise.resolve(handle?.ready).then(ok=>ticket.settle(ok===true),()=>ticket.settle(false));
          }catch{ticket.settle(false);}
          const confirmed=await ready;
          if(seq!==this.seq||this.offline||!ruleScopeCurrent()){withdrawRuleRegistry();return;}
          ruleRegistryReady=confirmed===true&&ruleRegistryTicket===ticket&&!ruleRegistryWithdrawn;
        }
        if(!ruleRegistryReady)withdrawRuleRegistry();
      }
      if(departureScope?.ready)await departureScope.ready;
      if(seq!==this.seq||this.offline)return;
      const [data,topology]=await Promise.all([
        this.call('workspace',anchor?{anchor,...(section==='scenes'?{}:{include_rule_parameters:true}),
          ...(habitusReview&&this.ha.user?.is_admin===true?{include_habitus_availability:true}:{})}:{}),
        anchor&&this.ha.user?.is_admin
          ?this.call('brain_topology',{anchor,...(this.dataset.pilotAppShell==='true'?{}:{include_stop_review:true})}).then(result=>Array.isArray(result?.rules)
            ?{kind:'available',rules:result.rules,feedback:result.feedback_review,operations:result.rule_operations}:{kind:'unavailable',rules:[]}).catch(()=>({kind:'unavailable',rules:[]}))
          :{kind:'restricted',rules:[]},
      ]);
      feedbackPending?.finish();feedbackPending=null;
      if(seq!==this.seq||this.offline)return;
      if(appRuleScope&&!ruleScopeCurrent())withdrawRuleRegistry();
      if(this.dataset.pilotAppShell==='true'&&(!anchor||typeof data.zone==='string'&&data.zone.trim())){
        this.dispatchEvent(new CustomEvent('ps-native-rules-location',{detail:{anchor,...(section?{section}:{})}}));
      }
      const button=this.draw(title,anchor?data.zone:'Wähle die Habitus-Zone.',{preserveRuleOperation:operationRead});
      operationRead?.bind(topology.rules,topology.operations);
      if(!anchor){
        this.workspaceZoneCards(data.zones,{onSelect:anchor=>this.showNativeRules(anchor,null,null,{section})});
        return;
      }
      const leaveEditor=this.mountZoneViewNavigation(anchor,data.zone,'Andere Zone wählen',()=>this.showNativeRules(null,null,null,{section}),{protectYaml:true});
      this.nativeZoneJumpLeave=leaveEditor;
      if(section!=='scenes')this.mountWorkspaceRuns(anchor,seq,null,{editor:true});
      if(habitusReview){
        const back=document.createElement('button');back.type='button';back.textContent='Zurück zur Wegkarte';
        back.onclick=()=>{
          if(seq!==this.seq||!back.isConnected||this.offline||this.rulesAnchor!==anchor||
             actor!==this.ha.user?.id||connection!==this.ha.connection)return;
          // Restore the original displayed waymap zone, even when the
          // chosen direction or rule editor leads to a different target.
          // The fresh waymap roster still decides whether it is visible.
          leaveEditor(back,()=>this.showNativeBrain(null,null,null,{routeSelection:routeReturn??anchor}));
        };
        this.shadowRoot.append(back);
      }
      if(section!=='scenes')this.mountNativeEditorHabitusDraft(anchor,data,seq,{focus:habitusReview,scope:habitusPreviewScope});
      if(habitusReview)this.mountManualLightObservation(anchor,data,seq,{editor:true});
      const mountHeading=(tag,text,parent=this.shadowRoot)=>{
        const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;
      };
      const editorNotice=(kind,title,message,retry=null)=>{
        const notice=mountHeading('div','');
        notice.className='ps-editor-notice';notice.dataset.notice=kind;
        mountHeading('strong',title,notice);mountHeading('p',message,notice);
        if(retry){
          const again=mountHeading('button','Regelstruktur erneut laden',notice);again.type='button';
          again.onclick=()=>{if(seq===this.seq&&again.isConnected&&!this.offline)retry(again);};
        }
        return notice;
      };
      const sceneIds=new Set(),rules=new Map();let sceneTitle=null;
      if(section!=='rules'){
      sceneTitle=mountHeading('h2',section==='scenes'?'Szenen · '+data.zone:'Szenen');
      const validAnchor=key=>{const sample=this.ha.states?.[key],a=sample?.attributes;
        return /^binary_sensor[.][a-z0-9_]{1,128}$/.test(key??'')&&sample?.entity_id===key&&
          ['presence','occupancy'].includes(a?.device_class)&&['on','off'].includes(sample.state)&&!a.restored&&!a.assumed_state;};
      let handoverClosed=false,selectedScene=null,handoverGeneration=0;
      const handoverCurrent=()=>!!handover&&!handoverClosed&&seq===this.seq&&this.rulesAnchor===anchor&&!this.offline&&
        !this.ownerDocument.hidden&&this.ha.user?.id===actor&&actor===handover.actor&&this.ha.user?.is_admin===true&&
        this.ha.connection===connection&&connection===handover.connection&&connection?.connected===true&&
        this.ha.panelContract?.legacy!==true&&handover.to===anchor&&handover.from!==anchor&&data.visual_id===handover.toVisual&&
        /^registry:[a-f0-9]{32}$/.test(handover.fromVisual??'')&&/^registry:[a-f0-9]{32}$/.test(handover.toVisual??'')&&
        handover.fromVisual!==handover.toVisual&&validAnchor(handover.from)&&validAnchor(anchor)&&
        (this.historyScopeGeneration??0)===handover.scope&&(this.nativeZoneMenuRegistry??0)===handover.registry;
      const handoverScene=row=>handoverCurrent()&&topology.kind==='available'&&row?.from_dashboard!==true&&row?.dry_only!==true&&
        /^scene[.][a-z0-9_]{1,128}$/.test(row?.entity??'')&&/^[a-f0-9]{64}$/.test(row?.revision??'')&&
        Number.isInteger(row?.targets)&&row.targets>=1&&row.targets<=32&&data.scenes.filter(item=>item?.entity===row.entity).length===1;
      if(handover){
        const notice=mountHeading('section','');notice.dataset.psScopeDry='';notice.dataset.psHandoverDraft='';sceneTitle.before(notice);
        mountHeading('h3','Zonenübergabe · manueller Automationsentwurf',notice);
        const status=mountHeading('p',handoverCurrent()?'Wähle eine bestätigte Originalszene in dieser Zielzone. Die Quellzone wird nicht geschaltet.':'Übergabezuordnung nicht mehr eindeutig bestätigt. Kein Entwurf.',notice);
        const clear=()=>{if(handoverClosed)return;handoverClosed=true;++handoverGeneration;
          selectedScene?.querySelector('[data-ps-scope-dry]')?.syncDryComparison?.();selectedScene=null;
          notice.replaceChildren();notice.hidden=true;
          for(const choice of this.shadowRoot.querySelectorAll('[data-ps-handover-choice]')){choice.hidden=true;if(choice.nextElementSibling)choice.nextElementSibling.hidden=true;}
          this.ownerDocument.removeEventListener('visibilitychange',hidden);connection?.removeEventListener?.('disconnected',clear);
          if(this.disposeHandoverDraft===clear)this.disposeHandoverDraft=null;};
        const hidden=()=>{if(this.ownerDocument.hidden)clear();};
        if(handoverCurrent()){
          this.disposeHandoverDraft=clear;this.ownerDocument.addEventListener('visibilitychange',hidden);
          connection?.addEventListener?.('disconnected',clear);
          notice.syncDryComparison=()=>{if(!handoverCurrent())clear();};
        }else delete notice.dataset.psScopeDry;
        if(handoverCurrent()&&!data.scenes?.some(handoverScene))status.textContent='Keine eindeutig bestätigte native Lichtszene mit sichtbarer Regelstruktur verfügbar. Kein Entwurf.';
      }
      const departureContext=!handover&&!habitusReview&&!requestedHelper&&!returnRule?this.departureWorkspaceContext(anchor,data,departureRegistry,departureAuthority,departureScope):null;
      const ordinaryDryScope=section!=='rules'&&!handover&&!habitusReview&&!requestedHelper&&!returnRule?this.ordinarySavedSceneDryScope(data,departureAuthority,departureScope):undefined;
      const sceneGroups=new Map();
      const rooms=Array.isArray(data.subrooms)?data.subrooms:[];
      for(const row of data.scenes??[]){
        if(sceneIds.has(row.entity))continue;
        sceneIds.add(row.entity);
        const matches=row.from_dashboard===true?rooms.filter(room=>room.path===row.view):[];
        const room=matches.length===1?matches[0]:null;
        const key=room?.path??null;
        if(!sceneGroups.has(key))sceneGroups.set(key,[]);
        sceneGroups.get(key).push(row);
      }
      const showSceneGroup=(key,label)=>{
        const rows=sceneGroups.get(key);
        if(!rows?.length)return;
        const group=mountHeading('section','');group.className='ps-editor-scene-group';
        group.setAttribute('aria-label',label);
        const grid=mountHeading('div','',group);grid.className='device-grid';
        const heading=mountHeading('p',label,group);heading.className='ps-editor-scene-scope';
        group.insertBefore(heading,grid);
        for(const row of rows){
          const card=this.mountScene(anchor,row,seq,grid,{draftSave:data.managed_scene_edited_save===true,departureContext:row.from_dashboard===true||key!==null?null:departureContext,ordinaryDryCurrent:key===null?ordinaryDryScope?.(row):undefined});
          if(!handoverScene(row))continue;
          const choose=mountHeading('button','Als Übergabeziel prüfen',card);choose.type='button';choose.setAttribute('aria-label','Als Übergabeziel prüfen: '+row.name);
          const chooseStatus=mountHeading('p','',card);chooseStatus.hidden=true;chooseStatus.setAttribute('role','status');
          choose.onclick=async()=>{
            if(!handoverScene(row)||!choose.isConnected)return;
            if(selectedScene===card&&card.querySelector('details[data-ps-scope-dry][open]')){
              card.querySelector('details[data-ps-scope-dry][open] > summary')?.focus({preventScroll:true});return;
            }
            const generation=++handoverGeneration,previous=selectedScene;
            selectedScene=card;previous?.querySelector('[data-ps-scope-dry]')?.syncDryComparison?.();
            // Exactly the same existing read-only scene comparison; no new
            // route or independent scene executor. Retire on changed originals.
            const watched=new Map([handover.from,anchor,row.entity].map(key=>[key,this.ha.states?.[key]]));
            const same=()=>[...watched].every(([key,sample])=>!!sample&&this.ha.states?.[key]===sample);
            const current=()=>handoverScene(row)&&generation===handoverGeneration&&card.isConnected&&same();
            const module=await import('./brain-motion-routes-v1.js').catch(()=>null);
            if(!current()||!module)return;
            const opened=card.psOpenDrySceneComparison?.(current,(values,out,live)=>{
              if(!current()||!live())return;
              const draft=module.manualHandoverSceneDraft({from:handover.from,to:anchor,scene:row,comparison:values,rules:topology.rules});
              if(!draft){mountHeading('p','Keine hinreichend eindeutige Szenen-/Regelvorschau. Kein Automationsentwurf.',out);return;}
              for(const item of values.rows)watched.set(item.entity,this.ha.states?.[item.entity]);if(!same())return;
              const content=mountHeading('section','',out);content.setAttribute('aria-label','Übergabe-Automationsentwurf');
              if(draft.status==='review_existing'){
                mountHeading('h4','Vorhandene Regeln zuerst prüfen',content);
                mountHeading('p','Sichtbare Regeln steuern bereits die Szene oder mindestens eines ihrer Originalziele. Keine neue Automation vorgeschlagen; Gleichwertigkeit und Bedingungen sind nicht vollständig geprüft.',content);
                for(const rule of draft.ruleIds){
                  const jump=mountHeading('button',topology.rules.find(item=>item.entity===rule)?.name||rule,content);jump.type='button';
                  jump.onclick=()=>{const target=rules.get(rule);if(current()&&live()&&jump.isConnected&&target?.isConnected){target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'start',inline:'nearest'});}};
                }
                if(draft.more)mountHeading('p','Weitere sichtbare Zielregeln im vorhandenen Editor prüfen.',content);
                return;
              }
              mountHeading('h4','Manueller Automationsentwurf · nicht ausführbar',content);
              mountHeading('p','Auslöser: '+draft.trigger.entity_id+' · Aus → Ein',content);
              mountHeading('p','Bedingung: '+draft.condition.entity_id+' · Aus. Kein Beleg für einen tatsächlichen Abgang; weitere oder unklare Belegung und manuellen Eingriff gesondert absichern.',content);
              mountHeading('p','Aktion: '+row.name+' ('+draft.action.target.entity_id+') · Originalszene. Keine Quellabschaltung oder Medienübergabe.',content);
              mountHeading('p','Manuelle Sperre und Nachlauf sind noch nicht als Regelbedingungen bestätigt. Keine sichtbare direkte Zielregel in dieser Zielzone gefunden; andere Regeln und Gleichwertigkeit nicht vollständig geprüft. Erst im bestehenden Editor prüfen. Nicht gespeichert oder aktiviert.',content);
            });
            if(opened==='already_open'){
              // Never close an existing comparison or unsaved scene editor.
              // The user can explicitly close it and choose a fresh dry read.
              chooseStatus.textContent='Offenen Soll-Ist-Abgleich zuerst schließen, dann erneut wählen.';chooseStatus.hidden=false;
            }else if(opened==='opened')chooseStatus.hidden=true;
          };
          choose.dataset.psScopeDry='';choose.dataset.psHandoverChoice='';choose.syncDryComparison=()=>{if(!handoverScene(row)){choose.hidden=true;chooseStatus.hidden=true;}};
        }
      };
      showSceneGroup(null,rooms.length?'Weitere Szenen der Zone':'Szenen dieser Zone');
      const dryRows=(data.dry_scenes??[]).filter(row=>row?.dry_only===true);
      if(dryRows.length){
        const group=mountHeading('section','');group.className='ps-editor-scene-group';group.setAttribute('aria-label','Reine Szenenvergleiche');
        const grid=mountHeading('div','',group);grid.className='device-grid';
        for(const row of dryRows)this.mountScene(anchor,row,seq,grid,{departureContext});
      }
      for(const room of rooms)showSceneGroup(room.path,'Teilraum: '+room.name);
      if(!sceneIds.size&&!dryRows.length)editorNotice('empty','Keine bestätigten Szenen','Keine bestätigte Szene für diese Zone.');
      if(data.managed_scene_catalog===true&&this.ha.user?.is_admin){
        const owner=this.ha.user.id,connection=this.connection,slot=mountHeading('div','');
        void Promise.all([this.call('managed_scene_catalog',{anchor}),
          import('/pilotsuite-single-action/managed_scene_catalog.js')]).then(([payload,module])=>{
          if(seq!==this.seq||!slot.isConnected||this.offline||this.connection!==connection||
             this.ha.user?.id!==owner||this.ha.user?.is_admin!==true)return;
          module.mountManagedSceneCatalog(slot,{payload,anchor,actor:owner,existingEntities:[...sceneIds]});
          if(data.managed_scene_device_grants===true&&topology.kind==='available'){
            void import('/pilotsuite-single-action/managed-scene-grant-v1.js').then(grant=>{
              const isCurrent=()=>seq===this.seq&&slot.isConnected&&!this.offline&&this.connection===connection&&
                this.ha.user?.id===owner&&this.ha.user?.is_admin===true&&this.rulesAnchor===anchor;
              if(!isCurrent())return;
              grant.mountManagedSceneGrant(slot,{catalog:payload,anchor,actor:owner,rules:topology.rules,isCurrent,
                deviceId:data.managed_scene_device_id,
                request:params=>this.call('managed_scene_device_grant',params)});
            }).catch(()=>{});
          }
        }).catch(()=>{});
      }
      }
      if(section==='scenes')return;
      const rulesTitle=mountHeading('h2','Automationseditor · '+data.zone);
      if(sceneIds.size&&(topology.rules.length||data.rule_parameters?.length||
          data.dashboard_parameters?.some(row=>row.editable))){
        const jump=document.createElement('nav'),list=document.createElement('ul');
        jump.className='ps-zone-jumps ps-editor-jumps';jump.setAttribute('aria-label','In dieser Ansicht springen');
        jump.append(list);sceneTitle.before(jump);
        for(const [label,target] of [['Zu den Szenen',sceneTitle],['Zu den Regeln',rulesTitle]]){
          const item=document.createElement('li'),choose=document.createElement('button');
          choose.type='button';choose.textContent=label;item.append(choose);list.append(item);
          choose.onclick=()=>{
            if(seq!==this.seq||this.offline||!target.isConnected)return;
            target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'start',inline:'nearest'});
          };
        }
      }
      mountHeading('p','Blockansicht: Ablauf ansehen und vorhandene Helfer bearbeiten. Regelstruktur im YAML-Modus ändern.');
      if(topology.kind==='unavailable'){
        editorNotice('unavailable','Abruf fehlgeschlagen',section==='rules'?'Regelstruktur derzeit nicht verfügbar. Vorhandene Helfer bleiben separat sichtbar.':'Regelstruktur derzeit nicht verfügbar. Szenen und vorhandene Helfer bleiben separat sichtbar.',()=>this.showNativeRules(anchor,requestedHelper,returnRule,{section}));
      }else if(topology.kind==='restricted'){
        editorNotice('restricted','Admin-Rechte erforderlich','Regelstruktur und YAML sind nur für Administrierende verfügbar.');
      }else if(!topology.rules.length){
        editorNotice('empty','Keine bestätigten Automationen','Keine Automationen für die Blockansicht dieser Zone bestätigt.');
      }
      const registryNotice=appRuleScope?editorNotice('unavailable','Blueprint- und Regelhinweise nicht mehr bestätigt',
        'Aktuelle Zuordnung für diese Hinweise nicht bestätigt. Bestehende Regelkarten bleiben als gelesener Bestand sichtbar.',
        control=>{if(ruleScopeCurrent())leaveEditor(control,()=>{
          if(control.isConnected&&!registryNotice.hidden&&ruleScopeCurrent())
            this.showNativeRules(anchor,requestedHelper,returnRule,{habitusReview,handover,routeReturn,section});
        });}):null;
      if(registryNotice)registryNotice.hidden=ruleRegistryReady&&!ruleRegistryWithdrawn;
      const searchSlot=document.createElement('div');this.shadowRoot.append(searchSlot);
      const blueprintNotes=new Map();let blueprintMatches=null,feedbackPanel=null,feedbackSync=null;
      const blueprintPath=path=>typeof path==='string'&&path.length<=240&&path.endsWith('.yaml')&&
        path.split('/').length<=8&&path.split('/').every(part=>part.match(/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,63}$/)?.[0]===part)?path:null;
      // Same authorized topology snapshot: a reference, not a file read,
      // execution proof or claim that two automation instances are equal.
      const blueprintDoc=this.ownerDocument;
      let blueprintClosed=false;
      const blueprintCurrent=()=>!blueprintClosed&&departureAuthority()&&this.rulesAnchor===anchor&&
        this.ha.user?.is_admin===true&&sameRegistry(anchor,ownerMarker)&&
        (!appRuleScope||ruleRegistryReady&&!ruleRegistryWithdrawn&&ruleRegistryTicket!==null&&ruleScopeCurrent());
      const currentRuleIdentity=(id,entry)=>{
        const state=stateMarker(id,this.ha.states);
        return !!entry?.nativeId&&state?.id===entry.nativeId&&sameRegistry(id,entry.registry);
      };
      const clearBlueprints=()=>{
        if(blueprintClosed)return;blueprintClosed=true;operationRead?.clear();withdrawRuleRegistry();
        if(registryNotice?.isConnected&&seq===this.seq&&this.rulesAnchor===anchor&&this.nativeSection===section&&
           this.ha.user?.id===actor&&this.ha.connection===connection)registryNotice.hidden=false;
        for(const entry of blueprintNotes.values()){entry.note.replaceChildren();entry.note.hidden=true;}
        feedbackPanel?.replaceChildren();if(feedbackPanel)feedbackPanel.hidden=true;feedbackSync=null;
        blueprintNotes.clear();blueprintDoc.removeEventListener('visibilitychange',syncBlueprints);
        connection?.removeEventListener?.('disconnected',clearBlueprints);
        if(this.ruleBlueprints?.clear===clearBlueprints)this.ruleBlueprints=null;
      };
      const syncBlueprints=()=>{
        if(!blueprintCurrent()){clearBlueprints();return;}
        const counts=new Map();
        for(const [id,entry] of blueprintNotes){
          if(!currentRuleIdentity(id,entry)){entry.path=null;entry.nativeId=null;}
          if(entry.path&&(!blueprintMatches||blueprintMatches.has(id)))counts.set(entry.path,(counts.get(entry.path)??0)+1);
        }
        for(const entry of blueprintNotes.values()){
          const count=counts.get(entry.path)??0;
          const text=entry.path?'Geladener Blueprint-Verweis (Momentaufnahme): '+entry.path+' · '+count+
            (count===1?' passende Regelkarte dieser Zone':' passende Regelkarten dieser Zone')+' mit gleichem Verweis.':
            'Blueprint-Herkunft nicht bestätigt.';
          if(entry.note.textContent!==text)entry.note.textContent=text;
        }
        feedbackSync?.();
      };
      if(topology.kind==='available'&&topology.rules.length<=64&&blueprintCurrent()){
        if(appRuleScope){ruleRegistryCommitted=true;withdrawCommitted=clearBlueprints;}
        this.ruleBlueprints={clear:clearBlueprints,sync:syncBlueprints};
        blueprintDoc.addEventListener('visibilitychange',syncBlueprints);
        connection?.addEventListener?.('disconnected',clearBlueprints);
      }else blueprintClosed=true;
      const searchTerms=new Map();
      const remember=(id,...parts)=>{
        const terms=searchTerms.get(id)||[];
        searchTerms.set(id,terms.concat(parts));
      };
      const names={state:'Zustand',numeric_state:'Grenzwert',time:'Uhrzeit',time_pattern:'Zeitintervall',sun:'Sonnenstand',
        event:'Ereignis',device:'Geräteauslöser',template:'Vorlage',webhook:'Webhook',calendar:'Kalender',
        tag:'Tag',zone:'Zone',homeassistant:'Home Assistant'};
      const entityName=id=>this.ha.states?.[id]?.attributes?.friendly_name||id.split('.').at(-1).replaceAll('_',' ');
      const ruleNode=(id,name)=>{
        if(rules.has(id))return rules.get(id);
        const box=document.createElement('section');box.className='zone-rule-card';this.shadowRoot.append(box);
        const headline=mountHeading('div','',box);headline.className='ps-rule-head';
        mountHeading('h3',name,headline);rules.set(id,box);remember(id,name,id);return box;
      };
      for(const rule of topology.rules??[]){
        const node=ruleNode(rule.entity,rule.name);
        if(/^automation\.[a-z0-9_]+$/.test(rule.entity)){
          const badge=mountHeading('span','',node.firstElementChild);
          badge.className='ps-rule-enabled';badge.dataset.psRuleEnabled='';
          badge.title='Aktivierung in Home Assistant, keine Aussage über einen Regellauf.';
          badge.syncState=states=>{
            const sample=states?.[rule.entity],attrs=sample?.attributes;
            const trusted=!this.offline&&!attrs?.restored&&!attrs?.assumed_state;
            const state=trusted&&(sample?.state==='on'||sample?.state==='off')?sample.state:'unknown';
            if(state===badge.dataset.state)return;
            badge.dataset.state=state;
            badge.textContent=state==='on'?'In HA eingeschaltet':state==='off'?'In HA ausgeschaltet':'HA-Status unbekannt';
          };
          badge.syncState(this.ha.states);
          if(operationRead?.text(rule)){const operation=mountHeading('p','',node);operation.dataset.psRuleOperation='';operation.className='ps-rule-blueprint';operationRead.mount(rule,operation);}
          if(!blueprintClosed&&topology.rules.filter(row=>row?.entity===rule.entity).length===1){
            const note=mountHeading('p','',node);note.dataset.psRuleBlueprint='';note.className='ps-rule-blueprint';
            const prior=blueprintBefore.get(rule.entity),now=stateMarker(rule.entity,this.ha.states);
            // The returned existing editor identity must match both snapshots.
            // A read-only row without this identity is displayed as unknown.
            const bound=prior&&now&&prior.state.signature===now.signature&&prior.state.id===rule.editor_id&&
              now.id===rule.editor_id&&sameRegistry(rule.entity,prior.registry);
            blueprintNotes.set(rule.entity,{note,path:bound?blueprintPath(rule.blueprint_reference):null,
              nativeId:bound?now.id:null,registry:prior?.registry});
          }
        }
        const chain=document.createElement('ol');chain.className='zone-rule-chain';chain.setAttribute('aria-label','Ablauf: '+rule.name);
        const block=(label,items,kind)=>{
          const item=document.createElement('li');item.className='zone-chain-'+kind;chain.append(item);
          mountHeading('strong',label,item);
          const content=document.createElement('ul');item.append(content);
          for(const text of items)mountHeading('li',text,content);
        };
        const sources=(rule.sources??[]).map(row=>(names[row.kind]||'Anderer Auslöser')+
          (row.entity?' · '+entityName(row.entity):''));
        block('Auslöser',sources.length?sources:['Nicht aufgelöst'],'input');
        block('Regel',[rule.name+
          (rule.steps?.length?' · '+rule.steps.length+' konfigurierte Schritte':'')],'rule');
        const targets=(rule.targets??[]).map(entityName);
        remember(rule.entity,...sources,...targets);
        block('Direkte Ziele',targets.length?targets:['Keine konkreten Ziele belegt'],'output');
        if(rule.incomplete)mountHeading('p','Weitere Verbindungen sind nicht vollständig aufgelöst.',node);
        node.append(chain);
        if(/^automation\.[a-z0-9_]{1,128}$/.test(rule.entity)){
          const jump=mountHeading('button','Regel im Brain ansehen',node);jump.type='button';jump.className='zone-rule-brain-link';
          jump.onclick=()=>leaveEditor(jump,()=>this.showNativeBrain(anchor,null,{rule:rule.entity}));
        }
        const id=rule.editor_id,ha=this.ha;
        if(typeof ha.openModernRuleEditor==='function'&&ha.user?.is_admin===true&&ha.panelContract?.legacy!==true&&
           /^automation[.][a-z0-9_]{1,128}$/.test(rule.entity)&&typeof id==='string'&&
           /^[A-Za-z0-9_-]{1,128}$/.test(id)&&id.toLowerCase()!=='new'&&ha.states?.[rule.entity]?.attributes?.id===id){
          const original=mountHeading('button','Original im HA-Automationseditor öffnen',node);
          original.type='button';original.className='zone-rule-brain-link';
          const status=mountHeading('p','',node);status.hidden=true;status.setAttribute('role','status');
          const current=()=>seq===this.seq&&this.rulesAnchor===anchor&&!this.offline&&original.isConnected&&
            this.ha===ha&&this.ha.user?.id===actor&&this.ha.connection===connection;
          original.onclick=async()=>{
            if(!current()||original.disabled)return;
            original.disabled=true;status.hidden=false;status.textContent='Originalregel wird geprüft …';
            try{
              const opened=await ha.openModernRuleEditor({anchor,entity:rule.entity,id,isCurrent:current});
              if(current())status.textContent=opened==='opened'?'HA-Automationseditor in einem neuen Tab geöffnet.':opened==='blocked'?
                'Der Browser hat den neuen Tab blockiert.':'Diese Originalregel ist nicht mehr eindeutig bestätigt.';
            }catch{if(current())status.textContent='Diese Originalregel ist nicht mehr eindeutig bestätigt.';}
            finally{if(current()){original.disabled=false;original.focus({preventScroll:true});}}
          };
        }
        this.mountRuleStopReview(anchor,rule,node,seq);
        this.mountNativeYamlLink(anchor,rule,node,seq);
      }
      if(data.afterrun_cap_locations===true&&this.ha.panelContract?.legacy!==true&&this.ha.user?.is_admin===true&&topology.kind==='available'){
        const current=()=>seq===this.seq&&this.rulesAnchor===anchor&&!this.offline&&this.ha.user?.id===actor&&
          this.ha.connection===connection&&this.ha.user?.is_admin===true;
        void Promise.all([this.call('afterrun_cap_locations',{anchor}),import('./afterrun-review-v1.js')])
          .then(([payload,module])=>{
            if(!current()||payload?.anchor!==anchor||!Array.isArray(payload.locations)||payload.locations.length>12)return;
            const mounted=new Set();
            for(const scope of payload.locations){
              if(scope?.anchor!==anchor||!rules.has(scope.rule)||mounted.has(scope.rule)||
                scope.path!=='action/0/choose/6/sequence/0'||!/^input_number\.[a-z0-9_]{1,128}$/.test(scope.helper)||
                !Number.isInteger(scope.maximum)||scope.maximum<1||scope.maximum>120||
                payload.locations.filter(row=>row?.rule===scope.rule).length!==1)continue;
              mounted.add(scope.rule);
              const minuteValue=states=>{
                const state=states?.[scope.helper],attr=state?.attributes;
                if(state?.entity_id!==scope.helper||attr?.unit_of_measurement!=='min'||attr.restored||attr.assumed_state||
                   typeof state.state!=='string'||!/^\d+(?:[.]0+)?$/.test(state.state))return null;
                const value=Number(state.state),{min,max,step}=attr;
                return [value,min,max,step].every(Number.isSafeInteger)&&step===1&&min>=1&&max<=120&&min<max&&
                  min<=value&&value<=max&&value>=1&&value<=120&&(value-min)%step===0?value:null;
              };
              const initial=minuteValue(this.ha.states);
              const slot=mountHeading('div','',rules.get(scope.rule));
              slot.dataset.psNearbyCap='';
              const panel=module.mountProgressiveCapComparison(slot,{
                anchor,rule:scope.rule,helper:scope.helper,path:scope.path,
                currentMinutes:initial===scope.maximum?initial:null,
                currentRange:this.ha.states?.[scope.helper]?.attributes,
                isCurrent:()=>current()&&slot.isConnected,
                readComparison:req=>current()&&minuteValue(this.ha.states)!==null?this.call('afterrun_cap_comparison',req):null,
                openOriginal:(entity,origin)=>{
                  const value=minuteValue(this.ha.states),sample=this.ha.states?.[entity];
                  const stillCurrent=()=>current()&&origin.isConnected&&entity===scope.helper&&
                    value!==null&&this.ha.states?.[entity]===sample;
                  if(!stillCurrent())return 'unavailable';
                  if(typeof this.ha.openModernCapOriginal!=='function'){
                    return this.openNativeEntity(entity,origin)?'native':'unavailable';
                  }
                  return this.ha.openModernCapOriginal({entity,isCurrent:stillCurrent,verify:async()=>{
                    const fresh=await this.call('afterrun_cap_locations',{anchor});
                    if(!stillCurrent()||fresh?.anchor!==anchor||!Array.isArray(fresh.locations)||fresh.locations.length>12)return false;
                    const exact=fresh.locations.filter(row=>row?.rule===scope.rule);
                    return exact.length===1&&exact[0].anchor===anchor&&exact[0].helper===entity&&
                      exact[0].path===scope.path&&exact[0].maximum===value;
                  }});
                },
              });
              if(panel)slot.syncCap=states=>{
                if(!current())return;
                panel.updateCurrentMinutes(minuteValue(states),states?.[scope.helper]?.attributes);
              };
            }
          }).catch(()=>{});
      }
      const requestedControls=[];
      let exactLux=false,exactPercent=false;
      if(requestedHelper?.expectedLux||requestedHelper?.expectedPercent){
        const want=requestedHelper.expectedLux??requestedHelper.expectedPercent,target=want.kind==='percent_trigger';
        try{
          const ui=await import('./brain-v7.js');if(seq!==this.seq||this.offline)return;
          const matching=topology.rules.filter(rule=>rule?.entity===requestedHelper.rule);
          const exact=matching.length===1?(target?ui.brainPercentTriggerBindings(matching[0],data.rule_parameters):
            ui.brainLuxConditionBindings(matching[0],data.rule_parameters)).find(row=>row.helper===requestedHelper.entity):null;
          const sample=this.ha.states?.[requestedHelper.entity],attrs=sample?.attributes;
          const proven=!!exact&&(target?['helper','path','percent','configRevision','bindingRevision']:
            ['helper','path','sensor','bound','lx','configRevision','bindingRevision']).every(key=>exact[key]===want[key])&&
            !!actor&&this.ha.user?.id===actor&&this.ha.connection===connection&&connection?.connected===true&&
            this.ha.user?.is_admin===true&&sample?.entity_id===exact.helper&&attrs?.unit_of_measurement===(target?'%':'lx')&&!attrs.restored&&!attrs.assumed_state&&(!target||attrs.editable===true)&&
            typeof sample.state==='string'&&/^\d+(?:\.0+)?$/.test(sample.state)&&Number(sample.state)===(target?exact.percent:exact.lx);
          if(target)exactPercent=proven;else exactLux=proven;
        }catch{/* stale/unsupported stays closed */}
      }
      const legacyRows=requestedHelper?.legacy===true?
        (data.rule_parameters??[]).filter(row=>row.rule===requestedHelper.rule):[];
      const legacyBound=legacyRows.length===1&&legacyRows[0].kind==null&&legacyRows[0].step_paths==null&&
        legacyRows[0].entity===requestedHelper?.entity&&rules.has(requestedHelper?.rule)&&
        this.ha.states?.[requestedHelper.entity]?.attributes?.unit_of_measurement==='min';
      const exactGraphHelper=requestedHelper?.expectedMinutes===undefined||(
        topology.rules.filter(rule=>rule?.entity===requestedHelper.rule).length===1&&
        topology.rules.find(rule=>rule.entity===requestedHelper.rule)?.steps?.filter(step=>step.path===requestedHelper.path).length===1&&
        (data.rule_parameters??[]).filter(row=>row.rule===requestedHelper.rule&&row.kind==='afterrun_minutes'&&
          row.step_paths?.includes(requestedHelper.path)).length===1&&
        Number(this.ha.states?.[requestedHelper.entity]?.state)===requestedHelper.expectedMinutes);
      for(const row of data.rule_parameters??[]){
        const node=ruleNode(row.rule,row.rule_name),group=document.createElement('details');
        mountHeading('summary',row.name,group);node.append(group);
        remember(row.rule,row.name,row.entity);
        if(exactGraphHelper&&requestedHelper?.source==='brain'&&requestedHelper.entity===row.entity&&requestedHelper.rule===row.rule&&
            ((exactPercent&&row.kind==='percent_trigger')||(exactLux&&row.kind==='lux_condition')||(!requestedHelper.expectedLux&&!requestedHelper.expectedPercent&&row.kind==='afterrun_minutes'&&row.step_paths?.includes(requestedHelper.path))||
             (legacyBound&&row===legacyRows[0])))requestedControls.push(group);
        let comparison=null,mountGeneration=0;
        group.ontoggle=()=>{
          const generation=++mountGeneration;
          if(!group.open){
            comparison?.dispose();comparison=null;group.querySelector('ps-zone-action')?.remove();return;
          }
          if(!group.isConnected||this.offline||group.querySelector('ps-zone-action'))return;
          const control=document.createElement('ps-zone-action');
          control.embedded={anchor,entity:row.entity};control.hass=this.ha;group.append(control);
          const actor=this.ha.user?.id,connection=this.ha.connection;
          const supported=['action/0/choose/0/sequence/0','action/1/then/0'];
          const path=requestedHelper?.entity===row.entity&&requestedHelper?.rule===row.rule&&
            row.step_paths?.includes(requestedHelper.path)&&supported.includes(requestedHelper.path)?requestedHelper.path:
            supported.find(id=>row.step_paths?.includes(id));
          const active=()=>generation===mountGeneration&&group.open&&group.isConnected&&seq===this.seq&&
            !this.offline&&this.ha.user?.id===actor&&this.ha.connection===connection&&connection?.connected!==false&&this.ha.user?.is_admin===true;
          if(this.ha.panelContract?.legacy===true&&row.kind==null&&row.step_paths==null&&
             typeof actor==='string'&&this.ha.user?.is_admin===true&&/^automation[.][a-z0-9_]{1,128}$/.test(row.rule)&&
             /^input_number[.][a-z0-9_]{1,128}$/.test(row.entity)&&
             this.ha.states?.[row.entity]?.attributes?.unit_of_measurement==='min'){
            comparison=this.mountLegacyReturnGapComparison(group,{anchor,rule:row.rule,helper:row.entity,isCurrent:active});return;
          }
          if(row.kind!=='afterrun_minutes'||!path||!actor||this.ha.user?.is_admin!==true||
             !Number.isInteger(row.minutes)||row.minutes<5||row.minutes>30)return;
          void (async()=>{
            try{
              const ui=await import('./afterrun-review-v1.js');
              if(!active())return;
              const preview=ui.mountAfterrunEditorComparison(group,{anchor,rule:row.rule,helper:row.entity,path,
                minutes:row.minutes,scope:()=>data.rule_parameters,isCurrent:active,
                readBasis:()=>active()?this.afterrunHelperBasis(row.entity,row.minutes):null,
                readReview:req=>active()?this.call('afterrun_review',req):null,
              });
              let trial,guardReview;
              comparison={dispose(){preview.dispose();trial?.dispose();guardReview?.dispose();}};
              trial=ui.mountAfterrunTrial(group,{anchor,rule:row.rule,helper:row.entity,path,
                isCurrent:()=>active()&&connection?.connected===true,
                readBasis:()=>active()&&connection?.connected===true?this.afterrunHelperBasis(row.entity):null,
                readTrial:req=>active()&&connection?.connected===true?this.call('afterrun_trial',req):null,
              });
              const guards=await import('./afterrun-guard-review-v1.js');
              if(active())guardReview=guards.mountAfterrunGuardReview(group,{anchor,rule:row.rule,helper:row.entity,path,
                isCurrent:active,labelFor:entity=>this.ha.states?.[entity]?.attributes?.friendly_name,
                request:req=>active()?this.call('afterrun_guard_review',req):null,
              });
            }catch{/* Original editor remains available. */}
          })();
        };
      }
      if(!(data.rule_parameters?.length||data.dashboard_parameters?.some(row=>row.rule)))
        mountHeading('p','Keine bestehenden Grenzwert-Helfer sind einer Automation eindeutig zugeordnet.');
      const unconfirmed=[];
      for(const row of data.dashboard_parameters??[]){
        if(row.editable){
          const detail=this.mountDashboardThreshold(anchor,row,row.rule?ruleNode(row.rule,row.rule_name):
            ruleNode('existing-unmapped','Weitere vorhandene Helfer'),seq);
          if(row.rule)remember(row.rule,row.name,row.entity);
          if(requestedHelper?.source!=='brain'&&requestedHelper?.entity===row.entity&&requestedHelper.rule===(row.rule??null))
            requestedControls.push(detail);
        }else unconfirmed.push(row);
      }
      const searchable=[...rules].filter(([id])=>id!=='existing-unmapped');
      if(searchable.length>4){
        searchSlot.className='zone-rule-search';
        const label=document.createElement('label'),input=document.createElement('input'),status=document.createElement('p'),
          actions=document.createElement('div'),clear=document.createElement('button');
        label.textContent='Automationen dieser Zone filtern';
        input.type='search';input.autocomplete='off';input.maxLength=96;input.placeholder='Name, Auslöser, Ziel oder Helfer';
        const queryMemory=this.ruleFilterQueries??=new Map();
        input.value=queryMemory.get(anchor)??'';
        let linkedRule=topology.rules.some(row=>row.entity===returnRule)?returnRule:requestedHelper?.rule??null;
        clear.type='button';clear.textContent='Automationsfilter zurücksetzen';
        actions.className='ps-rule-search-actions';actions.append(status,clear);
        label.append(input);searchSlot.append(label,actions);
        status.setAttribute('role','status');
        const normalized=text=>this.workspaceSearchKey(text);
        const haystacks=new Map(searchable.map(([id])=>[id,normalized(searchTerms.get(id).join(' '))]));
        const draftBadges=new Map();
        const render=()=>{
          const terms=normalized(input.value).trim().split(/\s+/).filter(Boolean);
          let found=0,drafts=0,linkedOutsideFilter=false;blueprintMatches=new Set();
          for(const [id,card] of searchable){
            const matches=terms.every(term=>haystacks.get(id).includes(term));
            const keepDraft=!matches&&card.hasAttribute('data-rule-draft');
            const keepLink=!matches&&id===linkedRule;
            linkedOutsideFilter||=keepLink;
            const hide=!matches&&!keepDraft&&!keepLink;
            if(hide&&card.contains(this.shadowRoot.activeElement))input.focus({preventScroll:true});
            if(card.hidden!==hide)card.hidden=hide;
            if(matches){found++;blueprintMatches.add(id);}
            if(keepDraft){
              drafts++;
              if(!draftBadges.has(id)){
                const badge=document.createElement('p');badge.className='ps-rule-filter-draft';
                badge.textContent='Ungespeicherter Entwurf · außerhalb des Filters';
                card.querySelector('h3')?.after(badge);draftBadges.set(id,badge);
              }
            }else if(draftBadges.has(id)){
              draftBadges.get(id).remove();draftBadges.delete(id);
            }
          }
          const detail=found?found+' von '+searchable.length+' Automationen passen.':'Keine passende Automation.';
          const kept=drafts===1?' Ein ungespeicherter Entwurf bleibt sichtbar.':
            drafts?' '+drafts+' ungespeicherte Entwürfe bleiben sichtbar.':'';
          const linked=linkedOutsideFilter?' Die verlinkte Automation bleibt sichtbar.':'';
          const message=detail+kept+linked+(terms.length&&sceneIds.size?' Szenen werden nicht gefiltert.':'');
          if(status.textContent!==message)status.textContent=message;
          clear.hidden=!input.value;
          if(!blueprintClosed)syncBlueprints();
        };
        for(const [,card] of searchable)card.refreshRuleFilter=render;
        const update=()=>{
          linkedRule=null;queryMemory.delete(anchor);
          if(input.value.trim()){
            queryMemory.set(anchor,input.value.slice(0,96));
            if(queryMemory.size>64)queryMemory.delete(queryMemory.keys().next().value);
          }
          render();
        };
        input.addEventListener('input',update);
        clear.onclick=()=>{input.value='';update();input.focus();};
        render();
      }
      // One read-only review of the loaded, enabled literal subset in this
      // zone. Reuse the exact current rule identities and card navigation.
      if(!blueprintClosed){
        feedbackPanel=mountHeading('section','');feedbackPanel.dataset.psRuleFeedback='';feedbackPanel.className='ps-feedback-review';
        feedbackPanel.setAttribute('aria-label','Mögliche konfigurierte Regel-Rückkopplung');rulesTitle.after(feedbackPanel);
        mountHeading('h3','Mögliche konfigurierte Regel-Rückkopplung',feedbackPanel);
        mountHeading('p','Momentaufnahme geladener eingeschalteter Regeln. Direkte Ziele und gleichlautende Auslöser können sich verknüpfen; Bedingungen, zeitlicher Ablauf, erneute Zustandsänderung und Gerätewirkung sind nicht bestätigt. Keine Aktivierung oder Sperre.',feedbackPanel);
        const status=mountHeading('p','',feedbackPanel),list=mountHeading('ol','',feedbackPanel);
        const report=topology.feedback;
        const ruleCurrent=id=>currentRuleIdentity(id,blueprintNotes.get(id))&&this.ha.states?.[id]?.state==='on';
        const nodeCurrent=(id,prior)=>sameFeedbackLeaf(id,prior);
        const validEdge=edge=>edge&&Object.keys(edge).length===6&&
          /^automation[.][a-z0-9_]{1,128}$/.test(edge.from_rule??'')&&/^automation[.][a-z0-9_]{1,128}$/.test(edge.to_rule??'')&&
          /^(?:light|switch)[.][a-z0-9_]{1,128}$/.test(edge.entity??'')&&['on','off'].includes(edge.to)&&
          /^action\/(?:[0-9]|[1-9][0-9]|[1-4][0-9]{2}|50[0-9]|51[0-1])$/.test(edge.action_path??'')&&
          Number.isInteger(edge.trigger_index)&&edge.trigger_index>=0&&edge.trigger_index<64;
        const picks=[];
        const formatOK=report?.schema==='pilotsuite/configured-feedback/1'&&report.anchor===anchor&&
          report.coverage==='loaded_enabled_direct_subset'&&typeof report.incomplete==='boolean'&&typeof report.truncated==='boolean'&&
          Number.isInteger(report.reviewed_rules)&&report.reviewed_rules>=0&&report.reviewed_rules<=64&&
          Array.isArray(report.cycles)&&report.cycles.length<=12;
        let partial=!formatOK;
        if(formatOK)for(const cycle of report.cycles){
          const edges=cycle?.edges;
          if(!Array.isArray(edges)||edges.length<1||edges.length>4||!edges.every(validEdge)||
             typeof cycle.opposing_states!=='boolean'||new Set(edges.map(edge=>edge.from_rule)).size!==edges.length||
             edges.some((edge,index)=>edge.to_rule!==edges[(index+1)%edges.length].from_rule)) {partial=true;continue;}
          const states=new Map();
          for(const edge of edges){const values=states.get(edge.entity)??new Set();values.add(edge.to);states.set(edge.entity,values);}
          if(cycle.opposing_states!==[...states.values()].some(values=>values.size===2)||edges.some(edge=>
             !ruleCurrent(edge.from_rule)||!ruleCurrent(edge.to_rule)||!nodeCurrent(edge.entity,feedbackBefore.get(edge.entity)))){partial=true;continue;}
          const item=mountHeading('li','',list);item.className='ps-rule-blueprint';
          const title=cycle.opposing_states?'Gegengerichtete Zustände in der Kette möglich.':'Erneuter Zustandswechsel nicht belegt; gleichlautende Befehle können wirkungslos bleiben.';
          mountHeading('strong',title,item);
          const sequence=mountHeading('ul','',item),buttons=[];
          const leaves=new Map(edges.map(edge=>[edge.entity,feedbackBefore.get(edge.entity)]));
          const live=()=>blueprintCurrent()&&item.isConnected&&edges.every(edge=>ruleCurrent(edge.from_rule)&&ruleCurrent(edge.to_rule)&&nodeCurrent(edge.entity,leaves.get(edge.entity)));
          for(const edge of edges){
            const row=mountHeading('li','',sequence);const label=id=>topology.rules.find(rule=>rule.entity===id)?.name||id;
            const targetState=edge.to==='on'?'Ein':'Aus';
            mountHeading('p',label(edge.from_rule)+' ('+edge.from_rule+') · konfigurierter Befehl: '+edge.entity+' → '+targetState+
              ' · Auslöser: '+label(edge.to_rule)+' ('+edge.to_rule+') '+targetState,row);
            const jump=mountHeading('button','Zur Regelkarte: '+label(edge.to_rule),row);jump.type='button';buttons.push([jump,edge.to_rule]);
            jump.onclick=()=>{const card=rules.get(edge.to_rule);if(live()&&jump.isConnected&&card?.isConnected&&!card.hidden){
              card.tabIndex=-1;card.focus({preventScroll:true});card.scrollIntoView({block:'start'});}};
          }
          picks.push({item,live,buttons});
        }
        feedbackSync=()=>{
          for(const pick of picks){
            if(!pick.live()){if(pick.item.isConnected){pick.item.remove();partial=true;}continue;}
            for(const [button,id] of pick.buttons)button.hidden=rules.get(id)?.hidden!==false;
          }
          const shown=picks.filter(pick=>pick.item.isConnected).length;
          const message=!formatOK?'Regel-Rückkopplung nicht bestätigt.':shown?shown+' mögliche konfigurierte Kette(n) in dieser Zone.':
            'Keine mögliche Kette im geprüften direkten Ausschnitt bestätigt.';
          const caution=formatOK&&(partial||report.incomplete||report.truncated)?' Ausschnitt unvollständig; dynamische, indirekte oder weitere Regeln nicht abschließend geprüft.':'';
          if(status.textContent!==message+caution)status.textContent=message+caution;
        };
      }
      blueprintBefore.clear();feedbackBefore.clear();
      if(!blueprintClosed)syncBlueprints();
      if(requestedHelper){
        const fromBrain=requestedHelper.source==='brain';
        const backToSettings=mountHeading('button',requestedHelper.fromMini?'Zurück zur Habitus-Zone':fromBrain?'Zurück zur Regel im Brain':'Zurück zu den Zoneneinstellungen');
        backToSettings.type='button';
        backToSettings.onclick=()=>leaveEditor(backToSettings,()=>requestedHelper.fromMini?
          this.showWorkspace({focus:true}):fromBrain?
          this.showNativeBrain(anchor,null,{rule:requestedHelper.rule,returnContext:{
            path:requestedHelper.path,helper:requestedHelper.entity,camera:requestedHelper.camera,legacy:requestedHelper.legacy,lux:requestedHelper.expectedLux,percent:requestedHelper.expectedPercent
          }}):this.showNativeSettings(anchor));
        if(requestedControls.length===1){
          const detail=requestedControls[0],summary=detail.querySelector('summary');
          // Keep the single guarded return in the selected rule, before the
          // focused helper and its asynchronously rendered comparison controls.
          if(fromBrain)detail.before(backToSettings);
          if(!requestedHelper.legacy)detail.open=true;
          summary.focus({preventScroll:true});summary.scrollIntoView({block:'center'});
        }else mountHeading('p','Die Zuordnung des gewählten Helfers ist nicht mehr eindeutig bestätigt.');
      }
      if(unconfirmed.length){
        const pane=document.createElement('details');this.shadowRoot.append(pane);
        mountHeading('summary','Vorhandene Einstellungen aus dem Habitus-Dashboard',pane);
        mountHeading('p','Nur lesbar: Die zugehörige Automation oder Schreibberechtigung ist nicht eindeutig bestätigt.',pane);
        const dl=document.createElement('dl');pane.append(dl);
        for(const row of unconfirmed){
          mountHeading('dt',row.name,dl);
          mountHeading('dd',row.value==='on'?'Ein':row.value==='off'?'Aus':
            new Intl.NumberFormat('de-DE',{maximumFractionDigits:3}).format(row.value)+(row.unit?' '+row.unit:''),dl);
        }
      }
      if(returnRule){
        const confirmed=topology.rules.some(row=>row.entity===returnRule);
        const heading=confirmed?rules.get(returnRule)?.querySelector('h3'):null;
        if(!heading&&topology.kind==='available')
          mountHeading('p','Die im Brain gewählte Regel ist hier nicht mehr bestätigt.');
        if(!requestedControls.length&&loadingFocus&&this.ownerDocument.activeElement===loadingFocus){
          const target=heading??rulesTitle;
          target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'start',inline:'nearest'});
        }
      }
    }catch{
      if(seq!==this.seq||this.offline)return;
      this.showZoneReadFailure(title,anchor,()=>this.showNativeRules(anchor,requestedHelper,returnRule,{section}),
        'Andere Zone wählen',()=>this.showNativeRules(null,null,null,{section}));
      if(section!=='rules')this.mountSceneRecoveryStatus(anchor,seq,actor,connection);
    }finally{if(this.pendingDepartureScope===departureScope)this.pendingDepartureScope=null;if(departureScope&&!departureScope.taken())departureScope.dispose();feedbackPending?.clear();if(seq!==this.seq||this.offline)operationRead?.clear();if(!ruleRegistryCommitted)stopRuleRegistry();habitusPreviewScope?.finish();}
  }
  mountSceneRecoveryStatus(anchor,seq,actor,connection){
    // Native HA already distributes display registry and state snapshots to
    // this panel. These are navigation hints only, never scope or authority.
    // The existing catalog independently proves exact owner and durable scope.
    if(this.dataset?.pilotAppShell==='true'||(anchor!==null&&!/^binary_sensor\.[a-z0-9_]{1,248}$/.test(anchor??''))||
       !actor||this.ha.user?.is_admin!==true||this.ha.user.id!==actor||this.ha.connection!==connection)return;
    const doc=this.ownerDocument,part=doc.createElement('section'),read=doc.createElement('button'),
      status=doc.createElement('p'),slot=doc.createElement('div');
    read.type='button';read.textContent='Gespeicherten Szenen-Bearbeitungsstatus prüfen';
    status.setAttribute('role','status');
    const selectable=id=>{
      if(!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(id??''))return false;
      const registry=this.ha?.entities,state=this.ha?.states;
      const row=Object.hasOwn(registry??{},id)?registry[id]:null,sample=Object.hasOwn(state??{},id)?state[id]:null;
      return row?.entity_id===id&&!row.hidden&&!row.hidden_by&&!row.disabled_by&&
        Array.isArray(row.labels)&&row.labels.includes('habitus_zone')&&sample?.entity_id===id&&
        ['occupancy','presence'].includes(sample.attributes?.device_class);
    };
    let choice=null;
    if(anchor===null){
      const label=doc.createElement('label'),note=doc.createElement('p');
      note.textContent='Vorhandene Home-Assistant-Zonen zur Auswahl. Ob ein gespeicherter Bearbeitungsstatus lesbar ist, wird erst bei der Prüfung bestätigt.';
      label.textContent='Habitus-Zone für Statusprüfung ';
      choice=doc.createElement('select');const placeholder=doc.createElement('option');
      placeholder.value='';placeholder.textContent='Zone wählen';choice.append(placeholder);
      const ids=Object.keys(this.ha.entities??{}).filter(selectable);
      // Do not truncate an oversized or ambiguous candidate inventory.
      if(ids.length>128||!ids.length)return;
      for(const id of ids.sort()){
        const option=doc.createElement('option'),name=this.ha.states[id]?.attributes?.friendly_name;
        option.value=id;option.textContent=typeof name==='string'&&name.trim()&&name.length<=120?name+' ('+id+')':id;
        choice.append(option);
      }
      label.append(choice);part.append(note,label);read.disabled=true;
    }
    const selected=()=>anchor??choice?.value;
    const selectionFresh=id=>anchor!==null?id===anchor:id===selected()&&selectable(id);
    part.append(read,status,slot);this.shadowRoot.append(part);
    let stopped=false,generation=0,pending=false;
    const current=()=>!stopped&&seq===this.seq&&part.isConnected&&!this.offline&&!doc.hidden&&
      this.rulesAnchor===anchor&&connection?.connected===true&&this.ha.connection===connection&&
      this.ha.user?.id===actor&&this.ha.user?.is_admin===true;
    const invalidate=()=>{generation++;read.disabled=stopped||pending||!selectionFresh(selected());slot.replaceChildren();status.textContent='Nicht aktuell. Erneut prüfen.';};
    if(choice)choice.onchange=invalidate;
    const visibility=()=>{if(doc.hidden)invalidate();else if(current())read.disabled=pending||!selectionFresh(selected());};
    const disconnected=()=>{stopped=true;invalidate();read.disabled=true;};
    this.disposeSceneRecoveryStatus=()=>{stopped=true;invalidate();doc.removeEventListener('visibilitychange',visibility);
      connection?.removeEventListener?.('disconnected',disconnected);};
    doc.addEventListener('visibilitychange',visibility);connection?.addEventListener?.('disconnected',disconnected);
    read.onclick=async()=>{
      const zone=selected();
      if(!current()||pending||!selectionFresh(zone))return;
      const request=++generation,valid=()=>current()&&request===generation&&selectionFresh(zone);
      pending=true;read.disabled=true;slot.replaceChildren();status.textContent='Gespeicherter Stand wird gelesen …';
      try{
        const module=await import('/pilotsuite-single-action/managed_scene_catalog.js');if(!valid())return;
        const payload=await this.call('managed_scene_catalog',{anchor:zone});if(!valid())return;
        if(payload?.status!=='recovery_required'||!module.mountManagedSceneCatalog(slot,{payload,anchor:zone,actor}))
          throw Error('unconfirmed');
        status.textContent='Nur gelesen. Keine Szene gestartet, keine Sperre aufgehoben.';
      }catch{if(valid())status.textContent='Kein gesicherter Bearbeitungsstatus für diese Zone verfügbar.';}
      finally{
        pending=false;
        if(current()){
          read.disabled=!selectionFresh(selected());
          if(request===generation&&!selectionFresh(zone))invalidate();
        }
      }
    };
  }
  mountNativeYamlLink(anchor,rule,node,seq){
    const id=rule.editor_id;
    if(!this.ha.user?.is_admin||typeof id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(id))return;
    const advanced=document.createElement('details'),summary=document.createElement('summary'),status=document.createElement('p');
    summary.textContent='Erweitert: YAML';status.setAttribute('role','status');
    advanced.className='zone-yaml-mode';
    advanced.append(summary);node.append(advanced,status);
    let request=0;
    const owner=this.ha.user?.id, hostHistory=!!this.nativeZoneHistoryWindow();
    if(hostHistory&&this.nativeDraftActor!==owner){
      this.nativeDraftActor=owner;this.nativeHistoryDrafts=new Map();
    }
    const key=JSON.stringify([anchor,rule.entity,id]);
    const drafts=hostHistory?this.nativeHistoryDrafts:null;
    if(drafts?.has(key))advanced.open=true;
    advanced.ontoggle=async()=>{
      const generation=++request;
      node.dataset.ruleMode=advanced.open?'yaml':'blocks';
      if(!advanced.open)return;
      if(advanced.querySelector('textarea'))return;
      status.replaceChildren();
      const valid=()=>request===generation&&seq===this.seq&&advanced.open&&advanced.isConnected&&!this.offline;
      if(!valid())return;
      status.textContent='Lade exakt diese Originalregel …';
      const scope={anchor,entity:rule.entity};
      try{
        const data=await this.call('automation_yaml',{...scope,operation:'read'});
        if(!valid())return;
        if(typeof data.yaml!=='string'||typeof data.revision!=='string')throw Error('Originalregel nicht verfügbar.');
        let revision=data.revision, draftBase=revision, savedYaml=data.yaml, canReturn=false;
        const field=document.createElement('textarea'),label=document.createElement('label');
        const preview=document.createElement('pre'),check=document.createElement('button'),save=document.createElement('button');
        const reload=document.createElement('button'),blocks=document.createElement('button'),discard=document.createElement('button');
        const draftStatus=document.createElement('p');draftStatus.setAttribute('role','status');draftStatus.hidden=true;
        draftStatus.className='ps-rule-draft-status';
        blocks.type='button';blocks.hidden=true;blocks.textContent='Zurück zur aktualisierten Blockansicht';
        label.textContent='YAML der Originalregel: '+rule.name;
        field.rows=12;field.maxLength=48000;field.spellcheck=false;field.value=savedYaml;label.append(field);
        field.style.cssText='display:block;width:100%;box-sizing:border-box;font:14px/1.5 monospace;padding:.55rem;resize:vertical';
        preview.hidden=true;preview.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:24rem;overflow:auto';
        check.type=save.type=reload.type=discard.type='button';
        check.textContent='YAML prüfen';save.textContent='Geprüfte Regel speichern';reload.textContent='Originalregel neu laden';
        discard.textContent='Entwurf verwerfen und Originalregel neu laden';
        save.hidden=reload.hidden=discard.hidden=true;
        const mounted=()=>seq===this.seq&&advanced.isConnected&&!this.offline;
        const own=()=>mounted()&&advanced.open;
        let draftGeneration=0,saving=false,reloading=false;
        const dirty=()=>field.value!==savedYaml;
        if(drafts)node.keepNativeHistoryDraft=()=>{
          if(mounted()&&dirty()&&this.ha.user?.id===owner)drafts.set(key,{yaml:field.value,revision:draftBase});
        };
        const sync=()=>{
          const hasDraft=dirty();
          node.toggleAttribute('data-rule-saving',saving);
          blocks.hidden=!canReturn||hasDraft||saving||reloading||!reload.hidden;
          draftStatus.hidden=!hasDraft;
          draftStatus.textContent=hasDraft?'Ungespeicherter YAML-Entwurf. Beim Zuklappen bleibt er erhalten.':'';
          if(node.hasAttribute('data-rule-draft')!==hasDraft){
            node.toggleAttribute('data-rule-draft',hasDraft);
            node.refreshRuleFilter?.();
          }
        };
        blocks.onclick=()=>{if(mounted()&&!blocks.hidden&&!dirty())this.showNativeRules(anchor);};
        const clear=()=>{draftGeneration++;preview.hidden=true;preview.textContent='';save.hidden=true;save.onclick=null;discard.hidden=true;sync();};
        field.oninput=()=>{clear();check.disabled=false;status.textContent=reload.hidden?
          (dirty()?'YAML erneut prüfen, bevor die Änderung gespeichert werden kann.':'Keine ungespeicherten Änderungen.'):
          'Bitte zuerst die aktuelle Originalregel neu laden.';};
        advanced.addEventListener('toggle',()=>{if(!advanced.open&&!saving){clear();check.disabled=false;}});
        status.textContent='Nur diese Originalregel. Erst prüfen, dann speichern.';
        advanced.append(label,check,save,reload,discard,preview);node.append(status,draftStatus,blocks);
        const returned=drafts?.get(key);
        if(returned){
          drafts.delete(key);
          field.value=returned.yaml;draftBase=returned.revision;
          if(dirty()&&returned.revision!==revision){
            reload.hidden=false;
            status.textContent='Die Originalregel ist inzwischen geändert. Dein Entwurf bleibt sichtbar, kann aber nicht gespeichert werden.';
          }else if(dirty())status.textContent='YAML-Entwurf wieder geöffnet. Prüfe ihn vor dem Speichern erneut.';
          sync();
        }
        const loadOriginal=async()=>{
          if(!own()||saving||reloading)return;
          clear();reloading=true;sync();
          field.disabled=check.disabled=reload.disabled=true;
          status.textContent='Aktuelle Originalregel wird geladen …';
          try{
            const again=await this.call('automation_yaml',{...scope,operation:'read'});
            if(!mounted())return;
            if(typeof again.yaml!=='string'||typeof again.revision!=='string')throw Error('Originalregel nicht verfügbar.');
            field.value=savedYaml=again.yaml;draftBase=revision=again.revision;reload.hidden=true;canReturn=true;
            status.textContent='Aktuelle Originalregel geladen.';
          }catch{if(mounted())status.textContent='Originalregel konnte nicht neu geladen werden. Der Entwurf bleibt erhalten.';}
          finally{reloading=false;if(mounted()){field.disabled=check.disabled=reload.disabled=false;sync();}}
        };
        reload.onclick=()=>{
          if(!own()||saving||reloading)return;
          if(!dirty()){void loadOriginal();return;}
          discard.hidden=!discard.hidden;
          if(!discard.hidden)discard.focus();
        };
        discard.onclick=()=>{if(!discard.hidden)void loadOriginal();};
        check.onclick=async()=>{
          if(!own()||check.disabled||!reload.hidden)return;
          clear();const generation=draftGeneration;
          const usable=()=>own()&&generation===draftGeneration;
          check.disabled=true;status.textContent='YAML und Automationsstruktur werden geprüft …';
          try{
            const result=await this.call('automation_yaml',{...scope,operation:'preview',revision,yaml:field.value});
            if(!usable())return;
            preview.textContent=result.diff;preview.hidden=false;save.hidden=false;
            status.textContent='Geprüft. Änderung kontrollieren und innerhalb einer Minute bestätigen.';
            save.onclick=async()=>{
              if(!usable()||save.hidden||saving)return;
              saving=true;save.hidden=true;field.disabled=true;check.disabled=true;sync();
              status.textContent='Originalregel wird gespeichert …';
              try{
                const reply=await this.call('automation_yaml',{...scope,operation:'save',proof:result.proof});
                if(!mounted())return;
                if(!['saved_reloaded','saved_reload_unconfirmed'].includes(reply.status)||
                    typeof reply.yaml!=='string'||typeof reply.revision!=='string')throw Error('Speicherung nicht bestätigt.');
                field.value=savedYaml=reply.yaml;draftBase=revision=reply.revision;canReturn=reply.status==='saved_reloaded';clear();
                status.textContent=!canReturn?'Originalregel gespeichert. Neuladen nicht bestätigt.':
                  'Originalregel gespeichert, zurückgelesen und neu geladen.';
              }catch(err){
                if(mounted()){status.textContent=err.message||'Speicherung nicht bestätigt. Kein automatischer Neuversuch.';reload.hidden=false;}
              }finally{saving=false;if(mounted()){field.disabled=false;check.disabled=false;sync();}}
            };
          }catch(err){
            if(usable()){status.textContent=err.message||'YAML ungültig. Nichts wurde gespeichert.';reload.hidden=err.code!=='changed';sync();}
          }finally{if(usable())check.disabled=false;}
        };
      }catch{if(valid())status.textContent='Die Originalregel ist hier nicht bearbeitbar. Es wird keine Kopie angelegt.';}
    };
  }
  mountDashboardThreshold(anchor,row,section,seq){
    const detail=document.createElement('details'),title=document.createElement('summary'),body=document.createElement('div');
    const outcome=document.createElement('p'),readStatus=document.createElement('p'),reload=document.createElement('button');
    outcome.setAttribute('role','status');readStatus.setAttribute('role','status');
    reload.type='button';reload.textContent='Helfer neu lesen';reload.hidden=true;
    title.textContent=row.name;detail.append(title,outcome,readStatus,body,reload);section.append(detail);
    const scope={anchor,entity:row.entity};
    const mounted=()=>seq===this.seq&&detail.isConnected&&!this.offline;
    let load=0,saving=false;
    const read=async()=>{
      if(!mounted()||!detail.open||saving)return;
      const generation=++load,valid=()=>generation===load&&mounted()&&detail.open;
      reload.hidden=true;body.replaceChildren();readStatus.textContent='Helfer und betroffene Regeln werden gelesen …';
      try{
        const data=await this.call('dashboard_threshold',scope);
        if(!valid())return;
        if(data.rule!==(row.rule??null)||typeof data.impact!=='string'||
            ![data.min,data.max,data.step,data.value].every(Number.isFinite))throw Error('scope');
        readStatus.textContent='';
        const toggle=data.unit==='switch';
        const label=document.createElement('label'),input=document.createElement(toggle?'select':'input'),note=document.createElement('p');
        const prepare=document.createElement('button'),receipt=document.createElement('p');
        label.textContent=toggle?'Zustand für '+row.name+' ':'Wert für '+row.name+' in '+data.unit+' ';
        if(toggle){
          input.add(new Option('Aus','0'));input.add(new Option('Ein','1'));input.value=String(data.value);
        }else Object.assign(input,{type:'number',min:data.min,max:data.max,step:data.step,value:data.value,required:true});
        label.append(input);
        const consumers=(data.consumers??[]).map(item=>item.name);
        const zones=[...new Set((data.consumers??[]).map(item=>item.zone_name).filter(Boolean))];
        const pretty=value=>toggle?(value===1?'Ein':'Aus'):String(value);
        note.textContent=(consumers.length?'Betroffene Regeln: '+consumers.join(', ')+'. ':'')+
          (data.impact_incomplete?'Auswirkungen auf weitere Regeln sind nicht vollständig belegt. ':
            (data.consumers??[]).some(item=>item.kind.includes('change_trigger'))?
            'Mindestens eine Regel kann sofort reagieren. ':'Diese Regeln lesen den Wert bei ihrer nächsten passenden Auswertung. ')+
          'Gespeichert wird nur dieser Helfer.';

        receipt.setAttribute('role','status');prepare.type='button';prepare.textContent='Änderung prüfen';
        body.append(label,note);
        if(zones.length){
          const scopeText=document.createElement('p');scopeText.textContent='Betroffene Habitus-Zonen: '+zones.join(', ')+'.';body.append(scopeText);
        }
        body.append(prepare,receipt);
        prepare.onclick=async()=>{
          const wanted=toggle?Number(input.value):input.valueAsNumber;
          if(!valid()||prepare.disabled||!input.reportValidity()||wanted===data.value)return;
          outcome.textContent='';prepare.disabled=true;input.disabled=true;
          try{
            const preview=await this.call('dashboard_threshold',{...scope,reported:data.reported,impact:data.impact,value:wanted});
            if(!valid())return;
            const ok=document.createElement('button'),back=document.createElement('button');
            ok.type=back.type='button';ok.textContent='Wert speichern';back.textContent='Abbrechen';
            receipt.textContent=pretty(data.value)+' → '+pretty(wanted)+(toggle?'':' '+data.unit)+
              (consumers.length?' · '+consumers.join(', '):'')+
              (zones.length?' · Zonen: '+zones.join(', '):'')+
              (data.impact_incomplete?' · Auswirkung nicht vollständig belegt.':'');
            body.append(ok,back);
            const expires=Date.now()+10000;
            const close=()=>{clearTimeout(timer);ok.remove();back.remove();};
            const expire=()=>{
              if(!valid()||!ok.isConnected)return;
              close();receipt.textContent='Vorschau abgelaufen. Lies den Helfer neu, um die Änderung erneut zu prüfen.';
              reload.hidden=false;
            };
            const timer=setTimeout(expire,10000);
            back.onclick=()=>{close();prepare.disabled=false;input.disabled=false;receipt.textContent='Nicht geändert.';};
            ok.onclick=async()=>{
              if(!valid()||!ok.isConnected||saving)return;
              if(Date.now()>=expires){expire();return;}
              close();saving=true;receipt.textContent='';outcome.textContent='Wert wird gespeichert …';
              try{
                const result=await this.call('dashboard_threshold',{...scope,proof:preview.proof});
                if(mounted())outcome.textContent=result?.status==='read_back'?
                  'Gespeichert und aus Home Assistant bestätigt: '+pretty(result.value)+(toggle?'':' '+result.unit)+'. Regel unverändert.':
                  'Wert nicht bestätigt. Kein automatischer Neuversuch.';
              }catch(error){if(mounted())outcome.textContent=error?.code==='changed'?
                'Wert, Rechte oder betroffene Regeln haben sich geändert. Nichts gespeichert.':
                'Wert nicht bestätigt. Kein automatischer Neuversuch.';}
              finally{
                saving=false;
                if(mounted()&&detail.open){
                  if(valid())reload.hidden=false;
                  else void read();
                }
              }
            };
          }catch(error){if(valid()){
            receipt.textContent=error?.code==='changed'?
              'Wert oder betroffene Regeln haben sich geändert. Nichts gespeichert.':
              'Vorschau nicht bestätigt. Nichts gespeichert.';
            reload.hidden=false;
          }}
        };
      }catch{if(valid()){
        readStatus.textContent='Regler ist nicht eindeutig bestätigt und bleibt nur lesbar.';
        reload.hidden=false;
      }}
    };
    reload.onclick=()=>void read();
    detail.ontoggle=()=>{
      if(!detail.open){load++;body.replaceChildren();readStatus.textContent='';reload.hidden=true;return;}
      if(!saving)void read();
    };
    return detail;
  }
  async showNativeBrain(preselect=null,requestedRun=null,requestedDetail=null,{routeSelection=null}={}){
    this.brainHistoryRequest=requestedDetail?{anchor:preselect,...requestedDetail}:null;
    this.brainResume=preselect?{anchor:preselect,...(this.nativeHistoryRule(requestedDetail?.rule)?
      {rule:requestedDetail.rule}:this.nativeHistorySensor(requestedDetail)??{})}:null;
    this.setNativeWorkspaceView('brain',preselect,requestedDetail);const seq=++this.seq,basis=this.nativeZoneJumpBasis();
    this.draw('3D-Brain','Habituszonen werden gelesen …');
    try{
      const [data,ui]=await Promise.all([this.call('workspace',{}),import('./brain-v7.js')]);
      if(this.seq!==seq||this.offline)return;
      if(!Array.isArray(data?.zones))throw Error('workspace');
      if(!data.zones.length){
        this.setNativeZoneMenuRows([],basis);
        this.draw('3D-Brain','Für diese Ansicht sind keine Habituszonen bestätigt.')(
          'Zonenübersicht neu lesen',()=>this.showNativeBrain());
        return;
      }
      const inAppShell=this.dataset.pilotAppShell==='true';
      this.draw('3D-Brain',inAppShell?'':'Gesamtübersicht, Zonen und Regelzweige in derselben Karte.',{shellHeading:inAppShell});
      const host=document.createElement('div');this.shadowRoot.append(host);
      let drillRequest=0, followZone=null, selectHistoricalZone=null, pauseObservation=null, pauseSelectedObservation=null,timerScope=null,operationLease=null;
      const clearOperation=()=>{operationLease?.clear();operationLease=null;};
      let historicalGeneration=0,historicalSelection=false;
      let startupConsumed=false,startupGeneration=0;
      const nativeActor=this.ha.user?.id,nativeConnection=this.ha.connection,nativeAdmin=this.ha.user?.is_admin,
        nativeLegacy=this.ha.panelContract?.legacy===true;
      const runAuthority=()=>seq===this.seq&&host.isConnected&&!this.offline&&!document.hidden&&!!nativeActor&&
        this.ha.user?.id===nativeActor&&nativeAdmin===true&&this.ha.user?.is_admin===true&&
        this.ha.connection===nativeConnection&&nativeConnection?.connected!==false&&(this.ha.panelContract?.legacy===true)===nativeLegacy;
      const pathAuthority=()=>runAuthority()&&!nativeLegacy;
      const overviewAnchors=data.zones.map(row=>row.anchor);
      const overviewCapable=data.overview_active_paths_ready===true&&!preselect&&!requestedDetail&&!requestedRun&&
        !routeSelection&&overviewAnchors.length<=13&&new Set(overviewAnchors).size===overviewAnchors.length&&
        overviewAnchors.every(key=>typeof key==='string'&&/^binary_sensor\.[a-z0-9_]+$/.test(key));
      const overviewWindow=15000;
      let overviewGeneration=0,overviewLease=0,overviewSnapshot=null,overviewExpiry=null,
        overviewRenewal=null,overviewWatch=null,overviewReady=false,overviewInvalidated=false;
      const clearOverviewProof=()=>{
        clearTimeout(overviewExpiry);overviewExpiry=null;overviewSnapshot=null;
        if(overviewCapable)brain.showOverviewActivePaths(null);
      };
      const clearOverviewPaths=(terminal=false)=>{
        if(terminal)overviewInvalidated=true;
        overviewGeneration++;clearTimeout(overviewRenewal);overviewRenewal=null;clearOverviewProof();
        overviewReady=false;const old=overviewWatch;overviewWatch=null;old?.stop();
      };
      const overviewCurrent=()=>overviewCapable&&!overviewInvalidated&&pathAuthority()&&
        nativeConnection?.connected===true&&this.brainResume===null;
      const refreshOverviewPaths=states=>{
        if(!overviewSnapshot)return;
        const elapsed=performance.now(),wall=Date.now();
        if(!overviewCurrent()||!overviewReady||elapsed>=overviewLease){clearOverviewProof();return;}
        const counts=new Map();
        let expiry=overviewLease;
        for(const row of overviewSnapshot){
          if(row.status==='unverified'){counts.set(row.anchor,null);continue;}
          const active=row.paths.filter(path=>{
            if(path.invalid)return false;
            const timer=states?.[path.timer],output=states?.[path.output],due=Date.parse(path.finishes_at);
            const domain=path.output.split('.')[0];
            const proof={...path,[domain]:path.output,[domain+'_updated']:path.output_updated,[domain+'_context']:path.output_context};
            if(timer?.state!=='active'||output?.state!=='on'||timer.attributes?.restored||timer.attributes?.assumed_state||
                output.attributes?.restored||output.attributes?.assumed_state||Date.parse(timer.attributes?.finishes_at)!==due||
                due<=wall||elapsed>=path.localDeadline||this.currentBrainActivePaths([proof],states).length!==1){path.invalid=true;return false;}
            path.localDeadline=Math.min(path.localDeadline,elapsed+Math.max(0,due-wall));
            expiry=Math.min(expiry,path.localDeadline);return true;
          });
          counts.set(row.anchor,active.length||(!row.paths.length?0:null));
        }
        brain.showOverviewActivePaths(counts);
        clearTimeout(overviewExpiry);
        overviewExpiry=setTimeout(()=>refreshOverviewPaths(this.ha.states),Math.max(0,expiry-performance.now()));
      };
      const scheduleOverview=delay=>{
        clearTimeout(overviewRenewal);
        if(overviewCurrent()&&overviewReady)overviewRenewal=setTimeout(()=>{
          overviewRenewal=null;void hydrateOverviewPaths();
        },Math.max(0,delay));
      };
      const hydrateOverviewPaths=async()=>{
        if(!overviewCurrent()||!overviewReady)return;
        clearOverviewProof();
        const elapsed=performance.now();
        let lane=psBrainOverviewFlights.get(nativeConnection);
        if(!lane){lane={pending:null,nextAllowed:0};psBrainOverviewFlights.set(nativeConnection,lane);}
        if(lane.pending||elapsed<lane.nextAllowed){
          scheduleOverview(lane.pending?overviewWindow:lane.nextAllowed-elapsed);return;
        }
        const generation=overviewGeneration,started=performance.now(),wallStarted=Date.now();
        const flight={};lane.pending=flight;lane.nextAllowed=started+overviewWindow;
        const release=()=>{
          nativeConnection.removeEventListener?.('disconnected',release);
          if(lane.pending===flight)lane.pending=null;
        };
        nativeConnection.addEventListener?.('disconnected',release,{once:true});
        scheduleOverview(overviewWindow);
        try{
          // Do not race the generic 13-second UI timeout: the physical HA request
          // retains this connection's single-flight slot until settlement/disconnect.
          const report=await this.ha.callWS({type:'pilotsuite_single_action/brain_overview_active_paths',anchors:overviewAnchors});
          if(generation!==overviewGeneration||!overviewCurrent()||!overviewReady||performance.now()>=started+overviewWindow)return;
          if(report?.schema!=='pilotsuite/overview-active-paths/1'||!Array.isArray(report.zones)||
              report.zones.length!==overviewAnchors.length)return;
          const seen=new Set(),pairs=new Set();
          let total=0;
          const rows=[];
          for(const row of report.zones){
            if(!row||!overviewAnchors.includes(row.anchor)||seen.has(row.anchor)||
                !['observed','unverified'].includes(row.status)||!Array.isArray(row.paths)||
                (row.status==='unverified'&&row.paths.length)||(total+=row.paths.length)>64)return;
            seen.add(row.anchor);
            const paths=[];
            for(const path of row.paths){
              if(!path||!/^timer\.[a-z0-9_]+$/.test(path.timer)||!/^(light|switch)\.[a-z0-9_]+$/.test(path.output)||
                  typeof path.timer_context!=='string'||!path.timer_context||path.timer_context!==path.output_context||
                  ![path.timer_updated,path.output_updated,path.finishes_at].every(value=>typeof value==='string'&&Number.isFinite(Date.parse(value))))return;
              const key=path.timer+'|'+path.output;if(pairs.has(key))return;pairs.add(key);
              const due=Date.parse(path.finishes_at);
              paths.push({...path,invalid:false,localDeadline:Math.min(started+overviewWindow,
                started+Math.max(0,due-wallStarted),performance.now()+Math.max(0,due-Date.now()))});
            }
            rows.push({anchor:row.anchor,status:row.status,paths});
          }
          overviewLease=started+overviewWindow;overviewSnapshot=rows;refreshOverviewPaths(this.ha.states);
        }catch{/* Unknown is distinct from a verified empty response. */}
        finally{release();}
      };
      const startOverviewPaths=()=>{
        if(!overviewCurrent()||overviewWatch)return;
        clearOverviewProof();
        const generation=overviewGeneration;
        // Reuse the existing authenticated registry-event transport, never an entity query.
        const adapter=this.scopedCameraAdapter(()=>false,()=>overviewCurrent()?generation:null);
        const watch=adapter.watch(()=>clearOverviewPaths(true));overviewWatch=watch;
        void watch.ready.then(ok=>{
          if(watch!==overviewWatch||generation!==overviewGeneration||!overviewCurrent())return;
          if(ok!==true){clearOverviewPaths(true);return;}
          overviewReady=true;void hydrateOverviewPaths();
        },()=>{if(watch===overviewWatch)clearOverviewPaths(true);});
      };
      const snapshots=new Map();
      const readSnapshot=anchor=>{
        if(snapshots.has(anchor))return snapshots.get(anchor);
        const pending=this.workspaceBrainSnapshot(anchor).finally(()=>{
          if(snapshots.get(anchor)===pending)snapshots.delete(anchor);
        });
        snapshots.set(anchor,pending);return pending;
      };
      const hydrateActivePaths=async(anchor,current)=>{
        if(startupConsumed||!current()||!pathAuthority()||timerScope?.anchor!==anchor||!timerScope.timers.length)return;
        startupConsumed=true;
        const generation=++startupGeneration;
        try{
          const snapshot=await readSnapshot(anchor);
          if(generation!==startupGeneration||!current()||!pathAuthority()||snapshot.activePaths===null)return;
          brain.showActivePaths(anchor,this.currentBrainActivePaths(snapshot.activePaths,this.ha.states),{
            snapshotHadPaths:!!snapshot.activePaths.length,startup:true,
          });
        }catch{/* No access to a current scoped snapshot. Explicit reads remain available. */}
      };
      let nativeOriginalScope=null,ruleComparisonScope=null,cameraScope=null,mediaScope=null,sceneSearchScope=null,sceneSearchEpoch=0;
      let sensorImpactScope=null,motionZoneAuthority=null;
      const mediaCurrent=()=>seq===this.seq&&host.isConnected&&!this.offline&&!!nativeActor&&
        this.ha.user?.id===nativeActor&&this.ha.user?.is_admin===nativeAdmin&&this.ha.connection===nativeConnection&&nativeConnection?.connected===true;
      let originalScope=null,originalPending=false,originalDrill=null;
      const closeEntityDetails=(restore=false)=>this.closeAppEntityDetails(restore);
      const validOriginal=scope=>!!scope&&scope=== (inAppShell?originalScope:nativeOriginalScope)&&scope.current();
      const helperEntity=entity=>/^(input_boolean|input_number)\.[a-z0-9_]{1,128}$/.test(entity??'');
      const helperAvailable=(scope,entity)=>!nativeLegacy&&this.ha.panelContract?.legacy!==true&&validOriginal(scope)&&
        !!scope.helpers?.get(entity)&&this.brainHelperStateCurrent(entity);
      const helperOriginCurrent=origin=>!!origin?.isConnected&&!origin.closest('[hidden]')&&
        origin.getAttribute('aria-hidden')!=='true'&&origin.getClientRects().length>0;
      const canEntityDetails=entity=>inAppShell&&typeof this.ha.verifyBrainDetails==='function'&&
        validOriginal(originalScope)&&(helperEntity(entity)?helperAvailable(originalScope,entity):
          originalScope.entities.has(entity)&&!/^camera\./.test(entity));
      const openEntityDetails=(entity,origin,presentation=null)=>{
        const scope=originalScope;
        if(!canEntityDetails(entity)||!scope)return;
        const helper=helperEntity(entity),identity=helper?scope.helpers.get(entity):null;
        if(helper&&!helperOriginCurrent(origin))return;
        this.openAppEntityDetails({anchor:scope.anchor,entity,origin,status:originalStatus,originalHelper:helper,presentation,
          current:()=>scope===originalScope&&seq===this.seq&&host.isConnected&&canEntityDetails(entity)&&(!helper||helperOriginCurrent(origin)),
          verify:req=>this.ha.verifyBrainDetails({...req,...(helper?{helperIdentity:identity}:{})})});
      };
      const openDirectNativeHelper=(entity,origin)=>{
        const scope=nativeOriginalScope,identity=scope?.helpers?.get(entity),button=origin;
        const current=()=>helperAvailable(scope,entity)&&!!identity&&host.isConnected&&helperOriginCurrent(button)&&this.seq===seq;
        if(originalPending||!current())return;
        originalPending=true;originalStatus.hidden=false;originalStatus.textContent='Original wird geprüft …';
        void (async()=>{
          try{
            const fresh=await this.call('workspace',{anchor:scope.anchor,include_device_scope:true});
            if(!current())return;
            const admitted=this.brainDirectHelperIdentity(fresh,scope.anchor,entity);
            originalStatus.textContent=admitted?.registry_id===identity.registry_id&&admitted.label_id===identity.label_id&&admitted.owner_registry_id===identity.owner_registry_id&&this.openNativeEntity(entity,button)?
              'Original-Helfer geöffnet.':'Dieses Original ist in der aktuellen Zone nicht bestätigt.';
          }catch{if(current())originalStatus.textContent='Dieses Original ist in der aktuellen Zone nicht bestätigt.';}
          finally{originalPending=false;}
        })();
      };
      const offMapScope=()=>inAppShell?originalScope:nativeOriginalScope;
      const availableOffMapOriginal=(deviceId,entity)=>{
        const scope=offMapScope();
        if(nativeLegacy||this.ha.panelContract?.legacy===true||!validOriginal(scope)||nativeConnection?.connected!==true||
           inAppShell&&typeof this.ha.verifyBrainDetails!=='function'||!this.brainDeviceOriginalStateCurrent(entity))return null;
        return this.brainDeviceOriginalIdentity(scope.projection,scope.anchor,deviceId,entity);
      };
      const openOffMapOriginal=(deviceId,entity,origin,rowCurrent)=>{
        const scope=offMapScope(),identity=availableOffMapOriginal(deviceId,entity);
        const current=()=>scope===offMapScope()&&!!identity&&validOriginal(scope)&&nativeConnection?.connected===true&&
          this.ha.panelContract?.legacy!==true&&helperOriginCurrent(origin)&&rowCurrent?.()===true&&this.brainDeviceOriginalStateCurrent(entity);
        if(originalPending||!current())return;
        if(inAppShell){
          this.openAppEntityDetails({anchor:scope.anchor,entity,origin,status:originalStatus,current,originalOnly:true,
            verify:req=>this.ha.verifyBrainDetails({...req,deviceIdentity:identity})});return;
        }
        originalPending=true;originalStatus.hidden=false;originalStatus.textContent='Original wird geprüft …';
        void (async()=>{
          try{
            const fresh=await this.call('workspace',{anchor:scope.anchor,include_device_scope:true});
            if(!current())return;
            const admitted=this.brainDeviceOriginalIdentity(fresh,scope.anchor,deviceId,entity);
            originalStatus.textContent=admitted&&['registry_id','owner_registry_id','device_id','label_id'].every(key=>admitted[key]===identity[key])&&this.openNativeEntity(entity,origin)?
              'Home-Assistant-Original geöffnet.':'Dieses Original ist in der aktuellen Zone nicht bestätigt.';
          }catch{if(current())originalStatus.textContent='Dieses Original ist in der aktuellen Zone nicht bestätigt.';}
          finally{originalPending=false;}
        })();
      };
      const originalStatus=document.createElement('p');
      originalStatus.hidden=true;originalStatus.setAttribute('role','status');
      const historicalStatus=document.createElement('p'),retryDrill=document.createElement('button');
      historicalStatus.className='brain-historical-selection';historicalStatus.setAttribute('role','status');
      historicalStatus.hidden=true;retryDrill.type='button';retryDrill.textContent='Zone im Brain neu lesen';retryDrill.hidden=true;
      const setHistoricalStatus=text=>{historicalStatus.hidden=!text;historicalStatus.textContent=text;};
      const pinCapable=data.historical_pin_supported===true&&!nativeLegacy&&nativeAdmin===true;
      const pinButton=document.createElement('button'),pinStatus=document.createElement('p');
      pinButton.type='button';pinButton.textContent='Spur festhalten';pinButton.hidden=true;
      pinStatus.className='brain-historical-pin-status';pinStatus.setAttribute('role','status');pinStatus.hidden=true;
      let pinOffer=null,pinAttempt=null;
      const pinMessage=text=>{pinStatus.textContent=text;pinStatus.hidden=!text;};
      const stopPin=(message='',dismiss=false)=>{
        const attempt=pinAttempt;pinAttempt=null;
        if(attempt){clearTimeout(attempt.expiry);attempt.cancelReady?.();attempt.watch?.stop?.();}
        if(dismiss)pinOffer=null;
        pinButton.textContent='Spur festhalten';pinButton.disabled=false;pinButton.hidden=!pinOffer;
        pinMessage(message);
      };
      const pinOfferCurrent=offer=>!!offer&&offer===pinOffer&&pinCapable&&runAuthority()&&nativeConnection?.connected===true&&
        offer.scope===originalDrill&&offer.camera===cameraScope&&offer.current()&&
        brain.historicalSelectionCurrent(offer.anchor,offer.row);
      const pinStateMarker=sample=>sample?.entity_id&&typeof sample.attributes?.id==='string'&&sample.attributes.id&&
        (sample.state==='on'||sample.state==='off')&&['restored','assumed_state'].every(key=>!Object.hasOwn(sample.attributes,key)||sample.attributes[key]===false)?
          JSON.stringify([sample.entity_id,sample.attributes.id,sample.state,sample.last_changed,sample.last_updated]):null;
      const pinCurrent=attempt=>pinAttempt===attempt&&pinOfferCurrent(attempt.offer)&&
        performance.now()-attempt.started<15000&&this.ha.entities===attempt.registry&&
        this.ha.states?.[attempt.offer.row.rule]===attempt.sample&&pinStateMarker(attempt.sample)===attempt.marker;
      const checkPin=()=>{
        if(pinOffer&&!pinOfferCurrent(pinOffer)){stopPin('',true);return;}
        if(pinAttempt&&!pinCurrent(pinAttempt))stopPin('Spur nicht mehr bestätigt.');
      };
      pinButton.onclick=()=>{
        if(pinAttempt){stopPin('Spur gelöst.');return;}
        const offer=pinOffer;if(!pinOfferCurrent(offer))return;
        const sample=this.ha.states?.[offer.row.rule],marker=pinStateMarker(sample);
        if(!marker||sample.entity_id!==offer.row.rule){pinMessage('Festhalten nicht verfügbar. Der historische Beleg bleibt sichtbar.');return;}
        let nonce;try{nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');}
        catch{pinMessage('Festhalten nicht verfügbar. Der historische Beleg bleibt sichtbar.');return;}
        const attempt={offer,sample,marker,nonce,registry:this.ha.entities,started:performance.now(),watch:null,expiry:null,cancelReady:null};pinAttempt=attempt;
        attempt.expiry=setTimeout(()=>{if(pinAttempt===attempt)stopPin('Spur abgelaufen.');},15000);
        pinButton.textContent='Spur lösen';pinMessage('Regelrevision und Benachrichtigung werden geprüft …');
        void (async()=>{
          try{
            const invalidate=()=>{if(pinAttempt===attempt){stopPin('Spur nicht mehr bestätigt.');invalidateHistoricalSelection();}};
            const watch=brainCameraAdapter.watchHistoricalPin(offer.anchor,offer.row.rule,attempt.nonce,invalidate);attempt.watch=watch;
            if(pinAttempt!==attempt){watch.stop();return;}
            const ready=await new Promise(resolve=>{
              const timeout=setTimeout(()=>resolve(false),2500);
              attempt.cancelReady=()=>{clearTimeout(timeout);resolve(false);};
              Promise.resolve(watch.ready).then(ok=>{clearTimeout(timeout);resolve(ok===true);},()=>{clearTimeout(timeout);resolve(false);});
            });
            attempt.cancelReady=null;
            if(!pinCurrent(attempt))return;
            if(!ready){stopPin('Festhalten nicht verfügbar. Der historische Beleg bleibt sichtbar.');return;}
            const {anchor,row}=offer;
            const [graph,snapshot]=await Promise.all([
              this.call('brain_topology',{anchor,historical_pin_rule:row.rule,historical_pin_nonce:attempt.nonce}),
              this.workspaceBrainSnapshot(anchor,{historicalPinRule:row.rule,historicalPinNonce:attempt.nonce})]);
            if(!pinCurrent(attempt))return;
            const matches=snapshot.runs.filter(candidate=>this.sameWorkspaceRun(candidate,row));
            const rules=Array.isArray(graph?.rules)?graph.rules.filter(rule=>rule?.entity===row.rule):[];
            const witness=matches.length===1&&rules.length===1&&JSON.stringify(matches[0].resolved_targets)===JSON.stringify(row.resolved_targets)?matches[0].historical_pin_revision:null;
            const {historical_pin_revision:_pin,...checkedRule}=rules[0]??{};
            if(JSON.stringify(checkedRule)!==offer.ruleShape||typeof witness!=='string'||!/^[a-f0-9]{64}$/.test(witness)||rules[0].historical_pin_revision!==witness||
               !Array.isArray(rules[0].steps)||rules[0].steps.filter(step=>step?.path===row.action_path).length!==1){
              stopPin('Dieser Laufbeleg passt nicht eindeutig zur jetzt gelesenen Regelrevision.');return;
            }
            const date=new Date(row.started).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'medium'});
            pinMessage('Spur festgehalten · Laufbeginn '+date+' · Momentaufnahme der geprüften Regelrevision, keine Live-Aktivität. Bei beobachteter Änderung oder spätestens nach 15 Sekunden gelöst.');
          }catch{if(pinAttempt===attempt)stopPin('Festhalten nicht verfügbar. Der historische Beleg bleibt sichtbar.');}
          finally{if(pinAttempt===attempt&&!pinCurrent(attempt))stopPin('Spur nicht mehr bestätigt.');}
        })();
      };
      const invalidateHistoricalSelection=()=>{
        stopPin('',true);
        historicalGeneration++;
        if(!historicalSelection)return;
        historicalSelection=false;brain.clearRun();
        setHistoricalStatus('Historischer Beleg nicht mehr aktuell. Bitte erneut prüfen.');
      };
      const allowRead=(anchor,wanted,detail)=>{
        retryDrill.hidden=false;retryDrill.onclick=()=>void drill(anchor,wanted,null,detail);
      };
      const stopDrillRegistry=ticket=>{if(!ticket)return;const stop=ticket.stopRegistry;ticket.stopRegistry=null;ticket.registryReady=false;ticket.registryCurrent=null;stop?.();};
      const invalidateOriginal=()=>{
        const prior=originalDrill;clearOperation();stopDrillRegistry(prior);originalDrill=null;nativeOriginalScope=null;originalScope=null;mediaScope=null;sensorImpactScope=null;closeEntityDetails();
        if(prior){
          // A registry/authority loss also retires the exact selected timer
          // wake and its live observer. A separate deliberate read of another
          // zone is not owned by this drill and remains independent.
          if(timerScope?.ticket===prior)timerScope=null;
          if(pauseSelectedObservation?.(prior.anchor))snapshots.delete(prior.anchor);
        }
        // The visible diagnostic belongs to the same selected drill, not
        // merely its action buttons. Withdraw it on the existing authority
        // invalidation path even if no HA state event follows.
        for(const impact of host.querySelectorAll('[data-ps-sensor-failure-impact]'))impact.syncImpact?.();
        originalStatus.hidden=true;originalStatus.textContent='';
        if(prior&&seq===this.seq&&host.isConnected&&!this.offline)allowRead(prior.anchor,null,prior.detail);
      };
      const drill=async (anchor,wanted=null,observing=null,detail=null)=>{
        stopPin('',true);clearOperation();clearOverviewPaths();stopDrillRegistry(originalDrill);
          closeEntityDetails();this.sceneAftercheckFlow?.clear();originalScope=null;nativeOriginalScope=null;ruleComparisonScope=null;cameraScope=null;mediaScope=null;sceneSearchScope=null;originalStatus.hidden=true;originalStatus.textContent='';
          sensorImpactScope=null;motionZoneAuthority=null;
          // Even a same-anchor replacement cannot reuse the old timer ticket.
          timerScope=null;timerFeed?.(this.ha.states);
          const request=++drillRequest,sceneEpoch=sceneSearchEpoch,authority=this.brainOriginalAuthority(seq);
          const originalTicket={anchor,detail,current:authority,registryReady:false,stopRegistry:null};originalDrill=originalTicket;
          if(inAppShell)brain.updateSensors(this.ha.states);
          historicalSelection=!!wanted&&!observing;
          const authorityGeneration=this.historyScopeGeneration??0,registryGeneration=this.nativeZoneMenuRegistry??0,
            evidenceGeneration=historicalGeneration;
          const originalCurrent=()=>request===drillRequest&&originalDrill===originalTicket&&authority()&&seq===this.seq&&host.isConnected&&!this.offline;
          const current=()=>originalCurrent()&&(!observing||observing.current())&&
            (!wanted||runAuthority()&&authorityGeneration===(this.historyScopeGeneration??0)&&
              registryGeneration===(this.nativeZoneMenuRegistry??0)&&evidenceGeneration===historicalGeneration);
          if(!current())return;
          const operationRead=operationLease=!wanted&&nativeAdmin===true?psRuleOperationRead(this,anchor,originalCurrent,{app:inAppShell,watchCurrent:()=>!inAppShell||originalTicket.registryReady===true&&originalTicket.registryCurrent?.()===true}):null;
          retryDrill.hidden=true;retryDrill.onclick=null;
          if(!observing)setHistoricalStatus(wanted?'Historischer Beleg wird erneut geprüft …':detail?.rule?'Regelzuordnung wird geprüft …':detail?'Sensorzuordnung wird geprüft …':'Zonendaten werden gelesen …');
          try{
            if(inAppShell&&this.ha.panelContract?.legacy!==true&&typeof this.ha.watchNativeBrainScope==='function'){
              let resolveReady,handle=null,stopped=false,timeout=null;
              const ready=new Promise(resolve=>{resolveReady=resolve;});
              const settle=value=>{clearTimeout(timeout);resolveReady(value);};
              originalTicket.stopRegistry=()=>{if(stopped)return;stopped=true;try{handle?.stop();}catch{}settle(false);};
              timeout=setTimeout(()=>stopDrillRegistry(originalTicket),2500);
              try{
                handle=this.ha.watchNativeBrainScope(()=>{
                  if(originalDrill===originalTicket&&originalCurrent())this.brainRegistryInvalidate?.('registry');
                });
                if(stopped)handle?.stop();
                else {originalTicket.registryCurrent=()=>!stopped&&handle?.current?.()===true;void Promise.resolve(handle?.ready).then(ok=>settle(ok===true),()=>settle(false));}
              }catch{settle(false);}
              originalTicket.registryReady=await ready;
              if(!current()){stopDrillRegistry(originalTicket);return;}
              if(!originalTicket.registryReady)stopDrillRegistry(originalTicket);
            }
            const [zone,graph,recent]=await Promise.all([
              this.call('workspace',{anchor,include_device_scope:true,include_rule_parameters:true}),
              this.ha.user?.is_admin?this.call('brain_topology',{anchor}).catch(()=>null):{rules:[]},
              wanted&&this.ha.user?.is_admin?this.workspaceRuns(anchor).catch(()=>[]):[],
            ]);
            if(!current())return;
            if(typeof zone?.zone!=='string')throw Error('workspace');
            const motionCurrent=()=>current()&&searchCurrent()&&authorityGeneration===(this.historyScopeGeneration??0)&&registryGeneration===(this.nativeZoneMenuRegistry??0);
            if(motionCurrent())motionZoneAuthority={anchor,current:motionCurrent};
            const available=Array.isArray(graph?.rules);
            operationRead?.bind(graph?.rules,graph?.rule_operations);operationRead?.onChange(()=>brain.refreshRuleOperation());
            if(nativeAdmin===true&&this.ha.panelContract?.legacy!==true&&zone.sensors?.truncated===false&&Array.isArray(zone.sensors.items)){
              const exactRoom=detail?.room??null;
              const rooms=exactRoom&&Array.isArray(zone.subrooms)?zone.subrooms.filter(row=>row?.path===exactRoom):[];
              const roomEntities=!exactRoom?null:rooms.length===1&&Array.isArray(rooms[0].entities)?rooms[0].entities:[];
              sensorImpactScope={anchor,sensors:zone.sensors.items.filter(row=>
                !roomEntities||roomEntities.filter(id=>id===row?.entity).length===1),room:exactRoom,graph:available?graph:null,
                registry:this.nativeZoneMenuRegistry??0,authority:this.historyScopeGeneration??0,current};
            }
            const timers=available?[...new Set(graph.rules.slice(0,64)
              .flatMap(row=>Array.isArray(row.timer_targets)?row.timer_targets.slice(0,64):[])
              .filter(entity=>typeof entity==='string'&&/^timer\.[a-z0-9_]{1,128}$/.test(entity)))]:[];
            // Only native scoped topology, never target names or arbitrary state churn.
            const requiresTimerRegistry=inAppShell&&!nativeLegacy&&(this.ha.panelContract?.nativeStatus?.protocol===PS_NATIVE_BUILD.protocol||originalTicket.registryReady===true);
            const timerCurrent=()=>originalCurrent()&&(!requiresTimerRegistry||originalTicket.registryReady===true&&originalTicket.registryCurrent?.()===true);
            // Legacy/unattested compatibility keeps its existing authority
            // checks; a contracted/ACKed modern registry watch may never be
            // replaced by the old fallback after observed retirement.
            timerScope=available&&timers.length<=64&&timerCurrent()?{anchor,timers,ticket:originalTicket,current:timerCurrent}:null;
            timerFeed?.(this.ha.states);
            const legacyMemberCards=inAppShell&&this.ha.panelContract?.legacy===true;
            const helpers=new Map();
            if(!legacyMemberCards&&this.ha.panelContract?.legacy!==true&&Array.isArray(zone.members))
              for(const row of zone.members){const id=row?.entity,identity=this.brainDirectHelperIdentity(zone,anchor,id);if(identity)helpers.set(id,identity);}
            if(!inAppShell)nativeOriginalScope={anchor,entities:nativeOriginalEntities(zone),covers:psCoverRows(zone.covers),manual:zone.device_scope?.manual_lighting?.helper,helpers,projection:zone,current:originalCurrent};
            cameraScope={anchor,entities:Array.isArray(zone.device_scope?.cameras)?zone.device_scope.cameras:[]};
            mediaScope={anchor,scope:zone,current:originalCurrent};
            this.nativeMediaWitnessProofs?.get(zone)?.onChange(()=>{if(mediaScope?.scope===zone&&originalCurrent())brain.refreshMedia?.();});
            if(sceneEpoch===sceneSearchEpoch)sceneSearchScope={anchor,rows:ui.brainScopedSceneRows(zone.scenes),draftSave:zone.managed_scene_edited_save===true};
            ruleComparisonScope={anchor,rows:zone.rule_parameters};
            if(inAppShell){
              const rows=(Array.isArray(zone.members)?zone.members:[]).map(row=>row?.entity).filter(id=>
                typeof id==='string'&&/^(light|switch)\.[a-z0-9_]{1,128}$/.test(id));
              if(legacyMemberCards)rows.push(...(zone.members??[]).map(row=>row?.entity).filter(id=>typeof id==='string'&&/^media_player\.[a-z0-9_]{1,128}$/.test(id)));
              else rows.push(...(zone.members??[]).map(row=>row?.entity).filter(id=>typeof id==='string'&&/^fan\.[a-z0-9_]{1,128}$/.test(id)));
              if(!legacyMemberCards&&zone.sensors?.truncated===false&&Array.isArray(zone.sensors.items))
                rows.push(...zone.sensors.items.map(row=>row?.entity).filter(id=>
                  typeof id==='string'&&/^(sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(id)));
              if(!legacyMemberCards&&Array.isArray(zone.device_scope?.players))
                rows.push(...zone.device_scope.players.filter(id=>typeof id==='string'&&/^media_player\.[a-z0-9_]{1,128}$/.test(id)));
              if(!legacyMemberCards&&Array.isArray(zone.thermostats))
                rows.push(...zone.thermostats.map(row=>row?.entity).filter(id=>
                  typeof id==='string'&&/^climate\.[a-z0-9_]{1,128}$/.test(id)));
              if(!legacyMemberCards&&Array.isArray(zone.vacuums))
                rows.push(...zone.vacuums.map(row=>row?.entity).filter(id=>
                  typeof id==='string'&&/^vacuum\.[a-z0-9_]{1,128}$/.test(id)));
              if(!legacyMemberCards&&Array.isArray(zone.device_scope?.cameras))
                rows.push(...zone.device_scope.cameras.filter(id=>typeof id==='string'&&/^camera\.[a-z0-9_]{1,128}$/.test(id)));
              originalScope={anchor,entities:new Set(rows.filter(id=>rows.indexOf(id)===rows.lastIndexOf(id))),helpers,projection:zone,current:originalCurrent};
            }
            brain.showZone(anchor,available?graph.rules:[],zone.sensors?.items??[],true,false,zone.members??[],
              {...zone.device_scope,parameters:zone.rule_parameters??[],covers:zone.covers??[],legacyMemberCards,scenes:sceneSearchScope?.rows??[],inventoryScenes:zone.scenes,inventoryThermostats:zone.thermostats,inventoryVacuums:zone.vacuums,searchRuleParameters:sceneEpoch===sceneSearchEpoch,inventoryCoverage:{sensorsIncomplete:zone.sensors?.truncated===true||!Array.isArray(zone.sensors?.items),topologyUnavailable:!available,denseScopeWatched:!inAppShell||this.ha.panelContract?.legacy!==true&&originalTicket.registryReady===true,
                denseScopeCurrent:inAppShell?()=>originalCurrent()&&originalTicket.registryReady===true:null}});
            brain.updateSensors(this.ha.states);
            if(detail&&!detail.rule){
              const scopeOk=!detail.room||zone.subrooms?.some(room=>room.path===detail.room&&room.entities?.includes(detail.entity));
              const opened=scopeOk&&brain.showAssignedSensor(anchor,detail.entity,detail.unit);
              setHistoricalStatus(opened?'':'Dieser Sensor ist hier nicht mehr eindeutig zugeordnet oder lesbar.');
              pauseObservation?.();
              return;
            }
            if(!available){
              if(observing)observing.finish(null);
              pauseObservation?.();
              setHistoricalStatus('Regelstruktur konnte nicht geladen werden. Die Sensoren dieser Zone bleiben sichtbar.');
              allowRead(anchor,observing?null:wanted,detail);
              return;
            }
            if(detail?.rule){
              pauseObservation?.();
              const opened=brain.showConfiguredRule(anchor,detail.rule,detail.returnContext);
              setHistoricalStatus(opened?'Regelkonfiguration. Laufende Pfade erscheinen separat.':
                detail.returnContext?'Der ursprüngliche Regelbaustein oder Helfer ist nicht mehr eindeutig bestätigt.':
                'Diese Regel ist in der Zone nicht mehr bestätigt oder nicht lesbar.');
              if(opened){followZone?.(anchor);void hydrateActivePaths(anchor,current);}
              return;
            }
            if(wanted){
              if(!observing)selectHistoricalZone?.(anchor);
              const fresh=recent.find(row=>this.sameWorkspaceRun(row,wanted));
              const opened=fresh&&brain.showAttestedStep(anchor,fresh,!!observing);
              if(observing)observing.finish(opened?fresh:null);
              else setHistoricalStatus(opened?
                'Historischer Regelschritt: '+this.workspaceRunText(fresh):
                'Der gewählte Regelschritt ist nicht mehr bestätigt oder nicht lesbar.');
              if(opened&&!observing&&pinCapable){
                const exact=graph.rules.filter(rule=>rule?.entity===fresh.rule);
                if(exact.length===1){pinOffer={anchor,row:fresh,ruleShape:JSON.stringify(exact[0]),scope:originalTicket,camera:cameraScope,current};checkPin();pinButton.hidden=!pinOffer;}
              }
            }else{
              setHistoricalStatus('');followZone?.(anchor);void hydrateActivePaths(anchor,current);
            }
          }catch{operationRead?.clear();if(current()){
            stopDrillRegistry(originalTicket);if(observing)observing.finish(null);
            pauseObservation?.();
            brain.showOverview();
            setHistoricalStatus('Die Zone konnte nicht geladen werden. Es werden keine alten Zonendaten angezeigt.');
            allowRead(anchor,observing?null:wanted,detail);
          }}
      };
      const searchAdmin=this.ha.user?.is_admin;
      const searchCurrent=()=>seq===this.seq&&host.isConnected&&!this.offline&&!!nativeActor&&this.ha.user?.is_admin===searchAdmin&&
        this.ha.user?.id===nativeActor&&this.ha.connection===nativeConnection&&nativeConnection?.connected!==false&&!document.hidden;
      let activityControls=null,openSelectedMotionRoutes=null,invalidateSelectedMotionContext=()=>{};
      const brainCameraAdapter=this.scopedCameraAdapter((anchor,entity)=>seq===this.seq&&host.isConnected&&cameraScope?.anchor===anchor&&
          cameraScope.entities.filter(key=>key===entity).length===1,()=>cameraScope);
      const brain=ui.mountNativeBrain(host,data.zones.map(row=>({...row,name:this.workspaceZoneMenuName(row.name)})),{
        ruleOperationText:(anchor,rule)=>operationLease?.anchor===anchor?operationLease.text(rule):'',
        configuredTimeSnapshotText:inAppShell?null:(anchor,rule,invalidate=false)=>operationLease&&operationLease.anchor===anchor?operationLease.configuredTime(rule,invalidate):'',
        passiveTimerScopeCurrent:anchor=>originalDrill?.anchor===anchor&&originalDrill.current(),
        selectionScopeCurrent:anchor=>originalDrill?.anchor===anchor&&originalDrill.current(),
        onOpenMotionRoutes:nativeLegacy?null:(anchor,origin,current)=>{
          const authority=motionZoneAuthority,active=()=>current()&&authority===motionZoneAuthority&&authority?.anchor===anchor&&authority.current();
          if(active())openSelectedMotionRoutes?.(anchor,origin,active);
        },
        onLevelChange:level=>{
          checkPin();invalidateSelectedMotionContext();
          if(!activityControls?.isConnected||!host.isConnected)return;
          if(level==='sensor'){if(host.nextSibling!==activityControls)host.after(activityControls);}
          else if(host.previousSibling!==activityControls)host.before(activityControls);
        },
        mountAssistant:(slot,active)=>this.mountBrainAssistant(slot,{active:()=>searchCurrent()&&active()}),
        loadRegistrySearch:this.ha.panelContract?.legacy===true?null:async()=>{
          if(!searchCurrent())return null;
          const response=await this.call('workspace',{include_brain_search:true});
          return searchCurrent()?response?.brain_search:null;
        },
        watchRegistrySearch:clear=>{
          const invalidate=(event)=>{invalidateOriginal();sceneSearchEpoch++;sceneSearchScope=null;clear();clearOverviewPaths(event!=='hidden');invalidateHistoricalSelection();motionZoneAuthority=null;invalidateSelectedMotionContext(true);brain.updateSensors(this.ha.states);};
          this.brainRegistryInvalidate=invalidate;
          const hidden=()=>{if(document.hidden||document.visibilityState==='hidden')invalidate('hidden');};
          nativeConnection?.addEventListener?.('disconnected',invalidate);document.addEventListener('visibilitychange',hidden);
          return ()=>{if(this.brainRegistryInvalidate===invalidate)this.brainRegistryInvalidate=null;nativeConnection?.removeEventListener?.('disconnected',invalidate);document.removeEventListener('visibilitychange',hidden);};
        },
        defaultAnatomy:true,
        prepareAnatomy:({signal,isCurrent})=>this.prepareNativeAnatomy(data,()=>seq===this.seq&&host.isConnected&&isCurrent(),{full:true,signal}),
        mountSceneCard:(anchor,row,slot,selected)=>{
          const scope=sceneSearchScope,current=()=>searchCurrent()&&sceneSearchScope===scope&&scope?.anchor===anchor&&selected();
          if(!current()||scope.rows.filter(item=>item===row).length!==1)return false;
          this.mountScene(anchor,row,seq,slot,{draftSave:scope.draftSave,scopeCurrent:current});
          return true;
        },
        createDeviceControl:(anchor,row)=>this.createWorkspaceDeviceControl(anchor,row,()=>this.seq===seq&&!this.offline),
        canEntityDetails,onEntityDetails:openEntityDetails,
        canOpenOffMapOriginal:(deviceId,entity)=>!!availableOffMapOriginal(deviceId,entity),onOffMapOriginal:openOffMapOriginal,
        inlineEntityDetailsMode:inAppShell?(this.ha.panelContract?.legacy===true?null:'app'):'native',
        onInlineDetailClosed:origin=>{if(this.appEntityDialog?.origin===origin)this.closeAppEntityDetails();queueMicrotask(()=>this.sceneAftercheckFlow?.sync());},
        canOpenOriginalEntity:entity=>helperEntity(entity)?!inAppShell&&helperAvailable(nativeOriginalScope,entity):
          entity===nativeOriginalScope?.manual?false:!inAppShell?validOriginal(nativeOriginalScope)&&
          (entity.startsWith('cover.')?nativeOriginalScope.covers.some(row=>row.entity===entity&&row.original===true):nativeOriginalScope.entities.has(entity)):
          validOriginal(originalScope)&&!/^camera\./.test(entity)&&originalScope.entities.has(entity)&&
          (this.ha.panelContract?.legacy!==true||/^(light|switch)\./.test(entity)),
        onOriginalEntity:(entity,origin,presentation=null)=>{
          if(this.seq!==seq)return;
          if(helperEntity(entity)){if(inAppShell)openEntityDetails(entity,origin);else openDirectNativeHelper(entity,origin);return;}
          const supported=/^(light|switch)\.[a-z0-9_]{1,128}$/.test(entity)||
            (this.ha.panelContract?.legacy!==true&&/^(sensor|binary_sensor|media_player|climate|vacuum)\.[a-z0-9_]{1,128}$/.test(entity));
          if(!inAppShell){
            if(!validOriginal(nativeOriginalScope)||entity===nativeOriginalScope?.manual)return;
            if(entity.startsWith('cover.')){
              const scope=nativeOriginalScope,rows=scope?.covers.filter(row=>row.entity===entity)??[];
              if(rows.length===1)this.openCoverOriginal(scope.anchor,rows[0],origin??host,
                ()=>validOriginal(scope)&&seq===this.seq&&host.isConnected,originalStatus);return;
            }
            if(nativeOriginalScope?.entities.has(entity)&&nativeActor&&this.ha.user?.id===nativeActor&&
              this.ha.connection===nativeConnection&&nativeConnection?.connected!==false&&host.isConnected)
              {const basis=nativeOriginalScope;this.openNativeEntity(entity,origin??host,presentation,()=>nativeOriginalScope===basis&&validOriginal(basis)&&host.isConnected&&this.seq===seq);}
            return;
          }
          if(!supported){originalStatus.hidden=false;originalStatus.textContent='Originaldialog im App-Zugang nicht verfügbar.';return;}
          const scope=originalScope,ha=this.ha,button=origin??host;
          const current=()=>validOriginal(scope)&&seq===this.seq&&host.isConnected&&button.isConnected&&
            this.ha===ha&&!this.offline&&scope?.entities.has(entity)===true;
          if(originalPending||!current()||typeof ha.openBrainOriginal!=='function')return;
          originalPending=true;originalStatus.hidden=false;originalStatus.textContent='Original wird geprüft …';
          const result=(text)=>{if(current())originalStatus.textContent=text;};
          void (async()=>{
            try{
              const opened=await ha.openBrainOriginal({anchor:scope.anchor,entity,isCurrent:current});
              result(opened==='opened'?'Original in einem neuen Tab geöffnet.':opened==='blocked'?
                'Der Browser hat den neuen Tab blockiert.':'Dieses Original ist in der aktuellen Zone nicht bestätigt.');
            }catch{result('Dieses Original ist in der aktuellen Zone nicht bestätigt.');}
            finally{originalPending=false;}
          })();
        },
        canMediaAction:(anchor,entity)=>mediaScope?.anchor===anchor&&mediaScope.current()&&mediaCurrent()&&!!this.scopedMediaCapabilities(mediaScope.scope,entity),
        mediaSiblingScope:anchor=>mediaScope?.anchor===anchor&&mediaScope.current()&&mediaCurrent()&&this.ha.panelContract?.legacy!==true?{scope:mediaScope.scope,entities:this.ha.entities}:null,
        onMediaAction:request=>{
          const binding=mediaScope;
          return binding?this.scopedMediaCommand(binding.anchor,binding.scope,()=>mediaScope===binding&&binding.current()&&mediaCurrent(),request):null;
        },
        cameraAdapter:brainCameraAdapter,
        mountRuleComparison:(anchor,binding,slot)=>{
          const scope=ruleComparisonScope,actor=this.ha.user?.id,connection=this.ha.connection;
          const {rule,helper,path,minutes}=binding;
          let disposed=false,comparison=null;
          const form=document.createElement('div'),status=document.createElement('p');
          status.setAttribute('role','status');slot.append(status,form);
          const current=()=>{
            if(disposed||scope!==ruleComparisonScope||scope?.anchor!==anchor||seq!==this.seq||!host.isConnected||!slot.isConnected||
               this.offline||!actor||this.ha.user?.id!==actor||this.ha.connection!==connection||connection?.connected===false||
               this.ha.user?.is_admin!==true||this.ha.panelContract?.legacy===true||!Array.isArray(scope.rows))return false;
            const rows=scope.rows.filter(row=>row?.kind==='afterrun_minutes'&&row.rule===rule&&Array.isArray(row.step_paths)&&row.step_paths.includes(path));
            const sample=this.ha.states?.[helper],a=sample?.attributes;
            return rows.length===1&&rows[0].entity===helper&&rows[0].minutes===minutes&&sample?.entity_id===helper&&
              a?.unit_of_measurement==='min'&&!a.restored&&!a.assumed_state&&typeof sample.state==='string'&&
              /^\d+(?:\.0+)?$/.test(sample.state)&&Number(sample.state)===minutes;
          };
          const dispose=()=>{disposed=true;comparison?.dispose();comparison=null;form.replaceChildren();};
          const stale=()=>{dispose();status.textContent='Zuordnung oder Helferwert nicht mehr bestätigt. Öffne die Regel erneut.';};
          if(current())void import('./afterrun-review-v1.js').then(module=>{
            if(!current()){if(!disposed)stale();return;}
            comparison=module.mountAfterrunEditorComparison(form,{anchor,rule,helper,path,minutes,
              scope:()=>current()?scope.rows:[],isCurrent:current,
              readBasis:()=>current()?this.afterrunHelperBasis(helper,minutes):null,
              readReview:req=>current()?this.call('afterrun_review',req):null});
          }).catch(()=>{if(!disposed)stale();});
          else stale();
          return {dispose,update(){if(!disposed&&!current())stale();}};
        },
        onManualMode:(anchor,mapping,origin,slot,message,selected)=>this.openManualHelper(anchor,mapping,origin,slot,message,
          ()=>seq===this.seq&&host.isConnected&&ruleComparisonScope?.anchor===anchor&&selected()),
        onRuleHelper:(anchor,binding,origin,camera,selected)=>this.openBrainRuleHelper(ui,anchor,binding,origin,camera,
          ()=>seq===this.seq&&host.isConnected&&ruleComparisonScope?.anchor===anchor&&selected(),originalStatus,'brain'),
        onRuleParameter:(anchor,row,path,origin,camera,{legacy=false}={})=>{
          if(this.seq===seq&&!this.offline)this.showNativeRules(anchor,
            {entity:row.entity,rule:row.rule,path,camera,legacy,source:'brain'},row.rule);
        },
        observePaths:this.ha.user?.is_admin===true,
        onSelect:anchor=>{
          if(this.seq!==seq||this.offline)return;
          this.anchor=anchor;this.room=null;this.showWorkspace({focus:true});
        },
        memberName:entity=>this.ha.states?.[entity]?.attributes?.friendly_name||entity.split('.').at(-1).replaceAll('_',' '),
        onSensorDetail:(anchor,row,host,options)=>{
          host.hidden=false;
          const history=this.showBrainSensorDetail(anchor,row,host,ui,seq,options);
          const scope=sensorImpactScope;
          if(!options?.quick&&scope?.anchor===anchor&&scope.sensors.filter(item=>item?.entity===row.entity&&item.unit===row.unit).length===1){
            this.mountSensorFailureImpact(row,host,{
              current:()=>scope===sensorImpactScope&&scope.current()&&mediaCurrent()&&this.ha.panelContract?.legacy!==true&&
                (this.nativeZoneMenuRegistry??0)===scope.registry&&(this.historyScopeGeneration??0)===scope.authority,
              room:scope.room,
              read:()=>scope.graph??this.call('brain_topology',{anchor}),
              openRule:rule=>scope.graph?brain.showConfiguredRule(anchor,rule):drill(anchor,null,null,{rule})
            });
          }
          return history;
        },
        onDrill:anchor=>{this.brainResume={anchor};return drill(anchor);},
        onOverview:()=>{
          stopPin('',true);clearOperation();clearOverviewPaths();closeEntityDetails();this.brainResume=null;motionZoneAuthority=null;
          stopDrillRegistry(originalDrill);originalDrill=null;originalScope=null;nativeOriginalScope=null;ruleComparisonScope=null;cameraScope=null;mediaScope=null;sceneSearchScope=null;originalStatus.hidden=true;originalStatus.textContent='';
          historicalSelection=false;historicalGeneration++;drillRequest++;timerScope=null;retryDrill.hidden=true;retryDrill.onclick=null;setHistoricalStatus('');pauseObservation?.();startOverviewPaths();
        },
      });
      host.prepend(historicalStatus,pinButton,pinStatus,originalStatus,retryDrill);
      if(requestedDetail?.rule&&preselect){
        const back=document.createElement('button');back.type='button';back.textContent='Zurück zum Automationseditor';
        back.className='ps-brain-editor-back';
        back.onclick=()=>{if(back.isConnected&&seq===this.seq&&!this.offline)this.showNativeRules(preselect,null,requestedDetail.rule);};
        host.prepend(back);
      }
      let timer=null, capture=0, timerFeed=null, pendingRefresh=null, readingRuns=false;
      const cancel=()=>{capture++;clearTimeout(timer);timer=null;timerFeed=null;pendingRefresh=null;};
      let pathSuspended=false, invalidateRouteReview=()=>{};
      const clearPathActivity=(terminal=true)=>{clearOperation();invalidateSelectedMotionContext(true);invalidateRouteReview();startupGeneration++;snapshots.clear();pathSuspended=true;invalidateHistoricalSelection();pauseObservation?.();brain.clearConfiguredNextTime();brain.clearActivePaths();clearOverviewPaths(terminal!==false);};
      this.brainSensorFeed=states=>{
        checkPin();
        if(originalDrill&&!originalDrill.current())invalidateOriginal();
        if(nativeAdmin===true&&!runAuthority()){if(!pathSuspended)clearPathActivity(!document.hidden);}else pathSuspended=false;
        invalidateSelectedMotionContext();invalidateRouteReview(false);brain.updateSensors(states);refreshOverviewPaths(states);timerFeed?.(states);
      };
      this.brainSensorFeed(this.ha.states);
      const routes=document.createElement('details'),routesTitle=document.createElement('summary');
      routesTitle.textContent='Historische Bewegungswege';routesTitle.tabIndex=0;routes.append(routesTitle);
      const routesRead=document.createElement('button'),routesStatus=document.createElement('p'),routesBack=document.createElement('button');
      routesBack.type='button';routesBack.textContent='Zurück zur Zonenkarte';routesBack.hidden=true;
      routesRead.type='button';routesRead.textContent='Letzte sechs Stunden laden';
      routesStatus.setAttribute('role','status');
      const routesBody=document.createElement('div');routes.append(routesBack,routesRead,routesStatus,routesBody);
      host.after(routes);
      let view=null,routesRequest=0,completedRoutesStatus='',routesPending=false,reviewAuthority=null;
      const isReviewCurrent=()=>!!reviewAuthority&&pathAuthority()&&routes.open&&routes.isConnected&&
        (this.historyScopeGeneration??0)===reviewAuthority.scope&&(this.nativeZoneMenuRegistry??0)===reviewAuthority.registry;
      invalidateRouteReview=(force=true)=>{if(reviewAuthority&&(force||!isReviewCurrent())){reviewAuthority=null;view?.invalidateReview?.();}};
      const routesZones=data.zones.map(row=>({key:row.anchor,label:this.workspaceZoneMenuName(row.name)}));
      const legacyMotion=inAppShell&&this.ha.panelContract?.legacy===true&&typeof this.ha.mountLegacyMotionComparison==='function';
      let routeReturn=null,pendingContextZone=null;
      const clearRouteContext=()=>{routeReturn=null;pendingContextZone=null;routesBack.hidden=true;routesBack.textContent='Zurück zur Zonenkarte';routesBack.removeAttribute('aria-label');};
      const contextCurrent=()=>!!routeReturn&&searchCurrent()&&routeReturn.current()&&routes.isConnected;
      invalidateSelectedMotionContext=(force=false)=>{if(routeReturn&&(force||!contextCurrent())){clearRouteContext();routes.open=false;}};
      if(!legacyMotion)openSelectedMotionRoutes=(anchor,origin,current)=>{
        if(!searchCurrent()||!current()||!routes.isConnected||routesZones.filter(row=>row.key===anchor).length!==1)return;
        routeReturn={anchor,origin,current};routesBack.hidden=false;
        routesBack.textContent='Zurück zur Zonenkarte: '+routesZones.find(row=>row.key===anchor).label;
        routes.open=true;
        // Navigate only. The existing explicit historical read remains the
        // only Recorder gesture; if a report is already loaded, reuse it.
        pendingContextZone=view?.selectZone?.(anchor)?null:anchor;
        const focus=view?routesTitle:routesRead;
        focus.focus({preventScroll:true});focus.scrollIntoView({block:'nearest'});
      };
      routesBack.onclick=()=>{
        if(!contextCurrent()){invalidateSelectedMotionContext();return;}
        const {origin,anchor}=routeReturn;
        const replacements=[...host.querySelectorAll('[data-ps-brain-motion-anchor]')].filter(el=>el.dataset.psBrainMotionAnchor===anchor);
        const target=origin.isConnected?origin:replacements.length===1?replacements[0]:null;
        clearRouteContext();routes.open=false;
        target?.focus({preventScroll:true});target?.scrollIntoView({block:'nearest'});
      };

      let clearLegacyMotion=null;
      if(legacyMotion){
        routes.hidden=true;
        const motion=document.createElement('div');motion.className='ps-legacy-motion';
        // Keep this explicit historical comparison near the map, not after
        // every named zone card in the overview.
        const mapIndex=host.querySelector('.brain-index');
        if(mapIndex)mapIndex.before(motion);else routes.after(motion);
        const actor=this.ha.user?.id,connection=this.ha.connection;
        const active=()=>this.seq===seq&&!this.offline&&motion.isConnected&&this.ha.user?.id===actor&&this.ha.connection===connection;
        const zones=routesZones.map(row=>({id:row.key,name:row.label}));
        void this.ha.mountLegacyMotionComparison(motion,{zones,active}).then(clear=>{
          if(active())clearLegacyMotion=clear;
          else clear?.();
        }).catch(()=>{});
      }
      // `toggle` can coalesce a close and reopen; the attribute records cannot.
      const routeDisclosure=new MutationObserver(records=>{
        if(records.some(record=>record.oldValue!==null)){clearRouteContext();invalidateRouteReview();view?.stopObservation?.();}
        if(!routesPending||!records.some(record=>record.oldValue!==null))return;
        routesRequest++;
        routesPending=false;
        routesStatus.textContent=completedRoutesStatus;
        routesRead.removeAttribute('aria-disabled');
      });
      routeDisclosure.observe(routes,{attributes:true,attributeFilter:['open'],attributeOldValue:true});
      routesRead.onclick=async()=>{
        if(this.seq!==seq||this.offline||!routes.open||routesPending)return;
        routesPending=true;
        routesRead.setAttribute('aria-disabled','true');
        const request=++routesRequest;
        invalidateRouteReview();
        const requestedAuthority=pathAuthority()?{scope:this.historyScopeGeneration??0,registry:this.nativeZoneMenuRegistry??0}:null;
        routesStatus.textContent='Aufgezeichnete Sensorfolgen werden gelesen …'+
          (view?' '+completedRoutesStatus:'');
        const current=()=>this.seq===seq&&!this.offline&&request===routesRequest&&routes.isConnected&&routes.open;
        try{
          const [module,report]=await Promise.all([
            import('./brain-motion-routes-v1.js'),this.call('brain_motion_routes',{})
          ]);
          if(!current())return;
          if(report?.schema!=='pilotsuite-motion-routes/1')throw Error('routes');
          const topologyText=report.topology_configured?'Bestätigte und beobachtete Verbindungen sind getrennt.':
            report.topology_status==='invalid'?'Räumliche Zuordnungen sind ungültig.':
            report.topology_status==='unavailable'?'Räumliche Zuordnungen konnten nicht gelesen werden.':
            'Keine bestätigten räumlichen Verbindungen im sichtbaren Bereich.';
          let windowText='Zeitraum nicht ausgewiesen';
          if(Number.isFinite(report.window_start)&&Number.isFinite(report.window_end)&&
             report.window_start<report.window_end){
            try{
              const format=new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short',
                timeZone:this.ha.config?.time_zone});
              windowText=format.format(new Date(report.window_start*1000))+' bis '+
                format.format(new Date(report.window_end*1000));
            }catch{}
          }
          completedRoutesStatus='Zuletzt geladener Stand · '+windowText+' · '+topologyText;
          routesStatus.textContent=completedRoutesStatus;
          if(requestedAuthority&&pathAuthority()&&requestedAuthority.scope===(this.historyScopeGeneration??0)&&
             requestedAuthority.registry===(this.nativeZoneMenuRegistry??0))reviewAuthority=requestedAuthority;
          const selectedContext=contextCurrent()?pendingContextZone:null;pendingContextZone=null;
          if(view)view.update(report,routesZones);
          else view=module.mountBrainMotionRoutes(routesBody,{report,zones:routesZones,zone:selectedContext??routeSelection??preselect,isReviewCurrent,
            onObservePair:(anchor,peer,body,onReviewZone,pairCurrent)=>this.mountFiniteLearning(anchor,body,seq,{
              peer,onReviewZone,scopeCurrent:()=>pairCurrent()&&this.seq===seq&&!this.offline&&routes.open&&routes.isConnected&&body.isConnected
            }),
            onOpenZone:(anchor,pair,selection)=>{
              if(this.seq!==seq||this.offline||!routes.isConnected||!routesZones.some(row=>row.key===anchor))return;
              let handover=null;
              if(pair?.to===anchor&&pair.from!==anchor&&isReviewCurrent()){
                const from=data.zones.filter(row=>row.anchor===pair.from),to=data.zones.filter(row=>row.anchor===anchor);
                if(from.length===1&&to.length===1&&/^registry:[a-f0-9]{32}$/.test(from[0].visual_id??'')&&
                   /^registry:[a-f0-9]{32}$/.test(to[0].visual_id??'')&&from[0].visual_id!==to[0].visual_id)
                  handover={from:pair.from,to:anchor,fromVisual:from[0].visual_id,toVisual:to[0].visual_id,
                    actor:nativeActor,connection:nativeConnection,scope:reviewAuthority.scope,registry:reviewAuthority.registry};
              }
              const routeReturn=routesZones.filter(row=>row.key===selection).length===1?selection:anchor;
              this.showNativeRules(anchor,null,null,{habitusReview:true,handover,routeReturn});
            },
          });
        }catch{
          if(current())routesStatus.textContent='Bewegungshistorie konnte nicht gelesen werden.'+
            (view?' '+completedRoutesStatus:'');
        }finally{
          if(current()){routesPending=false;routesRead.removeAttribute('aria-disabled');}
        }
      };
      const hidden=()=>{if(document.hidden){clearPathActivity(false);this.pauseBrainActivity?.();}else startOverviewPaths();};
      document.addEventListener('visibilitychange',hidden);nativeConnection?.addEventListener?.('disconnected',clearPathActivity);
      // A cached document can retain this exact actor, scope and mounted
      // panel. Never revive a historical pin/offer/held generation through
      // a page transition, even if a visibility event was not delivered.
      const pageWindow=host.ownerDocument.defaultView;
      const historicalPageHide=()=>{if(historicalSelection||pinOffer||pinAttempt)invalidateHistoricalSelection();};
      const historicalPageShow=event=>{if(event.persisted===true)historicalPageHide();};
      pageWindow?.addEventListener('pagehide',historicalPageHide);pageWindow?.addEventListener('pageshow',historicalPageShow);
      if(inAppShell){
        this.pauseBrainActivity=()=>{stopPin('',true);clearOperation();this.sceneAftercheckFlow?.clear();this.closeAppEntityDetails();if(originalDrill?.stopRegistry)invalidateOriginal();brain.pauseCameras?.();pauseObservation?.();clearLegacyMotion?.();view?.stopObservation?.();};
      }
      this.disposeBrain=()=>{
        clearOperation();stopDrillRegistry(originalDrill);stopPin('',true);pageWindow?.removeEventListener('pagehide',historicalPageHide);pageWindow?.removeEventListener('pageshow',historicalPageShow);document.removeEventListener('visibilitychange',hidden);nativeConnection?.removeEventListener?.('disconnected',clearPathActivity);startupGeneration++;clearOverviewPaths();this.pauseBrainActivity=null;
        this.brainSensorFeed=null;drillRequest++;routesRequest++;routeDisclosure.disconnect();clearLegacyMotion?.();view?.destroy();cancel();brain.dispose();
      };
      if(routeSelection&&!legacyMotion){
        routes.open=true;routesTitle.focus({preventScroll:true});
        void routesRead.onclick();
      }
      if(this.ha.user?.is_admin&&data.zones.length){
        const region=document.createElement('section'),title=document.createElement('h2');
        const activity=document.createElement('section');activityControls=activity;
        activity.className='ps-brain-activity-controls';activity.setAttribute('aria-label','Live-Aktivität und Regelspuren');
        const label=document.createElement('label'),select=document.createElement('select');
        const read=document.createElement('button'),result=document.createElement('div');
        title.textContent='Bestätigte Regelspuren';label.textContent='Zone für Regelspuren ';
        result.setAttribute('role','status');read.type='button';read.textContent='Regelspuren lesen';
        for(const row of data.zones)select.add(new Option(this.workspaceZoneMenuName(row.name),row.anchor));
        const live=document.createElement('button'),caption=document.createElement('p'),jump=document.createElement('button');
        live.type='button';live.textContent='Live beobachten';live.setAttribute('aria-pressed','false');
        caption.className='brain-route-caption';caption.setAttribute('role','status');
        jump.type='button';jump.textContent='Zum neu bestätigten Regelschritt';jump.hidden=true;
        let liveReceipt=null;
        const setJump=value=>{liveReceipt=value;jump.hidden=!value;jump.disabled=false;};
        jump.onclick=()=>{
          const wanted=liveReceipt;
          if(!wanted||!jump.isConnected||this.offline)return;
          jump.disabled=true;
          caption.textContent='Neu bestätigter Regelschritt wird erneut geprüft …';
          void drill(wanted.anchor,wanted.row,{current:()=>liveReceipt===wanted,finish:fresh=>{
            setJump(null);
            if(!fresh)brain.clearRun();
            caption.textContent=fresh?'Neu bestätigter Regelschritt: '+this.workspaceRunText(fresh):
              'Der Regelschritt ist nicht mehr bestätigt oder nicht lesbar.';
          }}).finally(()=>{if(liveReceipt===wanted)jump.disabled=false;});
        };
        const reset=()=>{
          startupGeneration++;
          cancel();read.disabled=false;live.disabled=false;live.setAttribute('aria-pressed','false');
          caption.textContent='';setJump(null);brain.clearRun();brain.clearActivePaths();result.replaceChildren();
        };
        pauseObservation=reset;
        pauseSelectedObservation=anchor=>{
          if(select.value!==anchor||live.getAttribute('aria-pressed')!=='true')return false;
          reset();return true;
        };
        select.onchange=reset;
        const scan=async(watch)=>{
          if(!runAuthority())return;
          reset();
          const id=capture,anchor=select.value;
          const active=()=>id===capture&&region.isConnected&&runAuthority();
          const observation=this.workspaceRunObservation();
          live.setAttribute('aria-pressed',String(watch));
          let scheduledAt=Infinity,scheduledScope=null,lastRead=-Infinity,dirtyScope=null,baselineScope=null,markers=new Map();
          const currentTimer=scope=>!!scope&&scope===timerScope&&scope.anchor===anchor&&scope.current?.()===true;
          const timerWakeCurrent=scope=>!scope||currentTimer(scope);
          const schedule=(delay,scope=null)=>{
            if(!timerWakeCurrent(scope))return;
            const due=Date.now()+delay;
            if(due>=scheduledAt)return;
            clearTimeout(timer);
            scheduledAt=due;scheduledScope=scope;timer=setTimeout(()=>{
              scheduledAt=Infinity;scheduledScope=null;timer=null;
              if(timerWakeCurrent(scope))void refresh(scope);
            },delay);
          };
          const expeditedDelay=()=>Math.max(300,lastRead+1250-Date.now());
          const refresh=async(scope=null)=>{
            if(!active()||!timerWakeCurrent(scope))return;
            scheduledAt=Infinity;scheduledScope=null;timer=null;
            if(document.hidden&&watch){schedule(4000,scope);return;}
            if(readingRuns){pendingRefresh=()=>refresh(scope);return;}
            readingRuns=true;lastRead=Date.now();dirtyScope=null;
            if(!observation.hasBaseline){read.disabled=true;result.textContent='Letzte 15 Minuten werden geprüft …';}
            brain.beginActivePaths(anchor);
            try{
              const snapshot=await readSnapshot(anchor);
              if(!active()||!timerWakeCurrent(scope))return;
              const runs=snapshot.runs;
              if(snapshot.activePaths===null)brain.clearActivePaths();
              else brain.showActivePaths(anchor,this.currentBrainActivePaths(snapshot.activePaths,this.ha.states),{
                snapshotHadPaths:!!snapshot.activePaths.length,
              });
              result.replaceChildren();
              const newest=runs[0], state=observation.observe(newest);
              if(state==='empty'){
                result.textContent='Keine bestätigte Regelspur in den letzten 15 Minuten.';
                caption.textContent=watch?'Warte auf einen bestätigten Regellauf.':'';
                setJump(null);brain.clearRun();
              }
              if(state==='live'||state==='history'){
                const input=this.ha.states?.[newest.input]?.attributes?.friendly_name||newest.input;
                const rule=this.ha.states?.[newest.rule]?.attributes?.friendly_name||newest.rule;
                const isLive=watch&&state==='live';
                brain.showRun(anchor,isLive,newest);
                setJump(isLive?{anchor,row:newest}:null);
                caption.textContent=(isLive?'Neu bestätigt: ':'Letzter bestätigter Lauf: ')+input+' → '+rule;
              }
              brain.showRecentRuns(anchor,runs);
              for(const row of runs){
                const p=document.createElement('p');
                p.textContent=this.workspaceRunText(row);
                const item=document.createElement('div');item.className='ps-run-evidence-entry';item.append(p);result.append(item);
                this.mountSelectedRunEvidence(item,anchor,row,active,readSnapshot);
              }
            }catch{
              if(!active()||!timerWakeCurrent(scope))return;
              setJump(null);brain.clearRun();brain.clearActivePaths();caption.textContent='';
              result.textContent='Regelspuren für diese Zone nicht verfügbar.';
              observation.lost();
            }finally{
              readingRuns=false;
              const next=pendingRefresh;pendingRefresh=null;
              if(active()){
                read.disabled=false;
                const dirty=currentTimer(dirtyScope)?dirtyScope:null;
                if(watch&&(!inAppShell||dirty))schedule(!document.hidden&&dirty?expeditedDelay():4000,dirty);
              }
              if(next)queueMicrotask(next);
            }
          };
          if(watch){
            timerFeed=states=>{
              const scope=timerScope;
              if(scheduledScope&&!currentTimer(scheduledScope)){
                clearTimeout(timer);timer=null;scheduledAt=Infinity;scheduledScope=null;
              }
              if(!active()||document.hidden||!currentTimer(scope)){
                baselineScope=null;dirtyScope=null;markers=new Map();return;
              }
              const current=this.brainTimerEventMarkers(scope.timers,states);
              const activated=baselineScope===scope&&[...current].some(([entity,mark])=>markers.get(entity)!==mark);
              baselineScope=scope;markers=current;
              if(!activated)return;
              dirtyScope=scope;
              if(!readingRuns)schedule(expeditedDelay(),scope);
            };
            timerFeed(this.ha.states);
          }
          await refresh();
        };
        selectHistoricalZone=anchor=>{
          if([...select.options].some(option=>option.value===anchor)){reset();select.value=anchor;}
        };
        followZone=anchor=>{
          if(![...select.options].some(option=>option.value===anchor))return;
          if(select.value===anchor&&live.getAttribute('aria-pressed')==='true')return;
          reset();select.value=anchor;
          caption.textContent='Regelspuren lesen oder Live-Beobachtung bewusst starten.';
        };
        read.onclick=()=>scan(false);
        live.onclick=()=>live.getAttribute('aria-pressed')==='true'?reset():scan(true);
        label.append(select);activity.append(label,live,read,caption,jump);
        host.before(activity);region.append(title,result);this.shadowRoot.append(region);
      }
      this.setNativeZoneMenuRows(data.zones,basis);
      if(overviewCapable)startOverviewPaths();
      if(preselect&&data.zones.some(row=>row.anchor===preselect))drill(preselect,requestedRun,null,requestedDetail);
      else if(preselect||requestedDetail||requestedRun){
        setHistoricalStatus('Die verlinkte Zone ist nicht verfügbar. Du kannst unten eine andere Habituszone öffnen.');
        const overview=document.createElement('button');overview.type='button';overview.textContent='Zur Brain-Gesamtübersicht';
        overview.onclick=()=>{
          if(!overview.isConnected||seq!==this.seq||this.offline)return;
          this.setNativeWorkspaceView('brain');
          this.brainHistoryRequest=null;
          setHistoricalStatus('');overview.remove();brain.showOverview(true);
        };
        host.insertBefore(overview,retryDrill);
      }
    }catch{
      if(this.seq!==seq||this.offline)return;
      this.draw('3D-Brain','Die Zonenübersicht konnte nicht geladen werden.')(
        'Zonenübersicht neu lesen',()=>this.showNativeBrain(preselect,requestedRun,requestedDetail,{routeSelection}));
    }
  }
  mountSensorFailureImpact(row,host,{current,room,read,openRule}){
    if(!/^((binary_)?sensor)[.][a-z0-9_]{1,128}$/.test(row?.entity??'')||!current())return;
    const doc=host.ownerDocument,section=doc.createElement('section'),open=doc.createElement('button'),
      status=doc.createElement('p'),result=doc.createElement('div');
    section.dataset.psSensorFailureImpact='';open.type='button';open.textContent='Wenn dieser Sensor ausfällt';
    status.setAttribute('role','status');result.className='ps-sensor-failure-impact';
    section.append(open,status,result);host.append(section);
    let used=false,pending=false,invalidated=false;
    const available=()=>section.isConnected&&!section.closest('[hidden]')&&!doc.hidden&&current()&&
      !!this.workspaceSensorSample(this.ha.states,row.entity);
    const clear=()=>{if(invalidated)return;invalidated=true;result.replaceChildren();status.textContent='Sensorzuordnung nicht mehr aktuell.';open.disabled=true;};
    section.syncImpact=()=>{if(section.isConnected&&!available())clear();};
    const select=graph=>{
      if(!Array.isArray(graph?.rules)||graph.rules.length>64)return null;
      const seen=new Set(),matches=[],same=id=>id===row.entity;
      const guards=(items,n=0)=>{
        if(n>6||!Array.isArray(items)||items.length>64)return false;
        return items.some(condition=>condition&&(
          ['state','numeric_state'].includes(condition.kind)&&Array.isArray(condition.entities)&&
          condition.entities.length<=64&&condition.entities.some(same)||
          ['and','or','not'].includes(condition.kind)&&guards(condition.children,n+1)));
      };
      for(const rule of graph.rules){
        if(!rule||!/^automation[.][a-z0-9_]{1,128}$/.test(rule.entity??'')||typeof rule.name!=='string'||
           !rule.name.trim()||rule.name.length>160||seen.has(rule.entity))return null;
        seen.add(rule.entity);
        const roles=[];
        if(Array.isArray(rule.sources)&&rule.sources.length<=64&&rule.sources.some(source=>
           ['state','numeric_state'].includes(source?.kind)&&same(source.entity)))roles.push('Direkter Auslöser');
        if(Array.isArray(rule.conditions)&&rule.conditions.length<=16){
          if(rule.conditions.some(group=>group?.scope==='global'&&guards(group.items)))roles.push('Direkte Hauptbedingung');
          if(rule.conditions.some(group=>typeof group?.scope==='string'&&
             /^action[/][0-9]{1,3}(?:[/][a-z_0-9]+)*$/.test(group.scope)&&guards(group.items)))roles.push('Direkte Bedingung im Regelschritt');
        }
        if(roles.length)matches.push({rule,roles});
      }
      return matches;
    };
    open.onclick=async()=>{
      if(used||pending||invalidated||!available())return;
      used=true;pending=true;open.setAttribute('aria-disabled','true');status.textContent='Direkte Regelverwendung wird geprüft …';
      try{
        const graph=await read();
        if(invalidated||!available()){clear();return;}
        const matches=select(graph);if(!matches)throw Error('topology');
        status.textContent=matches.length?'Direkte Verwendungen im gelesenen Regelausschnitt.':'Keine direkte Verwendung im gelesenen Regelausschnitt belegt.';
        const note=doc.createElement('p');
        note.textContent='Keine Aussage darüber, ob eine Automation insgesamt ausfällt. Dynamische, indirekte oder nicht lesbare Verbindungen sind nicht vollständig geprüft.'+
          (room?' Die geprüften Regeln gehören zur Gesamtzone dieses Teilraums.':'');
        result.append(note);
        if(matches.length){
          const list=doc.createElement('ul');
          for(const {rule,roles} of matches){
            const item=doc.createElement('li'),rolesLabel=doc.createElement('p'),jump=doc.createElement('button');
            rolesLabel.textContent=roles.join(' · ');jump.type='button';jump.textContent='Regel im Brain öffnen: '+rule.name;
            jump.onclick=()=>{if(!invalidated&&available()&&jump.isConnected)openRule(rule.entity);};
            item.append(rolesLabel,jump);list.append(item);
          }
          result.append(list);
        }
      }catch{if(!invalidated&&available())status.textContent='Direkte Verwendungen konnten nicht geprüft werden.';}
      finally{pending=false;if(open.isConnected)open.setAttribute('aria-disabled','true');}
    };
  }
  async showBrainSensorDetail(anchor,row,host,ui,seq,{quick=false}={}){
    const status=document.createElement('p'),value=document.createElement('strong'),
      stamp=document.createElement('time'),chart=document.createElement('div'),history=document.createElement('section'),
      loading=document.createElement('p'),retry=document.createElement('button');
    status.className='brain-sensor-current';
    const glyph=psZoneGlyph();status.append(glyph,'Aktueller Wert: ',value,' ',stamp);
    history.setAttribute('aria-label','Aufgezeichneter Verlauf');history.tabIndex=-1;
    loading.dataset.psHistoryStatus='';
    if(!quick)loading.setAttribute('role','status');
    loading.hidden=true;
    retry.type='button';retry.textContent='Verlauf erneut laden';retry.hidden=true;
    history.append(loading,chart,retry);host.append(status,history);
    this.mountWorkspaceReading(value,row,{stampNode:stamp,glyphNode:glyph});
    const descriptor=this.historyDescriptor(row),authority=this.workspaceHistoryAuthority(seq),doc=this.ownerDocument;
    const request=this.brainHistoryRequest;
    const room=request?.anchor===anchor&&request.entity===row.entity&&request.unit===row.unit?request.room??null:
      !this.nativeView&&this.anchor===anchor?this.room??null:null;
    const scopeValid=()=>{
      const sample=this.workspaceSensorSample(this.ha?.states,row.entity);
      return authority.current()&&chart.isConnected&&!!sample&&
        (descriptor?.binaryClass?!!this.historyDescriptor(descriptor):sample.attributes?.unit_of_measurement===descriptor?.unit);
    };
    const valid=()=>scopeValid()&&!chart.closest('[hidden]');
    if(!descriptor){
      loading.hidden=false;loading.textContent='Kein bestätigter Verlauf für diesen Sensor verfügbar.';
      return;
    }
    const periodLabel=document.createElement('label'),period=document.createElement('select');
    periodLabel.className='brain-history-period';periodLabel.append('Zeitraum',period);
    period.setAttribute('aria-label','Zeitraum');
    for(const hours of [6,24])period.add(new Option('Letzte '+hours+' Stunden',String(hours)));
    period.value=quick?'6':'24';
    if(quick){periodLabel.dataset.psQuickPeriod='';periodLabel.hidden=true;}
    history.prepend(periodLabel);
    let loadId=0;
    const tell=text=>{loading.hidden=!text;loading.textContent=text;};
    chart.dataset.psHistoryDetail='';
    if(descriptor.binaryClass)chart.dataset.psBinaryDetail='';
    let invalidated=false,stopRead=null;
    chart.cancelHistoryRead=()=>{loadId++;stopRead?.();};
    chart.syncReading=()=>{
      if(!invalidated&&!scopeValid()){
        invalidated=true;chart.cancelHistoryRead();chart.replaceChildren();period.disabled=true;retry.hidden=true;
        tell('Sensorzuordnung oder '+(descriptor.binaryClass?'binärer Zustand':'Einheit und Sitzung')+' nicht mehr bestätigt.');
      }
    };
    const read=async()=>{
      if(invalidated||!valid()||doc.hidden)return;
      if(retry===this.shadowRoot.activeElement)period.focus({preventScroll:true});
      stopRead?.();
      const id=++loadId,hours=period.value==='6'?6:24;let abandoned=false;
      const same=()=>id===loadId&&valid(),current=()=>same()&&!abandoned&&!doc.hidden;
      const release=()=>{doc.removeEventListener('visibilitychange',visibility);if(stopRead===cancel)stopRead=null;};
      const cancel=()=>{abandoned=true;release();};
      const visibility=()=>{if(doc.hidden){cancel();if(same()){chart.replaceChildren();tell('Verlauf nicht bestätigt. Bitte erneut laden.');retry.hidden=quick;retry.disabled=false;}}};
      stopRead=cancel;
      doc.addEventListener('visibilitychange',visibility);
      retry.disabled=true;retry.hidden=true;chart.replaceChildren();
      tell('Aufzeichnungen der letzten '+hours+' Stunden werden gelesen …');
      const contains=value=>this.historyInScope(value,descriptor,room,anchor);
      const unconfirmed=()=>tell('Der aufgezeichnete Verlauf ist für diese Sensorzuordnung nicht bestätigt.');
      try{
        await psWithRecorderHistory(authority.connection,current,async active=>{
          const data=await this.call('workspace',{anchor,include_history_sources:true});
          if(!active())return;
          if(!contains(data)){unconfirmed();return;}
          const result=await psReadRecorderHistory(this.ha,[row.entity],hours,active);
          if(!result||!active())return;
          const latest=await this.call('workspace',{anchor,include_history_sources:true});
          if(!active())return;
          if(!contains(latest)){unconfirmed();return;}
          ui.drawNativeSensorHistory(chart,result.response[row.entity]??[],descriptor,result.start,result.end,hours);
          if(chart.querySelector('svg'))tell('Verlauf geladen.');
          else{tell(chart.textContent);chart.replaceChildren();}
        });
      }catch(error){
        if(!current())return;
        tell(error?.code==='timeout'||error?.message==='timeout'?
          'Home Assistant hat den Verlauf nicht rechtzeitig geliefert.':
          'Der aufgezeichnete Verlauf konnte gerade nicht geladen werden.');
        retry.hidden=quick;
      }finally{release();if(current())retry.disabled=false;}
    };
    retry.onclick=()=>void read();
    period.onchange=()=>void read();
    chart.syncReading();
    await read();
  }
  mountNativeStyxLocal(parent,{draft='',focus=false,isCurrent,exampleAnchor=null,allowSettings=false}={}){
    const local=document.createElement('section'),outcome=document.createElement('div');
    local.setAttribute('aria-label','Lokale Zonenauskunft');
    outcome.setAttribute('aria-live','polite');
    const current=()=>local.isConnected&&isCurrent();
    const form=document.createElement('form'),label=document.createElement('label'),input=document.createElement('input');
    const submit=document.createElement('button'),hint=document.createElement('p'),examples=document.createElement('div');
    label.textContent='Frage zur Zone';label.htmlFor='ps-native-question';
    input.id=label.htmlFor;input.type='text';input.required=true;input.maxLength=2500;input.value=draft;input.style.fontSize='max(16px,1em)';
    hint.id='ps-native-question-hint';
    hint.textContent='Verwende den vollständigen Namen des Home-Assistant-Bereichs. Die lokale Auskunft kann Präsenz, eindeutig zugeordnete Temperatur, Luftfeuchtigkeit und Beleuchtungsstärke in Lux prüfen. Die Beispiele setzen nur Text ein. Freier Chat und Anbietereinstellungen sind nicht Teil dieser Auskunft.';
    input.setAttribute('aria-describedby',hint.id);
    submit.type='submit';submit.textContent='Auskunft prüfen';
    examples.setAttribute('role','group');examples.setAttribute('aria-label','Beispielfragen einsetzen');
    const temperatureTemplate='Wie ist die Temperatur in [Bereich]?';
    for(const [caption,question] of [
      ['Präsenzsignal','Ist die Präsenz in [Bereich] aktiv?'],
      ['Lichtfunktionen','Was kann das Licht in [Bereich]?'],
      ['Temperatur',temperatureTemplate],
      ['Luftfeuchtigkeit','Wie ist die Luftfeuchtigkeit in [Bereich]?'],
      ['Lux','Wie hoch ist der Lux-Messwert in [Bereich]?'],
    ]){
      const example=document.createElement('button');example.type='button';example.textContent=caption;
      example.onclick=()=>{
        if(!current())return;
        input.value=question;input.setCustomValidity('');input.focus();
        const start=question.indexOf('[Bereich]');input.setSelectionRange(start,start+'[Bereich]'.length);
      };
      examples.append(example);
    }
    input.oninput=()=>input.setCustomValidity('');
    form.append(label,input,hint,examples,submit);
    const action=(caption,run)=>{
      const button=document.createElement('button');button.type='button';button.textContent=caption;
      button.onclick=()=>{if(current())run();};outcome.append(button);
    };
    const edit=(value)=>{
      outcome.replaceChildren();form.hidden=false;input.value=value;
      input.setCustomValidity('');input.focus({preventScroll:true});
    };
    let reading=false;
    const inquire=async(question,selection)=>{
      if(!current()||reading)return;
      reading=true;form.hidden=true;
      const message=document.createElement('p');message.textContent='Aktuelle Zuordnung wird geprüft …';
      outcome.replaceChildren(message);
      try{
        const result=await this.call('dialog',{question,...(selection?{selection}:{})});
        if(!current())return;
        if(typeof result?.answer!=='string'||!Array.isArray(result.choices))throw Error('dialog');
        message.textContent=result.answer;message.dataset.verdict=result.code;
        for(const row of result.choices)action(row.name,()=>void inquire(question,row.selection));
        action('Frage bearbeiten',()=>edit(question));action('Neue Frage',()=>edit(''));
        if(allowSettings&&this.anchor)action('Einstellungen der zuletzt geöffneten Zone',()=>this.showNativeSettings(this.anchor));
      }catch{
        if(!current())return;
        message.textContent='Auskunft derzeit nicht verfügbar. Es wurde nichts erneut angefragt.';
        action('Frage bearbeiten',()=>edit(question));
      }finally{reading=false;}
    };
    form.onsubmit=event=>{
      event.preventDefault();
      const question=input.value.trim();
      if(!current()||!question||question.length>2500)return;
      if(question.includes('[Bereich]')){
        input.setCustomValidity('Ersetze [Bereich] durch den Namen deines Home-Assistant-Bereichs.');
        input.reportValidity();return;
      }
      void inquire(question);
    };
    local.append(form,outcome);parent.append(local);
    const exampleCurrent=()=>current()&&this.anchor===exampleAnchor;
    if(typeof exampleAnchor==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(exampleAnchor)){
      void this.call('workspace',{anchor:exampleAnchor,include_styx_example:true}).then(data=>{
        const example=data?.styx_presence_example;
        if(!exampleCurrent()||typeof example?.area!=='string'||!example.area||example.area.length>120||
           example.draft!=='„'+example.area+'“: Ist das Präsenzsignal aktiv?')return;
        const use=document.createElement('button');
        use.type='button';use.textContent='Aktuelle Zone einsetzen';
        use.setAttribute('aria-label','Aktuelle Zone einsetzen: '+example.area);
        use.onclick=()=>{
          if(!exampleCurrent()||form.hidden)return;
          // Only the existing exact temperature example is filled. Its
          // scope comes from the same authorized room receipt; submit
          // still rechecks the question with the current HA user.
          if(input.value===temperatureTemplate){
            if(example.area.includes('[Bereich]'))return;
            input.value=temperatureTemplate.replace('[Bereich]',()=> '„'+example.area+'“');
          }else input.value=example.draft;
          input.setCustomValidity('');
          input.focus({preventScroll:true});
          input.setSelectionRange(input.value.length,input.value.length);
        };
        examples.append(use);
      }).catch(()=>{});
    }
    if(focus)input.focus({preventScroll:true});
    return {setDraft(value){if(!current()||reading||typeof value!=='string'||value.length>2500)return false;edit(value);return true;},
      dispose(){local.remove();input.value='';outcome.replaceChildren();}};
  }
  showNativeStyx({draft='',focus=false}={}){
    if(this.dataset.pilotLocalStyx==='true')this.nativeView='styx';else this.setNativeWorkspaceView('styx',this.anchor??null);
    this.seq++;const appLocal=this.dataset.pilotAppShell==='true';
    this.draw('Styx · Zonenauskunft','Präsenzsignale und vorhandene Gerätefunktionen einer Habitus-Zone abfragen. Styx schaltet hier nichts.');
    if(this.offline)return;
    const actor=this.ha?.user?.id,connection=this.ha?.connection,seq=this.seq;
    const current=()=>!this.offline&&this.nativeView==='styx'&&
      this.seq===seq&&this.ha?.user?.id===actor&&this.ha?.connection===connection;
    this.mountNativeStyxLocal(this.shadowRoot,{draft,focus,isCurrent:current,
      exampleAnchor:!appLocal&&actor&&connection?this.anchor:null,allowSettings:!appLocal});
    const hermes=document.createElement('p');hermes.dataset.psHermesManualBoundary='';
    hermes.textContent='Hermes Agent (lokal): Unter Home Assistant → Einstellungen → Apps → PilotSuite → Konfiguration findest du „Hermes (lokal) · API-Passwort“. Falls das Feld fehlt, blende die optionalen Einstellungen ein. Das eigene Hermes Access Password nur dort eingeben (nicht den separaten Assist-Schlüssel); die HTTPS-Adresse https://homeassistant.local:8443 ist voreingestellt. Speichern und nur die PilotSuite-App neu starten. Danach in der PilotSuite-App unter Einstellungen → PilotSuite & Verbindung → Styx auf „Modellliste testen“ klicken. Der ausdrückliche Modelllistentest prüft HTTPS und Modellkatalog, nicht den Chat. Manuelle Hermes-Nachrichten bleiben bis zum durchgängigen Nachweis der Home-Assistant-Sitzung und des PilotSuite-Hintergrunddienstes gesperrt; keine native Textfreigabe. Hermes kann eigene Werkzeuge verwenden.';
    this.shadowRoot.append(hermes);
    const textCapability=()=>!appLocal&&current()&&!!actor&&connection?.connected===true&&!this.ownerDocument.hidden&&
      this.nativeZoneEditorAvailable()&&this.ha?.user?.is_admin===true&&
      this.ha?.panels?.['pilotsuite-zone']?.config?.pilotsuite_styx_text_preview===true;
    if(textCapability()){
      const slot=document.createElement('div');this.shadowRoot.append(slot);
      void import('/pilotsuite-single-action/styx_native_text_panel.js').then(module=>{
        if(textCapability()&&slot.isConnected)
          this.disposeStyxText=module.mountStyxNativeTextPanel({document,slot,hass:this.ha,active:textCapability});
      }).catch(()=>{slot.textContent='Freier Styx-Chat derzeit nicht bestätigt. Die lokale Zonenauskunft bleibt verfügbar.';});
    }else if(!appLocal){
      const note=document.createElement('p');note.setAttribute('role','status');
      note.textContent='Freier Textchat ist in dieser Home-Assistant-Anbindung nicht bestätigt. Die lokale Zonenauskunft bleibt verfügbar.';
      this.shadowRoot.append(note);
    }
  }
  mountBrainAssistant(slot,{active}){
    const actor=this.ha?.user?.id,connection=this.ha?.connection;
    let closed=false,textDispose=null;
    const current=()=>!closed&&slot.isConnected&&active()&&!!actor&&this.ha?.user?.id===actor&&
      this.ha?.connection===connection&&connection?.connected===true&&!this.offline&&!document.hidden;
    if(!current())return null;
    const local=this.mountNativeStyxLocal(slot,{isCurrent:current});
    if(this.dataset.pilotAppShell==='true'){
      const info=document.createElement('p'),open=document.createElement('button');
      info.textContent='Freier Styx-Chat öffnet sich in derselben PilotSuite-Ansicht. Der Suchtext wird nicht übertragen.';
      open.type='button';open.textContent='Freien Styx-Chat öffnen';
      open.onclick=()=>{if(current())this.dispatchEvent(new CustomEvent('ps-native-brain-styx-chat',{detail:{opener:open}}));};
      slot.append(info,open);
    }else{
      const textCapability=()=>current()&&this.nativeZoneEditorAvailable()&&this.ha?.user?.is_admin===true&&
        this.ha?.panels?.['pilotsuite-zone']?.config?.pilotsuite_styx_text_preview===true;
      if(textCapability()){
        const textSlot=document.createElement('div');slot.append(textSlot);
        void import('/pilotsuite-single-action/styx_native_text_panel.js').then(module=>{
          if(textCapability()&&textSlot.isConnected)textDispose=module.mountStyxNativeTextPanel({document,slot:textSlot,hass:this.ha,active:textCapability});
        }).catch(()=>{textSlot.textContent='Freier Styx-Chat derzeit nicht bestätigt.';});
      }else{
        const note=document.createElement('p');note.textContent='Freier Textchat ist in dieser Home-Assistant-Anbindung nicht bestätigt. Die lokale Zonenauskunft bleibt verfügbar.';slot.append(note);
      }
    }
    return {setDraft:value=>current()&&local.setDraft(value),dispose(){closed=true;textDispose?.();local.dispose();slot.replaceChildren();}};
  }
  async inquire(question,selection){
    const seq=++this.seq;this.draw('Styx','Aktuelle Zuordnung wird geprüft …');
    try{
      const result=await this.call('dialog',{question,...(selection?{selection}:{})});
      if(this.seq!==seq||this.offline)return;
      const button=this.draw('Styx · Zonenauskunft',result.answer);
      this.shadowRoot.querySelector('p').dataset.verdict=result.code;
      for(const row of result.choices)button(row.name,()=>this.inquire(question,row.selection));
      if(this.nativeView==='styx'){
        button('Frage bearbeiten',()=>this.showNativeStyx({draft:question,focus:true}));
        button('Neue Frage',()=>this.showNativeStyx({focus:true}));
        if(this.anchor)button('Einstellungen der zuletzt geöffneten Zone',()=>this.showNativeSettings(this.anchor));
      }
      else button('Noch einmal prüfen',()=>this.inquire(question));
    }catch{
      if(this.seq!==seq)return;
      const native=this.nativeView==='styx';
      const button=this.draw(native?'Styx · Zonenauskunft':'Styx',
        'Auskunft derzeit nicht verfügbar. Es wurde nichts erneut angefragt.');
      if(native&&!this.offline)button('Frage bearbeiten',()=>this.showNativeStyx({draft:question,focus:true}));
    }
  }
  closeNativeUtility(focus=true){
    const active=this.nativeUtility;if(!active)return;
    this.nativeUtility=null;active.dialog.close();active.dialog.remove();
    if(focus&&active.opener?.isConnected)active.opener.focus();
  }
  async openNativeUtility(id,opener,section=''){
    const routes={
      'pilotsuite-dokumentation':{module:'/pilotsuite-single-action/wiki-v1.js',tag:'ps-native-wiki',title:'Dokumentation'},
      'pilotsuite-swagger':{module:'/pilotsuite-single-action/swagger/panel-v1.js',tag:'ps-native-swagger',title:'Swagger'},
    };
    const route=routes[id],actor=this.ha?.user?.id,connection=this.ha?.connection,seq=this.seq;
    const panel=this.ha?.panels?.[id];
    if(this.dataset.pilotAppShell==='true'||!route||!actor||!connection?.connected||this.ha.user.is_admin!==true||panel?.url_path!==id||this.offline||!opener?.isConnected)return;
    this.closeNativeUtility(false);
    this.disposeAtmospherePreview?.();this.sceneAftercheckFlow?.clear();this.ruleOperationProof?.clear();
    this.pauseBrainActivity?.();
    const dialog=document.createElement('dialog'),header=document.createElement('header'),title=document.createElement('strong'),
      back=document.createElement('button'),body=document.createElement('div'),loading=document.createElement('p');
    dialog.className='ps-native-utility';dialog.setAttribute('aria-label',route.title);
    title.textContent=route.title;back.type='button';back.textContent='Zurück zu PilotSuite';
    header.append(title,back);loading.setAttribute('role','status');loading.textContent='Wird geladen …';body.append(loading);dialog.append(header,body);
    const active={id,dialog,opener,content:null};this.nativeUtility=active;
    const current=()=>this.nativeUtility===active&&dialog.isConnected&&this.seq===seq&&this.ha?.user?.id===actor&&
      this.ha.user.is_admin===true&&this.ha.connection===connection&&connection.connected===true&&!this.offline&&this.ha.panels?.[id]?.url_path===id;
    back.onclick=()=>this.closeNativeUtility();dialog.addEventListener('cancel',e=>{e.preventDefault();this.closeNativeUtility();});
    dialog.addEventListener('click',event=>{
      const link=event.composedPath().find(node=>node?.tagName==='A');
      if(!link||!current()||event.defaultPrevented||link.getAttribute('href')?.startsWith('#'))return;
      const destination=new URL(link.href,this.ownerDocument.baseURI);
      if(destination.origin!==this.ownerDocument.defaultView.location.origin)return;
      if(destination.pathname==='/pilotsuite-zone'){
        event.preventDefault();this.closeNativeUtility();
      }else if(destination.pathname==='/pilotsuite-swagger'&&id==='pilotsuite-dokumentation'){
        event.preventDefault();void this.openNativeUtility('pilotsuite-swagger',opener);
      }
    });
    this.shadowRoot.append(dialog);dialog.showModal();back.focus();
    try{
      await import(route.module);
      if(!current()){if(this.nativeUtility===active)this.closeNativeUtility(false);return;}
      const content=document.createElement(route.tag);active.content=content;
      if(id==='pilotsuite-dokumentation')content.initialSection=section==='#aenderungsverlauf'?'aenderungsverlauf':null;
      content.hass=this.ha;
      if(id==='pilotsuite-swagger')content.panel=panel;
      body.replaceChildren(content);
    }catch{if(current())loading.textContent='Ansicht ist gerade nicht verfügbar.';}
  }
  draw(title,text,{shellHeading=false,preserveRuleOperation=null}={}){
    this.nativeManagementLease?.stop(false);
    this.disposeNativeHostExit?.();this.disposeNativeHostExit=null;this.syncNativeHostExit=null;
    if(this.ruleOperationProof!==preserveRuleOperation)this.ruleOperationProof?.clear();
    this.pendingRuleFeedback?.clear();this.ruleBlueprints?.clear();
    this.disposeSensorComparison?.();this.disposeSensorReportTimes?.();this.mountedDepartureScope?.dispose();this.mountedHealthScope?.dispose();this.mountedHousePresence?.dispose();this.pendingHousePresence?.sync();this.pendingHealthScope?.sync();this.pendingDepartureScope?.sync();this.pendingAppReportTimes?.sync();this.pendingScheduleWindows?.sync();this.disposeScheduleWindows?.();
    this.pendingAnatomyOverview?.cancel();this.pendingAnatomyOverview=null;
    this.disposeLabelMetadata?.();this.disposeLabelMetadata=null;
    this.disposeAtmospherePreview?.();this.disposeAtmospherePreview=null;
    this.pendingHabitusPreview?.sync();this.disposeHabitusPreview?.();
    this.disposeHandoverDraft?.();this.disposeHandoverDraft=null;
    this.ruleStopReviewActive?.clear();this.sceneOverlapActive?.clear();this.sceneAftercheckFlow?.clear();
    this.syncNativeZoneJumps=null;this.nativeZoneJumpLeave=null;
    this.disposeRuleRunOverview?.();this.disposeRuleRunOverview=null;
    this.disposePresentationLayout?.();this.disposePresentationLayout=null;
    this.closeNativeUtility(false);
    this.nativeOriginalPresentation?.cancel();
    this.closeAppEntityDetails();
    this.disposeHouseWeatherChoices?.();
    this.disposeAiTaskCatalogue?.();this.disposeAiTaskCatalogue=null;
    this.disposeNativeZoneActivity?.();this.disposeNativeZoneActivity=null;this.disposeLegacyZoneActivity?.();this.disposeLegacyZoneActivity=null;
    this.disposeSettingsHabitus?.();this.disposeSettingsHabitus=null;
    this.disposeNativeSensorOriginalScope?.();
    this.disposeInlineHistory?.();this.disposeInlineHistory=null;
    this.disposeWorkspaceMedia?.();this.disposeWorkspaceMedia=null;this.disposeWorkspaceCameras?.();this.disposeWorkspaceCameras=null;
    this.disposeManualObservationStatus?.();this.disposeManualObservationStatus=null;
    this.disposeNativeStoreStatus?.();this.disposeNativeStoreStatus=null;this.disposeSceneRecoveryStatus?.();this.disposeSceneRecoveryStatus=null;
    this.yamlReturnCleanup?.();
    this.disposeZoneBrainReads?.();this.disposeZoneBrainReads=null;this.disposeBrain?.();this.disposeBrain=null;
    this.disposeStyxText?.();this.disposeStyxText=null;
    const root=this.shadowRoot;this.deviceTile=null;root.replaceChildren();
    if(this.dataset){if(this.nativeView==='brain')this.dataset.psBrainWorkspace='';else delete this.dataset.psBrainWorkspace;}
    const prior=this.ownedStyleSheets;
    const canAdopt=typeof CSSStyleSheet==='function'&&typeof CSSStyleSheet.prototype.replaceSync==='function'&&'adoptedStyleSheets' in root;
    if(canAdopt){root.adoptedStyleSheets=root.adoptedStyleSheets.filter(sheet=>!prior?.has(sheet));this.ownedStyleSheets=new Set();}
    const add=(tag,v)=>{
      // Stock Ingress allows application styles from self, but blocks inline
      // <style> nodes. All style values supplied by this renderer are static.
      // Keep externally adopted shell styles intact.
      if(tag==='style'&&canAdopt){
        let sheet=PILOT_STATIC_STYLES.get(v);
        if(!sheet){sheet=new CSSStyleSheet();sheet.replaceSync(v);PILOT_STATIC_STYLES.set(v,sheet);}
        this.ownedStyleSheets.add(sheet);root.adoptedStyleSheets=[...root.adoptedStyleSheets,sheet];return;
      }
      const e=document.createElement(tag);e.textContent=v;root.append(e);return e;
    };
    add('style',PILOT_WORKSPACE_THEME);
    add('style',`:host{display:block;color:var(--primary-text-color,#153135);padding:var(--ps-native-inset,clamp(18px,5vw,64px));max-width:var(--ps-native-max-width,640px);margin:auto;font:inherit;line-height:var(--ps-line-height,1.55);overflow-wrap:anywhere}small{color:var(--secondary-text-color,#436168);letter-spacing:.065em;font-weight:var(--ps-weight-action,650)}h1,h2,h3{line-height:1.2;font-weight:var(--ps-weight-heading,750)}h1{font-size:var(--ps-title,1.7rem);letter-spacing:-.035em}h2{font-size:var(--ps-section-title,1.15rem)}h3{font-size:var(--ps-card-title,1rem)}button{min-height:44px;background:var(--secondary-background-color,#edf3f4);color:var(--primary-text-color,#153135);border:1px solid var(--divider-color,#809a99);border-radius:var(--ps-radius-control,11px);padding:.65rem 1rem;font:inherit;font-size:.88rem;font-weight:var(--ps-weight-action,650);cursor:pointer;margin:8px 10px 0 0}button[type=submit],button[data-ps-action-primary]{background:var(--primary-color,#006c61);color:var(--text-primary-color,#fff);border-color:transparent}button:hover:not(:disabled){border-color:var(--primary-color,#006c61)}button:disabled{opacity:.6;cursor:default}:focus-visible{outline:3px solid var(--primary-color,#006c61);outline-offset:3px}`);
    add('style',`:host([data-ps-native-density="compact"]){--ps-gap:12px;--ps-pad:16px}.ps-settings-fields{display:flex;flex-wrap:wrap;align-items:end;gap:.45rem .8rem}.ps-settings-fields label{display:grid;gap:.25rem;min-width:min(100%,12rem);max-width:100%}.ps-appearance-savepoints{margin-block:1rem;padding-block-start:.7rem;border-top:1px solid var(--divider-color,#9baeb9)}.ps-appearance-savepoints label{display:grid;gap:.25rem;max-width:100%;margin-block:.5rem}.ps-appearance-savepoints select,.ps-settings-fields select{box-sizing:border-box;min-width:0;width:100%;min-height:44px;font:inherit;max-width:100%;padding:.4rem;border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-control,.65rem);background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135)}`);
    add('style',`:host([data-ps-brain-workspace]){box-sizing:border-box;width:100%;max-width:var(--ps-native-max-width,1200px);padding:var(--ps-native-inset,clamp(12px,2.5vw,36px))}`);
    add('style',`.ps-entity-glyph{display:inline-flex;flex:0 0 auto;min-width:1.15em;justify-content:center;align-items:center;margin-inline-end:.32em;line-height:1;color:var(--primary-text-color,#153135);font-size:1em}.ps-entity-glyph:before{content:attr(data-ps-glyph-symbol);white-space:nowrap}.metric-grid dt .ps-entity-glyph{margin-inline-end:0}.ps-entity-glyph[data-ps-entity-glyph=carbon_dioxide]{font-size:.83em;font-weight:750}`);
    add('style',`.device-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:var(--ps-gap,.75rem);align-items:stretch;margin:.45rem 0 1rem}.metric-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.6rem;margin:1.15rem 0}.metric-grid>div{border:1px solid var(--divider-color,#a9bbbd);background:var(--card-background-color,#fff);border-radius:var(--ps-radius-inset,.9rem);padding:.65rem .8rem}.metric-grid dt{display:flex;align-items:center;gap:.45rem;font-size:.86rem}.metric-grid dd{margin:.25rem 0 0;font-size:1.35rem;font-weight:750;font-variant-numeric:tabular-nums}.dim-level{display:block;max-width:20rem;margin:1rem 0}.dim-level input{display:block;width:100%;height:44px;accent-color:var(--primary-color,#006c61);margin:0}.dim-level input:focus-visible{outline:3px solid #e6a439}.zone-menu{margin:.5rem 0 1rem}.zone-menu>summary{cursor:pointer;min-height:44px;display:list-item;padding:.5rem .3rem;font-weight:650}.zone-menu nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9.5rem),1fr));gap:.3rem}.zone-menu nav button{margin:0;min-height:44px;padding:.45rem .65rem;background:var(--card-background-color,#fff);color:inherit;border:1px solid var(--divider-color,#809a99);box-shadow:none}`);
    add('style',`.ps-zone-presence-first{justify-content:flex-start;gap:.3rem .6rem;margin:.28rem 0 .45rem}`);
    add('style',`.ps-zone-sensor-health:not([hidden]){display:flex;flex-wrap:wrap;gap:.22rem .45rem;margin:.5rem 0;color:var(--secondary-text-color,#436168);font-size:.875rem;overflow-wrap:anywhere}.ps-zone-sensor-health strong{color:var(--primary-text-color,#153135)}.ps-zone-sensor-health span:last-child{flex-basis:100%}`);
    add('style',`.ps-zone-summary .metric-grid{display:flex;flex-wrap:wrap}.ps-zone-summary .metric-grid>div{box-sizing:border-box;flex:1 1 min(100%,14rem);min-inline-size:0;max-inline-size:min(100%,19rem)}`);
    add('style',`.ps-atmosphere-preview{margin:.5rem 0;overflow-wrap:anywhere}.ps-atmosphere-preview button{min-height:44px;max-width:100%;margin:0 .4rem .35rem 0}.ps-atmosphere-preview [role=status]{margin:.2rem 0;font-size:.875rem}`);
    add('style',`[data-ps-sensor-failure-impact]{margin:.55rem 0;overflow-wrap:anywhere}[data-ps-sensor-failure-impact] button{min-height:44px;max-width:100%;white-space:normal;overflow-wrap:anywhere}.ps-sensor-failure-impact ul{padding-inline-start:1.15rem}.ps-sensor-failure-impact p{font-size:.875rem}`);
    add('style',`.ps-finite-accounting{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9.75rem),1fr));gap:.35rem;margin:.5rem 0}.ps-finite-accounting>div{min-width:0;padding:.45rem .55rem;border-radius:var(--ps-radius-inset,.65rem);background:var(--secondary-background-color,#eef4f7);border:1px solid var(--divider-color,#a9bbbd);overflow-wrap:anywhere}.ps-finite-accounting dt{font-size:.84rem;line-height:1.35}.ps-finite-accounting dd{margin:.16rem 0 0;font-weight:650;font-variant-numeric:tabular-nums}`);
    add('style',`.ps-weather-choices ul{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.3rem .6rem;list-style:none;padding:0}.ps-weather-choices li{padding:.35rem .5rem;min-width:0;overflow-wrap:anywhere;border-radius:var(--ps-radius-inset,.65rem);background:var(--secondary-background-color,#eef4f7)}.ps-weather-choices li span{color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-weather-edit{display:grid;gap:.45rem;min-width:0}.ps-weather-edit select{display:block;min-height:44px;max-width:100%;width:min(100%,26rem);font-size:max(16px,1em)}.ps-weather-edit button{justify-self:start;min-height:44px;max-width:100%;white-space:normal;overflow-wrap:anywhere}.ps-weather-edit p{overflow-wrap:anywhere}`);
    add('style',`[data-ps-house-weather]{display:flex;flex-wrap:wrap;align-items:baseline;gap:.22rem .45rem;margin:.5rem 0;color:var(--secondary-text-color,#436168);font-size:.875rem;overflow-wrap:anywhere}[data-ps-house-weather] strong{color:var(--primary-text-color,#153135);font-weight:650}.ps-house-weather-condition{display:flex;flex-wrap:wrap;align-items:baseline;gap:.22rem .45rem;min-width:0;max-width:100%}.ps-house-weather-time{font-size:.78rem;line-height:1.35;max-width:100%;overflow-wrap:anywhere}[data-ps-house-weather] [aria-hidden=true]:not([hidden]){font-size:1.04em}`);
    add('style',`[data-ps-presence-summary]:not([hidden]){display:flex;flex-wrap:wrap;gap:.22rem .7rem;align-items:center;font-size:.86rem}[data-presence-summary-state]{display:inline-flex;align-items:baseline;gap:.3rem;max-width:100%;overflow-wrap:anywhere}[data-presence-summary-state]::before{content:'';flex:none;width:.55rem;height:.55rem;margin:auto 0;border-radius:50%;background:#697783}[data-presence-summary-state=on]::before{background:#198576}[data-presence-summary-state=unknown]::before{background:#ad6d1c}.ps-presence-coverage{display:flex;flex-wrap:wrap;align-items:center;gap:.22rem .5rem;flex-basis:100%;min-width:0;color:var(--secondary-text-color,#436168);font-size:.82rem;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.ps-presence-coverage-track{display:block;flex:0 1 4.5rem;min-width:2.5rem;height:.45rem;border:1px solid var(--ps-line,var(--divider-color,#a9bbbd));background:var(--ps-soft,var(--secondary-background-color,#eef4f7));border-radius:1rem;overflow:hidden}.ps-presence-coverage-fill{display:block;height:100%;background:var(--ps-accent,var(--primary-color,#17617e));border-radius:1rem}`);
    add('style',`.ps-metric-order-note{font-size:.78rem;color:var(--secondary-text-color,#436168);margin:.4rem 0}.ps-metric-order-note button,.metric-grid .ps-metric-order-actions button{font-size:.78rem;min-height:44px;margin:0;padding:.3rem .5rem}.metric-grid .ps-metric-order-actions{display:flex;flex-wrap:wrap;gap:.25rem;font-size:.78rem}.ps-metric-order-actions button[hidden]{display:none!important}.ps-metric-order-actions button[aria-disabled=true],.ps-metric-order-note button[aria-disabled=true]{opacity:.55}.ps-metric-order-actions button[aria-pressed=true]{border-color:var(--primary-color,#006c61)}`);
    add('style',`.metric-grid[data-ps-summary-density=compact]{gap:.35rem}.metric-grid[data-ps-summary-density=compact]>div{padding:.35rem .5rem}.metric-grid[data-ps-summary-density=compact] .ps-inline-history{min-height:44px}`);
    add('style',`.ps-summary-history-cursor{margin:.35rem 0;min-width:0}.ps-summary-history-cursor[hidden],.ps-summary-history-cursor>div[hidden]{display:none!important}.ps-summary-history-cursor button{margin:.15rem 0;min-height:44px}.ps-summary-history-cursor>div{border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-inset,.9rem);padding:.55rem .65rem;display:grid;gap:.22rem;max-width:38rem}.ps-summary-history-cursor p{font-size:.82rem;margin:0;color:var(--secondary-text-color,#436168)}.ps-summary-history-cursor label{display:grid;font-size:.88rem;min-width:0;gap:.15rem}.ps-summary-history-cursor input{box-sizing:border-box;width:100%;min-width:0;min-height:44px;accent-color:var(--primary-color,#006c61)}.ps-summary-history-cursor time,.ps-inline-history-cursor-note{font-size:.82rem;font-weight:650;line-height:1.35;overflow-wrap:anywhere;white-space:normal}.ps-summary-history-cursor button{justify-self:start}.ps-inline-history-cursor-note{display:block;color:var(--primary-text-color,#153135)}`);
    add('style',`.ps-sensor-comparison,.ps-sensor-comparison .ps-settings-fields{min-width:0;max-width:100%;overflow-wrap:anywhere}.ps-sensor-comparison .ps-settings-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr));align-items:end;gap:.45rem .8rem}.ps-sensor-comparison .ps-settings-fields[hidden]{display:none}.ps-sensor-comparison .ps-settings-fields label{min-width:0;max-width:100%;grid-template-columns:minmax(0,1fr)}.ps-sensor-comparison .ps-settings-fields select{box-sizing:border-box;min-width:0;width:100%;max-width:100%;overflow:hidden;text-overflow:ellipsis}.ps-sensor-comparison .ps-settings-fields button{grid-column:1/-1;justify-self:start;max-width:100%;margin:0}.ps-sensor-comparison button[aria-disabled=true]{opacity:.6;cursor:default}.ps-sensor-comparison time{overflow-wrap:anywhere}`);
    add('style',`.ps-history-cursor-gallery-context{display:flex;flex-wrap:wrap;align-items:center;gap:.22rem .45rem;margin:.35rem 0 .55rem;font-size:.82rem;color:var(--primary-text-color,#153135)}.ps-history-cursor-gallery-context[hidden]{display:none!important}.ps-history-cursor-gallery-context time{font-weight:650;overflow-wrap:anywhere;min-width:0}.ps-history-cursor-gallery-context button{margin:0;min-height:44px;padding:.3rem .6rem}`);
    add('style',`.metric-grid .ps-light-reference{font-size:.8125rem;font-weight:500;line-height:1.35;color:var(--secondary-text-color,#436168);overflow-wrap:anywhere;white-space:normal}.metric-grid .ps-inline-history{display:grid;gap:.22rem;width:100%;margin:0;padding:.28rem .3rem;box-sizing:border-box;text-align:start;min-width:0;color:var(--primary-color,#006c61);background:transparent;border-color:transparent}.ps-inline-history-plot{display:grid;gap:.15rem;min-height:44px;align-content:center;font-size:.72rem;color:var(--secondary-text-color,#436168)}.ps-inline-history-plot svg{display:block;width:100%;height:40px;color:var(--primary-color,#006c61)}.ps-inline-history-caption,.ps-inline-history-stamp{font-size:.68rem;line-height:1.3;font-weight:500;overflow-wrap:anywhere}[data-ps-sensor-reading][hidden]{display:none!important}[data-ps-sensor-reading][data-ps-history-distinct]::before{content:'Aktuell: ';font-size:.72em;font-weight:500}`);
    add('style',`[data-ps-location-heading]{scroll-margin-block-start:1rem}[data-ps-location-heading]:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:.25rem;border-radius:.2rem}`);
    add('style',`h1[data-ps-location-heading="zone"]{min-width:0;max-width:100%;overflow-wrap:anywhere}h1[data-ps-location-heading="zone"]:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:.15rem;border-radius:.28rem;background:var(--secondary-background-color,#eef4f7)}`);
    add('style',`.ps-brain-activity-controls{display:flex;flex-wrap:wrap;align-items:center;gap:.45rem;margin:.5rem 0}.ps-brain-activity-controls label,.ps-brain-activity-controls select{max-inline-size:100%}.ps-brain-activity-controls .brain-route-caption{flex-basis:100%;margin:0}.ps-brain-activity-controls .brain-route-caption:empty{display:none}`);
    add('style',`.ps-run-evidence{min-width:0;margin:.35rem 0;border-top:1px solid var(--divider-color,#9baeb9);padding-top:.2rem}.ps-run-evidence summary{cursor:pointer;min-height:44px;display:list-item;align-content:center;color:var(--primary-color,#006c61);font-weight:650}.ps-run-evidence-entry{min-width:0;overflow-wrap:anywhere;margin:.45rem 0}.ps-run-evidence dd{overflow-wrap:anywhere}.ps-run-evidence button{min-height:44px;max-width:100%}.ps-run-evidence [hidden]{display:none!important}`);
    add('style',`.ps-run-check:not([hidden]){display:inline-block;margin:.35rem 0;padding:.2rem .5rem;border-radius:.45rem;background:var(--secondary-background-color,#eef4f7);color:var(--secondary-text-color,#436168);font-size:.82rem}.ps-run-message{margin:.35rem 0;color:var(--secondary-text-color,#436168)}.ps-zone-runs button[aria-disabled=true]{opacity:.62;cursor:progress}.ps-run-list{list-style:none;padding:0;margin:.45rem 0}.ps-run-list li{margin:.45rem 0;padding:.6rem .65rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.7rem;background:var(--card-background-color,#fff);overflow-wrap:anywhere}.ps-run-list li p{margin:.2rem 0 .4rem}.ps-run-fields{display:grid;grid-template-columns:minmax(0,auto) minmax(0,1fr);gap:.2rem .65rem;margin:.5rem 0}.ps-run-fields dt,.ps-run-caveat{color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-run-fields dt{max-inline-size:8rem}.ps-run-fields dd{margin:0;min-width:0}.ps-run-fields dt:nth-of-type(2)+dd{font-weight:650}.ps-run-list li time{font-variant-numeric:tabular-nums;font-weight:650}.ps-run-list li button{margin:0;min-height:44px;max-width:100%}`);
    add('style',`.ps-device-original-detail{box-sizing:border-box;min-height:44px;max-width:100%;margin:.25rem 0 0;padding:.28rem .4rem;background:transparent;color:var(--primary-color,#006c61);border-color:transparent;box-shadow:none;text-decoration:underline;text-underline-offset:.18em;text-align:start;white-space:normal;overflow-wrap:anywhere}.ps-device-original-detail[hidden]{display:none}`);
    add('style',`.ps-workspace-sensors .ps-sensor-compact-history{grid-column:1/-1;min-width:0;text-align:start;padding:.4rem .55rem;border:1px solid var(--divider-color,#a9bbbd);border-radius:.5rem;font-size:.81rem;color:var(--primary-color,#006c61)}.ps-sensor-compact-history svg{display:block;width:100%;height:64px}.ps-sensor-compact-history .ps-inline-history-stamp{display:block}@media(max-width:600px){.ps-workspace-sensors dl>div[data-history-available][data-compact-history]:not([data-subroom-history]){grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)}.ps-workspace-sensors [data-compact-history]:not([data-subroom-history]) .ps-sensor-history-action{grid-column:1/-1;min-width:0}}`);
    add('style',`.ps-workspace-sensors{margin:.8rem 0 1.15rem;border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-panel,1rem);padding:0 .8rem;background:var(--card-background-color,#fff)}.ps-workspace-sensors summary{min-height:44px;align-content:center;cursor:pointer;font-weight:650}.ps-workspace-sensors dl{margin:0 0 .45rem}.ps-workspace-sensors dl>div{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);align-items:baseline;gap:.45rem;padding:.45rem 0;border-top:1px solid var(--divider-color,#a9bbbd);overflow-wrap:anywhere}.ps-workspace-sensors dt{color:var(--secondary-text-color,#436168)}.ps-workspace-sensors dd{margin:0;text-align:end;font-weight:650;font-variant-numeric:tabular-nums}.ps-sensor-history-link{min-height:44px;margin:.2rem 0}.ps-workspace-sensors dl>div[data-history-available]{grid-template-columns:minmax(0,1.35fr) minmax(0,1fr) max-content;align-items:center;gap:.45rem}.ps-workspace-sensors .ps-sensor-history-action{display:flex;flex-wrap:wrap;gap:.3rem}.ps-sensor-history-action :is(.ps-sensor-history-link,.ps-native-entity-details){min-width:44px;min-height:44px;margin:0;padding:.3rem .42rem;border:1px solid var(--divider-color,#a9bbbd);background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135);box-shadow:none;font-size:.81rem}.ps-workspace-sensors [hidden]{display:none!important}.ps-sensor-search input{font-size:max(16px,1em)}.ps-sensor-search p{color:var(--secondary-text-color,#436168);font-size:.875rem}`);
    add('style',`.ps-workspace-sensors dl{display:flex;flex-wrap:wrap;align-items:flex-start;gap:.65rem;margin:0 0 .65rem}.ps-workspace-sensors dl>div,.ps-workspace-sensors dl>div[data-history-available]{flex:1 1 min(100%,14rem);grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);align-content:start;align-items:start;gap:.45rem;padding:.65rem;border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-control,.65rem);min-width:0;max-inline-size:min(100%,19rem);box-sizing:border-box}.ps-workspace-sensors dl>div[data-compact-history][data-history-available]:not([data-subroom-history]){grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)}.ps-workspace-sensors dt,.ps-workspace-sensors [data-ps-sensor-reading]{color:var(--primary-text-color,#153135);font-size:var(--ps-card-title,1rem);font-weight:650}.ps-workspace-sensors dt,.ps-workspace-sensors [data-ps-sensor-reading]{min-width:0;overflow-wrap:anywhere;word-break:normal}.ps-workspace-sensors .ps-sensor-history-action{grid-column:1/-1;min-width:0}.ps-workspace-sensors .ps-sensor-compact-history{text-align:start;background:var(--secondary-background-color,#eef4f7);border:0;padding:0}.ps-sensor-inline-link{display:grid;min-width:0;width:100%;margin:0;gap:.22rem;text-align:start;padding:.3rem .4rem;background:transparent;border-color:transparent}.ps-sensor-compact-plot{display:grid;align-content:center;min-height:44px}.ps-sensor-compact-history svg,.ps-inline-history-plot svg{width:100%;height:auto;max-height:96px}.ps-sensor-compact-history .ps-inline-history-stamp{font-size:.8125rem;color:var(--secondary-text-color,#436168)}`);
    add('style',`.ps-zone-search button[aria-pressed]{min-height:44px;background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135);border:1px solid var(--divider-color,#9baeb9);box-shadow:none}.ps-zone-search button[aria-pressed=true]{background:var(--ps-accent-soft,#bcebe2);color:var(--primary-color,#174c45);font-weight:750}`);
    add('style',`.ps-zone-list>li[hidden],.ps-zone-search [hidden]{display:none!important}.ps-zone-search .ps-zone-search-status{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.25rem .65rem}.ps-zone-search .ps-zone-search-status p{color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-zone-search .ps-zone-search-status button{margin:0 0 .1rem;padding:.3rem .6rem}.zone-rule-search.ps-zone-search input{font-size:max(16px,1em)}`);
    add('style',`.ps-zone-search-status>.ps-zone-filter-chips{display:flex;flex-wrap:wrap;gap:.32rem;max-width:100%;min-width:0}.ps-zone-search-status>.ps-zone-filter-chips>button,.ps-zone-search-status>.ps-zone-filter-chips~button{box-sizing:border-box;min-width:44px;min-height:44px}.ps-zone-search-status>.ps-zone-filter-chips>button{margin:0;padding:.3rem .6rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.7rem;background:var(--card-background-color,#fff);color:var(--primary-text-color,#182c32);font-size:.875rem;line-height:1.2;text-align:start;white-space:normal;overflow-wrap:anywhere}.ps-zone-search-status>.ps-zone-filter-chips>button[aria-pressed=true]{border:2px solid currentColor;padding:calc(.3rem - 1px) calc(.6rem - 1px);background:var(--ps-accent-soft,var(--secondary-background-color,#eef4f7));font-weight:750}.ps-zone-search-status>.ps-zone-filter-chips>button:focus-visible{outline:2px solid currentColor;outline-offset:2px}@media(max-width:365px){.ps-zone-search-status>.ps-zone-filter-chips{flex:1 0 100%;display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.ps-zone-search-status>.ps-zone-filter-chips>button:nth-child(3 of button:not([hidden])){grid-column:1/-1}}`);
    add('style',`.ps-zone-filter-chips>button>.ps-zone-filter-count{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-width:1.28rem;margin-inline-start:.3rem;padding:.04rem .23rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.45rem;background:var(--secondary-background-color,#eef4f7);color:var(--primary-text-color,#182c32);font-size:.73rem;font-weight:750;font-variant-numeric:tabular-nums;line-height:1.15;vertical-align:baseline;white-space:nowrap}.ps-zone-filter-chips>button>.ps-zone-filter-count[hidden]{display:none!important}`);
    add('style',`.ps-zone-search .ps-zone-search-status>.ps-zone-reset-filters{box-sizing:border-box;min-width:44px;min-height:44px;margin:0;padding:.3rem .6rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.7rem;background:transparent;color:var(--primary-text-color,#182c32);font-size:.875rem;line-height:1.2;white-space:normal;overflow-wrap:anywhere}.ps-zone-search .ps-zone-search-status>.ps-zone-reset-filters:hover{background:var(--secondary-background-color,#eef4f7)}.ps-zone-search .ps-zone-search-status>.ps-zone-reset-filters:focus-visible{outline:2px solid currentColor;outline-offset:2px}@media(max-width:365px){.ps-zone-search-status:has(>.ps-zone-reset-filters:not([hidden]))>button:is(.ps-zone-reset-filters,:last-child){max-width:calc((100% - .65rem)/2);margin:0;align-self:stretch;white-space:normal;overflow-wrap:anywhere}}`);
    add('style',`.ps-entity-detail-dialog{box-sizing:border-box;width:min(34rem,calc(100% - 1rem));max-height:85vh;overflow:auto;overflow-wrap:anywhere;padding:1rem;color:var(--primary-text-color,#153135);background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#9baeb9);border-radius:1rem}.ps-entity-detail-dialog::backdrop{background:#0007}.ps-entity-detail-dialog button{min-height:44px;margin:.3rem 0}.ps-entity-detail-dialog h2{margin-top:0}`);
    add('style',`.ps-membership-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:.5rem .75rem;margin:.5rem 0}.ps-membership-filters>label{display:grid;align-content:start;gap:.2rem;min-width:0}.ps-membership-filters>label[hidden]{display:none}.ps-membership-filters input,.ps-membership-filters select{box-sizing:border-box;width:100%;min-width:0;min-height:44px;font:inherit;font-size:max(16px,1em);color:var(--primary-text-color,#153135);background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-control,11px);padding:.45rem .6rem}`);
    add('style',`.ps-subrooms>p{margin:0 0 .45rem;color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-subrooms .ps-subroom-list{margin:.45rem 0;gap:.45rem}.ps-subroom-list>li{min-width:0}.ps-subrooms .ps-subroom-list button{min-height:44px;gap:.45rem;padding:.65rem .75rem}.ps-subrooms .ps-subroom-list .ps-zone-chevron{grid-row:1}.ps-subroom-list button:hover{border-color:var(--primary-color,#006c61)}`);
    add('style',`.ps-workspace-section[data-ps-section="app-maintenance"]{min-width:0;margin:1.35rem 0 1rem;padding-block-start:.9rem;border-block-start:1px solid var(--divider-color,#9baeb9)}.ps-workspace-section[data-ps-section="app-maintenance"]>h2{font-size:1.04rem;line-height:1.3;margin:0 0 .28rem}.ps-workspace-section[data-ps-section="app-maintenance"] p{color:var(--secondary-text-color,#436168);font-size:.875rem;line-height:1.4;margin:0 0 .35rem;overflow-wrap:anywhere}.ps-workspace-section[data-ps-section="app-maintenance"] .ps-app-maintenance-link{display:inline-flex;align-items:center;box-sizing:border-box;min-height:44px;min-width:44px;max-width:100%;margin:0;padding:.35rem .65rem;background:transparent;color:var(--primary-text-color,#182c32);border:1px solid var(--divider-color,#9baeb9);border-radius:.6rem;font-size:.875rem;font-weight:650;line-height:1.25;text-decoration:underline;text-underline-offset:.18em;white-space:normal;overflow-wrap:anywhere}.ps-workspace-section[data-ps-section="app-maintenance"] .ps-app-maintenance-link:hover{background:var(--secondary-background-color,#eef4f7)}.ps-workspace-section[data-ps-section="app-maintenance"] .ps-app-maintenance-link:focus-visible{outline:2px solid currentColor;outline-offset:2px}`);
    add('style',`.ps-app-maintenance-link{display:inline-flex;align-items:center;min-height:44px;max-width:100%;overflow-wrap:anywhere;color:var(--primary-color,#006c61);text-underline-offset:.18em}`);
    add('style',`.ps-location-nav{display:grid;gap:.45rem;margin:.75rem 0 1rem}.ps-location-back,.ps-location-views{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem .5rem}.ps-location-nav button{max-width:100%;margin:0;padding:.4rem .65rem;background:var(--card-background-color,#fff);border-color:var(--divider-color,#9baeb9);min-height:44px;text-align:start;white-space:normal;overflow-wrap:anywhere}.ps-location-back button{padding-inline:.25rem .4rem;border-color:transparent;background:transparent;color:var(--primary-color,#006c61);text-decoration:underline;text-underline-offset:.18em}.ps-location-back button:hover:not(:disabled){border-color:transparent;background:var(--secondary-background-color,#eef4f7)}.ps-location-views{padding-block-start:.45rem;border-top:1px solid var(--divider-color,#9baeb9)}`);
    add('style',`.ps-brain-editor-back{display:inline-flex;align-items:center;gap:.32rem;box-sizing:border-box;min-width:44px;min-height:44px;max-width:100%;margin:0 0 .25rem;padding:.35rem .45rem;border:1px solid transparent;border-radius:var(--ps-radius-control,.65rem);background:transparent;color:var(--primary-color,#006c61);font-size:.875rem;line-height:1.3;text-align:start;text-decoration:underline;text-underline-offset:.18em;white-space:normal;overflow-wrap:anywhere}.ps-brain-editor-back:before{content:'';flex:0 0 .37rem;width:.37rem;height:.37rem;border-inline-start:1px solid currentColor;border-block-end:1px solid currentColor;transform:rotate(45deg);margin-inline-start:.1rem}.ps-brain-editor-back:hover:not(:disabled){border-color:transparent;background:var(--secondary-background-color,#eef4f7)}.ps-brain-editor-back:focus-visible{outline:2px solid currentColor;outline-offset:2px}`);
    add('style',`.zone-rule-search.ps-device-finder{margin:.45rem 0 .75rem}.ps-device-finder summary{cursor:pointer;min-height:44px;align-content:center;color:var(--primary-color,#006c61)}.zone-rule-search.ps-device-finder input{font-size:max(16px,1em)}.ps-device-finder ul{list-style:none;padding:0;margin:.35rem 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr));gap:.3rem}.ps-device-finder li{min-width:0}.ps-device-finder .ps-device-finder-status{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.2rem .65rem}.ps-device-finder-status p{flex:1 1 11rem;color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-device-finder [hidden]{display:none!important}.ps-device-finder button{min-height:44px;margin:0;text-align:start;padding:.4rem .65rem;background:var(--card-background-color,#fff);overflow-wrap:anywhere}.ps-device-finder ul button{width:100%;display:flex;align-items:center;justify-content:space-between;gap:.5rem}.ps-device-finder ul button small{display:block;color:var(--secondary-text-color,#436168);font-size:.875rem;font-weight:500}.ps-device-finder-arrow{flex:none;color:var(--secondary-text-color,#436168);font-size:1.25rem}ps-zone-action[data-ps-device-card]{scroll-margin-block-start:1rem}ps-zone-action[data-ps-device-card]:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:.15rem;border-radius:var(--ps-radius-panel,1rem)}`);
    add('style',`.ps-device-finder>.ps-device-finder-enter-hint{display:block;width:fit-content;max-width:100%;margin:.08rem 0 .3rem;color:var(--secondary-text-color,#436168);font-size:.82rem;font-weight:650;line-height:1.35;overflow-wrap:anywhere}.ps-device-finder>.ps-device-finder-enter-hint[hidden]{display:none!important}`);
    add('style',`.ps-zone-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:var(--ps-gap,.75rem);list-style:none;padding:0;margin:1.15rem 0}.ps-zone-list button,.ps-zone-context{background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-panel,1rem);padding:var(--ps-pad,1rem)}.ps-zone-list button{display:grid;width:100%;height:100%;grid-template-columns:minmax(0,1fr) auto;gap:.45rem;align-items:center;text-align:start;margin:0}.ps-zone-list strong{font-size:var(--ps-card-title,1rem);grid-column:1}.ps-zone-chevron{grid-column:2;grid-row:1/span 2;color:var(--secondary-text-color,#436168);font-size:1.4rem}.ps-zone-presence{display:inline-flex;align-items:center;gap:.45rem;inline-size:max-content;max-inline-size:100%;box-sizing:border-box;padding:.15rem .55rem;border-radius:20px;font-size:.875rem;font-weight:650;line-height:1.35;overflow-wrap:normal;word-break:normal;hyphens:none;background:var(--secondary-background-color,#eef4f7)}.ps-zone-presence:before{content:'';flex:0 0 .45rem;height:.45rem;border:1px solid currentColor;border-radius:50%}.ps-zone-open .ps-zone-presence:is([data-state=on],[data-state=off]){white-space:nowrap}.ps-zone-presence[data-state=on]{color:var(--ps-status-active,#174c45);background:var(--ps-status-active-bg,var(--ps-accent-soft,#bcebe2))}.ps-zone-presence[data-state=on]:before{background:currentColor}.ps-zone-presence[data-state=unknown]{background:transparent;color:var(--secondary-text-color,#436168);outline:1px dashed var(--divider-color,#9baeb9);outline-offset:-1px}.ps-zone-presence[data-state=unknown]:before{border-style:dashed}.ps-zone-context{margin:.75rem 0}.ps-zone-context>p,.ps-zone-context details p{margin:0 0 .3rem;color:var(--secondary-text-color,#436168)}.ps-zone-context summary{cursor:pointer;min-height:44px;align-content:center;font-size:.87rem;font-weight:650}.ps-zone-summary h2{margin:0 0 .45rem;font-size:1.04rem}.ps-zone-summary-presence{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.32rem .6rem}.ps-zone-summary-presence p{margin:0;color:var(--secondary-text-color,#436168);font-size:.875rem;overflow-wrap:anywhere}.ps-zone-summary .metric-grid{margin:.65rem 0 .25rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,7.3rem),1fr))}.ps-zone-summary .metric-grid>div{background:var(--secondary-background-color,#eef4f7);padding:.5rem .65rem;overflow-wrap:anywhere}.ps-zone-summary .metric-grid dd{font-size:clamp(1rem,4vw,1.3rem)}`);
    add('style',`.ps-zone-search-rooms{grid-column:1/-1;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr));align-items:start;gap:.15rem .4rem;min-width:0;margin:0 .55rem .2rem;padding:.38rem 0 0;border-block-start:1px solid var(--divider-color,#9baeb9)}.ps-zone-search-rooms[hidden],.ps-zone-search-rooms>button[hidden]{display:none!important}.ps-zone-search-rooms-label{grid-column:1/-1;color:var(--secondary-text-color,#436168);font-size:.77rem;font-weight:650;line-height:1.3;padding-inline:.35rem}.ps-zone-list .ps-zone-search-rooms>button{box-sizing:border-box;min-width:0;min-height:44px;padding:.35rem .45rem;border:1px solid transparent;border-radius:.5rem;background:transparent;color:var(--primary-text-color,#182c32);font-size:.86rem;line-height:1.25;overflow-wrap:anywhere;white-space:normal}.ps-zone-list .ps-zone-search-rooms>button:after{content:'';width:.34rem;height:.34rem;border-block-start:1px solid currentColor;border-inline-end:1px solid currentColor;transform:rotate(45deg);margin-inline-end:.15rem}.ps-zone-list .ps-zone-search-rooms>button:hover,.ps-zone-list .ps-zone-search-rooms>button:focus-visible{background:var(--secondary-background-color,#eef4f7)}.ps-zone-list .ps-zone-search-rooms>button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}`);
    add('style',`.ps-zone-search-rooms.ps-zone-search-devices{margin-block-end:.1rem}.ps-zone-search-devices>.ps-zone-search-rooms-label{display:flex;align-items:center;gap:.38rem}.ps-zone-search-devices>.ps-zone-search-rooms-label:before{content:'';flex:0 0 .58rem;box-sizing:border-box;width:.58rem;height:.58rem;border:1px solid currentColor;border-radius:48% 48% 43% 43%;box-shadow:0 .2rem 0 -.13rem currentColor;transform:translateY(-.04rem)}.ps-zone-search-rooms.ps-zone-search-devices>button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}`);
    add('style',`.ps-zone-search-devices[data-search-device-kind="outlet"]>.ps-zone-search-rooms-label:before{flex-basis:.74rem;width:.74rem;height:.67rem;border-radius:.16rem;box-shadow:none;background:radial-gradient(circle at 30% 50%,currentColor 0 .065rem,transparent .075rem),radial-gradient(circle at 70% 50%,currentColor 0 .065rem,transparent .075rem);transform:none}`);
    add('style',`.ps-zone-search-devices[data-search-device-kind="history"]>.ps-zone-search-rooms-label:before{flex-basis:.74rem;width:.74rem;height:.67rem;border:0;border-inline-start:1px solid currentColor;border-block-end:1px solid currentColor;border-radius:0;box-shadow:none;background:linear-gradient(currentColor,currentColor) 21% bottom/1px 33% no-repeat,linear-gradient(currentColor,currentColor) 50% bottom/1px 58% no-repeat,linear-gradient(currentColor,currentColor) 81% bottom/1px 88% no-repeat;transform:none}`);
    add('style',`.ps-zone-search-devices[data-search-device-kind="scene"]>.ps-zone-search-rooms-label:before{flex-basis:.57rem;width:.57rem;height:.49rem;margin-inline-end:.15rem;border-radius:.09rem;background:var(--card-background-color,#fff);box-shadow:.14rem -.13rem 0 -.04rem var(--card-background-color,#fff),.14rem -.13rem 0 0 currentColor;transform:translateY(.04rem)}`);
    add('style',`.ps-zone-search-devices[data-search-device-kind="climate"]>.ps-zone-search-rooms-label:before{flex-basis:.74rem;width:.74rem;height:.85rem;border:0;border-radius:0;box-shadow:none;background:radial-gradient(circle at 50% 73%,transparent 0 .1rem,currentColor .11rem .16rem,transparent .17rem),linear-gradient(to right,currentColor 0 1px,transparent 1px calc(100% - 1px),currentColor calc(100% - 1px)) center .05rem/.26rem .46rem no-repeat,linear-gradient(currentColor,currentColor) center .05rem/.25rem 1px no-repeat;transform:none}`);
    add('style',`.ps-zone-search-devices[data-search-device-kind="vacuum"]>.ps-zone-search-rooms-label:before{flex-basis:.78rem;width:.78rem;height:.61rem;border-radius:50%;box-shadow:none;background:radial-gradient(circle at 50% 34%,currentColor 0 .065rem,transparent .08rem),linear-gradient(currentColor,currentColor) center 72%/61% 1px no-repeat;transform:none}`);
    add('style',`.ps-zone-climate-summary{grid-column:1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:.25rem .4rem;min-width:0;line-height:1.2}.ps-zone-climate-item{display:flex;flex-direction:column;gap:.12rem;min-width:0;overflow-wrap:anywhere}.ps-zone-climate-summary:not(:has(>.ps-zone-climate-item:not([hidden])+.ps-zone-climate-item:not([hidden])))>.ps-zone-climate-item:not([hidden]){grid-column:1/-1}.ps-zone-climate-item:not([hidden])+.ps-zone-climate-item:not([hidden]){padding-inline-start:.4rem;border-inline-start:1px solid var(--divider-color,#9baeb9)}.ps-zone-climate-label{color:var(--secondary-text-color,#436168);font-size:.77rem;font-weight:550}.ps-zone-climate-value{color:var(--primary-text-color,#182c32);font-size:.96rem;font-weight:750;font-variant-numeric:tabular-nums}.ps-zone-climate-summary:has(>.ps-zone-climate-item):not(:has(>.ps-zone-climate-item:not([hidden]))),.ps-zone-climate-item[hidden]{display:none!important}`);
    add('style',`.ps-sensor-report-times{grid-column:1/-1;min-width:0;margin:0;font-size:.78rem;line-height:1.35;overflow-wrap:anywhere}.ps-sensor-report-times>details{min-width:0;border-block-start:1px solid var(--ps-line,var(--divider-color,#a9bbbd));padding-block-start:.25rem}.ps-sensor-report-times summary{cursor:pointer;font-weight:600}.ps-sensor-report-times p{margin:.25rem 0}.ps-sensor-report-times dl{display:block!important;min-width:0;margin:.25rem 0}.ps-sensor-report-times dl dt,.ps-sensor-report-times dl dd{display:block!important;margin:0;text-align:start;min-width:0;font-size:inherit;white-space:normal;overflow-wrap:anywhere}.ps-sensor-report-times dl dd{margin-block-end:.25rem}.ps-sensor-report-times time{white-space:normal;overflow-wrap:anywhere}`);
    add('style',`.ps-zone-list>.ps-zone-favorite-entry{display:grid;grid-template-columns:minmax(0,1fr) 44px;align-items:center;gap:.32rem;padding:.3rem;min-width:0;background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-panel,1rem)}.ps-zone-favorite-entry>.ps-zone-open{min-height:44px;min-width:0;padding:.6rem .5rem .6rem .65rem;background:transparent;border:0;border-radius:.65rem;overflow-wrap:anywhere}.ps-zone-favorite-entry>.ps-zone-favorite-toggle{display:grid;place-items:center;grid-template-columns:1fr;gap:0;box-sizing:border-box;width:44px;height:44px;min-width:44px;min-height:44px;padding:0;border-radius:.6rem;border:1px solid transparent;background:transparent;color:var(--primary-text-color,#182c32);font-size:1.35rem;line-height:1;text-align:center}.ps-zone-favorite-entry>.ps-zone-favorite-toggle[aria-pressed=true]{background:var(--ps-accent-soft,var(--secondary-background-color,#eef4f7));color:var(--primary-text-color,#182c32);border:1px solid currentColor}.ps-zone-favorite-entry>button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}.ps-zone-favorite-note{color:var(--secondary-text-color,#436168);font-size:.875rem;line-height:1.35;margin:.3rem 0 .6rem}`);
    add('style',`.ps-zone-open .ps-zone-window-status{grid-column:1;justify-self:start;display:inline-flex;align-items:center;gap:.38rem;max-width:100%;min-width:0;color:var(--secondary-text-color,#436168);font-size:.82rem;font-weight:650;line-height:1.35;overflow-wrap:anywhere;white-space:normal}.ps-zone-open .ps-zone-window-status:before{content:'';flex:0 0 .75rem;box-sizing:border-box;width:.75rem;height:.78rem;border:1px solid currentColor;border-radius:.1rem;background:linear-gradient(currentColor,currentColor) center/1px 100% no-repeat,linear-gradient(currentColor,currentColor) center/100% 1px no-repeat}.ps-zone-open .ps-zone-window-status[hidden]{display:none!important}`);
    add('style',`.ps-zone-open .ps-zone-media-status{grid-column:1;justify-self:start;max-width:100%;min-width:0;color:var(--secondary-text-color,#436168);font-size:.82rem;font-weight:650;line-height:1.35;overflow-wrap:anywhere;white-space:normal}.ps-zone-open .ps-zone-media-status[hidden]{display:none!important}`);
    add('style',`.ps-vacuum-actions{display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.55rem}.ps-vacuum-actions button{margin:0}`);
    add('style',`.ps-climate-editor{display:grid;min-width:0;gap:.45rem;margin-top:.65rem;padding-top:.65rem;border-top:1px solid var(--divider-color,#a9bbbd)}.ps-climate-editor label{display:grid;gap:.2rem}.ps-climate-editor input{font-size:max(16px,1em);width:min(100%,8rem);box-sizing:border-box}.ps-climate-actions{display:flex;flex-wrap:wrap;gap:.45rem}.ps-climate-actions button,.ps-climate-editor p{margin:0}`);
    add('style',`.ps-media-card>.ps-device-switch-state[data-state=warning]{color:var(--ps-status-warning,#82430b);background:var(--ps-status-warning-bg,#fff1dd)}.ps-media-card>.ps-media-observation{display:grid;min-width:0;gap:.12rem;margin:.5rem 0 .25rem}.ps-media-observation strong,.ps-media-observation span{min-width:0;overflow-wrap:anywhere}.ps-media-observation span{font-size:.875rem;color:var(--secondary-text-color,#436168)}.ps-media-card [hidden]{display:none!important}.ps-media-group-details{margin:.65rem 0 0;border-top:1px solid var(--divider-color,#a9bbbd);font-size:.875rem;overflow-wrap:anywhere}.ps-media-group-details summary{cursor:pointer;min-height:44px;align-content:center;color:var(--primary-color,#006c61)}.ps-media-group-details p{margin:.15rem 0 .35rem}.ps-media-group-details ul{margin:.15rem 0 .4rem;padding-inline-start:1.1rem}`);
    add('style',`.ps-climate-mode{margin:.35rem 0;color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-media-group{color:var(--secondary-text-color,#436168);font-size:.875rem}.ps-media-group[hidden]{display:none!important}.ps-media-observation{overflow-wrap:anywhere;line-height:1.35}.ps-media-observation[hidden]{display:none!important}.ps-device-frame{box-sizing:border-box;min-width:0;margin:.45rem 0;padding:1rem;border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff)}.device-grid .ps-device-frame{margin:0}.ps-device-frame h3{margin:0 0 .45rem;font-size:1.04rem;line-height:1.25}.ps-device-frame button,.ps-device-frame input{min-height:44px}.ps-zone-media-card select,.ps-media-detail select{box-sizing:border-box;min-height:44px;font:inherit;max-inline-size:min(100%,19rem);display:block}.ps-device-frame input{display:block;max-width:100%;font:inherit;margin:.25rem 0 .35rem;padding:0 .5rem}.ps-device-readings{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem;margin:.5rem 0}.ps-device-readings dt,.ps-device-note{font-size:.84rem;color:var(--secondary-text-color,#3c5a5c)}.ps-device-readings dd{margin:0;font-size:1.08rem;font-weight:650;font-variant-numeric:tabular-nums}.ps-device-switch-state{width:fit-content;margin:.2rem 0;padding:.15rem .55rem;border-radius:20px;font-size:.88rem;font-weight:650;background:var(--secondary-background-color,#eef4f7)}.ps-device-switch-state[data-state=on]{color:var(--ps-status-active,#174c45);background:var(--ps-status-active-bg,var(--ps-accent-soft,#bcebe2))}`);
    add('style',`.ps-zone-camera-card .ps-camera-detail img{display:block;width:auto;height:auto;max-width:min(100%,16rem);max-height:12rem;object-fit:contain;aspect-ratio:auto;border-radius:.5rem}.ps-zone-camera-card[data-expanded] .ps-camera-detail img{max-width:100%;max-height:60vh}.ps-zone-camera-card .ps-camera-detail p{margin:.25rem 0}.ps-zone-camera-card>p:empty{display:none}`);
    add('style',`.ps-device-frame>.ps-scene-card-head{display:grid;grid-template-columns:minmax(0,1fr) 44px;align-items:center;gap:.45rem;margin:-.35rem 0 .45rem;min-width:0}.ps-scene-card-head>h3{margin:0;min-width:0;overflow-wrap:anywhere}.ps-scene-card-head>.ps-scene-favorite-toggle{display:grid;place-items:center;box-sizing:border-box;width:44px;height:44px;min-width:44px;min-height:44px;margin:0;padding:0;border-radius:.6rem;border:1px solid transparent;background:transparent;color:var(--primary-text-color,#182c32);font-size:1.35rem;line-height:1;text-align:center}.ps-scene-card-head>.ps-scene-favorite-toggle[aria-pressed=true]{background:var(--ps-accent-soft,var(--secondary-background-color,#eef4f7));border:1px solid currentColor}.ps-scene-card-head>.ps-scene-favorite-toggle:focus-visible{outline:2px solid currentColor;outline-offset:-2px}`);
    add('style',`.ps-workspace-section[data-ps-section="scene-favorite"]{min-width:0;margin:1rem 0 1.2rem;padding-block-start:.8rem;border-block-start:1px solid var(--divider-color,#a9bbbd)}.ps-workspace-section[data-ps-section="scene-favorite"]>h2{margin:0 0 .25rem;font-size:1.04rem;line-height:1.3}.ps-workspace-section[data-ps-section="scene-favorite"]>.ps-scene-faves-hint{margin:0 0 .48rem;color:var(--secondary-text-color,#436168);font-size:.83rem;line-height:1.35;overflow-wrap:anywhere}.ps-workspace-section[data-ps-section="scene-favorite"]>.device-grid{grid-template-columns:repeat(auto-fill,minmax(min(100%,14rem),1fr));margin:.35rem 0 0;gap:.55rem}.ps-workspace-section[data-ps-section="scene-favorite"]>.device-grid>.ps-device-frame{padding:.75rem;min-width:0}.ps-workspace-section[data-ps-section="scene-favorite"] .ps-device-frame>.ps-scene-submit{max-width:100%;margin:0;white-space:normal;overflow-wrap:anywhere}`);
    add('style',`.ps-zone-jumps[hidden],.ps-zone-jumps li[hidden]{display:none!important}.ps-zone-jump-return[hidden]{display:none!important}.ps-zone-jump-return{min-height:44px;margin:0 0 .75rem}.ps-zone-jumps button{scroll-margin-block-start:1rem}.ps-zone-jumps ul{display:flex;flex-wrap:wrap;gap:.35rem;margin:.75rem 0;padding:0;list-style:none}.ps-zone-jumps button{min-height:44px;margin:0;padding:.3rem .6rem;border:1px solid var(--divider-color,#a9bbbd);background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135)}.ps-workspace-section h2,.ps-workspace-sensors summary{scroll-margin-block-start:1rem}.ps-workspace-section h2:focus-visible,.ps-workspace-sensors summary:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:.25rem}.ps-workspace-section{margin:1.1rem 0 1.4rem}.ps-workspace-section h2{margin:0 0 .45rem}.ps-workspace-section[hidden]{display:none!important}.ps-workspace-section[data-ps-section=end]{border-top:1px solid var(--divider-color,#a9bbbd);padding-top:.8rem}.ps-workspace-section[data-ps-section=end] p{color:var(--secondary-text-color,#436168)}.ps-action-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9.5rem),1fr));gap:.5rem}.ps-zone-action{min-width:0}.ps-zone-action button{margin:0 0 .35rem;padding:.65rem .75rem}.ps-zone-action button:first-of-type{width:100%;text-align:start}.ps-zone-action p:empty,.ps-device-note:empty{display:none}.ps-zone-action p{margin:0 0 .3rem;font-size:.84rem}`);
    add('style',`.stock-motion-history-map{margin:.65rem 0;padding:.6rem;border:1px dashed var(--divider-color,#9baeb9);border-radius:.6rem;color:var(--secondary-text-color,#436168)}
.stock-motion-history-map[hidden]{display:none}
.stock-motion-history-map figcaption{font-size:.82rem;margin-bottom:.3rem}
.stock-motion-map-names{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem;overflow-wrap:anywhere}
.stock-motion-map-names strong+strong{text-align:end}
.stock-motion-map-lanes>div{display:grid;align-items:center;text-align:center;min-height:1.55rem}
.stock-motion-map-lanes>div>*{grid-area:1/1}
.stock-motion-map-lanes svg{width:100%;height:14px}
.stock-motion-map-lanes b{justify-self:center;padding:0 .45rem;border:1px solid currentColor;border-radius:.75rem;background:var(--card-background-color,var(--ps-bg,#fff));font-variant-numeric:tabular-nums}
`);
    add('style',`.ps-legacy-motion .stock-motion-directions{margin:.65rem 0}.ps-legacy-motion .stock-motion-directions label{display:block;margin:.35rem 0}.ps-legacy-motion .stock-motion-directions select{max-inline-size:100%}.ps-legacy-motion .stock-motion-direction-pairs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.5rem;padding:0;list-style:none}.ps-legacy-motion .stock-motion-direction-pairs li{display:grid;min-inline-size:0;gap:.45rem;padding:.65rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.6rem;overflow-wrap:anywhere}.ps-legacy-motion .stock-motion-direction-pairs[hidden]{display:none}.ps-legacy-motion .stock-motion-direction-pairs li>span{display:flex;flex-wrap:wrap;gap:.4rem}`);
    add('style',`.ps-departure-review{border-block-start:1px solid var(--divider-color,#9baeb9);margin:.65rem 0 0;padding:.6rem 0 0;min-width:0;overflow-wrap:anywhere}.ps-departure-review h4{margin:.15rem 0}.ps-departure-review p{margin:.35rem 0;overflow-wrap:anywhere}.ps-departure-review button{max-width:100%;white-space:normal;overflow-wrap:anywhere}.ps-departure-choices{display:grid;gap:.45rem;min-width:0}.ps-departure-choices fieldset{min-inline-size:0;max-inline-size:100%;box-sizing:border-box;border:1px solid var(--divider-color,#9baeb9);border-radius:.5rem;padding:.2rem .5rem;margin:0}.ps-departure-choices legend{max-inline-size:100%;overflow-wrap:anywhere;font-weight:650}.ps-departure-choices label{display:flex;align-items:center;gap:.35rem;min-height:44px;min-width:0;overflow-wrap:anywhere}.ps-departure-choices input[type=checkbox]{flex:0 0 20px;width:20px;height:20px;min-height:20px;margin:0;padding:0;accent-color:var(--primary-color,#006c61)}.ps-departure-results{padding-inline-start:1rem;margin:.5rem 0}.ps-departure-results li{padding:.35rem 0;overflow-wrap:anywhere}`);
    add('style',`[data-ps-scene-draft]{margin:.6rem 0;border:1px solid var(--divider-color,#9baeb9);border-radius:.7rem;padding:.35rem .55rem;min-width:0}[data-ps-scene-draft] summary{min-height:44px;cursor:pointer;align-content:center;font-weight:650}[data-ps-scene-draft] fieldset{min-width:0;border:0;padding:0;margin:.35rem 0}[data-scene-draft-entity]{display:grid;gap:.35rem;border-top:1px solid var(--divider-color,#9baeb9);padding:.5rem .15rem;overflow-wrap:anywhere}[data-scene-draft-entity] label{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem}[data-scene-draft-entity] select{min-height:44px;font:inherit;max-width:100%}[data-scene-draft-entity] input[type=range]{width:100%;min-height:44px;accent-color:var(--primary-color,#006c61)}[data-ps-scene-draft] p{overflow-wrap:anywhere}`);
    add('style',`.ps-scene-confirm{display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.55rem;padding:.45rem 0 0;border-top:1px solid var(--divider-color,#9baeb9)}.ps-scene-confirm button{min-height:44px;margin:0;padding:.4rem .65rem}.ps-scene-preview,.ps-scene-confirm .ps-scene-cancel{border:1px solid var(--divider-color,#9baeb9);background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135);box-shadow:none}.ps-scene-confirm .ps-scene-submit{font-weight:750}`);
    add('style',`.ps-native-label-list [hidden]{display:none!important}.ps-native-label-list input{font-size:max(16px,1em)}.ps-native-label-list ul{overflow-wrap:anywhere;max-width:100%;padding-inline-start:1.2rem}.ps-native-label-list button[aria-disabled=true]{opacity:.62;cursor:progress}`);
    add('style',`.ps-editor-jumps~h2{scroll-margin-block-start:1rem}.ps-editor-jumps~h2:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:.25rem}`);
    add('style',`.ps-editor-scene-group{margin:.65rem 0 1rem}.ps-editor-scene-scope{margin:.25rem 0 .45rem;font-weight:650;color:var(--secondary-text-color,#436168)}`);
    add('style',`.ps-editor-notice{margin:.65rem 0 1rem;padding:.7rem .85rem;border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff);overflow-wrap:anywhere}.ps-editor-notice p{margin:.25rem 0 0;color:var(--secondary-text-color,#436168)}.ps-editor-notice[data-notice=unavailable]{border-inline-start:4px solid var(--ps-status-info,#3882a8)}.ps-editor-notice button{min-height:44px;margin:.5rem 0 0}`);
    add('style',`.ps-rule-enabled[data-ps-rule-enabled][data-state]{color:var(--primary-text-color,#153135);background:var(--secondary-background-color,#eef4f7);max-width:100%;overflow-wrap:anywhere}.ps-rule-enabled[data-ps-rule-enabled][data-state=unknown]{border-style:dashed;color:var(--secondary-text-color,#436168)}`);
    add('style',`.ps-rule-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:.2rem .65rem}.ps-rule-head h3{min-width:0;overflow-wrap:anywhere}.ps-rule-enabled{display:inline-block;border:1px solid var(--divider-color,#9baeb9);border-radius:1rem;padding:.1rem .5rem;font-size:.8rem;font-weight:650;color:var(--secondary-text-color,#436168);background:var(--secondary-background-color,#eef4f7)}.ps-rule-enabled[data-state=on]{color:var(--ps-status-active,#174c45);background:var(--ps-status-active-bg,var(--ps-accent-soft,#bcebe2))}`);
    add('style',`.zone-rule-search{margin:.75rem 0}.zone-rule-search label{display:grid;gap:.3rem}.zone-rule-search input{font:inherit;min-height:44px;width:100%;box-sizing:border-box;padding:.45rem .65rem;border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-panel,1rem);color:var(--primary-text-color,#153135);background:var(--card-background-color,#fff)}.zone-rule-search p{margin:.35rem 0}.ps-rule-search-actions{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.3rem .6rem}.ps-rule-search-actions button{margin:0}.ps-rule-search-actions [hidden],.ps-editor-leave[hidden],.ps-editor-leave [hidden]{display:none!important}.ps-editor-leave{margin:.65rem 0;padding:.6rem .75rem;border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff)}.ps-editor-leave p{margin:0 0 .4rem}.ps-editor-leave button{margin:.15rem .35rem .15rem 0}.zone-rule-card,.ps-feedback-review{border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-panel,1rem);margin:.9rem 0;padding:var(--ps-pad,.75rem);background:var(--card-background-color,#fff)}.zone-rule-card h3{margin:.25rem 0 .65rem}.ps-rule-blueprint{overflow-wrap:anywhere;font-size:.875rem;color:var(--secondary-text-color,#436168)}.ps-rule-filter-draft,.ps-rule-draft-status{margin:.1rem 0 .65rem;padding:.3rem .5rem;border-inline-start:3px solid var(--ps-status-info,#3882a8);border-radius:.35rem;background:var(--secondary-background-color,#eef4f7);color:var(--primary-text-color,#153135);font-size:.875rem;overflow-wrap:anywhere}.zone-rule-card[data-rule-mode=yaml]>.zone-rule-chain,.zone-rule-card[data-rule-mode=yaml]>details:not(.zone-yaml-mode){display:none}.zone-rule-chain{list-style:none;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--ps-chain-gap,1.25rem)}.zone-rule-chain>li{min-width:0;overflow-wrap:anywhere;border-inline-start:4px solid var(--ps-status-info,#3882a8);border-radius:.5rem;padding:.45rem;background:var(--secondary-background-color,#eef4f7);position:relative}.zone-rule-chain>.zone-chain-rule{border-color:var(--ps-path-rule,#7670ca)}.zone-rule-chain>.zone-chain-output{border-color:var(--ps-status-active,#40826f)}.zone-rule-chain>li+li:before{content:'→';position:absolute;inset-inline-end:calc(100% + 4px);top:50%;transform:translateY(-50%);width:var(--ps-chain-gap,1.25rem);text-align:center;line-height:1;pointer-events:none;color:var(--primary-text-color,#153135)}.zone-rule-chain ul{padding-inline-start:1rem;margin:.2rem 0}.zone-rule-brain-link{display:block;max-width:100%;margin:.45rem 0;white-space:normal;overflow-wrap:anywhere}.zone-rule-card details{padding:.35rem 0}.zone-rule-card input,.zone-rule-card select{min-height:44px;font:inherit;width:auto;max-width:100%}@media(max-width:540px){.zone-rule-chain{grid-template-columns:minmax(0,1fr)}.zone-rule-chain>li+li:before{content:'↓';top:auto;bottom:calc(100% + .1rem);inset-inline-start:.35rem;inset-inline-end:auto;transform:none;width:auto}}`);
    if(!this.embedded&&!this.dialog){
      const nativeHostMenuAvailable=()=>{
        const win=this.ownerDocument?.defaultView;
        if(!win)return false;
        return this.dataset?.pilotAppShell!=='true'&&win?.top===win&&/^\/pilotsuite-zone\/?$/.test(win.location.pathname)&&
          this.ha?.panels?.['pilotsuite-zone']?.title==='PilotSuite'&&this.ha.kioskMode!==true;
      };
      if(nativeHostMenuAvailable()){
        add('style',`.ps-native-ha-menu,.ps-native-ha-dashboard{display:inline-flex;align-items:center;min-height:44px;margin:0 .4rem .45rem 0;background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135);border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-control,11px);box-shadow:none;padding:.35rem .65rem;font:inherit;font-size:.88rem;font-weight:var(--ps-weight-action,650);text-decoration:none;box-sizing:border-box;max-width:100%;overflow-wrap:normal}.ps-native-ha-menu[hidden],.ps-native-ha-dashboard[hidden]{display:none!important}.ps-native-ha-dashboard:focus-visible{outline:3px solid var(--primary-color,#006c61);outline-offset:3px}`);
        const doc=this.ownerDocument,root=doc.querySelector('home-assistant'),main=root?.shadowRoot?.querySelector('home-assistant-main');
        // HA's main element marks its own modal sidebar, including an
        // external mobile sidebar or a hidden dock at wide viewports.
        const menuNeeded=()=>nativeHostMenuAvailable()&&(this.narrow||this.ha.dockedSidebar==='always_hidden'||main?.hasAttribute('modal')===true);
        const hostMenu=add('button','Home Assistant-Menü öffnen');
        hostMenu.type='button';hostMenu.className='ps-native-ha-menu';
        hostMenu.onclick=()=>{
          if(!hostMenu.isConnected||!menuNeeded())return;
          // Use HA's own drawer/external-sidebar handler. No routing, sign-in or new window.
          hostMenu.dispatchEvent(new CustomEvent('hass-toggle-menu',{bubbles:true,composed:true,detail:{open:true}}));
        };
        const stockPanel=(ha,id)=>{
          const panel=ha?.panels?.[id];
          return panel?.component_name===id&&panel.url_path===id&&
            (panel.require_admin===false||panel.require_admin===true&&ha.user?.is_admin===true)?panel:null;
        };
        const stockDashboard=ha=>{
          const lovelace=stockPanel(ha,'lovelace');if(!lovelace)return null;
          if(lovelace.config!=null&&(typeof lovelace.config!=='object'||Array.isArray(lovelace.config)))return null;
          const mode=lovelace.config?.mode??null;
          if(mode==='storage'||mode==='yaml')return {path:'/lovelace',mode,lovelaceAdmin:lovelace.require_admin};
          if(mode!==null)return null;
          // Stock HA's bare Lovelace entry redirects to Home only on its
          // first render; a cached repeat may be blank. Use the exact
          // admitted stock Home panel directly, never the default '/' route.
          const home=stockPanel(ha,'home');return home?{path:'/home',mode,lovelaceAdmin:lovelace.require_admin,homeAdmin:home.require_admin}:null;
        };
        const dashboardDestination=()=>{
          const ha=this.ha,host=root?.hass,actor=ha?.user?.id,native=host?.panels?.['pilotsuite-zone'],custom=native?.config?._panel_custom;
          if(!(nativeHostMenuAvailable()&&root?.isConnected&&doc.querySelector('home-assistant')===root&&typeof actor==='string'&&!!actor&&
            host?.user?.id===actor&&ha.connection?.connected===true&&host.connection===ha.connection&&native?.url_path==='pilotsuite-zone'&&
            native.component_name==='custom'&&native.title==='PilotSuite'&&native.config?.pilotsuite_control_protocol===3&&
            custom?.name==='ps-zone-action'&&custom.module_url==='/pilotsuite-single-action/zone-v27.js'&&custom.embed_iframe===false&&custom.trust_external===false))return null;
          const current=stockDashboard(ha),owner=stockDashboard(host);
          return current&&owner&&JSON.stringify(current)===JSON.stringify(owner)?current:null;
        };
        const dashboard=root?add('a','Zum Home Assistant-Dashboard'):null;
        let displayedDestination=null;
        if(dashboard){
          dashboard.className='ps-native-ha-dashboard';
          // A normal same-origin link lets the stock HA router intercept the
          // click. No private navigation API, default route or App redirect.
          let confirmedExit=null;
          const destinationCurrent=basis=>{
            const current=dashboardDestination();
            return dashboard.isConnected&&current&&JSON.stringify(current)===JSON.stringify(displayedDestination)&&
              dashboard.getAttribute('href')===current.path&&(!basis||
              JSON.stringify(current)===JSON.stringify(basis.destination)&&this.ha.user?.id===basis.actor&&
              this.ha.connection===basis.connection&&this.seq===basis.seq&&this.nativeView==='rules'&&
              this.rulesAnchor===basis.anchor&&this.nativeZoneJumpLeave===basis.guard);
          };
          dashboard.onclick=event=>{
            const basis=confirmedExit;confirmedExit=null;
            if(!destinationCurrent(basis)||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey){
              event.preventDefault();return;
            }
            if(basis)return; // only the revalidated anchor click from explicit discard
            const guard=this.nativeZoneJumpLeave;
            if(this.nativeView==='rules'&&!this.offline&&typeof guard==='function'&&
                this.shadowRoot.querySelector('[data-rule-saving],[data-rule-draft]')){
              event.preventDefault();
              const request={destination:displayedDestination,actor:this.ha.user.id,connection:this.ha.connection,
                seq:this.seq,anchor:this.rulesAnchor,guard};
              // Reuse the existing editor leave decision. Clean/offline
              // recovery stays a direct stock anchor; no extra route/API.
              guard(dashboard,()=>{
                if(!destinationCurrent(request))return;
                confirmedExit=request;
                try{dashboard.click();}finally{confirmedExit=null;}
              });
            }
          };
          dashboard.onauxclick=event=>event.preventDefault();
        }
        const sync=()=>{
          hostMenu.hidden=!menuNeeded();if(!dashboard)return;
          displayedDestination=dashboardDestination();dashboard.hidden=!displayedDestination;
          if(displayedDestination)dashboard.href=displayedDestination.path;else dashboard.removeAttribute('href');
        };
        this.syncNativeHostExit=sync;sync();
        const observer=main&&typeof MutationObserver==='function'?new MutationObserver(sync):null;
        observer?.observe(main,{attributes:true,attributeFilter:['modal']});
        this.disposeNativeHostExit=()=>observer?.disconnect();
      }
      if(this.workspace&&!this.offline){
        const nav=add('nav','');nav.className='shell-nav';nav.setAttribute('aria-label','PilotSuite');
        const selectedView=this.nativeView??'zones';
        const navButton=(parent,caption,active,open)=>{
          const item=document.createElement('button');item.type='button';item.textContent=caption;
          item.setAttribute('aria-pressed',String(!!active));
          item.onclick=()=>{if(item.isConnected&&!this.offline)open();};parent.append(item);return item;
        };
        const zoneOverview=navButton(nav,'Habitus-Zonen',selectedView==='zones',()=>{
          if(this.nativeZoneJumpHost())this.routeFromNativeZoneMenu(zoneOverview,()=>{
            if(this.nativeZoneJumpHost()&&zoneOverview.isConnected)
              this.openView('zones',{anchor:null,room:null});
          });
          else this.openView('zones');
        });
        if(this.nativeZoneJumpHost())this.mountNativeZoneJumps(nav,zoneOverview);
        navButton(nav,'3D-Brain',selectedView==='brain',()=>this.openView('brain'));
        if(this.nativeZoneEditorAvailable()){
          const editor=document.createElement('details'),summary=document.createElement('summary');
          editor.className='shell-nav-branch';editor.dataset.psNavBranch='editor';summary.textContent='Zonen-Editor';editor.open=selectedView==='editor';
          editor.append(summary);
          navButton(editor,'Geräte verwalten',selectedView==='editor'&&this.nativeSection!=='labels',()=>this.openView('editor'));
          if(this.ha.user?.is_admin===true)navButton(editor,'Labels verwalten',selectedView==='editor'&&this.nativeSection==='labels',()=>{
            const anchor=selectedView==='editor'?this.zoneEditorAnchor:this.nativeEditorContextAnchor();
            this.showNativeZoneEditor(anchor,{focusLabels:true,managementExplicit:true});
          }).dataset.psNativeLabelsDestination='';
          nav.append(editor);
        }
        const openRuleSection=(control,section)=>{
          const enter=()=>this.openView('rules',{anchor:selectedView==='rules'?this.rulesAnchor??null:this.anchor??null,section});
          if(this.nativeZoneJumpLeave)this.nativeZoneJumpLeave(control,enter);else enter();
        };
        const ruleNav=navButton(nav,'Automationen',selectedView==='rules'&&this.nativeSection!=='scenes',()=>openRuleSection(ruleNav,'rules'));
        const sceneNav=navButton(nav,'Szenen',selectedView==='rules'&&this.nativeSection==='scenes',()=>openRuleSection(sceneNav,'scenes'));
        navButton(nav,'Styx · Zonenauskunft',selectedView==='styx',()=>this.openView('styx'));
        const nativeHabitusMenu=this.dataset?.pilotAppShell!=='true';
        const settingsEntry=(caption,active,section=null)=>{
          const actor=this.ha?.user?.id,connection=this.ha?.connection,sequence=this.seq;
          const destination=()=>this.showNativeSettings(null,{focus:true,...(section?{section}:{})});
          const control=navButton(nav,caption,active,()=>{
            // Only ordinary native rule departures need the existing YAML
            // leave decision. Keep clean other views and App shell routes.
            if(!nativeHabitusMenu||this.nativeView!=='rules'){destination();return;}
            const authority=this.brainOriginalAuthority(sequence),current=()=>control.isConnected&&!this.offline&&
              this.ha?.user?.id===actor&&this.ha?.connection===connection&&authority();
            if(!current())return;
            const enter=()=>{if(current())destination();};
            if(this.nativeZoneJumpLeave)this.nativeZoneJumpLeave(control,enter);
            else if(!this.shadowRoot.querySelector('[data-rule-saving],[data-rule-draft]'))enter();
          });
        };
        settingsEntry('Einstellungen',selectedView==='settings'&&this.nativeSection!=='diagnostics'&&(!nativeHabitusMenu||this.nativeSection!=='habitus'));
        if(this.ha.user?.is_admin===true)settingsEntry('Diagnose',selectedView==='settings'&&this.nativeSection==='diagnostics','diagnostics');
        if(nativeHabitusMenu){
          const actor=this.ha?.user?.id,connection=this.ha?.connection,sequence=this.seq;
          const habitusNav=navButton(nav,'Habitus-Engine',selectedView==='settings'&&this.nativeSection==='habitus',()=>{
            // Deliberate navigation performs a fresh read. Unrelated registry
            // changes before clicking must not strand the mounted menu; the
            // existing editor leave decision still binds its own short scope.
            const authority=this.brainOriginalAuthority(sequence);
            const current=()=>habitusNav.isConnected&&!this.offline&&this.ha?.user?.id===actor&&this.ha?.connection===connection&&authority();
            if(!current())return;
            const enter=()=>{if(current())this.showNativeSettings(null,{focus:true,section:'habitus'});};
            if(this.nativeZoneJumpLeave)this.nativeZoneJumpLeave(habitusNav,enter);else enter();
          });
        }
        const wiki=document.createElement('div');wiki.className='shell-nav-wiki';wiki.setAttribute('role','group');wiki.setAttribute('aria-label','Wiki und API');
        for(const [caption,id,fragment] of [['Dokumentation','pilotsuite-dokumentation',''],['Änderungsverlauf','pilotsuite-dokumentation','#aenderungsverlauf'],['Swagger','pilotsuite-swagger','']]){
          if(this.ha?.user?.is_admin!==true||this.ha.panels?.[id]?.url_path!==id)continue;
          const link=document.createElement('a');link.textContent=caption;link.href='/'+id+fragment;
          link.onclick=event=>{event.preventDefault();if(link.isConnected)void this.openNativeUtility(id,link,fragment);};
          wiki.append(link);
        }
        if(wiki.childElementCount)nav.append(wiki);
        add('style',`.ps-native-utility{box-sizing:border-box;width:min(76rem,calc(100% - 1rem));max-width:100%;height:min(88vh,64rem);max-height:92vh;overflow:auto;scroll-padding-block-start:5rem;padding:0 1rem 1rem;border:1px solid var(--divider-color,#9baeb9);border-radius:1rem;background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135)}.ps-native-utility::backdrop{background:#0008}.ps-native-utility>header{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:.45rem;background:var(--card-background-color,#fff);padding:.5rem 0;border-bottom:1px solid var(--divider-color,#9baeb9)}.ps-native-utility>header button{margin:0}.ps-native-utility :is(ps-native-wiki,ps-native-swagger){display:block;box-sizing:border-box;min-width:0;max-width:100%}`);
        add('style','.shell-nav{display:flex;gap:.4rem;flex-wrap:wrap; margin-bottom:.8rem}.shell-nav button{margin:0;min-height:44px;padding:.45rem .65rem}.shell-nav button[aria-pressed=true]{background:var(--primary-color,#006c61);color:var(--text-primary-color,#fff)}form label,form input{display:block;width:100%;box-sizing:border-box}form input{padding:.65rem;font:inherit}');
        add('style',`.shell-nav-branch{max-width:100%;border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-inset,.9rem);padding:0 .35rem}.shell-nav-branch>summary{min-height:44px;display:list-item;align-content:center;cursor:pointer;font:inherit}.shell-nav-branch>summary,.shell-nav-wiki a{font-size:.88rem;font-weight:var(--ps-weight-action,650)}.shell-nav-branch button{display:inline-flex;margin:.15rem;white-space:normal}.shell-nav-wiki{display:flex;flex-wrap:wrap;gap:.3rem;align-items:center;border-inline-start:1px solid var(--divider-color,#9baeb9);padding-inline-start:.35rem}.shell-nav-wiki a{display:inline-flex;min-height:44px;align-items:center;padding-inline:.35rem}`);
        add('style',`.ps-native-zone-jumps{display:inline-flex;flex-wrap:wrap;position:relative;align-items:flex-start;max-width:100%;gap:.2rem}.ps-native-zone-jumps details[hidden]{display:none}.ps-native-zone-jumps summary{display:grid;place-items:center;min-width:44px;min-height:44px;box-sizing:border-box;cursor:pointer;border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-inset,.9rem);color:var(--primary-text-color,#153135);background:var(--card-background-color,#fff)}.ps-native-zone-jumps summary::-webkit-details-marker{display:none}.ps-native-zone-jumps details nav{display:grid;gap:.22rem;max-block-size:16rem;overflow:auto;margin-block:.22rem;padding:.27rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.7rem;background:var(--card-background-color,#fff)}.ps-native-zone-jumps details nav button{max-width:100%;text-align:start;overflow-wrap:anywhere;white-space:normal}.ps-native-zone-jumps [aria-current=location]{font-weight:750;text-decoration:underline}`);
        // Reserve the disclosure's 44px column, rather than wrapping it as a third row
        // when browser fonts are wider; use only 8px of the native host gutter for labels.
        add('style',`@media(max-width:600px){.shell-nav:has(>[data-ps-native-zone-nav]){display:grid;grid-template-columns:repeat(12,minmax(0,1fr));align-items:start;margin-left:-.5rem;margin-right:-.5rem}.shell-nav:has(>[data-ps-native-zone-nav])>[data-ps-native-zone-nav]{grid-column:span 8;display:grid;grid-template-columns:minmax(0,1fr) 44px;min-width:0}.shell-nav:has(>[data-ps-native-zone-nav])>[data-ps-native-zone-nav]>details[hidden]{display:none}.shell-nav:has(>[data-ps-native-zone-nav])>[data-ps-native-zone-nav]>button{min-width:0}.shell-nav:has(>[data-ps-native-zone-nav])>[data-ps-native-zone-nav]:has(details[open]){grid-column:1/-1;display:flex}.shell-nav:has(>[data-ps-native-zone-nav])>[data-ps-native-zone-nav]+button{grid-column:span 4}.shell-nav:has(>[data-ps-native-zone-nav])>button,.shell-nav:has(>[data-ps-native-zone-nav])>.shell-nav-branch{grid-column:span 6;min-width:0;box-sizing:border-box}.shell-nav:has(>[data-ps-native-zone-nav])>button{padding:.25rem .25rem}.shell-nav:has(>[data-ps-native-zone-nav])>[data-ps-native-zone-nav]>button,.shell-nav:has(>[data-ps-native-zone-nav])>.shell-nav-branch button{padding-left:.25rem;padding-right:.25rem}.shell-nav:has(>[data-ps-native-zone-nav])>.shell-nav-wiki{grid-column:1/-1;gap:.3rem;justify-content:space-between;border-inline-start:0;padding-inline-start:0}.shell-nav:has(>[data-ps-native-zone-nav])>.shell-nav-wiki a{padding-inline:0;min-width:44px;letter-spacing:-.012em}}`);
        add('style',`.shell-nav>button[aria-pressed]{position:relative;max-width:100%;white-space:normal;overflow-wrap:anywhere}.shell-nav>button[aria-pressed=true]:after{content:'';position:absolute;inset:auto auto .26rem 50%;transform:translateX(-50%);width:min(50%,1.4rem);height:2px;border-radius:1px;background:currentColor;pointer-events:none}`);
      }
      const apps=Object.values(this.ha?.panels??{}).filter(panel=>panel?.component_name==='app'&&
        typeof panel.config?.addon==='string'&&/^[a-z0-9]+_pilotsuite$/.test(panel.config.addon)&&panel.url_path===panel.config.addon);
      // The canonical native panel uses the current HA session. Avoid a
      // switch to a different authenticated surface from every native screen.
      const nativePrimary=this.ha?.panels?.['pilotsuite-zone']?.title==='PilotSuite';
      if(apps.length===1&&!nativePrimary){
        const back=add('a','PilotSuite-Add-on separat öffnen');
        back.href='/'+apps[0].url_path;back.rel='noreferrer';
        back.style.cssText='display:flex;align-items:center;min-height:44px;margin-block-end:6px;color:var(--primary-text-color,#153135);font-weight:650;text-underline-offset:3px';
      }
      if(!this.nativeZoneJumpHost()&&this.workspace&&!this.nativeView&&this.anchor&&this.zoneMenuRows?.length&&!this.offline){
        const menu=add('details','');menu.className='zone-menu';
        const opener=document.createElement('summary');opener.textContent='Habitus-Zonen wechseln';
        const nav=document.createElement('nav');nav.setAttribute('aria-label','Andere Habitus-Zone öffnen');
        menu.append(opener,nav);
        for(const row of this.zoneMenuRows){
          if(row.anchor===this.anchor)continue;
          const item=document.createElement('button');item.type='button';item.textContent=this.workspaceZoneMenuName(row.name);
          item.onclick=()=>{if(item.isConnected&&!this.offline){this.selectWorkspaceLocation(row.anchor);}};
          nav.append(item);
        }
      }
    }
    if(this.embedded?.inline){
      add('style',`:host{box-sizing:border-box;min-width:0;width:100%;margin:0;padding:1rem;border:1px solid var(--divider-color,#a9bbbd);border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff);display:flex;flex-direction:column;gap:.45rem}h2{font-size:1.04rem;line-height:1.25;margin:0}.device-kind{font-size:.72rem;letter-spacing:.08em;text-transform:uppercase}.device-state{display:flex;align-items:center;gap:.45rem;width:fit-content;padding:.15rem .55rem;border-radius:20px;font-size:.88rem;font-weight:650;background:var(--secondary-background-color,#eef4f7)}.device-state:before{content:'';border-radius:50%;width:.5rem;height:.5rem;background:currentColor}.device-state[data-state=on]{color:var(--ps-status-active,#174c45);background:var(--ps-status-active-bg,var(--ps-accent-soft,#bcebe2))}.device-controls[hidden],.dim-level[hidden]{display:none!important}.device-controls{display:flex;flex-wrap:wrap;gap:.4rem}.device-controls button{min-height:44px;margin:0;padding:.48rem .7rem}
      .device-controls button[data-device-command]:not([data-primary=true]){background:var(--card-background-color,#fff);color:var(--primary-text-color,#153135);border:1px solid var(--divider-color,#a9bbbd);box-shadow:none}
      .device-controls button[data-primary=true]{font-weight:750}
      .device-controls button[data-device-undo],.device-controls button[data-device-refresh]{background:transparent;color:var(--secondary-text-color,#3c5a5c);box-shadow:none;font-size:.81rem;text-decoration:underline;text-underline-offset:.2rem;padding-inline:.35rem}
      .device-note{margin:0;font-size:.84rem;color:var(--secondary-text-color,#3c5a5c)}.dim-level{margin:.35rem 0 0}.dim-level input{height:44px}`);
      const fan=this.scope?.entity?.startsWith('fan.');
      const kind=add('small',fan?'Lüfter':this.scope?.entity?.startsWith('light.')?'Licht':'Schalter');kind.className='device-kind';
      const glyph=psZoneGlyph();glyph.dataset.psDeviceKindGlyph='';kind.prepend(glyph);psSetEntityGlyph(glyph,psEntityGlyph(this.scope?.entity,this.ha?.states?.[this.scope?.entity]));
      add('h2',title);
      if(this.embedded.openDetails){const details=add('button','Entitätsdetails');details.type='button';details.className='ps-device-original-detail';details.setAttribute('aria-label','Entitätsdetails: '+title);details.onclick=()=>{if(details.isConnected)this.embedded.openDetails(details);};}
      const note=add('p',text);note.className='device-note';note.setAttribute('role','status');
      const controls=add('div','');controls.className='device-controls';
      return (caption,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=caption;controls.append(b);b.onclick=()=>{if(!b.isConnected||b.disabled)return;const focused=this.shadowRoot.activeElement===b;b.disabled=true;fn(focused);};return b;};

    }
    if(!shellHeading){
      add('small',this.dialog?'PILOTSUITE  /  NUR LESEN':this.workspace?'PILOTSUITE  /  HABITUS-ZONEN':'PILOTSUITE  /  EINZELGERÄT');
      add('h1',title);
    }
    if(text||!shellHeading)add('p',text).setAttribute('role','status');
    return (caption,fn)=>{const b=add('button',caption);b.onclick=()=>{if(!b.isConnected||b.disabled)return;b.disabled=true;fn()};return b};
  }
  async call(op,data,timeoutMs=13000){
    let timer;
    const deviceRead=op==='workspace'&&data?.include_device_scope===true;
    const requireMediaWitness=deviceRead&&psNativeMediaWitnessRequired(this,null);
    const mediaRead=deviceRead?psNativeMediaWitnessRead(this,data.anchor):null;
    try{
      const answer=await Promise.race([
        this.ha.callWS({type:'pilotsuite_single_action/'+op,...data,...(mediaRead?{native_media_witnesses:true}:{})}),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),timeoutMs);}),
      ]);
      // A scope begun as Native admin must never fall back to the old raw
      // exact path if capture/ACK failed or a role changed before the receipt.
      if(requireMediaWitness&&answer&&typeof answer==='object')(this.nativeMediaWitnessRequiredScopes??=new WeakSet()).add(answer);
      mediaRead?.bind(answer);return answer;
    }catch(error){mediaRead?.clear();throw error;}
    finally{clearTimeout(timer);}
  }
  observeWorkspaceRegistryLabels(before,after){
    // Native frontend supplies authenticated EntityRegistryDisplayEntry objects
    // with labels. Never infer assignments from this data; re-read workspace.
    if(!this.workspace||this.nativeView||this.offline||!before||!after||before===after||
       typeof before!=='object'||typeof after!=='object'||Array.isArray(before)||Array.isArray(after))return;
    const labels=row=>Array.isArray(row?.labels)?row.labels.filter(id=>typeof id==='string').sort():[];
    const anchor=this.anchor,scope=this.workspaceLabelScope;
    const candidateTags=new Set([...labels(before[anchor]),...labels(after[anchor])].filter(id=>id!=='habitus_zone'));
    const keys=new Set([...Object.keys(before),...Object.keys(after)]);
    if(![...keys].some(key=>{
      const old=labels(before[key]),next=labels(after[key]);
      if(JSON.stringify(old)===JSON.stringify(next))return false;
      if(key===anchor||scope?.has(key))return true;
      if(!anchor)return key.startsWith('binary_sensor.')&&[...old,...next].includes('habitus_zone');
      // Client registry data is only an invalidation hint. Possible new
      // members are fetched from the server with the unchanged native scope.
      return [...old,...next].some(id=>candidateTags.has(id));
    }))return;
    this.disposeInlineHistory?.({preserveGeometry:true});this.disposeInlineHistory=null;
    this.workspaceLabelPending={seq:this.seq,anchor:this.anchor,room:this.room,actor:this.ha.user?.id,connection:this.connection};
    this.queueWorkspaceLabelRefresh();
  }
  queueWorkspaceLabelRefresh(){
    const pending=this.workspaceLabelPending;
    const ready=()=>pending&&this.workspaceLabelPending===pending&&this.workspace&&
      !this.nativeView&&!this.offline&&this.isConnected&&this.seq===pending.seq&&this.workspaceLabelReady===pending.seq&&
      this.anchor===pending.anchor&&this.room===pending.room&&this.ha.user?.id===pending.actor&&
      this.connection===pending.connection&&!this.workspaceLabelInteracted&&!this.shadowRoot.activeElement;
    if(!ready())return;
    clearTimeout(this.workspaceLabelTimer);
    this.workspaceLabelTimer=setTimeout(()=>{if(ready())this.showWorkspace();},220);
  }
  queueDeviceRefresh(){
    const tile=this.deviceTile;
    if(!tile||!tile.dirty||!tile.current||this.offline||!this.isConnected||this.shadowRoot.activeElement)return;
    clearTimeout(this.deviceRefresh);
    this.deviceRefresh=setTimeout(()=>{
      if(this.deviceTile===tile&&tile.dirty&&tile.current&&!this.shadowRoot.activeElement&&!this.offline&&this.isConnected)
        this.read(undefined,undefined,tile.feedback);
    },180);
  }
  deviceObservation(entity){
    const row=this.ha.states?.[entity],state=row?.state;
    if(state==='unavailable')return {current:false,state,text:'Nicht erreichbar'};
    if((state!=='on'&&state!=='off')||row.attributes?.restored||row.attributes?.assumed_state)
      return {current:false,state:'unknown',text:'Status unbekannt'};
    const fan=entity?.startsWith('fan.');
    if(fan&&row.entity_id!==entity)return {current:false,state:'unknown',text:'Status unbekannt'};
    const level=row.attributes?.brightness,speed=row.attributes?.percentage;
    const pct=state==='on'&&fan&&Number.isFinite(speed)&&speed>=0&&speed<=100?' · '+speed+' % Drehzahl':
      state==='on'&&!fan&&Number.isInteger(level)&&level>=0&&level<=255?' · '+Math.round(level*100/255)+' %':'';
    return {current:true,state,text:(state==='on'?'Ein':'Aus')+pct,updated:row.last_updated};
  }
  mountDeviceTile(entity,feedback,observation,needsRead=false){
    const note=this.shadowRoot.querySelector('.device-note'),badge=document.createElement('span');
    badge.className='device-state';note.before(badge);note.hidden=!note.textContent;
    this.deviceTile={entity,badge,feedback,observedAt:observation.updated,current:observation.current,
      blocked:needsRead,dirty:false};
    this.syncDeviceTile();
  }
  syncDeviceTile(){
    const tile=this.deviceTile;
    if(!tile||this.offline||tile.entity!==this.scope?.entity)return;
    const {state,text,current,updated}=this.deviceObservation(tile.entity);
    const glyph=this.shadowRoot.querySelector('[data-ps-device-kind-glyph]');if(glyph)psSetEntityGlyph(glyph,psEntityGlyph(tile.entity,this.ha.states?.[tile.entity]));
    if(tile.badge.textContent!==text){tile.badge.textContent=text;tile.badge.setAttribute('aria-label','Gerätezustand: '+text);}
    tile.badge.dataset.state=state;
    // A disconnected or assumed state must not leave the old controls active.
    // Reconnected controls require a fresh authorized inspection.
    if(!current){tile.blocked=true;clearTimeout(this.deviceRefresh);}
    for(const node of this.shadowRoot.querySelectorAll('.device-controls,.dim-level'))node.hidden=tile.blocked;
    if(tile.current!==current||tile.observedAt!==updated){
      tile.current=current;tile.observedAt=updated;tile.dirty=true;this.queueDeviceRefresh();
    }
    const primary=!tile.blocked&&!tile.dirty?(state==='on'?'turn_off':state==='off'?'turn_on':null):null;
    for(const control of this.shadowRoot.querySelectorAll('[data-device-command]')){
      const value=String(control.dataset.deviceCommand===primary);
      if(control.dataset.primary!==value)control.dataset.primary=value;
    }
  }
  ordinaryDevice(entity=this.scope?.entity){return /^(light|switch)\./.test(entity||'')}
  async inspectOrdinary(scope,seq,receipt,prior){
    // A native entity may publish its new state after confirm returns.
    // Wait only on re-inspections: never retry a preview, proof or write.
    let latest=await this.call('inspect',scope,2500);
    if(!receipt?.context||receipt.status!=='submitted'||latest.aggregate)return latest;
    for(const delay of [220,480]){
      if(seq!==this.seq||this.offline||scope!==this.scope||latest.revision!==prior.revision)return latest;
      const expected=prior.action==='set_brightness'?
        latest.value==='on'&&latest.brightness===Math.round(prior.amount*255/100):
        latest.value===(prior.action==='turn_on'?'on':'off');
      if(latest.context===receipt.context&&expected)return latest;
      await new Promise(resolve=>setTimeout(resolve,delay));
      if(seq!==this.seq||this.offline||scope!==this.scope)return latest;
      try{latest=await this.call('inspect',scope,850);}catch{break;}
    }
    return latest;
  }
  focusOrdinaryStatus(){
    const node=this.shadowRoot.querySelector('.device-state:not([hidden]),.device-note:not([hidden])');
    if(node){node.tabIndex=-1;node.focus({preventScroll:true});}
    return node;
  }
  async read(receipt,prior,preservedFeedback,returnFocus=false){
    const seq=++this.seq,scope=this.scope,everyday=this.ordinaryDevice(),fan=scope?.entity?.startsWith('fan.');
    this.draw(this.embedded?.name||prior?.name||'Gerätestatus',receipt?'Auftrag übergeben. Zustand wird separat gelesen …':'Zustand und Rechte werden geprüft …');
    const pendingFocus=returnFocus&&this.focusOrdinaryStatus();
    const restoreFocus=()=>pendingFocus&&this.shadowRoot.activeElement===pendingFocus&&
      (!this.embedded?.scopeCurrent||this.embedded.scopeCurrent()===true);
    try{
      let d=await (everyday?this.inspectOrdinary(scope,seq,receipt,prior):this.call('inspect',scope));if(seq!==this.seq)return;
      if(fan){
        if(d.entity!==scope.entity)throw Error('scope');
        const direction=d.value==='off'?'turn_on':d.value==='on'?'turn_off':null,observation=this.deviceObservation(scope.entity);
        const reported=Date.parse(d.reported??''),updated=Date.parse(observation.updated??'');
        const fresh=direction&&observation.current&&observation.state===d.value&&Number.isFinite(reported)&&reported===updated;
        // Existing exact native inspect grants only on/off. A reported speed
        // is observation, not an authorized fan parameter or generic service.
        d={...d,actions:fresh?(Array.isArray(d.actions)?d.actions.filter(action=>action===direction):d.action===direction?[direction]:[]):[],parameter:null,undo:null};
      }
      const stateName=d.entity.startsWith('input_number.')?[d.value,d.unit].filter(Boolean).join(' '):({on:'Ein',off:'Aus',playing:'Wiedergabe',paused:'Pausiert',idle:'Bereit'})[d.value]||d.value;
      const level=d.brightness;
      const state=d.value==='on'&&Number.isInteger(level)&&level>=0&&level<=255
        ? `${stateName} · ${Math.round(level*100/255)} %` : stateName;
      this.last=`${d.zone} · ${d.entity} · ${state}`;
      const same=receipt&&receipt.status==='submitted'&&receipt.context&&d.context===receipt.context&&d.revision===prior.revision;
      const numeric=prior?.amount!==undefined;
      const helperUnits={set_minutes:'min',set_lux:'lx',set_percent:'%'};
      const changedHelper=Object.hasOwn(helperUnits,prior?.action);
      const matched=!d.aggregate&&same&&(numeric?receipt.amount===prior.amount&&(changedHelper?
          Number(d.value)===prior.amount:d.value==='on'&&level===Math.round(prior.amount*255/100)):
          d.value===(prior.action==='turn_on'?'on':'off'));
      const target=numeric?`${receipt?.status==='submitted'?'Auftrag angenommen. ':'Auftrag unklar. '}Soll ${prior.amount}${changedHelper?` ${helperUnits[prior.action]}`:` % (${Math.round(prior.amount*255/100)}/255)`}. `:'';
      const rule=d.rule_parameter;
      const linked=rule&&typeof rule.label==='string'&&typeof rule.entity==='string'&&rule.entity.startsWith('automation.')
        ?` Regel: ${rule.label}. Der Wert liegt im vorhandenen Helfer.`:'';
      const msg=receipt?(d.aggregate?'Gruppenstatus gelesen; einzelne Leuchten nicht bestätigt. Kein erneuter Befehl. ':
        matched?(changedHelper?'Helferwert aus Home Assistant bestätigt. Regel unverändert. ':'Zustand im Auftragskontext bestätigt. '):'Wirkung nicht bestätigt. Kein erneuter Befehl. '):'';
      const actions=Array.isArray(d.actions)?d.actions:(d.action?[d.action]:[]);
      const feedback=prior?.lightUndo&&receipt?(matched?'Leuchte ausgeschaltet.':'Rücknahme nicht bestätigt. Kein erneuter Befehl.'):
        receipt?(everyday?(matched?'':(d.aggregate?'Wirkung nicht bestätigt. ':'')+msg.trim()):'Letzter Auftrag: '+msg.trim()):preservedFeedback;
      const returnToStatus=restoreFocus();
      const btn=this.draw(d.name,this.embedded?.inline?
        [!actions.length&&!d.parameter?'Nur lesen.':'',feedback].filter(Boolean).join(' '):
        `${d.zone} · ${d.entity} · ${state}.${linked} ${target}${everyday?feedback||'':msg||preservedFeedback||''}${actions.length||d.parameter?'':'Keine Freigabe oder passende Funktion für diese Aktion.'}`);
      if(!receipt||everyday||fan)for(const [action,label] of [['turn_on','Einschalten'],['turn_off','Ausschalten']]){
        const direction=d.value==='on'?'turn_off':d.value==='off'?'turn_on':null;
        if(actions.includes(action)&&(!everyday||direction===action)){
          const ordinary=/^(light|switch)\./.test(d.entity);
          const button=btn(label+(ordinary?'':' prüfen'),focused=>ordinary?this.ordinary({...d,action},focused):this.preview({...d,action}));
          if(this.embedded?.inline&&ordinary)button.dataset.deviceCommand=action;
        }
      }
      if(d.parameter==='set_brightness'&&(!receipt||everyday)){
        const [min,max,step]=d.bounds;
        const label=document.createElement('label'), output=document.createElement('span'), input=document.createElement('input');
        label.className='dim-level';label.textContent='Helligkeit · ';
        Object.assign(input,{type:'range',min,max,step,value:Math.round(level*100/255)});
        input.setAttribute('aria-label','Helligkeit');
        const show=()=>{output.textContent=`${input.valueAsNumber} %`;};
        show();input.addEventListener('input',show);
        input.addEventListener('change',()=>{
          if(!input.isConnected||input.disabled||seq!==this.seq||this.offline||!input.checkValidity()||
             input.valueAsNumber===Math.round(level*100/255))return;
          input.disabled=true;this.ordinary({...d,action:'set_brightness',amount:input.valueAsNumber});
        });
        label.append(output,input);this.shadowRoot.append(label);
      }else if(d.parameter&&!receipt){
        const minutes=d.parameter==='set_minutes',lux=d.parameter==='set_lux',percent=d.parameter==='set_percent',unit=helperUnits[d.parameter]||'%';
        const [min,max,step]=d.bounds;
        const label=document.createElement('label'),input=document.createElement('input');
        label.style.display='block';label.style.margin='16px 0 6px';
        label.textContent=`${minutes?'Gemeinsame Minutenbasis':lux?'Vorhandene Lux-Grenze':percent?'Ausleuchtungsziel':'Helligkeit'} · ${min}–${max} ${unit} · Schritt ${step} `;
        Object.assign(input,{type:'number',min,max,step,required:true,value:minutes||lux||percent?Number(d.value):Math.round(level*100/255)});
        input.style.cssText='font:inherit;width:6em;padding:12px;border-radius:8px;display:block;margin-top:8px';
        label.append(input);this.shadowRoot.append(label);
        const preview=amount=>this[d.parameter==='set_brightness'?'ordinary':'preview']({...d,action:d.parameter,amount,undo:false});
        btn(minutes?'Minutenbasis prüfen':lux?'Lux-Grenze prüfen':percent?'Ausleuchtungsziel prüfen':'Helligkeit einstellen',()=>{
          if(input.reportValidity())preview(input.valueAsNumber);
          else label.nextElementSibling.disabled=false;
        });
      }
      if(matched&&prior?.action==='turn_on'&&d.entity===scope.entity&&d.entity.startsWith('light.')&&
         actions.includes('turn_off')&&typeof receipt.undo_candidate==='string'&&
         /^[A-Za-z0-9_-]{32}$/.test(receipt.undo_candidate)&&!this.offline){
        const undo=btn('Einschalten rückgängig machen',()=>this.previewLightUndo(d,receipt.undo_candidate));
        if(undo){undo.dataset.deviceUndo='';setTimeout(()=>undo.remove(),120000);}
      }
      if(matched&&prior?.action==='turn_on'&&receipt.witnessed_undo_available===true&&!this.offline){
        const note=document.createElement('p');note.textContent='Einzeln rückgängig im Zonenverlauf prüfen (kurzzeitig verfügbar).';note.setAttribute('role','status');this.shadowRoot.append(note);
      }
      if(Number.isInteger(d.undo)&&(!receipt||matched))btn('Rücknahme prüfen',()=>this.preview({...d,action:d.parameter,amount:d.undo,undo:true}));
      const review=d.review_parameter;
      if(!receipt&&!d.parameter&&this.ha.user?.is_admin&&d.entity.startsWith('input_number.')&&
          typeof d.registry_id==='string'&&typeof review?.rule==='string'&&Object.hasOwn(helperUnits,review.action)){
        btn('Helfer für mich freigeben',()=>this.previewParameterGrant(d,review));
      }
      if(!everyday)btn('Zustand neu lesen',()=>this.read());
      if(this.embedded?.inline)this.mountDeviceTile(d.entity,feedback,this.deviceObservation(d.entity));
      if(returnToStatus)this.focusOrdinaryStatus();
    }catch{
      if(seq!==this.seq)return;
      const entity=this.scope?.entity,observation=this.deviceObservation(entity);
      if(everyday){
        const returnToStatus=restoreFocus(),feedback=preservedFeedback||'Bedienung gerade nicht verfügbar.';
        this.draw(this.embedded?.name||prior?.name||'Gerät',feedback);
        if(this.embedded?.inline)this.mountDeviceTile(entity,feedback,observation,true);
        if(returnToStatus)this.focusOrdinaryStatus();
      }else this.failure(receipt?'Wirkung unklar.':'Gerät offline, nicht zugeordnet oder nicht lesbar.');
    }
  }
  failure(text){this.last=null;this.draw('Keine Bestätigung',text+' Es wird nichts automatisch wiederholt.')('Zustand neu lesen',()=>this.read())}
  previewParameterGrant(d,review){
    const seq=++this.seq;
    const user=this.ha.user?.id,scope=this.scope;
    const button=this.draw('Helfer freigeben',`${d.zone} · ${d.name} · Regel: ${review.rule}. Nur für dein Konto. Der aktuelle Wert ändert sich dadurch nicht.`);
    button('Freigabe bestätigen',async()=>{
      if(seq!==this.seq||this.offline||!this.ha.user?.is_admin||this.ha.user.id!==user)return;
      const send=++this.seq;this.draw(d.name,'Freigabe wird geprüft …');
      try{
        await this.call('change',{operation:'grant',user_id:user,zone_id:scope.anchor,member_id:scope.entity,
          registry_id:d.registry_id,binding_revision:d.revision,action:review.action});
        if(send===this.seq)await this.read();
      }catch{if(send===this.seq)this.failure('Freigabe abgelehnt oder nicht bestätigt.')}
    });
    button('Abbrechen',()=>this.read());
  }
  async ordinary(d,returnFocus=false){
    const scope=this.scope,{action,revision,reported}=d,observation=this.deviceObservation(scope.entity);
    const parentCurrent=()=>!this.embedded?.scopeCurrent||this.embedded.scopeCurrent()===true;
    if(!this.isConnected||!parentCurrent()||this.offline||(this.embedded?.inline&&(!observation.current||this.deviceTile?.blocked))
        ||!['turn_on','turn_off','set_brightness'].includes(action)
        ||!this.ordinaryDevice()||(action==='set_brightness'&&!scope.entity.startsWith('light.')))return;
    const seq=++this.seq;this.draw(d.name,'Auftrag wird übergeben …');
    const pendingFocus=returnFocus&&this.focusOrdinaryStatus();
    const restoreFocus=()=>pendingFocus&&this.shadowRoot.activeElement===pendingFocus&&parentCurrent();
    try{
      const dim=action==='set_brightness';
      const {proof}=await this.call(dim?'parameter':'preview',{...scope,action,revision,reported,
        ...(dim?{amount:d.amount,undo:false}:{})});
      if(!this.isConnected||!parentCurrent()||seq!==this.seq||this.offline||scope!==this.scope)return;
      const receipt=await this.call('confirm',{proof});
      if(seq===this.seq)await this.read(receipt,d,undefined,restoreFocus());
    }catch(err){
      if(seq===this.seq){
        const feedback=err.code==='refused'?'Schalten derzeit nicht möglich.':
          'Keine Rückmeldung zum Schaltbefehl.';
        await this.read(undefined,d,feedback,restoreFocus());
      }
    }
  }
  async previewLightUndo(d,candidate){
    const scope=this.scope,connection=this.connection,actor=this.ha.user?.id,seq=++this.seq;
    const active=n=>n===this.seq&&this.isConnected&&!this.offline&&scope===this.scope&&
      !!actor&&actor===this.ha.user?.id&&connection===this.connection&&
      (!this.embedded?.scopeCurrent||this.embedded.scopeCurrent()===true);
    const unavailable='Rücknahme nicht mehr möglich. Zustand oder Berechtigung haben sich möglicherweise geändert.';
    if(!active(seq))return;
    this.draw(d.name,'Rücknahme wird geprüft …');
    try{
      const result=await this.call('light_undo_preview',{...scope,candidate});
      if(!active(seq))return;
      if(result?.action!=='turn_off'||typeof result.proof!=='string'||result.seconds!==10){
        await this.read(undefined,d,unavailable);return;
      }
      const btn=this.draw(d.name,'Ein → Aus. Schaltet nur diese Leuchte aus. Vorschau 10 Sekunden gültig.');
      const timer=setTimeout(()=>{if(active(seq))this.read(undefined,d,'Rücknahmevorschau abgelaufen.');},10000);
      btn('Ausschalten bestätigen',async()=>{
        if(!active(seq))return;
        clearTimeout(timer);
        const send=++this.seq;this.draw(d.name,'Rücknahme wird übergeben …');
        try{
          const receipt=await this.call('confirm',{proof:result.proof});
          if(!active(send))return;
          await this.read(receipt?.status==='submitted'?receipt:undefined,{...d,action:'turn_off',lightUndo:true},
            'Rücknahme nicht bestätigt. Kein erneuter Befehl.');
        }catch(error){
          if(active(send))await this.read(undefined,d,error?.code==='refused'?unavailable:
            'Keine Rückmeldung zur Rücknahme. Kein erneuter Befehl.');
        }
      });
      btn('Abbrechen',()=>{clearTimeout(timer);if(active(seq))this.read();});
    }catch{if(active(seq))await this.read(undefined,d,unavailable);}
  }
  async preview(d){
    const scope=this.scope,actor=this.ha?.user?.id,connection=this.connection;
    const current=n=>n===this.seq&&this.isConnected&&!this.offline&&scope===this.scope&&
      actor===this.ha?.user?.id&&connection===this.connection&&(!this.embedded?.scopeCurrent||this.embedded.scopeCurrent()===true);
    const {action,revision,reported}=d,fan=scope?.entity?.startsWith('fan.');
    const fresh=()=>{
      if(!fan)return true;
      const observation=this.deviceObservation(scope.entity),stamp=Date.parse(reported??''),updated=Date.parse(observation.updated??'');
      return ['turn_on','turn_off'].includes(action)&&d.entity===scope.entity&&d.amount===undefined&&observation.current&&
        observation.state===d.value&&Number.isFinite(stamp)&&stamp===updated;
    };
    if(!current(this.seq))return;
    if(!fresh()){this.failure('Zuordnung, Zustand oder Freigabe geändert.');return;}
    const seq=++this.seq;
    try{
      const param=d.amount!==undefined;
      const {proof}=await this.call(param?'parameter':'preview',{...scope,action,revision,reported,...(param?{amount:d.amount,undo:!!d.undo}:{})});
      if(!current(seq))return;
      if(!fresh()){this.failure('Zuordnung, Zustand oder Freigabe geändert.');return;}
      const text=action==='set_minutes'?`${Number(d.value)} min → ${d.amount} min. Gemeinsame Basis für mehrere Regelzweige, keine feste Laufzeit`:
        action==='set_lux'?`${Number(d.value)} lx → ${d.amount} lx. Setzt nur den vorhandenen Helferwert; Automationen können darauf reagieren`:
        action==='set_percent'?`${Number(d.value)} % → ${d.amount} %. Die bestehende Lichtregel kann sofort neu auswerten`:
        action==='set_brightness'?`${Math.round(d.brightness*100/255)} % → ${d.amount} % (${Math.round(d.amount*255/100)}/255)`:
        action==='turn_on'?'Einschalten':'Ausschalten';
      const btn=this.draw(d.undo?'Rücknahme bestätigen':'Aktion bestätigen',`${d.zone} · ${d.name} (${d.entity}) · ${text}. Nur dieses Ziel. Gültig für 10 Sekunden.`);
      btn(action==='set_percent'?'Wert speichern':'Jetzt bestätigen',async()=>{
        if(!current(seq))return;
        if(!fresh()){this.failure('Zuordnung, Zustand oder Freigabe geändert.');return;}
        const send=++this.seq;this.draw(d.name,'Bestätigung wird geprüft …');
        try{const receipt=await this.call('confirm',{proof});if(current(send))await this.read(receipt,d)}
        catch(err){if(current(send))this.failure(err.code==='refused'?'Abgelehnt oder veraltet.':'Auftragsstatus unklar.')}
      });
      btn('Abbrechen',()=>{if(current(seq))this.read();});
      setTimeout(()=>{if(current(seq)){this.seq++;this.failure('Vorschau abgelaufen.')}},10000);
    }catch{if(current(seq))this.failure('Zuordnung, Zustand oder Freigabe geändert.')}
  }
}
if(!customElements.get('ps-zone-action'))customElements.define('ps-zone-action',PilotSuiteAction);
