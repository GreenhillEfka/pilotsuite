'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');

async function form(create,{recreate=false,withExisting=false,parallelRefs,fixture}={}){
  const {bindRules}=await import('../pilotsuite/web/ha-rules.mjs');
  const nodes=[],calls=[];
  function element(tag){
    const node={tag,dataset:{},children:[],isConnected:true,disabled:false,hidden:false,checked:false,
      set textContent(value){this.text=value;this.children.length=0;},
      get textContent(){return this.text;},
      setAttribute(k,v){this[k]=v;},append(child){this.children.push(child);child.parentElement=this;},
      get selectedOptions(){return this.children.filter(c=>c.value===this.value);},
      get valueAsNumber(){return Number(this.value);}};
    nodes.push(node);return node;
  }
  const panel=element('details'),notice=element('p');
  const doc={getElementById:id=>id==='ps-rules'?panel:notice,createElement:element};
  const zone=fixture?.zone??{title:'Test',scope:{anchor:'binary_sensor.p',tag:'zone',zone_id:'z'},programs:[],
    input:{scopeAliasInput:{preparation:{registry_member_links:[]}},
      deviceContent:{entity_metadata:[{domain:'light',label:'Lampe',entity_id:'light.test'}]}}};
  if(withExisting){
    const row={label:'Alt',domain:'automation',member_id:'a',entity_id:'automation.alt'};
    zone.programs.push({row,references:[{entity_id:'light.test'}]},
      {row:{...row,entity_id:'automation.flur'},references:[{entity_id:'light.flur'}]});
    zone.hints=[{entity_id:'automation.chip',state:'on',lights:[{entity_id:'light.test'}]}];
    zone.input.scopeAliasInput.preparation.registry_member_links.push({member_id:'a',stock_member:{state:'off'}});
  }
  if(parallelRefs){
    zone.input.deviceContent.entity_metadata.push(
      {domain:'light',label:'Lampe',entity_id:'light.other'},
      {domain:'script',label:'Musik',entity_id:'script.music'},
      {domain:'script',label:'Musik',entity_id:'script.another'});
    const row={label:'Abend',domain:'automation',member_id:'a',entity_id:'automation.evening'};
    zone.programs.push({row,references:parallelRefs.map(entity_id=>({entity_id}))});
    zone.input.scopeAliasInput.preparation.registry_member_links.push({member_id:'a',stock_member:{state:'off'}});
  }
  let previews=0,refreshes=0;
  const ask=async(path,data)=>{
    calls.push([path,data]);
    if(path==='rule-preview')return {status:'rule_preview',ticket:'t'+(++previews),
      recreate,editing:data.edit?.entity_id,helper_values:{brightness:50,threshold:30},definition:{alias:'Licht'},legacy_count:0};
    assert.equal(path,'rule-create');
    return create();
  };
  const editor=bindRules(doc,zone,fixture?.view??{layout_ref:'snapshot'},()=>true,null,null,()=>++refreshes,ask);
  const all=tag=>nodes.filter(n=>n.tag===tag);
  const [when,target,lux]=all('select'),[minutes]=all('input');
  const check=all('button').find(n=>n.text==='Regel prüfen'),save=all('button').find(n=>n.text==='In HA anlegen und aktivieren');
  const checks=all('input').filter(n=>n.type==='checkbox');
  assert.equal(checks.length,1);
  const [accept]=checks;
  if(!fixture){panel.open=true;when.value='left';minutes.value=7;target.value='1';lux.value='';}
  const confirm=()=>{accept.checked=true;accept.onchange();return save.onclick();};
  return {panel,calls,editor,element,existing:nodes.find(n=>n.className==='ps-rule-existing'),all,check,save,accept,confirm,minutes,target,fields:all('fieldset')[0],
    note:nodes.find(n=>n.role==='status'),refreshes:()=>refreshes};
}

