import assert from 'node:assert/strict';

/*
 * Historical comparison only: expected approved progressive ModuleDetail
 * DOM shape from an exact existing older rendered tree. The serializer
 * remains the caller's full [tag,class,ownText,attributes,children] tree.
 * No current renderer, no DOM creation or data/projection calculation.
 * Only explicitly enumerated local presentation edits are transformed.
 */
const [TAG,CLS,TEXT,ATTR,KIDS]=[0,1,2,3,4];
const P='ps-module-detail__';
const CARD='min-width:0;max-width:100%;overflow-wrap:anywhere;box-sizing:border-box';
const GRID='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.6rem;'+CARD;
const SUMMARY='min-height:44px;box-sizing:border-box;padding:.6rem 0;cursor:pointer;font-weight:600;overflow-wrap:anywhere';
const PANEL=CARD+';border:1px solid var(--divider-color,#8886);border-radius:.5rem;padding:.15rem .55rem';
const node=(tag,cls='',own='',attrs=[],children=[])=>[tag,cls,own,attrs,children];
const has=(n,k)=>typeof n[CLS]==='string'&&n[CLS].split(' ').includes(k);
const attr=(n,k)=>{const a=n[ATTR].filter(x=>x[0]===k);assert(a.length<=1,'duplicate attribute in historical tree');return a.length?a[0][1]:null;};
const direct=(n,k)=>n[KIDS].filter(x=>has(x,k));
const one=(xs,k)=>{assert.equal(xs.length,1,'expected one historical '+k);return xs[0];};
const atMostOne=(xs,k)=>{assert(xs.length<=1,'duplicate historical '+k);return xs[0]??null;};
function style(n,v,before=null){
  assert.equal(attr(n,'style'),null,'unapproved preexisting style on '+n[CLS]);
  const i=before===null?-1:n[ATTR].findIndex(x=>x[0]===before);
  if(i<0)n[ATTR].push(['style',v]);else n[ATTR].splice(i,0,['style',v]);
}
function swapRange(parent,oldNodes,newNodes){
  assert(oldNodes.length>0);
  const a=parent[KIDS],at=a.indexOf(oldNodes[0]);assert(at>=0);
  assert.deepEqual(a.slice(at,at+oldNodes.length),oldNodes,'historical direct presentation order');
  a.splice(at,oldNodes.length,...newNodes);
}
function disclosure(kind,title,children){
  return node('details',P+'disclosure','',[['data-detail-kind',kind],['style',PANEL]],
    [node('summary',P+'disclosure-title',title,[['style',SUMMARY]],[]),...children]);
}
const simpleFields=kids=>node('dl',P+'fields','',[],kids);
function label(field){
  assert.equal(field[TAG],'div');assert.equal(field[CLS],P+'field');
  assert.equal(field[KIDS].length,2);assert.equal(field[KIDS][0][TAG],'dt');assert.equal(field[KIDS][1][TAG],'dd');
  return field[KIDS][0][TEXT];
}
function declaredFields(list,order){
  assert.equal(list[TAG],'dl');assert.equal(list[CLS],P+'fields');assert.equal(list[TEXT],'');
  assert.deepEqual(list[ATTR],[]);
  const names=list[KIDS].map(label);
  assert.equal(new Set(names).size,names.length);
  assert.deepEqual(names,order.filter(n=>names.includes(n)),'unrecognised or reordered historical field');
  return new Map(list[KIDS].map(f=>[label(f),f]));
}
const labels={
  role:['Deklarierte Referenzen','Bezeichnete Referenz','Bezeichneter Meldebezug','Meldung','Angegebene Meldungsquelle','Angegebener Meldungszeitpunkt'],
  parameter:['Parameterkennung','Deklarierter Typ','Pflichtangabe (deklariert)','Status','Grund','Deklarierter Wert','Deklarierte Einheit']
};

