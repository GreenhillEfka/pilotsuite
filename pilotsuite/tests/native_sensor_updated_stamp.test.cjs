'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
for (const source of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']) {
  test(source+' current sensor stamp is HA last_updated, not last_reported',()=>{
    const text=fs.readFileSync(path.join(root,source),'utf8');
    const begin=text.indexOf('  workspaceSensorSample('),end=text.indexOf('  workspaceSearchKey(',begin);
    assert(begin>=0&&end>begin);
    const methods=Function('return class {\n'+text.slice(begin,end)+'\n}')();
    const host=new methods();
    const entity='sensor.temp',row={entity,kind:'temperature',unit:'°C'};
    const updated='2026-12-24T11:00:00.000Z',reported='2026-12-24T11:05:00.000Z',next='2026-12-24T11:11:00.000Z';
    const sample={entity_id:entity,state:'21.5',attributes:{device_class:'temperature',unit_of_measurement:'°C'},last_updated:updated,last_reported:reported};
    const node={dataset:{},textContent:''},stamp={hidden:true,textContent:'',dateTime:'',removeAttribute(name){assert.equal(name,'datetime');this.dateTime='';}};
    host.ha={states:{[entity]:sample}};
    host.mountWorkspaceReading(node,row,{metric:true,stampNode:stamp});
    assert.equal(node.dataset.psSensorReading,entity);
    assert.equal(node.textContent,'21,5 °C');assert.equal(stamp.hidden,false);assert.equal(stamp.dateTime,updated);
    assert.match(stamp.textContent,/· Letzte Datenaktualisierung: /);
    assert.doesNotMatch(stamp.textContent,/Letzte Meldung:/);
    const initial=stamp.textContent;
    node.syncReading({[entity]:{...sample,last_reported:'2026-12-24T11:10:00.000Z'}});
    assert.equal(stamp.dateTime,updated);assert.equal(stamp.textContent,initial);
    node.syncReading({[entity]:{...sample,last_updated:next,last_reported:next}});
    assert.equal(stamp.dateTime,next);assert.notEqual(stamp.textContent,initial);
    for(const [invalid,expected] of [
      [{...sample,state:'unknown'},'Unbekannt (HA)'],
      [{...sample,state:'unknown',attributes:{...sample.attributes,restored:false,assumed_state:false}},'Unbekannt (HA)'],
      [{...sample,state:'unknown',attributes:undefined},'Nicht bestätigt'],
      [{...sample,state:'unknown',attributes:[]},'Nicht bestätigt'],
      [{...sample,state:'unknown',attributes:'bad'},'Nicht bestätigt'],
      [{...sample,state:'unknown',attributes:{...sample.attributes,restored:true}},'Nicht bestätigt'],
      [{...sample,state:'unknown',attributes:{...sample.attributes,restored:0}},'Nicht bestätigt'],
      [{...sample,state:'unknown',attributes:{...sample.attributes,assumed_state:undefined}},'Nicht bestätigt'],
      [{...sample,state:'unknown',attributes:Object.assign(Object.create({restored:false}),sample.attributes)},'Nicht bestätigt'],
      [Object.assign(Object.create({state:'unknown'}),{entity_id:entity,attributes:sample.attributes}),'Nicht bestätigt'],
      [Object.assign(Object.create({attributes:sample.attributes}),{entity_id:entity,state:'unknown'}),'Nicht bestätigt'],
      [{...sample,entity_id:'sensor.other',state:'unknown'},'Nicht bestätigt'],
      [null,'Nicht bestätigt'],
      [{...sample,state:'bad'},'Nicht bestätigt'],
      [{...sample,state:'unavailable'},'Nicht verfügbar'],
      [{...sample,attributes:{...sample.attributes,assumed_state:true}},'Nicht bestätigt'],
      [{...sample,attributes:{...sample.attributes,restored:true}},'Nicht bestätigt'],
      [{...sample,entity_id:'sensor.other'},'Nicht bestätigt'],
      [{...sample,attributes:{...sample.attributes,unit_of_measurement:'°F'}},'Einheit geändert']
    ]){
      node.syncReading({[entity]:{...sample}});
      assert.equal(stamp.dateTime,updated);assert.equal(stamp.hidden,false);
      node.syncReading(invalid?{[entity]:invalid}:{});assert.equal(node.textContent,expected);
      assert.equal(stamp.hidden,true);assert.equal(stamp.dateTime,'');assert.equal(stamp.textContent,'');
    }
  });
}

for(const source of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
  test(source+' exact current classless coverage rejects malformed known samples and removes stale timestamp',()=>{
    const text=fs.readFileSync(path.join(root,source),'utf8'),begin=text.indexOf('  workspaceSensorSample('),end=text.indexOf('  workspaceSearchKey(',begin);assert(begin>=0&&end>begin);
    const Methods=Function('return class {\n'+text.slice(begin,end)+'\n}')(),host=new Methods();
    const entity='sensor.coverage',row={entity,kind:'coverage',unit:'%'},stampAt='2026-12-24T11:00:00.000Z';
    const sample={entity_id:entity,state:'55',attributes:{unit_of_measurement:'%'},last_updated:stampAt};
    const node={dataset:{},textContent:''},stamp={hidden:true,textContent:'',dateTime:'',removeAttribute(k){assert.equal(k,'datetime');this.dateTime='';}},caption={hidden:false};
    host.ha={states:{[entity]:sample}};host.mountWorkspaceReading(node,row,{metric:true,stampNode:stamp,hideInvalid:caption});
    const valid=()=>{assert.equal(node.textContent,'55 %');assert.equal(stamp.hidden,false);assert.equal(stamp.dateTime,stampAt);assert.equal(caption.hidden,false);};valid();
    for(const attrs of [{unit_of_measurement:'%',device_class:null},{unit_of_measurement:'%',device_class:''},{unit_of_measurement:'%',restored:false,assumed_state:false}]){node.syncReading({[entity]:{...sample,attributes:attrs}});valid();}
    const invalid=[
      {...sample,attributes:{...sample.attributes,restored:0}},
      {...sample,attributes:{...sample.attributes,assumed_state:''}},
      {...sample,attributes:{...sample.attributes,device_class:0}},
      {...sample,attributes:{...sample.attributes,device_class:false}},
      {...sample,attributes:Object.assign(Object.create({device_class:null}),sample.attributes)},
      {...sample,attributes:Object.create({unit_of_measurement:'%'})},
      Object.assign(Object.create({state:'55'}),{entity_id:entity,attributes:sample.attributes,last_updated:stampAt}),
      Object.assign(Object.create({attributes:sample.attributes}),{entity_id:entity,state:'55',last_updated:stampAt}),
      {...sample,attributes:Object.assign(Object.create({restored:false}),sample.attributes)},
      {...sample,attributes:Object.assign([],sample.attributes)}
    ];
    for(const value of invalid){
      node.syncReading({[entity]:{...sample}});valid();node.syncReading({[entity]:value});
      assert.equal(node.textContent,'Nicht bestätigt');assert.equal(stamp.hidden,true);assert.equal(stamp.dateTime,'');assert.equal(stamp.textContent,'');assert.equal(caption.hidden,true);
    }
  });
}