test('Vorschau und Simulation erklären erneutes Einschalten nur bei Licht-Aus nach anhaltender Abwesenheit',async()=>{
  const f=await form(null,{parallelRefs:[]});
  const when=f.all('select')[0],transition=f.all('select').find(s=>s.parentElement.text==='Beispiel für Präsenz');
  const elapsed=f.all('input').find(i=>i.parentElement.text==='Dauer des Zustands in Minuten');
  const simulate=f.all('button').find(b=>b.text==='Beispiel durchspielen'),[verdict]=f.all('output');
  const hint=/Erneutes Einschalten des Lichts unterbricht den Nachlauf nicht/;
  for(const [event,target,minutes,warn] of [
    ['left','1',7,true],['left','1',0,false],['entered','1',7,false],
    ['left','0',7,false],['left','4',7,false]
  ]){
    when.value=transition.value=event;f.target.value=target;f.minutes.value=elapsed.value=minutes;
    f.fields.oninput();
    await f.check.onclick();
    assert.equal(f.save.hidden,false);
    assert.equal(hint.test(f.note.textContent),warn);
    simulate.onclick();
    assert.equal(verdict.dataset.outcome,'would_run');
    assert.match(verdict.textContent,/Keine Aktion ausgeführt/);
    assert.equal(hint.test(verdict.textContent),warn);
    if(warn){
      assert.match(verdict.textContent,/alle Bedingungen erfüllt.*kann die Regel das Licht trotzdem ausschalten/);
      elapsed.value=4;simulate.onclick();
      assert.equal(verdict.dataset.outcome,'waiting');
      assert.match(verdict.textContent,hint);
    }
  }
  assert.deepEqual(f.calls.map(([path])=>path),Array(5).fill('rule-preview'));
});

test('expired rule keeps the draft and allows only a fresh manual preview and confirmation',async()=>{
  let sends=0;
  const f=await form(()=>{if(++sends===1)throw Error('expired');return {status:'rule_created'};});
  await f.check.onclick();await f.confirm();
  assert.equal(f.fields.disabled,false);assert.equal(f.check.disabled,false);
  assert.equal(f.minutes.value,7);assert.equal(f.target.value,'1');
  assert.match(f.note.textContent,/abgelaufen/);
  assert.ok(f.save.hidden&&f.save.disabled&&!f.accept.checked);
  await f.save.onclick();
  assert.equal(f.calls.length,2);
  await f.check.onclick();
  assert.deepEqual(f.calls[0],f.calls[2]);assert.equal(f.save.disabled,true);
  await f.confirm();
  assert.deepEqual(f.calls[3],['rule-create',{ticket:'t2'}]);
  assert.equal(f.refreshes(),1);
});

test('recreation explains the prior local record and sends explicit consent only after a new check',async()=>{
  const f=await form(()=>({status:'rule_created'}),{recreate:true});
  await f.check.onclick();
  assert.match(f.note.textContent,/frühere|früher|bereits/);
  assert.match(f.save.textContent,/erneut/);
  assert.equal(f.save.disabled,true);assert.equal(f.accept.checked,false);
  f.fields.oninput();await f.save.onclick();
  assert.equal(f.calls.length,1);
  await f.check.onclick();await f.confirm();
  assert.deepEqual(f.calls[2],['rule-create',{ticket:'t2',recreate:true}]);
  assert.equal(f.refreshes(),1);
});

test('inconclusive creation never enables blind retries or requests a refresh automatically',async()=>{
  for(const status of ['rule_uncertain','rule_saved_unverified','timeout']){
    const f=await form(()=>{if(status==='timeout')throw Error('timeout');return {status,rule_id:'example'};});
    await f.check.onclick();await f.confirm();
    f.panel.open=false;f.panel.ontoggle();f.panel.open=true;f.panel.ontoggle();
    await f.check.onclick();await f.save.onclick();
    assert.equal(f.fields.disabled,true);assert.equal(f.check.disabled,true);
    assert.match(f.note.textContent,/in HA/);
    assert.equal(f.calls.length,2);assert.equal(f.refreshes(),0);
  }
});

test('a definite refusal before creation restores editing but discards the old confirmation',async()=>{
  for(const reason of ['rule_exists','selection_expired','rule_receipt_mismatch','unlisted','rule_unavailable','read_unavailable','room_pilot_read_only']){
    const f=await form(()=>{throw Error(reason);});
    await f.check.onclick();await f.confirm();
    assert.equal(f.fields.disabled,false,reason);
    assert.equal(f.check.disabled,false,reason);
    assert.ok(f.save.hidden&&f.save.disabled&&!f.accept.checked,reason);
    assert.equal(f.minutes.value,7);assert.equal(f.target.value,'1');
    assert.equal(f.calls.length,2);assert.equal(f.refreshes(),0);
    if(reason==='room_pilot_read_only')assert.match(f.note.textContent,/Lesender Raum-Pilot aktiv.*bewusst beenden/);
  }
});

