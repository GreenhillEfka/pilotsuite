'use strict';
// Actual extracted legend construction and refresh: purely configured paint,
// never a fabricated active/historical rule witness.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/native_brain.js'],['App mirror','../pilotsuite/web/app-panel/brain-v7.js']]){
 const s=fs.readFileSync(path.resolve(__dirname,file),'utf8'),start=s.indexOf("  const legend=elem('section','brain-legend');"),end=s.indexOf("  const crumbs=elem('nav'",start);assert(start>=0&&end>start);
 const svgPath=d=>({localName:'path',getAttribute:name=>name==='d'?d:null});
 function fixture(){
  const N=(tag,kind,text='')=>({tag,kind,text,hidden:false,open:false,dataset:{},children:[],append(...items){this.children.push(...items)},setAttribute(){},addEventListener(){}});
  const zone={},present=new Map(),svg={querySelectorAll:q=>present.get(q)??[]},regions={querySelector:()=>null};
  // This is the ordinary selected map, not the optional dense coverage note.
  const mapActions={querySelector:q=>{assert.equal(q,'[data-brain-coverage-known]');return null;}};
  const make=new Function('elem','svg','regions','zone','mapActions',s.slice(start,end)+';return {legendRows,legendHelp,legendStatus,refreshLegend};');
  return {...make(N,svg,regions,zone,mapActions),present};
 }
 test(surface+' exact purple configured-association legend tracks only existing paint, never live execution',()=>{
  const f=fixture(),row=f.legendRows.find(r=>r.item.dataset.legendKind==='association');assert(row);assert.equal(row.selector,'.brain-rule-association');assert.equal(row.item.children[1].text,'Konfigurierter Bedingungs- oder Helferbezug · keine Ausführung bestätigt');
  f.refreshLegend();assert(row.item.hidden&&!f.legendStatus.hidden);
  f.present.set('.brain-rule-association',[svgPath('M 0 0 L 10 5')]);f.refreshLegend();assert(!row.item.hidden&&f.legendStatus.hidden);assert(f.legendRows.filter(x=>x!==row).every(x=>x.item.hidden));
  f.present.clear();f.refreshLegend();assert(row.item.hidden&&!f.legendStatus.hidden);
  f.legendHelp.open=true;f.refreshLegend();assert(!row.item.hidden&&f.legendStatus.hidden);f.legendHelp.open=false;f.refreshLegend();assert(row.item.hidden);
  assert.match(s,/\.brain-legend-association \.brain-legend-sample::before\{height:2px;background:repeating-linear-gradient\(90deg,#e6c6ff 0 1\.5px,transparent 1\.5px 5\.5px\)\}/);
 });
 test(surface+' unpainted association paths do not claim a visible or executed connection',()=>{
  const f=fixture(),row=f.legendRows.find(r=>r.item.dataset.legendKind==='association');assert(row);
  const noneDrawn=()=>{assert(row.item.hidden&&!f.legendStatus.hidden);assert(f.legendRows.every(x=>x.item.hidden));};
  for(const d of [null,'','   ']){
   f.present.set(row.selector,[svgPath(d)]);f.refreshLegend();noneDrawn();
  }
  const collapsed=[svgPath(null),svgPath(''),svgPath('  ')];
  f.present.set(row.selector,[...collapsed,svgPath('M 0 0 L 10 5')]);f.refreshLegend();
  assert(!row.item.hidden&&f.legendStatus.hidden);assert(f.legendRows.filter(x=>x!==row).every(x=>x.item.hidden));
  f.present.set(row.selector,collapsed);f.refreshLegend();noneDrawn();
  f.legendHelp.open=true;f.refreshLegend();assert(!row.item.hidden&&f.legendStatus.hidden);
  f.legendHelp.open=false;f.refreshLegend();noneDrawn();
 });
}
