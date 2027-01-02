"""One Supervisor Ingress entry for the installed Home Assistant App."""
import asyncio
from contextlib import asynccontextmanager
from hashlib import sha256
import json
import signal
import os
import ha_gateway
from urllib.parse import parse_qs, urlencode
from ha_user_data import Problem, owner, prefix
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import MappingProxyType
from typing import NamedTuple

VERSION = "0.1.0-alpha.206"
PORT = 8099
SUPERVISOR_PEER = "172.30.32.2"
ASSET_ROOT = Path(__file__).parent / "web"

# No tests, options, user grants or Python files are served.
ASSET_FILES = (
    "app-read-view.mjs",
    "bootstrap.mjs",
    "brain-anatomy-vertices-v1.bin",
    "brain-anatomy-indices-v1.bin",
    "brain-anatomy-segments-v1.json",
    "brain-anatomy-attribution-v1.txt",
    "brain-atlas.mjs",
    "brain-orbit.mjs",
    "brain-scene-bridge.mjs",
    "brain-scene-renderer.mjs",
    "brain-semantic-mesh.mjs",
    "house-overview-renderer.mjs",
    "house-state-overview.mjs",
    "ingress-openapi.json",
    "index.html",
    "connected.html",
    "connection-failed.html",
    "selection-expired.html",
    "ha-insights.mjs",
    "ha-camera.mjs",
    "ha-profile.mjs",
    "ha-actions.mjs",
    "ha-rules.mjs",
    "ha-member.mjs",
    "native-habitus-layout.js",
    "ha-zone-controls.mjs",
    "ha-room-pilot.mjs",
    "ha-zone-helpers.mjs",
    "ha-zone-data.mjs",
    "ha-network-map.mjs",
    "ha-presentation.mjs",
    "measurement-history-projection.mjs",
    "module-detail-renderer.mjs",
    "module-parameter-draft.mjs",
    "module-template-offer-card.mjs",
    "module_parameter_display.mjs",
    "native-helper-metadata-visual.mjs",
    "native-helper-metadata.mjs",
    "native-helper-module-card.mjs",
    "native-zone-snapshot.mjs",
    "passive-presentation-entry.mjs",
    "passive_rule_flow.mjs",
    "pilotsuite.css",
    "rule-flow-visual.mjs",
    "selected-zone-device-content.mjs",
    "selected-zone-layout-preview.mjs",
    "selected-zone-pane-assembly.mjs",
    "start.js",
    "stock-report-value-correspondence.mjs",
    "stock-scope-aliases.mjs",
    "stock-selected-zone-pane.mjs",
    "stock-zone-host-input.mjs",
    "styx-module-context.mjs",
    "template_offer.mjs",
    "w08-learning-attachment.mjs",
    "zone-device-inventory-visual.mjs",
    "zone-device-inventory.mjs",
    "zone-module-composition.mjs",
    "zone-module-pane-mount.mjs",
    "zone-module-view-lifecycle.mjs",
    "zone-native-inventory.mjs",
    "zone-role-reference.mjs",
)

CONTENT_TYPES = {
    ".bin": "application/octet-stream",
    ".txt": "text/plain; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
}
JSON_TYPE = "application/json; charset=utf-8"


class StaticResponse(NamedTuple):
    status: HTTPStatus
    content_type: str
    body: bytes


HEALTH = StaticResponse(
    HTTPStatus.OK, JSON_TYPE,
    json.dumps(dict(process="ok", data_readiness="unknown", version=VERSION)).encode() + b"\n",
)
READINESS = StaticResponse(
    HTTPStatus.OK, JSON_TYPE,
    json.dumps(dict(process_ready=True, static_assets_ready=True, data_readiness="unknown",
                    version=VERSION)).encode() + b"\n",
)
NOT_FOUND = StaticResponse(
    HTTPStatus.NOT_FOUND, "text/plain; charset=utf-8", b"Not found\n",
)


def load_assets():
    """Read precisely the packaged asset set before starting the listener."""
    responses = {}
    for filename in ASSET_FILES:
        path = ASSET_ROOT / filename
        body = path.read_bytes()
        if not body:
            raise ValueError(f"Empty packaged PilotSuite asset: {filename}")
        responses["/" + filename] = StaticResponse(
            HTTPStatus.OK, CONTENT_TYPES[path.suffix], body,
        )
    responses["/"] = responses["/index.html"]
    return MappingProxyType(responses)


