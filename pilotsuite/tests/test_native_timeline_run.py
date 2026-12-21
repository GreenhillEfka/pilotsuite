from dataclasses import replace
from datetime import datetime, timedelta, timezone
import unittest
from pathlib import Path
from runpy import run_path

unit = run_path(str(Path(__file__).resolve().parents[2] /
                    "custom_components/pilotsuite_single_action/native_timeline_run.py"))
AttestedLightStep = unit["AttestedLightStep"]
TimelineLightEvent = unit["TimelineLightEvent"]
exact_run_step = unit["exact_run_step"]
TimelineReceipts = unit["TimelineReceipts"]
attach_timeline_receipts = unit["attach_timeline_receipts"]
plan_timeline_probes = unit["plan_timeline_probes"]
project_completed_light_steps = unit["project_completed_light_steps"]
brain = run_path(str(Path(__file__).resolve().parents[2] /
                     "custom_components/pilotsuite_single_action/brain_provenance.py"))


class TimelineRunTest(unittest.TestCase):
    def setUp(self):
        self.at = datetime(2026, 12, 21, 17, tzinfo=timezone.utc)
        self.event = TimelineLightEvent(
            "event0", "binary_sensor.zone", "light.test", self.at,
            "nativecontext", "off", "on", False,
        )
        self.step = AttestedLightStep(
            self.event.zone, self.event.entity, self.event.context, "on",
            "automation.fixture", "native_run", "action/0",
            self.at-timedelta(seconds=1), self.at+timedelta(seconds=1),
        )

    def match(self, steps, *, event=None, entities=None, rules=None):
        return exact_run_step(event or self.event, steps, zone=self.event.zone,
                              readable_entities={self.event.entity} if entities is None else entities,
                              readable_rules={self.step.rule} if rules is None else rules)

    def test_exact_context_entity_and_scope(self):
        neighbor = replace(self.step, zone="binary_sensor.neighbor")
        unrelated = replace(self.step, context="othercontext")
        self.assertIs(self.match([neighbor, unrelated, self.step]), self.step)

    def test_no_inference_from_same_time(self):
        self.assertIsNone(self.match([replace(self.step, context="different")]))
        self.assertIsNone(self.match([replace(self.step, entity="light.other")]))
        self.assertIsNone(self.match([replace(self.step, expected="off")]))
        self.assertIsNone(self.match([self.step], event=replace(self.event, user_initiated=True)))

    def test_stale_and_conflicting(self):
        self.assertIsNone(self.match([self.step, replace(self.step, path="action/1")]))
        self.assertIsNone(self.match([replace(self.step, ended=self.at-timedelta(milliseconds=1))]))
        self.assertIsNone(self.match([self.step]*25))

    def test_no_link_after_scope_changed(self):
        self.assertIsNone(self.match([self.step], entities=set()))
        self.assertIsNone(self.match([self.step], rules=set()))

    def test_only_completed_native_singleton_action_is_projected(self):
        bound = brain["BrainBinding"](self.event.zone, self.step.rule, "rule-id", frozenset({"sensor.ok"}))
        target = {"entity_id": self.event.entity}
        trace = {"domain": "automation", "item_id": "rule-id", "run_id": self.step.run,
                 "state": "stopped", "script_execution": "finished", "last_step": "action/0",
                 "context": {"id": self.event.context, "parent_id": "private-trigger", "user_id": None},
                 "timestamp": {"start": self.step.started, "finish": self.step.ended},
                 "trace": {"trigger/0": [{"changed_variables": {"trigger": {
                     "platform": "state", "entity_id": "sensor.ok", "to_state": {
                         "entity_id": "sensor.ok", "context": {"id": "private-trigger"}}}}}],
                           "action/0": [{"path": "action/0", "result": {"running_script": False, "params": {
                               "domain": "light", "service": "turn_on", "target": target, "service_data": {}}}}]}}

        def project():
            return project_completed_light_steps(trace, bound, self.step.run,
                can_read=lambda entity: entity == self.event.entity,
                project_trace=brain["project_trace"], resolved_targets=brain["resolved_step_targets"])

        self.assertEqual(project(), (self.step,))
        self.assertEqual(self.match(project()), self.step)
        target["entity_id"] = [self.event.entity, "light.other"]
        self.assertEqual(project(), ())
        target["entity_id"] = self.event.entity
        trace["state"] = "running"
        self.assertEqual(project(), ())


class TimelineReceiptTest(unittest.IsolatedAsyncioTestCase):
    async def test_only_exact_unique_existing_display_row_gets_opaque_link(self):
        source = TimelineRunTest()
        source.setUp()
        row = {"kind": "Zustand", "at": source.at.isoformat(), "label": "light.test: off → on"}
        other = row | {"label": "light.other: off → on"}
        report = {"zone": source.event.zone, "timeline": [row, other], "actions": []}
        options = dict(receipts=TimelineReceipts(), connection=object(), actor="owner",
                       anchor=source.event.zone, readable_entities={source.event.entity},
                       readable_rules={source.step.rule})
        probes = plan_timeline_probes(report, [source.step],
            **{k: options[k] for k in ("anchor", "readable_entities", "readable_rules")})
        self.assertEqual(len(probes), 1)
        self.assertEqual(probes[0], replace(source.event, event_id="row_0_0"))
        view = attach_timeline_receipts(report, [source.event], [source.step], **options)
        self.assertRegex(view["timeline"][0]["run_receipt"], r"^[A-Za-z0-9_-]{32}$")
        self.assertEqual(view["timeline"][1], other)
        self.assertNotIn("run_receipt", report["timeline"][0])
        self.assertNotIn(source.event.context, repr(view))
        ambiguous = report | {"timeline": [row, row, other]}
        self.assertEqual(attach_timeline_receipts(ambiguous, [source.event], [source.step], **options),
                         ambiguous)
        self.assertEqual(attach_timeline_receipts(report, [], [source.step], **options), report)

    async def test_bound_receipt_returns_no_private_ids_and_rechecks_after_await(self):
        source = TimelineRunTest()
        source.setUp()
        now = [0]
        store = TimelineReceipts(clock=lambda: now[0])
        connection = object()
        token = store.issue(connection, "owner", source.event, [source.step],
                            zone=source.event.zone, readable_entities={source.event.entity},
                            readable_rules={source.step.rule})
        self.assertRegex(token, r"^[A-Za-z0-9_-]{32}$")
        observed = []

        async def same(event, step):
            observed.append((event, step))
            return event, step

        self.assertIsNone(await store.open(token, object(), "owner", same))
        self.assertIsNone(await store.open(token, connection, "other", same))
        self.assertEqual(observed, [])
        self.assertEqual(await store.open(token, connection, "owner", same),
                         {"status": "verified", "action": "turn_on"})

        async def changed_target(event, step):
            # The loaded rule still has action/0 but now names another lamp.
            return event, replace(step, entity="light.replacement")

        self.assertIsNone(await store.open(token, connection, "owner", changed_target))

        async def unavailable(event, step):
            return None

        self.assertIsNone(await store.open(token, connection, "owner", unavailable))

        async def expires(event, step):
            now[0] = 90
            return event, step

        self.assertIsNone(await store.open(token, connection, "owner", expires))
