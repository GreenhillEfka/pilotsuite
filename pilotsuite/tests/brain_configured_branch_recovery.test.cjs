'use strict';const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{test}=require('node:test');
for(const file of ['../../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/web/app-panel/brain-v7.js']){
 const raw=fs.readFileSync(path.resolve(__dirname,file),'utf8').replace(/^import .*\n/gm,'').replaceAll('export function','function'),get=name=>vm.runInNewContext(raw+'\n;'+name,{}),associations=get('brainRuleAssociations'),caption=get('brainConfiguredPathLabel');
 const rule='automation.fixture',scope=['global','action/0/choose/0','action/0/choose/0/sequence/0/if','action/0/choose/0/sequence/0/then/0','action/1/repeat/while','action/2/parallel/0','action/3'];
 const paths=['action/0/choose/0/sequence/0/then/1','action/0/choose/0/sequence/0/else/0','action/0/choose/0/sequence/1','action/0/choose/1/sequence/0','action/0/default/0','action/1/repeat/sequence/0','action/2/parallel/1','action/4'];
 const record={entity:rule,steps:paths.map(path=>({path,targets:['light.fixture']})),conditions:scope.map(scope=>({scope,items:[{kind:'state',entities:['binary_sensor.fixture'],state:'on'}]}))};
 test(file+' actual configured branch associations stay exact scope and later sequence sibling',()=>{
  const result=JSON.parse(JSON.stringify(associations(record,[],paths)));
  assert.deepEqual(result.links,[['condition:global',rule],...paths.slice(0,3).map(p=>['condition:'+scope[1],'branch:'+p]),...paths.slice(0,2).map(p=>['condition:'+scope[2],'branch:'+p]),['condition:'+scope[3],'branch:'+paths[0]],['condition:'+scope[4],'branch:'+paths[5]],['condition:'+scope[6],'branch:'+paths[7]]]);
  assert(!result.links.some(([from,to])=>from==='condition:'+scope[5]||from==='condition:'+scope[1]&&(to.endsWith('choose/1/sequence/0')||to.endsWith('default/0'))));
  const paged=JSON.parse(JSON.stringify(associations(record,[],[paths[3],paths[4]])));assert.deepEqual(paged.links,[['condition:global',rule]]);assert(!paged.nodes.some(row=>row.key==='condition:'+scope[1]));
  const disabled={...record,conditions:[{scope:scope[1],items:[{kind:'disabled'}]}]},neutral=JSON.parse(JSON.stringify(associations(disabled,[],paths)));assert.deepEqual(neutral.links,[]);assert.equal(neutral.nodes.length,1);assert(neutral.nodes[0].label.includes('deaktiviert'));
  assert.equal(caption('action/0/choose/0/sequence/10'),'Aktion 1 · Auswahl 1 · Schritt 11');assert.equal(caption('action/0/choose/foo/sequence/0'),'');
 });
}
