const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const web=path.join(__dirname,'../pilotsuite/web');
const uri=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const inventory=uri(fs.readFileSync(path.join(web,'stock-habitus-inventory.js'),'utf8'));
const lib=import(uri(fs.readFileSync(path.join(web,'stock-scene-preview.js'),'utf8').replace('./stock-habitus-inventory.js',inventory)
 .replace('./stock-brain-rule-projection.js',uri(fs.readFileSync(path.join(web,'stock-brain-rule-projection.js'),'utf8')))));
const anchor='binary_sensor.kitchen',a='light.a',b='light.b',ids=[a,b];
function fixture(){
 const state=(entity_id,value,attributes)=>({entity_id,state:value,attributes});
 const lamp=(entity_id,extra={})=>({entity_id,id:entity_id.replace('.','_'),device_id:entity_id.replace('.','_')+'_device',
   modified_at:10,platform:'hue',translation_key:'hue_light',labels:['kitchen'],...extra});
 const states={[anchor]:state(anchor,'off',{device_class:'occupancy'}),[a]:state(a,'on',{brightness:191,private:'never'}),
   [b]:state(b,'off',{brightness:255}), 'light.group':state('light.group','on',{brightness:120})};
 const entries=[{entity_id:anchor,area_id:'r',labels:['habitus_zone','kitchen']},lamp(a),lamp(b),
   lamp('light.group',{translation_key:'hue_group'})];
 const registries={'config/entity_registry/list':entries,'config/area_registry/list':[{area_id:'r',labels:['kitchen']}],
   'config/label_registry/list':['habitus_zone','kitchen','other'].map(label_id=>({label_id}))};
 let onRead=()=>{};const calls=[];
 return {states,entries,calls,hook(fn){onRead=fn;},facade:{states,async callWS({type}){
  assert.ok(Object.hasOwn(registries,type));calls.push(type);onRead(type,calls.length);
  return structuredClone(registries[type]);
 }}};
}
test('exact positively identified lamps, two stock registry reads, explicit OFF without stale brightness',async()=>{
 const {readStockScenePreview:read}=await lib,f=fixture();
 assert.deepEqual(await read(f.facade,()=>true,anchor,ids),[
  {id:a,name:a,state:'on',brightness:191},{id:b,name:b,state:'off',brightness:null}]);
 assert.equal(f.calls.length,6);
 assert.equal(await read(f.facade,()=>true,anchor,['light.group']),null);
 assert.equal(await read(f.facade,()=>true,anchor,[a,a]),null);
 assert.equal(await read(f.facade,()=>true,anchor,[a,b,'light.c','light.d','light.e','light.f']),null);
 f.states[a].attributes.brightness=256;
 assert.equal(await read(f.facade,()=>true,anchor,ids),null);
});
test('all-or-none when a state object, attribute, zone membership or actor changes',async()=>{
 const {readStockScenePreview:read}=await lib;
 for(const mutation of [
  f=>{f.states[a]={...f.states[a]};},
  f=>{f.states[b].attributes.brightness=254;},
  f=>{f.entries[2].labels=['other'];},
  f=>{f.entries[2].modified_at++;},
 ]){
  const f=fixture();f.hook((_,n)=>{if(n===4)mutation(f);});
  assert.equal(await read(f.facade,()=>true,anchor,ids),null);
 }
 const f=fixture();let active=true;f.hook((_,n)=>{if(n===4)active=false;});
 assert.equal(await read(f.facade,()=>active,anchor,ids),null);
});

// Stable inert publications use the same local no-I/O owner reader. Each
// selected fact callback correlates to that exact publication lease pointer.
const directCurrentLib=lib.then(module=>({
 ...module,
 projectStockSceneRuleList:(publication,anchor,active,fresh=()=>publication)=>module.projectStockSceneRuleList(publication,anchor,active,fresh),
 readStockSceneRuleDetails:(publication,anchor,entity,active,read,fresh=()=>publication)=>
  module.readStockSceneRuleDetails(publication,anchor,entity,active,request=>
    Promise.resolve(read(request)).then(facts=>facts&&{...facts,publicationCurrent:publication.current}),fresh),
}));

const automation='automation.kitchen_rule',secondRule='automation.other_rule',scene='scene.kitchen_scene';
const ruleKey='fixture_rule_123',sceneKey='fixture_scene_456',registryId='a'.repeat(32);
const otherAnchor='binary_sensor.other';
function selectedPublication({completeRoster=true,shared=true}={}){
 let current=true,active=true;
 const member=(id,name,state)=>Object.freeze({id,name,state});
 const list=[member(automation,'Gleich','on'),member(secondRule,'Gleich','off'),member(scene,'Szenenname','unknown'),member(a,'Light','on')];
 const zones=[Object.freeze({id:anchor,tag:'kitchen',name:'Kitchen',members:Object.freeze(list)}),
  Object.freeze({id:otherAnchor,tag:'other',name:'Other',members:Object.freeze([...(shared?[member(scene,'Szenenname','unknown')]:[]),member('automation.foreign','Foreign','on')])})];
 const publication=Object.freeze({status:'current',zones:Object.freeze(zones),completeRoster,current:()=>current});
 return {publication,active:()=>active,retire(){current=false;},leave(){active=false;},list};
}
function factSet(kind,entity,tag='kitchen'){
 const key=kind==='automation'?ruleKey:sceneKey;
 let current=true;
 const registry={entity_id:entity,id:registryId,unique_id:key,platform:kind==='automation'?'automation':'homeassistant',labels:kind==='scene'?[tag,'other']:[tag],hidden_by:null,disabled_by:null};
 const state={entity_id:entity,state:kind==='automation'?'on':'unknown',attributes:kind==='automation'?{id:key,current:4,last_triggered:'2026-12-27T00:00:00Z'}:{id:key,entity_id:[a],private:'discard'}};
 const facts={anchor,entity,kind,current:()=>current,registry,state,
  ...(kind==='automation'?{automationConfig:{config:{id:key,use_blueprint:{path:'private',input:{secret:'do not export'}}}},
    traceList:[{domain:'automation',item_id:key,run_id:'1'.repeat(32),state:'running',last_step:'private',error:'private'},
               {domain:'automation',item_id:key,run_id:'2'.repeat(32),state:'stopped',not_triggered:true}]}:
    {sceneConfig:{id:key,name:'Private config',entities:{[a]:{state:'on',brightness:128,private:'discard'}}}})};
 return {facts,retire(){current=false;}};
}
test('direct selected rule and scene list uses current publication only, equal names stay distinct, no effect claims',async()=>{
 const {projectStockSceneRuleList:project}=await directCurrentLib,f=selectedPublication();
 const list=project(f.publication,anchor,f.active);
 assert.equal(list.status,'current-at-read');assert.equal(list.anchor,anchor);assert.equal(list.completeRoster,true);
 assert.deepEqual(list.automations.map(row=>[row.entity,row.name,row.reported,row.membership]),
  [[automation,'Gleich','enabled','one-published-zone'],[secondRule,'Gleich','disabled','one-published-zone']]);
 assert.deepEqual(list.scenes.map(row=>[row.entity,row.reported,row.membership]),[[scene,'unknown','multiple-published-zones']]);
 assert.equal(list.scenes[0].originalEntity,scene);assert.equal(list.current(),true);
 assert.equal(project(f.publication,'binary_sensor.missing',f.active),null);
 assert.equal(project(f.publication,anchor,()=>false),null);
 f.retire();assert.equal(list.current(),false);assert.equal(project(f.publication,anchor,f.active),null);
 const partial=selectedPublication({completeRoster:false,shared:false}),p=project(partial.publication,anchor,partial.active);
 assert.equal(p.completeRoster,false);assert.equal(p.scenes[0].membership,'unknown');
});
test('read-only selected details invokes only the explicit current actor callback and projects no raw config or active path',async()=>{
 const {readStockSceneRuleDetails:read}=await directCurrentLib,f=selectedPublication(),calls=[];
 for(const [kind,entity] of [['automation',automation],['scene',scene]]){
  const q=factSet(kind,entity);
  const detail=await read(f.publication,anchor,entity,f.active,request=>{calls.push(request);return q.facts;});
  assert.equal(detail.status,'current-at-read');assert.equal(detail.entity,entity);assert.equal(detail.originalEntity,entity);
  assert.equal(detail.configuration,'identity-matched-at-read');assert.equal(detail.reported,kind==='automation'?'enabled':'unknown');
  assert.deepEqual(detail.trace,kind==='automation'?{status:'read-at-read',count:2}:null);
  const text=JSON.stringify(detail);for(const token of ['private','do not export','last_step','last_triggered','run_id','current_branch','actions','brightness','Private config'])assert(!text.includes(token),token);
  assert.equal(detail.current(),true);q.retire();assert.equal(detail.current(),false);
 }
 assert.deepEqual(calls,[{anchor,entity:automation,kind:'automation'},{anchor,entity:scene,kind:'scene'}]);
 const no=()=>assert.fail('read callback for unadmitted entity');for(const id of ['automation.foreign',a,'scene.missing','automation.kitchen_rule?bad'])assert.equal(await read(f.publication,anchor,id,f.active,no),null);
 assert.equal(await read(f.publication,otherAnchor,automation,f.active,no),null);
});
test('selected current user detail denies changed scope, mismatched stock registry/State and unrelated responses',async()=>{
 const {readStockSceneRuleDetails:read}=await directCurrentLib;
 for(const mutation of [
  q=>{q.facts.anchor=otherAnchor},q=>{q.facts.entity=secondRule},q=>{q.facts.kind='scene'},
  q=>{q.facts.registry.entity_id=secondRule},q=>{q.facts.registry.id='bad'},q=>{q.facts.registry.labels=['other']},q=>{q.facts.registry.labels=['kitchen','other']},q=>{q.facts.registry.labels.length=2},
  q=>{q.facts.registry.hidden_by='user'},q=>{q.facts.registry.disabled_by='integration'},q=>{q.facts.state.entity_id=secondRule},
  q=>{q.facts.registry=Object.create(q.facts.registry)},q=>{q.facts.state=Object.create(q.facts.state)},q=>q.retire(),
 ]){
  const f=selectedPublication(),q=factSet('automation',automation);mutation(q);
  assert.equal(await read(f.publication,anchor,automation,f.active,()=>q.facts),null);
 }
 for(const loss of ['leave','retire','facts']){
  const f=selectedPublication(),q=factSet('automation',automation);let resolve,calls=0;
  const pending=read(f.publication,anchor,automation,f.active,()=>{calls++;return new Promise(ok=>resolve=ok);});
  assert.equal(calls,1);if(loss==='facts')q.retire();else f[loss]();resolve(q.facts);assert.equal(await pending,null);assert.equal(calls,1);
 }
 const f=selectedPublication();let calls=0;
 assert.equal(await read(f.publication,anchor,automation,f.active,()=>{calls++;throw Error('private upstream');}),null);assert.equal(calls,1);
});
test('stock detail preserves Original for unknown/unavailable and never manufactures config/trace identities',async()=>{
 const {readStockSceneRuleDetails:read}=await directCurrentLib;
 for(const [kind,entity] of [['automation',automation],['scene',scene]]){
  for(const value of ['unknown','unavailable','restored']){
   const f=selectedPublication(),q=factSet(kind,entity);
   q.facts.state.state=value==='restored'?'on':value;
   if(value==='restored')q.facts.state.attributes.restored=true;
   const detail=await read(f.publication,anchor,entity,f.active,()=>q.facts);
   assert.equal(detail.originalEntity,entity);assert.equal(detail.reported,value==='unavailable'?'unavailable':'unknown');
  }
 }
 for(const mutate of [
  q=>{q.facts.automationConfig.config.id='foreign'},
  q=>{delete q.facts.automationConfig},
  q=>{q.facts.registry.unique_id='other'},
  q=>{q.facts.registry.platform='thirdparty'},
  q=>{q.facts.automationConfig={config:Object.create({id:ruleKey})}},
 ]){
  const f=selectedPublication(),q=factSet('automation',automation);mutate(q);
  const detail=await read(f.publication,anchor,automation,f.active,()=>q.facts);
  assert.equal(detail.originalEntity,automation);assert.equal(detail.configuration,'unavailable');assert.deepEqual(detail.trace,{status:'unavailable'});
 }
 for(const mutate of [
  q=>{q.facts.traceList[0].item_id='foreign'},q=>{q.facts.traceList[0].domain='script'},
  q=>{q.facts.traceList[0].run_id='unsafe'},q=>{q.facts.traceList[0].state='guess'},
  q=>{q.facts.traceList.push(q.facts.traceList[0])},q=>{q.facts.traceList.length=3},q=>{delete q.facts.traceList},
 ]){
  const f=selectedPublication(),q=factSet('automation',automation);mutate(q);
  const detail=await read(f.publication,anchor,automation,f.active,()=>q.facts);
  assert.equal(detail.configuration,'identity-matched-at-read');assert.deepEqual(detail.trace,{status:'unavailable'});
 }
 const f=selectedPublication(),q=factSet('automation',automation);q.facts.traceList=[];
 assert.deepEqual((await read(f.publication,anchor,automation,f.active,()=>q.facts)).trace,{status:'read-at-read',count:0});
 for(const mutate of [q=>{q.facts.state.attributes.id='foreign'},q=>{q.facts.sceneConfig.id='foreign'},q=>{q.facts.sceneConfig.entities=null},q=>{q.facts.registry.platform='hue'}]){
  const f=selectedPublication(),q=factSet('scene',scene);mutate(q);
  const detail=await read(f.publication,anchor,scene,f.active,()=>q.facts);
  assert.equal(detail.originalEntity,scene);assert.equal(detail.configuration,'unavailable');assert.equal(detail.trace,null);
 }
});
test('ambiguous and malformed publication cannot imply a complete selected list or selected read',async()=>{
 const {projectStockSceneRuleList:project,readStockSceneRuleDetails:read}=await directCurrentLib;
 const f=selectedPublication(),zone=f.publication.zones[0];
 for(const zones of [[zone,zone],[{...zone,members:[...zone.members,zone.members[0]]}], [{...zone,members:[...zone.members,{id:'automation.malformed',name:null,state:'on'}]}],
  [zone,{...f.publication.zones[1],tag:'kitchen'}],
  [zone,{...f.publication.zones[1],members:[{id:scene,name:'Conflicting identity',state:'on'}]}]]){
  const pub={...f.publication,zones};assert.equal(project(pub,anchor,f.active),null);
  assert.equal(await read(pub,anchor,automation,f.active,()=>assert.fail('ambiguous publication read')),null);
 }
 assert.equal(project({...f.publication,completeRoster:null},anchor,f.active),null);
});

