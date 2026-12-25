"""Exact dimension and original device, no aggregation or inference."""
import copy
from pathlib import Path
import runpy
import unittest

ROOT=Path(__file__).resolve().parents[2]
project=runpy.run_path(str(ROOT/'custom_components/pilotsuite_single_action/zone_energy_observation.py'))['project_device_energy_observation']
A,B='a'*32,'b'*32
UNKNOWN={'status':'unknown'}


def row(entity='sensor.watts', state='0', unit='W'):
    return {'entity':entity,'state':state,'unit':unit,'name':'Ignored'}


def scope(*devices):
    return {'devices':[{'id':i,'entities':members} for i,members in devices],'standalone':[]}


def read(rows):
    return {'items':rows,'truncated':False}


class EnergyTests(unittest.TestCase):
    def test_device_entity_and_dimension_preserved(self):
        rows=[row(),row('sensor.total','1.25','kWh'),row('sensor.not_member','500','W')]
        grouping=scope((A,['sensor.watts','sensor.total','switch.one','light.two']))
        inputs=read(rows)
        before=copy.deepcopy((inputs,grouping))
        value=project(inputs,grouping)
        self.assertEqual(value,{'basis':'workspace_sensor_device_scope_only','devices':[{
            'device_id':A,'power':{'status':'observed','entity':'sensor.watts','value':0.,'unit':'W','semantics':'power_dimension_semantics_unknown'},
            'energy':{'status':'observed','entity':'sensor.total','value':1.25,'unit':'kWh','semantics':'energy_amount_cumulative_unknown'}}]})
        self.assertEqual(project(read(list(reversed(rows))),grouping),value)
        self.assertEqual((inputs,grouping),before)

    def test_ambiguity_even_duplicate_or_unknown(self):
        grouping=scope((A,['sensor.watts','sensor.other','sensor.total']))
        total=row('sensor.total','3','Wh')
        for alternate in (row(),row('sensor.other','unknown','kW'),row('sensor.watts','2','Wh')):
            item=project(read([row(),alternate,total]),grouping)['devices'][0]
            self.assertEqual(item['power'],UNKNOWN)
            if alternate['entity']=='sensor.watts' and alternate['unit']=='Wh':
                self.assertEqual(item['energy'],UNKNOWN)
            else:
                self.assertEqual(item['energy']['value'],3.)

    def test_registry_candidates_do_not_disappear_with_state(self):
        grouping=scope((A,['sensor.watts','sensor.other','sensor.total']))
        total=row('sensor.total','3','Wh')
        for alternate in (dict(row('sensor.other','unknown',None),energy_candidate_dimensions=['power']),
                          dict(row('sensor.other','unavailable',None),energy_candidate_dimensions=['power']),
                          dict(row('sensor.other','2','kW'),energy_candidate_dimensions=['power'])):
            item=project(read([row(),alternate,total]),grouping)['devices'][0]
            self.assertEqual(item['power'],UNKNOWN)
            self.assertEqual(item['energy']['value'],3.)
        singleton=dict(row(state='2',unit='kW'),energy_candidate_dimensions=['power'])
        self.assertEqual(project(read([singleton]),grouping)['devices'][0]['power']['unit'],'kW')
        conflict=dict(row(state='2',unit='W'),energy_candidate_dimensions=['energy','power'],energy_candidate_conflict=True)
        item=project(read([conflict,total]),grouping)['devices'][0]
        self.assertEqual(item['power'],UNKNOWN);self.assertEqual(item['energy'],UNKNOWN)
        for extra in ({'energy_candidate_dimensions':['energy']},{'energy_candidate_dimensions':['power'],'energy_candidate_conflict':True}):
            self.assertEqual(project(read([dict(row(),**extra)]),grouping)['devices'][0]['power'],UNKNOWN)

    def test_registry_unit_only_opposite_live_class_is_conflict(self):
        grouping=scope((A,['sensor.watts','sensor.total']))
        power=row('sensor.watts','2','W')
        energy=row('sensor.total','3','kWh')
        for conflicting,other,kind,opposite in ((power,energy,'power','energy'),(energy,power,'energy','power')):
            generic=dict(conflicting,energy_candidate_dimensions=[kind])
            item=project(read([generic,other]),grouping)['devices'][0]
            self.assertEqual(item[kind]['value'],float(conflicting['state']))
            # Even a payload lacking the explicit conflict marker may not
            # numerically promote either of two contradictory dimensions.
            wrong=dict(generic,device_class=opposite)
            item=project(read([wrong,other]),grouping)['devices'][0]
            self.assertEqual(item['power'],UNKNOWN);self.assertEqual(item['energy'],UNKNOWN)
            single=project(read([wrong]),grouping)['devices'][0]
            self.assertEqual(single['power'],UNKNOWN);self.assertEqual(single['energy'],UNKNOWN)
            wrong_live_only=dict(conflicting,device_class=opposite)
            for value in ('0','4'):
                item=project(read([dict(wrong_live_only,state=value),other]),grouping)['devices'][0]
                self.assertEqual(item['power'],UNKNOWN);self.assertEqual(item['energy'],UNKNOWN)
            generic_live_only=dict(conflicting,state='0')
            self.assertEqual(project(read([generic_live_only]),grouping)['devices'][0][kind]['value'],0)
        self.assertEqual(project(read([dict(row(unit='V'),device_class='power')]),grouping)['devices'],[])

    def test_shared_source_not_counted_twice_or_attributed(self):
        duplicated=scope((A,['sensor.watts','light.a']),(B,['sensor.watts','switch.b']))
        result=project(read([row()]),duplicated)
        self.assertEqual([item['power'] for item in result['devices']],[UNKNOWN,UNKNOWN])
        duplicate_device=scope((A,['sensor.watts']),(A,['sensor.watts']))
        self.assertEqual(project(read([row()]),duplicate_device)['devices'],[])
        # Same original device in two separate authorized zone projections
        # keeps identical ID and reading; neither exposes a total.
        first=project(read([row()]),scope((A,['sensor.watts','light.a'])))
        second=project(read([row()]),scope((A,['sensor.watts','switch.b'])))
        self.assertEqual(first,second)

    def test_invalid_states_never_become_zero(self):
        grouping=scope((A,['sensor.watts']))
        for state in ('unknown','unavailable','NaN','inf','1e999','-1','1_000',' 1','',0,True,None):
            self.assertEqual(project(read([row(state=state)]),grouping)['devices'][0]['power'],UNKNOWN)
        for unit in ('VA','var','A','V','%','kwh','W/h'):
            self.assertEqual(project(read([row(unit=unit)]),grouping)['devices'],[])
        self.assertEqual(project(read([row(state='1.2e-2',unit='kW')]),grouping)['devices'][0]['power']['value'],.012)

    def test_declared_classes_attest_cumulative_only_when_both_match(self):
        grouping=scope((A,['sensor.total','sensor.watts']))
        watts=row('sensor.watts','2','W')
        total=row('sensor.total','22','kWh')
        for cls in ('total','total_increasing'):
            confirmed=dict(total,device_class='energy',state_class=cls)
            power=dict(watts,device_class='power',state_class='measurement')
            item=project(read([confirmed,power]),grouping)['devices'][0]
            self.assertEqual(item['energy']['semantics'],'cumulative_energy')
            self.assertEqual(item['power']['semantics'],'power_measurement')
        for attrs in ({},{'device_class':'energy'},{'state_class':'total'},
                      {'device_class':'energy','state_class':'measurement'},
                      {'device_class':'energy','state_class':'unknown'}):
            item=project(read([dict(total,**attrs),watts]),grouping)['devices'][0]
            self.assertEqual(item['energy']['semantics'],'energy_amount_cumulative_unknown')
            self.assertEqual(item['energy']['value'],22.)
            self.assertEqual(item['power']['semantics'],'power_dimension_semantics_unknown')
        item=project(read([dict(total,device_class='power',state_class='total'),watts]),grouping)['devices'][0]
        self.assertEqual(item['energy'],UNKNOWN);self.assertEqual(item['power'],UNKNOWN)
        item=project(read([dict(total,state='unknown',device_class='energy',state_class='total')]),grouping)['devices'][0]
        self.assertEqual(item['energy'],UNKNOWN)

    def test_signed_power_is_not_unknown_or_an_energy_flow_direction(self):
        grouping=scope((A,['sensor.watts','sensor.total']))
        total=row('sensor.total','-7','kWh')
        for unit in ('W','kW'):
            negative=row(state='-12.5',unit=unit)
            for attrs in ({},{'device_class':'power'},{'state_class':'measurement'},
                          {'device_class':'power','state_class':'total'}):
                item=project(read([dict(negative,**attrs),total]),grouping)['devices'][0]
                self.assertEqual(item['power'],UNKNOWN)
                self.assertEqual(item['energy'],UNKNOWN)
            for state in ('-12.5','0','12.5'):
                item=project(read([dict(negative,state=state,device_class='power',state_class='measurement'),
                    dict(total,device_class='energy',state_class='total')]),grouping)['devices'][0]
                self.assertEqual(item['power'],{'status':'observed','entity':'sensor.watts',
                    'value':float(state),'unit':unit,'semantics':'power_measurement'})
                self.assertEqual(item['energy'],UNKNOWN)
        # A duplicate original reading remains ambiguous even with complete
        # classes and valid signed values. No aggregation or direction.
        negative=dict(row(state='-3'),device_class='power',state_class='measurement')
        self.assertEqual(project(read([negative,negative]),grouping)['devices'][0]['power'],UNKNOWN)

    def test_missing_truncated_and_unbound_never_project(self):
        grouping=scope((A,['sensor.other']))
        self.assertEqual(project(read([row()]),grouping)['devices'],[])
        self.assertEqual(project({'items':[row()],'truncated':True},scope((A,['sensor.watts'])))['devices'],[])
        self.assertEqual(project(read([row()]),None)['devices'],[])
        self.assertEqual(project(read([row()]),scope(('invalid',['sensor.watts'])))['devices'],[])

    def test_foreign_live_classes_with_energy_units_withhold_only_conflicting_axis(self):
        grouping=scope((A,['sensor.watts','sensor.total']))
        for unit,kind,entity,other in (('W','power','sensor.watts',dict(row('sensor.total','3','kWh'),device_class='energy',state_class='total')),
                                      ('kW','power','sensor.watts',dict(row('sensor.total','3','kWh'),device_class='energy',state_class='total')),
                                      ('Wh','energy','sensor.total',dict(row('sensor.watts','-3','W'),device_class='power',state_class='measurement')),
                                      ('kWh','energy','sensor.total',dict(row('sensor.watts','-3','W'),device_class='power',state_class='measurement'))):
            opposite='energy' if kind=='power' else 'power'
            baseline=project(read([other]),grouping)['devices'][0][opposite]
            for cls in ('temperature','current','apparent_power',' ','unknown',False,0,[],{}):
                for raw in ('0','7'):
                    with self.subTest(unit=unit,cls=cls,raw=raw):
                        item=project(read([dict(row(entity,raw,unit),device_class=cls),other]),grouping)['devices'][0]
                        self.assertEqual(item[kind],UNKNOWN)
                        self.assertEqual(item[opposite],baseline)
            for cls in (None,'',kind):
                for raw in ('0','7'):
                    item=project(read([dict(row(entity,raw,unit),device_class=cls),other]),grouping)['devices'][0]
                    self.assertEqual(item[kind]['value'],float(raw));self.assertEqual(item[opposite],baseline)
            proper=dict(row(entity,'0',unit),device_class=kind,state_class='measurement' if kind=='power' else 'total')
            observed=project(read([proper,other]),grouping)['devices'][0][kind]
            self.assertEqual(observed['semantics'],'power_measurement' if kind=='power' else 'cumulative_energy')

    def test_actual_workspace_projection_retains_foreign_class_conflict_without_raw_class_export(self):
        import ast
        from types import SimpleNamespace as N
        source=ROOT/'custom_components/pilotsuite_single_action/native.py'
        node=next(n for n in ast.parse(source.read_text()).body if isinstance(n,ast.FunctionDef) and n.name=='workspace_sensors')
        anchor='binary_sensor.demo';entities=('sensor.watts','sensor.total')
        rows={anchor:N(entity_id=anchor,domain='binary_sensor',area_id='zone',labels={'habitus_zone','demo'})}
        for entity in entities:
            rows[entity]=N(entity_id=entity,domain='sensor',area_id='zone',labels={'demo'},disabled=False,hidden_by=None,
                device_class=None,original_device_class=None,unit_of_measurement=None)
        registry=N(entities=rows,async_get=rows.get)
        ar=N(async_get=lambda hass:N(async_get_area=lambda area:N(labels={'demo'})))
        lr=N(async_get=lambda hass:N(async_get_label=lambda tag:True))
        user=N(permissions=N(check_entity=lambda entity,policy:True))
        namespace={'ar':ar,'lr':lr,'POLICY_READ':'read'}
        exec(compile(ast.Module(body=[node],type_ignores=[]),str(source),'exec'),namespace)
        workspace=namespace['workspace_sensors'];grouping=scope((A,list(entities)))
        for unit,kind,entity,sibling in (('W','power',entities[0],entities[1]),('kW','power',entities[0],entities[1]),
                                        ('Wh','energy',entities[1],entities[0]),('kWh','energy',entities[1],entities[0])):
            other_kind='energy' if kind=='power' else 'power'
            other_unit='kWh' if kind=='power' else 'W'
            other_raw='3' if kind=='power' else '-3'
            other_attrs={'device_class':other_kind,'unit_of_measurement':other_unit,'state_class':'total' if other_kind=='energy' else 'measurement'}
            for cls in ('temperature','current','apparent_power',' ','unknown',False,0,[],{},None,'',kind,other_kind):
                for raw in ('0','7'):
                    with self.subTest(unit=unit,cls=cls,raw=raw):
                        attrs={'unit_of_measurement':unit,'state_class':'measurement' if kind=='power' else 'total'}
                        if cls is not None:attrs['device_class']=cls
                        states={entity:N(entity_id=entity,state=raw,name='Fixture Meter',attributes=attrs),
                            sibling:N(entity_id=sibling,state=other_raw,name='Sibling Meter',attributes=other_attrs)}
                        hass=N(states=states);inventory=workspace(hass,registry,user,anchor)
                        item=next(r for r in inventory['items'] if r['entity']==entity)
                        self.assertEqual((item['state'],item['unit']),(raw,unit))
                        # Only existing power/energy classes may be exported.
                        if cls not in ('power','energy'):self.assertNotIn('device_class',item)
                        answer=project(inventory,grouping)['devices'][0]
                        if cls not in (None,'',kind):
                            self.assertIs(item.get('energy_candidate_conflict'),True);self.assertEqual(answer[kind],UNKNOWN)
                            self.assertEqual(item['energy_candidate_dimensions'],sorted({kind,other_kind} if cls==other_kind else {kind}))
                        else:
                            self.assertFalse(item.get('energy_candidate_conflict',False));self.assertEqual(answer[kind]['value'],float(raw))
                        if cls==other_kind:self.assertEqual(answer[other_kind],UNKNOWN)
                        else:self.assertEqual(answer[other_kind]['value'],float(other_raw))
