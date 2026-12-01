"""Fixed optical read in the isolated operator lab (never an HA adapter)."""
from collections import deque
from copy import copy
from html import escape
from pathlib import Path
from posixpath import basename, dirname, relpath
import sys

from aiohttp import web

from operator_room_evidence import ROOM_PATH
from pilotsuite.core import scoped_chat_evidence
from pilotsuite.core.settings import Settings
from pilotsuite.incident_api import NO_STORE, OPERATOR_ROOMS_ROUTE, _shell
from pilotsuite.service import PilotSuiteService

OPTICAL_PATH = ROOM_PATH + '/optical'
OPTICAL_ROUTE = 'synthetic-operator-optical-evidence'
CASES = {
    'valid': (OPTICAL_PATH, 'Gültige Lux-Messung'),
    'missing': (OPTICAL_PATH + '/missing', 'Messung fehlt'),
    'foreign_source': (OPTICAL_PATH + '/foreign-source', 'Fremde Messquelle'),
    'wrong_unit': (OPTICAL_PATH + '/wrong-unit', 'Falsch typisierte Messung'),
}
SOURCE_PATH = OPTICAL_PATH + '/source'
OPTICAL_READS = frozenset({SOURCE_PATH, *(path for path, _ in CASES.values())})


async def prepare_optical(root):
    tests = str(Path(__file__).resolve().parents[1] / 'pilotsuite' / 'tests')
    sys.path.insert(0, tests)
    try:
        from test_bound_run import AT, AUTOMATION
        from test_optical_observation import OpticalSource
    finally:
        sys.path.remove(tests)

    # Seed the exact previously reviewed native binding in a detached database.
    # Never start this service, its transport, or its workers.
    root.mkdir()
    service = PilotSuiteService(Settings(root, root / 'no-options.json', golden_zone_area_ids=(),
                                        ha_ws_url='ws://127.0.0.1:1', supervisor_token=''))
    await service.selections.initialize()
    seed = OpticalSource()
    await seed.seed(service)
    cases = {}
    for case in CASES:
        # All cases share the same saved scope and report, but do not mutate a shared
        # reader on each request. Only the optical input and its case revision vary.
        source = copy(seed)
        source.reads = deque(maxlen=1)
        source.select_case(case)
        (view,) = source.catalog()
        cases[case] = (source, {'view': view.id, 'revision': view.revision, 'selected_at': AT},
                       (view.scope.zone_id, AUTOMATION))
    return service.context, cases


def _time(value):
    value = escape(value)
    return f'<time datetime="{value}">{value}</time>'


def _measurement(evidence, observation):
    value = str(observation['value']).replace('.', ',')
    return (f'{value} lx · Quelle <code>{escape(observation["source_id"])}</code> · '
            f'Messzeit (UTC) {_time(observation["measured_at"])} · '
            f'Belegrevision <code>{escape(evidence["revision"])}</code> · '
            f'Fundstelle <code>{escape(observation["evidence_ref"])}</code>')


def register_optical(app, archive, cases):
    def href(request, target):
        target = str(target)
        directory = dirname(request.path)
        if target.endswith('/'):
            return relpath(target, directory) + '/'
        # Keep the terminal page segment; browsers turn a bare “.”/“..” into
        # a slash-terminated directory URL rather than the named route.
        parent = relpath(dirname(target), directory)
        return basename(target) if parent == '.' else parent + '/' + basename(target)

    def link(request, route, title):
        target = app.router[route].url_for()
        return f'<a href="{escape(href(request, target))}">{escape(title)}</a>'

    def page(request, title, contents):
        workspace = app.router['pilot-workspace'].url_for()
        return web.Response(text=_shell(title, contents, workspace, inventory=True,
                                       href=lambda target: href(request, target)),
                            content_type='text/html', headers=NO_STORE)

    def route(case):
        return OPTICAL_ROUTE if case == 'valid' else OPTICAL_ROUTE + '-' + case.replace('_', '-')

    async def read_case(case):
        source, selection, inspector = cases[case]
        result = await scoped_chat_evidence.answer(source, archive, selection, '', inspector=inspector)
        return result['evidence_view']

    async def read_source(request):
        evidence = await read_case('valid')
        observation = evidence.get('optical_observation', {})
        if observation.get('status') != 'observed':
            raise web.HTTPNotFound(headers=NO_STORE)
        contents = (f'<p>{_measurement(evidence, observation)}</p>'
                    f'<p>Teilraum <code>{escape(evidence["scope"]["area_id"])}</code> (synthetisch) · '
                    f'Lauf <code>{escape(evidence["run_id"])}</code> · '
                    f'gültig zum Stichtag (UTC) {_time(observation["as_of"])}</p>'
                    '<p>Keine Aussage über Schaltursache oder physische Wirkung.</p>'
                    f'<p>{link(request, OPTICAL_ROUTE, "Zurück zum optischen Lichtbeleg")}</p>')
        return page(request, 'Fundstelle · Lux-Messung', contents)

    def reader(case):
        async def read(request):
            evidence = await read_case(case)
            observation = evidence.get('optical_observation')
            if observation is None:
                raise web.HTTPNotFound(text='Der gebundene Laborbeleg ist nicht verfügbar.', headers=NO_STORE)
            title = CASES[case][1]
            parts = [f'<h2>{escape(title)}</h2>',
                     '<p>Eigenständiger synthetischer Teilraum; kein Beleg für Küche, Bad oder den Bestand.</p>',
                     '<dl><dt>Rollenziel (Laborvorgabe)</dt><dd>42 % · kein Messwert</dd>']
            comparison = evidence.get('passive_comparison', {})
            expected = {'on': 'an', 'off': 'aus'}.get(comparison.get('expected'))
            if expected is not None:
                parts.append(f'<dt>Soll (erwartete Rückmeldung)</dt><dd>„{expected}“</dd>')
            parts.append('<dt>Schaltauftrag</dt><dd>Schaltauftrag nicht belegt.</dd>')
            reports = [f'{escape(row["text"])} · {_time(row["timestamp"])} · '
                       f'<code>{escape(row["ref"])}</code>' for row in evidence['evidence']
                       if row['kind'] == 'device_report']
            parts.append('<dt>Gerätemeldung</dt><dd>' + ('; '.join(reports) or 'Nicht belegt.') + '</dd>')
            if observation['status'] == 'observed':
                measurement = (_measurement(evidence, observation) + ' · '
                               + link(request, OPTICAL_ROUTE + '-source', 'Fundstelle: Lux-Messung'))
            else:
                measurement = 'Optische Messlücke offen: kein gültiger Lux-Beleg.'
            parts.append(f'<dt>Optischer Istbeleg</dt><dd>{measurement}</dd></dl>'
                         '<p>Prozent und Lux sind getrennte Angaben. '
                         'Keine Aussage zur Schaltursache. Physische Wirkung ist nicht belegt.</p>')
            navigation = ''.join(f'<li>{link(request, route(other), label)}</li>'
                                 for other, (_, label) in CASES.items() if other != case)
            parts.append(f'<nav aria-label="Optische Laborvarianten"><ul>{navigation}</ul></nav>'
                         f'<p>{link(request, OPERATOR_ROOMS_ROUTE, "Zurück zu Küche und Bad")}</p>')
            return page(request, 'Optischer Lichtbeleg', ''.join(parts))
        return read

    for case, (path, _) in CASES.items():
        app.router.add_get(path, reader(case), name=route(case), allow_head=False)
    app.router.add_get(SOURCE_PATH, read_source, name=OPTICAL_ROUTE + '-source', allow_head=False)