test('exact existing stock inventory supplies directly labelled rule/scene rows without a parallel registry',async()=>{
 const {projectStockSceneRuleList:project}=await directCurrentLib,{projectStockHabitusInventory:inventoryProject}=await import(inventory),f=fixture();
 for(const [id,value,labels,hidden] of [[automation,'on',['kitchen'],null],[scene,'unknown',['kitchen'],null],
  ['automation.foreign','off',['other'],null],['scene.hidden','unknown',['kitchen'],'user'],['scene.unassigned','unknown',[],null]]){
  f.entries.push({entity_id:id,platform:id.startsWith('scene.')?'homeassistant':'automation',labels,hidden_by:hidden,name:id});
  f.states[id]={entity_id:id,state:value,attributes:{friendly_name:id}};
 }
 const data=inventoryProject({labels:['habitus_zone','kitchen','other'].map(label_id=>({label_id})),areas:[{area_id:'r',labels:['kitchen']}],
  entities:f.entries,states:f.states,selected:anchor});
 assert.equal(data.status,'current');assert.equal(data.selected.anchor,anchor);
 const publication=Object.freeze({status:data.status,zones:data.zones,completeRoster:true,current:()=>true});
 const picked=project(publication,anchor,()=>true);
 assert.deepEqual(picked.automations.map(row=>row.entity),[automation]);assert.deepEqual(picked.scenes.map(row=>row.entity),[scene]);
 assert.deepEqual(f.calls,[],'no second registry read or projection fetch');
});

function refreshedPublication(publication,mutate,{current=publication.current}={}){
 const zones=publication.zones.map(zone=>Object.freeze({...zone,members:Object.freeze(mutate(zone))}));
 return Object.freeze({...publication,zones:Object.freeze(zones),current});
}
function withoutSelected(publication){
 return refreshedPublication(publication,zone=>zone.members.filter(row=>row.id!==automation));
}
test('fresh local publication denies held selected metadata after observed omission despite same old lease',async()=>{
 const {projectStockSceneRuleList:project,readStockSceneRuleDetails:read}=await lib;
 const f=selectedPublication(),old=f.publication,active=f.active,q=factSet('automation',automation);
 q.facts.publicationCurrent=old.current;let latest=old,resolve,calls=0;
 const fresh=()=>latest;
 const previous=project(old,anchor,active,fresh);assert(previous.current());
 const pending=read(old,anchor,automation,active,()=>{calls++;return new Promise(ok=>resolve=ok);},fresh);
 assert.equal(calls,1);latest=withoutSelected(old);assert(old.current());assert.equal(latest.current,old.current);
 resolve(q.facts);assert.equal(await pending,null,'held metadata is not admitted from old omitted member');
 assert.equal(previous.current(),false);assert.equal(project(old,anchor,active,fresh),null);
 assert.equal(await read(old,anchor,automation,active,()=>{calls++;return q.facts;},fresh),null);assert.equal(calls,1);
});
test('fresh list/result current are sticky across observed omission and same-lease restoration',async()=>{
 const {projectStockSceneRuleList:project,readStockSceneRuleDetails:read}=await lib;
 const f=selectedPublication(),old=f.publication,q=factSet('automation',automation);
 q.facts.publicationCurrent=old.current;let latest=old;
 const fresh=()=>latest;
 const list=project(old,anchor,f.active,fresh),detail=await read(old,anchor,automation,f.active,()=>q.facts,fresh);
 assert(list.current()&&detail.current());latest=withoutSelected(old);
 assert.equal(detail.current(),false);assert.equal(list.current(),false);
 latest=old;assert.equal(detail.current(),false);assert.equal(list.current(),false);
});
test('fresh same-lease state-only publication is valid; another lease or wrong fact-owner pointer is not',async()=>{
 const {projectStockSceneRuleList:project,readStockSceneRuleDetails:read}=await lib;
 const f=selectedPublication(),old=f.publication,q=factSet('automation',automation);q.facts.publicationCurrent=old.current;
 let latest=refreshedPublication(old,zone=>zone.members.map(row=>row.id===automation?Object.freeze({...row,state:'off'}):row));
 const fresh=()=>latest;
 assert.equal(project(old,anchor,f.active,fresh).automations.find(row=>row.entity===automation).reported,'disabled');
 q.facts.state.state='off';const detail=await read(old,anchor,automation,f.active,()=>q.facts,fresh);
 assert.equal(detail.reported,'disabled');assert(detail.current());
 latest=refreshedPublication(old,zone=>zone.members,{current:()=>true});assert.equal(detail.current(),false);
 let calls=0;assert.equal(await read(old,anchor,automation,f.active,()=>{calls++;return q.facts;},fresh),null);assert.equal(calls,0);
 latest=old;
 const other=factSet('automation',automation);other.facts.publicationCurrent=()=>true;
 assert.equal(await read(old,anchor,automation,f.active,()=>other.facts,fresh),null);
 delete other.facts.publicationCurrent;assert.equal(await read(old,anchor,automation,f.active,()=>other.facts,fresh),null);
 const result=await read(old,anchor,automation,f.active,()=>q.facts,fresh);assert(result.current());
 q.facts.publicationCurrent=()=>true;assert.equal(result.current(),false);q.facts.publicationCurrent=old.current;assert.equal(result.current(),false);
});
test('missing or malformed fresh reader denies selected metadata before callback, fresh membership identity may not change',async()=>{
 const {projectStockSceneRuleList:project,readStockSceneRuleDetails:read}=await lib;
 const f=selectedPublication(),old=f.publication,q=factSet('automation',automation);q.facts.publicationCurrent=old.current;
 let calls=0;const ask=()=>{calls++;return q.facts};
 for(const reader of [undefined,()=>null,()=>{throw Error('local reader retired')},()=>refreshedPublication(old,zone=>zone.members.map(row=>row.id===automation?{...row,name:'different'}:row))]){
  assert.equal(project(old,anchor,f.active,reader),null);assert.equal(await read(old,anchor,automation,f.active,ask,reader),null);assert.equal(calls,0);
 }
});

test('unrelated current fact receipt cannot be joined to selected publication with matching IDs',async()=>{
 const {readStockSceneRuleDetails:read}=await lib,f=selectedPublication(),q=factSet('automation',automation),fresh=()=>f.publication;
 for(const pointer of [undefined,()=>true]){
  q.facts.publicationCurrent=pointer;
  assert.equal(await read(f.publication,anchor,automation,f.active,()=>q.facts,fresh),null);
 }
 q.facts.publicationCurrent=f.publication.current;
 const detail=await read(f.publication,anchor,automation,f.active,()=>q.facts,fresh);assert(detail.current());
 q.facts.publicationCurrent=()=>true;assert.equal(detail.current(),false);
 q.facts.publicationCurrent=f.publication.current;assert.equal(detail.current(),false);
});
test('fresh selected membership tags must still match even when visible shared count has not changed',async()=>{
 const {projectStockSceneRuleList:project,readStockSceneRuleDetails:read}=await lib;
 const f=selectedPublication(),old=f.publication,third={id:'binary_sensor.third',tag:'third',name:'Third',members:[]};
 const initial=Object.freeze({...old,zones:Object.freeze([...old.zones,third])});
 const shifted=refreshedPublication(initial,zone=>zone.tag==='other'?zone.members.filter(row=>row.id!==scene):zone.tag==='third'?[initial.zones[1].members.find(row=>row.id===scene)]:zone.members);
 const fresh=()=>shifted;let calls=0;
 assert.equal(project(initial,anchor,f.active,fresh),null);
 assert.equal(await read(initial,anchor,scene,f.active,()=>{calls++;return null;},fresh),null);assert.equal(calls,0);
});

