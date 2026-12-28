'use strict';
// Source boundary, not HA runtime/actual service acceptance. Exercise the exact
// Full factory, existing shared ordinary action, and compact renderer guards.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {test}=require('node:test'),assert=require('node:assert/strict');
const root=path.join(__dirname,'../..');
const zoneSources=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'].map(file=>fs.readFileSync(path.join(root,file),'utf8'));
const brainSources=['custom_components/pilotsuite_single_action/native_brain.js','pilotsuite/pilotsuite/web/app-panel/brain-v7.js'].map(file=>fs.readFileSync(path.join(root,file),'utf8'));
function slice(source,from,to){
  const start=source.indexOf(from),end=source.indexOf(to,start+from.length);
  assert.ok(start>=0&&end>start,'exact source boundary: '+from);return source.slice(start,end);
}
const anchor='binary_sensor.local',row={entity:'light.local',name:'Local'};
const switchRow={entity:'switch.generic',name:'Switch'};
const other={entity:'light.other',name:'Other'};
const command={action:'turn_on',revision:'read-revision',reported:'at-read',name:'Local'};
function factory(source,app=false,legacy=false){
  const create=slice(source,'  createWorkspaceDeviceControl(anchor,row,current,','  // Identical local binding for Zone, Full and Mini;');
  const presentation=slice(source,'function workspaceMemberPresentation(row,states){','// Read-only at-render caption');
  const ordinary=slice(source,'  async ordinary(d,returnFocus=false){','  async previewLightUndo(');
  const authority=slice(source,'  workspaceHistoryAuthority(seq){','  workspaceHistoryHydrator(');
  const original=slice(source,'      const validOriginal=scope=>','      const helperEntity=');
  // The actual option is the one inside showNativeBrain, not the Mini adapter.
  const option=slice(source,'        createDeviceControl:(anchor,row)=>','        canEntityDetails,onEntityDetails:openEntityDetails,');
  return vm.runInNewContext(`${presentation}\n;((inAppShell,legacy,anchor,row,switchRow,other)=>{
      const calls=[];let held=null;
      class Panel {${create}${authority}}
      class Card{${ordinary}}
      const document={createElement(tag){const card=new Card();return Object.assign(card,{tag,dataset:{},setAttribute(){},isConnected:true,offline:false,seq:0,
        ordinaryDevice:()=>true,deviceObservation:()=>({current:true}),draw(){},read:async()=>{calls.push('readback');},
        call:async(op)=>{calls.push(op);if(op==='preview'&&held)return held;return {proof:'fixture',status:'submitted'};}})}};
      const seq=3,panel=Object.assign(new Panel(),{seq,offline:false,isConnected:true,ownerDocument:{hidden:false,visibilityState:'visible'},nativeZoneMenuRegistry:0,historyScopeGeneration:0,
        ha:{user:{id:'actor',is_admin:true},connection:{connected:true},entities:{},panelContract:{mode:'native',legacy,borrowedOriginalOnly:false},states:Object.fromEntries([row,switchRow,other].map(item=>[item.entity,{entity_id:item.entity,state:'off',attributes:{}}]))}});
      let live=true,originalDrill=null;
      const ticket=()=>{
        const authority=panel.brainOriginalAuthority(seq),next={};
        next.selectionCurrent=()=>live&&originalDrill===next&&authority();return next;
      };originalDrill=ticket();
      const newScope=(members=[row,switchRow],id=anchor)=>({anchor:id,current:originalDrill.selectionCurrent,entities:new Set(members.map(item=>item.entity)),projection:{members,device_scope:legacy?{}:{devices:[{entities:members.map(item=>item.entity)}]}}});
      let originalScope=inAppShell?newScope():null,nativeOriginalScope=inAppShell?null:newScope();
      ${original}
      // The factory option is an arrow with the parent panel's lexical this.
      const lexicalFactory=(function(){return ({${option}}).createDeviceControl;}).call(panel);
      const mount=(entity=row,id=anchor)=>{const card=lexicalFactory(id,entity);if(card)card.scope={anchor:id,entity:entity.entity};return card;};
      return {mount,calls,panel,scope:()=>inAppShell?originalScope:nativeOriginalScope,
        revoke(){live=false;},replace(members=[row,switchRow],id=anchor){live=true;originalDrill=ticket();if(inAppShell)originalScope=newScope(members,id);else nativeOriginalScope=newScope(members,id);},
        hold(){let resolve;held=new Promise(done=>{resolve=done;});return ()=>resolve({proof:'fixture'});}};
    })`,{Promise})(app,legacy,anchor,row,switchRow,other);
}

