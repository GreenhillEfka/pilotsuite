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
function segment(text,start,end){
  const a=text.indexOf(start),b=text.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a&&text.indexOf(start,a+1)===-1,'exact renderer segment');
  return text.slice(a,b);
}
function passiveDeviceFixture(text){
  const coverRender=segment(text,'      for(const row of scopedCovers.filter(item=>selectedDevice.entities.includes(item.entity))){','\n      const mediaKeys=');
  const render=segment(text,'      const switchable=brainDeviceControlRows(selectedDevice,lights).slice(0,8);','\n    }\n    if(selected){\n      crumb(true,selected.name,');
  const update=segment(text,'    for(const [key,value] of deviceStateRows){','\n    if(manual){');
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
