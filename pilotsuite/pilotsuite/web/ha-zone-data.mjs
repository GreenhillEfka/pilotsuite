// Read-only handoff. Use one server-supplied, user-scoped Home Assistant snapshot.
// Registry data outside the declared group and arbitrary state attributes
// are deliberately dropped before the presentation is given any input.
import {prepareStockScopeAliases} from './stock-scope-aliases.mjs';

const text=x=>typeof x==='string' && x.trim()===x && x.length>0;
const domains=new Set(['binary_sensor','sensor','light','switch','media_player','climate',
  'fan','cover','input_boolean','input_number','number','select','input_select',
  'timer','automation','scene','script','camera','humidifier','vacuum']);
const domain=eid=>eid.split('.')[0];
function index(rows,key){
  const found=new Map();
  if(!Array.isArray(rows))throw new Error('HA_LIST_MISSING');
  for(const row of rows){
    if(!text(row?.[key])||found.has(row[key]))throw new Error('HA_IDENTITY_UNCLEAR');
    found.set(row[key],row);
  }
  return found;
}
function reading(s){
  const a=s.attributes;
  if(!text(s.state)||!a||typeof a!=='object'||Array.isArray(a)||
    ['restored','assumed_state'].some(k=>Object.hasOwn(a,k)&&a[k]!==false))return {};
  const out={state:s.state};
  if(['unknown','unavailable'].includes(s.state))return out;
  if(text(a.unit_of_measurement))out.unit=a.unit_of_measurement;
  if(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s.state)){
    const n=Number(s.state);
    if(Number.isFinite(n)&&(n!==0||!/[1-9]/.test(s.state.split(/[eE]/)[0])))out.numeric=n;
  }
  if(s.entity_id.startsWith('light.')&&s.state==='on'&&Number.isInteger(a.brightness)&&
    a.brightness>=0&&a.brightness<=255)
    out.brightnessPct=a.brightness===0?0:Math.max(1,Math.round(a.brightness*100/255));
  return out;
}
function observation(snapshot_id,row,s,values){
  const {state,unit,numeric,brightnessPct}=values;
  if(state===undefined)return null;
  const reported=s.last_reported??s.last_updated;
  return {snapshot_id,entity:{entity_id:row.entity_id,state,
    ...(unit===undefined?{}:{attributes:{unit_of_measurement:unit}})},
    ...(numeric===undefined?{}:{numeric}),...(brightnessPct===undefined?{}:{brightnessPct}),
    ...(text(reported)&&Number.isFinite(Date.parse(reported))?{reported_at:reported}:{})};
}

