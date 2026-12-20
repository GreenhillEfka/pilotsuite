const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

test('an active path requires the exact authorized HA state contexts and matching timestamps in the browser and server',()=>{
  let panel;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8'),{
    HTMLElement:class {}, customElements:{get(){},define(_,element){panel=element}},
  });
  const filter=panel.prototype.currentBrainActivePaths;
  const row={
    input:'binary_sensor.fixture_motion',rule:'automation.fixture',
    timer:'timer.fixture',light:'light.fixture',finishes_at:'2026-12-20T15:40:00+00:00',
    timer_context:'fixture-context',light_context:'fixture-context',
    timer_updated:'2026-12-20T15:37:05.321000+00:00',light_updated:'2026-12-20T15:37:06.321987+00:00',
  };
  const context={id:'fixture-context'};
  const same={'timer.fixture':{last_updated:'2026-12-20T15:37:05.321Z',context},
    'light.fixture':{last_updated:'2026-12-20T15:37:06.321Z',context}};
  const length=(rows,snapshot=same)=>filter.call({},rows,snapshot).length;
  assert.equal(length([row]),1);
  assert.equal(length([{...row,light_updated:null}]),0,'old server response without state version');
  assert.equal(length([row],{...same,'light.fixture':{...same['light.fixture'],context:{id:'manual'}}}),0,
    'even a same-millisecond manual update invalidates an in-flight reply');
  assert.equal(length([row],{...same,'light.fixture':{last_updated:'2026-12-20T15:37:06.321988+00:00',context}}),0,
    'full precision is preserved when the client provides it');
  assert.equal(length([{...row,light_context:null}]),0,'milliseconds without a verified context never qualify');
  assert.equal(length([row],{...same,'timer.fixture':{last_updated:'2026-12-20T15:37:05.320999Z',context}}),0,
    'unchanged timer end alone does not qualify');
  assert.equal(length([row],{'timer.fixture':same['timer.fixture']}),0,'never promote partially readable states');
  assert.equal(length(Array(65).fill(row)),0,'reject oversized lists');
});
