"""Opt-in Styx incident read surface. The lab principal is set at app creation."""
from dataclasses import asdict, dataclass
from html import escape
from pathlib import Path
from posixpath import dirname, relpath

from aiohttp import web

from pilotsuite.core.incident_evidence import Grant, Kind, Scope, Snapshot, VOCABULARY, diagnose, opaque, visible_events
from pilotsuite.soundcloud_favorite import FavoriteEvidence, favorite_section
from pilotsuite.soundcloud_lab import EmptySoundCloudWindow, MEDIA_TEXT, REPORT_STATES, SoundCloudLab
from pilotsuite.workspace_api import INVENTORY_ROUTE

PIN = '1a36cbf90e23369d6cedef02aabd3061d9b8ec0121d12cbaaa23d52ebea25690'
DEMO_SCOPE = Scope('a4fab256a2ca4df49063132f355384fc', '5eb67ddeadfe408ebe6a206030330adc')
NO_STORE = {'Cache-Control': 'no-store'}
OPERATOR_ROOMS_ROUTE = 'synthetic-operator-room-evidence'
SOUNDCLOUD_INSPECTOR_ROUTE = 'synthetic-soundcloud-inspector'
SOUNDCLOUD_INSPECTOR_PATH = '/inspector/soundcloud'


@dataclass(frozen=True, slots=True)
class SyntheticAccess:
    snapshot: Snapshot
    grant: Grant
    soundcloud: SoundCloudLab | EmptySoundCloudWindow | None = None
    favorite: FavoriteEvidence | None = None

    def __post_init__(self):
        if self.soundcloud is not None and self.snapshot != self.soundcloud.snapshot:
            raise ValueError('SoundCloud authority must match the incident snapshot')

    def windows(self, request):
        # Never trust a supplied subject, grant, Host alias or proxy IP.
        socket = request.transport.get_extra_info('sockname') if request.transport else None
        if (request.remote != '127.0.0.1' or not socket or socket[0] != '127.0.0.1'
                or request.host != f'127.0.0.1:{socket[1]}'
                or request.headers.get('Sec-Fetch-Site') not in (None, 'none', 'same-origin')):
            return ()
        return tuple(window for window in self.snapshot.windows if self.grant.permits(window))


def synthetic_access(role):
    data = Path(__file__).with_name('incident_demo.json').read_bytes()
    return SyntheticAccess(Snapshot.load(data, PIN), Grant(role, DEMO_SCOPE, '2026-11-20T10:00:00Z', '2026-11-20T11:05:00Z'))


def _not_found():
    # Don't distinguish missing, cross-scope, wrong role and out-of-window evidence.
    return web.HTTPNotFound(text='Kein Beleg im freigegebenen Fenster.', headers=NO_STORE)


def _shell(title, body, workspace, *, inventory, href, soundcloud_receipt=False, product='Styx'):
    css = workspace.with_path(str(workspace).rstrip('/') + '/assets/styles.css')
    back = workspace if inventory else workspace.with_path(str(workspace).rstrip('/') + '/chat')
    label = 'Meine Zonen' if inventory else 'Zum Hauschat'
    topbar = 'topbar soundcloud-receipt-topbar' if soundcloud_receipt else 'topbar'
    return (f'<!doctype html><html lang="de"><head><meta charset="utf-8">'
            f'<meta name="viewport" content="width=device-width, initial-scale=1">'
            f'<link rel="stylesheet" href="{escape(href(str(css)))}">'
            f'<title>{escape(title)} · {escape(product)}</title></head><body class="house-chat">'
            f'<header class="{topbar}"><h1>{escape(title)}</h1><a href="{escape(href(str(back)))}">{label}</a></header>'
            f'<main class="panel"><p>Synthetische Belege · Lokal · Nur lesen</p>{body}</main></body></html>')


def _description(event):
    return (MEDIA_TEXT if event.kind in MEDIA_TEXT else VOCABULARY)[event.kind][1]


