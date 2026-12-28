'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/native_brain.js'],['packaged App','../pilotsuite/web/app-panel/brain-v7.js']]){
 test(surface+' grouped page exposes exact directed configured roles in compact existing disclosure',async()=>{
  const source=fs.readFileSync(path.resolve(__dirname,file),'utf8'),start=source.indexOf('  function mountDenseControls('),end=source.indexOf('  function mountCompleteInventory(',start);assert(start>=0&&end>start);
  const {brainDenseCoverageProjection:project,brainDenseCoveragePage:page}=await import('data:text/javascript;base64,'+Buffer.from(source.replace(/^import .*?;\n/,'')).toString('base64'));
  const elem=(tag,classes,text='')=>({tag,classes,textContent:text,dataset:{},children:[],append(...children){this.children.push(...children);}});
  const nameStart=source.indexOf('  const inventoryName=id=>'),nameEnd=source.indexOf('\n',nameStart);
  assert(nameStart>=0&&nameEnd>nameStart);
  const noteStart=source.indexOf('function brainCoverageLinkSummary('),noteEnd=source.indexOf('// Exact already-proved output step',noteStart);assert(noteStart>=0&&noteEnd>noteStart);
  const mount=vm.runInNewContext(`(env,projection,mode,selectedPage)=>{const {elem,button,mapActions,instructions,indexTitle,index,mountPager,scopedNames,scopedStandaloneInventory,rules,memberName}=env;const BRAIN_COVERAGE_PRIMARY=24;${source.slice(noteStart,noteEnd)}${source.slice(nameStart,nameEnd)}${source.slice(start,end)}mountDenseControls(projection,mode,selectedPage);}`);
  const anchor='binary_sensor.office',ruleId='automation.fixture',sensor='sensor.fixture',helper='input_number.limit',light='light.fixture';
  const rules=[{entity:ruleId,name:'Regel',sources:[{kind:'state',entity:sensor}],targets:[light],incomplete:false,conditions:[{scope:'global',items:[{kind:'numeric_state',entities:[sensor],above:helper}]}]}];
  const coverage={sensorsIncomplete:false,deviceScopeIncomplete:false,topologyUnavailable:false},names=new Map([[sensor,'Gleich'],[light,'Gleich'],[helper,'Grenze']]);
  const inspect=(projection,mode,selectedPage,ruleRows=rules,scopedNames=names,scopedStandaloneInventory=new Map())=>{
   const mapActions=elem('div',''),calls=[];mount({elem,button:(parent,text)=>{const b=elem('button','',text);parent.append(b);return b;},mapActions,instructions:{},indexTitle:{},index:{},mountPager:(...args)=>{calls.push(args[0]);},scopedNames,scopedStandaloneInventory,rules:ruleRows,memberName:id=>id},projection,mode,selectedPage);
   return {note:mapActions.children.find(node=>Object.hasOwn(node.dataset,'brainCoverageLinks')),disclosure:mapActions.children.find(node=>Object.hasOwn(node.dataset,'brainCoverageRelationList')),calls};
  };
  const p=project({anchor,entities:[sensor,helper,light],rules,coverage});assert(p);assert.equal(p.links.length,3);assert.deepEqual(p.links.find(row=>row.from===sensor).roles,['trigger','condition']);assert.deepEqual(p.links.find(row=>row.from===helper).roles,['threshold']);
  const mode={group:'automations',page:0,relationPage:0},selected=page(p,mode.group,0,0),view=inspect(p,mode,selected);assert(view.note);assert.match(view.note.textContent,/^3 bekannte konfigurierte Verbindungen · Zeichnung nicht verfügbar · /);assert.equal(view.note.dataset.brainCoverageKnown,'3');assert.equal(view.note.dataset.brainCoverageOther,String(selected.knownOffPageIncidentLinkCount));
  assert(view.disclosure,'current configured edge roles have an accessible textual counterpart');assert.equal(view.disclosure.tag,'details');assert.notEqual(view.disclosure.open,true);assert.match(view.disclosure.children[0].textContent,/Konfigurierte Verbindungen dieses Ausschnitts · 3/);
  const rows=view.disclosure.children[1].children;assert.equal(rows.length,3);const byPair=(from,to)=>rows.find(row=>row.dataset.brainCoverageFrom===from&&row.dataset.brainCoverageTo===to);
  assert.deepEqual(byPair(sensor,ruleId).children.map(x=>x.textContent),['Gleich (sensor.fixture) → Regel','Auslöser · Bedingung']);
  assert.deepEqual(byPair(helper,ruleId).children.map(x=>x.textContent),['Grenze → Regel','Schwellenwert']);
  assert.deepEqual(byPair(ruleId,light).children.map(x=>x.textContent),['Regel → Gleich (light.fixture)','Ziel']);assert.deepEqual(view.calls,['coverage-entities','coverage-relations']);
  // A corroborated standalone scene uses the actual display-only name
  // closure for the existing configured relation, not the control roster.
  const scene='scene.fixture',sceneRules=[{...rules[0],targets:[light,scene]}];
  const sceneProjection=project({anchor,entities:[sensor,helper,light,scene],rules:sceneRules,coverage});
  const scenePage=page(sceneProjection,'automations',0,0),sceneView=inspect(sceneProjection,mode,scenePage,sceneRules,names,new Map([[scene,'Abendlicht']]));
  assert.deepEqual(sceneView.disclosure.children[1].children.find(row=>row.dataset.brainCoverageTo===scene).children.map(x=>x.textContent),['Regel → Abendlicht','Ziel']);
  assert(!names.has(scene),'original scoped name roster untouched');
  // One admitted device may be both the literal source and target; retain
  // each directed configured role without manufacturing another identity.
  const actualDevice='media_player.fixture',deviceRules=[{...rules[0],sources:[{kind:'state',entity:light},{kind:'state',entity:actualDevice}],conditions:[]}];
  delete deviceRules[0].conditions;
  const deviceProjection=project({anchor,entities:[light,actualDevice],rules:deviceRules,coverage});
  assert.deepEqual(deviceProjection.links.map(row=>[row.from,row.to,row.roles]),[[ruleId,light,['target']],[light,ruleId,['trigger']],[actualDevice,ruleId,['trigger']]]);
  const devicePage=page(deviceProjection,'automations',0,0),deviceView=inspect(deviceProjection,mode,devicePage,deviceRules,new Map([[light,'Leuchte'],[actualDevice,'Sonos']]));
  assert.equal(deviceView.disclosure.children[1].children.length,3);
  assert.deepEqual(deviceView.disclosure.children[1].children.map(row=>row.children[1].textContent),['Ziel','Auslöser','Auslöser']);
  const bad=[{...deviceRules[0],sources:[{kind:'numeric_state',entity:light}]}];
  const rejected=project({anchor,entities:[light],rules:bad,coverage});assert.equal(rejected.coverage.topology,'partial');assert.deepEqual(rejected.links,[]);
  const unknown=project({anchor,entities:[light],rules:[{...deviceRules[0],sources:[{kind:'state',entity:actualDevice}]}],coverage});
  assert.deepEqual(unknown.links.map(row=>[row.from,row.to]),[[ruleId,light]],'non-admitted endpoint remains absent');
  // More than 16 distinct context endpoints creates multiple relation pages.
  const ids=Array.from({length:20},(_,i)=>'sensor.context_'+i),many=[{entity:ruleId,name:'Regel',sources:ids.map(entity=>({kind:'state',entity})),targets:[],incomplete:false}];
  const q=project({anchor,entities:ids,rules:many,coverage});const first=page(q,'automations',0,0),second=page(q,'automations',0,1);assert(first&&second);assert(first.knownOffPageIncidentLinkCount>0);
  for(const [which,part] of [first,second].entries()){
   const shown=inspect(q,{group:'automations',page:0,relationPage:which},part,many,new Map()).disclosure.children[1].children;
   assert.deepEqual(shown.map(row=>[row.dataset.brainCoverageFrom,row.dataset.brainCoverageTo]),part.links.map(row=>[row.from,row.to]));assert(shown.length<=128);
  }
  // The actual projector admits a valid edge subset even when loaded rule
  // records include malformed rows. The presentation must not dereference
  // those rows or stringify arbitrary objects as names.
  const malformed=[...rules,null,{entity:'automation.malformed',name:{text:'not a name'}}];
  const partial=project({anchor,entities:[sensor,helper,light],rules:malformed,coverage});assert.equal(partial.coverage.topology,'partial');assert.deepEqual(partial.links,p.links);
  const partialPage=page(partial,'automations',0,0),mixedNames=new Map(names);mixedNames.set(helper,{text:'not a name'});
  const mixed=inspect(partial,mode,partialPage,malformed,mixedNames).disclosure.children[1].children;
  assert.equal(mixed.length,3);assert.deepEqual(mixed.map(row=>[row.dataset.brainCoverageFrom,row.dataset.brainCoverageTo]),partialPage.links.map(row=>[row.from,row.to]));
  assert.deepEqual(mixed.find(row=>row.dataset.brainCoverageFrom===helper).children.map(x=>x.textContent),[helper+' → Regel','Schwellenwert']);
  assert(mixed.every(row=>!row.children.some(child=>child.textContent.includes('[object Object]')||child.textContent.includes('automation.malformed'))));
  const absent=project({anchor,entities:[sensor],rules,coverage:{...coverage,topologyUnavailable:true}});assert.equal(inspect(absent,{group:'sensors',page:0,relationPage:0},page(absent,'sensors',0,0)).disclosure,undefined);assert.equal(inspect(p,{group:null,page:0,relationPage:0},null).disclosure,undefined);
 });
}
