const test=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('../pilotsuite/web/ha-profile.mjs');

function mount(){
  const doc={createElement(tag){
    return {tag,ownerDocument:doc,attrs:{},children:[],
      setAttribute(k,v){this.attrs[k]=String(v);},
      append(node){this.children.push(node);},
      replaceChildren(){this.children=[];},
      set innerHTML(_){assert.fail('Nur Text aus HA übernehmen');}
    };
  }};
  return doc.createElement('div');
}
const walk=root=>[root,...root.children.flatMap(walk)];
const nodes=(root,tag)=>walk(root).filter(item=>item.tag===tag);
const text=root=>walk(root).map(item=>item.textContent).filter(Boolean).join(' ');
const base='/dashboard-sprachausgabe/';

test('Gemeldete Studioseiten öffnen einmal das Original, mit den wichtigsten Zielen zuerst',async()=>{
  const {communicationDesk}=await load(),host=mount();
  const pages=['nachrichtenstudio','rueckmeldungen','profile','zonen','nachrichten-wegweiser','uebersicht',
    'stimmen','geraete','haushalt','ausgabe-einstellungen','ereignisse','dokumentation','multimedia','rueckmeldungen-hilfe'];
  const data={pages:[...pages.toReversed(),'nachrichtenstudio']};
  const before=structuredClone(data);
  communicationDesk(host,data);
  const links=nodes(host,'a');
  assert.equal(links.length,pages.length);
  assert.deepEqual(links.slice(0,4).map(n=>n.attrs.href),pages.slice(0,4).map(p=>base+p));
  assert.deepEqual(links.map(n=>n.attrs.href).sort(),pages.map(p=>base+p).sort());
  for(const a of links){
    assert.equal(a.attrs.target,'_blank');
    assert.equal(a.attrs.rel,'noopener noreferrer');
    assert.equal(a.attrs.referrerpolicy,'no-referrer');
    assert.ok(text(a).trim());
  }
  for(const word of [/Nachrichtenstudio/,/Rückmeldungen/,/Journal/,/Sprachprofile/,/Habituszonen/,
    /Ablauf/,/prüf/i,/freig/i,/Versand/,/keine Zustellung/,/neuen Tab/])assert.match(text(host),word);
  assert.deepEqual(data,before);
});

test('Nur exakt gelieferte, bekannte Seiten bleiben nach Aktualisierung erreichbar',async()=>{
  const {communicationDesk}=await load(),host=mount();
  communicationDesk(host,{pages:['profile']});
  assert.equal(nodes(host,'a').length,1);
  communicationDesk(host,{pages:['zonen','zonen','/zonen',' Zonen','profile ','../profile','//example.invalid',
    'https://example.invalid','nachrichtenstudio?text=abc','zonen#test','%7Aonen','constructor',null,['profile']]});
  assert.deepEqual(nodes(host,'a').map(n=>n.attrs.href),[base+'zonen']);
  for(const data of [{pages:'profile'},{pages:[]},null]){
    communicationDesk(host,data);
    assert.equal(nodes(host,'a').length,0);
    assert.match(text(host),/keine .*gemeldet/i);
  }
});

test('Kanäle und Sprecher sind einzeln aufklappbar, ohne Versand oder Übernahme von Nachrichten',async()=>{
  const {communicationDesk}=await load(),host=mount();
  communicationDesk(host,{pages:['nachrichtenstudio'],channels:[
    {label:'Kanal',value:'Mobil'},{label:'Kanal',value:'<b>Flur</b>'}],
    speakers:[{label:'Sprecher A',value:'Stimme 1'}],message:'privater Entwurf',history:['altes Journal']});
  const sections=nodes(host,'details');
  assert.equal(sections.length,2);
  assert.ok(sections.every(n=>!n.open&&n.children[0].tag==='summary'));
  assert.match(text(sections[0]),/Kanäle.*2.*Kanal.*Mobil.*Kanal.*<b>Flur<\/b>/);
  assert.match(text(sections[1]),/Sprecher.*1.*Sprecher A.*Stimme 1/);
  assert.doesNotMatch(text(host),/privater Entwurf|altes Journal/);
  assert(!walk(host).some(n=>n.onclick||n.onsubmit||['form','button','input','textarea','iframe','audio'].includes(n.tag)));
  communicationDesk(host,{pages:['rueckmeldungen']});
  assert.equal(nodes(host,'details').length,0);
  assert.doesNotMatch(text(host),/Stimme 1|Mobil/);
});

test('Zonenübergreifende Einstellungen trennen Null, unbekannt, nicht verfügbar und fehlende Meldung',async()=>{
  const {communicationDesk}=await load(),host=mount();
  const values=[0,'unknown','unavailable',null,12.5,'Standard'];
  communicationDesk(host,{settings:values.map((value,i)=>({id:'s'+i,label:'Vorgabe '+i,value,unit:i===5?null:'%'}))});
  assert.equal(nodes(host,'a').length,0);
  assert.match(text(host),/zonenübergreifend/i);
  assert.deepEqual(nodes(host,'dt').map(n=>n.textContent),values.map((_,i)=>'Vorgabe '+i));
  assert.deepEqual(nodes(host,'dd').map(n=>n.textContent),['0 %','Unbekannt','Nicht verfügbar','Keine Meldung','12.5 %','Standard']);
});