test('Full uses the same mounted direct card for admitted modern and legacy ordinary membership, not another control system',()=>{
  for(const source of zoneSources)for(const [app,legacy] of [[false,false],[true,false],[true,true]]){
    const view=factory(source,app,legacy);for(const candidate of [row,switchRow]){
      const card=view.mount(candidate);assert.equal(card.tag,'ps-zone-action');assert.equal(card.embedded.anchor,anchor);assert.equal(card.embedded.entity,candidate.entity);assert.equal(card.embedded.scopeCurrent?.(),true);
    }
    assert.equal(view.mount(other),null);assert.equal(view.mount(row,'binary_sensor.foreign'),null);
    view.replace([row,row]);assert.equal(view.mount(row),null,'duplicate direct membership is not an exact current row');
    assert.deepEqual([...view.calls],[],'mount has no command or additional query in this source fixture');
  }
});

test('Full captured ordinary scope refuses a stale selected card even when outer seq and connection remain active, including replacement ABA',async()=>{
  for(const source of zoneSources)for(const [app,legacy] of [[false,false],[true,false],[true,true]]){
    const view=factory(source,app,legacy),card=view.mount();
    view.revoke();await card.ordinary(command);assert.deepEqual([...view.calls],[],'old card may not even request a preview');
    assert.equal(view.mount(),null,'cannot remount from retired selection');
    view.replace();await card.ordinary(command);assert.deepEqual([...view.calls],[],'new same-anchor selection does not revive old card');
    const current=view.mount();await current.ordinary(command);assert.deepEqual([...view.calls],['preview','confirm','readback']);
  }
});

test('Full captured direct card with a held preview never confirms after its selection is retired',async()=>{
  for(const source of zoneSources){
    const view=factory(source),card=view.mount(),release=view.hold();
    const pending=card.ordinary(command);assert.deepEqual([...view.calls],['preview']);
    view.revoke();view.replace();release();await pending;assert.deepEqual([...view.calls],['preview']);
  }
});


test('Full direct card uses existing role, registry, authority, connection and visibility checks, with sticky observed invalidation',async()=>{
  const changes=[
    p=>{p.ha.user.is_admin=false;return ()=>{p.ha.user.is_admin=true;};},
    p=>{p.nativeZoneMenuRegistry++;return ()=>{p.nativeZoneMenuRegistry--;};},
    p=>{p.historyScopeGeneration++;return ()=>{p.historyScopeGeneration--;};},
    p=>{p.ha.connection.connected=false;return ()=>{p.ha.connection.connected=true;};},
    p=>{p.ownerDocument.hidden=true;return ()=>{p.ownerDocument.hidden=false;};},
    p=>{const before=p.ha.entities;p.ha.entities={};return ()=>{p.ha.entities=before;};},
  ];
  for(const source of zoneSources)for(const change of changes){
    const view=factory(source),card=view.mount(),restore=change(view.panel);
    await card.ordinary(command);assert.deepEqual([...view.calls],[]);restore();
    await card.ordinary(command);assert.deepEqual([...view.calls],[],'observed loss cannot revive the mounted card');
  }
});


