"""Synthetic replies only. No HA connection, filesystem layout or household data."""
from copy import deepcopy
import json
from time import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from websockets.exceptions import ConnectionClosedError

import ha_user_data as ha
from brain_layout import valid_anchors
from member_view import candidates
import ha_zone_helpers as helpers


MARKER, TAG = "habitus_zone", "entry"
USER, SCOPE = "owner", "panel"
ZONE = "ha-zone-" + "a" * 32
FLOW = "01K01FVVX3KQ3MXK82T4RZV0KH"  # Stock config entries flow uses a ULID
ENTRY = "01K01FVVX3KQ3MXK82T4RZV0KG"


def entity(eid, index, platform, uid, area, labels, **fields):
    return dict(entity_id=eid, id=index * 32, platform=platform, unique_id=uid,
                area_id=area, device_id=None, labels=labels, disabled_by=None,
                hidden_by=None, name=None, **fields)


class Synthetic:
    def __init__(self, kind="lux"):
        domain, cls, unit, value = {
            "presence": ("binary_sensor", "motion", None, "off"),
            "temperature": ("sensor", "temperature", "°C", "19.5"),
            "humidity": ("sensor", "humidity", "%", "55"),
        }.get(kind, ("sensor", "illuminance", "lx", "0"))
        self.ids = [domain + ".inner", domain + ".outer"]
        self.rows = dict(labels=[dict(label_id=MARKER), dict(label_id=TAG, name="Eingang")],
                         areas=[dict(area_id=a, labels=[TAG]) for a in ("inner", "outer")],
                         devices=[], entities=[], states=[])
        self.rows["entities"].append(entity("binary_sensor.anchor", "a", "template", "root",
                                            "inner", [MARKER, TAG]))
        self.rows["states"].append(dict(entity_id="binary_sensor.anchor", state="on",
                                         attributes=dict(device_class="occupancy")))
        for eid, index in zip(self.ids, ("1", "2")):
            area = eid.split(".")[1]
            self.rows["entities"].append(entity(eid, index, "fixture", area, area, [TAG]))
            attrs = dict(device_class=cls)
            if unit:
                attrs["unit_of_measurement"] = unit
            self.rows["states"].append(dict(entity_id=eid, state=value, attributes=attrs))
        rows = ha.narrow(self.rows, MARKER)
        self.layout = SimpleNamespace(ref="live", until=900, members=candidates(rows, MARKER),
                                      allowed=valid_anchors(rows, MARKER))
        self.app = SimpleNamespace(marker=MARKER, layouts={USER: self.layout},
                                   _reader=self.reader, key="synthetic")
        self.storage, self.posts, self.writes = [], [], []
        self.owner = True
        self.after_create = lambda: None
        self.after_form = lambda: None
        self.lost_label = False

    def reader(self, user, scope, ref):
        if (user, scope, ref) != (USER, SCOPE, self.layout.ref):
            raise ha.Problem("selection_expired")
        return self.layout

    def human(self, user, *, owner=False):
        assert owner and user == USER
        if not self.owner:
            raise ha.Problem("owner_required")
        return True

    def publish(self, domain, body, platform, uid):
        self.writes.append((domain, deepcopy(body)))
        eid = domain + ".fresh"
        self.rows["entities"].append(entity(eid, "f", platform, uid, None, [],
                                             original_name=body["name"], created_at=time(),
                                             config_entry_id=uid if platform == "group" else None))
        attrs = dict(friendly_name=body["name"])
        if platform == "group":
            self.storage.append(dict(entry_id=uid, domain="group", title=body["name"],
                                     state="loaded", source="user", disabled_by=None))
            attrs["entity_id"] = list(body["entities"])
            if domain == "sensor":
                attrs.update(self.rows["states"][1]["attributes"])
            state = self.rows["states"][1]["state"]
        else:
            self.storage.append(dict(body, id=uid))
            attrs.update(editable=True, **{k: v for k, v in body.items() if k != "name"})
            state = "idle" if domain == "timer" else str(body["initial"])
        self.rows["states"].append(dict(entity_id=eid, state=state, attributes=attrs))
        self.after_create()

    def ask(self, command, **args):
        for key, name in ha.READS:
            if command == name:
                return deepcopy(self.rows[key])
        if command in ("timer/list", "input_number/list", "config_entries/get"):
            if command == "config_entries/get":
                assert args == {"domain": "group"}
            return deepcopy(self.storage)
        if command in ("timer/create", "input_number/create"):
            domain = command.split("/")[0]
            self.publish(domain, args, domain, "new_storage")
            return dict(args, id="new_storage")
        row = self.rows["entities"][-1]
        if command == "config/entity_registry/get":
            assert args == {"entity_id": row["entity_id"]}
            return deepcopy(row)
        if command == "config/entity_registry/update":
            assert args == {"entity_id": row["entity_id"], "labels": [TAG]} and row["labels"] == []
            self.writes.append(("label", args))
            if not self.lost_label:
                row["labels"] = [TAG]
            return dict(entity_entry=deepcopy(row))
        raise AssertionError(command)

    def request(self, method, path, body, headers):
        assert method == "POST"
        assert path == "/core/api/config/config_entries/flow" + ("/" + FLOW if self.posts else "")
        data = json.loads(body)
        self.posts.append(data)
        base = dict(handler="group", flow_id=FLOW)
        if len(self.posts) == 1:
            assert data == {"handler": "group"}
            self.result = dict(base, type="menu", step_id="user", menu_options=["binary_sensor", "sensor"])
        elif len(self.posts) == 2:
            self.domain = data["next_step_id"]
            self.result = dict(base, type="form", step_id=self.domain)
            self.after_form()
        else:
            self.publish(self.domain, data, "group", ENTRY)
            self.result = dict(base, type="create_entry", title=data["name"],
                               options=dict(data, group_type=self.domain), result=self.storage[-1])

    def getresponse(self):
        return SimpleNamespace(status=200, read=lambda n: json.dumps(self.result).encode()[:n])

    def close(self):
        pass


