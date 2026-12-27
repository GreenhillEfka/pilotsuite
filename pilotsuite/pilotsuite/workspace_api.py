"""Progressive workspace shell. The existing HTML and configuration owners stay canonical."""
import re
import json
from html import escape
from pathlib import Path
from aiohttp import web
from . import VERSION
from .panel_assets import PANEL_ASSETS, PANEL_DATA_ASSETS

ASSETS = ("rooms.js", "rooms.css", "workspace-model.js", "workspace.js", "workspace.css", "appearance.js", "presence-shadow.js", "zone-presence.js", "zone-presence.css", "zone-presence-model.js", "light-dependencies.js", "release-header.js", "native-habitus-layout.js", "stock-habitus-inventory.js", "stock-brain.js", "stock-brain-motion.js", "stock-brain-rule-projection.js", "stock-brain-trace-projection.js", "stock-scene-preview.js", "legacy-habitus-observer.js", "legacy-habitus-session.js", "legacy-zone-history.js")
INVENTORY_ROUTE = 'synthetic-inventory-preview'
# Bump only after the release notes and verified/open statements were reviewed.
PROJECT_WIKI_TARGET = "0.1.0-alpha.145"

def register_project_wiki(app: web.Application, web_dir: Path) -> None:
    async def documentation(request: web.Request) -> web.Response:
        template = (web_dir / "project-wiki.html").read_text(encoding="utf-8")
        note = ("Auslieferungsstand dieses App-Builds; kein Nachweis des Live-Zustands oder einer Abnahme."
                if VERSION == PROJECT_WIKI_TARGET else
                "Diese Dokumentationsedition passt nicht zur App-Version. Aussagen vor der Verwendung abgleichen.")
        html = (template.replace("%%RUNTIME_VERSION%%", escape(VERSION))
                .replace("%%DOC_TARGET%%", escape(PROJECT_WIKI_TARGET))
                .replace("%%EDITION_NOTE%%", escape(note)))
        # Both release summary and Wiki use the exact bundled notes. The
        # native Wiki projects its own bundled copy, so keep this App-only
        # section out of the static shared template and its native assets.
        from .core.maintenance import bundled_changelog
        changelog = bundled_changelog(300000, complete=True)
        content = ('<details><summary>Vollständigen Changelog anzeigen</summary><pre>'
                   + escape(changelog) + '</pre></details>') if changelog else (
                   '<p>Der vollständige mitgelieferte Changelog ist in diesem Build nicht verfügbar.</p>')
        html = html.replace('</ul></nav>', '<li><a href="#aenderungsverlauf">Änderungsverlauf</a></li></ul></nav>', 1)
        html = html.replace('</main>', '<section id="aenderungsverlauf" class="panel"><h2>Änderungsverlauf</h2>'
            '<p>Mitgelieferte Versionsnotizen des Pakets, keine Installationshistorie.</p>' + content + '</section></main>', 1)
        # The canonical Wiki bundle is deliberately static and script-free for
        # the native HA renderer; only the served App page gets its existing
        # browser appearance preference reader.
        html = html.replace('</head>',
            '<script defer src="assets/workspace-model.js"></script>'
            '<script defer src="assets/appearance.js"></script></head>', 1)
        return web.Response(text=html, content_type="text/html", headers={"Cache-Control": "no-store"})
    app.router.add_get("/dokumentation", documentation, allow_head=False)