test('Full direct card refuses mutable lane-contract loss without waiting for generation/state feed; exact fresh legacy remains usable',async()=>{
  const changes=[['legacy',true],['mode','stock'],['borrowedOriginalOnly',true]];
  for(const source of zoneSources)for(const [field,next] of changes){
    const view=factory(source,true,false),card=view.mount(),contract=view.panel.ha.panelContract,before=contract[field];
    contract[field]=next;await card.ordinary(command);assert.deepEqual([...view.calls],[],'in-place '+field+' loss forbids even preview');
    contract[field]=before;await card.ordinary(command);assert.deepEqual([...view.calls],[],'observed '+field+' loss does not revive prior card');
    const held=factory(source,true,false),pendingCard=held.mount(),release=held.hold(),pending=pendingCard.ordinary(command);
    assert.deepEqual([...held.calls],['preview']);held.panel.ha.panelContract[field]=next;release();await pending;
    assert.deepEqual([...held.calls],['preview'],'in-place '+field+' loss while preview held forbids confirm');
  }
  for(const source of zoneSources){
    const current=factory(source,true,true),card=current.mount();await card.ordinary(command);assert.deepEqual([...current.calls],['preview','confirm','readback']);
    const native=factory(source);delete native.panel.ha.panelContract;assert.ok(native.mount(),'stock native host without an App contract remains supported');
    for(const [field,value] of [['mode','stock'],['borrowedOriginalOnly',true]]){const denied=factory(source,true,false);denied.panel.ha.panelContract[field]=value;assert.equal(denied.mount(),null,'a non-native / borrowed route must not gain this direct card');}
  }
});


function acceptedTicket(source,legacy=false){
  const authority=slice(source,'  workspaceHistoryAuthority(seq){','  workspaceHistoryHydrator(');
  const ticket=slice(source,'          const originalTicket={anchor,detail,current:authority,received:false,registryReady:false,stopRegistry:null};','          if(inAppShell)brain.updateSensors');
  const current=slice(source,'          const originalCurrent=()=>','          const current=()=>originalCurrent()');
  const after=slice(source,"            if(typeof zone?.zone!=='string')throw Error('workspace');","            const motionCurrent=");
  return vm.runInNewContext(`;((legacy)=>{
    class Panel {${authority}}
    const seq=3,panel=Object.assign(new Panel(),{seq,offline:false,isConnected:true,ownerDocument:{hidden:false,visibilityState:'visible'},nativeZoneMenuRegistry:0,historyScopeGeneration:0,ha:{user:{id:'actor',is_admin:true},connection:{connected:true},entities:Object.create(null),panelContract:{mode:'native',legacy,borrowedOriginalOnly:false},states:{}}});
    const run=(function(){
      const anchor='binary_sensor.local',detail=null,authority=this.brainOriginalAuthority(seq),host={isConnected:true},request=1,drillRequest=1;
      let originalDrill=null,invalidated=0;
      const invalidateOriginal=()=>{invalidated++;originalDrill=null;},brain={updateSensors(){}};
      ${ticket}
      ${current}
      return {accept:()=>{const zone={zone:'Local'};${after}originalTicket.received=true;},
        selected:()=>originalTicket.selectionCurrent(),valid:()=>originalTicket.current(),invalidated:()=>invalidated};
    }).call(panel);return {panel,...run};
  })`,{})(legacy);
}

test('Full actual accepted ticket pins mutable contract values and lets the existing successful legacy read fall back before acceptance',()=>{
  for(const source of zoneSources){
    const fallback=acceptedTicket(source);assert.equal(fallback.valid(),true);assert.equal(fallback.selected(),false);
    fallback.panel.ha.panelContract.legacy=true;assert.equal(fallback.valid(),true,'pending successful existing legacy-schema fallback still allowed');fallback.accept();assert.equal(fallback.selected(),true);
    fallback.panel.ha.panelContract.legacy=false;assert.equal(fallback.selected(),false);fallback.panel.ha.panelContract.legacy=true;assert.equal(fallback.selected(),false,'retired legacy receipt does not revive');
    for(const [field,value] of [['legacy',true],['mode','stock'],['borrowedOriginalOnly',true]]){
      const t=acceptedTicket(source);t.accept();assert.equal(t.selected(),true);
      const contract=t.panel.ha.panelContract,prior=contract[field];contract[field]=value;
      assert.equal(t.valid(),false);assert.equal(t.selected(),false);contract[field]=prior;assert.equal(t.selected(),false,'observed contract loss is sticky');
    }
    for(const [field,value] of [['mode','stock'],['borrowedOriginalOnly',true]]){const t=acceptedTicket(source);t.panel.ha.panelContract[field]=value;t.accept();assert.equal(t.invalidated(),1);assert.equal(t.selected(),false);}
  }
});

