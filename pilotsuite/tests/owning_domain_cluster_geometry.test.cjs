'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['App mirror','../pilotsuite/web/app-panel/zone-v27.js']])test(surface+' responsive device clusters capped only through the actual owning presentation marker',()=>{
 const s=fs.readFileSync(path.resolve(__dirname,file),'utf8');
 const start=s.indexOf('  async showBorrowedWorkspace('),end=s.indexOf('  async showWorkspace(',start);assert(start>=0&&end>start);
 const renderer=s.slice(start,end),groupStart=renderer.indexOf('const mountGroup='),groupEnd=renderer.indexOf('const showGroup=',groupStart);assert(groupStart>=0&&groupEnd>groupStart);
 const group=renderer.slice(groupStart,groupEnd);assert.match(group,/this\.workspaceSection\(caption,kind,\{grid:true,/);assert.match(group,/\.section\.dataset\.psBorrowedDomainCluster=kind\b/);assert.match(renderer.slice(groupEnd),/mountGroup\(caption,kind\)/);
 assert.match(s,/\.ps-workspace-section\[data-ps-borrowed-domain-cluster\]>h2\{[^}]*margin:0 0 \.35rem;overflow-wrap:anywhere/);
 assert.match(s,/\.ps-workspace-section\[data-ps-borrowed-domain-cluster\]>\.device-grid\{display:flex;flex-wrap:wrap;align-items:flex-start;gap:\.65rem;[^}]*min-inline-size:0/);
 assert.match(s,/\.ps-workspace-section\[data-ps-borrowed-domain-cluster\]>\.device-grid>\*\{box-sizing:border-box;flex:1 1 min\(100%,15rem\);min-inline-size:0;max-inline-size:min\(100%,20rem\)\}/);
 assert.match(s,/\.device-grid\{display:grid;grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,14rem\),1fr\)\)/,'unmarked native/legacy groups unchanged');
});