for(const [mode,mutate] of [
 ['contradictory',attrs=>{attrs.id='foreign';return attrs;}],
 ['missing',attrs=>{delete attrs.id;return attrs;}],
 ['inherited',attrs=>{delete attrs.id;return Object.assign(Object.create({id:ruleKey}),attrs);}],
]){
 test('loaded stock automation '+mode+' State config ID is neutral, exact Original retained',async()=>{
  const {readStockSceneRuleDetails:read}=await lib,f=selectedPublication(),q=factSet('automation',automation);
  q.facts.publicationCurrent=f.publication.current;q.facts.state.attributes=mutate(q.facts.state.attributes);
  let calls=0;
  const detail=await read(f.publication,anchor,automation,f.active,request=>{calls++;assert.deepEqual(request,{anchor,entity:automation,kind:'automation'});return q.facts;},()=>f.publication);
  assert(detail&&detail.current());assert.equal(detail.originalEntity,automation);assert.equal(detail.reported,'enabled');
  assert.equal(detail.configuration,'unavailable');assert.deepEqual(detail.trace,{status:'unavailable'});assert.equal(calls,1);
 });
}

/* Same small DOM-inert mount style as the existing direct stock inventory
 * fixture, with actual parent/connection/focus and trusted-event inputs. */
function directRuleDOM(observerAvailable=true){
 let doc;const observers=[];
 const recordRemoval=(parent,child)=>{
  for(const watcher of observers)for(const [target,options] of watcher.targets){
   let current=parent,matched=target===parent;
   while(!matched&&options.subtree&&current?.parentNode){current=current.parentNode;matched=current===target;}
   if(matched){watcher.records.push({type:'childList',target:parent,removedNodes:[child]});break;}
  }
 };
 class Observer{
  constructor(callback){this.callback=callback;this.targets=new Map();this.records=[];this.stops=0;observers.push(this);}
  observe(target,options){this.targets.set(target,options);}
  takeRecords(){const rows=this.records;this.records=[];return rows;}
  disconnect(){this.stops++;this.targets.clear();this.records=[];}
  flush(){const rows=this.takeRecords();if(rows.length)this.callback(rows);}
 }
 class N{
  constructor(tag){this.tagName=tag.toUpperCase();this.nodeType=1;this.children=[];this.parentElement=null;this.ownerDocument=doc;this.hidden=false;this.disabled=false;this._text='';this.attrs={};}
  get parentNode(){return this===doc.body?doc:this.parentElement;}
  getRootNode(){let row=this;while(row.parentNode)row=row.parentNode;return row;}
  get isConnected(){return this===doc.body||this.parentElement?.isConnected===true;}
  append(...rows){for(const row of rows){if(row.parentElement){const parent=row.parentElement;recordRemoval(parent,row);parent.children=parent.children.filter(x=>x!==row);}row.parentElement=this;this.children.push(row);}}
  replaceChildren(...rows){for(const child of this.children){recordRemoval(this,child);child.parentElement=null;}this.children=[];this._text='';this.append(...rows);}
  set textContent(value){this.replaceChildren();this._text=String(value);}
  get textContent(){return this._text+this.children.map(row=>row.textContent).join(' ');}
  setAttribute(name,value){this.attrs[name]=String(value);}
  getAttribute(name){return this.attrs[name]??null;}
  getClientRects(){for(let row=this;row;row=row.parentElement)if(row.hidden)return [];return this.isConnected?[{width:100,height:20}]:[];}
  contains(node){return this===node||this.children.some(child=>child.contains(node));}
  focus(){doc.activeElement=this;}
 }
 doc={nodeType:9,parentNode:null,hidden:false,activeElement:null,createElement:tag=>new N(tag),defaultView:observerAvailable?{MutationObserver:Observer,PilotSuiteWorkspaceModel:require('../pilotsuite/web/workspace-model.js')}:{}};
 doc.body=new N('body');
 const host=new N('main'),section=new N('section');doc.body.append(section);section.append(host);
 return {doc,host,section,node:tag=>new N(tag),observers,flushDOM:()=>observers.forEach(observer=>observer.flush())};
}

