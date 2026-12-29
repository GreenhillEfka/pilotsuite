import test from 'node:test';
import assert from 'node:assert/strict';
class Element{constructor(tag){this.tagName=tag;this.className='';this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText='';}set textContent(v){this.ownText=String(v);this.children=[];}get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}append(...ns){for(const n of ns){assert.equal(n.parentNode,null);n.parentNode=this;this.children.push(n);}}setAttribute(k,v){this.attributes.set(k,String(v));}getAttribute(k){return this.attributes.get(k)??null;}}
const documentFixture=()=>{const created=[];return {created,createElement(tag){const n=new Element(tag);created.push(n);return n;}};};
export function registerScriptScopeCoherenceTests({host,compose,app,previousOverview,overview,w04}){
 test('three exact independent scope contradictions and existing metadata guards move before script formatter or DOM',()=>{
   const p=host(w04.zone_definition,w04.native_snapshot);
   const v=compose(documentFixture(),p,{},{stockSnapshotText(member){return 'Fiktive Meldung '+member.state;}});
   const native={snapshot_id:w04.scope.snapshot_id,kind:'script',native_id:'script.fictive_scope',native_revision:1,label:'Fiktives Skript',aliases:[],reported_state:'on',original_target:null};
   const a=app({snapshot_id:w04.scope.snapshot_id,zoneViews:[v],nativeInventoryRequests:[{request_id:'fictive-scope',scope:w04.scope,records:[native],
     associations:[{scope:w04.scope,kind:'script',native_id:native.native_id}],rule_links:[]} ]});
   const original=a.nativeInventories.entries[0],source=original.result.scripts[0];
   const cases=[
     ['native.snapshot_id',{...source,native:{...source.native,snapshot_id:'foreign-snapshot'}}],
     ['association.scope.snapshot_id',{...source,association:{...source.association,scope:{...source.association.scope,snapshot_id:'foreign-snapshot'}}}],
     ['association.scope.revision',{...source,association:{...source.association,scope:{...source.association.scope,revision:'foreign-revision'}}}],
     ['association.native_id',{...source,association:{...source.association,native_id:'script.foreign'}}],
     ['native.aliases',{...source,native:{...source.native,aliases:[7]}}],
     ['native.original_target',{...source,native:{...source.native,original_target:7}}]
   ];
   const prior=[];
   for(const [name,row] of cases){
     const forged={...a,nativeInventories:{...a.nativeInventories,entries:[{...original,result:{...original.result,scripts:[row]}}]}};
     const oldDoc=documentFixture();let oldCalls=0;
     assert.throws(()=>previousOverview(oldDoc,forged,{stockSnapshotText(member){oldCalls++;return 'Fiktive Meldung '+member.state;}}),TypeError);
     assert.ok(oldCalls>0&&oldDoc.created.length>0);
     prior.push({name,formatterCalls:oldCalls,detachedNodes:oldDoc.created.length});
     const current=documentFixture();let currentCalls=0;
     assert.throws(()=>overview(current,forged,{stockSnapshotText(){currentCalls++;return 'Unerwartet';}}),TypeError);
     assert.equal(current.created.length,0);assert.equal(currentCalls,0);
   }
   console.log('SCOPE_PRIOR_LATE_CURRENT_PREDOM_REJECTED',JSON.stringify(prior));
   const ok=overview(documentFixture(),a,{stockSnapshotText(member){return 'Fiktive Meldung '+member.state;}});
   assert.ok(ok.textContent.includes('Skript-Innenstruktur nicht bereitgestellt.'));
 });
}
