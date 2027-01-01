'use strict';
// Same snapshot, zone composition and House renderer as the installed app.
// Fictional entity rows only. No HA, browser or state changes.
const test=require('node:test');
const assert=require('node:assert/strict');

async function overview(reports,selected=0,compact=false){
  const {prepareHaZones}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const {composeSelectedStockZonePane}=await import('../pilotsuite/web/stock-selected-zone-pane.mjs');
  const {renderHouseOverview}=await import('../pilotsuite/web/house-overview-renderer.mjs');
  const {default:{plan}}=await import('../pilotsuite/web/native-habitus-layout.js');
  const {makeStockPresentationDocument}=await import('./new_domain/independent-selected-stock-apprequests.test.mjs');
  const doc=makeStockPresentationDocument(),marker='habitus_zone',tags=reports.map((_,i)=>'zone_'+i);
  const labels=[marker,...tags].map(label_id=>({label_id,name:label_id}));
  const states=[],entities=[];
  function add(entity_id,labels,state,attributes){
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,labels,hidden_by:null,disabled_by:null});
    states.push({entity_id,state,attributes});
  }
  reports.forEach(([state,attrs],i)=>add('binary_sensor.anchor_'+i,[marker,tags[i]],state,
    {device_class:'occupancy',...attrs}));
  add('light.shared',tags,'on',{friendly_name:'Testlicht'});
  const {zones}=prepareHaZones({labels,entities,areas:[],devices:[],states},'fictional-snapshot');
  assert.equal(zones.length,reports.length);
  const pane=input=>{
    const out=composeSelectedStockZonePane(doc,input,{plan,stockSnapshotText:m=>m.state});
    assert.equal(out.status,'assembled');
    return out.appView;
  };
  const {otherZoneView}=await import('../pilotsuite/web/ha-presentation.mjs');
  const otherZoneViews=zones.filter((_,i)=>i!==selected).map(z=>{
    if(!compact)return pane(z.input).zoneViews[0];
    const create=doc.createElement;
    let count=0;
    doc.createElement=tag=>{count++;return create.call(doc,tag);};
    const regular=pane(z.input).zoneViews[0],full=count;
    count=0;
    const reduced=otherZoneView(doc,z.input,plan);
    doc.createElement=create;
    assert.ok(count<full,'unselected zone avoids the disposable inventory');
    assert.deepEqual(reduced.projection,regular.projection);
    assert.deepEqual(reduced.ruleProjections,regular.ruleProjections);
    assert.ok(z.input.deviceContent.entity_metadata.length,'device details still available on selection');
    return reduced;
  });
  const view=pane({...zones[selected].input,otherZoneViews});
  const before=JSON.stringify(view.houseState),formatted=[];
  const titles=new Map(zones.map(z=>[z.scope.zone_id,z.title]));
  const root=renderHouseOverview(doc,view,{formatZone:id=>titles.get(id)??id,
    stockSnapshotText:m=>{formatted.push(m.id);return m.state;}});
  assert.equal(JSON.stringify(view.houseState),before);
  assert.deepEqual(formatted,[view.houseState.members[0].id]);
  assert.equal(view.houseState.members.length,1);
  const summaries=root.children.filter(n=>n.className==='ps-house-overview__occupancy');
  assert.equal(summaries.length,1);
  assert.ok(root.children.indexOf(summaries[0])<root.children.findIndex(n=>n.className==='ps-house-overview__zones'));
  assert.ok(root.textContent.includes('Eindeutige Mitglieder1In mehreren Zonen zugeordnete Mitglieder'+(reports.length>1?1:0)));
  // Historical calls without the app's named-zone rendering contract
  // preserve their existing raw snapshot tree.
  const legacy=renderHouseOverview(doc,view,{stockSnapshotText:m=>m.state});
  assert.equal(legacy.children.some(n=>n.className==='ps-house-overview__occupancy'),false);
  return summaries[0].textContent;
}

test('House counts displayed native zones once across selections and a shared on light is only one device',async()=>{
  for(const selection of [0,1]){
    const summary=await overview([['on'],['off']],selection);
    assert.match(summary,/Ein 1 · Aus 1 · Unbekannt 0/);
    assert.match(summary,/2 von 2 angezeigten Zonen/);
    assert.doesNotMatch(summary,/lückenhaft|niemand|abwesend|anwesend/i);
  }
});

test('House distinguishes a single off report from a single missing report',async()=>{
  const off=await overview([['off']]),missing=await overview([['on',{assumed_state:true}]]);
  assert.match(off,/Ein 0 · Aus 1 · Unbekannt 0.*Eine angezeigte Zone mit Meldung/);
  assert.match(missing,/Ein 0 · Aus 0 · Unbekannt 1.*angezeigte Zone fehlt die Meldung.*lückenhaft/);
});

