const test=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('../pilotsuite/web/ha-profile.mjs');
const learn=()=>import('../pilotsuite/web/ha-insights.mjs');
const light={domain:'light',label:'Licht',entity_id:'light.desk',member_id:'registry:'+'a'.repeat(32)};
const other={...light,entity_id:'light.floor',member_id:'registry:'+'b'.repeat(32)};
function zone(title,rows){return {scope:{zone_id:title},title,input:{deviceContent:{entity_metadata:rows}}};}
const z=zone('A',[light,other]),y=zone('B',[other]);

test('HomeKit nach Direktaktion hält die Karte am frischen Modulöffner ohne erneuten Abruf',async()=>{
 const {deviceSheetOrigin}=await import('../pilotsuite/web/ha-presentation.mjs');
 const opener={dataset:{cardOrigin:'homekit'},isConnected:true,closest:()=>null,checkVisibility:()=>true};
 let active=true;
 const host={querySelector:selector=>{
   assert.equal(selector,'[data-active="homekit"] .ps-service > button[data-card-origin="homekit"]');
   return active?opener:null;
 }};
 const pick=()=>deviceSheetOrigin('homekit',light.member_id,null,host,null,null);
 assert.equal(pick(),opener);
 active=false;assert.equal(pick(),null);
 active=true;opener.disabled=true;assert.equal(pick(),null);
 opener.disabled=false;opener.isConnected=false;assert.equal(pick(),null);
 opener.isConnected=true;opener.checkVisibility=()=>false;assert.equal(pick(),null);
});

test('Gerätekarte nach Direktaktion bleibt am identischen Öffner in Zone, Segment oder Brain',async()=>{
 const {deviceSheetOrigin}=await import('../pilotsuite/web/ha-presentation.mjs');
 const id=light.member_id;
 const button=()=>({isConnected:true,closest:()=>null,checkVisibility:()=>true});
 const zone=button(),name=button(),segment=button(),brain=button(),marker=button();
 marker.getAttribute=key=>key==='data-brain-member'?id:null;
 const neighbor=button();
 neighbor.getAttribute=()=>other.member_id;
 const local={dataset:{directMember:id},querySelector:key=>key==='.ps-z-name'?name:zone};
 const zoneHost={querySelector:()=>segment},panel={querySelector:()=>brain,querySelectorAll:()=>[neighbor,marker]};
 const saved={member_id:id,segmentMember:id};
 const pick=(surface,restored=true)=>deviceSheetOrigin(surface,id,local,zoneHost,panel,restored&&saved);
 assert.equal(pick('zone'),zone);assert.equal(pick('name'),name);
 assert.equal(pick('segment'),segment);assert.equal(pick('brain'),brain);
 assert.equal(pick('brain-marker'),marker);
 assert.equal(pick('segment-point'),segment);assert.equal(pick('brain-point'),brain);
 assert.equal(pick('segment-point',false),null);assert.equal(pick('brain-point',false),null);
 marker.isConnected=false;
 assert.equal(pick('brain-marker'),null);
 marker.isConnected=true;
 assert.equal(pick('segment',false),null);assert.equal(pick('brain',false),null);
 saved.segmentMember=other.member_id;
 assert.equal(pick('segment'),null);assert.equal(pick('brain'),brain);
 saved.member_id=other.member_id;
 assert.equal(pick('segment-point'),null);assert.equal(pick('brain-point'),null);
 assert.equal(pick('brain'),null);assert.equal(pick('brain-marker'),null);assert.equal(pick('other'),null);
 local.dataset.directMember=other.member_id;
 assert.equal(pick('name'),null);assert.equal(pick('zone'),null);
 local.dataset.directMember=id;
 name.disabled=true;zone.checkVisibility=()=>false;
 assert.equal(pick('name'),null);assert.equal(pick('zone'),null);
 zone.checkVisibility=()=>true;zone.isConnected=false;
 assert.equal(pick('zone'),null);
});