const descend=(node,match)=>[...(match(node)?[node]:[]),...node.children.flatMap(child=>descend(child,match))];
const findButton=(host,label)=>descend(host,node=>node.tagName==='BUTTON'&&node.textContent===label);
const sourceClick=(button,trusted=true,currentTarget=button)=>button.onclick({isTrusted:trusted,currentTarget});
const settleView=()=>new Promise(resolve=>setImmediate(resolve));
async function ruleMountFixture({kind='automation',anchorOverride=anchor,original=true,readSelectedFacts=null,canReadSelectedFacts=typeof readSelectedFacts==='function'?(_request,scope)=>scope():null,facadeOverride=null,publicationOverride=null,observerAvailable=true,mountLibrary=lib}={}){
 const {mountDirectStockSceneRules:mount}=await mountLibrary,f=selectedPublication(),dom=directRuleDOM(observerAvailable);
 let latest=publicationOverride?publicationOverride(f.publication):f.publication,reads=0,watches=0,stops=0,listener=null,retire=null,physicalActive=true;
 const calls=[],events=[];
 const facade={panelContract:{appDirect:true},user:{id:'fixture-admin',is_admin:true},connection:{connected:true},
  readDirectStockPublication(){assert.equal(this,facade);reads++;return latest;},
  watchDirectStockPublication(change,withdraw){assert.equal(this,facade);watches++;listener=change;retire=withdraw;return {stop(){stops++;}};},
  callWS(){assert.fail('never read another registry or custom namespace');},callApi(){assert.fail('never use generic API');},
  ...(original?{openDirectStockOriginal(request){assert.equal(this,facade);assert.equal(request.event.isTrusted,true);assert.equal(request.event.currentTarget,request.opener);
   assert.equal(request.isCurrent(),true);request.opener.disabled=true;
   const pending=new Promise(resolve=>events.push({request,resolve}));calls.push(request);return pending;}}:{})};
 if(facadeOverride)facadeOverride(facade);
 const dispose=mount(dom.host,{facade,active:()=>physicalActive&&f.active(),selectedAnchor:anchorOverride,kind,readSelectedFacts,canReadSelectedFacts});
 return {...dom,f,facade,dispose,calls,events,originals:()=>findButton(dom.host,'Original in Home Assistant'),
  detailButtons:()=>findButton(dom.host,'Konfiguration prüfen'),get counters(){return {reads,watches,stops};},
  update(pub){latest=pub;return listener?.(pub);},withdraw(){retire?.();},leave(){physicalActive=false;},restore(){physicalActive=true;},
  current:()=>latest};
}
test('direct selected Automation view is a real mounted list, exact names/IDs and state refresh without replacing or moving focus',async()=>{
 const v=await ruleMountFixture();
 assert.match(v.host.textContent,/Automationen · Kitchen/);
 assert.match(v.host.textContent,/2 Automationen direkt zugeordnet/);
 assert.match(v.host.textContent,/Gleich \(automation.kitchen_rule\)/);assert.match(v.host.textContent,/Gleich \(automation.other_rule\)/);
 assert.match(v.host.textContent,/Aktiviert · nicht gleichbedeutend mit laufender Ausführung/);assert.match(v.host.textContent,/Deaktiviert/);
 assert(!v.host.textContent.includes('automation.foreign'));assert(!v.host.textContent.includes('Szenenname'));
 const [first,second]=v.originals();assert(first&&second);assert.match(first.getAttribute('aria-label'),/^Original in Home Assistant · Gleich \(automation.kitchen_rule\)$/);
 assert.notEqual(first.getAttribute('aria-label'),second.getAttribute('aria-label'));assert.equal(v.detailButtons().length,0);
 assert.match(v.host.textContent,/Konfigurationsdetails sind noch nicht direkt angebunden/);assert.equal(v.counters.watches,1);
 first.focus();const next=refreshedPublication(v.current(),zone=>zone.members.map(row=>row.id===automation?{...row,state:'unavailable'}:row));
 assert.equal(v.update(next),true);assert.equal(v.originals()[0],first);assert.equal(v.doc.activeElement,first);
 assert.match(v.host.textContent,/Nicht verfügbar/);assert.equal(v.calls.length,0);
 v.dispose();v.dispose();assert.equal(v.counters.stops,1);assert.equal(v.host.children.length,0);assert.equal(v.observers.length,1);assert.equal(v.observers[0].stops,1);
});
test('scene heading reserves a third real name on refresh without changing Original or focus',async()=>{
 const names=(pub,third)=>({...pub,zones:[
  {...pub.zones[0],name:'Büro'},{...pub.zones[1],name:'Bu\u0308ro'},
  {id:'binary_sensor.third',name:third,tag:'third',members:[]}]});
 const v=await ruleMountFixture({kind:'scene',publicationOverride:pub=>names(pub,'Zimmer')});
 const [heading]=descend(v.host,node=>node.tagName==='H2'),[button]=v.originals();
 const generated='Büro ('+anchor+')';button.focus();
 for(const [third,suffix] of [[generated,' #2'],['Zimmer','']]){
  assert.equal(v.update(names(v.current(),third)),true);
  assert.equal(heading.textContent,'Szenen · '+generated+suffix);
  assert.equal(v.originals()[0],button);assert.equal(v.doc.activeElement,button);
 }
 assert.equal(v.calls.length,0);assert.equal(v.counters.watches,1);v.dispose();
});
for(const [kind,category] of [['automation','Automationen'],['scene','Szenen']])for(const selected of [anchor,otherAnchor]){
 test(kind+' heading follows the zone chooser on mount and refresh for '+selected,async()=>{
  const names=(pub,other)=>({...pub,zones:pub.zones.map(zone=>({...zone,name:zone.id===selected?'Flur · Zonenpräsenz':other}))});
  const initial=selected===anchor?'Flur':'Küche',unique=category+' · Flur',shared=unique+' ('+selected+')';
  const v=await ruleMountFixture({kind,anchorOverride:selected,publicationOverride:pub=>names(pub,initial)});
  const [heading]=descend(v.host,node=>node.tagName==='H2'),[button]=v.originals();
  assert.equal(heading.textContent,initial==='Flur'?shared:unique);
  button.focus();
  for(const [other,expected] of [['Flur',shared],['Küche',unique],['Flur · Zonenpräsenz',shared]]){
   assert.equal(v.update(names(v.current(),other)),true);
   assert.equal(heading.textContent,expected);assert(heading.isConnected);
   assert.equal(v.originals()[0],button);assert.equal(v.doc.activeElement,button);
  }
  assert.equal(v.calls.length,0);assert.equal(v.counters.watches,1);v.dispose();
 });
}
test('direct selected scene view preserves passive shared membership, no fake activation, and no global foreign scene list',async()=>{
 const v=await ruleMountFixture({kind:'scene'});
 assert.match(v.host.textContent,/Szenen · Kitchen/);assert.match(v.host.textContent,/1 Szene direkt zugeordnet/);
 assert.match(v.host.textContent,/Szenenname/);assert.match(v.host.textContent,/In mehreren Zonen genutzt/);
 assert.match(v.host.textContent,/Ausführung der Szene nicht aus dem Status ablesbar/);
 assert(!v.host.textContent.includes('automation.kitchen_rule'));assert(!v.host.textContent.includes('Einschalten'));assert.equal(v.originals().length,1);
 const button=v.originals()[0];sourceClick(button);
 assert.equal(v.calls.length,1);assert.equal(v.calls[0].entity,scene);assert.equal(v.calls[0].anchor,anchor);
 v.events[0].request.onSettled();v.events[0].resolve('unavailable');await settleView();
 assert.match(v.host.textContent,/Original derzeit nicht bestätigt/);v.dispose();
});
test('explicit stock Original trusted click uses exact current selected opener and retained modal flight, no stale result',async()=>{
 const v=await ruleMountFixture(),[first,second]=v.originals();
 sourceClick(first,false);sourceClick(first,true,second);assert.equal(v.calls.length,0);
 sourceClick(first);assert.equal(v.calls.length,1);assert.equal(v.calls[0].entity,automation);assert.equal(v.calls[0].opener,first);
 assert(first.disabled&&second.disabled);sourceClick(second);assert.equal(v.calls.length,1);
 const firstFlight=v.events[0];assert(firstFlight.request.isCurrent());
 firstFlight.resolve('opened');await settleView();assert.match(v.host.textContent,/Original geöffnet/);assert(first.disabled&&second.disabled);
 firstFlight.request.onSettled();assert(!first.disabled&&!second.disabled);assert.equal(firstFlight.request.isCurrent(),false);
 sourceClick(second);const old=v.events[1];old.request.onSettled();sourceClick(first);const current=v.events[2];
 old.resolve('uncertain');await settleView();assert(!v.host.textContent.includes('eindeutig bestätigt'));assert(current.request.isCurrent());
 current.resolve('opened');await settleView();assert.match(v.host.textContent,/Original geöffnet/);
 v.dispose();assert.equal(current.request.isCurrent(),false);current.request.onSettled();assert.equal(v.counters.stops,1);
});
test('selected view exact owner/physical controls and observed retirement are sticky, never open stale or revive list',async()=>{
 for(const mode of ['owner','scope','control','root','host','ancestor','hidden','route','connection']){
  const v=await ruleMountFixture(),button=v.originals()[0];sourceClick(button);
  const flight=v.events[0],root=v.host.children[0],actions=button.parentElement,other=v.node('div');v.doc.body.append(other);
  if(mode==='owner')v.f.retire();
  if(mode==='scope')v.update(withoutSelected(v.current()));
  if(mode==='control')other.append(button);
  if(mode==='root')other.append(root);
  if(mode==='host')other.append(v.host);
  if(mode==='ancestor')other.append(v.section);
  if(mode==='hidden')root.hidden=true;
  if(mode==='route')v.leave();
  if(mode==='connection')v.facade.connection.connected=false;
  assert.equal(flight.request.isCurrent(),false,mode);assert.equal(v.counters.stops,1,mode);
  if(mode==='control')actions.append(button);
  if(mode==='root')v.host.append(root);
  if(mode==='host')v.section.append(v.host);
  if(mode==='ancestor')v.doc.body.append(v.section);
  if(mode==='hidden')root.hidden=false;
  if(mode==='route')v.restore();
  if(mode==='connection')v.facade.connection.connected=true;
  if(mode==='scope')v.update(v.f.publication);
  assert.equal(flight.request.isCurrent(),false,mode);
  sourceClick(button);assert.equal(v.calls.length,1,mode);
  flight.request.onSettled();flight.resolve('opened');await settleView();
  assert(!v.host.textContent.includes('Original geöffnet'));v.dispose();assert.equal(v.counters.stops,1);
 }
});
test('explicit selected metadata reads only when actual callback supplied; count/config identity at read, no raw config or active inference',async()=>{
 let metadataCalls=[],facts;
 const v=await ruleMountFixture({readSelectedFacts:request=>{metadataCalls.push(request);return facts;}});
 facts=factSet('automation',automation).facts;facts.publicationCurrent=v.f.publication.current;
 assert.equal(metadataCalls.length,0);const [button]=v.detailButtons();assert(button);assert.match(button.getAttribute('aria-label'),/Konfiguration prüfen · Gleich/);
 sourceClick(button,false);assert.equal(metadataCalls.length,0);
 sourceClick(button);await settleView();
 assert.deepEqual(metadataCalls,[{anchor,entity:automation,kind:'automation'}]);
 assert.match(v.host.textContent,/Konfigurationsidentität beim Lesen bestätigt/);assert.match(v.host.textContent,/2 Spuren beim Lesen/);assert.match(v.host.textContent,/Kein aktuell laufender Pfad abgeleitet/);
 for(const token of ['do not export','private','run_id','current_branch','actions','brightness'])assert(!v.host.textContent.includes(token),token);
 assert(!button.disabled);
 facts.publicationCurrent=()=>true;v.update(v.current());assert.match(v.host.textContent,/Konfigurationslesung nicht mehr bestätigt/);
 assert.equal(metadataCalls.length,1);assert.equal(v.calls.length,0);v.dispose();
});
test('selected stored light values exclude foreign and ambiguous rows, never fall back to live values or revive a stale proof',async()=>{
 const q=factSet('scene',scene),light={id:a,name:'Tisch',state:'on',brightnessPct:90,scenePreviewProof:'single-a'};
 q.facts.registry.labels=['kitchen'];let reads=0;
 const v=await ruleMountFixture({kind:'scene',readSelectedFacts:()=>{reads++;return q.facts;},publicationOverride:p=>
  refreshedPublication(p,z=>z.id===anchor?[...z.members.filter(m=>m.id!==a),light]:z.members.filter(m=>m.id!==scene))});
 const p=v.current(),[button]=v.detailButtons(),[original]=v.originals();q.facts.publicationCurrent=p.current;
 const read=async value=>{
  q.facts.sceneConfig.entities={[a]:value,'light.foreign':{state:'on',brightness:253,color_temp_kelvin:4800}};
  sourceClick(button);await settleView();const text=v.host.textContent;
  assert.doesNotMatch(text,/foreign|253\/255|4800 K|private|90 %/);return text;
 };
 assert.match(await read({state:'off',brightness:12}),/Gespeichert: Tisch.*Aus/);assert.doesNotMatch(v.host.textContent,/12\/255/);
 assert.match(await read({state:'on',color_mode:'xy',xy_color:[0.33,0.44],private:'private'}),/xy .*0,33.*0,44/);
 assert.doesNotMatch(await read({state:'on',brightness:256,color_temp_kelvin:-1}),/\/255| K\b/);
 assert.doesNotMatch(await read({brightness:155}),/Gespeichert:/);
 assert.match(await read({state:'on',brightness:155}),/155\/255/);
 const shared=refreshedPublication(p,z=>z.id===otherAnchor?[...z.members,light]:z.members);
 v.update(shared);v.update(p);assert.doesNotMatch(v.host.textContent,/Gespeichert:/);
 v.update(shared);assert.doesNotMatch(await read('on'),/Gespeichert:/);v.update(p);
 assert.match(await read('on'),/Gespeichert:/);
 v.update(refreshedPublication(p,z=>z.members.map(m=>m.id===a?{...m,scenePreviewProof:'replacement'}:m)));
 v.update(p);assert.doesNotMatch(v.host.textContent,/Gespeichert:/);
 assert.match(await read('on'),/Gespeichert:/);q.retire();v.update(p);
 assert.doesNotMatch(v.host.textContent,/Gespeichert:/);
 assert.equal(v.originals()[0],original);assert(!original.disabled);assert.equal(reads,8);assert.equal(v.calls.length,0);v.dispose();
});
test('selected stored light values require continuous proof through a held reply and a fresh click after restoration',async()=>{
 const q=factSet('scene',scene),light={id:a,name:'Tisch',state:'off',scenePreviewProof:'single-a'};
 let resume,reads=0;
 const v=await ruleMountFixture({kind:'scene',readSelectedFacts:()=>++reads===1?new Promise(resolve=>{resume=resolve;}):q.facts,
  publicationOverride:p=>refreshedPublication(p,z=>z.id===anchor?[...z.members.filter(m=>m.id!==a),light]:z.members.filter(m=>m.id!==scene))});
 const p=v.current(),[button]=v.detailButtons();
 q.facts.registry.labels=['kitchen'];q.facts.publicationCurrent=p.current;
 sourceClick(button);assert(button.disabled);
 v.update(refreshedPublication(p,z=>z.members.filter(m=>m.id!==a)));v.update(p);
 resume(q.facts);await settleView();
 assert.doesNotMatch(v.host.textContent,/Gespeichert:|128\/255/);assert(!button.disabled);
 sourceClick(button);await settleView();assert.match(v.host.textContent,/Gespeichert: Tisch.*128\/255/);
 assert.doesNotMatch(v.host.textContent,/private|discard/);
 v.facade.user.id='another';v.update(p);assert.doesNotMatch(v.host.textContent,/Gespeichert:|128\/255/);
 assert.equal(reads,2);assert.equal(v.calls.length,0);v.dispose();
});
test('independent selected stored light late custody rejects an observed same-lease proof loss before rendering',async()=>{
 for(const dropAt of [Infinity,7,11]){
  const q=factSet('scene',scene),light={id:a,name:'Tisch',state:'on',scenePreviewProof:'single-a'};
  let armed=false,resume,reads=0,late,observed=0;
  const v=await ruleMountFixture({kind:'scene',readSelectedFacts:()=>new Promise(resolve=>{resume=resolve;}),
   facadeOverride(f){const original=f.readDirectStockPublication;f.readDirectStockPublication=function(){const value=original.call(this);
    if(armed&&++reads>=dropAt){observed++;return late;}return value;};},
   publicationOverride:p=>refreshedPublication(p,z=>z.id===anchor?[...z.members.filter(m=>m.id!==a),light]:z.members.filter(m=>m.id!==scene))});
  const p=v.current(),[button]=v.detailButtons(),[original]=v.originals();
  // Same real currently admitted light ID remains, only its optional
  // individual-light proof vanishes on an observed unavailable State.
  late=refreshedPublication(p,z=>z.members.map(m=>m.id===a?{id:a,name:light.name,state:'unavailable'}:m));
  q.facts.registry.labels=['kitchen'];q.facts.publicationCurrent=p.current;
  sourceClick(button);assert(button.disabled);armed=true;resume(q.facts);await settleView();
  const shown=/Gespeichert: Tisch/.test(v.host.textContent),expected=dropAt===Infinity;
  console.log('LIGHT_LATE_CUSTODY '+JSON.stringify({dropAt:dropAt===Infinity?'none':dropAt,reads,observed,shown,expected,original:original===v.originals()[0],wire:v.calls.length}));
  assert.equal(shown,expected);assert.equal(v.originals()[0],original);assert.equal(v.calls.length,0);assert.equal(v.counters.watches,1);
  v.dispose();
 }
});
test('configured detail rejects partial, ambiguous and foreign references and retires a lost target',async()=>{
 let calls=0;
 const lux='sensor.lux',{facts}=factSet('automation',automation);
 const v=await ruleMountFixture({readSelectedFacts:()=>{calls++;return facts;},publicationOverride:p=>
  refreshedPublication(p,z=>z.id===anchor?[...z.members,Object.freeze({id:lux,name:'Licht',state:'2'})]:z.members)});
 facts.publicationCurrent=v.current().current;
 const action={action:'light.turn_on',target:{entity_id:a}},trigger={trigger:'state',entity_id:anchor};
 const read=async changes=>{
  facts.automationConfig={config:{id:ruleKey,triggers:[trigger],actions:[action],...changes}};
  sourceClick(v.detailButtons()[0]);await settleView();return v.host.textContent;
 };
 for(const changes of [{actions:[]},{actions:[action,{...action,target:{entity_id:'light.private'}}]},
   {triggers:[trigger,{...trigger,entity_id:otherAnchor}]},{conditions:[{condition:'template',value_template:'private'}]},
   {actions:[{...action,service:'light.turn_off'}]},{actions:[{...action,data:{brightness:42}}]}]){
  const text=await read(changes);
  assert.match(text,/Regelstruktur nicht eindeutig bestätigt/);assert.doesNotMatch(text,/Auslöser:|Aktionen:|private|binary_sensor\.other/);
 }
 const threshold={trigger:'numeric_state',entity_id:lux,below:0.5};
 const condition={condition:'numeric_state',entity_id:lux,above:0};
 assert.match(await read({triggers:[threshold],conditions:[condition]}),/Auslöser: sensor\.lux unter 0,5 · Bedingungen: sensor\.lux über 0 · Aktionen: light\.a einschalten/);
 assert.doesNotMatch(await read({triggers:[threshold,{...threshold,below:1}]}),/Auslöser:/);
 assert.match(await read({}),/Bedingungen: keine ausgewiesen · Aktionen: light\.a einschalten/);
 const p=v.current();
 v.update(refreshedPublication(p,z=>z.members.filter(row=>row.id!==a)));
 assert.doesNotMatch(v.host.textContent,/Auslöser:/);v.update(p);assert.doesNotMatch(v.host.textContent,/Auslöser:/);
 assert.equal(calls,9);assert.equal(v.calls.length,0);v.dispose();
});
test('held selected metadata response after current route/membership loss never updates old view or calls Original',async()=>{
 let release,calls=0;
 const v=await ruleMountFixture({readSelectedFacts:()=>{calls++;return new Promise(ok=>release=ok);}});
 const button=v.detailButtons()[0],q=factSet('automation',automation);q.facts.publicationCurrent=v.f.publication.current;
 sourceClick(button);assert.equal(calls,1);v.update(withoutSelected(v.current()));v.update(v.f.publication);release(q.facts);await settleView();
 assert(!v.host.textContent.includes('Spuren beim Lesen'));assert.match(v.host.textContent,/nicht mehr bestätigt/);
 assert.equal(v.counters.stops,1);assert.equal(v.calls.length,0);sourceClick(button);assert.equal(calls,1);v.dispose();
});
test('valid empty selected list and partial roster are explicit, not a global complete list or false exclusive scope',async()=>{
 const empty=await ruleMountFixture({publicationOverride:pub=>refreshedPublication(pub,zone=>zone.members.filter(row=>!row.id.startsWith('automation.')))});
 assert.match(empty.host.textContent,/0 Automationen direkt zugeordnet/);assert.equal(empty.originals().length,0);assert.equal(empty.counters.watches,1);empty.dispose();
 const partial=await ruleMountFixture({publicationOverride:pub=>({...pub,completeRoster:false})});
 assert.match(partial.host.textContent,/Bestand nicht vollständig bestätigt/);assert.match(partial.host.textContent,/Weitere Zuordnungen nicht vollständig bestätigt/);assert(partial.originals().every(button=>button.disabled));sourceClick(partial.originals()[0]);assert.equal(partial.calls.length,0);assert.match(partial.host.textContent,/Original-Zugriff bei nicht vollständig bestätigtem Bestand derzeit nicht verfügbar/);
 const [first]=partial.originals(),next={...partial.current(),zones:partial.current().zones.map(zone=>zone.id===anchor?{...zone,name:'Kitchen · Zonenpräsenz'}:zone)};
 assert.equal(partial.update(next),true);assert.equal(partial.originals()[0],first);assert.match(partial.host.textContent,/Automationen · Kitchen/);
 partial.dispose();
});
test('no selected zone, unsupported route, borrowed owner or unavailable Original remain honest without new query/watch',async()=>{
 for(const options of [{anchorOverride:null},{anchorOverride:'binary_sensor.foreign'},{kind:'other'},
  {facadeOverride:f=>{f.panelContract={appDirect:false};}},{facadeOverride:f=>{f.user.is_admin=false;}},{facadeOverride:f=>{f.connection.connected=false;}}]){
  const v=await ruleMountFixture(options);assert.equal(v.originals().length,0);assert.equal(v.counters.watches,0);assert.equal(v.calls.length,0);
  assert.match(v.host.textContent,/nicht.*bestätigt|Wähle zuerst/i);v.dispose();
 }
 const v=await ruleMountFixture({original:false});assert.equal(v.originals().length,2);assert(v.originals().every(button=>button.disabled));
 assert.match(v.host.textContent,/Original-Zugriff derzeit nicht bestätigt/);sourceClick(v.originals()[0]);assert.equal(v.calls.length,0);v.dispose();
});

