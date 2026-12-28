'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/native_brain.js'),'utf8');
const {brainDeviceControlRows}=vm.runInNewContext(src.replace(/^import .*\n/,'').replaceAll('export function','function')+'\n;({brainDeviceControlRows})',{});
test('device controls require exact visible zone membership and a supported domain',()=>{
  const members=['light.one','switch.one','light.other','sensor.one'].map(entity=>({entity}));
  const device={entities:['light.one','switch.one','light.unassigned','sensor.one']};
  assert.deepEqual(brainDeviceControlRows(device,members).map(row=>row.entity),['light.one','switch.one']);
  assert.deepEqual(brainDeviceControlRows(null,members),[]);
  assert.deepEqual(brainDeviceControlRows(device,[]),[]);
});

// Exercise the exact selected-device render statements and the corresponding
// ordinary state-feed update. No service, original, browser or HA transport.
const mirror=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/app-panel/brain-v7.js'),'utf8');
// Source slices are intentionally bounded by unique literal owner markers.
// A moved or ambiguous boundary is fixture drift, not permission to guess.
function segment(text,start,end,name){
  const unique=(marker,boundary)=>{
    const at=text.indexOf(marker);
    assert.ok(at>=0,name+': missing '+boundary+' boundary '+JSON.stringify(marker));
    assert.equal(text.indexOf(marker,at+1),-1,name+': ambiguous '+boundary+' boundary '+JSON.stringify(marker));
    return at;
  };
  const a=unique(start,'start'),b=unique(end,'end');
  assert.ok(b>=a+start.length,name+': end boundary must follow start');
  return text.slice(a,b);
}
function passiveDeviceFixture(text){
  const draw=segment(text,'\n  function drawLevel(focus,deferCameraPreview=false){\n','\n  }\n  regions.style.cssText=','drawLevel owner');
  const feed=segment(text,'\n  const updateSensors=states=>{\n','\n  };\n  return {\n    showZone,showOverview,','updateSensors owner');
  const coverRender=segment(draw,'      for(const row of scopedCovers.filter(item=>selectedDevice.entities.includes(item.entity))){','\n      const mediaKeys=','drawLevel cover reports');
  const render=segment(draw,'      const switchable=brainDeviceControlRows(selectedDevice,lights).slice(0,8);','\n    }\n    if(selected){\n      crumb(true,selected.name,','drawLevel device controls');
  const update=segment(feed,'    for(const [key,value] of deviceStateRows){','\n    // The marker and manual associations share the same exact current','updateSensors device state feed');
  return vm.runInNewContext(text.replace(/^import .*\n/,'').replaceAll('export function','function')+`\n;((embedded,lights,selectedDevice,createDeviceControl,scopedCovers=[])=>{
    const zone={key:'binary_sensor.fixture'},deviceStateRows=new Map();
    const elem=(tag,className,textContent='')=>({tag,className,textContent,children:[],attributes:{},dataset:{},
      get childElementCount(){return this.children.length;},append(...nodes){this.children.push(...nodes);},setAttribute(key,value){this.attributes[key]=value;}});
    const controls=elem('div','controls'),mapActions=elem('div','map-actions');
    const button=(parent,label,onClick)=>{const target=elem('button','',label);target.onClick=onClick;parent.append(target);return target;};
    const canOpenOriginalEntity=()=>false;
    ${coverRender}
    ${render}
    return {mapActions,controls,update(states){${update}\n},reports:()=>[...deviceStateRows].map(([entity,node])=>({entity,text:node.textContent}))};
  })`,{});
}

test('selected-device source extraction rejects moved or ambiguous boundaries inside their exact owner',()=>{
  const start='    for(const [key,value] of deviceStateRows){';
  const end='\n    // The marker and manual associations share the same exact current';
  const ownerStart='\n  const updateSensors=states=>{\n';
  const ownerEnd='\n  };\n  return {\n    showZone,showOverview,';
  for(const text of [src,mirror]){
    // These are inert string mutations of each actual mirror, not product edits.
    assert.equal(typeof passiveDeviceFixture(text+end+'\n'),'function','the unrelated comment outside the owner is not its boundary');
    assert.throws(()=>passiveDeviceFixture(text.replace(end,end+end)),/updateSensors device state feed: ambiguous end boundary/);
    assert.throws(()=>passiveDeviceFixture(text.replace(ownerStart,ownerStart+end+'\n')),/updateSensors device state feed: ambiguous end boundary/);
    assert.throws(()=>passiveDeviceFixture(text.replace(start,'    /*'+start+'*/\n'+start)),/updateSensors device state feed: ambiguous start boundary/);
    assert.throws(()=>passiveDeviceFixture(text.replace(end,'\n    // relocated marker')+end+'\n'),/updateSensors device state feed: missing end boundary/);
    assert.throws(()=>passiveDeviceFixture(text.replace(start,'    for (const [key,value] of deviceStateRows){')+'\n/*'+start+'*/\n'),/updateSensors device state feed: missing start boundary/);
    assert.throws(()=>passiveDeviceFixture(text.replace(ownerStart,'\n/*'+ownerStart+'*/\n'+ownerStart)),/updateSensors owner: ambiguous start boundary/);
    assert.throws(()=>passiveDeviceFixture(text.replace(ownerEnd,ownerEnd+'/*'+ownerEnd+'*/')),/updateSensors owner: ambiguous end boundary/);
  }
  assert.throws(()=>segment('end start','start','end','reversed test'),/reversed test: end boundary must follow start/);
});

