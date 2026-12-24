"""Deterministic deadline tests with deliberately undelivered cleanup timers; no HA effects."""
from datetime import datetime, timezone
import importlib.util
from pathlib import Path
import sys
from types import SimpleNamespace as N
import unittest
from unittest.mock import patch

PKG='ps_aftercheck_deadline_fixture'
ROOT=Path(__file__).resolve().parents[2]/'custom_components'/'pilotsuite_single_action'
REG=N(EVENT_ENTITY_REGISTRY_UPDATED='entity_registry',EVENT_AREA_REGISTRY_UPDATED='area_registry',
      EVENT_LABEL_REGISTRY_UPDATED='label_registry',EVENT_DEVICE_REGISTRY_UPDATED='device_registry')
STUBS={'homeassistant.auth':N(EVENT_USER_UPDATED='user_updated',EVENT_USER_REMOVED='user_removed'),
       'homeassistant.auth.models':N(TOKEN_TYPE_NORMAL='normal'),
       'homeassistant.components.homeassistant.scene':N(EVENT_SCENE_RELOADED='scene_reloaded'),
       'homeassistant.helpers':N(area_registry=REG,device_registry=REG,entity_registry=REG,label_registry=REG),
       'homeassistant.const':N(EVENT_HOMEASSISTANT_STOP='stop',EVENT_STATE_CHANGED='state_changed'),
       'homeassistant.core':N(callback=lambda fn:fn), PKG:N(),
       PKG+'.scene_leaf_identity':N(single_leaf=lambda *_:True),
       PKG+'.zone_scene_snapshot':N(compare_loaded_light_scene=lambda *_:None)}
SPEC=importlib.util.spec_from_file_location(PKG+'.native_scene_aftercheck',ROOT/'native_scene_aftercheck.py')
M=importlib.util.module_from_spec(SPEC)
with patch.dict(sys.modules,STUBS):
    sys.modules[SPEC.name]=M;SPEC.loader.exec_module(M)


class Timer:
    def __init__(self,delay,run):self.delay,self.run,self.cancelled=delay,run,False
    def cancel(self):self.cancelled=True


class Fixture:
    def __init__(self):
        self.now=100.;self.listeners=[];self.timers=[]
        def listen(event,fn):
            entry=(event,fn);self.listeners.append(entry)
            return lambda:self.listeners.remove(entry) if entry in self.listeners else None
        def schedule(delay,run):
            timer=Timer(delay,run);self.timers.append(timer);return timer
        self.hass=N(bus=N(async_listen=listen,async_listen_once=listen),loop=N(call_later=schedule))
        self.conn=type('Connection',(),{})();self.conn.subscriptions={}
        self.binding='scene-one';self.context=N(id='context-sent',user_id='actor',parent_id=None)
        state=N(state='off',last_changed=datetime(2026,1,1,tzinfo=timezone.utc),context=N(id='old'))
        self.scope=M._Scope('actor','session',self.binding,'digest',object(),(M._Leaf(N(member_id='light.one'),'on',state),))
        self.check=M.NativeSceneAftercheck(self.hass,None,registry=None,resolve=None,scene_snapshot=None,clock=lambda:self.now)
        self.check._scope=lambda *_:self.scope
    def arm(self):return self.check.arm(self.conn,self.binding,'proof')
    def begin(self):return self.check.begin(self.conn,self.binding,'proof',self.context)
    def review(self):return self.check.review(self.conn,self.binding)
    def complete(self,at):
        record=self.begin();assert record is not None
        self.check.submitted(self.conn,record,True)
        self.now=at
        self.check._finish(self.conn,record)
        return record


class Deadlines(unittest.TestCase):
    def test_arm_deadline_without_timer_delivery(self):
        for elapsed,allowed in ((9.999,True),(10.,False),(10.001,False)):
            with self.subTest(elapsed=elapsed):
                f=Fixture();self.assertTrue(f.arm());f.now+=elapsed
                self.assertEqual(f.begin() is not None,allowed)
                if not allowed:
                    self.assertFalse(f.check.records);self.assertFalse(f.conn.subscriptions)
                    self.assertTrue(f.timers[0].cancelled)
                    self.assertFalse(f.check.invalidators)

    def test_retention_measured_from_capture_end_not_delayed_finish(self):
        f=Fixture();self.assertTrue(f.arm());record=f.complete(130.)
        self.assertTrue(record.complete)
        self.assertEqual(f.timers[-1].delay,32.) # begin 100, capture-end 102, retention-end 162
        f.now=161.999;self.assertIn('rows',f.review())
        f.now=162.;self.assertEqual(f.review(),{'status':'unknown'})
        self.assertFalse(f.check.records);self.assertFalse(f.conn.subscriptions);self.assertFalse(f.check.invalidators)
        f.now=162.001;self.assertEqual(f.review(),{'status':'unknown'})

    def test_late_finish_or_unfinished_capture_at_retention_deadline(self):
        for at in (162.,162.001):
            f=Fixture();self.assertTrue(f.arm());record=f.complete(at)
            self.assertFalse(record.complete);self.assertEqual(f.review(),{'status':'unknown'});self.assertFalse(f.check.records)
        f=Fixture();self.assertTrue(f.arm());record=f.begin();f.check.submitted(f.conn,record,True)
        f.now=162.;self.assertEqual(f.review(),{'status':'unknown'});self.assertFalse(f.check.records)
        f.check._finish(f.conn,record);self.assertFalse(record.complete)

if __name__=='__main__':unittest.main()
