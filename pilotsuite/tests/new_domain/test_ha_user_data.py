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
        tests = Path(__file__).resolve().parents[1]
        defaults = yaml.safe_load((tests / "fixtures/alpha168_hermes_catalog.yaml").read_text())["options"]
        current = yaml.safe_load((tests.parent / "config.yaml").read_text())["options"]
        self.assertEqual(defaults["styx_hermes_catalog_key"], "")
        self.assertEqual(defaults["styx_hermes_catalog_ca"], "")
        self.assertIs(defaults["styx_hermes_manual_enabled"], False)
        self.assertEqual(defaults["styx_hermes_manual_profile"], "")
        legacy = dict(defaults, styx_hermes_manual_enabled=True,
                      styx_hermes_catalog_key="fictitious-legacy-value")
        for fields in (defaults, legacy, current, current | legacy):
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


class ContainerTests(unittest.TestCase):
    def setUp(self):
        self.server = runtime.IngressHTTPServer.__new__(runtime.IngressHTTPServer)
        self.server.RequestHandlerClass = runtime.create_handler({}, None)

    def call(self, ip, line):
        class Exchange:
            def __init__(self):
                self.body = bytearray()

            def makefile(self, *args):
                return BytesIO((line + " HTTP/1.0\r\nHost: localhost\r\n\r\n").encode())

            def sendall(self, data):
                self.body.extend(data)

        request = Exchange()
        addr = (ip, 12000)
        if not self.server.verify_request(request, addr):
            return None
        self.server.finish_request(request, addr)
        headers, body = bytes(request.body).split(b"\r\n\r\n", 1)
        return int(headers.split()[1]), body

    def test_local_probe_reports_process_only(self):
        self.assertEqual(self.call("127.0.0.1", "GET /health"), (200, runtime.HEALTH.body))
        self.assertEqual(json.loads(runtime.HEALTH.body)["data_readiness"], "unknown")

    def test_local_probe_is_separate_from_ingress(self):
        def trap(*_):
            self.fail("loopback reached the application")
        self.server.RequestHandlerClass = trap
        for line in ("GET /", "GET /health?data", "GET /readyz", "GET /healthz",
                     "GET /callback", "POST /history", "POST /connect", "POST /snapshot",
                     "POST /disconnect", "POST /original", "POST /layout", "POST /health"):
            with self.subTest(line=line):
                code, _ = self.call("127.0.0.1", line)
                self.assertIn(code, (404, 405, 501))

    def test_supervisor_entry_and_unrelated_peer(self):
        self.assertIsNone(self.call("192.0.2.1", "GET /health"))
        self.assertIsNone(self.call("127.0.0.2", "GET /"))
        self.assertEqual(self.call(runtime.SUPERVISOR_PEER, "GET /readyz"), (200, runtime.READINESS.body))
        self.assertEqual(self.call(runtime.SUPERVISOR_PEER, "GET /health")[0], 404)

    def test_pinned_offline_model_and_dormant_presentation_resources(self):
        docker = (Path(__file__).resolve().parents[2] / "Dockerfile").read_text()
        self.assertIn("COPY --from=styx_weights /opt/ollama-models/ /opt/ollama-models/", docker)
        self.assertIn("COPY --from=ollama_cpu /usr/bin/ollama /usr/bin/ollama", docker)
        self.assertIn("PILOTSUITE_CANONICAL_BUILD=1", docker)
        self.assertIn("pilotsuite/bundled_ollama.py", docker)
        self.assertIn("pilotsuite/stable_presentation_publisher.py", docker)
        self.assertNotIn("EXPOSE ", docker)
        self.assertEqual(docker.count("\nCMD "), 1)

    def test_only_one_model_is_in_the_image_context(self):
        import ast
        root = Path(__file__).resolve().parents[2]
        tag = "4b-instruct-2507-q4_K_M"
        names = [s for s in (root/".dockerignore").read_text().splitlines()
                 if s.startswith("!model-bundle/manifests/") and not s.endswith("/")]
        self.assertEqual(names, ["!model-bundle/manifests/qwen3/" + tag])
        tree = ast.parse((root/"model-bundle/fetch.py").read_text())
        manifests, = [ast.literal_eval(node.value) for node in tree.body
                      if isinstance(node, ast.Assign) and [t.id for t in node.targets] == ["MANIFESTS"]]
        self.assertEqual(list(manifests), [("qwen3", tag)])