class ZoneHelperTests(unittest.TestCase):
    def setUp(self):
        self.clock = self.enterContext(patch.object(helpers, "monotonic", return_value=30))
        self.http = self.enterContext(patch.object(helpers, "HTTPConnection"))
        self.reset()

    def reset(self, kind="lux", method="mean", value=None):
        self.api = helpers.ZoneHelpers()
        self.link = Synthetic(kind)
        self.http.return_value = self.link
        self.data = dict(ref="live", zone_id=ZONE, label_id=TAG, kind=kind,
                         sources=list(self.link.ids) if method else [], method=method, value=value)

    def handle(self, path, data, scope=SCOPE):
        return self.api.handle(self.link.app, USER, scope, self.link, path, data)

    def preview(self):
        result = self.handle("/helper-preview", self.data)
        self.assertEqual(result["status"], "helper_preview")
        self.assertEqual(set(result), {"status", "ticket", "name", "domain", "unit"} | (set(self.data) - {"ref"}))
        self.assertEqual(self.link.posts + self.link.writes, [])
        return result

    def create(self, preview, scope=SCOPE):
        return self.handle("/helper-create", dict(ticket=preview["ticket"]), scope)

    def test_group_only_selected_subareas_verified_and_labelled_once(self):
        for kind, method in (("presence", "any"), ("lux", "min"), ("temperature", "max"),
                             ("humidity", "median"), ("lux", "mean")):
            with self.subTest(kind=kind, method=method):
                self.reset(kind, method)
                p = self.preview()
                domain = "binary_sensor" if kind == "presence" else "sensor"
                self.assertEqual(self.create(p), dict(status="helper_created", kind=kind, entity_id=domain+".fresh"))
                options = {"all": False} if kind == "presence" else {"type": method}
                self.assertEqual(self.link.posts[-1], dict(name=p["name"], entities=self.link.ids,
                                                            hide_members=False, **options))
                self.assertEqual(self.link.rows["entities"][-1]["labels"], [TAG])
                with self.assertRaisesRegex(ha.Problem, "expired"):
                    self.create(p)
                self.assertEqual(len(self.link.writes), 2)

    def test_numeric_and_timer_storage_payloads_are_exact(self):
        for kind, value, low, high, unit in (("duration", 0, 0, 1440, "min"),
                                              ("brightness", 100, 1, 100, "%"),
                                              ("threshold", 200000, 1, 200000, "lx"),
                                              ("timer", 1440, 1, 1440, "min")):
            with self.subTest(kind=kind):
                self.reset(kind, None, value)
                p = self.preview()
                self.assertEqual(p["unit"], unit)
                receipt = self.create(p)
                self.assertEqual(receipt["status"], "helper_created")
                if kind != "timer":
                    self.assertEqual(receipt.get("member_id"), "registry:" + "f"*32)
                expected = (dict(name=p["name"], duration="24:00:00", restore=False) if kind == "timer"
                            else dict(name=p["name"], min=low, max=high, initial=value, mode="box",
                                      step=1, unit_of_measurement=unit))
                self.assertEqual(self.link.writes[0], (p["domain"], expected))
        self.http.assert_not_called()

    def test_reject_invalid_contract_without_writes(self):
        for fields in (dict(kind="other"), dict(method="sum"), dict(method="any"), dict(value=1),
                       dict(sources=[]), dict(sources=self.link.ids[:1]), dict(sources=self.link.ids * 2),
                       dict(sources=[{}, {}]), dict(sources=["sensor.fake"+str(i) for i in range(129)]),
                       dict(kind="presence"), dict(ref="stale"), dict(label_id="foreign"),
                       dict(zone_id="other"), dict(id="specified"), dict(name="specified")):
            with self.subTest(fields=fields), self.assertRaises(ha.Problem):
                self.handle("/helper-preview", dict(self.data, **fields))
        for kind, value in (("brightness", 0), ("threshold", 0), ("duration", -1), ("timer", 0),
                            ("duration", True), ("brightness", 2.5), ("threshold", 200001), ("timer", 1441)):
            self.reset(kind, None, value)
            with self.assertRaisesRegex(ha.Problem, "invalid_request"):
                self.preview()
        self.http.assert_not_called()

    def test_recheck_source_anchor_owner_and_zone_before_confirmation(self):
        for change in (lambda s: s.rows["states"][1].update(state="unavailable"),
                       lambda s: s.rows["states"][1]["attributes"].update(restored=None),
                       lambda s: s.rows["states"][1]["attributes"].update(assumed_state=True),
                       lambda s: s.rows["states"][1]["attributes"].update(unit_of_measurement="°F"),
                       lambda s: s.rows["entities"][0].update(unique_id="other"),
                       lambda s: s.rows["entities"][1].update(unique_id="other"),
                       lambda s: s.rows["entities"][1].update(id="9"*32),
                       lambda s: s.rows["entities"][1].update(area_id="outer"),
                       lambda s: s.rows["entities"][1].update(labels=["foreign"]),
                       lambda s: s.rows["labels"][1].update(name="other"),
                       lambda s: setattr(s, "owner", False)):
            self.reset()
            p = self.preview()
            change(self.link)
            with self.assertRaises(ha.Problem):
                self.create(p)
            self.assertEqual(self.link.posts + self.link.writes, [])
            self.link.owner = True
            with self.assertRaisesRegex(ha.Problem, "expired"):
                self.create(p)

    def test_unqualified_sources_and_units_declined(self):
        for kind, value, attrs in (("lux", "nan", {}), ("lux", "-1", {}), ("humidity", "101", {}),
                                   ("presence", "unknown", {}), ("temperature", "22", {"unit_of_measurement": "°F"}),
                                   ("lux", "1", {"device_class": "humidity"})):
            self.reset(kind, "any" if kind == "presence" else "mean")
            self.link.rows["states"][1].update(state=value)
            self.link.rows["states"][1]["attributes"].update(attrs)
            with self.assertRaises(ha.Problem):
                self.preview()

    def test_ticket_replacement_deadline_and_scope(self):
        p = self.preview()
        with self.assertRaisesRegex(ha.Problem, "expired"):
            self.create(p, "other")
        p = self.preview()
        self.preview()
        with self.assertRaisesRegex(ha.Problem, "expired"):
            self.create(p)
        p = self.preview()
        self.clock.return_value += 120
        with self.assertRaisesRegex(ha.Problem, "expired"):
            self.create(p)
        self.assertEqual(self.link.posts + self.link.writes, [])

    def test_existing_name_or_same_group_reversed_at_commit(self):
        for same_members in (True, False):
            self.reset()
            p = self.preview()
            self.link.rows["entities"].append(entity("sensor.existing", "e", "group", "prior", None, []))
            self.link.rows["states"].append(dict(entity_id="sensor.existing", state="0", attributes=dict(
                friendly_name="Elsewhere" if same_members else p["name"],
                entity_id=self.link.ids[::-1] if same_members else ["sensor.foreign"])))
            with self.assertRaisesRegex(ha.Problem, "helper_exists"):
                self.create(p)
            self.assertEqual(self.link.posts + self.link.writes, [])

    def test_changed_source_during_form_never_finalizes(self):
        p = self.preview()
        self.link.after_form = lambda: self.link.rows["entities"][2].update(unique_id="replacement")
        with self.assertRaises(ha.Problem):
            self.create(p)
        self.assertEqual(len(self.link.posts), 2)
        self.assertEqual(self.link.writes, [])

    def test_unconfirmed_creation_never_retries_or_labels_existing_entities(self):
        for change in (lambda s: s.rows["entities"][-1].update(id="1"*32),
                       lambda s: s.rows["entities"][-1].update(labels=["other"]),
                       lambda s: s.rows["entities"][-1].update(unique_id="wrong"),
                       lambda s: s.rows["entities"][2].update(unique_id="replacement"),
                       lambda s: s.rows["states"][-1]["attributes"].update(entity_id=["sensor.foreign"]),
                       lambda s: s.storage[-1].update(title="wrong"),
                       lambda s: setattr(s, "owner", False),
                       lambda s: (_ for _ in ()).throw(TimeoutError())):
            self.reset()
            p = self.preview()
            self.link.after_create = lambda: change(self.link)
            self.assertEqual(self.create(p), {"status": "helper_uncertain"})
            self.assertEqual(len(self.link.writes), 1)
            self.link.owner = True
            with self.assertRaisesRegex(ha.Problem, "expired"):
                self.create(p)

    def test_mismatching_group_options_storage_or_label_not_success(self):
        p = self.preview()
        original = self.link.getresponse
        def wrong_method():
            if len(self.link.posts) == 3:
                self.link.result["options"]["type"] = "median"
            return original()
        self.link.getresponse = wrong_method
        self.assertEqual(self.create(p), {"status": "helper_uncertain"})
        self.assertEqual(len(self.link.writes), 1)
        self.reset("duration", None, 7)
        p = self.preview()
        self.link.after_create = lambda: self.link.storage[-1].update(initial=11)
        self.assertEqual(self.create(p), {"status": "helper_uncertain"})
        self.assertEqual(len(self.link.writes), 1)
        self.reset("timer", None, 2)
        p = self.preview()
        self.link.lost_label = True
        self.assertEqual(self.create(p), {"status": "helper_uncertain"})
        self.assertEqual(len(self.link.writes), 2)

    def test_deleted_registry_row_resurrected_by_ha_gets_no_label(self):
        for old in (1, None, False):
            with self.subTest(created_at=old):
                self.reset("duration", None, 5)
                p = self.preview()
                self.link.after_create = lambda: self.link.rows["entities"][-1].update(created_at=old)
                self.assertEqual(self.create(p), {"status": "helper_uncertain"})
                self.assertEqual(len(self.link.writes), 1)
                self.assertEqual(self.link.rows["entities"][-1]["labels"], [])

    def test_ambiguous_platform_identity_and_replaced_label_target(self):
        self.link.rows["entities"].append(entity("sensor.third", "d", "fixture", "inner", "inner", []))
        with self.assertRaises(ha.Problem):
            self.preview()
        self.reset("threshold", None, 5)
        p = self.preview()
        original = self.link.ask

        def replaced(command, **kw):
            if command == "config/entity_registry/get":
                self.link.rows["entities"][-1].update(labels=["other"])
            return original(command, **kw)

        self.link.ask = replaced
        self.assertEqual(self.create(p), {"status": "helper_uncertain"})
        self.assertEqual(len(self.link.writes), 1)

    def test_exact_snapshot_and_sorted_order_draft_cannot_change_inputs(self):
        self.data["sources"].reverse()
        p = self.preview()
        self.assertEqual(p["sources"], self.link.ids)
        p["sources"].clear()
        self.data["sources"].clear()
        self.assertEqual(self.create(p)["status"], "helper_created")
        self.assertEqual(self.link.posts[-1]["entities"], self.link.ids)
        self.reset("timer", None, 5)
        p = self.preview()
        self.link.app.layouts[USER] = deepcopy(self.link.layout)
        with self.assertRaisesRegex(ha.Problem, "selection_expired"):
            self.create(p)
        self.assertEqual(self.link.writes, [])

    def test_group_actual_report_and_visibility_must_match(self):
        for value in (dict(unit_of_measurement="%"), dict(device_class="humidity")):
            self.reset()
            p = self.preview()
            self.link.after_create = lambda: self.link.rows["states"][-1]["attributes"].update(value)
            self.assertEqual(self.create(p), {"status": "helper_uncertain"})
            self.assertEqual(len(self.link.writes), 1)

    def test_disconnect_after_create_is_uncertain_not_retryable(self):
        self.reset("timer", None, 1)
        p = self.preview()
        def lost_reply():
            raise ConnectionClosedError(None, None)
        self.link.after_create = lost_reply
        self.assertEqual(self.create(p), {"status": "helper_uncertain"})
        with self.assertRaisesRegex(ha.Problem, "expired"):
            self.create(p)
        self.assertEqual(len(self.link.writes), 1)


