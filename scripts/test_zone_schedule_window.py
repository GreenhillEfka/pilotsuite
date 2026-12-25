"""Pure and bounded fake identity tests; no actual stock instance or services."""
import importlib.util
from datetime import datetime,time,timedelta,timezone
from pathlib import Path
from types import SimpleNamespace as NS
from zoneinfo import ZoneInfo
import unittest

spec=importlib.util.spec_from_file_location('window',Path(__file__).resolve().parents[1]/'custom_components/pilotsuite_single_action/zone_schedule_window.py')
mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
class TestWindow(unittest.TestCase):
    def setUp(self):
        self.now=datetime(2026,12,21,10,tzinfo=timezone.utc)
        self.cfg={d:[] for d in mod.DAYS}
    def block(self,a,b,**kw):
        return {'from':time(a),'to':time(b),**kw}
    def test_adjacent(self):
        self.cfg['monday']=[self.block(9,11),self.block(11,12)]
        w=mod.schedule_window(self.cfg,self.now,'on',self.now+timedelta(hours=1))
        self.assertEqual(w['next_change'],self.now+timedelta(hours=2))
        self.assertEqual(w['next_state'],'off')
        self.assertLessEqual(w['valid_until'],self.now+timedelta(hours=1))
    def test_mismatch_and_collision(self):
        self.cfg['monday']=[self.block(9,11)]
        self.assertIsNone(mod.schedule_window(self.cfg,self.now,'off',self.now+timedelta(hours=1)))
        self.assertIsNone(mod.schedule_window(self.cfg,self.now,'on',self.now+timedelta(hours=2)))
        self.cfg['monday'][0]['data']={'next_event':'fake'}
        self.assertIsNone(mod.schedule_window(self.cfg,self.now,'on',self.now+timedelta(hours=1)))
    def test_empty(self):
        self.assertIsNone(mod.schedule_window(self.cfg,self.now,'on',None))
        self.assertIsNone(mod.schedule_window(self.cfg,self.now,'unknown',None))
        self.assertIsNone(mod.schedule_window(self.cfg,self.now,'off',self.now))
        self.assertIsNone(mod.schedule_window(self.cfg,self.now,'off',None)['next_change'])
    def test_midnight(self):
        self.cfg['monday']=[{'from':time(9),'to':time.max}]
        self.cfg['tuesday']=[self.block(0,3)]
        boundary=self.now.replace(hour=0)+timedelta(days=1)
        w=mod.schedule_window(self.cfg,self.now,'on',boundary)
        self.assertEqual(w['next_change'],boundary+timedelta(hours=3))
    def test_dst(self):
        zone=ZoneInfo('Europe/Berlin')
        now=datetime(2026,3,28,23,tzinfo=zone)
        self.cfg['sunday']=[self.block(3,5)]
        self.assertIsNone(mod.schedule_window(self.cfg,now,'off',datetime(2026,3,29,3,tzinfo=zone)))
        now=datetime(2026,10,25,2,30,tzinfo=zone)
        self.assertIsNone(mod.schedule_window(self.cfg,now,'off',datetime(2026,10,25,3,tzinfo=zone)))
    def test_scope_and_identity(self):
        self.cfg['monday']=[self.block(11,12)]
        owner=NS(id='a'*32,area_id='zone')
        row=NS(id='b'*32,entity_id='schedule.test',labels={'tag'},disabled=False,hidden_by=None,
            platform='schedule',device_id=None,area_id=None,unique_id='loaded')
        state=NS(entity_id=row.entity_id,state='off',name='Test',attributes={'next_event':self.now+timedelta(hours=1)})
        hass=NS(states={row.entity_id:state})
        class Schedule:
            def get_schedule(inner):return self.cfg
        entity=Schedule();entity.hass=hass;entity.entity_id=row.entity_id;entity.unique_id=row.unique_id;entity.registry_entry=row
        reg=NS(async_get=lambda e:row)
        stock=NS(get_entity=lambda e:entity)
        permissions=NS(check_entity=lambda *_:True)
        owners={'tag':{owner.id},'foreign':{'c'*32}}
        args=dict(user=NS(permissions=permissions),registry=reg,policy_read='read',now=self.now,stock_component=stock,stock_type=Schedule)
        def project():
            return mod.project_zone_schedule_windows(hass,'binary_sensor.zone',([row],owners,{'tag'},
               {'binary_sensor.zone':1,row.entity_id:1},{owner.id:1,row.id:1},owner),**args)
        self.assertEqual(project()['items'][0]['entity'],row.entity_id)
        event=state.attributes.pop('next_event');self.assertIsNone(project());state.attributes['next_event']=event
        entity.registry_entry=NS(**vars(row));self.assertIsNone(project());entity.registry_entry=row
        state.attributes['restored']=None;self.assertIsNone(project());del state.attributes['restored']
        row.labels.add('foreign');self.assertIsNone(project());row.labels.remove('foreign')
        row.area_id='other';self.assertIsNone(project());row.area_id=None
        entity.unique_id='replaced';self.assertIsNone(project());entity.unique_id=row.unique_id
        owners['tag'].add('c'*32);self.assertIsNone(project());owners['tag'].remove('c'*32)
        permissions.check_entity=lambda *_:False;self.assertIsNone(project())

if __name__=='__main__':unittest.main()
