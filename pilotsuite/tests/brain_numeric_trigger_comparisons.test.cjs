'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/native_brain.js'],['App mirror','../pilotsuite/web/app-panel/brain-v7.js']]){
 const s=fs.readFileSync(path.resolve(__dirname,file),'utf8'),sensor='sensor.room_lux';
 const rule={sources:[{kind:'numeric_state',entity:sensor}],trigger_comparisons:[{index:0,entity:sensor,below:30},{index:2,entity:sensor,above:300},{index:3,entity:sensor,above:-2.125,below:30}]};
 function extract(){
  const a=s.indexOf('export function brainConfiguredTriggerComparisons('),b=s.indexOf('export function brainSelectedAnatomyMatches(',a);assert(a>=0&&b>a,'existing shared caption helper must project literal numeric triggers');
  const helper=new Function(s.slice(a,b).replaceAll('export function','function')+';return brainConfiguredTriggerComparisons;')();
  const c=s.indexOf("    const triggerRows=elem('ul','brain-condition-list');"),d=s.indexOf("    section.append(elem('h4','','Konfigurierte Auslöser'),",c);assert(c>=0&&d>c);
  const sourceGuards=['coverageSourceId','coverageTargetId','coverageTriggerSourceId'].map(name=>{const guard=s.match(new RegExp('^const '+name+'=.*?;$','m'));assert(guard,name);return guard[0];});
  const render=new Function('rule','elem','virtual','memberName','brainConfiguredTriggerComparisons', sourceGuards.join('\n')+'\n'+s.slice(c,d)+';return triggerRows;');
  return {helper,render};
 }
 test(surface+' distinct literal numeric trigger clauses and existing configured list, unchanged source node',()=>{
  const {helper,render}=extract(),rows=helper(rule);
  assert.deepEqual(rows,[{index:0,entity:sensor,caption:'Auslöser 1 · unter 30'},{index:2,entity:sensor,caption:'Auslöser 3 · über 300'},{index:3,entity:sensor,caption:'Auslöser 4 · über -2,125 · unter 30'}]);
  const elem=(tag,kind,text)=>({tag,kind,text,children:[],append(x){this.children.push(x);}});
  const list=render(rule,elem,{numeric_state:'Grenzwert'},id=>id===sensor?'Raumhelligkeit':id,helper);
  assert.deepEqual(list.children.map(row=>row.text),['Grenzwert · Raumhelligkeit','Grenzwert · Raumhelligkeit · Auslöser 1 · unter 30','Grenzwert · Raumhelligkeit · Auslöser 3 · über 300','Grenzwert · Raumhelligkeit · Auslöser 4 · über -2,125 · unter 30']);
  assert(list.children.every(row=>row.tag==='li'));assert.equal(rule.sources.length,1);
  assert.match(s,/const sources=\(rule.sources\?\?\[\]\).slice\(\);/);
 });
 test(surface+' configured state/helper trigger rows retain admitted identities without inventing virtual or unknown ones',()=>{
  const {helper,render}=extract();
  const elem=(tag,kind,text)=>({tag,kind,text,children:[],append(x){this.children.push(x);}});
  const names=new Map([['binary_sensor.occupied','Anwesenheit'],['input_boolean.presence','Anwesenheit-Helfer'],['input_number.threshold','Helligkeitsschwelle'],['input_select.room_mode','Raummodus'],['timer.linger','Nachlauf'],['light.room','Licht'],['switch.socket','Steckdose'],['media_player.sonos','Sonos']]);
  const sources=[...names.keys()].map((entity,i)=>({kind:i===2?'numeric_state':'state',entity}));
  const called=[];
  const model={sources:[...sources,{kind:'state',entity:'weather.unknown'},{kind:'numeric_state',entity:'light.room'},{kind:'state',entity:'input_boolean.INVALID'},{kind:'template',entity:'input_boolean.presence'},{kind:'time'}]};
  const list=render(model,elem,{state:'Zustand',numeric_state:'Grenzwert',template:'Vorlage',time:'Zeit'},id=>{called.push(id);return names.get(id)||id;},helper);
  assert.deepEqual(list.children.map(row=>row.text),['Zustand · Anwesenheit','Zustand · Anwesenheit-Helfer','Grenzwert · Helligkeitsschwelle','Zustand · Raummodus','Zustand · Nachlauf','Zustand · Licht','Zustand · Steckdose','Zustand · Sonos','Zustand','Grenzwert','Zustand','Vorlage','Zeit']);
  assert.deepEqual(called,[...names.keys()]);
  assert.equal(model.sources.length,13);
 });
 test(surface+' malformed, foreign, ambiguous and accessor comparison receipts stay neutral',()=>{
  const {helper}=extract(),base={index:0,entity:sensor,below:30};
  for(const rows of [null,[],[{...base,index:64}],[{...base,entity:'sensor.other'}],[{...base,entity:'input_number.threshold'}],
    [{...base,below:'input_number.threshold'}],[{...base,below:true}],[{...base,below:NaN}],[{...base,below:Infinity}],[{...base,below:1e13}],
    [{...base,above:31}],[{...base,alias:'private'}],[base,{...base,above:2}],[{index:0,entity:sensor}]]){
   assert.deepEqual(helper({...rule,trigger_comparisons:rows}),[]);
  }
  assert.deepEqual(helper({...rule,sources:[...rule.sources,...rule.sources]}),[]);
  assert.deepEqual(helper({...rule,sources:[{kind:'state',entity:sensor}]}),[]);
  const sourceAccessor=[];let sourceReads=0;Object.defineProperty(sourceAccessor,'0',{enumerable:true,get(){sourceReads++;return rule.sources[0];}});
  assert.deepEqual(helper({...rule,sources:sourceAccessor}),[]);assert.equal(sourceReads,0);
  let reads=0;const accessor={index:0,entity:sensor};Object.defineProperty(accessor,'below',{enumerable:true,get(){reads++;return 30;}});
  assert.deepEqual(helper({...rule,trigger_comparisons:[accessor]}),[]);assert.equal(reads,0);
  assert.deepEqual(helper({...rule,trigger_comparisons:[{...base,below:1e-7}]}),[{index:0,entity:sensor,caption:'Auslöser 1 · unter 1e-7'}]);
 });
}