test('whole host or outer ancestor moved while connected denies a fresh trusted Original before any retained flight',async()=>{
 for(const mode of ['host','ancestor']){
  const v=await ruleMountFixture(),button=v.originals()[0],other=v.node('div');v.doc.body.append(other);
  other.append(mode==='host'?v.host:v.section);assert(button.isConnected);
  sourceClick(button);assert.equal(v.calls.length,0,mode);assert.equal(v.counters.stops,1);
  if(mode==='host')v.section.append(v.host);else v.doc.body.append(v.section);
  sourceClick(button);assert.equal(v.calls.length,0);assert.equal(v.observers[0].stops,1);v.dispose();
 }
});
test('same-turn exact physical move/reinsert records retire before next click or held Original even with restored parent',async()=>{
 for(const mode of ['host','ancestor','button']){
  const v=await ruleMountFixture(),button=v.originals()[0],other=v.node('div');v.doc.body.append(other);
  const old=mode==='host'?v.host:mode==='ancestor'?v.section:button,parent=old.parentElement;
  other.append(old);parent.append(old);assert(old.isConnected&&old.parentElement===parent);
  sourceClick(button);assert.equal(v.calls.length,0,mode);assert.equal(v.counters.stops,1);v.dispose();
 }
 const v=await ruleMountFixture(),button=v.originals()[0],other=v.node('div');v.doc.body.append(other);
 sourceClick(button);const flight=v.events[0];other.append(v.host);v.section.append(v.host);
 v.flushDOM();assert.equal(flight.request.isCurrent(),false);assert.equal(v.counters.stops,1);
 flight.request.onSettled();flight.resolve('opened');await settleView();assert(!v.host.textContent.includes('Original geöffnet'));v.dispose();
});
test('physical observer unavailable retains passive read-only list but never enables Original; no broad document observer',async()=>{
 const v=await ruleMountFixture({observerAvailable:false});assert.match(v.host.textContent,/2 Automationen direkt zugeordnet/);
 assert(v.originals().every(button=>button.disabled));sourceClick(v.originals()[0]);assert.equal(v.calls.length,0);assert.equal(v.counters.watches,1);v.dispose();
 const w=await ruleMountFixture();assert.equal(w.observers.length,1);
 const observed=[...w.observers[0].targets.entries()];assert(observed.length>2);
 assert.equal(observed.filter(([target,options])=>options.subtree===true).length,1);
 assert.equal(observed.find(([target,options])=>options.subtree===true)[0].tagName,'UL');
 assert(!observed.some(([target,options])=>target===w.doc&&options.subtree));w.dispose();
});

test('optional selected metadata owner receives exact synchronous trusted click custody and separate retained read receipt',async()=>{
 for(const [kind,entity] of [['automation',automation],['scene',scene]]){
  const calls=[];
  let v,button,turn,settled=false,release;
  v=await ruleMountFixture({kind,readSelectedFacts:(request,custody)=>{
   calls.push({request,custody,turn,settled,target:custody?.event.currentTarget,live:custody?.isCurrent(),receipt:custody?.receiptCurrent()});
   const q=factSet(kind,entity).facts;q.publicationCurrent=v.f.publication.current;
   q.current=()=>custody?.receiptCurrent()===true;
   return new Promise(ok=>release=()=>ok(q));
  }});
  button=v.detailButtons()[0];
  const wrong=v.originals()[0];
  sourceClick(button,false);sourceClick(button,true,wrong);assert.equal(calls.length,0);
  turn={isTrusted:true,currentTarget:button};
  button.onclick(turn);settled=true;turn.currentTarget=null;
  assert.equal(calls.length,1);const first=calls[0],c=first.custody;
  assert.deepEqual(first.request,{anchor,entity,kind});assert(Object.isFrozen(first.request));
  assert.equal(first.settled,false);assert.equal(first.turn,turn);assert.equal(first.target,button);assert.equal(first.live,true);assert.equal(first.receipt,true);
  assert(c);assert(Object.isFrozen(c));assert.deepEqual(Object.keys(c).sort(),['event','isCurrent','opener','receiptCurrent']);
  assert.equal(c.opener,button);assert.equal(c.event,turn);assert.equal(c.event.isTrusted,true);
  assert.equal(c.isCurrent(),true);assert.equal(c.receiptCurrent(),true);
  sourceClick(button);assert.equal(calls.length,1);assert.equal(v.calls.length,0);
  release();await settleView();
  assert.equal(c.isCurrent(),false);assert.equal(c.receiptCurrent(),true);
  assert.match(v.host.textContent,/Konfigurationsidentität beim Lesen bestätigt/);
  const updated=refreshedPublication(v.current(),zone=>zone.members.map(row=>row.id===entity?{...row,state:'unavailable'}:row));
  assert.equal(v.update(updated),true);assert.equal(c.receiptCurrent(),true);
  settled=false;turn={isTrusted:true,currentTarget:button};button.onclick(turn);settled=true;turn.currentTarget=null;
  assert.equal(calls.length,2);assert.equal(c.receiptCurrent(),false);
  assert.equal(calls[1].custody.isCurrent(),true);v.dispose();
  assert.equal(calls[1].custody.isCurrent(),false);assert.equal(calls[1].custody.receiptCurrent(),false);
  release();await settleView();assert.equal(v.counters.stops,1);
 }
});
test('optional read custody rejects observed physical and actor loss even if restored, no late result or new callback',async()=>{
 for(const mode of ['host-ABA','opener-ABA','route','socket','member']){
  const calls=[];let release;
  const v=await ruleMountFixture({readSelectedFacts:(request,custody)=>{calls.push(custody);return new Promise(ok=>release=ok);}});
  const button=v.detailButtons()[0],event={isTrusted:true,currentTarget:button};
  button.onclick(event);event.currentTarget=null;
  assert.equal(calls.length,1);const c=calls[0];assert(c);assert.equal(c.isCurrent(),true);
  const parent=button.parentElement,other=v.node('div');v.doc.body.append(other);
  if(mode==='host-ABA'){other.append(v.host);v.section.append(v.host);}
  if(mode==='opener-ABA'){other.append(button);parent.append(button);}
  if(mode==='route')v.leave();if(mode==='socket')v.facade.connection.connected=false;
  if(mode==='member')v.update(withoutSelected(v.current()));
  assert.equal(c.isCurrent(),false,mode);assert.equal(c.receiptCurrent(),false,mode);
  if(mode==='route')v.restore();if(mode==='socket')v.facade.connection.connected=true;
  if(mode==='member')v.update(v.f.publication);
  assert.equal(c.isCurrent(),false,mode);assert.equal(c.receiptCurrent(),false,mode);
  const q=factSet('automation',automation).facts;q.publicationCurrent=v.f.publication.current;
  release(q);await settleView();assert(!v.host.textContent.includes('Spuren beim Lesen'),mode);
  sourceClick(button);assert.equal(calls.length,1,mode);assert.equal(v.calls.length,0,mode);v.dispose();assert.equal(v.counters.stops,1,mode);
 }
});
test('optional selected facts never invite or read without complete current roster, observer, or exact mounted owner',async()=>{
 for(const options of [{publicationOverride:pub=>({...pub,completeRoster:false})},{observerAvailable:false}]){
  let calls=0;
  const v=await ruleMountFixture({...options,readSelectedFacts:()=>{calls++;return null;}});
  const [button]=v.detailButtons();assert(button);assert.equal(button.disabled,true);
  sourceClick(button);assert.equal(calls,0);assert.equal(v.calls.length,0);v.dispose();
 }
 let calls=0;
 const v=await ruleMountFixture({readSelectedFacts:()=>{calls++;return null;}}),button=v.detailButtons()[0],other=v.node('div');v.doc.body.append(other);
 other.append(v.host);v.section.append(v.host);sourceClick(button);assert.equal(calls,0);v.dispose();
});