def _event(event, location):
    row = {'id': event.id, 'at': event.at, 'kind': event.kind.value, 'text': _description(event),
           'source': asdict(event.source), 'href': location(event.id)}
    if event.branch_attestation is not None:
        row['branch_attestation'] = asdict(event.branch_attestation)
    if event.details:
        row['details'] = dict(event.details)
    if event.kind == Kind.MEDIA_ASSIGNMENT:
        row['time_basis'] = 'window_start_not_observation'
    return row


def _branch_details(proof):
    if proof is None:
        return ''
    coverage = ('Vollständige Zweigdeckung · nicht aufgerufen' if proof.coverage == 'complete'
                else 'Aufruf beobachtet · keine Zustellbestätigung')
    return (f'<dt>Lauf-ID</dt><dd><code>{proof.run}</code></dd>'
            f'<dt>Zweig-ID</dt><dd><code>{proof.branch}</code></dd>'
            f'<dt>Erwarteter Aufruf</dt><dd><code>{proof.expected_call}</code> · Schritt <code>{proof.expected_step}</code></dd>'
            f'<dt>Beobachtungsdeckung (UTC, Ende ausgeschlossen)</dt><dd>{proof.start} bis {proof.end} · {coverage}</dd>')


def evidence_receipt_body(event, digest):
    """Render the canonical source fields of a non-media receipt already admitted by its view."""
    rule = (f'<dt>Regelrevision</dt><dd><code>{event.source.rule_revision}</code></dd>'
            if event.source.rule_revision else '')
    return (f'<p>{escape(VOCABULARY[event.kind][1])}</p><dl>'
            f'<dt>Zeit (UTC)</dt><dd>{event.at}</dd>'
            f'<dt>Quelle</dt><dd>{escape(event.source.label)} · <code>{event.source.id}</code></dd>'
            f'<dt>Quellrevision</dt><dd><code>{event.source.revision}</code></dd>{rule}'
            f'{_branch_details(event.branch_attestation)}'
            f'<dt>Beleg-ID</dt><dd><code>{event.id}</code></dd>'
            f'<dt>Snapshot SHA-256</dt><dd><code>{digest}</code></dd></dl>')


def _view(window, snapshot, location):
    events = visible_events(window)
    edges, gaps = diagnose(events)
    receipts = [_event(event, location) for event in events]
    index = {row['id']: i for i, row in enumerate(receipts, start=1)}
    by_id = {row['id']: row for row in receipts}
    causes = [{'kind': 'triggered', 'from': cause, 'to': effect,
               'text': f'Die Laufspur bindet das Sensorsignal [{index[cause]}] als Auslöser an die native Schutzanforderung [{index[effect]}].',
               'href': by_id[effect]['href']} for cause, effect in edges]
    gaps_with_sources = [{**asdict(gap), 'href': by_id[gap.event]['href'] if gap.event else None}
                         for gap in gaps]
    return {'schema': 'pilotsuite-incident-reply-v1', 'mode': 'deterministic',
            'verdict': 'supported' if edges else 'cause_unknown', 'snapshot': snapshot.digest,
            'incident': window.incident.id, 'title': window.incident.label,
            'window': {'id': window.id, 'start': window.start, 'end': window.end},
            'events': receipts, 'causes': causes, 'gaps': gaps_with_sources,
            'answer': ' '.join([f'{row["text"]} [{i}]' for i, row in enumerate(receipts, start=1)]
                               + [row['text'] for row in causes]
                               + [gap.text + (f' [{index[gap.event]}]' if gap.event else '') for gap in gaps])}


MEDIA_GAP = 'Keine Rückmeldung für diese Umschaltung erfasst. Ob der Player reagierte, Ton hörbar war oder welche Ursache vorlag, ist nicht belegt.'
MEDIA_LIMIT = 'Hörbarer Ton und eine Ursache sind auch mit Playerbericht nicht belegt. SoundCloud ist der Name des Laborfalls, kein Providerbeleg.'
EMPTY_WINDOW_MESSAGE = 'Keine Beobachtung im freigegebenen Zeitraum'
EMPTY_WINDOW_LIMIT = 'Die Aussage gilt nur für dieses synthetische Beobachtungsfenster.'
WINDOW_UNAVAILABLE = 'Beobachtungsquelle nicht prüfbar. Ob Beobachtungen vorliegen, bleibt offen.'


