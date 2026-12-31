const test=require('node:test');
const assert=require('node:assert/strict');
const member=import('../pilotsuite/web/ha-member.mjs');
const settings='/config/integrations/integration/homekit';

function sample(){
  return {view:'demo-1_a',topics:['homekit','sprache','kopplung'],configurable:true,pool:[
    {entity_id:'binary_sensor.example',label:'Bewegung'},
    {entity_id:'light.first',label:'Licht'},
    {entity_id:'light.second',label:'Licht'}
  ]};
}

// Only local DOM elements. No real document, navigation or HA session.
async function render(destination,local){
  const doc={createElement(tag){
    return {tag,ownerDocument:doc,children:[],text:'',
      setAttribute(k,v){this[k]=v;},
      append(...nodes){for(const node of nodes){node.parentElement=this;this.children.push(node);}},
      get isConnected(){return this===doc.host||!!this.parentElement?.isConnected;},
      get textContent(){return [this.text,...this.children.map(n=>n.textContent)].join(' ');},
      set textContent(value){this.text=String(value);this.children=[];}
    };
  }};
  const host=doc.host=doc.createElement('div');
  (await member).homeKitModule(host,destination,local);
  const all=node=>[node,...node.children.flatMap(all)];
  const elements=tag=>all(host).filter(n=>n.tag===tag);
  return {host,elements,links:elements('a').map(a=>a.href)};
}

test('HomeKit bietet nur die bestätigten festen Ziele im neuen Tab und die allgemeine HA-Verwaltung',async()=>{
  for(const topics of [['homekit'],['kopplung'],['homekit','sprache','kopplung']]){
    const d={...sample(),topics},before=structuredClone(d);
    const {elements,links}=await render(d);
    const expected=topics.filter(t=>t!=='sprache').map(t=>'/habitus-zonen/demo-1_a#'+t);
    assert.deepEqual(links,[...expected,settings]);
    for(const a of elements('a')){
      assert.equal(a.target,'_blank');assert.equal(a.rel,'noopener noreferrer');
      assert.equal(a.referrerPolicy,'no-referrer');
      assert.match(a['aria-label'],/neuer Tab/);
    }
    assert.deepEqual(d,before);
  }
});

test('Nur Anzeige und aufklappbare Kandidaten ohne Freigabe- oder Kopplungsbehauptung',async()=>{
  const {elements,host}=await render({...sample(),configurable:false});
  assert.match(host.textContent,/Nur Anzeige/);
  assert.match(host.textContent,/weder Freigabe noch Kopplung/);
  assert.equal(elements('details').length,1);assert(!elements('details')[0].open);
  assert.match(elements('summary')[0].textContent,/Kandidaten.*3/);
  assert.equal(elements('li').length,3);assert.equal(elements('button').length,0);
  assert.equal(elements('form').length,0);
});

for(const check of ['mismatch','unknown','match',undefined]){
  test('HomeKit zeigt den Versionshinweis getrennt von der Kandidatenliste · '+(check??'Altbestand'),async()=>{
    for(const configurable of [true,false]){
      const d={...sample(),configurable};
      if(check!==undefined)d.version_check=check;
      const before=structuredClone(d);
      const {elements}=await render(d);
      const hint=elements('p')[0].textContent;
      const prefix=!configurable||check==='mismatch'?'Nur Anzeige. ':'';
      const reason=check==='mismatch'?'Die Auswahl ist für die installierte Home-Assistant-Version nicht geprüft. ':
        check==='unknown'?'Versionsprüfung nicht belegt. Die Bearbeitung hängt von Home Assistant ab. ':'';
      assert.equal(hint,prefix+reason+'Die Liste bestätigt weder Freigabe noch Kopplung.');
      assert.equal(elements('li').length,3);
      assert.deepEqual(d,before);
    }
  });
}

