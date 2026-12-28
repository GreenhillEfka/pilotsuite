'use strict';
// Exact configured wait graph producer and drawable-path fragment, not a
// browser, physical visibility, active action, or HA authority claim.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const RULE='automation.chain_fixture',TRIGGER='binary_sensor.chain_fixture',TIMER='timer.chain_fixture',OUTPUT='light.chain_fixture';
const STEPS=['branch:action/0','branch:action/1','branch:action/2'],ASSOC=['condition:global',RULE];
const NON_ASSOC=[[TRIGGER,RULE],[RULE,STEPS[0]],[RULE,STEPS[1]],[RULE,STEPS[2]],[STEPS[1],TIMER],[STEPS[2],OUTPUT]];
const EXPECTED=[...NON_ASSOC,ASSOC];
const pairKey=pair=>{assert(Array.isArray(pair)&&pair.length===2&&pair.every(s=>typeof s==='string'));return JSON.stringify(pair);};
function exactPairs(actual,expected){assert(Array.isArray(actual));const keys=actual.map(pairKey);assert.equal(new Set(keys).size,keys.length,'duplicate logical pair');assert.deepEqual(keys.sort(),expected.map(pairKey).sort());}
function exactLogical(links,configuration){
 exactPairs(links,EXPECTED);exactPairs(configuration,[ASSOC]);
 const association=new Set(configuration.map(pairKey));exactPairs(links.filter(pair=>!association.has(pairKey(pair))),NON_ASSOC);
}
function drawableSubset(rows){
 assert(Array.isArray(rows));const allowed=new Map(EXPECTED.map(pair=>[pairKey(pair),pairKey(pair)===pairKey(ASSOC)?'brain-rule-association':'brain-configured-edge']));
 const seen=new Set();for(const row of rows){
   assert(Array.isArray(row)&&row.length===4);const [a,b,kind,d]=row,key=pairKey([a,b]);assert(!seen.has(key)&&allowed.has(key)&&allowed.get(key)===kind&&typeof d==='string'&&d.trim().length>0,'only distinct nonempty known configured drawable paths');seen.add(key);
 }
}
function section(s,start,end){const a=s.indexOf(start),b=s.indexOf(end,a+start.length);assert(a>=0&&b>a);return s.slice(a,b);}
function extractGraph(s,embedded){
 const pure=section(s,'export function brainRuleDetailBinding(','export function brainConfiguredTriggerComparisons(').replaceAll('export function ','function ');
 const actual=section(s,'  const source=(row,rule)=>','  const completeZoneGraph=');
 return new Function('rule','scopeEmbedded',pure+
   'const zone={key:"binary_sensor.anchor"},clean=[],memberName=id=>id,virtual={},receipt=null,selected=rule,stepPage=0,stepPageSize=8,inlineRuleParameters=[],embedded=scopeEmbedded,passiveConfiguredAssociations=true,onRuleHelper=null;'+
   actual+';return graph([rule],true,[],[]);')(rule(),embedded);
}
function rule(){return {entity:RULE,name:'Chain Fixture',sources:[{kind:'state',entity:TRIGGER}],targets:[TIMER,OUTPUT],timer_targets:[TIMER],conditions:[{scope:'global',items:[{kind:'state',entities:['binary_sensor.wait_guard_fixture'],state:'on'}]}],steps:[
 {path:'action/0',targets:[],configured_operation:'wait_template',configured_timeout_ms:10000,configured_timeout_policy:'abort'},
 {path:'action/1',targets:[TIMER]},
 {path:'action/2',targets:[OUTPUT],configured_operation:'turn_on'}
]};}
function actualDraw(scene,built,collapse){
 const direction=section(scene,'function brainTraceDirection(','function brainPerspective(');
 const pairs=section(scene,'function brainEdgePairs(','class BrainScene');
 const body=section(scene,'    const byKey=!this.scope?.spatialOverview','    if(this.manualEdges?.length&&!this.scope?.spatialOverview)');
 const spheres=built.nodes.map((n,i)=>({button:{dataset:{brainKey:n.key}},x:i*90,y:i*50,r:8}));
 if(collapse){const find=k=>spheres.find(n=>n.button.dataset.brainKey===k);let a=find(RULE),b=find(STEPS[0]);b.x=a.x;b.y=a.y;}
 const svgObject=()=>({children:[],style:{},attrs:{},setAttribute(k,v){this.attrs[k]=v;},replaceChildren(){this.children=[];},append(...rows){this.children.push(...rows);}});
 const owner={scope:{spatialOverview:false},semanticGraph:{links:built.links,proof:{configuration:built.configurationLinks}},svg:{insertBefore(){}},layer:{}};
 new Function('spheres','svgObject',direction+pairs+body).call(owner,spheres,svgObject);
 return owner.graphEdges.children.map(n=>[n.attrs['data-brain-edge-from'],n.attrs['data-brain-edge-to'],n.attrs.class,n.attrs.d]);
}
for(const [surface,native,shared,embedded] of [
 ['Native','../../custom_components/pilotsuite_single_action/native_brain.js','../../custom_components/pilotsuite_single_action/shared_brain_scene.js',false],
 ['App','../pilotsuite/web/app-panel/brain-v7.js','../pilotsuite/web/app-panel/brain-scene-v5.js',true]
]){
 const read=filename=>fs.readFileSync(path.resolve(__dirname,filename),'utf8'),s=read(native),scene=read(shared),built=extractGraph(s,embedded);
 test(surface+' real configured graph has six non-association pairs plus exact separate global condition',()=>{
  exactLogical(built.links,built.configurationLinks);
  assert.equal(built.nodes.filter(n=>n.key===STEPS[0]).length,1);
  assert.equal(built.nodes.find(n=>n.key===STEPS[0]).pathLabel,'Aktion 1 · Konfiguriert: Warten bis Bedingung erfüllt · Zeitlimit: 10 s · Bei Zeitlimit: Abbrechen');
  assert.equal(built.nodes.filter(n=>n.key==='binary_sensor.wait_guard_fixture').length,0,'condition association not a causal input');
  const old=rows=>NON_ASSOC.every(([a,b])=>rows.some(row=>row[0]===a&&row[1]===b));
  for(const extra of [[STEPS[0],TIMER],[STEPS[0],OUTPUT],[STEPS[1],TIMER],['binary_sensor.foreign',RULE]]){
   const wrong=[...built.links,extra];assert(old(wrong),'old subset oracle admits invalid extra');assert.throws(()=>exactLogical(wrong,built.configurationLinks));
  }
  assert.throws(()=>exactLogical(built.links.slice(1),built.configurationLinks));
  assert.throws(()=>exactLogical(built.links,[...built.configurationLinks,[STEPS[0],OUTPUT]]));
 });
 test(surface+' actual draw fragment omits collapsed relation without dropping logical pair',()=>{
  const separated=actualDraw(scene,built,false);drawableSubset(separated);exactPairs(separated.map(r=>r.slice(0,2)),EXPECTED);
  const collapsed=actualDraw(scene,built,true);drawableSubset(collapsed);
  assert(collapsed.length<separated.length&&!collapsed.some(row=>row[0]===RULE&&row[1]===STEPS[0]));
  exactLogical(built.links,built.configurationLinks);
  for(const bad of [[STEPS[0],OUTPUT,'brain-configured-edge','M0 0 L2 2'],[TRIGGER,RULE,'brain-configured-edge',''],[TRIGGER,RULE,'brain-running-path','M0 0 L2 2'],['binary_sensor.foreign',RULE,'brain-configured-edge','M0 0 L2 2'],['binary_sensor.foreign',RULE,undefined,'M0 0 L2 2'],[TRIGGER,RULE,'brain-configured-edge','  ']]){
    assert.throws(()=>drawableSubset([bad]));
  }
  assert.throws(()=>drawableSubset([separated[0],separated[0]]));
 });
}
