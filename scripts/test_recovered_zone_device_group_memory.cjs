
'use strict';
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),{test}=require('node:test');
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'])test(file+' exact compact device group: one primary, disclosure lazy, same card identity, stale guard',async t=>{
 const raw=fs.readFileSync(path.resolve(file),'utf8'),start=raw.indexOf('function psCompactDeviceLayout('),end=raw.indexOf('function psZoneGlyph()',start);assert(start>=0&&end>start);
 const source=raw.slice(start,end),layout=new Function(source+';return psCompactDeviceLayout')();
 const id='a'.repeat(32),other='b'.repeat(32),primary='light.primary',secondary='switch.second',media='media_player.third',ungrouped='switch.single',helper='input_boolean.one';
 const admitted=new Map([primary,secondary,media,ungrouped,helper].map(entity=>[entity,{entity,name:'Same name'}]));let live=true;const group={id,entities:[secondary,media,primary],current:()=>live};
 assert.deepEqual([...layout(admitted,[group]).primary.keys()],[primary]);assert.deepEqual([...layout(admitted,[group]).secondary],[media,secondary]);
 for(const malformed of [[{...group,id:'fake'}],[{...group,entities:[primary,'light.foreign']}],[{...group,entities:[primary,primary]}],[{...group,entities:[primary,helper]}],[group,{...group,id:other}],[{...group,current(){throw Error('scope')}}]]){const out=layout(admitted,malformed);assert.equal(out.primary.size,0);assert.equal(out.secondary.size,0);}
 const startBlock=raw.indexOf('      const deviceClaims=',raw.indexOf('  async showBorrowedWorkspace(')),endBlock=raw.indexOf('      if(!scopedSection)for(const group of groups)showGroup(group);',startBlock);
 assert(startBlock>0&&endBlock>startBlock);
 class N{constructor(tag){this.tag=tag;this.children=[];this.isConnected=true;this.dataset={};this.events={};this.attrs={};this.open=false;}append(...rows){for(const row of rows){assert(!row.parent,'never reparent');row.parent=this;this.children.push(row);}}remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(row=>row!==this);this.parent=null;for(const child of [...this.children])child.remove();}setAttribute(k,v){this.attrs[k]=v;}addEventListener(k,fn){this.events[k]=fn;}}
 const document={createElement:tag=>new N(tag)},root=new N('root'),controls=[],stock=[],mediaMap=new Map(),orig=new Set(),sections=new Map();let rejectPrimary=false,outer=true,retries=0;
 const panel={showWorkspace(options){assert.deepEqual(options,{focus:true});retries++;},createWorkspaceDeviceControl(anchor,row,guard){if(!guard()||rejectPrimary&&row.entity===primary)return null;const el=new N('ps-zone-action');el.embedded={anchor,entity:row.entity,openDetails(){}};controls.push({el,guard,entity:row.entity});return el;}};
 const ha={borrowedDeviceGroups:()=>[group],mountBorrowedStockControl(opts){stock.push(opts);return new N('stock');},borrowedMediaNoteWitness:()=>()=>true};
 const groups=[['Licht','light',row=>row.entity.startsWith('light.')],['Media','media',row=>row.entity.startsWith('media_player.')],['Schalter','switch',row=>row.entity.startsWith('switch.')],['Helfer','helper',row=>row.entity.startsWith('input_boolean.')]];
 const mountGroup=(caption,kind)=>{const section=new N('section'),body=new N('body');section.append(body);root.append(section);sections.set(kind,body);return{section,body};};
 const run=new Function('document','scopedSection','mount','ha','anchor','seq','data','admitted','cardCurrent','current','borrowedOriginalCards','borrowedMediaCards','borrowedPassiveNodes','mountGroup','syncMediaNote','groups',source+raw.slice(startBlock,endBlock)+';for(const group of groups)showGroup(group);return groupedReveals;');
 const reveal=run.call(panel,document,false,{current:()=>true},ha,'binary_sensor.fixture',1,{},admitted,()=>outer,()=>true,orig,mediaMap,new Set(),mountGroup,()=>{},groups);
 assert.deepEqual(controls.map(c=>c.entity),[primary,ungrouped,helper]);assert(!sections.has('media'),'secondary must not cause another full domain card');
 const container=sections.get('light').children[0],primaryNode=container.children[0],disclosure=container.children[1],extra=disclosure.children[1];
 assert.equal(container.dataset.psGroupedDevice,id);assert.equal(container.attrs['aria-label'],'Gerät: Same name');assert.equal(disclosure.children[0].textContent,'Weitere Entitäten (2)');assert.equal(disclosure.open,false);assert.equal(extra.children.length,0);
 assert.equal(reveal.get(secondary)(()=>false),false);assert.equal(extra.children.length,0);
 assert.equal(reveal.get(secondary)(()=>true),true);assert.equal(disclosure.open,true);assert.equal(extra.children.length,2);
 const previous=controls.filter(row=>[media,secondary].includes(row.entity));const oldStock=stock.filter(row=>[media,secondary].includes(row.entity));
 assert(previous.every(row=>row.guard()));assert(oldStock.every(row=>row.isCurrent()));
 const count=controls.length;disclosure.events.toggle();assert.equal(controls.length,count);assert.equal(container.children[0],primaryNode);
 disclosure.open=false;disclosure.events.toggle();assert.equal(extra.children.length,0);assert(previous.every(row=>!row.el.isConnected&&!row.guard()));assert(oldStock.every(row=>!row.isCurrent()));assert.equal(container.children[0],primaryNode);
 assert(reveal.get(media)(()=>true));assert.equal(extra.children.length,2);assert.equal(controls.length,count+2);live=false;container.syncDeviceGroup?.();assert.equal(extra.children.length,0);assert.equal(reveal.get(media)(()=>true),false);assert.equal(container.children[0],primaryNode);
 const status=container.children[2],retry=container.children[3];assert.equal(disclosure.hidden,true);assert.equal(detailsVisible(status),true);assert.match(status.textContent,/Gerätezuordnung nicht mehr aktuell/);assert.equal(retry.hidden,false);assert.equal(retry.textContent,'Zone erneut lesen');retry.onclick();retry.onclick();assert.equal(retries,1);live=true;assert.equal(reveal.get(media)(()=>true),false,'stale group cannot revive');
 const staleControls=controls.length;outer=false;container.syncDeviceGroup();assert.equal(retry.hidden,true);assert.equal(retries,1);outer=true;container.syncDeviceGroup();assert.equal(retry.hidden,true,'retired outer scope does not revive');
 rejectPrimary=true;const rest=run.call(panel,document,false,{current:()=>true},ha,'binary_sensor.fixture',1,{},admitted,()=>outer,()=>true,orig,mediaMap,new Set(),mountGroup,()=>{},groups);
 assert.equal(rest.has(media),false);assert.deepEqual(controls.slice(staleControls).map(c=>c.entity),[media,secondary,ungrouped,helper]);assert(sections.get('light').children.every(c=>c.dataset.psGroupedDevice===undefined),'ordinary secondary fallback not stranded or grouped');
 // A summary is part of the disclosure, but sits outside its lazy content.
 const mount=new Function('document',source+';return psMountCompactDevice')(document);
 for(const [focus,opened,outerOK,move] of [
  ['summary',false,true,true],['summary',true,true,true],['secondary',true,true,true],
  ['primary',true,true,false],['outside',true,true,false],['summary',true,false,false]
 ])await t.test(focus+' focus, '+(opened?'open':'closed')+', outer '+(outerOK?'current':'retired'),()=>{
  let valid=true,owner=true,reads=0,moves=0;
  const group={id,entities:[primary,secondary],current:()=>valid};
  const {container}=mount(new N('section'),{name:'Fixture',group,outerCurrent:()=>owner,
   mountPrimary:body=>{body.append(new N('primary'));return true;},
   mountSecondary:body=>{const el=new N('secondary');body.append(el);return el;},
   removeSecondary:card=>card.remove(),retry:()=>reads++});
  const [main,details,status,again]=container.children,[summary,extra]=details.children;
  const contains=function(el){for(;el;el=el.parent)if(el===this)return true;return false;};
  details.contains=extra.contains=contains;
  details.open=opened;details.events.toggle();
  const initial={summary,primary:main,secondary:extra.children[0],outside:new N('outside')}[focus];
  const scope={activeElement:initial};container.getRootNode=()=>scope;
  again.focus=options=>{assert.deepEqual(options,{preventScroll:true});assert.equal(again.hidden,false);moves++;scope.activeElement=again;};
  valid=false;owner=outerOK;container.syncDeviceGroup();
  assert.equal(details.hidden,true);assert.equal(extra.children.length,0);assert.equal(status.hidden,false);
  assert.equal(again.hidden,!outerOK);assert.equal(moves,Number(move));assert.equal(scope.activeElement,move?again:initial);
  valid=owner=true;container.syncDeviceGroup();assert.equal(details.hidden,true);assert.equal(again.hidden,!outerOK);
  assert.equal(moves,Number(move));assert.equal(reads,0);
 });
 function detailsVisible(node){return !!node&&node.hidden===false;}
});