// A complete compact zone skips dense projection in actual drawLevel. When
// there are no standalone thermostat/vacuum extras, the old dense-only
// withdrawal guard will not retire even an already mounted direct card.
function renderFixture(source,{embedded=false,adapter=true,selected=true,legacy=false,acceptedSelection=null}={}){
  const dense=slice(source,'  function denseScopeCurrent(projection=null){','  function changeDenseMode(');
  // Keep the actual producer's lexical prerequisite and exact pure helper.
  const coverMembers=slice(source,'function psStockCoverMembers(members,enabled){','function psStockCoverDetails(');
  const projection=slice(source,'      const stockCovers=psStockCoverMembers(members,','      const grouped=new Set(scopedDevices');
  const mount=slice(source,'      mountDeviceEnergyReadings(controls,selectedDevice);','      for(const row of scopedCovers.filter').split(';').slice(1).join(';');
  const helpers=slice(source,'  const denseScopeCurrentForInventory=anchor=>','  function showZone(')+
    slice(source,'  function inventoryNameCollisions(rows){','  function inventoryAccessibleName')+
    slice(source,'  function refreshSelectedSegmentPresence(){','  function resetActivePaths(');
  const draw=slice(source,'  function drawLevel(focus,deferCameraPreview=false){','    focusedStep=null;');
  const feed=slice(source,'  const updateSensors=states=>{','checkHitChoice();');
  const init=slice(source,'    const fullZone=!embedded&&!selected&&!selectedDevice?completeZoneGraph(deviceNodes):null;','    const denseAvailable=');
  return vm.runInNewContext(`;((embedded,adapter,chosen,legacy,acceptedSelection)=>{
    let passiveStatus=null;
    let live=true,zone={key:'binary_sensor.local'},selected=null,selectedDevice=null,selectedSensor=null,
      denseReady=true,denseProjection=null,denseMode=null,denseWithdrawn=false,scopedStandaloneInventory=new Map(),
      cameraScope=null,cameraBookmarks=new Map(),scopedConcrete=new Set(),scopedNames=new Map(),
      rules=[],sensors=[],lights=[],fans=[],scopedDevices=[],scopedPlayers=[],scopedCameras=[],scopedCovers=[],
      inventoryCoverage={denseScopeWatched:!legacy,gatewayCurrent:()=>true},inlineRuleParameters=[],afterrunParameters=[],legacyParameters=[],mediaCapabilities={},
      scopedScenes=[],scopedSearchRuleBindings=[],manual=null,currentNodes=[],links=null,miniAnatomy=null,rawEntityLabels=null,
      ruleListReturn=null,receipt=null,recentReceipts=null,latestStates=null;
    const view={isConnected:true},doc={hidden:false,visibilityState:'visible'},selectionScopeCurrent=()=>live&&(!acceptedSelection||acceptedSelection()),
      createDeviceControl=adapter?()=>({}):undefined,deviceNodes=[],completeZoneGraph=()=>({nodes:[{}]}),inventoryIds=()=>[],
      brainDenseCoverageProjection=()=>({knownEntityCount:1});
    const node=()=>({hidden:false,textContent:'',replaceChildren(){}});
    const verifiedPath=node(),activeMessage=node(),ruleReceiptNote=node(),densityNote=node(),manualStatus=node(),searchInput=node(),timerList=node(),activity=node(),status=node(),title=node(),instructions=node(),index=node(),stage=node(),camera=node(),legend=node(),anatomyToggle=node(),zoneSearch=node();
    const scope={resets:0,draws:0,feeds:0};let cardConnected=false;
    const clearPassiveTimers=()=>{},clearConfiguredNextTime=()=>{},cancelSearchFlight=()=>{},closeAssistant=()=>{},resetActivePaths=()=>{},refreshSearch=()=>{},scene=null;
    const reset=()=>{scope.resets++;cardConnected=false;};
    const init=()=>{${init}};init();
    if(chosen){selectedDevice={entities:['light.local']};cardConnected=adapter;}
    ${coverMembers}
    ${helpers}
    ${dense}
    ${draw}scope.draws++;}\n${feed}scope.feeds++;};
    let note;
    const elem=(tag,classes,textContent)=>({tag,textContent}),controls={append(item){note=item;}};
    function remount(){
      note=null;
      ${mount}
      if(note&&note.tag!=='p')throw Error('passive text only');
      return note?.textContent;
    }
    function gateway(rows,index,standalone=[],registryCurrent){
      withdrawDenseCoverage(false);
      if(registryCurrent)inventoryCoverage.gatewayCurrent=registryCurrent;
      const rawDevices=rows,deviceScope={devices:rows,standalone},anchor=zone.key,
        members=null,inlineEntityDetailsMode=null; // actual showZone / mountNativeBrain defaults, not a stock-direct grant
      ${projection}
      selectedDevice=scopedDevices[index];return remount();
    }
    function lose(reason){
      if(reason==='registry')withdrawDenseCoverage();
      if(reason==='actor')live=false;
      if(reason==='hidden')doc.hidden=true;
      if(reason==='detached')view.isConnected=false;
      if(reason==='device')inventoryCoverage.gatewayCurrent=()=>false;
      if(reason==='ticket')inventoryCoverage.denseScopeCurrent=()=>false;
      if(reason==='exception')inventoryCoverage.denseScopeCurrent=()=>{throw Error('retired');};
    }
    return {gateway,remount,lose,note:()=>note?.textContent,revoke(){live=false;},
      restore(){live=true;doc.hidden=false;view.isConnected=true;delete inventoryCoverage.denseScopeCurrent;inventoryCoverage.gatewayCurrent=()=>true;},draw:()=>drawLevel(false),feed:()=>updateSensors({}),
      result:()=>({projection:!!denseProjection,retired:denseWithdrawn,title:title.textContent,cardConnected,...scope})};
  })`,{})(embedded,adapter,selected,legacy,acceptedSelection);
}

