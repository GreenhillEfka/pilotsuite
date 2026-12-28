'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
// Actual closed fixture witness source only, inert stand-in DOM and the
// exact Python producer AST. This is NOT a Browser or Core receipt.
const source=fs.readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
const slice=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert(i>=0&&j>i);return source.slice(i,j);};
const gate=new Function('require',slice('const editorExact=','function editorRegistryAnswer(')+slice('const zoneLabelSame=','function zoneLabelEntry(')+slice('const houseMixedOrderSpecs=','function houseSharedMode(')+';return {houseMixedOrderSeed,houseMixedOrderRegistry,houseMixedOrderHostWitness,houseMixedOrderWitness};')(require);
const producers=Object.fromEntries(['complete','partial'].map(mode=>[mode,JSON.parse(cp.execFileSync(process.env.PYTHON||'python',['-B',path.join(__dirname,'test_app_direct_house_order_fixture_source.py'),'--emit-receipt',mode],{encoding:'utf8'}))]));
const expected=Object.fromEntries(Object.entries(producers).map(([mode,p])=>[mode,gate.houseMixedOrderSeed(p,mode)]));assert(expected.complete&&expected.partial);
const rows=seed=>seed.members.map(row=>({entity_id:row.entity_id,id:row.registry_id,unique_id:row.unique_id,platform:row.platform,area_id:row.area_id,labels:[...row.labels],device_id:row.device_id,config_entry_id:row.config_entry_id,hidden_by:null,disabled_by:null,name:row.name}));
const owner=seed=>({host:{hass:{entities:Object.fromEntries(rows(seed).map(r=>[r.entity_id,r])),states:Object.fromEntries(seed.members.map(r=>[r.entity_id,{entity_id:r.entity_id,state:r.state,attributes:{friendly_name:r.name,device_class:r.device_class,unit_of_measurement:r.unit_of_measurement}}])),devices:{[seed.device.id]:{id:seed.device.id,name:seed.device.name,name_by_user:null,area_id:seed.area,disabled_by:null,entry_type:null,config_entries:[seed.device.config_entry_id]}}}}});
test('closed actual seed shapes preserve seven members and exact same two physical links in complete and partial mode',()=>{
 for(const seed of Object.values(expected)){
  assert(Object.isFrozen(seed)&&Object.isFrozen(seed.members));assert(gate.houseMixedOrderRegistry(rows(seed),seed));assert(gate.houseMixedOrderHostWitness(owner(seed),seed));
  for(const [i,delta] of [[2,{device_id:null}],[3,{device_id:'b'.repeat(32)}],[4,{device_id:seed.device.id}],[2,{config_entry_id:null}],[2,{hidden_by:'user'}],[2,{labels:[]}],[0,{area_id:null}],[2,{unique_id:'wrong'}]]){const r=rows(seed);Object.assign(r[i],delta);assert(!gate.houseMixedOrderRegistry(r,seed));}
  for(const r of [rows(seed).slice(1),[...rows(seed),rows(seed)[0]],[...rows(seed),{...rows(seed)[2],id:'b'.repeat(32),entity_id:'sensor.foreign'}]])assert(!gate.houseMixedOrderRegistry(r,seed));
  const p=producers[seed.mode];for(const d of [{...p.house_order,mode:'other'},{...p.house_order,device:{...p.house_order.device,identifier:['wrong','fixture']}},{...p.house_order,members:p.house_order.members.slice(1)},{...p.house_order,members:p.house_order.members.map((r,i)=>i===2?{...r,device_id:null}:r)}])assert.equal(gate.houseMixedOrderSeed({...p,house_order:d},seed.mode),null);
 }
});
test('host compact relationship, same current State and device names not synthesized or inferred',()=>{
 const s=expected.complete;
 for(const [i,delta] of [[2,{device_id:null}],[2,{labels:[]}],[2,{platform:'other'}],[2,{id:'b'.repeat(32)}],[4,{device_id:s.device.id}]]){const v=owner(s);Object.assign(v.host.hass.entities[s.members[i].entity_id],delta);assert(!gate.houseMixedOrderHostWitness(v,s));}
 for(const delta of [{disabled_by:'user'},{entry_type:'service'},{name:'foreign'},{id:'b'.repeat(32)},{config_entries:['foreign']}]){const v=owner(s);Object.assign(v.host.hass.devices[s.device.id],delta);assert(!gate.houseMixedOrderHostWitness(v,s));}
 const v=owner(s);delete v.host.hass.states[s.members[4].entity_id];assert(!gate.houseMixedOrderHostWitness(v,s));
 const inherited=owner(s);inherited.host.hass.entities=Object.create(inherited.host.hass.entities);assert(!gate.houseMixedOrderHostWitness(inherited,s));
});
// Minimal DOM with physical parent/child ownership and observable collapse.
// This models witness validation, not the actual product renderer or browser.
function dom(mode){
 const doc={hidden:false,defaultView:{location:{hash:'#ps-native-zones'},history:{state:{psNativeZone:{anchor:null,room:null}}},getComputedStyle:()=>({display:'block',visibility:'visible'})}};
 const listNodes=(node)=>node.children.flatMap(n=>[n,...listNodes(n)]);
 const tag=(n,t)=>n.tagName===t,attr=(n,k,v)=>n.getAttribute(k)===v;
 const lookup=(node,s)=>{
  const ns=listNodes(node);
  if(s===':scope > ul')return node.children.filter(n=>tag(n,'UL'));
  if(s===':scope > summary')return node.children.filter(n=>tag(n,'SUMMARY'));
  if(s===':scope > [data-ps-stock-zone-title="true"]')return node.children.filter(n=>attr(n,'data-ps-stock-zone-title','true'));
  if(s==='[data-ps-stock-house-overview="true"]')return ns.filter(n=>attr(n,'data-ps-stock-house-overview','true'));
  if(s==='[data-ps-stock-selected-mini="true"],.ps-stock-brain-renderer')return ns.filter(n=>attr(n,'data-ps-stock-selected-mini','true')||n.className==='ps-stock-brain-renderer');
  if(s==='button,a,input,select,textarea,img,video,iframe,ha-camera-stream')return ns.filter(n=>s.toUpperCase().split(',').includes(n.tagName));
  if(s==='li > details > code')return ns.filter(n=>tag(n,'CODE')&&tag(n.parentNode,'DETAILS')&&tag(n.parentNode.parentNode,'LI'));
  if(s==='[data-ps-stock-device-group="true"]')return ns.filter(n=>attr(n,'data-ps-stock-device-group','true'));
  throw Error('unmodeled selector '+s);
 };
 class N{
  constructor(tagName,textContent=''){this.tagName=tagName;this.textContent=textContent;this.ownerDocument=doc;this.children=[];this.parentNode=null;this.isConnected=true;this.open=false;this.attrs={};this.hidden=false;this.inert=false;}
  append(...nodes){for(const node of nodes){if(node.parentNode)node.parentNode.children=node.parentNode.children.filter(n=>n!==node);node.parentNode=this;this.children.push(node);}}
  set(k,v){this.attrs[k]=v;return this;}
  getAttribute(k){return this.attrs[k]??null;}
  getRootNode(){return doc;}
  querySelectorAll(s){return lookup(this,s);}
  querySelector(s){return this.querySelectorAll(s)[0]??null;}
  contains(n){return this===n||listNodes(this).includes(n);}
  closest(s){assert.equal(s,'#ps-native-workspace > section.panel.ps-stock-inventory');for(let n=this;n;n=n.parentNode)if(n.tagName==='SECTION')return n;return null;}
  getClientRects(){return [{width:12,height:10}];}
 }
 const section=new N('SECTION');doc.querySelectorAll=s=>{assert.equal(s,'#ps-native-workspace > section.panel.ps-stock-inventory');return [section];};
 const content=new N('DIV'),panel=new N('DIV').set('data-ps-stock-house-overview','true'),zone=new N('DETAILS'),summary=new N('SUMMARY'),list=new N('UL');
 section.append(content);content.append(panel,zone);zone.append(summary,list);summary.append(new N('SPAN','Direct Fixture Zone · Anwesend').set('data-ps-stock-zone-title','true'));zone.open=true;
 const liMap=new Map(),detailMap=new Map(),make=id=>{const li=new N('LI'),detail=new N('DETAILS');detail.append(new N('SUMMARY'),new N('P'),new N('DL'),new N('CODE',id));li.append(detail);if(id==='light.direct_fixture_light')li.append(new N('SPAN').set('data-ps-stock-light-state','true'));liMap.set(id,li);detailMap.set(id,detail);return li;};
 const l='light.direct_fixture_light',m='media_player.direct_fixture_order_media',c='climate.direct_fixture_order_climate',b='sensor.direct_fixture_order_battery',t='sensor.direct_fixture_order_temperature',cam='camera.direct_fixture_order_camera',ordinary='sensor.direct_fixture_temperature';
 list.append(make(l),make(m),make(c));let inner=null;
 if(mode==='complete'){const group=new N('LI').set('data-ps-stock-device-group','true');inner=new N('UL');group.append(new N('H4','A Messgerät'),inner);inner.append(make(b),make(t));list.append(group,make(cam),make(ordinary));}
 else list.append(make(b),make(cam),make(ordinary),make(t));
 return {doc,section,content,zone,summary,list,inner,liMap,detailMap,N,ids:{l,m,c,b,t,cam,ordinary}};
}
test('exact complete versus partial physical order, collapse/reopen stable, camera closed and no second parent',()=>{
 for(const mode of ['complete','partial']){const f=dom(mode),w=gate.houseMixedOrderWitness(f.summary,{mode});assert(w&&w.current(true));f.zone.open=false;assert(w.current(false));f.zone.open=true;assert(w.current(true));
  const card=f.detailMap.get(f.ids.cam);card.open=true;assert(!w.current(true));card.open=false;assert(w.current(true));
  const former=f.list.children[0];f.list.append(former);assert(!w.current(true));assert(!gate.houseMixedOrderWitness(f.summary,{mode}));
 }
});
test('group, exact physical parent, duplicate/mismatched camera or foreign/selected route cannot masquerade as proof',()=>{
 for(const mutate of [f=>f.inner.append(f.inner.children[0]),f=>f.list.children[3].children[0].textContent='foreign',f=>f.detailMap.get(f.ids.cam).append(new f.N('VIDEO')),f=>f.detailMap.get(f.ids.b).open=true,f=>f.doc.defaultView.history.state.psNativeZone.anchor='foreign',f=>f.content.append(new f.N('DIV').set('data-ps-stock-selected-mini','true')),f=>f.zone.append(new f.N('UL'))]){const f=dom('complete');mutate(f);assert.equal(gate.houseMixedOrderWitness(f.summary,{mode:'complete'}),null);}
 assert.equal(gate.houseMixedOrderWitness(dom('complete').summary,{mode:'partial'}),null);
 assert.equal(gate.houseMixedOrderWitness(dom('partial').summary,{mode:'complete'}),null);
 const f=dom('partial'),w=gate.houseMixedOrderWitness(f.summary,{mode:'partial'});assert(w);
 const detail=f.detailMap.get(f.ids.b),li=f.liMap.get(f.ids.b),copy=new f.N('DETAILS');copy.append(...[...detail.children]);li.children=[];li.append(copy);
 assert(!w.current(true),'equal-looking detached replacement not same physical DOM');
});
test('new supplemental receipt exact both widths and both modes, old House/M3 and trusted no-wire assertions preserved',()=>{
 const expr=source.match(/houseOrderTerminal=Object\.freeze\((\{width,mode:houseOrder\.mode,oneExistingOwner:true,sevenMembers:7,.*?\})\);/s)?.[1];assert(expr);
 for(const width of [320,1280])for(const mode of ['complete','partial'])assert.deepEqual(new Function('width','houseOrder','return '+expr+';')(width,{mode}),{width,mode,oneExistingOwner:true,sevenMembers:7,completeRoster:mode==='complete',actualPassiveRegistryPair:true,groupedPassive2:mode==='complete',exactOrder:true,distinctCardParents:true,cameraMounted:false,additionalRead:false,additionalService:false,stableSameDOM:true});
 assert(source.includes('houseTerminal=null,houseOrderTerminal=null,afterrunTerminal=null'));
 assert(source.includes("mainApp?(directStyxMenu?['--main-app','--direct-styx-menu']:(zoneBCrosslinks||zoneBOriginalRepeat)?['--main-app','--zone-b-journey']:miniMode?['--main-app','--brain-complete']:houseOverview?[...opt,'--house-overview']:opt):[]"));
 assert(source.includes('houseOrderRegistryAccepted||!houseMixedOrderRegistry(row.result,houseOrder)'));
 assert(source.includes('assert.deepEqual(traffic.frame,orderBaseline);assert(!readID&&!serviceID&&!contextID&&!denied.length&&proofNumber===1);'));
 assert(source.includes("console.log('M6_HOUSE_OVERVIEW_PROOF '+JSON.stringify(houseTerminal));console.log('STOCK_DIRECT_ZONE_ORDER_PROOF '+JSON.stringify(houseOrderTerminal))"));
 assert(source.includes("console.log('M3_BRAIN_PROOF '+JSON.stringify(brainTerminal))"));
 assert(source.includes('actual.house_order_unchanged===true&&actual.audit.services===0&&actual.audit.registry===0&&actual.brain_roster_unchanged&&actual.brain_states_unchanged'));
 // Exact fixture helper and real call order, with an inert model of the
 // mobile drawer intercepting overview content. No browser/HA runs here.
 const start=source.indexOf('async function closeHouseMobileDrawer('),end=source.indexOf('function houseMixedOrderWitness(',start);
 assert(start>=0&&end>start,'missing mobile-only House overview close helper');
 const closeDrawer=new Function('assert',source.slice(start,end)+';return closeHouseMobileDrawer;')(assert);
 const begin=source.indexOf("const exactSummary=section.locator('details > summary')");
 const stop=source.indexOf('const order=await exactSummary.evaluateHandle',begin),part=source.slice(begin,stop);
 assert(begin>=0&&stop>begin&&part.includes('if(width===320){')&&part.includes('await closeHouseMobileDrawer({appFrame:drawerFrame,menu,sidebar,summary:exactSummary,operate,current:async()=>{'));
 assert(part.indexOf('await closeHouseMobileDrawer(')<part.indexOf('await operate(exactSummary);')&&part.includes('appFrame===drawerFrame&&await currentOwner()&&await physical(drawerFrame)&&proofReady()'));
 assert(part.includes('await check();')&&part.includes('await owner.evaluate(houseMixedOrderHostWitness,houseOrder)')&&part.includes('assert.deepEqual(traffic.frame,orderBaseline);assert(!readID&&!serviceID&&!contextID&&!denied.length&&proofNumber===1);'));
 const fixture=(loss=null)=>{
  let open=true,steps=[],guards=0,disposed=0;
  const sidebarNode={},topbar={},doc={querySelector:s=>s==='aside#ps-sidebar'?sidebarNode:s==='.topbar'?topbar:null};
  const location={hash:'#ps-native-zones'},history={length:3,state:{psNativeZone:{anchor:null,room:null}}};
  let toggle={isConnected:true,ownerDocument:doc,parentElement:sidebarNode,classList:{contains:k=>k==='ps-menu-close'&&open}};
  let summaryNode={isConnected:true,ownerDocument:doc,parentElement:{open:false,querySelector:()=>summaryNode}};
  const make=pick=>({
   elementHandle:async()=>({node:pick(),dispose:async()=>{disposed++;}}),
   evaluate:async(fn,prior)=>new Function('document','node','arg','return ('+fn+')(node,arg)')(doc,pick(),prior?.node),
   count:async()=>1
  });
  const menu={...make(()=>toggle),getAttribute:async k=>k==='aria-expanded'?String(open):null,innerText:async()=>open?'Menü schließen':'Menü öffnen'};
  const summary=make(()=>summaryNode),sidebar={isVisible:async()=>open};
  const appFrame={evaluate:async fn=>new Function('location','history','return ('+fn+')()')(location,history)};
  const operate=async target=>{
   if(target===summary){assert(!open,'mobile drawer intercepts overview tap');steps.push('summary');return;}
   assert.equal(target,menu);assert(open);steps.push('close');open=false;toggle.parentElement=topbar;
   if(loss==='toggle')toggle={...toggle};
   if(loss==='summary')summaryNode={...summaryNode};
   if(loss==='route')history.length++;
  };
  const current=async()=>{guards++;assert(loss!=='owner-before'||guards!==1);assert(loss!=='owner-after'||guards!==2);};
  return {appFrame,menu,sidebar,summary,operate,current,state:()=>({steps,guards,disposed})};
 };
 return (async()=>{
  const obscured=fixture();await assert.rejects(obscured.operate(obscured.summary),/drawer intercepts overview tap/);
  const good=fixture();await closeDrawer(good);await good.operate(good.summary);
  assert.deepEqual(good.state(),{steps:['close','summary'],guards:2,disposed:2});
  for(const loss of ['owner-before','owner-after','toggle','summary','route']){
   const bad=fixture(loss);await assert.rejects(closeDrawer(bad));assert.deepEqual(bad.state().steps,loss==='owner-before'?[]:['close']);assert.equal(bad.state().disposed,2);
  }
 })();
});
