from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
import asyncio
from aiohttp import web
from aiohttp.test_utils import TestClient,TestServer

from pilotsuite.core.context import ContextStore
from pilotsuite.core.selections import SelectionStore
from pilotsuite.core.zone_structure import KEY
from pilotsuite.core.zones import ZoneStore
from pilotsuite.native_adoption import register_native_adoption

class NativeAdoptionTest(IsolatedAsyncioTestCase):
    async def test_preview_stale_and_confirm_only_local_profile(self):
        with TemporaryDirectory() as d:
            selections = SelectionStore(Path(d))
            await selections.initialize()
            zones, context = ZoneStore(selections), ContextStore(selections)
            service = SimpleNamespace(zones=zones,_projection_lock=asyncio.Lock(),
                                      settings=SimpleNamespace(ha_lab_inventory_sha256=''))
            anchor = 'binary_sensor.fixture'
            row = dict(anchor_id=anchor,status='open',reason='saved_zone_label_not_confirmed',
                       native_anchor_valid=True,name='Fixture',area_id='zone_area',covered_area_ids=['zone_area'],
                       area_labels=[dict(status='confirmed',label_id='zone_label')],
                       physical_inventory={'status':'current'})
            snapshot = {'labels':[{'label_id':'zone_label','name':'Fixture native'}]}
            catalog = [dict(entity_id=anchor,platform='template',unique_id='fixture',
                            in_registry=True,disabled=False,labels=['zone_label','habitus_zone'],
                            device_class='occupancy')]
            async def profiles(_):
                saved = [(z,(await context.get(z['zone_id']))[KEY]) for z in await zones.list()]
                return saved,{}
            async def inventory(*_,**kw):
                return 'current',{'items':[row],'native_objects_status':'current'},(snapshot,catalog)
            app=web.Application()
            register_native_adoption(app,service,inventory,profiles)
            async with TestClient(TestServer(app)) as client:
                url='/api/v1/habitus-native-profile'; headers={'X-PilotSuite-Intent':'native-profile'}
                self.assertEqual((await client.post(url,json={'anchor':anchor})).status,403)
                preview = await (await client.post(url,json={'anchor':anchor},headers=headers)).json()
                self.assertEqual(preview['status'],'review')
                self.assertFalse(await zones.list())
                row['name']='Changed'
                request={'anchor':anchor,'review':preview['review']}
                self.assertEqual((await client.post(url,json=request,headers=headers)).status,409)
                row['name']='Fixture'
                response=await client.post(url,json=request,headers=headers)
                self.assertEqual(response.status,201)
                result=await response.json()
                self.assertFalse(result['learning'])
                self.assertFalse(result['home_changes'])
                actual=await context.get(result['zone_id'])
                self.assertFalse(actual['learning'])
                self.assertEqual(list(actual[KEY]['members']),[anchor])
                self.assertEqual((await client.post(url,json=request,headers=headers)).status,409)
