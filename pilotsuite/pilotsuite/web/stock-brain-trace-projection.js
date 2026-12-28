/* One explicitly read standard HA stock trace; no transport or execution engine.
 * Actual reached ordinals/historical or read-time waiting facts only.
 * Never a current-path receipt, timer witness, dispatch or device-effect proof.
 */
import {projectDirectStockBrainRule} from './stock-brain-rule-projection.js';
const own=(o,k)=>{const d=o&&typeof o==='object'&&Object.getOwnPropertyDescriptor(o,k);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;};
const record=o=>!!o&&typeof o==='object'&&!Array.isArray(o)&&[Object.prototype,null].includes(Object.getPrototypeOf(o));
const list=(o,n)=>Array.isArray(o)&&Object.getPrototypeOf(o)===Array.prototype&&o.length<=n&&Reflect.ownKeys(o).length===o.length+1&&Array.from({length:o.length},(_,i)=>own(o,String(i))!==undefined).every(Boolean);
const text=(v,n)=>typeof v==='string'&&v.length>0&&v.length<=n;
const is=(r,v)=>typeof v==='string'&&r.test(v);
const id=/^[A-Za-z0-9_-]{1,128}$/, runId=/^[a-f0-9]{32}$/;
const binary=/^binary_sensor\.[a-z0-9_]{1,128}$/;
const allowedState=v=>['on','off','home','not_home','active','idle','paused'].includes(v);
const keysOnly=(o,keys)=>Object.keys(o).every(k=>keys.includes(k));
const oneOf=(o,a,b)=>Object.hasOwn(o,a)!==Object.hasOwn(o,b);
const sorted=rows=>[...rows].sort();
function freeze(o){if(o&&typeof o==='object'){for(const v of Object.values(o))freeze(v);Object.freeze(o);}return o;}
function instant(s){
 const m=typeof s==='string'&&s.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/);
 if(!m)return null;const ms=Date.parse(m[1]+'Z');
 if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,19)!==m[1])return null;
 const n=ms*1000+Number((m[2]??'').padEnd(6,'0'));
 return Number.isSafeInteger(n)?n:null;
}
function jsonSnapshot(value,{nodes=6000,chars=160000,depth=20}={}){
 // Exact bounded own JSON data; no getters/prototype-derived fields or
 // raw trace values exported. Copy only within this function.
 const seen=new Set();
 function visit(v,d){
  if(--nodes<0||d>depth)throw Error('bounds');
  if(v===null||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))return v;
  if(typeof v==='string'){if((chars-=v.length)<0)throw Error('bounds');return v;}
  if(!record(v)&&!Array.isArray(v)||seen.has(v))throw Error('shape');
  seen.add(v);
  if(Array.isArray(v)){
   if(!list(v,512))throw Error('array');
   return Array.from({length:v.length},(_,i)=>visit(own(v,String(i)),d+1));
  }
  const out=Object.create(null),keys=Reflect.ownKeys(v);
  if(keys.length>512||keys.some(k=>typeof k!=='string'))throw Error('keys');
  for(const k of sorted(keys)){
   if((chars-=k.length)<0)throw Error('bounds');
   out[k]=visit(own(v,k),d+1);
  }
  return out;
 }
 return visit(value,0);
}
function rowInstant(raw){
 if(!record(raw))return null;
 const start=instant(raw.start),finish=raw.finish===null?null:instant(raw.finish);
 if(start===null||raw.finish!==null&&finish===null||finish!==null&&finish<start)return null;
 return {start,finish};
}
function validTraceList(rows,key,requested){
 if(!list(rows,16)||!rows.length)return null;
 const seen=new Set();let match=null;
 for(const row of rows){
  if(!record(row)||own(row,'domain')!=='automation'||own(row,'item_id')!==key||
     !is(runId,own(row,'run_id'))||seen.has(own(row,'run_id'))||!['running','stopped'].includes(own(row,'state')))return null;
  const time=rowInstant(jsonSnapshot(own(row,'timestamp'),{nodes:10,chars:256,depth:2}));
  if(!time||own(row,'state')==='running'&&time.finish!==null||own(row,'state')==='stopped'&&time.finish===null)return null;
  seen.add(own(row,'run_id'));
  if(own(row,'run_id')===requested){
   if(Object.hasOwn(row,'not_triggered')&&own(row,'not_triggered')!==false||Object.hasOwn(row,'error'))return null;
   match={...time,state:own(row,'state')};
  }
 }
 return match;
}
function strictState(row,entity){
 return record(row)&&row.entity_id===entity&&record(row.attributes)&&
   ['restored','assumed_state'].every(k=>!(k in row.attributes)||row.attributes[k]===false);
}

