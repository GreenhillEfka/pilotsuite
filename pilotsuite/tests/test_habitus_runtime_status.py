"""Production status route over real local profile projection; HA data synthetic."""
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock
from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings


class RuntimeStatusTests(IsolatedAsyncioTestCase):
    async def test_real_projection_distinguishes_learning_and_recorder_source(self):
        temp = TemporaryDirectory(); self.addCleanup(temp.cleanup)
        folder = Path(temp.name)
        app = create_app(Settings(folder, folder/'options.json', canonical_build=True,
                                  golden_zone_area_ids=('demo',), supervisor_token='', ingress_allowed_peers=('127.0.0.1',)))
        service = app[SERVICE_KEY]
        service.start = AsyncMock()
        service.stop = AsyncMock()
        await service.selections.initialize()
        client = TestClient(TestServer(app)); await client.start_server(); self.addAsyncCleanup(client.close)
        async def status(expected):
            response = await client.get('/api/v1/status')
            self.assertEqual(response.status, 200)
            self.assertEqual(response.headers['Cache-Control'], 'no-store')
            habitus = (await response.json())['habitus']
            self.assertIs(habitus['recorder_review_configured'], False)
            self.assertEqual(habitus['learning_runtime']['status'], expected)
            return habitus['learning_runtime']['profiles']
        self.assertIsNone(await status('disconnected'))
        service._connected = service._stream_connected = True
        service._last_refresh_at = datetime.now(UTC).isoformat()
        self.assertIsNone(await status('not_projected'))
        anchor = 'binary_sensor.fixture_motion'
        await service.world.replace({'areas':[{'area_id':'demo','name':'Test'}], 'devices':[], 'labels':[],
            'entities':[{'entity_id':anchor,'area_id':'demo','platform':'demo','unique_id':'fixture'}],
            'states':[{'entity_id':anchor,'state':'off','attributes':{'device_class':'motion'}}]})
        await service._derive()
        self.assertEqual(await status('not_enabled'), {'total':1,'enabled':1,'learning_enabled':0,'with_source':0,'partial_source':0})
        rev=(await service.selections.get('demo'))['revision']
        await service.context.configure('demo',rev,{'presence':[anchor]},True)
        await service._derive()
        self.assertEqual((await status('no_source'))['learning_enabled'],1)
        rev=(await service.selections.get('demo'))['revision']
        await service.selections.patch('demo',rev,{anchor:'relevant'})
        await service._derive()
        self.assertEqual((await status('collecting'))['with_source'],1)
        # Reading the status never asks the HA client for data or runs maintenance.
        service.client.snapshot = AsyncMock(side_effect=AssertionError('unexpected HA read'))
        service.context.maintain = AsyncMock(side_effect=AssertionError('unexpected upkeep'))
        service._stream_connected = False
        self.assertEqual((await status('disconnected'))['with_source'],1)
        self.assertEqual((await client.get('/api/v1/habitus-light-review')).status,503)
        service.client.snapshot.assert_not_awaited(); service.context.maintain.assert_not_awaited()
