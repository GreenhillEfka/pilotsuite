import test from 'node:test';
import assert from 'node:assert/strict';
import {assertHouseCompactAgainstHistorical} from './fixtures/house-compact-historical-comparison.mjs';

/* Narrow ordinary data-coherence review, not script execution or access. */
export function registerIndependentScriptV2({host,compose,app,legacyApp,previousOverview,overview,legacyOverview,classify,w04}){
 const scope=w04.scope;
 const walk=e=>[e,...e.children.flatMap(walk)],cls=(e,k)=>walk(e).filter(x=>x.className.split(' ').includes(k));
 const attr=(e,k,v)=>walk(e).filter(x=>x.getAttribute(k)===v);
 const one=a=>{assert.equal(a.length,1);return a[0];};
 const tree=e=>[e.tagName,e.className,[...e.attrs],e.ownText,e.children.map(tree)];
 function doc(){
  const d={created:[],createElement(tagName){const el={tagName,nodeType:1,ownerDocument:d,parentNode:null,children:[],className:'',attrs:new Map(),ownText:'',
    append(...nodes){for(const x of nodes){assert.equal(x.parentNode,null);assert.strictEqual(x.ownerDocument,d);x.parentNode=this;this.children.push(x);}},
    get textContent(){return this.ownText+this.children.map(x=>x.textContent).join('');},
    set textContent(v){this.ownText=String(v);for(const x of this.children)x.parentNode=null;this.children=[];},
    setAttribute(k,v){this.attrs.set(k,String(v));},getAttribute(k){return this.attrs.has(k)?this.attrs.get(k):null;}
   };d.created.push(el);return el;}};
  return d;
 }
 const definition={...w04.zone_definition,presence_anchor_alias:{member_id:'fict-anchor-script-review',entity_id:'binary_sensor.fict_zone_anchor'}};
 const snapshot={...w04.native_snapshot,presence_anchor_record:{snapshot_id:scope.snapshot_id,entity:{entity_id:'binary_sensor.fict_zone_anchor',state:'off'}}};
 const p=host(definition,snapshot),v=compose(doc(),p,{},{stockSnapshotText(member){return 'Gelieferter Wert '+member.state;}});
 assert.strictEqual(v.projection,p);
 const script=(state='on',changes={})=>({snapshot_id:scope.snapshot_id,kind:'script',native_id:'script.synthetic_review_fictional',
   native_revision:1,label:'Fiktives Skript',aliases:['Fiktiver Alias'],reported_state:state,original_target:null,...changes});
 const scene={...script('off',{kind:'scene',native_id:'scene.synthetic_review',native_revision:'scene-v'}),last_activation_at:null};
 const automation={...script('on',{kind:'automation',native_id:'automation.synthetic_review'}),enabled:true};
 const leg=[scene,automation],same=(r,s=scope)=>({scope:s,kind:r.kind,native_id:r.native_id});
 const request=(records)=>({request_id:'fictional-native-inventory-request',scope,records,associations:records.map(r=>same(r)),rule_links:[]});
 const input=requests=>({snapshot_id:scope.snapshot_id,zoneViews:[v],...(requests===undefined?{}:{nativeInventoryRequests:requests})});
 const a=app(input([request([...leg,script()])])),entry=a.nativeInventories.entries[0],source=entry.result.scripts[0];
 function forged(row){return {...a,nativeInventories:{...a.nativeInventories,
   entries:[{...entry,result:{...entry.result,scripts:[row]}}]}};}
 function rendered(fn,value){
  const d=doc(),calls=[],root=fn(d,value,{stockSnapshotText(r){assert.ok(value.houseState.members.some(x=>x.report.value===r));calls.push(r);return 'Original '+r.state;}});
  assert.equal(root.parentNode,null);return {d,calls,root};
 }
 function rejected(value){
  const d=doc(),calls=[];
  assert.throws(()=>overview(d,value,{stockSnapshotText(r){calls.push(r);return 'Original '+r.state;}}),TypeError);
  return {created:d.created.length,formatter:calls.length};
 }
 const pre={created:0,formatter:0};

 test('S5-V2 independent exact four prior raw/status contradictions: old captions reproduced, new shared classifier prework rejection',()=>{
  const results=[];
  assert.equal(source.reported_state_status,'supplied');assert.equal(classify(source.native.reported_state),'supplied');
  for(const [state,status,oldText] of [['on','not_supplied','Nicht bereitgestellt'],['off','unknown','Unbekannt'],['unknown','supplied','unknown'],['unavailable','supplied','unavailable']]){
   const row={...source,native:{...source.native,reported_state:state},reported_state_status:status};
   const malformed=forged(row),old=rendered(previousOverview,malformed),card=one(attr(old.root,'data-native-kind','script'));
   assert.equal(one(cls(card,'ps-house-overview__native-state')).textContent,oldText);
   assert.notEqual(classify(state),status);
   assert.deepEqual(rejected(malformed),pre);
   results.push([state,status,oldText]);
  }
  console.log('four old contradictory captions now pre-work denied',JSON.stringify(results));
 });

 test('S5-V2 author three shape contrasts plus outer entry/result scope reject before existing formatter or DOM',()=>{
  for(const row of [{...source,native:{...source.native,reported_state:7}},
    {...source,native:{...source.native,extra:'fictitious'}},{...source,extra:'fictitious'}]){
      assert.deepEqual(rejected(forged(row)),pre);
  }
  const wrong={...scope,snapshot_id:'stale-snapshot'};
  const entries=[{...entry,scope:wrong},{...entry,result:{...entry.result,scope:wrong}}];
  for(const e of entries)assert.deepEqual(rejected({...a,nativeInventories:{...a.nativeInventories,entries:[e]}}),pre);
 });

 test('S5-V2 seven valid ordinary raw report states preserve exact old script caption and State classifier',()=>{
  for(const [state,status,caption] of [['on','supplied','on'],['off','supplied','off'],
    ['unknown','unknown','Unbekannt'],['unavailable','unavailable','Nicht verfügbar'],
    [null,'not_supplied','Nicht bereitgestellt'],['','unknown','Unbekannt'],['  literal  ','supplied','  literal  ']]){
   const out=app(input([request([...leg,script(state)])])),r=out.nativeInventories.entries[0].result.scripts[0];
   assert.equal(classify(state),status);assert.equal(r.reported_state_status,status);
   assert.equal(r.native.reported_state,state);
   const old=rendered(previousOverview,out),next=rendered(overview,out),card=one(attr(next.root,'data-native-kind','script'));
   assert.equal(one(cls(card,'ps-house-overview__native-state')).textContent,caption);
   assertHouseCompactAgainstHistorical(next.root,old.root);assert.deepEqual(next.calls,old.calls);
  }
 });

 test('S5-V2 exact old V8 no-script omitted/empty/scene+automation App and House captions preserved, same actual native occupancy/formatter',()=>{
  for(const requests of [undefined,[],[request(leg)]]){
   const old=legacyApp(input(requests)),next=app(input(requests));
   assert.deepEqual(next.houseState,old.houseState);assert.deepEqual(next.nativeInventories,old.nativeInventories);
   const a=rendered(legacyOverview,old),b=rendered(overview,next);
   assertHouseCompactAgainstHistorical(b.root,a.root);assert.deepEqual(b.calls,a.calls);
   assert.equal(attr(b.root,'data-native-kind','script').length,0);
  }
 });

 test('S5-V2 exact local native script row snapshot and declared association scope reject before any formatter/DOM',()=>{
  // The actual producer and App are not malformed: alter only one scoped
  // passive presentation record on an otherwise genuine App output.
  const cases=[
    ['native.snapshot_id',{...source,native:{...source.native,snapshot_id:'stale-snapshot'}}],
    ['association.scope.snapshot_id',{...source,association:{...source.association,scope:{...scope,snapshot_id:'stale-snapshot'}}}],
    ['association.scope.revision',{...source,association:{...source.association,scope:{...scope,revision:7}}}]
  ],after=[];
  for(const [name,row] of cases){
   const count=rejected(forged(row));
   if(count.created||count.formatter)after.push({name,...count});
  }
  console.log('local row scope prework contrast',JSON.stringify(after));
  assert.deepEqual(after,[],'Local script row with wrong snapshot or association scope should be rejected before DOM/formatter.');
 });
}
