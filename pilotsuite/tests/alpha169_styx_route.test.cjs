'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const route=(primary,fallback='none',ready=true)=>({primary,fallback,ready});
const question='Was meldet der Sensor?';
const explained={status:'explained',answer:'<b>0 lx</b>'};

async function mount(t,selection){
  const {bindStyx}=await import('../pilotsuite/web/ha-presentation.mjs');
  const {makeStockPresentationDocument}=await import('./new_domain/independent-selected-stock-apprequests.test.mjs');
  const doc=makeStockPresentationDocument(),area=doc.createElement('details'),calls=[];
  doc.body.append(area);
  doc.getElementById=id=>id==='ps-styx'?area:null;
  const scope={zone_id:'zone-a',revision:4,snapshot_id:'snapshot-A',tag:'tag-a'};
  const zone={title:'Werkstatt',scope,programs:[],input:{companions:{},
    scopeAliasInput:{preparation:{registry_member_links:[]}},deviceContent:{entity_metadata:[]}}};
  const view={snapshot_id:scope.snapshot_id,zoneViews:[{projection:{...scope}}]};
  const f={calls,area,scope,current:true,reply:explained};
  t.mock.method(globalThis,'fetch',async(path,init)=>{
    calls.push({path,method:init.method,body:JSON.parse(init.body)});
    if(f.wait)await f.wait.promise;
    return {ok:!f.failed,json:async()=>f.reply};
  });
  const bind=()=>bindStyx(doc,zone,view,'selection',()=>f.current,selection);
  const note=bind();
  area.open=true;
  const find=name=>area.children.find(n=>n.tagName===name);
  const confirm=find('label')?.children.find(n=>n.type==='checkbox');
  const q=find('textarea'),ask=find('button'),notice=area.children.find(n=>n.getAttribute('role')==='status');
  if(q){q.value=question;q.oninput?.();}
  return Object.assign(f,{confirm,q,ask,notice,note,bind,preview:find('pre'),
    accept(){confirm.checked=true;confirm.onchange();}});
}

test('Bundled and legacy Styx retain the exact local request and only display text',async t=>{
  for(const selection of [undefined,route('bundled')])await t.test(selection?.primary??'legacy',async t=>{
    const f=await mount(t,selection);
    assert.equal(f.confirm,undefined);
    assert.match(f.area.textContent,/lokale Modell/);
    await f.ask.onclick();
    assert.deepEqual(f.calls,[{path:'./styx',method:'POST',body:{ref:'selection',zone_id:'zone-a',label_id:'tag-a',
      question,facts:f.preview.textContent}}]);
    assert.equal(f.notice.textContent,explained.answer);
    assert.equal(f.notice.children.length,0);
  });
});

test('Hermes and optional cloud disclose both recipients before one confirmed question, including actual fallback',async t=>{
  const f=await mount(t,route('hermes','ollama_cloud'));
  assert.match(f.area.textContent,/Hermes/);
  assert.match(f.area.textContent,/Werkzeuge|Fähigkeiten/);
  assert.match(f.area.textContent,/Ausweichziel.*Ollama Cloud/);
  assert.doesNotMatch(f.area.textContent,/nur.*lokale Modell|nichts ausführen/i);
  assert.ok(f.confirm&&!f.confirm.checked);
  await f.ask.onclick();assert.equal(f.calls.length,0);
  f.accept();
  f.reply={...explained,provider:'ollama_cloud',fallback_used:true};
  const first=f.ask.onclick();await f.ask.onclick();await first;
  assert.deepEqual(f.calls,[{path:'./styx',method:'POST',body:{ref:'selection',zone_id:'zone-a',label_id:'tag-a',
    question,facts:f.preview.textContent,route:{primary:'hermes',fallback:'ollama_cloud'},confirmed:true}}]);
  assert.match(f.notice.textContent,/Ausweichziel.*Ollama Cloud/);
  assert.ok(f.notice.textContent.includes(explained.answer));
  assert.equal(f.confirm.checked,false);
  await f.ask.onclick();assert.equal(f.calls.length,1);
});

test('Every change of question, facts or open selection retires consent even with bundled primary',async t=>{
  const f=await mount(t,route('bundled','ollama_local'));
  assert.match(f.area.textContent,/Ausweichziel.*Ollama/);
  for(const change of [()=>{f.q.value+=' Neu';f.q.oninput();},()=>f.note('motion','2 Quellen'),
    ()=>f.note('motion',''),()=>{f.area.open=false;f.area.ontoggle();f.area.open=true;}]){
    f.accept();change();assert.equal(f.confirm.checked,false);
    await f.ask.onclick();assert.equal(f.calls.length,0);
  }
  f.reply={...explained,provider:'bundled',fallback_used:false};
  f.accept();await f.ask.onclick();
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0].body.question,f.q.value);
  assert.equal(f.calls[0].body.facts,f.preview.textContent);
  assert.match(f.notice.textContent,/mitgeliefert/i);
});

