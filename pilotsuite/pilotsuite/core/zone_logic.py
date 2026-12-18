"""One read-only view over native rule graphs and the existing preview projection."""
import asyncio
import math

from aiohttp import ClientError
from ..ha.client import HomeAssistantError
from .habitus_rule_graph import project_rule, reference_identities, rule_scope
from .zone_light_configuration import revision


class Changed(Exception):
    pass


def _zone(data, anchor):
    zone = next((z for z in data['items'] if z['anchor_id'] == anchor), None)
    if (not zone or not zone['native_anchor_valid'] or zone['status'] == 'ambiguous'
            or not any(t['status']=='confirmed' for t in zone['area_labels'])):
        raise Changed
    if data.get('native_objects_status')=='limit_exceeded' or zone['physical_inventory']['status']!='current':
        raise HomeAssistantError('Incomplete inventory')
    return zone


def _rules(data,anchor):
    return {r['entity_id']:r for r in data['native_objects']
            if r['entity_id'].startswith(('automation.','script.')) and any(
                e['anchor_id']==anchor and e['kind']=='native_membership' for e in r['zone_links'])}


def _limits(attributes, reading):
    vals = [attributes.get(k) for k in ('min','max','step')]
    if not all(type(v) in (float,int) and abs(v)<=10**12 and math.isfinite(v) for v in vals):
        return None
    low,high,step=vals
    if low<=float(reading['state'])<=high and 0<step<=high-low:
        return dict(zip(('min','max','step'),vals))
    return None


def _helpers(graphs,zone,snapshot,project):
    entities={e['id']:e for e in zone['physical_inventory']['entities']}
    states={s['entity_id']:s for s in snapshot['states']}
    index={}

    def use(eid,rule,path,slot,form):
        record=index.setdefault(eid,{'id':eid,'uses':[]})
        edge={'rule':rule,'path':path,'slot':slot,'form':form}
        if edge not in record['uses']:
            record['uses'].append(edge)

    for graph in graphs:
        for step in graph.get('steps',[]):
            for ref in step['references']:
                if ref.get('helper') and ref.get('id') and not ref['id'].startswith('timer.'):
                    use(ref['id'],graph['rule'],step['path'],ref['slot'],ref.get('form'))
    after=project.get('afterrun') or {}
    shared=after.get('shared_minutes')
    if shared:
        for path in shared['uses']:
            use(shared['helper'],shared['automation'],path,'shared_minutes','calculation')
    for entry in project.get('entries',[]):
        helper=entry.get('helper')
        if helper and entry.get('value') is not None and not any(
                u['rule']==entry['automation'] and u['slot'] in ('above','below')
                and entry['branch'].endswith('/'+u['slot']) and '/'+u['path'].replace('[','/').replace(']','')+'/' +u['slot']==entry['branch']
                for u in index.get(helper,{}).get('uses',[])):
            use(helper,entry['automation'],entry['branch'],'setting','configuration')
    for eid,item in index.items():
        if not any(edge['form']!='template_literal' for edge in item['uses']):
            item['reference_only']=True
        row=entities.get(eid)
        if not row or not any(r['kind']=='native_membership' for r in row['relations']):
            item['status']='disabled' if row and row.get('disabled') else 'unconfirmed'
            continue
        item.update(name=row['name'],status=row.get('reading_status','missing'))
        if item['status']=='reported':
            reading=row['reading']
            item['reading']=reading
            if eid.startswith(('input_number.','number.')):
                item['limits']=_limits(states[eid].get('attributes',{}),reading)
    return list(index.values())


