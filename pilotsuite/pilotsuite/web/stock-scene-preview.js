/* Reconstructed snapshot only: no scene generation/export/activation. */
import {readStockHabitusInventory,zoneNavigationName,stockBrightnessPct,stockSnapshotText} from './stock-habitus-inventory.js';
const ordinaryLight=id=>typeof id==='string'&&/^light\.[a-z0-9_]{1,192}$/.test(id);
function currentState(facade,id){
 const states=facade.states;
 if(Array.isArray(states)){
  const matches=states.filter(row=>row?.entity_id===id);
  return matches.length===1?matches[0]:null;
 }
 return states&&Object.hasOwn(states,id)&&states[id]?.entity_id===id?states[id]:null;
}
function observed(state){
 const attrs=state?.attributes;
 if(!attrs||attrs.restored||attrs.assumed_state||!['on','off'].includes(state.state)||
   ['entity_id','entity_ids','group','is_group','group_members'].some(key=>Object.hasOwn(attrs,key)))return null;
 const brightness=attrs.brightness;
 if(state.state==='on'&&brightness!==undefined&&(!Number.isInteger(brightness)||brightness<1||brightness>255))return null;
 try{
   const exact=JSON.stringify(state);
   if(exact.length>16384)return null;
   // Compare locally, never render or export the raw state.
   return JSON.stringify([state.state,state.state==='on'?brightness??null:null,exact]);
 }catch{return null;}
}
export function stockSceneCandidates(zone){
 return (zone?.members??[]).filter(row=>ordinaryLight(row.id)&&typeof row.scenePreviewProof==='string');
}
export async function readStockScenePreview(facade,active,anchor,ids){
 if(!active()||!Array.isArray(ids)||ids.length<1||ids.length>5||new Set(ids).size!==ids.length||!ids.every(ordinaryLight))return null;
 ids=[...ids];
 const initial=ids.map(id=>{const state=currentState(facade,id);return {id,state,value:observed(state)};});
 const unchanged=()=>active()&&initial.every(({id,state,value})=>value!==null&&
   currentState(facade,id)===state&&observed(state)===value);
 const resolve=async()=>{
  if(!unchanged())return null;
  const fresh=await readStockHabitusInventory(facade,unchanged,anchor);
  if(!unchanged()||fresh.status!=='current'||fresh.selected?.anchor!==anchor)return null;
  const zone=fresh.zones.find(row=>row.id===anchor);
  const scope=new Map(stockSceneCandidates(zone).map(row=>[row.id,row]));
  return ids.every(id=>scope.has(id))?{key:zone.tag,rows:ids.map(id=>scope.get(id))}:null;
 };
 const before=await resolve();if(!before)return null;
 const after=await resolve();if(!after||before.key!==after.key||!unchanged()||
   before.rows.some((row,i)=>row.scenePreviewProof!==after.rows[i].scenePreviewProof))return null;
 return initial.map(({id,value},i)=>{
   const [state,brightness]=JSON.parse(value);
   return {id,name:after.rows[i].name,state,brightness};
 });
}
export function mountStockScenePreview(host,{zone,facade,active}){
 const candidates=stockSceneCandidates(zone);
 if(!candidates.length)return;
 const doc=host.ownerDocument,el=(tag,text='')=>{const node=doc.createElement(tag);node.textContent=text;return node;};
 const block=el('details');block.append(el('summary','Szenenvorschau · nur Lichtzustände'));
 const note=el('p','Wähle bis zu fünf eindeutig einzeln zugeordnete Leuchten. Zeigt nur den gelesenen Zustand. Keine Szene wird gespeichert oder geschaltet.');
 const controls=el('div'),action=el('button','Momentaufnahme prüfen'),status=el('p'),output=el('ul');
 action.type='button';action.disabled=true;status.setAttribute('role','status');
 block.append(note,controls,action,status,output);host.replaceChildren(block);
 const checkboxes=[];let pending=false,generation=0;
 const selection=()=>checkboxes.filter(el=>el.checked).map(el=>el.value);
 const sync=()=>{const count=selection().length;action.disabled=pending||!count||count>5;};
 for(const item of candidates){
   const label=el('label',item.name+' '),check=el('input');check.type='checkbox';check.value=item.id;
   label.prepend(check);controls.append(el('p'));controls.lastElementChild.append(label);
   check.onchange=()=>{generation++;output.replaceChildren();status.textContent=selection().length>5?'Höchstens fünf Leuchten wählen.':'';sync();};
   checkboxes.push(check);
 }
 block.ontoggle=()=>{if(!block.open){generation++;output.replaceChildren();status.textContent='';}};
 action.onclick=async()=>{
  if(action.disabled||!active()||!block.open)return;
  const ids=selection(),request=++generation;
  const current=()=>request===generation&&active()&&block.isConnected&&block.open;
  pending=true;sync();output.replaceChildren();status.textContent='Aktueller Bestand und Lichtzustände werden zweimal geprüft …';
  try{
   const preview=await readStockScenePreview(facade,current,zone.id,ids);
   if(!current())return;
   status.textContent=preview?'Geprüfte Momentaufnahme. Nichts verändert.':'Nicht bestätigt. Kein Teilstand wird angezeigt.';
   for(const row of preview??[])output.append(el('li',row.name+' · '+(row.state==='off'?'Aus':'Ein')+
    (row.brightness!==null?' · '+Math.round(row.brightness*100/255)+' %':'')));
  }finally{pending=false;sync();}
 };
}