test('ordinary Full complete map with no dense or standalone projection retires selected direct card through existing neutral recovery',()=>{
  assert.equal(brainSources[0],brainSources[1]);
  for(const source of brainSources)for(const legacy of [false,true])for(const entry of ['feed','draw']){
    const v=renderFixture(source,{legacy});assert.equal(v.result().projection,false);assert.equal(v.result().cardConnected,true);
    v.feed();assert.equal(v.result().cardConnected,true,'current ordinary sample does not remount controls');
    v.revoke();v[entry]();const retired=v.result();assert.equal(retired.cardConnected,false);assert.equal(retired.retired,true);
    assert.equal(retired.title,'Zonenzuordnung nicht mehr bestätigt');assert.equal(retired.resets,1);
    v.restore();v.draw();v.feed();assert.equal(v.result().resets,1,'old selected view never revives');assert.equal(v.result().draws,0);
  }
});


test('Full actual accepted ticket loss feeds the same existing compact neutral withdrawal, not stale presentation',()=>{
  for(let i=0;i<brainSources.length;i++)for(const [field,value] of [['legacy',true],['mode','stock'],['borrowedOriginalOnly',true]]){
    const t=acceptedTicket(zoneSources[i]);t.accept();const v=renderFixture(brainSources[i],{acceptedSelection:t.selected});
    const contract=t.panel.ha.panelContract,prior=contract[field];assert.equal(v.result().cardConnected,true);
    contract[field]=value;v.feed();assert.equal(v.result().retired,true);assert.equal(v.result().cardConnected,false);
    contract[field]=prior;v.feed();v.draw();assert.equal(v.result().resets,1);assert.equal(v.result().cardConnected,false);
  }
});

test('existing passive complete map without selected ordinary card is not broadened into a new retirement mechanism',()=>{
  for(const source of brainSources)for(const config of [{adapter:false},{selected:false}]){
    const v=renderFixture(source,config);v.revoke();v.feed();assert.equal(v.result().retired,false);assert.equal(v.result().resets,0);
  }
});