function role(card){
  assert.equal(card[TAG],'section');assert.equal(card[CLS],P+'role');
  const title=one(direct(card,P+'role-title'),'role title'),status=one(direct(card,P+'status'),'role status'),
    reason=one(direct(card,P+'reason'),'role reason'),fields=atMostOne(direct(card,P+'fields'),'role fields');
  assert.deepEqual(card[KIDS].slice(0,3),[title,status,reason]);
  style(card,CARD);
  const known=attr(card,'data-status')==='known';
  if(!fields){assert(!known,'known role lacks historical report');return;}
  const values=declaredFields(fields,labels.role);
  const reported=values.get('Meldung')??null;
  assert.equal(reported!==null,known,'historical report/known correspondence');
  if(reported){
    const value=reported[KIDS][1];
    assert.equal(value[CLS],P+'reported-value');
    style(value,'font-size:1.15rem;font-weight:700;overflow-wrap:anywhere');
    fields[KIDS]=fields[KIDS].filter(f=>f!==reported);
  }
  const disclosed=disclosure('role-reference','Bezug und Meldungsdetails',
    [...(known?[reason]:[]),fields]);
  if(known)swapRange(card,[reason,fields],[simpleFields([reported]),disclosed]);
  else swapRange(card,[fields],[disclosed]);
}
// Test-only expectation from the actual historical App/Composer DTO, not
// from DOM titles or current renderer output. The entire old tree remains
// compared; only the expected newly qualified attribute is appended.
const dataOwn=(obj,key)=>{
  const d=obj!=null&&Object.getOwnPropertyDescriptor(obj,key);
  return !!(d?.enumerable&&Object.hasOwn(d,'value'));
};
const exactData=(obj,keys)=>obj!==null&&typeof obj==='object'&&
  [Object.prototype,null].includes(Object.getPrototypeOf(obj))&&
  Reflect.ownKeys(obj).length===keys.length&&keys.every(k=>dataOwn(obj,k));
const denseData=xs=>Array.isArray(xs)&&Reflect.ownKeys(xs).length===xs.length+1&&
  Array.from(xs.keys(),i=>dataOwn(xs,i)).every(Boolean);