async def overview(service,anchor,inventory,*,routine_authority=False):
    async def current(**kw):
        status,data,basis=await inventory(service,include_snapshot=True,**kw)
        if status!='current' or not data or not basis:
            raise HomeAssistantError('No current inventory')
        return data,*basis,_zone(data,anchor)

    data,snapshot,catalog,zone=await current()
    rules=_rules(data,anchor)
    if len(rules)>40:
        raise HomeAssistantError('Rule budget exceeded')
    scopes={eid:rule_scope(data,catalog,anchor,eid) for eid in rules}
    semaphore=asyncio.Semaphore(4)

    async def read(eid):
        if not scopes[eid] or rules[eid]['disabled']:
            return None
        try:
            async with semaphore, asyncio.timeout(6):
                reader=service.client.automation_config if eid.startswith('automation.') else service.client.script_config
                doc=await reader(eid)
                if isinstance(doc,dict):
                    revision(doc)
                    return doc
        except (HomeAssistantError, ClientError, TimeoutError, ValueError, TypeError, RecursionError):
            pass
        return None

    docs=dict(zip(rules,await asyncio.gather(*(read(eid) for eid in rules))))
    # Use the same documents for the graph and configuration. Let the existing
    # projector inspect other zones for shared dependencies; never read raw YAML here.
    async def consistent(eid):
        if eid in docs:
            return docs[eid]
        return await service.client.automation_config(eid)

    final,snap,cat,z=await current(light_configuration=True,configuration_reader=consistent)
    latest=_rules(final,anchor)
    if (latest.keys()!=rules.keys() or zone['area_labels']!=z['area_labels']
            or zone.get('covered_area_ids')!=z.get('covered_area_ids')):
        raise Changed
    # Keep raw config local. A rule edited or withdrawn during navigation
    # invalidates the combined view rather than leaving a stale preview.
    checked=await asyncio.gather(*(read(eid) for eid in rules))
    if any(revision(docs[eid])!=revision(doc) for eid,doc in zip(rules,checked)):
        raise Changed
    graphs=[]
    for eid,row in latest.items():
        scope=rule_scope(final,cat,anchor,eid)
        old=scopes[eid]
        if (scope and scope[0])!=(old and old[0]) or row['disabled']!=rules[eid]['disabled']:
            raise Changed
        graph={'name':row['name'],'rule':eid,'state':row.get('reading',{}).get('state'),
               'status':'disabled' if row['disabled'] else 'unavailable'}
        if scope and docs[eid] is not None:
            first=project_rule(docs[eid],eid,zone,old[1],data,catalog,snapshot,explain=True)
            second=project_rule(docs[eid],eid,z,scope[1],final,cat,snap,explain=True)
            if first!=second or reference_identities(first,catalog)!=reference_identities(second,cat):
                raise Changed
            graph.update(second)
        graphs.append(graph)
    if routine_authority:
        from .habitus_inventory import _identity_key
        if z['status'] != 'bound' or type(z.get('revision')) is not int or not z.get('zone_id'):
            return None
        if any(not row['disabled'] and docs[eid] is None for eid,row in latest.items()):
            return None
        def admitted(zone_row, registry):
            wanted={e['id'] for e in zone_row['physical_inventory']['entities']
                    if not e.get('disabled') and e['id'].startswith(('binary_sensor.', 'light.'))
                    and any(link['kind']=='native_membership' for link in e['relations'])}
            return {r['entity_id']: _identity_key(r) for r in registry if r['entity_id'] in wanted}
        previous, members=admitted(zone,catalog),admitted(z,cat)
        if previous != members or not members or any(not identity for identity in members.values()):
            return None
        native=revision({'anchor':anchor, 'area':z['area_id'], 'covered':z.get('covered_area_ids'),
                         'members':members, 'rules':{eid:[row['disabled'], row.get('reading',{}).get('state'),
                                                          docs[eid],scopes[eid][0] if scopes[eid] else None]
                                                   for eid,row in latest.items()}})
        return z['zone_id'], z['revision'], native, frozenset(members)
    project=z.get('light_configuration') or {}
    helpers=_helpers(graphs,z,snap,project)
    return {'status':'current','zone':anchor,'name':z['name'],'observed':final['observed_at'],
            'rules':graphs,'helpers':helpers,'configuration':project,'execution_proven':False,
            'names':{e['id']:e['name'] for e in z['physical_inventory']['entities'] if any(
                link['kind']=='native_membership' for link in e['relations'])}}