def _empty_window_reply(window, lab):
    return {'schema': 'pilotsuite-soundcloud-reply-v1', 'mode': 'deterministic',
            'title': window.incident.label, 'scope': asdict(window.incident.scope),
            'snapshot': lab.snapshot.digest, 'source_status': {'state': 'available'},
            'window': {'id': window.id, 'start': window.start, 'end': window.end},
            'observation_state': 'empty_window', 'last_observation_at': None,
            'events': [], 'gaps': [], 'limit': EMPTY_WINDOW_LIMIT}


def _empty_window_body(window, readable):
    if not readable:
        return f'<p role="status">{WINDOW_UNAVAILABLE}</p>'
    return (f'<p role="status"><strong>{EMPTY_WINDOW_MESSAGE}</strong></p>'
            f'<p>Quelle erfolgreich gelesen. Zeitraum (UTC, Ende ausgeschlossen): '
            f'{window.start} bis {window.end}.</p><p>{EMPTY_WINDOW_LIMIT}</p>')


def _media_view(window, lab, location):
    events = visible_events(window)
    reported = any(event.kind in REPORT_STATES for event in events)
    return {'schema': 'pilotsuite-soundcloud-reply-v1', 'mode': 'deterministic',
            'title': window.incident.label, 'scope': asdict(window.incident.scope),
            'snapshot': lab.snapshot.digest, 'source_status': lab.status(),
            'window': {'id': window.id, 'start': window.start, 'end': window.end},
            'last_observation_at': _last_media_observation(events),
            'events': [_event(event, location) for event in events],
            'gaps': [] if reported else [{'kind': 'player_report_missing', 'text': MEDIA_GAP}],
            'limit': MEDIA_LIMIT}


def _media_status(status):
    label = ('Quelle verfügbar · Synthetischer Stand' if status['state'] == 'available'
             else 'Quelle nicht erreichbar · Stand')
    warning = '' if status['state'] == 'available' else ' · Letzter bekannter Stand, nicht aktuell bestätigt.'
    return f'<p role="status"><strong>{label} {status["captured_at"]}</strong>{warning}</p>'


def _last_media_observation(events):
    return max(event.at for event in events if event.kind != Kind.MEDIA_ASSIGNMENT)


def _latest_media_window(windows):
    return max(windows, key=lambda window: _last_media_observation(visible_events(window)))


def operator_latest_incident(request, access):
    if access is None or access.soundcloud is None or 'soundcloud-reading' not in request.app.router:
        return ''
    windows = access.windows(request)
    if not windows:
        return ''
    target = relpath(str(request.app.router['soundcloud-reading'].url_for()), dirname(request.path))
    if isinstance(access.soundcloud, EmptySoundCloudWindow):
        window, = windows
        return ('<section id="ps-latest-incident" aria-labelledby="ps-latest-incident-title">'
                '<h3 id="ps-latest-incident-title">SoundCloud · Beobachtungsfenster</h3>'
                f'{_empty_window_body(window, access.soundcloud.readable())}'
                f'<p><a href="{escape(target)}?window={window.id}">SoundCloud-Beobachtungsfenster öffnen</a></p></section>')
    window = _latest_media_window(windows)
    observed = _last_media_observation(visible_events(window))
    return ('<section id="ps-latest-incident" aria-labelledby="ps-latest-incident-title">'
            '<h3 id="ps-latest-incident-title">Letztes relevantes Ereignis · SoundCloud</h3>'
            '<p>Eigenständiger synthetischer Fall · keine der Zonen der Bestandsvorschau.</p>'
            f'<p><time datetime="{observed}">{observed}</time> · {escape(window.incident.label)}</p>'
            f'{_media_status(access.soundcloud.status())}'
            f'<p><a href="{escape(target)}?window={window.id}">SoundCloud-Ereignisdetails öffnen</a></p></section>')