test('target selection preserves an off rule and a separate pending tag without a request',async()=>{
  const f=await form(null,{withExisting:true});
  f.fields.oninput();
  assert.equal(f.existing.hidden,false);
  const links=f.all('li').map(n=>n.textContent);
  assert(links.includes('HA-Bestand · automation.alt · deaktiviert'));
  assert(links.includes('Zonenzuordnung prüfen · automation.chip · aktiviert'));
  assert(!links.some(x=>x.includes('automation.flur')));
  f.target.value='';f.fields.oninput();assert.equal(f.existing.hidden,true);
  assert.equal(f.calls.length,0);
});

async function parallelForm(refs){
  const f=await form(null,{parallelRefs:refs});
  const [when,target,,music]=f.all('select');
  when.value='entered';target.value='0';
  return id=>{
    music.value=id;
    f.fields.oninput();
    assert.deepEqual(f.calls,[]);
    const rows=f.existing.children.find(n=>n.tag==='ul')?.children??[];
    assert.equal(f.existing.hidden,!rows.length);
    return rows.map(n=>n.textContent);
  };
}

for(const [kind,refs,expected] of [
  ['light only',['light.test'],'Licht light.test'],
  ['script only',['light.other','script.music'],'Paralleles Skript script.music'],
  ['both once',['light.test','script.music'],'Licht light.test · Paralleles Skript script.music']
])test('parallel comparison shows the exact reference · '+kind,async()=>{
  const pick=await parallelForm(refs);
  assert.deepEqual(pick('script.music'),['HA-Bestand · automation.evening · deaktiviert · '+expected]);
});

test('removing the parallel script clears its reference without losing the primary selection',async()=>{
  const pick=await parallelForm(['light.other','script.music']);
  assert.equal(pick('script.music').length,1);
  assert.deepEqual(pick(''),[]);
  assert.deepEqual(pick('script.another'),[]);
  const both=await parallelForm(['light.test','script.music']);
  both('script.music');
  assert.deepEqual(both(''),['HA-Bestand · automation.evening · deaktiviert']);
});

test('a stale foreign script outside the current zone choices cannot produce a relationship',async()=>{
  const pick=await parallelForm(['script.foreign']);
  assert.deepEqual(pick('script.foreign'),[]);
  assert.deepEqual(pick('script.music'),[]);
});