// An explicit, direct HA label is the sole inventory association. A configured
// reference never admits an extra member. All three views reuse the same graph.
function nativePrograms(scope,input,programs){
  const {zone_id,revision,snapshot_id}=scope;
  const zone={zone_id,revision,snapshot_id},module_id='Automationen';
  const moduleScope={...zone,module_id};
  const rows=input.deviceContent.entity_metadata;
  const local=new Map(rows.map(x=>[x.entity_id,x]));
  const links=new Map(input.scopeAliasInput.preparation.registry_member_links.map(x=>[x.entity_id,x]));
  const records=[],associations=[],rule_links=[],rules=[],items=[];
  for(const row of rows){
    const {entity_id:native_id,domain:kind,label}=row;
    if(!['scene','automation','script'].includes(kind))continue;
    const {stock_member}=links.get(native_id);
    const state=stock_member.state??null;
    const detail=programs?.[native_id],refs=new Set();
    let partial=false,graph=null;
    const native={snapshot_id,kind,native_id,native_revision:null,label,aliases:[],
      reported_state:state,original_target:null};
    if(kind==='scene'){
      native.last_activation_at=typeof state==='string'&&/^\d{4}-\d\d-\d\dT/.test(state)&&
        Number.isFinite(Date.parse(state))?state:null;
      const listed=detail?.members;
      partial=!Array.isArray(listed)||detail.partial!==false;
      for(const eid of Array.isArray(listed)?listed:[]){
        if(local.has(eid))refs.add(eid);else partial=true;
      }
    }
    if(kind==='automation'){
      native.enabled=state==='on'?true:state==='off'?false:null;
      partial=true;
      if(/^[a-f0-9]{64}$/.test(detail?.revision)&&Array.isArray(detail.steps)&&
         detail.steps.length>0&&detail.steps.length<=96&&Array.isArray(detail.edges)&&
         detail.steps.every(s=>['trigger','condition','action'].includes(s?.kind)&&text(s.label)&&Array.isArray(s.references))&&
         detail.edges.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(i=>Number.isSafeInteger(i)&&i>=0&&i<detail.steps.length))){
        partial=detail.partial!==false;
        const nodes=detail.steps.map((step,i)=>{
          const member=local.get(step.entity);
          for(const eid of step.references){
            if(local.has(eid))refs.add(eid);else if(eid!==scope.anchor)partial=true;
          }
          const name=member?.label??(step.entity===scope.anchor?'Zonenpräsenz':null);
          return {node_id:'n'+i,kind:step.kind,label:step.label+(name?' · '+name:''),
            member_id:member?.member_id??null};
        });
        const edges=detail.edges.map(([a,b],i)=>({edge_id:'e'+i,from_node_id:'n'+a,to_node_id:'n'+b,label:null}));
        native.native_revision=detail.revision;
        graph={scope:moduleScope,rule_id:native_id,rule_revision:detail.revision,
          label:label+(partial?' · Ausschnitt':'')+(native.enabled===false?' · Deaktiviert':''),nodes,edges};
        rules.push(graph);
        rule_links.push({scope:moduleScope,native_id,native_revision:detail.revision});
      }
    }
    records.push(native);
    associations.push({scope:zone,kind,native_id});
    items.push({row,partial,managed:kind==='automation'&&!!graph&&detail.managed===true,hasGraph:!!graph,references:[...refs].map(eid=>local.get(eid))});
  }
  if(records.length)input.appRequests={nativeInventoryRequests:[
    {request_id:'inventory:'+zone_id,scope:zone,records,associations,rule_links}]};
  if(rules.length){
    input.appRequests.styxSelection={scope:moduleScope};
    input.scopeAliasInput.module_ids.push(module_id);
    input.companions.ruleInputs=[{scope:moduleScope,rules,evidence:[],coverage:null,proposals:[]}];
    // Lights and illuminance sensors are declared individually by HA; no
    // "master" is guessed when the configuration names multiple candidates.
    const referenced=new Set(items.filter(x=>x.hasGraph).flatMap(x=>x.references));
    for(const member of referenced){
      const role=member.domain==='light'?'light':member.domain==='sensor'&&
        member.device_class==='illuminance'&&links.get(member.entity_id).stock_member.unit==='lx'?'lux':null;
      if(!role)continue;
      input.scopeAliasInput.assignments.push({module_id,role,reference_id:member.member_id,
        member_ids:[member.member_id],report_member_id:member.member_id});
    }
  }
  return items;
}


