const {test,before}=require('node:test');
const assert=require('node:assert/strict');
let validMatterMap,mountMatterMap;
before(async()=>{({validMatterMap,mountMatterMap}=await import('../pilotsuite/web/ha-network-map.mjs'));});

const Z='ha-zone-'+'b'.repeat(32);
const makeCounts=(r=1,u=1,x=0,c=0)=>({total:r+u+x+c,reported:r,unavailable:u,unknown:x,conflict:c});
const dto=(extras={})=>({
  schema:1,source:'admitted_native_matter_registry',scope_valid:true,stream_valid:true,
  as_of:'2030-01-03T11:00:00Z',inventory:{counts:makeCounts(),device_count:1},
  zones:[{zone_id:Z,counts:makeCounts(),device_count:1}],
  map:{route_kind:'matter_network_map',reason:'verified_core_route',topology_status:'not_loaded',collected_at:null,server_support:'unknown'},...extras
});
const clones=v=>structuredClone(v);

function fixture({native=true,parentOrigin='https://ha.fixture.invalid',hostPanel='ha-panel-app'}={}){
  const launches=[],doc={hidden:false},view={location:{origin:'https://ha.fixture.invalid'}};
  doc.defaultView=view;
  if(native)view.frameElement={localName:'iframe',isConnected:true,contentWindow:view,
    getRootNode:()=>({host:{localName:hostPanel}}),
    ownerDocument:{defaultView:{location:{origin:parentOrigin}}}};
  class Node {
    constructor(tag){this.tagName=tag.toUpperCase();this.localName=tag;this.ownerDocument=doc;this.children=[];this.attrs={};this.textContent='';this.listeners={};this.disabled=false;this.isConnected=false;}
    append(n){n.parent=this;n.isConnected=this.isConnected;this.children.push(n);}
    setAttribute(k,v){this.attrs[k]=v;}
    addEventListener(name,cb){this.listeners[name]=cb;}
    remove(){this.parent.children.splice(this.parent.children.indexOf(this),1);this.isConnected=false;}
    click(){if(this.localName==='a')launches.push({href:this.href,target:this.target,rel:this.rel,referrerPolicy:this.referrerPolicy});}
    emit(isTrusted){this.listeners.click?.({isTrusted,preventDefault(){}});}
  }
  doc.createElement=tag=>new Node(tag);
  const host=new Node('div');host.isConnected=true;
  const walk=(n,tag)=>[...(n.localName===tag?[n]:[]),...n.children.flatMap(c=>walk(c,tag))];
  const text=n=>[n.textContent,...n.children.flatMap(c=>text(c))].join('\n');
  return {doc,view,host,launches,walk:tag=>walk(host,tag),text:()=>text(host)};
}
function mount(f,v=dto(),current=()=>true){return mountMatterMap(f.host,v,{current});}

test('verified native route is not opened or materialized during render; explicit gesture new tab',()=>{
  const f=fixture(),v=dto();
  assert(validMatterMap(v));assert(mount(f,v));
  assert.equal(f.launches.length,0);assert.equal(f.walk('a').length,0);
  assert.match(f.text(),/nicht geladen/);assert.match(f.text(),/keine Aussage über Erreichbarkeit/i);
  assert.match(f.text(),/eigene Datenerfassung/);
  assert.match(f.text(),/fehlende Verbindungslinie.*nicht automatisch einen Gerätefehler/);
  const b=f.walk('button')[0];b.emit(false);assert.equal(f.launches.length,0);
  b.emit(true);
  assert.deepEqual(f.launches,[{href:'/config/matter/visualization',target:'_blank',rel:'noopener noreferrer',referrerPolicy:'no-referrer'}]);
  assert.equal(f.walk('a').length,0);assert(f.host.isConnected);assert.match(f.text(),/nicht geladen/);
});

test('unknown version, missing device, or gap: manual path but no launch',()=>{
  const version=dto();version.map.route_kind=null;version.map.reason='version_unverified';
  const empty=dto();empty.inventory={counts:makeCounts(0,0),device_count:0};empty.zones=[];
  empty.map.route_kind=null;empty.map.reason='no_admitted_device';
  const gap=dto();gap.stream_valid=false;gap.inventory.counts=makeCounts(0,0,2);gap.zones[0].counts=makeCounts(0,0,2);
  gap.map.route_kind=null;gap.map.reason='stream_unverified';
  for(const v of [version,empty,gap]){
    const f=fixture();assert(validMatterMap(v));assert(mount(f,v));assert.equal(f.walk('button').length,0);
    assert.equal(f.walk('a').length,0);assert.equal(f.launches.length,0);assert.match(f.text(),/Konnektivität/);
  }
});

test('invalid DTO (extra raw fields, URL, inconsistent count, fabricated topology) never mounts',()=>{
  const cases=[
    dto({scope_valid:false}),
    dto({as_of:'2030-02-31T12:00:00Z'}),
    dto({map:{...dto().map,url:'https://foreign.invalid'}}),
    dto({map:{...dto().map,route_kind:'https://foreign.invalid'}}),
    dto({map:{...dto().map,collected_at:'2030-01-03T11:00:00Z'}}),
    dto({map:{...dto().map,server_support:'true'}}),
    dto({map:{...dto().map,topology_status:'loaded'}}),
    dto({zones:[{...dto().zones[0],member_id:'private'}]}),
    dto({zones:[dto().zones[0],dto().zones[0]]}),
    dto({inventory:{counts:{...makeCounts(),total:99},device_count:1}}),
    dto({inventory:{counts:makeCounts(),device_count:5}}),
    dto({zones:[{...dto().zones[0],device_count:0}]}),
    dto({stream_valid:false}),
  ];
  for(const v of cases){
    const f=fixture();assert.equal(validMatterMap(v),false);assert.equal(mount(f,v),false);
    assert.equal(f.host.children.length,0);assert.equal(f.launches.length,0);
  }
});

test('standalone, cross-origin or foreign HA panel not a native original route',()=>{
  for(const options of [{native:false},{parentOrigin:'https://foreign.invalid'},{hostPanel:'other-panel'}]){
    const f=fixture(options);assert(mount(f));
    assert.equal(f.walk('button').length,0);assert.equal(f.launches.length,0);assert.match(f.text(),/Konnektivität/);
  }
});

test('owner/scope withdrawal after mount, hidden document, detached frame block deliberate route',()=>{
  let live=true;
  for(const invalidate of [
    f=>{live=false;},f=>{f.doc.hidden=true;},f=>{f.view.frameElement.isConnected=false;},
    f=>{f.host.isConnected=false;},f=>{f.view.frameElement.ownerDocument.defaultView.location.origin='https://foreign.invalid';},
  ]){
    live=true;const f=fixture();assert(mount(f,dto(),()=>live));
    const b=f.walk('button')[0];invalidate(f);b.emit(true);
    assert.equal(f.launches.length,0);assert.equal(f.walk('a').length,0);assert(b.disabled);
  }
});

test('mutation of wire after rendering cannot substitute arbitrary URL or bogus capability',()=>{
  const f=fixture(),v=dto();assert(mount(f,v));
  v.map.route_kind='https://foreign.invalid';f.walk('button')[0].emit(true);
  assert.equal(f.launches.length,0);
});

test('shared member inventory counts may repeat in local zones but not house counts',()=>{
  const v=dto({zones:[{zone_id:Z,counts:makeCounts(),device_count:1},
                             {zone_id:'ha-zone-'+'c'.repeat(32),counts:makeCounts(0,1),device_count:1}]});
  assert(validMatterMap(v));
});