const made={status:'helper_created',kind:'threshold',entity_id:'input_number.edge',member_id:'registry:'+'f'.repeat(32)};
async function draft({fresh=false,scope='a',alter=()=>{},revision='d',owned=false}={}){
  const {collectHaZones}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const rows={entities:[],states:[],areas:[],devices:[],labels:['habitus_zone','a'].map(label_id=>({label_id,name:label_id}))};
  function add(id,entity_id,state,attributes={},labels=['a']){
    rows.entities.push({id:id.repeat(32),entity_id,labels,hidden_by:null,disabled_by:null});
    rows.states.push({entity_id,state,attributes});
  }
  add('1','binary_sensor.anchor','off',{device_class:'occupancy'},['a','habitus_zone']);
  add('2','light.a','off');add('3','light.b','on');add('4','script.music','off');
  add('5','sensor.lux','0',{device_class:'illuminance',unit_of_measurement:'lx'});
  add('6','input_number.bright','50',{unit_of_measurement:'%',min:1,max:100,step:1});
  if(owned)add('7','automation.evening','on');
  if(fresh)add('f',made.entity_id,'30',{unit_of_measurement:'lx',min:1,max:200000,step:1});
  alter(rows);
  const view=await collectHaZones(async()=>({status:'supplied',marker:'habitus_zone',rows,
    layout_ref:fresh?'new':'old',draft_scope:scope.repeat(64)}),()=>true,fresh?'new':'old');
  const [zone]=view.zones;
  const item=owned?{row:zone.input.deviceContent.entity_metadata.find(r=>r.domain==='automation'),
    managed:true,references:[],revision:revision.repeat(64),
    recipe:{target:'light.a',action:'light.turn_on',when:'entered',minutes:7,lux:'sensor.lux',below:35,
      helpers:{brightness:'input_number.bright'},music_script:'script.music'}}:null;
  if(item)zone.programs=[item];
  const f=await form(null,{fixture:{zone,view}});
  const find=name=>f.all('select').find(s=>s.parentElement.text===name);
  const music=find('Parallel zum Einschalten des Lichts');
  const pick=key=>f.all('select').find(s=>s.dataset?.ruleHelper===key);
  const [after,before]=f.all('input').filter(i=>i.type==='time');
  const choose=(field,value)=>{field.value=value;f.fields.oninput({target:field});};
  const go=()=>{
    assert(f.editor.open(item,null,'light.a'));
    choose(f.minutes,8);choose(find('Helligkeit'),'sensor.lux');choose(music,'script.music');
    choose(pick('brightness'),'input_number.bright');
    choose(after,'22:00');choose(before,'06:00');
  };
  const helper=()=>{
    let take;
    f.editor.onHelpers((role,fn)=>{assert.equal(role,'threshold');take=fn;});
    f.all('button').find(b=>b.text==='Luxgrenze als Helfer vorbereiten').onclick();
    return take;
  };
  const offer=data=>{
    const host=f.element('div');
    f.editor.offerDraft(host,data);
    return host.children.find(c=>c.text==='Entwurf fortsetzen');
  };
  return {...f,item,music,pick,go,after,before,choose,helper,offer,when:find('Auslöser'),lux:find('Helligkeit')};
}
test('An → Aus → An erhält nur die eigenen sichtbaren Bindungen und lässt Abwahl gelten',async()=>{
  const f=await draft({owned:true,fresh:true});f.go();
  f.choose(f.pick('threshold'),made.entity_id);
  f.choose(f.target,'1');f.choose(f.lux,'');
  await f.check.onclick();
  assert.equal(f.calls[0][1].action,'light.turn_off');
  assert(!f.calls[0][1].music_script);assert(!f.calls[0][1].helpers);
  f.choose(f.target,'0');f.choose(f.lux,'sensor.lux');
  assert.equal(f.music.value,'script.music');assert.equal(f.pick('brightness').value,'input_number.bright');
  assert.equal(f.pick('threshold').value,made.entity_id);assert(!f.accept.checked&&f.save.disabled);
  f.choose(f.target,'2');
  assert.equal(f.music.value,'');assert.equal(f.pick('brightness').value,'');
  f.choose(f.target,'0');assert.equal(f.music.value,'script.music');
  f.choose(f.music,'');f.choose(f.target,'1');f.choose(f.target,'0');
  assert.equal(f.music.value,'');assert.equal(f.calls.length,1);
});

test('Regelassistent gruppiert Auslöser, Bedingungen und Ziel in derselben Eingabe',async()=>{
  const f=await draft();
  assert.deepEqual(f.all('legend').map(l=>l.text),['Präsenz & Dauer','Helligkeit & Zeit','Aktion & Medien']);
});

test('Entwurf nach bestätigter Helferanlage ausschließlich manuell, nie mit alter Vorschau oder automatischer Bindung',async()=>{
  for(const owned of [false,true]){
    const f=await draft({owned});f.go();await f.check.onclick();
    const carry=f.helper()(made);
    assert.deepEqual(f.calls.map(c=>c[0]),['rule-preview']);
    assert(!Object.hasOwn(carry.data,'ref'));assert(!Object.hasOwn(carry,'ticket'));
    const next=await draft({fresh:true,owned});
    const resume=next.offer(carry);assert(resume);assert(!next.music.value);
    next.panel.ontoggle(); // Closing a previously open details may deliver a delayed native toggle.
    assert(!resume.hidden);resume.onclick();
    assert.equal(next.minutes.value,8);assert.equal(next.after.value,'22:00');assert.equal(next.before.value,'06:00');
    assert.equal(next.music.value,'script.music');assert.equal(next.pick('brightness').value,'input_number.bright');
    assert.equal(next.pick('threshold').value,'');assert(next.save.disabled&&!next.accept.checked);
    assert.deepEqual(next.calls,[]);
    await next.check.onclick();
    assert.equal(next.calls[0][1].ref,'new');assert.equal(next.calls[0][1].target,'light.a');
    assert.equal(!!next.calls[0][1].edit,owned);
    assert(!next.calls[0][1].helpers.threshold);
  }
});