test('only exact current selected member eligible for metadata gets visible Details; two homonyms retain separate Original and no read on offering/refresh',async()=>{
 const eligibility=[],reads=[],eligible=new Set([automation]);let v;
 v=await ruleMountFixture({canReadSelectedFacts:(request,scope)=>{
  eligibility.push({request,scope,live:scope()});return eligible.has(request.entity);
 },readSelectedFacts:(request,custody)=>{
  reads.push({request,custody});const q=factSet('automation',request.entity).facts;q.publicationCurrent=v.f.publication.current;q.current=()=>custody.receiptCurrent();return q;
 }});
 const [first,second]=v.detailButtons(),originals=v.originals();assert(first&&second);
 assert.deepEqual(new Set(eligibility.map(row=>row.request.entity)),new Set([automation,secondRule]));
 assert(eligibility.every(row=>Object.isFrozen(row.request)&&Object.keys(row.request).sort().join(',')==='anchor,entity,kind'&&row.request.anchor===anchor&&row.request.kind==='automation'&&row.live===true));
 assert.equal(first.hidden,false);assert.equal(first.disabled,false);
 assert.equal(second.hidden,true);assert.equal(second.disabled,true);assert.equal(second.getClientRects().length,0);
 assert(originals.every(button=>!button.hidden&&!button.disabled));assert.equal(reads.length,0);assert.equal(v.calls.length,0);
 sourceClick(second);sourceClick(first,false);assert.equal(reads.length,0);
 sourceClick(first);await settleView();assert.equal(reads.length,1);assert.deepEqual(reads[0].request,{anchor,entity:automation,kind:'automation'});
 assert(reads[0].custody.receiptCurrent());assert.match(v.host.textContent,/Konfigurationsidentität beim Lesen bestätigt/);
 eligible.delete(automation);eligible.add(secondRule);assert.equal(v.update(v.current()),true);
 assert.equal(first.hidden,true);assert.equal(first.disabled,true);assert.equal(second.hidden,false);assert.equal(second.disabled,false);
 assert.equal(reads[0].custody.receiptCurrent(),false);assert(!v.host.textContent.includes('Konfigurationsidentität beim Lesen bestätigt'));
 assert.deepEqual(v.originals(),originals);assert.equal(reads.length,1);assert.equal(v.counters.watches,1);
 sourceClick(first);assert.equal(reads.length,1);
 v.dispose();assert.equal(v.counters.stops,1);
});
test('absent, nonboolean, throwing, partial or observerless selected metadata eligibility never invites or dispatches',async()=>{
 const results=[];
 for(const testCase of [
  {name:'absent',canReadSelectedFacts:null},{name:'false',canReadSelectedFacts:()=>false},
  {name:'truthy',canReadSelectedFacts:()=>({allowed:true})},{name:'async-result',canReadSelectedFacts:()=>Promise.resolve(true)},
  {name:'throw',canReadSelectedFacts:()=>{throw Error('private owner reason');}},
  {name:'partial',canReadSelectedFacts:()=>true,publicationOverride:pub=>({...pub,completeRoster:false})},
  {name:'no-observer',canReadSelectedFacts:()=>true,observerAvailable:false},
 ]){
  let reads=0;
  const {name,...opts}=testCase,v=await ruleMountFixture({...opts,readSelectedFacts:()=>{reads++;return null;}});
  const buttons=v.detailButtons();for(const button of buttons)sourceClick(button);
  results.push({name,invited:buttons.some(button=>!button.hidden||!button.disabled||button.getClientRects().length>0),reads,originals:v.originals().length,scope:v.counters.watches,leak:v.host.textContent.includes('private owner reason')});
  v.dispose();
 }
 assert.deepEqual(results.map(({name})=>name),['absent','false','truthy','async-result','throw','partial','no-observer']);
 for(const result of results)assert.deepEqual(result,{name:result.name,invited:false,reads:0,originals:2,scope:1,leak:false});
});
test('trusted click rechecks exact local metadata eligibility before invocation; hidden stale click denied without retiring Ordinary Original',async()=>{
 for(const mode of ['false','throw']){
  let eligible=true,reads=0;
  const v=await ruleMountFixture({canReadSelectedFacts:()=>{if(mode==='throw'&&!eligible)throw Error('private loss');return eligible;},readSelectedFacts:()=>{reads++;return null;}});
  const button=v.detailButtons()[0],original=v.originals()[0];assert(!button.hidden&&!button.disabled);
  eligible=false;sourceClick(button);assert.equal(reads,0,mode);assert(button.hidden&&button.disabled,mode);
  sourceClick(button);assert.equal(reads,0);assert(!original.hidden&&!original.disabled);
  sourceClick(original);assert.equal(v.calls.length,1);v.events[0].request.onSettled();v.events[0].resolve('unavailable');await settleView();
  assert.equal(v.counters.watches,1);assert.equal(v.counters.stops,0);assert(!v.host.textContent.includes('private loss'));
  eligible=true;v.update(v.current());assert.equal(button.hidden,false);assert.equal(button.disabled,false);
  sourceClick(button);await settleView();assert.equal(reads,1);v.dispose();
 }
});
test('observed selected metadata eligibility loss withdraws retained receipt but does not free held physical read before settlement',async()=>{
 let v,eligible=true,release,reads=0,custody;
 const can=request=>request.entity!==automation||eligible;
 v=await ruleMountFixture({canReadSelectedFacts:can,readSelectedFacts:(request,c)=>{reads++;custody=c;return new Promise(ok=>release=()=>{
  const q=factSet('automation',request.entity).facts;q.publicationCurrent=v.f.publication.current;q.current=()=>c.receiptCurrent();ok(q);
 });}});
 const [first,second]=v.detailButtons(),originals=v.originals();sourceClick(first);assert.equal(reads,1);const old=custody;
 assert(old.isCurrent()&&old.receiptCurrent());eligible=false;v.update(v.current());assert(first.hidden&&first.disabled);
 assert(!old.isCurrent()&&!old.receiptCurrent());assert(originals.every(button=>button.disabled));assert(second.disabled);
 eligible=true;v.update(v.current());assert(!first.hidden&&first.disabled);assert(!old.receiptCurrent());
 sourceClick(first);sourceClick(second);sourceClick(originals[0]);assert.equal(reads,1);assert.equal(v.calls.length,0);
 release();await settleView();assert(!v.host.textContent.includes('Konfigurationsidentität beim Lesen bestätigt'));assert(!old.receiptCurrent());
 assert(!first.disabled&&!second.disabled&&originals.every(button=>!button.disabled));
 sourceClick(first);assert.equal(reads,2);assert(custody!==old&&custody.isCurrent());release();await settleView();
 assert.match(v.host.textContent,/Konfigurationsidentität beim Lesen bestätigt/);assert(!old.receiptCurrent());v.dispose();
});
test('metadata result settlement rechecks eligibility even without intervening delivery callback',async()=>{
 let v,eligible=true,release,old;
 v=await ruleMountFixture({canReadSelectedFacts:()=>eligible,readSelectedFacts:(request,c)=>{old=c;return new Promise(ok=>release=()=>{
  const q=factSet('automation',request.entity).facts;q.publicationCurrent=v.f.publication.current;ok(q);
 });}});
 const button=v.detailButtons()[0];sourceClick(button);assert(old.isCurrent());eligible=false;release();await settleView();
 assert(!v.host.textContent.includes('Konfigurationsidentität beim Lesen bestätigt'));assert(button.hidden&&button.disabled);assert(!old.receiptCurrent());
 assert(v.originals().every(original=>!original.disabled&&!original.hidden));v.dispose();
});

test('independent selected rule detail cannot claim a single numeric threshold when same-sensor second configured trigger is not projected',async()=>{
 const lux='sensor.lux',limit='sensor.limit',{facts}=factSet('automation',automation);let calls=0;
 const v=await ruleMountFixture({readSelectedFacts:()=>{calls++;return facts;},publicationOverride:p=>refreshedPublication(p,z=>z.id===anchor?
  [...z.members,Object.freeze({id:lux,name:'Lux',state:'2'}),Object.freeze({id:limit,name:'Grenze',state:'1'})]:z.members)});
 facts.publicationCurrent=v.current().current;
 const plain={trigger:'numeric_state',entity_id:lux,below:0.5},action={action:'light.turn_on',target:{entity_id:a}},texts=[];
 const read=async triggers=>{
  facts.automationConfig={config:{id:ruleKey,triggers,actions:[action]}};
  sourceClick(v.detailButtons()[0]);await settleView();return v.host.textContent;
 };
 const positive=await read([plain]);assert.match(positive,/Auslöser: sensor\.lux unter 0,5/);
 for(const second of [{...plain,below:1,for:{seconds:30}},{...plain,below:1,attribute:'some_attribute'},{...plain,below:limit}]){
  const text=await read([plain,second]);texts.push({second,text,claimed:/Auslöser: sensor\.lux unter 0,5/.test(text)});
 }
 assert.equal(calls,4);assert.equal(v.calls.length,0);v.dispose();
 console.log('INDEPENDENT_RULE_NUMERIC_DEDUP='+JSON.stringify(texts));
 assert(texts.every(r=>!r.claimed),'a partial deduplicated numeric source must not look complete');
});

