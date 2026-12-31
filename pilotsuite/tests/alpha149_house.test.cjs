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
