from pathlib import Path
from runpy import run_path
from types import SimpleNamespace
import unittest

project = run_path(str(Path(__file__).resolve().parents[2] /
                        'custom_components/pilotsuite_single_action/brain_device_scope.py'))['project_devices']


class DeviceScopeTests(unittest.TestCase):
    def test_exact_scope_survives_grouping_and_deduplication(self):
        rows={key:SimpleNamespace(entity_id=key,device_id=device,hidden_by=hidden) for key,device,hidden in [
            ('light.desk','device',None),('sensor.lux','device',None),('sensor.foreign','device',None),
            ('sensor.hidden','device','user'),('input_boolean.hold',None,None)]}
        hardware=SimpleNamespace(id='device',name='Desk',name_by_user=None)
        result=project(['light.desk','light.desk','sensor.lux','sensor.hidden','input_boolean.hold'],
                       rows.get,{'device':hardware}.get)
        self.assertEqual(result,{'devices':[{'id':'device','name':'Desk',
                                            'entities':['light.desk','sensor.lux']}],
                                 'standalone':['input_boolean.hold']})

    def test_media_requires_exact_direct_zone_and_read_permission(self):
        scope = run_path(str(Path(__file__).resolve().parents[2] /
                            'custom_components/pilotsuite_single_action/brain_device_scope.py'))['project_players']
        def row(entity, area, tags, **kw):
            return SimpleNamespace(entity_id=entity, domain=entity.split('.')[0],
                                   area_id=area, labels=set(tags), device_id=kw.get('device'),
                                   hidden_by=kw.get('hidden'), disabled=False)
        zone = row('binary_sensor.work', 'work', ['habitus_zone', 'w'])
        players = [row('media_player.good', None, ['w'], device='radio'),
                   row('media_player.untagged', 'work', []),
                   row('media_player.wrong', 'else', ['w']),
                   row('media_player.denied', 'work', ['w']),
                   row('media_player.hidden', 'work', ['w'], hidden='user')]
        areas = {'work': SimpleNamespace(labels={'w'}), 'else': SimpleNamespace(labels={'x'})}
        devices = {'radio': SimpleNamespace(area_id='work')}
        args = (areas.get, devices.get, lambda tag: tag == 'w', lambda entity: not entity.endswith('.denied'))
        self.assertEqual(scope(zone.entity_id, [zone, *players], *args), ['media_player.good'])
        dup = row('binary_sensor.other', 'work', ['habitus_zone', 'w'])
        self.assertEqual(scope(zone.entity_id, [zone, dup, *players], *args), [])

    def test_explicit_manual_scope_requires_unique_owner_helper_and_readable_light(self):
        scope = run_path(str(Path(__file__).resolve().parents[2] /
                            'custom_components/pilotsuite_single_action/brain_device_scope.py'))['project_manual_lighting']
        marker='pilotsuite_manual_lighting'
        def row(entity, *tags, hidden=False):
            return SimpleNamespace(entity_id=entity, domain=entity.split('.')[0],
                                   area_id='work', labels=set(tags), disabled=False, hidden_by=hidden)
        zone=row('binary_sensor.work','habitus_zone','w')
        helper=row('input_boolean.hold','w',marker)
        target=row('light.desk','w',marker)
        hidden=row('light.hidden','w',marker,hidden=True)
        untagged=row('light.other','w')
        foreign=row('light.foreign','w',marker)
        members={'light.desk','light.hidden','light.other'}
        area=lambda _: SimpleNamespace(labels={'w'})
        read=lambda _: True
        valid=lambda t: t in {'w',marker}
        rows=[zone,helper,target,hidden,untagged,foreign]
        self.assertEqual(scope(zone.entity_id,rows,area,valid,read,members),
                         {'helper':'input_boolean.hold','targets':['light.desk']})
        self.assertIsNone(scope(zone.entity_id,rows,area,valid,lambda k:k!='input_boolean.hold',members))
        self.assertIsNone(scope(zone.entity_id,rows,area,valid,lambda k:k!='light.desk',members))
        self.assertIsNone(scope(zone.entity_id,[*rows,row('input_boolean.second','w',marker)],area,valid,read,members))
        self.assertIsNone(scope(zone.entity_id,[*rows,row('binary_sensor.extra','habitus_zone','w')],area,valid,read,members))