const declaredID=x=>typeof x==='string'&&x.length>0&&x.trim()===x;
function revToken(x){
  if(declaredID(x))return ['string',x];
  return Number.isSafeInteger(x)&&x>=0?['number',Object.is(x,-0)?'-0':String(x)]:null;
}
function expectedContext(descriptor,projection,module){
  const sc=descriptor.scope;
  if(!exactData(descriptor,['scope','module_role','bindings','issues'])||
    !exactData(sc,['zone_id','revision','snapshot_id','module_id'])||
    !denseData(descriptor.bindings)||!denseData(descriptor.issues)||
    !['zone_id','revision','snapshot_id'].every(k=>dataOwn(projection,k))||
    !dataOwn(module,'module_id')||
    !['zone_id','snapshot_id','module_id'].every(k=>declaredID(sc[k]))||
    !['presence','light','lux'].includes(descriptor.module_role)||
    sc.zone_id!==projection.zone_id||sc.snapshot_id!==projection.snapshot_id||
    !Object.is(sc.revision,projection.revision)||sc.module_id!==module.module_id)
    return null;
  const r=revToken(sc.revision);
  return r?[sc.zone_id,r,sc.module_id,descriptor.module_role]:null;
}
const descriptorIdentity=b=>[b.binding_kind,b[b.binding_kind==='rule'?'rule_id':'helper_id']];
function expectedBindingKey(context,descriptor,entry){
  if(!context)return null;
  const [kind,id]=descriptorIdentity(entry);
  if(!['rule','helper'].includes(kind)||!declaredID(id)||
    descriptor.bindings.filter(b=>{const [k,v]=descriptorIdentity(b);return k===kind&&v===id;}).length!==1)
    return null;
  const revisionKey=kind+'_revision', ownRevision=Object.hasOwn(entry,revisionKey);
  const fields=['binding_kind',kind+'_id','label','parameters',...(kind==='rule'||ownRevision?[revisionKey]:[])];
  if(!exactData(entry,fields)||!denseData(entry.parameters))return null;
  const r=kind==='rule'||ownRevision?revToken(entry[revisionKey]):['absent'];
  return r?[...context,kind,id,r]:null;
}
function expectedFieldKey(binding,field){
  const fields=['parameter_id','label','kind','required','unit','status','reason',
    ...(Object.hasOwn(field,'value')?['value']:[])];
  const reasons={konfiguriert:'CONFIGURED_VALUE',fehlt:'REQUIRED_VALUE_MISSING',optional:'OPTIONAL_VALUE_NOT_SET'};
  if(!exactData(field,fields)||!declaredID(field.parameter_id)||
    binding.parameters.filter(p=>p.parameter_id===field.parameter_id).length!==1||
    typeof field.label!=='string'||!field.label.trim()||
    !['duration','illuminance','reference','boolean'].includes(field.kind)||
    typeof field.required!=='boolean'||!Object.hasOwn(reasons,field.status)||
    reasons[field.status]!==field.reason||
    field.status==='fehlt'&&!field.required||field.status==='optional'&&field.required)
    return null;
  return field.parameter_id;
}
function expectedDisclosure(kind,title,children,bindingKey,fieldKey=null){
  const panel=disclosure(kind,title,children);
  if(bindingKey!==null&&(kind==='parameter-binding'||fieldKey!==null))
    panel[ATTR].push(['data-disclosure-key',JSON.stringify([
      'pilotsuite.parameter-disclosure/1',kind,...bindingKey,...(fieldKey===null?[]:[fieldKey])])]);
  return panel;
}
function exactBindingSource(list,b){
  // The actual descriptor supplies the ID/revision. The old visible facts
  // are checked in their original order, never parsed back into identity.
  const rule=b.binding_kind==='rule',idLabel=rule?'Regelkennung':'Helferkennung',
    revLabel=rule?'Regelrevision':'Helferrevision',rk=rule?'rule_revision':'helper_revision';
  assert(['rule','helper'].includes(b.binding_kind));
  const map=declaredFields(list,[idLabel,revLabel]);
  const facts=[[idLabel,b[rule?'rule_id':'helper_id']]];
  if(rule||Object.hasOwn(b,rk))facts.push([revLabel,String(b[rk])+(typeof b[rk]==='number'?' (Zahl)':' (Text)')]);
  assert.deepEqual([...map].map(([k,f])=>[k,f[KIDS][1][TEXT]]),facts,
    'historical binding must match its actual typed descriptor');
}
function parameterSection(section,descriptor,projection,module){
  const bindings=atMostOne(direct(section,P+'parameter-bindings'),'parameter list');
  assert.equal(attr(section,'data-parameter-role'),descriptor.module_role);
  assert(Array.isArray(descriptor.bindings),'actual historical parameter declarations required');
  assert.equal(bindings?.[KIDS].length??0,descriptor.bindings.length);
  if(!bindings)return;
  const context=expectedContext(descriptor,projection,module);
  for(const [index,binding] of bindings[KIDS].entries()){
    const entry=descriptor.bindings[index];
    assert.equal(attr(binding,'data-binding-kind'),entry.binding_kind);
    assert.equal(one(direct(binding,P+'parameter-binding-label'),'binding label')[TEXT],entry.label);
    const bindingKey=expectedBindingKey(context,descriptor,entry);
    assert.equal(binding[CLS],P+'parameter-binding');
    const source=one(direct(binding,P+'fields'),'binding fields');
    assert.equal(source[TAG],'dl');
    exactBindingSource(source,entry);
    swapRange(binding,[source],[expectedDisclosure('parameter-binding','Regel- oder Helferkennung',[source],bindingKey)]);
    const ps=atMostOne(direct(binding,P+'parameters'),'binding parameters');
    assert(Array.isArray(entry.parameters));assert.equal(ps?.[KIDS].length??0,entry.parameters.length);
    if(!ps)continue;
    for(const [fieldIndex,item] of ps[KIDS].entries()){
      const parameter=entry.parameters[fieldIndex];
      assert.deepEqual(['data-parameter-id','data-parameter-status','data-parameter-reason'].map(k=>attr(item,k)),
        [parameter.parameter_id,parameter.status,parameter.reason]);
      assert.equal(item[CLS],P+'parameter');
      const fields=one(direct(item,P+'fields'),'parameter fields'), map=declaredFields(fields,labels.parameter);
      for(const k of ['Parameterkennung','Status','Grund'])assert(map.has(k),'missing historical '+k);
      const technical=labels.parameter.slice(0,3).filter(k=>map.has(k)).map(k=>map.get(k));
      fields[KIDS]=['Deklarierter Wert','Deklarierte Einheit','Status','Grund'].filter(k=>map.has(k)).map(k=>map.get(k));
      assert.equal(map.get('Parameterkennung')[KIDS][1][TEXT],parameter.parameter_id);
      swapRange(item,[fields],[fields,expectedDisclosure('parameter-field','Parameterdetails',
        [simpleFields(technical)],bindingKey,expectedFieldKey(entry,parameter))]);
    }
  }
}
function learning(section){
  const ctx=one(direct(section,P+'fields'),'learning fields');
  const components=['learning-history','learning-proposal','learning-later','learning-feedback'].map(k=>one(direct(section,P+k),k));
  swapRange(section,[ctx,...components],[disclosure('learning-evidence','Beobachtungsfenster, Vorschlag und Rückmeldung',[ctx,...components])]);
}
function area(section){
  const fields=one(direct(section,P+'fields'),'Area fields');style(fields,GRID);
  for(const row of fields[KIDS]){
    assert.equal(row[CLS],P+'area-reference');
    style(row,CARD,'data-reference-id');
    const dt=one(row[KIDS].filter(n=>n[TAG]==='dt'),'Area title');
    const value=one(direct(row,P+'area-value'),'Area value');
    const reporter=atMostOne(direct(row,P+'area-reporter'),'Area reporter');
    assert.deepEqual(row[KIDS],[dt,...(reporter?[reporter]:[]),value]);
    row[KIDS]=[dt,value,...(reporter?[reporter]:[])];
  }
}
function moduleCard(card,projection,parameterProjections,consumed){
  assert.equal(card[TAG],'article');style(card,'display:grid;gap:.55rem;'+CARD);
  const roles=direct(card,P+'role');assert.equal(roles.length,2);
  assert.deepEqual(roles.map(n=>attr(n,'data-role')),['light','lux']);
  roles.forEach(role);
  const grid=node('div',P+'role-grid','',[['style',GRID]],roles);
  swapRange(card,roles,[grid]);
  const params=direct(card,P+'parameter-projection');
  const id=attr(card,'data-module-id');
  const module=one(projection.modules.filter(m=>m.module_id===id),'actual historical module identity');
  for(const section of params){
    const roleID=attr(section,'data-parameter-role');
    const descriptor=one(parameterProjections.filter(p=>p.scope?.module_id===id&&p.module_role===roleID),
      'actual historical module parameter descriptor');
    assert(!consumed.has(descriptor),'duplicate historical parameter descriptor');
    consumed.add(descriptor);
    parameterSection(section,descriptor,projection,module);
  }
  const graph=atMostOne(direct(card,P+'rule-references'),'RuleFlow');
  if(graph){
    const wrapped=attr(graph,'data-rule-flow-status')==='supplied'&&direct(graph,'ps-rule-flow__rule').length>0
      ?disclosure('rule-flow','Regelpfad und Belege',[graph]):graph;
    const gIndex=card[KIDS].indexOf(graph),afterGrid=card[KIDS].indexOf(grid)+1;
    assert.equal(gIndex,afterGrid,'historical graph precedes parameters');
    card[KIDS].splice(gIndex,1);
    const insert=params.length?card[KIDS].indexOf(params.at(-1))+1:afterGrid;
    assert(insert>=afterGrid);
    card[KIDS].splice(insert,0,wrapped);
  }
  const w08=atMostOne(direct(card,P+'learning'),'learning section');
  if(w08)learning(w08);
}
function moduleRoot(root,historicalView){
  assert.equal(root[TAG],'section');assert.equal(root[CLS],'ps-module-detail');
  const {projection,parameterProjections}=historicalView;
  assert(projection&&Array.isArray(projection.modules)&&Array.isArray(parameterProjections),
    'actual historical view projection and parameter declarations required');
  assert.deepEqual(['data-zone-id','data-revision','data-revision-type','data-snapshot-id'].map(k=>attr(root,k)),
    [projection.zone_id,String(projection.revision),typeof projection.revision,projection.snapshot_id],
    'historical root must match actual projection (typed key uses DTO, not DOM text)');
  const consumed=new Set();
  style(root,'display:grid;gap:.65rem;'+CARD);
  const context=one(direct(root,P+'context'),'zone context');
  assert.deepEqual(context[KIDS].map(label),['Zone','Revision','Snapshot']);
  const [zone,revision,snapshot]=context[KIDS];
  context[KIDS]=[zone];
  swapRange(root,[context],[context,disclosure('zone-context','Revisions- und Snapshotdetails',[simpleFields([revision,snapshot])])]);
  const presence=one(direct(root,P+'role'),'shared presence');assert.equal(attr(presence,'data-role'),'presence');role(presence);
  const areaSection=atMostOne(direct(root,P+'area-measurements'),'Area section');if(areaSection)area(areaSection);
  const modules=one(direct(root,P+'modules'),'modules');
  direct(modules,P+'module').forEach(card=>moduleCard(card,projection,parameterProjections,consumed));
  assert.equal(consumed.size,parameterProjections.length,'every actual historical parameter descriptor consumed exactly once');
  const memberships=one(direct(root,P+'memberships'),'memberships');
  const list=atMostOne(direct(memberships,P+'membership-list'),'membership list');if(list)swapRange(memberships,[list],[disclosure('membership','Mitgliedschaftsdetails',[list])]);
}

