"""Exact edited-state save contracts on the native adapter and real temp SQLite."""
import importlib
import unittest
from unittest.mock import patch
import test_managed_scene_native_adapter as base
import test_managed_scene_ws as wrapper

Data=base.Data
mod=importlib.import_module(base.package.__name__+'.managed_scene_edited_draft')


class EditedSceneDraftTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        fixture=base.AdapterTest();fixture.addCleanup=self.addCleanup;fixture.setUp()
        self.fixture=fixture;self.adapter=fixture.adapter
        self.entity,self.anchor,self.conn=fixture.entity,fixture.anchor,fixture.conn
        self.live=fixture.live[self.entity]
        self.live.entity_id=self.entity
        self.live.attributes={'supported_color_modes':['brightness']}
        fixture.options['hass'].services=Data(has_service=lambda domain,verb:domain=='light' and verb in {'turn_on','turn_off'})

    async def prepare(self, desired=None):
        return await self.adapter.prepare_edited(self.conn,anchor=self.anchor,name='New draft',
            desired=desired if desired is not None else [{'entity':self.entity,'state':'on','brightness':128}])

    async def test_exact_edited_target_saved_as_new_scene_not_current_state(self):
        original=await self.adapter.prepare(self.conn,anchor=self.anchor,name='Original snapshot',selected=[self.entity])
        saved=await self.adapter.confirm(self.conn,anchor=self.anchor,receipt=original['receipt'],confirmed=True)
        review=await self.prepare();self.assertEqual(review['status'],'ready');self.assertEqual(len(review['digest']),64)
        self.assertEqual(review['rows'][0]['current'],{'state':'off'})
        self.assertEqual(review['rows'][0]['state'],{'state':'on','color_mode':'brightness','brightness':128})
        result=await self.adapter.confirm(self.conn,anchor=self.anchor,receipt=review['receipt'],confirmed=True,edited=True)
        self.assertEqual(result['status'],'stored_registration_pending');self.assertNotEqual(saved['sceneUid'],result['sceneUid'])
        records={row.uid:row for row in self.fixture.store.list()}
        self.assertEqual(records[saved['sceneUid']].targets['desk_reg']['state'],{'state':'off'})
        self.assertEqual(records[result['sceneUid']].targets['desk_reg']['state'],review['rows'][0]['state'])
        self.assertEqual(self.live.state,'off');self.assertEqual((await self.adapter.read_status(self.conn,anchor=self.anchor,receipt=review['receipt']))['status'],'stored_registration_pending')
        self.assertEqual((await self.adapter.confirm(self.conn,anchor=self.anchor,receipt=review['receipt'],confirmed=True,edited=True))['status'],'unavailable')
        self.assertEqual(len(self.fixture.store.list()),2)

    async def test_draft_rejects_bad_modes_unscoped_and_arbitrary_values(self):
        for row in [dict(entity=self.entity,state='on',brightness=True),dict(entity=self.entity,state='on',brightness=0),
                    dict(entity=self.entity,state='on',brightness=256),dict(entity=self.entity,state='off',brightness=128),
                    dict(entity=self.entity,state='on'),dict(entity='light.foreign',state='off'),
                    dict(entity=self.entity,state='on',service='light.turn_on')]:
            self.assertEqual((await self.prepare([row]))['status'],'refresh_required')
        self.live.attributes['supported_color_modes']=['rgb']
        self.assertEqual((await self.prepare())['status'],'refresh_required')
        self.live.attributes['supported_color_modes']=['onoff']
        self.assertEqual((await self.prepare([{'entity':self.entity,'state':'on'}]))['rows'][0]['state'],{'state':'on','color_mode':'onoff'})
        self.assertEqual(self.fixture.store.list(),())

    async def test_capture_receipt_is_not_edited_authority_and_capability_drift(self):
        capture=await self.adapter.prepare(self.conn,anchor=self.anchor,name='Snapshot',selected=[self.entity])
        self.assertEqual((await self.adapter.confirm(self.conn,anchor=self.anchor,receipt=capture['receipt'],confirmed=True,edited=True))['status'],'refresh_required')
        prepared=await self.prepare();self.live.attributes['supported_color_modes']=['rgb']
        self.assertEqual((await self.adapter.confirm(self.conn,anchor=self.anchor,receipt=prepared['receipt'],confirmed=True,edited=True))['status'],'refresh_required')
        self.live.attributes['supported_color_modes']=['brightness'];prepared=await self.prepare()
        self.fixture.scope_rev='new-revision'
        self.assertEqual((await self.adapter.confirm(self.conn,anchor=self.anchor,receipt=prepared['receipt'],confirmed=True,edited=True))['status'],'refresh_required')
        self.assertEqual(self.fixture.store.list(),())

    async def test_revoked_scope_false_confirmation_and_one_shot(self):
        prepared=await self.prepare()
        self.assertEqual((await self.adapter.confirm(self.conn,anchor=self.anchor,receipt=prepared['receipt'],confirmed=False,edited=True))['status'],'refresh_required')
        prepared=await self.prepare();self.fixture.actor.is_admin=False
        self.assertEqual((await self.adapter.confirm(self.conn,anchor=self.anchor,receipt=prepared['receipt'],confirmed=True,edited=True))['status'],'unavailable')
        self.assertEqual(self.fixture.store.list(),())


class EditedSceneRouteTests(unittest.IsolatedAsyncioTestCase):
    async def test_loaded_entry_only_create_and_publish_without_activation(self):
        fixture=wrapper.ManagedRoutesTest();fixture.addCleanup=self.addCleanup;fixture.setUp()
        leaf=fixture.fixture.live[fixture.fixture.entity];leaf.entity_id=fixture.fixture.entity;leaf.attributes={'supported_color_modes':['brightness']}
        fixture.hass.services=Data(has_service=lambda *_:True)
        ask={'name':'Draft','desired':[{'entity':leaf.entity_id,'state':'on','brightness':100}]}
        self.assertEqual((await fixture.send('edited_prepare',**ask))['status'],'unavailable')
        fixture.enroll();published=[]
        self.assertEqual((await fixture.send('edited_prepare',**ask))['status'],'unavailable')
        async def publish(hass,uid,zone):published.append((uid,zone));return True
        with patch.object(wrapper.native.scene_entry,'STAGING_READY',True),patch.object(wrapper.native,'EDITED_SCENE_SAVE_READY',True),patch.object(wrapper.native,'publish_stored_scene',publish):
            review=await fixture.send('edited_prepare',**ask);result=await fixture.send('edited_confirm',receipt=review['receipt'],confirmed=True)
            self.assertEqual(result['status'],'stored_registration_pending');self.assertEqual(published,[(result['sceneUid'],fixture.fixture.anchor)])
            self.assertEqual(len(fixture.fixture.store.list()),1);self.assertEqual(leaf.state,'off')
            self.assertEqual((await fixture.send('edited_confirm',receipt=review['receipt'],confirmed=True))['status'],'unavailable')