def create_handler(assets, app=None):
    """Build the same ordinary static handler used by the package process."""
    workspace = ("/camera-still","/camera-live","/insights","/zone-services","/catalog","/events","/records","/preview","/execute","/styx","/rule-preview","/rule-create","/helper-preview","/helper-create")
    installed = isinstance(app, ha_gateway.InstalledApp)
    # Hash only immutable package bytes once at startup. A release change
    # invalidates the whole module graph, even for byte-identical files.
    validators = {}
    for name in ASSET_FILES:
        if not (name.endswith((".js", ".mjs", ".css")) or name in (
            "brain-anatomy-vertices-v1.bin", "brain-anatomy-indices-v1.bin",
            "brain-anatomy-segments-v1.json",
        )):
            continue
        entry = assets.get("/" + name)
        if entry and entry.status == HTTPStatus.OK:
            validators["/" + name] = f'"{VERSION}-{sha256(entry.body).hexdigest()}"'

    class PilotSuiteHandler(BaseHTTPRequestHandler):
        server_version = "PilotSuite"
        sys_version = ""

        def log_message(self, _format, *_args):
            # The startup log is sufficient for this static presentation.
            # Do not log request paths in this process.
            return

        def _reply(self, status, body, content_type=JSON_TYPE, destination=None, include_body=True, *, etag=None):
            self.send_response(status)
            if status != HTTPStatus.NOT_MODIFIED:
                self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "private, no-cache" if etag else "no-store")
            if etag:
                self.send_header("ETag", etag)
            self.send_header("Referrer-Policy", "strict-origin")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' blob:; media-src 'self'; base-uri 'none'; "
                             "frame-ancestors 'self'; object-src 'none'; form-action 'self'; "
                             "style-src 'self' 'unsafe-inline'")
            if destination:
                self.send_header("Location", destination)
            self.end_headers()
            if include_body:
                self.wfile.write(body)

        def _handle_data(self, path, query=""):
            # Both presentations re-use the same original-selection check.
            # Embedded dialogs use the standard JSON read, standalone forms redirect.
            redirect_form = path == "/original" and self.headers.get_content_type() != "application/json"
            try:
                if app is None:
                    raise Problem("configuration")
                if self.headers.get_all("Transfer-Encoding", []):
                    raise Problem("unsupported_transport")
                if installed:
                    if path in ("/callback", "/connect", "/disconnect"):
                        raise Problem("invalid_request")
                    user, scope = ha_gateway.actor(self.headers, form=redirect_form)
                else:
                    # Historical isolated OAuth fixtures only. main() never selects this path.
                    user = owner(self.headers)
                    if path == "/callback":
                        app.finish(user, prefix(self.headers), query)
                        return self._reply(303, b"", destination="./connected.html")
                    if self.headers.get_all("Origin", []) != [app.origin]:
                        raise Problem("origin_mismatch")
                    if path in workspace:
                        raise Problem("invalid_request")
                if path in ("/layout", "/history", "/original", *workspace):
                    sizes = self.headers.get_all("Content-Length", [])
                    limit = 512 * 1024 if path == "/layout" else 16384
                    if (len(sizes) != 1 or not sizes[0].isdecimal() or not 1 <= int(sizes[0]) <= limit):
                        raise Problem("invalid_request")
                    raw = self.rfile.read(int(sizes[0]))
                    if len(raw) != int(sizes[0]):
                        raise Problem("invalid_request")
                    if redirect_form:
                        if self.headers.get_content_type() != "application/x-www-form-urlencoded":
                            raise Problem("invalid_request")
                        args = parse_qs(raw.decode("ascii"), keep_blank_values=True, max_num_fields=5)
                        if any(len(v) != 1 for v in args.values()):
                            raise Problem("invalid_request")
                        result = app.detail(user, {k:v[0] for k,v in args.items()}, "original",
                                            **({"scope": scope} if installed else {}))
                        target = app.origin + "/?" + urlencode({"more-info-entity-id":result["entity_id"]})
                        return self._reply(303, b"", destination=target)
                    if (self.headers.get_content_type() != "application/json"
                            or self.headers.get("X-PilotSuite-View") != "zones"):
                        raise Problem("invalid_request")
                    data = json.loads(raw, object_pairs_hook=ha_gateway.unique_object)
                    if path in workspace:
                        result = app.workspace(user, scope, path, data)
                        return self._reply(200, json.dumps(result, allow_nan=False).encode())
                    result = (app.save_layout(user, data) if path == "/layout"
                              else app.detail(user, data, path[1:], **({"scope": scope} if installed else {})))
                    return self._reply(200, json.dumps(result, allow_nan=False).encode())
                if self.headers.get_all("Content-Length", []) not in ([], ["0"]):
                    raise Problem("invalid_request")
                if path == "/connect":
                    return self._reply(303, b"", destination=app.start(user, prefix(self.headers)))
                if self.headers.get("X-PilotSuite-View") != "zones":
                    raise Problem("invalid_request")
                if installed:
                    review = self.headers.get_all("X-PilotSuite-Label-Review", [])
                    if review and (path != "/snapshot" or review != ["extended"]):
                        raise Problem("invalid_request")
                    value = app.snapshot(user, scope=scope, windows=self.headers.get_all("X-PilotSuite-Window", []),
                                         **({"review": True} if review else {}))
                else:
                    value = app.snapshot(user) if path == "/snapshot" else app.disconnect(user)
                data = json.dumps(value, allow_nan=False, separators=(",", ":")).encode()
            except Exception as exc:
                message = str(exc) if isinstance(exc, Problem) else "ha_unavailable"
                if redirect_form:
                    return self._reply(303, b"", destination="./selection-expired.html")
                if path in ("/callback", "/connect"):
                    return self._reply(303, b"", destination="./connection-failed.html")
                return self._reply(409, json.dumps({"status": message}).encode())
            return self._reply(200, data)

        def do_POST(self):
            if self.path in ("/connect", "/snapshot", "/disconnect", "/layout", "/history", "/original", *workspace):
                self._handle_data(self.path)
            else:
                self._reply(NOT_FOUND.status, NOT_FOUND.body, NOT_FOUND.content_type)

        def do_GET(self):
            path, _, query = self.path.partition("?")
            if path == "/callback":
                self._handle_data(path, query)
            else:
                self._send_static(include_body=True)

        def do_HEAD(self):
            self._send_static(include_body=False)

        def _send_static(self, include_body):
            response = HEALTH if self.path == "/healthz" else (
                READINESS if self.path == "/readyz" else assets.get(self.path, NOT_FOUND))
            etag = validators.get(self.path)
            if etag:
                # GET and HEAD use weak comparison (RFC 9110 §13.1.2).
                condition = ",".join(self.headers.get_all("If-None-Match", []))
                if condition.strip() == "*" or any(
                    item.strip().removeprefix("W/") == etag for item in condition.split(",")
                ):
                    return self._reply(HTTPStatus.NOT_MODIFIED, b"", include_body=False, etag=etag)
            self._reply(response.status, response.body, response.content_type,
                        include_body=include_body, etag=etag)

    return PilotSuiteHandler