def _soundcloud_operator_body(diagnosis):
    return (
        '<section aria-labelledby="soundcloud-function"><h2 id="soundcloud-function">Funktionsdarstellung</h2>'
        '<p>Die bestehende Sound-Cloud-Gruppierung bleibt in Home Assistant. '
        'Die Diagnose zeigt am Laborbeispiel getrennt: Regel und Soll-Ziel, '
        'beobachtete Entscheidung, Medienauftrag und Player-Rückmeldung.</p>'
        f'{diagnosis}</section>'
        '<section aria-labelledby="soundcloud-control"><h2 id="soundcloud-control">Bedienung</h2>'
        '<p><strong>Keine Schaltaktion verfügbar.</strong> Für einen manuellen Gruppenwechsel '
        'müssen die native Aktion, Quell- und Zielplayer, deren Gruppierungsfähigkeit '
        'und die Bedienberechtigung zusammen bestätigt sein. Ein Aufruf ersetzt keine Player-Rückmeldung.</p></section>'
        '<section aria-labelledby="soundcloud-config"><h2 id="soundcloud-config">Konfiguration</h2>'
        '<p><strong>Keine Einstellungsänderung verfügbar.</strong> Native Controllerdefinition nicht nachgewiesen. '
        'Player, Präsenzfreigabe und Zonenschalter sind Zuordnungsrollen, keine bestätigten '
        'Parameter des zentralen Controllers. Die Diagnose legt keine zweite Automatisierung an.</p></section>'
    )


def _media_article(reply, styx):
    title = ('Styx · ' if styx else '') + reply['title']
    rows = []
    for row in reply['events']:
        stage = MEDIA_TEXT[Kind(row['kind'])][0]
        time = ('Statischer Bestand, kein Laufzeitpunkt' if 'time_basis' in row else
                f'<time datetime="{row["at"]}">{row["at"]}</time>')
        rows.append(f'<li><strong>{stage}</strong> · {time}<p>{escape(row["text"])} '
                    f'<a href="{escape(row["href"])}">Fundstelle: {stage}</a></p></li>')
    for gap in reply['gaps']:
        rows.append(f'<li><strong>Player-Rückmeldung</strong><p>{escape(gap["text"])}</p></li>')
    zone = reply['events'][0]['details']
    return (f'<article><h2>{escape(title)}</h2>{_media_status(reply["source_status"])}'
            f'<p>Laborzone <code>{escape(zone["Zone"])}</code> · Zonenrevision {escape(zone["Zonenrevision"])}</p>'
            f'<p>Zeitfenster (UTC, Ende ausgeschlossen): {reply["window"]["start"]} bis {reply["window"]["end"]}</p>'
            f'<ol aria-label="Diagnoseschritte">{"".join(rows)}</ol><p>{escape(reply["limit"])}</p></article>')


def _relative_href(request, target):
    return relpath(target, dirname(request.path)) + ('/' if target.endswith('/') else '')


