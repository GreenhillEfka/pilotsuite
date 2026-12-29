"""Synthetic Ingress and HA contract checks. No sockets or real HA data."""
from email.message import Message
from io import BytesIO
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlencode, urlsplit

import ha_user_data as ha
import pilotsuite_runtime as runtime

USER = "1" * 32
SECOND = "2" * 32
ORIGIN = "https://house.example"
PREFIX = "/api/hassio_ingress/fictitious"


def sample():
    labels = [{"label_id": l, "name": l} for l in ("habitus_zone", "Flur", "unrelated")]
    entities, states = [], []
    def add(eid, labels, state, attrs):
        entities.append(dict(entity_id=eid, id=str(len(entities) + 1) * 32, labels=labels,
                             area_id="test", disabled_by=None, hidden_by=None, unique_id="omit-me"))
        states.append(dict(entity_id=eid, state=state, attributes=dict(attrs, ignored="omit-me")))
    add("binary_sensor.anchor", ["habitus_zone", "Flur"], "on", {"device_class":"occupancy"})
    add("sensor.temp", ["Flur"], "0", {"device_class":"temperature", "unit_of_measurement":"°C"})
    add("sensor.only_elsewhere", ["unrelated"], "omit-me", {})
    return dict(labels=labels, entities=entities, states=states, devices=[],
                areas=[dict(area_id="test", temperature_entity_id="sensor.temp", humidity_entity_id=None)])


class Wire:
    def __init__(self, actor=USER):
        self.actor = actor
        self.commands = []
        self.pending = {"type":"auth_required"}

    def send(self, raw):
        m = json.loads(raw)
        if m["type"] == "auth":
            self.pending = {"type":"auth_ok"}
            return
        self.commands.append(m["type"])
        rows = sample()
        results = {name: rows[key] for key, name in ha.READS}
        results["auth/current_user"] = {"id": self.actor}
        self.pending = dict(type="result", success=True, id=m["id"], result=results[m["type"]])

    def recv(self, timeout):
        return json.dumps(self.pending)

    def __enter__(self):
        self.pending = {"type":"auth_required"}
        return self

    def __exit__(self, *_):
        return False


class DataTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name) / "app"
        self.options = dict(ha_url=ORIGIN)
        self.app = ha.HomeAssistant(self.options, self.folder)
        self.wire = Wire()
        mock = patch.object(ha, "connect", return_value=self.wire)
        self.ws = mock.start()
        self.addCleanup(mock.stop)
        fake = patch.object(ha, "form", return_value=dict(access_token="fictitious-access",
                                                         refresh_token="fictitious-refresh"))
        self.form = fake.start()
        self.addCleanup(fake.stop)

    def begin(self):
        target = urlsplit(self.app.start(USER, PREFIX))
        self.assertEqual(target.netloc, "house.example")
        q = parse_qs(target.query)
        self.assertEqual(q["redirect_uri"], [ORIGIN+PREFIX+"/callback"])
        self.assertEqual(q["code_challenge_method"], ["S256"])
        self.assertNotIn("code_verifier", q)
        return urlencode({"code":"synthetic-code", "state":q["state"][0]})

    def test_inactive_legacy_hermes_fields_are_not_a_personal_connection(self):
        import yaml
        defaults = yaml.safe_load((Path(__file__).resolve().parents[2] / "config.yaml").read_text())["options"]
        self.assertEqual(defaults["styx_hermes_catalog_key"], "")
        self.assertEqual(defaults["styx_hermes_catalog_ca"], "")
        self.assertIs(defaults["styx_hermes_manual_enabled"], False)
        self.assertEqual(defaults["styx_hermes_manual_profile"], "")
        for fields in (defaults, dict(defaults, styx_hermes_manual_enabled=True,
                                       styx_hermes_catalog_key="fictitious-legacy-value")):
            app = ha.HomeAssistant(dict(fields, ha_url=ORIGIN), self.folder)
            with self.assertRaisesRegex(ha.Problem, "^approval_required$"):
                app.snapshot(USER)
            self.ws.assert_not_called()
            self.form.assert_not_called()

    def test_explicit_approval_reopen_same_user_no_second_login(self):
        q = self.begin()
        self.app.finish(USER, PREFIX, q)
        with self.assertRaisesRegex(ha.Problem, "approval_required"):
            self.app.finish(USER, PREFIX, q)
        self.assertEqual(self.wire.commands, ["auth/current_user"])
        self.assertEqual(self.app._file(USER).stat().st_mode & 0o777, 0o600)
        reopened = ha.HomeAssistant(self.options, self.folder)
        result = reopened.snapshot(USER)
        self.assertEqual(result["status"], "supplied")
        self.assertEqual(self.wire.commands[1:], ["auth/current_user", "config/label_registry/list",
            "config/entity_registry/list", "config/area_registry/list", "config/device_registry/list", "get_states"])
        self.assertEqual(self.form.call_args.args[2]["grant_type"], "refresh_token")
        self.assertNotIn("omit-me", json.dumps(result))
        self.assertNotIn("fictitious-", json.dumps(result))
        self.assertEqual(result["rows"]["states"][1]["state"], "0")
        self.assertEqual(len(result["rows"]["entities"]), 2)
        reopened.disconnect(USER)
        self.assertEqual(self.form.call_args.args[1], "/auth/revoke")
        with self.assertRaisesRegex(ha.Problem, "approval_required"):
            reopened.snapshot(USER)

    def test_different_ha_account_cannot_bind(self):
        self.wire.actor = SECOND
        with self.assertRaisesRegex(ha.Problem, "owner_mismatch"):
            self.app.finish(USER, PREFIX, self.begin())
        self.assertEqual(self.wire.commands, ["auth/current_user"])
        self.assertFalse(self.app._file(USER).exists())

    def test_changed_account_cannot_receive_any_data(self):
        self.app.finish(USER, PREFIX, self.begin())
        with self.assertRaisesRegex(ha.Problem, "approval_required"):
            self.app.snapshot(SECOND)
        self.wire.actor = SECOND
        with self.assertRaisesRegex(ha.Problem, "owner_mismatch"):
            self.app.snapshot(USER)
        self.assertEqual(self.wire.commands, ["auth/current_user"] * 2)

    def test_missing_user_and_bad_context_no_reads(self):
        with self.assertRaisesRegex(ha.Problem, "owner_unknown"):
            ha.owner(Message())
        q = self.begin()
        for actor, base, query in [(SECOND, PREFIX, q), (USER, PREFIX+"2", q), (USER, PREFIX, q+"&code=other")]:
            with self.assertRaises(ha.Problem):
                self.app.finish(actor, base, query)
        self.form.assert_not_called()
        self.ws.assert_not_called()

    def test_refresh_revocation_clears_grant_and_no_fallback(self):
        self.app.finish(USER, PREFIX, self.begin())
        self.form.side_effect = ha.Problem("approval_required")
        with self.assertRaises(ha.Problem):
            self.app.snapshot(USER)
        self.assertFalse(self.app._file(USER).exists())
        self.assertEqual(self.wire.commands, ["auth/current_user"])

    def test_ambiguous_and_hidden_rows_do_not_confirm_a_zone(self):
        s = sample()
        s["entities"].append(dict(s["entities"][0], id="8"*32, entity_id="binary_sensor.hidden", hidden_by="user"))
        self.assertEqual(ha.narrow(s, "habitus_zone")["states"], [])
        s["states"].append(s["states"][0])
        with self.assertRaises(ha.Problem):
            ha.narrow(s, "habitus_zone")

    def test_real_handler_in_memory_through_approval_and_snapshot(self):
        handler = runtime.create_handler({}, self.app)
        def request(path, method="POST", who=USER):
            h = handler.__new__(handler)
            h.headers = Message()
            for k, v in {"Origin":ORIGIN,"X-Remote-User-Id":who,"X-Forwarded-Prefix":PREFIX,
                         "X-PilotSuite-View":"zones","Content-Length":"0"}.items():
                h.headers[k] = v
            h.request_version = "HTTP/1.1"
            h.requestline = method+" "+path+" HTTP/1.1"
            h.path = path
            h.command = method
            h.wfile = BytesIO()
            getattr(h, "do_"+method)()
            headers, raw = h.wfile.getvalue().split(b"\r\n\r\n", 1)
            self.assertIn(b"Cache-Control: no-store", headers)
            return headers.decode(), raw
        self.assertEqual(json.loads(request("/snapshot")[1])["status"], "approval_required")
        hdr, _ = request("/connect")
        location = hdr.split("Location: ")[1].splitlines()[0]
        state = parse_qs(urlsplit(location).query)["state"][0]
        hdr, _ = request("/callback?"+urlencode({"state":state, "code":"synthetic"}), "GET")
        self.assertIn("Location: ./connected.html", hdr)
        wire = request("/snapshot")[1]
        self.assertNotIn(b"fictitious-", wire)
        self.assertEqual(json.loads(wire)["status"], "supplied")
        self.assertEqual(json.loads(request("/snapshot",who=SECOND)[1])["status"], "approval_required")
        self.assertEqual(json.loads(request("/disconnect")[1])["status"], "disconnected")