class ProcessProbe(BaseHTTPRequestHandler):
    """Container-local process status only. No app, assets or household data."""

    def log_message(self, _format, *_args):
        return

    def do_GET(self):
        reply = HEALTH if self.path == "/health" else NOT_FOUND
        self.send_response(reply.status)
        self.send_header("Content-Type", reply.content_type)
        self.send_header("Content-Length", str(len(reply.body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(reply.body)


class IngressHTTPServer(ThreadingHTTPServer):
    """Only the documented Supervisor peer reaches the application handler."""

    def verify_request(self, _request, client_address):
        return (
            type(client_address) is tuple
            and len(client_address) == 2
            and type(client_address[0]) is str
            and client_address[0] in (SUPERVISOR_PEER, "127.0.0.1")
            and type(client_address[1]) is int
            and 0 <= client_address[1] <= 65535
        )

    def finish_request(self, request, client_address):
        if client_address[0] == SUPERVISOR_PEER:
            super().finish_request(request, client_address)
        elif client_address[0] == "127.0.0.1":
            ProcessProbe(request, client_address, self)


async def serve(server, app=None):
    from pilotsuite.bundled_ollama import bundled_ollama, bundled_running

    loop = asyncio.get_running_loop()
    stop = asyncio.Event()
    signals = (signal.SIGTERM, signal.SIGINT)
    for sig in signals:
        loop.add_signal_handler(sig, stop.set)
    try:
        # Keep the existing private CPU process in the App lifetime. There is
        # no HTTP forwarding from this UI to its model or presentation ports.
        local = {}
        async with asynccontextmanager(bundled_ollama)(local):
            if app is not None:
                app.local_ready = lambda: bundled_running(local)
            if stop.is_set():
                return
            http = loop.run_in_executor(None, server.serve_forever)
            stopped = asyncio.create_task(stop.wait())
            try:
                await asyncio.wait((http, stopped), return_when=asyncio.FIRST_COMPLETED)
            finally:
                stopped.cancel()
                if not http.done():
                    await asyncio.to_thread(server.shutdown)
                await http
    finally:
        for sig in signals:
            loop.remove_signal_handler(sig)


def main():
    # Do not let the private model subprocess inherit the Core App credential.
    key = os.environ.pop("SUPERVISOR_TOKEN", None)
    os.environ.pop("HASSIO_TOKEN", None)
    # This proves environment hand-off only. Do not log request data or credentials.
    print("PilotSuite: HA app environment " + ("present" if key else "missing"), flush=True)
    assets = load_assets()
    try:
        options = json.loads(Path("/data/options.json").read_text())
        app = ha_gateway.InstalledApp(options, Path("/data/pilotsuite-panel"), key)
    except (OSError, ValueError, Problem):
        app = None
    # This is the ordinary internal container listener declared by the add-on
    # Ingress configuration, not a separately published host port.
    with IngressHTTPServer(("0.0.0.0", PORT), create_handler(assets, app)) as server:
        print(
            "PilotSuite: static assets ready; "
            "data readiness unknown.",
            flush=True,
        )
        if app and key:
            app.events.start(key)
        try:
            asyncio.run(serve(server, app))
        finally:
            if app and key:
                app.events.close()


if __name__ == "__main__":
    main()
