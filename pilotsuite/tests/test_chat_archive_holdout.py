"""Fixed synthetic German questions at the product archive lookup boundary."""
import tempfile
import unittest
from pathlib import Path

from pilotsuite.core.context import ContextStore
from pilotsuite.core.selections import SelectionStore
from pilotsuite.core.zones import ZoneStore


SNAPSHOT = '2026-11-22'


def excerpt(area, topic, keyword, text, line):
    return dict(area_id=area, topic=topic, keywords=[keyword], kind='rule', text=text,
                date='2026-11-20', source=dict(note='holdout.md', line=line,
                                               ordinals=[line], snapshot=SNAPSHOT))


DUSCHE = excerpt('bad', 'Duschschutz', 'duschschutz',
                 'Bei Dampf wird die Nachlaufzeit verlängert.', 3)
WC = excerpt('wc', 'Duschschutz', 'sicherheitslauf',
             'Der Sicherheitslauf hat eine eigene Prüffrist.', 4)
HAND = excerpt('kueche', 'Handvorrang', 'handvorrang',
               'Der Handschalter hat Vorrang vor dem Zeitprogramm.', 5)
LICHT = excerpt('kueche', 'Herdlicht', 'herdlicht',
                'Die Arbeitsleuchte folgt dem Zeitprogramm.', 6)


class ArchiveHoldoutTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        selections = SelectionStore(Path(tmp))
        await selections.initialize()
        self.zones = ZoneStore(selections)
        self.store = ContextStore(selections)
        self.definitions = {
            'bad': dict(name='Bad', area_ids=['bad', 'wc'], extra_entity_ids=[], enabled=True, profile='observe'),
            'kueche': dict(name='Küche', area_ids=['kueche'], extra_entity_ids=[], enabled=True, profile='observe'),
        }
        self.saved = {}
        for key, rows in (('bad', [DUSCHE, WC]), ('kueche', [HAND, LICHT])):
            zone = self.saved[key] = await self.zones.save(self.definitions[key])
            await self.store.replace_chat_archive(zone['zone_id'], zone['revision'], rows)

    async def lookup(self, zone, area, question, snapshot=SNAPSHOT):
        return await self.store.chat_archive_lookup((self.saved[zone]['zone_id'], area, snapshot), question)

    async def test_fixed_questions_and_document_boundaries(self):
        cases = (
            ('B1-stichwort', 'bad', 'bad', 'Was steht zum Duschschutz im Archiv?', 'supported', [DUSCHE]),
            ('B2-volltext', 'bad', 'bad', 'Wie lange ist die Nachlaufzeit bei Dampf?', 'supported', [DUSCHE]),
            ('K1-stichwort', 'kueche', 'kueche', 'Welche Regel gilt beim Handvorrang?', 'supported', [HAND]),
            ('K2-volltext', 'kueche', 'kueche', 'Hat der Handschalter Vorrang?', 'supported', [HAND]),
            ('K3-gleichstand', 'kueche', 'kueche', 'Was steht zum Zeitprogramm?', 'no_evidence', []),
            ('G1-anderer-teilraum', 'bad', 'bad', 'Wie lange dauert der Sicherheitslauf?', 'no_evidence', []),
            ('G2-fremder-teilraum', 'bad', 'kueche', 'Hat der Handschalter Vorrang?', 'unknown_scope', []),
            ('G3-kein-auszug', 'kueche', 'kueche', 'Gibt es etwas zum Gefrierschrank?', 'no_evidence', []),
            ('G4-nur-hilfsverb', 'bad', 'bad', 'Wird das Fenster automatisch geöffnet?', 'no_evidence', []),
            ('L1-kein-wortanker', 'bad', 'bad', 'Lüftet es nach dem Brausen länger?', 'no_evidence', []),
        )
        for label, zone, area, question, status, evidence in cases:
            with self.subTest(label=label):
                self.assertEqual(await self.lookup(zone, area, question), (status, evidence))

    async def test_wrong_snapshot_and_superseded_zone_revision(self):
        question = 'Was steht zum Duschschutz im Archiv?'
        self.assertEqual(await self.lookup('bad', 'bad', question, '2026-11-21'), ('no_evidence', []))
        self.assertEqual(await self.lookup('bad', 'bad', question), ('supported', [DUSCHE]))
        zone = self.saved['bad']
        updated = await self.zones.save({**self.definitions['bad'], 'name': 'Bad neu'},
                                       zone['zone_id'], zone['revision'])
        self.assertNotEqual(updated['revision'], zone['revision'])
        self.assertEqual(await self.lookup('bad', 'bad', question), ('no_evidence', []))
        self.assertEqual(await self.lookup('kueche', 'kueche', 'Was gilt beim Handvorrang?'),
                         ('supported', [HAND]))