test('Gateway detail on both mirrors names only the direct current in-zone hop, without an interactive element',()=>{
  assert.equal(brainSources[0],brainSources[1]);
  for(const source of brainSources){
    const [a,relay,hub,b]=['a','b','c','d'].map(c=>c.repeat(32));
    const first={id:a,name:'Licht',entities:['light.a'],via_device_id:relay,parent_device_id:hub};
    const second={id:b,name:'Sensor',entities:['sensor.b'],via_device_id:hub};
    const bridge={id:relay,name:'Brücke',entities:['sensor.relay'],via_device_id:hub};
    const target={id:hub,name:'Zentrale',entities:['sensor.hub']};
    const caption=(rows,index=0,config={})=>renderFixture(source,{adapter:false,...config}).gateway(rows,index);
    const unknown='Verbindung über ein Gateway nicht bestätigt.';
    assert.equal(caption([first,bridge,target]),'Verbindung laut Home Assistant über Brücke.');
    assert.equal(caption([first,bridge,target],1),'Verbindung laut Home Assistant über Zentrale.');
    assert.equal(caption([second,target]),'Verbindung laut Home Assistant über Zentrale.');
    assert.equal(caption([second,target],0,{legacy:true}),unknown);
    for(const rows of [[first,target],[second],[second,target,target],[second,{...target,entities:[]}],
      [second,{...target,entities:['cover.unconfirmed']}],[second,{...target,entities:second.entities}],
      [second,{...target,via_device_id:b}],[second,{...target,via_device_id:hub}],
      [first,bridge,{...target,via_device_id:a}],[{...second,via_device_id:b},target],
      [{...second,via_device_id:[hub]},target],[second,{...target,name:second.name}]]){
      assert.equal(caption(rows),unknown);
    }
    for(const name of ['10.0.0.1','fe80::1234','AA-BB-CC-DD-EE-FF','aabbccddeeff',hub,'<img>']){
      assert.equal(caption([second,{...target,name}]),unknown);
    }
    const rest=Array.from({length:127},(_,i)=>({id:i.toString(16).padStart(32,'0'),name:'R'+i,entities:['sensor.r'+i]}));
    assert.equal(caption([second,...rest.slice(1),target]),'Verbindung laut Home Assistant über Zentrale.');
    assert.equal(caption([second,...rest,target]),unknown);
    assert.equal(caption([second,target,...rest]),'Verbindung laut Home Assistant über Zentrale.');
    assert.equal(caption([second,target,...rest,target]),unknown);
    assert.equal(caption([second,{...target,disabled_by:'user'}]),unknown);
    assert.equal(renderFixture(source,{adapter:false}).gateway([second,target],0,['sensor.hub']),unknown);
    assert.equal(caption([second,{...target,entities:rest.map(r=>r.entities[0]).concat('sensor.x','sensor.y')}]),unknown);
  }
});

test('Gateway evidence retires on a compact passive map without reviving after role, registry or visibility loss',()=>{
  for(const source of brainSources)for(const reason of ['actor','registry','hidden','detached','ticket','device','exception']){
    const v=renderFixture(source,{adapter:false}),hub='c'.repeat(32);
    const rows=[{id:'b'.repeat(32),name:'Sensor',entities:['sensor.b'],via_device_id:hub},
      {id:hub,name:'Zentrale',entities:['sensor.hub']}];
    assert.equal(v.gateway(rows,0),'Verbindung laut Home Assistant über Zentrale.');
    v.lose(reason);v.feed();v.restore();v.draw();
    assert.equal(v.note(),'Verbindung über ein Gateway nicht bestätigt.');
    assert.equal(v.remount(),'Verbindung über ein Gateway nicht bestätigt.');
    assert.equal(v.result().retired,false,'existing passive compact projection is unchanged');
    assert.equal(v.gateway(rows,0),'Verbindung laut Home Assistant über Zentrale.');
    assert.equal(v.gateway([rows[0]],0),'Verbindung über ein Gateway nicht bestätigt.');
  }
});

const gatewaySetter=(source,withGeneration=false)=>new Function('hass',
  slice(source,'    const old=this.ha;','    if(this.nativeUtility&&(old?.user?.id')+'this.ha=hass;'+
  (withGeneration?slice(source,'    if(old&&old.entities&&hass.entities&&old.entities!==hass.entities){','    this.syncExistingTimerSettings?.();'):''));