test('House exposes missing coverage and never converts an uncertain report into off',async()=>{
  const text=await overview([['on'],['off'],['unknown'],['unavailable'],['on',{assumed_state:true}],['off',{restored:true}]]);
  assert.match(text,/Ein 1 · Aus 1 · Unbekannt 4/);
  assert.match(text,/2 von 6 angezeigten Zonen.*lückenhaft/);
});

test('House with no known anchor keeps zero coverage visible even though the shared light is on',async()=>{
  const text=await overview([['unknown'],['unavailable']]);
  assert.match(text,/Ein 0 · Aus 0 · Unbekannt 2/);
  assert.match(text,/0 von 2 angezeigten Zonen.*lückenhaft/);
});

test('Unselected zones retain all house data without building throwaway device inventories',async()=>{
  const reports=[['on'],['unknown'],['off']];
  for(const selected of [0,1,2])assert.equal(await overview(reports,selected,true),await overview(reports,selected));
});

const tree=node=>[node,...node.children.flatMap(tree)];
const parts=(node,suffix)=>tree(node).filter(el=>el.className==='ps-house-overview__'+suffix);
async function mountedReports(extra=0){
  const {composeZoneModuleView}=await import('../pilotsuite/web/zone-module-composition.mjs');
  const {composeAppReadView}=await import('../pilotsuite/web/app-read-view.mjs');
  const {reportText}=await import('../pilotsuite/web/ha-presentation.mjs');
  const {mountPilotSuitePresentation}=await import('../pilotsuite/web/passive-presentation-entry.mjs');
  const {default:{plan}}=await import('../pilotsuite/web/native-habitus-layout.js');
  const {makeStockPresentationDocument}=await import('./new_domain/independent-selected-stock-apprequests.test.mjs');
  const doc=makeStockPresentationDocument(),snapshot_id='snap',names=new Map([
    ['registry:shared','Wandleuchte'],['warn','Wasser'],['level','Helligkeit'],
    ['silent','Wetter'],['unknown','Fenster'],['missing','Heizung'],['down','Kamera'],
    ['partial','Tor'],['raw','Status']]);
  // Include the local pager's return event after a zone switch.
  const create=doc.createElement;
  doc.createElement=tag=>{
    const el=create.call(doc,tag);
    if(tag==='input'||tag==='button'||tag==='details'){
      const listeners=new Map();
      el.addEventListener=(type,handler)=>{listeners.set(type,handler);};
      el.emit=(type,event)=>listeners.get(type)(event);
    }
    return el;
  };
  const extras=[];
  for(let i=1;i<=extra;i++){
    for(const [type,state] of [['notice','alarm'],['extra','unavailable'],['lux',String(i)]]){
      const id='registry:'+type+i;
      names.set(id,type==='lux'?'Fenster '+i:type==='notice'?'Alarm '+i:'Steckdose '+i);
      extras.push({id,state,snapshot_id});
    }
  }
  const zoneViews=['a','b'].map(zone_id=>{
    const m=(id,state,extra={})=>({id,state,snapshot_id,...extra});
    const members=[m('registry:shared',zone_id==='a'?'on':'off',{source_id:'source-'+zone_id,
      reported_at:zone_id==='a'?'12:35':'12:36',brightnessPct:zone_id==='a'?30:0}),
      m('warn','warning'),m('silent','no_warning'),m('level','0',{numeric:0,unit:'lx'}),
      m('unknown','unknown'),m('down','unavailable'),m('raw','unusual_warning_code')];
    if(zone_id==='a')members.push(m('partial','off'));
    members.push(...extras);
    const memberships=[...names.keys()].map(id=>({id,basis:[zone_id==='a'?'direct':'effective']}));
    return composeZoneModuleView(doc,{zoneSnapshot:{zone_id,snapshot_id,revision:1,
      members,memberships,modules:[],assignments:[]}},{stockSnapshotText:reportText});
  });
  const appView=composeAppReadView({snapshot_id,zoneViews}),before=JSON.stringify(appView.houseState);
  const presentation=mountPilotSuitePresentation(doc.body),calls=[],values=[];
  const inputs={view_id:'house',plan,formatZone:id=>id==='a'?'Flur':'Garten',
    stockSnapshotText:m=>{values.push(m.id);return reportText(m);},
    formatMember:()=>{throw Error('selected zone formatter cannot label global reports');},
    formatHouseEntity:id=>{
      if(id==='registry:extra1')return '';
      if(id==='registry:lux1')return 'sensor.licht_am_fenster';
      return id==='registry:shared'?'light.shared':'sensor.'+id.replace('registry:','');
    },
    formatHouseMember:id=>{
      calls.push(id);
      if(id==='registry:extra1')throw Error('name not available');
      return id==='registry:lux1'?'sensor.licht_am_fenster':names.get(id);
    }};
  assert.throws(()=>presentation.bindPresentationInputs({...inputs,formatHouseMember:1}),TypeError);
  assert.throws(()=>presentation.bindPresentationInputs({...inputs,formatHouseEntity:1}),TypeError);
  assert.equal(presentation.bindPresentationInputs(inputs).status,'bound');
  assert.equal(presentation.presentOverview({appView}).house_status,'presented');
  assert.equal(JSON.stringify(appView.houseState),before);
  assert.deepEqual(calls.sort(),[...names.keys()].sort());
  assert.deepEqual(values.sort(),['level','partial','raw','silent','warn',
    ...extras.filter(x=>x.state!=='unavailable').map(x=>x.id)].sort());
  const root=tree(doc.body).find(n=>n.className==='ps-house-overview');
  assert.equal(root.getAttribute('data-overview-layout'),'reports');
  return root;
}

