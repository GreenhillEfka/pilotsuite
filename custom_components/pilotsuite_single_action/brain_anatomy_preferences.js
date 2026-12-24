/** Browser-local visual preference only. No HA requests or credential storage.
 * Same-origin tabs serialize writes with Web Locks; without a lock, reads of
 * existing valid data remain available, but new assignments are not committed.
 */
import {reconcileZoneSlots,readZoneSlot} from './brain-anatomy-slots-v1.js';

const PREFIX='pilotsuite.brain-anatomy-slots.v1:',MAX_BYTES=4096;
const scopedId=value=>typeof value==='string'&&/^[a-zA-Z0-9._-]{1,128}$/.test(value);
const result=(status,record=null)=>Object.freeze({status,record});
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

/** Caller must supply the already verified active actor and durable HA
 * instance identity. Never substitute the hostname, display name, entity
 * name, a token, or a guessed instance. The storage object is localStorage
 * of that same browser origin; the key contains only the two opaque IDs.
 * isCurrent must reject a departed account, instance or incomplete view.
 */
export function createBrowserAnatomyPreferences({storage,locks,actorId,instanceId,segments,isCurrent}={}){
  const validScope=scopedId(actorId)&&scopedId(instanceId)&&typeof isCurrent==='function';
  const key=validScope?PREFIX+actorId+':'+instanceId:null;
  const current=()=>{
    try{return key!==null&&isCurrent()===true;}catch{return false;}
  };
  function load(){
    if(!current())return result('stale');
    if(!storage||typeof storage.getItem!=='function')return result('unavailable');
    let raw;
    try{raw=storage.getItem(key);}catch{return result('unavailable');}
    if(!current())return result('stale');
    if(raw===null)return result('missing');
    if(typeof raw!=='string'||raw.length>MAX_BYTES)return result('invalid');
    try{
      const data=JSON.parse(raw);
      // A stored literal null is not first-ever absence and cannot reset.
      if(data===null)return result('invalid');
      return result('ready',reconcileZoneSlots(data,[],segments));
    }catch{return result('invalid');}
  }
  function readSlot(id){
    const loaded=load();
    // A Mini can read this method but never reconciles a roster or writes.
    return Object.freeze({...readZoneSlot(loaded.status==='ready'?loaded.record:null,id,segments),
      preferenceStatus:loaded.status});
  }
  /** Invoke only from a positively confirmed complete overview roster.
   * Mini/partial/unknown projections cannot initialize or replace a record.
   * Never retry an uncertain save automatically.
   */
  async function reconcileCompleteRoster(visualIds,{source,signal}={}){
    if(source!=='complete-overview')return result('incomplete');
    const active=()=>!signal?.aborted&&current();
    if(!active())return result('stale');
    if(!storage||typeof storage.getItem!=='function'||typeof storage.setItem!=='function')return result('unavailable');
    if(!locks||typeof locks.request!=='function'){
      // Existing records still read; don't claim newly computed assignments.
      const existing=load();
      return existing.status==='ready'?result('read-only',existing.record):existing.status==='missing'?result('read-only'):existing;
    }
    try{
      return await locks.request(key,{mode:'exclusive',...(signal?{signal}:{})},lock=>{
        if(!lock||!active())return result('stale');
        const prior=load();
        if(!['ready','missing'].includes(prior.status))return prior;
        let next;
        try{next=reconcileZoneSlots(prior.record,visualIds,segments);}catch{return result('invalid-roster');}
        if(prior.status==='ready'&&equal(prior.record,next))return prior;
        // An empty roster provides no assignments and must not allocate a
        // new record. Existing tombstones survive an empty roster.
        if(prior.status==='missing'&&!next.assignments.length)return prior;
        if(!active())return result('stale');
        const serialized=JSON.stringify(next);
        if(serialized.length>MAX_BYTES)return result('invalid-roster');
        try{storage.setItem(key,serialized);}catch{return result('uncertain');}
        if(!active())return result('stale');
        const confirmed=load();
        if(confirmed.status!=='ready'||!equal(confirmed.record,next))return result('uncertain');
        return result('ready',confirmed.record);
      });
    }catch{return result(signal?.aborted?'stale':'unavailable');}
  }
  return Object.freeze({load,readSlot,reconcileCompleteRoster});
}

/** Read-only projection of the future explicitly attested native shared
 * store. Never allocate or write browser storage on this path. An invalid,
 * missing or conflicting envelope must stay neutral, not fall back locally. */
export function readSharedAnatomyMapping(envelope,{instanceId,visibleIds,segments,isCurrent}={}){
  const validId=value=>typeof value==='string'&&/^registry:[0-9a-f]{32}$/.test(value);
  try{
    if(isCurrent?.()!==true||typeof instanceId!=='string'||!/^[0-9a-f]{64}$/.test(instanceId)||
       !Array.isArray(visibleIds)||visibleIds.length>100||new Set(visibleIds).size!==visibleIds.length||
       !visibleIds.every(validId)||!envelope||Object.keys(envelope).sort().join(',')!=='record,revision,schema,scope,status'||
       envelope.schema!=='pilotsuite/anatomy-shared/1'||envelope.scope!==instanceId||envelope.status!=='ready'||
       typeof envelope.revision!=='string'||!/^[0-9a-f]{64}$/.test(envelope.revision)||!envelope.record)return null;
    const record=reconcileZoneSlots(envelope.record,[],segments),visible=new Set(visibleIds);
    if(record.assignments.some(([id])=>!visible.has(id))||isCurrent()!==true)return null;
    return Object.freeze({record,revision:envelope.revision});
  }catch{return null;}
}

/** Only the existing immutable reviewed model metadata, never a HA request. */
export async function loadBrainAnatomySegments({signal}={}){
  const response=await fetch(new URL('./brain-anatomy-segments-v1.json',import.meta.url),
    {signal,credentials:'same-origin',redirect:'error'});
  if(!response.ok)throw Error('Anatomical metadata unavailable');
  const bytes=await response.arrayBuffer();
  if(bytes.byteLength!==2692)throw Error('Anatomical metadata length');
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
