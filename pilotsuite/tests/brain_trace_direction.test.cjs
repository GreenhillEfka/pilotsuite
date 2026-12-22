'use strict';
const {readFileSync}=require('node:fs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=readFileSync(process.env.BRAIN_SCENE || __dirname+'/../pilotsuite/web/brain-scene.js','utf8');
const {brainTraceDirection,brainDecisionEvidence}=vm.runInNewContext(source+'\n;({brainTraceDirection,brainDecisionEvidence})',{});
test('arrow ends at the rule and vanishes on projection overlap',()=>{
  const geometry=brainTraceDirection({x:0,y:0,r:4},{x:40,y:0,r:4});
  assert.match(geometry,/^M6 0 L34 0 M24 5\.5 L34 0 L24 -5\.5$/);
  assert.equal(brainTraceDirection({x:0,y:0,r:4},{x:8,y:0,r:4}),'');
});
test('close attested nodes retain a short line without inventing direction',()=>{
  const from={x:0,y:0,r:4},near={x:8,y:0,r:4},overlap={x:0,y:0,r:4};
  assert.equal(brainTraceDirection(from,near,true),'M0 0 L8 0');
  assert.equal(brainTraceDirection(from,near,false),'');
  assert.equal(brainTraceDirection(from,overlap,true),'');
});
test('device receipt alone does not grant direction',()=>{
  const graph={schema:'pilotsuite-decision-graph/1',events:[{kind:'neuron'},{kind:'output_report'}],edges:[]};
  const empty=brainDecisionEvidence(graph);
  assert.equal(empty.output,true);
  assert.equal(empty.synapse,false);
  graph.events.splice(1,0,{kind:'synapse'});
  assert.equal(brainDecisionEvidence(graph).synapse,false);
  graph.edges=[{kind:'trace_attested_branch',from:'neuron',to:'synapse'}];
  assert.equal(brainDecisionEvidence(graph,1).synapse,false);
  assert.equal(brainDecisionEvidence(graph,2).synapse,true);
});
