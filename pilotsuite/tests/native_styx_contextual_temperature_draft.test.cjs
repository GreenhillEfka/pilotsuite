'use strict';
// Exercise the actual existing Styx form method, not a second draft parser.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8');
const start=source.indexOf('  mountNativeStyxLocal('),end=source.indexOf('  showNativeStyx(',start);
assert(start>=0&&end>start);
class Node{
 constructor(tag){this.tag=tag;this.children=[];this.isConnected=true;this.hidden=false;this.style={};this.dataset={};this.value='';this.textContent='';}
 setAttribute(){}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 remove(){this.isConnected=false;}
 setCustomValidity(value){this.validity=value;}
 reportValidity(){return false;}
 focus(){this.focused=true;}
 setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end;}
}
const list=(node,tag)=>[...(node.tag===tag?[node]:[]),...node.children.flatMap(n=>list(n,tag))];
const Panel=vm.runInNewContext('class Panel{'+source.slice(start,end)+'};Panel',{document:{createElement:tag=>new Node(tag)}});
const placeholder='Wie ist die Temperatur in [Bereich]?';
const scoped={styx_presence_example:{area:'Laborbüro',draft:'„Laborbüro“: Ist das Präsenzsignal aktiv?'}};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({anchor='binary_sensor.buero',allow=true}={}){
 const panel=new Panel(),parent=new Node('main'),calls=[];
 let active=true,release;
 panel.anchor=anchor;
 panel.call=(kind,payload)=>{calls.push(JSON.parse(JSON.stringify({kind,...payload})));return new Promise(resolve=>release=resolve);};
 const local=panel.mountNativeStyxLocal(parent,{isCurrent:()=>active,exampleAnchor:allow?anchor:null});
 const input=list(parent,'input')[0],form=list(parent,'form')[0];
 const button=name=>list(parent,'button').find(row=>row.textContent===name);
 return {panel,parent,input,form,calls,button,local,release:async data=>{release(data);await tick();},retire:()=>{active=false;}};
}
test('confirmed selected temperature template inserts exact scoped area as draft only',async()=>{
 const f=fixture();f.button('Temperatur').onclick();
 assert.equal(f.input.value,placeholder);
 await f.release(scoped);
 assert.equal(f.input.value,placeholder,'late scoped receipt does not change the draft');
 f.button('Aktuelle Zone einsetzen').onclick();
 assert.equal(f.input.value,'Wie ist die Temperatur in „Laborbüro“?');
 assert.equal(f.input.selectionStart,f.input.value.length);
 assert.deepEqual(f.calls,[{kind:'workspace',anchor:'binary_sensor.buero',include_styx_example:true}]);
 assert.equal(f.form.hidden,false,'no auto submit');
 f.button('Präsenzsignal').onclick();f.button('Aktuelle Zone einsetzen').onclick();
 assert.equal(f.input.value,scoped.styx_presence_example.draft);
 assert.equal(f.calls.length,1);
});
test('unknown or changed scoped receipt leaves template manual and emits no dialog',async()=>{
 const missing=fixture();missing.button('Temperatur').onclick();await missing.release({});
 assert.equal(missing.button('Aktuelle Zone einsetzen'),undefined);assert.equal(missing.input.value,placeholder);
 const changed=fixture();changed.button('Temperatur').onclick();changed.panel.anchor='binary_sensor.other';await changed.release(scoped);
 assert.equal(changed.button('Aktuelle Zone einsetzen'),undefined);assert.equal(changed.input.value,placeholder);
 const expired=fixture();expired.button('Temperatur').onclick();await expired.release(scoped);
 const captured=expired.button('Aktuelle Zone einsetzen');expired.retire();captured.onclick();assert.equal(expired.input.value,placeholder);
 assert.equal(expired.calls.length,1);
 const noScope=fixture({allow:false});noScope.button('Temperatur').onclick();
 assert.equal(noScope.button('Aktuelle Zone einsetzen'),undefined);assert.equal(noScope.input.value,placeholder);assert.deepEqual(noScope.calls,[]);
});
test('existing explicit presence draft remains available for edited question',async()=>{
 const f=fixture();f.input.value='Eigene Frage';await f.release(scoped);
 f.button('Aktuelle Zone einsetzen').onclick();assert.equal(f.input.value,scoped.styx_presence_example.draft);
 assert.equal(f.calls.length,1);
});
test('exact receipt text is literal, malformed or placeholder-bearing area never fills temperature',async()=>{
 for(const area of ['Büro $&','Büro [Bereich]']){
  const f=fixture();f.button('Temperatur').onclick();
  await f.release({styx_presence_example:{area,draft:'„'+area+'“: Ist das Präsenzsignal aktiv?'}});
  f.button('Aktuelle Zone einsetzen').onclick();
  assert.equal(f.input.value,area.includes('[Bereich]')?placeholder:'Wie ist die Temperatur in „Büro $&“?');
  assert.equal(f.calls.length,1);
 }
 const malformed=fixture();malformed.button('Temperatur').onclick();
 await malformed.release({styx_presence_example:{area:'Laborbüro',draft:'foreign'}});
 assert.equal(malformed.button('Aktuelle Zone einsetzen'),undefined);assert.equal(malformed.input.value,placeholder);
 const moved=fixture();moved.button('Temperatur').onclick();await moved.release(scoped);
 moved.panel.anchor='binary_sensor.other';moved.button('Aktuelle Zone einsetzen').onclick();
 assert.equal(moved.input.value,placeholder);assert.equal(moved.calls.length,1);
});

test('all existing measured/device presets preserve the chosen intent when inserting current zone',async()=>{
 const f=fixture();await f.release(scoped);
 for(const [caption,expected] of [
   ['Luftfeuchtigkeit','Wie ist die Luftfeuchtigkeit in „Laborbüro“?'],
   ['Lux','Wie hoch ist der Lux-Messwert in „Laborbüro“?'],
   ['Lichtfunktionen','Was kann das Licht in „Laborbüro“?'],
   ['Temperatur','Wie ist die Temperatur in „Laborbüro“?'],
   ['Lichtzustand','Ist das Licht in „Laborbüro“ an?'],
   ['Raumausleuchtung','Wie ist die Raumausleuchtung in „Laborbüro“?'],
 ]){
   f.button(caption).onclick();assert(f.input.value.includes('[Bereich]'));
   f.button('Aktuelle Zone einsetzen').onclick();
   assert.equal(f.input.value,expected,caption);assert.equal(f.input.selectionStart,expected.length);
   assert.equal(f.form.hidden,false);assert.equal(f.calls.length,1);
 }
 const noScope=fixture({allow:false});
 for(const caption of ['Lichtzustand','Raumausleuchtung']){noScope.button(caption).onclick();assert(noScope.input.value.includes('[Bereich]'));assert.deepEqual(noScope.calls,[]);}
 const malformed=fixture();await malformed.release({styx_presence_example:{area:'Labor [Bereich]',draft:'„Labor [Bereich]“: Ist das Präsenzsignal aktiv?'}});
 malformed.button('Lux').onclick();malformed.button('Aktuelle Zone einsetzen').onclick();assert.equal(malformed.input.value,'Wie hoch ist der Lux-Messwert in [Bereich]?');assert.equal(malformed.calls.length,1);
});
