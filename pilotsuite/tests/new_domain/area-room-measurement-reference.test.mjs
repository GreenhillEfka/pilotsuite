import test from 'node:test';
import assert from 'node:assert/strict';
import {expectedProgressiveModuleTree} from './fixtures/module-progressive-historical-comparison.mjs';
import {legacyDeviceAppearance} from './fixtures/device-grouped-legacy-appearance.mjs';
import {assertHouseCompactAgainstHistorical} from './fixtures/house-compact-historical-comparison.mjs';

/* Ordinary synthetic Area declarations and the existing V11 pure component
 * chain. No HA access, registry reads, product host/mount or command. */
export function registerAreaRoomMeasurementTests({host,oldHost,project,resolve,compose,oldCompose,app,oldApp,
  overview,oldOverview,inventory,oldInventory,deviceVisual,history,oldHistory,nativeInventory,oldNativeInventory,
  fixture,vertical,oldVertical,plan,appendN3}){
  const A='zone-reading-room', B='zone-other-room', SNAP='snapshot-17';
  const nativeFields=['temperature_entity_id','humidity_entity_id'];
  const own=(x,k)=>Object.hasOwn(x,k),clone=structuredClone;
  const walk=n=>[n,...n.children.flatMap(walk)],cls=(n,k)=>walk(n).filter(row=>row.className===k);
  const elTree=n=>[n.tagName,n.className,n.ownText,Array.from(n.attributes.entries()),n.children.map(elTree)];
  const plainApp=x=>Object.fromEntries(Object.entries(x).filter(([k])=>k!=='zoneViews'));
  const scope=(p,module_id)=>({zone_id:p.zone_id,revision:p.revision,snapshot_id:p.snapshot_id,...(module_id===undefined?{}:{module_id})});
  const roomKey=(area,field)=>'ha-area:'+encodeURIComponent(area)+':'+field;
  const legacyArea=p=>Object.fromEntries(Object.entries(p).filter(([k])=>k!=='area_measurements'));
  const configured=(p,kind)=>resolve(p).bindings[kind];
  const tempId='sensor.fictional_room_reference_t',humId='sensor.fictional_room_reference_rh';
  const regT='000000000000000000000000000000a1',regRH='000000000000000000000000000000a2';
  const tempMember='registry:'+regT,humMember='fictitious-persisted-relative-humidity';
  function make({zone=A,mode='both',tempState='21.50',tempNumeric=21.5,tempUnit='°C',rhState='0',
    rhNumeric=0,rhUnit='%',temperatureReport=true,humidityReport=true}={}){
    const revision=zone===A?7:'other-definition-v1';
    const raw=fixture.inputFixture(zone,revision,{learning:zone===A,coverage:'belegte Lücke'});
    const {zoneSnapshot,...companions}=raw, area_id=zone===A?'fictional/area α':'fictional/other-area';
    const def={zone_id:zone,revision,memberships:zoneSnapshot.memberships.map(m=>({member_id:m.id,entity_id:m.id,basis:m.basis})),
      module_ids:zoneSnapshot.modules.map(m=>m.module_id),assignments:zoneSnapshot.assignments.map(({zone_id,revision,...assignment})=>assignment)};
    const snapshot={snapshot_id:SNAP,records:zoneSnapshot.members.map(m=>{
      const entity={entity_id:m.id,state:m.state};
      if(own(m,'unit'))entity.attributes={unit_of_measurement:m.unit};
      const row={snapshot_id:SNAP,entity};
      for(const field of ['numeric','brightnessPct','source_id','reported_at'])if(own(m,field))row[field]=m[field];
      return row;
    })};
    const temp={member:zone===A?tempMember:'fictitious-other-temp-member',entity:zone===A?tempId:'sensor.fictional_other_t',
      registry:zone===A?regT:'000000000000000000000000000000b1',kind:'temperature',state:tempState,numeric:tempNumeric,unit:tempUnit};
    const hum={member:zone===A?humMember:'fictitious-other-rh-member',entity:zone===A?humId:'sensor.fictional_other_rh',
      registry:zone===A?regRH:'000000000000000000000000000000b2',kind:'humidity',state:rhState,numeric:rhNumeric,unit:rhUnit};
    function addMember(ref,present){
      def.memberships.push({member_id:ref.member,entity_id:ref.entity,basis:['direct']});
      if(present)snapshot.records.push({snapshot_id:SNAP,entity:{entity_id:ref.entity,state:ref.state,attributes:{unit_of_measurement:ref.unit}},
        numeric:ref.numeric,source_id:'fictional-area-source',reported_at:'2030-01-01T10:00:00Z'});
    }
    addMember(temp,temperatureReport);addMember(hum,humidityReport);
    // Two individually admitted sources intentionally differ from the actual
    // Area reporter. The projection may not select or average these by name.
    const extraSources=[['source-a','sensor.fictional_source_a','20',20],['source-b','sensor.fictional_source_b','24',24]];
    for(const [member_id,entity_id,state,numeric] of extraSources){
      const suffix=zone===A?'a':'b';
      def.memberships.push({member_id:member_id+'-'+suffix,entity_id:entity_id+suffix,basis:['direct']});
      snapshot.records.push({snapshot_id:SNAP,entity:{entity_id:entity_id+suffix,state,attributes:{unit_of_measurement:'°C'}},numeric});
    }
    const meta=ref=>({snapshot_id:SNAP,member_id:ref.member,entity_id:ref.entity,registry_id:ref.registry,
      area_id,domain:'sensor',device_class:ref.kind});
    if(mode!=='legacy'){
      def.area_measurements={scope:scope({zone_id:zone,revision,snapshot_id:SNAP}),area_id};
      if(mode!=='missing')def.area_measurements.temperature_entity_id=temp.entity;
      if(mode==='both')def.area_measurements.humidity_entity_id=hum.entity;
      if(mode==='nullRH')def.area_measurements.humidity_entity_id=null;
      snapshot.area_measurement_reporter_metadata=[...(mode!=='missing'?[meta(temp)]:[]),...(mode==='both'?[meta(hum)]:[])];
    }
    const metadata=[temp,hum].map(ref=>({snapshot_id:SNAP,member_id:ref.member,entity_id:ref.entity,device_id:null,device_label:null,domain:'sensor',
      device_class:ref.kind,label:'Fiktiver vorhandener Report',aliases:[],original_target:null}));
    return {def,snapshot,companions,temp,hum,area_id,metadata};
  }
  function direct(ctx,which=compose,whichHost=host){
    const document=fixture.documentFixture(),projection=whichHost(ctx.def,ctx.snapshot);
    const calls=[];
    const view=which(document,projection,ctx.companions,{stockSnapshotText(member){
      calls.push(member);return member.numeric===null?String(member.state):String(member.state)+' '+member.unit;
    }});
    assert.strictEqual(view.projection,projection);return {document,view,calls};
  }
  function houseDoc(a,which=overview){
    return which(fixture.documentFixture(),a,{stockSnapshotText(m){return m.state===null?'Unbekannt':String(m.state)+(m.unit?' '+m.unit:'');}});
  }
  const metadataInput=(ctx,p)=>({zone_projection:p,scope:scope(p),membership_aliases:ctx.def.memberships,entity_metadata:ctx.metadata});
  const historyInput=(p,member_id,reference_id=null,unit='°C')=>{
    const context={scope:scope(p,'lighting'),member_id,reference_id,source_id:'fictional-area-source',unit,time_basis:'unix_epoch_us'},start=1800000000000000;
    return {zone:p,context,window:{start_us:start,end_us:start+20},
      coverage:[{context,start_us:start,end_us:start+10,status:'covered'},{context,start_us:start+10,end_us:start+20,status:'unknown'}],
      samples:[{context,sample_id:'first',timestamp_us:start,status:'recorded',value:20,unit},
        {context,sample_id:'last',timestamp_us:start+10,status:'recorded',value:21.5,unit}],carry_in:null};
  };
  function allNoOption(ctx){
    const old=direct(ctx,oldCompose,oldHost),next=direct(ctx);
    assert.deepEqual(next.view.projection,old.view.projection);
    assert.deepEqual(elTree(next.view.element),expectedProgressiveModuleTree(elTree(old.view.element),old.view));
    assert.deepEqual(next.view.moduleViews,old.view.moduleViews);
    assert.equal(resolve(next.view.projection),null);
    const a=oldApp({snapshot_id:SNAP,zoneViews:[old.view]}),b=app({snapshot_id:SNAP,zoneViews:[next.view]});
    assert.deepEqual(plainApp(a),plainApp(b));
    assertHouseCompactAgainstHistorical(houseDoc(b),houseDoc(a,oldOverview));
    assert.deepEqual(oldInventory(metadataInput(ctx,old.view.projection)),inventory(metadataInput(ctx,next.view.projection)));
    assert.deepEqual(oldHistory(historyInput(old.view.projection,ctx.temp.member)),history(historyInput(next.view.projection,ctx.temp.member)));
    const ni=p=>({zone_projection:p,scope:scope(p),records:[],associations:[],rule_links:[]});
    assert.deepEqual(oldNativeInventory(ni(old.view.projection)),nativeInventory(ni(next.view.projection)));
  }
  test('Area T1 legacy exact every ordinary consumer, plus current selected-pane omission unchanged',()=>{
    const ctx=make({mode:'legacy'});allNoOption(ctx);
    const rootScope={anchor:'binary_sensor.fictional_selected_anchor',tag:'fictitious-area-zone-tag',...scope(ctx.def)};
    rootScope.snapshot_id=SNAP;
    const members=ctx.def.memberships.map(alias=>{
      const record=ctx.snapshot.records.find(row=>row.entity.entity_id===alias.entity_id),stock={id:alias.entity_id,name:'Fiktives Mitglied'};
      if(record){stock.state=record.entity.state;
        if(own(record.entity.attributes??{},'unit_of_measurement'))stock.unit=record.entity.attributes.unit_of_measurement;
        for(const key of ['numeric','brightnessPct'])if(own(record,key))stock[key]=record[key];}
      return stock;
    });
    const aliases=ctx.def.memberships.map(m=>({...m,basis:['direct']}));
    const stock_zone={id:rootScope.anchor,tag:rootScope.tag,name:'Fiktive Zone',presence:'on',members};
    const stock_projection={status:'current',zones:[stock_zone],selected:{anchor:rootScope.anchor,tag:rootScope.tag}};
    const native_observations={scope:rootScope,records:ctx.snapshot.records.map(record=>({
      member_id:aliases.find(row=>row.entity_id===record.entity.entity_id).member_id,record}))};
    const input={stockInput:{scope:rootScope,stock_projection,member_aliases:aliases,module_ids:ctx.def.module_ids,
      assignments:ctx.def.assignments,native_observations},companions:ctx.companions,layout:{surface:'settings',slot_id:'hero'},
      deviceContent:{},appRequests:{templateRequests:[{request_id:'fictional-existing-n3',scope:scope({zone_id:A,revision:7,snapshot_id:SNAP},'overview'),
       module_role:'presence',coverage:{scope:scope({zone_id:A,revision:7,snapshot_id:SNAP},'overview'),module_role:'presence',
        result:{zustand:'belegte Lücke',gruende:['Fiktive ausdrückliche Deckung.']}}}]}};
    const call=fn=>fn(fixture.documentFixture(),input,{plan,stockSnapshotText(m){return 'Original '+m.state;}});
    const old=call(oldVertical),now=call(vertical);
    assert.equal(old.status,'assembled');assert.equal(now.status,'assembled');
    assert.deepEqual(elTree(legacyDeviceAppearance(now.assembly.element,old.assembly.element)),expectedProgressiveModuleTree(elTree(old.assembly.element),old.assembly.preview.view));
    assert.deepEqual(plainApp(now.appView),plainApp(old.appView));
    assert.equal(resolve(now.appView.zoneViews[0].projection),null);
  });
  test('Area T2 actual native Area refs, group is exact 21.50 not average, RH zero, null/missing no reference',()=>{
    const ctx=make(),p=host(ctx.def,ctx.snapshot),a=resolve(p);
    assert.strictEqual(a,p.area_measurements);
    const t=a.bindings.temperature,h=a.bindings.relative_humidity;
    assert.equal(t.configuration_status,'configured');assert.equal(t.report_status,'reported');
    assert.equal(t.reference_id,roomKey(ctx.area_id,'temperature_entity_id'));
    assert.equal(h.reference_id,roomKey(ctx.area_id,'humidity_entity_id'));
    assert.equal(h.configuration_status,'configured');assert.equal(h.report_status,'reported');
    const rt=p.references.find(row=>row.reference_id===t.reference_id);
    assert.deepEqual(rt.member_ids,[ctx.temp.member]);assert.equal(rt.report_member_id,ctx.temp.member);
    assert.equal(p.members.find(row=>row.id===ctx.temp.member).numeric,21.5);
    assert.equal(p.members.find(row=>row.id===ctx.hum.member).numeric,0);
    assert.equal(p.memberships.length,ctx.def.memberships.length);
    assert.equal(p.references.length,oldHost(make({mode:'legacy'}).def,make({mode:'legacy'}).snapshot).references.length+2);
    for(const mode of ['nullRH','missing']){
      const testCtx=make({mode}),view=direct(testCtx).view,out=resolve(view.projection);
      assert.equal(out.bindings.relative_humidity.configuration_status,mode==='nullRH'?'not_configured':'not_declared');
      assert.equal(out.bindings.relative_humidity.reference_id,null);
      assert.equal(out.bindings.relative_humidity.report_member_id,null);
      const old=oldHost(make({mode:'legacy'}).def,make({mode:'legacy'}).snapshot);
      assert.equal(view.projection.references.length,old.references.length+(mode==='nullRH'?1:0));
      assert.ok(view.element.textContent.includes(mode==='nullRH'?'Referenz nicht eingerichtet':'Referenz nicht mitgeliefert'));
    }
    const shaped={...ctx.def,area_measurements:{...ctx.def.area_measurements,temperature_reference_id:'explicit-fictive-room-reference'}};
    assert.equal(configured(host(shaped,ctx.snapshot),'temperature').reference_id,'explicit-fictive-room-reference');
  });
  test('Area T3 configured stays configured across absent/unknown/unavailable/signed-zero/invalid units and ranges',()=>{
    const cases=[
      [{temperatureReport:false},'not_supplied'],[{tempState:'unknown',tempNumeric:0},'unknown'],
      [{tempState:'unavailable',tempNumeric:0},'unavailable'],[{tempState:'-5',tempNumeric:-5},'reported'],
      [{tempState:'-0',tempNumeric:-0},'reported'],[{tempState:'72',tempNumeric:72,tempUnit:'°F'},'reported'],
      [{tempState:'-274',tempNumeric:-274},'invalid'],[{tempUnit:'%'},'invalid'],
      [{tempState:'1e-500',tempNumeric:0},'invalid'],[{tempState:'21.5',tempNumeric:22},'invalid']
    ];
    for(const [args,status] of cases){
      const ctx=make(args),{view}=direct(ctx),b=configured(view.projection,'temperature');
      assert.equal(b.configuration_status,'configured');assert.equal(b.report_status,status);
      assert.ok(b.reference_id);
      const row=cls(view.element,'ps-module-detail__area-reference').find(e=>e.getAttribute('data-area-measurement')==='temperature');
      assert.equal(row.getAttribute('data-configuration-status'),'configured');assert.equal(row.getAttribute('data-report-status'),status);
      if(status==='reported')assert.equal(cls(row,'ps-module-detail__area-value')[0].textContent,args.tempState+' '+(args.tempUnit??'°C'));
      else assert.ok(['Aktuell nicht verfügbar','Aktuell unbekannt','Meldung oder Einheit ungeeignet'].includes(cls(row,'ps-module-detail__area-value')[0].textContent));
    }
    for(const [rhState,rhNumeric,rhUnit,status] of [['0',0,'%','reported'],['100',100,'%','reported'],['101',101,'%','invalid'],
      ['-1',-1,'%','invalid'],['42',42,'°C','invalid'],['unavailable',0,'%','unavailable']]){
      const ctx=make({rhState,rhNumeric,rhUnit}),p=host(ctx.def,ctx.snapshot);
      assert.equal(configured(p,'relative_humidity').configuration_status,'configured');
      assert.equal(configured(p,'relative_humidity').report_status,status);
    }
  });
  test('Area T4 exact alias/entity/area/scope/class/registry; no key for unresolved, foreign or conflicting declarations; stable key changes reporter',()=>{
    const mutations=[
      x=>{x.def.area_measurements.scope.revision='wrong';},x=>{x.def.area_measurements.scope.snapshot_id='foreign';},
      x=>{x.def.area_measurements.scope.zone_id='foreign';},x=>{x.def.area_measurements.temperature_entity_id='sensor.not_a_member';},
      x=>{x.snapshot.area_measurement_reporter_metadata[0].area_id='wrong';},
      x=>{x.snapshot.area_measurement_reporter_metadata[0].snapshot_id='wrong';},
      x=>{x.snapshot.area_measurement_reporter_metadata[0].device_class='humidity';},
      x=>{x.snapshot.area_measurement_reporter_metadata[0].domain='light';},
      x=>{x.snapshot.area_measurement_reporter_metadata[0].registry_id='000000000000000000000000000000c1';},
      x=>{x.snapshot.area_measurement_reporter_metadata[0].member_id=x.hum.member;},
      x=>{x.snapshot.area_measurement_reporter_metadata.shift();},
      x=>{x.snapshot.area_measurement_reporter_metadata.push(clone(x.snapshot.area_measurement_reporter_metadata[0]));},
      x=>{x.def.area_measurements.temperature_reference_id='selected-lux';},
      x=>{x.def.area_measurements.temperature_reference_id='same';x.def.area_measurements.humidity_reference_id='same';},
    ];
    for(const mutate of mutations){
      const x=make();mutate(x);const p=host(x.def,x.snapshot),t=configured(p,'temperature');
      assert.equal(t.configuration_status,'unresolved');assert.equal(t.reference_id,null);assert.equal(t.report_member_id,null);
      assert.equal(t.report_status,'not_applicable');assert.ok(!p.references.some(row=>row.reference_id===roomKey(x.area_id,'temperature_entity_id')));
      const baseDef=clone(x.def),baseSnap=clone(x.snapshot);delete baseDef.area_measurements;delete baseSnap.area_measurement_reporter_metadata;
      const base=oldHost(baseDef,baseSnap);
      assert.deepEqual(p.members,base.members);assert.deepEqual(p.memberships,base.memberships);assert.deepEqual(p.modules,base.modules);assert.deepEqual(p.presence,base.presence);
    }
    const x=make(),old=host(x.def,x.snapshot),changed=clone(x);
    changed.def.revision=8;
    changed.def.area_measurements.scope.revision=8;
    const otherMember='source-a-a',otherEntity='sensor.fictional_source_aa';
    changed.def.area_measurements.temperature_entity_id=otherEntity;
    changed.snapshot.area_measurement_reporter_metadata[0]={snapshot_id:SNAP,member_id:otherMember,entity_id:otherEntity,
      registry_id:'000000000000000000000000000000f1',area_id:changed.area_id,domain:'sensor',device_class:'temperature'};
    const next=host(changed.def,changed.snapshot),before=configured(old,'temperature'),after=configured(next,'temperature');
    assert.equal(after.configuration_status,'configured');assert.equal(after.reference_id,before.reference_id);
    assert.notEqual(after.report_member_id,before.report_member_id);
    assert.equal(after.report_member_id,otherMember);
    assert.equal(next.members.find(row=>row.id===otherMember).numeric,20);
    const fake=clone(old);fake.area_measurements.bindings.temperature.reference_id='not-canonical';
    assert.throws(()=>resolve(fake),TypeError);
  });
  test('Area T5 actual direct composer/App/House/Device/History/native inventory and same N3/N4/W09 context, no selected provider',()=>{
    const a=make({mode:'nullRH'}),b=make({zone:B});
    const l=a.companions.parameterInputs.find(row=>row.module_role==='light'),rule=l.bindings[0];
    a.companions.parameterDraftInputs=[{scope:l.scope,module_role:'light',changes:[{scope:l.scope,module_role:'light',
      binding_kind:'rule',rule_id:rule.rule_id,rule_revision:rule.rule_revision,parameter_id:'delay',operation:'set',value:15}]}];
    const current=direct(a),other=direct(b),p=current.view.projection;
    const t=configured(p,'temperature');
    const req=scope(p,'overview'),h=historyInput(p,a.temp.member);
    const result=app({snapshot_id:SNAP,zoneViews:[current.view,other.view],historyRequests:[{request_id:'area-member-history',
      context:h.context,window:h.window,coverage:h.coverage,samples:h.samples,carry_in:h.carry_in}],
      templateRequests:[{request_id:'actual-fictive-n3',scope:req,module_role:'presence',
        coverage:{scope:req,module_role:'presence',result:{zustand:'belegte Lücke',gruende:['Ausdrücklich bereitgestellte Feststellung.']}}}],
      nativeInventoryRequests:[{request_id:'native-empty',scope:scope(p),records:[],associations:[],rule_links:[]}],
      styxSelection:{scope:scope(p,'lighting')},
      profile_selections:[{scope:scope(p),selection:null}]});
    assert.strictEqual(result.zoneViews[0],current.view);
    assert.strictEqual(result.houseState.zones.find(z=>z.zone_id===A).area_measurements,p.area_measurements);
    assert.equal(result.historyProjections.entries.length,1);assert.equal(result.historyProjections.entries[0].result.current_report.report.numeric,21.5);
    assert.ok(result.styxContext.result);assert.equal(result.nativeInventories.entries.length,1);
    assert.equal(appendN3(current.document,result,current.view),1);
    const root=current.view.element;
    assert.equal(cls(root,'ps-module-detail__area-measurements').length,1);
    assert.equal(cls(root,'ps-module-detail__area-reference').length,2);
    assert.equal(cls(root,'ps-module-detail__template-offer').length,1);
    assert.equal(cls(root,'ps-module-detail__parameter-draft').length,1);
    const tempRow=cls(root,'ps-module-detail__area-reference').find(e=>e.getAttribute('data-area-measurement')==='temperature');
    assert.equal(tempRow.getAttribute('data-reference-id'),t.reference_id);
    assert.equal(cls(tempRow,'ps-module-detail__area-value')[0].textContent,'21.50 °C');
    assert.ok(walk(tempRow).every(e=>!['button','input','select','form','a'].includes(e.tagName.toLowerCase())));
    const rendered=houseDoc(result);
    const aCard=cls(rendered,'ps-house-overview__zone').find(row=>row.getAttribute('data-zone-id')===A);
    assert.equal(cls(aCard,'ps-house-overview__area-reference-value').length,1);
    assert.equal(cls(aCard,'ps-house-overview__area-reference-value')[0].textContent,'21.50 °C');
    const inv=inventory(metadataInput(a,p));
    assert.strictEqual(inv.area_measurements,p.area_measurements);
    const device=deviceVisual(fixture.documentFixture(),inv,scope(p),{stockSnapshotText(m){return 'Report '+m.state;}});
    assert.equal(device.getAttribute('data-inventory-status'),'supplied');
    // No implicit new module history binding from Area role alone.
    assert.throws(()=>history(historyInput(p,a.temp.member,t.reference_id)),TypeError);
    assert.equal(history(h).current_report.report.numeric,21.5);
    assert.ok(nativeInventory({zone_projection:p,scope:scope(p),records:[],associations:[],rule_links:[]}));
  });
  test('Area T6 same exact Zone/House descriptor, shared conflicting report not borrowed, inconsistent copied Area output rejected',()=>{
    const a=make({mode:'nullRH'}),b=make({zone:B,mode:'missing'});
    const alias=a.def.memberships.find(m=>m.member_id===a.temp.member);
    b.def.memberships.push(clone(alias));
    b.snapshot.records.push({snapshot_id:SNAP,entity:{entity_id:alias.entity_id,state:'22',attributes:{unit_of_measurement:'°C'}},
      numeric:22,source_id:'fictional-other-report'});
    const av=direct(a),bv=direct(b),r=app({snapshot_id:SNAP,zoneViews:[av.view,bv.view]});
    const member=r.houseState.members.find(m=>m.id===a.temp.member);
    assert.equal(member.report.status,'conflicting_reports');assert.equal(member.memberships.length,2);
    const rendered=houseDoc(r),card=cls(rendered,'ps-house-overview__zone').find(n=>n.getAttribute('data-zone-id')===A);
    assert.ok(cls(card,'ps-house-overview__area-reference-value')[0].textContent.includes('Widersprüchliche'));
    assert.ok(cls(av.view.element,'ps-module-detail__area-value')[0].textContent.includes('21.50'));
    const p=av.view.projection;
    const invalid=[
      q=>q.area_measurements.bindings.temperature.report_status='unknown',
      q=>q.area_measurements.bindings.temperature.reporter_metadata.device_class='humidity',
      q=>q.area_measurements.bindings.temperature.reference_id='foreign-reference',
      q=>q.area_measurements.bindings.temperature.report_member_id='foreign-member',
      q=>q.area_measurements.scope.snapshot_id='foreign',
      q=>q.area_measurements.bindings.relative_humidity.reference_id='not-declared'
    ];
    for(const mutate of invalid){
      const q=clone(p);mutate(q);
      assert.throws(()=>resolve(q),TypeError);
      assert.throws(()=>compose(fixture.documentFixture(),q,a.companions,{stockSnapshotText(m){return m.state;}}),TypeError);
      assert.throws(()=>inventory(metadataInput(a,q)),TypeError);
      assert.throws(()=>history(historyInput(q,a.temp.member)),TypeError);
      assert.throws(()=>nativeInventory({zone_projection:q,scope:scope(q),records:[],associations:[],rule_links:[]}),TypeError);
    }
  });
}