def workspace_page(web_dir: Path, *, chat: bool = False, run_inspector: bool = False,
                   inventory_preview: bool = False, incident_summary: str = '',
                   local_test_build: bool = False, canonical_build: bool = False) -> str:
    """Enhance the one canonical document, preserving editor handlers while hiding deferred modules."""
    source = (web_dir / "index.html").read_text(encoding="utf-8")
    source = source.replace('id="app-installed-version" tabindex="-1">—',
                            f'id="app-installed-version" tabindex="-1">{escape(VERSION)}', 1)
    if canonical_build:
        from .core.maintenance import APP_PATH, APPS_DASHBOARD_PATH
        source = source.replace(APP_PATH, APPS_DASHBOARD_PATH)
    if local_test_build:
        from .core.maintenance import APP_PATH, LOCAL_APP_PATH
        source = source.replace(APP_PATH, LOCAL_APP_PATH, 1).replace(
            '<p class="eyebrow">DEIN ZUHAUSE IM BLICK</p>',
            '<small>Lokale Testfassung · keine Änderungen in Home Assistant</small>', 1)
    if inventory_preview:
        source = source.replace('<!-- optional-chat -->',
            '<a class="mode ps-inventory-preview" href="inventory-preview">Geprüfte Bestandsvorschau öffnen</a>', 1)
        if incident_summary:
            source = source.replace('<main>', '<main>' + incident_summary, 1)
    elif chat and not canonical_build:
        source = source.replace('<!-- optional-chat -->', '<a class="mode" href="chat">Hauschat öffnen</a>', 1)
    elif canonical_build:
        source = source.replace('<!-- optional-chat -->',
            '<a class="mode" href="belege">Laufinspektor, Styx und Wissensatlas</a>'
            '<details><summary>Belege und Wissen direkt öffnen</summary>'
            '<p><a href="laufinspektor">Laufinspektor</a> · <a href="styx">Styx-Laufbelege</a> · '
            '<a href="belege/atlas">Geprüfte PilotSuite-Quellen</a></p></details>'
            '<a class="mode" data-ps-primary-styx href="chat">Styx</a>', 1)
    if canonical_build and not inventory_preview:
        from .soundcloud_favorite import unbound_zone_favorite_section
        from .core.maintenance import release_history

        # Local bundled package notes only. No service.status(), HA State,
        # Store metadata, credentials or application authority.
        package = json.dumps({'version': VERSION, 'release_history': release_history()},
                             ensure_ascii=True, separators=(',', ':'))
        package = package.replace('<', r'\u003c').replace('>', r'\u003e').replace('&', r'\u0026')
        source = source.replace('</body>', '<script type="application/json" id="app-release-package">'
                                + package + '</script>\n  </body>', 1)

        source = source.replace('<div id="zone-tabs"',
            '<section class="panel" id="logic-visualization" aria-labelledby="logic-visualization-title">'
            '<h2 id="logic-visualization-title">Logikvisualisierung</h2>'
            '<p>Das 3D-Brain in der Seitenleiste zeigt Signale und Regelbelege für die ausgewählte Zone.</p>'
            '</section>'
            '<div id="zone-tabs"', 1)
        source = source.replace('</body>', '<template id="ps-zone-sonos-favorite">'
                                + unbound_zone_favorite_section() + '</template>\n  </body>', 1)
    inventory_attr = ' data-ps-operator-preview="true"' if inventory_preview else ''
    inspector_attr = ' data-ps-run-inspector="true"' if run_inspector else ''
    source = source.replace('<body>', f'<body data-ps-foundation="true"{inventory_attr}{inspector_attr}>'
                            '<noscript>Für die Zonenoberfläche ist JavaScript erforderlich.</noscript>')
    source = source.replace('</head>', '<link rel="stylesheet" href="assets/workspace.css">\n  </head>')
    for name in ('drafts', 'history'):
        source = source.replace(f'<script src="assets/{name}.js" defer></script>', '')
    if run_inspector:
        source = source.replace('</body>', '<script src="assets/organization.js" defer></script>\n  </body>')
    if canonical_build:
        source = source.replace('</body>', '<script src="assets/learning-entry.js" defer></script>\n  </body>')
        source = source.replace('</body>', '<script src="assets/light-dependencies.js" defer></script>\n  </body>')
        source = source.replace('</head>', '<link rel="stylesheet" href="assets/rooms.css"></head>')
        source = source.replace('</body>', '<script src="assets/rooms.js" defer></script></body>')
        source = source.replace('</body>', '<script src="assets/native-habitus-layout.js" defer></script>\n  </body>')
    source = source.replace('</body>', '<script src="assets/workspace.js" defer></script>\n  </body>')
    # A new app image must never combine fresh markup with an older cached editor.
    return re.sub(r'((?:src|href)="assets/[^"?]+\.(?:js|css))"',
                  lambda match: f'{match.group(1)}?v={VERSION}"', source)


def register_workspace(app: web.Application, web_dir: Path) -> None:
    async def asset(request: web.Request) -> web.Response:
        name = request.match_info["name"]
        if name not in ASSETS:
            raise web.HTTPNotFound()
        return web.FileResponse(web_dir / name, headers={"Cache-Control": "no-cache"})
    register_project_wiki(app, web_dir)
    app.router.add_get('/assets/{name:rooms[.](?:js|css)|workspace(?:-model)?[.]js|workspace[.]css|appearance[.]js|presence-shadow[.]js|zone-presence(?:-model)?[.]js|zone-presence[.]css|light-dependencies[.]js|release-header[.]js|native-habitus-layout[.]js|stock-habitus-inventory[.]js|stock-brain[.]js|stock-brain-motion[.]js|stock-brain-rule-projection[.]js|stock-brain-trace-projection[.]js|stock-scene-preview[.]js|legacy-habitus-(?:observer|session)[.]js|legacy-zone-history[.]js}', asset)

    async def panel_asset(request: web.Request) -> web.Response:
        name = request.match_info["name"]
        if name not in PANEL_ASSETS:
            raise web.HTTPNotFound()
        return web.FileResponse(web_dir / "app-panel" / name, headers={"Cache-Control": "no-cache"})

    app.router.add_get(r'/assets/app-panel/{name:[a-z0-9_-]+[.]js}', panel_asset, allow_head=False)
    def data_handler(name: str):
        async def panel_data_asset(request: web.Request) -> web.Response:
            return web.FileResponse(web_dir / "app-panel" / name, headers={"Cache-Control": "no-cache"})
        return panel_data_asset

    # These are reviewed immutable geometry/attribution resources, not a
    # filesystem or proxy endpoint. Register each exact versioned URL.
    for name in PANEL_DATA_ASSETS:
        app.router.add_get('/assets/app-panel/' + name, data_handler(name), allow_head=False)
