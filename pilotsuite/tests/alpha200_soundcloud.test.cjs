'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const web='../pilotsuite/web/';
const P='binary_sensor.p', B='input_boolean.gate', H='input_number.duration', T='timer.delay', C='automation.music';
const M='media_player.player', foreign='input_number.foreign';
const clock=i=>'2027-01-02T10:00:0'+i+'Z';
const number={unit_of_measurement:'s',min:0,max:120,step:1};
const all=n=>[n,...n.children.flatMap(all)],find=(n,f)=>all(n).find(f),words=n=>all(n).map(x=>x.textContent).join(' ');
const step=(kind,label,entity,references=entity?[entity]:[],other={})=>({kind,label,entity,references,...other});
function program(extra={}){
  const steps=[step('trigger','state',P),step('trigger','timer.finished',T),
    step('condition','numeric_state',H),step('action','timer.start',T),
    step('action','script',null,[P,B],{media_source:'SoundCloud',media_via:'controller',media_intent:'ein'}),
    step('action','script',null,[],{media_source:'SoundCloud',media_via:'controller',media_intent:'aus'})];
  // Unsupported variable/template paths do not imply a source-to-target edge.
  return {revision:'a'.repeat(64),managed:false,partial:true,steps,edges:[],
    soundcloud_afterrun:{presence:P,gate:B,timer:T,helper:H,fallback_seconds:15},...extra};
}
async function mount(detail=program(),catalog=null,serviceRequest=null){
  const {prepareHaZones,acceptReadings}=await import(web+'ha-zone-data.mjs');
  const {zoneFacts,showZoneControls,soundCloudInputs}=await import(web+'ha-zone-controls.mjs');
  const {memberIndex}=await import(web+'ha-profile.mjs');
  const rows={entities:[],states:[],areas:[],devices:[],labels:['habitus_zone','room','peer'].map(label_id=>({label_id,name:label_id})),programs:{[C]:detail}};
  if(catalog)rows.music_catalog=catalog;
  function add(entity_id,state,attributes={},labels=['room'],platform=entity_id.split('.')[0]){
    const id=String(rows.entities.length+1).padStart(32,'0');
    rows.entities.push({entity_id,id,labels,platform,hidden_by:null,disabled_by:null,...(platform==='timer'?{value_origin:'timer'}:{})});
    rows.states.push({entity_id,state,attributes,last_updated:clock(0)});
  }
  add('binary_sensor.anchor','off',{device_class:'occupancy'},['room','habitus_zone']);
  add('binary_sensor.peer','off',{device_class:'occupancy'},['peer','habitus_zone']);
  add(P,'on',{device_class:'motion'});add(B,'off',{},['room','peer']);add(H,'0',number,['room','peer']);
  add(T,'idle',{duration:'00:05:00'});add(M,'playing',{source:'TV',supported_features:4},['room','peer'],'sonos');
  add(foreign,'99',number,['peer']);add(C,'on');
  const {zones}=prepareHaZones(rows,'snapshot'),zone=zones[0],facts=new Map(zones.map(z=>[z,zoneFacts(z)]));
  const doc={getElementById:()=>null,createElement:tag=>({
    tag,dataset:{},children:[],ownerDocument:doc,attributes:{},setAttribute(k,v){this.attributes[k]=v;},
    removeAttribute(k){delete this.attributes[k];},get isConnected(){return this===host||!!this.parentElement?.isConnected;},
    append(...nodes){for(const node of nodes){this.children.push(node);node.parentElement=this;}},
    replaceChildren(){for(const n of this.children)n.parentElement=null;this.children=[];},
    get textContent(){return this._text??'';},set textContent(text){this._text=text;this.replaceChildren();},
    querySelector(s){return find(this,n=>s===n.tag||s==='.'+n.className);},
    querySelectorAll(s){return s==='[data-live-caption]'?all(this).filter(n=>n.dataset.liveCaption!==undefined):
      s==='[data-direct-member]'?all(this).filter(n=>n.dataset.directMember):[];},
    get valueAsNumber(){return Number(this.value);},checkValidity(){return true;}
  })};
  const host=doc.createElement('main'),calls=[];let current=true;
  const live=showZoneControls({host,zones,zone,facts,index:memberIndex(zones),labels:new Map(),current:()=>current,visit:()=>true,
    preferences:{section:'detail',module:'mood',defaults:new Map()},
    ...(serviceRequest?{serviceRequest,ref:'ref-readonly'}:{}),
    showMember:id=>calls.push(['member',id]),goRule:id=>calls.push(['rule',id]),format:v=>v.state??'Unbekannt',
    actions:{openQuick:assert.fail,openEntity:(...args)=>calls.push(args)}});
  const row=(id,z=zone)=>z.input.deviceContent.entity_metadata.find(r=>r.entity_id===id);
  const sample=(id,z=zone)=>z.input.scopeAliasInput.preparation.registry_member_links.find(r=>r.entity_id===id).stock_member;
  const update=(id,state,stamp,attributes={})=>{
    const changed=acceptReadings(zones,[{member_id:row(id).member_id,entity_id:id,device_id:null,state,attributes,last_updated:clock(stamp)}]);
    live.readings(changed);return changed;
  };
  const box=find(host,n=>n.dataset.soundcloudInputs!==undefined);
  return {zone,zones,facts,groups:soundCloudInputs(zone,facts.get(zone)),calls,row,sample,box,update,expire:()=>current=false};
}