const gatewayOwner=source=>new Function('document','return ({'+slice(source,'  zoneBrainReadScope(anchor,seq){','  mountWorkspaceRuns(anchor,seq,shared=null')+'}).zoneBrainReadScope;')(new EventTarget());
test('Gateway proof follows the existing Mini read generation, with no lazy registry access or extra watch',async()=>{
  for(const source of zoneSources){
    const change=gatewaySetter(source),owner=gatewayOwner(source);
    const devices=new Proxy({},{get(){throw Error('no registry entry read');},ownKeys(){throw Error('no registry scan');}});
    let requests=0,proof,live=true,watches=0;
    const panel={isConnected:true,seq:1,anchor,dataset:{},brainOriginalAuthority:()=>()=>true,
      call(type,args){assert.equal(type,'workspace');assert.deepEqual(args,{anchor,include_device_scope:true,include_rule_parameters:true});requests++;return Promise.resolve({});}};
    const base={user:{id:'actor',is_admin:true},connection:{connected:true},areas:{},entities:{}};
    change.call(panel,{...base,devices});
    const shared=owner.call(panel,anchor,1);
    const receipt={onDenseReceipt:(_,current)=>{proof=current;}};
    await shared.readDeviceScope('media');
    change.call(panel,{...base,devices:{}});change.call(panel,{...base,devices});
    await shared.readDeviceScope('mini',receipt);
    assert.equal(typeof proof,'function');assert.equal(proof(),false,'replacement while cached invalidates the hop');assert.equal(requests,1);
    await shared.readDeviceScope('mini',receipt);change.call(panel,{...base,devices});assert.equal(proof(),true);
    change.call(panel,{...base,get devices(){throw Error('never invoke an accessor');}});
    assert.equal(proof(),false);assert.equal(requests,2);shared.dispose();
    change.call(panel,{...base,devices});
    change.call(panel,new Proxy(base,{getOwnPropertyDescriptor(){throw Error('descriptor unavailable');}}));
    assert.equal(panel.gatewayEpoch,null);
    panel.dataset.pilotAppShell='true';
    change.call(panel,{...base,watchNativeBrainScope(){watches++;return {ready:Promise.resolve(true),current:()=>live,stop(){}};}});
    const app=owner.call(panel,anchor,1);
    await app.readDeviceScope('mini',receipt);assert.equal(proof(),true);live=false;assert.equal(proof(),false);
    assert.equal(watches,1);assert.equal(requests,3);app.dispose();
  }
});

