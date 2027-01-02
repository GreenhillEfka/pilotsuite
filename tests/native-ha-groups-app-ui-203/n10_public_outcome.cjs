'use strict';
// Never publish a request, reply, URL, entity/connection ID, exception text,
// frame metadata, credentials, auth/session trace, screenshot or browser log.
// Recognise only a fixed diagnostic vocabulary, not arbitrary supplied text.
const {fixedReport}=require('./n10_fixture_ipc.cjs');
const {cleanHttpDiagnostic}=require('./n10_http_diagnostic.cjs');
const PHASES=Object.freeze(['core_start','app_start','browser_start','native_login','native_host','presence_module','stale_scope','climate_module','house_lux','native_original','focus_return','native_audit','observations_complete']);
// These names are diagnostic labels ONLY, never a permitted WS command list.
const diagnostic=['subscribe_entities','get_panels','get_services','frontend/get_translations','frontend/get_user_data','lovelace/config','config/entity_registry/list','config/device_registry/list','config/area_registry/list','config/label_registry/list','history/history_during_period','call_service','config_entries/options/flow','auth/long_lived_access_token'];
const known=new Set(diagnostic);
function publicOutcome({phase,complete,denied,error,core,nativeHttp}){
 const h=cleanHttpDiagnostic(nativeHttp);
 const c=fixedReport(core);
 const witnessed=complete===true&&!error&&c.phase==='native_audit'&&c.failure==='none'&&c.ipc==='none';
 const rejected=Array.isArray(denied)?denied:[];
 let blocker='fixture_or_observation_not_proven', candidate='not_reported';
 if(rejected.some(x=>typeof x==='string'&&x.startsWith('unapproved/unproven native frontend command: '))){
   blocker='unapproved_native_host_command';
   const names=rejected.filter(x=>typeof x==='string'&&x.startsWith('unapproved/unproven native frontend command: ')).map(x=>x.slice('unapproved/unproven native frontend command: '.length));
   if(names.length===1&&known.has(names[0]))candidate=names[0];
   else candidate='other_or_multiple_unproved_commands';
 }else if(rejected.some(x=>typeof x==='string'&&x.startsWith('unapproved/unproven native host GET: ')))blocker='unapproved_native_http_read';
 else if(rejected.some(x=>typeof x==='string'&&x.startsWith('unapproved native frontend POST: ')))blocker='unapproved_native_http_post';
 else if(rejected.length)blocker='read_boundary_rejected';
 else if(phase==='core_start'&&(c.failure!=='none'||c.ipc!=='none'))blocker='core_fixture_startup_failed';
 else if(witnessed)blocker='native_cleanup_and_complete_oracle_still_required';
 return {status:witnessed&&rejected.length===0?'OBSERVATIONS_ONLY_NOT_QUALIFIED':'BLOCKED_NOT_QUALIFIED',phase:PHASES.includes(phase)?phase:'not_reported',blocker,diagnostic_command:candidate,core_diagnostic:c,native_http_diagnostic:h,full_app_gate:false};
}
module.exports={publicOutcome};
