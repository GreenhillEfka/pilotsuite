'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(process.env.BRAIN_JS || __dirname+'/../pilotsuite/web/brain-galaxy.js','utf8');
const laneCode = source.slice(source.indexOf('  const evidenceLabels ='),source.indexOf('  function reviewedPlayback('));
const element = (_tag,text) => ({
  text,dataset:{},children:[],classList:{add(){}},
  append(...children){this.children.push(...children)},
  replaceChildren(...children){this.children=children},
});
const lane = vm.runInNewContext(laneCode+'; evidenceLane',{element});

test('missing branch and device never look confirmed even when the sensor pulsed',()=>{
  const root=element();
  lane(root,{neuron:true,synapse:false,output:false,events:[
    {kind:'neuron',description:'Source'},
    {kind:'synapse',description:'Unattested'},
  ]});
  assert.equal(root.children.length,3);
  assert.deepEqual(root.children.map(n=>n.dataset.proven),['true','false','false']);
  assert.equal(root.children[1].children[1].text,'Nicht belegt');
  assert.equal(root.children[1].children.length,2);
});
test('a confirmed device receipt is shown separately and does not confirm the rule',()=>{
  const root=element();
  lane(root,{neuron:true,synapse:false,output:true,events:[{kind:'output_report',description:'Independently reported'}]});
  assert.equal(root.children[2].children[2].text,'Independently reported');
  assert.equal(root.children[1].dataset.proven,'false');
});