def register_soundcloud_inspector(app, access):
    """Read the selected run from the separately reviewed, fixed SoundCloud lab capture."""
    if INVENTORY_ROUTE not in app.router or access.soundcloud is None or access.grant.role != 'operator':
        raise ValueError('SoundCloud inspector requires the isolated SoundCloud operator lab')

    async def inspect(request):
        choice = request.query.get('window')
        if len(request.query) != 1 or not opaque(choice):
            raise _not_found()
        matches = [window for window in access.windows(request) if window.id == choice]
        if len(matches) != 1:
            raise _not_found()
        window, = matches
        if isinstance(access.soundcloud, EmptySoundCloudWindow):
            raise _not_found()  # No run to inspect, even if the inspector has been enabled.

        def href(target):
            return _relative_href(request, str(target))

        def path(name, **keys):
            return href(app.router[name].url_for(**keys))

        styx = f'{escape(path("incident-reading"))}?window={choice}'
        details_href = f'{escape(path("soundcloud-reading"))}?window={choice}'

        def inspector_page(body, *, status=200):
            return web.Response(text=_shell('Bestandsinspektor · SoundCloud', body,
                                            app.router['pilot-workspace'].url_for(), inventory=True,
                                            href=href, soundcloud_receipt=True, product='PilotSuite'),
                                content_type='text/html', headers=NO_STORE, status=status)

        # load_soundcloud already checks the receipt-pinned zone + revision, scoped capture,
        # unique run, historical rule revision, branch, exact target and call/report link.
        # The inventory's unrelated zones and the generic organization catalog aren't authority.
        reply = _media_view(window, access.soundcloud, lambda event: path(
            'incident-receipt', event=event, digest=access.snapshot.digest))
        if reply['source_status']['state'] != 'available':
            # This is an admitted window with an unreadable source, not a denied
            # window. Keep the 404 contract and show no run data or receipt here.
            return inspector_page(
                '<h2>SoundCloud-Inspektor nicht verfügbar</h2>'
                '<p role="status">Beobachtungsquelle nicht prüfbar. Für dieses Fenster ist hier '
                'kein aktueller Playerbericht belegt. Ob eine Rückmeldung vorlag, bleibt offen.</p>'
                '<nav aria-label="Zurück zur SoundCloud-Diagnose"><p>'
                f'<a href="{styx}">Zum archivierten Stand in Styx</a> · '
                f'<a href="{details_href}">Zu den Ereignisdetails</a></p></nav>', status=404)
        assignment, branch, *_ = reply['events']
        details = assignment['details']
        binding = (('Laborzone', details['Zone']), ('Zonenrevision', details['Zonenrevision']),
                   ('Registry-Instanz', details['Registry-Instanz']), ('Regel', details['Regel']),
                   ('Regelrevision', branch['source']['rule_revision']), ('Lauf-ID', branch['details']['Lauf-ID']))
        fields = ''.join(f'<dt>{label}</dt><dd><code>{escape(value)}</code></dd>' for label, value in binding)
        body = ('<nav aria-label="Zurück zur SoundCloud-Diagnose"><p>'
                f'<a href="{styx}">Zurück zu Styx</a> · '
                f'<a href="{details_href}">Zu den Ereignisdetails</a></p></nav>'
                '<section aria-labelledby="lab-binding"><h2 id="lab-binding">Geprüfte Bindung des Laborlaufs</h2>'
                '<p>Separat geprüfte SoundCloud-Laborzone, keine Zone der Bestandsvorschau.</p>'
                f'<dl>{fields}</dl></section>' + _media_article(reply, styx=False))
        return inspector_page(body)

    app.router.add_get(SOUNDCLOUD_INSPECTOR_PATH, inspect, name=SOUNDCLOUD_INSPECTOR_ROUTE)