export function prepareHaZones({labels,entities,areas,devices,states,programs,incomplete=false},snapshot_id,marker='habitus_zone'){
  if(!text(snapshot_id)||!text(marker))throw new Error('HA_CONTEXT_MISSING');
  const labelIndex=index(labels,'label_id'),stateIndex=index(states,'entity_id');
  const areaIndex=index(areas,'area_id'),deviceIndex=index(devices,'id');
  const registry=index(entities,'entity_id'),validId=id=>typeof id==='string'&&/^[0-9a-f]{32}$/.test(id);
  index(entities.filter(e=>validId(e.id)),'id');
  const visible=e=>validId(e.id)&&e.disabled_by===null&&e.hidden_by===null&&
    stateIndex.has(e.entity_id)&&Array.isArray(e.labels)&&e.labels.every(text)&&
    new Set(e.labels).size===e.labels.length;
  const areaOf=e=>e.area_id??deviceIndex.get(e.device_id)?.area_id;
  const klass=e=>stateIndex.get(e.entity_id)?.attributes?.device_class??e.device_class??e.original_device_class;
  const candidates=[],zones=[];
  if(!labelIndex.has(marker))return {zones,reason:'marker_missing',excluded:0};
  const anchors=entities.filter(e=>domain(e.entity_id)==='binary_sensor'&&Array.isArray(e.labels)&&e.labels.includes(marker));
  for(const a of anchors){
    const tags=a.labels.filter(id=>id!==marker);
    if(!visible(a)||!['occupancy','presence'].includes(klass(a))||tags.length!==1||
       !labelIndex.has(tags[0])||anchors.filter(b=>b.labels.includes(tags[0])).length!==1)continue;
    candidates.push([a,tags[0]]);
  }
  for(const [a,tag] of candidates){
    const label=labelIndex.get(tag),anchor=a.entity_id,name=text(label.name)?label.name:tag;
    const zone_id='ha-zone-'+a.id,revision=snapshot_id;
    const scope={anchor,tag,zone_id,revision,snapshot_id};
    const rows=entities.filter(e=>visible(e)&&domains.has(domain(e.entity_id))&&
      e.labels.includes(tag)&&!e.labels.includes(marker));
    const safe=e=>({entity_id:e.entity_id,id:e.id,labels:[tag],disabled_by:null,hidden_by:null});
    const members=rows.map(e=>({id:e.entity_id,...reading(stateIndex.get(e.entity_id))}));
    const stock_zone={id:anchor,tag,name,members};
    const preparation=prepareStockScopeAliases({scope,stock_snapshot_id:snapshot_id,
      stock_projection:{status:'current',zones:[stock_zone],selected:{anchor,tag}},
      registry:{snapshot_id,labels:[{label_id:tag}],entities:[a,...rows].map(safe)},
      zone_mappings:[{zone_id,label_id:tag}],alias_policy:{fallback:'registry:<id>',persisted:[]}});
    if(preparation.status!=='prepared')throw new Error('HA_ALIAS_UNRESOLVED');
    const presenceAnchor={scope,anchor_registry_row:preparation.anchor_registry_row,
      alias:{member_id:'registry:'+a.id,entity_id:anchor}};
    const state=stateIndex.get(anchor),report=observation(snapshot_id,a,state,reading(state));
    if(report)presenceAnchor.record=report;
    const records=[],entity_metadata=[],reporter_metadata=[];
    const area=areaIndex.get(areaOf(a));
    for(const {entity_id,member_id,stock_member} of preparation.registry_member_links){
      const e=registry.get(entity_id),s=stateIndex.get(entity_id),device=deviceIndex.get(e.device_id);
      const record=observation(snapshot_id,e,s,stock_member);
      if(record)records.push({member_id,record});
      const device_class=text(klass(e))?klass(e):null;
      const label=[s.attributes?.friendly_name,e.name,e.original_name,entity_id].find(text);
      entity_metadata.push({snapshot_id,member_id,entity_id,domain:domain(entity_id),device_class,
        device_id:device?.id??null,device_label:[device?.name_by_user,device?.name].find(text)??null,
        label,aliases:[],original_target:null});
      if(area&&areaOf(e)===area.area_id&&domain(entity_id)==='sensor')
        reporter_metadata.push({snapshot_id,member_id,entity_id,registry_id:e.id,
          area_id:area.area_id,domain:'sensor',device_class});
    }
    const scopeAliasInput={preparation,module_ids:[],assignments:[],presenceAnchor,native_observations:{scope,records}};
    if(area){
      const declaration={scope:{zone_id,revision,snapshot_id},area_id:area.area_id};
      for(const field of ['temperature_entity_id','humidity_entity_id']){
        if(Object.hasOwn(area,field)&&(area[field]===null||rows.some(e=>e.entity_id===area[field])))
          declaration[field]=area[field];
      }
      scopeAliasInput.areaMeasurements={declaration,reporter_metadata};
    }
    const input={layout:{surface:'settings',slot_id:'hero'},scopeAliasInput,companions:{},deviceContent:{entity_metadata}};
    zones.push({name,scope,input,programs:nativePrograms(scope,input,programs)});
  }
  for(const z of zones)z.title=zones.some(other=>other!==z&&other.name===z.name)?z.name+' · '+z.scope.tag:z.name;
  return {zones,reason:zones.length?null:'no_matching_zones',incomplete,excluded:anchors.length-zones.length};
}

// An expired request cannot replace a newer snapshot after a zone/account change.
export async function collectHaZones(request,current,snapshot_id){
  if(current()!==true)throw new Error('HA_CONTEXT_EXPIRED');
  const result=await request('./snapshot');
  if(current()!==true)throw new Error('HA_CONTEXT_EXPIRED');
  if(result?.status!=='supplied'||!text(result.marker))throw new Error('HA_CONTEXT_MISSING');
  const view=prepareHaZones(result.rows,snapshot_id,result.marker);
  return {...view,slots:result.slots,layout_ref:result.layout_ref};
}