test('Präsenzstart-Freigabe, Playerzustand, geteilte Zonen und effektive 0 s bleiben getrennt',async()=>{
  const f=await mount();assert.equal(f.groups.size,1);
  assert.equal(f.facts.get(f.zone).moduleRoutes.length,0);
  assert.match(words(f.box),/Mehrere Zonen · room · peer|Mehrere Zonen · peer · room/);
  assert.match(words(f.box),/Gemeldete Freigabe · Aus/);
  assert.match(words(f.box),/Nachlauf-Soll bei passender Abgangsmeldung · 0 s · Expliziter Nullzweig/);
  assert.match(words(f.box),/Ersatzwert 15 s, kein gemessener Ablauf/);
  assert.doesNotMatch(words(f.box),/input_number.foreign|media_player.player/);
  assert.equal(f.sample(M).state,'playing');assert.deepEqual(f.calls,[]);
  const gate=find(f.box,n=>n.tag==='button'&&n.textContent==='Freigabe einschalten');
  gate.onclick(gate);const [row,ready,origin,action,data,guide]=f.calls[0];
  assert.equal(row,f.row(B));assert.equal(origin,gate);assert.equal(action,'input_boolean.turn_on');assert.deepEqual(data,{});assert.equal(guide.state,'off');assert.equal(ready(),true);
  assert.ok(f.update(B,'on',1).has(f.row(B).member_id));
  assert.equal(f.sample(B,f.zones[1]).state,'on');
  assert.equal(ready(),false);assert.match(words(f.box),/Gemeldete Freigabe · Ein/);
  assert.equal(gate.textContent,'Freigabe ausschalten');assert.equal(f.calls.length,1);
  assert.ok(f.update(H,'15',1,number).has(f.row(H).member_id));
  assert.match(words(f.box),/Nachlauf-Soll bei passender Abgangsmeldung · 15 s/);
  assert.doesNotMatch(words(f.box),/Expliziter Nullzweig/);
  assert.ok(f.update(P,'off',1).has(f.row(P).member_id));
  assert.match(words(f.box),/Präsenzquelle.*binary_sensor.p · Frei gemeldet/);
  assert.ok(f.update(B,'unavailable',2).has(f.row(B).member_id));
  assert.ok(f.update(H,'unavailable',2).has(f.row(H).member_id));
  assert.match(words(f.box),/Gemeldete Freigabe · Offen/);
  assert.match(words(f.box),/Nachlauf-Soll bei passender Abgangsmeldung · Wert offen/);
  assert.equal(gate.disabled,true);gate.onclick(gate);assert.equal(f.calls.length,1);
  assert.equal(f.update(B,'on',1).size,0);assert.equal(f.update(H,'0',1,number).size,0);
  assert.match(words(f.box),/Gemeldete Freigabe · Offen/);assert.match(words(f.box),/Wert offen/);
  assert.equal(f.sample(M).state,'playing');
});

