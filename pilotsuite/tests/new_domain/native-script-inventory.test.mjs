import test from 'node:test';
import assert from 'node:assert/strict';
import {assertHouseCompactAgainstHistorical} from './fixtures/house-compact-historical-comparison.mjs';

/* Ordinary synthetic source test only: no acquisition, actual navigation,
 * command, native runtime, product mount, or browser. */
class Element {
  constructor(tagName){this.tagName=tagName;this.className='';this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText='';}
  set textContent(value){this.ownText=String(value);this.children=[];}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
  append(...nodes){for(const node of nodes){assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
  setAttribute(name,value){this.attributes.set(name,String(value));}
  getAttribute(name){return this.attributes.get(name)??null;}
}
function docFixture(){const created=[];return {created,createElement(tag){const n=new Element(tag);created.push(n);return n;}};}
const walk=n=>[n,...n.children.flatMap(walk)];
const cls=(n,k)=>walk(n).filter(e=>e.className.split(' ').includes(k));
const one=a=>{assert.equal(a.length,1);return a[0];};
const tree=n=>[n.tagName,n.className,n.ownText,[...n.attributes],n.children.map(tree)];
const own=(x,k)=>Object.hasOwn(x,k);

export function registerNativeScriptInventoryTests({host,compose,oldInventory,inventory,oldApp,app,oldOverview,overview,w04}) {
  const {scope,zone_definition,native_snapshot}=w04;
  const scriptId='script.fictive_existing_steps';
  const base=(kind,native_id,label,revision,reported_state,original_target=null)=>({
    snapshot_id:scope.snapshot_id,kind,native_id,native_revision:revision,label,aliases:[],reported_state,original_target});
  const script=(native_id=scriptId,state='on')=>({...base('script',native_id,'Fiktiver vorhandener Ablauf',3,state,'fictive-original-script-reference'),
    aliases:['Fiktive Bezeichnung']});
  const roleScope=module_id=>({...scope,module_id});
  const makeView=(definition=zone_definition,withGraph=true)=>{
    const suffix=definition.zone_id===scope.zone_id?'first':'second';
    const anchor={member_id:'fictiveSeparateNativeAnchor-'+suffix,entity_id:'binary_sensor.fictive_script_zone_anchor_'+suffix};
    const p=host({...definition,presence_anchor_alias:anchor},{...native_snapshot,presence_anchor_record:{snapshot_id:scope.snapshot_id,entity:{entity_id:anchor.entity_id,state:'off'}}});
    const v=compose(docFixture(),p,withGraph?{ruleInputs:w04.ruleInputs,parameterInputs:w04.parameterInputs}:{},{stockSnapshotText(member){return 'Fiktive Meldung '+member.state;}});
    assert.equal(v.projection,p);return v;
  };
  const view=makeView(), module=view.moduleViews.find(m=>m.ruleProjection?.rules.length), rule=module.ruleProjection.rules[0];
  const scene={...base('scene','scene.fictive_existing','Fiktive Szene','scene-r1','2030-01-01T10:00:00Z'),last_activation_at:'2030-01-01T10:00:00Z'};
  const automation={...base('automation',rule.rule_id,'Fiktive Automation',rule.rule_revision,'on','fictive-original-automation-reference'),enabled:true};
  const legacyRecords=[scene,automation];
  const association=(r,s=scope)=>({scope:s,kind:r.kind,native_id:r.native_id});
  const legacyAssociations=legacyRecords.map(r=>association(r));
  const graphLink={scope:module.scope,native_id:rule.rule_id,native_revision:rule.rule_revision,graphProjection:module.ruleProjection};
  const inventoryInput=(records=legacyRecords,associations=legacyAssociations,rule_links=[graphLink],v=view,s=scope)=>
    ({zone_projection:v.projection,scope:s,records,associations,rule_links});
  const request=(records=legacyRecords,associations=legacyAssociations,rule_links=[graphLink],s=scope,request_id='native-fictive-one')=>
    ({request_id,scope:s,records,associations,rule_links:rule_links.map(({graphProjection,...link})=>link)});
  const appInput=(requests,v=[view])=>({snapshot_id:scope.snapshot_id,zoneViews:v,nativeInventoryRequests:requests});
  const render=(fn,appView)=>{
    const d=docFixture(),calls=[];
    const result=fn(d,appView,{stockSnapshotText(member){assert.ok(appView.houseState.members.some(row=>row.report.value===member));calls.push(member);return 'Fiktiver Hauswert '+member.state;}});
    assert.equal(result.parentNode,null);return {result,calls,d};
  };
  const legacy=oldInventory(inventoryInput());
  const legacyApp=oldApp(appInput([request()]));
  const legacyDom=render(oldOverview,legacyApp);
  const localResult=a=>one(a.nativeInventories.entries).result;
  const scriptRow=root=>one(walk(root).filter(n=>n.getAttribute('data-native-kind')==='script'));
  test('no explicit local scripts: prior source scene/automation graph and App/House DOM exact, broader foreign/unassociated scripts omitted',()=>{
    const now=inventory(inventoryInput());assert.equal(own(now,'scripts'),false);
    assert.deepEqual(now,legacy);assert.equal(JSON.stringify(now),JSON.stringify(legacy));
    assert.equal(now.automations[0].rule_links[0].rule,rule);
    const na=app(appInput([request()]));assert.deepEqual(na,legacyApp);assert.equal(JSON.stringify(na.houseState),JSON.stringify(legacyApp.houseState));
    const rendered=render(overview,na);assertHouseCompactAgainstHistorical(rendered.result,legacyDom.result);assert.deepEqual(rendered.calls,legacyDom.calls);
    const foreign={...scope,zone_id:'fictive-other-zone',revision:'other-r2'};
    for(const associations of [legacyAssociations,[...legacyAssociations,association(script(),foreign)]]){
      const records=[...legacyRecords,script()];
      const r=inventory(inventoryInput(records,associations));assert.deepEqual(r,legacy);assert.equal(JSON.stringify(r),JSON.stringify(legacy));
      const a=app(appInput([request(records,associations)]));
      assert.deepEqual(a,legacyApp);assertHouseCompactAgainstHistorical(render(overview,a).result,legacyDom.result);
    }
  });
  const states=[['on','supplied','on'],['off','supplied','off'],['unknown','unknown','Unbekannt'],['unavailable','unavailable','Nicht verfügbar'],
    ['', 'unknown','Unbekannt'],[null,'not_supplied','Nicht bereitgestellt'],['fictively reported text','supplied','fictively reported text']];
  test('seven raw script states in existing one inventory section: explicit identity/context, no enabled/last-activation/inner-flow or new formatter',()=>{
    for(const [state,status,caption] of states){
      const native=script(scriptId,state),records=[...legacyRecords,native],associations=[...legacyAssociations,association(native)];
      const result=inventory(inventoryInput(records,associations)),s=one(result.scripts);
      assert.deepEqual(s.native,native);assert.deepEqual(s.association,association(native));
      assert.equal(s.reported_state_status,status);
      assert.deepEqual(Object.keys(s),['native','association','reported_state_status']);
      assert.deepEqual(Object.keys(s.native),['snapshot_id','kind','native_id','native_revision','label','aliases','reported_state','original_target']);
      assert.deepEqual(result.scenes,legacy.scenes);assert.deepEqual(result.automations,legacy.automations);
      assert.equal(result.automations[0].rule_links[0].rule,rule);
      const a=app(appInput([request(records,associations)]));assert.deepEqual(localResult(a),result);
      assert.equal(a.zoneViews[0],view);assert.deepEqual(a.houseState,legacyApp.houseState);
      const rendered=render(overview,a),row=scriptRow(rendered.result);
      assert.equal(row.getAttribute('data-native-id'),scriptId);assert.equal(one(cls(row,'ps-house-overview__native-title')).textContent,native.label);
      assert.equal(one(cls(row,'ps-house-overview__native-state')).textContent,caption);
      assert.ok(row.textContent.includes(native.original_target));
      assert.ok(row.textContent.includes('Skript-Innenstruktur nicht bereitgestellt.'));
      assert.ok(!cls(row,'ps-house-overview__native-enabled').length&&!cls(row,'ps-house-overview__native-activation').length&&!cls(row,'ps-house-overview__graph-links').length);
      assert.equal(cls(rendered.result,'ps-house-overview__native-inventory').length,1);
      assert.ok(one(cls(rendered.result,'ps-house-overview__native-inventory')).textContent.includes('Szenen, Automationen und Skripte'));
      assert.deepEqual(rendered.calls,legacyDom.calls);
    }
  });
  test('local explicit missing script descriptor neutral; deterministic script order, same ID in other native kinds remains distinct',()=>{
    const missing=script('script.missing'),z=script('script.z'),a=script('script.a'),same=script(automation.native_id);
    const sceneSame={...scene,native_id:automation.native_id};
    const rs=[automation,z,same,sceneSame,a],as=[...rs.map(r=>association(r)),association(missing)];
    const p=inventory(inventoryInput(rs,as));
    assert.deepEqual(p.scripts.map(s=>s.native.native_id),[same.native_id,a.native_id,z.native_id].sort());
    assert.equal(p.automations[0].native.native_id,same.native_id);
    assert.equal(p.automations[0].rule_links[0].rule,rule);
    assert.equal(p.scenes[0].native.native_id,same.native_id);
    assert.deepEqual(p.unresolved_associations,[{association:association(missing),status:'unknown',reason:'native_record_not_supplied'}]);
    const ar=app(appInput([request(rs,as)])),root=render(overview,ar).result;
    const entries=walk(root).filter(n=>n.getAttribute('data-native-id')===same.native_id);
    assert.deepEqual(entries.map(n=>n.getAttribute('data-native-kind')).sort(),['automation','scene','script']);
    assert.ok(one(cls(root,'ps-house-overview__unresolved')).textContent.includes('Skript: '+missing.native_id+' · Datensatz nicht bereitgestellt'));
    const onlyMissing=inventory(inventoryInput(legacyRecords,[...legacyAssociations,association(missing)]));
    assert.deepEqual(onlyMissing.scripts,[]);assert.equal(onlyMissing.unresolved_associations[0].status,'unknown');
    const onlyMissingDOM=render(overview,app(appInput([request(legacyRecords,[...legacyAssociations,association(missing)])]))).result;
    assert.equal(walk(onlyMissingDOM).filter(x=>x.getAttribute('data-native-kind')==='script').length,0);
    assert.ok(one(cls(onlyMissingDOM,'ps-house-overview__unresolved')).textContent.includes('Skript: '+missing.native_id));
  });
  test('malformed explicit script records, stale/mixed associations, duplicate same-kind ID and attempted script rule link rejected',()=>{
    const n=script(),as=[...legacyAssociations,association(n)];
    for(const malformed of [{...n,enabled:true},{...n,last_activation_at:null},{...n,steps:[]},{...n,rule_links:[]},
      {...n,native_revision:false},{...n,reported_state:42},{...n,snapshot_id:'foreign-snapshot'},{...n,original_target:''}]){
      assert.throws(()=>inventory(inventoryInput([...legacyRecords,malformed],as)),TypeError);
      assert.throws(()=>app(appInput([request([...legacyRecords,malformed],as)])),TypeError);
    }
    const records=[...legacyRecords,n];
    for(const bad of [{...scope,revision:'foreign-r'},{...scope,snapshot_id:'foreign-snapshot'}]){
      assert.throws(()=>inventory(inventoryInput(records,[...legacyAssociations,association(n,bad)])),TypeError);
    }
    assert.throws(()=>inventory(inventoryInput([...records,n],as)),TypeError);
    assert.throws(()=>inventory(inventoryInput(records,[...as,association(n)])),TypeError);
    const illegalLink={...graphLink,native_id:n.native_id,native_revision:n.native_revision};
    assert.throws(()=>inventory(inventoryInput(records,as,[graphLink,illegalLink])),TypeError);
    assert.throws(()=>app(appInput([request(records,as,[graphLink,illegalLink])])),TypeError);
  });
  test('same-snapshot multi-zone script name/revision/state identity checked in existing App audit, no cross-kind merge',()=>{
    const otherScope={...scope,zone_id:'fictive-second-script-zone',revision:'other-zone-r1'};
    const second=makeView({...zone_definition,zone_id:otherScope.zone_id,revision:otherScope.revision},false);
    const n=script(),aReq=request([...legacyRecords,n],[...legacyAssociations,association(n)],[graphLink],scope,'native-A');
    const bReq=(value,associations=[association(value,otherScope)])=>request([value],associations,[],otherScope,'native-B');
    const appTwo=app(appInput([aReq,bReq(n)],[view,second]));
    assert.equal(appTwo.zoneViews[0],view);assert.equal(appTwo.zoneViews[1],second);
    assert.deepEqual(appTwo.nativeInventories.entries.map(e=>e.result.scripts[0].native),[n,n]);
    const dom=render(overview,appTwo).result;assert.equal(walk(dom).filter(e=>e.getAttribute('data-native-kind')==='script').length,2);
    for(const changed of [{...n,reported_state:'off'},{...n,native_revision:'3'},{...n,label:'Fiktive andere Bezeichnung'},{...n,aliases:[]}])
      assert.throws(()=>app(appInput([aReq,bReq(changed)],[view,second])),TypeError);
    const unrelated=bReq({...n,reported_state:'off'},[]);
    const ar=app(appInput([aReq,unrelated],[view,second]));
    assert.equal(own(ar.nativeInventories.entries[1].result,'scripts'),false);
    const otherKind={...scene,native_id:n.native_id};
    const kinds=app(appInput([aReq,bReq(otherKind)],[view,second]));
    assert.equal(kinds.nativeInventories.entries[1].result.scenes[0].native.kind,'scene');
  });
}
