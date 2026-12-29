import assert from 'node:assert/strict';
/* Same small injected detached-DOM fixture boundary as the existing composer.
 * All domain components are the actual independently reviewed source imports;
 * neither a zone projection nor a module/graph/learning result is mocked. */
class Element {
  constructor(tagName){this.tagName=tagName;this.className='';this.parentNode=null;
    this.children=[];this.attributes=new Map();this.ownText='';}
  set textContent(value){this.ownText=String(value);this.children=[];}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
  append(...nodes){for(const node of nodes){assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
  setAttribute(name,value){this.attributes.set(name,String(value));}
  getAttribute(name){return this.attributes.has(name)?this.attributes.get(name):null;}
}
function documentFixture(){
  const created=[];
  return {created,createElement(tagName){const row=new Element(tagName);created.push(row);return row;}};
}

export function makeFactory(composeProjectedZoneModuleView,composeAppReadView,projectZoneRoleReferences,computedW08){
  const SNAP='snapshot-17', A='zone-reading-room', B='zone-other-room';
  const P='binary_sensor.presence_group', M='binary_sensor.motion', L='light.reading',
    X='sensor.reading_lux', AUX='sensor.other_lux';
  const RULE='existing-reading-rule';
  function inputFixture(zone_id=A,revision=7,options={}){
    const snapshot_id=options.snapshot_id||SNAP;
    const AZone=zone_id===A;
    const presence=AZone?P:'binary_sensor.other_presence_group';
    const motion=AZone?M:'binary_sensor.other_motion';
    const aux=AZone?AUX:'sensor.other_room_lux';
    const scope=module_id=>({zone_id,revision,snapshot_id,module_id});
    const moduleScope=module_id=>({zone_id,revision,module_id});
    const assignment=(module_id,role,reference_id,member_ids,report_member_id)=>
      ({...moduleScope(module_id),role,reference_id,member_ids,report_member_id});
    const zoneSnapshot={zone_id,revision,snapshot_id,
      memberships:[
        {id:X,basis:['effective','direct']},{id:presence,basis:['direct']},
        {id:L,basis:AZone?[]:['direct']},{id:motion,basis:['effective']},{id:aux,basis:['direct']}
      ],
      members:[
        {id:X,snapshot_id,state:'0.00',numeric:0,unit:'lx',source_id:'source-fixture',reported_at:'2030-01-01T10:00:00Z'},
        {id:presence,snapshot_id,state:AZone?'off':'on'},
        {id:motion,snapshot_id,state:'on'},
        {id:L,snapshot_id,state:options.lightState||'on',brightnessPct:options.lightState==='off'?0:25},
        {id:aux,snapshot_id,state:'42',numeric:42,unit:'lx'}
      ],
      modules:[moduleScope('overview'),moduleScope('lighting')],
      assignments:[
        assignment(null,'presence','main-presence',[motion],presence),
        assignment('lighting','light','reading-light',[L],L),
        assignment('overview','light','reading-light',[L],L),
        assignment('lighting','lux','selected-lux',[X],X)
      ]};
    const rule_revision=options.rule_revision??2, lighting=scope('lighting');
    const graph={scope:lighting,rules:[{
      scope:lighting,rule_id:RULE,rule_revision,label:'Bestehende Leselicht-Regel',
      nodes:[
        {node_id:'configured-trigger',kind:'trigger',label:'Belegte Meldereferenz',member_id:presence},
        {node_id:'configured-condition',kind:'condition',label:'Weiterer Zonenbezug',member_id:'binary_sensor.other_zone_signal'},
        {node_id:'configured-action',kind:'action',label:'Deklariertes Lichtziel',member_id:L}
      ],
      edges:[
        {edge_id:'explicit-entry',from_node_id:'configured-trigger',to_node_id:'configured-condition',label:null},
        {edge_id:'explicit-output',from_node_id:'configured-condition',to_node_id:'configured-action',label:'Deklarierte Kante'}
      ]
    }],evidence:[
      {scope:lighting,rule_id:RULE,rule_revision,target_kind:'edge',target_id:'explicit-output',
       state:'active_evidenced',evidence_id:'explicit-current-evidence',run_id:'explicit-run',
       observed_at:'2030-01-01T10:00:00Z',reason:null},
      {scope:lighting,rule_id:RULE,rule_revision,target_kind:'node',target_id:'configured-trigger',
       state:'historical_observed',evidence_id:'explicit-prior-evidence',run_id:'explicit-prior-run',
       observed_at:'2029-12-31T10:00:00Z',reason:null}
    ],coverage:options.noCoverage?null:{scope:lighting,zustand:options.coverage|| (AZone?'unklar':'belegte Lücke'),
      gruende:['Getrennt gelieferte Feststellung.']},proposals:[]};
    const parameters=[
      {scope:lighting,module_role:'lux',bindings:[
        {scope:lighting,binding_kind:'helper',helper_id:'existing-light-level-helper',
         helper_revision:options.helper_revision??'helper-v2',label:'Bestehender Schwellenwert-Helfer',parameters:[
          {parameter_id:'threshold',label:'Deklarierter Schwellenwert',kind:'illuminance',required:true,unit:'lx',value:0}
         ]}]},
      {scope:lighting,module_role:'light',bindings:[
        {scope:lighting,binding_kind:'rule',rule_id:RULE,rule_revision,label:'Parameter der vorhandenen Leselicht-Regel',parameters:[
          {parameter_id:'delay',label:'Deklarierter Nachlaufwert',kind:'duration',required:true,unit:'s',value:0},
          {parameter_id:'enabled',label:'Deklariertes boolesches Feld',kind:'boolean',required:false,value:false}
         ]}]}
    ];
    const result={zoneSnapshot};
    if(!options.noGraph)result.ruleInputs=[graph];
    if(!options.noParameters)result.parameterInputs=parameters;
    if(options.learning){
      assert.equal(zone_id,A); assert.equal(revision,7);assert.equal(snapshot_id,SNAP);
      result.learningProjections=[
        {scope:scope('overview'),expectedProposalId:null,result:computedW08.alternate},
        {scope:computedW08.moduleScope,expectedProposalId:computedW08.proposalId,result:computedW08.full}
      ];
    }
    return result;
  }

  function mod(view,id='lighting'){return view.moduleViews.find(m=>m.scope.module_id===id);}

  function composeProjected(input){
    const doc=documentFixture(),calls=[];
    const {zoneSnapshot,...companions}=input;
    const projection=projectZoneRoleReferences(zoneSnapshot);
    const view=composeProjectedZoneModuleView(doc,projection,companions,{
      stockSnapshotText(member){
        calls.push(member);
        return member.numeric===null?'Meldung '+member.state:String(member.numeric)+' '+member.unit;
      }
    });
    assert.strictEqual(view.projection,projection); // actual V4 projected-input seam
    return {view,doc,calls};
  }
  function projectedPair(){
    return [composeProjected(inputFixture(A,7,{learning:true})),
      composeProjected(inputFixture(B,'other-definition-v1'))];
  }

  function nativeZoneScope(view){
    const {zone_id,revision,snapshot_id}=view.projection;
    return {zone_id,revision,snapshot_id};
  }
  function records(){
    return [
      {snapshot_id:SNAP,kind:'scene',native_id:'scene.shared-fixture',native_revision:null,
       label:'Gemeinsame Leseszene',aliases:['Früherer Anzeigename'],reported_state:'2030-01-03T03:04:05Z',
       original_target:'oid:scene-shared',last_activation_at:null},
      {snapshot_id:SNAP,kind:'scene',native_id:'scene.only-a-fixture',native_revision:4,
       label:'Lokale Szene A',aliases:[],reported_state:'unknown',original_target:null,
       last_activation_at:'2029-12-31T23:59:59Z'},
      {snapshot_id:SNAP,kind:'automation',native_id:RULE,native_revision:2,
       label:'Bestehende Leselicht-Regel',aliases:['Früherer Regelname'],reported_state:'off',
       original_target:'oid:automation-reading',enabled:false},
      {snapshot_id:SNAP,kind:'automation',native_id:'automation.unassigned-fixture',native_revision:null,
       label:'Nicht zugeordnet',aliases:[],reported_state:'on',original_target:null,enabled:true}
    ];
  }
  function inventoryRequest(view,other,request_id){
    const z=nativeZoneScope(view),o=nativeZoneScope(other);
    const assoc=(scope,kind,native_id)=>({scope,kind,native_id});
    return {request_id,scope:z,records:records(),
      associations:[
        assoc(z,'scene','scene.shared-fixture'),
        assoc(o,'scene','scene.shared-fixture'),
        assoc(z,'automation',RULE),assoc(o,'automation',RULE),
        assoc(z.zone_id===A?z:o,'scene','scene.only-a-fixture'),
        assoc(z.zone_id===B?z:o,'scene','scene.missing-b-fixture')
      ],
      rule_links:[{scope:mod(view).scope,native_id:RULE,native_revision:2}]};
  }

return ({native=true}={})=>{const pair=projectedPair(),[a,b]=pair.map(x=>x.view);return composeAppReadView({snapshot_id:SNAP,zoneViews:[a,b],...(native?{nativeInventoryRequests:[inventoryRequest(a,b,'native-a'),inventoryRequest(b,a,'native-b')]}:{})});};
}