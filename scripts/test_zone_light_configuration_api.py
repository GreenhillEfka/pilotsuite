"""Loopback product GET replay, no browser or household source."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from urllib.error import HTTPError
from urllib.request import urlopen


class LightConfigurationAPI(unittest.TestCase):
    def test_scoped_native_values_and_evidence_gaps(self):
        fixture = Path(__file__).with_name('zone_light_configuration_api_fixture.py')
        with tempfile.TemporaryDirectory() as data:
            with subprocess.Popen([sys.executable, str(fixture), data], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, text=True) as server:
                stdin, stdout = server.stdin, server.stdout
                assert stdin is not None and stdout is not None

                def control(command):
                    stdin.write(command + '\n')
                    stdin.flush()
                    return stdout.readline()

                try:
                    startup = json.loads(stdout.readline())
                    request = startup['url'] + 'api/v1/habitus-inventory'
                    with urlopen(request, timeout=12) as result:
                        self.assertEqual(result.status, 200)
                        self.assertIn('no-store', result.headers['Cache-Control'])
                        items = {z['anchor_id']: z for z in json.load(result)['items']}
                    self.assertEqual(len(items), 13)
                    configs = {i: items[f'binary_sensor.anchor_{i}'].get('light_configuration') for i in range(1, 14)}
                    self.assertIsNotNone(configs[1], 'native zone must include its light configuration')
                    first, = configs[1]['entries']
                    self.assertEqual((first['state'], first['value'], first['unit'], first['source']),
                                     ('current', '0.00', 'lx', 'native_automation_branch'))
                    self.assertEqual(first['scope'], 'shared')
                    self.assertEqual(first['affected_zones'], ['Zone 1', 'Zone 2', 'Zone 9'])
                    self.assertEqual({(e['value'], e['unit']) for e in configs[2]['entries']}, {('0.00', 'lx'), ('45.0', '%')})
                    fixed, = configs[3]['entries']
                    self.assertEqual((fixed['state'], fixed['value'], fixed['unit']), ('fixed', '40', 'lx'))
                    self.assertNotIn('helper', fixed)
                    for i, state in ((5, 'unavailable'), (6, 'ambiguous_helper'), (8, 'unproven'), (13, 'unit_unconfirmed')):
                        with self.subTest(zone=i):
                            entry, = configs[i]['entries']
                            self.assertEqual(entry['state'], state)
                            self.assertNotIn('value', entry)
                    self.assertEqual(configs[7], {'state': 'unproven', 'entries': [], 'rules': []})
                    reviewed, = configs[9]['entries']
                    self.assertEqual((reviewed['state'], reviewed['source'], reviewed['branch']),
                                     ('current', 'reviewed_blueprint_input', '/use_blueprint/input/brightness_ref'))
                    self.assertNotIn('helper_registry_id', reviewed)
                    self.assertEqual(configs[10]['entries'], [])
                    self.assertEqual(configs[10]['rules'][0]['state'], 'revision_changed')
                    self.assertEqual(configs[11]['state'], 'unavailable')
                    self.assertEqual(configs[12]['state'], 'ambiguous_zone')
                    expected = sorted(f'automation.rule_{i}' for i in range(1, 14) if i not in (7, 12))
                    self.assertEqual(json.loads(control('ledger'))['calls'], expected)
                    self.assertEqual(control('offline').strip(), 'offline')
                    with self.assertRaises(HTTPError) as failed:
                        urlopen(request, timeout=12)
                    with failed.exception as response:
                        self.assertEqual(response.code, 503)
                        self.assertEqual(json.load(response)['items'], [])
                    self.assertEqual(json.loads(control('ledger'))['calls'], expected)
                    self.assertEqual(control('online').strip(), 'online')
                    with urlopen(request, timeout=12) as result:
                        recovered = {z['anchor_id']: z for z in json.load(result)['items']}
                    self.assertEqual(recovered['binary_sensor.anchor_9']['light_configuration'], configs[9])
                    ledger = json.loads(control('ledger'))
                    self.assertEqual(ledger['calls'], expected * 2)
                    self.assertEqual(ledger['mutations'], [])
                    self.assertEqual(ledger['store'], startup['store'])
                finally:
                    stdin.close()
                    try:
                        server.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        server.kill()
                        server.wait()


if __name__ == '__main__':
    unittest.main()
