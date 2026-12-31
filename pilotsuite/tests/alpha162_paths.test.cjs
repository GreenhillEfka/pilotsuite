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
async function input(count=12,caption){
  const {projectRuleFlow}=await import('../pilotsuite/web/passive_rule_flow.mjs');
  const {makeRuleFlowGraphFixture}=await import('./new_domain/rule-flow-visual.test.mjs');
  const fresh=makeRuleFlowGraphFixture();
  const first=fresh.rules[0];
  if(caption)first.nodes.find(n=>n.node_id==='c1').label=caption;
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

for(const size of [2,12])test('Helper labels follow the same node at every endpoint without remounting ('+size+' rules)',async()=>{
  const {renderRuleFlowGraph,refreshRuleLabels}=await graphCode();
  const initial='Dauer · gemeldet 5 min',latest='Dauer · gemeldet 7 min';
  const graph=await input(size,initial),before=JSON.stringify(graph);
  const tree=renderRuleFlowGraph(doc(),graph,graph.scope);
  const [article,peer]=match(tree,'rule');
  const open=a=>{
    const path=match(a,'path')[0];
    if(path){path.isConnected=true;path.toggle(true);}
  };
  const verify=(a,label)=>{
    assert.equal(match(a,'node-label').filter(n=>n.textContent===label).length,1);
    // c1 is both source and destination, including both ends of a self-loop.
    for(const edge of match(a,'edge')){
      const endpoints=match(edge,'endpoint-label');
      for(const [i,attr] of ['data-from-node-id','data-to-node-id'].entries()){
        const key=edge.attrs[attr],original=graph.rules[0].nodes.find(n=>n.node_id===key);
        assert.equal(endpoints[i].textContent,key==='c1'?label:original.label);
      }
    }
  };
  if(size===12){
    const labels=new Map([['c1','Dauer · gemeldet 6 min']]);
    refreshRuleLabels(article,labels);
    labels.set('c1','nicht übernommen');
    refreshRuleLabels(article,new Map([['c1',latest]]));
    assert.equal(match(article,'node').length,0);
    open(article);verify(article,latest);
  }else verify(article,initial);
  open(peer);verify(peer,initial);
  const elements=walk(tree);
  const literal=latest+' <span>HA</span>';
  refreshRuleLabels(article,new Map([['c1',literal],['c2',' '],['missing','kein neuer Knoten']]));
  verify(article,literal);verify(peer,initial);
  const path=match(article,'path')[0];
  if(path)path.toggle(false);
  refreshRuleLabels(article,new Map([['c1','Dauer · unbekannt'],['isolated','Separat · gemeldet 0 min']]));
  open(article);verify(article,'Dauer · unbekannt');
  assert(match(article,'node-label').some(n=>n.textContent==='Separat · gemeldet 0 min'));
  verify(peer,initial);
  const after=walk(tree);
  assert.equal(after.length,elements.length);
  after.forEach((element,i)=>assert.strictEqual(element,elements[i]));
  assert.equal(JSON.stringify(graph),before);
});
