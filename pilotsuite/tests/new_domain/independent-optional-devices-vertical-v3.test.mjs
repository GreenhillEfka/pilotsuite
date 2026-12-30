import test from 'node:test';
import assert from 'node:assert/strict';

export function registerIndependent({vertical,host,prepare,composeProjected,plan,fixture,computed}){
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
    const view=out.appView.zoneViews.find(x=>x.projection.zone_id===v.input.stockInput.scope.zone_id);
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

  test('J1 actual shared device ID index contains two distinct canonical local members, one selected pane, existing before/after slots and original W08 identity',()=>{
    for(const [slot,ids] of [['light',['light','devices']],['announcements',['devices','announcements']]]){
      const c=context(),w08=computed.full;
      c.companions.learningProjections=[{scope:computed.moduleScope,expectedProposalId:computed.proposalId,result:w08}];
      const same={device_id:'fictional-shared-device',device_label:'One explicit device',label:'Equal visible caption'};
      const rows=[metadata(c,L,{...same,domain:'light',aliases:['Fiktiver Alias']}),
        metadata(c,X,{...same,domain:'sensor',device_class:'illuminance',original_target:'explicit-local-target'})];
      const before=JSON.stringify(c.input),metaBefore=JSON.stringify(rows),learningBefore=JSON.stringify(w08);
      const v=invocation(c,{layout:{surface:'settings',slot_id:slot},deviceContent:{entity_metadata:rows}}),
        out=v.run(),{view,device}=check(v,out,ids,'included');
      assert.equal(out.appView.zoneViews.length,1);
      assert.strictEqual(view.projection.presence,mod(view).roles.presence);
      assert.strictEqual(view.projection.presence,mod(view,'overview').roles.presence);
      assert.strictEqual(mv(view).learningResult,w08);
      assert.strictEqual(view.learningProjections[0].result,w08);
      assert.strictEqual(mv(view).ruleProjection,view.ruleProjections[0]);
      const all=memberRows(device);
      assert.equal(all.length,5);assert.equal(new Set(all.map(n=>n.getAttribute('data-member-id'))).size,5);
      assert.notStrictEqual(localRow(device,L),localRow(device,X));
      assert.ok(localRow(device,L).textContent.includes(c.native.get(L)));
      assert.ok(localRow(device,X).textContent.includes(c.native.get(X)));
      const grouped=walk(device).filter(n=>n.className==='ps-device-inventory__device-group');
      assert.equal(grouped.length,1);
      assert.deepEqual(new Set(walk(grouped[0]).map(n=>n.getAttribute('data-member-ref')).filter(Boolean)),new Set([L,X]));
      assert.equal(walk(device).filter(n=>n.getAttribute('data-role')==='presence').length,1);
      assert.equal(localRow(device,X).getAttribute('data-report-status'),'supplied');
      assert.ok(localRow(device,X).textContent.includes('explicit-local-target'));
      assert.equal(v.calls.length,9);assert.equal(v.calls.filter(x=>x===c.row(L)).length,3);
      assert.equal(v.calls.filter(x=>x===c.row(X)).length,2);assert.equal(v.calls.filter(x=>x===c.row(P)).length,2);
      assert.equal(v.calls.filter(x=>x===c.row(M)).length,1);assert.equal(v.calls.filter(x=>x===c.row(AUX)).length,1);
      assert.equal(JSON.stringify(c.input),before);assert.equal(JSON.stringify(rows),metaBefore);
      assert.equal(JSON.stringify(w08),learningBefore);
    }
    console.log('J1 two genuine slot orders, one shared local device index and exact W08 result ref');
  });

  test('J2 local missing/unknown/unavailable member rows stay neutral, independent from same global supplied App report',()=>{
    const c=context(),b=context(B,'other-revision');
    delete c.row(X).state;c.row(M).state='unavailable';c.row(AUX).state='unknown';
    const {view:other,doc}=otherView(b),old=doc.createElement('article');
    old.append(other.element);const previous=other.element.textContent;
    const v=invocation(c,{layout:{surface:'settings',slot_id:'measurements'},
      deviceContent:{entity_metadata:[metadata(c,X,{domain:'sensor',device_class:'illuminance'})]},otherZoneViews:[other]});
    const out=v.run(),{view,device}=check(v,out,['devices','measurements'],'included','supplied_zone_subset');
    assert.equal(out.appView.zoneViews.length,2);assert.ok(out.appView.zoneViews.includes(other));
    assert.equal(get(view,X),undefined);assert.equal(mod(view).roles.lux.reason,'REPORT_NOT_SUPPLIED');
    const global=out.appView.houseState.members.find(r=>r.id===X);
    assert.equal(global.report.status,'consistent_supplied');assert.equal(global.report.value.numeric,0);
    assert.deepEqual(global.report.supplied_in_zone_ids,[B]);
    assert.equal(global.memberships.find(m=>m.zone_id===A).report_supplied,false);
    assert.equal(memberRows(device).length,5);
    for(const [id,status] of [[X,'not_supplied'],[M,'unavailable'],[AUX,'unknown']]){
      const row=localRow(device,id);
      assert.equal(row.getAttribute('data-report-status'),status);
      assert.ok(!walk(row).some(n=>n.className==='ps-device-inventory__report-value'));
      assert.ok(!v.calls.includes(c.row(id)));
    }
    assert.equal(v.calls.length,5);
    assert.strictEqual(other.element.parentNode,old);assert.deepEqual(old.children,[other.element]);
    assert.equal(other.element.textContent,previous);
  });

  test('J3 omitted request differs from explicit optional local metadata rejection; exact existing main view unchanged',()=>{
    const layout={surface:'settings',slot_id:'guide'};
    const base=context(),bv=invocation(base,{layout}),br=bv.run(),{view:baseline}=check(bv,br,['guide'],undefined);
    assert.equal(Object.keys(br).includes('device_content_status'),false);
    const cases=[
      c=>({entity_metadata:null}),
      c=>({entity_metadata:{}}),
      c=>({entity_metadata:[metadata(c,L,{device_id:'same',device_label:'First name'}),metadata(c,X,{device_id:'same',device_label:'Different name'})]}),
      c=>({entity_metadata:[metadata(c,L,{device_label:'Name without explicit device ID'})]})
    ];
    for(const make of cases){
      const c=context(),v=invocation(c,{layout,deviceContent:make(c)}),out=v.run(),{view}=check(v,out,['guide'],'held');
      assert.deepEqual(view.projection,baseline.projection);assert.deepEqual(view.ruleProjections,baseline.ruleProjections);
      assert.deepEqual(view.parameterProjections,baseline.parameterProjections);
      assert.equal(view.element.textContent,baseline.element.textContent);assert.equal(v.calls.length,bv.calls.length);
      assert.equal(v.doc.created.length,bv.doc.created.length);assert.equal(v.doc.appendCalls.length,bv.doc.appendCalls.length);
    }
    console.log('J3 four explicit invalid metadata cases held, no extra device DOM/format');
  });

  test('J4 device-only correspondence failure vs unavailable report and whole main-role HOLD remain different',()=>{
    const layout={surface:'settings',slot_id:'light'};
    for(const status of ['on','unavailable']){
      const c=context();c.row(M).state=status;c.row(M).brightnessPct=200;
      const v=invocation(c,{layout,deviceContent:{}}),out=v.run();
      const {view,device}=check(v,out,status==='on'?['light']:['light','devices'],status==='on'?'held':'included');
      assert.equal(view.projection.presence.status,'known');
      assert.equal(get(view,M).brightnessPct,null);assert.ok(!v.calls.includes(c.row(M)));
      if(device){
        assert.equal(localRow(device,M).getAttribute('data-report-status'),'unavailable');
        assert.equal(v.calls.length,8);
      }else assert.equal(v.calls.length,4);
    }
    const c=context();c.row(L).brightnessPct=150;
    const v=invocation(c,{layout,deviceContent:{}}),out=v.run();
    assert.equal(out.status,'hold');assert.equal(out.reason,'STOCK_FORMATTER_REPORT_MISMATCH');
    assert.equal(out.device_content_status,null);assert.equal(out.coverage,null);
    assert.equal(out.appView,null);assert.equal(out.assembly,null);noWork(v);
  });

  test('J5 explicit nonempty member roster without any observation is included with honest not-supplied rows, not optional held',()=>{
    const c=context();for(const m of c.selected.members)delete m.state;
    const v=invocation(c,{layout:{surface:'settings',slot_id:'announcements'},deviceContent:{entity_metadata:[]}});
    const out=v.run(),{view,device}=check(v,out,['devices','announcements'],'included');
    assert.equal(view.projection.members.length,0);assert.equal(view.projection.memberships.length,5);
    assert.equal(memberRows(device).length,5);
    assert.ok(memberRows(device).every(row=>row.getAttribute('data-report-status')==='not_supplied'));
    assert.equal(view.projection.presence.reason,'REPORT_NOT_SUPPLIED');
    assert.deepEqual(v.calls,[]);
  });

  test('J6 recognized devices slot cannot replace invalid caller-selected main slot; invalid App prevents optional work',()=>{
    const c=context(),v=invocation(c,{layout:{surface:'settings',slot_id:'not-existing'},deviceContent:{}});
    assert.throws(v.run,TypeError);oldUnchanged(v);
    assert.equal(v.plans.length,1);assert.deepEqual(v.plans[0][1].map(x=>x.role),['not-existing','devices']);
    assert.ok(v.plans[0][1].every(d=>d.content.parentNode===null));
    const a=context(),b=context(B,'separate-zone-revision',{rule_revision:'2'});
    const {view:other,doc}=otherView(b),old=doc.createElement('article');old.append(other.element);
    const prior=other.element.textContent,w=invocation(a,{layout:{surface:'settings',slot_id:'light'},deviceContent:{},otherZoneViews:[other]});
    assert.throws(w.run,TypeError);oldUnchanged(w);
    assert.equal(w.calls.length,4);assert.deepEqual(w.plans,[]);
    assert.strictEqual(other.element.parentNode,old);assert.equal(other.element.textContent,prior);
  });
}
