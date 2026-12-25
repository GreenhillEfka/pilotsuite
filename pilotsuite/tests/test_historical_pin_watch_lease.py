"""Pure lifecycle + extracted exact staged handler. No live Core or authority."""
import ast
import copy
from pathlib import Path
from runpy import run_path
import sys
from math import isfinite
import time
from types import ModuleType, SimpleNamespace as N
import unittest
from unittest.mock import patch

NATIVE=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/native.py'
Leases=run_path(str(NATIVE.with_name('brain_provenance.py')))['HistoricalWatchLeases']
ANCHOR='binary_sensor.office';RULE='automation.fixture';NONCE='a'*32

class Clock:
    def __init__(self):self.now=0;self.timers=[]
    def schedule(self,delay,fire):
        timer=(self.now+delay,fire);self.timers.append(timer)
        return lambda:self.timers.remove(timer) if timer in self.timers else None
    def advance(self,seconds):
        self.now+=seconds
        for deadline,fire in list(self.timers):
            if self.now>=deadline:fire()

class LeaseTests(unittest.TestCase):
    def setUp(self):
        self.clock=Clock();self.mgr=Leases(lambda:self.clock.now,self.clock.schedule,cap=2)
        self.conn=N(subscriptions={});self.allowed=True;self.events=[];self.hooks=[]
    def observe(self,fn):
        self.hooks.append(fn);yield lambda:self.hooks.remove(fn)
    def start(self,conn=None,nonce=NONCE,id_=1,observe=None):
        return self.mgr.open(conn or self.conn,id_,ANCHOR,RULE,nonce,lambda:self.allowed,
                             observe or self.observe,lambda *x:self.events.append(x))
    def current(self,conn=None,nonce=NONCE):return self.mgr.current(conn or self.conn,ANCHOR,RULE,nonce)
    def test_one_notification_latch_and_cleanup(self):
        self.assertTrue(self.start());self.assertTrue(self.current());fire=self.hooks[0]
        fire({'private':'ignored'});fire();self.assertFalse(self.current())
        self.assertEqual(self.events,[(1,{'invalidated':True})]);self.assertEqual(self.hooks,[])
        self.assertEqual(self.conn.subscriptions,{});self.assertEqual(self.clock.timers,[])
    def test_stock_close_delete_after_and_unsubscribe_pop_before(self):
        self.assertTrue(self.start());self.conn.subscriptions[1]();del self.conn.subscriptions[1]
        self.assertFalse(self.current());self.assertEqual(self.events,[]);self.assertEqual(self.hooks,[])
        self.assertTrue(self.start(id_=2));self.conn.subscriptions.pop(2)()
        self.assertFalse(self.current());self.assertEqual(self.clock.timers,[])
    def test_exact_nonce_other_socket_and_new_watch(self):
        other=N(subscriptions={});self.assertTrue(self.start());self.assertFalse(self.start(nonce='b'*32,id_=2))
        self.assertFalse(self.current(other));self.assertFalse(self.current(nonce='b'*32));self.assertTrue(self.current())
        previous=self.mgr.match(self.conn,ANCHOR,RULE,NONCE);fire=self.hooks[0];fire();self.assertTrue(self.start(nonce='b'*32,id_=2));fire()
        self.assertFalse(self.current());self.assertTrue(self.current(nonce='b'*32));self.assertEqual(self.events,[(1,{'invalidated':True})])
        self.conn.subscriptions.pop(2)();self.assertTrue(self.start(id_=3));self.assertIsNone(self.mgr.match(self.conn,ANCHOR,RULE,NONCE,previous));self.assertTrue(self.current())
    def test_global_bound_expiry_and_observed_role_loss(self):
        other=N(subscriptions={});third=N(subscriptions={});self.assertTrue(self.start());self.assertTrue(self.start(other));self.assertFalse(self.start(third))
        self.clock.advance(15);self.assertFalse(self.current());self.assertFalse(self.current(other));self.assertEqual(len(self.hooks),0)
        self.assertTrue(self.start(third));self.allowed=False;self.assertFalse(self.current(third));self.allowed=True
        self.assertFalse(self.current(third));self.assertEqual(len(self.events),3)
    def test_failed_registration_cleanup(self):
        def observe(fn):
            yield from self.observe(fn)
            raise RuntimeError('failure')
        self.assertFalse(self.start(observe=observe));self.assertEqual(self.conn.subscriptions,{});self.assertEqual(self.hooks,[]);self.assertEqual(self.events,[])
    def test_malformed_and_existing_subscription_id_denied(self):
        self.conn.subscriptions[1]=lambda:None;self.assertFalse(self.start());self.assertFalse(self.start(nonce='bad',id_=2));self.assertEqual(self.hooks,[])


def mod(name,**attrs):
    value=ModuleType(name);value.__dict__.update(attrs);return value

