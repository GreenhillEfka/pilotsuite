"""Exact setup-only catalogue projection; never an automatic provider selection."""
import asyncio
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock

from pilotsuite.core.hermes_models_contract import (DEFAULT_HERMES_BASE, probe_models,
    probe_setup_models, option_password_fingerprint)


class SetupCatalogue(IsolatedAsyncioTestCase):
    key = 'fixture-catalogue-password-1234'

    def kwargs(self, reader, current=None, **changes):
        return dict(key=self.key, read_models=reader, current=current or AsyncMock(return_value=True),
                    other_password_fingerprints=(None,None,None)) | changes

    async def test_exact_single_explicit_get_and_safe_aliases_only(self):
        reader = AsyncMock(return_value=(200, {'object':'list','data':[
            {'id':'z-model','owned_by': self.key, 'metadata': {'hidden':'ignored'}},
            {'id':'vendor/model:1','object':'model'}]}))
        current = AsyncMock(return_value=True)
        result = await probe_setup_models(**self.kwargs(reader,current))
        self.assertEqual(result, {'status':'connected','models':['vendor/model:1','z-model']})
        self.assertNotIn(self.key,repr(result))
        reader.assert_awaited_once()
        self.assertEqual(current.await_count,2)
        req = reader.await_args.args[0]
        self.assertEqual((req.origin,req.path,req.method,req.authorization),
                         (DEFAULT_HERMES_BASE,'/v1/models','GET','Bearer '+self.key))
        self.assertNotIn(self.key,repr(req))
        # Existing App public contract does not expose model identity.
        reader.reset_mock()
        old = self.kwargs(reader,configured_origin=DEFAULT_HERMES_BASE,requested_origin=DEFAULT_HERMES_BASE);del old['current'];del old['other_password_fingerprints']
        self.assertEqual(await probe_models(**old), {'status':'connected','model_count':2})
        reader.assert_awaited_once()

    async def test_empty_never_guesses_and_legacy_zero_is_unchanged(self):
        reader=AsyncMock(return_value=(200,{'object':'list','data':[]}))
        self.assertEqual(await probe_setup_models(**self.kwargs(reader)),{'status':'no_models'})
        old=self.kwargs(reader,configured_origin=DEFAULT_HERMES_BASE,requested_origin=DEFAULT_HERMES_BASE);del old['current'];del old['other_password_fingerprints']
        self.assertEqual(await probe_models(**old),{'status':'connected','model_count':0})

    async def test_invalid_entire_response_never_partially_selects(self):
        for rows in ([{'id':'valid'},{'id':'valid'}], [{'id':'valid'},{'id':self.key}],
                     [{'id':'pre-'+self.key}], [{'id':'eyJheader.eyJbody.signature'}], [{'id':'https://else.invalid'}], [{'id':'a b'}],
                     [{'id':'Ä'}], [{'id':'a'*97}], [{'id':'<script>'}], [{'id':True}],
                     [None], [{'name':'wrong'}], [{'id':str(i)} for i in range(65)]):
            reader=AsyncMock(return_value=(200,{'object':'list','data':rows}))
            with self.subTest(rows=len(rows)):
                self.assertEqual(await probe_setup_models(**self.kwargs(reader)),{'status':'unavailable'})
                reader.assert_awaited_once()
        for payload in ({'object':'wrong','data':[{'id':'a'}]}, {'object':'list','data':{}}, None):
            reader=AsyncMock(return_value=(200,payload))
            self.assertEqual(await probe_setup_models(**self.kwargs(reader)),{'status':'unavailable'})

    async def test_other_password_exclusions_and_closed_fingerprint_shape(self):
        for secret in ('fixture-separate-password-1','x','A'*96):
            for alias in (secret,'pre-'+secret,secret+'-post'):
                if len(alias)>96:
                    continue
                fingerprints=(None,option_password_fingerprint(secret),None)
                reader=AsyncMock(return_value=(200,{'object':'list','data':[{'id':'ordinary'},{'id':alias}]}))
                self.assertEqual(await probe_setup_models(**self.kwargs(reader,
                    other_password_fingerprints=fingerprints)),{'status':'unavailable'})
                reader.assert_awaited_once()
        fingerprints=(option_password_fingerprint('fixture-separate-password-2'),
                      option_password_fingerprint('A'*512),option_password_fingerprint('非ASCII'))
        reader=AsyncMock(return_value=(200,{'object':'list','data':[{'id':'safe-model'}]}))
        self.assertEqual(await probe_setup_models(**self.kwargs(reader,
            other_password_fingerprints=fingerprints)),{'status':'connected','models':['safe-model']})
        reader.assert_awaited_once()
        for malformed in (None,(),[None,None,None],(None,None,None,None),
                          (None,(0,'a'*64),None),(None,(True,'a'*64),None),
                          (None,(513,'a'*64),None),(None,(3,'raw-password'),None)):
            reader=AsyncMock()
            self.assertEqual(await probe_setup_models(**self.kwargs(reader,
                other_password_fingerprints=malformed)),{'status':'authority_unavailable'})
            reader.assert_not_awaited()

    async def test_exact_authority_before_get_and_after_reply(self):
        for denied in (False,None,1):
            reader=AsyncMock()
            current=AsyncMock(return_value=denied)
            self.assertEqual(await probe_setup_models(**self.kwargs(reader,current)),{'status':'authority_unavailable'})
            reader.assert_not_awaited()
        for reply in ((200,{'object':'list','data':[{'id':'valid'}]}),(401,None),(495,None)):
            reader=AsyncMock(return_value=reply)
            current=AsyncMock(side_effect=[True,False])
            self.assertEqual(await probe_setup_models(**self.kwargs(reader,current)),{'status':'authority_unavailable'})
            reader.assert_awaited_once()
        reader=AsyncMock(return_value=(200,{'object':'list','data':[{'id':'valid'}]}))
        current=AsyncMock(side_effect=[True,RuntimeError('sensitive error')])
        self.assertEqual(await probe_setup_models(**self.kwargs(reader,current)),{'status':'authority_unavailable'})

    async def test_closed_origin_invalid_key_and_transport_result(self):
        for change in ({'requested_origin':'https://else.invalid'},
                       {'configured_origin':'http://homeassistant.local:8443'},
                       {'configured_origin':'https://else.invalid','requested_origin':'https://else.invalid'}):
            reader=AsyncMock()
            with self.assertRaises(TypeError):
                await probe_setup_models(**self.kwargs(reader,**change))
            reader.assert_not_awaited()
        reader=AsyncMock()
        self.assertEqual(await probe_setup_models(**self.kwargs(reader,key='short')),{'status':'invalid_key'})
        reader.assert_not_awaited()
        for status,expected in ((495,'tls_untrusted'),(401,'auth_failed'),(403,'auth_failed'),
                                (302,'unavailable'),(500,'unavailable')):
            reader=AsyncMock(return_value=(status,{'value':self.key}))
            self.assertEqual(await probe_setup_models(**self.kwargs(reader)),{'status':expected})
            reader.assert_awaited_once()
        reader=AsyncMock(side_effect=TimeoutError)
        self.assertEqual(await probe_setup_models(**self.kwargs(reader)),{'status':'unavailable'})
        reader.assert_awaited_once()

    async def test_cancelled_operation_has_no_second_request(self):
        entered=asyncio.Event()
        async def hold(_):
            entered.set()
            await asyncio.Event().wait()
        reader=AsyncMock(side_effect=hold)
        task=asyncio.create_task(probe_setup_models(**self.kwargs(reader)))
        await asyncio.wait_for(entered.wait(),1)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        reader.assert_awaited_once()
