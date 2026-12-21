"""Generate an inert reference from the canonical App router without starting it."""
import argparse
import json
from pathlib import Path
import tempfile

from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings
from pilotsuite.swagger_api import reviewed_openapi

OUTPUT = Path(__file__).resolve().parents[1] / "custom_components/pilotsuite_single_action/swagger_native/app-openapi.json"


def request_schema(properties, required):
    return {"required": True, "content": {"application/json": {
        "schema": {"type": "object", "additionalProperties": False,
                   "required": required, "properties": properties}}}}


def export():
    # Build exactly the production router (no lab fixtures, environment or credentials).
    # Starting the aiohttp application or contacting a provider is unnecessary.
    with tempfile.TemporaryDirectory(prefix="ps-app-schema-") as directory:
        root = Path(directory)
        app = create_app(Settings(data_dir=root, options_path=root / "options.json",
                                  canonical_build=True, supervisor_token="", ingress_allowed_peers=()))
        spec = reviewed_openapi(app)
    paths = spec["paths"]
    chat = paths["/api/v1/chat"]["post"]
    chat["summary"] = "Styx-Chat im PilotSuite-App-Build"
    chat["description"] = (
        "Der dokumentierte Produktpfad verwendet eine einzelne Nachricht, den Konfigurationsstand "
        "aus GET /api/v1/chat/settings und ausdrückliche Cloud-Zustimmung. Für die App gilt "
        "X-PilotSuite-Chat: 1, JSON und Same-Origin. Kein Zugriff auf Home-Assistant-Geräte. "
        "Diese Referenz führt den Endpunkt nicht aus.")
    chat["requestBody"] = request_schema({
        "messages": {"type": "array", "minItems": 1, "maxItems": 1,
                     "items": {"type": "object", "additionalProperties": False,
                               "required": ["role", "content"], "properties": {
                                   "role": {"type": "string", "enum": ["user"]},
                                   "content": {"type": "string", "minLength": 1, "maxLength": 4000}}}},
        "cloud_consent": {"type": "boolean"},
        "settings_revision": {"type": "string"},
        "default_local_model": {"type": "string", "description": "Nur ohne gewähltes Primärmodell; muss zugelassen sein."},
    }, ["messages", "cloud_consent", "settings_revision"])

    provider = paths["/api/v1/chat/settings"]
    provider["get"]["summary"] = "Styx-Konfiguration und Auswahlstand lesen"
    provider["put"]["summary"] = "Primärmodell und Fallback konfigurieren"
    # _preferences explicitly checks nullable selections with exactly provider/model.
    selection = {"type": "object", "nullable": True, "additionalProperties": False,
                 "required": ["provider", "model"], "properties": {
                     "provider": {"type": "string"}, "model": {"type": "string"}}}
    provider["put"]["requestBody"] = request_schema({
        "primary": selection, "fallback": selection,
        "settings_revision": {"type": "string", "description": "Aktueller App-Konfigurationsstand."},
    }, ["primary", "fallback"])
    paths["/api/v1/chat/models"]["get"]["summary"] = "Verfügbare Styx-Modelle des App-Builds"

    spec["info"]["title"] = "PilotSuite-App REST · Referenz"
    spec["info"]["description"] = (
        "Statischer Stand des kanonischen App-Routers. Verfügbarkeit zur Laufzeit hängt von "
        "Konfiguration, Anbieter, Quellen, Zuordnung und Rechten ab. Lab-Routen sind nicht enthalten. "
        "Keine Operation ist in dieser Hausansicht ausführbar.")
    spec.pop("servers", None)
    spec.pop("components", None)
    spec.pop("security", None)
    for methods in paths.values():
        for operation in methods.values():
            if operation["x-pilotsuite-try"]:
                operation["description"] = operation["description"].replace(
                    "Expliziter REST-Lesetest verfügbar.", "Im App-Build geprüft; hier nur Referenz.")
            operation["x-pilotsuite-try"] = False
    spec["x-pilotsuite-coverage"].update(reviewed_read_tests=0, mode="reference-only",
                                          scope="canonical-app-build")
    return json.dumps(spec, ensure_ascii=False, sort_keys=True, indent=2) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    rendered = export()
    previous = OUTPUT.read_text(encoding="utf-8") if OUTPUT.exists() else None
    if args.check:
        if previous != rendered:
            raise SystemExit("Native App-REST reference stale; run scripts/sync_native_app_openapi.py.")
    elif previous != rendered:
        if previous is not None:
            with tempfile.NamedTemporaryFile(dir=OUTPUT.parent, prefix=OUTPUT.name+".",
                                             suffix=".bak", delete=False, mode="w", encoding="utf-8") as backup:
                backup.write(previous)
        OUTPUT.write_text(rendered, encoding="utf-8")
