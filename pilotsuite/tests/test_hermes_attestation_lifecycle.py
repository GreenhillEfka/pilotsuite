"""Private protocol with synthetic machine identity, no HA/provider calls."""
import asyncio
import importlib.util
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from pilotsuite.hermes_attestation_client import HermesAuthorityClient,create_authority_client

FILE=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/native_hermes_attestation.py'
spec=importlib.util.spec_from_file_location('ps_hermes_attestation_native_fixture',FILE)
native=importlib.util.module_from_spec(spec);sys.modules[spec.name]=native;spec.loader.exec_module(native)
ACTOR='a'*32;REV='b'*64

class Tests(unittest.IsolatedAsyncioTestCase):
    def begin(self):
        self.now=5.;self.app_generation='c'*64
        self.machine=SimpleNamespace(subscriptions={})
        self.user=SimpleNamespace(id=ACTOR,is_admin=True,is_active=True,system_generated=False)
        self.human=SimpleNamespace(user=self.user,refresh_token_id='fixture-refresh',subscriptions={})
        self.other=SimpleNamespace(user=self.user,refresh_token_id='other-refresh',subscriptions={})
        self.valid=True
        async def app(conn):
            return native.AppIdentity(native.APP_SLUG,self.app_generation) if conn is self.machine else None
        async def human(conn):
            return conn.user if conn in (self.human,self.other) and self.valid else None
        self.manager=native.Attestations(human=human,app=app,schedule=lambda *_:lambda:None,clock=lambda:self.now)
        async def send(kind,args):
            if kind.endswith('_open'):return await self.manager.open(self.machine,**args)
            if kind.endswith('_verify'):
                args=dict(args);operation=args.pop('operation')
                return await (self.manager.claim if operation=='claim' else self.manager.check)(self.machine,**args)
            if kind.endswith('_revoke'):return self.manager.revoke(self.machine,args['challenge'])
            raise AssertionError(kind)
        self.client=HermesAuthorityClient(send=send,clock=lambda:self.now)

    async def prepare(self):
        wanted=await self.client.open(actor=ACTOR,revision=REV)
        response=await self.manager.confirm(self.human,challenge=wanted['challenge'],revision=REV,confirmed=True)
        return wanted,response

    async def test_bound_receipt_one_use_current(self):
        self.begin()
        self.assertIsNone(create_authority_client())
        self.assertIsNone(await self.manager.open(self.human,actor=ACTOR,revision=REV))
        wanted,response=await self.prepare()
        self.assertNotIn('fixture-refresh',str(response))
        self.assertIsNone(await self.manager.confirm(self.human,challenge=wanted['challenge'],revision=REV,confirmed=True))
        lease=await self.client.claim(response['token'])
        self.assertIsNotNone(lease)
        self.assertNotIn('fixture-refresh',repr(lease))
        self.assertIsNone(await self.client.claim(response['token']))
        self.assertEqual(await self.client.current(ACTOR,REV),lease)
        self.assertIsNone(await self.client.current('d'*32,REV))
        self.assertIsNone(await self.client.current(ACTOR,'d'*64))
        await self.client.close()
        self.assertEqual(self.manager.rows,{})
        self.assertEqual(self.human.subscriptions,{})
        self.assertEqual(self.machine.subscriptions,{})

    async def test_revocation_reconnect_and_role_changes(self):
        for fault in ('human_disconnect','machine_disconnect','user_revoked','role','session','generation','expiry'):
            self.begin();wanted,response=await self.prepare()
            self.assertIsNotNone(await self.client.claim(response['token']))
            if fault in ('human_disconnect','machine_disconnect'):
                conn=self.human if fault=='human_disconnect' else self.machine
                key,close=next(iter(conn.subscriptions.items()));close()
                # Actual Core removes the currently firing subscription after
                # callback, not before.
                del conn.subscriptions[key]
            if fault=='user_revoked':self.valid=False
            if fault=='role':self.user.is_admin=False
            if fault=='session':self.human.refresh_token_id='different'
            if fault=='generation':self.app_generation='d'*64
            if fault=='expiry':self.now+=61.
            self.assertIsNone(await self.client.current(ACTOR,REV),fault)
            self.valid=True;self.user.is_admin=True;self.human.refresh_token_id='fixture-refresh';self.app_generation='c'*64
            self.assertIsNone(await self.client.current(ACTOR,REV),fault)
            await self.client.close()

    async def test_other_machine_no_claim_or_revoke(self):
        self.begin();wanted,response=await self.prepare()
        args={'challenge':wanted['challenge'],'revision':REV,'token':response['token']}
        self.assertIsNone(await self.manager.claim(self.other,**args))
        self.assertFalse(self.manager.revoke(self.other,wanted['challenge']))
        self.assertIsNotNone(await self.client.claim(response['token']))
        self.assertIsNone(await self.manager.check(self.other,**args))
        self.assertTrue(self.manager.revoke(self.human,wanted['challenge']))
        self.assertIsNone(await self.client.current(ACTOR,REV))

    async def test_consent_exact_and_wrong_role(self):
        self.begin()
        wanted=await self.client.open(actor=ACTOR,revision=REV)
        self.assertIsNone(await self.manager.confirm(self.human,challenge=wanted['challenge'],revision=REV,confirmed=False))
        self.assertIsNone(await self.manager.confirm(self.human,challenge=wanted['challenge'],revision='d'*64,confirmed=True))
        self.user.is_admin=False
        self.assertIsNone(await self.manager.confirm(self.human,challenge=wanted['challenge'],revision=REV,confirmed=True))
        self.assertEqual(self.manager.rows,{})

    async def test_disconnect_during_human_confirm_never_issues_receipt(self):
        self.begin()
        wanted=await self.client.open(actor=ACTOR,revision=REV)
        waiting=asyncio.Event();resume=asyncio.Event()
        async def hold(_):
            waiting.set();await resume.wait();return self.user
        self.manager.human=hold
        confirming=asyncio.create_task(self.manager.confirm(self.human,challenge=wanted['challenge'],revision=REV,confirmed=True))
        await waiting.wait()
        marker,cancel=next(iter(self.human.subscriptions.items()));cancel();del self.human.subscriptions[marker]
        resume.set()
        self.assertIsNone(await confirming)
        self.assertEqual(self.manager.rows,{})