const same=(actual,expected)=>assert.deepEqual(JSON.parse(JSON.stringify(actual)),expected);
const deviceRows=[{entity:'light.local',name:'Licht'},{entity:'switch.generic',name:'Schalter'},
  {entity:'light.foreign',name:'Fremdes Licht'},{entity:'sensor.local',name:'Sensor'}];
const grouped={entities:['light.local','switch.generic','light.unassigned','sensor.local']};
const state=(id,value,attributes={})=>({entity_id:id,state:value,attributes});
const currentStates={'light.local':state('light.local','on',{brightness:128}),
  'switch.generic':state('switch.generic','off',{device_class:'switch'}),'light.foreign':state('light.foreign','on'),
  'light.unassigned':state('light.unassigned','on'),'sensor.local':state('sensor.local','24')};
const sharedReport=[{entity:'light.local',text:'Ein · 50 %'},{entity:'switch.generic',text:'Aus'}];

test('Full and Mini selected-device passive reports do not depend on a control adapter',()=>{
  assert.equal(src,mirror,'native and App Brain mirror is exact');
  for(const [,text] of [['native',src],['app',mirror]]){
    const mount=passiveDeviceFixture(text);
    for(const embedded of [false,true])for(const mode of ['absent','none','light-only','all']){
      const factoryCalls=[],adapter=mode==='absent'?undefined:(anchor,row)=>{
        factoryCalls.push([anchor,row.entity]);return mode==='all'||mode==='light-only'&&row.entity==='light.local'?{entity:row.entity}:null;};
      const view=mount(embedded,deviceRows,grouped,adapter);view.update(currentStates);
      same(view.reports(),sharedReport);
      same(factoryCalls,mode==='absent'?[]:[['binary_sensor.fixture','light.local'],['binary_sensor.fixture','switch.generic']]);
      const expected=({absent:[],none:[],'light-only':['light.local'],all:['light.local','switch.generic']})[mode];
      same(view.controls.children.flatMap(section=>section.children.flatMap(row=>row.children.map(control=>control.entity))),expected);
      const summaries=view.mapActions.children.filter(row=>row.className==='brain-device-state-summary');
      assert.equal(summaries.length,1);
      assert.equal(summaries[0].children[1].attributes['aria-label'],'Von Home Assistant gemeldeter Gerätezustand');
      assert.equal(summaries[0].children[1].children.length,2);
    }
  }
});

test('selected-device report uses own exact HA state identity and retires unknown or stale values',()=>{
  for(const text of [src,mirror])for(const embedded of [false,true]){
    const view=passiveDeviceFixture(text)(embedded,deviceRows,grouped,()=>null);
    view.update(currentStates);same(view.reports(),sharedReport);
    for(const sample of [undefined,state('light.other','on',{brightness:128}),{state:'on',attributes:{brightness:128}},
      Object.assign(Object.create({entity_id:'light.local'}),{state:'on',attributes:{brightness:128}}),
      state('light.local','unknown'),state('light.local','unavailable'),state('light.local','on',{restored:true,brightness:128}),
      state('light.local','on',{assumed_state:true,brightness:128})]){
      view.update({...currentStates,'light.local':sample});same(view.reports(),[{entity:'light.local',text:'Nicht verfügbar'},{entity:'switch.generic',text:'Aus'}]);
    }
    const inherited=Object.create({'light.local':currentStates['light.local']});inherited['switch.generic']=currentStates['switch.generic'];
    view.update(inherited);same(view.reports(),[{entity:'light.local',text:'Nicht verfügbar'},{entity:'switch.generic',text:'Aus'}]);
    view.update({...currentStates,'light.local':state('light.local','off',{brightness:128}),'switch.generic':state('switch.generic','on')});
    same(view.reports(),[{entity:'light.local',text:'Aus'},{entity:'switch.generic',text:'Ein'}]);
    assert.equal(view.controls.children.length,0,'passive values never establish adapter authority');
  }
});

