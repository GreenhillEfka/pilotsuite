'use strict';
// Native parent host transport guard, separate from InstalledApp Gateway.
// A denied packet remains in the raw audit as blocked, never filtered.
const assert=require('node:assert/strict');
const HOST_READS=new Set(['auth/current_user','get_config','get_states']);
const HOST_EVENTS=new Set(['state_changed','entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated']);
const PHASES=new Set(['bootstrap','workspace','original','cleanup']);
const keys=(obj,required)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
 Object.keys(obj).sort().join('|')===[...required].sort().join('|');
const id=x=>Number.isSafeInteger(x)&&x>0;
const need=(v,msg)=>{if(!v)throw Error(msg);};
const packet=r=>{need(r&&typeof r==='object'&&!Array.isArray(r)&&id(r.id)&&typeof r.type==='string','native packet identity');return r.type;};
function checkHostRequest(phase,r,entities,original,active){
 const t=packet(r);
 need(PHASES.has(phase),'unknown native frontend phase');
 if(phase==='original')need(typeof original==='string'&&entities.has(original),'unverified Original member');
 if(HOST_READS.has(t)&&phase!=='cleanup')need(keys(r,['id','type']),'unexpected host read arguments');
 else if(t==='subscribe_events'&&['workspace','original'].includes(phase)){
  need(keys(r,['id','type','event_type'])&&HOST_EVENTS.has(r.event_type),'wildcard/unknown event subscription');
 }else if(t==='unsubscribe_events'&&phase!=='bootstrap'){
  need(keys(r,['id','type','subscription'])&&id(r.subscription)&&active.has(r.subscription),
       'unsubscribe must belong to this acknowledged connection');
 }else throw Error('unapproved/unproven native frontend command: '+t);
 return t;
}
function checkSupervisor(r,slug,session,prefix,ownerVerified){
 const t=packet(r);
 need(ownerVerified===true,'unverified owner before isolated Supervisor metadata');
 let result;
 if(t==='supervisor/ingress/session'&&keys(r,['id','type','slug'])&&r.slug===slug)
  result={session};
 else if(t==='supervisor/ingress/info'&&keys(r,['id','type','slug'])&&r.slug===slug)
  result={name:'Fixture PilotSuite App',slug,state:'started',version:'0.0.0-fixture',ingress_url:prefix};
 else if(t==='supervisor/ingress/validate_session'&&keys(r,['id','type','session'])&&r.session===session)
  result={};
 else if(t==='supervisor/api'&&keys(r,['id','type','endpoint'])&&r.endpoint==='/ingress/panels')
  result={panels:{}};
 else throw Error('unapproved fixture Supervisor command: '+t);
 return {id:r.id,type:'result',success:true,result};
}
function redactAuth(req){
 return req.type==='auth'?{type:'auth',credential:'native-fixture-auth-token-not-retained'}:req;
}
class HostBoundary{
 constructor({source,connection,owner,entities,trace,supervisor,slug,session,prefix}){
  need(source==='verified_native_parent','unproved native host source');
  this.connection=connection;this.owner=owner;this.entities=new Set(entities);
  this.trace=trace;this.supervisor=supervisor;this.slug=slug;this.session=session;this.prefix=prefix;
  this.phase='bootstrap';this.original=null;this.required=false;this.authSent=false;this.authenticated=false;
  this.failed=false;this.closed=false;this.ownerReply=false;this.ownerVerified=false;this.seen=new Set();this.pending=new Map();this.active=new Map();
  this.record('open');
 }
 record(kind,extra={}){
  const row={origin:'native_frontend_parent',connection:this.connection,phase:this.phase,kind,...extra};
  this.trace.push(row);return row;
 }
 send(req,forward,synthetic){
  // Origin above is not supplied in a packet. Keep blocked packets visible.
  need(!this.failed&&!this.closed,'native host connection terminally failed or closed');
  try{
   if(req?.type==='auth'){
    need(this.required&&!this.authSent&&keys(req,['type','access_token'])&&
         typeof req.access_token==='string'&&req.access_token.length>0,'wrong native auth lifecycle');
    this.authSent=true;this.record('auth_send',{request:redactAuth(req)});forward();return;
   }
   need(this.authenticated,'native host not authenticated');
   packet(req);need(!this.seen.has(req.id),'duplicate host request ID');
   if(req.type.startsWith('supervisor/')){
    const response=checkSupervisor(req,this.slug,this.session,this.prefix,this.ownerVerified);
    this.seen.add(req.id);
    // Not a Core response, explicitly separate fixture Supervisor provenance.
    this.supervisor.push({origin:'synthetic_supervisor_metadata',connection:this.connection,request:req,response});
    synthetic(response);return;
   }
   if(this.phase!=='bootstrap')need(this.ownerVerified,'host owner not confirmed');
   const kind=checkHostRequest(this.phase,req,this.entities,this.original,this.active);
   if(kind==='subscribe_events')need(this.ownerVerified,'owner not confirmed before subscription');
   this.seen.add(req.id);this.pending.set(req.id,req);
   this.record('request',{request:req});forward();
  }catch(err){
   this.failed=true;this.ownerReply=false;this.ownerVerified=false;
   this.record('blocked',{request:req?.type==='auth'?redactAuth(req):req,reason:String(err.message)});
   throw err;
  }
 }
 receive(r){
  need(!this.failed&&!this.closed,'native host connection terminally failed or closed');
  try{return this._receive(r);}catch(err){this.failed=true;this.ownerReply=false;this.ownerVerified=false;this.record('blocked_response',{response:r,reason:String(err.message)});throw err;}
 }
 _receive(r){
  if(r.type==='auth_required'){
   need(!this.required&&!this.authenticated,'unexpected native auth restart');
   this.required=true;this.record('auth_required',{response:r});return;
  }
  if(r.type==='auth_ok'){
   need(this.authSent&&!this.authenticated,'unexpected native auth acknowledgement');
   this.authenticated=true;this.record('auth_ok',{response:r});return;
  }
  need(this.authenticated,'response before authentication');
  if(r.type==='result'){
   need(id(r.id)&&this.pending.has(r.id),'unmatched native host reply');
   const req=this.pending.get(r.id);this.pending.delete(r.id);this.record('response',{response:r});
   if(req.type==='auth/current_user'){
    this.ownerReply=false;
    need(r.success===true&&r.result?.id===this.owner&&r.result?.is_admin===true,'wrong native host actor');
    this.ownerReply=true;
   }
   if(req.type==='subscribe_events'){
    need(r.success===true,'native subscription unacknowledged');this.active.set(r.id,req.event_type);
   }
   if(req.type==='unsubscribe_events'){
    need(r.success===true&&this.active.has(req.subscription),'subscription cleanup not verified');
    this.active.delete(req.subscription);
   }
   return;
  }
  if(r.type==='event'){
   need(this.active.has(r.id),'event without acknowledged native host subscription');
   const expected=this.active.get(r.id),e=r.event;
   need(e?.event_type===expected,'wrong subscribed event');
   if(expected==='state_changed')need(this.entities.has(e?.data?.entity_id),'event outside selected synthetic fixture');
   this.record('event',{response:r});return;
  }
  this.record('blocked_response',{response:r});
  throw Error('unproven native frontend response: '+r.type);
 }
 confirmOwner(actualParentActor){
  need(!this.failed&&!this.closed&&this.ownerReply&&actualParentActor===this.owner,'missing actual native owner/parent proof');
  this.ownerVerified=true;this.phase='workspace';
  this.record('owner_confirmed',{actor:actualParentActor});
 }
 enterOriginal(proof,entity){
  need(!this.failed&&!this.closed&&this.ownerVerified&&this.entities.has(entity)&&proof?.path==='original'&&proof?.status===200
       &&proof?.request?.entity_id===entity&&proof?.response?.entity_id===entity&&proof.response.status==='verified',
       'original without exact verified product route');
  this.original=entity;this.phase='original';
  this.record('original_scope',{entity_id:entity,request:proof.request,response:proof.response});
 }
 leaveOriginal(entity){
  need(!this.failed&&!this.closed&&this.phase==='original'&&this.original===entity,'wrong Original return');
  this.original=null;this.phase='workspace';this.record('original_return',{entity_id:entity});
 }
 close(){
  need(!this.failed&&!this.closed&&!this.pending.size,'failed/unresolved native host requests');
  // Normal parent persistent subscriptions may live until the actual
  // socket closes; preserve the exact list for independent Core cleanup
  // verification. No assertion that a live subscription disappeared.
  this.phase='cleanup';this.closed=true;this.ownerVerified=false;this.ownerReply=false;
  this.record('socket_closed',{acked_live_at_close:[...this.active.keys()].sort((a,b)=>a-b)});
 }
}
module.exports={HOST_READS,HOST_EVENTS,checkHostRequest,checkSupervisor,HostBoundary};