def register_incidents(app, access):
    def url(route, **keys):
        return str(app.router[route].url_for(**keys))

    def location(event):
        return url('incident-receipt', digest=access.snapshot.digest, event=event)

    def select(request, name):
        if opaque(name):
            for window in access.windows(request):
                if window.id == name:
                    return window
        raise _not_found()

    def href(request, target):
        if INVENTORY_ROUTE not in app.router:
            return target
        # HTML can be document-relative while the JSON keeps the existing canonical
        # address. Both resolve to the same receipt on either mounted instance.
        return _relative_href(request, target)

    def page(request, title, body, *, soundcloud_receipt=False, status=200):
        return web.Response(text=_shell(title, body, app.router['pilot-workspace'].url_for(),
                                        inventory=INVENTORY_ROUTE in app.router,
                                        href=lambda target: href(request, target),
                                        soundcloud_receipt=soundcloud_receipt),
                            content_type='text/html', headers=NO_STORE, status=status)

    def operator_body(diagnosis, *, source_available=False):
        sections = _soundcloud_operator_body(diagnosis)
        if access.grant.role != 'operator':
            return sections
        return favorite_section(access.favorite if source_available else None) + sections

    async def media_reading(request):
        windows = access.windows(request)
        if not windows or len(request.query) > 1 or set(request.query) - {'window'}:
            raise _not_found()
        choice = request.query.get('window')
        styx = request.match_info.route.name == 'incident-reading'
        other = href(request, url('soundcloud-reading' if styx else 'incident-reading'))
        if isinstance(access.soundcloud, EmptySoundCloudWindow):
            window = windows[0] if choice is None else select(request, choice)
            readable = access.soundcloud.readable()  # Only after request and window admission.
            label = 'Zur Betreiberansicht' if styx else 'In Styx ansehen'
            nav = f'<p><a href="{escape(other)}?window={window.id}">{label}</a></p>'
            diagnosis = _empty_window_body(window, readable) + nav
            return page(request, ('Styx · ' if styx else '') + window.incident.label,
                        diagnosis if styx else operator_body(diagnosis), status=200 if readable else 503)
        window = _latest_media_window(windows) if choice is None else select(request, choice)
        reply = _media_view(window, access.soundcloud, lambda event: href(request, location(event)))
        options = ''.join(f'<option value="{item.id}"{" selected" if item == window else ""}>'
                          f'{escape(item.label)}</option>' for item in windows)
        form = (f'<form method="get"><label for="window">Umschaltung</label> '
                f'<select name="window" id="window">{options}</select> '
                f'<button type="submit">{"Ereigniskette erklären" if styx else "Ereignisdetails anzeigen"}</button></form>')
        context = (f'<p>Letztes relevantes Ereignis · {reply["last_observation_at"]}</p>' if choice is None
                   else f'<p><a href="{escape(href(request, url(request.match_info.route.name)))}">Zum letzten relevanten Ereignis</a></p>')
        nav = f'<p><a href="{escape(other)}?window={window.id}">{"Zu den Ereignisdetails" if styx else "In Styx erklären"}</a></p>'
        if OPERATOR_ROOMS_ROUTE in app.router:
            rooms = href(request, url(OPERATOR_ROOMS_ROUTE))
            nav += f'<p><a href="{escape(rooms)}">Küche und Bad in Styx öffnen</a></p>'
        if (SOUNDCLOUD_INSPECTOR_ROUTE in app.router and choice is not None
                and reply['source_status']['state'] == 'available'):
            inspector = href(request, url(SOUNDCLOUD_INSPECTOR_ROUTE))
            nav += f'<p><a href="{escape(inspector)}?window={window.id}">SoundCloud-Lauf im Inspektor öffnen</a></p>'
        diagnosis = context + form + nav + _media_article(reply, styx)
        if not styx:
            diagnosis = operator_body(diagnosis, source_available=reply['source_status']['state'] == 'available')
        return page(request, 'Styx · SoundCloud' if styx else 'SoundCloud · Betreiberansicht',
                    diagnosis)

    async def reading(request):
        windows = access.windows(request)
        if not windows or len(request.query) > 1 or set(request.query) - {'window'}:
            raise _not_found()
        choice = request.query.get('window')
        # No default case or window. The operator explicitly selects one.
        window = select(request, choice) if choice is not None else None
        options = ''.join(f'<option value="{item.id}"{" selected" if item == window else ""}>'
                          f'{escape(item.incident.label)} · {escape(item.label)}</option>' for item in windows)
        body = ('<form method="get"><label for="window">Belegfenster</label> '
                '<select name="window" id="window" required>'
                '<option value="">Bitte auswählen</option>' + options + '</select> '
                '<button type="submit">Ereigniskette erklären</button></form>')
        if window:
            reply = _view(window, access.snapshot, location)
            body += (f'<article aria-labelledby="styx-answer"><h2 id="styx-answer">Styx · {escape(reply["title"])}</h2>'
                     f'<p>Fenster (UTC, Ende ausgeschlossen): {window.start} bis {window.end}</p>')
            if reply['causes']:
                body += '<h3>Was die Laufspur erklärt</h3>'
                for row in reply['causes']:
                    body += (f'<p>{escape(row["text"])} '
                             f'<a href="{escape(row["href"])}">Fundstelle der Laufspur</a></p>')
            if reply['gaps']:
                body += '<h3>Was offen bleibt</h3>'
                for gap in reply['gaps']:
                    link = f' <a href="{escape(gap["href"])}">Beleg des Aufrufs</a>' if gap['href'] else ''
                    body += f'<p>{escape(gap["text"])}{link}</p>'
            if reply['events']:
                body += '<h3>Ereignisse mit Belegen</h3><ol>'
                body += ''.join(f'<li><time datetime="{row["at"]}">{row["at"]}</time> · {escape(row["text"])} '
                                f'<a href="{escape(row["href"])}">Beleg {i}: {escape(row["source"]["label"])}</a></li>'
                                for i, row in enumerate(reply['events'], start=1))
                body += '</ol>'
            else:
                body += '<p>Keine Ereignisbelege im gewählten Fenster.</p>'
            body += '</article>'
        return page(request, 'Ereignisketten erklären', body)

    async def explanation(request):
        if request.query:
            raise _not_found()
        window = select(request, request.match_info['window'])
        if isinstance(access.soundcloud, EmptySoundCloudWindow):
            if not access.soundcloud.readable():
                return web.json_response({'source_status': {'state': 'unavailable'}, 'message': WINDOW_UNAVAILABLE},
                                         headers=NO_STORE, status=503)
            return web.json_response(_empty_window_reply(window, access.soundcloud), headers=NO_STORE)
        reply = (_media_view(window, access.soundcloud, location) if access.soundcloud
                 else _view(window, access.snapshot, location))
        return web.json_response(reply, headers=NO_STORE)

    async def receipt(request):
        if request.query or request.match_info['digest'] != access.snapshot.digest:
            raise _not_found()
        # Canonical links name one immutable receipt, independent of the originating
        # view. Still require that a currently admitted window contains the receipt.
        match = next(((window, item) for window in access.windows(request) for item in visible_events(window)
                      if item.id == request.match_info['event']), None)
        if match is None:
            raise _not_found()
        window, event = match
        back = href(request, url('incident-reading'))
        if access.soundcloud:
            rule = (f'<dt>Regelrevision</dt><dd><code>{event.source.rule_revision}</code></dd>'
                    if event.source.rule_revision else '')
            fields = [('Kunde (Labor)', window.incident.scope.customer), ('Instanz (Labor)', window.incident.scope.instance),
                      *event.details]
            details = ''.join(f'<dt>{escape(key)}</dt><dd><code>{escape(value)}</code></dd>'
                              for key, value in fields)
            time = (f'<dt>Beginn des Bezugsfensters (kein Laufzeitpunkt)</dt><dd>{event.at}</dd>'
                    if event.kind == Kind.MEDIA_ASSIGNMENT else f'<dt>Beobachtungszeit (UTC)</dt><dd>{event.at}</dd>')
            details_href = href(request, url('soundcloud-reading'))
            return page(request, 'Quellbeleg', f'<p>Archivierter Laborbeleg · Aufnahmestand {access.soundcloud.captured_at}</p>'
                        f'<p>{escape(_description(event))}</p>'
                        f'<dl>{time}<dt>Quelle</dt><dd>{escape(event.source.label)} · <code>{event.source.id}</code></dd>'
                        f'<dt>Quellrevision</dt><dd><code>{event.source.revision}</code></dd>{rule}'
                        f'{details}<dt>Beleg-ID</dt><dd><code>{event.id}</code></dd>'
                        f'<dt>Snapshot SHA-256</dt><dd><code>{access.snapshot.digest}</code></dd></dl>'
                        f'<p><a href="{escape(back)}?window={window.id}">Zurück zu Styx</a> · '
                        f'<a href="{escape(details_href)}?window={window.id}">Zu den Ereignisdetails</a></p>',
                        soundcloud_receipt=True)
        return page(request, 'Quellbeleg', evidence_receipt_body(event, access.snapshot.digest)
                    + f'<p><a href="{escape(back)}">Zur Auswahl der Belegfenster</a></p>')

    app.router.add_get('/chat/incidents', media_reading if access.soundcloud else reading, name='incident-reading')
    if access.soundcloud:
        app.router.add_get('/chat/soundcloud', media_reading, name='soundcloud-reading')
    app.router.add_get('/api/v1/chat/incidents/{window}', explanation)
    app.router.add_get('/chat/incident-sources/{digest}/{event}', receipt, name='incident-receipt')
