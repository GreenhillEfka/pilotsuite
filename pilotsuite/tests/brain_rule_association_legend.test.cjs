'use strict';
// Actual extracted legend construction and refresh: purely configured paint,
// never a fabricated active/historical rule witness.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/native_brain.js'],['App mirror','../pilotsuite/web/app-panel/brain-v7.js']]){
 const s=fs.readFileSync(path.resolve(__dirname,file),'utf8'),start=s.indexOf("  const legend=elem('section','brain-legend');"),end=s.indexOf("  const crumbs=elem('nav'",start);assert(start>=0&&end>start);
 function fixture(){const N=(tag,kind,text='')=>({tag,kind,text,hidden:false,open:false,dataset:{},children:[],append(...items){this.children.push(...items)},setAttribute(){},addEventListener(){}});let zone={};const present=new Set(),svg={querySelector:q=>present.has(q)?{}:null},regions={querySelector:()=>null};const make=new Function('elem','svg','regions','zone',s.slice(start,end)+';return {legendRows,legendHelp,legendStatus,refreshLegend};');return {...make(N,svg,regions,zone),present};}
 test(surface+' exact purple configured-association legend tracks only existing paint, never live execution',()=>{
  const f=fixture(),row=f.legendRows.find(r=>r.item.dataset.legendKind==='association');assert(row);assert.equal(row.selector,'.brain-rule-association');assert.equal(row.item.children[1].text,'Konfigurierter Bedingungs- oder Helferbezug · keine Ausführung bestätigt');
  f.refreshLegend();assert(row.item.hidden&&!f.legendStatus.hidden);
  f.present.add('.brain-rule-association');f.refreshLegend();assert(!row.item.hidden&&f.legendStatus.hidden);assert(f.legendRows.filter(x=>x!==row).every(x=>x.item.hidden));
  f.present.clear();f.refreshLegend();assert(row.item.hidden&&!f.legendStatus.hidden);
  f.legendHelp.open=true;f.refreshLegend();assert(!row.item.hidden&&f.legendStatus.hidden);f.legendHelp.open=false;f.refreshLegend();assert(row.item.hidden);
  assert.match(s,/\.brain-legend-association \.brain-legend-sample::before\{height:2px;background:repeating-linear-gradient\(90deg,#e6c6ff 0 1\.5px,transparent 1\.5px 5\.5px\)\}/);
 });
}
