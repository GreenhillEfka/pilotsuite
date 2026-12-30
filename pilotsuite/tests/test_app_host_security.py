"""Static source-policy regression only; not a kernel/profile test."""
from pathlib import Path
import runpy
import unittest
import yaml

ROOT=Path(__file__).resolve().parents[2]
checks=runpy.run_path(str(ROOT/'scripts/check_app_host_security.py'))


class AppHostSecurity(unittest.TestCase):
    def setUp(self):
        self.config=yaml.safe_load((ROOT/'pilotsuite/config.yaml').read_text(encoding='utf-8'))
        self.check=checks['issues']

    def test_exact_default_source_boundary(self):
        self.assertEqual(self.check(self.config,profile_present=False),[])
        self.assertTrue(self.check(self.config,profile_present=True))

    def test_no_requested_access_broadening(self):
        for key in checks['DISABLED']:
            with self.subTest(key=key):
                self.assertIn(f'unreviewed {key}',self.check(dict(self.config,**{key:True}),profile_present=False))
        for key in checks['EMPTY']:
            with self.subTest(key=key):
                self.assertTrue(self.check(dict(self.config,**{key:['fixture']}),profile_present=False))
        self.assertTrue(self.check(dict(self.config,hassio_role='admin'),profile_present=False))

    def test_direct_runtime_has_only_core_app_grant(self):
        for key in ('homeassistant_api', 'hassio_api', 'auth_api'):
            for value in (key != 'homeassistant_api', None, 0, 1, 'true', 'false'):
                with self.subTest(key=key, value=value):
                    self.assertIn(f'unexpected {key}', self.check(
                        {**self.config, key:value}, profile_present=False))
            missing = self.config.copy()
            del missing[key]
            self.assertIn(f'unexpected {key}', self.check(missing, profile_present=False))

    def test_early_check_requires_exactly_one_boolean_per_grant(self):
        check = runpy.run_path(str(ROOT/'scripts/validate.py'))['direct_runtime_issues']
        config = (ROOT/'pilotsuite/config.yaml').read_text(encoding='utf-8')
        docker = (ROOT/'pilotsuite/Dockerfile').read_text(encoding='utf-8')
        self.assertEqual(check(config, docker), [])
        self.assertIn('CMD ["/command/with-contenv", "/opt/pilotsuite/venv/bin/python",', docker)
        self.assertTrue(check(config, docker.replace('"/command/with-contenv", ', '')))
        for key in ('homeassistant_api', 'hassio_api', 'auth_api'):
            expected = 'true' if key == 'homeassistant_api' else 'false'
            other = 'false' if expected == 'true' else 'true'
            line = f'{key}: {expected}'
            self.assertEqual(config.count(line), 1)
            for replacement in ('', f'{key}: {other}', f'{key}: "{expected}"', f'{key}: 0',
                                line+'\n'+line, line+f'\n"{key}": true'):
                with self.subTest(key=key, replacement=replacement):
                    self.assertTrue(check(config.replace(line, replacement), docker))
        for token in ('COPY ha_gateway.py', 'COPY ha_user_data.py', 'COPY pilotsuite_runtime.py', 'CMD ['):
            with self.subTest(token=token):
                self.assertIn(token, docker)
                self.assertTrue(check(config, docker.replace(token, '# '+token)))

    def test_default_confinement_and_intended_api_not_removed(self):
        changes={'apparmor':False,'ingress':False,'ingress_port':8000,'panel_admin':False,
                 'homeassistant_api':False,'hassio_api':True,'auth_api':True,'tmpfs':False,
                 'supervisor_api_tcp':False,'homeassistant_api_proxy':False}
        for key,value in changes.items():
            with self.subTest(key=key):
                self.assertTrue(self.check(dict(self.config,**{key:value}),profile_present=False))
