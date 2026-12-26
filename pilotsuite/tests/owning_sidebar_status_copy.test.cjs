'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const s=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/web/workspace.js'),'utf8'),start=s.indexOf(' function clearNativeZoneSidebar(){'),end=s.indexOf(' function loadNativeZoneSidebar(){',start);assert(start>=0&&end>start);
const expected='Habitus-Zonen werden beim Öffnen der Zonenübersicht geprüft.';
test('current owning App initial and cleared sidebar points to existing Zonenübersicht rather than a second login',()=>{
 const status={textContent:'stale'},rows=new Map([['binary_sensor.old','Old']]);let cleared=0;const list={replaceChildren(){cleared++}};
 const fn=new Function('zoneNavStatus','zoneNavRows','zoneNavList','let zoneNavPending={},zoneNavFacade={};'+s.slice(start,end)+';clearNativeZoneSidebar();return {zoneNavPending,zoneNavFacade};');
 assert.deepEqual(fn(status,rows,list),{zoneNavPending:null,zoneNavFacade:null});assert.equal(cleared,1);assert.equal(rows.size,0);assert.equal(status.textContent,expected);
 assert(s.includes("zoneNavStatus=E('p','"+expected+"');zoneNavStatus.setAttribute('role','status')"));
 assert(s.includes("zoneNavPending=facade;zoneNavStatus.textContent='Habitus-Zonen werden gelesen …'"));
 assert(s.includes("zoneNavStatus.textContent='Zonen konnten nicht gelesen werden. Menü erneut öffnen.'"));
});