/** Strict expected complete tree for the intentionally changed ModuleDetail
 * form. Every old field and all other renderers remain in the output.
 * Call only for a known historical old-ModuleDetail comparator. */
export function expectedProgressiveModuleTree(historicalTree,historicalView){
  assert(historicalView&&typeof historicalView==='object','actual historical view required');
  const projected=structuredClone(historicalTree);
  let roots=0;
  function visit(n){
    assert(Array.isArray(n)&&n.length===5&&Array.isArray(n[ATTR])&&Array.isArray(n[KIDS]),'historical full tree shape required');
    if(n[CLS]==='ps-module-detail'){
      roots++;moduleRoot(n,historicalView);return;
    }
    n[KIDS].forEach(visit);
  }
  visit(projected);assert.equal(roots,1,'one historical selected ModuleDetail root');
  return projected;
}

/** Same selected module/membership subtree after the exact approved form
 * delta; used when a separate native-anchor report changes the presence card. */
export function expectedProgressiveModuleSection(historicalTree,klass,historicalView){
  assert(['ps-module-detail__modules','ps-module-detail__memberships'].includes(klass));
  const root=expectedProgressiveModuleTree(historicalTree,historicalView);
  assert.equal(root[CLS],'ps-module-detail');
  return one(direct(root,klass),klass);
}

/** For the two legacy Anchor App tests whose full App includes the precise
 * five-owned-field inert DOM shim. Preserve all App/view properties,
 * including each selected item's full ordered descendant attributes/text.
 * Both semantic deepEqual and ordered JSON comparison are still performed. */
export function progressiveModuleAppShape(app,historical=false){
  function exactInertTree(n){
    assert.deepEqual(Object.keys(n).sort(),['attributes','children','className','ownText','tagName']);
    assert(n.attributes instanceof Map);
    return [n.tagName,n.className,n.ownText,[...n.attributes],n.children.map(exactInertTree)];
  }
  return {...app,zoneViews:app.zoneViews.map(view=>{
    const rendered=exactInertTree(view.element);
    return {...view,element:historical?expectedProgressiveModuleTree(rendered,view):rendered};
  })};
}
