import test from 'node:test';
import assert from 'node:assert/strict';

export function registerIndependentAlias({vertical,host,prepare,prepareAliases,composeProjected,plan,fixture,computed}){
  const A='zone-reading-room', B='zone-other-room', SNAP='snapshot-17';
  const P='binary_sensor.presence_group', M='binary_sensor.motion', X='sensor.reading_lux',
    L='light.reading', AUX='sensor.other_lux';
  function context(zone=A,rev=7,options={}){
    const raw=fixture.inputFixture(zone,rev,options),{zoneSnapshot:z,...companions}=raw;
    const native=new Map(z.memberships.map((m,i)=>[m.id,`fixture.entity_${zone===A?'a':'b'}_${i}`]));
    const rows=z.members.map(m=>{
      const row={id:native.get(m.id),name:'Same visible name',state:m.state};
      for(const field of ['numeric','unit','brightnessPct'])if(Object.hasOwn(m,field))row[field]=m[field];
      return row;
    });
    const row=(id)=>rows.find(r=>r.id===native.get(id));
    const anchor='fixture.anchor-'+zone,tag='explicit-tag-'+zone;
    const selected={id:anchor,tag,name:'Selected zone',presence:'on',members:rows};
    const input={stock_projection:{status:'current',zones:[selected],
      selected:{anchor,tag,member:null}},
      scope:{anchor,tag,zone_id:zone,revision:rev,snapshot_id:z.snapshot_id},
      member_aliases:z.memberships.map(m=>({member_id:m.id,entity_id:native.get(m.id),basis:['direct']})),
      module_ids:z.modules.map(m=>m.module_id),
      assignments:z.assignments.map(({zone_id,revision,...assignment})=>assignment)
    };
    return {raw,companions,input,selected,row,native};
  }
  function invocation(c,changes={}){
    const doc=fixture.documentFixture(),old=doc.createElement('section'),prior=doc.createElement('p');
    prior.textContent='Earlier active pane';old.append(prior);
    const before={created:doc.created.length,appended:doc.appendCalls.length};
    const original=new Set(c.selected.members),calls=[],plans=[];
    const input={stockInput:c.input,companions:c.companions,
      layout:{surface:'zone',slot_id:'hero'},...changes};
    const options={stockSnapshotText(member){
      assert.ok(original.has(member));calls.push(member);return `exact report ${member.id}: ${String(member.state)}`;
    },plan(surface,declarations){plans.push([surface,declarations]);return plan(surface,declarations);}};
    return {doc,old,prior,before,calls,plans,input,options,run:()=>vertical(doc,input,options)};
  }
  function oldUnchanged(v){
    assert.deepEqual(v.old.children,[v.prior]);assert.strictEqual(v.prior.parentNode,v.old);
    assert.equal(v.prior.textContent,'Earlier active pane');assert.strictEqual(v.old.parentNode,null);
  }
  function noWork(v){
    oldUnchanged(v);assert.equal(v.doc.created.length,v.before.created);
    assert.equal(v.doc.appendCalls.length,v.before.appended);assert.deepEqual(v.calls,[]);assert.deepEqual(v.plans,[]);
  }
  function check(v,out,ids,deviceStatus,coverage='selected_zone_only'){
    oldUnchanged(v);assert.equal(out.status,'assembled');assert.equal(out.reason,null);
    assert.equal(out.coverage,coverage);assert.ok(Object.isFrozen(out));
    if(deviceStatus===undefined)assert.equal(Object.hasOwn(out,'device_content_status'),false);
    else assert.equal(out.device_content_status,deviceStatus);
    const view=out.appView.zoneViews.find(x=>x.projection.zone_id===(v.input.stockInput?.scope??v.input.scopeAliasInput.preparation.scope).zone_id);
    const p=out.assembly.preview.placements;
    assert.deepEqual(p.map(x=>x.id),ids);
    assert.strictEqual(out.assembly.preview.view,view);
    assert.strictEqual(out.assembly.element.parentNode,null);
    assert.strictEqual(out.assembly.element.ownerDocument,v.doc);
    assert.deepEqual(out.assembly.element.children,p.map(x=>x.content));
    assert.equal(out.assembly.element.children.filter(x=>x===view.element).length,1);
    assert.strictEqual(view.element.parentNode,out.assembly.element);
    assert.strictEqual(p.find(x=>x.id===v.input.layout.slot_id).content,view.element);
    assert.equal(v.plans.length,1);
    assert.equal(v.plans[0][1].length,ids.length);
    assert.strictEqual(v.plans[0][1].find(x=>x.role===v.input.layout.slot_id).content,view.element);
    assert.deepEqual(v.doc.appendCalls.at(-1),{parent:out.assembly.element,nodes:out.assembly.element.children});
    const device=p.find(x=>x.id==='devices')?.content;
    if(deviceStatus==='included'){
      assert.ok(device);assert.notStrictEqual(device,view.element);
      assert.strictEqual(device.parentNode,out.assembly.element);
      assert.strictEqual(v.plans[0][1].find(x=>x.role==='devices').content,device);
      assert.equal(device.getAttribute('data-inventory-status'),'supplied');
      assert.equal(walk(out.assembly.element).filter(x=>x.getAttribute('data-inventory-status')==='supplied').length,1);
      assert.ok(walk(device).every(el=>!['a','button','input'].includes(el.tagName)));
    }else{
      assert.equal(device,undefined);
      assert.equal(walk(out.assembly.element).filter(x=>x.getAttribute('data-inventory-status')!==null).length,0);
    }
    return {view,device};
  }
  const walk=node=>[node,...node.children.flatMap(walk)];
  const memberRows=section=>walk(section).filter(n=>n.getAttribute('data-member-id')!==null);
  const localRow=(section,id)=>memberRows(section).find(n=>n.getAttribute('data-member-id')===id);
  function metadata(c,member_id,extra={}){
    return {snapshot_id:c.input.scope.snapshot_id,member_id,entity_id:c.native.get(member_id),
      device_id:null,device_label:null,domain:null,device_class:null,label:null,aliases:[],original_target:null,...extra};
  }
  const get=(view,id)=>view.projection.members.find(m=>m.id===id);
  const mod=(view,id='lighting')=>view.projection.modules.find(m=>m.module_id===id);
  const mv=(view,id='lighting')=>view.moduleViews.find(m=>m.scope.module_id===id);
  function otherView(c){
    const prepared=prepare(c.input);
    assert.equal(prepared.status,'prepared');
    const p=host(prepared.definition,prepared.snapshot);
    const doc=fixture.documentFixture();
    return {view:composeProjected(doc,p,c.companions,{stockSnapshotText:m=>'Other '+m.id}),doc};
  }

  // Explicit fictional registry facts and caller aliases only; no actual registry or new selection logic.
  function aliasContext(zone=A,rev=7,options={}){
    const c=context(zone,rev,options),scope=c.input.scope;
    const stable=new Map(c.input.member_aliases.map((m,i)=>[m.member_id,(100+i).toString(16).padStart(32,'0')]));
    const anchorStable='000000000000000000000000000000ff',anchor={entity_id:scope.anchor,id:anchorStable,
      labels:[scope.tag,'other-explicit-label'],hidden_by:null,disabled_by:null};
    const labels=[{label_id:scope.tag,name:'Same label caption'}];
    const entities=[anchor,...c.input.member_aliases.map(m=>({entity_id:m.entity_id,id:stable.get(m.member_id),
      labels:[scope.tag],hidden_by:null,disabled_by:null}))];
    c.input.stock_projection.selected.member=c.row(P)??null;
    const input={stock_projection:c.input.stock_projection,stock_snapshot_id:scope.snapshot_id,scope:{...scope},
      registry:{snapshot_id:scope.snapshot_id,labels,entities},zone_mappings:[{zone_id:scope.zone_id,label_id:scope.tag}],
      alias_policy:{fallback:null,persisted:Array.from(stable,([member_id,registry_id])=>({member_id,registry_id}))}};
    return {c,input,stable,anchor,anchorStable,entities,labels};
  }
  function aliasCall(a,p,changes={},declarations={}){
    const v=invocation(a.c,changes);delete v.input.stockInput;
    v.input.scopeAliasInput={preparation:p,module_ids:declarations.module_ids??a.c.input.module_ids,
      assignments:declarations.assignments??a.c.input.assignments};
    return v;
  }
  function held(v,out,reason,asked=true){
    assert.equal(out.status,'hold');assert.equal(out.reason,reason);assert.equal(out.coverage,null);
    assert.equal(out.appView,null);assert.equal(out.assembly,null);assert.ok(Object.isFrozen(out));
    if(asked)assert.equal(out.device_content_status,null);
    else assert.equal(Object.hasOwn(out,'device_content_status'),false);
    noWork(v);
  }

  test('A1 actual external persisted alias input and manual current V4 are equivalent; exact W04/W08/original selected and optional devices refs',()=>{
    for(const [rev,slot,deviceStatus] of [[7,'light','included'],['7','announcements',undefined]]){
      const a=aliasContext(A,rev),c=a.c;
      if(rev===7)c.companions.learningProjections=[{scope:computed.moduleScope,expectedProposalId:computed.proposalId,result:computed.full}];
      // Reordering the ordinary native supplier and selected roster must not alter explicit IDs.
      a.entities.reverse();c.selected.members.reverse();
      const p=prepareAliases(a.input);
      assert.equal(p.status,'prepared');assert.strictEqual(p.stock_projection,c.input.stock_projection);
      assert.strictEqual(p.stock_zone,c.selected);assert.strictEqual(p.anchor_registry_row,a.anchor);assert.strictEqual(p.zone_label,a.labels[0]);
      for(const link of p.registry_member_links){
        assert.strictEqual(link.registry_row,a.entities.find(x=>x.entity_id===link.entity_id));
        assert.strictEqual(link.stock_member,c.selected.members.find(x=>x.id===link.entity_id));
      }
      const b=aliasContext(A,rev);b.c.companions=c.companions;
      const layout={surface:'settings',slot_id:slot},changes={layout,...(deviceStatus?{deviceContent:{}}:{})};
      const manual=invocation(b.c,changes),v=aliasCall(a,p,changes),priorResult=manual.run(),out=v.run();
      const ids=deviceStatus?['light','devices']:[slot];
      const x=check(manual,priorResult,ids,deviceStatus),y=check(v,out,ids,deviceStatus);
      assert.deepEqual(Object.keys(out),Object.keys(priorResult));
      assert.deepEqual(y.view.projection,x.view.projection);
      assert.deepEqual(y.view.ruleProjections,x.view.ruleProjections);
      assert.deepEqual(y.view.parameterProjections,x.view.parameterProjections);
      assert.equal(out.assembly.element.textContent,priorResult.assembly.element.textContent);
      assert.deepEqual(v.calls.map(m=>m.id),manual.calls.map(m=>m.id));
      for(const row of v.calls)assert.strictEqual(row,p.registry_member_links.find(l=>l.entity_id===row.id).stock_member);
      assert.equal(y.view.projection.memberships.length,5);assert.equal(y.view.projection.presence.report_member_id,P);
      assert.equal(get(y.view,P).state,'off');assert.equal(c.selected.presence,'on');
      assert.ok(!y.view.projection.memberships.some(m=>[a.anchor.entity_id,'registry:'+a.anchorStable].includes(m.id)));
      assert.ok(!v.calls.includes(a.anchor));
      if(rev===7)assert.strictEqual(mv(y.view).learningResult,computed.full);
      assert.strictEqual(p.anchor_registry_row,a.anchor);
    }
    console.log('A1 two typed revision/presence alias/manual contrasts, actual W08 and existing devices');
  });

  test('A2 actual registry alias fallback plus explicit retained member ID across native entity rename; roles remain independently supplied',()=>{
    const a=aliasContext(),c=a.c;
    a.input.alias_policy={fallback:'registry:<id>',persisted:[{registry_id:a.stable.get(L),member_id:L}]};
    const prior=prepareAliases(a.input);assert.equal(prior.status,'prepared');
    const oldEntity=c.native.get(L),newEntity='fixture.renamed_native_light';
    const raw=c.row(L);raw.id=newEntity;c.native.set(L,newEntity);
    const retainedRegistry=a.entities.find(r=>r.entity_id===oldEntity);retainedRegistry.entity_id=newEntity;
    c.input.member_aliases.find(m=>m.member_id===L).entity_id=newEntity;
    const p=prepareAliases(a.input);assert.equal(p.status,'prepared');
    assert.equal(p.member_aliases.find(m=>m.entity_id===newEntity).member_id,L);
    assert.strictEqual(p.registry_member_links.find(m=>m.member_id===L).stock_member,raw);
    assert.strictEqual(p.registry_member_links.find(m=>m.member_id===L).registry_row,retainedRegistry);
    // Explicit test caller declarations: preserve intended roles, not inferred from renamed labels.
    const expected=new Map(Array.from(a.stable,([member,id])=>[member,member===L?L:'registry:'+id]));
    const assignments=c.input.assignments.map(x=>({...x,member_ids:x.member_ids.map(id=>expected.get(id)),
      report_member_id:expected.get(x.report_member_id)}));
    c.companions={};const v=aliasCall(a,p,{layout:{surface:'settings',slot_id:'rules'},deviceContent:{}},{assignments});
    const out=v.run(),{view,device}=check(v,out,['devices','rules'],'included');
    assert.equal(view.projection.memberships.length,5);
    assert.equal(view.projection.presence.report_member_id,expected.get(P));
    assert.equal(get(view,expected.get(P)).state,'off');assert.equal(mod(view).roles.light.report_member_id,L);
    assert.equal(mod(view).roles.lux.report_member_id,expected.get(X));assert.equal(get(view,expected.get(X)).numeric,0);
    assert.deepEqual(new Set(memberRows(device).map(row=>row.getAttribute('data-member-id'))),new Set(expected.values()));
    assert.ok(!Array.from(expected.values()).includes('registry:'+a.anchorStable));
    assert.equal(v.calls.filter(row=>row===raw).length,3);assert.equal(v.calls.length,9);
    assert.equal(JSON.stringify(prior.member_aliases).includes(oldEntity),true);
  });

  test('A3 genuine external alias holds propagate unchanged with/without optional block; no Host/render/layout work',()=>{
    const cases=[
      ['DUPLICATE_STABLE_NATIVE_ID',a=>{a.entities[2].id=a.entities[1].id;}],
      ['DUPLICATE_ZONE_LABEL_DECLARATION',a=>{a.input.zone_mappings.push({...a.input.zone_mappings[0]});}],
      ['SNAPSHOT_TOKEN_MISMATCH',a=>{a.input.registry.snapshot_id='different-explicit-snapshot';}]
    ];
    for(const [reason,change] of cases){
      for(const asked of [false,true]){
        const a=aliasContext();change(a);
        const p=prepareAliases(a.input);assert.equal(p.status,'hold');assert.equal(p.reason,reason);
        const v=aliasCall(a,p,{layout:{surface:'settings',slot_id:'light'},...(asked?{deviceContent:{}}:{})});
        held(v,v.run(),reason,asked);
      }
    }
    console.log('A3 six actual producer holds in both optional request states');
  });

  test('A4 actual stale selected roster/reference after alias preparation cannot substitute another route or duplicate a member',()=>{
    const cases=[
      ['STOCK_SELECTED_MEMBER_MISMATCH',a=>{a.c.input.stock_projection.selected.member={...a.c.input.stock_projection.selected.member};}],
      ['STOCK_SELECTION_SCOPE_MISMATCH',a=>{a.c.input.stock_projection.selected.anchor='new-explicit-anchor';}],
      ['STOCK_SCOPE_ALIAS_LINK_MISMATCH',a=>{const c=a.c,old=c.row(X),replacement={...old};c.selected.members=c.selected.members.map(m=>m===old?replacement:m);} ]
    ];
    for(const [reason,change] of cases){
      const a=aliasContext(),p=prepareAliases(a.input);assert.equal(p.status,'prepared');change(a);
      const v=aliasCall(a,p,{layout:{surface:'settings',slot_id:'rules'},deviceContent:{}});
      held(v,v.run(),reason);
    }
    console.log('A4 three stale original selected/row relations held before formatter');
  });

  test('A5 same common formatter guard and optional device holds from alias path; no anchor role inferred',()=>{
    const layout={surface:'settings',slot_id:'light'};
    for(const [member,changed,expected] of [[L,150,'whole'],[M,150,'optional']]){
      const a=aliasContext();a.c.row(member).brightnessPct=changed;
      const p=prepareAliases(a.input);assert.equal(p.status,'prepared');
      const v=aliasCall(a,p,{layout,deviceContent:{}}),out=v.run();
      if(expected==='whole'){held(v,out,'STOCK_FORMATTER_REPORT_MISMATCH');}
      else{
        const {view}=check(v,out,['light'],'held');
        assert.equal(view.projection.presence.status,'known');assert.equal(get(view,P).state,'off');
        assert.ok(!v.calls.includes(a.c.row(M)));assert.equal(v.calls.length,4);
      }
    }
    const a=aliasContext(),p=prepareAliases(a.input),v=aliasCall(a,p,{layout,deviceContent:{}},{
      assignments:[{module_id:null,role:'presence',reference_id:'explicit-fictitious-anchor-only',member_ids:[],report_member_id:'registry:'+a.anchorStable}]
    });
    held(v,v.run(),'ASSIGNMENT_MEMBER_NOT_LOCAL');
  });
}