test('Dokumentwechsel, Fremdbezug, ID-Tausch, fehlende Meldung oder zwischenzeitliche Eingabe sperren die Fortsetzung',async()=>{
  const f=await draft({owned:true});f.go();const take=f.helper();
  for(const delta of [{status:'helper_uncertain'},{kind:'brightness'},{member_id:null},{entity_id:'input_number.bright'}])
    assert(!take({...made,...delta}));
  const carry=take(made);assert(carry);
  for(const delta of [{scope:'b'},{revision:'e'},{fresh:false},
    {alter:r=>r.entities[1].id='a'.repeat(32)},{alter:r=>r.entities[0].id='b'.repeat(32)},
    {alter:r=>r.entities.at(-1).id='c'.repeat(32)},{alter:r=>r.states.at(-1).state='unavailable'},
    {alter:r=>r.states.at(-1).attributes.step=2},{alter:r=>r.states.at(-1).attributes.unit_of_measurement='%'}]){
    const next=await draft({fresh:true,owned:true,...delta});
    assert(!next.offer(carry));assert.deepEqual(next.calls,[]);
  }
  const fresh=await draft({fresh:true,owned:true}),button=fresh.offer(carry);
  fresh.choose(fresh.minutes,41);button.onclick();
  assert.equal(fresh.minutes.value,41);assert.deepEqual(fresh.calls,[]);
  const g=await draft();g.go();const old=g.helper();g.choose(g.minutes,12);
  assert(!old(made));
});

test('Der Nachlauf nennt in Beispiel und Vorschau nur die gewählte Sammelpräsenz',async()=>{
  const light={domain:'light',entity_id:'light.lamp',member_id:'lamp',snapshot_id:'s',label:'Lampe'};
  const group={domain:'binary_sensor',entity_id:'binary_sensor.part',member_id:'part',snapshot_id:'s',label:'Teilbereich'};
  const zone={title:'Test',scope:{anchor:'binary_sensor.zone',tag:'zone',zone_id:'z',snapshot_id:'s'},programs:[],
    input:{scopeAliasInput:{preparation:{registry_member_links:[
      {member_id:'part',entity_id:group.entity_id,stock_member:{state:'off'}},
      {member_id:'anchor',entity_id:'binary_sensor.zone',stock_member:{state:'on'}}]}},
      deviceContent:{entity_metadata:[light,group]}},
    aggregates:new Map([[group,{kind:'presence',total:2,reported:2}]])};
  const f=await form(null,{fixture:{zone,view:{layout_ref:'snapshot'}}});
  const pick=name=>f.all('select').find(s=>s.parentElement.text===name);
  const simulate=f.all('button').find(b=>b.text==='Beispiel durchspielen');
  assert.ok(f.editor.open(null,null,light.entity_id));
  pick('Auslöser').value=pick('Beispiel für Präsenz').value='left';
  pick('Ziel und Aktion').value='1';
  f.minutes.value=5;
  f.all('input').find(i=>i.parentElement.text==='Dauer des Zustands in Minuten').value=2;
  for(const source of [group.entity_id,'']){
    pick('Präsenzquelle').value=source;f.fields.oninput();
    simulate.onclick();
    const sample=f.all('output')[0].textContent;
    await f.check.onclick();
    assert.equal(f.calls.at(-1)[1].presence_source,source||undefined);
    for(const text of [sample,f.note.textContent]){
      assert.match(text,/kann die Regel das Licht trotzdem ausschalten/);
      assert.match(text,source?/Sammelpräsenz.*binary_sensor\.part/:/Zonenanker.*binary_sensor\.zone/);
      assert.doesNotMatch(text,source?/Meldet die Zone|binary_sensor\.zone/:/binary_sensor\.part/);
    }
  }
  assert.deepEqual(f.calls.map(([path])=>path),['rule-preview','rule-preview']);
});

