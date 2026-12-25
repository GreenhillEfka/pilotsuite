'use strict';
// Extract the actual common renderer from both source surfaces. No browser,
// fake authority grant, native action or HA call: physical IO is separate.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
class Node extends EventTarget{
 constructor(tag,doc){super();this.tagName=tag.toUpperCase();this.ownerDocument=doc;this.children=[];this.parentNode=null;this.dataset={};this.attributes={};this.value='';this.disabled=false;this.hidden=false;this.open=false;this._text='';this.root=false;}
 get isConnected(){return this.root||!!this.parentNode?.isConnected;}
 set textContent(value){this._text=String(value);this.replaceChildren();}
 get textContent(){return this._text+this.children.map(n=>typeof n==='string'?n:n.textContent).join('');}
 append(...nodes){for(const node of nodes){if(typeof node!=='string'){node.remove();node.parentNode=this;}this.children.push(node);}}
 replaceChildren(...nodes){for(const node of this.children)if(typeof node!=='string')node.parentNode=null;this.children=[];this.append(...nodes);}
 remove(){if(this.parentNode){this.parentNode.children=this.parentNode.children.filter(n=>n!==this);this.parentNode=null;}}
 setAttribute(key,value){this.attributes[key]=String(value);}
 focus(){this.ownerDocument.activeElement=this;}
}
const walk=node=>[node,...node.children.filter(x=>typeof x!=='string').flatMap(walk)];
const marker=(root,key)=>walk(root).find(n=>Object.hasOwn(n.dataset,key));
const findRows=root=>walk(root).filter(n=>Object.hasOwn(n.dataset,'psAdminDiscoveryChoose'));
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const anchor='binary_sensor.office',cap={schema:'pilotsuite/admin-zone-discovery/1',anchor,page_size:50},rev='a'.repeat(64);
const row=(i,extra={})=>({entity:'light.fixture_'+String(i).padStart(3,'0'),name:'Fixture '+i,domain:'light',disposition:'suggested',reasons:['unique_area'],...extra});
const response=(rows,total=rows.length,next=null,revision=null)=>({admin_zone_discovery:{schema:cap.schema,anchor,status:'available',items:rows,total,next_offset:next,revision}});
(async()=>{
 for(const source of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
  const text=fs.readFileSync(path.resolve(__dirname,'..',source),'utf8'),start=text.indexOf('function mountPsAdminDiscovery('),end=text.indexOf('class PilotSuiteAction',start);
  assert(start>=0&&end>start,'missing actual discovery renderer');
  const tests=[];
  function fixture(capability=cap){
   let time=0,live=true,canChoose=true;const timers=new Map();let serial=0;
   const mount=Function('performance','setTimeout','clearTimeout',text.slice(start,end)+'\nreturn mountPsAdminDiscovery;')({now:()=>time},(fn,delay)=>{const id=++serial;timers.set(id,{fn,at:time+delay});return id;},id=>timers.delete(id));
   const doc={createElement:tag=>new Node(tag,doc)},host=new Node('main',doc);host.root=true;
   const reads=[],choices=[],pending=[];
   const controller=mount({host,anchor,capability,current:()=>live,canChoose:()=>canChoose,
      read:options=>{reads.push(options);return new Promise((resolve,reject)=>pending.push({resolve,reject}));},choose:r=>choices.push(r)});
   const details=marker(host,'psAdminDiscovery'),query=marker(host,'psAdminDiscoveryQuery'),search=marker(host,'psAdminDiscoverySearch'),next=marker(host,'psAdminDiscoveryNext'),status=marker(host,'psAdminDiscoveryStatus');
   const open=()=>{details.open=true;details.dispatchEvent(new Event('toggle'));};
   const close=()=>{details.open=false;details.dispatchEvent(new Event('toggle'));};
   const input=value=>{query.value=value;query.dispatchEvent(new Event('input'));};
   const click=button=>button.onclick?.();
   const advance=ms=>{time+=ms;for(const [id,t] of [...timers])if(t.at<=time){timers.delete(id);t.fn();}};
   return {host,controller,details,query,search,next,status,reads,choices,pending,open,close,input,click,advance,timers,setLive:v=>live=v,setCanChoose:v=>canChoose=v};
  }
  for(const invalid of [null,{}, {...cap,anchor:'binary_sensor.other'},{...cap,page_size:51},{...cap,extra:true}]){
   const f=fixture(invalid);assert.equal(f.controller,null);assert.equal(f.host.children.length,0);assert.equal(f.reads.length,0);
  }
  tests.push('capability exact and absent inert');
  let f=fixture();assert(f.controller&&f.details&&!f.details.open);assert.equal(f.reads.length,0);
  f.open();f.input('Fixture');assert.equal(f.reads.length,0);f.click(f.search);f.click(f.search);
  assert.deepEqual(f.reads,[{query:'Fixture',limit:50}]);assert(f.search.disabled);
  const items=Array.from({length:50},(_,i)=>row(i));f.pending.shift().resolve(response(items,51,50,rev));await flush();
  assert.equal(findRows(f.host).length,50);assert(!f.next.disabled);assert(!f.host.textContent.includes(rev));assert.equal(f.reads.length,1);
  const selected=findRows(f.host)[0];f.setCanChoose(false);f.controller.sync();f.click(selected);assert.equal(f.choices.length,0);
  f.setCanChoose(true);f.controller.sync();f.click(selected);assert.deepEqual(f.choices.map(r=>r.entity),[items[0].entity]);assert.equal(f.reads.length,1);
  f.click(f.next);f.click(f.next);f.click(selected);
  assert.deepEqual(f.reads[1],{query:'Fixture',limit:50,offset:50,revision:rev});assert.equal(f.reads.length,2);assert.equal(f.choices.length,1);assert.equal(findRows(f.host).length,0);
  f.pending.shift().resolve(response([row(50)],51));await flush();assert.equal(findRows(f.host).length,1);assert(f.next.disabled);f.click(f.next);assert.equal(f.reads.length,2);f.controller.dispose();assert.equal(f.timers.size,0);
  tests.push('explicit single-flight next consumes opaque token before await; choosing only callback, no read');
  f=fixture();f.open();f.input('old');f.click(f.search);f.input('new');f.click(f.search);assert.equal(f.reads.length,1);
  f.pending.shift().resolve(response([row(1)]));await flush();assert.equal(findRows(f.host).length,0);f.click(f.search);assert.deepEqual(f.reads[1],{query:'new',limit:50});
  f.close();f.open();f.pending.shift().resolve(response([row(2)]));await flush();assert.equal(findRows(f.host).length,0);assert.equal(f.reads.length,2);f.click(f.search);
  f.setLive(false);f.controller.sync();f.setLive(true);f.controller.sync();f.pending.shift().resolve(response([row(3)]));await flush();assert.equal(findRows(f.host).length,0);assert(f.search.disabled);f.click(f.search);assert.equal(f.reads.length,3);f.controller.dispose();
  tests.push('query/close/pending guards and sticky observed scope loss');
  f=fixture();f.open();f.click(f.search);f.pending.shift().resolve(response(items,51,50,rev));await flush();const expired=findRows(f.host)[0];f.advance(60001);
  assert.equal(findRows(f.host).length,0);assert(f.next.disabled);f.click(expired);f.click(f.next);assert.equal(f.reads.length,1);assert.equal(f.choices.length,0);
  f.click(f.search);assert.equal(f.reads.length,2);f.pending.shift().resolve(response([row(4)]));await flush();f.controller.dispose();assert.equal(f.timers.size,0);
  tests.push('bounded local expiry clears rows/token; deliberate fresh only');
  f=fixture();f.open();f.click(f.search);f.advance(60001);f.pending.shift().resolve(response([row(4)]));await flush();
  assert.equal(findRows(f.host).length,0);assert(!f.search.disabled);assert(!f.status.textContent.includes('werden geprüft'));f.controller.dispose();

  for(const bad of [
   {admin_zone_discovery:{...response([row(1)]).admin_zone_discovery,anchor:'binary_sensor.other'}},
   response([row(1),row(1)]),response([row(1,{domain:'switch'})]),response([row(1,{reasons:['invented']})]),
   response([row(1)],3,50,rev),response([row(1)],1,null,rev),response([row(1,{unexpected:'data'})]),response([row(1,{disposition:'suggested',reasons:['marked_for_review']})]),response([row(1,{disposition:'review',reasons:['diagnostic_class']})]),
   {...response([row(1)]),extra:true},
  ]){
   f=fixture();f.open();f.click(f.search);f.pending.shift().resolve(bad);await flush();
   assert.equal(findRows(f.host).length,0);assert(f.next.disabled);assert.equal(f.reads.length,1);assert(!f.host.textContent.includes(rev));f.controller.dispose();
  }
  tests.push('malformed response and unknown reason fail closed as whole page');
  const evidence={basis:'literal_configured_subset',zone_basis:'registry_assignment_or_unique_area_candidate',runtime_proven:false,complete:false,local:1,other:1,unresolved:true,roles:['trigger','target']};
  const rule=row(99,{entity:'automation.fixture',domain:'automation',disposition:'review',reasons:['configured_cross_zone'],configured_evidence:evidence});
  f=fixture();f.open();f.click(f.search);f.pending.shift().resolve(response([rule]));await flush();
  assert.equal(findRows(f.host).length,1);assert.match(f.host.textContent,/Konfigurierte Verweise/);
  assert.match(f.host.textContent,/Laufzeit nicht bestätigt/);f.controller.dispose();
  for(const invalid of [{...evidence,runtime_proven:true},{...evidence,complete:true},{...evidence,local:129},{...evidence,roles:['scene_member']},{...evidence,roles:['trigger','trigger']}]){
   f=fixture();f.open();f.click(f.search);f.pending.shift().resolve(response([{...rule,configured_evidence:invalid}]));await flush();assert.equal(findRows(f.host).length,0);f.controller.dispose();
  }
  f=fixture();f.open();f.click(f.search);f.pending.shift().resolve(response([row(1)]));await flush();assert(!f.host.textContent.includes('keine konfigurierten Verweise'));f.controller.dispose();
  tests.push('optional exact positive configured subset text only; absence not negative');
  const exactScene=row(101,{entity:'scene.fixture',domain:'scene',disposition:'review',reasons:['configured_local_reference'],configured_evidence:{...evidence,local:1,other:0,roles:['scene_member']}});
  f=fixture();f.open();f.click(f.search);f.pending.shift().resolve(response([exactScene]));await flush();assert.equal(findRows(f.host).length,1);assert.match(f.host.textContent,/Konfigurierte Verweise/);f.controller.dispose();
  const impossible={...rule,reasons:['configured_local_reference'],configured_evidence:{...evidence,local:1,other:0,roles:['trigger','condition','target']}};
  for(const invalid of [impossible,{...rule,reasons:['configured_local_reference']},{...rule,configured_evidence:{...evidence,raw_member:'sensor.hidden'}},{...rule,configured_evidence:{...evidence,local:-1}},{...rule,configured_evidence:{...evidence,local:1.5}}]){
    f=fixture();f.open();f.click(f.search);f.pending.shift().resolve(response([invalid]));await flush();assert.equal(findRows(f.host).length,0);f.controller.dispose();
  }
  tests.push('configured role count cannot exceed distinct admitted pairs; valid scene and malformed counts/reasons/fields');

  f=fixture();f.open();f.click(f.search);f.pending.shift().resolve(response([row(1,{disposition:'excluded',reasons:['marked_for_review']}),row(2,{disposition:'excluded',reasons:['diagnostic_class']})]));await flush();
  assert.equal(findRows(f.host).length,0);assert.match(f.host.textContent,/light.fixture_001/);assert.match(f.host.textContent,/light.fixture_002/);assert.equal(f.choices.length,0);f.controller.dispose();
  tests.push('excluded/delete/diagnostic rows visible read-only, no choice control');
  const memberStart=text.indexOf('  mountNativeZoneMembership('),memberEnd=text.indexOf('  mountNativeLabelAdministration(',memberStart),member=text.slice(memberStart,memberEnd);
  assert.match(member,/mountedView==='editor'&&this.dataset\?\.pilotAppShell!=='true'/);
  assert.match(member,/management.current\(anchor,'devices'\)===true\?mountPsAdminDiscovery/);
  assert.match(member,/current:\(\)=>viewCurrent\(\)&&this.nativeManagementLease===management/);
  assert.match(member,/read:options=>this.call\('workspace',\{anchor,admin_zone_discovery:options\}\),choose:select/);
  assert.match(member,/entity.value=row.entity;entity.dispatchEvent\(new Event\('input'\)\)/);
  assert.match(member,/const sync=\(\)=>\{discovery\?\.sync\(\)/);
  assert.match(member,/const dispose=\(\)=>\{discovery\?\.dispose\(\)/);
  assert(!text.slice(start,end).includes('subscribeMessage'));
  tests.push('existing exact Native Devices authorizer/selector/sync/dispose integration; no new network watch');



  console.log(source,tests);
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