class GroupSummaryTests(unittest.TestCase):
    def group(self, kind="lux"):
        fixture = Synthetic(kind)
        domain = fixture.ids[0].split(".")[0]
        fixture.publish(domain, dict(name="Sammelsensor", entities=fixture.ids), "group", ENTRY)
        fixture.rows["entities"][-1]["labels"] = [TAG]
        return fixture.rows

    def summary(self, raw):
        view = ha.narrow(raw, MARKER)
        before = deepcopy((raw, view))
        result = helpers.group_summaries(raw, view, MARKER)
        self.assertEqual((raw, view), before)
        return result

    def expected(self, kind="lux", total=2, reported=2):
        return [dict(zone_id=ZONE, label_id=TAG, member_id="registry:"+"f"*32,
                     kind=kind, total=total, reported=reported)]

    def test_exact_native_group_only_no_member_ids_and_no_derived_value(self):
        for kind in ("presence", "lux", "temperature", "humidity"):
            with self.subTest(kind=kind):
                raw = self.group(kind)
                raw["states"][-1]["attributes"]["entity_id"].reverse()
                self.assertEqual(self.summary(raw), self.expected(kind))
        for state in raw["states"][1:]:
            state["attributes"]["unit_of_measurement"] = "°F"
            state["attributes"]["device_class"] = "temperature"
        self.assertEqual(self.summary(raw), self.expected("temperature"))

    def test_partial_reports_keep_denominator_and_valid_zero_or_off(self):
        for kind, value, marker in (("lux", "unknown", {}), ("temperature", "unavailable", {}),
                                    ("humidity", "101", {}), ("lux", "-1", {}),
                                    ("lux", "nan", {}), ("temperature", "1e9999", {}),
                                    ("lux", "0", {"restored": True}), ("presence", "off", {"assumed_state": None}),
                                    ("presence", "on", {"restored": 0}), ("presence", "unknown", {})):
            with self.subTest(kind=kind, value=value, marker=marker):
                raw = self.group(kind)
                raw["states"][1]["state"] = value
                raw["states"][1]["attributes"].update(marker)
                raw["states"][-1]["state"] = "unknown"
                self.assertEqual(self.summary(raw), self.expected(kind, reported=1))
                raw["states"][2]["state"] = "unavailable"
                self.assertEqual(self.summary(raw), self.expected(kind, reported=0))

    def test_exclude_non_native_unresolved_nested_foreign_or_inconsistent(self):
        for change in (lambda r: r["entities"][-1].update(platform="template"),
                       lambda r: r["entities"][-1].update(labels=[]),
                       lambda r: r["entities"][1].update(labels=["foreign"]),
                       lambda r: r["entities"][1].update(platform="group"),
                       lambda r: r["entities"][1].update(unique_id="outer"),
                       lambda r: r["entities"][1].update(hidden_by="user"),
                       lambda r: r["states"][1]["attributes"].update(entity_id=["sensor.nested"]),
                       lambda r: r["states"][1]["attributes"].update(device_class="humidity"),
                       lambda r: r["states"][1]["attributes"].pop("unit_of_measurement"),
                       lambda r: r["states"][-1]["attributes"].update(unit_of_measurement="°C"),
                       lambda r: r["states"][-1]["attributes"].update(entity_id=["sensor.outer"]*2),
                       lambda r: r["states"][-1]["attributes"].update(entity_id=["sensor.outer"]),
                       lambda r: r["states"][-1]["attributes"]["entity_id"].append("sensor.foreign"),
                       lambda r: r["states"][-1]["attributes"].pop("entity_id"),
                       lambda r: r["states"].pop(1)):
            with self.subTest(line=change.__code__.co_firstlineno):
                raw = self.group()
                change(raw)
                self.assertEqual(self.summary(raw), [])

    def test_shared_group_only_where_all_sources_are_members(self):
        raw = self.group()
        raw["labels"].append(dict(label_id="other"))
        raw["areas"].append(dict(area_id="elsewhere", labels=["other"]))
        raw["entities"].append(entity("binary_sensor.other", "b", "fixture", "other",
                                      "elsewhere", [MARKER, "other"]))
        raw["states"].append(dict(entity_id="binary_sensor.other", state="on",
                                  attributes=dict(device_class="presence")))
        for i in (1, 3):
            raw["entities"][i]["labels"].append("other")
        self.assertEqual(self.summary(raw), self.expected())
        raw["entities"][2]["labels"].append("other")
        self.assertCountEqual(self.summary(raw), self.expected() + [
            dict(self.expected()[0], zone_id="ha-zone-"+"b"*32, label_id="other")])

    def test_source_limit_is_inclusive_and_never_truncates(self):
        raw = self.group()
        sources = raw["states"][-1]["attributes"]["entity_id"]
        for n in range(3, 130):
            eid = "sensor.src_" + str(n)
            raw["entities"].append(dict(raw["entities"][1], entity_id=eid, id=f"{n:032x}", unique_id=eid))
            raw["states"].append(dict(raw["states"][1], entity_id=eid))
            sources.append(eid)
            if n == 128:
                self.assertEqual(self.summary(raw), self.expected(total=128, reported=128))
        self.assertEqual(self.summary(raw), [])