test('Fehlende oder ungültige Daten erzeugen keine Werte, Nachrichten oder Ziele',async()=>{
  const {communicationDesk}=await load(),host=mount();
  communicationDesk(host,{pages:{profile:true},channels:[null,{label:' ',value:'fremd'}],speakers:'fremd',
    settings:[{id:'a',label:'Lautstärke',value:Infinity,unit:'%'},{id:'b',label:'Text',value:{message:'fremd'}}]});
  assert.equal(nodes(host,'a').length,0);
  assert.doesNotMatch(text(host),/fremd|\[object|undefined|NaN|Infinity|0 %/);
});

test('Studio, Rückmeldungen, hausweite Profile und weitere Seiten haben getrennte Ziele',async()=>{
  const {communicationDesk}=await load(),host=mount();
  const data={pages:['dokumentation','nachrichtenstudio','profile','zonen','rueckmeldungen','stimmen','stimmen'],
    channels:[{label:'Mobil',value:'phone'}],speakers:[{label:'Büro',value:'box'}],
    settings:[{id:'input_select.habituszonen_ansageziel',label:'Ansageziel',value:'Haus'}],
    sender:'Privat',target:'Fremdes Ziel',message:'Interner Text'};
  communicationDesk(host,data);
  const area=name=>walk(host).find(n=>n.className===name);
  const desk=area('ps-communication-studio'),house=area('ps-communication-house');
  assert.equal(desk?.tag,'section');assert.equal(house?.tag,'section');
  assert.deepEqual(nodes(desk,'a').map(n=>n.attrs.href),[base+'nachrichtenstudio',base+'rueckmeldungen']);
  assert.match(text(desk),/Nachricht vorbereiten.*Absender.*Ziel.*prüf.*Freigabe.*keine Zustellung/s);
  assert.match(text(desk),/Kanäle.*1.*Mobil.*Sprecher.*1.*Büro/);
  assert.doesNotMatch(text(desk),/Ansageziel|Privat|Fremdes Ziel|Interner Text/);
  assert.deepEqual(nodes(house,'a').map(n=>n.attrs.href),[base+'profile',base+'zonen']);
  assert.match(text(house),/Zonenübergreifende Einstellungen.*Ansageziel.*Haus/);
  const extra=area('ps-communication-more');
  assert.equal(extra?.tag,'details');assert.ok(!extra.open);
  assert.match(text(extra.children[0]),/Weitere.*2/);
  assert.deepEqual(nodes(extra,'a').map(n=>n.attrs.href).sort(),[base+'dokumentation',base+'stimmen']);
  communicationDesk(host,{pages:['rueckmeldungen']});
  assert.equal(nodes(host,'details').length,0);
  assert.equal(nodes(host,'a').length,1);
  assert.doesNotMatch(text(host),/Nachricht vorbereiten|Absender|Ansageziel|Büro|Zonenübergreifende Einstellungen/);
});

test('Gleichnamige Ruhezeiten behalten ihre Richtung laut HA-ID, auch in umgekehrter Reihenfolge',async()=>{
  const {communicationDesk}=await load(),host=mount();
  const start='input_datetime.habituszonen_ruhe_ab',end='input_datetime.habituszonen_ruhe_bis';
  const settings=[{id:end,label:'Ruhezeit',value:'06:00'},{id:start,label:'Ruhezeit',value:'22:00'},
    {id:end+'_alt',label:'Ruhezeit',value:'07:00'}];
  communicationDesk(host,{settings});
  assert.deepEqual(nodes(host,'dt').map(n=>n.textContent),['Ruhe bis · Ruhezeit','Ruhe ab · Ruhezeit','Ruhezeit']);
  assert.deepEqual(nodes(host,'dt').map(n=>n.title),settings.map(row=>row.id));
  assert.deepEqual(nodes(host,'dd').map(n=>n.textContent),['06:00','22:00','07:00']);
  communicationDesk(host,{settings:[{id:start,label:'Ruhe ab',value:'22:00'},{id:end,label:end,value:'unknown'}]});
  assert.deepEqual(nodes(host,'dt').map(n=>n.textContent),['Ruhe ab','Ruhe bis']);
  assert.deepEqual(nodes(host,'dd').map(n=>n.textContent),['22:00','Unbekannt']);
});

test('Nur im gemeldeten Studio fehlende Kanal- und Sprecherauswahl getrennt erklären',async()=>{
  const {communicationDesk}=await load(),host=mount();
  const pages=['nachrichtenstudio'],channels=[{label:'Mobil',value:'phone'}],speakers=[{label:'Büro',value:'office'}];
  for(const c of [[],channels])for(const s of [[],speakers]){
    communicationDesk(host,{pages,channels:c,speakers:s});
    assert.equal(text(host).includes('Keine Kanalauswahl gemeldet.'),!c.length);
    assert.equal(text(host).includes('Keine Sprecherauswahl gemeldet.'),!s.length);
    assert.equal(nodes(host,'details').length,c.length+s.length);
    assert.deepEqual(nodes(host,'a').map(a=>a.attrs.href),[base+'nachrichtenstudio']);
  }
  communicationDesk(host,{pages:['rueckmeldungen'],channels:[],speakers:[]});
  assert.doesNotMatch(text(host),/Kanalauswahl|Sprecherauswahl/);
  assert.deepEqual(nodes(host,'a').map(a=>a.attrs.href),[base+'rueckmeldungen']);
});
