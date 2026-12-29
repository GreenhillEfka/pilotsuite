import test from 'node:test';
import assert from 'node:assert/strict';
import {progressiveModuleAppShape} from './fixtures/module-progressive-historical-comparison.mjs';

export function registerIndependentAnchorApp({oldHost,host,oldCompose,compose,oldApp,app,resolve,render,inventory,fixture,computed,domTools}){
  const {inertDocument,withAttr,withClass,exactlyOne}=domTools;
  const P='binary_sensor.presence_group',L='light.reading',X='sensor.reading_lux';
  const baseScope={zone_id:fixture.definition.zone_id,revision:fixture.definition.revision,snapshot_id:fixture.snapshot.snapshot_id};
  const second={...baseScope,zone_id:'fictional-second-zone',revision:'second-revision'};
  const anchorId=scope=>scope.zone_id===baseScope.zone_id?'fictional-anchor-a':'fictional-anchor-b';
  const entityId=scope=>scope.zone_id===baseScope.zone_id?'binary_sensor.fictional_anchor_a':'binary_sensor.fictional_anchor_b';
  function zoneInput(scope,report,ordinaryState){
    const definition=structuredClone(fixture.definition),snapshot=structuredClone(fixture.snapshot);
    definition.zone_id=scope.zone_id;definition.revision=scope.revision;
    snapshot.records.find(r=>r.entity.entity_id===P).entity.state=ordinaryState;
    if(report==='null-alias')definition.presence_anchor_alias=null;
    else if(report!=='omit'){
      definition.presence_anchor_alias={member_id:anchorId(scope),entity_id:entityId(scope)};
      if(report==='null-record')snapshot.presence_anchor_record=null;
      else if(report!=='no-record')snapshot.presence_anchor_record={snapshot_id:scope.snapshot_id,
        entity:{entity_id:entityId(scope),state:report},source_id:'synthetic-explicit-anchor-source',reported_at:'2035-01-03T00:00:00Z'};
    }
    return {definition,snapshot};
  }
  const ms=(scope,module_id='lighting')=>({...scope,module_id});
  const ruleId=scope=>'automation.fictive_'+(scope.zone_id===baseScope.zone_id?'a':'b');
  function companions(scope,withW08){
    const m=ms(scope),rule_id=ruleId(scope),rule_revision=scope.zone_id===baseScope.zone_id?11:'r2';
    const graph={scope:m,rules:[{scope:m,rule_id,rule_revision,label:'Independent fictive rule',
      nodes:[{node_id:'declared-input',kind:'trigger',label:'Declared input',member_id:P},{node_id:'declared-output',kind:'action',label:'Declared output',member_id:L}],
      edges:[{edge_id:'declared-edge',from_node_id:'declared-input',to_node_id:'declared-output',label:null}]}],
      evidence:[{scope:m,rule_id,rule_revision,target_kind:'edge',target_id:'declared-edge',
        state:'historical_observed',evidence_id:'fictive-evidence-'+rule_id,run_id:'fictive-run-'+rule_id,observed_at:'2035-01-02T10:00:00Z',reason:null}],
      coverage:{scope:m,zustand:'unklar',gruende:['Separate supplied module assessment.']},proposals:[]};
    const param={scope:m,module_role:'light',bindings:[{scope:m,binding_kind:'rule',rule_id,rule_revision,label:'Existing Rule',
      parameters:[{parameter_id:'delay',label:'Configured duration',kind:'duration',required:true,unit:'s',value:0},
        {parameter_id:'enabled',label:'Configured boolean',kind:'boolean',required:false,value:false}]}]};
    const result={ruleInputs:[graph],parameterInputs:[param]};
    if(withW08)result.learningProjections=[{scope:ms(scope,'overview'),expectedProposalId:null,result:computed.alternate},
      {scope:m,expectedProposalId:computed.proposalId,result:computed.full}];
    return result;
  }
  const nativeRequest=scope=>{
    const rule_id=ruleId(scope),native_revision=scope.zone_id===baseScope.zone_id?11:'r2';
    const records=[{snapshot_id:scope.snapshot_id,kind:'automation',native_id:rule_id,native_revision,label:'Fictive declared automation',
      aliases:[],reported_state:'off',original_target:null,enabled:false},
      {snapshot_id:scope.snapshot_id,kind:'scene',native_id:'scene.synthetic_'+(scope.zone_id===baseScope.zone_id?'a':'b'),native_revision:null,
       label:'Fictive declared scene',aliases:[],reported_state:null,original_target:null,last_activation_at:null}];
    return {request_id:'inventory-'+scope.zone_id,scope,records,
      associations:records.map(row=>({scope,kind:row.kind,native_id:row.native_id})),
      rule_links:[{scope:ms(scope),native_id:rule_id,native_revision}]};
  };
  const time=1800000000000000;
  function historyRequest(scope){
    const context={scope:ms(scope),member_id:X,reference_id:'selected-lux',source_id:'fictive-independent-recorder',unit:'lx',time_basis:'unix_epoch_us'};
    const event=(sample_id,offset,value,status='recorded',unit='lx')=>({context,sample_id,timestamp_us:time+offset,status,value,unit});
    return {request_id:'history-'+scope.zone_id,context,window:{start_us:time,end_us:time+20},
      coverage:[{context,start_us:time,end_us:time+6,status:'covered'},{context,start_us:time+6,end_us:time+10,status:'unknown'},{context,start_us:time+10,end_us:time+20,status:'covered'}],
      samples:[event('a',0,0),event('b',4,3),event('c',8,null,'unknown',null),event('d',10,4)],carry_in:event('before',-1,2)};
  }
  function templateRequest(scope){
    const s=ms(scope,'overview');
    return {request_id:'template-'+scope.zone_id,scope:s,module_role:'light',
      coverage:{scope:s,module_role:'light',result:{zustand:'belegte Lücke',gruende:['Explicit supplied role assessment.']}}};
  }
  const appInput=(views,selected)=>({snapshot_id:baseScope.snapshot_id,zoneViews:views,
    historyRequests:[historyRequest(baseScope),historyRequest(second)],templateRequests:[templateRequest(baseScope),templateRequest(second)],
    nativeInventoryRequests:[nativeRequest(baseScope),nativeRequest(second)],styxSelection:{scope:ms(selected)}});
  function viewOf(fnHost,fnCompose,scope,anchor,ordinary,withW08){
    const input=zoneInput(scope,anchor,ordinary),p=fnHost(input.definition,input.snapshot),c=companions(scope,withW08),doc=inertDocument(),calls=[];
    const view=fnCompose(doc,p,c,{stockSnapshotText(member){
      assert.strictEqual(member,p.members.find(m=>m.id===member.id));
      calls.push(member);return 'Original '+member.id+' '+String(member.state);
    }});
    return {p,c,doc,calls,view,input};
  }
  function run(legacy,reportA,reportB,selected){
    const hf=legacy?oldHost:host,cf=legacy?oldCompose:compose,af=legacy?oldApp:app;
    const a=viewOf(hf,cf,baseScope,reportA,'off',true),b=viewOf(hf,cf,second,reportB,'on',false);
    const before=[a.doc.created.length,b.doc.created.length,a.calls.length,b.calls.length,a.view.element.textContent,b.view.element.textContent];
    const request=appInput([a.view,b.view],selected),out=af(request);
    assert.deepEqual([a.doc.created.length,b.doc.created.length,a.calls.length,b.calls.length,a.view.element.textContent,b.view.element.textContent],before);
    assert.strictEqual(out.zoneViews[0],a.view);assert.strictEqual(out.zoneViews[1],b.view);
    assert.strictEqual(a.view.projection,a.p);assert.strictEqual(b.view.projection,b.p);
    assert.strictEqual(a.view.moduleViews.find(m=>m.scope.module_id==='lighting').learningResult,computed.full);
    assert.strictEqual(a.view.moduleViews.find(m=>m.scope.module_id==='overview').learningResult,computed.alternate);
    for(const z of [a,b]){
      const module=z.view.moduleViews.find(m=>m.scope.module_id==='lighting');
      const ns=out.nativeInventories.entries.find(x=>x.scope.zone_id===z.p.zone_id).result;
      assert.strictEqual(ns.automations[0].rule_links[0].graphProjection,module.ruleProjection);
      assert.strictEqual(ns.automations[0].rule_links[0].rule,module.ruleProjection.rules[0]);
    }
    return {out,a,b,request,before};
  }
  function ordinaryOutputs(current,old){
    assert.deepEqual(current.out.historyProjections,old.out.historyProjections);
    assert.deepEqual(current.out.templateOffers,old.out.templateOffers);
    assert.deepEqual(current.out.nativeInventories,old.out.nativeInventories);
    assert.deepEqual(current.out.houseState.members,old.out.houseState.members);
    assert.deepEqual(current.a.calls,old.a.calls);assert.deepEqual(current.b.calls,old.b.calls);
    for(const h of current.out.historyProjections.entries){
      assert.deepEqual(h.result.points.map(p=>p.value),[0,3,4]);assert.equal(h.result.current_report.report.numeric,0);
    }
    for(const t of current.out.templateOffers.entries)assert.equal(t.status,'projected');
  }

  test('P1 exact two-zone old no-anchor App vs corrected current absent, same shared conflicting ordinary reports and actual W08/history/template/inventory',()=>{
    for(const selected of [baseScope,second]){
      const old=run(true,'omit','omit',selected),now=run(false,'omit','omit',selected);
      const actual=progressiveModuleAppShape(now.out),expected=progressiveModuleAppShape(old.out,true);
      assert.deepEqual(actual,expected);assert.equal(JSON.stringify(actual),JSON.stringify(expected));ordinaryOutputs(now,old);
      assert.equal(now.out.houseState.members.filter(x=>x.id===P).length,1);
      const shared=now.out.houseState.members.find(x=>x.id===P);
      assert.equal(shared.report.status,'conflicting_reports');assert.equal(shared.report.value,null);
    }
  });

  test('P2 actual distinct local native anchor states remain local while global ordinary conflict is neutral; selection exact across zones',()=>{
    const cases=[['on','off','reported','on','reported','off'],['unknown','no-record','unknown',null,'not_supplied',null],
      ['null-alias','unavailable','not_supplied',null,'unavailable',null]];
    for(const [a,b,as,av,bs,bv] of cases){
      for(const selected of [baseScope,second]){
        const old=run(true,'omit','omit',selected),now=run(false,a,b,selected);
        ordinaryOutputs(now,old);
        const shared=now.out.houseState.members.find(x=>x.id===P);
        assert.equal(shared.report.status,'conflicting_reports');assert.equal(shared.report.value,null);
        assert.ok(now.out.houseState.members.every(x=>![anchorId(baseScope),anchorId(second)].includes(x.id)));
        for(const [z,status,value] of [[now.a,as,av],[now.b,bs,bv]]){
          const h=now.out.houseState.zones.find(x=>x.zone_id===z.p.zone_id),prior=old.out.houseState.zones.find(x=>x.zone_id===z.p.zone_id);
          const {native_zone_occupancy,...rest}=h;assert.deepEqual(rest,prior);
          assert.equal(native_zone_occupancy.status,status);assert.equal(native_zone_occupancy.display_state,value);
          assert.equal(native_zone_occupancy.source,'native_anchor');
          assert.strictEqual(native_zone_occupancy.report,status==='reported'?z.p.presence_anchor_report.report:null);
          const row=exactlyOne(withClass(z.view.element,'ps-module-detail__native-zone-occupancy'));
          assert.equal(row.getAttribute('data-native-occupancy-status'),status);
          assert.ok(exactlyOne(withAttr(z.view.element,'data-role','presence')).children.includes(row));
          assert.ok(!z.calls.some(m=>m.id===anchorId(z.p)));
        }
        assert.equal(now.out.styxContext.status,'projected');
        const {zone_occupancy,...rest}=now.out.styxContext.result;
        assert.deepEqual(rest,old.out.styxContext.result);
        assert.deepEqual(zone_occupancy,{source:'native_anchor',status:selected===baseScope?as:bs,display_state:selected===baseScope?av:bv});
      }
    }
    console.log('P2 six actual two-zone App selections, local anchor separate from shared ordinary conflict');
  });

  test('P3 original C5 five canonical optional contradictions rejected at corrected shared gate and actual three initial consumers plus App; no original view changes',()=>{
    const now=run(false,'off','on',baseScope),p=now.a.p,v=now.a.view,a=p.presence_anchor_report;
    const invalid=[{numeric:0},{brightnessPct:150},{unit:' '},{source_id:7},{reported_at:''}];
    const native=now.request.nativeInventoryRequests[0],module=v.moduleViews.find(m=>m.scope.module_id==='lighting');
    const inv={zone_projection:p,scope:native.scope,records:native.records,associations:native.associations,
      rule_links:native.rule_links.map(x=>({...x,graphProjection:module.ruleProjection}))};
    const originalText=v.element.textContent,oldOther=now.b.view.element.textContent;
    for(const patch of invalid){
      const changed={...p,presence_anchor_report:{...a,report:{...a.report,...patch}}};
      assert.throws(()=>resolve(changed),TypeError);
      const d=inertDocument();let calls=0;
      assert.throws(()=>compose(d,changed,now.a.c,{stockSnapshotText(){calls++;return 'unexpected';}}),TypeError);
      assert.throws(()=>render(d,changed,{ruleProjections:v.ruleProjections,parameterProjections:v.parameterProjections,
        learningProjections:v.learningProjections,stockSnapshotText(){calls++;return 'unexpected';}}),TypeError);
      assert.equal(d.created.length,0);assert.equal(calls,0);
      assert.throws(()=>inventory({...inv,zone_projection:changed}),TypeError);
      assert.throws(()=>app({...now.request,zoneViews:[{...v,projection:changed},now.b.view]}),TypeError);
      assert.equal(v.element.textContent,originalText);assert.equal(now.b.view.element.textContent,oldOther);
      assert.strictEqual(v.projection,p);
    }
    console.log('P3 exact five former observed contradictions now refused at shared/Composer/Renderer/Inventory/App gates');
  });
}