test('Übersicht vergleicht bestätigte IDs, trennt fehlende, ersetzte und geteilte Geräte',async()=>{
 const {catalogMatch,memberIndex}=await load(),idx=memberIndex([z,y]);
 assert.deepEqual(catalogMatch(light.entity_id,{member:light.member_id},idx),['single','A']);
 assert.deepEqual(catalogMatch(other.entity_id,{member:other.member_id},idx),['shared','A · B']);
 assert.equal(catalogMatch(other.entity_id,{member:light.member_id},idx)[0],'conflict');
 assert.equal(catalogMatch(other.entity_id,{member:null},idx)[0],'unknown');
 assert.equal(catalogMatch('light.new',{member:'registry:'+'c'.repeat(32)},idx)[0],'outside');
 assert.equal(catalogMatch(other.entity_id,{member:other.member_id},null)[0],'unknown');
});
test('Mehrfachzuordnung behält pro Zone eigene Ansicht und nur eine Geräteidentität',async()=>{
 const {memberIndex}=await load(),idx=memberIndex([z,y]);assert.equal(idx.size,2);
 assert.equal(idx.get(other.entity_id).length,2);
});
test('Herkunft erklärt W und kWh ohne Verbrauch oder Unabhängigkeit zu erfinden',async()=>{
 const {originText}=await load();
 assert.match(originText('integration','kWh'),/abgeleitet/i);
 assert.match(originText('template','W'),/Leistung/);
 assert.match(originText('mqtt','kWh'),/Energie/);
 assert.match(originText(null,'W'),/unbekannt/);
 assert.doesNotMatch(originText('mqtt','W'),/unabhängige Messung/);
 assert.doesNotMatch(originText('template','Wh'),/Leistung/);
});
test('Medien verwenden nur explizite Merkmale und aktuelle Werte',async()=>{
 const {mediaOptions}=await load();
 const a={supported_features:4+8+65536+1,volume_level:0,is_volume_muted:false,sound_mode_list:['Sprache','Musik']};
 assert.deepEqual(mediaOptions('playing',a),{level:0,muted:false,modes:['Sprache','Musik'],transport:'media_pause'});
 for(const s of ['unavailable','unknown','standby','off',undefined])assert.deepEqual(mediaOptions(s,a),{});
 for(const k of ['assumed_state','restored'])assert.deepEqual(mediaOptions('playing',{...a,[k]:null}),{});
 assert.deepEqual(mediaOptions('paused',{...a,supported_features:0}),{});
 assert.deepEqual(mediaOptions('playing',{supported_features:12,volume_level:false,is_volume_muted:0}),{});
});
test('Die Übersicht lässt geteilte und nicht bestätigte Sensoren aus',async()=>{
 const {candidates}=await learn(),a=zone('A',[light,other]),b=zone('B',[other]);
 const pick=candidates({eligible:[other.member_id,light.member_id],zones:[a,b]},a);
 assert.deepEqual(pick.lights.map(e=>e.id),[light.member_id]);
 assert.deepEqual(candidates({eligible:[],zones:[a,b]},b).lights,[]);
});
test('Nachlauf öffnet nur das eindeutige Zonenlicht und liest erst nach Klick, Rückweg bleibt am Auslöser',async t=>{
 const {bindInsights}=await learn();
 const doc={getElementById:id=>id==='ps-insights'?panel:null,createElement:tag=>({
  tag,ownerDocument:doc,isConnected:true,children:[],textContent:'',
  append(child){this.children.push(child);},replaceChildren(){this.children=[];},
  setAttribute(key,x){this[key]=x;},removeAttribute(key){delete this[key];}
 })};
 const panel=doc.createElement('details'),all=n=>[n,...n.children.flatMap(all)];
 const find=label=>all(panel).find(n=>n.textContent===label);
 const shared={...light,entity_id:'light.shared',member_id:'registry:'+'c'.repeat(32)};
 const a=zone('A',[light,other,shared]),b=zone('B',[shared]);
 const view={zones:[a,b],layout_ref:'layout',eligible:[light,other,shared].map(m=>m.member_id)};
 const evidence=new Map(),origin=doc.createElement('button'),requests=[];
 let focus,current=true,signal;
 const visit=n=>{focus=n;return true;};
 const report={status:'insights',complete:false,coverage:'limited',mode:'habitus',start_us:0,end_us:900e6,
  streams:2,first_common_us:1,starts:1,with_light:1,reference:0,eligible:0,omitted:0,
  return_seconds:[59],timeline:[[1,'presence','on'],[2,'light','on']]};
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  requests.push([url,JSON.parse(options.body)]);
  signal=options.signal;
  return {ok:true,json:async()=>report};
 });
 const ui=bindInsights(doc,view,a,()=>current,assert.fail,assert.fail,(mode,text)=>evidence.set(mode,text));
 const select=all(panel).find(n=>n.tag==='select'),go=find('Präsenz und Licht vergleichen');
 const back=()=>find('Zurück zum Nachlaufhelfer');
 assert.deepEqual(ui.lights.map(l=>l.id),[light.member_id,other.member_id]);
 assert.equal(ui.openAfterrun(shared.member_id,origin,visit),false);
 assert.equal(panel.open,false);
 assert.ok(ui.openAfterrun(other.member_id,origin,visit));
 assert.equal(panel.open,true);assert.equal(focus,go);
 assert.equal(select.value,other.member_id);assert.deepEqual(requests,[]);
 await go.onclick();
 assert.deepEqual(requests,[['./insights',{ref:'layout',mode:'habitus',members:[other.member_id]}]]);
 assert.ok(evidence.get('habitus'));assert.ok(find('Zonenpräsenz und Licht · 15 Minuten'));
 const next=doc.createElement('button');
 assert.ok(ui.openAfterrun(light.member_id,next,visit));
 assert.equal(select.value,light.member_id);assert.equal(requests.length,1);
 assert.equal(evidence.get('habitus'),'');assert.equal(find('Zonenpräsenz und Licht · 15 Minuten'),undefined);
 back().onclick();assert.equal(focus,next);
 // The mock resolves even after abort. The stale reply must not refill the new comparison.
 assert.ok(ui.openAfterrun(other.member_id,next,visit));
 const pending=go.onclick();assert.ok(go.disabled);
 assert.ok(ui.openAfterrun(light.member_id,origin,visit));
 assert.equal(signal.aborted,true);await pending;
 assert.equal(select.value,light.member_id);assert.equal(go.disabled,false);
 assert.equal(evidence.get('habitus'),'');assert.equal(find('Zonenpräsenz und Licht · 15 Minuten'),undefined);
 select.value=other.member_id;select.onchange();
 assert.ok(back().hidden);back().onclick();assert.equal(focus,go);
 assert.ok(ui.openAfterrun(light.member_id,origin,visit));
 const inFlight=go.onclick();assert.equal(go.disabled,true);
 origin.isConnected=false;back().onclick();
 assert.ok(focus===select,'Ein abgelöster Helfer muss bei laufendem Vergleich zur Lichtwahl führen');
 assert.ok(back().hidden);assert.equal(select.value,light.member_id);
 await inFlight;
 assert.ok(evidence.get('habitus'));assert.equal(go.disabled,false);
 origin.isConnected=true;
 assert.ok(ui.openAfterrun(light.member_id,origin,visit));
 origin.isConnected=false;back().onclick();assert.equal(focus,go);
 assert.equal(ui.openAfterrun(light.member_id,origin,visit),false);
 assert.ok(ui.openAfterrun(light.member_id,next,visit));
 panel.open=false;panel.ontoggle();assert.ok(back().hidden);
 current=false;back().onclick();assert.equal(focus,go);
 assert.equal(ui.openAfterrun(light.member_id,next,visit),false);
 assert.equal(requests.length,3);
});
test('Keine erfundenen Wege, überzähligen Richtungen oder Vollständigkeitsbelege',async()=>{
 const {validResult}=await learn();
 const r={status:'insights',complete:false,coverage:'limited',mode:'motion',start_us:0,end_us:21600e6,
  streams:2,first_common_us:1,rises:{A:2,B:2},pairs:[['A','B',2],['B','A',1]]};
 const ok=p=>validResult({...r,...p},'motion',[{zone:'A'},{zone:'B'}]);
 assert(ok({}));
 for(const p of [{rises:{A:1,B:1}},{pairs:[['A','C',1]]},{pairs:[['B','A',1],['B','A',1]]},{pairs:[['A','B',3]]},
  {complete:true},{first_common_us:null},{first_common_us:-1},{end_us:r.end_us+1}]){
  assert.equal(ok(p),false,JSON.stringify(p));
 }
});
test('Lichtvergleich akzeptiert keine unterstellte Abdeckung oder falsch datierte Wechsel',async()=>{
 const {validResult}=await learn();
 const r={status:'insights',complete:false,coverage:'gaps',mode:'habitus',start_us:0,end_us:900e6,
  streams:2,first_common_us:1,starts:1,with_light:1,reference:0,eligible:0,omitted:0,
  return_seconds:[59],timeline:[[1,'presence','on'],[2,'light','on']]};
 const ok=p=>validResult({...r,...p},'habitus',[{zone:'A'}]);
 assert(ok({}));
 for(const p of [{eligible:1},{with_light:2},{timeline:[[900e6+1,'light','on']]},
  {timeline:r.timeline.toReversed()},{return_seconds:[0]}])assert.equal(ok(p),false);
});
test('Liveziel bleibt bei der ausgewählten HA-Kamera. Freigabe löst das konkrete Video.',async()=>{
 const {master,disposeVideo}=await import('../pilotsuite/web/ha-camera.mjs');
 const id='camera.stub',path='/api/hls/'+'a'.repeat(64)+'/master_playlist.m3u8';
 const reply={status:'live',entity_id:id,path};
 assert.equal(master(reply,id),path);assert.equal(master(reply,'camera.other'),null);
 for(const p of ['https://other.invalid/',path+'\n',path+'?q=1'])assert.equal(master({...reply,path:p},id),null);
 const calls=[],video={pause(){calls.push('pause')},removeAttribute(n){calls.push(n)},load(){calls.push('load')},remove(){calls.push('remove')}};
 disposeVideo(video);
 assert.equal(video.srcObject,null);assert.deepEqual(calls,['pause','src','load','remove']);
});