function exactNumericInput(row,actual,graph,index,start,context){
 // Core numeric_state (2026.12.3) action payload includes both bounds
 // (null for absent), old/new States, for and description; unlike state
 // triggers there is NO attribute payload field. Only a known ordinary
 // sensor value crossing a literal open interval is qualified here.
 const fields=['id','idx','alias','platform','entity_id','below','above','from_state','to_state','for','description'];
 if(!keysOnly(row,['trigger','platform','entity_id','above','below','enabled','alias','id'])||
    ('enabled' in row&&row.enabled!==true)||('id' in row&&!is(id,row.id))||
    ('alias' in row&&!text(row.alias,192))||
    !keysOnly(actual,fields)||Object.keys(actual).length!==fields.length)return null;
 const entity=Array.isArray(row.entity_id)&&row.entity_id.length===1?row.entity_id[0]:row.entity_id;
 const hasAbove=Object.hasOwn(row,'above'),hasBelow=Object.hasOwn(row,'below'),
   literal=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e12;
 if(!is(/^sensor\.[a-z0-9_]{1,128}$/,entity)||(!hasAbove&&!hasBelow)||
    (hasAbove&&!literal(row.above))||(hasBelow&&!literal(row.below))||(hasAbove&&hasBelow&&row.above>=row.below)||
    !graph.sources.some(s=>s.kind==='numeric_state'&&s.entity===entity)||
    !graph.trigger_comparisons.some(s=>s.index===Number(index)&&s.entity===entity&&
      Object.hasOwn(s,'above')===hasAbove&&Object.hasOwn(s,'below')===hasBelow&&s.above===row.above&&s.below===row.below)||
    actual.platform!=='numeric_state'||actual.idx!==index||actual.id!==(row.id??index)||actual.alias!==(row.alias??null)||
    actual.entity_id!==entity||actual.above!==(hasAbove?row.above:null)||actual.below!==(hasBelow?row.below:null)||
    actual.for!==null||actual.description!=='numeric state of '+entity)return null;
 const a=actual.from_state,b=actual.to_state;
 const canonical=state=>{
  // Core State.as_dict returns the seven own fields, including last_reported
  // and a complete Context. A later report may advance after this event;
  // never use its time as the triggering instant or impose a read-time ceiling.
  const fields=['entity_id','state','attributes','last_changed','last_updated','last_reported','context'];
  if(!strictState(state,entity)||!keysOnly(state,fields)||Object.keys(state).length!==fields.length)return null;
  const c=state.context,contextFields=['id','parent_id','user_id'];
  if(!record(c)||!keysOnly(c,contextFields)||Object.keys(c).length!==contextFields.length||
     !is(id,c.id)||(c.parent_id!==null&&!is(id,c.parent_id))||(c.user_id!==null&&!is(id,c.user_id)))return null;
  const changed=instant(state.last_changed),updated=instant(state.last_updated),reported=instant(state.last_reported);
  return changed!==null&&updated!==null&&reported!==null&&changed<=updated&&updated<=reported?{changed,updated}:null;
 };
 const previousState=canonical(a),nextState=canonical(b);
 if(!previousState||!nextState||b.context.id!==context.parent_id)return null;
 for(const key of ['device_class','unit_of_measurement']){
  const x=own(a.attributes,key),y=own(b.attributes,key);
  if(x!==y||x!==undefined&&!text(x,128))return null;
 }
 const number=s=>{
  if(!text(s,64)||!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s))return null;
  const n=Number(s);
  return Number.isFinite(n)&&Math.abs(n)<=1e12&&!(n===0&&/[1-9]/.test(s.split(/[eE]/)[0]))?n:null;
 };
 const previous=number(a.state),next=number(b.state);
 const inside=v=>(!hasAbove||v>row.above)&&(!hasBelow||v<row.below);
 // Unknown, underflow, equal boundary, already-inside and no genuinely
 // observed previous numeric State are intentionally not inferred.
 if(previous===null||next===null||inside(previous)||!inside(next))return null;
 const {updated:oldUpdated}=previousState,{changed:event,updated}=nextState;
 if(oldUpdated>=event||updated!==event||event>start)return null;
 return {entity,event,numeric:true};
}
function exactTrigger(config,trace,entry,graph,start){
 if(!record(config)||['variables','trigger_variables','use_blueprint'].some(k=>k in config)||
    !oneOf(config,'trigger','triggers')||!record(trace.context)||!is(id,trace.context.id)||
    !is(id,trace.context.parent_id)||trace.context.id===trace.context.parent_id||trace.context.user_id!==null)return null;
 const triggerRows=config.triggers??config.trigger,match=entry.path.match(/^trigger\/(0|[1-9]\d?)$/);
 if(!match||!list(triggerRows,64)||Number(match[1])>=triggerRows.length)return null;
 const row=triggerRows[Number(match[1])],actual=entry.changed_variables?.trigger;
 if(!record(row)||!record(actual)||!oneOf(row,'trigger','platform'))return null;
 if((row.trigger??row.platform)==='numeric_state')return exactNumericInput(row,actual,graph,match[1],start,trace.context);
 if((row.trigger??row.platform)!=='state'||
    !keysOnly(row,['trigger','platform','entity_id','from','to','enabled','alias','id'])||
    ('enabled' in row&&row.enabled!==true)||!allowedState(row.to)||('from' in row&&!allowedState(row.from)))return null;
 const entity=Array.isArray(row.entity_id)&&row.entity_id.length===1?row.entity_id[0]:row.entity_id;
 const a=actual.from_state,b=actual.to_state,byId=row.id??match[1];
 if(!is(binary,entity)||!is(id,byId)||!graph.sources.some(s=>s.kind==='state'&&s.entity===entity)||
    actual.platform!=='state'||actual.idx!==match[1]||actual.id!==byId||actual.entity_id!==entity||
    actual.for!==null||actual.attribute!==null||!strictState(a,entity)||!strictState(b,entity)||
    !['on','off'].includes(a.state)||!['on','off'].includes(b.state)||a.state===b.state||
    b.state!==row.to||('from' in row&&a.state!==row.from)||b.context?.id!==trace.context.parent_id)return null;
 const event=instant(b.last_changed),before=instant(a.last_changed);
 if(event===null||before===null||before>=event||event>start)return null;
 return {entity,event};
}
function sequentialTrace(config,trace,graph,start,end){
 const rows=trace.trace;
 if(!record(rows)||Object.keys(rows).length<1||Object.keys(rows).length>160)return null;
 const byPath=new Map(),used=new Set();
 for(const [path,entries] of Object.entries(rows)){
  if(!text(path,256)||!list(entries,1)||entries.length!==1||!record(entries[0])||entries[0].path!==path||
     Object.hasOwn(entries[0],'child_id')||Object.hasOwn(entries[0],'template_errors'))return null;
  const stamp=instant(entries[0].timestamp);
  if(stamp===null||stamp<start||stamp>end)return null;
  byPath.set(path,{...entries[0],stamp});
 }
 // last_step is merely Core dictionary insertion order. Do not select any
 // path by it, even if it happens to be the latest in a sequential trace.
 if(typeof trace.last_step!=='string'||!byPath.has(trace.last_step))return null;
 const triggers=[...byPath.values()].filter(row=>/^trigger\/(0|[1-9]\d?)$/.test(row.path));
 if(triggers.length!==1||Object.hasOwn(triggers[0],'error'))return null;
 const input=exactTrigger(config,trace,triggers[0],graph,start);if(!input)return null;
 used.add(triggers[0].path);let previous=triggers[0].stamp,terminal=null,budget=128;
 const reached=[],conditionGroups=[],choices=[];
 const consume=(path,allowTimeoutError=false)=>{
  const row=byPath.get(path);
  if(!row||used.has(path)||row.stamp<previous||Object.hasOwn(row,'error')&&!(allowTimeoutError&&row.error==='TimeoutError'))throw Error('trace order');
  used.add(path);previous=row.stamp;return row;
 };
 const steps=path=>graph.steps.filter(s=>s.path===path);
 const conditionRows=(conditions,scope,prefix)=>{
  if(!list(conditions,8)||!conditions.length)throw Error('unsupported condition roster');
  const groups=graph.conditions.filter(group=>group.scope===scope);
  if(groups.length!==1||groups[0].items.length!==conditions.length)throw Error('unadmitted conditions');
  let all=true;
  for(let i=0;i<conditions.length;i++){
   const row=conditions[i],shown=groups[0].items[i];
   // First slice uses exact literal state conditions only. No evaluation,
   // templates, numeric bounds, groups or unknown compound subjects.
   if(!record(row)||row.condition!=='state'||!keysOnly(row,['condition','entity_id','state','alias','enabled'])||
      ('enabled' in row&&row.enabled!==true)||!allowedState(row.state)||typeof row.entity_id!=='string'||
      shown?.kind!=='state'||shown.state!==row.state||shown.entities?.length!==1||shown.entities[0]!==row.entity_id)throw Error('unsupported condition');
   if(!all)continue; // actual short-circuit: no later condition entry is accepted.
   const top=consume(prefix+'/'+i),leaf=consume(prefix+'/'+i+'/entity_id/0');
   const actual=leaf.result,passed=top.result?.result;
   if(typeof passed!=='boolean'||!record(actual)||actual.result!==passed||!allowedState(actual.state)||
      actual.wanted_state!==row.state||(actual.state===row.state)!==passed)throw Error('condition evidence');
   all=passed;
  }
  conditionGroups.push({scope,passed:all});return all;
 };
 const global=oneOf(config,'conditions','condition')?(config.conditions??config.condition):null;
 if('conditions' in config&&'condition' in config)return null;
 let conditionBlocked=false;
 if(global!==null){
  if(!list(global,8))return null;
  if(global.length)conditionBlocked=!conditionRows(global,'global','condition');
 }
 if(conditionBlocked){
  if(trace.state!=='stopped'||trace.script_execution!=='failed_conditions'||used.size!==byPath.size)return null;
  return {input,reached,conditionGroups,choices,outcome:'historical-blocked'};
 }
 const actionRows=oneOf(config,'actions','action')?(config.actions??config.action):null;
 const validDirectIds=(value,domain)=>{
  const arr=typeof value==='string'?[value]:value;
  return list(arr,8)&&arr.length&&arr.every(x=>typeof x==='string'&&x.startsWith(domain+'.')&&/^[a-z0-9_]{1,48}\.[a-z0-9_]{1,128}$/.test(x))&&new Set(arr).size===arr.length?sorted(arr):null;
 };
 const serviceLeaf=(row,path,actual,step)=>{
  if(!oneOf(row,'action','service')||!keysOnly(row,['action','service','target','data','alias','enabled','metadata','note','continue_on_error'])||
     !record(row.target)||!keysOnly(row.target,['entity_id'])||Object.keys(row.target).length!==1)throw Error('indirect service');
  const call=row.action??row.service;
  if(!is(/^[a-z_]+\.[a-z_0-9]+$/,call))throw Error('dynamic service');
  const [domain,service]=call.split('.');
  if(!['light','switch','climate','fan','cover','media_player','vacuum','scene','timer'].includes(domain)||domain==='timer'&&service!=='start')throw Error('unsupported service');
  const result=actual.result,params=result?.params,target=params?.target,data=params?.service_data;
  const expected=validDirectIds(row.target.entity_id,domain),resolved=validDirectIds(target?.entity_id,domain);
  if(!expected||!resolved||JSON.stringify(expected)!==JSON.stringify(resolved)||JSON.stringify(expected)!==JSON.stringify(sorted(step.targets))||
     !record(result)||!keysOnly(result,['params','running_script'])||Object.keys(result).length!==2||result.running_script!==false||
     !record(params)||!keysOnly(params,['domain','service','service_data','target'])||Object.keys(params).length!==4||params.domain!==domain||params.service!==service||
     !record(target)||Object.keys(target).length!==1||!Object.hasOwn(target,'entity_id')||!record(data)||
     ['entity_id','area_id','device_id','floor_id','label_id','exclude'].some(k=>k in data)||
     (Object.hasOwn(row,'data')&&(!record(row.data)||['entity_id','area_id','device_id','floor_id','label_id','exclude'].some(k=>k in row.data)))||
     actual.error)throw Error('unproved target');
  // HA records rendered params before dispatch. Only exact reached target
  // is a display hint; never imply actuator completion or control authority.
  return {path,kind:'service-reached',...(domain!=='timer'?{resolved_targets:resolved}:{})};
 };
 const waitLeaf=(row,path,actual,step)=>{
  const kind=step.configured_operation,result=actual.result;
  if(step.targets.length||!record(result)||!['delay','wait_template','wait_for_trigger'].includes(kind))throw Error('wait shape');
  if(kind==='delay'){
   if(!Object.hasOwn(row,'delay')||!keysOnly(result,['delay','done'])||typeof result.delay!=='number'||!Number.isFinite(result.delay)||result.delay<0||
      typeof result.done!=='boolean'||result.done===false&&result.delay===0||actual.error)throw Error('delay evidence');
   if(!result.done)terminal={path,kind:'delay',waiting:true};
   return {path,kind:'delay-reached',completedAtRead:result.done};
  }
  if(!Object.hasOwn(row,kind)||!keysOnly(result,['wait','timeout'])||!record(result.wait))throw Error('conditional wait evidence');
  const w=result.wait,timeout='timeout' in result;
  if(!keysOnly(w,kind==='wait_for_trigger'?['remaining','completed','trigger']:['remaining','completed'])||
     !Object.hasOwn(w,'remaining')||typeof w.completed!=='boolean'||
     w.remaining!==null&&(typeof w.remaining!=='number'||!Number.isFinite(w.remaining))||
     w.completed===false&&w.remaining!==null&&w.remaining<0||
     kind==='wait_for_trigger'&&(!Object.hasOwn(w,'trigger')||w.completed===false&&w.trigger!==null||w.completed===true&&!record(w.trigger)))throw Error('wait evidence');
  if(timeout){
   if(result.timeout!==true||actual.error!=='TimeoutError'||w.completed!==false||w.remaining!==0||
      row.continue_on_timeout!==false||row.continue_on_error===true||!Object.hasOwn(row,'timeout')||
      trace.state!=='stopped'||trace.script_execution!=='aborted')throw Error('timeout evidence');
   terminal={path,kind,timeout:true};
   return {path,kind:'wait-reached',completedAtRead:false,timeoutAtRead:true};
  }
  if(actual.error)throw Error('wait error');
  if(!w.completed){
   // A previous unfinished wait or continued timeout is not qualified
   // by this first sequential slice; never infer completion from the next row.
   terminal={path,kind,waiting:true};
  }
  return {path,kind:'wait-reached',completedAtRead:w.completed};
 };
 const branchConditions=(group,scope,summary,prefix)=>{
  const entry=consume(summary),passed=conditionRows(group,scope,prefix);
  if(entry.result?.result!==passed)throw Error('branch evidence');return passed;
 };
 const walk=(actions,prefix,depth)=>{
  if(!list(actions,64)||depth>6)throw Error('unsupported action roster');
  for(let i=0;i<actions.length;i++){
   if(--budget<0)throw Error('budget');const row=actions[i],path=prefix+'/'+i;
   if(!record(row)||('enabled' in row&&row.enabled!==true)||'parallel' in row||'repeat' in row)throw Error('ambiguous sequence');
   if(!byPath.has(path))return false;
   if(terminal)throw Error('past unfinished wait');
   const action=consume(path,true),model=steps(path);
   const discriminator=['action','service','choose','if','sequence','delay','wait_template','wait_for_trigger'].filter(k=>k in row);
   if(discriminator.length!==1)throw Error('ambiguous action');
   const kind=discriminator[0];
   if(['action','service','delay','wait_template','wait_for_trigger'].includes(kind)){
    if(model.length!==1)throw Error('unmapped path');
    reached.push(['action','service'].includes(kind)?serviceLeaf(row,path,action,model[0]):waitLeaf(row,path,action,model[0]));
   }else if(kind==='choose'){
    if(action.error||!keysOnly(row,['choose','default','alias','enabled'])||!list(row.choose,8)||!row.choose.length)throw Error('choose shape');
    const chosen=action.result?.choice;
    if(!record(action.result)||Object.keys(action.result).length!==1||!Object.hasOwn(action.result,'choice'))throw Error('choose result');
    if(chosen!=='default'&&(!Number.isInteger(chosen)||chosen<0||chosen>=row.choose.length))throw Error('unknown branch');
    const limit=chosen==='default'?row.choose.length:chosen+1;
    for(let n=0;n<limit;n++){
     const branch=row.choose[n],scope=path+'/choose/'+n;
     if(!record(branch)||!keysOnly(branch,['conditions','sequence','alias'])||
        branchConditions(branch.conditions,scope,scope,scope+'/conditions')!==(n===chosen))throw Error('wrong choose proof');
    }
    const dest=chosen==='default'?path+'/default':path+'/choose/'+chosen+'/sequence';
    choices.push({path,branch:chosen==='default'?'default':'choose/'+chosen});
    if(!walk(chosen==='default'?row.default:row.choose[chosen].sequence,dest,depth+1))return false;
   }else if(kind==='if'){
    if(action.error||!keysOnly(row,['if','then','else','alias','enabled']))throw Error('if shape');
    const branch=action.result?.choice;
    if(!record(action.result)||Object.keys(action.result).length!==1||!Object.hasOwn(action.result,'choice'))throw Error('if result');
    if(!['then','else'].includes(branch)||branchConditions(row.if,path+'/if',path+'/if',path+'/if/condition')!==(branch==='then'))throw Error('wrong if proof');
    choices.push({path,branch});
    if(!walk(row[branch],path+'/'+branch,depth+1))return false;
   }else{
    if(action.error||Object.hasOwn(action,'result')||!keysOnly(row,['sequence','alias','enabled'])||!walk(row.sequence,path+'/sequence',depth+1))return false;
   }
  }
  return true;
 };
 // Do not admit a partial parallel/repeat path even if earlier trace rows
 // happen to resemble a flat prefix. Their order has no single program counter.
 const pending=[actionRows];let checked=0;
 while(pending.length){
  const seq=pending.pop();if(!list(seq,64))return null;
  for(const row of seq){
   if(++checked>128||!record(row)||'parallel' in row||'repeat' in row)return null;
   for(const k of ['then','else','sequence','default'])if(k in row)pending.push(row[k]);
   if('choose' in row){if(!list(row.choose,8))return null;for(const arm of row.choose){if(!record(arm))return null;pending.push(arm.sequence);}}
  }
 }
 const complete=walk(actionRows,'action',0);
 if(!reached.length||used.size!==byPath.size)return null;
 if(terminal?.timeout){
  if(trace.state!=='stopped'||trace.script_execution!=='aborted')return null;
  return {input,reached,conditionGroups,choices,outcome:'historical-timeout',terminal};
 }
 if(trace.state==='stopped'){
  if(!complete||terminal||trace.script_execution!=='finished')return null;
  return {input,reached,conditionGroups,choices,outcome:'historical-finished'};
 }
 return {input,reached,conditionGroups,choices,outcome:'running-at-read',terminal};
}
// The first unfinished wait, optionally inside one witnessed choose/if arm.
// Opaque wait bodies add no dependency edges. Check every authored leaf,
// since even a valid conditional wait sets rule.incomplete.
function waitingPath(rule,config,proof){
 const stop=proof.terminal;
 if(!stop?.waiting||proof.reached.length!==1||proof.choices.length>1||
    rule.conditions_incomplete||(config.triggers??config.trigger).length!==1||rule.sources.length!==1)return null;
 const actions=config.actions??config.action,groups=proof.conditionGroups,choice=proof.choices[0];
 const branch='branch:'+stop.path,conditions=[],sequences=[['action',actions,choice?1:0]];
 if(groups.some(g=>g.scope==='global'&&g.passed))conditions.push(['condition:global',rule.entity]);
 if(choice){
  const row=actions[0],side=choice.branch,isIf=side==='then'||side==='else';
  if(choice.path!=='action/0'||side==='default')return null;
  const scope='action/0/'+(isIf?'if':side),prefix=isIf?'action/0/'+side:scope+'/sequence';
  if(stop.path!==prefix+'/0'||!groups.some(g=>g.scope===scope&&g.passed===(side!=='else')))return null;
  // An else association records an evaluated false result, never a pass.
  conditions.push(['condition:'+scope,branch]);
  if(isIf){
   sequences.push(['action/0/then',row.then]);
   if('else' in row)sequences.push(['action/0/else',row.else]);
  }else{
   row.choose.forEach((arm,i)=>sequences.push(['action/0/choose/'+i+'/sequence',arm.sequence]));
   if('default' in row)sequences.push(['action/0/default',row.default]);
  }
 }else if(stop.path!=='action/0')return null;
 const steps=new Map(rule.steps.map(s=>[s.path,s]));
 if(steps.size!==rule.steps.length||stop.kind==='delay'&&rule.incomplete)return null;
 for(const [prefix,rows,start=0] of sequences){
  if(!list(rows,64))return null;
  for(let i=start;i<rows.length;i++){
   const path=prefix+'/'+i,next=steps.get(path);
   if(!steps.delete(path))return null;
   if(path===stop.path){
    if(next.configured_operation!==stop.kind||next.configured_timeout_unresolved)return null;
    continue;
   }
   if(choice&&next.configured_operation==='delay'&&Number.isSafeInteger(next.configured_delay_ms))continue;
   if(next.targets.length!==1||!['turn_on','turn_off'].includes(next.configured_operation)&&
      liveDirectService(rows[i],'timer','start')!==next.targets[0])return null;
  }
 }
 return steps.size?null:freeze({edges:[[proof.input.entity,rule.entity],[rule.entity,branch]],conditions});
}
const defaultClock=()=>({wall:Date.now(),mono:performance.now()});
export function projectDirectStockBrainTrace(publication,anchor,entity,facts,requestedRunId,selectedCurrent,readCurrentPublication,clock=defaultClock){
 let retired=false,graph,traceRead,readCurrent,baseWall,baseMono,expiresWall,expiresMono;
 let factsCurrent,publicationCurrent,rawTrace,rawRuleState;
 // A run receipt is one exact owner read, not a mutable current-run handle.
 // Observe identity and receipt time both before and after the owner check;
 // any observed mismatch retires the already issued snapshot permanently.
 const boundRead=()=>own(facts,'traceRead')===traceRead&&own(traceRead,'current')===readCurrent&&
   own(traceRead,'factsCurrent')===factsCurrent&&own(facts,'current')===factsCurrent&&
   own(traceRead,'publicationCurrent')===publicationCurrent&&own(publication,'current')===publicationCurrent&&
   own(traceRead,'anchor')===anchor&&own(traceRead,'entity')===entity&&own(traceRead,'runId')===requestedRunId&&
   own(traceRead,'receivedWall')===baseWall&&own(traceRead,'receivedMono')===baseMono&&
   own(traceRead,'trace')===rawTrace&&own(traceRead,'ruleState')===rawRuleState;
 const now=()=>{
  const value=clock();
  return value&&Number.isFinite(value.wall)&&Number.isFinite(value.mono)&&value.wall>=0&&value.mono>=0?value:null;
 };
 const current=()=>{
  if(retired)return false;
  try{
   const t=now();
   if(t&&t.wall>=baseWall&&t.mono>=baseMono&&t.wall<expiresWall&&t.mono<expiresMono&&graph?.current()===true&&
      boundRead()&&readCurrent.call(traceRead)===true&&boundRead())return true;
  }catch{}
  retired=true;return false;
 };
 try{
  if(!is(runId,requestedRunId)||typeof clock!=='function')return null;
  graph=projectDirectStockBrainRule(publication,anchor,entity,facts,selectedCurrent,readCurrentPublication);
  traceRead=own(facts,'traceRead');readCurrent=own(traceRead,'current');
  factsCurrent=own(facts,'current');publicationCurrent=own(publication,'current');
  baseWall=own(traceRead,'receivedWall');baseMono=own(traceRead,'receivedMono');
  rawTrace=own(traceRead,'trace');rawRuleState=own(traceRead,'ruleState');
  if(!graph||typeof readCurrent!=='function'||!boundRead())return null;
  if(!Number.isFinite(baseWall)||!Number.isFinite(baseMono)||baseWall<0||baseMono<0)return null;
  const key=own(own(facts,'registry'),'unique_id'),listed=validTraceList(own(facts,'traceList'),key,requestedRunId);
  const trace=jsonSnapshot(rawTrace),config=jsonSnapshot(own(own(facts,'automationConfig'),'config'));
  if(!listed||!record(trace)||trace.domain!=='automation'||trace.item_id!==key||trace.run_id!==requestedRunId||
     !['running','stopped'].includes(trace.state)||Object.hasOwn(trace,'error')||
     Object.hasOwn(trace,'not_triggered')&&trace.not_triggered!==false||trace.blueprint_inputs!==null||
     JSON.stringify(trace.config)!==JSON.stringify(config))return null;
  const running=trace.state==='running',time=rowInstant(trace.timestamp);
  if(!time||time.start!==listed.start||time.start>baseWall*1000||
     running&&(time.finish!==null||trace.script_execution!==null||listed.state!=='running')||
     !running&&(time.finish===null||time.finish>baseWall*1000||listed.state==='stopped'&&listed.finish!==time.finish))return null;
  expiresWall=baseWall+(running?4000:15000);expiresMono=baseMono+(running?4000:15000);
  if(!current())return null;
  const proof=sequentialTrace(config,trace,graph.rule,time.start,time.finish??baseWall*1000);
  if(!proof||!current())return null;
  // Numeric sensor qualification is historical only. Existing read-time
  // waiting/current paths retain their state-trigger-only scope.
  if(running&&proof.input.numeric===true)return null;
  if(running){
   if(Object.hasOwn(config,'mode')&&config.mode!=='single')return null;
   // At-read cross-check against the same actor's actual State sample at
   // trace receipt (owner's existing State feed; not another HA query).
   const sample=jsonSnapshot(rawRuleState,{nodes:512,chars:16000,depth:8}),attrs=sample?.attributes,
     last=instant(attrs?.last_triggered),enabled=instant(sample?.last_changed),updated=instant(sample?.last_updated);
   if(!strictState(sample,entity)||sample.state!=='on'||attrs.id!==key||attrs.mode!=='single'||attrs.current!==1||
      sample.context?.id!==trace.context.id||enabled===null||last===null||updated===null||
      !(enabled<proof.input.event&&time.start<=last&&last<=updated&&updated<=baseWall*1000)||
      baseWall*1000-time.start>15000000)return null;
  }
  const last=proof.reached.at(-1),started=trace.timestamp.start;
  // Only finished historical trace may use the existing showRun(false,...)
  // adapter shape. Running/blocked/timeout stay separately labelled at-read
  // facts; never pass them into showRun(true), current paths or overview.
  const historical=proof.outcome==='historical-finished'&&last?{input:proof.input.entity,rule:entity,
   action_path:last.path,started,...(last.resolved_targets?{resolved_targets:last.resolved_targets}:{})}:null;
  if(!current())return null;
  const snapshot=freeze({status:proof.outcome,anchor,rule:entity,started,reached:proof.reached,
   conditions:proof.conditionGroups,choices:proof.choices,rendererHistorical:historical,
   ...(proof.terminal?.waiting?{waitingAtRead:{path:proof.terminal.path,kind:proof.terminal.kind}}:{}),
   expiresAtMono:expiresMono});
  const path=running&&own(publication,'completeRoster')===true?waitingPath(graph.rule,config,proof):null;
  return Object.freeze({...snapshot,current,waitingPathAtRead:()=>path&&current()?path:null});
 }catch{return null;}
}