test('Nachlaufbindung ohne exakte lokale Helper-/Timer-/Start-/Endbezüge bleibt offen',async()=>{
  const valid=program();
  const mutate=(changes)=>program({soundcloud_afterrun:{...valid.soundcloud_afterrun,...changes}});
  const bad=[mutate({helper:foreign}),mutate({timer:'timer.other'}),mutate({gate:'input_boolean.other'}),
    mutate({fallback_seconds:false}),mutate({fallback_seconds:86401}),program({soundcloud_afterrun:null}),
    program({steps:valid.steps.filter(x=>x.label!=='timer.finished')}),
    program({steps:valid.steps.filter(x=>x.media_intent!=='aus')})];
  for(const detail of bad){
    const f=await mount(detail);assert.match(words(f.box),/Nachlauf-Zuordnung offen/);
    assert.doesNotMatch(words(f.box),/Nachlauf-Soll bei passender Abgangsmeldung/);
    assert.deepEqual(f.calls,[]);
  }
});


const K1='1'.repeat(64),K2='2'.repeat(64),REV='b'.repeat(64),PLAYER='registry:'+String(7).padStart(32,'0');
function musicCatalogue(){return {revision:REV,omitted:1,choices:[{key:K1,title:'Twin'},{key:K2,title:'Twin'}]};}
function musicProgramme(){return program({music_preview:{catalog:REV,binding:'e'.repeat(64),players:[PLAYER],plans:{
  ein:{operation:'favorite',favorite:K2,coordinator:PLAYER,coordinator_open:false,favorite_open:false},
  aus:{operation:'detach',favorite:null,coordinator:null,coordinator_open:true,favorite_open:false}}}});}

test('Native Musikplan und verwerfbare Vorschau: identische Titel, geteilter Player, null Schaltaufrufe',async()=>{
  const f=await mount(musicProgramme(),musicCatalogue());
  const box=find(f.box,n=>n.dataset.musicPreview===C);
  assert.ok(box);assert.match(words(box),/Startplan beim Abruf · Favorit vorgesehen · Katalogtreffer: Twin \(Haushalt offen\)/);
  assert.match(words(box),/Abgangsplan beim Abruf · Aus Gruppe lösen · Koordinator außerhalb/);
  assert.match(words(box),/Zeit-\/Bedingungspfad bleibt offen/);
  const choice=find(box,n=>n.dataset.musicFavorite!==undefined),target=find(box,n=>n.dataset.musicTarget!==undefined);
  assert.ok(choice&&target);assert.equal(choice.children.length,3);assert.equal(target.children.length,2);
  assert.equal(choice.children[1].textContent,'Twin · Variante 1');assert.equal(choice.children[2].textContent,'Twin · Variante 2');
  assert.notEqual(choice.children[1].value,choice.children[2].value);
  assert.match(target.children[1].textContent,/Mehrere Zonen/);
  const note=find(box,n=>n.dataset.musicDraft!==undefined);
  choice.value=K2;target.value=PLAYER;choice.onchange();
  assert.match(note.textContent,/Entwurf · Katalogfavorit Twin · möglicher Player/);
  assert.match(note.textContent,/Katalog-\/Player-Haushalt nicht belegt.*Regelziel nicht bestätigt. Keine Änderung gespeichert./);
  assert.deepEqual(f.calls,[]);
  find(box,n=>n.tag==='button'&&n.textContent==='Vorschau verwerfen').onclick();
  assert.equal(choice.value,'');assert.equal(target.value,'');assert.equal(note.textContent,'Keine Auswahl gespeichert.');
  choice.value=K1;target.value=PLAYER;f.expire();target.onchange();
  assert.equal(note.textContent,'Keine Auswahl gespeichert.');assert.deepEqual(f.calls,[]);
});