test('Named house keeps warnings and conflicts open and folds static zone cards into one dated context',async()=>{
  const root=await mountedReports(),[panel]=parts(root,'members'),[snapshot]=parts(root,'snapshot');
  assert.equal(panel.tagName,'section');
  assert.equal(snapshot.tagName,'details');
  assert.equal(snapshot.getAttribute('open'),null);
  assert.match(snapshot.children[0].textContent,/Zonendetails · Stand beim Abruf \(2\)/);
  assert.equal(parts(snapshot,'zone').length,2);
  assert.equal(parts(root,'zone').length,2);
  assert.equal(parts(root,'member').length,9);
  const groups=parts(panel,'report-group');
  assert.deepEqual(groups.map(g=>g.getAttribute('data-group')),['attention','unknown','readings']);
  assert.deepEqual(groups.map(g=>g.getAttribute('open')),['',null,null]);
  assert.deepEqual(groups.map(g=>g.children[0].textContent),['Warnungen und Konflikte · 2','Unklar · 4','Weitere Meldungen · 3']);
  const [first]=groups,conflict=parts(first,'member').find(n=>n.getAttribute('data-priority')==='conflict');
  assert.equal(conflict.getAttribute('data-member-id'),'registry:shared');
  assert.match(conflict.children[0].textContent,/Wandleuchte.*Widerspruch.*Flur.*Garten/);
  assert.doesNotMatch(conflict.children[0].textContent,/registry:|Direkt angegeben|Ein|Aus/);
  assert.match(conflict.textContent,/Entität light.shared · ID registry:shared/);
  assert.deepEqual(parts(conflict,'memberships')[0].children.map(n=>n.getAttribute('data-report-zone')),['a','b']);
  assert.match(conflict.textContent,/Flur · Direkt angegeben · on · Helligkeit 30 % · Quelle source-a · 12:35/);
  assert.match(conflict.textContent,/Garten · Effektiv angegeben · off · Helligkeit 0 % · Quelle source-b · 12:36/);
  assert.match(first.textContent,/Wasser.*Warnung/);
});

test('House separates no_warning from alerts, retains zero and missing local reports without claiming safety',async()=>{
  const root=await mountedReports(),rows=parts(root,'member');
  const find=id=>rows.find(n=>n.getAttribute('data-member-id')===id);
  const value=id=>parts(find(id),'member-value')[0].textContent;
  assert.ok(rows.every(n=>n.tagName==='details'&&n.getAttribute('open')===null));
  assert.equal(value('silent'),'Keine Warnung gemeldet');
  assert.match(find('silent').textContent,/no_warning/);
  assert.equal(value('level'),'0 lx');
  assert.equal(value('unknown'),'Unbekannt');
  assert.equal(value('missing'),'Keine Meldung');
  assert.equal(value('down'),'Nicht verfügbar');
  assert.equal(value('partial'),'Aus · teils ohne Meldung');
  assert.match(find('partial').textContent,/Garten · Effektiv angegeben · Keine Meldung/);
  assert.equal(value('raw'),'unusual_warning_code');
  assert.equal(find('raw').getAttribute('data-priority'),'reading');
  assert.doesNotMatch(parts(root,'members')[0].textContent,/alles in Ordnung|sicher|Eindeutig bereitgestellte Meldung/i);
});

