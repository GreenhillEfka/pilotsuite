'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {test}=require('node:test');
const model=require('../pilotsuite/web/workspace-model.js');
const native=fs.readFileSync(require('node:path').join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8');
const Native=vm.runInNewContext(native+'\n;PilotSuiteAction',{HTMLElement:class{},customElements:{get:()=>true}});
const stock=fs.readFileSync(require('node:path').join(__dirname,'../pilotsuite/web/stock-habitus-inventory.js'),'utf8');
const match=stock.match(/export function zoneNavigationName\(name\)\{[^\n]*\n[^\n]+\n\}/);
const stockName=vm.runInNewContext(match[0].replace('export ','')+'\n;zoneNavigationName',{});
test('all display hosts strip terminal helper suffix and display dots only, including mixed case and Unicode spaces',()=>{
 const inputs=[[' Büro\u00a0ZONENPRÄSENZ\u00a0','Büro'],['Außenbereich\u202fZonenPräsenz\u2003','Außenbereich'],['Badbereich\tzoNENpräsenz','Badbereich'],
  ['Raum\u0085Zonenpräsenz\u0085','Raum'],['Zonenpräsenz Archiv','Zonenpräsenz Archiv'],['Archiv Zonenpräsenz Kopie','Archiv Zonenpräsenz Kopie'],
  ['Zonenpräsenz','Zonenpräsenz'],['ZONENPRÄSENZ','ZONENPRÄSENZ'],['Arbeitsbereich','Arbeitsbereich'],['Arbeitsbereich. Zonenpräsenz','Arbeitsbereich'],['Badbereich.','Badbereich'],['Küche. Zonenpräsenz.','Küche'],['St. Josef.','St. Josef'],['St. Josef ·','St. Josef'],['Raum · Zonenpräsenz ·','Raum'],['Badbereich •','Badbereich'],['Außenbereich •\u202fZonenPräsenz\u2003','Außenbereich'],['Raum．','Raum'],['Raum․','Raum'],['Raum.\u200B','Raum'],['Raum∙⋅‧。','Raum'],['Links · Rechts','Links · Rechts'],['Raum • Zonenpräsenz Archiv','Raum • Zonenpräsenz Archiv'],['. · •',''],['NameZonenpräsenz','NameZonenpräsenz'],[null,null]];
 for(const [raw,expected] of inputs)for(const clean of [model.zoneNavigationName,Native.prototype.workspaceZoneMenuName,stockName])assert.equal(clean(raw),expected,JSON.stringify(raw));
});
