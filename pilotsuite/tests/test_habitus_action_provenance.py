from datetime import datetime, timedelta, timezone
from itertools import repeat
import unittest

from pilotsuite.habitus_action_provenance import ActionWitness, LightStateEdge, normalize_light_actions

BASE = datetime(2026, 12, 21, 7, tzinfo=timezone.utc)
LAMP = "light.fixture"


def at(seconds):
    return BASE + timedelta(seconds=seconds)


def join(edges, witnesses):
    return normalize_light_actions(edges, witnesses, start=BASE, end=at(10), zone_lights={LAMP})


class ActionProvenanceTest(unittest.TestCase):
    def test_exact_context_and_target_inside_window(self):
        edge = LightStateEdge(at(3), LAMP, "off", "on", "exact")
        witness = ActionWitness(at(2), LAMP, "exact", "manual")
        self.assertEqual(join([edge, edge], [witness, witness]), ((LAMP, "manual"),))
        for suspect in [ActionWitness(at(2), LAMP, "other", "manual"),
                        ActionWitness(at(2), "light.other", "exact", "manual"),
                        ActionWitness(at(4), LAMP, "exact", "manual"),
                        ActionWitness(at(-1), LAMP, "exact", "manual")]:
            with self.subTest(suspect=suspect):
                self.assertEqual(join([edge], [suspect]), ((LAMP, "unknown"),))

    def test_conflict_restored_and_assumed_never_count_as_manual(self):
        manual = ActionWitness(at(1), LAMP, "exact", "manual")
        auto = ActionWitness(at(2), LAMP, "exact", "automation")
        edge = LightStateEdge(at(3), LAMP, "off", "on", "exact")
        self.assertEqual(join([edge], [auto]), ((LAMP, "automation"),))
        self.assertEqual(join([edge], [manual, auto]), ((LAMP, "unknown"),))
        for opts in [{"restored": True}, {"assumed": True}]:
            self.assertEqual(join([LightStateEdge(at(3), LAMP, "off", "on", "exact", **opts)],
                                  [manual]), ((LAMP, "unknown"),))

    def test_only_exact_scoped_off_on_transition(self):
        rows = [LightStateEdge(at(3), "light.other", "off", "on", "exact"),
                LightStateEdge(at(3), LAMP, "on", "on", "exact"),
                LightStateEdge(at(3), LAMP, "unavailable", "on", "exact"),
                LightStateEdge(at(10), LAMP, "off", "on", "exact")]
        self.assertEqual(join(rows, [ActionWitness(at(2), LAMP, "exact", "manual")]), ())

    def test_bound_does_not_return_partial_attribution(self):
        witness = ActionWitness(at(2), LAMP, "exact", "manual")
        with self.assertRaisesRegex(ValueError, "incomplete evidence"):
            join([], repeat(witness, 4097))
