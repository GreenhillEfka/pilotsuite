'use strict';
const {createHash}=require('node:crypto');
// Diagnostic classification ONLY of already-rejected native HTTP reads.
// This module cannot allow, retry or forward a request. No raw path, URL,
// query names/values, frames/IDs, login details or error text are retained.
// Fixed exact labels for official Core static routes and native login/onboarding
// resources, not a whitelist. Existing NativeHTTP decision remains untouched.
const EXACT=new Map([
 ['/sw-modern.js','native_sw_modern_script'],['/sw-legacy.js','native_sw_legacy_script'],
 ['/sw-modern.js.map','native_sw_modern_map'],['/sw-legacy.js.map','native_sw_legacy_map'],
 ['/robots.txt','native_robots_file'],['/onboarding.html','native_onboarding_page'],
 ['/api/onboarding','native_onboarding_status'],['/api/onboarding/installation_type','native_onboarding_install_type'],
 ['/.well-known/change-password','native_change_password_redirect']
]);
const CATEGORIES=new Set(['not_reported',...EXACT.values(),'native_asset_namespace_rejected','native_other_onboarding','native_other_api','native_other_auth','native_other_local','native_other_path','origin_or_url_unproven']);
const SOURCES=new Set(['not_reported','native_parent','child_frame','other_frame','unavailable']);
const METHODS=new Set(['not_reported','GET','HEAD']);
const ASSET_PROOF=new Set(['not_reported','exact_pinned_package_file','not_proven']);
const STEPS=new Set(['not_started','navigate_profile','username_field','password_field','submit_fixture_login','await_native_connection','owner_attestation','host_panel_navigation','not_reported']);
const blank=()=>({category:'not_reported',source:'not_reported',method:'not_reported',query_present:false,login_step:'not_reported',multiple:false,asset_proof:'not_reported'});
function cleanHttpDiagnostic(obj){
 if(!obj||typeof obj!=='object'||Array.isArray(obj))return blank();
 return {category:CATEGORIES.has(obj.category)?obj.category:'not_reported',source:SOURCES.has(obj.source)?obj.source:'not_reported',method:METHODS.has(obj.method)?obj.method:'not_reported',query_present:obj.query_present===true,login_step:STEPS.has(obj.login_step)?obj.login_step:'not_reported',multiple:obj.multiple===true,asset_proof:ASSET_PROOF.has(obj.asset_proof)?obj.asset_proof:'not_reported'};
}
function classifyRejectedRead(request,fixtureOrigin,mainFrame,loginStep,error,catalog){
 // Only the existing exact denied-read branch is classified; never parse or
 // publish an error message. Its prefix is checked solely for provenance.
 if(typeof error?.message!=='string'||!error.message.startsWith('unapproved/unproven native host GET: '))return null;
 const method=request.method();if(method!=='GET'&&method!=='HEAD')return null;
 let source='unavailable';
 try{const frame=request.frame();if(frame&&mainFrame&&frame===mainFrame)source='native_parent';else if(frame&&mainFrame&&frame.parentFrame()===mainFrame)source='child_frame';else if(frame)source='other_frame';}catch{}
 let category='origin_or_url_unproven',query_present=false,asset_proof='not_proven';
 try{
   const u=new URL(request.url());
   if(u.origin===fixtureOrigin&&!u.username&&!u.password&&!u.hash){
      const p=u.pathname;query_present=Boolean(u.search);
      if(catalog instanceof Set&&catalog.has(createHash('sha256').update(p).digest('hex')))asset_proof='exact_pinned_package_file';
      if(EXACT.has(p))category=EXACT.get(p);
      else if(['/static','/frontend_latest','/frontend_es5'].some(prefix=>p===prefix||p.startsWith(prefix+'/')))category='native_asset_namespace_rejected';
      else if(p.startsWith('/api/onboarding/'))category='native_other_onboarding';
      else if(p.startsWith('/api/'))category='native_other_api';
      else if(p.startsWith('/auth/'))category='native_other_auth';
      else if(p.startsWith('/local/')||p==='/local')category='native_other_local';
      else category='native_other_path';
   }
 }catch{}
 return cleanHttpDiagnostic({category,source,method,query_present,login_step:loginStep,multiple:false,asset_proof});
}
class RejectedNativeReadDiagnostic{
 constructor(){this.first=null;this.catalog=new Set();}
 pinCatalog(values){
  // Private inventory hashes are from the independently pinned installed
  // frontend wheel; never expose or accept them as forwarding permission.
  if(Array.isArray(values)&&values.length<=100000&&values.every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v))&&new Set(values).size===values.length)this.catalog=new Set(values);
 }
 observe(request,origin,mainFrame,step,error){
  const value=classifyRejectedRead(request,origin,mainFrame,step,error,this.catalog);
  if(!value)return;
  if(this.first===null)this.first=value;
  else this.first.multiple=true;
 }
 report(){return cleanHttpDiagnostic(this.first);}
}
module.exports={CATEGORIES,SOURCES,METHODS,STEPS,ASSET_PROOF,cleanHttpDiagnostic,classifyRejectedRead,RejectedNativeReadDiagnostic};