test('Fremde Zielbindung, unbekannte Optionen und alte Katalogrevision erzeugen keine Auswahl',async()=>{
  for(const alter of [
    p=>p.music_preview.players=['registry:'+'d'.repeat(32)],
    p=>p.music_preview.plans.ein.favorite='f'.repeat(64),
    p=>p.music_preview.catalog='e'.repeat(64),
    p=>p.music_preview.plans.ein.operation='play_media',
    p=>p.music_preview.plans.ein.favorite_open=true,
  ]){
    const p=musicProgramme();alter(p);const f=await mount(p,musicCatalogue());
    assert.equal(find(f.box,n=>n.dataset.musicPreview!==undefined),undefined);
    assert.match(words(f.box),/Musikwahl aus dem nativen Katalog oder Zielzuordnung derzeit nicht eindeutig lesbar/);assert.deepEqual(f.calls,[]);
  }
  for(const alter of [c=>c.choices[1].key=K1,c=>c.choices[0].title='https://example.invalid/',c=>c.choices[0].title='/private/path',c=>c.choices[0].title='spotify:track:opaque']){
    const c=musicCatalogue();alter(c);const f=await mount(musicProgramme(),c);
    assert.equal(find(f.box,n=>n.dataset.musicPreview!==undefined),undefined);assert.deepEqual(f.calls,[]);
  }
});

test('expliziter Rückleseweg bleibt neutral, veraltete Antwort wird ignoriert',async()=>{
  let pending=[];
  const f=await mount(musicProgramme(),musicCatalogue(),(path,data)=>new Promise(resolve=>pending.push({path,data,resolve})));
  const box=find(f.box,n=>n.dataset.musicPreview===C), choice=find(box,n=>n.dataset.musicFavorite!==undefined),
    target=find(box,n=>n.dataset.musicTarget!==undefined),check=find(box,n=>n.dataset.musicCheck!==undefined),
    verified=find(box,n=>n.dataset.musicVerified!==undefined);
  assert.ok(check&&verified);
  choice.value=K2;target.value=PLAYER;choice.onchange();
  let run=check.onclick(check);assert.equal(pending.length,1);assert.equal(pending[0].path,'zone-services');
  const req=pending[0].data;
  assert.equal(req.mode,'music-choice');assert.equal(req.favorite,K2);assert.equal(req.player,PLAYER);
  assert.equal(req.rule,C);assert.equal(req.catalog,REV);assert.equal(req.binding,'e'.repeat(64));
  assert.equal(req.revision,'a'.repeat(64));assert.equal(req.ref,'ref-readonly');
  const answer=(q)=>({...q,status:'music_choice',native_binding:'unresolved',player_household_binding:'unresolved',effect:'none',write_supported:false,
      plan:{favorite:K1,operation:'blocked'}});
  pending[0].resolve(answer(req));await run;
  assert.match(verified.textContent,/Katalog und lokales Gerät getrennt erneut gefunden · Katalog-\/Player-Haushalt nicht belegt/);
  assert.match(verified.textContent,/Blockiert/);
  assert.match(verified.textContent,/Zuordnung.*weiterhin offen; Gruppenangabe aus ursprünglichem Abruf. Keine Änderung gespeichert/);
  run=check.onclick(check);assert.equal(pending.length,2);
  choice.value=K1;choice.onchange();
  pending[1].resolve(answer(pending[1].data));await run;
  assert.equal(verified.textContent,'');
  run=check.onclick(check);assert.equal(pending.length,3);
  pending[2].resolve({...answer(pending[2].data),favorite:K2});await run;
  assert.match(verified.textContent,/nicht erneut bestätigt/);
  run=check.onclick(check);assert.equal(pending.length,4);
  pending[3].resolve({...answer(pending[3].data),player_household_binding:'confirmed'});await run;
  assert.match(verified.textContent,/nicht erneut bestätigt/);
  run=check.onclick(check);assert.equal(pending.length,5);
  f.expire();pending[4].resolve(answer(pending[4].data));await run;
  assert.doesNotMatch(verified.textContent,/Katalog und lokales Gerät getrennt erneut gefunden · Katalog-\/Player-Haushalt nicht belegt/);
  assert.deepEqual(f.calls,[]);
});

