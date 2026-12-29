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

export function registerIndependentHelperCard({append,render,project,host,compose,fixture}){
  const link=fixture.fixture_asserted_links.timer_start,scope=link.scope,cid=link.duration_helper_entity_id,tid=link.timer_entity_id;
  const copy=()=>structuredClone(fixture);
  const rec=(f,id)=>f.native_snapshot.records.find(r=>r.entity.entity_id===id);
  function context(f=copy(),own_unit='native-min',d=doc()){
    const z=host(f.zone_definition,f.native_snapshot),calls=[];
    const view=compose(d,z,{ruleInputs:f.ruleInputs,parameterInputs:f.parameterInputs},{
      stockSnapshotText(r){calls.push(r);return 'Original report '+r.id+' '+String(r.state);}
    });
    const module=one(view.moduleViews.filter(m=>m.scope.module_id===scope.module_id));
    const paramProjection=module.parameterProjections.presence;
    const refs=[
      {rule_id:link.rule_id,rule_revision:link.rule_revision,reference_parameter_id:link.duration_reference_parameter_id,
        helper_id:cid,helper_kind:'input_number',own_unit},
      {rule_id:link.rule_id,rule_revision:link.rule_revision,reference_parameter_id:link.target_reference_parameter_id,
        helper_id:tid,helper_kind:'timer',own_unit:null}
    ];
    const input={scope:module.scope,zoneProjection:z,membershipAliases:f.zone_definition.memberships,
      ruleProjection:module.ruleProjection,parameterProjection:paramProjection,references:refs,nativeSnapshot:f.native_snapshot};
    const attachment=project(input),root=view.element,modules=one(direct(root,'ps-module-detail__modules'));
    const card=one(direct(modules,'ps-module-detail__module').filter(n=>n.getAttribute('data-module-id')===module.scope.module_id));
    const other=one(direct(modules,'ps-module-detail__module').filter(n=>n!==card));
    const param=one(direct(card,'ps-module-detail__parameter-projection').filter(n=>n.getAttribute('data-parameter-role')==='presence'));
    return {f,d,z,view,module,paramProjection,refs,input,attachment,root,modules,card,other,param,calls};
  }
  function neutral(c,view=c.view,module=c.module,attachment=c.attachment,document=c.d){
    const before=shape(c.root),children=c.card.children.slice(),calls=c.calls.length,cre=c.d.created.length,app=c.d.appendCalls.length;
    const dc=document.created.length,da=document.appendCalls.length;
    assert.equal(append(document,view,module,attachment),null);
    assert.deepEqual(shape(c.root),before);assert.deepEqual(c.card.children,children);
    assert.equal(c.d.created.length,cre);assert.equal(c.d.appendCalls.length,app);
    assert.equal(document.created.length,dc);assert.equal(document.appendCalls.length,da);
    assert.equal(c.calls.length,calls);
  }
  function checkedAppend(c){
    const fieldsBefore=structuredClone(c.z),attachmentBefore=structuredClone(c.attachment),
      viewRoot=c.view.element,rootChildren=c.root.children.slice(),cardChildren=c.card.children.slice(),
      other=shape(c.other),paramBefore=shape(c.param),calls=c.calls.length,
      priorCount=c.d.appendCalls.filter(x=>x.parent===c.card).length;
    const oracle=render(doc(),c.attachment,c.module.scope,{zoneProjection:c.z,parameterProjection:c.paramProjection});
    assert.ok(oracle);
    const section=append(c.d,c.view,c.module,c.attachment);
    assert.ok(section);assert.strictEqual(c.view.element,viewRoot);assert.equal(c.root.parentNode,null);
    assert.strictEqual(section.parentNode,c.card);assert.strictEqual(section.ownerDocument,c.d);
    assert.deepEqual(shape(section),shape(oracle));assert.deepEqual(c.root.children,rootChildren);
    assert.deepEqual(c.card.children,[...cardChildren,section]);assert.deepEqual(shape(c.other),other);
    assert.deepEqual(shape(c.param),paramBefore);assert.deepEqual(c.z,fieldsBefore);
    assert.deepEqual(c.attachment,attachmentBefore);assert.equal(c.calls.length,calls);
    assert.equal(c.d.appendCalls.filter(x=>x.parent===c.card).length,priorCount+1);
    assert.deepEqual(c.d.appendCalls.at(-1),{parent:c.card,nodes:[section]});
    assert.strictEqual(c.module.parameterProjections.presence,c.paramProjection);
    assert.ok(c.view.parameterProjections.includes(c.paramProjection));
    assert.equal(direct(c.other,'ps-native-helper-meta').length,0);
    assert.ok(walk(section).every(n=>!['A','BUTTON','INPUT'].includes(n.tagName)));
    return section;
  }

  test('K1 exact actual same-card visual shows independent own-unit signed zero/bounds/step and reported timer attributes; parameter value is not replaced',()=>{
    const f=copy(),num=rec(f,cid),timer=rec(f,tid);
    num.entity.attributes={unit_of_measurement:'min',min:-0,max:100,step:.5};
    timer.entity.attributes={duration:'00:03:00',remaining:'literally reported'};
    const c=context(f,'native-min'),a=checkedAppend(c);
    assert.deepEqual(valueFields(one(byAttr(a,'data-helper-id',cid))),{own_unit:'native-min',min:'-0',max:'100',step:'0.5'});
    assert.deepEqual(valueFields(one(byAttr(a,'data-helper-id',tid))),{timer_state:'idle',reported_duration:'00:03:00',reported_remaining:'literally reported'});
    const configured=c.paramProjection.bindings.find(b=>b.helper_id===cid).parameters.find(p=>p.parameter_id===link.duration_helper_parameter_id);
    assert.equal(configured.value,5);assert.equal(configured.unit,'min');
    assert.equal(byAttr(c.root,'data-parameter-id',link.duration_helper_parameter_id).length,1);
    assert.ok(!a.textContent.includes('Konfigurierte Timeout-Dauer'));
    neutral(c);
  });

  test('K2 true no-additional-data attachment returns null without placeholder; explicit known timer report suppresses repeat State only',()=>{
    const f=copy(),num=rec(f,cid),timer=rec(f,tid);
    num.entity.attributes={unit_of_measurement:'min'};timer.entity.state='on';timer.entity.attributes={};
    f.zone_definition.assignments.find(a=>a.module_id===null).report_member_id=link.timer_member_id;
    const c=context(f,null);assert.equal(c.z.presence.status,'known');
    assert.ok(c.attachment.helpers.length===2);
    assert.equal(c.calls.filter(m=>m.id===link.timer_member_id).length,1);
    neutral(c);
    const withExtra=copy(),tm=rec(withExtra,tid);tm.entity.state='off';tm.entity.attributes={duration:'00:04:00'};
    withExtra.zone_definition.assignments.find(a=>a.module_id===null).report_member_id=link.timer_member_id;
    const b=context(withExtra,null),a=checkedAppend(b);
    assert.deepEqual(valueFields(one(byAttr(a,'data-helper-id',tid))),{reported_duration:'00:04:00'});
    assert.equal(byAttr(a,'data-helper-id',cid).length,0);
    assert.equal(b.calls.filter(m=>m.id===link.timer_member_id).length,1);
  });

  test('K3 actual unrelated module and same-scope but independently composed different parameter binding cannot receive attachment',()=>{
    const a=context(),next=copy(),p=next.parameterInputs.find(x=>x.module_role==='presence');
    p.bindings.find(b=>b.helper_id===cid).parameters.find(v=>v.parameter_id===link.duration_helper_parameter_id).value=8;
    const b=context(next,'native-min',a.d);
    assert.notStrictEqual(a.paramProjection,b.paramProjection);
    assert.deepEqual(a.module.scope,b.module.scope);
    const aBefore=shape(a.root),bBefore=shape(b.root);
    neutral(a,a.view,a.module,b.attachment,a.d);
    neutral(b,b.view,b.module,a.attachment,b.d);
    neutral(a,a.view,one(a.view.moduleViews.filter(m=>m!==a.module)),a.attachment,a.d);
    assert.deepEqual(shape(a.root),aBefore);assert.deepEqual(shape(b.root),bBefore);
    const x=checkedAppend(a),y=checkedAppend(b);
    assert.notStrictEqual(x,y);assert.strictEqual(x.parentNode,a.card);assert.strictEqual(y.parentNode,b.card);
  });

  test('K4 actual detached root, direct same-module seam and exactly one original Parameter list entry required',()=>{
    for(const mode of ['duplicate-param','typed-revision','direct-nesting','attached-root','foreign-document']){
      const c=context();
      if(mode==='duplicate-param'){neutral(c,{...c.view,parameterProjections:[...c.view.parameterProjections,c.paramProjection]});continue;}
      if(mode==='typed-revision'){neutral(c,c.view,c.module,{...c.attachment,scope:{...c.attachment.scope,revision:0}});continue;}
      if(mode==='direct-nesting'){
        const wrapper=c.d.createElement('section');wrapper.className='ordinary-nested-card-holder';
        c.modules.children=c.modules.children.filter(x=>x!==c.card);c.card.parentNode=null;
        wrapper.append(c.card);c.modules.append(wrapper);
        neutral(c);continue;
      }
      if(mode==='attached-root'){const container=c.d.createElement('main');container.append(c.root);neutral(c);continue;}
      neutral(c,c.view,c.module,c.attachment,doc());
    }
    console.log('K4 five ordinary identity/shape/attached negatives');
  });

  test('K5 actual unknown/unavailable timer state remains separate raw attribute, duplicate attachment does not allocate or rerender',()=>{
    for(const state of ['unknown','unavailable']){
      const f=copy(),timer=rec(f,tid);timer.entity.state=state;timer.entity.attributes={remaining:'provided literal'};
      const c=context(f,null);
      const sec=checkedAppend(c);
      assert.deepEqual(valueFields(one(byAttr(sec,'data-helper-id',tid))),{timer_state:state,reported_remaining:'provided literal'});
      assert.equal(c.attachment.helpers.find(x=>x.helper_id===tid).report_status,state);
      neutral(c);neutral(c,c.view,c.module,project(c.input),c.d);
    }
    console.log('K5 two actual distinct unavailable reports and four repeat neutrals');
  });
}