test('Wiedergabe und Stimmung folgen der Live-Meldung, alte Klangoptionen lösen keine Vorschau aus',async()=>{
 const {mediaOptions,profileFor}=await load();
 const {prepareHaZones,acceptReadings}=await import('../pilotsuite/web/ha-zone-data.mjs');
 const features=1+4+8+16384+65536,attrs={supported_features:features,volume_level:0,
   is_volume_muted:false,sound_mode_list:['Sprache','Musik']};
 const stamp=i=>'2026-12-01T12:00:0'+i+'Z';
 const members=['binary_sensor.main','media_player.amp'];
 const v=prepareHaZones({labels:['habitus_zone','a'].map(label_id=>({label_id})),areas:[],devices:[],
   entities:members.map((entity_id,i)=>({entity_id,id:'ab'[i].repeat(32),hidden_by:null,disabled_by:null,
     labels:i?['a']:['habitus_zone','a']})),
   states:members.map((entity_id,i)=>({entity_id,last_updated:stamp(0),state:i?'playing':'on',
     attributes:i?attrs:{device_class:'occupancy'}}))},'snapshot');
 const a=v.zones[0],row=a.input.deviceContent.entity_metadata[0],id=row.member_id;
 const all=n=>[n,...n.children.flatMap(all)];
 const doc={activeElement:null,getElementById:key=>key==='ps-profile'?profile:null,
   createElement:tag=>({tag,children:[],ownerDocument:doc,textContent:'',setAttribute(){},
     get isConnected(){return this===root||this===profile||!!this.parentElement?.isConnected;},
     append(c){this.children.push(c);c.parentElement=this;},
     replaceChildren(){for(const c of this.children)c.parentElement=null;this.children=[];},
     contains(t){return all(this).includes(t);},focus(options){doc.activeElement=this;doc.focusOptions=options;}})};
 const profile=doc.createElement('details'),root=doc.createElement('section'),li=doc.createElement('li'),
   tools=doc.createElement('div');
 root.append(li);li.append(tools);
 root.querySelectorAll=()=>[li];li.getAttribute=()=>id;li.querySelector=sel=>sel==='.ps-tools'?tools:null;
 const calls=[],seen=[];
 const f=profileFor(v).bind(root,a,()=>true,()=>{},{
   openEntity:(m,scope,b,action,data)=>calls.push([m,action,data])},entry=>entry.state);
 f.mood.watch(choice=>seen.push([choice?.value,choice?.player&&a.cardReadings.get(choice.player)]));
 const [player,mood]=all(profile).filter(x=>x.tag==='select');
 player.value=id;mood.value='Ruhe';mood.selectedIndex=1;mood.onchange();
 const find=text=>all(tools).find(e=>e.textContent===text);
 const panel=all(tools).find(e=>e.className==='ps-sound');
 panel.open=true;
 const old=find('Pause prüfen'),mute=find('Stummschalten prüfen'),mode=find('Klangmodus prüfen');
 assert.ok(old&&mute&&mode&&find('Lautstärke prüfen'));
 old.focus();
 function update(i,state,media_info){
   const changes=acceptReadings(v.zones,[{entity_id:row.entity_id,member_id:id,device_id:null,
     last_updated:stamp(i),state,attributes:{},...(media_info?{media_info}:{})}]);
   f.refresh(changes);
 }
 update(1,'paused');
 assert.deepEqual(a.sounds.get(id),mediaOptions('paused',{supported_features:features}));
 assert.equal(panel.open,true);
 assert.equal(find('Pause prüfen'),undefined);
 assert.ok(!find('Stummschalten prüfen')&&!find('Lautstärke prüfen')&&!find('Klangmodus prüfen'));
 const play=find('Fortsetzen prüfen');
 assert.ok(play);
 assert.equal(doc.activeElement.tag,'summary');
 assert.equal(doc.focusOptions.preventScroll,true);
 old.onclick();mute.onclick();mode.onclick();
 assert.deepEqual(calls,[]);
 assert.deepEqual(seen.at(-1),['Ruhe','Pausiert']);
 assert.ok(all(profile).some(n=>n.textContent.includes('Ruhe')&&n.textContent.includes('Pausiert')));
 update(2,'paused');
 assert.equal(play,find('Fortsetzen prüfen'));
 play.onclick();assert.deepEqual(calls,[[row,'media_player.media_play',{}]]);
 update(3,'unavailable');
 assert.equal(find('Fortsetzen prüfen'),undefined);
 play.onclick();assert.equal(calls.length,1);
 assert.ok(all(profile).some(n=>n.textContent.includes('Ruhe')&&n.textContent.includes('unavailable')));
 update(4,'playing');assert.ok(find('Pause prüfen'));assert.equal(calls.length,1);
 const pending=find('Pause prüfen');
 update(5,'playing',{members:null,volume_level:0});
 assert.equal(find('Pause prüfen'),undefined);
 assert.ok(find('Lautstärke prüfen'));
 pending.onclick();assert.equal(calls.length,1);
 update(6,'paused',{members:[id]});
 assert.equal(find('Fortsetzen prüfen'),undefined);
 update(7,'playing');
 assert.equal(find('Pause prüfen'),undefined);
});

