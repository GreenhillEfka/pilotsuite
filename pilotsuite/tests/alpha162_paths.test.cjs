const assert=require('node:assert/strict');
const test=require('node:test');
const graphCode=()=>import('../pilotsuite/web/rule-flow-visual.mjs');

function doc(){
  return {createElement(tag){
    return {tag,children:[],attrs:{},events:new Map(),isConnected:false,
      setAttribute(k,v){this.attrs[k]=v;},
      append(...nodes){this.children.push(...nodes);},
      addEventListener(k,f){this.events.set(k,f);},
      removeEventListener(k,f){if(this.events.get(k)===f)this.events.delete(k);},
      toggle(open){this.open=open;this.events.get('toggle')?.();},
      set innerHTML(_){assert.fail('Only literal labels');}
    };
  }};
}
const walk=tree=>[tree,...tree.children.flatMap(walk)];
const match=(tree,cls)=>walk(tree).filter(x=>x.className===('ps-rule-flow__'+cls));
async function input(count=12){
  const {projectRuleFlow}=await import('../pilotsuite/web/passive_rule_flow.mjs');
  const {makeRuleFlowGraphFixture}=await import('./new_domain/rule-flow-visual.test.mjs');
  const fresh=makeRuleFlowGraphFixture();
  const first=fresh.rules[0];
  fresh.rules=Array.from({length:count},(_,i)=>i?{...first,rule_id:'peer-'+i}:first);
  return projectRuleFlow(fresh);
}
test('Large zone retains every rule identity, renders a selected path once and keeps its exact evidence',async()=>{
  const {renderRuleFlowGraph:render}=await graphCode(),graph=await input();
  const before=JSON.stringify(graph),tree=render(doc(),graph,graph.scope);
  const articles=match(tree,'rule');
  assert.deepEqual(articles.map(a=>a.attrs['data-rule-id']),graph.rules.map(r=>r.rule_id));
  assert.equal(match(tree,'node').length,0);
  assert.equal(match(tree,'edge').length,0);
  const paths=match(tree,'path');
  assert.equal(paths.length,12);
  for(const p of paths)p.isConnected=true;
  const path=paths[0];
  path.toggle(false);
  assert.equal(match(tree,'node').length,0);
  path.toggle(true);
  assert.equal(match(tree,'node').length,5);
  assert.equal(match(tree,'edge').length,6);
  assert.equal(match(articles[1],'edge').length,0);
  assert.equal(match(path,'current-active').length,2);
  assert.ok(match(path,'edge-label').some(x=>x.textContent==='Rückkante'));
  path.toggle(false);path.toggle(true);
  assert.equal(match(tree,'edge').length,6);
  paths[1].toggle(true);
  assert.equal(match(tree,'edge').length,12);
  assert.equal(match(paths[1],'current-active').length,0);
  assert.equal(JSON.stringify(graph),before);
});
test('Detached disclosure cannot fill stale content, unselected scopes and malformed paths stay neutral',async()=>{
  const {renderRuleFlowGraph:render}=await graphCode(),graph=await input(),tree=render(doc(),graph,graph.scope);
  match(tree,'path')[0].toggle(true);
  assert.equal(match(tree,'node').length,0);
  const foreign=render(doc(),graph,{...graph.scope,snapshot_id:'next'});
  assert.equal(foreign.attrs['data-rule-flow-status'],'unavailable');
  const broken=structuredClone(graph);
  broken.rules.at(-1).edges[0].to_node_id='missing';
  assert.equal(render(doc(),broken,graph.scope).attrs['data-rule-flow-status'],'unavailable');
});
test('Small graphs retain their direct view, no additional disclosure',async()=>{
  const {renderRuleFlowGraph:render}=await graphCode(),graph=await input(2);
  const tree=render(doc(),graph,graph.scope);
  assert.equal(match(tree,'path').length,0);
  assert.equal(match(tree,'edge').length,12);
});