class Bus:
    def __init__(self):self.hooks={}
    def async_listen(self,event,fn,event_filter=None):
        key=(fn,event_filter);self.hooks.setdefault(event,[]).append(key)
        return lambda:self.hooks[event].remove(key)
    def fire(self,event,data=None):
        data=data or {}
        for fn,accept in list(self.hooks.get(event,[])):
            if accept is None or accept(data):fn(N(data=data))
    def count(self):return sum(map(len,self.hooks.values()))

class HandlerTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        class User:pass
        self.actor=User();self.actor.id='actor';self.actor.is_active=True;self.actor.system_generated=False;self.actor.is_owner=False;self.actor.is_admin=True
        stock=N(id='admin',system_generated=True,policy={'entities':True});self.actor.groups=[stock]
        self.denied=set();self.actor.permissions=N(check_entity=lambda entity,policy:entity not in self.denied)
        self.token=N(user=self.actor,token_type='normal',expire_at=time.time()+3600)
        self.token_read=self.token; self.source_active=True;self.sources=[]
        owner=N(entity_id=ANCHOR,domain='binary_sensor',hidden_by=None,disabled=False,area_id='zone',labels={'habitus_zone','local'})
        entry=N(entity_id=RULE,domain='automation',platform='automation',hidden_by=None,disabled=False,labels={'local'})
        self.rows={ANCHOR:owner,RULE:entry};self.area=N(id='zone',labels={'local'});self.bus=Bus();self.dispatch=[]
        self.hass=N(bus=self.bus,data={'yaml_owner':True},config_entries=N(async_get_entry=lambda _:None),
                    auth=N(async_get_refresh_token=lambda _:self.token_read,async_validate_refresh_token=lambda token,remote:None))
        self.source=N(_active=lambda:self.source_active,workspace_entry_id=None)
        self.events=[];self.responses=[];self.conn=N(user=self.actor,refresh_token_id='session',remote='loopback',subscriptions={'auth':lambda:None},
                    send_result=lambda *args:self.responses.append(('result',args)),send_error=lambda *args:self.responses.append(('error',args)),send_event=lambda *args:self.events.append(args))
        async def self_admin(conn):self.sources.append(conn);return self.actor if self.actor.is_admin else None
        def dispatcher(_hass,_signal,func):self.dispatch.append(func);return lambda:self.dispatch.remove(func)
        auth='homeassistant.auth';pkg='custom_components.pilotsuite_single_action'
        self.modules={name:mod(name,__path__=[]) for name in ('homeassistant',auth,'homeassistant.auth.permissions','homeassistant.components','homeassistant.components.automation','homeassistant.helpers','custom_components',pkg)}
        self.modules.update({auth:mod(auth,__path__=[],EVENT_USER_UPDATED='user_updated',EVENT_USER_REMOVED='user_removed'),auth+'.const':mod(auth+'.const',GROUP_ID_ADMIN='admin'),
            auth+'.models':mod(auth+'.models',TOKEN_TYPE_NORMAL='normal',User=User),auth+'.permissions.const':mod(auth+'.permissions.const',CAT_ENTITIES='entities'),
            'homeassistant.components.automation.const':mod('homeassistant.components.automation.const',EVENT_AUTOMATION_RELOADED='reload'),
            'homeassistant.config_entries':mod('homeassistant.config_entries',SIGNAL_CONFIG_ENTRY_CHANGED='workspace'),
            'homeassistant.const':mod('homeassistant.const',EVENT_HOMEASSISTANT_STOP='stop'),
            'homeassistant.core':mod('homeassistant.core',callback=lambda f:f),
            'homeassistant.helpers.dispatcher':mod('homeassistant.helpers.dispatcher',async_dispatcher_connect=dispatcher),
            pkg+'.native_workspace_entry':mod(pkg+'.native_workspace_entry',is_workspace_entry=lambda _:False,YAML_OWNER='yaml_owner')})
        self.patcher=patch.dict(sys.modules,self.modules);self.patcher.start();self.addCleanup(self.patcher.stop)
        self.clock=Clock();self.manager=Leases(lambda:self.clock.now,self.clock.schedule)
        er=N(async_get=lambda _:N(async_get=self.rows.get),EVENT_ENTITY_REGISTRY_UPDATED='entity')
        ar=N(async_get=lambda _:N(async_get_area=lambda _:self.area),EVENT_AREA_REGISTRY_UPDATED='area')
        lr=N(async_get=lambda _:N(async_get_label=lambda _:True),EVENT_LABEL_REGISTRY_UPDATED='label')
        dr=N(EVENT_DEVICE_REGISTRY_UPDATED='device')
        self.ns={'__package__':pkg,'DOMAIN':'pilotsuite_single_action','CORE_VERSION':'2026.12.3','HISTORICAL_PIN_READY':True,
                 'HistoricalWatchLeases':Leases,'historical_watches':self.manager,'hass':self.hass,'source':self.source,'self_admin':self_admin,
                 'er':er,'ar':ar,'lr':lr,'dr':dr,'POLICY_READ':'read','isfinite':isfinite}
        funcs=[]
        for node in ast.walk(ast.parse(NATIVE.read_text())):
            if isinstance(node,(ast.AsyncFunctionDef,ast.FunctionDef)) and node.name in {'historical_pin_watch','pin_watch_current'}:
                value=copy.deepcopy(node);value.decorator_list=[];funcs.append(value)
        self.assertEqual(len(funcs),2)
        exec(compile(ast.Module(body=funcs,type_ignores=[]),str(NATIVE),'exec'),self.ns)
    async def open(self,nonce=NONCE,id_=10):
        await self.ns['historical_pin_watch'](self.hass,self.conn,{'id':id_,'anchor':ANCHOR,'rule':RULE,'nonce':nonce})
        return self.responses[-1][0]
    def current(self,nonce=NONCE):return self.ns['pin_watch_current'](self.conn,{'anchor':ANCHOR,'historical_pin_rule':RULE,'historical_pin_nonce':nonce})
    async def test_default_closed_and_actor_exact_notice(self):
        self.ns['HISTORICAL_PIN_READY']=False;self.assertEqual(await self.open(),'error');self.assertEqual(self.sources,[])
        self.ns['HISTORICAL_PIN_READY']=True;self.assertEqual(await self.open(),'result');self.assertTrue(self.current());self.assertEqual(self.bus.count(),8);self.assertEqual(len(self.dispatch),1)
        self.bus.fire('user_updated',{'user_id':'other','secret':'never-forward'});self.assertTrue(self.current());self.assertEqual(self.events,[])
        self.actor.is_admin=False;self.bus.fire('user_updated',{'user_id':'actor','secret':'never-forward'});self.actor.is_admin=True
        self.assertFalse(self.current());self.assertEqual(self.events,[(10,{'invalidated':True})]);self.assertEqual(self.bus.count(),0);self.assertEqual(self.dispatch,[])
    async def test_unsupported_core_closed_even_when_ready(self):
        self.ns['HISTORICAL_PIN_READY']=True
        for version in ('2026.12.1','2027.1.0','unknown'):
            self.ns['CORE_VERSION']=version
            self.assertEqual(await self.open(),'error');self.assertFalse(self.current())
            self.assertEqual(self.bus.count(),0);self.assertEqual(self.dispatch,[])
    async def test_registry_reload_workspace_and_expiry(self):
        for index,event in enumerate(('reload','entity','area','label','device','stop','user_removed','workspace','expire')):
            self.assertEqual(await self.open(id_=20+index),'result')
            if event=='workspace':self.dispatch[0]('updated',N(entry_id='arbitrary',domain='pilotsuite_single_action'))
            elif event=='expire':self.clock.advance(15)
            else:self.bus.fire(event,{'user_id':'actor','private':True})
            self.assertFalse(self.current());self.assertEqual(self.events[-1],(20+index,{'invalidated':True}));self.assertEqual(self.bus.count(),0)
        self.assertEqual(self.dispatch,[]);self.assertEqual(self.clock.timers,[])
    async def test_scope_and_current_acl_exact_token(self):
        self.actor.groups.append(N(id='extra'));self.assertEqual(await self.open(),'error');self.actor.groups.pop()
        self.denied.add(RULE);self.assertEqual(await self.open(),'error');self.denied.clear()
        for expiry in (time.time()+2,None,float('inf'),True):
            self.token.expire_at=expiry;self.assertEqual(await self.open(),'error')
        self.token.expire_at=time.time()+3600
        self.actor.groups[0].policy={'entities':1};self.assertEqual(await self.open(),'error');self.actor.groups[0].policy={'entities':True}
        self.assertEqual(await self.open(),'result');self.token_read=None;self.assertFalse(self.current());self.assertEqual(self.bus.count(),0)
        self.token_read=self.token;self.assertEqual(await self.open(nonce='b'*32,id_=11),'result')
        self.assertFalse(self.current());self.assertTrue(self.current('b'*32));self.rows[RULE]=copy.copy(self.rows[RULE]);self.assertFalse(self.current('b'*32))
        self.assertEqual(self.events,[(10,{'invalidated':True}),(11,{'invalidated':True})]);self.assertEqual(self.dispatch,[])
    async def test_subscription_on_real_core_lifecycle_contract(self):
        self.assertEqual(await self.open(),'result');cleanup=self.conn.subscriptions[10];cleanup();del self.conn.subscriptions[10]
        self.assertEqual(self.events,[]);self.assertFalse(self.current());self.assertEqual(self.bus.count(),0)
        self.assertEqual(await self.open(),'result');self.conn.subscriptions.pop(10)();self.assertEqual(self.bus.count(),0);self.assertEqual(self.clock.timers,[])

if __name__=='__main__':unittest.main()
