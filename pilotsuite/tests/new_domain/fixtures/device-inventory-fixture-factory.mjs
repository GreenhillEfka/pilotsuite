export function createInventoryFactory(projectNativeZoneSnapshot,projectZoneDeviceInventory,hostileLabel,hostileTarget){
  const A='zone-example-a',B='zone-example-b',SNAP='snapshot-device-example';
  const P='presence-source-example',G='presence-report-example',L='light-member-a',L2='light-member-b';
  const C='climate-member',T='temperature-member',M='portable-media-member',X='lux-member';
  const U='uncategorized-member',N='no-report-member';
  const entityIds={
    [P]:'binary_sensor.presence_example',[G]:'binary_sensor.group_example',
    [L]:'light.example_a',[L2]:'light.example_b',[C]:'climate.example',[T]:'sensor.temperature_example',
    [M]:'media_player.portable_example',[X]:'sensor.lux_example',[U]:'light.unclassified_example',
    [N]:'sensor.no_report_example'
  };
  const idSort=(a,b)=>a<b?-1:a>b?1:0;
  const scope=(zone_id=A,revision=7,snapshot_id=SNAP)=>({zone_id,revision,snapshot_id});
  const nativeAlias=(member_id,basis=['direct'])=>({member_id,entity_id:entityIds[member_id],basis});
  function reading(member,state,options={}){
    const {unit,...extra}=options;
    const entity={entity_id:entityIds[member],state};
    if(unit!==undefined)entity.attributes={unit_of_measurement:unit};
    return {snapshot_id:SNAP,entity,source_id:'fictive-source-'+member,reported_at:'2030-01-03T08:30:00Z',...extra};
  }
  function details(member,options={}){
    return {snapshot_id:SNAP,member_id:member,entity_id:entityIds[member],
      device_id:null,device_label:null,domain:null,device_class:null,label:null,aliases:[],original_target:null,...options};
  }
  function fixture(){
    const s=scope();
    const definition={zone_id:s.zone_id,revision:s.revision,
      memberships:[nativeAlias(M,['effective','direct']),nativeAlias(L2),nativeAlias(C),nativeAlias(P),
        nativeAlias(G,['effective']),nativeAlias(X),nativeAlias(N,['effective']),nativeAlias(L),nativeAlias(U,[]),
        nativeAlias(T,['effective'])],
      module_ids:['reading','lighting'],assignments:[
        {module_id:null,role:'presence',reference_id:'presence-group',member_ids:[P],report_member_id:G},
        {module_id:'lighting',role:'light',reference_id:'lighting-ref',member_ids:[L],report_member_id:L},
        {module_id:'lighting',role:'lux',reference_id:'lux-ref',member_ids:[X],report_member_id:X},
        {module_id:'reading',role:'light',reference_id:'possible-light-a',member_ids:[L],report_member_id:L},
        {module_id:'reading',role:'light',reference_id:'possible-light-b',member_ids:[L2],report_member_id:L2}
      ]};
    const snapshot={snapshot_id:SNAP,records:[
      reading(P,'off'),reading(G,'on'),reading(L,'on',{brightnessPct:0}),reading(L2,'off',{brightnessPct:-0}),
      reading(C,'21.5',{numeric:21.5,unit:'°C'}),reading(T,'-0.00',{numeric:-0,unit:'°C'}),
      reading(M,'playing'),reading(X,'0',{numeric:0,unit:'lx'}),reading(U,'unknown',{brightnessPct:0})
    ]};
    const entity_metadata=[
      details(M,{device_id:'portable-device',device_label:'Tragbarer Lautsprecher',domain:'media_player',
        device_class:'speaker',label:'Tragbarer Player',aliases:[' Vorheriger Name ']}),
      details(G,{domain:'binary_sensor',device_class:'presence'}),
      details(P,{domain:'binary_sensor',device_class:'motion'}),
      details(L2,{device_id:'light-device-b',device_label:'Leuchte',domain:'light',label:'Gleicher Name'}),
      details(L,{device_id:'light-device-a',device_label:'Leuchte',domain:'light',label:'Gleicher Name',
        original_target:'native-original:light/example-a'}),
      details(C,{device_id:'climate-device',device_label:'Thermostat',domain:'climate',
        label:'Thermostat',original_target:'opaque:existing native original target'}),
      details(T,{device_id:'climate-device',domain:'sensor',device_class:'temperature',label:'Temperatur'}),
      details(X,{domain:'sensor',device_class:'illuminance',label:'Helligkeit'}),
      // A misleading entity prefix/label is not category metadata.
      details(U,{domain:null,device_class:null,label:'Leuchte?'}),
    ];
    return {s,definition,snapshot,entity_metadata};
  }
  function input(f=fixture()){
    return {scope:f.s,zone_projection:projectNativeZoneSnapshot(f.definition,f.snapshot),
      membership_aliases:f.definition.memberships,entity_metadata:f.entity_metadata};
  }

  return (variant='base')=>{
    const f=fixture();
    if(variant==='unavailable'){
      f.snapshot.records.find(r=>r.entity.entity_id===entityIds[C]).entity.state='unavailable';
    }else if(variant==='hostile'){
      const m=f.entity_metadata.find(r=>r.member_id===L);
      m.label=hostileLabel;m.original_target=hostileTarget;
    }else if(variant==='missing-all'){
      f.snapshot.records=[];
    }else if(variant==='empty'){
      f.definition.memberships=[];f.definition.module_ids=[];f.definition.assignments=[];
      f.snapshot.records=[];f.entity_metadata=[];
    }else if(variant==='no-metadata')f.entity_metadata=[];
    else if(variant!=='base')throw new Error('unknown synthetic variant');
    return projectZoneDeviceInventory(input(f));
  };
}
