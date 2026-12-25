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
      [{...sample,state:'unknown'},'Nicht bestätigt'],
      [{...sample,state:'unavailable'},'Nicht verfügbar'],
      [{...sample,attributes:{...sample.attributes,assumed_state:true}},'Nicht bestätigt'],
      [{...sample,attributes:{...sample.attributes,restored:true}},'Nicht bestätigt'],
      [{...sample,entity_id:'sensor.other'},'Nicht bestätigt'],
      [{...sample,attributes:{...sample.attributes,unit_of_measurement:'°F'}},'Einheit geändert']
    ]){
      node.syncReading({[entity]:{...sample}});
      assert.equal(stamp.dateTime,updated);assert.equal(stamp.hidden,false);
      node.syncReading({[entity]:invalid});assert.equal(node.textContent,expected);
      assert.equal(stamp.hidden,true);assert.equal(stamp.dateTime,'');assert.equal(stamp.textContent,'');
    }
  });
}