test('configured detail verifies exact raw source, global condition and action coverage before presenting existing projection',async()=>{
 const lux='sensor.lux',{facts}=factSet('automation',automation);let calls=0;
 const v=await ruleMountFixture({readSelectedFacts:()=>{calls++;return facts;},publicationOverride:p=>refreshedPublication(p,z=>z.id===anchor?
  [...z.members,Object.freeze({id:lux,name:'Lux',state:'2'})]:z.members)});
 facts.publicationCurrent=v.current().current;
 const state={trigger:'state',entity_id:anchor,to:'on'},numeric={trigger:'numeric_state',entity_id:lux,below:0.5},
  condition={condition:'state',entity_id:anchor,state:'on'},action={action:'light.turn_on',target:{entity_id:a}};
 const read=async changes=>{
  facts.automationConfig={config:{id:ruleKey,triggers:[state],conditions:[condition],actions:[action],...changes}};
  sourceClick(v.detailButtons()[0]);await settleView();return v.host.textContent;
 };
 const negatives=[
  {triggers:[state,{...state,to:'off'}]},
  {triggers:[{...state,for:{seconds:30}}]},
  {triggers:[state,{...numeric,entity_id:[lux,anchor]}]},
  {conditions:[{...condition,attribute:'private_attr'}]},
  {conditions:[{...condition,unknown:'private_condition'}]},
  {actions:[action,{action:'light.turn_off',target:{entity_id:a},data:{transition:1}}]},
  {actions:[action,{action:'light.turn_off',target:{entity_id:a},enabled:'false'}]}
 ];
 for(const change of negatives){
  const shown=await read(change);assert.match(shown,/Konfigurationsidentität beim Lesen bestätigt/);
  assert.match(shown,/Regelstruktur nicht eindeutig bestätigt/);
  assert.doesNotMatch(shown,/Auslöser:|Aktionen:|private_attr|private_condition/);
 }
 assert.match(await read({}),/Auslöser: Zustand von binary_sensor\.kitchen · Bedingungen: binary_sensor\.kitchen = Ein · Aktionen: light\.a einschalten/);
 assert.match(await read({triggers:[numeric,{...numeric,below:2,enabled:false}],actions:[{...action,enabled:false},{action:'light.turn_off',target:{entity_id:a}}]}),
  /Auslöser: sensor\.lux unter 0,5 · Bedingungen: binary_sensor\.kitchen = Ein · Aktionen: light\.a ausschalten/);
 assert.match(await read({triggers:[{...state,entity_id:a}]}),/Auslöser: Zustand von light\.a · Bedingungen: binary_sensor\.kitchen = Ein · Aktionen: light\.a einschalten/);
 assert.equal(calls,10);assert.equal(v.calls.length,0);v.dispose();
});
test('optional local rule module is not a physical read flight and late completion cannot overwrite a newer or retired disclosure',async()=>{
 const source=fs.readFileSync(path.join(web,'stock-scene-preview.js'),'utf8').replace('./stock-habitus-inventory.js',inventory),
  spec="await import('./stock-brain-rule-projection.js')";
 assert.equal(source.split(spec).length,2);
 const moduleURL=uri(fs.readFileSync(path.join(web,'stock-brain-rule-projection.js'),'utf8'));
 const controlled=await import(uri(source.replace(spec,"await globalThis.__psRuleImportGate(import("+JSON.stringify(moduleURL)+"))")));
 const gates=[],reads=[];
 globalThis.__psRuleImportGate=actual=>new Promise((resolve,reject)=>gates.push({release:()=>resolve(actual),reject}));
 let v;
 try{
  v=await ruleMountFixture({mountLibrary:Promise.resolve(controlled),readSelectedFacts:(request,custody)=>{
   const {facts}=factSet('automation',request.entity);
   facts.publicationCurrent=v.current().current;
   facts.current=()=>custody.receiptCurrent();
   facts.automationConfig={config:{id:ruleKey,triggers:[{trigger:'state',entity_id:anchor}],
    actions:[{action:'light.turn_'+(reads.length?'off':'on'),target:{entity_id:a}}]}};
   reads.push({request,custody});return facts;
  }});
  const [detail]=v.detailButtons(),[original]=v.originals();
  sourceClick(detail);await settleView();assert.equal(gates.length,1);assert.equal(reads.length,1);
  assert.equal(reads[0].custody.isCurrent(),false);assert.equal(reads[0].custody.receiptCurrent(),true);
  assert.equal(original.disabled,false);assert.equal(detail.disabled,false);
  assert.match(v.host.textContent,/Konfigurationsidentität beim Lesen bestätigt/);
  assert.match(v.host.textContent,/2 Spuren beim Lesen/);assert.doesNotMatch(v.host.textContent,/Konfiguration wird gelesen|Auslöser:/);
  sourceClick(original);assert.equal(v.calls.length,1);v.events[0].request.onSettled();v.events[0].resolve('unavailable');await settleView();
  assert.equal(detail.disabled,false);sourceClick(detail);await settleView();assert.equal(gates.length,2);assert.equal(reads.length,2);
  assert.equal(reads[0].custody.receiptCurrent(),false);
  gates[1].release();await settleView();assert.match(v.host.textContent,/light\.a ausschalten/);
  gates[0].release();await settleView();assert.match(v.host.textContent,/light\.a ausschalten/);assert.doesNotMatch(v.host.textContent,/light\.a einschalten/);
  sourceClick(detail);await settleView();assert.equal(gates.length,3);v.leave();v.update(v.current());v.restore();
  gates[2].release();await settleView();assert.doesNotMatch(v.host.textContent,/Auslöser:|Spuren beim Lesen/);
  assert.equal(v.calls.length,1);assert.equal(reads.length,3);assert.equal(v.counters.stops,1);
 }finally{for(const gate of gates)gate.release();delete globalThis.__psRuleImportGate;v?.dispose();}
});
test('optional local rule module failure or a newer selection keeps same identity and trace available without retry',async()=>{
 const source=fs.readFileSync(path.join(web,'stock-scene-preview.js'),'utf8').replace('./stock-habitus-inventory.js',inventory),
  spec="await import('./stock-brain-rule-projection.js')";
 assert.equal(source.split(spec).length,2);
 const moduleURL=uri(fs.readFileSync(path.join(web,'stock-brain-rule-projection.js'),'utf8'));
 const controlled=await import(uri(source.replace(spec,"await globalThis.__psRuleImportGate(import("+JSON.stringify(moduleURL)+"))")+'\n// independent newer-selection control'));
 const gates=[],reads=[];let eligible=true;
 globalThis.__psRuleImportGate=actual=>new Promise((resolve,reject)=>gates.push({release:()=>resolve(actual),reject}));
 let v;
 try{
  v=await ruleMountFixture({mountLibrary:Promise.resolve(controlled),canReadSelectedFacts:(_request,scope)=>eligible&&scope(),readSelectedFacts:(request,custody)=>{
   const {facts}=factSet('automation',request.entity);facts.publicationCurrent=v.current().current;
   facts.current=()=>custody.receiptCurrent();
   facts.automationConfig={config:{id:ruleKey,triggers:[{trigger:'state',entity_id:anchor}],actions:[{action:'light.turn_on',target:{entity_id:a}}]}};
   reads.push({request,custody});return facts;
  }});
  const [first,second]=v.detailButtons();
  sourceClick(first);await settleView();assert.equal(gates.length,1);assert(!first.disabled&&!second.disabled);
  sourceClick(second);await settleView();assert.equal(gates.length,2);assert.equal(reads.length,2);
  gates[1].reject(Error('private local failure'));await settleView();assert.match(v.host.textContent,/Konfigurationsidentität beim Lesen bestätigt/);
  assert.match(v.host.textContent,/2 Spuren beim Lesen/);assert(!second.disabled);assert.doesNotMatch(v.host.textContent,/private local failure|Auslöser:/);
  gates[0].release();await settleView();assert.doesNotMatch(v.host.textContent,/Auslöser:/);
  assert.equal(gates.length,2);assert.equal(reads.length,2);assert.equal(v.calls.length,0);
  sourceClick(first);await settleView();assert.equal(gates.length,3);assert.equal(reads.length,3);
  assert(reads[2].custody.receiptCurrent());eligible=false; // No intervening local delivery.
  const status=first.parentElement.parentElement.children.at(-1),descriptor=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(status),'textContent'),writes=[];
  Object.defineProperty(status,'textContent',{get(){return descriptor.get.call(this);},set(value){writes.push(value);descriptor.set.call(this,value);}});
  gates[2].release();await settleView();assert.doesNotMatch(v.host.textContent,/Auslöser:/);
  assert(!writes.some(value=>value.includes('Auslöser:')),'no transient stale summary write before withdrawing eligibility');
  assert(!reads[2].custody.receiptCurrent());eligible=true;v.update(v.current());
  assert(!reads[2].custody.receiptCurrent());assert(!first.hidden&&!first.disabled);assert.equal(reads.length,3);
 }finally{for(const gate of gates)gate.release();delete globalThis.__psRuleImportGate;v?.dispose();}
});


