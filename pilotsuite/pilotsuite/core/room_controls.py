"""Display-only hints for a native review link. Never permission to dispatch."""
from collections import Counter


def direct(row):
    return any(edge['kind'] in ('native_membership','device_part') for edge in row['relations'])


def annotate(data, snapshot):
    states = {s['entity_id']:s for s in snapshot['states']}
    registry = {r['entity_id']:r for r in snapshot['entities']}
    counts = Counter(e['id'] for z in data['items'] for e in z.get('physical_inventory',{}).get('entities',[]) if direct(e))
    for zone in data['items']:
        direct_members = {e['id'] for e in zone.get('physical_inventory',{}).get('entities',[])
                          if not e['disabled'] and any(edge['kind']=='native_membership' for edge in e['relations'])}
        for entry in zone.get('physical_inventory',{}).get('entities',[]):
            eid = entry['id']
            kind = eid.partition('.')[0]
            if not direct(entry) or entry['disabled'] or kind not in ('switch','fan','light','media_player','input_number','input_boolean'):
                continue
            source = registry.get(eid,{})
            attrs = states.get(eid,{}).get('attributes',{})
            state = (entry.get('reading') or entry.get('device_part_reading') or {}).get('state')
            features = attrs.get('supported_features',0)
            if kind=='input_number' and (attrs.get('unit_of_measurement')!='min' or not any(link['kind']=='native_membership' for link in entry['relations'])):continue
            if counts[eid]!=1 or zone['status']=='ambiguous' or not zone.get('covered_area_ids'):
                entry['review_reason']='Mehrfachbezug oder unbestätigte Zone'
            elif (kind=='input_boolean' and ('pilotsuite_control' not in source.get('labels',())
                    or source.get('platform')!='input_boolean' or eid not in direct_members)):
                entry['review_reason']='Nicht ausdrücklich zur Bedienung freigegeben'
            elif source.get('platform')=='group' and (
                    kind!='light' or eid not in direct_members
                    or not isinstance(members:=attrs.get('entity_id'),(list,tuple)) or not 1<=len(members)<=32
                    or any(not isinstance(member,str) or not member.startswith('light.') or member not in direct_members
                           or counts[member]!=1 or registry.get(member,{}).get('platform') in ('group','template','switch_as_x')
                           or states.get(member,{}).get('state') not in ('on','off') for member in members)
                    or len(set(members))!=len(members)):
                entry['review_reason']='Mitglieder der Lichtgruppe nicht eindeutig bestätigt'
            elif source.get('entity_category') or source.get('hidden_by') or source.get('platform') in ('template','switch_as_x') or ('entity_id' in attrs and source.get('platform')!='group'):
                entry['review_reason']='Kein bestätigtes Einzelziel'
            elif kind=='media_player' and attrs.get('group_members') not in (None,[],[eid]):
                entry['review_reason']='Mediengruppe · kein Einzelziel'
            elif kind=='switch' and attrs.get('device_class')!='outlet':
                entry['review_reason']='Nicht als Steckdose bestätigt'
            elif (entry.get('reading_status') or entry.get('device_part_reading_status'))!='reported' or attrs.get('assumed_state') or attrs.get('restored'):
                entry['review_reason']='Kein gesicherter Zustand'
            elif kind in ('fan','media_player') and (type(features) is not int or not features & {'fan':(32,16),'media_player':(128,256)}[kind][state!='off']):
                entry['review_reason']='Diese Ein-/Aus-Funktion wird nicht gemeldet'
            elif snapshot.get('zone_panel') is not True:
                entry['review_reason']='Native PilotSuite-Bedienung in HA nicht verfügbar'
            elif ((kind=='input_boolean' or source.get('platform')=='group')
                    and snapshot.get('zone_panel_protocol') not in (2,3)):
                entry['review_reason']='Native Bedienkomponente für diese Aktion noch nicht kompatibel'
            else:
                entry['native_review']=True