// A separate *finished-run / current HA State* relation, never an executing
// script, physical actuator proof, native passive-timer identity or trace
// countdown. This optional adapter owns no transport, timer or renderer.
// The selected owner must supply readCurrentEffect from its already resident
// registry/State feed, under the exact existing selected facts+trace lifetime.
// No other consumer can ask it for arbitrary targets; the sole frozen request
// below is derived from the verified selected trace. Each current sample is a
// frozen local envelope with that same request, one sticky owner leaseCurrent() and a sample-bound current()
// (exact captured registry/State identities before/after copying), plus saved registry + State JSON for the rule/timer/output.
// Missing callback or incomplete/ambiguous evidence is neutral.
function liveFrozenJSON(value){
 const seen=new Set(),pending=[value];let n=0;
 while(pending.length){
  const v=pending.pop();if(++n>6000)return false;
  if(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))continue;
  if(!record(v)&&!Array.isArray(v)||!Object.isFrozen(v)||seen.has(v))return false;
  seen.add(v);
  for(const key of Reflect.ownKeys(v)){
   if(Array.isArray(v)&&key==='length')continue;
   if(typeof key!=='string')return false;
   const child=own(v,key);if(child===undefined)return false;pending.push(child);
  }
 }
 return true;
}
function liveRegistry(row,entity,tag,zoneTags,domain){
 if(!record(row)||row.entity_id!==entity||!is(runId,row.id)||!text(row.unique_id,192)||!row.unique_id.trim()||/[\x00-\x1f\x7f]/.test(row.unique_id)||
    !is(/^[a-z0-9_]{1,48}$/,row.platform)||row.hidden_by!==null||row.disabled_by!==null||
    'entity_category' in row&&row.entity_category!==null||
    !list(row.labels,2048)||row.labels.some(v=>!text(v,256))||new Set(row.labels).size!==row.labels.length||
    row.labels.includes('habitus_zone')||!row.labels.includes(tag)||
    row.labels.filter(v=>zoneTags.has(v)).length!==1)return null;
 if(domain==='timer'?row.platform!=='timer':['group','template','mqtt_template','switch_as_x','universal','light_group','switch_group'].includes(row.platform))return null;
 return [row.id,row.platform,row.unique_id,sorted(row.labels)];
}
const liveContext=(state,context)=>record(state?.context)&&Object.keys(state.context).length===3&&
 state.context.id===context.id&&state.context.parent_id===context.parent_id&&state.context.user_id===null;
