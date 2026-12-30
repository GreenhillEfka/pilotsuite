import assert from 'node:assert/strict';
import {legacyDeviceAppearance} from './fixtures/device-grouped-legacy-appearance.mjs';
import test from 'node:test';
class El{constructor(tagName){this.tagName=tagName;this.className='';this.children=[];this.attributes=new Map();this.ownText=''}set textContent(v){this.ownText=String(v);this.children=[]}get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('')}append(...nodes){this.children.push(...nodes)}setAttribute(k,v){this.attributes.set(k,String(v))}getAttribute(k){return this.attributes.get(k)??null}}
const doc=()=>({createElement:t=>new El(t)});
const walk=n=>[n,...n.children.flatMap(walk)];
export function registerVisualNarrowCorrectionTests(v1,v2,make){
 function render(fn,p){const calls=[];const root=fn(doc(),p,p.scope,{stockSnapshotText(r){calls.push(r);return String(r.state)+' '+(Object.is(r.numeric,-0)?'-0':String(r.numeric));}});return {root,calls}}
 function normalize(n){return {tag:n.tagName,cls:n.className,text:n.ownText,attributes:[...n.attributes],children:n.children.map(normalize)}}
 function neutral(p){const {root,calls}=render(v2,p);assert.equal(root.getAttribute('data-inventory-status'),'unavailable');assert.equal(calls.length,0);assert.equal(walk(root).filter(n=>n.getAttribute('data-member-id')!==null).length,0)}
 const base=make('base');
 test('V1→V2 only validation, six actual producer variants identical detached output and formatter report identity',()=>{
  let n=0;for(const variant of ['base','unavailable','hostile','missing-all','empty','no-metadata']){
   const p=make(variant),old=render(v1,p),fixed=render(v2,p);assert.equal(fixed.root.getAttribute('data-inventory-status'),'supplied');
   assert.deepEqual(normalize(legacyDeviceAppearance(fixed.root,old.root)),normalize(old.root));assert.equal(old.calls.length,fixed.calls.length);
   for(let i=0;i<fixed.calls.length;i++)assert.equal(old.calls[i],fixed.calls[i]);n++;
  }assert.equal(n,6);
 });
 test('exact DeviceInventory row report labels all mismatched states neutral without formatter',()=>{
   let cases=0;for(const variant of ['base','unavailable']){
   const p=make(variant);
   for(const row of p.rows)for(const status of ['supplied','unknown','unavailable','not_supplied']){
     if(status===row.report_status)continue;
     neutral({...p,rows:p.rows.map(r=>r===row?{...row,report_status:status}:r)});cases++;
   }}
   assert.equal(cases,60);
 });
 test('known designated local report cannot be dropped or coherently changed to unavailable/unknown while keeping known role',()=>{
  let cases=0;
  for(const g of base.role_groups.filter(g=>g.binding.status==='known')){
   const reportId=g.binding.report_member_id;
   for(const [state,status] of [[null,'not_supplied'],['unknown','unknown'],['unavailable','unavailable']]){
     neutral({...base,rows:base.rows.map(r=>r.member_id===reportId?{...r,
       report:state===null?null:{...r.report,state,numeric:null,brightnessPct:null},report_status:status}:r)});cases++;
   }}
   assert.ok(cases>=3);console.log('known role malformed report contrasts',cases);
 });
 test('missing zone-wide presence disallowed even if all member group indexes otherwise consistent',()=>{
   const p=make('empty');neutral({...p,role_groups:p.role_groups.filter(g=>g.role!=='presence')});
   const groups=base.role_groups.filter(g=>g.role!=='presence'),roleMembers=new Set(groups.flatMap(g=>g.member_ids));
   neutral({...base,role_groups:groups,unassigned_role_member_ids:base.rows.filter(r=>!roleMembers.has(r.member_id)).map(r=>r.member_id)});
 });
}
