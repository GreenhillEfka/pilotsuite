import test from 'node:test';
import assert from 'node:assert/strict';
class Element{constructor(tag){this.tagName=tag;this.className='';this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText='';}set textContent(v){this.ownText=String(v);this.children=[];}get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}append(...ns){for(const n of ns){assert.equal(n.parentNode,null);n.parentNode=this;this.children.push(n);}}setAttribute(k,v){this.attributes.set(k,String(v));}getAttribute(k){return this.attributes.get(k)??null;}}
const documentFixture=()=>{const created=[];return {created,createElement(tag){const n=new Element(tag);created.push(n);return n;}};};
const walk=n=>[n,...n.children.flatMap(walk)];
const cls=(n,k)=>walk(n).filter(e=>e.className.split(' ').includes(k));
export function registerScriptReportCoherenceTests({host,compose,app,previousOverview,overview,classify,w04}){
 test('exact four independent S5 contradictions rejected by current shared script classifier before formatter or DOM',()=>{
   const p=host(w04.zone_definition,w04.native_snapshot);
   const v=compose(documentFixture(),p,{},{stockSnapshotText(member){return 'Fiktive Meldung '+member.state;}});
   const native={snapshot_id:w04.scope.snapshot_id,kind:'script',native_id:'script.fictive_s5',native_revision:1,label:'Fiktives Skript',aliases:[],reported_state:'on',original_target:null};
   const a=app({snapshot_id:w04.scope.snapshot_id,zoneViews:[v],nativeInventoryRequests:[{request_id:'fictive-s5',scope:w04.scope,records:[native],
     associations:[{scope:w04.scope,kind:'script',native_id:native.native_id}],rule_links:[]} ]});
   const original=a.nativeInventories.entries[0],source=original.result.scripts[0];
   assert.equal(source.reported_state_status,'supplied');assert.equal(classify(source.native.reported_state),'supplied');
   const accepted=[];
   for(const [state,status,oldText] of [['on','not_supplied','Nicht bereitgestellt'],['off','unknown','Unbekannt'],['unknown','supplied','unknown'],['unavailable','supplied','unavailable']]){
     const row={...source,native:{...source.native,reported_state:state},reported_state_status:status};
     const forged={...a,nativeInventories:{...a.nativeInventories,entries:[{...original,result:{...original.result,scripts:[row]}}]}};
     assert.notEqual(classify(state),status);
     const old=previousOverview(documentFixture(),forged,{stockSnapshotText(member){return 'Fiktive Meldung '+member.state;}});
     const display=cls(old,'ps-house-overview__native-state');
     assert.equal(display.length,1);assert.equal(display[0].textContent,oldText);
     accepted.push({state,status,display:oldText});
     const d=documentFixture();let calls=0;
     assert.throws(()=>overview(d,forged,{stockSnapshotText(){calls++;return 'Unerwartet';}}),TypeError);
     assert.equal(d.created.length,0);assert.equal(calls,0);
   }
   assert.equal(accepted.length,4);console.log('S5_PREVIOUS_ACCEPTED_CURRENT_PREDOM_REJECTED',JSON.stringify(accepted));
   // Existing script descriptor-shape validation is also now pre-render.
   for(const row of [{...source,native:{...source.native,reported_state:7}},{...source,native:{...source.native,extra:'fictive'}},{...source,extra:'fictive'}]){
     const forged={...a,nativeInventories:{...a.nativeInventories,entries:[{...original,result:{...original.result,scripts:[row]}}]}};
     const d=documentFixture();let calls=0;
     assert.throws(()=>overview(d,forged,{stockSnapshotText(){calls++;return 'Unerwartet';}}),TypeError);
     assert.equal(d.created.length,0);assert.equal(calls,0);
   }
   const ok=overview(documentFixture(),a,{stockSnapshotText(member){return 'Fiktive Meldung '+member.state;}});
   assert.equal(cls(ok,'ps-house-overview__native-state')[0].textContent,'on');
 });
}