test('Native Dauerwahl zeigt externe Vorgabe und lokale Kandidaten; Identitäten und Lesebelege bleiben getrennt',async()=>{
  let requests=[];
  const f=await mount(musicProgramme(),musicCatalogue(),(path,data)=>new Promise(resolve=>requests.push({path,data,resolve})));
  const box=find(f.box,n=>n.dataset.musicPreview===C),native=find(box,n=>n.dataset.musicNativeHelpers!==undefined),
    check=find(native,n=>n.dataset.musicHelperReview!==undefined),result=find(native,n=>n.dataset.musicHelpersResult!==undefined);
  assert.ok(check&&result);
  const a={entity_id:'input_select.global_fixture',member_id:'registry:'+'a'.repeat(32),option_role:'default-option',zone_label:false,
    current:{kind:'favorite',favorite:K1},remembered:{kind:'favorite',favorite:K1},agrees:true};
  const b={entity_id:'input_select.room_fixture',member_id:'registry:'+'b'.repeat(32),option_role:'inherit-option',zone_label:false,
    current:{kind:'inherit',favorite:null},remembered:{kind:'not_saved',favorite:null},agrees:false};
  const reply=(request,candidates)=>({status:'music_helpers',mapping:'unresolved',native_user_required:true,write_supported:false,
      zone_id:request.zone_id,label_id:request.label_id,catalog:request.catalog,binding:request.binding,review:'2'.repeat(64),candidates});
  let job=check.onclick(check);
  const q=requests[0];assert.equal(q.path,'zone-services');assert.equal(q.data.mode,'music-helpers');assert.equal(q.data.rule,C);
  q.resolve(reply(q.data,[b,a]));await job;
  assert.match(words(result),/Dynamische Controller-Raumzuordnung weiterhin offen/);
  assert.match(words(result),/mehrere Räume können davon abhängen/);
  assert.match(words(result),/Zonenbindung/);
  assert.match(words(result),/Twin · Variante 1/);
  assert.match(words(result),/Kein eigener Speicherwert bei zentraler Vorauswahl; keine Abweichung nachgewiesen/);
  assert.deepEqual(all(result).filter(n=>n.dataset.musicNativeOriginal!==undefined).map(n=>n.dataset.musicNativeOriginal),[a.member_id,b.member_id]);
  assert.deepEqual(f.calls,[]);
  job=check.onclick(check);
  requests[1].resolve(reply(requests[1].data,[a,{...b,entity_id:'script.controller'}]));await job;
  assert.match(words(result),/nicht eindeutig lesbar/);assert.equal(find(result,n=>n.dataset.musicNativeOriginal!==undefined),undefined);
  job=check.onclick(check);f.expire();requests[2].resolve(reply(requests[2].data,[a,b]));await job;
  assert.equal(find(result,n=>n.dataset.musicNativeOriginal!==undefined),undefined);assert.deepEqual(f.calls,[]);
});

