"""Read-only renderer for the reviewed synthetic G1/G7 fixture, never an import API."""
from html import escape
from pathlib import Path
import sys

from aiohttp import web

from pilotsuite.zone_adoption import read_adoption
from pilotsuite.incident_api import OPERATOR_ROOMS_ROUTE
from pilotsuite.workspace_api import INVENTORY_ROUTE


PREVIEW_PATH = '/inventory-preview'


async def prepare_inventory(root):
    # Reuse the exact regression seed rather than maintain another fixture registry.
    tests = str(Path(__file__).resolve().parents[1] / 'pilotsuite' / 'tests')
    sys.path.insert(0, tests)
    try:
        from test_inventory_preview import seed
    finally:
        sys.path.remove(tests)
    snapshot, registry, manifest, zones = await seed(root)
    projection = read_adoption(snapshot, source_instance=manifest['source_instance'],
                               ha_instance=manifest['ha_instance'], registry=registry, manifest=manifest)
    return projection, frozenset(zones.values())


def _reference_label(row):
    if isinstance(row, str):
        return row
    return (row.get('entity_id') or row.get('identity', {}).get('entity_id')
            or row.get('area_id') or row.get('label_id') or 'Gespeicherter Verweis')


def _rows(group, names):
    reasons = {'identity_replaced': 'Identität ersetzt',
               'conflicting_explicit_bindings': 'Widersprechende gespeicherte Zuordnungen',
               'source_missing': 'In der Quelle nicht vorhanden',
               'stable_identity_missing': 'Stabile Identität fehlt'}
    rows = []
    for ref in group['items']:
        source = ref['source']
        origin = f'{names[source["zone_id"]]} · {source["zone_id"]} · Revision {source["revision"]}'
        reason = ref['reason'] or 'Ungeklärter Verweis'
        result = ('<code>' + escape(_reference_label(ref['resolved'])) + '</code>' if ref['resolved'] is not None
                  else f'{escape(reasons.get(reason, reason))} · <strong>Nicht zugeordnet</strong>')
        rows.append(f'<li><p>{escape(origin)}</p><p><code>{escape(_reference_label(ref["saved"]))}</code>'
                    f' → {result}</p><code>{escape(source["locator"])}</code></li>')
    return ''.join(rows)


def register_inventory(app, projection, *, coffee_entry=None):
    # No request can supply another source, scope, target, manifest or projection.
    preview = projection['preview']
    if (projection['authority'] != 'mapping_only' or preview['coverage']['status'] != 'complete'
            or preview['execution'] != {'allowed': False, 'actions': []}):
        raise ValueError('A complete, read-only synthetic inventory preview is required')
    counts = preview['coverage']['observed']
    names = {entry['zone_id']: entry['name'] for entry in preview['inventory']['habitus_zones']}
    titles = {'unique': 'Eindeutige Zuordnungen', 'already_matching': 'Bereits passend',
              'conflict': 'Offene Konflikte', 'missing_or_unresolved': 'Fehlende oder ungeklärte Verweise'}
    sections = []
    for key, title in titles.items():
        group = preview['references'][key]
        sections.append(f'<section aria-labelledby="{key}"><h2 id="{key}">{title}</h2>'
                        f'<p>{group["count"]} Verweise</p><ul>{_rows(group, names)}</ul></section>')
    summary = ' · '.join(f'{counts[key]} {label}' for key, label in (
        ('habitus_zones', 'Habituszonen'), ('native_areas', 'HA-Bereiche'), ('entities', 'Entitäten')))
    revision = escape(projection['registry_source']['revision'])
    rooms = ('<p><a href="chat/room-evidence">Küche und Bad in Styx öffnen</a></p>'
             if OPERATOR_ROOMS_ROUTE in app.router else '')
    coffee = (f'<p><a href="{escape(coffee_entry)}">Synthetische Kaffeeschutz-Diagnose öffnen</a></p>'
              if coffee_entry is not None else '')
    body = ('<!doctype html><html lang="de"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width, initial-scale=1">'
            '<link rel="stylesheet" href="assets/styles.css"><title>Geprüfte Bestandsvorschau · PilotSuite</title>'
            '</head><body class="house-chat"><header class="topbar"><h1>Bestandsvorschau</h1>'
            '<a href="./">Meine Zonen</a></header><main class="panel">'
            '<p>Synthetischer Bestand · Nur lesen · Nichts wird gebunden oder bestätigt.</p>'
            f'<p>{summary} · Registry-Revision <code>{revision}</code></p>'
            '<p>Eine eindeutige Referenz zeigt dieselbe stabile Identität unter dem aktuellen Namen. '
            'Ein offener Konflikt bleibt nicht zugeordnet; der gespeicherte Verweis ist kein wirksames Ziel.</p>'
            '<p>SoundCloud ist ein eigener Diagnosefall mit separat gepinnter Soll- und Laufspur. '
            'Die Bestandsvorschau belegt keine Ausführung oder Player-Rückmeldung.</p>'
            '<p><a href="chat/soundcloud">SoundCloud-Diagnose öffnen</a></p>'
            + rooms + coffee + ''.join(sections) + '</main></body></html>')

    async def inventory(_request):
        return web.Response(text=body, content_type='text/html', headers={'Cache-Control': 'no-store'})

    app.router.add_get(PREVIEW_PATH, inventory, name=INVENTORY_ROUTE)
