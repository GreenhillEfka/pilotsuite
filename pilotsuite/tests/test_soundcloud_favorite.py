import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from aiohttp.test_utils import TestClient, TestServer

SCRIPTS = str(Path(__file__).resolve().parents[2] / 'scripts')
sys.path.insert(0, SCRIPTS)
try:
    from serve_incident_demo import demo_app
finally:
    sys.path.remove(SCRIPTS)


class SoundCloudFavoriteTest(unittest.IsolatedAsyncioTestCase):
    async def read(self, case):
        with TemporaryDirectory() as root:
            async with TestClient(TestServer(demo_app(Path(root), 'operator', soundcloud=True,
                                                     favorite_case=case))) as client:
                url = '/incident-lab/chat/soundcloud'
                reply = await client.get(url)
                self.assertEqual(reply.status, 200)
                self.assertEqual(reply.headers['Cache-Control'], 'no-store')
                self.assertEqual((await client.post(url)).status, 405)
                self.assertNotIn('Welcher Favorit gilt hier?', await (await client.get('/incident-lab/chat/incidents')).text())
                return await reply.text()

    async def test_central_winner_reports_four_separate_fields(self):
        html = await self.read('central')
        for text in ('Welcher Favorit gilt hier?', 'Arbeitsbereich', 'Synthetische Favoritendaten',
                     '<dt>Raumwahl</dt><dd>Keine Favoritenwahl</dd>',
                     '<dt>Gespeicherter Raumwert</dt><dd>Keine Favoritenwahl</dd>',
                     '<dt>Zentralstandard</dt>', 'Zentralwahl: Fokus &amp; Ruhe', 'Zentralwert gespeichert: Abendmix',
                     '<dt>Wirksame Auswahl</dt><dd>Fokus &amp; Ruhe · Zentralwahl</dd>'):
            self.assertIn(text, html)

    async def test_existing_precedence(self):
        for case, expected in [('room', 'Lesemusik · Raumwahl'), ('saved-room', 'Lesemusik · Gespeicherter Raumwert'),
                               ('saved-central', 'Abendmix · Gespeicherter Zentralwert')]:
            with self.subTest(case=case):
                self.assertIn(f'<dt>Wirksame Auswahl</dt><dd>{expected}</dd>', await self.read(case))

    async def test_stale_first_token_does_not_fall_through(self):
        html = await self.read('stale')
        self.assertIn('<dt>Raumwahl</dt><dd>Veralteter Favorit</dd>', html)
        self.assertIn('Zentralwahl: Fokus &amp; Ruhe', html)
        self.assertIn('<dt>Wirksame Auswahl</dt><dd>Unbekannt · Raumwahl verweist auf einen veralteten Favoriten. Kein Fallback belegt.</dd>', html)

    async def test_missing_evidence_and_native_non_favorite_branch(self):
        for case, text in [('branch-unknown','Unbekannt · Favoritenzweig nicht belegt.'),
                           ('active','Kein Favorit · vorhandene Sonos-Quelle hat Vorrang.'),
                           ('guarded','Kein Favorit · Schutzbedingung verhindert den Start.'),
                           ('catalog-unknown','Unbekannt · aktueller Sonos-Katalog nicht belegt.'),
                           ('source-unknown','Unbekannt · Raumwahl nicht belegt.')]:
            with self.subTest(case=case):
                self.assertIn(f'<dt>Wirksame Auswahl</dt><dd>{text}</dd>', await self.read(case))

    async def test_no_fixture_no_private_or_synthetic_current_values(self):
        html = await self.read(None)
        self.assertIn('<dt>Wirksame Auswahl</dt><dd>Unbekannt · kein aktueller gebundener Nachweis.</dd>', html)
        self.assertNotIn('Fokus &amp; Ruhe', html)

    async def test_source_loss_withholds_lab_values(self):
        with TemporaryDirectory() as root:
            path = Path(root)
            async with TestClient(TestServer(demo_app(path, 'operator', soundcloud=True,
                                                     favorite_case='central'))) as client:
                url = '/incident-lab/chat/soundcloud'
                self.assertIn('Fokus &amp; Ruhe · Zentralwahl', await (await client.get(url)).text())
                (path / 'soundcloud-fixture-source.json').unlink()
                page = await (await client.get(url)).text()
                self.assertIn('Unbekannt · kein aktueller gebundener Nachweis.', page)
                self.assertNotIn('Fokus &amp; Ruhe', page)

    async def test_observer_does_not_get_operator_favorite(self):
        with TemporaryDirectory() as root:
            async with TestClient(TestServer(demo_app(Path(root), 'observer', soundcloud=True))) as client:
                reply = await client.get('/incident-lab/chat/soundcloud')
                self.assertNotIn('Welcher Favorit gilt hier?', await reply.text())
