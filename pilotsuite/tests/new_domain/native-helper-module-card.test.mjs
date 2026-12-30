import test from 'node:test';
import assert from 'node:assert/strict';

class NodeStub{
  constructor(doc,tagName){this.ownerDocument=doc;this.nodeType=1;this.tagName=tagName.toUpperCase();this.className='';this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText='';}
  set textContent(value){assert.equal(typeof value,'string');this.ownText=value;this.children=[];}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
  append(...nodes){this.ownerDocument.appendCalls.push({parent:this,nodes:nodes.slice()});for(const node of nodes){assert.strictEqual(node.ownerDocument,this.ownerDocument);assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
  setAttribute(name,value){assert.equal(typeof value,'string');this.attributes.set(name,value);}
  getAttribute(name){return this.attributes.get(name)??null;}
  querySelector(){throw Error('No DOM selector');}
}
function doc(){return {created:[],appendCalls:[],createElement(tag){const n=new NodeStub(this,tag);this.created.push(n);return n;},querySelector(){throw Error('No global lookup');}};}
const walk=n=>[n,...n.children.flatMap(walk)];
const direct=(n,cls)=>n.children.filter(x=>x.className===cls);
const byAttr=(n,k,v)=>walk(n).filter(x=>x.getAttribute(k)===v);
const one=a=>{assert.equal(a.length,1);return a[0];};
function shape(n){return {tag:n.tagName,cls:n.className,attributes:[...n.attributes],text:n.ownText,children:n.children.map(shape)};}
function valueFields(row){return Object.fromEntries(walk(row).filter(n=>n.getAttribute('data-helper-field')!==null).map(n=>[n.getAttribute('data-helper-field'),n.textContent]));}

export function registerNativeHelperModuleCardIntegrationTests({append,render,project,host,compose,fixture,oldRender=null}){
  const link=fixture.fixture_asserted_links.timer_start,scope=link.scope,cid=link.duration_helper_entity_id,tid=link.timer_entity_id;
  const copy=()=>structuredClone(fixture);
  const rec=(f,id)=>f.native_snapshot.records.find(r=>r.entity.entity_id===id);
  const references=own_unit=>[
    {rule_id:link.rule_id,rule_revision:link.rule_revision,reference_parameter_id:link.duration_reference_parameter_id,helper_id:cid,helper_kind:'input_number',own_unit},
    {rule_id:link.rule_id,rule_revision:link.rule_revision,reference_parameter_id:link.target_reference_parameter_id,helper_id:tid,helper_kind:'timer',own_unit:null}
  ];
  function context(f=copy(),own_unit=null){
    const d=doc(),calls=[],z=host(f.zone_definition,f.native_snapshot),
      view=compose(d,z,{ruleInputs:f.ruleInputs,parameterInputs:f.parameterInputs},{stockSnapshotText:r=>{calls.push(r);return 'MELDUNG '+r.state;}});
    const module=view.moduleViews.find(m=>m.scope.module_id===scope.module_id);
    const input={scope:module.scope,zoneProjection:z,membershipAliases:f.zone_definition.memberships,
      ruleProjection:module.ruleProjection,parameterProjection:module.parameterProjections.presence,
      references:references(own_unit),nativeSnapshot:f.native_snapshot};
    const attachment=project(input),root=view.element;
    const moduleSection=one(direct(root,'ps-module-detail__modules'));
    const cards=direct(moduleSection,'ps-module-detail__module');
    const card=one(cards.filter(x=>x.getAttribute('data-module-id')===module.scope.module_id));
    const param=one(direct(card,'ps-module-detail__parameter-projection').filter(x=>x.getAttribute('data-parameter-role')==='presence'));
    return {f,d,z,view,module,input,attachment,calls,root,moduleSection,cards,card,param};
  }
  function neutral(c,a=c.attachment,view=c.view,m=c.module,d=c.d){
    const before=shape(c.root),children=c.card.children.slice(),n=c.d.created.length,ac=c.d.appendCalls.length;
    const otherN=d.created.length,otherAc=d.appendCalls.length;
    assert.equal(append(d,view,m,a),null);
    assert.deepEqual(shape(c.root),before);assert.deepEqual(c.card.children,children);
    assert.equal(c.d.created.length,n);assert.equal(c.d.appendCalls.length,ac);
    assert.equal(d.created.length,otherN);assert.equal(d.appendCalls.length,otherAc);
  }

  test('actual Host/W02→ComposerV4 existing detached module card: append exactly the actual reviewed native visual once, original Param and other module unchanged',()=>{
    const f=copy(),config=rec(f,cid),timer=rec(f,tid);
    config.entity.state='19';config.numeric=19;config.entity.attributes={unit_of_measurement:'min',min:0,max:10};
    timer.entity.state='idle';timer.entity.attributes={duration:'00:03:00'};
    const c=context(f,'s'),prevChildren=c.card.children.slice(),other=one(c.cards.filter(x=>x!==c.card)),otherBefore=shape(other),
      rootChildren=c.root.children.slice(),paramBefore=shape(c.param),beforeData=structuredClone(c.z),
      priorAttachment=structuredClone(c.attachment),formatterCalls=c.calls.length,baseRoot=c.view.element;
    const separate=doc(),expected=render(separate,c.attachment,c.module.scope,{zoneProjection:c.z,parameterProjection:c.input.parameterProjection});
    assert.ok(expected);assert.equal(expected.parentNode,null);
    assert.strictEqual(c.view.moduleViews.find(m=>m.scope.module_id===scope.module_id),c.module);
    assert.strictEqual(c.module.parameterProjections.presence,c.input.parameterProjection);
    assert.strictEqual(c.root.parentNode,null);
    const oldAppendCount=c.d.appendCalls.filter(x=>x.parent===c.card).length;
    const section=append(c.d,c.view,c.module,c.attachment);
    assert.ok(section);assert.strictEqual(section.ownerDocument,c.d);assert.strictEqual(section.parentNode,c.card);
    assert.deepEqual(shape(section),shape(expected));
    assert.strictEqual(c.card.children.at(-1),section);assert.deepEqual(c.card.children.slice(0,-1),prevChildren);
    assert.equal(c.d.appendCalls.filter(x=>x.parent===c.card).length,oldAppendCount+1);
    assert.deepEqual(c.d.appendCalls.at(-1).nodes,[section]);assert.strictEqual(c.d.appendCalls.at(-1).parent,c.card);
    assert.strictEqual(c.view.element,baseRoot);assert.equal(c.root.parentNode,null);assert.deepEqual(c.root.children,rootChildren);
    assert.deepEqual(shape(other),otherBefore);assert.deepEqual(shape(c.param),paramBefore);
    assert.deepEqual(c.z,beforeData);assert.deepEqual(c.attachment,priorAttachment);assert.equal(c.calls.length,formatterCalls);
    assert.equal(direct(c.card,'ps-native-helper-meta').length,1);assert.equal(direct(other,'ps-native-helper-meta').length,0);
    assert.equal(byAttr(c.root,'data-parameter-id',link.duration_helper_parameter_id).length,1);
    assert.deepEqual(valueFields(one(byAttr(section,'data-helper-id',cid))),{own_unit:'s',min:'0',max:'10'});
    assert.deepEqual(valueFields(one(byAttr(section,'data-helper-id',tid))),{timer_state:'idle',reported_duration:'00:03:00'});
    assert.ok(!section.textContent.includes('Konfigurierte Timeout-Dauer')&&!section.textContent.includes('Deklarierter Wert')&&!section.textContent.includes('MELDUNG 19'));
  });
  test('a second delivery to the same actual detached card is neutral without re-render, duplication or append; fresh context separately eligible',()=>{
    const a=context(),b=context();
    const first=append(a.d,a.view,a.module,a.attachment);assert.ok(first);
    neutral(a);
    neutral(a,b.attachment);
    assert.equal(direct(a.card,'ps-native-helper-meta').length,1);
    assert.strictEqual(first.parentNode,a.card);
    const fresh=append(b.d,b.view,b.module,b.attachment);assert.ok(fresh);assert.notStrictEqual(first,fresh);
    assert.strictEqual(fresh.parentNode,b.card);assert.strictEqual(first.parentNode,a.card);
  });
  test('actual known shared-role timer State stays once in original view; adjunct only separate literal raw duration and remaining',()=>{
    const f=copy(),timer=rec(f,tid);timer.entity.state='on';timer.entity.attributes={duration:'00:03:00',remaining:'raw attribute'};
    f.zone_definition.assignments.find(a=>a.module_id===null).report_member_id=link.timer_member_id;
    const c=context(f);assert.equal(c.z.presence.status,'known');
    assert.equal(c.calls.filter(m=>m.id===link.timer_member_id).length,1);
    const section=append(c.d,c.view,c.module,c.attachment);assert.ok(section);
    assert.deepEqual(valueFields(one(byAttr(section,'data-helper-id',tid))),{reported_duration:'00:03:00',reported_remaining:'raw attribute'});
    assert.ok(!section.textContent.includes('Gemeldeter Timerzustand'));
    assert.equal(c.calls.filter(m=>m.id===link.timer_member_id).length,1);
  });
  test('no supplied eligible metadata, foreign actual companion/selected scope, forged moduleView copy or mismatched actual Parameter reference is neutral before DOM',()=>{
    const c=context(),foreign=context(),other=one(c.view.moduleViews.filter(m=>m!==c.module));
    const absent=project({...c.input,nativeSnapshot:null}),noRefs=project({...c.input,references:[]});
    const conditions=[
      [null,c.view,c.module,c.d],
      [absent,c.view,c.module,c.d],
      [noRefs,c.view,c.module,c.d],
      [foreign.attachment,c.view,c.module,c.d],
      [c.attachment,c.view,foreign.module,c.d],
      [c.attachment,c.view,{...c.module},c.d],
      [c.attachment,c.view,other,c.d],
      [{...c.attachment,scope:{...c.attachment.scope,revision:0}},c.view,c.module,c.d],
      [{...c.attachment,scope:{...c.attachment.scope,snapshot_id:'old-fixture'}},c.view,c.module,c.d],
      [{...c.attachment,module_role:'lux'},c.view,c.module,c.d],
      [c.attachment,{...c.view,parameterProjections:c.view.parameterProjections.filter(p=>p!==c.input.parameterProjection)},c.module,c.d],
      [c.attachment,{...c.view,moduleViews:[...c.view.moduleViews,c.module]},c.module,c.d],
      [c.attachment,c.view,c.module,foreign.d]
    ];
    for(const [a,v,m,d] of conditions)neutral(c,a,v,m,d);
    console.log('actual neutral missing/foreign/rebuilt identity cases',conditions.length);
  });
  test('actual root scope/type, unique direct card and current Parameter section are required; already nested or malformed injected tree receives no adjunct',()=>{
    let n=0;
    const alterations=[
      c=>c.root.setAttribute('data-revision-type','number'),
      c=>c.root.setAttribute('data-zone-id','foreign-fixture-zone'),
      c=>c.root.setAttribute('data-snapshot-id','foreign-snapshot'),
      c=>c.root.setAttribute('data-revision','other-revision'),
      c=>{const p=c.d.createElement('main');p.append(c.root);},
      c=>{const dup=c.d.createElement('section');dup.className='ps-module-detail__modules';c.root.append(dup);},
      c=>{const dup=c.d.createElement('article');dup.className='ps-module-detail__module';dup.setAttribute('data-module-id',c.module.scope.module_id);c.moduleSection.append(dup);},
      c=>{c.card.setAttribute('data-module-id','other-fixture-module');},
      c=>{const dup=c.d.createElement('section');dup.className='ps-module-detail__parameter-projection';dup.setAttribute('data-parameter-role','presence');c.card.append(dup);},
      c=>{c.card.children=c.card.children.filter(n=>n!==c.param);c.param.parentNode=null;},
      c=>{c.param.setAttribute('data-parameter-role','lux');},
      c=>{c.card.className='some-other-article';}
    ];
    for(const change of alterations){const c=context();change(c);neutral(c);n++;}
    assert.equal(n,12);console.log('actual existing direct-element seam negatives',n);
  });
  test('existing input-number limits distinguish actual unknown/unavailable native report from configured parameter without copying values',()=>{
    for(const [state,expected,caption] of [
      ['unknown','unknown','Vorhandener Helferbezug · native Meldung unbekannt'],
      ['unavailable','unavailable','Vorhandener Helferbezug · native Meldung nicht verfügbar'],
      [null,'unknown','Vorhandener Helferbezug · native Meldung unbekannt'],
      ['19','supplied',null]
    ]){
      const f=copy(),config=rec(f,cid),timer=rec(f,tid);
      config.entity.state=state;
      if(state==='19')config.numeric=19;else delete config.numeric;
      config.entity.attributes={unit_of_measurement:'min',min:0,max:30,step:1};
      timer.entity.state='idle';timer.entity.attributes={duration:'00:03:00'};
      const c=context(f,'min'),helper=c.attachment.helpers.find(x=>x.helper_id===cid);
      assert.equal(helper.report_status,expected);assert.equal(helper.native_metadata.bounds.status,'supplied');
      assert.strictEqual(helper.report,c.z.members.find(m=>m.id===helper.member_id));
      assert.ok(!c.calls.some(m=>m.id===helper.member_id),'native helper report is not already the formatted ordinary role');
      const configured=one(byAttr(c.root,'data-parameter-id',link.duration_helper_parameter_id));
      assert.equal(configured.getAttribute('data-parameter-status'),'konfiguriert');
      assert.match(configured.textContent,/Deklarierter Wert5/);
      assert.equal(walk(c.root).filter(n=>n.className==='ps-native-helper-meta__report-status').length,0);
      const paramBefore=shape(c.param),calls=c.calls.length,cardChildren=c.card.children.slice();
      let historical=null;
      if(oldRender!==null){
        historical=oldRender(doc(),c.attachment,c.module.scope,{zoneProjection:c.z,parameterProjection:c.input.parameterProjection});
        assert.ok(historical);
        assert.equal(walk(historical).filter(n=>n.className==='ps-native-helper-meta__report-status').length,0);
      }
      const section=append(c.d,c.view,c.module,c.attachment);assert.ok(section);
      const row=one(byAttr(section,'data-helper-id',cid)),timerRow=one(byAttr(section,'data-helper-id',tid));
      const statuses=walk(row).filter(n=>n.className==='ps-native-helper-meta__report-status');
      if(caption===null)assert.equal(statuses.length,0);
      else {
        const status=one(statuses);assert.equal(status.tagName,'P');assert.equal(status.textContent,caption);
        assert.equal(status.getAttribute('data-helper-report-status'),expected);
        assert.strictEqual(status.parentNode,row);
        assert.ok(row.children.indexOf(status)<row.children.findIndex(x=>x.tagName==='DL'));
      }
      assert.deepEqual(valueFields(row),{own_unit:'min',min:'0',max:'30',step:'1'});
      assert.deepEqual(valueFields(timerRow),{timer_state:'idle',reported_duration:'00:03:00'});
      assert.equal(walk(timerRow).filter(n=>n.className==='ps-native-helper-meta__report-status').length,0);
      assert.ok(!section.textContent.includes('Deklarierter Wert')&&!section.textContent.includes('MELDUNG 19'));
      assert.deepEqual(shape(c.param),paramBefore);assert.deepEqual(c.card.children.slice(0,-1),cardChildren);
      assert.strictEqual(c.card.children.at(-1),section);assert.equal(c.calls.length,calls);
      assert.equal(byAttr(c.root,'data-parameter-id',link.duration_helper_parameter_id).length,1);
      if(historical!==null){
        if(caption===null)assert.deepEqual(shape(section),shape(historical));
        else {
          const oldRow=one(byAttr(historical,'data-helper-id',cid));
          const current=shape(row);
          assert.deepEqual({...current,children:current.children.filter(n=>n.cls!=='ps-native-helper-meta__report-status')},shape(oldRow));
          assert.deepEqual(shape(timerRow),shape(one(byAttr(historical,'data-helper-id',tid))));
        }
      }
      neutral(c);
    }
    const f=copy(),config=rec(f,cid),timer=rec(f,tid);
    config.entity.state='unknown';delete config.numeric;config.entity.attributes={unit_of_measurement:'min'};
    timer.entity.state=null;timer.entity.attributes={};
    const c=context(f,'min');
    assert.equal(c.attachment.helpers.find(x=>x.helper_id===cid).report_status,'unknown');
    neutral(c); // preserve no-additional-data behavior, not a new neutral card
    console.log('actual four native input-number status/bounds contrasts; unchanged no-additional-data context');
  });
}
