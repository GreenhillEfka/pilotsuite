import importlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import ModuleType
import unittest
from unittest.mock import patch

package = ModuleType("route_fixture")
package.__path__ = [str(Path(__file__).resolve().parents[2] /
                        "custom_components/pilotsuite_single_action")]
with patch.dict("sys.modules", {"route_fixture":package}):
    engine=importlib.import_module("route_fixture.brain_motion_topology")
    routes=importlib.import_module("route_fixture.brain_motion_routes")

Place=engine.Place
A={"zone":"binary_sensor.a","room":"Oben"}
B={"zone":"binary_sensor.b"}
C={"zone":"binary_sensor.c"}
D={"zone":"binary_sensor.d"}
ALLOWED=[Place(A["zone"],A["room"]),Place(B["zone"])]


def payload(links):
    return json.dumps({"schema":engine.SCHEMA,"links":links}).encode()


class ScopedRoutesTests(unittest.TestCase):
    def test_only_confirmed_scoped_pair_and_canonical_revision(self):
        a=engine.parse_confirmed_topology(payload([[A,B],[B,A],[A,C]]),ALLOWED)
        b=engine.parse_confirmed_topology(payload([[D,C],[B,A]]),ALLOWED)
        self.assertEqual(a,b)
        self.assertEqual(a.links,(tuple(ALLOWED),))
        self.assertNotEqual(a.revision,engine.parse_confirmed_topology(payload([]),ALLOWED).revision)

    def test_zone_is_not_implicit_permission_for_rooms(self):
        node={"zone":A["zone"],"room":"Verdeckt"}
        result=engine.parse_confirmed_topology(payload([[node,B]]),ALLOWED)
        self.assertEqual(result.status,"scoped")
        self.assertEqual(result.links,())

    def test_fail_closed_inputs(self):
        for raw in [b"{}",b'{"schema":"pilotsuite-motion-topology/2","links":[]}',
                    payload([[A,A]]),payload([[{"zone":"light.wrong"},B]]),
                    b" "*(engine.MAX_BYTES+1), payload([[A,B]]*(engine.MAX_LINKS+1))]:
            self.assertEqual(engine.parse_confirmed_topology(raw,ALLOWED).status,"invalid")

    def test_native_report_keeps_explicit_zero_links_without_history(self):
        scoped=engine.parse_confirmed_topology(payload([[A,B]]),ALLOWED)
        report=routes.recorded_motion_routes({},dict(zip(("a","b"),ALLOWED)),0,3600,scoped)
        self.assertEqual(report["recorded_inputs"],0)
        self.assertTrue(report["topology_configured"])
        self.assertEqual(report["topology_revision"],scoped.revision)
        self.assertEqual(report["zones"],[
            {"a":A["zone"],"b":B["zone"],"confirmed":True,"a_to_b":0,"b_to_a":0}
        ])

    def test_reader_no_create_or_symlink(self):
        with TemporaryDirectory() as root:
            file=Path(root)/engine.CONFIG_NAME
            self.assertEqual(engine.read_confirmed_topology(root,ALLOWED).status,"missing")
            self.assertFalse(file.exists())
            target=Path(root)/"other.json"
            target.write_bytes(payload([[A,B]]))
            file.symlink_to(target)
            self.assertEqual(engine.read_confirmed_topology(root,ALLOWED).status,"unavailable")
            file.unlink()
            file.write_bytes(payload([[A,B]]))
            self.assertEqual(len(engine.read_confirmed_topology(root,ALLOWED).links),1)
