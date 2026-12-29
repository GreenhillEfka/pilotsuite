"""Physical, test-only W08 anchor reader compatibility.

Imports the exact ordinary package modules with standard Python resolution.
Generates the deterministic synthetic input using the current physical Node
HostV2/W02V4 code. No cached projection, injected globals or source edits.
"""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import unittest
from copy import deepcopy

from pilotsuite.core.w08_learning_context import project_learning_context
if __package__:
    from .build_w08_attachment_fixtures import build_fixtures
else:
    from build_w08_attachment_fixtures import build_fixtures

_HERE = Path(__file__).resolve().parent
_CORE = _HERE.parent.parent / "pilotsuite" / "core"
_PYTHON_PINS = (
    ("w08_window_reference", 4910, "46f6b140d33d5ae6d6caeb945ef3da04e7a5be000ec4377302ce1cd5539d05bb"),
    ("w08_wilson_interval", 2816, "a91e68006c0f6a250b416bfc9e3af015f3ee05c23aa908ef531c0555e16f83be"),
    ("w08_window_wilson_composition", 3708, "fe158e282cbf4798d0b3958344be88eec57dc2aee93b18a905ef2b09729515ff"),
    ("w08_window_display_reference", 6896, "f116a3389db8a2a1d37dd3fed36b06aa8e1becdc19ab8cffb7e35a1dcb241032"),
    ("w08_learning_context", 16414, "3bd2858de896fb8256c2296e1278e1f174241109d30ac5779978d261081b3eb2"),
)

def _verified(path, size, sha):
    data = path.read_bytes()
    if len(data) != size or hashlib.sha256(data).hexdigest() != sha:
        raise ValueError(f"Exact synthetic test pin differs: {path.name}")
    return data

def _verify_python_origins():
    for name, size, sha in _PYTHON_PINS:
        path = _CORE / (name + ".py")
        loaded = sys.modules.get("pilotsuite.core." + name)
        if loaded is None or Path(loaded.__file__).resolve() != path.resolve():
            raise ValueError(f"Unexpected package source: {name}")
        _verified(path, size, sha)
    builder = _HERE / "build_w08_attachment_fixtures.py"
    if Path(build_fixtures.__code__.co_filename).resolve() != builder.resolve():
        raise ValueError("Unexpected synthetic fixture builder source")
    _verified(builder, 4195, "89cd8b8cd0509687aec310da6b8c92b02cacb44e4544e791ae0523b359c6cfb9")

class AnchorReadersCompatibility(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        _verify_python_origins()
        cls.expected = json.loads(_verified(_HERE / "fixtures" / "w08-attachment-fixtures.json", 21045,
                                          "f1cb5d4e0d64c4fd18bad8016e77e6c9772818f4565971f364371b68439858ab"))
        data = subprocess.run(["node", str(_HERE / "emit-w08-presence-anchor-fixtures.mjs")],
                              check=True, stdout=subprocess.PIPE, timeout=30).stdout
        if len(data) != 31797 or hashlib.sha256(data).hexdigest() != "bd295ad8578750cbfadc4468733b75d67a8a125d99ffd3e0a8dc708d00908bfc":
            raise ValueError("Actual current producer output differs from the original synthetic cases")
        cls.actual = json.loads(data)

    def canonical(self,value):
        return json.dumps(value,ensure_ascii=False,separators=(",",":"),allow_nan=False)
    def test_exact_existing_builder_on_current_no_anchor_and_anchor_variants(self):
        old=build_fixtures(self.actual["variants"]["legacy"])
        self.assertEqual(self.canonical(old),self.canonical(self.expected))
        baseline={k:v for k,v in old.items() if k!="zone"}
        for name,zone in self.actual["variants"].items():
            before=deepcopy(zone)
            generated=build_fixtures(zone)
            self.assertEqual(self.canonical({k:v for k,v in generated.items() if k!="zone"}),self.canonical(baseline),name)
            self.assertEqual(zone,before)
            for key in ("full","unknown","different","noProposal","notProvided","invalid","alternate","explicitPresence","invalidProposal"):
                self.assertEqual(generated[key],old[key],name+" "+key)
    def test_actual_anchor_only_never_qualifies_learning_or_proposal(self):
        scope=deepcopy(self.expected["full"]["context"])
        request=deepcopy(self.expected["full"]["proposal"]["request"])
        history={"scope":deepcopy(scope),"as_of_tick":10,"episode_basis":"not_established","reference_basis":"not_established",
                 "episodes":[{"scope":deepcopy(scope),"window_id":"one","start_tick":0,"end_tick":5,"coverage":"complete"}],
                 "reference":[],"observations":[{"scope":deepcopy(scope),"event_id":"obs","tick":3}]}
        res=project_learning_context(self.actual["anchorOnly"],scope,history=history,proposal=request)
        self.assertEqual(res["status"],"unknown")
        self.assertIsNone(res["context"])
        for section in ("history","proposal","later","feedback"):
            self.assertEqual(res[section]["status"],"unknown")
        self.assertNotIn("episodes",res["history"])
        self.assertNotIn("request",res["proposal"])
        alt=scope|{"observed_role":"presence","observed_reference_id":"main-presence","observed_member_id":"registry:synthetic-native-anchor"}
        for name,zone in self.actual["variants"].items():
            res=project_learning_context(zone,alt)
            self.assertEqual(res["status"],"unknown",name)
            self.assertIsNone(res["context"],name)
        self.assertFalse(any(m["id"]=="registry:synthetic-native-anchor" for m in self.actual["anchorOnly"]["memberships"]))
    def test_current_anchor_on_not_a_historical_record_or_unsolicited_proposal(self):
        scope=self.expected["full"]["context"]
        for name in ("anchor-on","anchor-off","anchor-unknown","explicit-null","declared-missing"):
            res=project_learning_context(self.actual["variants"][name],scope)
            self.assertEqual(self.canonical(res),self.canonical(self.expected["notProvided"]))
            self.assertEqual(res["history"]["status"],"not_provided")
            self.assertEqual(res["proposal"]["status"],"not_provided")
            self.assertNotIn("episodes",res["history"])
            self.assertNotIn("request",res["proposal"])
