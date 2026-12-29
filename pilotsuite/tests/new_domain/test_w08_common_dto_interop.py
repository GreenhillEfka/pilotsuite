"""Synthetic interop canary from the actual new ordinary common DTO producer.

COMMON_ZONE_DTO is loaded from the exact w08_common_dto_fixture.json created
by the sealed producer/fixture bridge. Do not construct a production input here.
"""
import json
import unittest
from copy import deepcopy

if __package__:
    from .w08_common_dto_fixture import COMMON_ZONE_DTO
else:
    from w08_common_dto_fixture import COMMON_ZONE_DTO
from pilotsuite.core.w08_learning_context import project_learning_context


class CommonDtoInteropTests(unittest.TestCase):
    def setUp(self):
        self.zone=deepcopy(COMMON_ZONE_DTO)
        self.scope={
            "zone_id":"zone-reading-room","revision":7,"module_id":"lighting",
            "presence_reference_id":"main-presence","observed_role":"light",
            "observed_reference_id":"reading-light","observed_member_id":"light.reading",
            "source_id":"history-source-fixture","time_basis":"normalized-ticks",
        }

    def history(self, scope):
        return {
            "scope":deepcopy(scope),"as_of_tick":10,
            "episode_basis":"not_established","reference_basis":"not_established",
            "episodes":[{"scope":deepcopy(scope),"window_id":"one","start_tick":0,
                         "end_tick":5,"coverage":"complete"}],
            "reference":[{"scope":deepcopy(scope),"window_id":"ref","start_tick":5,
                          "end_tick":10,"coverage":"unknown"}],
            "observations":[{"scope":deepcopy(scope),"event_id":"obs","tick":3}],
        }

    def test_actual_common_lighting_projection_no_snapshot_inference(self):
        r=project_learning_context(self.zone,self.scope,history=self.history(self.scope))
        self.assertEqual(r["status"],"linked")
        self.assertEqual(r["binding_snapshot_id"],"snapshot-17")
        self.assertEqual(r["history"]["episodes"]["counts"]["hits"],1)
        self.assertIsNone(r["history"]["episodes"]["interval"])
        self.assertEqual(r["history"]["reference"]["counts"]["unknown_without_b"],1)
        self.assertIsNone(r["history"]["reference"]["counts"]["observed_share"])
        self.assertEqual(json.loads(json.dumps(r,allow_nan=False)),r)
        self.assertEqual(self.zone,COMMON_ZONE_DTO)

    def test_explicit_report_group_or_input_not_auto_selected(self):
        for member in ("binary_sensor.presence_group","binary_sensor.motion"):
            s=self.scope|{"observed_role":"presence","observed_reference_id":"main-presence",
                          "observed_member_id":member}
            r=project_learning_context(self.zone,s,history=self.history(s))
            self.assertEqual(r["status"],"linked")
            self.assertEqual(r["context"]["observed_member_id"],member)
            self.assertEqual(r["history"]["episodes"]["counts"]["hits"],1)
        # Actual source fixture has a group report off and input on. No current
        # report is used to infer missing historical observation or eligibility.
        s=self.scope|{"observed_role":"presence","observed_reference_id":"main-presence",
                      "observed_member_id":"binary_sensor.presence_group"}
        out=project_learning_context(self.zone,s)
        self.assertEqual(out["history"]["status"],"not_provided")
        self.assertNotIn("episodes",out["history"])

    def test_actual_unassigned_member_or_foreign_role_reference_neutral(self):
        for s in (
            self.scope|{"observed_member_id":"sensor.other_lux"},
            self.scope|{"observed_reference_id":"selected-lux"},
            self.scope|{"observed_role":"lux","observed_reference_id":"selected-lux",
                        "observed_member_id":"sensor.other_lux"},
            self.scope|{"revision":"7"},
        ):
            r=project_learning_context(self.zone,s,history=self.history(s))
            self.assertEqual(r["status"],"unknown")
            self.assertIsNone(r["context"])
            self.assertNotIn("episodes",r["history"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
