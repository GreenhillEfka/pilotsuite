from pathlib import Path
import json
from tempfile import TemporaryDirectory
import unittest
from public_summary import result

class PublicBoundary(unittest.TestCase):
    def test_bad_predecessors_or_success(self):
        for counts,rc in [((24,0,4),2),((24,7,4),0)]:
            with self.assertRaises(ValueError):result(Path('/not-used'),counts,'n10_393','not_run',rc)
    def test_raw_trace_or_token_data_not_copied(self):
        with TemporaryDirectory() as d:
            root=Path(d);(root/'n10-private').mkdir();p=root/'n10-private/outcome.json';secret='PRIVATE_DUMMY_DO_NOT_PUBLISH'
            p.write_text(json.dumps({'status':'BLOCKED_NOT_QUALIFIED','phase':'native_host','blocker':'unapproved_native_host_command','diagnostic_command':secret,'full_app_gate':False}))
            a=result(root,(24,7,4),'n10_393','not_reached',2);self.assertNotIn(secret,json.dumps(a));self.assertEqual(a['full_app_variants_still_open'],66)
    def test_observations_require_private_structural_audit_and_never_qualify(self):
        with TemporaryDirectory() as d:
            root=Path(d);(root/'n10-private').mkdir();p=root/'n10-private/outcome.json'
            p.write_text(json.dumps({'status':'OBSERVATIONS_ONLY_NOT_QUALIFIED','phase':'observations_complete','blocker':'native_cleanup_and_complete_oracle_still_required','diagnostic_command':'not_reported','full_app_gate':False}))
            a=result(root,(24,7,4),'trace_audit','rejected',2);b=result(root,(24,7,4),'trace_audit','structural_only',2)
            self.assertEqual(a['status'],'BLOCKED_NOT_QUALIFIED');self.assertEqual(b['status'],'OBSERVATIONS_ONLY_NOT_QUALIFIED');self.assertEqual(b['full_app_variants_qualified'],[])
    def test_no_outcome_has_no_native_claim(self):
        with TemporaryDirectory() as d:
            a=result(Path(d),(24,7,4),'n10_393','not_reached',2)
            self.assertEqual(a['status'],'BLOCKED_NOT_QUALIFIED');self.assertEqual(a['ui_phase'],'not_reported')