// The direct App owner supplies its one current stock publication. These rows
// are read-only, at-read presentation; membership is not an action grant.
const directEntity=/^(automation|scene)\.[a-z0-9_]{1,192}$/;
const directAnchor=/^binary_sensor\.[a-z0-9_]{1,192}$/;
const stockConfigId=/^[A-Za-z0-9_-]{1,128}$/;
const ownField=(object,key)=>{
 if(!object||typeof object!=='object'||Array.isArray(object))return undefined;
 const descriptor=Object.getOwnPropertyDescriptor(object,key);
 return descriptor&&Object.hasOwn(descriptor,'value')?descriptor.value:undefined;
};
const exactRecord=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const alive=(owner,active)=>{
 try{const current=ownField(owner,'current');return typeof active==='function'&&active()===true&&typeof current==='function'&&Reflect.apply(current,owner,[])===true;}catch{return false;}
};
const observedRuleScene=(kind,value,attributes=null)=>{
 if(attributes&&['restored','assumed_state'].some(key=>key in attributes&&ownField(attributes,key)!==false))return 'unknown';
 if(value==='unavailable')return 'unavailable';
 if(kind!=='automation')return 'unknown'; // A scene timestamp is not an active scene or device effect.
 return value==='on'?'enabled':value==='off'?'disabled':'unknown';
};
function selectedDirectRuleSceneList(publication,anchor,active){
 if(!alive(publication,active)||ownField(publication,'status')!=='current'||!directAnchor.test(typeof anchor==='string'?anchor:''))return null;
 const zones=ownField(publication,'zones'),completeRoster=ownField(publication,'completeRoster');
 if(!Array.isArray(zones)||zones.length>128||typeof completeRoster!=='boolean')return null;
 const anchors=new Set(),tags=new Set(),identities=new Map(),selected=[];
 let tag=null,total=0;
 for(const zone of zones){
  const id=ownField(zone,'id'),label=ownField(zone,'tag'),members=ownField(zone,'members');
  if(typeof id!=='string'||!directAnchor.test(id)||anchors.has(id)||typeof label!=='string'||!label||label.length>256||
     label==='habitus_zone'||tags.has(label)||!Array.isArray(members)||(total+=members.length)>2048)return null;
  anchors.add(id);tags.add(label);if(id===anchor)tag=label;
  const seen=new Set();
  for(const member of members){
   const entity=ownField(member,'id');
   if(typeof entity!=='string'||!entity) return null;
   if(!/^(?:automation|scene)\./.test(entity))continue;
   if(!directEntity.test(entity)||seen.has(entity))return null;
   seen.add(entity);
   const name=ownField(member,'name'),state=ownField(member,'state');
   if(typeof name!=='string'||!name.trim()||name.length>128||typeof state!=='string'||state.length>96)return null;
   const prior=identities.get(entity);
   if(prior&&(prior.name!==name||prior.state!==state))return null;
   const row=prior??{entity,name,state,tags:[]};row.tags.push(label);identities.set(entity,row);
   if(id===anchor)selected.push(row);
  }
 }
 if(tag===null||!alive(publication,active))return null;
 const rows=selected.map(row=>{
  const kind=row.entity.split('.')[0];
  return Object.freeze({entity:row.entity,name:row.name,kind,reported:observedRuleScene(kind,row.state),
   membership:row.tags.length>1?'multiple-published-zones':completeRoster?'one-published-zone':'unknown',
   originalEntity:row.entity});
 });
 return {tag,anchor,completeRoster,zoneTags:tags,identities,scenes:Object.freeze(rows.filter(row=>row.kind==='scene')),
  automations:Object.freeze(rows.filter(row=>row.kind==='automation'))};
}
// Require the original local owner reader, not the captured frozen rows.
// Its lease function is stable for state-value refresh only and retires on
// owner/registry/membership loss. A fresh local read uses no HA request.
function directStockSelection(publication,anchor,entity,active,readPublication){
 const initial=selectedDirectRuleSceneList(publication,anchor,active),lease=ownField(publication,'current');
 let retired=!initial||typeof lease!=='function'||typeof readPublication!=='function';
 const identity=list=>{
  const rows=list&&[...list.automations,...list.scenes];
  return list&&[list.anchor,list.tag,list.completeRoster,
   rows.filter(row=>entity===null||row.entity===entity)
    .map(row=>[row.entity,row.name,row.kind,row.membership,[...list.identities.get(row.entity).tags].sort()]).sort((a,b)=>a[0].localeCompare(b[0]))];
 };
 const scope=identity(initial);
 const original=scope&&scope[3];
 if(!original||entity!==null&&original.length!==1)retired=true;
 const fresh=()=>{
  if(retired)return null;
  try{
   if(alive(publication,active)){
    const latest=readPublication();
    if(ownField(latest,'current')===lease){
     const result=selectedDirectRuleSceneList(latest,anchor,active),now=identity(result);
     if(now&&JSON.stringify(now)===JSON.stringify(scope))return result;
    }
   }
  }catch{}
  retired=true;return null;
 };
 return {lease,fresh,current:()=>!!fresh()};
}
export function projectStockSceneRuleList(publication,anchor,active,readPublication){
 try{
  const selection=directStockSelection(publication,anchor,null,active,readPublication),result=selection.fresh();
  if(!result)return null;
  const {tag,zoneTags,identities,...view}=result; // No registry internals or target/action payloads enter the list.
  return Object.freeze({status:'current-at-read',...view,current:selection.current});
 }catch{return null;}
}
function stockRuleSceneFacts(facts,selected,tag,zoneTags,memberTags){
 const {entity,kind}=selected,registry=ownField(facts,'registry'),sample=ownField(facts,'state');
 if(!exactRecord(registry)||!exactRecord(sample)||ownField(registry,'entity_id')!==entity||ownField(sample,'entity_id')!==entity||
    !/^[a-f0-9]{32}$/.test(typeof ownField(registry,'id')==='string'?ownField(registry,'id'):'')||
    ownField(registry,'hidden_by')!==null||ownField(registry,'disabled_by')!==null)return null;
 const labels=ownField(registry,'labels'),value=ownField(sample,'state'),attributes=ownField(sample,'attributes');
 if(!Array.isArray(labels)||labels.length>2048||!Array.from(labels).every(label=>typeof label==='string')||new Set(labels).size!==labels.length||
    !labels.includes(tag)||labels.includes('habitus_zone')||[...zoneTags].some(label=>labels.includes(label)!==memberTags.includes(label))||typeof value!=='string'||value.length>96||!exactRecord(attributes))return null;
 const key=ownField(registry,'unique_id'),platform=ownField(registry,'platform');
 let matched=false;
 if(typeof key==='string'&&stockConfigId.test(key)){
  if(kind==='automation'&&platform==='automation'){
   // Actual stock WS automation/config returns {config}. This establishes
   // identity at read, not editability, loaded path or atomic revision.
   const config=ownField(ownField(facts,'automationConfig'),'config');
   matched=ownField(attributes,'id')===key&&ownField(config,'id')===key;
  }else if(kind==='scene'&&platform==='homeassistant'){
   // Actual stock scene config GET returns the stored configuration. The
   // stock State's id is the scene's configured id, not a loaded revision.
   const config=ownField(facts,'sceneConfig'),entities=ownField(config,'entities');
   matched=ownField(attributes,'id')===key&&ownField(config,'id')===key&&exactRecord(entities)&&
    Object.keys(entities).length>0&&Object.keys(entities).length<=2048&&
    Object.keys(entities).every(id=>/^[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}$/.test(id));
  }
 }
 let trace=null;
 if(kind==='automation'){
  trace={status:'unavailable'};
  const list=ownField(facts,'traceList'),runs=new Set();
  if(matched&&Array.isArray(list)&&list.length<=16&&list.every(row=>{
   const run=ownField(row,'run_id'),status=ownField(row,'state');
   if(ownField(row,'domain')!=='automation'||ownField(row,'item_id')!==key||
      typeof run!=='string'||!/^[a-f0-9]{32}$/.test(run)||runs.has(run)||!['running','stopped'].includes(status))return false;
   runs.add(run);return true;
  })&&runs.size===list.length)trace={status:'read-at-read',count:list.length};
  // Counts of exact returned trace records only; no running/current-path
  // inference, error text, run identifier or automation configuration exported.
  trace=Object.freeze(trace);
 }
 return {reported:observedRuleScene(kind,value,attributes),configuration:matched?'identity-matched-at-read':'unavailable',trace};
}
export async function readStockSceneRuleDetails(publication,anchor,entity,active,readSelectedFacts,readPublication){
 try{
  if(typeof entity!=='string'||!directEntity.test(entity)||typeof readSelectedFacts!=='function')return null;
  const selection=directStockSelection(publication,anchor,entity,active,readPublication),list=selection.fresh();
  const selected=list&&[...list.automations,...list.scenes].find(row=>row.entity===entity);
  if(!selected)return null;
  // Only an explicit selected disclosure may call the existing actor owner.
  // The owner binds actual stock request/response identities and supplies
  // current(), official registry/State and optional config/trace facts.
  // This module does not own HA transport, write calls or a second registry.
  const request=Object.freeze({anchor,entity,kind:selected.kind});
  const facts=await readSelectedFacts(request);
  let retired=false;
  const fresh=()=>{
   if(retired)return null;
   const latest=selection.fresh();
   if(!latest||!alive(facts,active)||ownField(facts,'publicationCurrent')!==selection.lease||
      ownField(facts,'anchor')!==anchor||ownField(facts,'entity')!==entity||ownField(facts,'kind')!==selected.kind){retired=true;return null;}
   return latest;
  };
  const latest=fresh(),row=latest&&[...latest.automations,...latest.scenes].find(value=>value.entity===entity);
  if(!row)return null;
  const detail=stockRuleSceneFacts(facts,row,latest.tag,latest.zoneTags,latest.identities.get(entity).tags);
  if(!detail||!fresh())return null;
  // Original is a navigation hint only. The existing actual stock Original
  // control must revalidate its own current scope at deliberate activation.
  return Object.freeze({status:'current-at-read',...row,...detail,current:()=>!!fresh()});
 }catch{return null;}
}

/* Selected direct-App scene/rule list in the existing workspace host.
 * No second dashboard, native bridge, automatic config/trace read or
 * action. The existing owning App supplies the current stock publication
 * and its already-qualified Original control. */
