import assert from 'node:assert/strict';
// Test-only, specific to the approved DeviceVisual V12 grouping change.
// Historical inert DOM is the oracle for old member order and explicit
// domain/basis captions only. All unmodified fields remain CURRENT nodes.
// No runtime import, DOM mutation, sorting away differences or generic ignore.
const P='ps-device-inventory__';
const S={
 oldCard:'border:1px solid var(--divider-color,#8886);border-radius:.5rem;padding:.55rem;min-width:0;overflow-wrap:anywhere',
 card:'border:1px solid var(--divider-color,#8886);border-radius:.65rem;padding:.65rem;min-width:0;overflow-wrap:anywhere;display:grid;gap:.45rem',
 compact:'border-bottom:1px solid var(--divider-color,#8886);padding:.45rem .15rem;min-width:0;overflow-wrap:anywhere;display:grid;gap:.2rem',
 group:'display:grid;gap:.4rem;min-width:0;margin:.55rem 0',
 summary:'display:flex;gap:.2rem .65rem;align-items:baseline;justify-content:space-between;flex-wrap:wrap;min-width:0',
 metadata:'display:flex;gap:.1rem .7rem;align-items:baseline;flex-wrap:wrap;min-width:0',
 subgroupTitle:'font-size:.92rem;font-weight:600;margin:.05rem 0;overflow-wrap:anywhere',
 grid:'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.5rem;list-style:none;padding:0;margin:0',
 list:'display:grid;gap:.35rem;list-style:none;padding:0;margin:0',
 title:'font-weight:600;margin:.05rem 0'
};
const children=n=>n.children;
const walk=n=>[n,...children(n).flatMap(walk)];
const cls=(n,k)=>n.className===P+k;
const one=xs=>{assert.equal(xs.length,1);return xs[0];};
const attrs=n=>n.attributes instanceof Map?n.attributes:n.attrs instanceof Map?n.attrs:
 new Map(Object.entries(n.attributes??{}));
const ownText=n=>typeof n.ownText==='string'?n.ownText:
 String(n.textContent).slice(0,Math.max(0,String(n.textContent).length-children(n).map(c=>String(c.textContent)).join('').length));
