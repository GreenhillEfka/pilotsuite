/* W09 explicit document provenance; actual current shared modules and fictional supplied data only. */
import test from 'node:test';
import assert from 'node:assert/strict';

export function registerStyxDocumentReferenceTests({oldStyx,newStyx,host,ruleFlow,attachLearning,commonFixture,computed}){
  const clone=structuredClone;
  const scope={...computed.moduleScope};
  const reference=(overrides={})=>({document_id:'document-a',document_type:'manual',
    source_label:'Fiktives Handbuch',source_reference:'catalogue:fictional/manual A?revision=2',
    declared_validity:'declared_valid',...overrides});
  const request=(references,overrides={})=>({scope:{...scope},references,...overrides});
  const id='fictive-rule', rule_revision='revision-A';
  const ref={scope,rule_id:id,rule_revision};
  const graph=ruleFlow({scope,rules:[{...ref,label:'Fiktiver Lichtpfad',
    nodes:[{node_id:'trigger',kind:'trigger',label:'Bewegung',member_id:'binary_sensor.motion'},
      {node_id:'action',kind:'action',label:'Licht',member_id:'light.reading'}],
    edges:[{edge_id:'trigger-action',from_node_id:'trigger',to_node_id:'action',label:null}]}],
    evidence:[{...ref,target_kind:'node',target_id:'trigger',state:'historical_observed',
      evidence_id:'fictive-historical',run_id:'fictive-old-run',observed_at:'2030-01-01T10:00:00Z',reason:null},
      {...ref,target_kind:'edge',target_id:'trigger-action',state:'active_evidenced',
      evidence_id:'fictive-edge',run_id:'fictive-current-run',observed_at:'2030-01-02T10:00:00Z',reason:null}],
    coverage:{scope,zustand:'unklar',gruende:['Fiktive ausdrücklich deklarierte Prüfung']},proposals:[]});

  function context(anchor,ordinary,graphValue=graph,learningKey='full'){
    const definition=clone(commonFixture.definition),snapshot=clone(commonFixture.snapshot);
    const group=snapshot.records.findIndex(x=>x.entity.entity_id==='binary_sensor.presence_group');
    if(ordinary==='missing')snapshot.records.splice(group,1);
    else if(ordinary==='absent')definition.assignments=definition.assignments.filter(r=>r.role!=='presence');
    else snapshot.records[group].entity.state=ordinary;
    if(anchor!=='omitted'){
      const alias={member_id:'document-test-anchor',entity_id:'binary_sensor.document_test_anchor'};
      definition.presence_anchor_alias=anchor==='null'?null:alias;
      if(!['null','missing'].includes(anchor))snapshot.presence_anchor_record={snapshot_id:scope.snapshot_id,
        entity:{entity_id:alias.entity_id,state:anchor}};
    }
    const projection=host(definition,snapshot);
    const raw=learningKey===null?null:computed[learningKey];
    const learningResult=raw===null?null:attachLearning(projection,scope,learningKey==='full'?computed.proposalId:null,raw);
    const moduleView={scope:{...scope},ruleProjection:graphValue,learningResult};
    return {projection,moduleView};
  }
  const base=context('off','on');
  const legacy=ctx=>oldStyx(ctx.projection,ctx.moduleView);
  const updated=(ctx,input)=>newStyx(ctx.projection,ctx.moduleView,input);
  const withoutDoc=out=>Object.fromEntries(Object.entries(out).filter(([k])=>k!=='document_knowledge'));
  function sameNative(ctx,result){
    const old=legacy(ctx);
    assert.ok(old&&result);
    assert.deepEqual(withoutDoc(result),old);
    assert.equal(JSON.stringify(withoutDoc(result)),JSON.stringify(old));
  }
  function neutral(ctx,req,reason,status='unknown'){
    const out=updated(ctx,req);sameNative(ctx,out);
    assert.deepEqual({status:out.document_knowledge.status,reason:out.document_knowledge.reason,references:out.document_knowledge.references},
      {status,reason,references:[]});
    return out;
  }

  test('actual current Host/W02V4, GraphV3 and W08: omitted document argument is exact legacy serialization',()=>{
    let n=0;
    for(const a of ['omitted','null','missing','on','off','unknown','unavailable'])
      for(const o of ['on','off','unavailable','missing','absent']){
        const c=context(a,o);
        const old=legacy(c),next=newStyx(c.projection,c.moduleView),explicitUndefined=updated(c,undefined);
        assert.ok(old);
        assert.equal(JSON.stringify(next),JSON.stringify(old));
        assert.deepEqual(next,old);
        assert.equal(JSON.stringify(explicitUndefined),JSON.stringify(old));
        assert.ok(!Object.hasOwn(next,'document_knowledge'));
        n++;
      }
    assert.ok(base.moduleView.learningResult===computed.full);
    assert.equal(legacy(base).rule_flow.rules[0].edges[0].current,'active_evidenced');
    assert.equal(legacy(base).learning.feedback.choice,'not_helpful');
    assert.equal(legacy(base).zone_occupancy.display_state,'off');
    console.log('Legacy omission and explicit undefined: '+n+' genuine current role/anchor contexts, byte exact');
  });

  test('explicit document provenance stays a separate frozen literal metadata section',()=>{
    const docs=[
      reference({document_date:'2020-02-29',as_of:'2030-01-01T12:30:45.123456Z'}),
      reference({document_id:'light.reading',document_type:'observation guide',source_label:null,
        source_reference:'reference:fictional-light-guide',declared_validity:'unknown',document_date:null}),
      reference({document_id:'fictive-rule',source_label:'Nur ein Quellenname',source_reference:null,
        declared_validity:'declared_invalid'}),
    ];
    const req=request(docs),before=clone({projection:base.projection,moduleView:base.moduleView,req});
    const out=updated(base,req);sameNative(base,out);
    const d=out.document_knowledge;
    assert.equal(d.status,'provided');assert.equal(d.reason,'explicit_references');
    assert.deepEqual(d.references,docs);
    assert.ok(d.statement_limit.includes('keine Quellenprüfung')&&d.statement_limit.includes('kein aktueller Home-Assistant-Zustand'));
    assert.notStrictEqual(d.references,docs);
    for(let i=0;i<docs.length;i++){assert.notStrictEqual(d.references[i],docs[i]);assert.ok(Object.isFrozen(d.references[i]));}
    assert.ok(Object.isFrozen(out)&&Object.isFrozen(d)&&Object.isFrozen(d.references));
    assert.ok(!Object.isFrozen(req)&&!Object.isFrozen(req.references)&&!Object.isFrozen(docs[0]));
    assert.deepEqual({projection:base.projection,moduleView:base.moduleView,req},before);
    assert.strictEqual(base.moduleView.ruleProjection,graph);
    assert.strictEqual(base.moduleView.learningResult,computed.full);
    assert.equal(out.members.filter(x=>x.member_id==='light.reading').length,1);
    assert.ok(!out.members.some(x=>x.member_id==='document-a'));
    assert.equal(out.learning.feedback.choice,'not_helpful');
  });

  test('explicit null and empty are neutral, not omission or generated knowledge',()=>{
    const omitted=newStyx(base.projection,base.moduleView);
    assert.ok(!Object.hasOwn(omitted,'document_knowledge'));
    neutral(base,null,'explicit_not_provided','not_provided');
    neutral(base,request([]),'explicit_empty','empty');
  });

  test('declared validity is preserved independent of document date, source date or native states',()=>{
    let n=0;
    for(const validity of ['declared_valid','declared_invalid','unknown','conflict','unavailable'])
      for(const pair of [{},{document_date:null,as_of:null},{document_date:'1900-01-01',as_of:'2000-01-01'},
        {document_date:'2199-12-31',as_of:'2000-01-01T00:00:00Z'}])
        for(const a of ['on','off','unknown']){
          const ctx=context(a,'on');
          const row=reference({declared_validity:validity,...pair});
          const out=updated(ctx,request([row]));sameNative(ctx,out);
          assert.deepEqual(out.document_knowledge.references,[row]);
          n++;
        }
    for(const validity of ['unknown','conflict','unavailable']){
      const row=reference({declared_validity:validity,source_label:null,source_reference:null});
      const out=updated(base,request([row]));assert.deepEqual(out.document_knowledge.references,[row]);
      sameNative(base,out);n++;
    }
    console.log('Literal declared validity independent of dates/native occupancy: '+n+' contrasts');
  });

  test('only already normalized real calendar dates or UTC timestamps accepted, no invented dates',()=>{
    let n=0;
    for(const value of [null,'0001-01-01','1900-02-28','2000-02-29','2024-02-29',
        '2025-12-31T23:59:59Z','2025-01-01T00:00:00.1Z','2025-01-01T00:00:00.000001Z']){
      const row=reference({document_date:value,as_of:value});
      const out=updated(base,request([row]));sameNative(base,out);
      assert.deepEqual(out.document_knowledge.references,[row]);n++;
    }
    const row=reference(),out=updated(base,request([row]));
    assert.ok(!Object.hasOwn(out.document_knowledge.references[0],'document_date'));
    assert.ok(!Object.hasOwn(out.document_knowledge.references[0],'as_of'));
    const invalid=['','0000-01-01','2026-02-29','1900-02-29','2025-02-30','2025-00-01',
      '2025-13-01','2025-01-00','2025-04-31','2025-1-01',' 2025-01-01','2025-01-01\n',
      '2025-01-01T24:00:00Z','2025-01-01T12:60:00Z','2025-01-01T12:00:60Z',
      '2025-01-01T00:00:00+01:00','2025-01-01T00:00:00','2025-01-01T00:00:00.1234567Z',
      'not-a-date',20250101,true,{},undefined];
    for(const value of invalid)for(const key of ['document_date','as_of']){
      neutral(base,request([reference({[key]:value})]),'invalid_document_reference');n++;
    }
    console.log('Literal date acceptance or neutral rejection: '+n+' contrasts; no recency inference');
  });

  test('mismatched or non-exact document request scope remains optional neutral',()=>{
    const wrong=[{...scope,zone_id:'other-zone'},{...scope,revision:String(scope.revision)},
      {...scope,revision:scope.revision+1},{...scope,snapshot_id:'other-snapshot'},
      {...scope,module_id:'overview'},{...scope,extra:true},null,undefined,{}];
    for(const s of wrong)neutral(base,request([reference()],{scope:s}),'document_scope_mismatch');
  });

  test('duplicate document IDs never choose a winner, explicit declared conflict preserved',()=>{
    const a=reference(), b=reference({source_reference:'another:fictional/ref',declared_validity:'conflict'});
    for(const rows of [[a,a],[a,b],[b,a],[b,b],[reference({document_id:'other'}),a,b]]){
      neutral(base,request(rows),'duplicate_document_identity');
    }
    const malformed=reference({declared_validity:'unsupported'});
    for(const rows of [[a,b,malformed],[malformed,b,a],[a,malformed,b]])
      neutral(base,request(rows),'invalid_document_reference');
    const distinct=[b,reference({document_id:'different-document',declared_validity:'conflict'})];
    const out=updated(base,request(distinct));sameNative(base,out);
    assert.deepEqual(out.document_knowledge.references,distinct);
  });

  test('closed request and metadata records; no document body, inferred source or extra fields',()=>{
    const sparse=[];sparse[1]=reference();
    for(const bad of [{scope},{references:[reference()]},request([], {extra:true}),request(null),
      request('not-an-array'),request(sparse),true,[]])
      neutral(base,bad,'invalid_document_request');
    const missing=(key)=>Object.fromEntries(Object.entries(reference()).filter(([k])=>k!==key));
    const badRows=[null,[],true,{},...['document_id','document_type','source_label','source_reference','declared_validity'].map(missing),
      reference({document_id:' '}),
      reference({document_type:null}),
      reference({source_label:3}),
      reference({source_reference:[]}),
      reference({source_reference:' leading'}),
      reference({declared_validity:null}),
      reference({declared_validity:'verified'}),
      reference({source_label:null,source_reference:null}),
      reference({document_body:'Not a metadata field'}),
      reference({inferred_ha_state:'on'}),
      reference({document_date:'2025-02-29'}),
    ];
    for(const row of badRows)neutral(base,request([reference({document_id:'unaffected'}),row]),'invalid_document_reference');
  });

  test('document input cannot replace rejected base context, missing ordinary evidence or actual graph/learning',()=>{
    const good=request([reference()]);
    assert.equal(newStyx(base.projection,{...base.moduleView,scope:{...scope,revision:'foreign'}},good),null);
    assert.equal(newStyx({...base.projection,modules:[]},base.moduleView,good),null);
    const malformedAnchor={...base.projection,presence_anchor_report:{...base.projection.presence_anchor_report,
      report:{...base.projection.presence_anchor_report.report,numeric:0}}};
    assert.equal(newStyx(malformedAnchor,base.moduleView,good),null);
    for(const ctx of [context('missing','unavailable',null,null),context('on','absent',null,'full')]){
      const out=updated(ctx,good);sameNative(ctx,out);
      assert.equal(out.rule_flow,null);assert.equal(out.learning,null);
      assert.equal(out.document_knowledge.status,'provided');
    }
  });
}