test('Configuration issues keep the evidence visible without dispatch or arbitrary recipient names',async t=>{
  for(const [i,s] of [route('hermes','none',false),route('unknownTarget'),route('bundled','hermes'),null,
    {primary:'ollama_local',fallback:'none',ready:1}].entries())await t.test(String(i),async t=>{
    const f=await mount(t,s);
    f.note('history','Ein Beleg');
    assert.match(f.preview.textContent,/Ein Beleg/);
    assert.match(f.area.textContent,/Konfiguration/);
    assert.doesNotMatch(f.area.textContent,/unknownTarget/);
    assert.ok(!f.ask||f.ask.disabled);
    await f.ask?.onclick?.();assert.equal(f.calls.length,0);
  });
});

test('An old reply cannot cross a question, evidence, selection, route or scope change',async t=>{
  for(const [reason,change] of Object.entries({
    question:f=>{f.q.value+=' Neu';},preview:f=>{f.preview.textContent+=' andere Auswahl';},
    evidence:f=>{f.note('habitus','anderes Fenster');f.note('habitus','');},
    route:(_,s)=>{s.fallback='ollama_cloud';},revision:f=>{f.scope.revision++;},
    detached:f=>f.bind(),retired:f=>{f.current=false;}
  }))await t.test(reason,async t=>{
    const s=route('ollama_local'),f=await mount(t,s);
    f.wait=Promise.withResolvers();f.reply={...explained,provider:'ollama_local',fallback_used:false};
    f.accept();const job=f.ask.onclick();
    assert.equal(f.calls.length,1);
    change(f,s);f.wait.resolve();await job;
    assert.ok(!f.notice.textContent.includes(explained.answer));
    assert.ok(!f.area.textContent.includes(explained.answer));
  });
});

test('Mismatched or missing route receipts never display an answer or start another request',async t=>{
  const f=await mount(t,route('ollama_cloud','bundled'));
  for(const reply of [explained,{...explained,provider:'hermes',fallback_used:false},
    {...explained,provider:'bundled',fallback_used:false},{...explained,provider:'ollama_cloud',fallback_used:true}]){
    f.reply=reply;
    f.accept();await f.ask.onclick();
    assert.ok(!f.notice.textContent.includes(explained.answer));
    assert.equal(f.confirm.checked,false);
  }
  assert.equal(f.calls.length,4);
});

test('The local Ollama service is a separate recipient and an earlier confirmation cannot cover an edited question',async t=>{
  const f=await mount(t,route('ollama_local'));
  assert.match(f.area.textContent,/Empfänger · Ollama \(lokaler Dienst\) · Kein Ausweichziel/);
  f.accept();f.q.value='Neue Frage';await f.ask.onclick();
  assert.equal(f.calls.length,0);
  assert.equal(f.confirm.checked,false);
  f.reply={...explained,provider:'ollama_local',fallback_used:false};
  f.accept();await f.ask.onclick();
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0].body.question,'Neue Frage');
  assert.match(f.notice.textContent,/Ollama \(lokaler Dienst\)/);
  assert.ok(f.notice.textContent.includes(explained.answer));
  assert.equal(f.confirm.checked,false);
});

test('Styx trennt Katalog, Chatversand und offenen Ausgang ohne automatische Wiederholung',async t=>{
  const f=await mount(t,route('hermes'));
  f.failed=true;
  for(const [status,reason] of [
    ['model_busy',/Styx bearbeitet.*Keine Frage gesendet/],['hermes_catalog_tls',/TLS/],['hermes_catalog_auth',/Zugriff/],
    ['hermes_catalog_unavailable',/nicht erreichbar/],['hermes_catalog_invalid',/nicht auswertbar/],
    ['hermes_model_missing',/Modell fehlt/],['hermes_chat_auth',/Chat.*Zugriff/],
    ['hermes_chat_tls',/Chat.*TLS/],['model_unconfirmed',/Verarbeitung durch Hermes ist möglich/],
    ['unexpected',/Verarbeitung durch Hermes ist möglich/]
  ]){
    f.reply={status,detail:'internal raw response'};
    const before=f.calls.length;
    f.accept();await f.ask.onclick();
    assert.match(f.notice.textContent,reason);
    assert.doesNotMatch(f.notice.textContent,/internal raw response/);
    if(status.startsWith('hermes_catalog_')||status==='hermes_model_missing'){
      assert.match(f.notice.textContent,/Keine Frage an Hermes gesendet/);
      assert.doesNotMatch(f.notice.textContent,/Verarbeitung durch Hermes ist möglich/);
    }
    assert.equal(f.confirm.checked,false);
    await f.ask.onclick();
    assert.equal(f.calls.length,before+1);
  }
});
