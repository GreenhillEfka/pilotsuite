"""Exact deny-only retirement lease source contract; no Core/browser product claim."""
import asyncio
from datetime import timedelta
import json
from pathlib import Path
from time import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import logging
from homeassistant.auth.models import RefreshToken, User
from homeassistant.components import frontend, websocket_api as ws
from homeassistant.components.websocket_api.connection import ActiveConnection
from homeassistant.config_entries import ConfigEntryState

ROOT = Path(__file__).resolve().parents[1]
# Import the package module because the production watch uses the exact
# native_workspace_entry predicate and source identity, not a copied shim.
import sys
sys.path.insert(0, str(ROOT))
from custom_components.pilotsuite_single_action import DOMAIN, native_panel_retirement as retirement, native_workspace_entry as workspace_entry

class Contract(unittest.IsolatedAsyncioTestCase):
    def fixture(self):
        events=[]; hooks=[]; removed=[]; tokens={}
        entry=SimpleNamespace(entry_id='workspace',domain=DOMAIN,unique_id=workspace_entry.UNIQUE_ID,
            version=workspace_entry.ENTRY_VERSION,data=workspace_entry.workspace_payload(),options={},disabled_by=None,state=ConfigEntryState.LOADED)
        hass=SimpleNamespace(data={ws.DOMAIN:{}},config_entries=SimpleNamespace(async_get_entry=lambda key:holder['entry'] if key=='workspace' else None),
            auth=SimpleNamespace(async_get_refresh_token=tokens.get))
        def listen(kind, callback):
            hook=(kind,callback);hooks.append(hook)
            def unsub():removed.append(hook)
            return unsub
        hass.bus=SimpleNamespace(async_listen=listen,async_listen_once=listen,async_fire=lambda event:events.append(('panel',event)))
        source=SimpleNamespace(workspace_entry_id='workspace',workspace_revoked=False,native_workspace_active=True)
        hass.data[DOMAIN]=source;holder={'entry':entry}
        source._active=lambda: not source.workspace_revoked and hass.data.get(DOMAIN) is source and holder['entry'] is entry
        source._serving=source._active
        user=User('fixture owner',None,id='owner',is_owner=True,is_active=True)
        token=RefreshToken(user,'fixture client',timedelta(minutes=30),id='owner-session',expire_at=time()+3600)
        tokens[token.id]=token
        conn=ActiveConnection(logging.getLogger('fixture'),hass,lambda msg:events.append(json.loads(msg) if isinstance(msg,(bytes,str)) else msg),user,token,'127.0.0.1')
        auth=lambda:None;conn.subscriptions['auth']=auth
        async def principal(connection):return user if connection is conn else connection.user
        source._principal=principal
        return SimpleNamespace(hass=hass,source=source,entry=entry,holder=holder,user=user,token=token,conn=conn,auth=auth,events=events,hooks=hooks,removed=removed,tokens=tokens)

    def manager(self,f,cap=16):
        m=retirement.WorkspaceRetirementWatches(f.source,f.entry,cap=cap)
        f.source.native_retirement_watch=m
        return m
    def msg(self,mid=1):return {'id':mid,'type':retirement.WATCH_COMMAND}
    async def admit(self,f,m,mid=1):return await retirement.admit_retirement_watch(f.hass,f.source,m,f.conn,self.msg(mid))
    def assertAck(self,f,mid=1):self.assertEqual(f.events[-1],{'id':mid,'type':'result','success':True,'result':None})
    def assertRevoked(self,f,mid=1):self.assertEqual(f.events[-1],{'id':mid,'type':'event','event':{'revoked':True}})

    async def test_default_false_has_no_command_or_slot(self):
        f=self.fixture();self.assertIs(retirement.RETAINED_NATIVE_RETIREMENT_READY,False)
        self.assertIsNone(retirement.register_retirement_watch(f.hass,f.source));self.assertEqual(f.hass.data[ws.DOMAIN],{});self.assertEqual(f.hooks,[])
        m=self.manager(f);self.assertFalse(await self.admit(f,m));self.assertEqual(f.conn.subscriptions,{'auth':f.auth});self.assertEqual(f.events,[])

    async def test_owner_ack_fixed_revoke_before_failed_panel_replacement_and_no_duplicate(self):
        f=self.fixture();m=self.manager(f);f.source.native_retirement_watch=m
        with patch.object(retirement,'RETAINED_NATIVE_RETIREMENT_READY',True):
            self.assertTrue(await self.admit(f,m));self.assertAck(f);old=f.conn.subscriptions[1]
            # Same exact source descriptor and real stock registration API.
            tag,url=retirement.OWNED['pilotsuite-zone']
            f.source.native_retirement_panels={}
            frontend.async_register_built_in_panel(f.hass,'custom',frontend_url_path='pilotsuite-zone',require_admin=True,
                config={'_panel_custom':{'name':tag,'module_url':url}})
            retirement.remember(f.hass,f.source,'pilotsuite-zone')
            original=f.hass.data[frontend.DATA_PANELS]['pilotsuite-zone']
            order=[]
            def fail(*args,**kwargs):
                order.append((f.source.workspace_revoked,f.source._active(),f.conn.subscriptions.get(1),f.events[-1]))
                raise RuntimeError('fixture replacement fails')
            f.source.workspace_revoked=True
            with patch.object(frontend,'async_register_built_in_panel',side_effect=fail):
                self.assertTrue(retirement.retire(f.hass,f.source))
            self.assertEqual(order,[(True,False,None,{'id':1,'type':'event','event':{'revoked':True}})])
            self.assertIs(f.hass.data[frontend.DATA_PANELS]['pilotsuite-zone'],original)
            self.assertEqual(f.conn.subscriptions,{'auth':f.auth});self.assertEqual(m.active,{})
            old();m.revoke();self.assertEqual(sum(isinstance(x,dict) and x.get('type')=='event' for x in f.events),1)
            self.assertFalse(await self.admit(f,m,2))

    async def test_ordinary_stock_unsubscribe_or_disconnect_no_event_and_foreign_slot_untouched(self):
        f=self.fixture();m=self.manager(f)
        with patch.object(retirement,'RETAINED_NATIVE_RETIREMENT_READY',True):
            self.assertTrue(await self.admit(f,m));f.conn.subscriptions.pop(1)();self.assertEqual(m.active,{})
            self.assertTrue(await self.admit(f,m,2));old=f.conn.subscriptions[2];foreign=lambda:None;f.conn.subscriptions[2]=foreign
            m.revoke();self.assertIs(f.conn.subscriptions[2],foreign);self.assertIs(f.conn.subscriptions['auth'],f.auth);old();self.assertEqual(m.active,{})
            self.assertFalse(any(isinstance(x,dict) and x.get('type')=='event' for x in f.events))

    async def test_duplicate_connection_cap_collision_and_role_event_only_exact_actor(self):
        f=self.fixture();m=self.manager(f,cap=1)
        with patch.object(retirement,'RETAINED_NATIVE_RETIREMENT_READY',True):
            f.conn.subscriptions[9]=lambda:None;self.assertFalse(await self.admit(f,m,9));self.assertTrue(await self.admit(f,m));self.assertFalse(await self.admit(f,m,2))
            other=ActiveConnection(None,f.hass,lambda raw:f.events.append(json.loads(raw)),f.user,f.token,'127.0.0.1');other.subscriptions['auth']=lambda:None
            self.assertFalse(await retirement.admit_retirement_watch(f.hass,f.source,m,other,self.msg(2)))
            m.retire_actor('foreign');self.assertIn(1,f.conn.subscriptions)
            m.retire_actor(f.user.id);self.assertRevoked(f);self.assertNotIn(1,f.conn.subscriptions);self.assertIn(9,f.conn.subscriptions)
            self.assertTrue(await self.admit(f,m,3));m.close();self.assertNotIn(3,f.conn.subscriptions);self.assertIn('auth',f.conn.subscriptions)

    async def test_held_principal_revoke_role_entry_token_auth_and_source_changes_never_ack(self):
        for change in ('revoke','role','entry','token','auth','source','gate','entry_state','actor_event_ABA','manager'):
            with self.subTest(change=change),patch.object(retirement,'RETAINED_NATIVE_RETIREMENT_READY',True):
                f=self.fixture();m=self.manager(f);entered=asyncio.Event();release=asyncio.Event()
                async def held(_):entered.set();await release.wait();return f.user
                f.source._principal=held
                task=asyncio.create_task(self.admit(f,m));await asyncio.wait_for(entered.wait(),1)
                if change=='revoke':f.source.workspace_revoked=True;m.revoke()
                elif change=='role':f.user.is_owner=False
                elif change=='entry':f.holder['entry']=SimpleNamespace(**vars(f.entry))
                elif change=='token':f.tokens.clear()
                elif change=='auth':f.conn.subscriptions['auth']=lambda:None
                elif change=='source':f.hass.data[DOMAIN]=object()
                elif change=='gate':retirement.RETAINED_NATIVE_RETIREMENT_READY=False
                elif change=='actor_event_ABA':m.retire_actor(f.user.id)
                elif change=='manager':f.source.native_retirement_watch=object()
                else:f.entry.state=ConfigEntryState.NOT_LOADED
                release.set();self.assertFalse(await task);self.assertEqual(m.pending,{});self.assertEqual(m.active,{});self.assertNotIn(1,f.conn.subscriptions);self.assertEqual(f.events,[])

    async def test_registration_exact_schema_and_listener_cleanup(self):
        f=self.fixture()
        with patch.object(retirement,'RETAINED_NATIVE_RETIREMENT_READY',True),patch.object(retirement,'async_dispatcher_connect',side_effect=lambda h,k,c:h.bus.async_listen('entry',c)):
            m=retirement.register_retirement_watch(f.hass,f.source);self.assertIs(f.source.native_retirement_watch,m)
            self.assertEqual(set(f.hass.data[ws.DOMAIN]),{retirement.WATCH_COMMAND});schema=f.hass.data[ws.DOMAIN][retirement.WATCH_COMMAND][1]
            # Real pinned Core optimizes a type-only websocket_command to
            # schema=False; async_handle rejects any third key before handler.
            self.assertIs(schema,False);f.conn.async_handle({**self.msg(),'anchor':'binary_sensor.foreign'})
            self.assertEqual(f.events[-1]['error']['code'],'invalid_format');self.assertEqual(m.active,{})
            tasks=[]
            def create(coro,_name,eager_start=False):
                task=asyncio.create_task(coro);tasks.append(task);return task
            f.hass.async_create_background_task=create
            f.conn.async_handle(self.msg(2));await asyncio.gather(*tasks);self.assertAck(f,2)
            f.source.workspace_revoked=True;m.revoke();self.assertRevoked(f,2);self.assertEqual(len(f.removed),len(f.hooks));self.assertEqual(m.active,{})


    async def test_pending_bounded_actor_event_cannot_delete_newer_admission(self):
        f=self.fixture();m=self.manager(f,cap=1)
        with patch.object(retirement,'RETAINED_NATIVE_RETIREMENT_READY',True):
            entered=asyncio.Event();release=asyncio.Event()
            async def held(_):entered.set();await release.wait();return f.user
            principal=f.source._principal;f.source._principal=held
            task=asyncio.create_task(self.admit(f,m));await asyncio.wait_for(entered.wait(),1)
            self.assertEqual(len(m.pending),1);self.assertFalse(await self.admit(f,m,2))
            other=ActiveConnection(None,f.hass,lambda raw:f.events.append(json.loads(raw)),f.user,f.token,'127.0.0.1');other.subscriptions['auth']=lambda:None
            self.assertFalse(await retirement.admit_retirement_watch(f.hass,f.source,m,other,self.msg(2)))
            m.retire_actor(f.user.id);self.assertEqual(m.pending,{})
            f.source._principal=principal;self.assertTrue(await self.admit(f,m,3));self.assertAck(f,3);own=f.conn.subscriptions[3]
            release.set();self.assertFalse(await task);self.assertIs(f.conn.subscriptions[3],own)
            self.assertNotIn(1,f.conn.subscriptions);self.assertEqual(m.pending,{});m.close()

    async def test_registered_source_entry_and_notification_failure_cleanup(self):
        f=self.fixture()
        with patch.object(retirement,'RETAINED_NATIVE_RETIREMENT_READY',True),patch.object(retirement,'async_dispatcher_connect',side_effect=lambda h,k,c:h.bus.async_listen('entry',c)):
            m=retirement.register_retirement_watch(f.hass,f.source)
            f.holder['entry']=SimpleNamespace(**vars(f.entry))
            # Even before entry-change notification arrives, never admit the
            # same-ID replacement as the startup-owned source entry.
            self.assertFalse(await self.admit(f,m));f.holder['entry']=f.entry
            self.assertTrue(await self.admit(f,m));self.assertAck(f)
            with self.assertRaises(RuntimeError):retirement.register_retirement_watch(f.hass,f.source)
            [actor]=[fn for kind,fn in f.hooks if kind==retirement.EVENT_USER_UPDATED]
            actor(SimpleNamespace(data={'user_id':'foreign'}));self.assertIn(1,f.conn.subscriptions)
            actor(SimpleNamespace(data={'user_id':f.user.id}));self.assertRevoked(f)
            self.assertTrue(await self.admit(f,m,2))
            [entry]=[fn for kind,fn in f.hooks if kind=='entry']
            f.entry.state=ConfigEntryState.UNLOAD_IN_PROGRESS;entry(None,f.entry);self.assertIn(2,f.conn.subscriptions)
            f.source.workspace_revoked=True
            with patch.object(ActiveConnection,'send_event',side_effect=RuntimeError('fixture send failed')):
                retirement.revoke_retirement_watch(f.source)
            self.assertNotIn(2,f.conn.subscriptions);self.assertIn('auth',f.conn.subscriptions)
            self.assertEqual(m.active,{});self.assertEqual(len(f.removed),len(f.hooks))

    async def test_registration_failure_no_active_subscription_or_handler(self):
        f=self.fixture()
        with patch.object(retirement,'RETAINED_NATIVE_RETIREMENT_READY',True),patch.object(retirement,'async_dispatcher_connect',side_effect=lambda h,k,c:h.bus.async_listen('entry',c)),patch.object(ws,'async_register_command',side_effect=RuntimeError('fixture registration failed')):
            with self.assertRaises(RuntimeError):retirement.register_retirement_watch(f.hass,f.source)
            self.assertEqual(len(f.removed),len(f.hooks));self.assertEqual(f.hass.data[ws.DOMAIN],{})
            self.assertIsNone(getattr(f.source,'native_retirement_watch',None))

if __name__=='__main__':unittest.main()
