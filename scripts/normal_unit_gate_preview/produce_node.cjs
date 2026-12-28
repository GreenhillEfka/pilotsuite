'use strict';
// Bounded Node receipt producer prototype. No CLI/normal gate activation.
// Qualified custody/actual toolchain/process isolation remain external.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{run}=require('node:test');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const need=v=>{if(!v)throw Error('HOLD_RECEIPT_INTEGRITY');};
const HEX=/^[a-f0-9]{64}$/,PATH=/^(?:pilotsuite\/tests\/[A-Za-z0-9_.-]+[.]test[.]cjs|scripts\/[A-Za-z0-9_.-]+[.]cjs)$/;
const integer=(n,max=1000000)=>Number.isSafeInteger(n)&&n>=1&&n<=max;
const text=(x,max=2048)=>typeof x==='string'&&x.length>0&&x.length<=max&&!/[\x00-\x1f\x7f]/.test(x);
// Same canonical JSON as Python verify_receipts (ensure_ascii=True). Stable
// identity is not a runner-local testId/parentId, nor a display name alone.
function canonical(x){
 if(typeof x==='string')return JSON.stringify(x).replace(/[^\x20-\x7e]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
 if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';
 if(x!==null&&typeof x==='object')return '{'+Object.keys(x).sort().map(k=>canonical(k)+':'+canonical(x[k])).join(',')+'}';
 need(x===null||typeof x==='boolean'||Number.isSafeInteger(x));return JSON.stringify(x);
}
const keyFor=x=>sha(canonical(x));
const equal=(a,b)=>canonical(a)===canonical(b);

class SourceScope{
 constructor(root,pins,origin){
  need(typeof root==='string'&&path.isAbsolute(root)&&fs.realpathSync(root)===root&&pins&&typeof pins==='object'&&!Array.isArray(pins)&&['current','archive'].includes(origin));
  this.root=root;this.origin=origin;this.pins=new Map(Object.entries(pins));this.observed=new Set();
  for(const [p,h] of this.pins)need(PATH.test(p)&&HEX.test(h));
 }
 verify(p){
  need(typeof p==='string'&&PATH.test(p)&&this.pins.has(p));
  const file=path.join(this.root,p);need(fs.realpathSync(file)===file);
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try{const st=fs.fstatSync(fd);need(st.isFile()&&st.nlink===1&&st.size<=16*1024*1024);
    const raw=fs.readFileSync(fd);need(raw.length===st.size&&sha(raw)===this.pins.get(p));this.observed.add(p);}
  finally{fs.closeSync(fd);}
  return file;
 }
 relative(file){
  need(typeof file==='string'&&path.isAbsolute(file)&&fs.realpathSync(file)===file);
  const rel=path.relative(this.root,file);need(PATH.test(rel)&&this.verify(rel)===file);return rel;
 }
 recheck(){for(const p of this.observed)this.verify(p);}
}

function pinsFor(manifest,source){
 const field=({legacy:'legacySha256',current:'currentSha256',archive:'archiveSha256'})[source];
 need(field&&Array.isArray(manifest?.rows));const pins=Object.create(null);
 for(const row of manifest.rows)if(row.kind==='node-test'&&row[field]!==null){
  need(PATH.test(row.path)&&HEX.test(row[field])&&!Object.hasOwn(pins,row.path));pins[row.path]=row[field];
 }
 return pins;
}

const COUNTS=['tests','failed','passed','cancelled','skipped','todo','topLevel','suites'];
const flags=d=>{
 const flag=x=>x===undefined||x===false?null:(x===true||typeof x==='string'&&x.length>0?x:need(false));
 const skip=flag(d.skip),todo=flag(d.todo);need(skip===null||todo===null);
 return {skip,todo};
};
function eventShape(d,scope){
 need(integer(d.testId)&&Number.isSafeInteger(d.parentId)&&d.parentId>=0&&Number.isSafeInteger(d.nesting)&&d.nesting>=0&&d.nesting<64&&text(d.name));
 const declared=scope.relative(d.file);need(integer(d.line)&&integer(d.column,8192));
 return {id:d.testId,parentId:d.parentId,nesting:d.nesting,name:d.name,declared,line:d.line,column:d.column};
}
function summary(d){
 need(typeof d.success==='boolean'&&d.counts&&typeof d.counts==='object');
 const counts={};for(const k of COUNTS){need(Number.isSafeInteger(d.counts[k])&&d.counts[k]>=0);counts[k]=d.counts[k];}
 need(counts.tests===counts.failed+counts.passed+counts.cancelled+counts.skipped+counts.todo);
 return {success:d.success,counts};
}
function outcome(node){
 need(node.start===1&&node.dequeue===1&&node.complete&&node.terminal);
 const c=node.complete,t=node.terminal;need(c.passed===(t.event==='test:pass')&&equal(c.flags,t.flags));
 const {skip,todo}=c.flags;
 if(skip!==null){need(c.passed);return 'skip';}
 if(todo!==null)return c.passed?'unexpected-success':'expected-failure';
 if(c.passed)return 'pass';
 // Unrecognised cancellation shape will fail the independently checked
 // runner summary count below; it cannot become a green receipt.
 if(['cancelledByParent','testAborted','testTimeoutFailure','testCouldNotBeStarted'].includes(t.failureType))return 'cancelled';
 return 'fail';
}

class EntryEvents{
 constructor(scope,entry){
  this.scope=scope;this.origin=scope.origin;this.root=scope.root;this.entry=entry;this.file=scope.verify(entry);this.nodes=new Map();this.order=[];this.entrySummary=null;this.totalSummary=null;
  this.wrapper={enqueue:0,dequeue:0,complete:0,passed:null};this.events=[];this.open=true;
 }
 record(type,fields={}){need(this.events.length<200000);this.events.push({event:type,...fields});}
 accept(event){
  need(this.open&&event&&typeof event.type==='string'&&event.data&&typeof event.data==='object');
  const {type,data:d}=event;
  const actual=d.entryFile===this.file;
  if(Object.hasOwn(d,'entryFile'))need(actual);
  if(type==='test:summary'){
   const s=summary(d);
   if(actual){need(!this.entrySummary);this.entrySummary=s;}
   else{need(!this.totalSummary);this.totalSummary=s;}
   this.record(type,{scope:actual?'entry':'wrapper',...s});return;
  }
  if(['test:stdout','test:stderr','test:diagnostic'].includes(type)){
   // Do not copy raw output; retain only a bounded hash of actual text
   // and the event category. It is never a successful test terminal.
   const message=d.message;need(typeof message==='string'&&message.length<=1024*1024);
   this.record(type,{scope:actual?'entry':'runner',messageSha256:sha(message)});return;
  }
  if(type==='test:plan'){need(Number.isSafeInteger(d.count)&&d.count>=0);this.record(type,{count:d.count});return;}
  need(['test:enqueue','test:dequeue','test:start','test:complete','test:pass','test:fail'].includes(type));
  if(!actual){
   // A process wrapper can falsely pass with no child test cases (e.g.
   // recursive node -e invocation). Never count wrapper as a method.
   need(d.name===this.file&&d.file===this.file&&d.nesting===0&&d.parentId===0&&integer(d.testId));
   if(type==='test:enqueue'){need(++this.wrapper.enqueue===1);}
   else if(type==='test:dequeue'){need(++this.wrapper.dequeue===1);}
   else if(type==='test:complete'){need(++this.wrapper.complete===1&&typeof d.details?.passed==='boolean');this.wrapper.passed=d.details.passed;}
   else need(false); // unexpected file-wrapper terminal: explicit HOLD
   this.record(type,{scope:'wrapper'});return;
  }
  const shape=eventShape(d,this.scope),id=shape.id;
  if(type==='test:enqueue'){
   need(!this.nodes.has(id)&&['test','suite'].includes(d.type));
   const node={shape,type:d.type,start:0,dequeue:0,complete:null,terminal:null,order:this.order.length};
   this.nodes.set(id,node);this.order.push(id);this.record(type,{scope:'entry',id,parentId:shape.parentId,sourceShapeSha256:keyFor(shape),type:node.type});return;
  }
  const n=this.nodes.get(id);need(n&&equal(n.shape,shape));
  if(type==='test:dequeue'){
   // Actual Node24 queued suites can report dequeue type=test after earlier
   // root work. Enqueue, complete and terminal must still agree on suite.
   need(++n.dequeue===1&&(d.type===n.type||n.type==='suite'&&d.type==='test'));
  }
  else if(type==='test:start'){need(++n.start===1);}
  else if(type==='test:complete'){
   need(!n.complete&&d.details?.type===n.type&&typeof d.details.passed==='boolean');
   n.complete={passed:d.details.passed,flags:flags(d)};
  }else{
   need(!n.terminal&&d.details?.type===n.type);
   const ft=d.details?.error?.failureType??null;need(ft===null||text(ft,128));
   n.terminal={event:type,flags:flags(d),failureType:ft};
  }
  this.record(type,{scope:'entry',id,sourceShapeSha256:keyFor(shape)});
 }
 finish(origin){
  need(this.open&&['current','archive'].includes(origin)&&origin===this.origin&&origin===this.scope.origin&&this.root===this.scope.root&&this.file===this.scope.verify(this.entry));this.open=false;
  need(this.entrySummary&&this.totalSummary&&equal(this.entrySummary,this.totalSummary)&&this.wrapper.enqueue===1&&this.wrapper.dequeue===1&&
       this.wrapper.complete===1&&this.wrapper.passed===this.entrySummary.success&&this.order.length>0);
  const ancestry=(node,seen=new Set())=>{
   need(node&&!seen.has(node.shape.id));seen.add(node.shape.id);
   if(node.shape.parentId===0){need(node.shape.nesting===0);return [node.shape.name];}
   const parent=this.nodes.get(node.shape.parentId);need(parent&&parent.order<node.order&&node.shape.nesting===parent.shape.nesting+1);
   return [...ancestry(parent,seen),node.shape.name];
  };
  const repeats=new Map(),cases=[],outcomes=[],counts={tests:0,failed:0,passed:0,cancelled:0,skipped:0,todo:0,topLevel:0,suites:0};
  for(const id of this.order){
   const n=this.nodes.get(id),names=ancestry(n),status=outcome(n);
   if(n.shape.nesting===0)counts.topLevel++;
   if(n.type==='suite'){
    counts.suites++;need(status==='pass'); // suite setup/skip/failure is never hidden
    this.record('suite-terminal',{id,outcome:status});continue;
   }
   counts.tests++;
   counts[status==='pass'?'passed':status==='skip'?'skipped':status==='cancelled'?'cancelled':
      ['expected-failure','unexpected-success'].includes(status)?'todo':'failed']++;
   const c={entry:this.entry,entrySha256:this.scope.pins.get(this.entry),declared:n.shape.declared,
    declaredSha256:this.scope.pins.get(n.shape.declared),identity:{names,line:n.shape.line,column:n.shape.column}};
   const base=keyFor(c),ordinal=(repeats.get(base)??0)+1;repeats.set(base,ordinal);c.identity.ordinal=ordinal;
   const key=keyFor(c);cases.push(c);outcomes.push({key,entrySha256:c.entrySha256,declaredSha256:c.declaredSha256,sourceOrigin:origin,started:1,finished:1,outcome:status,subtestFailures:0});
   this.record('actual-case-terminal',{id,key,outcome:status});
  }
  need(counts.tests>0&&equal(counts,this.entrySummary.counts)&&this.entrySummary.success===(counts.failed===0&&counts.cancelled===0));
  need(new Set(cases.map(keyFor)).size===cases.length);this.scope.recheck();
  const raw=Buffer.from(this.events.map(canonical).join('\n')+'\n');
  return {cases,outcomes,unattributedEvents:0,complete:true,counts,eventLog:raw,rawLogSha256:sha(raw),normalGateAuthorized:false,
    qualification:'PROTOTYPE_ONLY_UNQUALIFIED_RUNTIME'};
 }
}

function escapePattern(s){return s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}
function planSelection(entry,expected,assigned,excluded,heldExcluded){
 need(Array.isArray(expected)&&expected.length>0&&expected.every(c=>c.entry===entry&&c.identity?.names?.length));
 const by=new Map(expected.map(c=>[keyFor(c),c]));need(by.size===expected.length);
 for(const list of [assigned,excluded,heldExcluded])need(Array.isArray(list)&&new Set(list).size===list.length&&list.every(k=>by.has(k)));
 const wanted=new Set(assigned),omit=new Set([...excluded,...heldExcluded]);
 need(wanted.size>0&&omit.size===excluded.length+heldExcluded.length&&wanted.size+omit.size===by.size&&[...wanted].every(k=>!omit.has(k))&&
      equal(assigned,[...by.keys()].filter(k=>wanted.has(k))));
 const groups=new Map();
 for(const [k,c] of by){const name=c.identity.names[0];need(text(name));let keys=groups.get(name);if(!keys)groups.set(name,keys=[]);keys.push(k);}
 const tops=[];
 for(const [name,keys] of groups){
  if(keys.some(k=>wanted.has(k))){need(keys.every(k=>wanted.has(k)));tops.push(name);}
 }
 // Node name filtering may select an entire top-level subtree. Never
 // pretend an arbitrary nested path or equal-name occurrence is individually
 // selectable; fail closed if the actual events differ from the plan.
 return {wanted,patterns:wanted.size===by.size?undefined:tops.map(n=>new RegExp('^'+escapePattern(n)+'$'))};
}

let running=false;
async function executeEntry(scope,entry,{origin,expected=null,assigned=null,excluded=[],heldExcluded=[]}={}){
 need(!running&&!process.env.NODE_TEST_CONTEXT&&process.execArgv.length===0&&
      !process.env.NODE_OPTIONS&&!process.env.NODE_PATH&&['current','archive'].includes(origin)&&origin===scope.origin);
 need(entry.endsWith('.cjs'));const oldCwd=process.cwd();
 // This is a private prototype, not a way to invoke a product suite from
 // arbitrary test names. Explicit source pins and the caller's exact entry
 // are mandatory; current-directory custody must match the materialization.
 const ledger=new EntryEvents(scope,entry);
 let selection=null;
 if(expected!==null){
  for(const c of expected){need(scope.pins.get(c.entry)===c.entrySha256&&scope.pins.get(c.declared)===c.declaredSha256);scope.verify(c.declared);}
  selection=planSelection(entry,expected,assigned,excluded,heldExcluded);
 }else{
  need(assigned===null&&excluded.length===0&&heldExcluded.length===0);
  // Baseline unknown declaration locations: all supplied closed pins are
  // checked prior to starting the isolated entry (and observed files after).
  for(const p of scope.pins.keys())scope.verify(p);
 }
 let result;running=true;
 try{
  process.chdir(scope.root);
  const options={files:[ledger.file],concurrency:1,isolation:'process',execArgv:[]};
  if(selection?.patterns)options.testNamePatterns=selection.patterns;
  for await(const e of run(options))ledger.accept(e);
  result=ledger.finish(origin);
 }finally{process.chdir(oldCwd);running=false;}
 if(selection){
  // On the actual installed runner, nonselected root tests disappear from
  // events. They are separately enumerated by the reviewed baseline, never
  // emitted as outcomes. Unexpected events/skips cannot be re-labelled.
  const exp=expected.filter(c=>selection.wanted.has(keyFor(c)));
  need(equal(result.cases,exp)&&equal(result.outcomes.map(o=>o.key),assigned));
 }
 return {...result,excluded:[...excluded],heldExcluded:[...heldExcluded]};
}
module.exports={SourceScope,pinsFor,canonical,keyFor,EntryEvents,planSelection,executeEntry};
