/**
 * Shared detached, passive visual rule-flow component for module pane / Brain.
 * Consumes an existing RuleFlow projection, never creates graph relationships.
 * The caller selects the exact current module scope. No state or actions here.
 */
const SCOPE=['zone_id','revision','snapshot_id','module_id'];
const KINDS={trigger:'Auslöser',condition:'Bedingung',action:'Aktion'};
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(v));
const id=v=>typeof v==='string'&&v.length>0&&v.trim()===v;
const text=v=>typeof v==='string'&&v.trim().length>0;
const rev=v=>id(v)||(Number.isSafeInteger(v)&&v>=0);
const arr=v=>Array.isArray(v)&&Array.from({length:v.length},(_,i)=>i).every(i=>Object.hasOwn(v,i));
const exact=(v,ks)=>plain(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const scopeOK=v=>exact(v,SCOPE)&&rev(v.revision)&&['zone_id','snapshot_id','module_id'].every(k=>id(v[k]));
const sameScope=(a,b)=>scopeOK(a)&&scopeOK(b)&&SCOPE.every(k=>a[k]===b[k]);
const uniqueIds=a=>arr(a)&&a.every(id)&&new Set(a).size===a.length;

function checkElement(element,rule,evidence) {
  if(!plain(element)||element.configured!==true||!uniqueIds(element.historical_evidence)||
      !plain(element.current)||!['active_evidenced','unknown'].includes(element.current.state)||
      !uniqueIds(element.current.evidence_ids)||!arr(element.current.reasons)||
      !element.current.reasons.every(text)||
      (element.current.state==='active_evidenced'&&!element.current.evidence_ids.length)) return false;
  const matches=(evidenceId,state)=>{
    const row=evidence.get(evidenceId);
    return row&&row.rule_id===rule.rule_id&&row.rule_revision===rule.rule_revision&&row.state===state;
  };
  return element.historical_evidence.every(e=>matches(e,'historical_observed'))&&
    element.current.evidence_ids.every(e=>matches(e,element.current.state));
}

// Index only declared identities for exact endpoint/evidence lookup.
// No traversal, inferred node, inferred edge, propagation or action state.
function inspect(graph,scope) {
  if(!plain(graph)||graph.schema!=='pilotsuite.passive-rule-flow/1'||!sameScope(graph.scope,scope)||
      !arr(graph.rules)||!arr(graph.evidence)) return null;
  const evidence=new Map();
  for(const row of graph.evidence){
    if(!plain(row)||!id(row.evidence_id)||evidence.has(row.evidence_id)||!id(row.rule_id)||
        !rev(row.rule_revision)||!['historical_observed','active_evidenced','unknown'].includes(row.state))return null;
    evidence.set(row.evidence_id,row);
  }
  const ids=new Set(), views=[];
  for(const rule of graph.rules){
    if(!plain(rule)||!id(rule.rule_id)||ids.has(rule.rule_id)||!rev(rule.rule_revision)||
        !text(rule.label)||!arr(rule.nodes)||!arr(rule.edges))return null;
    ids.add(rule.rule_id);
    const nodes=new Map(),edges=new Set();
    for(const node of rule.nodes){
      if(!checkElement(node,rule,evidence)||!id(node.node_id)||nodes.has(node.node_id)||
          !Object.hasOwn(KINDS,node.kind)||!text(node.label))return null;
      nodes.set(node.node_id,{node_id:node.node_id,kind:node.kind,label:node.label,targets:[]});
    }
    for(const edge of rule.edges){
      if(!checkElement(edge,rule,evidence)||!id(edge.edge_id)||edges.has(edge.edge_id)||
          !nodes.has(edge.from_node_id)||!nodes.has(edge.to_node_id)||
          (edge.label!==null&&!text(edge.label)))return null;
      edges.add(edge.edge_id);
    }
    views.push({rule,nodes}); // source rule and its own display labels
  }
  return views;
}

// Fixed local presentation only; never interpolate caller strings into CSS.
const STYLE={
  section:'display:grid;gap:.75rem;min-width:0;overflow-wrap:anywhere',
  article:'display:grid;gap:.55rem;border:1px solid var(--divider-color,#8886);border-radius:.7rem;padding:.7rem;min-width:0',
  grid:'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.5rem;list-style:none;padding:0;margin:0',
  list:'display:grid;gap:.55rem;list-style:none;padding:0;margin:0',
  card:'border:1px solid var(--divider-color,#8886);border-radius:.5rem;padding:.5rem;min-width:0;overflow-wrap:anywhere',
  edge:'display:grid;gap:.35rem;border:1px solid var(--divider-color,#8886);border-radius:.5rem;padding:.5rem;min-width:0',
  flow:'display:flex;align-items:center;gap:.4rem;flex-wrap:wrap;min-width:0',
  endpoint:'flex:1 1 8rem;min-width:0;padding:.3rem .5rem;border:1px solid var(--divider-color,#8886);border-radius:.35rem;overflow-wrap:anywhere',
  arrow:'flex:0 0 auto;font-size:1.3rem;font-weight:600;margin:0',
  row:'display:flex;gap:.35rem;flex-wrap:wrap;align-items:flex-start',
  badge:'font-size:.82rem;margin:0;padding:.16rem .35rem;border-radius:.3rem;overflow-wrap:anywhere',
  configured:'border:1px dashed var(--divider-color,#888)',
  historical:'border:1px dashed #8290a1',
  historicalNone:'border:1px solid var(--divider-color,#888)',
  current:'border:2px dotted #138c80;font-weight:600',
  unknown:'border:1px solid var(--divider-color,#888);font-weight:500',
  title:'font-weight:600;margin:.05rem 0',
  muted:'font-size:.86rem;margin:.05rem 0',
};
function create(document,tag,cls,content,style){
  const node=document.createElement(tag);
  node.className=cls;
  if(content!==undefined)node.textContent=content;
  if(style)node.setAttribute('style',style);
  return node;
}
function evidenceBorder(element){
  if(element.current.state==='active_evidenced') return ';border-inline-start:.28rem dotted #138c80';
  if(element.historical_evidence.length) return ';border-inline-start:.28rem dashed #8290a1';
  return ';border-inline-start:.28rem dashed var(--divider-color,#888)';
}
function status(document,element){
  const active=element.current.state==='active_evidenced';
  const box=create(document,'div','ps-rule-flow__statuses',undefined,STYLE.row);
  const badge=(cls,content,style)=>create(document,'p',cls,content,STYLE.badge+';'+style);
  const configured=badge('ps-rule-flow__configured','Konfiguriert',STYLE.configured);
  const historical=badge('ps-rule-flow__historical',
    'Historisch zugeordnete Belegverknüpfungen: '+String(element.historical_evidence.length),
    element.historical_evidence.length?STYLE.historical:STYLE.historicalNone);
  const current=badge(active?'ps-rule-flow__current-active':'ps-rule-flow__current-unknown',
    active?'Aktuelle Beziehung belegt':'Aktuelle Beziehung unbekannt',active?STYLE.current:STYLE.unknown);
  box.append(configured,historical,current);
  return box;
}
function mark(node,element){
  node.setAttribute('data-configured','true');
  node.setAttribute('data-current',element.current.state);
  node.setAttribute('data-historical-links',String(element.historical_evidence.length));
}
// The caller has matched the rule and revision. Node IDs are local to this
// article, including while its first disclosure is still pending.
const articleLabels=new WeakMap();
export function refreshRuleLabels(article,nodes){
  const labels=articleLabels.get(article);
  if(!labels||!(nodes instanceof Map))return;
  for(const [key,label] of nodes){
    const node=labels.get(key);
    if(!node||!text(label)||node.label===label)continue;
    node.label=label;
    for(const target of node.targets)target.textContent=label;
  }
}
function caption(document,node,cls){
  const paragraph=create(document,'p',cls,node.label,STYLE.title);
  node.targets.push(paragraph);
  return paragraph;
}
function endpoint(document,node,direction){
  const box=create(document,'div','ps-rule-flow__endpoint',undefined,STYLE.endpoint);
  box.append(create(document,'p','ps-rule-flow__endpoint-kind',direction+': '+KINDS[node.kind],STYLE.muted),
    caption(document,node,'ps-rule-flow__endpoint-label'),
    create(document,'p','ps-rule-flow__endpoint-id','Knoten-ID: '+node.node_id,STYLE.muted));
  return box;
}

/**
 * The arrow is a visual rendering of an explicit directed edge, not an
 * inferred path. Branches, backwards edges, loops and disconnected nodes
 * remain precisely as supplied. A label is always a literal text node.
 */
export function renderRuleFlowGraph(document,graphProjection,expectedScope){
  if(!document||typeof document.createElement!=='function')throw new TypeError('Expected injected document.');
  const section=create(document,'section','ps-rule-flow',undefined,STYLE.section);
  section.setAttribute('aria-label','Regelpfad');
  section.append(create(document,'h3','ps-rule-flow__heading','Regelpfad',STYLE.title),
    create(document,'p','ps-rule-flow__limit',
      'Konfigurierte Struktur, historische und aktuelle Belegverknüpfungen sind getrennt. Verknüpfungen sind keine Anzahl von Läufen. Unbekannt bedeutet nicht inaktiv. Eine belegte Beziehung ist kein Nachweis einer Gerätewirkung.',STYLE.muted));
  const views=inspect(graphProjection,expectedScope);
  if(!views){
    section.setAttribute('data-rule-flow-status','unavailable');
    section.append(create(document,'p','ps-rule-flow__neutral','Kein zugeordnetes Regelbild verfügbar.',STYLE.muted));
    return section;
  }
  section.setAttribute('data-rule-flow-status','supplied');
  if(!views.length){
    section.append(create(document,'p','ps-rule-flow__neutral','Keine konfigurierte Regelstruktur vorgelegt.',STYLE.muted));
    return section;
  }
  // The graph producer freezes the full projection. Small graphs and
  // caller-owned mutable data are rendered synchronously as before.
  const disclose=views.length>1&&views.reduce((n,{rule})=>n+rule.nodes.length+rule.edges.length,0)>96&&
    views.every(({rule})=>Object.isFrozen(rule)&&Object.isFrozen(rule.nodes)&&Object.isFrozen(rule.edges)&&
      [...rule.nodes,...rule.edges].every(row=>Object.isFrozen(row)&&Object.isFrozen(row.current)&&
        Object.isFrozen(row.historical_evidence)));
  for(const {rule,nodes} of views){
    const article=create(document,'article','ps-rule-flow__rule',undefined,STYLE.article);
    article.setAttribute('data-rule-id',rule.rule_id);
    articleLabels.set(article,nodes);
    article.append(create(document,'h4','ps-rule-flow__rule-label',rule.label,STYLE.title),
      create(document,'p','ps-rule-flow__rule-identity','Regel-ID: '+rule.rule_id+' · Revision: '+String(rule.rule_revision),STYLE.muted));
    if(disclose){
      const path=create(document,'details','ps-rule-flow__path');
      const caption=rule.nodes.length+(rule.nodes.length===1?' Schritt':' Schritte')+' · '+
        rule.edges.length+(rule.edges.length===1?' Verbindung':' Verbindungen');
      const summary=create(document,'summary','ps-rule-flow__summary',caption);
      summary.setAttribute('aria-label',caption+' · '+rule.label+' · '+rule.rule_id);
      path.append(summary);
      // Read the same validated snapshot, never a later selection. One native
      // toggle handles keyboard, touch and direct jumps from the module/Brain.
      const fill=()=>{
        if(!path.open||!path.isConnected)return;
        path.removeEventListener('toggle',fill);
        appendPath(document,path,rule,nodes);
      };
      path.addEventListener('toggle',fill);
      article.append(path);
    }else appendPath(document,article,rule,nodes);
    section.append(article);
  }
  return section;
}

function appendPath(document,container,rule,nodes){
  const nodeList=create(document,'ul','ps-rule-flow__nodes',undefined,STYLE.grid);
  nodeList.setAttribute('aria-label','Konfigurierte Regelknoten');
  for(const node of rule.nodes){
    const item=create(document,'li','ps-rule-flow__node',undefined,STYLE.card+evidenceBorder(node));
    item.setAttribute('data-node-id',node.node_id);mark(item,node);
    item.append(create(document,'p','ps-rule-flow__node-kind',KINDS[node.kind],STYLE.muted),
      caption(document,nodes.get(node.node_id),'ps-rule-flow__node-label'),
      create(document,'p','ps-rule-flow__node-id','Knoten-ID: '+node.node_id,STYLE.muted),status(document,node));
    nodeList.append(item);
  }
  container.append(create(document,'h5','ps-rule-flow__subheading','Knoten',STYLE.title),nodeList);
  const edgeList=create(document,'ul','ps-rule-flow__edges',undefined,STYLE.list);
  edgeList.setAttribute('aria-label','Konfigurierte gerichtete Regelbeziehungen');
  for(const edge of rule.edges){
    const item=create(document,'li','ps-rule-flow__edge',undefined,STYLE.edge+evidenceBorder(edge));
    item.setAttribute('data-edge-id',edge.edge_id);
    item.setAttribute('data-from-node-id',edge.from_node_id);
    item.setAttribute('data-to-node-id',edge.to_node_id);mark(item,edge);
    const directed=create(document,'div','ps-rule-flow__directed',undefined,STYLE.flow);
    const arrow=create(document,'p','ps-rule-flow__arrow','→',STYLE.arrow+(edge.current.state==='active_evidenced'?';color:#138c80':''));
    arrow.setAttribute('aria-hidden','true'); // direction is explicit visible endpoint text
    directed.append(endpoint(document,nodes.get(edge.from_node_id),'Von'),arrow,endpoint(document,nodes.get(edge.to_node_id),'Nach'));
    item.append(directed);
    if(edge.label!==null)item.append(create(document,'p','ps-rule-flow__edge-label',edge.label,STYLE.title));
    item.append(status(document,edge));edgeList.append(item);
  }
  container.append(create(document,'h5','ps-rule-flow__subheading','Gerichtete Beziehungen',STYLE.title),edgeList);
}
