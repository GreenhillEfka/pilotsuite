"""Extract the disabled exact management-only server prototype; no HA installation."""
import ast
from math import isfinite
from pathlib import Path
import sys
import time
from types import ModuleType, SimpleNamespace as N
import unittest
from unittest.mock import patch

SOURCE=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/native.py'
TREE=ast.parse(SOURCE.read_text())
NAMES={'NativeManagementWatchLeases','register_native_management_watch'}
OPTIONAL={'admin_discovery_watch_witness','admin_discovery_capability'}
NODES=[node for node in TREE.body if isinstance(node,(ast.ClassDef,ast.FunctionDef)) and node.name in NAMES|OPTIONAL]
assert NAMES <= {n.name for n in NODES}

def module(name,**values):
    result=ModuleType(name);result.__dict__.update(values);return result

class Clock:
    def __init__(self):self.now=0;self.timers=[]
    def schedule(self,delay,fire):
        item=(self.now+delay,fire);self.timers.append(item)
        return N(cancel=lambda:self.timers.remove(item) if item in self.timers else None)
    def advance(self,seconds):
        self.now+=seconds
        for when,fn in list(self.timers):
            if when<=self.now:fn()

class Bus:
    def __init__(self):self.hooks={};self.registration=None
    def async_listen(self,event,fn,event_filter=None):
        pair=(fn,event_filter);self.hooks.setdefault(event,[]).append(pair)
        if self.registration:self.registration(event)
        return lambda:self.hooks[event].remove(pair)
    def fire(self,event,data):
        for fn,accept in list(self.hooks.get(event,[])):
            if accept is None or accept(data):fn(N(data=data))
    def size(self):return sum(map(len,self.hooks.values()))

class ManagementWatchTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        class User:pass
        self.actor=User();self.actor.id='exact-actor';self.actor.is_active=True;self.actor.system_generated=False
        self.actor.is_owner=False;self.actor.is_admin=True;self.actor.groups=[N(id='admin',system_generated=True,policy={'entities':True})]
        self.clock=Clock();self.bus=Bus();self.dispatch=[];self.registered=[];self.auth_reads=[];self.responses=[];self.events=[]
        self.token=N(user=self.actor,token_type='normal',expire_at=time.time()+3600)
        self.token_read=self.token;self.source_active=True;self.workspace=N(entry_id='work',domain='pilotsuite_single_action')
        self.source=N(_active=lambda:self.source_active,workspace_entry_id='work')
        self.hass=N(bus=self.bus,data={'yaml_owner':False},config_entries=N(async_get_entry=lambda key:self.workspace if key=='work' else None),
                    loop=N(call_later=self.clock.schedule),
                    auth=N(async_get_refresh_token=lambda session:self.token_read,async_validate_refresh_token=self.validate))
        self.conn=self.connection()
        async def principal(conn):
            self.auth_reads.append(conn)
            return self.actor if self.actor.is_admin and self.actor.is_active else None
        self.principal=principal
        def dispatcher(_hass,_signal,func):
            self.dispatch.append(func);return lambda:self.dispatch.remove(func)
        auth='homeassistant.auth';pkg='custom_components.pilotsuite_single_action'
        modules={key:module(key,__path__=[]) for key in ('homeassistant',auth,'homeassistant.auth.permissions','homeassistant.helpers','custom_components',pkg)}
        modules.update({auth:module(auth,__path__=[],EVENT_USER_UPDATED='user_updated',EVENT_USER_REMOVED='user_removed'),
            auth+'.const':module(auth+'.const',GROUP_ID_ADMIN='admin'),
            auth+'.models':module(auth+'.models',TOKEN_TYPE_NORMAL='normal',User=User),
            auth+'.permissions.const':module(auth+'.permissions.const',CAT_ENTITIES='entities'),
            'homeassistant.config_entries':module('homeassistant.config_entries',SIGNAL_CONFIG_ENTRY_CHANGED='workspace'),
            'homeassistant.const':module('homeassistant.const',EVENT_HOMEASSISTANT_STOP='stop'),
            'homeassistant.core':module('homeassistant.core',callback=lambda f:f),
            'homeassistant.helpers.dispatcher':module('homeassistant.helpers.dispatcher',async_dispatcher_connect=dispatcher),
            pkg+'.native_workspace_entry':module(pkg+'.native_workspace_entry',is_workspace_entry=lambda row:row is self.workspace and row is not None,YAML_OWNER='yaml_owner')})
        patcher=patch.dict(sys.modules,modules);patcher.start();self.addCleanup(patcher.stop)
        self.ns={'__package__':pkg,'DOMAIN':'pilotsuite_single_action','CORE_VERSION':'2026.12.3',
            'NATIVE_MANAGEMENT_WATCH_READY':False,'ADMIN_ZONE_DISCOVERY_READY':False,'monotonic':lambda:self.clock.now,'isfinite':isfinite,
            'er':N(EVENT_ENTITY_REGISTRY_UPDATED='entity_registry_updated'),
            'dr':N(EVENT_DEVICE_REGISTRY_UPDATED='device_registry_updated'),
            'ar':N(EVENT_AREA_REGISTRY_UPDATED='area_registry_updated'),
            'lr':N(EVENT_LABEL_REGISTRY_UPDATED='label_registry_updated'),
            'ws':N(require_admin=lambda f:f,websocket_command=lambda schema:(lambda f:f),async_response=lambda f:f,
                   async_register_command=lambda hass,fn:self.registered.append(fn)), 'vol':N()}
        exec(compile(ast.Module(body=NODES,type_ignores=[]),str(SOURCE),'exec'),self.ns)
        self.validations=0
    def validate(self,token,remote):
        self.validations+=1
        if token is not self.token_read or remote!='local':raise RuntimeError('invalid session')
    def connection(self):
        return N(user=self.actor,refresh_token_id='session',remote='local',subscriptions={'auth':lambda:None},
            send_result=lambda *args:self.responses.append(('result',args)),send_error=lambda *args:self.responses.append(('error',args)),
            send_event=lambda *args:self.events.append(args))
    def register(self,ready=True):
        self.ns['NATIVE_MANAGEMENT_WATCH_READY']=ready
        return self.ns['register_native_management_watch'](self.hass,self.source,self.principal)
    async def open(self,ident=1,conn=None,**extra):
        await self.registered[-1](self.hass,conn or self.conn,{'id':ident,'type':'pilotsuite_single_action/native_management_watch',**extra})
        return self.responses[-1][0]
    def clean(self):
        self.assertEqual(self.bus.size(),0);self.assertEqual(self.dispatch,[]);self.assertEqual(self.clock.timers,[])
    async def test_canonical_gate_false_and_unsupported_unregistered(self):
        assignment=next(node for node in TREE.body if isinstance(node,ast.Assign) and any(isinstance(target,ast.Name) and target.id=='NATIVE_MANAGEMENT_WATCH_READY' for target in node.targets))
        self.assertIs(ast.literal_eval(assignment.value),False)
        self.register(False);self.assertEqual(self.registered,[])
        for version in ('2026.12.1','2027.1.0'):
            self.ns['CORE_VERSION']=version;self.register();self.assertEqual(self.registered,[])
        self.assertEqual(self.auth_reads,[]);self.clean()
    async def test_filter_fixed_payload_revoke_restore_and_late_callback(self):
        self.register();self.assertEqual(await self.open(),'result')
        self.assertEqual(self.bus.size(),3);self.assertEqual(len(self.dispatch),1);self.assertEqual(len(self.clock.timers),1)
        self.assertEqual(len(self.auth_reads),1);before=self.validations
        old=self.bus.hooks['user_updated'][0][0]
        self.bus.fire('user_updated',{'user_id':'other','secret':'not-exposed'})
        self.bus.fire('user_removed',{'user_id':'other'})
        self.assertEqual(self.events,[]);self.assertEqual(self.validations,before)
        self.actor.is_admin=False;self.bus.fire('user_updated',{'user_id':self.actor.id,'secret':'not-exposed'})
        self.actor.is_admin=True;self.bus.fire('user_updated',{'user_id':self.actor.id})
        self.assertEqual(self.events,[(1,{'invalidated':True})]);self.clean()
        self.assertEqual(set(self.conn.subscriptions),{'auth'})
        self.assertEqual(await self.open(2),'result');old(None)
        self.assertEqual(self.events,[(1,{'invalidated':True})]);self.assertEqual(self.bus.size(),3)
        self.bus.fire('user_removed',{'user_id':self.actor.id});self.clean()
        self.assertEqual(self.events[-1],(2,{'invalidated':True}))
    async def test_exact_connection_cap_and_close_contract(self):
        self.register()
        self.assertEqual(await self.open(),'result');self.assertEqual(await self.open(2),'error')
        others=[self.connection() for _ in range(16)]
        for conn in others[:15]:self.assertEqual(await self.open(conn=conn),'result')
        self.assertEqual(await self.open(conn=others[15]),'error');self.assertEqual(len(self.clock.timers),16)
        # Stock connection close calls existing slots and later clears mapping;
        # unsubscribe pops before calling. Neither path emits or mutates iteration.
        for conn in [self.conn,*others[:15]]:
            if conn is self.conn:
                for remove in conn.subscriptions.values():remove()
                conn.subscriptions.clear()
            else:conn.subscriptions.pop(1)()
        self.clean();self.assertEqual(self.events,[])
    async def test_expiry_min_token_or_route_and_workspace_shutdown(self):
        self.register();self.token.expire_at=time.time()+20
        self.assertEqual(await self.open(),'result');self.assertLessEqual(self.clock.timers[0][0],20)
        self.clock.advance(20);self.clean();self.assertEqual(self.events[-1],(1,{'invalidated':True}))
        self.token.expire_at=time.time()+3600
        self.assertEqual(await self.open(2),'result');self.assertEqual(self.clock.timers[0][0],self.clock.now+600)
        self.dispatch[0]('updated',N(entry_id='unrelated',domain='other'));self.assertEqual(len(self.events),1)
        self.dispatch[0]('updated',N(entry_id='work',domain='pilotsuite_single_action'));self.clean()
        self.assertEqual(self.events[-1],(2,{'invalidated':True}))
        self.assertEqual(await self.open(3),'result');self.bus.fire('stop',{});self.clean()
        self.assertEqual(self.events[-1],(3,{'invalidated':True}))
    async def test_fail_closed_admission_and_no_payload(self):
        self.register()
        self.assertEqual(await self.open(actor='anything'),'error');self.assertEqual(self.auth_reads,[])
        for attr,value in [('is_admin',False),('is_active',False),('system_generated',True),('groups',[])]:
            old=getattr(self.actor,attr);setattr(self.actor,attr,value)
            self.assertEqual(await self.open(),'error');self.clean();setattr(self.actor,attr,old)
        self.actor.groups[0].policy={'entities':1};self.assertEqual(await self.open(),'error');self.actor.groups[0].policy={'entities':True}
        for expiry in (None,True,float('inf'),time.time()-1):
            self.token.expire_at=expiry;self.assertEqual(await self.open(),'error');self.clean()
        self.token.expire_at=time.time()+100
        self.token.token_type='long_lived';self.assertEqual(await self.open(),'error');self.token.token_type='normal'
        self.token_read=None;self.assertEqual(await self.open(),'error');self.token_read=self.token
        self.source_active=False;self.assertEqual(await self.open(),'error');self.source_active=True
        self.workspace=None;self.assertEqual(await self.open(),'error');self.workspace=N(entry_id='work',domain='pilotsuite_single_action')
        self.conn.subscriptions.pop('auth');self.assertEqual(await self.open(),'error');self.clean()
        self.assertEqual(self.events,[])
    async def test_final_recheck_after_registration_no_notice_before_ack(self):
        self.register()
        self.bus.registration=lambda event:setattr(self.actor,'groups',list(self.actor.groups))
        self.assertEqual(await self.open(),'error');self.clean();self.assertEqual(self.events,[])
        self.bus.registration=None
        def invalidate_during_registration(event):
            if event=='user_removed':self.bus.fire('user_updated',{'user_id':self.actor.id})
        self.bus.registration=invalidate_during_registration
        self.assertEqual(await self.open(),'error');self.clean();self.assertEqual(self.events,[])
    async def test_watch_witness_requires_live_ack_and_sticky_loss(self):
        leases=self.register()
        self.assertIsNone(leases.current(self.conn))
        self.assertEqual(await self.open(),'result')
        witness=leases.current(self.conn);self.assertIsNotNone(witness)
        self.assertIs(leases.current(self.conn),witness)
        self.assertIsNone(leases.current(self.connection()))
        self.actor.is_admin=False
        self.assertIsNone(leases.current(self.conn))
        self.actor.is_admin=True
        self.assertIsNone(leases.current(self.conn))
        self.assertEqual(await self.open(2),'result')
        self.assertIsNot(leases.current(self.conn),witness)
        self.conn.subscriptions.pop(2)();self.clean()
        self.assertIsNone(leases.current(self.conn))

    async def test_discovery_bridge_needs_both_gates_stock_actor_and_watch(self):
        self.ns['ADMIN_ZONE_DISCOVERY_READY']=False
        leases=self.register();self.assertEqual(await self.open(),'result')
        witness=self.ns['admin_discovery_watch_witness']
        self.assertIsNone(witness(leases,self.conn,self.actor,self.source))
        self.ns['ADMIN_ZONE_DISCOVERY_READY']=True
        # A management-only ACK cannot be retroactively promoted after a
        # hypothetical gate change; it never armed the registry callbacks.
        self.assertIsNone(witness(leases,self.conn,self.actor,self.source))
        self.conn.subscriptions.pop(1)();self.clean()
        self.assertEqual(await self.open(2),'result')
        marker=witness(leases,self.conn,self.actor,self.source)
        self.assertIsNotNone(marker)
        self.assertIsNone(witness(leases,self.connection(),self.actor,self.source))
        self.assertIsNone(witness(leases,self.conn,N(id=self.actor.id,is_admin=True),self.source))
        self.ns['CORE_VERSION']='2027.1.0'
        self.assertIsNone(witness(leases,self.conn,self.actor,self.source))
        self.ns['CORE_VERSION']='2026.12.3';self.source_active=False
        self.assertIsNone(witness(leases,self.conn,self.actor,self.source))
        self.source_active=True;self.bus.fire('user_updated',{'user_id':self.actor.id})
        self.assertIsNone(witness(leases,self.conn,self.actor,self.source));self.clean()

    async def test_observed_denial_without_event_retires_old_witness(self):
        self.ns['ADMIN_ZONE_DISCOVERY_READY']=True
        leases=self.register();self.assertEqual(await self.open(),'result')
        witness=self.ns['admin_discovery_watch_witness']
        old=witness(leases,self.conn,self.actor,self.source);self.assertIsNotNone(old)
        self.actor.is_admin=False
        self.assertIsNone(witness(leases,self.conn,self.actor,self.source))
        self.actor.is_admin=True
        self.assertIsNone(witness(leases,self.conn,self.actor,self.source))
        self.assertEqual(self.events,[(1,{'invalidated':True})]);self.clean()
        self.assertEqual(await self.open(2),'result')
        fresh=witness(leases,self.conn,self.actor,self.source);self.assertIsNot(fresh,old)
        self.assertIsNone(witness(leases,self.conn,N(id=self.actor.id,is_admin=True),self.source))
        self.assertIsNone(witness(leases,self.conn,self.actor,self.source));self.clean()
        self.assertEqual(await self.open(3),'result')
        self.source_active=False
        self.assertIsNone(witness(leases,self.conn,self.actor,self.source))
        self.source_active=True
        self.assertIsNone(witness(leases,self.conn,self.actor,self.source));self.clean()

    async def test_typed_capability_exact_existing_editor_review(self):
        self.ns['ADMIN_ZONE_DISCOVERY_READY']=True
        self.ns['POLICY_READ']='read'
        self.actor.permissions=N(check_entity=lambda anchor,policy:anchor=='binary_sensor.office' and policy=='read')
        leases=self.register();self.assertEqual(await self.open(),'result')
        cap=self.ns['admin_discovery_capability']
        msg={'id':2,'type':'pilotsuite_single_action/workspace','anchor':'binary_sensor.office','include_zone_membership_review':True}
        review={'schema':'pilotsuite/zone-membership-review/1','anchor':'binary_sensor.office'}
        self.assertEqual(cap(leases,self.conn,self.actor,self.source,msg,review),
            {'schema':'pilotsuite/admin-zone-discovery/1','anchor':'binary_sensor.office','page_size':50})
        for request,scope in [(dict(msg,include_rule_parameters=True),review),(dict(msg,include_zone_membership_review=False),review),(msg,dict(review,anchor='binary_sensor.other')),(msg,None)]:
            self.assertIsNone(cap(leases,self.conn,self.actor,self.source,request,scope))
        self.actor.permissions=N(check_entity=lambda *_:False)
        self.assertIsNone(cap(leases,self.conn,self.actor,self.source,msg,review))
        self.actor.permissions=N(check_entity=lambda *_:True)
        self.bus.fire('user_updated',{'user_id':self.actor.id})
        self.assertIsNone(cap(leases,self.conn,self.actor,self.source,msg,review));self.clean()

    async def test_discovery_registry_events_retire_only_bound_watch(self):
        self.ns['ADMIN_ZONE_DISCOVERY_READY']=True
        self.ns['POLICY_READ']='read'
        self.actor.permissions=N(check_entity=lambda *_:True)
        leases=self.register()
        cap=self.ns['admin_discovery_capability']
        msg={'id':5,'type':'pilotsuite_single_action/workspace','anchor':'binary_sensor.office','include_zone_membership_review':True}
        review={'schema':'pilotsuite/zone-membership-review/1','anchor':'binary_sensor.office'}
        registry=('entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated')
        for n,event in enumerate(registry,10):
            self.assertEqual(await self.open(n),'result')
            self.assertEqual(self.bus.size(),7)
            unbound=leases.current(self.conn);self.assertIsNotNone(unbound)
            self.bus.fire(event,{'secret':'never export'})
            self.assertIs(leases.current(self.conn),unbound)
            self.assertIsNotNone(cap(leases,self.conn,self.actor,self.source,msg,review))
            old_callback=self.bus.hooks[event][0][0]
            self.bus.fire(event,{'secret':'never export'})
            self.assertIsNone(leases.current(self.conn));self.clean()
            self.assertEqual(self.events[-1],(n,{'invalidated':True}))
            self.assertEqual(await self.open(n+100),'result')
            self.assertIsNot(leases.current(self.conn),unbound)
            old_callback(None)
            self.assertIsNotNone(leases.current(self.conn))
            self.conn.subscriptions.pop(n+100)();self.clean()

    async def test_registry_listener_cap_and_cleanup_many_connections(self):
        self.ns['ADMIN_ZONE_DISCOVERY_READY']=True
        leases=self.register()
        clients=[self.connection() for _ in range(17)]
        for conn in clients[:16]:
            self.assertEqual(await self.open(conn=conn),'result')
            self.assertIsNotNone(leases.current(conn,'binary_sensor.office',require_registry=True))
        self.assertEqual(await self.open(conn=clients[16]),'error')
        for event in ('entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated'):
            self.assertEqual(len(self.bus.hooks[event]),16)
        self.assertEqual(self.bus.size(),16*7)
        self.bus.fire('label_registry_updated',{'private':'discard'})
        self.assertEqual(len(self.events),16)
        self.assertTrue(all(event==(1,{'invalidated':True}) for event in self.events))
        self.assertTrue(all(leases.current(conn) is None for conn in clients))
        self.clean()

    async def test_discovery_anchor_change_requires_new_ack(self):
        self.ns['ADMIN_ZONE_DISCOVERY_READY']=True
        self.ns['POLICY_READ']='read'
        self.actor.permissions=N(check_entity=lambda *_:True)
        leases=self.register();self.assertEqual(await self.open(),'result')
        cap=self.ns['admin_discovery_capability']
        def ready(anchor):
            return cap(leases,self.conn,self.actor,self.source,
                {'id':2,'type':'pilotsuite_single_action/workspace','anchor':anchor,'include_zone_membership_review':True},
                {'schema':'pilotsuite/zone-membership-review/1','anchor':anchor})
        self.assertIsNotNone(ready('binary_sensor.office'))
        old=leases.current(self.conn);self.assertIsNotNone(old)
        self.assertIsNone(ready('binary_sensor.other'))
        self.assertIsNone(ready('binary_sensor.office'));self.clean()
        self.assertEqual(self.events,[(1,{'invalidated':True})])
        self.assertEqual(await self.open(2),'result')
        self.assertIsNotNone(ready('binary_sensor.other'))
        self.assertIsNot(leases.current(self.conn),old)
        self.conn.subscriptions.pop(2)();self.clean()

    async def test_exact_session_and_stock_yaml_owner(self):
        self.register()
        self.source.workspace_entry_id=None;self.hass.data['yaml_owner']=True
        self.assertEqual(await self.open(),'result')
        self.conn.subscriptions.pop(1)();self.clean()
        self.hass.data['yaml_owner']=False
        self.assertEqual(await self.open(),'error');self.clean()
        self.hass.data['yaml_owner']=True
        original=self.principal
        async def changed(conn):
            value=await original(conn);conn.refresh_token_id='replacement';return value
        self.principal=changed;self.register()
        self.assertEqual(await self.open(),'error');self.clean()

if __name__=='__main__':unittest.main()
