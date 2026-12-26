'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'../..');
for(const [surface,file] of [['Native','custom_components/pilotsuite_single_action/zone.js'],['App mirror','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']]){
 const s=fs.readFileSync(path.join(repo,file),'utf8');
 test(surface+' borrowed inline device labels use only closed exact domain caption, never a generic control grant',()=>{
  const a=s.indexOf('function borrowedInlineDeviceCaption('),b=s.indexOf('\n}',a)+2;assert(a>=0&&b>a,'separate presentation caption helper');
  const caption=new Function(s.slice(a,b)+';return borrowedInlineDeviceCaption')();
  for(const [domain,expected] of Object.entries({light:'Licht',switch:'Schalter',fan:'Lüfter',media_player:'Medien',climate:'Klima',vacuum:'Reinigung',cover:'Abdeckung',camera:'Kamera',scene:'Szene',automation:'Automation',script:'Skript',notify:'Mitteilung',input_boolean:'Helfer',input_number:'Helfer',timer:'Timer',counter:'Zähler',schedule:'Zeitplan',sensor:'Sensor',binary_sensor:'Sensor',lock:'Schloss'}))assert.equal(caption(domain+'.fixture'),expected);
  for(const bad of [null,undefined,'light','switch.fixture.other','camera.not-valid','__proto__.fixture','constructor.fixture','light.','unknown.fixture',{}])assert.equal(caption(bad),'Entität');
  assert.match(s,/const kind=add\('small',borrowed\?borrowedInlineDeviceCaption\(this\.scope\?\.entity\):fan\?'Lüfter'/);
  assert.match(s,/if\(borrowed\)add\('style',`\.device-kind\{[^}]*font-size:\.81rem[^}]*letter-spacing:\.02em[^}]*text-transform:none/);
 });
 test(surface+' actual favorite attaches before search shortcuts, same exact existing save/sort/focus and top grid row',()=>{
  const start=s.indexOf('      if(favorites){',s.indexOf('  workspaceZoneCards(')),end=s.indexOf('\n    }\n    sortCards();',start);assert(start>=0&&end>start);
  const card={nextSibling:null},links={id:'links'},entry={children:[card,links],insertBefore(n,before){assert.equal(before,links);this.children.splice(this.children.indexOf(before),0,n)},append(n){this.children.push(n)}};card.nextSibling=links;
  const node=()=>({attrs:{},isConnected:true,setAttribute(k,v){this.attrs[k]=v},focus(opts){assert.deepEqual(opts,{preventScroll:true});this.focused=true}}),doc={createElement:node},row={anchor:'binary_sensor.fixture',name:'Fixture Zone'},actions=[],favorites={selected:new Set(),save(){actions.push('save')}};
  new Function('favorites','entry','card','row','document','sortCards',s.slice(start,end)).call({offline:false},favorites,entry,card,row,doc,()=>actions.push('sort'));
  const pin=entry.children.find(n=>n.className==='ps-zone-favorite-toggle');assert.deepEqual(entry.children,[card,pin,links]);assert.equal(pin.attrs['aria-label'],'Favorit: Fixture Zone');assert.equal(pin.attrs['aria-pressed'],'false');assert.equal(pin.textContent,'☆');pin.onclick();assert.equal(pin.attrs['aria-pressed'],'true');assert.equal(pin.textContent,'★');assert(pin.focused);assert.deepEqual(actions,['save','sort']);assert.deepEqual([...favorites.selected],[row.anchor]);
  assert.match(s,/\.ps-zone-favorite-entry>\.ps-zone-open\{[^}]*grid-column:1;grid-row:1/);
  assert.match(s,/\.ps-zone-favorite-entry>\.ps-zone-favorite-toggle\{[^}]*grid-column:2;grid-row:1;align-self:start[^}]*min-width:44px;min-height:44px/);
 });
}