test('Das explizite Abschlussskript bleibt vom gleichnamigen Musikskript unterscheidbar',async()=>{
  const a={domain:'script',entity_id:'script.a',member_id:'a',snapshot_id:'s',label:'Abend'};
  const b={...a,entity_id:'script.b',member_id:'b'};
  const light={domain:'light',entity_id:'light.lamp',member_id:'lamp',snapshot_id:'s',label:'Lampe'};
  const zone={title:'Test',scope:{anchor:'binary_sensor.zone',tag:'zone',zone_id:'z',snapshot_id:'s'},programs:[],endScript:a,
    input:{scopeAliasInput:{preparation:{registry_member_links:[]}},deviceContent:{entity_metadata:[light,a,b]}}};
  const f=await form(null,{fixture:{zone,view:{layout_ref:'snapshot'}}});
  const pick=name=>f.all('select').find(s=>s.parentElement.text===name);
  assert.ok(f.editor.open(null,null,light.entity_id));
  const music=pick('Parallel zum Einschalten des Lichts');
  for(const menu of [music,pick('Ziel und Aktion')]){
    const text=id=>menu.children.find(o=>o.textContent.includes(id)).textContent;
    assert.match(text(a.entity_id),/Zonenabschluss/);
    assert.doesNotMatch(text(b.entity_id),/Zonenabschluss/);
  }
  for(const script of [a,b]){
    music.value=script.entity_id;f.fields.oninput();
    f.all('button').find(n=>n.text==='Beispiel durchspielen').onclick();
    const sample=f.all('output')[0].textContent;
    await f.check.onclick();
    for(const text of [sample,f.note.textContent])assert.equal(/Zonenabschluss/.test(text),script===a);
    assert.equal(f.calls.at(-1)[1].music_script,script.entity_id);
  }
  assert.deepEqual(f.calls.map(([path])=>path),['rule-preview','rule-preview']);
  zone.endScript={...a,snapshot_id:'stale'};
  const other=await form(null,{fixture:{zone,view:{layout_ref:'new'}}});
  for(const select of other.all('select'))
    assert.ok(select.children.every(o=>!o.textContent.includes('Zonenabschluss')));
  assert.deepEqual(other.calls,[]);
});


test('gemeinsamer Regelentwurf · Module behalten unveränderte Parameter und exakte alte Revision',async()=>{
  const f=await draft({owned:true,fresh:true});
  const expected=f.item.revision;
  f.go(); // duration, lux, time, dim and additional script stay in the one draft
  assert.ok(f.editor.openModule(f.item,null,'lux'));
  assert.ok(f.editor.openModule(f.item,null,'light'));
  assert.equal(f.minutes.value,8);assert.equal(f.after.value,'22:00');
  assert.equal(f.pick('brightness').value,'input_number.bright');
  const summary=f.all('details').find(n=>n.dataset.ruleChangeReview!==undefined);
  const text=n=>[n.textContent??'',...n.children.map(text)].join(' ');
  assert.match(text(summary),new RegExp(expected));assert.match(text(summary),/Änderung · 7 min fest → 8 min fest/);
  assert.match(text(summary),/Unverändert · sensor.lux · unter 35 lx fest/);
  assert.match(text(summary),/Unverändert · Helfer input_number.bright/);
  assert.match(text(summary),/Unverändert · script.music/);
  await f.check.onclick();
  assert.equal(f.calls.length,1);
  assert.deepEqual(f.calls[0][1].edit,{entity_id:'automation.evening',revision:expected});
  assert.deepEqual(f.calls[0][1].time_window,{after:'22:00',before:'06:00'});
  assert.equal(f.calls[0][1].lux,'sensor.lux');assert.equal(f.calls[0][1].music_script,'script.music');
  assert.equal(f.calls[0][1].helpers.brightness,'input_number.bright');
  assert.ok(!f.save.hidden);
  f.item.revision='e'.repeat(64);await f.confirm();
  assert.equal(f.calls.length,1,'no execution of stale draft');
  assert.ok(f.save.hidden&&!f.accept.checked);assert.match(f.note.textContent,/abgelaufen/);
  assert.equal(f.editor.openModule(f.item,null,'time'),false);
});

test('Skriptstart ist kein Nachweis aller Ziele: Hinweis im Beispiel und vor Bestätigung',async()=>{
  for(const branch of ['primary','parallel','none']){
    const f=await form(null,{parallelRefs:[]});
    const extra=f.all('select').find(s=>s.parentElement.text==='Parallel zum Einschalten des Lichts');
    f.all('select')[0].value='entered';
    f.target.value=branch==='primary'?f.target.children.find(o=>o.textContent.includes('script.music')).value:'0';
    f.fields.oninput();
    if(branch==='parallel')extra.value='script.music';
    f.fields.oninput();
    f.all('button').find(n=>n.text==='Beispiel durchspielen').onclick();
    const example=f.all('output')[0].textContent;
    await f.check.onclick();
    assert.deepEqual(f.calls.map(([path])=>path),['rule-preview']);
    const request=f.calls[0][1];
    assert.equal(request.action==='script.turn_on',branch==='primary');
    assert.equal(request.music_script==='script.music',branch==='parallel');
    for(const text of [f.note.textContent,example]){
      assert.equal(/Skript kann auch andere Zonen steuern/.test(text),branch!=='none');
    }
    assert.equal(f.accept.checked,false);
  }
});
