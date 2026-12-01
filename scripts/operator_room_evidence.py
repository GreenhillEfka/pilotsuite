"""Fixed, GET-only Styx readings for the synthetic operator walkthrough."""
from html import escape
from pathlib import Path
from posixpath import dirname, relpath
import sys

from aiohttp import web

from pilotsuite.core import scoped_chat_evidence
from pilotsuite.core.context import ContextStore
from pilotsuite.core.selections import SelectionStore
from pilotsuite.core.zones import ZoneStore
from pilotsuite.incident_api import _shell, NO_STORE, OPERATOR_ROOMS_ROUTE

ROOM_PATH = '/chat/room-evidence'
CASES = {
    'kitchen-manual': ('Küche · Handvorrang', 'kit-manual-event'),
    'kitchen-gap': ('Küche · Lichtmeldung ohne Regelspur', 'kit-recorder-event'),
    'bath-fan': ('Bad · Lüfternachlauf', 'fan-normal-event'),
}
ROOM_READS = frozenset((ROOM_PATH, *(f'{ROOM_PATH}/{case}' for case in CASES)))


async def prepare_rooms(root):
    tests = str(Path(__file__).resolve().parents[1] / 'pilotsuite' / 'tests')
    sys.path.insert(0, tests)
    try:
        from scoped_bath_fixture import BathSource
        from scoped_kitchen_fixture import KitchenSource
    finally:
        sys.path.remove(tests)
    # Do not change the reviewed inventory snapshot's membership or revision.
    root.mkdir()
    store = SelectionStore(root)
    await store.initialize()
    zones = ZoneStore(store)
    kitchen, bath = [await zones.save(dict(name=name, area_ids=areas, extra_entity_ids=[],
                                           profile='observe', enabled=True)) for name, areas in
                     [('Küche', ['kueche']), ('Bad / Toilette', ['bad', 'toilette'])]]
    light = KitchenSource()
    light.bind(kitchen, bath)
    fan = BathSource('fan-normal')
    fan.bind(bath)
    return ContextStore(store), {'kitchen-manual': light, 'kitchen-gap': light, 'bath-fan': fan}


def register_rooms(app, archive, sources, *, optical_route=None):
    def link(request, target):
        return relpath(str(target), dirname(request.path)) + ('/' if str(target).endswith('/') else '')

    def page(request, body):
        home = app.router['pilot-workspace'].url_for()
        return web.Response(text=_shell('Styx · Küche und Bad', body, home, inventory=True,
                                       href=lambda target: link(request, target)),
                            content_type='text/html', headers=NO_STORE)

    def navigation(request):
        index = str(app.router[OPERATOR_ROOMS_ROUTE].url_for())
        links = ''.join(f'<li><a href="{escape(link(request, index + "/" + key))}">{escape(title)}</a></li>'
                        for key, (title, _) in CASES.items())
        return f'<nav aria-label="Weitere Laborfälle"><ul>{links}</ul></nav>'

    async def index(request):
        optical = (f'<p><a href="{escape(link(request, app.router[optical_route].url_for()))}">'
                   'Optischen Lichtbeleg öffnen</a></p>' if optical_route is not None else '')
        return page(request, '<p>Diese getrennt gebundenen Laborfälle gehören nicht zur SoundCloud-Aufnahme '
                             'oder zur Bestandsvorschau. Bitte einen Fall auswählen.</p>' + navigation(request) + optical)

    async def read(request):
        key = request.match_info['case']
        title, event = CASES[key]
        source = sources[key]
        view, at = next((v, c.at) for v in source.catalog() for c in v.candidates if c.event_ref == event)
        result = await scoped_chat_evidence.answer(source, archive,
                                                  {'view': view.id, 'revision': view.revision, 'selected_at': at}, '')
        evidence = result['evidence_view']
        if evidence['status'] not in ('supported', 'partial'):
            return page(request, f'<h2>{escape(title)}</h2><p>{escape(result["answer"])}</p>' + navigation(request))
        revision = (f' · Regelrevision <code>{escape(view.rule_revision)}</code>'
                    if evidence['synapse'] == 'trace_confirmed' and view.rule_revision else '')
        rows = ''.join(f'<li><time datetime="{escape(row["timestamp"])}">{escape(row["timestamp"])}</time>'
                       f' · {escape(row["text"])} · <code>{escape(row["source"])}</code></li>'
                       for row in evidence['evidence'])
        return page(request, f'<article><h2>{escape(title)}</h2><p>Teilraum <code>{escape(evidence["scope"]["area_id"])}</code>'
                             f' · Laufzeit (UTC) <time datetime="{escape(at)}">{escape(at)}</time>{revision}</p>'
                             f'<p>{escape(result["answer"])}</p><h3>Fundstellen (UTC)</h3><ol>{rows}</ol></article>'
                             + navigation(request))

    app.router.add_get(ROOM_PATH, index, name=OPERATOR_ROOMS_ROUTE)
    app.router.add_get(ROOM_PATH + '/{case:' + '|'.join(CASES) + '}', read)