const liveMillis=(time)=>Math.floor(time/1000); // stock frontend State ISO milliseconds; no inferred sub-ms ordering
function liveDuration(value){
 const m=typeof value==='string'&&value.match(/^(0|[1-9]\d{0,3}):([0-5]\d):([0-5]\d)$/);
 return m?Number(m[1])*3600+Number(m[2])*60+Number(m[3]):null;
}
function liveDirectService(row,domain,service){
 if(!record(row)||!oneOf(row,'action','service')||!keysOnly(row,['action','service','target','data','alias','enabled'])||
    ('enabled' in row&&row.enabled!==true)||!record(row.target)||Object.keys(row.target).length!==1||
    !Object.hasOwn(row.target,'entity_id')||!is(new RegExp('^'+domain+'\\.[a-z0-9_]{1,128}$'),row.target.entity_id)||
    (row.action??row.service)!==domain+'.'+service||'data' in row&&(!record(row.data)||Object.keys(row.data).length))return null;
 return row.target.entity_id;
}
export function projectDirectStockBrainLiveEffect(publication,anchor,entity,facts,requestedRunId,selectedCurrent,readCurrentPublication,readCurrentEffect,clock=defaultClock){
 return projectDirectStockBrainEffect(publication,anchor,entity,facts,requestedRunId,selectedCurrent,readCurrentPublication,readCurrentEffect,clock,null);
}
// A separate finite overview policy. The old selected entry remains
// same-zone only, and the overview can claim no pair without a historical
// reached literal output and the owner-bound current State receipt.
export function projectDirectStockBrainOverviewEffect(publication,anchor,entity,facts,requestedRunId,selectedCurrent,readCurrentPublication,readCurrentEffect,pair,clock=defaultClock){
 try{
  if(!record(pair)||!Object.isFrozen(pair)||Reflect.ownKeys(pair).length!==5||
     own(pair,'kind')!=='historical'||own(pair,'from')!==anchor||own(pair,'rule')!==entity||
     !is(binary,own(pair,'to'))||pair.to===anchor||typeof own(pair,'step')!=='string')return null;
  return projectDirectStockBrainEffect(publication,anchor,entity,facts,requestedRunId,selectedCurrent,readCurrentPublication,readCurrentEffect,clock,pair);
 }catch{return null;}
}
function projectDirectStockBrainEffect(publication,anchor,entity,facts,requestedRunId,selectedCurrent,readCurrentPublication,readCurrentEffect,clock,overview){
 let retired=false,checking=false,snapshot,stamp=null,ownerCurrent=null,request=null,expiresWall=0,expiresMono=0,lastWall,lastMono;
 try{
  if(typeof readCurrentEffect!=='function'||typeof clock!=='function'||own(publication,'completeRoster')!==true)return null;
  const traceRead=own(facts,'traceRead'),traceCurrent=own(traceRead,'current'),factsCurrent=own(facts,'current'),
    publicationCurrent=own(publication,'current'),configEnvelope=own(facts,'automationConfig'),configBody=own(configEnvelope,'config'),
    rawTrace=own(traceRead,'trace'),rawRule=own(traceRead,'ruleState'),rawList=own(facts,'traceList'),
    baseWall=own(traceRead,'receivedWall'),baseMono=own(traceRead,'receivedMono');
  // The actual owner freezes the bounded JSON in its selected read. Reject
  // mutable raw trace/config/list even if a generic callback still says true.
  if(!Object.isFrozen(traceRead)||!Object.isFrozen(configEnvelope)||
     ![rawTrace,rawRule,rawList,configBody].every(liveFrozenJSON))return null;
  const exact=()=>own(facts,'traceRead')===traceRead&&own(traceRead,'current')===traceCurrent&&
    own(facts,'current')===factsCurrent&&own(publication,'current')===publicationCurrent&&
    own(facts,'automationConfig')===configEnvelope&&own(configEnvelope,'config')===configBody&&
    own(traceRead,'trace')===rawTrace&&own(traceRead,'ruleState')===rawRule&&own(facts,'traceList')===rawList;
  snapshot=projectDirectStockBrainTrace(publication,anchor,entity,facts,requestedRunId,selectedCurrent,readCurrentPublication,clock);
  if(!snapshot||snapshot.status!=='historical-finished'||!snapshot.rendererHistorical||!snapshot.current()||!exact())return null;
  const trace=jsonSnapshot(rawTrace),config=jsonSnapshot(configBody),context=trace.context,
    finish=instant(trace.timestamp.finish),start=instant(trace.timestamp.start),triggerAt=instant(trace.trace?.['trigger/0']?.[0]?.changed_variables?.trigger?.to_state?.last_changed),
    input=snapshot.rendererHistorical.input,key=own(own(facts,'registry'),'unique_id'),
    actions=oneOf(config,'actions','action')?(config.actions??config.action):null,
    triggers=oneOf(config,'triggers','trigger')?(config.triggers??config.trigger):null;
  // First finite slice: one literal state trigger, one sequential timer start
  // and one literal output turn_on; optionally exactly one completed wait.
  // Choose/parallel/other actions remain configured/historical only.
  if(config.mode!=='single'||!list(triggers,1)||triggers.length!==1||(triggers[0].trigger??triggers[0].platform)!=='state'||
     !list(actions,3)||actions.length<2||
     !record(context)||Object.keys(context).length!==3||!is(id,context.id)||!is(id,context.parent_id)||context.user_id!==null||
     finish===null||start===null||triggerAt===null||triggerAt>start||baseWall*1000-finish>=15000000||
     snapshot.choices.length!==0||snapshot.reached.length!==actions.length)return null;
  const ti=actions.length-2,oi=ti+1,timerPath='action/'+ti,outputPath='action/'+oi;
  if(ti===1){
   const wait=snapshot.reached[0];
   if(wait.path!=='action/0'||!['wait-reached','delay-reached'].includes(wait.kind)||wait.completedAtRead!==true||wait.timeoutAtRead===true)return null;
  }
  const timer=liveDirectService(actions[ti],'timer','start'),output=liveDirectService(actions[oi],'light','turn_on')??
    liveDirectService(actions[oi],'switch','turn_on');
  if(!timer||!output||snapshot.reached[ti].path!==timerPath||snapshot.reached[ti].kind!=='service-reached'||
     snapshot.reached[oi].path!==outputPath||snapshot.reached[oi].kind!=='service-reached'||
     JSON.stringify(snapshot.reached[oi].resolved_targets)!==JSON.stringify([output]))return null;
  const timerRow=trace.trace?.[timerPath]?.[0],outputRow=trace.trace?.[outputPath]?.[0],
    timerAt=instant(timerRow?.timestamp),outputAt=instant(outputRow?.timestamp);
  if(timerAt===null||outputAt===null||timerAt>outputAt||outputAt>finish||
     !record(timerRow?.result?.params?.service_data)||Object.keys(timerRow.result.params.service_data).length||
     !record(outputRow?.result?.params?.service_data)||Object.keys(outputRow.result.params.service_data).length)return null;
  if(overview&&overview.step!==outputPath)return null;
  const outputAnchor=overview?overview.to:anchor;
  request=Object.freeze({anchor,entity,runId:requestedRunId,publicationCurrent,factsCurrent,traceCurrent,timer,output,...(overview?{outputAnchor}:{})});
  const time=()=>{
   const t=clock();
   if(!t||!Number.isFinite(t.wall)||!Number.isFinite(t.mono)||t.wall<baseWall||t.mono<baseMono||
      lastWall!==undefined&&(t.wall<lastWall||t.mono<lastMono))return null;
   lastWall=t.wall;lastMono=t.mono;return t;
  };
  const ruleMark=state=>{
   if(!strictState(state,entity)||state.state!=='on'||!liveContext(state,context))return null;
   const a=state.attributes,last=instant(a.last_triggered),enabled=instant(state.last_changed),updated=instant(state.last_updated);
   if(a.id!==key||a.mode!=='single'||a.current!==0||last===null||enabled===null||updated===null||
      liveMillis(enabled)>=liveMillis(triggerAt)||liveMillis(last)<liveMillis(start)||liveMillis(last)>liveMillis(timerAt)||
      liveMillis(updated)<liveMillis(outputAt)||liveMillis(updated)>baseWall)return null;
   return [last,enabled,updated];
  };
  const atReadRule=ruleMark(jsonSnapshot(rawRule,{nodes:512,chars:16000,depth:8}));if(!atReadRule)return null;
  const scope=()=>{
   const fresh=readCurrentPublication(),zones=own(fresh,'zones');
   if(!Object.isFrozen(fresh)||own(fresh,'status')!=='current'||own(fresh,'completeRoster')!==true||
      own(fresh,'current')!==publicationCurrent||!list(zones,128)||!Object.isFrozen(zones))return null;
   const zoneTags=new Set(),anchors=new Set(),wanted=new Map([[entity,'on'],[timer,'active'],[output,'on']]),
     matched=new Map();if(input!==anchor)wanted.set(input,null);
   let tag=null,outputTag=null,total=0;
   for(const zone of zones){
    const zid=own(zone,'id'),ztag=own(zone,'tag'),rows=own(zone,'members');
    if(!Object.isFrozen(zone)||!is(binary,zid)||anchors.has(zid)||!text(ztag,256)||zoneTags.has(ztag)||
       !list(rows,2048)||!Object.isFrozen(rows)||(total+=rows.length)>2048)return null;
    anchors.add(zid);zoneTags.add(ztag);if(zid===anchor)tag=ztag;if(zid===outputAnchor)outputTag=ztag;
    for(const row of rows){
     const key=own(row,'id');if(!wanted.has(key))continue;
     // The selected entry is still same-zone only. The overview's one
     // literal output may be uniquely admitted in the exact other zone.
     if(matched.has(key)||zid!==(key===output?outputAnchor:anchor)||!Object.isFrozen(row)||wanted.get(key)!==null&&own(row,'state')!==wanted.get(key))return null;
     matched.set(key,row);
    }
   }
   return tag&&outputTag&&matched.size===wanted.size?{tag,outputTag,zoneTags}:null;
  };
  const sample=(t)=>{
   const roster=scope();if(!roster||!exact()||!snapshot.current())return null;
   const local=readCurrentEffect(request),keys=['request','leaseCurrent','current','ruleState','timerRegistry','timerState','outputRegistry','outputState'];
   if(!record(local)||!Object.isFrozen(local)||Reflect.ownKeys(local).length!==keys.length||
      keys.some(k=>own(local,k)===undefined)||own(local,'request')!==request||typeof own(local,'current')!=='function')return null;
   const a=own(local,'leaseCurrent'),b=own(local,'current');
   if(typeof a!=='function'||ownerCurrent!==null&&a!==ownerCurrent||
      a.call(local)!==true||b.call(local)!==true||!keys.slice(3).every(k=>liveFrozenJSON(own(local,k))))return null;
   const copy=k=>jsonSnapshot(own(local,k),{nodes:512,chars:16000,depth:8}),
     r=copy('ruleState'),tr=copy('timerRegistry'),ts=copy('timerState'),or=copy('outputRegistry'),os=copy('outputState');
   const rm=ruleMark(r),tm=liveRegistry(tr,timer,roster.tag,roster.zoneTags,'timer'),
     om=liveRegistry(or,output,roster.outputTag,roster.zoneTags,output.split('.')[0]);
   if(!rm||JSON.stringify(rm)!==JSON.stringify(atReadRule)||!tm||!om||tm[0]===om[0]||
      !strictState(ts,timer)||ts.state!=='active'||!liveContext(ts,context)||
      !strictState(os,output)||os.state!=='on'||!liveContext(os,context))return null;
   const ta=ts.attributes,oa=os.attributes,tc=instant(ts.last_changed),tu=instant(ts.last_updated),
     oc=instant(os.last_changed),ou=instant(os.last_updated),until=instant(ta.finishes_at),
     duration=liveDuration(ta.duration),remaining=liveDuration(ta.remaining);
   if([tc,tu,oc,ou,until,duration,remaining].some(v=>v===null)||!duration||duration!==remaining||
      ta.last_transition!=='started'||'restore' in ta&&ta.restore!==false||
      ['entity_id','entity_ids','group','is_group','group_members'].some(k=>k in ta||k in oa)||
      tc!==tu||oc!==ou||liveMillis(tc)<liveMillis(timerAt)||liveMillis(tu)>liveMillis(outputAt)||
      liveMillis(oc)<liveMillis(outputAt)||liveMillis(ou)>liveMillis(finish)||
      until!==Math.floor(tc/1000000)*1000000+duration*1000000||until<=t.wall*1000)return null;
   // Same State context is a relation, not evidence of physical change:
   // Home Assistant may retain a context on an unchanged State report.
   // Preserve the exact observed transition/update markers, no extensions.
   const after=scope();
   if(!after||after.tag!==roster.tag||after.outputTag!==roster.outputTag||JSON.stringify(sorted(after.zoneTags))!==JSON.stringify(sorted(roster.zoneTags))||
      !exact()||!snapshot.current()||a.call(local)!==true||b.call(local)!==true)return null;
   ownerCurrent=a;
   return {still:()=>a.call(local)===true&&b.call(local)===true,until:until/1000,mark:JSON.stringify([rm,tm,om,tc,tu,oc,ou,until,duration])};
  };
  const initial=time();if(!initial)return null;
  const first=sample(initial);if(!first)return null;
  stamp=first.mark;expiresWall=Math.min(first.until,finish/1000+15000,baseWall+15000);
  expiresMono=Math.min(snapshot.expiresAtMono,baseMono+Math.max(0,expiresWall-baseWall));
  const current=()=>{
   if(retired)return false;if(checking){retired=true;return false;}checking=true;
   try{
    const before=time();
    if(before&&before.wall<expiresWall&&before.mono<expiresMono&&exact()&&snapshot.current()){
     const next=sample(before),after=time();
     if(next&&next.mark===stamp&&after&&after.wall<expiresWall&&after.mono<expiresMono&&exact()&&snapshot.current()&&next.still()&&!retired)return true;
    }
   }catch{}
   finally{checking=false;}
   retired=true;return false;
  };
  if(!first.still()||!current())return null;
  if(overview){
   const pair=Object.freeze({...overview,kind:'current'});
   return Object.freeze({status:'finished-run-current-states',anchor,rule:entity,expiresAtMono:expiresMono,
    current,currentPair:()=>current()?pair:null});
  }
  // These are exact existing semantic edge IDs, not native active-path
  // records. No waiting/condition actuator or generic rule->target shortcut.
  const pairs=freeze([[input,entity],[entity,'branch:'+timerPath],['branch:'+timerPath,timer],
    [entity,'branch:'+outputPath],['branch:'+outputPath,output]]);
  return Object.freeze({status:'finished-run-current-states',anchor,rule:entity,expiresAtMono:expiresMono,
    current,currentPairs:()=>current()?pairs:null});
 }catch{return null;}
}