export function mountDirectStockSceneRules(host,{facade,active,selectedAnchor,kind,readSelectedFacts=null,canReadSelectedFacts=null}={}){
 const doc=host?.ownerDocument;
 if(!doc||typeof doc.createElement!=='function')return ()=>{};
 const make=(tag,label='')=>{const node=doc.createElement(tag);node.textContent=label;return node;};
 const root=make('div'),heading=make('h2'),note=make('p'),status=make('p'),list=make('ul');
 status.setAttribute('role','status');root.append(heading,note,status,list);host.replaceChildren(root);
 const category=kind==='automation'?'Automationen':kind==='scene'?'Szenen':null;
 const readMethod=facade?.readDirectStockPublication,watchMethod=facade?.watchDirectStockPublication,
  openMethod=typeof facade?.openDirectStockOriginal==='function'?facade.openDirectStockOriginal:null,
  activationMethod=kind==='scene'&&typeof facade?.mountDirectStockSelectedSceneActivation==='function'?facade.mountDirectStockSelectedSceneActivation:null,
  departureMethod=kind==='scene'&&typeof facade?.readDirectStockSelectedSceneDeparture==='function'?facade.readDirectStockSelectedSceneDeparture:null,
  afterrunMethod=kind==='automation'&&typeof facade?.mountDirectStockAfterrunComparison==='function'?facade.mountDirectStockAfterrunComparison:null,
  owner=facade?.user,connection=facade?.connection,actor=owner?.id,contract=facade?.panelContract;
 let delivery=null,observer=null,disposed=false,retired=false,initial=null,lease=null,rendered=null,originalFlight=null,latestOriginal=null,detailFlight=null,latestDetail=null;
 // Physical root-to-document witness captured once, including a shadow
 // host edge if present. A connected reparent is not this same mount.
 const physicalEdges=[],watchedParents=new Map(),seen=new Set();
 const rememberEdge=(parent,child)=>{const children=watchedParents.get(parent)??new Set();children.add(child);watchedParents.set(parent,children);};
 let physicalNode=root,physicalComplete=false;
 try{
  while(physicalNode!==doc&&physicalEdges.length<128){
   if(!physicalNode||seen.has(physicalNode)||physicalNode.ownerDocument!==doc||typeof physicalNode.getRootNode!=='function')break;
   seen.add(physicalNode);
   const child=physicalNode,domParent=child.parentNode,shadowHost=!domParent&&child.nodeType===11?child.host:null;
   const parent=domParent||shadowHost;if(!parent)break;
   physicalEdges.push({child,parent,domParent,rootNode:child.getRootNode()});
   if(domParent)rememberEdge(parent,child);
   physicalNode=parent;
  }
  physicalComplete=physicalNode===doc&&physicalEdges.length>1;
 }catch{}
 const physicalCurrent=()=>{
  try{return physicalComplete&&physicalEdges.every(edge=>edge.child.ownerDocument===doc&&edge.child.getRootNode()===edge.rootNode&&
   (edge.domParent?edge.child.parentNode===edge.parent:edge.child.parentNode===null&&edge.child.host===edge.parent));}
  catch{return false;}
 };
 const moved=records=>Array.from(records).some(record=>record.type==='childList'&&
  Array.from(record.removedNodes??[]).some(child=>watchedParents.get(record.target)?.has(child)));
 const stopObserver=()=>{const handle=observer;observer=null;try{handle?.disconnect();}catch{}};
 // Observe only the captured direct parent edges, not a document-wide
 // subtree. Drain records in a current check to catch same-turn remove /
 // reinsert ABA before the observer's asynchronous delivery.
 const observePhysicalMount=()=>{
  const Watch=doc.defaultView?.MutationObserver;
  if(!physicalComplete||typeof Watch!=='function')return;
  try{
   observer=new Watch(records=>{if(!disposed&&!retired&&moved(records))neutral();});
   rememberEdge(root,list);
   for(const parent of watchedParents.keys())observer.observe(parent,{childList:true});
   // Only the existing selected list subtree, filtered to exact owned card
   // and action edges (text/status updates are never retirement markers).
   observer.observe(list,{childList:true,subtree:true});
  }catch{stopObserver();}
 };
 const observedMove=()=>{try{return !!observer&&moved(observer.takeRecords());}catch{return true;}};

 const cards=new Map(),detailRead=typeof readSelectedFacts==='function'?readSelectedFacts:null,
  detailAdmit=typeof canReadSelectedFacts==='function'?canReadSelectedFacts:null;
 const ownsRoot=()=>root.ownerDocument===doc&&root.parentElement===host&&root.isConnected===true;
 const stopDelivery=()=>{const handle=delivery;delivery=null;try{handle?.stop();}catch{}};
 const neutral=message=>{
  retired=true;originalFlight=null;latestOriginal=null;detailFlight=null;latestDetail=null;rendered=null;for(const card of cards.values()){clearDeparture(card);clearAfterrun(card);}cards.clear();stopDelivery();stopObserver();
  if(root.ownerDocument===doc&&status.parentElement===root&&list.parentElement===root){
   status.textContent=message||'Die aktuelle Home-Assistant-Zuordnung ist nicht mehr bestätigt.';list.replaceChildren();
  }
 };
 const baseActive=()=>{
  if(disposed||retired)return false;
  try{
   if(category&&typeof active==='function'&&active()===true&&ownsRoot()&&physicalCurrent()&&!observedMove()&&host.ownerDocument===doc&&
      host.hidden!==true&&root.hidden!==true&&doc.hidden!==true&&facade.panelContract===contract&&contract?.appDirect===true&&
      facade.user===owner&&owner?.is_admin===true&&typeof actor==='string'&&actor&&owner.id===actor&&
      facade.connection===connection&&connection?.connected===true&&facade.readDirectStockPublication===readMethod&&
      facade.watchDirectStockPublication===watchMethod&&(openMethod===null||facade.openDirectStockOriginal===openMethod)&&
      (activationMethod===null||facade.mountDirectStockSelectedSceneActivation===activationMethod)&&
      (departureMethod===null||facade.readDirectStockSelectedSceneDeparture===departureMethod)&&
      (afterrunMethod===null||facade.mountDirectStockAfterrunComparison===afterrunMethod))return true;
  }catch{}
  neutral();return false;
 };
 const fresh=()=>baseActive()?observeSceneLights(Reflect.apply(readMethod,facade,[])):null;
 const setText=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
 const connected=(card,button)=>cards.get(card.entity)===card&&list.parentElement===root&&card.item.parentElement===list&&
  card.actions.parentElement===card.item&&button.parentElement===card.actions&&button.ownerDocument===doc&&button.isConnected===true&&
  !list.hidden&&!card.item.hidden&&!card.actions.hidden&&!button.hidden&&typeof button.getClientRects==='function'&&button.getClientRects().length>0;
 const rowCurrent=(card,button)=>{
  if(!baseActive())return false;
  try{
   if(!connected(card,button)||rendered?.current()!==true){neutral();return false;}
   return true;
  }catch{neutral();return false;}
 };
 // Local eligibility is only an invitation to the existing selected
 // disclosure. Use the already-mounted, visible Original row as scope
 // so a hidden Details control never has to prove its own visibility.
 const detailEligible=card=>{
  if(!detailRead||!detailAdmit||!observer||!card.details||rendered?.completeRoster!==true)return false;
  const scope=()=>!!observer&&rendered?.completeRoster===true&&rowCurrent(card,card.original);
  try{
   return scope()&&detailAdmit(Object.freeze({anchor:selectedAnchor,entity:card.entity,kind}),scope)===true&&scope();
  }catch{return false;}
 };
 
 const clearActivation=card=>{
  const slot=card.activation;card.activation=null;
  if(!slot?.node)return;
  watchedParents.get(card.actions)?.delete(slot.node);
  try{slot.node.remove();}catch{}
 };
 const mountActivation=(card,flight,detail,facts)=>{
  if(!activationMethod||kind!=='scene'||detail.configuration!=='identity-matched-at-read'||!facts)return;
  const slot={node:null,mounting:true};card.activation=slot;
  const isCurrent=()=>card.activation===slot&&card.detailToken===flight&&card.detail===detail&&
   !!observer&&rendered?.completeRoster===true&&rowCurrent(card,card.details)&&
   (slot.mounting||slot.node&&connected(card,slot.node));
  try{
   if(!isCurrent()){clearActivation(card);return;}
   const node=Reflect.apply(activationMethod,facade,[Object.freeze({anchor:selectedAnchor,entity:card.entity,facts,host:card.actions,detailOpener:card.details,isCurrent})]);
   if(!node||node.ownerDocument!==doc||node.isConnected!==false||node.parentNode||!isCurrent()){clearActivation(card);return;}
   slot.node=node;card.actions.append(node);rememberEdge(card.actions,node);slot.mounting=false;
   if(!isCurrent())clearActivation(card);
  }catch{clearActivation(card);}
 };

 const clearDeparture=card=>{
  const slot=card.departure;card.departure=null;
  if(!slot)return;
  for(const [parent,child] of slot.edges)watchedParents.get(parent)?.delete(child);
  try{slot.clearSummary?.();}catch{}try{slot.receipt?.dispose();}catch{}
  try{slot.node.remove();}catch{}
 };
 const mountDeparture=(card,flight,detail,facts)=>{
  if(!departureMethod||kind!=='scene'||detail.configuration!=='identity-matched-at-read'||!facts)return;
  const node=make('section'),title=make('h3','Beim Verlassen · Ausschalt-Abdeckung'),status=make('p'),summary=make('p'),conflict=make('p');
  node.append(title,status);status.setAttribute('role','status');
  summary.setAttribute('data-ps-stock-departure-summary','true');summary.setAttribute('role','status');
  conflict.setAttribute('data-ps-stock-departure-conflict','true');conflict.setAttribute('role','status');conflict.hidden=true;
  // These new at-read summary nodes and their text remain owned even if
  // moved elsewhere. Clear only their captured content on withdrawal.
  const evidence=new Map();let summaryMounted=false;
  const childrenOf=panel=>Array.from(panel.childNodes??panel.children??[]);
  const summaryCurrent=()=>!summaryMounted||[summary,conflict].every(panel=>{
   const prior=evidence.get(panel)??{children:[],text:''},children=childrenOf(panel);
   return panel.parentNode===node&&panel.textContent===prior.text&&children.length===prior.children.length&&children.every((child,i)=>child===prior.children[i]);
  });
  const clearOwnedText=panel=>{
   for(const child of evidence.get(panel)?.children??[]){watchedParents.get(panel)?.delete(child);try{child.textContent='';child.remove();}catch{}}
   evidence.delete(panel);if(childrenOf(panel).length===0)setText(panel,'');
  };
  const clearSummary=()=>{summaryMounted=false;for(const panel of [summary,conflict]){clearOwnedText(panel);watchedParents.get(node)?.delete(panel);panel.remove();}};
  const writeSummary=(panel,text)=>{
   if(panel.textContent===text)return true;
   clearOwnedText(panel);if(childrenOf(panel).length)return false;
   setText(panel,text);const children=childrenOf(panel);evidence.set(panel,{children,text});
   for(const child of children)rememberEdge(panel,child);
   return true;
  };
  const slot={node,receipt:null,edges:[],clearSummary};card.departure=slot;
  const edge=(parent,child)=>{rememberEdge(parent,child);slot.edges.push([parent,child]);};
  card.actions.append(node);edge(card.actions,node);
  const scope=()=>card.departure===slot&&card.detailToken===flight&&card.detail===detail&&!!observer&&
   rendered?.completeRoster===true&&rowCurrent(card,card.details)&&connected(card,node)&&summaryCurrent();
  const withdrawn=()=>{
   if(card.departure!==slot)return;
   for(const [parent,child] of slot.edges.slice(1))watchedParents.get(parent)?.delete(child);
   slot.edges=slot.edges.slice(0,1);
   clearSummary();conflict.hidden=true;node.replaceChildren(title,status);setText(status,'Abdeckungsprüfung nicht mehr aktuell. Konfiguration erneut prüfen.');
  };
  const neutralCoverage=()=>{
   if(card.departure===slot)setText(status,'Eine Ausschalt-Abdeckung ist hier nicht belegbar. Original verwenden.');
  };
  try{
   if(!scope()){clearDeparture(card);return;}
   const receipt=Reflect.apply(departureMethod,facade,[Object.freeze({anchor:selectedAnchor,entity:card.entity,facts,host:card.actions,detailOpener:card.details,isCurrent:scope,onRetired:withdrawn})]);
   const rows=ownField(receipt,'rows'),declared=ownField(receipt,'declared'),switchDeclared=ownField(receipt,'switchDeclared'),current=ownField(receipt,'current'),dispose=ownField(receipt,'dispose');
   const switchId=id=>typeof id==='string'&&/^switch\.[a-z0-9_]{1,128}$/.test(id);
   slot.receipt=receipt;
   if(!Object.isFrozen(receipt)||!Array.isArray(rows)||!Object.isFrozen(rows)||rows.length<1||rows.length>32||
      !Number.isSafeInteger(declared)||declared<0||!Number.isSafeInteger(switchDeclared)||switchDeclared<0||typeof current!=='function'||typeof dispose!=='function'||
      Reflect.ownKeys(rows).length!==rows.length+1||!Array.from(rows,(_,i)=>Object.getOwnPropertyDescriptor(rows,String(i))?.value).every(row=>
       Object.isFrozen(row)&&(ordinaryLight(ownField(row,'id'))||switchId(ownField(row,'id')))&&typeof ownField(row,'name')==='string'&&row.name.trim()&&row.name.length<=128&&
       typeof ownField(row,'inScene')==='boolean'&&['on','off','unknown'].includes(ownField(row,'reported'))&&Reflect.ownKeys(row).length===4)||
      new Set(rows.map(row=>row.id)).size!==rows.length||!rows.some(row=>row.inScene)||rows.filter(row=>ordinaryLight(row.id)).length>declared||
      rows.filter(row=>switchId(row.id)).length>switchDeclared||!scope()||current()!==true){try{dispose?.();}catch{}neutralCoverage();return;}
   const lightCount=rows.filter(row=>ordinaryLight(row.id)).length,switchCount=rows.length-lightCount;
   const lightText=declared?lightCount+' einzeln zugeordnete Hue-Leuchten von '+declared+' direkt registrierten Leuchten geprüft. ':'';
   const switchText=switchDeclared?switchCount+' Z-Wave-Binärschaltentitäten von '+switchDeclared+' direkt registrierten Schaltentitäten geprüft. Vergleich auf HA-Entitätsebene, keine elektrische oder physische Unabhängigkeit belegt. ':'';
   setText(status,lightText+switchText+'Andere, nicht gelesene oder unklare Geräte sind nicht erfasst. '+
    'Gespeicherte Aus-Ziele und gemeldete Zustände beim Lesen, kein Nachweis der geladenen Werte oder einer Ausführung. Auswahl nur für diesen Vergleich, keine Änderung in Home Assistant.');
   const list=make('ul');node.append(summary,conflict,list);edge(node,summary);edge(node,conflict);edge(node,list);summaryMounted=true;
   // Only the user's deliberately chosen comparison values are summarized.
   // The existing HA scene and its separately admitted Start stay unchanged.
   const choices=new Map(),reports=selected=>{
    const count=value=>selected.filter(row=>row.reported===value).length;
    return count('on')+' Ein · '+count('off')+' Aus · '+count('unknown')+' Unbekannt';
   };
   const paintSummary=()=>{
    const required=rows.filter(row=>choices.get(row.id)==='required'),exempt=rows.filter(row=>choices.get(row.id)==='exempt'),
     outside=required.filter(row=>!row.inScene),exemptInside=exempt.filter(row=>row.inScene).length,unreviewed=declared+switchDeclared-rows.length;
    if(!writeSummary(summary,'Auswahl (nur Vergleich): '+required.length+' Soll aus · '+exempt.length+' bewusst ausgenommen · '+(rows.length-required.length-exempt.length)+' nicht gewählt. '+
     (required.length?'Gespeicherte Aus-Ziele: '+(required.length-outside.length)+' · nicht als Ziel dieser Szene gespeichert: '+outside.length+'. '+
      (outside.length?'Geräte außerhalb der Szene beim Lesen: '+reports(outside)+'. ':'')+'HA meldete für Soll aus beim Lesen: '+reports(required)+'. ':'Noch keine Soll-aus-Auswahl. ')+
     unreviewed+' weitere direkt deklarierte, nicht geprüfte Licht- oder Schaltentitäten. Keine Aussage über Geräte außerhalb der geprüften Zuordnung. '+
     'Änderungen gegebenenfalls im Original in Home Assistant prüfen. Über „Aktuelle Geräte dieser Zone ansehen“ zu den gemeldeten Zuständen zurückkehren; danach Konfiguration erneut prüfen.')){slot.receipt.dispose();return;}
    conflict.hidden=exemptInside===0;
    if(!writeSummary(conflict,!exemptInside?'':(exemptInside===1?'1 bewusst ausgenommene Entität ist dennoch als Aus-Ziel gespeichert. ':exemptInside+' bewusst ausgenommene Entitäten sind dennoch als Aus-Ziele gespeichert. ')+
     'Diese Auswahl ändert oder blockiert eine Ausführung der vorhandenen Szene nicht. Vor einem Start die gespeicherten Ziele im Original in Home Assistant prüfen. Keine Ausführung oder Wirkung bestätigt.'))slot.receipt.dispose();
   };
   const report={on:'An',off:'Aus',unknown:'Unbekannt'};
   for(const row of rows){
    const item=make('li'),label=make('label',row.name+' ('+row.id+') '),select=make('select'),result=make('p');
    select.setAttribute('aria-label','Ausschalt-Vergleich · '+row.name+' ('+row.id+')');result.setAttribute('role','status');
    for(const [value,text] of [['','Nicht gewählt'],['required','Soll aus'],['exempt','Bewusst ausgenommen']]){
     const option=make('option',text);option.value=value;select.append(option);
    }
    select.value='';label.append(select);item.append(label,result);list.append(item);edge(list,item);edge(item,label);edge(item,result);edge(label,select);
    const target=row.inScene?'Gespeichert: Aus':'Nicht als Ziel in dieser Szene gespeichert';
    const fact=target+' · beim Lesen gemeldet: '+report[row.reported];
    const initial=!row.inScene&&row.reported==='on'?fact:'';
    setText(result,initial);
    select.onchange=event=>{
     if(!scope()||current()!==true||summary.parentElement!==node||conflict.parentElement!==node||
        list.parentElement!==node||item.parentElement!==list||label.parentElement!==item||select.parentElement!==label||result.parentElement!==item)return;
     const choice=select.value;
     if(event?.isTrusted!==true||event.currentTarget!==select||!['','required','exempt'].includes(choice)){
      select.value=choices.get(row.id)??'';return;
     }
     choices.set(row.id,choice);
     const prefix=choice==='required'?'Soll aus · ':choice==='exempt'?'Bewusst ausgenommen (nur Vergleich) · ':'';
     setText(result,prefix?prefix+fact:initial);paintSummary();
    };
   }
   if(!scope()||current()!==true)withdrawn();else paintSummary();
  }catch{try{slot.receipt?.dispose();}catch{}neutralCoverage();}
 };

 const clearAfterrun=card=>{
  const slot=card.afterrun;card.afterrun=null;
  if(!slot)return;
  if(slot.node)watchedParents.get(card.actions)?.delete(slot.node);
  try{slot.receipt?.stop();}catch{}try{slot.node?.remove();}catch{}
 };
 // A compare is possible only from this exact accepted deliberate rule
 // detail. Its owner owns the physical compare button and its scope.
 const mountAfterrun=(card,flight,detail,facts)=>{
  if(!afterrunMethod||kind!=='automation'||!facts)return;
  const slot={node:null,receipt:null};card.afterrun=slot;
  const scope=()=>card.afterrun===slot&&latestDetail===flight&&card.detailToken===flight&&card.detail===detail&&
   !!observer&&rendered?.completeRoster===true&&rowCurrent(card,card.details)&&detail.current()===true&&
   (!slot.node||connected(card,slot.node));
  void (async()=>{
   let receipt;
   try{
    if(!scope()){clearAfterrun(card);return;}
    receipt=await Reflect.apply(afterrunMethod,facade,[Object.freeze({anchor:selectedAnchor,entity:card.entity,facts,host:card.actions,detailOpener:card.details,isCurrent:scope})]);
    const node=ownField(receipt,'node'),stop=ownField(receipt,'stop'),current=ownField(receipt,'current');
    if(!Object.isFrozen(receipt)||typeof stop!=='function'||typeof current!=='function'||!node||!connected(card,node)||!scope()||current()!==true){
     stop?.();if(node?.parentNode===card.actions)node.remove();if(card.afterrun===slot)clearAfterrun(card);return;
    }
    slot.receipt=receipt;slot.node=node;rememberEdge(card.actions,node);
    if(!scope())clearAfterrun(card);
   }catch{try{receipt?.stop();}catch{}if(card.afterrun===slot)clearAfterrun(card);}
  })();
 };
 const withdrawDetail=card=>{
  clearDeparture(card);clearActivation(card);clearAfterrun(card);
  if(card.detailToken!==null||card.detail!==null){
   card.detailToken=null;card.detail=null;
   setText(card.detailStatus,'Konfigurationslesung nicht mehr bestätigt.');
  }
  card.details.hidden=card.details.disabled=true;
  // Do not release a pending physical selected read until it settles.
 };
 const sync=()=>{
  if(!baseActive())return;
  for(const card of cards.values()){
   // The existing Original owner owns the exact opener disabled state
   // while its modal flight is retained, including across local updates.
   const originalReady=!!openMethod&&!!observer&&rendered?.completeRoster===true;
   if(originalFlight?.card!==card)card.original.disabled=!originalReady||!!originalFlight||!!detailFlight;
   if(!originalReady)setText(card.actionStatus,rendered?.completeRoster===false?
    'Original-Zugriff bei nicht vollständig bestätigtem Bestand derzeit nicht verfügbar.':'Original-Zugriff derzeit nicht bestätigt.');
   if(card.details){
    if(!detailEligible(card))withdrawDetail(card);
    else{card.details.hidden=false;card.details.disabled=!!originalFlight||!!detailFlight;}
    if(rendered?.completeRoster===false)setText(card.detailStatus,'Konfigurationslesung bei nicht vollständig bestätigtem Bestand derzeit nicht verfügbar.');
   }
  }
 };
 const reportedText=row=>kind==='automation'?({
  enabled:'Aktiviert · nicht gleichbedeutend mit laufender Ausführung',
  disabled:'Deaktiviert',unavailable:'Nicht verfügbar',unknown:'Status nicht bestätigt',
 })[row.reported]??'Status nicht bestätigt':
  row.reported==='unavailable'?'Nicht verfügbar':'Zugeordnet · Ausführung der Szene nicht aus dem Status ablesbar';
 const membershipText=row=>row.membership==='multiple-published-zones'?'In mehreren Zonen genutzt':
  row.membership==='one-published-zone'?'Dieser Zone zugeordnet':'Weitere Zuordnungen nicht vollständig bestätigt';
 const openOriginal=(card,event)=>{
  const button=card.original;
  if(!openMethod||!observer||rendered?.completeRoster!==true||originalFlight||detailFlight||button.disabled||event?.isTrusted!==true||event.currentTarget!==button||!rowCurrent(card,button))return;
  const flight={card};originalFlight=flight;latestOriginal=flight;
  setText(card.actionStatus,'Home-Assistant-Original wird geöffnet …');sync();
  const current=()=>originalFlight===flight&&!!observer&&rendered?.completeRoster===true&&rowCurrent(card,button);
  const settle=()=>{
   if(originalFlight!==flight)return;
   originalFlight=null;if(latestOriginal===flight&&rowCurrent(card,button)){
    setText(card.actionStatus,'');sync();
   }
  };
  const failed=result=>{
   if(originalFlight===flight)settle();
   if(latestOriginal===flight&&baseActive()&&connected(card,button))setText(card.actionStatus,result==='uncertain'?
    'Öffnen nicht eindeutig bestätigt. Bitte in Home Assistant prüfen.':'Home-Assistant-Original derzeit nicht bestätigt.');
  };
  try{
   // Invoke directly in the trusted click turn; the owner checks the
   // physical currentTarget, scope and actual stock actor.
   const pending=Reflect.apply(openMethod,facade,[{anchor:selectedAnchor,entity:card.entity,opener:button,event,isCurrent:current,onSettled:settle}]);
   void Promise.resolve(pending).then(result=>{
    if(result==='opened'){
     if(current())setText(card.actionStatus,'Home-Assistant-Original geöffnet.');
     // A close/retirement before resolution must not revive the old flight.
    }else failed(result);
   },()=>failed('unavailable'));
  }catch{failed('unavailable');}
 };

 // The shared graph intentionally deduplicates source participants and may
 // omit predicates/steps. Do not turn that projection into a complete
 // configured sentence unless each enabled raw row is accounted for.
 // This is coverage only; no evaluation or new configuration reader.
 const configuredCoverage=(rule,facts)=>{
  const config=ownField(ownField(facts,'automationConfig'),'config');
  if(!exactRecord(config))return false;
  const rows=(a,b,optional=false)=>{
   const hasA=Object.hasOwn(config,a),hasB=Object.hasOwn(config,b);
   if(!hasA&&!hasB&&optional)return [];
   if(hasA===hasB)return null;
   const value=ownField(config,hasA?a:b);
   return optional&&exactRecord(value)?[value]:Array.isArray(value)?value:null;
  };
  const enabled=items=>items&&items.every(row=>exactRecord(row)&&(!Object.hasOwn(row,'enabled')||
   typeof ownField(row,'enabled')==='boolean'))?items.flatMap((row,index)=>ownField(row,'enabled')===false?[]:[{row,index}]):null;
  const triggers=enabled(rows('triggers','trigger')),conditions=enabled(rows('conditions','condition',true)),
   actions=enabled(rows('actions','action'));
  if(!triggers||!conditions||!actions||triggers.length!==rule.sources.length||actions.length!==rule.steps.length)return false;
  const field=(row,a,b)=>Object.hasOwn(row,a)!==Object.hasOwn(row,b)?ownField(row,Object.hasOwn(row,a)?a:b):undefined;
  const singleton=value=>typeof value==='string'?value:Array.isArray(value)&&value.length===1?value[0]:null;
  const only=(row,allowed)=>Object.keys(row).every(key=>allowed.includes(key));
  const sources=new Set(),comparisons=new Set();
  for(const {row,index} of triggers){
   const kind=field(row,'trigger','platform'),entity=singleton(ownField(row,'entity_id'));
   const key=kind+':'+entity;
   if(sources.has(key)||rule.sources.filter(value=>value.kind===kind&&value.entity===entity).length!==1)return false;
   sources.add(key);
   if(kind==='numeric_state'){
    const exact=rule.trigger_comparisons.filter(value=>value.index===index&&value.entity===entity);
    if(exact.length!==1||!['above','below'].every(k=>ownField(row,k)===exact[0][k]))return false;
    comparisons.add(index);
   }else if(kind==='state'){
    // A state participant can be shown without inferring the transition.
    // Other state predicates (e.g. duration/attribute/template) are not
    // established by this simple sentence.
    if(!only(row,['trigger','platform','entity_id','enabled','alias','id','from','to'])||
       !['from','to'].every(k=>!Object.hasOwn(row,k)||ownField(row,k)===null||typeof ownField(row,k)==='string'))return false;
   }else return false;
  }
  if(comparisons.size!==rule.trigger_comparisons.length)return false;
  const projectedConditions=rule.conditions.every(group=>group.scope==='global')?rule.conditions.flatMap(group=>group.items):null;
  if(!projectedConditions||conditions.length!==projectedConditions.length)return false;
  // Match exactly the existing projected predicates in their raw order.
  for(let i=0;i<conditions.length;i++){
   const {row}=conditions[i],value=projectedConditions[i];
   const kind=ownField(row,'condition'),entity=singleton(ownField(row,'entity_id'));
   const fields=kind==='state'?['state']:kind==='numeric_state'?['above','below']:null;
   if(!fields||!only(row,['condition','entity_id','enabled','alias',...fields])||value.kind!==kind||
      value.entities?.length!==1||value.entities[0]!==entity||!fields.every(k=>ownField(row,k)===value[k]))return false;
  }
  // Existing configured_operation remains the only operation vocabulary.
  // A raw action must have its exact top-level projected step index.
  for(const {row,index} of actions){
   const step=rule.steps.find(value=>value.path==='action/'+index),call=field(row,'action','service');
   if(!step||step.targets.length!==1||typeof step.configured_operation!=='string'||
      call!==step.targets[0].split('.')[0]+'.'+step.configured_operation||
      ownField(ownField(row,'target'),'entity_id')!==step.targets[0])return false;
  }
  return true;
 };
 // Describe only complete, linear projected steps in this zone. A state
 // source identifies the participant, not a transition direction or effect.
 const configuredText=(rule,facts)=>{
  if(!rule||rule.incomplete!==false||rule.conditions_incomplete!==false||!rule.sources.length||!rule.steps.length||!configuredCoverage(rule,facts))return '';
  const zone=initial.zones.find(row=>row.id===selectedAnchor);
  const local=new Set([selectedAnchor,...zone.members.map(row=>row.id)]);
  const sources=[],conditions=[],actions=[];
  const threshold=(id,{above,below})=>{
   if((above!==undefined&&!Number.isFinite(above))||(below!==undefined&&!Number.isFinite(below))||
      (above!==undefined&&below!==undefined&&above>=below))return '';
   const bounds=[];
   if(above!==undefined)bounds.push('über '+String(above).replace('.',','));
   if(below!==undefined)bounds.push('unter '+String(below).replace('.',','));
   return bounds.length?id+' '+bounds.join(' und '):'';
  };
  for(const {kind,entity} of rule.sources){
   if(!local.has(entity))return '';
   const limits=rule.trigger_comparisons.filter(row=>row.entity===entity);
   if(kind==='state')sources.push('Zustand von '+entity);
   else if(kind==='numeric_state'&&limits.length===1)sources.push(threshold(entity,limits[0]));
   else return '';
  }
  const states={on:'Ein',off:'Aus',home:'zu Hause',not_home:'abwesend',active:'aktiv',idle:'inaktiv',paused:'pausiert'};
  for(const group of rule.conditions){
   if(group.scope!=='global')return '';
   for(const row of group.items){
    if(row.entities?.length!==1||!local.has(row.entities[0]))return '';
    const id=row.entities[0];
    if(row.kind==='state'&&Object.hasOwn(states,row.state))conditions.push(id+' = '+states[row.state]);
    else if(row.kind==='numeric_state')conditions.push(threshold(id,row));
    else return '';
   }
  }
  if(sources.includes('')||conditions.includes(''))return '';
  for(const step of rule.steps){
   const op=step.configured_operation;
   if(!/^action\/\d+$/.test(step.path)||step.targets.length!==1||!local.has(step.targets[0])||!['turn_on','turn_off'].includes(op))return '';
   actions.push(step.targets[0]+(op==='turn_on'?' einschalten':' ausschalten'));
  }
  return 'Konfiguriert · Auslöser: '+sources.join(' oder ')+' · Bedingungen: '+(conditions.join(' und ')||'keine ausgewiesen')+' · Aktionen: '+actions.join(', dann ')+'.'+
   (rule.sources.some(row=>row.kind==='state')?' Zustandsauslöser nennen die Entität, nicht die Übergangsrichtung.':'');
 };
 // A graph projection is a set of configured fragments, not a complete
 // rule or execution. Only the already-admitted immutable model is used here;
 // never inspect raw config/templates, traces, or initiate another read.
 const configuredFragments=rule=>{
  if(!rule||!Object.isFrozen(rule))return '';
  const zone=initial.zones.find(row=>row.id===selectedAnchor);
  if(!zone)return '';
  const local=new Set([selectedAnchor,...zone.members.map(row=>row.id)]);
  let limited=false;
  // These are positions in the graph model's fixed scope vocabulary, not
  // a parser for automation data and not a chronological execution order.
  const scope=path=>{
   if(path==='global')return 'Allgemein';
   const parts=path.split('/'),labels=[];
   if(parts.shift()!=='action')return 'Konfigurationsposition';
   const index=token=>/^\d+$/.test(token)&&Number.isSafeInteger(Number(token))&&Number(token)<=511?Number(token)+1:null;
   const names={if:'Wenn-Bedingung',then:'Dann-Zweig',else:'Sonst-Zweig',default:'Standardzweig',
    repeat:'Wiederholung',while:'Solange-Bedingung',until:'Bis-Bedingung',sequence:'Sequenz',parallel:'Parallelgruppe'};
   for(let i=0;i<parts.length;i++){
    const token=parts[i],position=index(token);
    if(position!==null)labels.push('Position '+position);
    else if(token==='choose'&&index(parts[i+1])!==null)labels.push('Auswahlzweig '+index(parts[++i]));
    else if(Object.hasOwn(names,token))labels.push(names[token]);
    else return 'Konfigurationsposition';
   }
   return labels.join(' › ')||'Konfigurationsposition';
  };
  const decimal=value=>String(value).replace('.',',');
  const limits=row=>{
   const result=[];
   for(const [key,label] of [['above','über'],['below','unter']])
    if(typeof row[key]==='number'&&Number.isFinite(row[key])&&Math.abs(row[key])<=1e12)result.push(label+' '+decimal(row[key]));
   if(result.length===2&&row.above>=row.below)return '';
   return result.join(' und ');
  };
  const duration=ms=>Number.isSafeInteger(ms)&&ms>=0&&ms<=365*86400000?decimal(ms/1000)+' s':'';
  const virtualTypes={time:'Zeit',time_pattern:'Zeitmuster',sun:'Sonnenstand',event:'Ereignis',device:'Gerät',
   template:'Template',webhook:'Webhook',calendar:'Kalender',tag:'Tag',zone:'Zone',homeassistant:'Home Assistant'};
  const sources=[];
  for(const row of rule.sources){
   if(row.entity&&!local.has(row.entity)){sources.push('Weiterer Auslöser außerhalb des ausgewählten Ausschnitts');continue;}
   if(row.kind==='state')sources.push('Zustandsauslöser '+row.entity+' (Übergang nicht dargestellt)');
   else if(row.kind==='numeric_state'){
    const comparisons=rule.trigger_comparisons.filter(value=>value.entity===row.entity&&limits(value));
    if(comparisons.length)for(const value of comparisons)sources.push('Schwellenfragment '+row.entity+' '+limits(value));
    else sources.push('Numerischer Auslöser '+row.entity+' (Grenzwerte nicht vollständig dargestellt)');
   }else if(Object.hasOwn(virtualTypes,row.kind))sources.push(virtualTypes[row.kind]+'-Auslöser (Details nicht dargestellt)');
  }
  const states={on:'Ein',off:'Aus',home:'zu Hause',not_home:'abwesend',active:'aktiv',idle:'inaktiv',paused:'pausiert'};
  const conditionTypes={time:'Zeit',sun:'Sonnenstand',zone:'Zone',device:'Gerät',template:'Template',trigger:'Auslöser'};
  let conditionBudget=24;
  const condition=(row,depth=0)=>{
   if(--conditionBudget<0||depth>3){limited=true;return 'Weitere Unterbedingungen nicht dargestellt';}
   const group={and:'UND',or:'ODER',not:'NICHT'};
   if(Object.hasOwn(group,row.kind)){
    if(row.children.length>4)limited=true;
    const children=row.children.slice(0,4).map(child=>condition(child,depth+1));
    return group[row.kind]+' ('+(children.join('; ')||'Details nicht dargestellt')+')';
   }
   if(row.kind==='disabled')return 'Deaktivierter Bedingungseintrag';
   if(row.kind==='state'||row.kind==='numeric_state'){
    const entities=row.entities??[];
    if(!entities.length||entities.some(id=>!local.has(id)))return (row.kind==='state'?'Weitere Zustandsbedingung':'Weitere numerische Bedingung')+' (Entitäten nicht im ausgewählten Ausschnitt dargestellt)';
    if(entities.length>3)limited=true;
    const ids=entities.slice(0,3).join(', ');
    if(row.kind==='state')return 'Zustandsbedingung '+ids+(Object.hasOwn(states,row.state)?' · Wert '+states[row.state]:' · Wert nicht dargestellt');
    const bound=limits(row);
    return 'Numerische Bedingung '+ids+(bound?' · '+bound:'')+
     ((!bound||['above','below'].some(key=>typeof row[key]==='string'))?' · Grenzwerte nicht vollständig dargestellt':'');
   }
   return (Object.hasOwn(conditionTypes,row.kind)?conditionTypes[row.kind]+'-Bedingung':'Weitere Bedingung')+' (Details nicht dargestellt)';
  };
  const conditions=rule.conditions.map(group=>{
   if(group.items.length>4)limited=true;
   return scope(group.scope)+': '+group.items.slice(0,4).map(row=>condition(row)).join('; ');
  });
  const targets=step=>{
   // Non-local names/IDs are not inferred from arbitrary facts. Only a
   // target with an exact sole destination from the same complete graph
   // receives its zone ID. Shared targets never imply one destination.
   if(step.targets.length>3)limited=true;
   return step.targets.slice(0,3).map(id=>local.has(id)?id:
    Object.hasOwn(rule.target_zones,id)?id+' (andere ausgewiesene Zone: '+rule.target_zones[id]+')':
    'Nicht eindeutig ausgewiesenes Ziel');
  };
  const steps=rule.steps.map(step=>{
   const label=scope(step.path)+': ',op=step.configured_operation;
   if(op==='delay')return label+'Verzögerung '+(duration(step.configured_delay_ms)||'(Dauer nicht dargestellt)');
   if(op==='wait_template'||op==='wait_for_trigger'){
    const timeout=duration(step.configured_timeout_ms);
    const policy={continue:'bei Zeitlimit fortsetzen',abort:'bei Zeitlimit abbrechen'};
    return label+'Warten auf '+(op==='wait_template'?'Template':'Auslöser')+' (Details nicht dargestellt)'+
     (timeout?' · Zeitlimit '+timeout:step.configured_timeout_unresolved?' · Zeitlimit nicht dargestellt':'')+
     (Object.hasOwn(policy,step.configured_timeout_policy)?' · '+policy[step.configured_timeout_policy]:'');
   }
   const ids=targets(step);
   // This is the same local static graph, not the native loaded-helper
   // binding, a calculated duration, simulation or actual timer result.
   const helper=step.configured_afterrun_helper;
   if(typeof helper==='string'&&/^input_number\.[a-z0-9_]{1,128}$/.test(helper)&&local.has(helper)&&ids.length===1&&
      /^timer\.[a-z0-9_]{1,128}$/.test(step.targets[0])&&local.has(step.targets[0]))
    return label+'Konfiguriertes Ziel: '+ids[0]+' · Konfigurierter Basis-Helfer: '+helper+' (Dauer nicht berechnet)';
   if(ids.length===1&&['turn_on','turn_off'].includes(op)){
    const id=step.targets[0],verb=op==='turn_on'?' einschalten':' ausschalten';
    if(local.has(id))return label+id+verb;
    if(Object.hasOwn(rule.target_zones,id))return label+id+verb+' (andere ausgewiesene Zone: '+rule.target_zones[id]+')';
   }
   return label+(ids.length?'Konfiguriertes Ziel: '+ids.join(', '):'Weiterer Aktionsschritt (Inhalt nicht dargestellt)');
  });
  const section=(label,items,max,budget)=>{
   const rows=[];let size=0;
   for(const item of items){
    if(rows.length>=max||size+item.length+3>budget){limited=true;break;}
    rows.push(item);size+=item.length+3;
   }
   return rows.length?label+' '+rows.join(' · '):'';
  };
  const visible=[section('Auslöserfragmente:',sources,6,440),section('Bedingungsfragmente:',conditions,6,800),
   section('Aktionsfragmente:',steps,12,1250)].filter(Boolean);
  if(!visible.length)return '';
  return 'Regelstruktur nicht eindeutig bestätigt. Konfigurierte Ausschnitte · keine vollständige Regelbeschreibung. '+
   'Positionen bezeichnen Konfiguration, keine Ausführungsreihenfolge. '+visible.join(' — ')+'.'+
   (limited?' Darstellung begrenzt.':'')+' Weitere Details im Home-Assistant-Original.';
 };
 // Restrict the existing disclosure to the same individual lights throughout
 // the read and delivery. A lost binding needs another explicit disclosure.
 const sceneLights=(value,prior)=>{
  const lights=new Map();
  if(value?.current!==lease||value.completeRoster!==true)return lights;
  const zone=value.zones.find(row=>row.id===selectedAnchor),seen=new Set(),ambiguous=new Set();
  for(const row of value.zones)for(const {id} of row.members){
   if(seen.has(id))ambiguous.add(id);seen.add(id);
  }
  const names=doc.defaultView?.PilotSuiteNativeHabitusLayout?.memberLabels?.(zone?.members);
  for(const row of stockSceneCandidates(zone)){
   const {id,scenePreviewProof:proof,name}=row;
   if(!proof||ambiguous.has(id)||typeof name!=='string'||!name.trim())continue;
   const label=names?.get(id)||(name===id?id:name+' ('+id+')');
   if(!prior||prior.get(id)?.proof===proof&&prior.get(id).label===label)lights.set(id,{proof,label});
  }
  return lights;
 };
 // complete() releases the pending read before eligibility and receipt
 // checks finish. Keep intersecting the same disclosure through those
 // local reads, later checks and deliveries. Only a new click starts over.
 const observeSceneLights=value=>{
  const flight=latestDetail;
  if(kind==='scene'&&flight&&flight.card.detailToken===flight&&flight.lights?.size!==0){
   const prior=flight.lights;
   flight.lights=sceneLights(value,prior);
   if(flight.saved&&flight.card.detail&&flight.lights.size!==prior.size){
    flight.saved=false;setText(flight.card.detailStatus,detailText(flight.card.detail,''));
   }
  }
  return value;
 };
 const savedSceneText=(flight,detail,facts)=>{
  if(detail.configuration!=='identity-matched-at-read'||detail.membership!=='one-published-zone')return '';
  const targets=ownField(ownField(facts,'sceneConfig'),'entities'),lines=[];
  for(const [id,{label}] of flight.lights){
   const target=ownField(targets,id),state=typeof target==='string'?target:ownField(target,'state');
   if(state!=='on'&&state!=='off'){flight.lights.delete(id);continue;}
   const level=ownField(target,'brightness'),pct=stockBrightnessPct(level);
   let text=stockSnapshotText({id,state,brightnessPct:pct});
   if(state==='on'){
    if(pct!==null)text+=' ('+level+'/255)';
    const mode=ownField(target,'color_mode'),kelvin=ownField(target,'color_temp_kelvin'),xy=ownField(target,'xy_color');
    if((mode==='color_temp'||mode===undefined&&xy===undefined)&&Number.isSafeInteger(kelvin)&&kelvin>0&&kelvin<=100000)text+=' · '+kelvin+' K';
    else if((mode==='xy'||mode===undefined&&kelvin===undefined)&&Array.isArray(xy)&&xy.length===2&&
      [xy[0],xy[1]].every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&xy[0]+xy[1]<=1)
     text+=' · xy ('+xy.map(v=>String(v).replace('.',',')).join(' / ')+')';
   }
   lines.push(label+': '+text);
  }
  return lines.length?' Gespeichert: '+lines.join(' · ')+'.':'';
 };
 const detailText=(detail,summary)=>{
  const configuration=detail.configuration==='identity-matched-at-read'?'Konfigurationsidentität beim Lesen bestätigt.':'Konfiguration nicht bestätigt.';
  if(kind!=='automation')return configuration+summary+' Keine Aussage zur Szenenausführung.';
  const structure=detail.configuration==='identity-matched-at-read'?' '+(summary||'Regelstruktur nicht eindeutig bestätigt.'):'';
  return configuration+structure+(detail.trace?.status==='read-at-read'?' '+detail.trace.count+' Spuren beim Lesen.':' Spuren nicht bestätigt.')+' Kein aktuell laufender Pfad abgeleitet.';
 };
 const openDetails=(card,event)=>{
  const button=card.details;
  if(!detailRead||!detailAdmit||!observer||!button||rendered?.completeRoster!==true||originalFlight||detailFlight||button.hidden||button.disabled||event?.isTrusted!==true||event.currentTarget!==button||!rowCurrent(card,button))return;
  if(!detailEligible(card)){withdrawDetail(card);return;}
  if(latestDetail?.saved&&latestDetail.card.detail)setText(latestDetail.card.detailStatus,detailText(latestDetail.card.detail,''));
  for(const existing of cards.values())clearAfterrun(existing);clearDeparture(card);clearActivation(card);const flight={card};detailFlight=flight;latestDetail=flight;card.detailToken=flight;card.detail=null;setText(card.detailStatus,'Ausgewählte Konfiguration wird gelesen …');sync();
  const current=()=>card.detailToken===flight&&!!observer&&rendered?.completeRoster===true&&rowCurrent(card,button);
  const isCurrent=()=>detailFlight===flight&&current();
  // Only the optional owner receives the trusted physical click custody.
  // The pure helper invokes this synchronously before its first await;
  // the retained receipt current check does not depend on event.currentTarget
  // after DOM dispatch ends.
  const custody=Object.freeze({opener:button,event,isCurrent,receiptCurrent:current});
  let acceptedFacts=null;
  const read=request=>{
   if(!isCurrent()||event.currentTarget!==button)return null;
   const pending=detailRead(request,custody);
   return Promise.resolve(pending).then(facts=>{acceptedFacts=facts;return facts;});
  };
  const complete=()=>{
   if(detailFlight!==flight)return false;
   detailFlight=null;
   if(!baseActive())return false;
   if(card.detailToken!==flight){sync();return false;}
   if(!detailEligible(card)){withdrawDetail(card);sync();return false;}
   return rowCurrent(card,button);
  };
  void readStockSceneRuleDetails(initial,selectedAnchor,card.entity,current,read,fresh).then(detail=>{
   if(!complete())return;
   if(!detail||detail.current()!==true){
    setText(card.detailStatus,'Konfiguration nicht bestätigt. Das Original bleibt separat verfügbar.');sync();return;
   }
   const saved=kind==='scene'?savedSceneText(flight,detail,acceptedFacts):'';
   flight.saved=!!saved;
   card.detail=detail;setText(card.detailStatus,detailText(detail,saved));mountActivation(card,flight,detail,acceptedFacts);mountDeparture(card,flight,detail,acceptedFacts);sync();
   // The optional local static projection is not a physical HA read.
   // Release the existing metadata flight and show its own receipt first.
   // A delayed module cannot reserve Original or a newer disclosure.
   if(kind==='automation'&&detail.configuration==='identity-matched-at-read'){
    const facts=acceptedFacts;
    const summaryReceipt=()=>current()&&detail.current()===true;
    const summaryCurrent=()=>{
     if(latestDetail!==flight||card.detail!==detail||!summaryReceipt())return false;
     if(!detailEligible(card)){withdrawDetail(card);sync();return false;}
     return latestDetail===flight&&card.detail===detail&&summaryReceipt();
    };
    void (async()=>{
     try{
      const {projectDirectStockBrainRule}=await import('./stock-brain-rule-projection.js');
      if(!summaryCurrent())return;
      const model=projectDirectStockBrainRule(initial,selectedAnchor,card.entity,facts,summaryReceipt,fresh,true);
      const summary=configuredText(model?.rule,facts)||configuredFragments(model?.rule);
      if(!summary||!model.current()||!summaryCurrent())return;
      // Do not bind the persistent model to the transient mutable display
      // slot (card.detail); its underlying receipt remains the same token.
      card.detail={current:()=>detail.current()&&model.current()};
      setText(card.detailStatus,detailText(detail,summary));mountAfterrun(card,flight,card.detail,facts);sync();
     }catch{} // Identity and trace count remain independently available.
    })();
   }
  },()=>{
   if(!complete())return;
   setText(card.detailStatus,'Konfiguration nicht bestätigt.');sync();
  });
 };
 const build=rows=>{
  const counts=new Map(),key=name=>name.normalize('NFC').replace(/\s+/gu,' ').trim();
  for(const row of rows)counts.set(key(row.name),(counts.get(key(row.name))??0)+1);
  for(const row of rows){
   const caption=counts.get(key(row.name))>1?row.name+' ('+row.entity+')':row.name;
   const item=make('li'),title=make('strong',caption),reported=make('p'),membership=make('p'),actions=make('div'),
    original=make('button','Original in Home Assistant'),actionStatus=make('p'),details=detailRead&&detailAdmit?make('button','Konfiguration prüfen'):null,detailStatus=make('p');
   original.type='button';original.setAttribute('aria-label','Original in Home Assistant · '+row.name+' ('+row.entity+')');
   actionStatus.setAttribute('role','status');detailStatus.setAttribute('role','status');
   actions.append(original);if(details){details.type='button';details.hidden=details.disabled=true;details.setAttribute('aria-label','Konfiguration prüfen · '+row.name+' ('+row.entity+')');actions.append(details);}
   item.append(title,reported,membership,actions,actionStatus);if(details)item.append(detailStatus);
   list.append(item);rememberEdge(list,item);rememberEdge(item,actions);rememberEdge(actions,original);if(details)rememberEdge(actions,details);
   const card={entity:row.entity,item,title,reported,membership,actions,original,actionStatus,details,detailStatus,detail:null,detailToken:null,activation:null,departure:null,afterrun:null};cards.set(row.entity,card);
   original.onclick=event=>openOriginal(card,event);
   if(details)details.onclick=event=>openDetails(card,event);
   if(!openMethod)setText(actionStatus,'Original-Zugriff derzeit nicht bestätigt.');
  }
 };
 const draw=value=>{
  if(!baseActive()||!alive(value,baseActive)||ownField(value,'current')!==lease){neutral();return false;}
  const projected=projectStockSceneRuleList(initial,selectedAnchor,baseActive,fresh);
  if(!projected||projected.current()!==true){neutral();return false;}
  const zones=ownField(value,'zones'),zone=zones?.find(row=>ownField(row,'id')===selectedAnchor),name=ownField(zone,'name');
  if(typeof name!=='string'||!name.trim()||name.length>128){neutral();return false;}
  const labels=doc.defaultView?.PilotSuiteWorkspaceModel?.zoneNavigationLabels?.(
   zones.map(row=>({id:ownField(row,'id'),name:ownField(row,'name')})));
  setText(heading,category+' · '+(labels?.get(selectedAnchor)||zoneNavigationName(name)||selectedAnchor));
  const rows=kind==='automation'?projected.automations:projected.scenes;
  if(!rendered)build(rows);
  else if(rows.length!==cards.size||rows.some(row=>!cards.has(row.entity))){neutral();return false;}
  observeSceneLights(value);
  rendered=projected;
  setText(status,rows.length+' '+(rows.length===1?(kind==='automation'?'Automation':'Szene'):category)+' direkt zugeordnet.'+(projected.completeRoster?'':' Bestand nicht vollständig bestätigt.'));
  for(const row of rows){
   const card=cards.get(row.entity);
   if(card.item.parentElement!==list||list.parentElement!==root){neutral();return false;}
   setText(card.reported,reportedText(row));setText(card.membership,membershipText(row));
   if(card.detail&&card.detail.current()!==true){clearDeparture(card);clearActivation(card);clearAfterrun(card);card.detail=null;setText(card.detailStatus,'Konfigurationslesung nicht mehr bestätigt.');}
  }
  sync();return !retired;
 };
 const dispose=()=>{
  if(disposed)return;disposed=true;retired=true;originalFlight=null;latestOriginal=null;detailFlight=null;latestDetail=null;rendered=null;for(const card of cards.values()){clearDeparture(card);clearAfterrun(card);}cards.clear();stopDelivery();stopObserver();
  if(ownsRoot())host.replaceChildren();
 };
 if(!category){neutral('Ansicht nicht bestätigt.');return dispose;}
 heading.textContent=category;
 if(typeof selectedAnchor!=='string'||!directAnchor.test(selectedAnchor)){
  neutral('Wähle zuerst eine Habitus-Zone.');return dispose;
 }
 if(typeof readMethod!=='function'||typeof watchMethod!=='function'||!baseActive()){neutral();return dispose;}
 observePhysicalMount();
 try{
  initial=fresh();lease=ownField(initial,'current');const zones=ownField(initial,'zones');
  const zone=Array.isArray(zones)?zones.find(row=>ownField(row,'id')===selectedAnchor):null;
  const zoneName=ownField(zone,'name');
  if(typeof lease!=='function'||typeof zoneName!=='string'||!zoneName.trim()||zoneName.length>128){neutral('Diese Habitus-Zone ist aktuell nicht bestätigt.');return dispose;}
  note.textContent='Aktuell direkt zugeordnete Entitäten aus Home Assistant. '+
   (detailRead&&detailAdmit?'Konfigurationsdetails nur bei aktuell bestätigter Identität und ausdrücklicher Auswahl. ':'Konfigurationsdetails sind noch nicht direkt angebunden. ')+
   (activationMethod?'Bearbeiten erfolgt im Original. Ein HA-Szenenstart ist nur bei aktuell bestätigten Zielzuordnungen verfügbar.':'Bearbeiten und Ausführen erfolgen hier nicht.')+(openMethod&&observer?' Das Original ist bei bestätigtem Bestand separat verfügbar.':'');
  if(draw(initial)){
   const handle=Reflect.apply(watchMethod,facade,[draw,()=>{if(!disposed)neutral();}]);
   if(!handle||typeof handle.stop!=='function'){neutral();return dispose;}
   if(retired||disposed)handle.stop();else delivery=handle;
  }
 }catch{neutral();}
 return dispose;
}
