import test from 'node:test';
import assert from 'node:assert/strict';

class NodeStub{
  constructor(doc,tagName){this.ownerDocument=doc;this.nodeType=1;this.tagName=tagName;this.className='';this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText='';}
  set textContent(value){assert.equal(typeof value,'string');this.ownText=value;this.children=[];}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
  append(...nodes){for(const node of nodes){assert.strictEqual(node.ownerDocument,this.ownerDocument);assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
  setAttribute(name,value){assert.equal(typeof value,'string');this.attributes.set(name,value);}
  getAttribute(name){return this.attributes.get(name)??null;}
}
function doc(){return {created:[],createElement(tag){const n=new NodeStub(this,tag);this.created.push(n);return n;}};}
const walk=n=>[n,...n.children.flatMap(walk)];
const byAttr=(n,k,v)=>walk(n).filter(x=>x.getAttribute(k)===v);
const one=a=>{assert.equal(a.length,1);return a[0];};
function fields(row){
  const list=one(walk(row).filter(n=>n.tagName==='dl'));
  const out={};
  for(let i=0;i<list.children.length;i+=2){
    assert.equal(list.children[i].tagName,'dt');assert.equal(list.children[i+1].tagName,'dd');
    const key=list.children[i+1].getAttribute('data-helper-field');
    assert.ok(key&&!Object.hasOwn(out,key));
    out[key]={label:list.children[i].textContent,value:list.children[i+1].textContent};
  }
  return out;
}

export function registerIndependentNativeHelperVisual({render,project,host,compose,fixture}){
  const link=fixture.fixture_asserted_links.timer_start,scope=link.scope,cid=link.duration_helper_entity_id,tid=link.timer_entity_id;
  const copy=()=>structuredClone(fixture);
  const rec=(f,id)=>f.native_snapshot.records.find(r=>r.entity.entity_id===id);
  const refs=own_unit=>[
    {rule_id:link.rule_id,rule_revision:link.rule_revision,reference_parameter_id:link.duration_reference_parameter_id,helper_id:cid,helper_kind:'input_number',own_unit},
    {rule_id:link.rule_id,rule_revision:link.rule_revision,reference_parameter_id:link.target_reference_parameter_id,helper_id:tid,helper_kind:'timer',own_unit:null}
  ];
  function context(f=copy(),own_unit=null){
    const d=doc(),calls=[],z=host(f.zone_definition,f.native_snapshot),
      view=compose(d,z,{ruleInputs:f.ruleInputs,parameterInputs:f.parameterInputs},{stockSnapshotText:r=>{calls.push(r);return 'MELDUNG '+r.state;}});
    const module=view.moduleViews.find(m=>m.scope.module_id===scope.module_id);
    const input={scope:module.scope,zoneProjection:z,membershipAliases:f.zone_definition.memberships,
      ruleProjection:module.ruleProjection,parameterProjection:module.parameterProjections.presence,
      references:refs(own_unit),nativeSnapshot:f.native_snapshot};
    const attachment=project(input),opts={zoneProjection:z,parameterProjection:input.parameterProjection};
    return {f,d,z,view,module,input,attachment,opts,calls};
  }
  const row=(s,id)=>one(byAttr(s,'data-helper-id',id));
  const valueFields=r=>Object.fromEntries(Object.entries(fields(r)).map(([key,v])=>[key,v.value]));
  function show(c,a=c.attachment,s=c.input.scope,o=c.opts,neutral=false){
    const base=c.view.element, before=base.textContent,children=base.children.slice(),n=c.d.created.length,
      prior=structuredClone(a),formatter=c.calls.length;
    const displayed=render(c.d,a,s,o);
    assert.deepEqual(a,prior);
    assert.equal(base.textContent,before);assert.deepEqual(base.children,children);assert.equal(base.parentNode,null);
    assert.equal(c.calls.length,formatter);
    if(neutral){assert.equal(displayed,null);assert.equal(c.d.created.length,n);}
    else{
      assert.ok(displayed);assert.equal(displayed.parentNode,null);assert.strictEqual(displayed.ownerDocument,c.d);
      assert.equal(displayed.getAttribute('data-parameter-role'),'presence');
      for(const x of walk(displayed))assert.ok(!['button','input','a','form','script'].includes(x.tagName));
    }
    return displayed;
  }
  test('actual current base retains one configured field and native adjunct displays only separately declared own-unit bounds over independently varied configuration/report',()=>{
    let n=0;
    for(const configured of [0,5,null])for(const reported of [0,19])for(const ownUnit of ['s','min']){
      const f=copy(),config=rec(f,cid),timer=rec(f,tid);
      const binding=f.parameterInputs[0].bindings.find(b=>b.helper_id===cid);
      const field=binding.parameters.find(p=>p.parameter_id===link.duration_helper_parameter_id);
      if(configured===null)delete field.value;else field.value=configured;
      config.entity.state=String(reported);config.numeric=reported;
      config.entity.attributes={unit_of_measurement:ownUnit==='s'?'min':'s',min:-0,max:10};
      timer.entity.state='idle';timer.entity.attributes={duration:'00:03:00'};
      const c=context(f,ownUnit),existing=one(byAttr(c.view.element,'data-parameter-id',link.duration_helper_parameter_id));
      assert.equal(existing.getAttribute('data-parameter-status'),configured===null?'fehlt':'konfiguriert');
      if(configured!==null)assert.match(existing.textContent,new RegExp('Deklarierter Wert'+configured));
      const helper=c.attachment.helpers.find(h=>h.helper_id===cid);
      assert.strictEqual(helper.configured_binding,c.input.parameterProjection.bindings.find(b=>b.helper_id===cid));
      assert.strictEqual(helper.report,c.z.members.find(m=>m.id===helper.member_id));
      for(const l of c.attachment.links){
        const rb=c.input.parameterProjection.bindings.find(b=>b.rule_id===l.rule_id);
        assert.strictEqual(l.configured_reference,rb.parameters.find(p=>p.parameter_id===l.reference_parameter_id));
      }
      const s=show(c),b=valueFields(row(s,cid));
      assert.deepEqual(b,{own_unit:ownUnit,min:'-0',max:'10'});
      assert.deepEqual(valueFields(row(s,tid)),{timer_state:'idle',reported_duration:'00:03:00'});
      assert.ok(!s.textContent.includes('Deklarierter Wert')&&!s.textContent.includes('Deklarierte Einheit')&&
        !s.textContent.includes('Konfigurierte Timeout-Dauer')&&!s.textContent.includes('Vorhandener Timer-Statushelfer'));
      assert.equal(byAttr(s,'data-parameter-id',link.duration_helper_parameter_id).length,0);
      assert.ok(!Object.hasOwn(b,'reported_value')&&!Object.hasOwn(b,'step'));
      n++;
    }
    assert.equal(n,12);console.log('actual configuration/report/own-unit variants',n);
  });
  test('actual idle default duration, active/paused raw remaining and intentionally impossible idle raw remaining are explicitly native attribute labels, never a calculated countdown',()=>{
    const cases=[
      {state:'idle',duration:'00:03:00',remaining:null},
      {state:'active',duration:'00:05:00',remaining:'00:01:20'},
      {state:'paused',duration:'00:05:00',remaining:'00:01:20'},
      {state:'idle',duration:'00:03:00',remaining:'00:01:20'}, // intentionally impossible synthetic idle remaining declaration, not a real timer report
      {state:'unknown',duration:null,remaining:'literal raw'},
      {state:'unavailable',duration:'literal',remaining:null},
    ];
    for(const x of cases){
      const f=copy(),r=rec(f,tid);r.entity.state=x.state;r.entity.attributes={finishes_at:'fictive-not-rendered-deadline',
        ...(x.duration===null?{}:{duration:x.duration}),...(x.remaining===null?{}:{remaining:x.remaining})};
      const c=context(f),s=show(c),t=fields(row(s,tid));
      assert.deepEqual(t.timer_state,{label:'Gemeldeter Timerzustand',value:x.state});
      if(x.duration===null)assert.ok(!Object.hasOwn(t,'reported_duration'));else
        assert.deepEqual(t.reported_duration,{label:'Gemeldete Dauer (Timer-Attribut)',value:x.duration});
      if(x.remaining===null)assert.ok(!Object.hasOwn(t,'reported_remaining'));else
        assert.deepEqual(t.reported_remaining,{label:'Gemeldete Restdauer (Timer-Attribut)',value:x.remaining});
      assert.ok(s.textContent.includes('keine berechnete Restzeit'));
      assert.ok(!s.textContent.includes('fictive-not-rendered-deadline'));
      for(const key of Object.keys(t))assert.ok(['timer_state','reported_duration','reported_remaining'].includes(key));
    }
    console.log('actual raw timer-attribute semantic cases',cases.length);
  });
  test('shared presence or another known module role already reporting same actual timer State suppresses duplicate; extra attrs remain raw',()=>{
    let n=0;
    for(const role of ['presence','light'])for(const state of ['on','off','unknown']){
      const f=copy(),t=rec(f,tid);t.entity.state=state;t.entity.attributes={duration:'declared raw duration'};
      f.zone_definition.assignments.find(a=>a.role===role).report_member_id=link.timer_member_id;
      const c=context(f),s=show(c),actualFields=valueFields(row(s,tid));
      const b=role==='presence'?c.z.presence:c.z.modules.find(m=>m.module_id==='example-light-module').roles.light;
      assert.equal(b.status,state==='unknown'?'unavailable':'known');
      assert.equal(c.calls.filter(x=>x.id===link.timer_member_id).length,state==='unknown'?0:1);
      assert.deepEqual(actualFields,{...(state==='unknown'?{timer_state:'unknown'}:{}),reported_duration:'declared raw duration'});
      n++;
    }
    assert.equal(n,6);console.log('actual shared-known-role report contrasts',n);
  });
  test('invalid/conflicting/missing raw bound declarations and native reports never allocate a redundant section',()=>{
    const boundsCases=[{unit:null,attrs:{min:0}},{unit:'s',attrs:{min:'0'}},{unit:'s',attrs:{min:8,max:2}},{unit:'s',attrs:{min:Infinity}},{unit:'s',attrs:{min:null,max:null,step:null}}];
    for(const x of boundsCases){
      const f=copy(),r=rec(f,cid),t=rec(f,tid);r.entity.attributes={unit_of_measurement:'min',...x.attrs};
      t.entity.state=null;t.entity.attributes={};
      const c=context(f,x.unit);show(c,c.attachment,c.input.scope,c.opts,true);
    }
    const c=context(),raw=c.input.nativeSnapshot;
    for(const bad of [
      null,{...raw,snapshot_id:'foreign-fictive-snapshot'},
      {...raw,records:[]},
      {...raw,records:raw.records.map(r=>({...r,snapshot_id:'old-fictive-snapshot'}))},
      {...raw,records:raw.records.map(r=>({...r,entity:{...r.entity,state:'different-fictive-state'}}))}
    ])show(c,project({...c.input,nativeSnapshot:bad}),c.input.scope,c.opts,true);
    console.log('actual no-data/conflicting-raw neutral cases',boundsCases.length+5);
  });
  test('independently rebuilt same-scope objects, foreign actual report, malformed typed scope and impossible bound values are neutral before allocation',()=>{
    const a=context(),b=context(),comp=a.attachment,h=comp.helpers.find(x=>x.helper_id===cid),t=comp.helpers.find(x=>x.helper_id===tid);
    assert.deepEqual(a.input.scope,b.input.scope);
    assert.notStrictEqual(a.input.parameterProjection,b.input.parameterProjection);
    const replace=(target,edit)=>({...comp,helpers:comp.helpers.map(x=>x===target?{...x,...edit}:x)});
    const invalid=[
      [comp,a.input.scope,b.opts],
      [comp,a.input.scope,{zoneProjection:a.z,parameterProjection:b.input.parameterProjection}],
      [comp,a.input.scope,{zoneProjection:b.z,parameterProjection:a.input.parameterProjection}],
      [replace(t,{report:h.report}),a.input.scope,a.opts],
      [replace(t,{configured_binding:h.configured_binding}),a.input.scope,a.opts],
      [comp,{...a.input.scope,revision:0},a.opts],
      [comp,{...a.input.scope,module_id:'not-current-module'},a.opts],
      [replace(t,{native_metadata:{...t.native_metadata,reported_duration:{status:'supplied',value:' '}}}),a.input.scope,a.opts],
      [{...comp,links:[...comp.links,{...comp.links[0]}]},a.input.scope,a.opts],
      [replace(h,{own_unit:'s',native_metadata:{kind:'input_number',bounds:{status:'supplied',own_unit:'s',values:{min:8,max:1,step:0}}}}),a.input.scope,a.opts],
      [replace(h,{own_unit:'s',native_metadata:{kind:'input_number',bounds:{status:'supplied',own_unit:'s',values:{min:0,max:5,step:Infinity}}}}),a.input.scope,a.opts],
      [replace(t,{report:null,native_metadata:t.native_metadata,report_status:'not_supplied'}),a.input.scope,a.opts]
    ];
    for(const [x,s,o] of invalid)show(a,x,s,o,true);
    console.log('independent typed identity/metadata contradictions',invalid.length);
  });
}
