from datetime import datetime, timezone
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from pilotsuite.habitus_light_evidence_file import AuthorizedLightScope, FILENAME, load_evidence


class FileEvidenceTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        self.file = self.directory / FILENAME
        self.scope = AuthorizedLightScope('binary_sensor.example','automation.presence','r1')
        self.now = datetime(2026,12,21,8,tzinfo=timezone.utc)
        self.payload = dict(schema=1,source='authorized_local_ha_recorder_and_trace',
            binding=vars(self.scope), recorded_at=self.now.isoformat(),zone_lights=['light.a'],
            rule_targets=[],group_members={},episodes=[dict(started=self.now.isoformat(),
                comparable_lights=['light.a'],actions=[['light.a','manual']],complete=True)])

    def save(self):
        self.file.write_text(json.dumps(self.payload))
        self.file.chmod(0o600)

    def test_exact_fresh_bound_report(self):
        self.save()
        output = load_evidence(self.directory,self.scope,now=self.now)
        self.assertEqual(output.episodes[0].actions,(('light.a','manual'),))
        self.assertIsNone(load_evidence(self.directory,AuthorizedLightScope('binary_sensor.example','automation.presence','r2'),now=self.now))
        self.payload['recorded_at']='2026-12-19T08:00:00Z'
        self.save()
        self.assertIsNone(load_evidence(self.directory,self.scope,now=self.now))

    def test_permissions_symlink_and_other_scope(self):
        self.save()
        self.file.chmod(0o644)
        self.assertIsNone(load_evidence(self.directory,self.scope,now=self.now))
        renamed = self.file.rename(self.directory/'target')
        renamed.chmod(0o600)
        self.file.symlink_to(renamed)
        self.assertIsNone(load_evidence(self.directory,self.scope,now=self.now))
        self.file.unlink()
        self.payload['episodes'][0]['actions']=[['light.foreign','manual']]
        self.save()
        self.assertIsNone(load_evidence(self.directory,self.scope,now=self.now))

    def test_source_must_be_explicit(self):
        self.payload['source']='fixture'
        self.save()
        self.assertIsNone(load_evidence(self.directory,self.scope,now=self.now))
