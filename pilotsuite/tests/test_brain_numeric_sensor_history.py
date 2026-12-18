from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
import unittest
from aiohttp.web import Application
from aiohttp.test_utils import TestClient,TestServer
from pilotsuite.app import SERVICE_KEY
from pilotsuite.brain_galaxy_api import numeric_history,register_brain_galaxy


class BrainHistoryTests(unittest.TestCase):
    def row(self, timestamp, value, unit='°C', entity='sensor.test_temperature'):
        return {'entity_id':entity,'last_updated':datetime.fromtimestamp(timestamp,UTC).isoformat(),
                'state':value,'attributes':{'unit_of_measurement':unit,'data':'discard'},'context':{'id':'private'}}

    def test_exact_sorted_values_and_explicit_gaps(self):
        rows=[self.row(40,'21.4'),self.row(50,'unknown'),self.row(60,'70','°F'),
              self.row(30,'20'),self.row(20,'100',entity='sensor.other'),self.row(80,'21.5')]
        self.assertEqual(numeric_history(rows,'sensor.test_temperature','°C',30,70),
                         [[30,20.0],[40,21.4],[50,None],[60,None]])

    def test_scope_and_conflicting_duplicate(self):
        conflicting=[self.row(40,'21.4'),self.row(40,'22.4'),self.row(40,'21.4')]
        self.assertEqual(numeric_history(conflicting,'sensor.test_temperature','°C',0,100),[[40,None]])
        self.assertIsNone(numeric_history(conflicting*1500,'sensor.test_temperature','°C',0,100))


class BrainHistoryRouteTests(unittest.IsolatedAsyncioTestCase):
    async def test_only_admitted_numeric_member_is_queried_and_revocation_hides_points(self):
        zone, member = 'a'*64, 'b'*64
        sensor='sensor.test_temperature'
        chosen={'key':member,'entity_id':sensor,'device_class':'temperature','reading':{'unit':'°C'}}
        authorised=True
        calls=[]
        async def inventory(_request):
            return 'current',{'zones':[{'key':zone,'devices':[{'entities':[chosen] if authorised else []}]}]}
        async def history(ids,start,end):
            nonlocal authorised
            calls.append((ids,end-start))
            authorised=False
            return {'records':{sensor:[{'entity_id':sensor,'state':'20','last_updated':datetime.fromtimestamp(end,UTC).isoformat(),
                'attributes':{'unit_of_measurement':'°C'}}]}}
        app=Application()
        app[SERVICE_KEY]=SimpleNamespace(client=SimpleNamespace(history=history))
        register_brain_galaxy(app,Path('.'),inventory,shared_assets=True)
        url=f'/api/v1/brain/sensor-history?zone={zone}&member='
        async with TestClient(TestServer(app)) as client:
            response=await client.get(url+member)
            self.assertEqual(response.status,403)
            h={'X-PilotSuite-Brain':'1'}
            response=await client.get(url+'c'*64,headers=h)
            self.assertEqual(await response.json(),{'status':'unavailable'})
            self.assertFalse(calls)
            response=await client.get(url+member,headers=h)
            self.assertEqual(await response.json(),{'status':'unavailable'})
            self.assertEqual(calls,[([sensor],86400)])
