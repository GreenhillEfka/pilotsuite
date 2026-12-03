"""Boundary tests on a real loopback listener; the browser journey sends no writes."""
from hashlib import sha256
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase

from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings
SCRIPTS = str(Path(__file__).resolve().parents[2] / 'scripts')
sys.path.insert(0, SCRIPTS)
try:
    from operator_inventory import prepare_inventory
    from operator_room_evidence import prepare_rooms
    from serve_incident_demo import demo_app
finally:
    sys.path.remove(SCRIPTS)

PREFIX = '/api/hassio_ingress/lab-boundary'
INSPECTOR = '/inspector/soundcloud'
WINDOWS = ('0000000000000000000000000000006f', '00000000000000000000000000000137',
           '000000000000000000000000000000d3')


class OperatorIngressTest(IsolatedAsyncioTestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))

    async def test_inspector_requires_an_explicit_admitted_window(self):
        inventory = await prepare_inventory(self.root)
        app = demo_app(self.root, 'operator', soundcloud=True, inventory=inventory, prefix=PREFIX,
                       soundcloud_inspector=True)
        async with TestClient(TestServer(app)) as client:
            route = PREFIX + INSPECTOR
            target = f'{route}?window={WINDOWS[0]}'
            response = await client.get(target)
            self.assertEqual(response.status, 200)
            self.assertEqual(response.headers['Cache-Control'], 'no-store')
            self.assertIn('Geprüfte Bindung des Laborlaufs', await response.text())
            self.assertNotIn(INSPECTOR, await (await client.get(PREFIX + '/chat/soundcloud')).text())
            denied_paths = (route, route + '/', route + '/other', route + '?window=',
                            route + '?window=' + '0' * 32, target + f'&window={WINDOWS[1]}',
                            target + f'&window={WINDOWS[0]}', target + '&zone=foreign',
                            target + '&revision=0', target + '&verify=1')
            for path in denied_paths:
                with self.subTest(path=path):
                    denial = await client.get(path)
                    self.assertEqual(denial.status, 404)
                    self.assertNotIn('Fundstelle:', await denial.text())
            self.assertEqual((await client.get(target, headers={'Sec-Fetch-Site': 'cross-site'})).status, 404)
            self.assertEqual((await client.get(target, headers={'Host': 'example.invalid'})).status, 404)
            self.assertEqual((await client.post(target)).status, 405)
            for path in ('/chat', '/api/v1/chat/brain', '/api/v1/chat/models', '/assets/organization.js'):
                self.assertEqual((await client.get(PREFIX + path)).status, 404)

    async def test_inspector_withholds_the_bound_run_when_the_capture_no_longer_matches(self):
        inventory = await prepare_inventory(self.root)
        app = demo_app(self.root, 'operator', soundcloud=True, inventory=inventory, prefix=PREFIX,
                       soundcloud_inspector=True)
        source = self.root / 'soundcloud-fixture-source.json'
        approved = source.read_bytes()
        async with TestClient(TestServer(app)) as client:
            target = f'{PREFIX}{INSPECTOR}?window={WINDOWS[0]}'
            styx = f'{PREFIX}/chat/incidents?window={WINDOWS[0]}'
            reply = await (await client.get(f'{PREFIX}/api/v1/chat/incidents/{WINDOWS[0]}')).json()
            canonical = reply['events'][-1]['href']
            before = await (await client.get(canonical)).read()
            self.assertEqual((await client.get(target)).status, 200)
            source.unlink()
            for content in (None, b'invalid capture'):
                if content is not None:
                    source.write_bytes(content)
                denial = await client.get(target)
                self.assertEqual(denial.status, 404)
                self.assertNotIn('Fundstelle:', await denial.text())
                body = await (await client.get(styx)).text()
                self.assertIn('Letzter bekannter Stand, nicht aktuell bestätigt', body)
                self.assertNotIn('SoundCloud-Lauf im Inspektor öffnen', body)
                self.assertEqual(await (await client.get(canonical)).read(), before)
            source.write_bytes(approved)
            self.assertEqual((await client.get(target)).status, 200)
            self.assertIn('SoundCloud-Lauf im Inspektor öffnen', await (await client.get(styx)).text())

    async def test_inspector_opt_in_preserves_canonical_bodies_and_route_inventory(self):
        for role in ('operator', 'observer'):
            with self.assertRaisesRegex(ValueError, 'isolated operator inventory'):
                demo_app(self.root, role, soundcloud=True, soundcloud_inspector=True)

        for prefix in ('/api/hassio_ingress/synthetic-a', '/different-synthetic-prefix'):
            profiles = []
            for enabled in (False, True):
                with TemporaryDirectory(dir=self.root) as path:
                    root = Path(path)
                    app = demo_app(root, 'operator', soundcloud=True, inventory=await prepare_inventory(root),
                                   prefix=prefix, soundcloud_inspector=enabled)
                    routes = {(route.method, route.resource.canonical) for route in app.router.routes()}
                    async with TestClient(TestServer(app)) as client:
                        canonical = {}
                        for window in WINDOWS:
                            page = await client.get(f'{prefix}{INSPECTOR}?window={window}')
                            self.assertEqual(page.status, 200 if enabled else 404)
                            url = f'{prefix}/api/v1/chat/incidents/{window}'
                            reply = await client.get(url)
                            self.assertEqual(reply.status, 200)
                            canonical[url] = await reply.read()
                            for event in (await reply.json())['events']:
                                response = await client.get(event['href'])
                                self.assertEqual(response.status, 200)
                                canonical[event['href']] = await response.read()
                        self.assertEqual(len(canonical), 14)
                        profiles.append((routes, canonical))
            (old_routes, old_bodies), (new_routes, new_bodies) = profiles
            self.assertEqual(new_routes - old_routes, {(verb, prefix + INSPECTOR) for verb in ('GET', 'HEAD')})
            self.assertEqual(old_routes - new_routes, set())
            self.assertEqual(old_bodies, new_bodies)

    async def test_opt_in_room_evidence_keeps_the_same_read_only_entrance(self):
        inventory = await prepare_inventory(self.root)
        rooms = await prepare_rooms(self.root / 'rooms')
        with self.assertRaises(ValueError):
            demo_app(self.root, 'operator', soundcloud=True, room_evidence=rooms)
        app = demo_app(self.root, 'operator', soundcloud=True, inventory=inventory, prefix=PREFIX,
                       room_evidence=rooms)
        async with TestClient(TestServer(app)) as client:
            self.assertIn('chat/room-evidence', await (await client.get(PREFIX + '/inventory-preview')).text())
            index = PREFIX + '/chat/room-evidence'
            cases = (
                ('kitchen-manual', 'Handvorrang', 'kit-manual-trace', 'fixture-vacancy-r2', 'kueche'),
                ('kitchen-gap', 'Die Ursache bleibt offen.', 'kit-recorder-report', None, 'kueche'),
                ('bath-fan', 'regulären Nachlauf', 'fan-normal-trace', 'fixture-fan-r1', 'bad'),
            )
            for path, explanation, ref, revision, area in cases:
                with self.subTest(path=path):
                    response = await client.get(f'{index}/{path}')
                    self.assertEqual(response.status, 200)
                    body = await response.text()
                    for fragment in (explanation, ref, area):
                        self.assertIn(fragment, body)
                    if revision:
                        self.assertIn(revision, body)
                    else:
                        self.assertNotIn('fixture-vacancy-r2', body)
                        self.assertNotIn('kit-manual-trace', body)
            for path in (index + '/foreign', index + '/bath-fan?area=kueche',
                         index + '?case=kitchen-gap', PREFIX + '/chat', PREFIX + '/api/v1/chat/models',
                         PREFIX + '/api/v1/chat/brain'):
                self.assertEqual((await client.get(path)).status, 404, path)
            self.assertEqual((await client.get(index, headers={'Sec-Fetch-Site': 'cross-site'})).status, 404)
            self.assertEqual((await client.post(PREFIX + '/api/v1/chat', json={})).status, 405)

    async def test_combined_operator_profile_keeps_the_foundation_brief_outside_its_allowlist(self):
        inventory = await prepare_inventory(self.root)
        zone = sorted(inventory[1])[0]
        rooms = await prepare_rooms(self.root / 'rooms')
        app = demo_app(self.root, 'operator', soundcloud=True, inventory=inventory, prefix=PREFIX,
                       room_evidence=rooms, soundcloud_inspector=True)
        async with TestClient(TestServer(app)) as client:
            route = f'{PREFIX}/api/v1/zones/{zone}'
            self.assertEqual((await client.get(route + '/structure')).status, 200)
            self.assertEqual((await client.get(route)).status, 404)
            self.assertEqual((await client.get(route + '/zone-evidence?zone_revision=1')).status, 404)
            self.assertEqual((await client.get(f'{PREFIX}{INSPECTOR}?window={WINDOWS[0]}')).status, 200)
            self.assertEqual((await client.get(PREFIX + '/chat/room-evidence/bath-fan')).status, 200)
            for method, status in (('GET', 404), ('HEAD', 404), ('POST', 405), ('PATCH', 405)):
                with self.subTest(method=method):
                    response = await client.request(method, route + '/daily-brief')
                    self.assertEqual(response.status, status)

    async def test_zone_start_summarizes_the_latest_admitted_soundcloud_event(self):
        inventory = await prepare_inventory(self.root)
        app = demo_app(self.root, 'operator', soundcloud=True, inventory=inventory, prefix=PREFIX)
        async with TestClient(TestServer(app)) as client:
            path = PREFIX + '/'
            fresh = await client.get(path)
            html = await fresh.text()
            self.assertIn('id="ps-latest-incident"', html)
            self.assertEqual(fresh.headers['Cache-Control'], 'no-store')
            section = html.split('id="ps-latest-incident"', 1)[1].split('</section>', 1)[0]
            window = '000000000000000000000000000000d3'
            reply = await (await client.get(PREFIX + '/api/v1/chat/incidents/' + window)).json()
            self.assertIn(reply['last_observation_at'], section)
            self.assertIn('Quelle verfügbar', section)
            self.assertIn('keine Player-Rückmeldung', section)
            self.assertIn('Eigenständiger synthetischer Fall', section)
            self.assertIn(f'href="chat/soundcloud?window={window}"', section)
            (self.root / 'soundcloud-fixture-source.json').unlink()
            stale = (await (await client.get(path)).text()).split('id="ps-latest-incident"', 1)[1].split('</section>', 1)[0]
            self.assertIn(reply['last_observation_at'], stale)
            self.assertIn('Letzter bekannter Stand, nicht aktuell bestätigt', stale)
            self.assertIn(f'href="chat/soundcloud?window={window}"', stale)

    async def test_only_the_opted_in_operator_fixture_can_open_the_preview(self):
        inventory = await prepare_inventory(self.root)
        with self.assertRaisesRegex(ValueError, 'isolated SoundCloud operator lab'):
            demo_app(self.root, 'observer', soundcloud=True, inventory=inventory)
        with self.assertRaisesRegex(ValueError, 'complete, read-only'):
            projection, zones = inventory
            altered = projection | {'preview': projection['preview'] | {'coverage': {'status': 'incomplete'}}}
            demo_app(self.root, 'operator', soundcloud=True, inventory=(altered, zones))
        app = demo_app(self.root, 'operator', soundcloud=True, inventory=inventory, prefix=PREFIX)
        async with TestClient(TestServer(app)) as client:
            catalog = self.root / 'selections.sqlite3'
            before = sha256(catalog.read_bytes()).hexdigest()
            page = await client.get(PREFIX + '/', allow_redirects=False)
            self.assertEqual(page.status, 200)
            self.assertIn('href="inventory-preview"', await page.text())
            leaf = PREFIX + '/inventory-preview'
            response = await client.get(leaf)
            self.assertEqual(response.status, 200)
            self.assertIn('Nicht zugeordnet', await response.text())
            self.assertEqual((await client.head(leaf)).status, 200)
            zid = next(iter(inventory[1]))
            structure = f'{PREFIX}/api/v1/zones/{zid}/structure'
            self.assertEqual((await client.get(structure)).status, 200)
            for denied in ('/inventory-preview', leaf + '?manifest=override', structure + '?verify=1',
                           PREFIX + '/api/v1/chat/models', PREFIX + '/api/v1/chat/brain', PREFIX + '/chat',
                           PREFIX + '/api/v1/zones/unknown/structure', PREFIX + '/chat/room-evidence'):
                with self.subTest(denied=denied):
                    self.assertEqual((await client.get(denied)).status, 404)
            for method, suffix in (('POST', '/api/v1/refresh'), ('PATCH', f'/api/v1/zones/{zid}'),
                                   ('PUT', '/inventory-preview'), ('DELETE', '/inventory-preview')):
                with self.subTest(method=method):
                    self.assertEqual((await client.request(method, PREFIX + suffix, json={})).status, 405)
            self.assertEqual((await client.get(leaf, headers={'Sec-Fetch-Site': 'cross-site'})).status, 404)
            self.assertEqual((await client.get(leaf, headers={'Host': 'example.invalid'})).status, 404)
            self.assertEqual(sha256(catalog.read_bytes()).hexdigest(), before)

    async def test_default_workspace_is_reachable_without_lab_routes(self):
        for chat in (False, True):
            with self.subTest(chat=chat), TemporaryDirectory(dir=self.root) as directory:
                root = Path(directory)
                settings = Settings(root, root / 'no-options.json', chat_enabled=chat, supervisor_token='',
                                    ingress_allowed_peers=('127.0.0.1',), ollama_cloud_key='', ollama_port=1)
                async with TestClient(TestServer(create_app(settings))) as client:
                    response = await client.get('/')
                    self.assertEqual(response.status, 200)
                    html = await response.text()
                    self.assertNotIn('data-ps-operator-preview', html)
                    self.assertNotIn('inventory-preview', html)
                    self.assertNotIn('ps-latest-incident', html)
                    self.assertEqual('Hauschat öffnen' in html, chat)
                    for path in ('/inventory-preview', '/chat/soundcloud', '/chat/incidents', '/chat/room-evidence', INSPECTOR):
                        self.assertEqual((await client.get(path)).status, 404)
