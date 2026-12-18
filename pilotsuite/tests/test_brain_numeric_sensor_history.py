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

    def test_native_websocket_compressed_rows(self):
        rows=[{'s':'17.25','lu':31.2,'a':{'unit_of_measurement':'°C','secret':'discard'}},
              {'s':'unavailable','lc':33.0},
              {'s':'18.75','lu':34.1,'a':{'unit_of_measurement':'°C'}},
              {'s':'42','lu':35,'a':{'unit_of_measurement':'°C'},'entity_id':'sensor.foreign'},
              {'s':'40','lu':36,'a':{'unit_of_measurement':'°F'}},
              {'s':'39','lu':37,'attributes':{'unit_of_measurement':'°C'}}]
        self.assertEqual(numeric_history(rows,'sensor.test_temperature','°C',30,70),
                         [[31.2,17.25],[33.0,None],[34.1,18.75],[36,None],[37,None]])


class BrainHistoryRouteTests(unittest.IsolatedAsyncioTestCase):
    async def test_same_history_route_for_all_13_zones_never_reads_neighbour(self):
        fixtures=[]
        for i in range(13):
            kind,unit=(('temperature','°C'),('humidity','%'),('illuminance','lx'))[i%3]
            fixtures.append((f'{i+1:064x}',f'{i+100:064x}',f'sensor.fixture_{i}',kind,unit))
        zones=[{'key':zone,'devices':[{'entities':[{'key':member,'entity_id':entity,'device_class':kind,
                'reading':{'unit':unit}}]}]} for zone,member,entity,kind,unit in fixtures]
        units={row[2]:row[4] for row in fixtures}
        calls=[]
        async def inventory(_request):return 'current',{'zones':zones}
        async def history(ids,start,end):
            self.assertEqual(len(ids),1)
            entity=ids[0];calls.append(entity)
            return {'records':{entity:[{'entity_id':entity,'state':'21','last_updated':datetime.fromtimestamp(end,UTC).isoformat(),
                                       'attributes':{'unit_of_measurement':units[entity]}}]}}
        app=Application()
        app[SERVICE_KEY]=SimpleNamespace(client=SimpleNamespace(history=history))
        register_brain_galaxy(app,Path('.'),inventory,shared_assets=True, service_key=SERVICE_KEY)
        async with TestClient(TestServer(app)) as client:
            headers={'X-PilotSuite-Brain':'1'}
            for i,(zone,member,entity,_kind,unit) in enumerate(fixtures):
                url=f'/api/v1/brain/sensor-history?zone={zone}&member='
                response=await client.get(url+fixtures[(i+1)%13][1],headers=headers)
                self.assertEqual(await response.json(),{'status':'unavailable'})
                response=await client.get(url+member,headers=headers)
                result=await response.json()
                self.assertEqual(result['status'],'current')
                self.assertEqual(result['unit'],unit)
                self.assertEqual(result['points'][0][1],21)
                self.assertEqual(calls[-1],entity)
        self.assertEqual(calls,[row[2] for row in fixtures])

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
        register_brain_galaxy(app,Path('.'),inventory,shared_assets=True, service_key=SERVICE_KEY)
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
