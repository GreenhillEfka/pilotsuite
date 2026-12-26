'use strict';
// Newly reconstructed scoped presentation checks on public Alpha143, not recovery of old runtime receipts.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'../..');
const read=leaf=>fs.readFileSync(path.join(repo,leaf),'utf8');
const workspace=read('pilotsuite/pilotsuite/web/workspace.css'),rooms=read('pilotsuite/pilotsuite/web/rooms.css');
const native=read('custom_components/pilotsuite_single_action/zone.js'),app=read('pilotsuite/pilotsuite/web/app-panel/zone-v27.js');
test('explicit App theme wins over OS-only room colors',()=>{
 const match=rooms.match(/:root\[data-ps-theme\] \.ps-rooms\s*\{([^}]+)\}/);
 assert(match,'shared theme mapping');assert(rooms.indexOf(match[0])>rooms.indexOf('@media(prefers-color-scheme:dark)'));
 for(const [local,shared] of Object.entries({ink:'text',muted:'muted',accent:'accent',line:'line',surface:'panel',selected:'tint'}))assert(match[1].includes('--'+local+':var(--ps-'+shared+')'));
 assert(match[1].includes('background:var(--ps-bg)'));
 assert.match(rooms,/:root\[data-ps-theme\] \.ps-rooms button\.ps-open-logic\{color:var\(--ps-accent-ink\)\}/);
});
test('narrow secondary detail row has one column while desktop retains two',()=>{
 assert.match(rooms,/\.ps-room-item\{[^}]*grid-template-columns:minmax\(0,1fr\) minmax\(0,42%\)/);
 assert.match(rooms,/@container\(max-width:360px\)\{\s*\.ps-room-item\{[^}]*grid-template-columns:minmax\(0,1fr\)/);
 assert.match(rooms,/\.ps-room-value button\{[^}]*min-height:44px[^}]*max-width:100%[^}]*overflow-wrap:anywhere/);
});
test('all four App disclosures use one visible chevron, current ancestor and aligned scope children',()=>{
 assert.match(workspace,/\.ps-sidebar-branch>summary\{[^}]*min-height:44px[^}]*display:flex/);
 assert.match(workspace,/\.ps-sidebar-branch>summary::after\{[^}]*transform:rotate\(-45deg\)/);
 assert.match(workspace,/\.ps-sidebar-branch\[open\]>summary::after\{transform:rotate\(45deg\)\}/);
 assert.match(workspace,/\.ps-sidebar-branch:has\(\[aria-current=page\],\[aria-current=location\]\)>summary\{[^}]*background:var\(--ps-tint\)/);
 assert.match(workspace,/\.ps-sidebar-zones button\{[^}]*min-height:44px;[^}]*padding:\.35rem \.45rem \.35rem calc\(1rem - 1px\)[^}]*font-size:\.88rem;font-weight:600/);
 assert.match(workspace,/\.ps-sidebar-navigation \.ps-nav \.ps-sidebar-branch>a\{padding-inline-start:1rem\}/);
 assert.match(workspace,/\.ps-sidebar-branch :is\(summary,button\):focus-visible\{outline:2px solid currentColor/);
});
for(const [surface,src] of [['Native',native],['App mirror',app]])test(surface+' disclosures use the same accessible style without changing routes',()=>{
 assert.match(src,/\.shell-nav-branch>summary\{[^}]*min-height:44px[^}]*display:flex/);
 assert.match(src,/\.shell-nav-branch\[open\]>summary::after\{transform:rotate\(45deg\)\}/);
 assert.match(src,/\.shell-nav-branch:has\(button\[aria-pressed=true\]\)>summary\{/);
 assert.match(src,/summary\.setAttribute\('aria-label','Habitus-Zonen direkt wählen'\)/);
 assert.match(src,/arrow\.setAttribute\('aria-hidden','true'\);summary\.append\(arrow\)/);
 assert.match(src,/\.ps-native-zone-jumps details\[open\]>summary>span\{transform:rotate\(45deg\)\}/);
 assert.match(src,/this\.routeFromNativeZoneMenu\(zoneOverview/);
});

for(const [surface,src] of [['Native',native],['App mirror',app]])test(surface+' selected ordinary measurement cards share bounded sparse layout and safe wrapping',()=>{
 assert.match(src,/\.ps-zone-summary \.metric-grid,\.metric-grid\[aria-label="Zonenwerte"\]\{display:flex;flex-wrap:wrap\}/);
 assert.match(src,/\.ps-zone-summary \.metric-grid>div,\.metric-grid\[aria-label="Zonenwerte"\]>div\{box-sizing:border-box;flex:1 1 min\(100%,14rem\);min-inline-size:0;max-inline-size:min\(100%,19rem\)\}/);
 assert.match(src,/\.metric-grid\[aria-label="Zonenwerte"\] :is\(dt,dd\)\{min-inline-size:0;overflow-wrap:anywhere;white-space:normal\}/);
});
