'use strict';
// Inert fixture classifier only. Positive evidence comes from actual Core
// response bytes, not this module's test examples or product's own parser.
const modes=Object.freeze(['--scene-hue-aftercheck','--scene-hue-aftercheck-stale',
 '--scene-hue-aftercheck-malformed','--scene-hue-aftercheck-revoked']);
const positive=modes[0],stale=modes[1],malformed=modes[2],revoked=modes[3];
const phase='scene-hue-aftercheck',statePath='/api/states/light.direct_fixture_hue_leaf',
 target='light.direct_fixture_hue_leaf',badTarget='light.unadmitted_fixture';
const workspacePin=Object.freeze({bytes:864336,sha256:'e957b5f147844bb5d354772e638438819d21b3181b05efed5738141fdbde9f9f'});
const currentGeneration='da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613';
const exact=(v,ks)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const hash=raw=>require('node:crypto').createHash('sha256').update(raw).digest('hex');
function modeFor(args){
 const hits=args.filter(arg=>arg.startsWith('--scene-hue-aftercheck'));
 if(!hits.length)return null;
 if(hits.length!==1||!modes.includes(hits[0])||JSON.stringify(args)!==JSON.stringify(['--main-app',hits[0],'--current-mini-stock']))
  throw Error('Invalid exact isolated Hue aftercheck mode');
 return hits[0];
}
function stateRequest({url,method,frame,main,bytes,redirect,authorization,bearer,cache,ready}){
 return ready===true&&method==='GET'&&frame===main&&!bytes&&!redirect&&!url.search&&!url.hash&&url.pathname===statePath&&
  typeof bearer==='string'&&bearer.length>0&&authorization==='Bearer '+bearer&&cache==='no-cache, no-store';
}
function micros(value){
 const m=typeof value==='string'&&value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/);
 if(!m)return null;const t=Date.parse(m[1]+'Z');
 if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,19)!==m[1])return null;
 const n=t*1000+Number((m[2]??'').padEnd(6,'0'));return Number.isSafeInteger(n)?n:null;
}
function stateBody(raw){
 try{
  if(!Buffer.isBuffer(raw)||raw.length<=0||raw.length>16000)return null;
  const row=JSON.parse(raw.toString('utf8')),a=row?.attributes,c=row?.context;
  if(!exact(row,['entity_id','state','attributes','last_changed','last_updated','last_reported','context'])||
     row.entity_id!==target||row.state!=='on'||!a||typeof a!=='object'||Array.isArray(a)||
     ['restored','assumed_state'].some(k=>Object.hasOwn(a,k)&&a[k]!==false)||
     ['entity_id','entity_ids','group','is_group','group_members'].some(k=>Object.hasOwn(a,k))||
     !exact(c,['id','parent_id','user_id'])||!/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(c.id??'')||
     !(c.user_id===null||typeof c.user_id==='string'&&/^[a-f0-9]{32}$/.test(c.user_id))||
     !(c.parent_id===null||typeof c.parent_id==='string'&&/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(c.parent_id)))return null;
  const times=[row.last_changed,row.last_updated,row.last_reported].map(micros);
  if(times.includes(null)||times[0]>times[1]||times[1]>times[2])return null;
  return Object.freeze({row,sha256:hash(raw)});
 }catch{return null;}
}
// Explicit negative fault injection. Genuine bytes remain bound to Core by
// SHA and are never replaced in the positive or late/stale or revoked path.
function malformedBody(raw){
 const value=stateBody(raw);if(!value)throw Error('Missing genuine upstream State');
 return Buffer.from(JSON.stringify({...value.row,entity_id:badTarget}));
}
function finalActorPacket(r,raw,ready,mode){
 return ready===true&&(mode===positive||mode===revoked)&&exact(r,['id','type'])&&r.type==='auth/current_user'&&
  Number.isSafeInteger(r.id)&&r.id>0&&JSON.stringify(r)===raw;
}
function finalActorReply(row,id,actor,mode){
 const v=row?.result;
 return (mode===positive||mode===revoked)&&exact(row,['id','type','success','result'])&&row.id===id&&row.type==='result'&&row.success===true&&
  exact(v,['id','name','is_owner','is_admin','credentials','mfa_modules'])&&v.id===actor&&
  v.name===(mode===positive?'isolated-direct-owner':'isolated-direct-admin')&&
  v.is_owner===(mode===positive)&&v.is_admin===(mode===positive)&&Array.isArray(v.credentials)&&Array.isArray(v.mfa_modules);
}
function offPacket(r,raw,allowed,seen,ready){
 return ready===true&&exact(r,['id','type','subscription'])&&r.type==='unsubscribe_events'&&Number.isSafeInteger(r.id)&&r.id>0&&
  JSON.stringify(r)===raw&&Number.isSafeInteger(r.subscription)&&r.subscription>0&&allowed.size===4&&allowed.has(r.subscription)&&!seen.has(r.subscription);
}
function offReply(row,id){return exact(row,['id','type','success','result'])&&row.id===id&&row.type==='result'&&row.success===true&&row.result===null;}
module.exports={modes,positive,stale,malformed,revoked,phase,statePath,workspacePin,currentGeneration,modeFor,stateRequest,stateBody,malformedBody,hash,finalActorPacket,finalActorReply,offPacket,offReply};