test('Gleiche Titel bleiben getrennt. Nur lokale Entitäten führen zum Detail mit ihrem Ursprung',async()=>{
  const calls=[],local=new Map([['light.first',origin=>calls.push(origin)],
    ['light.second',false],['light.other',()=>assert.fail('kein Kandidat')]]);
  const {elements}=await render(sample(),local);
  const [button]=elements('button');
  assert.equal(elements('button').length,1);assert.equal(button.type,'button');
  assert.match(button.textContent,/Licht.*light\.first/);
  assert.match(elements('li')[2].textContent,/Licht.*light\.second/);
  assert.deepEqual(calls,[]);button.onclick();assert.equal(calls.length,1);assert.equal(calls[0],button);
  local.delete('light.first');button.onclick();assert.equal(calls.length,1);
});

test('Beschriftungen sind Text und können weder Ziel noch fremden Detailweg liefern',async()=>{
  const d=sample();d.pool[0].label='<a href="other">Anzeige</a>';
  const {elements,links}=await render(d,new Map([['light.other',()=>assert.fail()]]));
  assert.equal(elements('button').length,0);assert.equal(links.length,3);
  assert.match(elements('li')[0].textContent,/<a href="other">/);
});

test('Unklare oder ungültige Projektion bietet nur die native Brückenverwaltung',async()=>{
  const d=sample();
  const inputs=[null,{},[],{...d,configurable:'true'},{...d,topics:[]},{...d,topics:['sprache']},
    {...d,topics:['homekit','other']},{...d,topics:'homekit'},{...d,pool:null},{...d,pool:[]},
    {...d,pool:[...d.pool,d.pool[1]]},{...d,pool:[...d.pool,{entity_id:'sensor.invalid',label:''}]},
    ...['../a','a/b','a?x','a%20b','a#kopplung','//example','a\n',1].map(view=>({...d,view})),
    ...['camera.demo','lock.demo','light/other','light.','light.X',null].map(entity_id=>(
      {...d,pool:[...d.pool,{entity_id,label:'Fremd'}]}))];
  for(const input of inputs){
    const {links,elements,host}=await render(input,new Map([['light.first',()=>assert.fail()]]));
    assert.deepEqual(links,[settings]);assert.equal(elements('details').length,0);
    assert.equal(elements('button').length,0);assert.doesNotMatch(host.textContent,/Licht|Bewegung/);
  }
});

test('HomeKit-Suche trennt Zonendetails von weiteren Kandidaten, auch bei gleichen Namen',async()=>{
  const a=sample(),before=structuredClone(a),calls=[];
  const local=new Map([['light.first',origin=>calls.push(origin)]]);
  const {elements}=await render({...a,version_check:'mismatch',configurable:false},local);
  const [query]=elements('input'),[button]=elements('button');
  assert.equal(query?.type,'search');
  assert.equal(query['aria-label'],'HomeKit-Kandidaten filtern');
  const groups=elements('h4'),result=elements('output')[0];
  const visible=()=>elements('li').filter(el=>!el.hidden);
  const search=value=>{query.value=value;query.oninput();};
  assert.deepEqual(groups.map(g=>g.textContent),['Mit Zonendetail · 1','Weitere Kandidaten · 2']);
  assert.equal(visible().length,3);
  search('  LICHT  ');assert.equal(visible().length,2);
  assert.match(result.textContent,/2 von 3/);
  search('second');assert.equal(visible().length,1);
  assert.match(visible()[0].textContent,/light\.second/);
  assert.equal(groups[0].parentElement.hidden,true);
  button.onclick();assert.deepEqual(calls,[]);
  search('sensor.example');assert.equal(visible().length,1);
  assert.match(visible()[0].textContent,/Bewegung/);
  search('fehlt');assert.equal(visible().length,0);
  assert.match(result.textContent,/Keine Treffer/);
  search('');assert.equal(visible().length,3);
  assert.equal(groups[0].parentElement.hidden,false);
  assert.equal(elements('button')[0],button);
  assert.deepEqual(calls,[]);button.onclick();assert.deepEqual(calls,[button]);
  assert.deepEqual(a,before);
  const next=await render(sample(),new Map());
  assert.equal(next.elements('input')[0].value,'');
  assert.equal(next.elements('h4').length,1);
  assert.equal(next.elements('button').length,0);
  assert.doesNotMatch(next.host.textContent,/freigegeben|gekoppelt/i);
});