test('AP17a: nur exakt gebundener Raumkandidat bevorzugt, Zentrale und Player bleiben getrennt',async()=>{
  let requests=[];
  const f=await mount(musicProgramme(),musicCatalogue(),(path,data)=>new Promise(resolve=>requests.push({path,data,resolve})));
  const box=find(f.box,n=>n.dataset.musicPreview===C),native=find(box,n=>n.dataset.musicNativeHelpers!==undefined),
    check=find(native,n=>n.dataset.musicHelperReview!==undefined),result=find(native,n=>n.dataset.musicHelpersResult!==undefined);
  const a={entity_id:'input_select.global_fixture',member_id:'registry:'+'a'.repeat(32),option_role:'default-option',zone_label:false,
    current:{kind:'favorite',favorite:K1},remembered:{kind:'favorite',favorite:K1},agrees:true};
  const b={entity_id:'input_select.room_fixture',member_id:'registry:'+'b'.repeat(32),option_role:'inherit-option',zone_label:false,
    current:{kind:'inherit',favorite:null},remembered:{kind:'favorite',favorite:K2},agrees:false};
  const c={entity_id:'input_select.other_fixture',member_id:'registry:'+'c'.repeat(32),option_role:'inherit-option',zone_label:true,
    current:{kind:'favorite',favorite:K1},remembered:{kind:'favorite',favorite:K1},agrees:true};
  const hint={member_id:b.member_id,reason:'native_saver_key_matches_controller_room'};
  const reply=(request,room_candidate)=>({status:'music_helpers',mapping:'unresolved',native_user_required:true,write_supported:false,
      zone_id:request.zone_id,label_id:request.label_id,catalog:request.catalog,binding:request.binding,review:'2'.repeat(64),
      candidates:[c,b,a],room_candidate});
  const read=async hint=>{let job=check.onclick(check),q=requests.at(-1);q.resolve(reply(q.data,hint));await job;};
  await read(hint);
  const candidate=find(result,n=>n.dataset.musicRoomCandidate===b.member_id);
  assert.ok(candidate);
  assert.match(words(candidate),/Vermutlicher eigener Zonenwert.*Speicherkennung passt zur Raumkennung der Regel/);
  assert.match(words(candidate),/Controller-Nutzung und ausschließliche Zonenbindung offen/);
  const gap=find(result,n=>n.dataset.musicControllerGap==='unproven');
  assert.ok(gap);
  assert.match(words(gap),/Controller-Nutzung nicht belegt:.*aktuell geladene Skript- oder Vorlagenlogik.*gespeicherten Schlüssel.*Leseweg nicht/);
  assert.match(words(gap),/Sonos-Haushaltsbindung separat nicht belegt/);
  assert.doesNotMatch(words(gap),/Wirkung bestätigt|gesichert verbunden|Player zugeordnet/);
  assert.match(words(candidate),/Auswahl · Zentrale Vorauswahl · Speicher gemeldet · Twin · Variante 2/);
  assert.match(words(candidate),/Eigener Favorit weiterhin im Speicher; tatsächliche Vererbung bleibt offen/);
  assert.doesNotMatch(words(candidate),/Twin · Variante 1/);
  assert.match(words(result),/Vorauswahl, gespeicherter Wert, Startplan und aktuelle Wiedergabe am Player sind getrennte Aussagen/);
  const extra=find(result,n=>n.tag==='details'&&words(n).includes('Weitere native Auswahlhelfer'));
  assert.ok(extra);
  assert.deepEqual(all(result).filter(n=>n.dataset.musicNativeOriginal!==undefined).map(n=>n.dataset.musicNativeOriginal),[a.member_id,b.member_id,c.member_id]);
  assert.deepEqual(all(extra).filter(n=>n.dataset.musicNativeOriginal!==undefined).map(n=>n.dataset.musicNativeOriginal),[c.member_id]);
  assert.equal(f.sample(M).state,'playing');
  assert.deepEqual(f.calls,[]);
  for(const bad of [{...hint,member_id:a.member_id},{...hint,member_id:'registry:'+'d'.repeat(32)},
    {...hint,reason:'proven'},{...hint,room_key:'secret'},false,[],{}]){
    await read(bad);
    assert.match(words(result),/nicht eindeutig lesbar/);assert.equal(find(result,n=>n.dataset.musicNativeOriginal!==undefined),undefined);
    assert.equal(find(result,n=>n.dataset.musicControllerGap!==undefined),undefined);
  }
  await read(null);
  assert.equal(find(result,n=>n.dataset.musicRoomCandidate!==undefined),undefined);
  assert.match(words(find(result,n=>n.dataset.musicControllerGap==='unproven')),/Controller-Nutzung nicht belegt/);
  assert.deepEqual(all(result).filter(n=>n.dataset.musicNativeOriginal!==undefined).map(n=>n.dataset.musicNativeOriginal),[a.member_id,c.member_id,b.member_id]);
  const pending=check.onclick(check);f.expire();requests.at(-1).resolve(reply(requests.at(-1).data,hint));await pending;
  assert.equal(find(result,n=>n.dataset.musicRoomCandidate!==undefined),undefined);
  assert.deepEqual(f.calls,[]);
});
