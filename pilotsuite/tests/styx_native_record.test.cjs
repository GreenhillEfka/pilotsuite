const {readFileSync} = require('node:fs');
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = readFileSync(__dirname+'/../pilotsuite/web/chat.js','utf8').split('// Explicit Brain handoff.')[1];
const zone='a'.repeat(64), selection='b'.repeat(64);

test('Styx reads only exact opaque selection; stale evidence clears on navigation', async () => {
  const events={}, nodes=new Map(), calls=[];
  class Node {
    focus() {}
    replaceChildren(...children) { this.children=children; }
  }
  const byId=id=>{if (!nodes.has(id)) nodes.set(id,new Node()); return nodes.get(id);};
  const location={hash:'#native-record/'+zone+'/'+selection};
  vm.runInNewContext('//'+source,{location, productChat:true, byId, URLSearchParams, AbortController,
    document:{createElement:()=>new Node()}, addEventListener:(key,fn)=>{events[key]=fn;},
    setTimeout, clearTimeout, brainDecisionEvidence:()=>({neuron:true,synapse:true,
      events:[{kind:'synapse',observed_at:'time',description:'geprüft'}]}),
    fetch:async (url, opts)=>{calls.push([url,opts]); return {ok:true,json:async()=>({status:'current',graph:{mode:'recording'}})};}
  });
  await new Promise(setImmediate);
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],'api/v1/brain/reviewed-playback?zone='+zone+'&selection='+selection);
  assert.match(byId('styx-native-status').textContent,/keine physische Wirkung/);
  assert.match(byId('styx-native-rows').children[0].textContent,/Belegter Regelzweig/);
  location.hash='#native-record/invalid';
  await events.hashchange();
  assert.equal(calls.length,1);
  assert.equal(byId('styx-native-record').hidden,true);
  assert.equal(byId('styx-native-rows').children.length,0);
});
