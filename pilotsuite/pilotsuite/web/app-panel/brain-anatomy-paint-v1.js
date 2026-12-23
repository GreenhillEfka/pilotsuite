/** Pure index ranges for the reviewed anatomical mesh. No storage or HA reads. */
import {readZoneSlot} from './brain-anatomy-slots-v1.js';

const TOTAL_INDICES=154542,NEUTRAL_SLOT=13;
const fail=()=>{throw new TypeError('Invalid anatomical paint configuration');};
const rgb=hex=>Object.freeze([1,3,5].map(start=>parseInt(hex.slice(start,start+2),16)/255));

/** Map only already assigned, currently visible opaque visual identities.
 * Full view passes its verified visible ID set; Mini passes its own exact
 * selected identity and never reconciles or assigns anything. A missing
 * selected slot is an empty plan, never the first region or neutral mesh.
 */
export function anatomicalPaintRanges(segments,{record=null,visualIds=[],selectedVisualId=null}={}){
  if(!Array.isArray(segments)||segments.length!==14||!Array.isArray(visualIds)||visualIds.length>100)fail();
  const ordered=[...segments].sort((a,b)=>(a?.id??-1)-(b?.id??-1));
  let offset=0;
  for(const [id,row] of ordered.entries()){
    if(!row||row.id!==id||typeof row.color!=='string'||!/^#[0-9a-f]{6}$/i.test(row.color)||
      !Number.isInteger(row.start)||row.start!==offset||!Number.isInteger(row.count)||row.count<=0||
      row.count%3!==0||offset+row.count>TOTAL_INDICES||
      !Array.isArray(row.center)||row.center.length!==3||!Array.from(row.center).every(value=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=2)||
      !Array.isArray(row.extent)||row.extent.length!==3||!Array.from(row.extent).every(value=>typeof value==='number'&&Number.isFinite(value)&&value>0&&value<=4))fail();
    offset+=row.count;
  }
  if(offset!==TOTAL_INDICES)fail();
  const roster=Array.from(visualIds);
  if(new Set(roster).size!==roster.length)fail();
  const active=new Set();
  for(const id of roster){
    const read=readZoneSlot(record,id,ordered);
    if(read.assigned)active.add(read.slot);
  }
  let selected=null;
  if(selectedVisualId!==null){
    const read=readZoneSlot(record,selectedVisualId,ordered);
    if(!read.assigned)return Object.freeze([]);
    selected=read.slot;
  }
  const neutral=ordered[NEUTRAL_SLOT].color;
  return Object.freeze(ordered.filter(row=>selected===null||row.id===selected).map(row=>{
    const assigned=selected===row.id||active.has(row.id);
    const color=assigned&&row.id!==NEUTRAL_SLOT?row.color:neutral;
    return Object.freeze({slot:row.id,start:row.start,count:row.count,color,rgb:rgb(color),
      center:Object.freeze([...row.center]),extent:Object.freeze([...row.extent])});
  }));
}
