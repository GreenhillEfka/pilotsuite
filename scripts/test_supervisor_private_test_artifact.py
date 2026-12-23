"""Offline-only source artifact tests: no Docker/HA/Supervisor/real options."""
import json
from hashlib import sha256
from pathlib import Path
import tempfile
import subprocess
import unittest
from unittest.mock import patch
from build_supervisor_private_test_artifact import generate,ROOT,FILES,OPTION,CONFIRM
import supervisor_private_fixture_start as start

SOURCE='322d4682dcf1e000b4f47fa4de188868826b1af0'
OLDER_SOURCE='1e35356d9ca8267bbc9f22d7d5db9c7543e69d44'
RUN='a'*32


class Artifact(unittest.TestCase):
    def test_exact_bytes_and_no_product_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp);(p/'a').mkdir(mode=0o700);(p/'b').mkdir(mode=0o700)
            a=generate(SOURCE,RUN,p/'a'/'ps_pair_fixture');b=generate(SOURCE,RUN,p/'b'/'ps_pair_fixture')
            members=lambda root:{str(f.relative_to(root)):f.read_bytes() for f in root.rglob('*') if f.is_file()}
            first,second=members(a),members(b);self.assertEqual(first,second)
            receipt=json.loads(first.pop('fixture-receipt.json'))
            self.assertEqual(receipt['members'],{k:sha256(v).hexdigest() for k,v in sorted(first.items())})
            self.assertEqual(set(first),set(FILES)|{'config.yaml','Dockerfile','fixture.json','fixture_start.py'})
            self.assertFalse(receipt['supervisor_proof']);self.assertFalse(receipt['human_authority_proof'])
            manifest=json.loads(first['config.yaml']);self.assertEqual(manifest['slug'],'ps_pair_fixture')
            self.assertEqual(manifest['options'],{OPTION:'',CONFIRM:''})
            self.assertEqual(manifest['schema'],{OPTION:'str',CONFIRM:'str'})
            for key in ('homeassistant_api','hassio_api','auth_api','ingress','host_network'):self.assertIs(manifest[key],False)
            self.assertEqual(manifest['map'],[]);self.assertNotIn('ports',manifest)
            self.assertTrue(start.descriptor_valid(json.loads(first['fixture.json'])))
            self.assertIn(b'PUBLISHER_READY=False',first['pilotsuite/stable_presentation_publisher.py'])
            self.assertNotIn('pilotsuite/app.py',first);self.assertNotIn('run.sh',first)
            expected_hook=subprocess.check_output(['git','-C',str(ROOT),'show',SOURCE+':scripts/supervisor_private_fixture_start.py'])
            self.assertEqual(first['fixture_start.py'],expected_hook)
            compile(first['fixture_start.py'],'fixture_start.py','exec')
            with self.assertRaises(ValueError):generate(SOURCE,RUN,a)
            self.assertEqual(members(a),members(b))
    def test_exact_destination_and_source_guards(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)
            for commit,run,dest in [('HEAD',RUN,p/'ps_pair_fixture'),(SOURCE,'bad',p/'ps_pair_fixture'),(SOURCE,RUN,p/'pilotsuite'),(SOURCE,RUN,ROOT/'ps_pair_fixture')]:
                with self.assertRaises(ValueError):generate(commit,run,dest)
            with self.assertRaisesRegex(ValueError,'lacks fixture hook'):
                generate(OLDER_SOURCE,RUN,p/'ps_pair_fixture')
            self.assertFalse((p/'ps_pair_fixture').exists())
    def test_ordinary_source_cannot_run_or_read_options(self):
        with patch.object(start,'read_object',side_effect=AssertionError('unexpected options read')):
            with self.assertRaises(ValueError):start.main()
        self.assertEqual(start.public_fields_only({OPTION:'',CONFIRM:''}),'blank')
        self.assertEqual(start.public_fields_only({OPTION:'',CONFIRM:'','unrelated':'DO NOT LOG'}),'invalid')
        self.assertEqual(start.public_fields_only({OPTION:'test',CONFIRM:'a'*64}),'candidate')
        self.assertEqual(start.public_fields_only({OPTION:'test',CONFIRM:'bad'}),'invalid')
    def test_duplicate_or_symlink_input_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp);f=p/'options.json';f.write_text('{"x":"SECRET_SENTINEL","x":"duplicate"}')
            with self.assertRaises(ValueError):start.read_object(f,4096)
            symlink=p/'linked';symlink.symlink_to(f)
            with self.assertRaises(OSError):start.read_object(symlink,4096)


if __name__=='__main__':unittest.main()
