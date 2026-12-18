"""Regression: the production module owns a different AppKey from an import."""
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, Request, build_opener


ROOT = Path(__file__).resolve().parents[1]
KEY = 'a' * 64


class BrainModuleStartupTests(unittest.TestCase):
    def test_canonical_brain_routes_use_the_running_app(self):
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryFile() as log:
            # Treat one loopback address as the fixture's Ingress peer. The real
            # middleware still evaluates the source peer.
            Path(tmp, 'sitecustomize.py').write_text(
                'from dataclasses import replace\n'
                'import sys\n'
                'class NoSecondAppImport:\n'
                '    def find_spec(self, fullname, *args):\n'
                "        if fullname == 'pilotsuite.app' and getattr(sys.modules['__main__'], '__package__', None) == 'pilotsuite':\n"
                "            raise ImportError('Routes must use the registration key, not reimport the running module')\n"
                'sys.meta_path.insert(0, NoSecondAppImport())\n'
                'from pilotsuite.core.settings import Settings\n'
                'load = Settings.load\n'
                "Settings.load = staticmethod(lambda: replace(load(), ingress_allowed_peers=('127.0.0.1',)))\n"
            )
            with socket.socket() as sock:
                sock.bind(('127.0.0.1', 0))
                port = sock.getsockname()[1]
            env = dict(os.environ, PYTHONPATH=os.pathsep.join((tmp, str(ROOT))),
                       SUPERVISOR_TOKEN='', PILOTSUITE_CANONICAL_BUILD='1',
                       PILOTSUITE_HOST='127.0.0.1', PILOTSUITE_PORT=str(port),
                       PILOTSUITE_DATA_DIR=tmp, PILOTSUITE_OPTIONS=str(Path(tmp, 'absent')))
            opener = build_opener(ProxyHandler({}))

            def get(path, headers=None):
                try:
                    response = opener.open(Request(f'http://127.0.0.1:{port}'+path,
                                                   headers=headers or {}), timeout=5)
                except HTTPError as exc:
                    response = exc
                with response:
                    return response.status, response.read()

            with subprocess.Popen([sys.executable, '-B', '-m', 'pilotsuite.app'],
                                  cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT) as proc:
                try:
                    deadline = time.monotonic() + 10
                    while time.monotonic() < deadline and proc.poll() is None:
                        try:
                            if get('/health')[0] == 200:
                                break
                        except URLError:
                            time.sleep(.05)
                    else:
                        log.seek(0)
                        self.fail(log.read().decode(errors='replace'))

                    base = '/api/v1/brain/'
                    self.assertEqual(get('/brain')[0], 200)
                    self.assertEqual(get(base+'live-signals?zone='+KEY),
                                     (200, b'{"status": "unavailable"}'))
                    self.assertEqual(get(base+'reviewed-playback?zone='+KEY),
                                     (200, b'{"status": "binding_unverified"}'))
                    path = base+'sensor-history?zone='+KEY+'&member='+KEY
                    self.assertEqual(get(path)[0], 403)
                    self.assertEqual(get(path, {'X-PilotSuite-Brain': '1',
                                                'Sec-Fetch-Site': 'cross-site'})[0], 403)
                    self.assertEqual(get(path, {'X-PilotSuite-Brain': '1'}),
                                     (200, b'{"status": "unavailable"}'))
                finally:
                    proc.terminate()
                    try:
                        proc.wait(5)
                    except subprocess.TimeoutExpired:
                        proc.kill()
