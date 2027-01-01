'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const web='../pilotsuite/web/';

// Keep DOM moves real: a stale parent here would make the module disappear
// when leaving the Brain after selecting a zone.
async function workspace(two=false,withWarning=false){
  const {prepareHaZones,acceptReadings}=await import(web+'ha-zone-data.mjs');
  const {showZoneControls,zoneFacts}=await import(web+'ha-zone-controls.mjs');
  const labels=['habitus_zone','z'].map(label_id=>({label_id,name:label_id}));
  const entities=[{id:'a'.repeat(32),entity_id:'binary_sensor.z',labels:['habitus_zone','z'],hidden_by:null,disabled_by:null}];
  const states=[{entity_id:'binary_sensor.z',state:'on',attributes:{device_class:'occupancy'},last_updated:'2026-12-20T10:00:00Z'}];
  if(two){
    labels.push({label_id:'other',name:'other'});
    entities.push({...entities[0],id:'b'.repeat(32),entity_id:'binary_sensor.other',labels:['habitus_zone','other']});
    states.push({...states[0],entity_id:'binary_sensor.other',state:'off'});
  }
  const {zones}=prepareHaZones({labels,entities,areas:[],devices:[],states},'s1'),[zone]=zones;
  const facts=new Map(zones.map(z=>[z,zoneFacts(z)]));
  const walk=n=>[n,...n.children.flatMap(walk)];
  class Element extends EventTarget{
    children=[];attrs={};dataset={};
    constructor(tag){super();this.tag=tag;this.ownerDocument=doc;}
    get isConnected(){return this===doc.root||!!this.parentElement?.isConnected;}
    get nextSibling(){return this.parentElement?.children[this.parentElement.children.indexOf(this)+1];}
    setAttribute(k,v){this.attrs[k]=String(v);}
    getAttribute(k){return this.attrs[k];}
    removeAttribute(k){delete this.attrs[k];}
    contains(n){return walk(this).includes(n);}
    remove(){const p=this.parentElement;if(p)p.children.splice(p.children.indexOf(this),1);this.parentElement=null;}
    insertBefore(n,b){n.remove();n.parentElement=this;this.children.splice(b?this.children.indexOf(b):this.children.length,0,n);}
    before(n){this.parentElement.insertBefore(n,this);}
    append(...ns){for(const n of ns)this.insertBefore(n,null);}
    replaceChildren(...ns){for(const n of [...this.children])n.remove();this.append(...ns);}
    querySelector(s){return walk(this).find(n=>s[0]==='.'?n.className===s.slice(1):n.tag===s);}
    querySelectorAll(s){
      const attr=s.match(/^\[data-([a-z-]+)\]$/)?.[1];
      const key=attr?.replace(/-([a-z])/g,(_,v)=>v.toUpperCase());
      return walk(this).filter(n=>key?key in n.dataset:s[0]==='.'?n.className===s.slice(1):n.tag===s);
    }
  }
  const doc={defaultView:{Event},getElementById:id=>id==='ps-navigation'?nav:null,createElement:tag=>new Element(tag)};
  const el=doc.createElement,nav=el('nav'),host=el('section'),brain=el('section'),header=el('header');
  const legend=el('p'),after=el('nav'),canvas=el('canvas'),chooser=el('label');
  legend.className='ps-brain-3d__legend';
  doc.root=el('body');doc.root.append(nav,header,brain);header.append(host,after);brain.append(canvas,legend);
  const surfaces=[],requests=[],preferences={section:'house',module:'presence',defaults:new Map()};
  brain.addEventListener('ps-brain-surface',()=>surfaces.push(brain.dataset.surface));
  let live=true;
  const attention=withWarning?el('details'):null,opened=[];
  if(attention){
    const label=el('summary');
    label.textContent='Warnungen und Konflikte · 1';
    label.after=n=>attention.insertBefore(n,label.nextSibling);
    attention.append(label);
    doc.root.append(attention);
  }
  const controls=showZoneControls({attention,presentHere:(...args)=>opened.push(args),host,zones,zone,facts,selected:true,current:()=>live,labels:new Map(),chooser,
    preferences,brain,ref:'fixture',visit:node=>{doc.activeElement=node;return true;},format:()=>'',actions:{},
    serviceRequest:async(route,body)=>{requests.push([route,body.mode]);throw Error('offline');}});
  const page=id=>walk(nav).find(n=>n.dataset.page===id).onclick();
  const current=()=>walk(nav).filter(n=>n.getAttribute('aria-current')==='page').map(n=>n.dataset.page);
  return {attention,opened,host,brain,header,after,controls,page,current,surfaces,requests,zone,zones,facts,walk,
    report:(z,state,seconds,extra={})=>{
      const a=z.input.scopeAliasInput.presenceAnchor;
      const changes=acceptReadings(zones,[{member_id:a.alias.member_id,entity_id:a.alias.entity_id,device_id:null,state,
        attributes:{},last_updated:'2026-12-20T10:00:'+String(seconds).padStart(2,'0')+'Z',...extra}]);
      controls.readings(changes);
      return changes;
    },retire:()=>{live=false;}};
}