const mid=n=>n.getAttribute('data-member-id');
const sameTag=(n,t,k)=>{assert.equal(n.tagName,t);assert.equal(n.className,P+k);};
const ownAttrs=(n,pairs)=>assert.deepEqual([...attrs(n)],pairs);
const wrapper=(n,t,k,style)=>{sameTag(n,t,k);assert.equal(ownText(n),'');ownAttrs(n,[['style',style]]);};
const heading=(n,t,k,style,label)=>{
 sameTag(n,t,k);ownAttrs(n,[['style',style]]);assert.equal(ownText(n),label);assert.equal(children(n).length,0);
};
function view(n,kids=children(n),text=ownText(n),at=attrs(n)){
 const map=new Map(at);
 const r={...n,children:kids,ownText:text,getAttribute:key=>map.get(key)??null,
   get textContent(){return text+kids.map(c=>c.textContent).join('');}};
 // Both historical inert-DOM conventions are retained, including map order.
 if(n.attributes instanceof Map)r.attributes=map;
 else if(Object.hasOwn(n,'attributes'))r.attributes=Object.fromEntries(map);
 if(n.attrs instanceof Map)r.attrs=map;
 return r;
}
function replaceStyle(node,style){
 const a=new Map(attrs(node));assert.ok(a.has('style'));a.set('style',style);return a;
}
function priorDomain(row){
 const d=children(row).filter(n=>cls(n,'category'));
 if(!d.length)return null;
 const v=one(d).textContent;assert.ok(v.startsWith('Domäne: '));
 const domain=v.slice('Domäne: '.length);
 // Known historical fixture vocabulary: this literal is the missing-domain
 // caption. A conflicting explicit domain would fail group/caption equality.
 return domain==='nicht angegeben'?null:domain;
}
function priorDirect(row){
 const b=one(children(row).filter(n=>cls(n,'basis'))).textContent;
 assert.ok(b.startsWith('Mitgliedschaft: '));
 const parts=b.slice('Mitgliedschaft: '.length).split(' · ');
 assert.ok(parts.every(v=>['direkt angegeben','wirksam angegeben','nicht angegeben'].includes(v)));
 return parts.includes('direkt angegeben');
}
const sensor=d=>d==='sensor'||d==='binary_sensor';
const domainHeading=d=>{
 const labels={light:'Weitere Leuchten',climate:'Klima',media_player:'Medien',
  switch:'Schalter',vacuum:'Reinigungsgeräte',camera:'Kameras',cover:'Beschattung',
  fan:'Ventilatoren',humidifier:'Luftfeuchte-Geräte'};
 return Object.hasOwn(labels,d)?labels[d]:'Weitere Geräte · '+d;
};
function legacyRow(current,prior){
 sameTag(current,'li','member-row');sameTag(prior,'li','member-row');
 assert.equal(mid(current),mid(prior));assert.equal(ownText(current),'');
 assert.equal(current.getAttribute('style'),sensor(priorDomain(prior))?S.compact:S.card);
 assert.equal(prior.getAttribute('style'),S.oldCard);
 assert.deepEqual([...attrs(current)].filter(([k])=>k!=='style'),[...attrs(prior)].filter(([k])=>k!=='style'));
 const c=children(current);
 assert.ok(c.length===2||c.length===3);
 const [summary,metadata,figure]=c;
 if(figure!==undefined)sameTag(figure,'figure','history');
 wrapper(summary,'div','member-summary',S.summary);
 wrapper(metadata,'div','member-metadata',S.metadata);
 const sc=children(summary),mc=children(metadata);
 const supplied=current.getAttribute('data-report-status')==='supplied';
 assert.deepEqual(sc.map(n=>n.className),[P+'member-title',...(supplied?[P+'report-value']:[]),P+'report-status']);
 assert.ok(mc.length>=5);assert.deepEqual(mc.slice(0,3).map(n=>n.className),[P+'entity-id',P+'stable-member',P+'basis']);
 assert.equal(mc.at(-1).className,P+'original-target');
 // No semantic metadata is removed or copied from the old visual.
 // In particular camera, aliases, report and full SVG history stay original.
 const reordered=[sc[0],...mc.slice(0,3),sc.at(-1),...(supplied?[sc[1]]:[]),...mc.slice(3),...(figure===undefined?[]:[figure])];
 return view(current,reordered,ownText(current),replaceStyle(current,S.oldCard));
}
function expectedGroups(prior,rows){
 const used=new Set(),groups=[];
 const add=(kind,label,ids,compact=false,domain=null)=>{
   if(!ids.length)return;
   assert.ok(ids.every(id=>!used.has(id)));ids.forEach(id=>used.add(id));
   groups.push({kind,label,ids,compact,domain});
 };
 add('direct-light','Direkt zugeordnete Beleuchtung',rows.filter(r=>priorDomain(r)==='light'&&priorDirect(r)).map(mid),false,'light');
 add('sensors','Sensoren und Binärsensoren',rows.filter(r=>sensor(priorDomain(r))).map(mid),true);
 const categories=one(children(prior).filter(n=>cls(n,'categories')));
 const domainSeen=new Set();
 for(const group of children(categories).filter(n=>cls(n,'domain-group'))){
  const literal=one(children(group).filter(n=>cls(n,'domain-heading'))).textContent;
  assert.ok(literal.startsWith('Domäne: '));
  const d=literal.slice('Domäne: '.length),domain=d==='nicht angegeben'?null:d;
  assert.ok(!domainSeen.has(domain));domainSeen.add(domain);
  const refs=walk(group).filter(n=>cls(n,'member-ref')).map(n=>n.getAttribute('data-member-ref'));
  assert.equal(new Set(refs).size,refs.length);
  assert.ok(refs.every(id=>rows.some(r=>mid(r)===id&&priorDomain(r)===domain)));
  add(domain===null?'unclassified':'domain',domain===null?'Keine Domäne angegeben':domainHeading(domain),
      rows.filter(r=>refs.includes(mid(r))&&!used.has(mid(r))).map(mid),false,domain);
 }
 assert.equal(used.size,rows.length);
 return groups;
}
const oldShared='Mehrere lokale Mitgliedsbezüge zu derselben ausdrücklich gelieferten Geräte-ID.';
const newShared='Mehrere Entitäten desselben Geräts: lokale Mitgliedsbezüge zu derselben ausdrücklich gelieferten Geräte-ID.';
function replaceShared(n){
 if(cls(n,'shared-local')){
  assert.equal(ownText(n),newShared);assert.equal(children(n).length,0);
  return view(n,[],oldShared);
 }
 const kids=children(n).map(replaceShared);
 return kids.some((c,i)=>c!==children(n)[i])?view(n,kids):n;
}
function legacyInventory(current,prior){
 assert.equal(current.className,'ps-device-inventory');assert.equal(prior.className,'ps-device-inventory');
 const oldBoxes=children(prior).filter(n=>cls(n,'members')),newBoxes=children(current).filter(n=>cls(n,'members'));
 assert.equal(newBoxes.length,oldBoxes.length);
 if(!oldBoxes.length)return replaceShared(current);
 const oldBox=one(oldBoxes),newBox=one(newBoxes);
 assert.equal(ownText(newBox),'');assert.equal(ownText(oldBox),'');
 assert.deepEqual([...attrs(newBox)],[...attrs(oldBox)]);
 sameTag(oldBox,'section','members');sameTag(newBox,'section','members');
 const [oldHeading,oldList]=children(oldBox);assert.equal(children(oldBox).length,2);
 heading(oldHeading,'h4','group-heading',S.title,'Mitglieder');
 sameTag(oldList,'ul','rows');assert.equal(ownText(oldList),'');
 ownAttrs(oldList,[['style',S.grid],['aria-label','Lokale Geräte- und Entitätsmitglieder']]);
 const oldRows=children(oldList),oldIds=oldRows.map(mid);assert.equal(new Set(oldIds).size,oldRows.length);
 assert.ok(oldRows.length>0&&oldRows.every(n=>cls(n,'member-row')));
 const groups=expectedGroups(prior,oldRows);
 const [newHeading,...newGroups]=children(newBox);
 heading(newHeading,'h4','group-heading',S.title,'Geräte und Sensoren');
 assert.equal(newGroups.length,groups.length);
 const oldById=new Map(oldRows.map(r=>[mid(r),r])),projected=new Map();
 groups.forEach((g,i)=>{
  const group=newGroups[i];
  sameTag(group,'section','member-group');assert.equal(ownText(group),'');
  ownAttrs(group,[['style',S.group],['data-device-group-kind',g.kind],['aria-label',g.label],...(g.domain===null?[]:[['data-domain',g.domain]])]);
  assert.equal(children(group).length,2);
  const [title,list]=children(group);heading(title,'p','member-group-title',S.subgroupTitle,g.label);
  sameTag(list,'ul','rows');assert.equal(ownText(list),'');
  ownAttrs(list,[['style',g.compact?S.list:S.grid],['aria-label',g.label]]);
  assert.deepEqual(children(list).map(mid),g.ids);
  for(const row of children(list)){
   const id=mid(row);assert.ok(!projected.has(id));assert.ok(oldById.has(id));
   projected.set(id,legacyRow(row,oldById.get(id)));
  }
 });
 assert.equal(projected.size,oldRows.length);
 const priorListView=view(children(newGroups[0])[1],oldIds.map(id=>projected.get(id)),'',
  new Map([['style',S.grid],['aria-label','Lokale Geräte- und Entitätsmitglieder']]));
 const priorMemberBox=view(newBox,[view(newHeading,[],'Mitglieder'),priorListView]);
 return view(current,children(current).map(c=>c===newBox?priorMemberBox:replaceShared(c)));
}
/** For old-vs-new appearance assertions only. The caller still compares the
 * ENTIRE serializer output with the unchanged historical visual. */
export function legacyDeviceAppearance(currentRoot,historicalRoot){
 if(cls(currentRoot,'member-row')||cls(historicalRoot,'member-row'))return legacyRow(currentRoot,historicalRoot);
 const prior=walk(historicalRoot).filter(n=>n.className==='ps-device-inventory');
 const current=walk(currentRoot).filter(n=>n.className==='ps-device-inventory');
 assert.equal(current.length,prior.length);
 if(!current.length)return currentRoot;
 const target=one(current),priorTarget=one(prior);
 const replacement=legacyInventory(target,priorTarget);
 function rebuild(n){
  if(n===target)return replacement;
  const kids=children(n).map(rebuild);
  return kids.some((c,i)=>c!==children(n)[i])?view(n,kids):n;
 }
 return rebuild(currentRoot);
}
