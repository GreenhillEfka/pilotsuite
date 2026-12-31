const test=require('node:test');
const assert=require('node:assert/strict');
const web='../pilotsuite/web/';

// Local elements only. The test drives the same callbacks as the two visible steps.
function document(){
  const doc={createElement(tag){
    return {tag,ownerDocument:doc,children:[],text:'',value:'',checked:false,hidden:false,disabled:false,
      append(child){child.parentElement=this;this.children.push(child);},
      get isConnected(){return this===doc.panel||!!this.parentElement?.isConnected;},
      setAttribute(k,v){this[k]=v;},
      get textContent(){return this.text+this.children.map(c=>c.textContent).join(' ');},
      set textContent(t){this.text=String(t);for(const c of this.children)c.parentElement=null;this.children=[];}
    };
  }};
  doc.panel=doc.createElement('div');return doc;
}
function nodes(node){return [node,...node.children.flatMap(nodes)];}

function preview(data){
  const sources=[...data.sources].sort();
  const entities=Object.fromEntries(sources.map(id=>[id,id==='light.wall'?{state:'on',brightness:1}:
    id==='light.simple'?{state:'on'}:{state:'off'}]));
  return {status:'scene_editor_required',name:'Szene · Terrasse',zone_id:data.zone_id,label_id:data.label_id,
    kind:'scene',domain:'scene',unit:null,sources,entities,method:null,value:null};
}

async function fixture({extra=0,alter=()=>{}}={}){
  const {bindZoneHelpers}=await import(web+'ha-zone-helpers.mjs');
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  const {zoneFacts}=await import(web+'ha-zone-controls.mjs');
  const labels=['habitus_zone','a','b'].map(label_id=>({label_id,name:'Terrasse'})),entities=[],states=[];
  function add(entity_id,state,attributes={},labels=['a']){
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,labels,hidden_by:null,disabled_by:null});
    states.push({entity_id,state,attributes:{friendly_name:'Wand',...attributes}});
  }
  for(const tag of ['a','b'])add('binary_sensor.'+tag,'off',{device_class:'occupancy'},['habitus_zone',tag]);
  add('light.wall','on',{brightness:1},['a','b']);add('light.night','off',{brightness:200});
  add('light.simple','on');add('light.unknown','unknown');add('light.broken','unavailable');
  add('light.restored','on',{restored:true});add('light.guess','off',{assumed_state:true});
  add('light.outside','off',{},['b']);add('switch.wall','on');add('scene.wall','unknown');
  for(let i=0;i<extra;i++)add('light.extra'+i,'off');
  const {zones:[zone]}=prepareHaZones({labels,entities,states,devices:[],areas:[]},'S1');
  const view=zoneFacts(zone),rows=zone.input.deviceContent.entity_metadata;
  zone.parts=new Map([[rows.find(r=>r.entity_id==='light.wall'),'hinten']]);alter(rows,view);
  const {panel}=document();
  const f={zone,panel,rows,view,active:true,calls:[],review:preview,refreshes:0,
    find:fn=>nodes(panel).find(fn),field:key=>f.find(n=>n.name===key),
    source:id=>f.find(n=>n.name==='sources'&&n.value===id),
    tick(id){const el=f.source(id);el.checked=!el.checked;el.onchange();},
    change(key,value){const el=f.field(key);el.value=value;el.onchange();},
    button:text=>f.find(n=>n.tag==='button'&&n.textContent===text),
    check:()=>f.button('Vorschau prüfen').onclick(),create:()=>f.button('In HA anlegen').onclick(),
    output:()=>f.find(n=>n.tag==='textarea')};
  f.handle=bindZoneHelpers({panel,zone,view,ref:'ref',initialKind:'scene',current:()=>f.active,
    refresh:()=>f.refreshes++,visit:n=>{f.focus=n;},ask:async(path,body)=>{
      f.calls.push([path,structuredClone(body)]);return f.review(body);
    }});
  return f;
}

test('Direkter Szene-Einstieg ohne Vorauswahl. Nur aktuelle Lampen derselben Zone mit Stand und Teilbereich',async()=>{
  const f=await fixture();assert.equal(f.field('kind').value,'scene');
  assert(!f.field('method'));assert(!f.field('value'));assert(!f.source('light.wall').checked);
  assert.match(f.source('light.wall').parentElement.textContent,/light\.wall.*Ein.*1 %.*hinten/);
  assert.match(f.source('light.night').parentElement.textContent,/light\.night.*Aus/);
  for(const id of ['light.outside','scene.wall','switch.wall'])assert(!f.source(id));
  for(const id of ['light.broken','light.unknown','light.guess','light.restored'])assert(f.source(id).disabled);
  assert(f.button('In HA anlegen').hidden);await f.check();await f.create();
  assert.deepEqual(f.calls,[]);
});

test('Vorschau übergibt nur Name und bestätigte Lampenwerte als manuelle Vorlage. Keine Erstellung oder Aktivierung',async()=>{
  const f=await fixture(),ids=['light.wall','light.night','light.simple'];
  for(const id of ids)f.tick(id);
  await f.check();
  const body={ref:'ref',zone_id:f.zone.scope.zone_id,label_id:'a',kind:'scene',sources:ids,method:null,value:null};
  assert.deepEqual(f.calls,[['helper-preview',body]]);
  const out=f.output();assert(out.readOnly);
  assert.equal(out.value,JSON.stringify({name:'Szene · Terrasse',entities:preview(body).entities},null,2));
  assert.match(f.panel.textContent,/Helligkeit 1 ?\/ ?255/);assert.match(f.panel.textContent,/Automationen & Szenen/);
  assert.match(f.panel.textContent,/nicht gespeichert/i);assert(f.button('In HA anlegen').hidden);
  await f.create();f.button('Vorschau verwerfen').onclick();
  assert(!f.output());assert.equal(f.calls.length,1);assert.equal(f.refreshes,0);
});

