'use strict';
// Private child IPC. Public diagnostics come only from the fixed phase and
// exception classes, never from stdout, stderr, payload, signal or exception text.
const {createInterface}=require('node:readline');
const CORE_PHASES=new Set(['imports','isolation','versions','core_initialize','core_bootstrap','bootstrap_base','bootstrap_core_components','bootstrap_core_config','bootstrap_remaining_components','bootstrap_base_false','bootstrap_core_components_false','bootstrap_core_config_invalid','bootstrap_core_config_error','bootstrap_core_config_requirements','bootstrap_components','native_panel','native_owner','fixture_login','service_auth','core_started','native_http','group_component','fixture_labels','fixture_sources','group_schema_plan','group_options_form','group_options_submit','group_options_reload','group_options_readback','group_ready','group_flow_menu','group_flow_form','group_flow_submit','group_entry_loaded','zone_reference','house_reference','snapshot','event_monitor','seed_ready','native_audit']);
const CORE_ROLES=new Set(['none','presence','temperature','humidity','house_lux']);
const CORE_FAILURES=new Set(['none','missing_module','import_error','pin_or_assertion','attribute_error','type_error','value_error','runtime_error','os_error','timeout','cancelled','other_error']);
const IPC_FAILURES=new Set(['none','process_exit','spawn_failed','deadline','protocol_invalid']);
const blank=()=>({phase:'not_reported',role:'none',failure:'none',ipc:'none'});
function fixedDiagnostic(r){
 return r!==null&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).sort().join('|')==='failure|phase|role'&&CORE_PHASES.has(r.phase)&&CORE_ROLES.has(r.role)&&CORE_FAILURES.has(r.failure);
}
function fixedReport(r){
 if(r===null||typeof r!=='object'||Array.isArray(r))return blank();
 const clean={phase:CORE_PHASES.has(r.phase)?r.phase:'not_reported',role:CORE_ROLES.has(r.role)?r.role:'none',failure:CORE_FAILURES.has(r.failure)?r.failure:'none',ipc:IPC_FAILURES.has(r.ipc)?r.ipc:'none'};
 return clean;
}
function fixtureChannel(proc,marker,{core=false,deadline=180000}={}){
 const queue=[],waiters=[];let terminal=null,report=blank();
 const diagnostics='STAGE3_CORE_DIAG:';
 function fail(kind){
  if(terminal)return; terminal=kind;report.ipc=kind;
  while(waiters.length){const w=waiters.shift();clearTimeout(w.timer);w.reject(Error('fixture IPC blocked'));}
 }
 function receive(data){
  if(terminal)return;
  if(core&&data.startsWith(diagnostics)){
   let r;try{r=JSON.parse(data.slice(diagnostics.length));}catch{fail('protocol_invalid');return;}
   if(!fixedDiagnostic(r)||report.failure!=='none'){fail('protocol_invalid');return;}
   report={...r,ipc:report.ipc};return;
  }
  if(!data.startsWith(marker))return;
  let value;try{value=JSON.parse(data.slice(marker.length));}catch{fail('protocol_invalid');return;}
  // The actual Core may not issue Ready or Audit data after failure or before
  // the independently reported corresponding fixture milestone.
  if(core&&(report.failure!=='none'||!['seed_ready','native_audit'].includes(report.phase))){fail('protocol_invalid');return;}
  if(waiters.length){const w=waiters.shift();clearTimeout(w.timer);w.resolve(value);}else queue.push(value);
 }
 createInterface({input:proc.stdout}).on('line',receive);
 // close occurs only once stdout was drained, so a last fixed diagnostic
 // is captured before a startup failure is classified as process exit.
 proc.on('close',()=>fail('process_exit'));proc.on('error',()=>fail('spawn_failed'));
 proc.stdin.on('error',()=>fail('process_exit'));proc.stdout.on('error',()=>fail('protocol_invalid'));
 function read(){
  if(terminal)return Promise.reject(Error('fixture IPC blocked'));
  if(queue.length)return Promise.resolve(queue.shift());
  return new Promise((resolve,reject)=>{
    const w={resolve,reject,timer:setTimeout(()=>fail('deadline'),deadline)};waiters.push(w);
  });
 }
 return {proc,read,ask:async data=>{if(terminal)throw Error('fixture IPC blocked');proc.stdin.write(JSON.stringify(data)+'\n');return read();},report:()=>fixedReport(report)};
}
module.exports={CORE_PHASES,CORE_ROLES,CORE_FAILURES,IPC_FAILURES,fixedDiagnostic,fixedReport,fixtureChannel};
