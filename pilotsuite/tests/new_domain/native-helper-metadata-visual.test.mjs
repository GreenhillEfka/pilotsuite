import test from 'node:test';
import assert from 'node:assert/strict';
class Element{
  constructor(doc,tagName){this.ownerDocument=doc;this.nodeType=1;this.tagName=tagName;this.className='';this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText=''}
  set textContent(v){assert.equal(typeof v,'string');this.ownText=v;this.children=[]}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('')}
  append(...nodes){for(const node of nodes){assert.equal(node.ownerDocument,this.ownerDocument);assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node)}}
  setAttribute(k,v){assert.equal(typeof v,'string');assert.ok(!k.startsWith('on'));this.attributes.set(k,v)}
  getAttribute(k){return this.attributes.get(k)??null}
  set innerHTML(_){throw Error('No markup assignment')}
  addEventListener(){throw Error('No actions')}
}
const inertDocument=()=>{const doc={created:[],createElement(tag){const n=new Element(doc,tag);doc.created.push(n);return n},
  querySelector(){throw Error('No global lookup')}};return doc};
const walk=n=>[n,...n.children.flatMap(walk)];
const attr=(n,k,v)=>walk(n).filter(x=>x.getAttribute(k)===v);
const one=a=>{assert.equal(a.length,1);return a[0]};
const fields=n=>Object.fromEntries(walk(n).filter(e=>e.getAttribute('data-helper-field')!==null).map(e=>[e.getAttribute('data-helper-field'),e.textContent]));
export function registerNativeHelperMetadataVisualTests(render,project,host,compose,fixture){
  const copy=()=>structuredClone(fixture),link=fixture.fixture_asserted_links.timer_start,scope=link.scope,cid=link.duration_helper_entity_id,tid=link.timer_entity_id;
  const raw=(f,id)=>f.native_snapshot.records.find(r=>r.entity.entity_id===id);
  const links=(own_unit=null)=>[
    {rule_id:link.rule_id,rule_revision:link.rule_revision,reference_parameter_id:link.duration_reference_parameter_id,helper_id:cid,helper_kind:'input_number',own_unit},
    {rule_id:link.rule_id,rule_revision:link.rule_revision,reference_parameter_id:link.target_reference_parameter_id,helper_id:tid,helper_kind:'timer',own_unit:null}
  ];
  function context(f=copy(),own_unit=null){
    const doc=inertDocument(),zone=host(f.zone_definition,f.native_snapshot),
      view=compose(doc,zone,{ruleInputs:f.ruleInputs,parameterInputs:f.parameterInputs},{stockSnapshotText:r=>'REPORT '+r.state});
    const module=view.moduleViews.find(m=>m.scope.module_id===scope.module_id);
    const input={scope:module.scope,zoneProjection:zone,membershipAliases:f.zone_definition.memberships,
      ruleProjection:module.ruleProjection,parameterProjection:module.parameterProjections.presence,
      references:links(own_unit),nativeSnapshot:f.native_snapshot};
    const companion=project(input),options={zoneProjection:zone,parameterProjection:input.parameterProjection};
    return {f,doc,view,zone,input,companion,options};
  }
  function show(c,companion=c.companion,s=c.input.scope,options=c.options){
    const before=c.view.element.textContent,children=c.view.element.children.slice(),data=structuredClone(companion);
    const result=render(c.doc,companion,s,options);
    assert.deepEqual(companion,data);assert.equal(c.view.element.textContent,before);assert.deepEqual(c.view.element.children,children);
    assert.equal(c.view.element.parentNode,null);
    if(result!==null){
      assert.equal(result.parentNode,null);assert.equal(result.ownerDocument,c.doc);
      assert.equal(result.getAttribute('data-zone-id'),s.zone_id);assert.equal(result.getAttribute('data-revision'),String(s.revision));
      assert.equal(result.getAttribute('data-revision-type'),typeof s.revision);assert.equal(result.getAttribute('data-snapshot-id'),s.snapshot_id);
      assert.equal(result.getAttribute('data-module-id'),s.module_id);
      assert.ok(walk(result).every(x=>!['a','button','input','form','script','iframe'].includes(x.tagName)&&x.getAttribute('href')===null));
    }
    return result;
  }
  function neutral(c,companion=c.companion,s=c.input.scope,options=c.options){
    const count=c.doc.created.length;assert.equal(show(c,companion,s,options),null);assert.equal(c.doc.created.length,count);
  }
  test('actual Host→W02→ComposerV4→Graph/Param+RendererV4 and actual helper metadata: no duplicate configured base or labels',()=>{
    const c=context(),before=c.view.element.textContent;
    const configured=one(attr(c.view.element,'data-parameter-id',link.duration_helper_parameter_id));
    assert.match(configured.textContent,/Deklarierter Wert5/);assert.match(configured.textContent,/Deklarierte Einheitmin/);
    assert.equal(before.includes('00:03:00'),false);assert.equal(before.includes('REPORT idle'),false);
    const section=show(c),timer=one(attr(section,'data-helper-id',tid));
    assert.equal(attr(section,'data-helper-id',cid).length,0);
    assert.deepEqual(fields(timer),{timer_state:'idle',reported_duration:'00:03:00'});
    assert.equal(section.textContent.includes('Konfigurierte Timeout-Dauer'),false);
    assert.equal(section.textContent.includes('Deklarierter Wert'),false);
    assert.equal(section.textContent.includes('Deklarierte Einheit'),false);
    assert.equal(section.textContent.includes('Vorhandener Timer-Statushelfer'),false);
    assert.equal(section.textContent.includes('00:03:00'),true);
    assert.equal(section.textContent.includes('Gemeldete Restdauer'),false);
    assert.equal(c.view.element.textContent,before);
  });
  test('explicit own-unit bounds only, independent reported unit/value, literal 0/-0 and missing fields (12 contrasts)',()=>{
    let n=0;for(const own of [null,'min','s'])for(const displayedUnit of ['s','min'])for(const step of [false,true]){
      const f=copy(),config=raw(f,cid),timer=raw(f,tid);
      config.entity.state='300';config.numeric=300;
      config.entity.attributes={unit_of_measurement:displayedUnit,min:-0,max:10,...(step?{step:0}:{})};
      timer.entity.state=null;timer.entity.attributes={};
      const c=context(f,own);
      if(own===null)neutral(c);else{
        const section=show(c),h=one(attr(section,'data-helper-id',cid));
        assert.deepEqual(fields(h),{own_unit:own,min:'-0',max:'10',...(step?{step:'0'}:{})});
        assert.equal(section.textContent.includes('300'),false);assert.equal(section.textContent.includes('Deklarierter Wert'),false);
        assert.equal(attr(section,'data-helper-id',tid).length,0);
      }n++;
    }assert.equal(n,12);
  });
  test('only actual supplied timer State and literal duration/remaining attrs, no implicit countdown (24 contrasts)',()=>{
    let n=0;for(const state of ['idle','active','paused','unknown','unavailable',null])for(const duration of [null,'00:03:00'])for(const remaining of [null,'<literal remaining>']){
      const f=copy(),r=raw(f,tid);r.entity.state=state;
      r.entity.attributes={...(duration===null?{}:{duration}),...(remaining===null?{}:{remaining})};
      const c=context(f);
      if(state===null&&duration===null&&remaining===null)neutral(c);
      else {
        const section=show(c),h=one(attr(section,'data-helper-id',tid));
        assert.deepEqual(fields(h),{...(state===null?{}:{timer_state:state}),...(duration===null?{}:{reported_duration:duration}),...(remaining===null?{}:{reported_remaining:remaining})});
        assert.equal(walk(section).some(e=>e.tagName==='literal'),false);
      }n++;
    }assert.equal(n,24);
  });
  test('if the exact report State is already rendered by an existing known role, omit duplicate State caption while retaining attrs',()=>{
    for(const duration of [null,'00:03:00']){
      // Fictitious typed report already used by an explicitly declared role.
      // No claim that a real HA timer normally emits this State.
      const f=copy(),timer=raw(f,tid);
      f.zone_definition.assignments.find(a=>a.module_id===null).report_member_id=link.timer_member_id;
      timer.entity.state='on';timer.entity.attributes=duration===null?{}:{duration};
      const c=context(f);assert.equal(c.zone.presence.status,'known');assert.ok(c.view.element.textContent.includes('REPORT on'));
      if(duration===null)neutral(c);else{
        const section=show(c),h=one(attr(section,'data-helper-id',tid));
        assert.deepEqual(fields(h),{reported_duration:duration});assert.equal(section.textContent.includes('Gemeldeter Timerzustand'),false);
      }
    }
  });
  test('missing/neutral companion, unbound/malformed native report and omitted metadata do not allocate another pane',()=>{
    const base=context();neutral(base,null);
    neutral(base,project({...base.input,nativeSnapshot:null}));
    const raw=structuredClone(base.input.nativeSnapshot);raw.snapshot_id='foreign';
    neutral(base,project({...base.input,nativeSnapshot:raw}));
    neutral(base,project({...base.input,references:[]}));
    const missing=copy(),t=rawFrom(missing);t.entity.state=null;t.entity.attributes={duration:0,remaining:null};
    const c=context(missing);neutral(c);
    function rawFrom(f){return f.native_snapshot.records.find(r=>r.entity.entity_id===tid)}
  });
  test('foreign typed scope, copied original objects, duplicate and contradictory companion records rejected before DOM (15)',()=>{
    const c=context(),a=c.companion,h=a.helpers.find(x=>x.helper_id===tid),config=a.helpers.find(x=>x.helper_id===cid);
    const replace=(target,edit)=>({...a,helpers:a.helpers.map(x=>x===target?{...x,...edit}:x)});
    for(const [value,s,options] of [
      [a,{...scope,revision:7},c.options],[a,{...scope,snapshot_id:'foreign'},c.options],
      [{...a,scope:{...scope,module_id:'foreign'}},scope,c.options],
      [{...a,module_role:'light'},scope,c.options],
      [a,scope,{...c.options,parameterProjection:{...c.options.parameterProjection,bindings:structuredClone(c.options.parameterProjection.bindings)}}],
      [a,scope,{...c.options,zoneProjection:{...c.zone,members:structuredClone(c.zone.members)}}],
      [replace(h,{configured_binding:{...h.configured_binding}}),scope,c.options],
      [replace(h,{report:{...h.report}}),scope,c.options],
      [replace(h,{report_status:'unknown'}),scope,c.options],
      [{...a,helpers:[...a.helpers,h]},scope,c.options],
      [{...a,links:[...a.links,a.links[0]]},scope,c.options],
      [{...a,links:a.links.map((x,i)=>i===0?{...x,configured_reference:{...x.configured_reference}}:x)},scope,c.options],
      [replace(h,{native_metadata:{...h.native_metadata,reported_remaining:{status:'supplied',value:null}}}),scope,c.options],
      [replace(config,{native_metadata:{kind:'input_number',bounds:{status:'supplied',own_unit:null,values:{min:0,max:5,step:1}}}}),scope,c.options],
      [replace(config,{native_metadata:{kind:'input_number',bounds:{status:'not_supplied',own_unit:null,values:{min:0,max:5,step:1}}}}),scope,c.options]
    ])neutral(c,value,s,options);
  });
  test('one native helper card for two explicitly supplied existing rule references, no extra configured row or state',()=>{
    const f=copy(),g=f.ruleInputs[0],p=f.parameterInputs[0],rid='automation.fictive_second_existing_rule',rv='second-explicit-revision';
    g.rules.push({...g.rules[0],rule_id:rid,rule_revision:rv,label:'Separate declared rule'});
    p.bindings.push({...p.bindings[0],rule_id:rid,rule_revision:rv,label:'Separate declared rule parameter'});
    raw(f,cid).entity.attributes.min=0;
    const c=context(f,'min'),input={...c.input,references:[...c.input.references,{...c.input.references[0],rule_id:rid,rule_revision:rv}]};
    const a=project(input),section=show(c,a);
    assert.equal(a.links.length,3);assert.equal(a.helpers.length,2);
    assert.equal(attr(section,'data-helper-id',cid).length,1);assert.equal(attr(section,'data-helper-id',tid).length,1);
    assert.deepEqual(fields(one(attr(section,'data-helper-id',cid))),{own_unit:'min',min:'0'});
  });
}
