const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

function panel(){
  let implementation;
  class Node {
    attachShadow(){this.shadowRoot={addEventListener(){}};}
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8'),{
    HTMLElement:Node,customElements:{get(){},define(_,element){implementation=element;}}
  });
  return new implementation();
}

test('zone and Brain share only zone-scoped confirmed runs without upgrading device evidence',async()=>{
  const workspace=panel(),anchor='binary_sensor.badbereich';
  const base={status:'confirmed_run',input:'binary_sensor.bad_sensor',rule:'automation.bad_licht',
    action_path:'action/3/choose/0',started:'2026-12-19T13:00:00Z',
    action_dispatch:'unconfirmed',effect:'unconfirmed',resolved_targets:['light.bad','unvalidated target']};
  workspace.call=async(op,scope)=>{
    assert.equal(op,'brain_runs');assert.equal(scope.anchor,anchor);
    return {runs:[null,{...base,effect:'confirmed'},{...base,action_path:'action/unknown'},base]};
  };
  workspace.ha={states:{'light.bad':{attributes:{friendly_name:'Badlicht'}}}};
  const rows=await workspace.workspaceRuns(anchor);
  assert.equal(rows.length,1);
  assert.equal(workspace.sameWorkspaceRun(rows[0],base),true);
  assert.equal(workspace.sameWorkspaceRun(rows[0],{...base,action_path:'action/7'}),false);
  assert.equal(workspace.sameWorkspaceRun(rows[0],{...base,started:'2026-12-19T13:00:01Z'}),false);
  assert.equal(workspace.sameWorkspaceRun(rows[0],null),false);

  assert.equal(workspace.workspaceRunText(rows[0]),'binary_sensor.bad_sensor → automation.bad_licht · Ziel aus Regelspur: Badlicht · Gerätebefehl und Wirkung nicht belegt.');
  assert.equal(base.resolved_targets.length,2,'shared formatting does not mutate the source response');
  workspace.call=async()=>({runs:[]});
  assert.equal((await workspace.workspaceRuns(anchor)).length,0);
  workspace.call=async()=>({error:'not permitted'});
  await assert.rejects(workspace.workspaceRuns(anchor),/nicht verfügbar/);
  workspace.call=async()=>{throw Error('Keine Verbindung');};
  await assert.rejects(workspace.workspaceRuns(anchor),/Keine Verbindung/);
});

test('live observation never promotes an older or reappearing run after a newer trace',()=>{
  const observation=panel().workspaceRunObservation();
  const run=(sec,id='0')=>({started:'2026-12-19T13:00:'+sec+'Z',rule:'automation.fixture_'+id,
    input:'sensor.probe',action_path:'action/3'});
  assert.equal(observation.hasBaseline,false);
  assert.equal(observation.observe(run('03')),'history');
  assert.equal(observation.observe(run('09')),'live');
  assert.equal(observation.observe(run('09')),'unchanged');
  assert.equal(observation.observe(run('04')),'history');
  assert.equal(observation.observe(run('09')),'history','a reappearing run has already been seen');
  assert.equal(observation.observe(run('09','1')),'history','same timestamp is not evidence of a newer run');
  assert.equal(observation.observe(run('10')),'live');
  assert.equal(observation.observe(null),'empty');
  assert.equal(observation.observe(run('08')),'history','absence cannot rewind freshness');
});

test('poll recovery starts with history; a successful empty baseline accepts a subsequent new run',()=>{
  const observation=panel().workspaceRunObservation();
  const run=sec=>({started:'2026-12-19T13:00:'+sec+'Z',rule:'automation.test',input:'sensor.probe',action_path:'action/0'});
  assert.equal(observation.observe(null),'empty');
  assert.equal(observation.hasBaseline,true);
  assert.equal(observation.observe(run('10')),'live');
  observation.lost();
  assert.equal(observation.hasBaseline,false);
  assert.equal(observation.observe(run('15')),'history');
  assert.equal(observation.observe(run('12')),'history');
  assert.equal(observation.observe(run('17')),'live');
});
