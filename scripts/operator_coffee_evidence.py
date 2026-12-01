"""One fixed coffee incident in the local, read-only operator walkthrough."""
from html import escape
from pathlib import Path
from posixpath import split
import re

from aiohttp import web

from pilotsuite.core.incident_evidence import Grant, Kind, Scope, Snapshot, VOCABULARY, diagnose, visible_events
from pilotsuite.incident_api import NO_STORE, SyntheticAccess, _not_found, _relative_href, _shell, evidence_receipt_body
from pilotsuite.workspace_api import INVENTORY_ROUTE

COFFEE_PATH = '/inspector/coffee'
RECEIPT_PATH = COFFEE_PATH + r'/sources/{digest:[0-9a-f]{64}}/{event:[0-9a-f]{32}}'
RECEIPT_READ = re.compile(COFFEE_PATH + r'/sources/[0-9a-f]{64}/[0-9a-f]{32}')
INSPECTOR_ROUTE = 'operator-coffee-inspector'
RECEIPT_ROUTE = 'operator-coffee-source'
FULL = 'ca000000000000000000000000000001'
PARTIAL = 'ca000000000000000000000000000002'
INCIDENT = 'ca400000000000000000000000000001'
PIN = 'f1c7ebf24313d049b1539bfb35ef2696ebcc09d50f5b86fe8804fd3845a83e0e'
ENTRY = f'{COFFEE_PATH.lstrip("/")}?window={FULL}'

STAGES = (
    (Kind.SENSOR_WET, 'Auslösung · Sensorsignal', 'Kein Sensorsignal in diesem Belegfenster.'),
    (Kind.PROTECTION_REQUESTED, 'Schutzentscheidung', 'Keine Schutzentscheidung in diesem Belegfenster.'),
    (Kind.PROTECTION_CALL, 'Befehlsaufruf', 'Kein Befehlsaufruf in diesem Belegfenster belegt.'),
    (Kind.DEVICE_OFF, 'Gerätebericht', 'Kein Gerätebericht in diesem Belegfenster. Der Gerätezustand bleibt offen.'),
    (Kind.DISPATCH_LOGGED, 'Versandprotokoll', 'Kein Versandprotokoll in diesem Belegfenster. Ob versandt wurde, bleibt offen.'),
    (Kind.ACK_RECORDED, 'Quittierungsprotokoll', 'Kein Quittierungsbeleg in diesem Belegfenster. Ob quittiert wurde, bleibt offen.'),
)
LIMIT = ('<p><strong>Keine Live-Alarmanzeige.</strong> Feste synthetische Belege, keine Haushaltsdaten. '
         'Sie belegen keine physische Schaltwirkung, keine Freigabe zur Wiederinbetriebnahme '
         'und keinen Hersteller-Alarmstatus. Die Trockenfrist der nativen Schutzregel '
         'wird hier weder geprüft noch geändert.</p>')


def register_coffee(app, role):
    if role != 'operator':
        raise ValueError('Coffee evidence requires the isolated operator inventory profile')
    snapshot = Snapshot.load(Path(__file__).with_name('coffee_incident_fixture.json').read_bytes(), PIN)
    scope = Scope('ca500000000000000000000000000001', 'ca600000000000000000000000000001')
    access = SyntheticAccess(snapshot, Grant(role, scope, '2026-01-01T10:00:00Z', '2026-01-01T10:10:00Z'))

    def select(request):
        choice = request.query.get('window')
        if len(request.query) == 1 and choice in (FULL, PARTIAL):
            for window in access.windows(request):
                if window.id == choice and window.incident.id == INCIDENT:
                    return window
        raise _not_found()

    def target(request, route, **keys):
        # Keep the final filename literal: '../..?window=…' would add a slash
        # when a browser resolves an ancestor that is also an exact route.
        directory, leaf = split(str(app.router[route].url_for(**keys)))
        return _relative_href(request, directory + '/') + leaf

    def page(request, title, body):
        return web.Response(text=_shell(title, LIMIT + body, app.router['pilot-workspace'].url_for(),
                                        inventory=True, href=lambda path: _relative_href(request, path),
                                        product='PilotSuite'), content_type='text/html', headers=NO_STORE)

    async def inspect(request):
        window = select(request)
        events = visible_events(window)
        edges, _ = diagnose(events)
        here = target(request, INSPECTOR_ROUTE)
        other, label = ((PARTIAL, 'Verkürztes Beispiel öffnen') if window.id == FULL
                        else (FULL, 'Vollständiges Beispiel öffnen'))
        preview = escape(target(request, INVENTORY_ROUTE))
        rows = []
        for kind, heading, gap in STAGES:
            items = []
            for event in events:
                if event.kind != kind:
                    continue
                receipt = target(request, RECEIPT_ROUTE, digest=snapshot.digest, event=event.id)
                items.append(f'<p>{escape(VOCABULARY[kind][1])} · <time datetime="{event.at}">{event.at}</time> '
                             f'<a href="{escape(receipt)}?window={window.id}">Fundstelle: {heading}</a></p>')
            content = ''.join(items) if items else f'<p>{gap}</p>'
            rows.append(f'<dt><strong>{heading}</strong></dt><dd>{content}</dd>')
            if kind == Kind.DISPATCH_LOGGED:
                rows.append('<dt><strong>Handyempfang</strong></dt><dd><p>Empfang am Handy nicht belegt.</p></dd>')
        cause = ('Die Entscheidungsspur bindet das Sensorsignal als Auslöser der Schutzanforderung.' if edges
                 else 'Ein Auslöser der Schutzanforderung ist in diesem Ausschnitt nicht belegt.')
        body = (f'<nav aria-label="Kaffeeschutz-Belegfenster"><p><a href="{preview}">Zur Bestandsvorschau</a> · '
                f'<a href="{escape(here)}?window={other}">{label}</a></p></nav>'
                f'<article><h2>{escape(window.incident.label)} · {escape(window.label)}</h2>'
                f'<p>Belegfenster (UTC, Ende ausgeschlossen): <time datetime="{window.start}">{window.start}</time> '
                f'bis <time datetime="{window.end}">{window.end}</time></p>'
                f'<p>{cause}</p><dl>{"".join(rows)}</dl></article>')
        return page(request, 'Bestandsinspektor · Kaffeeschutz', body)

    async def receipt(request):
        window = select(request)
        if request.match_info['digest'] != snapshot.digest:
            raise _not_found()
        event = next((event for event in visible_events(window) if event.id == request.match_info['event']), None)
        if event is None:
            raise _not_found()
        back = target(request, INSPECTOR_ROUTE)
        return page(request, 'Kaffeeschutz · Quellbeleg', evidence_receipt_body(event, snapshot.digest)
                    + f'<p><a href="{escape(back)}?window={window.id}">Zurück zum Belegfenster</a></p>')

    app.router.add_get(COFFEE_PATH, inspect, name=INSPECTOR_ROUTE)
    app.router.add_get(RECEIPT_PATH, receipt, name=RECEIPT_ROUTE)