test('direct selected configured complex rule shows only bounded graph fragments with explicit branches and no running claim',async()=>{
 const lux='sensor.lux',timer='timer.kitchen',facts=factSet('automation',automation).facts;let reads=0;
 const v=await ruleMountFixture({readSelectedFacts:()=>{reads++;return facts;},publicationOverride:p=>refreshedPublication(p,z=>z.id===anchor?
  [...z.members,Object.freeze({id:lux,name:'Lux',state:'2'}),Object.freeze({id:timer,name:'Timer',state:'idle'})]:
  [...z.members,Object.freeze({id:b,name:'Other light',state:'off'})])});
 facts.publicationCurrent=v.current().current;
 const state={condition:'state',entity_id:anchor,state:'on'},numeric={condition:'numeric_state',entity_id:lux,above:0};
 facts.automationConfig={config:{id:ruleKey,triggers:[{trigger:'state',entity_id:anchor,to:'on'},
  {trigger:'numeric_state',entity_id:lux,below:0.5},{trigger:'time',at:'private time'}],
  conditions:[{condition:'and',conditions:[state,{condition:'or',conditions:[numeric,{condition:'template',value_template:'private expression'}]}]}],
  actions:[{choose:[{conditions:[numeric],sequence:[{delay:{milliseconds:1500}},
    {wait_template:'{{ private wait }}',timeout:10,continue_on_timeout:false},
    {if:[state],then:[{action:'light.turn_on',target:{entity_id:a}}],
     else:[{action:'light.turn_off',target:{entity_id:b}}]}]}],
   default:[{action:'timer.start',target:{entity_id:timer}}]},
   {parallel:[{action:'light.turn_off',target:{entity_id:a}},
    {repeat:{while:[state],sequence:[{event:'private_event'}]}}]}]}};
 // Stock config packets are JSON: identical authored predicates need distinct row objects.
 facts.automationConfig=JSON.parse(JSON.stringify(facts.automationConfig));
 sourceClick(v.detailButtons()[0]);await settleView();
 const text=v.host.textContent;
 assert.match(text,/Regelstruktur nicht eindeutig bestätigt\. Konfigurierte Ausschnitte/);
 for(const label of ['keine vollständige Regelbeschreibung','Zustandsauslöser','sensor.lux unter 0,5','Zeit-Auslöser',
   'UND','ODER','Template-Bedingung','Auswahlzweig 1','Verzögerung 1,5 s','Warten auf Template','Zeitlimit 10 s',
   'bei Zeitlimit abbrechen','Wenn-Bedingung','Dann-Zweig','Sonst-Zweig','light.a einschalten','light.b ausschalten',
   'andere ausgewiesene Zone: '+otherAnchor,'Standardzweig','Konfiguriertes Ziel: '+timer,'Parallelgruppe',
   'Wiederholung','Solange-Bedingung','Weitere Details im Home-Assistant-Original','2 Spuren beim Lesen','Kein aktuell laufender Pfad abgeleitet'])
  assert(text.includes(label),label);
 assert.doesNotMatch(text,/private|Auslöser:|Aktionen:|, dann |Timer gestartet|Bedingung erfüllt/);
 assert.equal(reads,1);assert.equal(v.calls.length,0);assert.equal(v.counters.watches,1);
 // A lost exact graph target retires the rendered fragments, not only a
 // complete linear sentence. Restoring the old publication cannot revive it.
 const previous=v.current();
 v.update(refreshedPublication(previous,z=>z.members.filter(member=>member.id!==b)));
 assert.doesNotMatch(v.host.textContent,/Konfigurierte Ausschnitte|light\.b ausschalten/);
 v.update(previous);assert.doesNotMatch(v.host.textContent,/Konfigurierte Ausschnitte|light\.b ausschalten/);
 assert.equal(reads,1);v.dispose();
});

test('direct configured afterrun fragments name the exact current local basis helper at both timer steps only',async()=>{
 const helper='input_number.afterrun_minutes',timer='timer.afterrun',motion='binary_sensor.motion',facts=factSet('automation',automation).facts;let reads=0;
 const v=await ruleMountFixture({readSelectedFacts:()=>{reads++;return facts;},publicationOverride:p=>refreshedPublication(p,z=>z.id===anchor?
  [...z.members,Object.freeze({id:helper,name:'Nachlauf',state:'15',unit:'min'}),Object.freeze({id:timer,name:'Timer',state:'idle'}),Object.freeze({id:motion,name:'Bewegung',state:'off'})]:z.members)});
 facts.publicationCurrent=v.current().current;
 const when=id=>[{condition:'trigger',id}],start=()=>({action:'timer.start',target:{entity_id:timer},data:{duration:{seconds:'{{ secs }}'}}});
 facts.automationConfig={config:{id:ruleKey,mode:'single',variables:{base:"{{ states('"+helper+"') | int }}",secs:"{{ base * 60 + (30 if is_state('"+motion+"', 'on') else 0) }}"},
  triggers:[{trigger:'state',entity_id:anchor,to:'off',id:'away'},{trigger:'state',entity_id:motion,to:'on',id:'pulse'},{trigger:'event',event_type:'timer.finished',event_data:{entity_id:timer},id:'done'}],
  actions:[{choose:[{conditions:when('away'),sequence:[start()]},{conditions:when('done'),sequence:[{stop:'done'}]}]},{if:when('pulse'),then:[start()]}]}};
 sourceClick(v.detailButtons()[0]);await settleView();const text=v.host.textContent;
 assert.match(text,/Konfigurierte Ausschnitte/);assert.equal(text.split('Konfigurierter Basis-Helfer: '+helper).length-1,2);
 assert.match(text,/Dauer nicht berechnet/);assert.doesNotMatch(text,/\{\{|Timer gestartet|15 Min|Simulation/);
 assert.equal(reads,1);assert.equal(v.calls.length,0);
 const p=v.current();v.update(refreshedPublication(p,z=>z.members.filter(member=>member.id!==helper)));
 assert.doesNotMatch(v.host.textContent,/Konfigurierter Basis-Helfer/);v.update(p);assert.doesNotMatch(v.host.textContent,/Konfigurierter Basis-Helfer/);assert.equal(reads,1);v.dispose();
});
test('direct selected configured partial rule uses only local source and condition fragments and never raw opaque thresholds',async()=>{
 const lux='sensor.lux',limit='sensor.limit',facts=factSet('automation',automation).facts;let reads=0;
 const v=await ruleMountFixture({readSelectedFacts:()=>{reads++;return facts;},publicationOverride:p=>refreshedPublication(p,z=>z.id===anchor?
  [...z.members,Object.freeze({id:lux,name:'Lux',state:'2'}),Object.freeze({id:limit,name:'Grenze',state:'1'})]:z.members)});
 facts.publicationCurrent=v.current().current;
 facts.automationConfig={config:{id:ruleKey,triggers:[{trigger:'state',entity_id:otherAnchor},
   {trigger:'numeric_state',entity_id:lux,below:limit},{trigger:'numeric_state',entity_id:lux,above:0.1}],
  conditions:[{condition:'numeric_state',entity_id:lux,above:limit},{condition:'state',entity_id:otherAnchor,state:'on'}],
  actions:[{wait_for_trigger:[{trigger:'template',value_template:'private secret'}],timeout:'{{ private delay }}'},
    {action:'light.turn_on',target:{entity_id:'light.private'}}]}};
 sourceClick(v.detailButtons()[0]);await settleView();const text=v.host.textContent;
 assert.match(text,/Konfigurierte Ausschnitte/);assert.match(text,/sensor\.lux über 0,1/);
 assert.match(text,/Grenzwerte nicht vollständig dargestellt/);assert.match(text,/Zeitlimit nicht dargestellt/);
 assert.doesNotMatch(text,/binary_sensor\.other|sensor\.limit|private|Auslöser:|Aktionen:/);
 assert.equal(reads,1);assert.equal(v.calls.length,0);v.dispose();
});

test('direct selected configured fragments are explicitly bounded and retain the exact linear summary',async()=>{
 const facts=factSet('automation',automation).facts;let reads=0;
 const v=await ruleMountFixture({readSelectedFacts:()=>{reads++;return facts;}});facts.publicationCurrent=v.current().current;
 const read=async actions=>{facts.automationConfig={config:{id:ruleKey,triggers:[{trigger:'state',entity_id:anchor}],actions}};
  sourceClick(v.detailButtons()[0]);await settleView();return v.host.textContent;};
 const basic={action:'light.turn_on',target:{entity_id:a}};
 assert.match(await read([basic]),/Konfiguriert · Auslöser: Zustand von binary_sensor\.kitchen · Bedingungen: keine ausgewiesen · Aktionen: light\.a einschalten/);
 const complex=await read([{sequence:Array.from({length:64},()=>({delay:{seconds:1}}))}]);
 assert.match(complex,/Konfigurierte Ausschnitte/);assert.match(complex,/Darstellung begrenzt/);
 assert.match(complex,/Verzögerung 1 s/);assert(complex.length<3000);
 assert.equal(reads,2);assert.equal(v.calls.length,0);v.dispose();
});

test('direct configured afterrun owner receives only the accepted selected detail, retires on a new disclosure; no automatic Recorder or command',async()=>{
 const helper='input_number.afterrun_minutes',timer='timer.afterrun',motion='binary_sensor.motion',facts=factSet('automation',automation).facts;
 const mounts=[];let reads=0;
 const v=await ruleMountFixture({readSelectedFacts:req=>{reads++;return req.entity===automation?facts:null;},publicationOverride:p=>refreshedPublication(p,z=>z.id===anchor?
  [...z.members,Object.freeze({id:helper,name:'Nachlauf',state:'15',unit:'min'}),Object.freeze({id:timer,name:'Timer',state:'idle'}),Object.freeze({id:motion,name:'Bewegung',state:'off'})]:z.members),
  facadeOverride:facade=>{facade.mountDirectStockAfterrunComparison=async request=>{
   assert(Object.isFrozen(request));assert.equal(request.anchor,anchor);assert.equal(request.entity,automation);assert.equal(request.facts,facts);
   assert.equal(request.detailOpener.parentNode,request.host);assert(request.isCurrent());
   const node=request.host.ownerDocument.createElement('section');node.textContent='Beobachteter Nachlauf';request.host.append(node);
   node.remove=()=>{const parent=node.parentElement;if(parent){parent.children=parent.children.filter(row=>row!==node);node.parentElement=null;}};
   let stopped=false;const receipt=Object.freeze({node,current:()=>!stopped&&request.isCurrent(),stop(){stopped=true;}});mounts.push({request,receipt});return receipt;
  };}});
 facts.publicationCurrent=v.current().current;
 const when=id=>[{condition:'trigger',id}],start=()=>({action:'timer.start',target:{entity_id:timer},data:{duration:{seconds:'{{ secs }}'}}});
 facts.automationConfig={config:{id:ruleKey,mode:'single',variables:{base:"{{ states('"+helper+"') | int }}",secs:"{{ base * 60 + (30 if is_state('"+motion+"', 'on') else 0) }}"},
  triggers:[{trigger:'state',entity_id:anchor,to:'off',id:'away'},{trigger:'state',entity_id:motion,to:'on',id:'pulse'},{trigger:'event',event_type:'timer.finished',event_data:{entity_id:timer},id:'done'}],
  actions:[{choose:[{conditions:when('away'),sequence:[start()]},{conditions:when('done'),sequence:[{stop:'done'}]}]},{if:when('pulse'),then:[start()]}]}};
 try{
  assert.equal(mounts.length,0);const [one,two]=v.detailButtons();sourceClick(one,false);await settleView();assert.equal(mounts.length,0);assert.equal(reads,0);
  sourceClick(one);await settleView();await settleView();assert.equal(reads,1);assert.equal(mounts.length,1);assert(mounts[0].receipt.current());
  assert.match(v.host.textContent,/Beobachteter Nachlauf/);assert.equal(v.calls.length,0);
  sourceClick(two);await settleView();assert.equal(reads,2);assert.equal(mounts.length,1);assert(!mounts[0].receipt.current());assert.doesNotMatch(v.host.textContent,/Beobachteter Nachlauf/);
 }finally{v.dispose();}
});
