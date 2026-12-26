'use strict';const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{test}=require('node:test');
const anchor='binary_sensor.fixture';
for(const file of ['../../custom_components/pilotsuite_single_action/zone.js','../pilotsuite/web/app-panel/zone-v27.js']){
 const raw=fs.readFileSync(path.resolve(__dirname,file),'utf8'),start=raw.indexOf('  mountWorkspaceLocationNav('),end=raw.indexOf('  workspaceShortcutInstance(',start);assert(start>=0&&end>start);
 class E{constructor(tag){this.tag=tag;this.children=[];this.isConnected=true;this.disabled=false;this.textContent='';}append(...rows){this.children.push(...rows);}setAttribute(){} flatten(){return [this,...this.children.flatMap(row=>row.flatten())];}}
 const mount=new Function('document','return ({'+raw.slice(start,end)+'}).mountWorkspaceLocationNav;')({createElement:tag=>new E(tag)});
 const build=(borrowed,current=true)=>{let calls=[],valid=current,gate=0;const root=new E('root'),host={ha:{panelContract:{borrowedOriginalOnly:borrowed},user:{is_admin:true},canOpenBorrowedBrainZone({anchor:key,seq,isCurrent}){gate++;return key===anchor&&seq===7&&isCurrent()===true&&valid;}},seq:7,anchor,offline:false,shadowRoot:root,showNativeBrain:key=>calls.push(['brain',key]),showNativeRules:key=>calls.push(['rules',key]),showNativeSettings:key=>calls.push(['settings',key]),openView:(view,loc)=>calls.push(['open',view,loc]),selectWorkspaceLocation(){},workspaceZoneMenuName:x=>x};mount.call(host,anchor,{zone:'Fixture'},null,()=>valid);return {host,calls,gate:()=>gate,buttons:()=>root.flatten().filter(el=>el.tag==='button'),retire:()=>valid=false};};
 test(file+' actual selected borrowed location offers exact existing read-only crosslinks and rechecks scope on click',()=>{
  const f=build(true),rows=f.buttons();assert.deepEqual(rows.map(x=>x.textContent),['Alle Zonen','Diese Zone im Brain','Automationen','Szenen','Habitus-Engine']);rows[1].onclick();assert.deepEqual(f.calls,[['brain',anchor]]);assert.equal(f.gate(),2);
  for(const [index,view,section] of [[2,'rules','rules'],[3,'rules','scenes'],[4,'settings','habitus']]){
   const fresh=build(true);fresh.buttons()[index].onclick();fresh.buttons()[index].onclick();assert.deepEqual(fresh.calls,[['open',view,{anchor,section}]]);assert.equal(fresh.gate(),2);
   const stale=build(true);stale.retire();stale.buttons()[index].onclick();assert.deepEqual(stale.calls,[]);
   const role=build(true);role.host.ha.user.is_admin=false;role.buttons()[index].onclick();assert.deepEqual(role.calls,[]);
  }
  const old=build(true);old.retire();old.buttons()[1].onclick();assert.deepEqual(old.calls,[]);
  const denied=build(true,false);assert.deepEqual(denied.buttons().map(x=>x.textContent),['Alle Zonen']);
  const normal=build(false);assert.deepEqual(normal.buttons().map(x=>x.textContent),['Alle Zonen','Diese Zone im Brain','Automationen und Szenen dieser Zone','Einstellungen dieser Zone']);normal.buttons()[1].onclick();assert.deepEqual(normal.calls,[['brain',anchor]]);assert.equal(normal.gate(),0);
 });
}