test('Large reports page locally in batches of twelve, with independent filters and unfiltered warnings',async()=>{
  const root=await mountedReports(23),[warnings,unknown,readings]=parts(root,'report-group');
  const find=(section,cls)=>{
    const nodes=tree(section).filter(n=>n.className==='ps-report-'+cls);
    assert.equal(nodes.length,1);
    return nodes[0];
  };
  assert.equal(parts(warnings,'member').length,25);
  assert.equal(tree(warnings).filter(n=>n.tagName==='input'||n.tagName==='button').length,0);
  const query=find(readings,'filter'),other=find(unknown,'filter');
  const more=find(readings,'more'),count=find(readings,'count');
  assert.equal(more.getAttribute('type'),'button');
  assert.equal(query.getAttribute('type'),'search');
  assert.equal(count.textContent,'12 von 26 Treffern');
  assert.equal(parts(unknown,'member').length,12);
  assert.equal(parts(readings,'member').length,12);
  const origin=query.ownerDocument.activeElement;
  unknown.emit('ps-report-reveal',{detail:'registry:lux23'});
  assert.equal(parts(unknown,'member').length,12,'a member of another group never expands this one');
  unknown.emit('ps-report-reveal',{detail:'registry:extra22'});
  assert.ok(parts(unknown,'member').some(row=>row.getAttribute('data-member-id')==='registry:extra22'));
  assert.strictEqual(query.ownerDocument.activeElement,origin,'the page cannot steal focus on return');
  const first=parts(readings,'member')[0];
  first.setAttribute('open','');
  more.emit('click');
  assert.equal(count.textContent,'24 von 26 Treffern');
  assert.equal(parts(readings,'member').length,24);
  assert.strictEqual(first,parts(readings,'member')[0]);
  assert.strictEqual(query.ownerDocument.activeElement,parts(readings,'member')[12].children[0]);
  more.emit('click');
  assert.equal(more.hidden,true);
  assert.equal(count.textContent,'26 Treffer');
  assert.equal(new Set(parts(readings,'member').map(n=>n.getAttribute('data-member-id'))).size,26);
  const filter=(input,value)=>{input.value=value;input.emit('input');};
  filter(other,'sensor.extra22');
  assert.equal(parts(unknown,'member')[0].getAttribute('data-member-id'),'registry:extra22');
  for(const term of ['  FENSTER   23 ', 'sensor.lux23','registry:lux23','23']){
    filter(query,term);
    assert.equal(count.textContent,'1 Treffer');
    assert.equal(parts(readings,'member')[0].getAttribute('data-member-id'),'registry:lux23');
    assert.deepEqual(parts(readings,'memberships')[0].children.map(n=>n.getAttribute('data-report-zone')),['a','b']);
  }
  filter(query,'kein solches Zimmer');
  assert.equal(count.textContent,'Keine Treffer');
  assert.equal(parts(readings,'member').length,0);
  assert.equal(more.hidden,true);
  filter(query,'Garten');
  assert.equal(count.textContent,'12 von 26 Treffern');
  assert.equal(more.hidden,false);
  filter(query,'0 lx');
  assert.equal(parts(readings,'member')[0].getAttribute('data-member-id'),'level');
  let prevented=false,stopped=false;
  query.emit('keydown',{key:'Enter',preventDefault(){prevented=true;},stopPropagation(){stopped=true;}});
  assert.ok(prevented&&stopped);
  filter(query,'');
  assert.equal(parts(readings,'member').length,12);
  assert.equal(parts(unknown,'member').length,1);
  assert.equal(parts(warnings,'member').length,25);
});

test('Exactly twelve entries need no page controls and fallback titles keep both IDs in the disclosure',async()=>{
  const root=await mountedReports(9),[,unknown,readings]=parts(root,'report-group');
  assert.equal(parts(readings,'member').length,12);
  assert.equal(tree(readings).filter(node=>node.tagName==='input'||node.tagName==='button').length,0);
  const [filter]=tree(unknown).filter(node=>node.tagName==='input');
  filter.value='registry:extra1';filter.emit('input');
  const [missing]=parts(unknown,'member');
  assert.equal(parts(missing,'member-title')[0].textContent,'Ohne Namen');
  assert.match(missing.textContent,/ID registry:extra1/);
  const byEntity=parts(readings,'member').find(n=>n.getAttribute('data-member-id')==='registry:lux1');
  assert.equal(parts(byEntity,'member-title')[0].textContent,'Licht am fenster');
  assert.match(byEntity.textContent,/Entität sensor.licht_am_fenster · ID registry:lux1/);
});
