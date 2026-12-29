/* Test-only exact old-House -> approved compact-layout tree expectation.
 * All old labels/values/attributes, member/native/role children and ordering
 * are retained except the four explicitly approved layout transformations.
 * Only for historical layout comparators without new Area setup fields.
 * This is not a renderer or a runtime dependency.
 */
import assert from 'node:assert/strict';

const H='ps-house-overview';
const node=(tag,cls='',ownText='',attrs=[],children=[])=>({tag,cls,ownText,attrs,children});
const at=(n,k)=>n.attrs.find(([key])=>key===k)?.[1];
const one=(items,label)=>{assert.equal(items.length,1,label);return items[0];};
function snap(n){
  assert.ok(n&&typeof n.tagName==='string'&&typeof n.className==='string'&&typeof n.ownText==='string'&&Array.isArray(n.children));
  // Existing isolated test DOMs expose either attributes or attrs as Map.
  // Read every entry in the original order; no attribute is discarded.
  const attrs=n.attributes??n.attrs;
  assert.ok(attrs instanceof Map);
  return node(n.tagName,n.className,n.ownText,[...attrs],n.children.map(snap));
}
function expectTag(n,tag,cls){assert.equal(n.tag,tag);assert.equal(n.cls,cls);}
function expectLabel(n,tag,text){assert.deepEqual(n,node(tag,'',text));}
function grouped(tag,klass,kind,children){return node(tag,klass,'',[['data-overview-group',kind]],children);}
function disclosure(klass,label,kind,children){
  return grouped('details',klass,kind,[node('summary',H+'__disclosure-title',label),...children]);
}
const FIELD=H+'__field';
function label(field){
  expectTag(field,'div',FIELD);
  assert.equal(field.children.length,2);
  expectTag(field.children[0],'dt','');
  assert.equal(field.children[1].tag,'dd');
  return field.children[0].ownText;
}
function moduleTree(old){
  expectTag(old,'section',H+'__module-summary');
  const id=at(old,'data-module-id');assert.ok(typeof id==='string'&&id.length>0);
  assert.equal(old.children.length,3);expectLabel(old.children[0],'h5',id);
  const [title,light,lux]=old.children;
  expectTag(light,'div',H+'__role-summary');expectTag(lux,'div',H+'__role-summary');
  assert.equal(at(light,'data-role'),'light');assert.equal(at(lux,'data-role'),'lux');
  for(const row of [light,lux])assert.ok(['known','absent','ambiguous','unavailable'].includes(at(row,'data-role-status')));
  return {id,visible:[light,lux].some(r=>at(r,'data-role-status')!=='absent'),
    item:{...old,children:[title,lux,light]}};
}
function compactZone(old){
  expectTag(old,'article',H+'__zone');
  assert.equal(old.children.length,4,'exact historical zone card shape');
  const [heading,fields,modules,native]=old.children;
  expectLabel(heading,'h3','Zone '+at(old,'data-zone-id'));
  expectTag(fields,'dl',H+'__fields');expectTag(modules,'section',H+'__module-summaries');
  expectTag(native,'section',H+'__native-inventory');
  // Select existing captured fields exactly once, move to the explicit
  // primary order, and preserve the original order of every remaining pair.
  fields.children.forEach(label);
  const presence=one(fields.children.filter(f=>f.children[1].cls===H+'__presence'),'existing overview occupancy pair');
  assert.ok(['Anwesenheitsmeldung im Überblick','Anwesenheitsmeldung im Überblick (nativer Zonenanker)'].includes(label(presence)));
  const count=one(fields.children.filter(f=>label(f)==='Deklarierte Mitglieder dieser Zone'),'existing local member count');
  const sharedCount=one(fields.children.filter(f=>label(f)==='Davon in mehreren Zonen zugeordnet'),'existing shared membership count');
  const area=fields.children.filter(f=>f.children[1].cls===H+'__area-reference-value');
  assert.ok(area.every(f=>at(f.children[1],'data-configuration-status')==='configured'));
  assert.ok(area.every(f=>['Raumtemperatur','Raumfeuchte'].includes(label(f))));
  const orderedArea=['Raumtemperatur','Raumfeuchte'].flatMap(k=>area.filter(f=>label(f)===k));
  assert.deepEqual(area,orderedArea);
  const primaryFields=[presence,...orderedArea,count,sharedCount];
  const moved=new Set(primaryFields);assert.equal(moved.size,primaryFields.length);
  const secondaryFields=fields.children.filter(f=>!moved.has(f));
  assert.equal(primaryFields.length+secondaryFields.length,fields.children.length);
  const metrics={...fields,attrs:[...fields.attrs,['data-overview-group','metrics']],children:primaryFields};

  const [moduleHeading,...remaining]=modules.children;
  expectLabel(moduleHeading,'h4','Modulbezüge (Kurzansicht)');
  const empty=remaining.length===1&&remaining[0].tag==='p';
  let primaryModules,secondaryModules=[];
  if(empty){
    assert.deepEqual(remaining[0],node('p',H+'__note','Keine Module deklariert.'));
    primaryModules=[moduleHeading,remaining[0]];
  }else{
    assert.ok(remaining.length>0,'old module group is explicit');
    const declared=remaining.map(moduleTree);
    assert.equal(new Set(declared.map(m=>m.id)).size,declared.length);
    const visible=declared.filter(m=>m.visible).map(m=>m.item),unassigned=declared.filter(m=>!m.visible).map(m=>m.item);
    assert.equal(visible.length+unassigned.length,declared.length);
    primaryModules=[moduleHeading,...(visible.length?visible:[node('p',H+'__note','Keine Licht- oder Helligkeitszuordnung für die angegebenen Module.')])];
    if(unassigned.length)secondaryModules=[node('section',H+'__unassigned-modules','',[],[
      node('h4','','Weitere deklarierte Module (ohne Licht-/Helligkeitszuordnung)'),...unassigned
    ])];
  }
  const visibleModules={...modules,attrs:[...modules.attrs,['data-overview-group','lighting']],children:primaryModules};
  const primary=grouped('section',H+'__primary','primary',[metrics,visibleModules]);
  const detail=disclosure(H+'__details','Zuordnungen, Module und native Details','zone-details',[
    {...fields,children:secondaryFields},...secondaryModules,native
  ]);
  return {...old,children:[heading,primary,detail]};
}
export function assertHouseCompactAgainstHistorical(currentRoot,historicalRoot){
  const old=snap(historicalRoot),current=snap(currentRoot);
  expectTag(old,'section',H);
  assert.deepEqual(old.attrs,[['aria-label','Hausübersicht'],['data-snapshot-id',at(old,'data-snapshot-id')]]);
  assert.equal(old.children.length,7,'exact historical house shape');
  const [title,note,totals,cards,members,houseLimit,appLimit]=old.children;
  expectLabel(title,'h2','Hausübersicht');expectTag(totals,'dl',H+'__fields');
  expectTag(cards,'section',H+'__zones');expectTag(members,'section',H+'__members');
  const [memberHeading,...memberContents]=members.children;
  expectLabel(memberHeading,'h3','Mitglieder im Haus (je Kennung einmal)');
  const newCards={...cards,children:cards.children.map(z=>{
    if(z.tag==='p'){
      assert.deepEqual(z,node('p',H+'__note','Keine Zonen in der bereitgestellten Ansicht.'));
      assert.equal(cards.children.length,1);return z;
    }
    return compactZone(z);
  })};
  const newMembers=disclosure(H+'__members',memberHeading.ownText,'house-members',memberContents);
  const expected={...old,
    attrs:[old.attrs[0],['data-overview-layout','compact'],old.attrs[1]],
    children:[title,note,totals,newCards,newMembers,houseLimit,appLimit]};
  // FULL tree, including exact tags/text/classes/attrs/order/descendants.
  // New neutral setup captions are explicitly NOT permitted in these
  // legacy historical no-Area-option comparisons. Separate Area tests
  // verify actual supplied configured/unresolved/not-declared statuses.
  assert.deepEqual(current,expected,'only approved exact compact House hierarchy may differ');
}
