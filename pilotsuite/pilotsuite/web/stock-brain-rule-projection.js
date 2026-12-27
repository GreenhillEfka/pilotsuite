// Direct App presentation of one explicitly read, scoped stock HA automation.
// The configured vocabulary follows brain_topology.py::configured_topology.
// This is a literal projection, not a YAML/template/automation evaluator,
// native response emulation, executable plan, trace or active-path proof.
const sensor=/^(?:binary_sensor|sensor|input_boolean|input_number|input_select|timer)\.[a-z0-9_]{1,128}$/;
const target=/^(?:light|switch|climate|media_player|fan|vacuum|scene|cover|humidifier|lock|script)\.[a-z0-9_]{1,128}$/;
const anchorId=/^binary_sensor\.[a-z0-9_]{1,128}$/;
const ruleId=/^automation\.[a-z0-9_]{1,128}$/;
const entityId=/^[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}$/;
const configId=/^[A-Za-z0-9_-]{1,128}$/;
const virtual=new Set(['time','time_pattern','sun','event','device','template','webhook','calendar','tag','zone','homeassistant']);
const own=(o,k)=>{const d=o&&typeof o==='object'&&Object.getOwnPropertyDescriptor(o,k);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;};
const record=o=>!!o&&typeof o==='object'&&!Array.isArray(o)&&[Object.prototype,null].includes(Object.getPrototypeOf(o));
const list=(o,n)=>Array.isArray(o)&&o.length<=n&&Reflect.ownKeys(o).length===o.length+1&&Array.from({length:o.length},(_,i)=>own(o,String(i))!==undefined).every(Boolean);
const text=(v,n)=>typeof v==='string'&&v.length>0&&v.length<=n;
const is=(pattern,v)=>typeof v==='string'&&pattern.test(v);
const keysOnly=(o,names)=>Object.keys(o).every(k=>names.includes(k));
const oneOf=(o,a,b)=>Object.hasOwn(o,a)!==Object.hasOwn(o,b);
const literal=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e12;
const sorted=values=>[...values].sort();
function immutable(value){if(value&&typeof value==='object'){for(const item of Object.values(value))immutable(item);Object.freeze(value);}return value;}
function jsonData(value){
 // Stock automation/config is JSON, not an object with executable accessors.
 // Validate the actual shape before any traversal of raw fields.
 let nodes=0,bytes=0;const seen=new Set(),stack=[[value,0]];
 while(stack.length){
  const [v,depth]=stack.pop();
  if(++nodes>2000||depth>16)return false;
  if(v===null||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))continue;
  if(typeof v==='string'){if((bytes+=v.length*2)>120*1024)return false;continue;}
  if(!record(v)&&!Array.isArray(v)||seen.has(v))return false;
  seen.add(v);
  if(Array.isArray(v)&&!list(v,512))return false;
  for(const key of Reflect.ownKeys(v)){
   if(Array.isArray(v)&&key==='length')continue;
   if(typeof key!=='string'||(bytes+=key.length*2)>120*1024)return false;
   const child=own(v,key);if(child===undefined)return false;
   stack.push([child,depth+1]);
  }
 }
 return true;
}
function admittedRoster(publication,anchor,entity){
 if(!Object.isFrozen(publication)||own(publication,'status')!=='current'||!is(anchorId,anchor)||!is(ruleId,entity)||
    typeof own(publication,'completeRoster')!=='boolean')return null;
 const zones=own(publication,'zones');if(!list(zones,128)||!Object.isFrozen(zones))return null;
 const anchors=new Set(),anchorTags=new Map(),tags=new Set(),members=new Map();let selected=null,total=0;
 for(const zone of zones){
  const id=own(zone,'id'),tag=own(zone,'tag'),rows=own(zone,'members');
  if(!Object.isFrozen(zone)||!is(anchorId,id)||anchors.has(id)||!text(tag,256)||tag==='habitus_zone'||tags.has(tag)||
     !Object.isFrozen(rows)||!list(rows,2048)||(total+=rows.length)>2048)return null;
  anchors.add(id);anchorTags.set(id,tag);tags.add(tag);if(id===anchor)selected=tag;
  const seen=new Set();
  for(const row of rows){
   const key=own(row,'id'),name=own(row,'name');
   if(!Object.isFrozen(row)||!is(entityId,key)||seen.has(key)||!text(name,128))return null;
   seen.add(key);
   const item=members.get(key)??{name,zones:new Map()};
   if(item.name!==name)return null;
   item.zones.set(id,tag);members.set(key,item);
  }
 }
 const rule=members.get(entity);
 if(!selected||!rule?.zones.has(anchor))return null;
 return {anchors,anchorTags,tags,members,selected,rule,complete:own(publication,'completeRoster')===true};
}
function scopedConfig(facts,roster,anchor,entity){
 if(own(facts,'anchor')!==anchor||own(facts,'entity')!==entity||own(facts,'kind')!=='automation')return null;
 const reg=own(facts,'registry'),sample=own(facts,'state'),attrs=own(sample,'attributes'),
       body=own(own(facts,'automationConfig'),'config'),key=own(reg,'unique_id'),labels=own(reg,'labels');
 if(!record(reg)||!record(sample)||!record(attrs)||!record(body)||own(reg,'entity_id')!==entity||own(sample,'entity_id')!==entity||
    !is(/^[a-f0-9]{32}$/,own(reg,'id'))||own(reg,'platform')!=='automation'||own(reg,'hidden_by')!==null||own(reg,'disabled_by')!==null||
    !is(configId,key)||own(attrs,'id')!==key||own(body,'id')!==key||!['on','off'].includes(own(sample,'state'))||
    !list(labels,2048)||labels.some(x=>!text(x,256))||new Set(labels).size!==labels.length||
    labels.includes('habitus_zone')||!labels.includes(roster.selected)||
    [...roster.tags].some(tag=>labels.includes(tag)!==[...roster.rule.zones.values()].includes(tag))||
    ['restored','assumed_state'].some(k=>k in attrs&&own(attrs,k)!==false)||
    !jsonData(body))return null;
 return body;
}
// A closed existing duration-rule reference, following the authored shape
// in parameters.py::minutes_source but NOT its native loaded-helper proof.
// This only names a configured basis entity; never evaluate the template,
// calculate minutes, authorize a helper, or claim a timer was started.
function configuredAfterrunReference(config,roster,anchor,entity){
 if(!roster.complete||!keysOnly(config,['id','alias','description','mode','variables','triggers','actions'])||
    ('mode' in config&&!['single','restart'].includes(config.mode))||!record(config.variables)||Object.keys(config.variables).length!==2||
    !list(config.triggers,3)||config.triggers.length!==3||!list(config.actions,2)||config.actions.length!==2)return null;
 const [away,pulse,done]=config.triggers,[base,seconds]=Object.keys(config.variables);
 if(![base,seconds].every(key=>/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(key)&&!['states','trigger','this','is_state'].includes(key)))return null;
 const ids=[away?.id,pulse?.id,done?.id],motion=pulse?.entity_id,timer=done?.event_data?.entity_id;
 if(!ids.every(id=>text(id,128))||new Set(ids).size!==3||motion===anchor||!is(anchorId,motion)||!is(/^timer\.[a-z0-9_]{1,128}$/,timer))return null;
 const literal=config.variables[base],duration=config.variables[seconds];
 const match=typeof literal==='string'&&literal.match(/^\{\{ states\('(input_number\.[a-z0-9_]{1,128})'\) \| int \}\}$/);
 if(!match||typeof duration!=='string')return null;
 // Names above are bounded identifiers. Match only the known literal
 // authored expression; none of its terms are executed or projected.
 const pattern=new RegExp('^\\{\\{ '+base+' \\* 60 \\+ \\([0-9]{1,4} if is_state\\(\''+motion.replace('.','\\.')+'\', \'on\'\\) else 0\\) \\}\\}$');
 if(!pattern.test(duration))return null;
 const helper=match[1],localUnique=id=>roster.members.get(id)?.zones.size===1&&roster.members.get(id).zones.has(anchor);
 if(![entity,motion,timer,helper].every(localUnique))return null;
 // Raw config already passed closed bounded JSON validation. Compare only
 // exact expected fields and shapes, never search arbitrary template text.
 const exact=(value,expected)=>Array.isArray(expected)?list(value,expected.length)&&value.length===expected.length&&
    expected.every((item,i)=>exact(value[i],item)):record(expected)?record(value)&&Object.keys(value).length===Object.keys(expected).length&&
    Object.keys(expected).every(key=>Object.hasOwn(value,key)&&exact(value[key],expected[key])):value===expected;
 const [awayId,pulseId,doneId]=ids;
 if(!exact(config.triggers,[{trigger:'state',entity_id:anchor,to:'off',id:awayId},
    {trigger:'state',entity_id:motion,to:'on',id:pulseId},
    {trigger:'event',event_type:'timer.finished',event_data:{entity_id:timer},id:doneId}]))return null;
 const when=id=>[{condition:'trigger',id}],start={action:'timer.start',target:{entity_id:timer},data:{duration:{seconds:'{{ '+seconds+' }}'}}};
 const stop=config.actions[0]?.choose?.[1]?.sequence?.[0]?.stop;
 if(typeof stop!=='string'||!exact(config.actions,[{choose:[{conditions:when(awayId),sequence:[start]},
    {conditions:when(doneId),sequence:[{stop}]}]},{if:when(pulseId),then:[start]}]))return null;
 return {helper,timer,motion,paths:['action/0/choose/0/sequence/0','action/1/then/0']};
}
function topology(config,roster,anchor,entity,configuredPresentation){
 const readable=id=>roster.anchors.has(id)||roster.members.has(id);
 const ids=(v,pattern,also=null)=>{const rows=typeof v==='string'?[v]:v;return list(rows,32)&&rows.length&&rows.every(id=>is(pattern,id)||(also!==null&&is(also,id)))?sorted(new Set(rows)):null;};
 const actions=oneOf(config,'actions','action')?(config.actions??config.action):null;
 const triggers=oneOf(config,'triggers','trigger')?(config.triggers??config.trigger):null;
 if(!list(actions,512)||!list(triggers,64))return null;
 const sources=new Map(),targets=new Set(),steps=new Map(),conditions=[],comparisons=[];
 let incomplete=false,conditionIncomplete=false,conditionBudget=64,budget=512;
 const enabled=row=>{
  if(row.enabled===false)return false;
  if(Object.hasOwn(row,'enabled')&&row.enabled!==true){incomplete=true;return false;}
  return true;
 };
 const comparison=(row,kind)=>{
  let leaves=ids(row.entity_id,sensor);
  // Only an explicitly opened configured presentation may name one
  // admitted literal device state condition. No numeric device predicate,
  // attribute/duration/match/template evaluation or active trace authority.
  if(!leaves&&configuredPresentation===true&&kind==='state'&&
     keysOnly(row,['condition','entity_id','state','enabled','alias'])&&
     ['on','off','home','not_home','active','idle','paused'].includes(row.state)&&
     (typeof row.entity_id==='string'||list(row.entity_id,1)&&row.entity_id.length===1)){
   const device=ids(row.entity_id,target);
   if(device?.length===1&&roster.members.has(device[0]))leaves=device;
  }
  if(!leaves||!leaves.every(readable)){conditionIncomplete=true;return {kind};}
  const out={kind,entities:leaves};
  if('attribute' in row||'value_template' in row){conditionIncomplete=true;return out;}
  if(kind==='state'){
   if(['on','off','home','not_home','active','idle','paused'].includes(row.state))out.state=row.state;else conditionIncomplete=true;
   if('for' in row||'match' in row)conditionIncomplete=true;
  }else for(const k of ['above','below']){
   if(literal(row[k])||is(sensor,row[k])&&readable(row[k]))out[k]=row[k];
   else if(k in row)conditionIncomplete=true;
  }
  return out;
 };
 const condition=(row,depth)=>{
  if(--conditionBudget<0||depth>6||!record(row)){conditionIncomplete=true;return null;}
  if(row.enabled===false)return {kind:'disabled'};
  if(!enabled(row)){conditionIncomplete=true;return null;}
  const kind=row.condition;
  if(['and','or','not'].includes(kind)){
   if(!list(row.conditions,32)){conditionIncomplete=true;return {kind,children:[]};}
   return {kind,children:row.conditions.map(c=>condition(c,depth+1)).filter(Boolean)};
  }
  if(['state','numeric_state'].includes(kind))return comparison(row,kind);
  conditionIncomplete=true;
  return {kind:['time','sun','zone','device','template','trigger'].includes(kind)?kind:'other'};
 };
 const addConditions=(rows,scope)=>{
  rows=Array.isArray(rows)?rows:[rows];
  if(!list(rows,32)||conditions.length>=16){conditionIncomplete=true;return;}
  const items=rows.map(row=>condition(row,0)).filter(Boolean);
  if(items.length)conditions.push({scope,items});
 };
 if('conditions' in config||'condition' in config){
  if(oneOf(config,'conditions','condition'))addConditions(config.conditions??config.condition,'global');else conditionIncomplete=true;
 }
 if('use_blueprint' in config||'variables' in config||'trigger_variables' in config)incomplete=true;
 const addSource=(kind,entity)=>sources.set(kind+(entity?':'+entity:''),{kind,...(entity?{entity}:{})});
 triggers.forEach((row,index)=>{
  if(!record(row)){incomplete=true;return;}if(!enabled(row))return;
  const kind=oneOf(row,'trigger','platform')?(row.trigger??row.platform):null;
  if(['state','numeric_state'].includes(kind)){
   // The existing device domain vocabulary is admitted only as a literal
   // configured state participant, not as a numeric predicate or trace input.
   const leaves=ids(row.entity_id,sensor,configuredPresentation&&kind==='state'?target:null);if(!leaves){incomplete=true;return;}
   for(const id of leaves){
    if(!readable(id)){incomplete=true;continue;}addSource(kind,id);
    if(kind==='numeric_state'&&id.startsWith('sensor.')&&leaves.length===1&&
       (row.entity_id===id||Array.isArray(row.entity_id)&&row.entity_id.length===1)&&
       keysOnly(row,['trigger','platform','entity_id','above','below','enabled','alias','id'])){
     const hasAbove='above' in row,hasBelow='below' in row;
     if((hasAbove||hasBelow)&&(!hasAbove||literal(row.above))&&(!hasBelow||literal(row.below))&&
        (!hasAbove||!hasBelow||row.above<row.below))
       comparisons.push({index,entity:id,...(hasAbove?{above:row.above}:{}),...(hasBelow?{below:row.below}:{})});
    }
   }
  }else if(virtual.has(kind))addSource(kind);else incomplete=true;
 });
 // Static authored duration only for unambiguous integral milliseconds.
 // Other valid/opaque formats receive no fabricated duration or countdown.
 const duration=value=>{
  const num=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1e9?v:
    typeof v==='string'&&/^[0-9]{1,9}(?:\.[0-9]{1,6})?$/.test(v)?Number(v):null;
  const n=num(value);let ms=null,valid=n!==null;
  if(valid)ms=n*1000;
  else if(typeof value==='string'&&/^[0-9]{1,4}:[0-5]?[0-9](?::[0-5]?[0-9](?:\.[0-9]{1,6})?)?$/.test(value)){
   valid=true;const parts=value.split(':').map(Number);ms=(parts[0]*3600+parts[1]*60+(parts[2]??0))*1000;
  }else if(record(value)&&Object.keys(value).length&&keysOnly(value,['days','hours','minutes','seconds','milliseconds'])){
   const scales={days:86400000,hours:3600000,minutes:60000,seconds:1000,milliseconds:1};
   valid=Object.values(value).every(v=>num(v)!==null);if(valid)ms=Object.entries(value).reduce((sum,[k,v])=>sum+num(v)*scales[k],0);
  }
  return {valid,ms:Number.isSafeInteger(ms)&&ms>=0&&ms<=365*86400000?ms:null};
 };
 const alias=row=>text(row.alias,192)&&[...row.alias].length<=96&&row.alias.trim()===row.alias&&
   !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(row.alias)&&!['{{','{%','{#','}}','%}','#}'].some(s=>row.alias.includes(s))?row.alias:null;
 const safeAnnotation=row=>['alias','note'].every(k=>!(k in row)||typeof row[k]==='string'&&row[k].length<=4096);
 const opaqueWaitTriggers=body=>{
  const rows=v=>record(v)?[v]:list(v,32)&&v.length?v:null;
  const top=rows(body);if(!top)return false;let count=0;
  for(const entry of top){
   if(!record(entry))return false;
   const leaves=Object.keys(entry).length===1&&'triggers' in entry?rows(entry.triggers):[entry];
   if(!leaves)return false;
   for(const leaf of leaves){
    if(++count>32||!record(leaf)||Object.keys(leaf).length<1||Object.keys(leaf).length>32||
       Object.keys(leaf).some(k=>!text(k,128))||!oneOf(leaf,'trigger','platform')||'triggers' in leaf||
       !is(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/,leaf.trigger??leaf.platform))return false;
   }
  }
  return count>0;
 };
 const delayRows=[],waitRows=[];
 function walk(rows,prefix,depth){
  if(!list(rows,128)||depth>12)return false;
  for(let i=0;i<rows.length;i++){
   if(--budget<0)return false;const row=rows[i],path=prefix+'/'+i;
   if(!record(row)){incomplete=true;continue;}if(!enabled(row))continue;
   const flows=['then','else','sequence','parallel','default','choose','repeat'].filter(k=>k in row);
   const kind=['delay','wait_template','wait_for_trigger','event','condition','if','choose','repeat','sequence','parallel','action','service','stop','variables'].filter(k=>k in row);
   // Do not turn contradictory action discriminators into an actuator.
   const service='action' in row||'service' in row;
   if(service){
    if(!oneOf(row,'action','service')||kind.length!==1||flows.length){incomplete=true;continue;}
    const call=row.action??row.service,t=row.target,step=[];
    if(!is(/^[a-z_]+\.[a-z_0-9]+$/,call)||!record(t)||!keysOnly(t,['entity_id']))incomplete=true;
    else{
     const timer=call==='timer.start',leaves=ids(t.entity_id,timer?/^timer\.[a-z0-9_]{1,128}$/:target);
     if(!leaves)incomplete=true;
     else for(const id of leaves){
      if(!readable(id)||timer&&!roster.members.get(id)?.zones.has(anchor)){incomplete=true;continue;}
      step.push(id);targets.add(id);
     }
    }
    const model={path,targets:step};
    const simple=keysOnly(row,['action','service','target','data','alias','enabled'])&&
      (!Object.hasOwn(row,'data')||record(row.data)&&!Object.keys(row.data).length)&&step.length===1&&
      t?.entity_id===step[0]&&['light','switch'].includes(step[0].split('.')[0]);
    if(simple&&[step[0].split('.')[0]+'.turn_on',step[0].split('.')[0]+'.turn_off'].includes(call))model.configured_operation=call.split('.')[1];
    // The existing caption only admits literal safe authored aliases, and
    // never aliases an unresolved/private/indirect service row.
    const all=record(t)&&ids(t.entity_id,call==='timer.start'?/^timer\.[a-z0-9_]{1,128}$/:target);
    if(step.length&&all?.length===step.length&&keysOnly(row,['action','service','target','data','alias','enabled'])&&
       (!Object.hasOwn(row,'data')||record(row.data)&&!Object.keys(row.data).length)&&alias(row))model.configured_alias=alias(row);
    steps.set(path,model);
   }else if('delay' in row){
    const value=duration(row.delay);
    if(kind.length===1&&!flows.length&&keysOnly(row,['delay','alias','note','enabled','continue_on_error'])&&safeAnnotation(row)&&value.valid&&
       (!('continue_on_error' in row)||typeof row.continue_on_error==='boolean')){
     delayRows.push({path,targets:[],configured_operation:'delay',...(value.ms!==null?{configured_delay_ms:value.ms}:{}),...(alias(row)?{configured_alias:alias(row)}:{})});
    }else incomplete=true;
   }else if('wait_template' in row||'wait_for_trigger' in row){
    const op=oneOf(row,'wait_template','wait_for_trigger')?('wait_template' in row?'wait_template':'wait_for_trigger'):null;
    incomplete=true; // Opaque dependency; never a source/target or runtime assertion.
    const body=op&&row[op],opaqueValid=op==='wait_template'?text(body,4096)&&!!body.trim():
      op==='wait_for_trigger'&&opaqueWaitTriggers(body);
    if(op&&opaqueValid&&kind.length===1&&!flows.length&&keysOnly(row,[op,'timeout','continue_on_timeout','alias','note','enabled','continue_on_error'])&&safeAnnotation(row)&&
       ['continue_on_timeout','continue_on_error'].every(k=>!(k in row)||typeof row[k]==='boolean')){
     const step={path,targets:[],configured_operation:op};
     if('timeout' in row){const timeout=duration(row.timeout);
      if(timeout.ms===null)step.configured_timeout_unresolved=true;else step.configured_timeout_ms=timeout.ms;
      step.configured_timeout_policy='continue_on_timeout' in row?(row.continue_on_timeout?'continue':'abort'):'default_continue';
     }
     waitRows.push(step);
    }
   }else if('event' in row&&kind.length===1&&!flows.length&&typeof row.event==='string'&&!row.event.includes('{{'))steps.set(path,{path,targets:[]});
   else if('condition' in row&&kind.length===1&&!flows.length)addConditions(row,path);
   else if(kind.length===1&&['if','choose','repeat','sequence','parallel'].includes(kind[0])){
    if(kind[0]==='if'){
     if(flows.some(k=>!['then','else'].includes(k)))return false;addConditions(row.if,path+'/if');
     for(const k of ['then','else'])if(k in row&&!walk(row[k],path+'/'+k,depth+1))return false;
    }else if(kind[0]==='choose'){
     if(flows.some(k=>!['choose','default'].includes(k))||!list(row.choose,64))return false;
     for(let j=0;j<row.choose.length;j++){
      const branch=row.choose[j];if(!record(branch))return false;
      if('conditions' in branch)addConditions(branch.conditions,path+'/choose/'+j);
      if(!walk(branch.sequence,path+'/choose/'+j+'/sequence',depth+1))return false;
     }
     if('default' in row&&!walk(row.default,path+'/default',depth+1))return false;
    }else if(kind[0]==='repeat'){
     if(flows.length!==1||!record(row.repeat))return false;
     for(const k of ['while','until'])if(k in row.repeat)addConditions(row.repeat[k],path+'/repeat/'+k);
     if(!walk(row.repeat.sequence,path+'/repeat/sequence',depth+1))return false;
    }else if(flows.length!==1||!walk(row[kind[0]],path+'/'+kind[0],depth+1))return false;
   }else incomplete=true;
   if(targets.size>64||sources.size>64||steps.size>64)return false;
  }
  return true;
 }
 if(!walk(actions,'action',0)||sources.size>64)return null;
 const order=(a,b)=>{const aa=a.path.split('/'),bb=b.path.split('/');for(let i=0;i<Math.min(aa.length,bb.length);i++){
  if(aa[i]===bb[i])continue;return /^\d+$/.test(aa[i])&&/^\d+$/.test(bb[i])?Number(aa[i])-Number(bb[i]):aa[i]<bb[i]?-1:1;
 }return aa.length-bb.length;};
 for(const row of [...delayRows.sort(order),...waitRows.sort(order)]){
  if(steps.size>=64){incomplete=true;break;}steps.set(row.path,row);
 }
 const afterrun=configuredPresentation&&configuredAfterrunReference(config,roster,anchor,entity);
 if(afterrun){
  const rows=afterrun.paths.map(path=>steps.get(path));
  if(rows.every(row=>row?.targets.length===1&&row.targets[0]===afterrun.timer)){
   for(const row of rows)row.configured_afterrun_helper=afterrun.helper;
   incomplete=true; // Reference alone is not a resolved duration or loaded binding.
  }
 }
 const targetZones={};
 if(roster.complete)for(const id of targets){const m=roster.members.get(id)?.zones;if(m?.size===1&&!m.has(anchor))targetZones[id]=m.keys().next().value;}
 // No timer_targets, editor_id, feedback, configured next time, trace or
 // active receipt. At-read config never grants a timer pulse or action.
 return {sources:[...sources.values()].sort((a,b)=>(a.kind+':'+(a.entity??'')).localeCompare(b.kind+':'+(b.entity??''))),
   targets:sorted(targets),steps:[...steps.values()].sort(order),conditions,trigger_comparisons:comparisons,
   incomplete:incomplete||conditionIncomplete,conditions_incomplete:conditionIncomplete,target_zones:targetZones};
}
// Compare only the actual admitted identities behind this projected graph.
// State values and friendly-name refreshes are not roster identity changes.
// A missing or newly shared member must not leave the old edge or destination.
function graphReferenceIds(model,anchor,entity){
 const ids=new Set([anchor,entity,...model.targets,...Object.values(model.target_zones)]);
 for(const row of model.sources)if(row.entity)ids.add(row.entity);
 for(const step of model.steps){for(const id of step.targets)ids.add(id);if(step.configured_afterrun_helper)ids.add(step.configured_afterrun_helper);}
 for(const row of model.trigger_comparisons)ids.add(row.entity);
 const pending=model.conditions.flatMap(group=>group.items);
 while(pending.length){
  const row=pending.pop();
  for(const id of row.entities??[])ids.add(id);
  for(const field of ['above','below'])if(is(sensor,row[field]))ids.add(row[field]);
  pending.push(...(row.children??[]));
 }
 return ids;
}
function graphRosterSignature(roster,ids){
 if(!roster)return null;
 const rows=[];
 for(const id of sorted(ids)){
  const member=roster.members.get(id),tag=roster.anchorTags.get(id);
  if(!member&&!tag)return null;
  rows.push([id,tag??null,member?[...member.zones].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0):null]);
 }
 return JSON.stringify([roster.selected,roster.complete,rows]);
}
// Only passive selected-configuration presentations opt into wider device
// state and closed configured helper references. The default remains the
// exact previous trace/overview vocabulary and existing proof eligibility.
export function projectDirectStockBrainRule(publication,anchor,entity,facts,selectedCurrent,readCurrentPublication,configuredPresentation=false){
 // Exact owner-provided selected facts. This function owns no I/O. Both
 // lifetimes are sticky: a retired read cannot return as an active model.
 let retired=false,a,b,ids=null,signature=null;
 try{a=own(publication,'current');b=own(facts,'current');}catch{return null;}
 const alive=()=>{
  if(retired)return false;
  try{
   if(typeof a==='function'&&typeof b==='function'&&typeof selectedCurrent==='function'&&
      typeof readCurrentPublication==='function'&&own(publication,'current')===a&&
      own(facts,'current')===b&&own(facts,'publicationCurrent')===a&&
      a.call(publication)===true&&b.call(facts)===true&&selectedCurrent()===true)return true;
  }catch{}
  retired=true;return false;
 };
 const freshRoster=()=>{
  if(!alive())return null;
  try{
   // Existing direct owner's synchronous local State/registry projection.
   // No HA read, polling or callback retry is initiated here.
   const fresh=readCurrentPublication();
   const roster=own(fresh,'current')===a&&admittedRoster(fresh,anchor,entity);
   if(roster&&alive())return roster;
  }catch{}
  retired=true;return null;
 };
 const current=()=>{
  if(retired||!ids||signature===null)return false;
  if(graphRosterSignature(freshRoster(),ids)===signature)return true;
  retired=true;return false;
 };
 try{
  // Use the independently current publication before and after the
  // bounded local projection to reject an older roster used with a live lease.
  const before=freshRoster(),roster=before&&admittedRoster(publication,anchor,entity),
    config=roster&&scopedConfig(facts,roster,anchor,entity);
  const model=config&&topology(config,roster,anchor,entity,configuredPresentation===true);
  if(!model)return null;
  ids=graphReferenceIds(model,anchor,entity);signature=graphRosterSignature(roster,ids);
  if(signature===null||graphRosterSignature(before,ids)!==signature||!current())return null;
  // A raw config/trace (even running or freshly read) is not accepted
  // active evidence. The owner must use existing configured edges only.
  return Object.freeze({status:'configured-at-read',anchor,
   rule:immutable({entity,name:roster.rule.name,...model}),current});
 }catch{return null;}
}

// The same closed configured relation, only for the already selected
// facts owner. No loaded-rule uniqueness or historical/effect proof.
export function projectDirectStockAfterrunReference(publication,anchor,entity,facts,selectedCurrent,readCurrentPublication){
 try{
  const model=projectDirectStockBrainRule(publication,anchor,entity,facts,selectedCurrent,readCurrentPublication,true);
  if(!model?.current())return null;
  const roster=admittedRoster(publication,anchor,entity),config=roster&&scopedConfig(facts,roster,anchor,entity);
  const relation=config&&configuredAfterrunReference(config,roster,anchor,entity);
  if(!relation||!relation.paths.every(path=>model.rule.steps.some(step=>step.path===path&&
    step.configured_afterrun_helper===relation.helper&&step.targets.length===1&&step.targets[0]===relation.timer))||!model.current())return null;
  return Object.freeze({helper:relation.helper,timer:relation.timer,motion:relation.motion,current:model.current});
 }catch{return null;}
}