test('one projection at a time: house, zone, Brain and every nonspatial tab',async()=>{
  const {host,brain,header,after,controls,page,current,surfaces,requests}=await workspace();
  assert.equal(host.querySelector('.ps-zone-map'),undefined);
  assert.equal(brain.hidden,true);
  assert.deepEqual(current(),['house']);
  const tile=host.querySelector('.ps-z-tile'),segment=host.querySelector('.ps-zone-segment');
  tile.onclick();
  assert.ok(segment&&brain.hidden);
  for(const id of ['rules','mood','learn','communication','dashboards','house']){
    page('brain');
    assert.deepEqual(current(),['brain']);
    assert.ok(!brain.hidden&&host.hidden);
    controls.dock(true);
    assert.ok(brain.contains(host)&&!host.hidden);
    const dock=brain.querySelector('.ps-brain-zone-tools');
    assert.ok(dock.contains(host)&&!dock.open);
    assert.match(dock.querySelector('summary').textContent,/Zonensteuerung/);
    dock.open=true;
    assert.equal(brain.dataset.surface,'full');
    page(id);
    assert.deepEqual(current(),[id]);
    assert.ok(!host.hidden&&brain.hidden);
    assert.equal(host.parentElement,header);
    assert.equal(brain.querySelector('.ps-brain-zone-tools'),undefined);
    assert.equal(host.nextSibling,after);
    assert.equal(host.querySelector('.ps-zone-segment'),segment);
    assert.deepEqual(surfaces.slice(-2),['full','none']);
  }
  assert.deepEqual(requests,[['zone-services','communication'],['zone-services','dashboards']]);
  tile.onclick();
  assert.equal(brain.dataset.surface,'segment');
  assert.equal(host.querySelector('.ps-zone-segment'),segment);
});

test('return targets reopen their owner, without letting stale tabs revive a selection',async()=>{
  const {host,brain,controls,current,surfaces,retire}=await workspace();
  const detail=host.querySelector('.ps-zone-detail');
  detail.dispatchEvent(new Event('ps-reveal-detail'));
  brain.dispatchEvent(new Event('ps-reveal-brain'));
  assert.deepEqual(current(),['brain']);
  controls.dock(true);
  controls.classic();
  assert.deepEqual(current(),['house']);
  assert.ok(brain.hidden&&!host.hidden&&!brain.contains(host));
  assert.deepEqual(surfaces,['none','segment','full','segment']);
  retire();
  brain.dispatchEvent(new Event('ps-reveal-brain'));
  controls.dock(true);
  assert.ok(brain.hidden&&!brain.contains(host));
  assert.deepEqual(current(),['house']);
});

test('one accepted anchor update refreshes both the hidden overview and the open zone, not its devices',async()=>{
  const {host,brain,zone,zones,facts,report,retire,walk}=await workspace(true);
  const other=zones.find(z=>z!==zone);
  const tile=z=>walk(host).find(n=>n.dataset.zone===z.scope.zone_id);
  const pill=walk(host).find(n=>n.dataset.signal==='presence');
  const module=host.querySelector('.ps-presence-anchor');
  const totals=host.querySelector('.ps-z-house').querySelector('strong');
  const state=(z,value,label)=>{
    assert.equal(tile(z).dataset.presence,value??'unknown');
    assert.equal(tile(z).querySelector('.ps-z-presence').textContent,label);
    assert.equal(facts.get(z).presence,value);
  };
  // Start with actual snapshot values; the open module uses this same record.
  tile(zone).onclick();
  const initially=facts.get(zone).presence;
  assert.match(totals.textContent,/^1 von 2 Zonen belegt/);
  const next=initially==='on'?'off':'on';
  const text=next==='on'?'Belegt':'Frei gemeldet';
  assert.equal(report(zone,next,1).size,1);
  state(zone,next,text);
  assert.equal(pill.textContent,text);
  assert.equal(pill.dataset.presence,next);
  assert.equal(module.textContent,text+' · '+zone.scope.anchor);
  assert.ok(module.isConnected&&brain.hidden);
  assert.match(totals.textContent,next==='on'?/^2 von 2/:/^0 von 2/);
  const previousOther=facts.get(other).presence;
  assert.equal(report(other,'unavailable',1).size,1);
  state(other,null,'Präsenz offen');
  state(zone,next,text);
  assert.equal(pill.textContent,text);
  assert.match(host.querySelector('.ps-z-house').querySelector('small').textContent,/Präsenz offen in 1 Zone/);
  assert.equal(report(other,previousOther,1).size,0,'older or equal event cannot repaint');
  state(other,null,'Präsenz offen');
  assert.equal(report(other,previousOther,3,{entity_id:zone.scope.anchor}).size,0,'same ID with foreign anchor cannot repaint');
  assert.equal(report(zone,'unknown',3).size,1);
  state(zone,null,'Präsenz offen');
  assert.equal(pill.dataset.presence,'unknown');
  assert.equal(module.textContent,'Präsenz offen · '+zone.scope.anchor);
  assert.match(totals.textContent,/^0 von 2 Zonen belegt/);
  assert.equal(host.querySelectorAll('[data-direct-member]').length,0);
  assert.ok(!zones.some(z=>z.liveReports.has(z.input.scopeAliasInput.presenceAnchor.alias.member_id)));
  retire();
  report(zone,'on',4);
  assert.equal(pill.textContent,'Präsenz offen','retired UI receives no update');
});

test('House and zone open one shared warning group on request without moving focus on load',async()=>{
  const {host,walk,attention,opened,requests,retire}=await workspace(false,true);
  const links=walk(host).filter(n=>n.className==='ps-z-attention');
  assert.equal(links.length,2);
  assert.equal(opened.length,0);
  assert.equal(host.ownerDocument.activeElement,undefined);
  for(const link of links){
    assert.equal(link.textContent,'Haus · Warnungen und Konflikte · 1');
    link.onclick();
    const [group,origin,title]=opened.pop();
    assert.ok(group===attention&&origin===link&&title===attention.querySelector('summary'));
    assert.equal(group.open,true);
  }
  retire();
  links[0].onclick();
  assert.equal(opened.length,0);
  assert.deepEqual(requests,[]);
  assert.equal((await workspace()).host.querySelector('.ps-z-attention'),undefined);
});
