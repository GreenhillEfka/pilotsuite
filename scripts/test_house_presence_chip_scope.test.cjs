'use strict';
// Extract the actual existing scope and count projection, with inert elements.
// No HA API, browser, registry or authority mutation outside this fixture.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const src=fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
 const scopeStart=src.indexOf('    const presenceCurrent=()=>{',src.indexOf('  workspaceZoneCards(')),scopeEnd=src.indexOf('    const saveFilters=',scopeStart);
 const countStart=src.indexOf('      const statusBadge=',scopeEnd),countEnd=src.indexOf("      count.setAttribute('role','status')",countStart);
 assert(scopeStart>=0&&scopeEnd>scopeStart&&countStart>scopeEnd&&countEnd>countStart);
 const node=()=>({dataset:{},children:[],attributes:new Map(),hidden:false,textContent:'',append(child){this.children.push(child);},getAttribute(k){return this.attributes.get(k)??null;},setAttribute(k,v){this.attributes.set(k,v);},removeAttribute(k){this.attributes.delete(k);}});
 const create=(scopedPresence)=>{
  const connection={connected:true},entities={},actor='fixture';let witness=true;
  const panel={seq:1,offline:false,ha:{user:{id:actor},connection,entities}},count=node(),current=node(),music=node(),openWindows=node();
  const entries=['on','off','on','unknown'].map(state=>({presence:{dataset:{state}},entry:{querySelector:selector=>selector==='.ps-zone-media-status'?{hidden:false}:null}}));
  const document={createElement:()=>node()};
  const build=new Function('document','scopedPresence','presenceWitness','actor','connection','scope','registry','entities','sequence','entries','count','current','music','openWindows',
   'let presenceWithdrawn=false;\n'+src.slice(scopeStart,scopeEnd)+'\n'+src.slice(countStart,countEnd)+'\nreturn {updateBadgeCounts,presenceCurrent};');
  const methods=build.call(panel,document,scopedPresence,{current:()=>witness},actor,connection,0,0,entities,1,entries,count,current,music,openWindows);
  return {methods,panel,count,current,music,openWindows,entries,setWitness:v=>{witness=v;},chip:current.children[0]};
 };
 test(file+' scoped count disappears on witness withdrawal and never revives from ordinary retained reports',()=>{
  const m=create(true);m.count.dataset.psPresenceSummary='verified';m.methods.updateBadgeCounts();assert.equal(m.chip.hidden,true);assert.equal(m.current.getAttribute('aria-description'),null);
  delete m.count.dataset.psPresenceSummary;m.methods.updateBadgeCounts();assert.equal(m.chip.hidden,false);assert.equal(m.chip.textContent,'2');
  m.setWitness(false);m.methods.updateBadgeCounts();assert.equal(m.chip.hidden,true,'revoked scoped count must be hidden');assert.equal(m.current.getAttribute('aria-description'),null);
  assert.deepEqual(m.entries.map(r=>r.presence.dataset.state),['on','off','on','unknown']);assert.equal(m.music.children[0].hidden,false);assert.equal(m.music.children[0].textContent,'4');
  m.setWitness(true);m.entries[1].presence.dataset.state='on';m.methods.updateBadgeCounts();assert.equal(m.chip.hidden,true);assert.equal(m.current.getAttribute('aria-description'),null);assert.equal(m.methods.presenceCurrent(),false);
  const fresh=create(true);fresh.methods.updateBadgeCounts();assert.equal(fresh.chip.hidden,false);assert.equal(fresh.chip.textContent,'2');
 });
 test(file+' ordinary fallback and current scoped filtering use report-only wording',()=>{
  for(const scoped of [false,true]){const m=create(scoped);m.methods.updateBadgeCounts();assert.equal(m.chip.hidden,false);assert.equal(m.current.getAttribute('aria-description'),'2 Zonen melden Anwesenheit');m.entries[0].presence.dataset.state='off';m.methods.updateBadgeCounts();assert.equal(m.current.getAttribute('aria-description'),'1 Zone meldet Anwesenheit');m.entries[2].presence.dataset.state='unknown';m.methods.updateBadgeCounts();assert.equal(m.chip.hidden,true);assert.equal(m.current.getAttribute('aria-description'),null);}
 });
}