test('1 bis 32 selbst gewählte Quellen, keine automatische Kürzung, kein Zugriff bei widersprüchlicher Mitgliedschaft',async()=>{
  const f=await fixture({extra:33,alter(rows){rows.push({...rows.find(r=>r.entity_id==='light.wall')});}});
  assert(!f.source('light.wall'));
  f.tick('light.extra0');await f.check();assert(f.output());
  for(let i=1;i<33;i++)f.tick('light.extra'+i);
  assert(!f.output());await f.check();assert.equal(f.calls.length,1);assert.match(f.panel.textContent,/höchstens 32/);
  f.tick('light.extra32');await f.check();assert.equal(f.calls.length,2);
  assert.equal(Object.keys(JSON.parse(f.output().value).entities).length,32);
});

test('Fremde, unvollständige, erweiterte oder Ticket-Antworten können keine Szene oder Vorlage freigeben',async()=>{
  const f=await fixture();f.tick('light.wall');f.tick('light.night');
  const invalid=[
    {status:'helper_preview',ticket:'fremd'},{ticket:'fremd'},{zone_id:'z2'},{label_id:'b'},
    {domain:'input_number'},{kind:'presence'},{sources:['light.wall','light.wall']},
    {entities:{'light.wall':{state:'on'}}},{entities:{'light.wall':{state:'on'},'light.outside':{state:'off'}}},
    ...[{state:'unknown'},{state:'on',brightness:0},{state:'on',brightness:256},{state:'on',brightness:1.1},
      {state:'on',service:'foreign'},{state:'on',color_name:'red'}]
      .map(row=>({entities:{'light.wall':row,'light.night':{state:'off'}}})),
    {entities:{'light.wall':{state:'on',brightness:1},'light.night':{state:'off',brightness:1}}}
  ];
  for(const change of invalid){
    f.review=body=>({...preview(body),...change});await f.check();await f.create();
    assert(!f.output());assert(f.button('In HA anlegen').hidden);
  }
  assert.equal(f.calls.length,invalid.length);assert(f.calls.every(([path])=>path==='helper-preview'));
});

test('Typwechsel, Abbruch, ausgetauschtes Mitglied und verspätete Antwort entwerten die Vorschau',async()=>{
  const f=await fixture();f.change('kind','duration');f.change('value','5');
  f.review=body=>({...body,name:'Dauer',domain:'input_number',ticket:'alt',status:'helper_preview',unit:'min'});
  await f.check();assert(!f.button('In HA anlegen').disabled);
  f.change('kind','scene');await f.create();assert.equal(f.calls.length,1);
  f.tick('light.simple');
  const pending=Promise.withResolvers();f.review=()=>pending.promise;
  const waiting=f.check();f.tick('light.wall');pending.resolve(preview(f.calls.at(-1)[1]));await waiting;
  assert(!f.output());await f.create();assert.equal(f.calls.length,2);
  f.rows.find(r=>r.entity_id==='light.simple').member_id='registry:fremd';
  await f.check();assert.equal(f.calls.length,2);
  f.active=false;await f.check();assert.equal(f.calls.length,2);
});

test('Für die Vorlage gilt die frisch bestätigte Meldung. Keine Hochrechnung aus früheren Prozentwerten',async()=>{
  const f=await fixture();f.tick('light.wall');f.tick('light.night');
  f.review=body=>({...preview(body),entities:{'light.wall':{state:'off'},'light.night':{state:'on',brightness:128}}});
  await f.check();
  const data=JSON.parse(f.output().value);
  assert.deepEqual(data.entities,{'light.wall':{state:'off'},'light.night':{state:'on',brightness:128}});
  assert.match(f.panel.textContent,/light\.night · Ein · Helligkeit 128 ?\/ ?255/);
  assert(!f.panel.textContent.includes('Helligkeit 1/255'));
  assert.equal(f.calls.length,1);assert.equal(f.refreshes,0);
});

test('Manuelle Übergabe markiert nur das Textfeld. Veraltete Ansicht und abgelehnte Vorschau geben nichts frei',async()=>{
  const f=await fixture();f.tick('light.simple');await f.check();
  const field=f.output(),events=[];
  const editor=nodes(f.panel).find(el=>el.tag==='a'&&el.href==='/config/scene/edit/new');
  assert.equal(editor.target,'_blank');
  assert.equal(editor.rel,'noopener noreferrer');
  field.focus=()=>events.push('focus');field.select=()=>events.push('select');
  const select=f.button('Vorlage auswählen');
  select.onclick();assert.deepEqual(events,['focus','select']);assert.equal(f.calls.length,1);
  f.button('Vorschau verwerfen').onclick();
  select.onclick();assert.deepEqual(events,['focus','select']);
  f.review=()=>{throw Error('helper_unavailable');};await f.check();await f.create();
  assert(!f.output());assert.match(f.panel.textContent,/Keine bestätigte Szenenvorlage/);
  const pending=Promise.withResolvers();f.review=()=>pending.promise;
  const waiting=f.check();f.active=false;pending.resolve(preview(f.calls.at(-1)[1]));await waiting;
  assert(!f.output());assert.equal(f.refreshes,0);
  assert.deepEqual(f.calls.map(([path])=>path),Array(3).fill('helper-preview'));
});
