/** Pure symbolic zone-to-surface slot assignment. No HA access or persistence. */
export const MESH_REVISION='hra-exterior-v1.3-z13-quadric-v1';
const SLOT_COUNT=13,NEUTRAL_SLOT=13;
// The caller must supply a verified durable identity, never a display name,
// friendly entity name, roster index, or temporary runtime key. ASCII-only
// tokens make sorting byte-stable and avoid locale-dependent reassignment.
const durableId=value=>typeof value==='string'&&/^(?:area|registry|zone):[a-zA-Z0-9._-]{1,128}$/.test(value);
const plainRecord=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const exactKeys=(value,keys)=>plainRecord(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const fail=message=>{throw new TypeError(message);};
const ordered=(a,b)=>a<b?-1:a>b?1:0;

function segmentColors(segments) {
  if(!Array.isArray(segments)||segments.length!==SLOT_COUNT+1)fail('Invalid anatomical segments');
  const colors=new Map();
  for(const row of segments){
    if(!plainRecord(row)||!Number.isInteger(row.id)||row.id<0||row.id>NEUTRAL_SLOT||
      typeof row.color!=='string'||!/^#[0-9a-f]{6}$/i.test(row.color)||colors.has(row.id))fail('Invalid anatomical segment');
    colors.set(row.id,row.color);
  }
  return colors;
}

function readAssignments(record) {
  if(record===null)return new Map();
  if(!exactKeys(record,['schema','meshRevision','assignments'])||record.schema!==1||
    record.meshRevision!==MESH_REVISION||!Array.isArray(record.assignments)||
    record.assignments.length>SLOT_COUNT)fail('Invalid anatomical slot record');
  const assigned=new Map(),used=new Set();
  for(const entry of record.assignments){
    if(!Array.isArray(entry)||entry.length!==2)fail('Invalid anatomical assignment');
    const [id,slot]=entry;
    if(!durableId(id)||!Number.isInteger(slot)||slot<0||slot>=SLOT_COUNT||assigned.has(id)||used.has(slot))
      fail('Invalid anatomical assignment');
    assigned.set(id,slot);used.add(slot);
  }
  return assigned;
}

/** Reconcile ONLY the complete authoritative visible roster. Prior entries
 * are retained even when absent (reserved tombstones); a singleton Mini
 * must not invoke this operation. Null is reserved for an explicitly new
 * preference record; corrupt/missing-version records are never reset here.
 */
export function reconcileZoneSlots(record,visualIds,segments) {
  segmentColors(segments);
  const assigned=readAssignments(record);
  if(!Array.isArray(visualIds)||visualIds.length>100)fail('Invalid complete anatomical roster');
  const roster=Array.from(visualIds);
  if(roster.some(id=>!durableId(id))||new Set(roster).size!==roster.length)fail('Invalid complete anatomical roster');
  const used=new Set(assigned.values());
  const free=Array.from({length:SLOT_COUNT},(_,slot)=>slot).filter(slot=>!used.has(slot));
  for(const id of roster.sort(ordered)){
    if(assigned.has(id)||!free.length)continue;
    assigned.set(id,free.shift());
  }
  const assignments=Object.freeze([...assigned].sort((a,b)=>ordered(a[0],b[0])).map(entry=>Object.freeze(entry)));
  return Object.freeze({schema:1,meshRevision:MESH_REVISION,assignments});
}

/** Same immutable record and exact identity for overview and Mini. A
 * valid but unassigned identity reads neutral, never takes another slot.
 */
export function readZoneSlot(record,id,segments) {
  if(!durableId(id))fail('Invalid anatomical visual identity');
  const colors=segmentColors(segments),assigned=readAssignments(record);
  const slot=assigned.has(id)?assigned.get(id):null;
  return Object.freeze({slot,color:colors.get(slot===null?NEUTRAL_SLOT:slot),assigned:slot!==null});
}
