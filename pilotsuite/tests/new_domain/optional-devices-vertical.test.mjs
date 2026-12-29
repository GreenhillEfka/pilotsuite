import test from 'node:test';
import assert from 'node:assert/strict';

export function registerOptionalDevicesVerticalTests({v2,v3,fixture,plan}){
  const A='zone-reading-room',SNAP='snapshot-17',REV=7;
  const X='sensor.reading_lux',P='binary_sensor.presence_group',M='binary_sensor.motion',L='light.reading',AUX='sensor.other_lux';
  const aliases=new Map([[X,'sensor.synthetic_lux'],[P,'binary_sensor.synthetic_report'],[M,'binary_sensor.synthetic_motion'],[L,'light.synthetic_light'],[AUX,'sensor.synthetic_other']]);
  function build(){
    const {zoneSnapshot,...companions}=fixture.inputFixture(A,REV);
    const members=zoneSnapshot.members.map(m=>{
      const row={id:aliases.get(m.id),name:'Fiktive Anzeige',state:m.state};
      for(const field of ['numeric','unit','brightnessPct'])if(Object.hasOwn(m,field))row[field]=m[field];
      return row;
    });
    const anchor='binary_sensor.synthetic_anchor',tag='synthetic-tag',zone={id:anchor,tag,name:'Fiktive Zone',members};
    const stockInput={stock_projection:{status:'current',zones:[zone],selected:{anchor,tag}},
      scope:{anchor,tag,zone_id:A,revision:REV,snapshot_id:SNAP},
      member_aliases:zoneSnapshot.memberships.map(m=>({member_id:m.id,entity_id:aliases.get(m.id),basis:['direct']})),
      module_ids:zoneSnapshot.modules.map(m=>m.module_id),
      assignments:zoneSnapshot.assignments.map(({zone_id,revision,...assignment})=>assignment)};
    const doc=fixture.documentFixture(),old=doc.createElement('section'),existing=doc.createElement('p');
    existing.textContent='Bisherige Ansicht';old.append(existing);
    return {doc,old,existing,stockInput,companions,members,zone};
  }
  const member=(ctx,id)=>ctx.members.find(row=>row.id===aliases.get(id));
  const meta=(member_id,extra={})=>({snapshot_id:SNAP,member_id,entity_id:aliases.get(member_id),device_id:null,device_label:null,
    domain:null,device_class:null,label:null,aliases:[],original_target:null,...extra});
  const metadata=[meta(L,{domain:'light',label:'Fiktive Leuchte',original_target:'literale-originalreferenz'}),
    meta(X,{domain:'sensor',device_class:'illuminance',device_id:'fiktives-geraet',device_label:'Fiktiver Sensor'})];
  const walk=node=>[node,...node.children.flatMap(walk)];
  const counters=ctx=>[ctx.doc.created.length,ctx.doc.appendCalls.length];
  const oldUntouched=ctx=>{assert.equal(ctx.old.parentNode,null);assert.deepEqual(ctx.old.children,[ctx.existing]);assert.strictEqual(ctx.existing.parentNode,ctx.old);assert.equal(ctx.existing.textContent,'Bisherige Ansicht');};
  function invocation(ctx,{fn=v3,layout={surface:'settings',slot_id:'hero'},deviceContent,otherZoneViews}={}){
    const calls=[],plans=[];
    const input={stockInput:ctx.stockInput,companions:ctx.companions,layout,...(deviceContent===undefined?{}:{deviceContent}),
      ...(otherZoneViews===undefined?{}:{otherZoneViews})};
    const options={
      stockSnapshotText(row){assert.ok(ctx.members.includes(row));calls.push(row);return 'Original '+row.id+' '+String(row.state);},
      plan(surface,declarations){plans.push({surface,declarations});return plan(surface,declarations);}
    };
    return {calls,plans,input,options,run:()=>fn(ctx.doc,input,options)};
  }
  function check(result,call,ctx){
    assert.equal(result.status,'assembled');assert.equal(result.reason,null);
    assert.equal(call.plans.length,1);assert.equal(result.assembly.element.parentNode,null);
    const selected=result.appView.zoneViews[0];
    assert.strictEqual(result.assembly.preview.view,selected);
    assert.strictEqual(selected.element.parentNode,result.assembly.element);
    assert.strictEqual(result.assembly.element.ownerDocument,ctx.doc);
    assert.deepEqual(result.assembly.element.children,result.assembly.preview.placements.filter(p=>p.kind==='content').map(p=>p.content));
    assert.deepEqual(ctx.doc.appendCalls.at(-1),{parent:result.assembly.element,nodes:result.assembly.element.children});
    assert.strictEqual(result.assembly.preview.placements.find(p=>p.id===call.input.layout.slot_id).content,selected.element);
    assert.equal(result.assembly.element.children.filter(x=>x===selected.element).length,1);
    oldUntouched(ctx);
    return selected;
  }

  test('D1 absent optional block preserves exact prior V2 result fields and ordinary current content, no device projection/render',()=>{
    for(const layout of [{surface:'zone',slot_id:'settings'},{surface:'settings',slot_id:'hero'}]){
      const a=build(),b=build(),before=invocation(a,{fn:v2,layout}),after=invocation(b,{layout});
      const previous=before.run(),current=after.run();
      check(previous,before,a);check(current,after,b);
      assert.deepEqual(Object.keys(current),Object.keys(previous));
      assert.ok(!Object.hasOwn(current,'device_content_status'));
      assert.deepEqual(current.appView.zoneViews[0].projection,previous.appView.zoneViews[0].projection);
      assert.deepEqual(current.appView.zoneViews[0].ruleProjections,previous.appView.zoneViews[0].ruleProjections);
      assert.deepEqual(current.appView.zoneViews[0].parameterProjections,previous.appView.zoneViews[0].parameterProjections);
      assert.equal(current.assembly.element.textContent,previous.assembly.element.textContent);
      assert.deepEqual(after.calls.map(r=>r.id),before.calls.map(r=>r.id));
      assert.equal(after.calls.length,4);assert.equal(after.plans[0].declarations.length,1);
      assert.equal(walk(current.assembly.element).filter(el=>el.getAttribute('data-inventory-status')==='supplied').length,0);
    }
  });

  test('D2 actual optional selected Devices once from same exact Stock/W02 path; existing native settings order selected hero before devices and original refs',()=>{
    const ctx=build(),before=JSON.stringify(ctx.stockInput),metaBefore=JSON.stringify(metadata);
    const call=invocation(ctx,{deviceContent:{entity_metadata:metadata}}),result=call.run(),selected=check(result,call,ctx);
    assert.equal(result.coverage,'selected_zone_only');assert.equal(result.device_content_status,'included');
    assert.equal(result.appView.zoneViews.length,1);
    const p=result.assembly.preview.placements;
    assert.deepEqual(p.map(x=>x.id),['hero','devices']);
    assert.strictEqual(p[0].content,selected.element);
    const device=p[1].content;assert.strictEqual(device.ownerDocument,ctx.doc);
    assert.equal(device.getAttribute('data-inventory-status'),'supplied');
    assert.equal(walk(result.assembly.element).filter(el=>el.getAttribute('data-inventory-status')==='supplied').length,1);
    const row=(id)=>walk(device).filter(e=>e.getAttribute('data-member-id')===id);
    assert.equal(walk(device).filter(e=>e.getAttribute('data-member-id')!==null).length,5);
    assert.equal(row(L).length,1);assert.match(row(L)[0].textContent,/Fiktive Leuchte/);
    assert.match(row(L)[0].textContent,/Original-Ziel \(nur Referenz\): literale-originalreferenz/);
    assert.equal(row(X)[0].getAttribute('data-report-status'),'supplied');
    assert.equal(row(P).length,1);
    assert.ok(walk(device).every(el=>!['a','button','input'].includes(el.tagName)));
    assert.equal(call.calls.length,9); // four original module report calls and five actual device rows
    for(const [id,count] of [[P,2],[L,3],[X,2],[M,1],[AUX,1]])
      assert.equal(call.calls.filter(row=>row===member(ctx,id)).length,count);
    assert.equal(JSON.stringify(ctx.stockInput),before);assert.equal(JSON.stringify(metadata),metaBefore);
    assert.equal(call.plans[0].declarations.length,2);
    assert.strictEqual(call.plans[0].declarations[1].content,device);
    assert.deepEqual(call.plans[0].declarations[1].scope,{zone_id:A,revision:REV,snapshot_id:SNAP});
    assert.ok(selected.projection.members.every(m=>m.source_id===null&&m.reported_at===null));
  });

  test('D3 native settings order devices precedes explicitly selected rules slot; same App with actual caller-supplied other zone kept untouched',()=>{
    const ctx=build(),prior=fixture.factory({native:false}),other=prior.zoneViews[1];
    const otherBefore=[other.element.parentNode,other.element.textContent,other.element.children.slice()];
    const call=invocation(ctx,{layout:{surface:'settings',slot_id:'rules'},deviceContent:{},otherZoneViews:[other]});
    const result=call.run(),selected=check(result,call,ctx);
    assert.equal(result.coverage,'supplied_zone_subset');assert.equal(result.device_content_status,'included');
    assert.strictEqual(result.appView.zoneViews[1],other);assert.strictEqual(result.appView.zoneViews[0],selected);
    assert.deepEqual(result.assembly.preview.placements.map(p=>p.id),['devices','rules']);
    const [device,root]=result.assembly.element.children;assert.strictEqual(root,selected.element);
    assert.equal(device.getAttribute('data-inventory-status'),'supplied');assert.match(device.textContent,/Keine Zusatzmetadaten vorgelegt/);
    assert.equal(walk(device).filter(e=>e.getAttribute('data-member-id')!==null).length,5);
    assert.equal(call.calls.length,9);
    assert.deepEqual([other.element.parentNode,other.element.textContent,other.element.children],otherBefore);
  });

  test('D4 genuine explicit empty local roster yields actual empty devices section, not confused with optional HOLD',()=>{
    const ctx=build();ctx.members.length=0;ctx.stockInput.member_aliases=[];ctx.stockInput.assignments=[];
    ctx.stockInput.module_ids=[];ctx.companions={};
    const call=invocation(ctx,{deviceContent:{}}),result=call.run(),selected=check(result,call,ctx);
    assert.equal(result.device_content_status,'included');
    assert.deepEqual(selected.projection.memberships,[]);assert.deepEqual(selected.projection.members,[]);
    const device=result.assembly.preview.placements.find(p=>p.id==='devices').content;
    assert.equal(device.getAttribute('data-inventory-status'),'supplied');
    assert.match(device.textContent,/Keine lokalen Mitgliedseinträge vorgelegt/);
    assert.equal(walk(device).filter(el=>el.getAttribute('data-member-id')!==null).length,0);
    assert.deepEqual(call.calls,[]);
  });

  test('D5 optional companion null stays explicit held, selected content alone unchanged, no fallback devices or additional formatter',()=>{
    const cases=[
      {setup:()=>{},input:{entity_metadata:[meta(L,{snapshot_id:'foreign-snapshot'})]}},
      {setup:()=>{},input:{entity_metadata:[meta(L),meta(L)]}},
      {setup:()=>{},input:{entity_metadata:[meta(L,{entity_id:'foreign-entity'})]}},
      {setup:c=>{member(c,AUX).numeric=999;},input:{}}
    ];
    for(const {setup,input} of cases){
      const ctx=build();setup(ctx);
      const call=invocation(ctx,{deviceContent:input}),result=call.run();check(result,call,ctx);
      assert.equal(result.device_content_status,'held');assert.deepEqual(result.assembly.preview.placements.map(p=>p.id),['hero']);
      assert.equal(call.plans[0].declarations.length,1);assert.equal(call.calls.length,4);
      assert.ok(!call.calls.includes(member(ctx,AUX)));
      assert.equal(walk(result.assembly.element).filter(el=>el.getAttribute('data-inventory-status')!==null).length,0);
    }
    console.log('D5 neutral optional holds',cases.length);
  });

  test('D6 existing Stock and formatter-correspondence whole HOLD prevents optional work, no actual DOM or formatter or plan',()=>{
    for(const [mutate,reason] of [
      [c=>{c.stockInput.stock_projection.status='pending';},'STOCK_NOT_CURRENT'],
      [c=>{c.stockInput.member_aliases.pop();},'MEMBER_ALIAS_COVERAGE_INCOMPLETE'],
      [c=>{member(c,L).brightnessPct=150;},'STOCK_FORMATTER_REPORT_MISMATCH']
    ]){
      const ctx=build();mutate(ctx);const before=counters(ctx),call=invocation(ctx,{deviceContent:{entity_metadata:metadata}}),result=call.run();
      assert.equal(result.status,'hold');assert.equal(result.reason,reason);assert.equal(result.device_content_status,null);
      assert.equal(result.appView,null);assert.equal(result.assembly,null);assert.equal(result.coverage,null);
      assert.deepEqual(call.calls,[]);assert.deepEqual(call.plans,[]);assert.deepEqual(counters(ctx),before);oldUntouched(ctx);
    }
    console.log('D6 whole pre-work holds',3);
  });

  test('D7 explicit malformed request or conflicting/unavailable layout slot rejected, no inferred or duplicate devices slot',()=>{
    for(const [layout,deviceContent] of [
      [{surface:'zone',slot_id:'settings'},{}],
      [{surface:'settings',slot_id:'devices'},{}],
      [{surface:'settings',slot_id:'hero'},null],
      [{surface:'settings',slot_id:'hero'},{unknown:true}]
    ]){
      const ctx=build(),before=counters(ctx),call=invocation(ctx,{layout,deviceContent});
      assert.throws(call.run,TypeError);
      assert.deepEqual(counters(ctx),before);assert.deepEqual(call.calls,[]);assert.deepEqual(call.plans,[]);oldUntouched(ctx);
    }
    console.log('D7 explicit request rejects',4);
  });
}