for(const [index,source] of zoneSources.entries()){
  const surface=index===0?'native':'App mirror';
  const initial={room:{labels:['work']}},withdrawn={room:{labels:[]}};
  const hub='c'.repeat(32),rows=[{id:'b'.repeat(32),name:'Licht',entities:['light.local'],via_device_id:hub},
    {id:hub,name:'Zentrale',entities:['sensor.hub']}];
  const unknown='Verbindung über ein Gateway nicht bestätigt.';
  const mounted='Verbindung laut Home Assistant über Zentrale.';
  function full(){return new Function('inAppShell','originalTicket',slice(source,'          const gatewayEpoch=this.gatewayEpoch;','          const originalTicket={')+
    'return ({'+slice(source,'                gatewayCurrent:()=>inAppShell?','                denseScopeCurrent:inAppShell?')+'}).gatewayCurrent;').call(this,false);}
  function setup(){
    const ticket=acceptedTicket(source),panel=Object.assign(ticket.panel,{anchor,dataset:{}});
    const change=gatewaySetter(source),base={...panel.ha,devices:{}};
    const setArea=areas=>change.call(panel,{...base,areas});
    setArea(initial);ticket.accept();assert.equal(ticket.selected(),true);
    const view=renderFixture(brainSources[index],{adapter:false,acceptedSelection:ticket.selected});
    return {panel,view,setArea,ticket,base,change};
  }
  test(surface+' Gateway area-only A→B→A before the pending Mini answer cannot bless that answer',async()=>{
    const {panel,view,setArea,ticket}=setup();
    const shared=gatewayOwner(source).call(panel,anchor,panel.seq);
    let answer,proof,requests=0;
    panel.call=(type,args)=>{requests++;assert.equal(type,'workspace');assert.deepEqual(args,{anchor,include_device_scope:true,include_rule_parameters:true});
      return new Promise(resolve=>{answer=resolve;});};
    const pending=shared.readDeviceScope('mini',{onDenseReceipt:(_,current)=>{proof=current;}});
    assert.equal(requests,1);setArea(withdrawn);setArea(initial);
    answer({device_scope:{devices:rows}});const receipt=await pending;
    assert.equal(ticket.selected(),true,'unchanged actor, entity and device references');
    assert.equal(view.gateway(receipt.device_scope.devices,0,[],proof),unknown);
    assert.equal(proof(),false);assert.equal(requests,1);shared.dispose();
  });
  test(surface+' Gateway mounted Full hint retires after area-only replacement, including A→B→A between feeds',()=>{
    for(const feedDuringLoss of [false,true]){
      const {panel,view,setArea,ticket}=setup(),proof=full.call(panel);
      assert.equal(view.gateway(rows,0,[],proof),mounted);
      setArea(withdrawn);
      if(feedDuringLoss){view.feed();assert.equal(view.note(),unknown);}
      setArea(initial);view.feed();view.draw();
      assert.equal(ticket.selected(),true);assert.equal(view.note(),unknown);
      assert.equal(proof(),false);assert.equal(view.remount(),unknown);
      assert.equal(view.gateway(rows,0,[],full.call(panel)),mounted);
    }
  });
  function entityRoundTrip(panel,missing,mid=()=>{}){
    const change=gatewaySetter(source,true),a=panel.ha,b={...a,entities:{}};
    if(missing)delete b.entities;
    change.call(panel,b);mid();change.call(panel,a);
    assert.equal(panel.nativeZoneMenuRegistry,missing?0:2,'existing truthy-only registry generation');
  }
  for(const missing of [true,false]){
    const transition=missing?'A→missing→A':'A→B→A';
    test(surface+' Gateway pending Mini rejects entities-only '+transition,async()=>{
      const {panel,ticket,view}=setup(),prior=full.call(panel),shared=gatewayOwner(source).call(panel,anchor,panel.seq);
      let reply,proof,reads=0;
      panel.call=(type,args)=>{assert.equal(type,'workspace');assert.deepEqual(args,{anchor,include_device_scope:true,include_rule_parameters:true});
        reads++;return new Promise(resolve=>{reply=resolve;});};
      const pending=shared.readDeviceScope('mini',{onDenseReceipt:(_,current)=>{proof=current;}});
      assert.equal(reads,1);entityRoundTrip(panel,missing);
      reply({device_scope:{devices:rows}});
      if(missing){
        const value=await pending;
        assert.equal(ticket.selected(),true,'ordinary authority is unchanged after a missing map');
        assert.equal(view.gateway(value.device_scope.devices,0,[],proof),unknown);
        assert.equal(proof(),false);
      }else{
        await assert.rejects(pending,/scope changed/);
        assert.equal(proof,undefined);
      }
      assert.equal(prior(),false);assert.equal(reads,1);shared.dispose();
    });
    test(surface+' Gateway mounted Full retires on entities-only '+transition,()=>{
      for(const feedDuringLoss of [false,true]){
        const {panel,ticket,view}=setup(),proof=full.call(panel);
        assert.equal(view.gateway(rows,0,[],proof),mounted);
        entityRoundTrip(panel,missing,()=>{if(feedDuringLoss){view.feed();assert.equal(view.note(),unknown);}});
        view.feed();view.draw();assert.equal(ticket.selected(),missing);
        assert.equal(view.note(),unknown);assert.equal(view.remount(),unknown);assert.equal(proof(),false);
        if(missing)assert.equal(view.gateway(rows,0,[],full.call(panel)),mounted);
      }
    });
  }
  test(surface+' Gateway requires all three own registry values and never touches contents or accessors',()=>{
    const {panel,base,change}=setup();
    let reads=0;
    const guarded=()=>new Proxy({},{get(){reads++;throw Error('entry');},ownKeys(){reads++;throw Error('keys');}});
    for(const key of ['entities','areas','devices']){
      const hass={...base,areas:guarded(),devices:guarded(),entities:guarded()};change.call(panel,hass);
      const proof=full.call(panel);assert.equal(proof(),true);
      const missing={...hass};delete missing[key];
      change.call(panel,Object.assign(Object.create({[key]:hass[key]}),missing));assert.equal(proof(),false);
      change.call(panel,hass);assert.equal(proof(),false);
      change.call(panel,{...hass,get [key](){reads++;return {};}});
      assert.equal(full.call(panel)(),false);
      for(const bad of [null,undefined,[],42,new Map(),new Date(0),Object.create({})]){change.call(panel,{...hass,[key]:bad});assert.equal(full.call(panel)(),false);}
    }
    assert.equal(reads,0);
  });
}
