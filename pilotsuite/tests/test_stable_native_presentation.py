"""Pure staged presentation data boundary; not an enrolled App channel."""
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
from unittest import TestCase

path=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/stable_presentation.py'
spec=importlib.util.spec_from_file_location('ps_stable_presentation',path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)

class StablePresentationTests(TestCase):
    def test_strict_version_and_no_executable_or_controls(self):
        good={'schema':module.SCHEMA,'version':'0.1.0-alpha.138','cards':[{'key':'start','title':'Schnellstart','body':'Text'}]}
        def check(value=good,version=good['version'],confirmed=True,digest=None):
            raw=json.dumps(value,ensure_ascii=False).encode() if type(value) is not bytes else value
            return module.validate_snapshot(raw,installed_version=version,expected_digest=digest or sha256(raw).hexdigest(),channel_confirmed=confirmed)
        self.assertFalse(module.PRESENTATION_CHANNEL_READY)
        self.assertEqual(check(),good)
        layout={"schema":module.LAYOUT_SCHEMA,"order":["illuminance","temperature","coverage","humidity"],"density":"compact"}
        self.assertEqual(check(good|{"layout":layout})["layout"],layout)
        for invalid in (layout|{"order":["temperature"]},layout|{"order":["temperature"]*4},layout|{"order":["temperature","humidity","coverage","evil"]},layout|{"density":"arbitrary"},layout|{"action":"turn_on"},layout|{"schema":"unknown"}):
            self.assertIsNone(check(good|{"layout":invalid}))
        self.assertIsNone(check(confirmed=False));self.assertIsNone(check(version='0.1.0-alpha.139'));self.assertIsNone(check(digest='a'*64))
        for changed in (good|{'schema':'v2'},good|{'url':'https://unknown'},good|{'cards':[good['cards'][0]|{'body':'<script>bad</script>'}]},
                        good|{'cards':[good['cards'][0]|{'action':'turn_on'}]},good|{'cards':good['cards']*2},good|{'cards':[]},
                        b'{"schema":"a","schema":"b"}',b'x'*(module.MAX_BYTES+1)):
            self.assertIsNone(check(changed))