test('same current selected-device reporting limit and identity in both layouts',()=>{
  const members=Array.from({length:10},(_,i)=>({entity:'light.l'+i,name:'L'+i}));
  const device={entities:members.map(row=>row.entity)};
  for(const text of [src,mirror])for(const embedded of [false,true]){
    const mount=passiveDeviceFixture(text),view=mount(embedded,members,device,undefined);
    same(view.reports().map(row=>row.entity),members.slice(0,8).map(row=>row.entity));
    const empty=mount(embedded,[{entity:'light.foreign',name:'Foreign'}],device,undefined);
    same(empty.reports(),[]);assert.equal(empty.mapActions.children.length,0);assert.equal(empty.controls.children.length,0);
  }
});

test('selected-device controls follow exact Zone group ID order before the same eight-row cap, not names or denied-state reorder',()=>{
  const ids=['switch.zz','light.zz','switch.cc','light.mm','light.e','switch.bb','light.d','switch.aa','light.c','light.b','switch.za','light.aa'];
  const members=ids.map((entity,i)=>({entity,name:'Appliance '+String(i).padStart(2,'0')}));
  const device={entities:[...ids].reverse().concat(['light.unassigned','sensor.local'])};
  const outside=[{entity:'light.foreign',name:'A'},{entity:'sensor.local',name:'Sensor'}];
  const known=[...members,...outside];
  const paths=['../../custom_components/pilotsuite_single_action/zone.js','../pilotsuite/web/app-panel/zone-v27.js'];
  const canonical=['light.aa','light.b','light.c','light.d','light.e','light.mm','light.zz','switch.aa'];
  for(const file of paths){
    const text=fs.readFileSync(path.resolve(__dirname,file),'utf8'),start=text.indexOf('function psCompactDeviceLayout('),end=text.indexOf('// One compact shell',start);
    assert.ok(start>=0&&end>start);
    const compact=new Function(text.slice(start,end)+';return psCompactDeviceLayout;')();
    const admitted=new Map(members.map(row=>[row.entity,row]));
    const group=compact(admitted,[{id:'a'.repeat(32),entities:[...ids].reverse(),current:()=>true}]);
    same(group.primary.get('light.aa').entities.slice(0,8),canonical);
  }
  for(const text of [src,mirror])for(const embedded of [false,true]){
    const attempted=[],adapter=(anchor,row)=>{attempted.push([anchor,row.entity]);return row.entity==='light.aa'?null:{entity:row.entity};};
    const view=passiveDeviceFixture(text)(embedded,known,device,adapter);
    const states=Object.fromEntries(known.map(row=>[row.entity,state(row.entity,row.entity==='light.aa'?'unknown':'off')]));
    view.update(states);same(attempted,canonical.map(entity=>['binary_sensor.fixture',entity]));
    same(view.reports().map(row=>row.entity),canonical);
    same(view.reports().map(row=>row.text),['Nicht verfügbar',...Array(7).fill('Aus')]);
    same(view.controls.children.flatMap(section=>section.children.flatMap(row=>row.children.map(control=>control.entity))),canonical.slice(1));
    same(known.map(row=>row.entity),[...ids,'light.foreign','sensor.local']);
    same(device.entities,[...ids].reverse().concat(['light.unassigned','sensor.local']));
    const passive=passiveDeviceFixture(text)(embedded,known,device,()=>null);
    same(passive.reports().map(row=>row.entity),canonical);assert.equal(passive.controls.children.length,0);
  }
});


test('all selected-device summary branches require an own data entity ID, never invoking accessors',()=>{
  const cover={entity:'cover.local',name:'Rollo',kind:'blind'};
  const group={entities:[...grouped.entities,'cover.local']};
  const members=[...deviceRows,cover];
  for(const text of [src,mirror])for(const embedded of [false,true]){
    const view=passiveDeviceFixture(text)(embedded,members,group,()=>null,[cover]);
    const valid={...currentStates,'cover.local':state('cover.local','open',{device_class:'blind',current_position:50})};
    const validReports=[{entity:'cover.local',text:'Offen · 50 %'},...sharedReport];
    view.update(valid);same(view.reports(),validReports);
    for(const entity of ['cover.local','light.local']){
      const expected=validReports.map(row=>row.entity===entity?{entity,text:'Nicht verfügbar'}:row);
      const sample=valid[entity];const inherited=Object.assign(Object.create({entity_id:entity}),{state:sample.state,attributes:sample.attributes});
      view.update({...valid,[entity]:inherited});same(view.reports(),expected);
      let calls=0;const accessor=Object.defineProperty({state:sample.state,attributes:sample.attributes},'entity_id',{get(){calls++;return entity;},enumerable:true});
      view.update({...valid,[entity]:accessor});same(view.reports(),expected);assert.equal(calls,0,'identity getter must not run');
    }
  }
});
