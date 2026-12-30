import test from 'node:test';
import assert from 'node:assert/strict';

/* Existing explicit producer and same detached renderer; semantic key only.
 * No refresh, opened-state transfer, persistence, route, HA or browser. */
export function registerParameterDisclosureIdentityTests({host,compose,project,render,oldRender,common}){
  const SCHEMA='pilotsuite.parameter-disclosure/1',KEY='data-disclosure-key';
  const clone=structuredClone, own=Object.hasOwn;
  class N{
    constructor(d,t){Object.assign(this,{ownerDocument:d,nodeType:1,tagName:t,parentNode:null,children:[],className:'',attributes:new Map(),ownText:''});}
    set textContent(v){assert.equal(typeof v,'string');for(const n of this.children)n.parentNode=null;this.children=[];this.ownText=v;}
    get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
    setAttribute(k,v){assert.equal(typeof v,'string');assert(!k.startsWith('on'));this.attributes.set(k,v);}
    getAttribute(k){return this.attributes.get(k)??null;}
    append(...nodes){for(const node of nodes){assert.strictEqual(node.ownerDocument,this.ownerDocument);assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
    set innerHTML(_){assert.fail('Only literal text.');}
    addEventListener(){assert.fail('No listener, action or state owner.');}
  }
  const doc=()=>({created:[],createElement(tag){const n=new N(this,tag);this.created.push(n);return n;}});
  const walk=n=>[n,...n.children.flatMap(walk)],one=rows=>{assert.equal(rows.length,1);return rows[0];};
  const get=(n,k,v)=>walk(n).filter(x=>x.getAttribute(k)===v);
  const keyed=n=>walk(n).filter(x=>x.getAttribute(KEY)!==null);
  const keyOf=n=>JSON.parse(n.getAttribute(KEY));
  const setKey=n=>keyed(n).map(x=>x.getAttribute(KEY)).sort();
  const ancestors=n=>{const out=[];for(let p=n.parentNode;p;p=p.parentNode)out.push(p);return out;};
  const hasClass=(n,k)=>n.className.split(' ').includes(k);
  const existingField=(n,label)=>one(walk(n).filter(x=>hasClass(x,'ps-module-detail__field')&&x.children[0]?.textContent===label)).children[1].textContent;
  const typed=v=>typeof v==='string'?['string',v]:['number',Object.is(v,-0)?'-0':String(v)];
  const prefix=(p,mod,role)=>[p.zone_id,typed(p.revision),mod,role];
  const wanted=(p,mod,role,kind,id,revision,field=null)=>JSON.stringify([SCHEMA,field===null?'parameter-binding':'parameter-field',
    ...prefix(p,mod,role),kind,id,revision===undefined?['absent']:typed(revision),...(field===null?[]:[field])]);
  function projection({snapshot='fictitious-identity-snapshot-a',zone=common.definition.zone_id,revision=common.definition.revision}={}){
    const definition=clone(common.definition),s=clone(common.snapshot);
    definition.zone_id=zone;definition.revision=revision;s.snapshot_id=snapshot;
    for(const row of s.records)row.snapshot_id=snapshot;
    return host(definition,s);
  }
  const scope=(p,module_id)=>({zone_id:p.zone_id,revision:p.revision,snapshot_id:p.snapshot_id,module_id});
  const parameter=(parameter_id,kind,required,value,unit,has=true)=>({parameter_id,label:'Gleicher fiktiver Titel',kind,required,...(unit!==undefined?{unit}:{}),...(has?{value}:{})});
  function binding(s,kind,id,revision,parameters,label='Gleicher fiktiver Bindungstitel'){
    return {scope:s,binding_kind:kind,[kind==='rule'?'rule_id':'helper_id']:id,
      ...(revision===undefined?{}:{[kind==='rule'?'rule_revision':'helper_revision']:revision}),label,parameters};
  }
  const input=(s,module_role,bindings)=>({scope:s,module_role,bindings});
  const labelId='fictional:"same|[]';
  function declarations(p,{ruleRevision=0,helperRevision=undefined,reverse=false,last=0,retitled=false}={}){
    const first=scope(p,'lighting'),other=scope(p,'overview'),label=retitled?'Anderer fiktiver Anzeigename':'Gleicher fiktiver Bindungstitel';
    const f0=parameter('shared-field','duration',true,last,'s');
    const f1=parameter('optional-field','reference',false,undefined,undefined,false);
    const values=[f0,f1];if(retitled)for(const v of values)v.label='Neuer sichtbarer Titel';
    const light=[binding(first,'rule',labelId,ruleRevision,reverse?values.slice().reverse():values,label),
      binding(first,'helper',labelId,helperRevision,[parameter('shared-field','boolean',true,false)],label),
      binding(first,'helper','explicit-zero',0,[parameter('shared-field','duration',true,undefined,'s',false)],label),
      binding(first,'helper','explicit-text','0',[parameter('shared-field','boolean',false,undefined,undefined,false)],label)];
    const lux=[binding(first,'rule',labelId,ruleRevision,[parameter('shared-field','illuminance',true,0,'lx')],label)];
    const overview=[binding(other,'rule',labelId,ruleRevision,[parameter('shared-field','duration',true,-0,'s')],label)];
    const out=[input(first,'light',reverse?light.slice().reverse():light),input(first,'lux',lux),input(other,'light',overview)];
    return reverse?out.reverse():out;
  }
  function expectedKeys(p,raw){
    const out=[];
    for(const x of raw)for(const b of x.bindings){
      const id=b.binding_kind==='rule'?b.rule_id:b.helper_id,rev=b.binding_kind==='rule'?b.rule_revision:b.helper_revision;
      out.push(wanted(p,x.scope.module_id,x.module_role,b.binding_kind,id,rev));
      for(const field of b.parameters)out.push(wanted(p,x.scope.module_id,x.module_role,b.binding_kind,id,rev,field.parameter_id));
    }return out.sort();
  }
  function assertKeys(root,expected){
    assert.deepEqual(setKey(root),expected.slice().sort());
    assert.equal(new Set(expected).size,expected.length);
    for(const node of keyed(root)){
      assert.equal(node.tagName,'details');assert.equal(node.getAttribute('open'),null);
      assert.equal(node.children[0].tagName,'summary');
      const tuple=keyOf(node);
      assert.equal(tuple[0],SCHEMA);assert.equal(tuple[1],node.getAttribute('data-detail-kind'));
      const role=one(ancestors(node).filter(x=>hasClass(x,'ps-module-detail__parameter-projection')));
      const mod=one(ancestors(node).filter(x=>hasClass(x,'ps-module-detail__module')));
      assert.equal(mod.getAttribute('data-module-id'),tuple[4]);assert.equal(role.getAttribute('data-parameter-role'),tuple[5]);
      const row=one(ancestors(node).filter(x=>hasClass(x,'ps-module-detail__parameter-binding')));
      assert.equal(row.getAttribute('data-binding-kind'),tuple[6]);
      const bind=one(get(row,'data-detail-kind','parameter-binding'));
      assert.equal(existingField(bind,tuple[6]==='rule'?'Regelkennung':'Helferkennung'),tuple[7]);
      if(tuple[1]==='parameter-field'){
        assert.equal(tuple.length,10);
        const item=one(ancestors(node).filter(x=>hasClass(x,'ps-module-detail__parameter')));
        assert.equal(item.getAttribute('data-parameter-id'),tuple[9]);
        assert.notEqual(item.getAttribute('data-parameter-status'),'ungültig');
        assert.equal(existingField(node,'Parameterkennung'),tuple[9]);
        assert.deepEqual(keyOf(bind),[...tuple.slice(0,1),'parameter-binding',...tuple.slice(2,9)]);
      }else assert.equal(tuple.length,9);
    }
    for(const n of walk(root)){
      if(n.getAttribute(KEY)!==null)assert(['parameter-binding','parameter-field'].includes(n.getAttribute('data-detail-kind')));
    }
  }
  function tree(n,verifiedKeys=null){
    const a=Array.from(n.attributes.entries()).filter(([k,v])=>{
      if(k!==KEY||verifiedKeys===null)return true;
      assert(n.tagName==='details'&&['parameter-binding','parameter-field'].includes(n.getAttribute('data-detail-kind'))&&verifiedKeys.has(v));
      verifiedKeys.delete(v);return false;
    });
    return [n.tagName,n.className,n.ownText,a,n.children.map(c=>tree(c,verifiedKeys))];
  }
  function direct(fn,p,parameterProjections){
    const d=doc(),calls=[],root=fn(d,p,{parameterProjections,stockSnapshotText(report){
      assert.strictEqual(report,p.members.find(m=>m.id===report.id));calls.push(report);return report.numeric===null?String(report.state):String(report.state)+' '+report.unit;
    }});
    return {d,root,calls};
  }
  function assertOnlyVerifiedAttributesChanged(p,parameterProjections,now,expected){
    const prior=direct(oldRender,p,parameterProjections);
    assertKeys(now.root,expected);const set=new Set(expected);
    assert.deepEqual(tree(now.root,set),tree(prior.root));assert.equal(set.size,0);
    assert.deepEqual(now.calls,prior.calls);now.calls.forEach((v,i)=>assert.strictEqual(v,prior.calls[i]));
    assert.equal(now.root.parentNode,null);assert.equal(prior.root.parentNode,null);
  }
  function current(p,raw){
    const d=doc(),calls=[],before=JSON.stringify([p,raw]),view=compose(d,p,{parameterInputs:raw},{stockSnapshotText(report){
      assert.strictEqual(report,p.members.find(m=>m.id===report.id));calls.push(report);return report.numeric===null?String(report.state):String(report.state)+' '+report.unit;
    }});
    assert.strictEqual(view.projection,p);assert.equal(JSON.stringify([p,raw]),before);
    return {d,view,root:view.element,calls};
  }
  test('actual parameter declarations: explicit versioned identities unique across kind/module/role and every previous DOM fact/formatter stays exact',()=>{
    const p=projection(),raw=declarations(p),a=current(p,raw),want=expectedKeys(p,raw);
    assert.equal(want.length,13);
    assertOnlyVerifiedAttributesChanged(p,a.view.parameterProjections,a,want);
    assert(want.includes(wanted(p,'lighting','light','rule',labelId,0,'shared-field')));
    assert(want.includes(wanted(p,'lighting','light','helper',labelId,undefined,'shared-field')));
    assert(want.includes(wanted(p,'lighting','light','helper','explicit-zero',0,'shared-field')));
    assert(want.includes(wanted(p,'lighting','light','helper','explicit-text','0','shared-field')));
    for(const v of want)assert(!v.includes(p.snapshot_id)&&!v.includes('Gleicher fiktiver Titel'));
    assert.equal(walk(a.root).filter(n=>['button','input','form','a'].includes(n.tagName)).length,0);
  });
  test('same selection across snapshots, replacement display labels/values and reordering keeps only explicit keys; typed revision or scope change cannot reuse',()=>{
    const p=projection(),q=projection({snapshot:'fictitious-identity-snapshot-b'}),base=current(p,declarations(p)),again=current(q,declarations(q,{reverse:true,last:15,retitled:true}));
    assertKeys(base.root,expectedKeys(p,declarations(p)));assertKeys(again.root,expectedKeys(q,declarations(q,{reverse:true,last:15,retitled:true})));
    assert.deepEqual(setKey(base.root),setKey(again.root));
    const typedChange=current(q,declarations(q,{ruleRevision:'0',helperRevision:0}));
    assert(!setKey(typedChange.root).includes(wanted(q,'lighting','light','rule',labelId,0)));
    assert(setKey(typedChange.root).includes(wanted(q,'lighting','light','rule',labelId,'0')));
    assert(!setKey(typedChange.root).includes(wanted(q,'lighting','light','helper',labelId,undefined)));
    assert(setKey(typedChange.root).includes(wanted(q,'lighting','light','helper',labelId,0)));
    const signed=current(q,declarations(q,{ruleRevision:-0}));assert(setKey(signed.root).includes(wanted(q,'lighting','light','rule',labelId,-0)));
    assert(!setKey(signed.root).includes(wanted(q,'lighting','light','rule',labelId,0)));
    const other=projection({zone:'other-fictitious-zone'}),revision=projection({revision:'different-revision'});
    for(const r of [current(other,declarations(other)),current(revision,declarations(revision))])assert(setKey(r.root).every(k=>!setKey(base.root).includes(k)));
  });
  test('actual projector excludes ambiguous binding declarations; duplicate/invalid field has no key, uniquely missing and optional field identities remain',()=>{
    const p=projection(),s=scope(p,'lighting'),valid=input(s,'light',[
      binding(s,'rule','duplicate',0,[parameter('x','duration',true,1,'s')]),
      binding(s,'rule','duplicate','0',[parameter('x','duration',true,2,'s')]),
      binding(s,'helper','known',undefined,[
        parameter('duplicate-field','duration',true,0,'s'),parameter('duplicate-field','duration',true,1,'s'),
        parameter('invalid-unit','duration',true,0,'lx'),
        parameter('invalid-value','boolean',true,0),
        parameter('missing','duration',true,undefined,'s',false),
        parameter('optional','boolean',false,undefined,undefined,false)
      ])
    ]);
    const inputProjected=project(valid);
    assert.equal(inputProjected.bindings.length,1);
    assert(inputProjected.issues.some(i=>i.code==='DUPLICATE_BINDING_REFERENCE'));
    const a=current(p,[valid]),expected=[wanted(p,'lighting','light','helper','known',undefined),
      wanted(p,'lighting','light','helper','known',undefined,'missing'),wanted(p,'lighting','light','helper','known',undefined,'optional')];
    assertOnlyVerifiedAttributesChanged(p,a.view.parameterProjections,a,expected);
    for(const id of ['duplicate-field','invalid-unit','invalid-value']){
      const row=one(get(a.root,'data-parameter-id',id)),detail=one(get(row,'data-detail-kind','parameter-field'));
      assert.equal(row.getAttribute('data-parameter-status'),'ungültig');assert.equal(detail.getAttribute(KEY),null);
    }
    assert.equal(get(a.root,'data-binding-kind','rule').length,0);
  });
  test('forged duplicate/unknown projected identities are unkeyed without changing old presentation; mismatched scope still rejects before DOM',()=>{
    const p=projection(),s=scope(p,'lighting'),raw=input(s,'light',[
      binding(s,'rule','duplicate',0,[parameter('x','duration',true,0,'s')]),
      binding(s,'helper','safe',undefined,[parameter('dup','boolean',true,false),parameter('different','duration',true,0,'s')]),
      binding(s,'helper','ambiguous',undefined,[parameter('unknown','boolean',true,false)])
    ]);
    const dto=project(raw);assert.equal(dto.issues.length,0);
    const dup=clone(dto.bindings[0]);dup.rule_revision='0';dto.bindings.push(dup);
    const safe=dto.bindings[1];safe.parameters.push(clone(safe.parameters[0]));
    safe.parameters[1].reason='INVALID_VALUE'; // valid-looking prior renderer DTO, no reusable key
    dto.bindings[2].rule_id='contradictory-identity';
    const expected=[wanted(p,'lighting','light','helper','safe',undefined)];
    const a=direct(render,p,[dto]);assertOnlyVerifiedAttributesChanged(p,[dto],a,expected);
    const unknown=project(raw);Object.setPrototypeOf(unknown.scope,{unknown:'not an own data contract'});
    const b=direct(render,p,[unknown]);assertOnlyVerifiedAttributesChanged(p,[unknown],b,[]);
    const foreign=project(raw);foreign.scope={...foreign.scope,snapshot_id:'wrong-snapshot'};
    for(const fn of [oldRender,render]){
      const d=doc();let calls=0;
      assert.throws(()=>fn(d,p,{parameterProjections:[foreign],stockSnapshotText(){calls++;return 'never';}}),TypeError);
      assert.equal(d.created.length,0);assert.equal(calls,0);
    }
  });
  test('actual signed-zero scope mismatch and old-permitted non-own or sparse identity data never mint a key; exact matching typed scope stays keyed',()=>{
    for(const [projectionRev,descriptorRev] of [[0,-0],[-0,0]]){
      const p=projection({revision:projectionRev}),raw=declarations(p);
      const matching=current(p,raw);
      assertOnlyVerifiedAttributesChanged(p,matching.view.parameterProjections,matching,expectedKeys(p,raw));
      const mismatched=clone(raw);
      for(const row of mismatched){
        row.scope.revision=descriptorRev;
        for(const binding of row.bindings)binding.scope.revision=descriptorRev;
      }
      const a=current(p,mismatched);
      assert(Object.is(a.view.projection.revision,projectionRev));
      assert(a.view.parameterProjections.every(x=>Object.is(x.scope.revision,descriptorRev)));
      // Existing Composer/renderer accepts its old strict-equality display
      // context. Only exact SameValue presentation-key eligibility changes.
      assertOnlyVerifiedAttributesChanged(p,a.view.parameterProjections,a,[]);
    }
    const p=projection(),s=scope(p,'lighting'),raw=input(s,'light',[
      binding(s,'rule','ordinary-explicit',0,[parameter('field','duration',true,1,'s')])
    ]);
    const actual=project(raw);assert.equal(actual.issues.length,0);
    const normal=direct(render,p,[actual]),expected=[wanted(p,'lighting','light','rule','ordinary-explicit',0),
      wanted(p,'lighting','light','rule','ordinary-explicit',0,'field')];
    assertOnlyVerifiedAttributesChanged(p,[actual],normal,expected);
    const inherited=Object.assign(Object.create({bindings:actual.bindings}),
      {scope:actual.scope,module_role:actual.module_role,issues:actual.issues});
    assertOnlyVerifiedAttributesChanged(p,[inherited],direct(render,p,[inherited]),[]);
    const extraBindings=clone(actual);extraBindings.bindings.unexpected='fictitious extra own array property';
    assertOnlyVerifiedAttributesChanged(p,[extraBindings],direct(render,p,[extraBindings]),[]);
    const extraIssues=clone(actual);extraIssues.issues.unexpected='fictitious extra own array property';
    assertOnlyVerifiedAttributesChanged(p,[extraIssues],direct(render,p,[extraIssues]),[]);
    const extraFields=clone(actual);extraFields.bindings[0].parameters.unexpected='fictitious extra own array property';
    assertOnlyVerifiedAttributesChanged(p,[extraFields],direct(render,p,[extraFields]),[]);
    const {revision,...ownProjection}=p, inheritedProjection=Object.assign(Object.create({revision}),ownProjection);
    assertOnlyVerifiedAttributesChanged(inheritedProjection,[actual],direct(render,inheritedProjection,[actual]),[]);
  });
}