test('Brain-Linie bindet Regel, Revision und optionalen Zweig an genau eine Zone im aktiven Snapshot',async()=>{
  const {brainLineRule}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  const id='automation.same',revision='b'.repeat(64),member='registry:'+'2'.repeat(32);
  const owner=zone_id=>{
    const scope={zone_id,revision:'current',snapshot_id:'sample'};
    const row={entity_id:id,member_id:member,domain:'automation',snapshot_id:scope.snapshot_id,label:'Licht'};
    const graph={scope,rule_id:id,rule_revision:revision,edges:[{edge_id:'e0'},{edge_id:'e1'}]};
    const program={row,graph,startRevision:revision};
    const rule={row,id,member,revision,program};
    return {scope,programs:[program],rule};
  };
  const a=owner('A'),b=owner('B');
  const pick=(s,r=a.rule,e='e1')=>brainLineRule(a,[r],s,id,revision,e);
  assert.equal(pick({...a.scope}),a.rule);
  assert.equal(pick(a.scope,a.rule,null),a.rule);
  assert.equal(pick(b.scope),null);
  assert.equal(pick(a.scope,b.rule),null);
  assert.equal(pick(a.scope,a.rule,'e2'),null);
  assert.equal(pick({...a.scope,revision:'old'}),null);
  assert.equal(pick({...a.scope,snapshot_id:'old'}),null);
  assert.equal(brainLineRule(a,[a.rule,b.rule],a.scope,id,revision),null);
  assert.equal(brainLineRule(a,[a.rule],a.scope,id,'a'.repeat(64)),null);
  const {graph}=a.programs[0];
  graph.scope=b.scope;
  assert.equal(pick(a.scope),null);
  graph.scope=a.scope;
  graph.edges.push({edge_id:'e1'});
  assert.equal(pick(a.scope),null);
  a.programs[0].graph=null;
  assert.equal(pick(a.scope),null);
  assert.equal(pick(a.scope,a.rule,null),a.rule);
});
