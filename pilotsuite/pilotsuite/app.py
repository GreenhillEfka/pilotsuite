"""PilotSuite Ingress web application."""

from __future__ import annotations

import asyncio
import logging
import uuid
import re
from pathlib import Path
from typing import Any

from aiohttp import web

from pilotsuite import ARCHITECTURE_VERSION, READ_ONLY_RELEASE, VERSION
from pilotsuite.core.logging import configure_logging
from pilotsuite.core.plans import InvalidPlan, ReadOnlyRelease, TARGET_DOMAINS
from pilotsuite.core.settings import Settings
from pilotsuite.core.selections import InvalidSelection, SelectionConflict
from pilotsuite.core import observation_drafts
from pilotsuite.core.savepoints import finish_thread
from pilotsuite.service import PilotSuiteService
from pilotsuite.ha.client import HomeAssistantError
from pilotsuite.review_notes_api import register_review_notes
from pilotsuite.maintenance_api import maintenance_page, register_maintenance
from pilotsuite.zone_presence_api import register_zone_presence
from pilotsuite.workspace_api import INVENTORY_ROUTE, register_workspace, workspace_page
from pilotsuite.incident_api import SyntheticAccess, operator_latest_incident
from pilotsuite.organization_api import register_organization
from pilotsuite.core.bound_run import supports_binding
from pilotsuite.core.daily_brief import build_daily_brief
from pilotsuite.core.habitus_guidance import load_habitus_guidance, read_atlas_guidance
from pilotsuite.core.product_atlas import read_product_atlas_detail, read_product_atlas_page, read_product_atlas_summary
from pilotsuite.core.reviewed_product_runs import read_reviewed_runs
from pilotsuite.product_atlas_reader import register_product_atlas_reader
from pilotsuite.product_run_api import register_product_runs
from pilotsuite.core.scoped_chat_evidence import passive_day
from pilotsuite.chat_api import register_chat
from pilotsuite.learning_entry_api import MOTION_PROVENANCE_PATH, MOTION_RELEVANCE_PATH
from pilotsuite.styx_assist_api import assist_peer, register_styx_assist
from pilotsuite.local_knowledge_api import bind_native_publication, local_knowledge_peer, register_local_knowledge
from pilotsuite.native_lab_write import NativeLabAdapter, NativeLabAuthority, register_native_lab


LOGGER = logging.getLogger(__name__)
WEB_DIR = Path(__file__).with_name("web")
SERVICE_KEY: web.AppKey[PilotSuiteService] = web.AppKey(
    "service", PilotSuiteService
)
RUN_INSPECTOR_KEY = web.AppKey('synthetic_run_inspector', bool)
LAB_STYX_KEY = web.AppKey('lab_scoped_styx', bool)
INCIDENTS_KEY = web.AppKey('synthetic_incidents', SyntheticAccess)
DAILY_EVIDENCE_KEY = web.AppKey('daily_evidence_source', object)
HABITUS_RECORDER_REVIEW_KEY = web.AppKey('habitus_recorder_review_configured', bool)


@web.middleware
async def ingress_guard(request: web.Request, handler: Any) -> web.StreamResponse:
    settings = request.app[SERVICE_KEY].settings
    # Trust the TCP peer, never a client-supplied forwarding header.
    local_probe = request.remote in {"127.0.0.1", "::1"} and request.path == "/health"
    if (not local_probe and not local_knowledge_peer(request) and not assist_peer(request)
            and request.remote not in settings.ingress_allowed_peers):
        raise web.HTTPForbidden(text="Ingress access required")
    normalized = re.sub(r"/{2,}", "/", request.path)
    if normalized in (MOTION_PROVENANCE_PATH, MOTION_RELEVANCE_PATH) and request.path != normalized:
        return web.json_response({"error":"invalid_motion_scope"},status=400,headers={"Cache-Control":"no-store"})
    if request.app[SERVICE_KEY]._rescue_error is not None:
        recovery_paths = {'/', '/maintenance', '/health', '/health/ready', '/version', '/api/v1/status',
                          '/api/v1/maintenance', '/api/v1/maintenance/savepoint-summary', '/assets/maintenance.js', '/assets/maintenance.css', '/assets/styles.css',
                          '/assets/workspace.css', '/assets/workspace-model.js', '/assets/appearance.js'}
        if request.method not in {'GET', 'HEAD'} or normalized not in recovery_paths:
            return web.json_response({'error': 'rescue_mode',
                'message': 'Lokale Datenbank nicht verfügbar. Wartung öffnen; nichts wurde überschrieben.'},
                status=503, headers={'Cache-Control': 'no-store'})
    if normalized != request.path:
        # Resolve internally: redirects can lose the Supervisor's external prefix.
        request = request.clone(rel_url=request.rel_url.with_path(normalized, keep_query=True))
        match = await request.app.router.resolve(request)
        match.add_app(request.app)
        match.freeze()
        request._match_info = match
        return await match.handler(request)
    return await handler(request)


@web.middleware
async def request_context(
    request: web.Request, handler: Any
) -> web.StreamResponse:
    request_id = request.headers.get("X-Request-ID", str(uuid.uuid4()))[:128]
    try:
        response = await handler(request)
    except web.HTTPException:
        raise
    except InvalidPlan as exc:
        response = web.json_response(
            {"error": "invalid_plan", "message": str(exc), "request_id": request_id},
            status=400,
        )
    except (InvalidSelection, SelectionConflict) as exc:
        response = web.json_response(
            {"error": "selection_conflict" if isinstance(exc, SelectionConflict) else "invalid_selection",
             "message": str(exc), "request_id": request_id},
            status=409 if isinstance(exc, SelectionConflict) else 400,
        )
    except ReadOnlyRelease as exc:
        response = web.json_response(
            {
                "error": "read_only_release",
                "message": str(exc),
                "request_id": request_id,
            },
            status=409,
        )
    except HomeAssistantError:
        response = web.json_response({'error':'ha_unavailable', 'message':'HA-Bestand derzeit nicht lesbar; Eingaben bleiben erhalten.', 'request_id':request_id}, status=503)
    except Exception:
        LOGGER.exception("Unhandled request failure request_id=%s", request_id)
        response = web.json_response(
            {
                "error": "internal_error",
                "message": "The request could not be completed",
                "request_id": request_id,
            },
            status=500,
        )
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    # Only the actual workspace's scoped camera component creates local
    # object URLs from already-authorized image bytes. Permit the existing
    # in-memory still to decode there; no network, script or other route
    # allowance, and no camera capability on the rescue document.
    workspace_image = (request.match_info.route.name == "pilot-workspace" and
                       response.status == 200 and response.content_type == "text/html" and
                       request.app[SERVICE_KEY]._rescue_error is None)
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; style-src 'self'; script-src 'self'; "
        + ("img-src 'self' data: blob:; " if workspace_image else "img-src 'self' data:; ")
        + "connect-src 'self'"
    )
    return response


def create_app(settings: Settings | None = None, *, brain_recorder=None, brain_trace_reader=None,
               brain_reviewed_areas=None, brain_evidence_source=None, synthetic_incidents=None,
               native_lab_adapter: NativeLabAdapter | None = None,
               native_lab_authority: NativeLabAuthority | None = None,
               lab_scoped_styx=False, product_run_fixture_authority=None,
               habitus_light_authorize=None, habitus_light_read_evidence=None,
               habitus_light_load_recorder_report=None) -> web.Application:
    if habitus_light_load_recorder_report is not None:
        if habitus_light_authorize is None or habitus_light_read_evidence is not None:
            raise ValueError('Recorder review requires one explicit authorizer and one evidence source')
        from .habitus_recorder_review_source import bind_recorder_review_source
        habitus_light_read_evidence = bind_recorder_review_source(habitus_light_load_recorder_report)
    resolved = settings or Settings.load()
    if product_run_fixture_authority is not None and resolved.supervisor_token:
        raise ValueError('Run authority fixture cannot use Home Assistant credentials')
    service = PilotSuiteService(resolved)
    app = web.Application(middlewares=[request_context, ingress_guard], client_max_size=128 * 1024)
    app[SERVICE_KEY] = service
    app[HABITUS_RECORDER_REVIEW_KEY] = bool(resolved.canonical_build and habitus_light_authorize is not None and habitus_light_read_evidence is not None)
    app[RUN_INSPECTOR_KEY] = supports_binding(brain_evidence_source)
    app[LAB_STYX_KEY] = lab_scoped_styx
    if app[RUN_INSPECTOR_KEY]:
        app[DAILY_EVIDENCE_KEY] = brain_evidence_source
    if synthetic_incidents is not None:
        app[INCIDENTS_KEY] = synthetic_incidents
    register_maintenance(app, SERVICE_KEY, WEB_DIR)
    register_workspace(app, WEB_DIR)
    from .native_session_handoff_api import register_native_session_handoff
    register_native_session_handoff(app, resolved)
    from .app_host_session_api import register_app_host_session
    register_app_host_session(app, resolved)
    register_zone_presence(app, SERVICE_KEY)
    from .zone_evidence_api import register_zone_evidence
    register_zone_evidence(app, service, brain_evidence_source)
    register_organization(app, SERVICE_KEY, WEB_DIR, evidence_source=brain_evidence_source)
    if native_lab_adapter is not None or native_lab_authority is not None:
        if (native_lab_adapter is None or not isinstance(native_lab_authority, NativeLabAuthority)
                or resolved.canonical_build or resolved.supervisor_token):
            raise ValueError('Native lab requires a test adapter and session authority, without HA credentials')
        register_native_lab(app, service, native_lab_adapter, native_lab_authority)

    styx_settings = register_chat(app, resolved, WEB_DIR, service.context, recorder=brain_recorder, trace_reader=brain_trace_reader,
                  reviewed_areas=brain_reviewed_areas, evidence_source=brain_evidence_source,
                  synthetic_incidents=synthetic_incidents, scoped_only=lab_scoped_styx)
    register_local_knowledge(app, resolved)
    register_styx_assist(app, resolved, service.zones, service.context, styx_settings=styx_settings)
    bind_native_publication(app, resolved)
    app.on_startup.append(_startup)
    app.on_cleanup.append(_cleanup)
    app.router.add_get("/", _index, name="pilot-workspace")
    if resolved.canonical_build:
        from .habitus_light_review_api import register_habitus_light_review
        register_habitus_light_review(app, authorize=habitus_light_authorize,
                                      read_evidence=habitus_light_read_evidence)
        from .brain_galaxy_api import register_brain_galaxy
        register_brain_galaxy(app, WEB_DIR, _brain_galaxy_inventory,
                              shared_assets=True, service_key=SERVICE_KEY, read_playback_binding=_brain_playback_binding,
                              trace_reader=brain_trace_reader)
        from .native_adoption import register_native_adoption
        register_native_adoption(app, service, _live_habitus_inventory, _saved_habitus_profiles)
        from .learning_entry_api import register_learning_entry, register_motion_provenance, register_motion_relevance
        app.router.add_get('/api/v1/habitus-rule-graph', _habitus_rule_graph, allow_head=False)
        from .core.follow_on_scope import resolve_follow_on_scope
        from .follow_on_review import register_follow_on_review

        async def read_follow_on_scope(anchor, rule):
            if resolved.ha_lab_inventory_sha256:
                return None
            return await resolve_follow_on_scope(service, _live_habitus_inventory, anchor, rule)

        register_follow_on_review(app, data_dir=resolved.data_dir,
                                  pin=resolved.follow_on_review_sha256, resolve_scope=read_follow_on_scope,
                                  feedback_path=service.context.path)

        from .routine_review import register_routine_review
        from .core.zone_logic import overview as zone_logic_overview

        async def read_routine_authority(anchor):
            if resolved.ha_lab_inventory_sha256:
                return None
            return await zone_logic_overview(service, anchor, _live_habitus_inventory, routine_authority=True)

        async def live_routine_reads(anchor, authority):
            return await service.routine_capture.reviews(anchor, authority) if service.routine_capture else []
        register_routine_review(app, data_dir=resolved.data_dir, pin=resolved.routine_review_sha256,
                                read_authority=read_routine_authority, read_native=live_routine_reads,
                                native_enabled=bool(resolved.routine_capture_sha256), feedback_path=service.context.path)

        register_learning_entry(app, service_key=SERVICE_KEY, read_inventory=_habitus_inventory,
                                read_stop_inventory=lambda request: _habitus_inventory(request, projection_locked=True))
        register_motion_provenance(app, service_key=SERVICE_KEY, read_owner=_ingress_owner_direct_read)
        register_motion_relevance(app, service_key=SERVICE_KEY, read_owner=_ingress_owner_direct_read)
        register_product_runs(app, service, read_catalog=read_reviewed_runs,
                              pin=resolved.product_run_catalog_sha256,
                              read_authority=product_run_fixture_authority)
        register_product_atlas_reader(app, local_page=lambda cursor, limit: read_product_atlas_page(
            resolved.data_dir, resolved.product_atlas_manifest_sha256, cursor, limit))
        app.router.add_get('/belege', _product_evidence_page, allow_head=False)
        app.router.add_get('/styx', _product_styx_page, allow_head=False)
        app.router.add_get('/laufinspektor', _product_run_inspector_page, allow_head=False)
        app.router.add_get('/assets/{name:styx-run[.](?:css|mjs)|product-run-inspector[.](?:css|js)|run-evidence-gap[.]mjs}', _product_evidence_asset)
        app.router.add_get('/api/v1/product-atlas', _product_atlas_summary, allow_head=False)
        app.router.add_get('/api/v1/product-atlas/current', _product_atlas_current, allow_head=False)
        app.router.add_post('/api/v1/product-atlas/detail', _product_atlas_detail)
    app.router.add_get("/assets/app.js", _javascript)
    app.router.add_get("/assets/history.js", _history_javascript)
    app.router.add_get('/assets/drafts.js', _draft_javascript)
    app.router.add_get("/assets/selections.js", _selection_javascript)
    app.router.add_get("/assets/styles.css", _stylesheet)
    app.router.add_get("/health", _health)
    app.router.add_get("/health/ready", _ready)
    app.router.add_get("/version", _version)
    app.router.add_get("/api/v1/status", _status)
    app.router.add_get("/api/v1/architecture", _architecture)
    app.router.add_get("/api/v1/areas", _areas)
    app.router.add_get('/api/v1/zones', _zones)
    app.router.add_get('/api/v1/habitus-inventory', _owner_habitus_inventory, allow_head=False)
    app.router.add_get('/api/v1/habitus-guidance', _habitus_guidance, allow_head=False)
    app.router.add_get('/api/v1/zones/export', _zone_export)
    app.router.add_get('/api/v1/zones/{zone_id}', _zone_detail)
    app.router.add_post('/api/v1/zones', _save_zone)
    app.router.add_patch('/api/v1/zones/{zone_id}', _save_zone)
    app.router.add_get('/api/v1/entity-catalog', _entity_catalog)
    app.router.add_get('/api/v1/zone-labels', _zone_labels)
    app.router.add_post('/api/v1/zone-candidates', _zone_candidates)
    app.router.add_get('/api/v1/zone-labels/{label_id}', _zone_labels)
    app.router.add_get('/api/v1/zones/{zone_id}/structure', _zone_structure)
    app.router.add_post('/api/v1/zones/{zone_id}/history', _owner_history_view)
    app.router.add_post('/api/v1/zones/{zone_id}/history/import', _history_import)
    app.router.add_get('/api/v1/zones/{zone_id}/context', _context_get)
    app.router.add_get('/api/v1/zones/{zone_id}/daily-brief', _daily_brief_get)
    draft_route = '/api/v1/zones/{zone_id}/observation-draft'
    app.router.add_get(draft_route, _observation_draft)
    app.router.add_put(draft_route, _observation_draft)
    app.router.add_delete(draft_route, _observation_draft)
    app.router.add_post('/api/v1/zones/{zone_id}/helpers/provision', _helper_provision)
    app.router.add_get('/api/v1/zones/{zone_id}/presence-shadow', _presence_shadow)
    app.router.add_post('/api/v1/zones/{zone_id}/presence-shadow', _presence_shadow)
    app.router.add_get('/api/v1/zones/{zone_id}/presence-runtime', _presence_runtime)
    app.router.add_patch('/api/v1/zones/{zone_id}/presence-runtime', _presence_runtime)
    app.router.add_post('/api/v1/zones/{zone_id}/presence-runtime/replay', _presence_replay)
    app.router.add_post('/api/v1/zones/{zone_id}/lighting-preview', _lighting_preview)
    app.router.add_post('/api/v1/zones/{zone_id}/lighting-decision', _lighting_decision)
    app.router.add_post('/api/v1/zones/{zone_id}/presence-adoption/review', _presence_adoption_review)
    app.router.add_patch('/api/v1/zones/{zone_id}/context', _context_patch)
    app.router.add_get('/api/v1/zones/{zone_id}/context/export', _context_export)
    app.router.add_post('/api/v1/zones/{zone_id}/feedback', _pattern_feedback)
    app.router.add_get('/api/v1/zones/{zone_id}/drafts', _routine_drafts)
    app.router.add_post('/api/v1/zones/{zone_id}/drafts', _routine_drafts)
    app.router.add_patch('/api/v1/zones/{zone_id}/drafts/{draft_id}', _routine_drafts)
    app.router.add_delete('/api/v1/zones/{zone_id}/drafts/{draft_id}', _routine_drafts)
    app.router.add_post('/api/v1/zones/{zone_id}/drafts/{draft_id}/automation-review', _automation_review)
    app.router.add_post('/api/v1/zones/{zone_id}/drafts/{draft_id}/automation-inspection', _automation_review)
    app.router.add_post('/api/v1/zones/{zone_id}/automations/import', _automation_import)
    register_review_notes(app, SERVICE_KEY)
    app.router.add_get("/api/v1/world", _world)
    app.router.add_get("/api/v1/golden-zone", _golden_zone)
    app.router.add_get("/api/v1/selections/{area_id}", _selection_inventory)
    app.router.add_patch("/api/v1/selections/{area_id}", _selection_patch)
    app.router.add_get("/api/v1/moods", _moods)
    app.router.add_get("/api/v1/suggestions", _suggestions)
    app.router.add_get("/api/v1/audit", _audit)
    app.router.add_post("/api/v1/refresh", _refresh)
    app.router.add_post("/api/v1/plans", _create_plan)
    app.router.add_post("/api/v1/transactions/{plan_id}/apply", _apply_plan)
    from .swagger_api import register_swagger
    register_swagger(app, WEB_DIR)
    return app


async def _startup(app: web.Application) -> None:
    service = app[SERVICE_KEY]
    settings = service.settings
    if (settings.canonical_build and settings.native_capture_sha256
            and settings.supervisor_token and not settings.ha_lab_inventory_sha256):
        from .core.native_capture import CaptureBinding, NativeCapture
        from .core.native_capture_catalog import ScopedCaptureArchive, read_bindings
        bindings = await asyncio.to_thread(read_bindings, settings.data_dir,
                                           settings.native_capture_sha256, CaptureBinding)
        if bindings:
            try:
                async def admitted(binding):
                    return await _native_capture_admitted(service, binding)
                def recorded(scope):
                    from time import time
                    now = time()
                    if service._presence_inputs_fresh(now):
                        service.brain_live_signals.recorded(scope, now)
                archive = ScopedCaptureArchive(service.context, bindings, admitted, recorded)
                service.native_capture = NativeCapture(service.client, archive, bindings, admitted=admitted)
            except (TypeError, ValueError):
                pass
    if (settings.canonical_build and settings.routine_capture_sha256
            and settings.supervisor_token and not settings.ha_lab_inventory_sha256):
        from .core.routine_capture_runtime import RoutineCaptureRuntime, read_routine_bindings
        from .core.zone_logic import overview
        reviewed = await asyncio.to_thread(read_routine_bindings, settings.data_dir,settings.routine_capture_sha256)
        if reviewed:
            async def current(anchor):
                return await overview(service,anchor,_live_habitus_inventory,routine_authority=True)
            service.routine_capture = RoutineCaptureRuntime(service.context, reviewed, current)
    await service.start()


async def _native_capture_admitted(service, binding):
    from time import time
    from .core.habitus_rule_graph import rule_scope
    if not service._presence_inputs_fresh(time()):
        return False
    epoch = service.brain_live_signals.generation
    status, inventory, basis = await _live_habitus_inventory(service, include_snapshot=True)
    if (status != 'current' or not inventory or not basis or not service._presence_inputs_fresh(time())
            or service.brain_live_signals.generation != epoch):
        return False
    snapshot, catalog = basis
    zones = [zone for zone in inventory['items']
             if zone.get('zone_id') == binding.zone_id and zone.get('revision') == binding.zone_revision
             and zone.get('status') == 'bound']
    if len(zones) != 1:
        return False
    zone, = zones
    if binding.area_id not in {zone.get('area_id'), *zone.get('covered_area_ids', ())}:
        return False
    native = rule_scope(inventory, catalog, zone['anchor_id'], binding.automation)
    if not native or 'native_membership' not in native[1]:
        return False
    if binding.output:
        owners = {item['anchor_id'] for item in inventory['items']
                  for row in item['physical_inventory']['entities']
                  if row['id'] == binding.output and not row.get('disabled')
                  and any(edge['kind']=='native_membership' for edge in row['relations'])}
        if owners != {zone['anchor_id']} or not any(
                row['entity_id']==binding.output and row.get('platform') not in ('group','template','switch_as_x')
                and row.get('disabled_by') is None for row in snapshot['entities']) or not any(
                row['entity_id']==binding.output and 'entity_id' not in row.get('attributes',{})
                and row.get('state') in ('on','off') for row in snapshot['states']):
            return False
    return any(row['id'] == binding.signal and not row.get('disabled')
               and any(edge['kind'] == 'native_membership' for edge in row['relations'])
               for row in zone['physical_inventory']['entities']) and any(
        row['entity_id'] == binding.automation and row.get('state') == 'on' for row in snapshot['states'])



async def _selection_inventory(request: web.Request) -> web.Response:
    return web.json_response(await request.app[SERVICE_KEY].selection_inventory(request.match_info["area_id"]))


async def _zones(request: web.Request) -> web.Response:
    service = request.app[SERVICE_KEY]
    if request.query.get('structure') == '1':
        from .core.zone_structure import KEY
        async with service._projection_lock:
            items = await service.zones.list()
            summaries = {}
            for zone in items:
                profile = (await service.context.get(zone['zone_id'])).get(KEY)
                summaries[zone['zone_id']] = {'saved': profile is not None,
                    'member_count': len((profile or {}).get('members', {})),
                    'label_id': (profile or {}).get('label_id'), 'label_name': (profile or {}).get('label_name'),
                    'ha_link_kinds': sorted((profile or {}).get('ha_links', {}))}
            return web.json_response({'items': items, 'structure': summaries,
                'areas': await service.world.areas()}, headers={'Cache-Control':'no-store'})
    return web.json_response({'items': await service.zones.list(), 'results': service._zone_results})


async def _habitus_guidance(request: web.Request) -> web.Response:
    if request.query:
        raise web.HTTPBadRequest(text='No query parameters supported')
    settings = request.app[SERVICE_KEY].settings
    if settings.atlas_editorial_transport == 'unix':
        guidance = await read_atlas_guidance(settings.data_dir, settings.atlas_editorial_sha256)
    else:
        pin = settings.atlas_editorial_sha256 if not settings.atlas_editorial_transport else 'invalid'
        guidance = await asyncio.to_thread(load_habitus_guidance, settings.data_dir, pin)
    return web.json_response(guidance, headers={'Cache-Control': 'no-store'})


async def _ingress_owner_direct_read(request, reader, *, motion_local=False, relevance_prepare=None,
                                     relevance_dispatched=None, relevance_active=None):
    from .hermes_catalog_api import ingress_actor,verify_admin
    service=request.app[SERVICE_KEY]
    settings=service.settings
    denied=lambda:web.json_response({'error':'authority_unavailable'},status=403,headers={'Cache-Control':'no-store'})
    relevance_local=relevance_prepare is not None
    local=motion_local or relevance_local
    if not settings.canonical_build:
        return denied() if local else await reader(request)
    if not settings.supervisor_token:return denied()
    actor=ingress_actor(request,settings)
    transport=request.transport
    def current():
        return (actor is not None and request.app[SERVICE_KEY].settings is settings and request.transport is transport
                and transport is not None and not transport.is_closing() and ingress_actor(request,settings)==actor)
    admitted=current
    if local:
        from .app_host_session_api import EXPECTED_ACTOR, _OLD
        from .learning_entry_api import MOTION_PROVENANCE_PATH, MOTION_RELEVANCE_PATH
        local_path=MOTION_RELEVANCE_PATH if relevance_local else MOTION_PROVENANCE_PATH
        store,retired=service.selections,False
        store_path=store.path
        def motion_current():
            nonlocal retired
            if retired:return False
            try:
                if (current() and request.app[SERVICE_KEY] is service and service.selections is store
                        and store.path==store_path and request.method=='POST' and request.path==local_path
                        and request.raw_path==local_path and not request.query
                        and request.headers.getall(EXPECTED_ACTOR,[])==[actor]
                        and request.headers.getall('Sec-Fetch-Site',[]) in ([],['same-origin'])
                        and not any(request.headers.getall(key,[]) for key in _OLD)
                        and (not relevance_local or relevance_active())):
                    return True
            except Exception:
                pass
            retired=True;return False
        admitted=motion_current
    if not admitted() or request.headers.getall('Sec-Fetch-Site',[]) not in ([],['same-origin']):
        return denied()
    if relevance_local:
        # A held request body must not inherit a stale pre-write admin check.
        problem=await relevance_prepare()
        if not admitted():return denied()
        if problem is not None:return problem
    if not await verify_admin(settings.supervisor_token,actor) or not admitted():return denied()
    response=await reader(request,admitted) if local else await reader(request)
    if not admitted() or not await verify_admin(settings.supervisor_token,actor) or not admitted():
        if relevance_local and relevance_dispatched():
            return web.json_response({'error':'outcome_uncertain'},status=503,headers={'Cache-Control':'no-store'})
        return denied()
    return response


async def _owner_habitus_inventory(request):
    return await _ingress_owner_direct_read(request,_habitus_inventory)

async def _owner_history_view(request):
    return await _ingress_owner_direct_read(request,_history_view)


async def _habitus_inventory(request: web.Request, *, projection_locked: bool = False) -> web.Response:
    from .core.habitus_inventory import LIVE_INVENTORY_RESPONSE_BUDGET, project_inventory
    from .core.habitus_snapshot import SNAPSHOT_SOURCE, load_habitus_snapshot
    from .core.zone_sonos_favorite import load_binding, project_favorite

    service = request.app[SERVICE_KEY]
    headers = {'Cache-Control': 'no-store'}
    settings = service.settings

    def unavailable(reason, code, *, source=None):
        data = project_inventory([], [], [], source_status=reason, source_at=None,
                                 current_states={} if source is None and settings.canonical_build else None)
        if source is not None:
            data['source'] = source
        return web.json_response(data, status=code, headers=headers)

    if settings.ha_lab_inventory_sha256:
        data = await asyncio.to_thread(load_habitus_snapshot, settings.data_dir, settings.ha_lab_inventory_sha256)
        if data is None:
            return unavailable('lab_snapshot_unavailable', 503, source=SNAPSHOT_SOURCE)
        return web.json_response(data, headers=headers)

    # A stop already owns the projection lock before requesting a fresh snapshot.
    profiles = await _saved_habitus_profiles(service) if projection_locked else None
    deadline = asyncio.get_running_loop().time() + 14
    favorite = None
    if settings.canonical_build and settings.zone_sonos_favorite_sha256 and not projection_locked:
        favorite = await asyncio.to_thread(load_binding, settings.data_dir, settings.zone_sonos_favorite_sha256)
    status, data, basis = await _live_habitus_inventory(
        service, profiles=profiles,
        include_snapshot=favorite is not None,
        light_configuration=request.method == 'GET' and not projection_locked,
    )
    if status != 'current':
        return unavailable(status, 200 if status == 'label_missing' else 503)
    assert data is not None  # The current status always carries a projection.
    if favorite is not None and basis is not None:
        async def reread_inventory():
            return await _live_habitus_inventory(service, include_snapshot=True)

        lost = await project_favorite(favorite, data, basis[0], service.client, reread_inventory, deadline=deadline)
        if lost is not None:
            return unavailable(lost, 200 if lost == 'label_missing' else 503)
    response = web.json_response(data, headers=headers)
    if (response.content_length or 0) > LIVE_INVENTORY_RESPONSE_BUDGET:
        for zone in data['items']:
            zone.pop('light_dependencies', None)
            zone.pop('light_configuration', None)
            zone.pop('sonos_favorite', None)
        response = web.json_response(data, headers=headers)
    if (response.content_length or 0) > LIVE_INVENTORY_RESPONSE_BUDGET and 'attention' in data:
        # An additive projection must never make the existing inventory unreadable.
        data['attention'] = {'status': 'limit_exceeded', 'items': []}
        response = web.json_response(data, headers=headers)
        if (response.content_length or 0) > LIVE_INVENTORY_RESPONSE_BUDGET:
            del data['attention']
            response = web.json_response(data, headers=headers)
    if (response.content_length or 0) > LIVE_INVENTORY_RESPONSE_BUDGET:
        return unavailable('limit_exceeded', 503)
    return response


async def _saved_habitus_profiles(service):
    """Collect saved claims while the caller owns the projection lock."""
    from .core.zone_structure import KEY

    saved = []
    organization = {}
    for zone in await service.zones.list():
        context = await service.context.get(zone['zone_id'])
        profile = context.get(KEY)
        if profile:
            saved.append((zone, profile))
            organization[zone['zone_id']] = context.get('organization', {}).get('assignments', {})
    return saved, organization


async def _brain_galaxy_inventory(request):
    from .core.brain_galaxy import project_galaxy

    service = request.app[SERVICE_KEY]
    if service.settings.ha_lab_inventory_sha256:
        return 'unavailable', None
    status, inventory, basis = await _live_habitus_inventory(service, include_snapshot=True)
    if status != 'current' or inventory is None or basis is None:
        return status, None
    snapshot, _ = basis
    from .core.room_controls import annotate
    annotate(inventory, snapshot)  # Match native review eligibility; never grants permission.
    data = project_galaxy(inventory, snapshot, inventory['observed_at'])
    return data['source_status'], data


async def _brain_playback_binding(request, zone_key):
    from .core.brain_galaxy import project_galaxy
    service = request.app[SERVICE_KEY]
    if service.settings.ha_lab_inventory_sha256:
        return None
    status, inventory, basis = await _live_habitus_inventory(service, include_snapshot=True)
    if status != 'current' or not inventory or not basis:
        return None
    snapshot, _ = basis
    galaxy = project_galaxy(inventory, snapshot, inventory['observed_at'])
    row = next((z for z in galaxy['zones'] if z['key'] == zone_key), None)
    if row is None or row['coverage']['status'] != 'current':
        return None
    zone = next((z for z in inventory['items'] if z['anchor_id'] == row['anchor']), None)
    if zone is None or zone.get('status') != 'bound' or type(zone.get('revision')) is not int:
        return None
    areas = frozenset(a for a in [zone.get('area_id'), *zone.get('covered_area_ids', ())] if a)
    members = frozenset(entity['entity_id'] for device in row['devices'] for entity in device['entities']
                        if entity['entity_id'].startswith(('binary_sensor.', 'sensor.')))
    return zone['zone_id'], zone['revision'], areas, members


async def _live_habitus_inventory(service, *, profiles=None, include_snapshot=False, light_configuration=False, configuration_reader=None):
    from datetime import UTC, datetime
    from aiohttp import ClientError
    from .core.habitus_inventory import ANCHOR_LABEL, project_inventory
    from .ha.world import WorldModel

    try:
        async with asyncio.timeout(12):
            snapshot = await service.client.snapshot(include_labels=True)
    except (HomeAssistantError, ClientError, TimeoutError, ValueError):
        return 'unavailable', None, None
    if not isinstance(snapshot, dict):
        return 'unavailable', None, None
    label_ids = None
    for key, id_key in (('areas','area_id'), ('entities','entity_id'), ('devices','id'),
                        ('states','entity_id'), ('labels','label_id')):
        rows = snapshot.get(key)
        if not isinstance(rows, list) or len(rows) > 50000:
            return 'unavailable', None, None
        identifiers = set()
        for row in rows:
            if not isinstance(row, dict) or not isinstance(row.get(id_key), str) or not row[id_key] or row[id_key] in identifiers:
                return 'unavailable', None, None
            if key in ('areas', 'entities', 'devices') and (not isinstance(row.get('labels', []), list) or
                    any(not isinstance(label, str) for label in row.get('labels', []))):
                return 'unavailable', None, None
            if key == 'states' and not isinstance(row.get('attributes', {}), dict):
                return 'unavailable', None, None
            identifiers.add(row[id_key])
        if key == 'labels':
            label_ids = identifiers
    if not label_ids or ANCHOR_LABEL not in label_ids:
        return 'label_missing', None, None
    observed_at = datetime.now(UTC).isoformat()
    # This explicit read does not replace the runtime world or trigger evaluators.
    world = WorldModel()
    await world.replace(snapshot)
    catalog = await world.organization_catalog()
    if sum(ANCHOR_LABEL in (row.get('labels') or []) for row in snapshot['entities']) != sum(
            ANCHOR_LABEL in row['labels'] for row in catalog):
        return 'unavailable', None, None
    if profiles is None:
        async with service._projection_lock:
            profiles = await _saved_habitus_profiles(service)
    saved, organization = profiles
    ha_config = snapshot.get('config')
    units = ha_config.get('unit_system') if isinstance(ha_config, dict) else None
    data = project_inventory(catalog, snapshot['areas'], saved,
        source_status='current', source_at=observed_at, organization=organization,
        labels=snapshot['labels'], devices=snapshot['devices'], require_registered_saved_labels=True,
        current_states={row['entity_id']: row for row in snapshot['states']} if service.settings.canonical_build else None,
        temperature_unit=units.get('temperature') if isinstance(units, dict) else None)
    settings = service.settings
    reviewed = ()
    if settings.canonical_build and light_configuration and data['source_status'] == 'current':
        from .core.room_controls import annotate
        annotate(data, snapshot)
    if settings.canonical_build and settings.light_dependency_sha256 and data['source_status'] == 'current':
        from .core.light_dependencies import load_light_dependencies, project_light_dependencies
        evidence = await asyncio.to_thread(load_light_dependencies, settings.data_dir, settings.light_dependency_sha256)
        if evidence is not None and evidence['schema'] == 'pilotsuite-light-dependencies-v2':
            reviewed = evidence['branches']
        elif evidence is not None:
            project_light_dependencies(data, snapshot, evidence)
    if settings.canonical_build and light_configuration and data['source_status'] == 'current':
        from .core.zone_light_configuration import project_zone_light_configuration
        # Server-owned capability only. The existing inventory contract is
        # unchanged unless local, hash-pinned effect evidence is configured.
        options = {}
        if any('effect' in row for row in reviewed):
            options['blueprint_reader'] = getattr(service, 'blueprint_reader', None)
        await project_zone_light_configuration(data, snapshot, configuration_reader or service.client.automation_config, reviewed, **options)
    return data['source_status'], data, (snapshot if include_snapshot else snapshot['labels'], catalog)


async def _habitus_rule_graph(request: web.Request) -> web.Response:
    from .core.brain_galaxy import galaxy_member, project_galaxy, cross_zone_references
    from .core.habitus_rule_graph import SCHEMA, project_rule, reference_identities, rule_scope
    from .core.organization import ENTITY

    query = request.query
    headers = {'Cache-Control': 'no-store'}

    def reject(status, code):
        return web.json_response({'schema': SCHEMA, 'status': status, 'steps': []}, status=code, headers=headers)

    keys = set(query)
    if keys=={'zone','view'} and len(query)==2 and query['view']=='logic':
        from .core.zone_logic import Changed, overview
        from .core.habitus_inventory import LIVE_INVENTORY_RESPONSE_BUDGET
        service=request.app[SERVICE_KEY]
        anchor=query['zone']
        if not (len(anchor)<=160 and anchor.startswith('binary_sensor.') and ENTITY.fullmatch(anchor)):
            return reject('invalid_scope',400)
        if not service.settings.canonical_build or service.settings.ha_lab_inventory_sha256:
            return reject('live_source_required',503)
        try:
            async with asyncio.timeout(30):
                payload=await overview(service,anchor,_live_habitus_inventory)
                response=web.json_response(payload,headers=headers)
                if response.content_length > LIVE_INVENTORY_RESPONSE_BUDGET:
                    return reject('limit_exceeded',503)
                return response
        except Changed:
            return reject('binding_changed',409)
        except (HomeAssistantError,TimeoutError,ValueError,TypeError,RecursionError):
            return reject('configuration_unavailable',503)
    scoped = keys == {'zone', 'rule', 'zone_key', 'member_key'}
    if len(query) != len(keys) or (not scoped and keys != {'zone', 'rule'}):
        return reject('invalid_scope', 400)
    if scoped and any(len(query[k]) != 64 or set(query[k]) - set('0123456789abcdef')
                      for k in ('zone_key', 'member_key')):
        return reject('invalid_scope', 400)
    anchor, rule = query['zone'], query['rule']
    if (any(len(value) > 160 or not ENTITY.fullmatch(value) for value in (anchor, rule))
            or not anchor.startswith('binary_sensor.') or not rule.startswith(('automation.', 'script.'))):
        return reject('invalid_scope', 400)
    service = request.app[SERVICE_KEY]
    if service.settings.ha_lab_inventory_sha256:
        return reject('live_source_required', 503)
    try:
        async with asyncio.timeout(30):
            status, inventory, basis = await _live_habitus_inventory(service, include_snapshot=True)
            if status != 'current' or inventory is None or basis is None:
                return reject(status, 503)
            snapshot, catalog = basis
            admitted = rule_scope(inventory, catalog, anchor, rule)
            if admitted is None:
                return reject('binding_unverified', 404)
            key, relations, zone = admitted
            member = None
            if scoped:
                member = galaxy_member(inventory, snapshot, anchor, query['zone_key'], query['member_key'])
                if member is None or 'native_membership' not in relations:
                    return reject('binding_unverified', 404)
            if zone['physical_inventory']['status'] != 'current':
                return reject('limit_exceeded', 503)
            config = await (service.client.automation_config(rule) if rule.startswith('automation.')
                            else service.client.script_config(rule))
            projection = project_rule(config, rule, zone, relations, inventory, catalog, snapshot)
            status, inventory_after, basis_after = await _live_habitus_inventory(service, include_snapshot=True)
            if status != 'current' or inventory_after is None or basis_after is None:
                return reject(status, 503)
            snapshot_after, catalog_after = basis_after
            after = rule_scope(inventory_after, catalog_after, anchor, rule)
            if after is None or after[0] != key or after[2]['physical_inventory']['status'] != 'current':
                return reject('binding_changed', 409)
            if scoped and galaxy_member(inventory_after, snapshot_after, anchor, query['zone_key'], query['member_key']) != member:
                return reject('binding_changed', 409)
            if (reference_identities(projection, catalog) != reference_identities(projection, catalog_after)
                    or project_rule(config, rule, after[2], after[1], inventory_after, catalog_after, snapshot_after) != projection):
                return reject('references_changed', 409)
            cross = []
            if scoped:
                def zone_refs(inv, snap):
                    return cross_zone_references(projection, project_galaxy(inv,snap,inv['observed_at']), query['zone_key'])
                cross = zone_refs(inventory,snapshot)
                if cross != zone_refs(inventory_after,snapshot_after):
                    return reject('references_changed',409)
                if cross:
                    from .core.zone_light_configuration import revision
                    latest = await (service.client.automation_config(rule) if rule.startswith('automation.')
                                    else service.client.script_config(rule))
                    if revision(config) != revision(latest):
                        return reject('references_changed',409)
    except (HomeAssistantError, TimeoutError, ValueError, TypeError, RecursionError):
        return reject('configuration_unavailable', 503)
    if scoped:
        return web.json_response({'status': 'current', **({'cross_zone': cross} if cross else {}), 'roles': sorted({ref['role']
            for step in projection['steps'] for ref in step['references']
            if ref.get('id') == member and ref['resolution'] == 'registered' and ref['form'] != 'template_literal'})}, headers=headers)
    return web.json_response(projection, headers=headers)


async def _entity_catalog(request: web.Request) -> web.Response:
    return web.json_response({'items': await request.app[SERVICE_KEY].world.catalog()})


async def _zone_detail(request: web.Request) -> web.Response:
    from .core.zone_structure import KEY, entity_assignment
    service = request.app[SERVICE_KEY]
    zid = request.match_info['zone_id']
    headers = {'Cache-Control': 'no-store'}
    async with service._projection_lock:
        zone = next((row for row in await service.zones.list() if row['zone_id'] == zid), None)
        if zone is None:
            return web.json_response({'error': 'zone_not_found', 'message': 'Habituszone nicht gefunden.'},
                                     status=404, headers=headers)
        profile = (await service.context.get(zid)).get(KEY)
        catalog = await service.world.organization_catalog()
        assignment = entity_assignment(zone, profile, catalog)
    return web.json_response({**zone, 'entity_assignment': assignment}, headers=headers)


async def _zone_labels(request: web.Request) -> web.Response:
    from .core.zone_structure import label_catalog, label_members
    from .core.zone_ontology import ROLES
    service = request.app[SERVICE_KEY]
    labels = await service.client.zone_labels()
    catalog = await service.world.organization_catalog()
    label_id = request.match_info.get('label_id')
    result = label_members(label_id, labels, catalog) if label_id else {'items': label_catalog(labels, catalog), 'roles': list(ROLES)}
    return web.json_response(result, headers={'Cache-Control': 'no-store'})


async def _zone_candidates(request: web.Request) -> web.Response:
    from .core.zone_ontology import ROLES, display_role_suggestion
    from .core.zone_structure import candidate_rows
    try:
        payload = await request.json()
    except ValueError as exc:
        raise InvalidSelection('Ungültiges JSON') from exc
    if not isinstance(payload, dict) or set(payload) not in ({'area_ids', 'entity_ids'}, {'area_ids', 'entity_ids', 'label_id'}):
        raise InvalidSelection('Bereiche und zusätzliche Entitäten erforderlich')
    for key, maximum in (('area_ids', 100), ('entity_ids', 500)):
        values = payload[key]
        if not isinstance(values, list) or len(values) > maximum or any(not isinstance(v,str) or not v or len(v)>255 for v in values):
            raise InvalidSelection('Ungültige oder zu große Kandidatenauswahl')
    service = request.app[SERVICE_KEY]
    labels = await service.client.zone_labels()
    label_id = payload.get('label_id')
    if label_id is not None and (not isinstance(label_id, str) or label_id not in {row['label_id'] for row in labels}):
        raise InvalidSelection('Gewähltes Zonenlabel fehlt')
    roles = {row['label_id']:row['name'] for row in labels if row['name'] in ROLES}
    members = [{**row, **display_role_suggestion(row), 'habitus_roles':sorted({roles[key] for key in set(row['labels']) | set(row.get('device_labels', [])) if key in roles}),
                'device_habitus_roles':sorted({roles[key] for key in row.get('device_labels', []) if key in roles}),
                'membership_source':'area' if row['area_id'] in payload['area_ids'] else 'explicit'}
               for row in candidate_rows(await service.world.organization_catalog(),
                                         payload['area_ids'], payload['entity_ids'], label_id)]
    if len(members) > 500:
        raise InvalidSelection('Mehr als 500 Kandidaten; Bereiche oder Zusatzentitäten eingrenzen')
    return web.json_response({'members':members, 'roles':list(ROLES)}, headers={'Cache-Control':'no-store'})


async def _zone_structure(request: web.Request) -> web.Response:
    from .core.zone_structure import KEY, member_identities
    service = request.app[SERVICE_KEY]
    zid = request.match_info['zone_id']
    async with service._projection_lock:
        inventory = await service.selection_inventory(zid)
        config = await service.context.get(zid)
        decisions = (await service.selections.get(zid))['decisions']
        identities = member_identities(config.get(KEY), await service.world.organization_catalog())
    result = {'zone_id': zid, 'revision': inventory['revision'],
                              'profile': config.get(KEY), 'decisions': decisions,
                              'member_identities': identities, 'identity_basis':'cached_registry_not_live_state'}
    result['plans'] = [plan for plan in await service.plans.organization_plans(zid)
                       if plan['kind'] == 'structure_labels']
    if request.query.get('verify') == '1':
        import asyncio
        from datetime import UTC, datetime
        from .core.zone_structure import verify_structure
        from .ha.client import HomeAssistantError
        zone = next(z for z in await service.zones.list() if z['zone_id'] == zid)
        try:
            labels, registry, devices, areas = await asyncio.gather(service.client.zone_labels(),
                service.client.zone_output_registry(), service.client.zone_label_devices(),
                service.client.zone_structure_areas())
        except (HomeAssistantError, TimeoutError):
            return web.json_response({'message': 'HA-Strukturprüfung nicht bestätigt. Erneut prüfen.',
                'verification': {'state': 'unconfirmed'}}, status=503, headers={'Cache-Control':'no-store'})
        measurement_states = None
        if (config.get(KEY) or {}).get('ha_links', {}).get('illuminance_source'):
            try:
                measurement_states = await service.client.zone_output_states()
            except (HomeAssistantError, TimeoutError):
                pass  # Keep registry evidence; the optical basis will be marked unconfirmed.
        async with service._projection_lock:
            fresh = await service.selection_inventory(zid)
            if fresh['revision'] != inventory['revision']:
                raise SelectionConflict('Zonenstruktur während der Prüfung geändert; erneut prüfen')
            result['verification'] = verify_structure(config.get(KEY), labels, registry, devices, areas, zone['area_ids'],
                                                      measurement_states=measurement_states)
            try:
                await service._zone_structure_shared_roles(zid, [], labels)
            except SelectionConflict:
                result['verification']['state'] = 'different'
                result['verification']['issues'].append('shared_roles_conflict')
            result['verification']['checked_at'] = datetime.now(UTC).isoformat()
            result['verification']['basis'] = 'fresh_ha_registries'
    return web.json_response(result, headers={'Cache-Control': 'no-store'})


async def _zone_export(request: web.Request) -> web.Response:
    service = request.app[SERVICE_KEY]
    async with service._projection_lock:
        items = [dict(zone, selection=await service.selections.get(zone['zone_id'])) for zone in await service.zones.list()]
        return web.json_response({'format': 'pilotsuite-habitus-zones', 'schema': 1, 'items': items},
                                 headers={'Content-Disposition': 'attachment; filename="pilotsuite-zones.json"'})


async def _confirm_zone_links(service, requested, catalog, profile, reviewed=None):
    from .core.organization import fingerprint
    from .core.zone_structure import _saved_ha_links
    if reviewed is None:
        # Older callers did not submit a preview identity. Keep their contract,
        # but never persist an identity different from the current selection catalog.
        proposed = _saved_ha_links(requested, catalog, profile)
        previous = (profile or {}).get('ha_links', {})
        reviewed = {key: fingerprint(link['identity']) for key, link in proposed.items()
                    if previous.get(key, {}).get('entity_id') != link['entity_id']}
    if reviewed:
        try:
            async with asyncio.timeout(8):
                registry = await service.client.zone_output_registry()
                states = await service.client.zone_output_states() if 'illuminance_source' in reviewed else {}
        except TimeoutError as exc:
            raise HomeAssistantError('Module registry verification timed out') from exc
        current = {row['entity_id']: row for row in registry if isinstance(row.get('entity_id'), str)}
        if len(current) != len(registry):
            raise HomeAssistantError('Ambiguous module registry')
        catalog = [{**row, 'in_registry':True, 'disabled':row.get('disabled_by') is not None}
                   for row in current.values()]
        if 'illuminance_source' in reviewed:
            selected = requested.get('illuminance_source')
            for row in catalog:
                if row['entity_id'] == selected:
                    attrs = states.get(row['entity_id'], {}).get('attributes')
                    if not isinstance(attrs, dict):
                        attrs = {}
                    row.update(device_class=attrs.get('device_class'), unit=attrs.get('unit_of_measurement'))
                    break
    return _saved_ha_links(requested, catalog, profile, reviewed_links=reviewed)


async def _require_graph_origin(service, origin):
    """Use the live inventory rules under the local save guard, never a lab snapshot."""
    profiles = await _saved_habitus_profiles(service)
    status, data, registry = await _live_habitus_inventory(service, profiles=profiles)
    if status != 'current' or data is None or registry is None or not any(
        row['status'] == 'bound' and all(row.get(key) == value for key, value in origin.items())
        for row in data['items']
    ):
        raise SelectionConflict('Native Zonenzuordnung nicht mehr bestätigt. Habitus-Bestand erneut lesen.')
    return registry


async def _save_zone(request: web.Request) -> web.Response:
    service = request.app[SERVICE_KEY]
    try:
        payload = await request.json()
    except ValueError as exc:
        raise InvalidSelection('invalid JSON') from exc
    zone_id = request.match_info.get('zone_id')
    origin = None
    if isinstance(payload, dict) and 'graph_origin' in payload:
        origin = payload.pop('graph_origin')
        if (not zone_id or not isinstance(origin, dict) or set(origin) != {'anchor_id', 'zone_id', 'revision'}
                or any(not isinstance(origin[key], str) or not 0 < len(origin[key]) <= 255
                       for key in ('anchor_id', 'zone_id'))
                or type(origin['revision']) is not int or origin['revision'] < 0
                or type(payload.get('revision')) is not int):
            raise InvalidSelection('Ungültige Herkunft aus dem Habitus-Bestand')
        if origin['zone_id'] != zone_id or origin['revision'] != payload['revision']:
            raise SelectionConflict('Herkunft passt nicht zur Zone oder Basisrevision')
    if zone_id and isinstance(payload, dict) and set(payload) in ({'revision', 'ha_links'}, {'revision', 'ha_links', 'reviewed_links'}):
        from .core.zone_structure import KEY as STRUCTURE
        async with service._projection_lock:
            previous = next((z for z in await service.zones.list() if z['zone_id'] == zone_id), None)
            profile = (await service.context.get(zone_id)).get(STRUCTURE) if previous else None
            if not previous or not profile:
                raise InvalidSelection('Zuerst die Zonenstruktur speichern')
            reviewed = payload.get('reviewed_links')
            if 'reviewed_links' in payload and (not isinstance(reviewed, dict) or not isinstance(payload['ha_links'], dict)):
                raise InvalidSelection('Ungültige Modulvorschau')
            if type(payload['revision']) is int and payload['revision'] != previous['revision']:
                raise SelectionConflict('Zonenrevision hat sich geändert')
            catalog = await service.world.organization_catalog()
            links = await _confirm_zone_links(service, payload['ha_links'], catalog, profile, reviewed)
            setup = {**profile, 'ha_links': links}
            definition = {key: previous[key] for key in ('name', 'area_ids', 'extra_entity_ids', 'enabled', 'profile')}
            if origin is not None:
                await _require_graph_origin(service, origin)
            saved = await service.zones.save(definition, zone_id, payload['revision'], setup=setup, relevant=None)
            await service._derive()
            return web.json_response(saved)
    expected = {'definition', 'revision'} if zone_id else {'definition'}
    if not isinstance(payload, dict) or set(payload) not in (expected, expected | {'setup'}, expected | {'setup', 'structure_only'}):
        raise InvalidSelection('invalid zone request fields')
    structural = payload.get('structure_only') is True
    if 'structure_only' in payload and (not structural or not isinstance(payload['setup'], dict) or 'relevant_entity_ids' in payload['setup']):
        raise InvalidSelection('Strukturauftrag darf keine Auswertungsentscheidung enthalten')
    definition = service.zones.validate(payload['definition'])
    labels = await service.client.zone_labels() if 'setup' in payload and origin is None else None
    async with service._projection_lock:
        previous = next((z for z in await service.zones.list() if z['zone_id'] == zone_id), {})
        if structural and (definition['enabled'] != previous.get('enabled', False) or
                           definition['profile'] != previous.get('profile', 'observe')):
            raise InvalidSelection('Strukturauftrag darf die Betriebsart nicht ändern')
        areas = {a['area_id'] for a in await service.world.areas()} | set(previous.get('area_ids', []))
        entities = {e['entity_id'] for e in await service.world.catalog() if not e['disabled']} | set(previous.get('extra_entity_ids', []))
        if not set(definition['area_ids']) <= areas or not set(definition['extra_entity_ids']) <= entities:
            raise InvalidSelection('unknown area or unavailable extra entity; reload the inventory')
        registry = await _require_graph_origin(service, origin) if origin is not None else None
        setup = None
        if 'setup' in payload:
            from .core.zone_structure import KEY as STRUCTURE, setup_profile
            old_structure = (await service.context.get(zone_id)).get(STRUCTURE) if zone_id else None
            setup_payload = payload['setup']
            if structural:
                if not isinstance(setup_payload.get('entity_ids'), list) or any(
                        not isinstance(eid, str) for eid in setup_payload['entity_ids']):
                    raise InvalidSelection('Strukturmitglieder müssen eine Liste von Entitäten sein')
                old_decisions = (await service.selections.get(zone_id))['decisions'] if zone_id else {}
                setup_payload = {**setup_payload, 'relevant_entity_ids': [eid for eid in setup_payload.get('entity_ids', [])
                    if old_decisions.get(eid) == 'relevant']}
            labels, catalog = registry if registry is not None else (labels, await service.world.organization_catalog())
            setup = setup_profile(setup_payload, labels, catalog, old_structure)
            if setup_payload.get('ha_links'):
                links = await _confirm_zone_links(service, setup_payload['ha_links'], catalog, old_structure)
                old_links = (old_structure or {}).get('ha_links', {})
                if origin is not None and any(old_links.get(kind, {}).get('entity_id') != link['entity_id']
                                              for kind, link in links.items()):
                    # A new module verification can perform another upstream read; do not commit an older origin.
                    labels, catalog = await _require_graph_origin(service, origin)
                    setup = setup_profile(setup_payload, labels, catalog, old_structure)
                    if setup.get('ha_links', {}) != links:
                        raise SelectionConflict('Modul-Identität während der Bestätigung geändert')
                setup['ha_links'] = links
            definition = service.zones.validate({**definition, 'extra_entity_ids':
                sorted(set(definition['extra_entity_ids']) | set(setup['members']))})
        saved = await service.zones.save(definition, zone_id, payload.get('revision'), setup=setup,
                                         relevant=None if structural else payload.get('setup', {}).get('relevant_entity_ids', []))
        await service._derive()
        return web.json_response(saved, status=200 if zone_id else 201)


async def _selection_patch(request: web.Request) -> web.Response:
    service = request.app[SERVICE_KEY]
    area_id = request.match_info["area_id"]
    try:
        payload = await request.json()
    except ValueError as exc:
        raise InvalidSelection("body must be valid JSON") from exc
    if not isinstance(payload, dict) or set(payload) not in ({"revision", "changes"}, {"revision", "changes", "active"}):
        raise InvalidSelection("body requires revision, changes and optionally active")
    if "active" in payload and type(payload["active"]) is not bool:
        raise InvalidSelection("active must be a boolean")
    async with service._projection_lock:
        inventory = await service.selection_inventory(area_id)
        known = {item["entity_id"] for item in inventory["items"] + inventory["missing"]}
        changes = payload["changes"]
        if not isinstance(changes, dict) or not set(changes).issubset(known):
            raise InvalidSelection("all changed entities must belong to this zone's inventory")
        await service.selections.patch(area_id, payload["revision"], changes, payload.get("active"))
        await service._derive()
        return web.json_response(await service.selection_inventory(area_id))


async def _cleanup(app: web.Application) -> None:
    await app[SERVICE_KEY].close()


async def _index(request: web.Request) -> web.StreamResponse:
    settings = request.app[SERVICE_KEY].settings
    if request.app[SERVICE_KEY]._rescue_error:
        return maintenance_page(WEB_DIR, local_test_build=settings.local_test_build,
                                canonical_build=settings.canonical_build)
    preview = INVENTORY_ROUTE in request.app.router
    summary = operator_latest_incident(request, request.app.get(INCIDENTS_KEY)) if preview else ''
    return web.Response(text=workspace_page(WEB_DIR, chat=settings.chat_enabled or request.app[LAB_STYX_KEY],
                                            run_inspector=request.app[RUN_INSPECTOR_KEY],
                                            inventory_preview=preview, incident_summary=summary,
                                            local_test_build=settings.local_test_build,
                                            canonical_build=settings.canonical_build), content_type="text/html",
                        headers={"Cache-Control": "no-store" if summary else "no-cache"})


async def _javascript(_: web.Request) -> web.FileResponse:
    return web.FileResponse(WEB_DIR / "app.js", headers={"Content-Type": "text/javascript", "Cache-Control": "no-cache"})


async def _product_evidence_page(request: web.Request) -> web.Response:
    from html import escape
    from urllib.parse import urlencode

    service = request.app[SERVICE_KEY]
    async with service._projection_lock:
        zones = await service.zones.list()
        rows = []
        for zone in zones:
            zone_id = zone['zone_id']
            revision = (await service.selections.get(zone_id))['revision']
            query = escape(urlencode({'zone_id': zone_id, 'zone_revision': revision}), quote=True)
            rows.append(f'<li>{escape(zone["name"])}: <a href="laufinspektor?{query}">Laufinspektor</a> '
                        f'<a href="styx?{query}">Styx</a></li>')
    slot = '<ul>' + ''.join(rows) + '</ul>' if rows else (
        '<p>Keine gespeicherte Zone vorhanden. Die in Home Assistant erkannten Zonen bleiben in '
        'PilotSuite lesbar. Ohne bestätigten Zonenkontext und Laufquelle gibt es keinen Laufbeleg.</p>')
    slot += '<p><a href="laufinspektor">Laufinspektor öffnen</a> · <a href="styx">Styx öffnen</a></p>'
    markup = (WEB_DIR / 'product-evidence.html').read_text(encoding='utf-8')
    return web.Response(text=markup.replace('<!-- saved-zone-choices -->', slot, 1), content_type='text/html',
                        headers={'Cache-Control': 'no-store'})


async def _product_styx_page(_: web.Request) -> web.FileResponse:
    return web.FileResponse(WEB_DIR / 'styx-run.html', headers={'Cache-Control': 'no-store'})


async def _product_run_inspector_page(_: web.Request) -> web.FileResponse:
    return web.FileResponse(WEB_DIR / 'product-run-inspector.html', headers={'Cache-Control': 'no-store'})


async def _product_evidence_asset(request: web.Request) -> web.FileResponse:
    name = request.match_info['name']
    content_type = 'text/css' if name.endswith('.css') else 'text/javascript'
    return web.FileResponse(WEB_DIR / name, headers={'Cache-Control': 'no-cache', 'Content-Type': content_type})


async def _product_atlas_summary(request: web.Request) -> web.Response:
    headers = {'Cache-Control': 'no-store'}
    if request.query:
        raise web.HTTPBadRequest(headers=headers)
    settings = request.app[SERVICE_KEY].settings
    result = await asyncio.to_thread(read_product_atlas_summary, settings.data_dir,
                                     settings.product_atlas_manifest_sha256)
    if result['status'] == 'unconfigured':
        result['status'] = 'disabled'
    result['direction'] = 'atlas_reads_pilotsuite'
    result['fallback'] = await asyncio.to_thread(load_habitus_guidance, settings.data_dir, '')
    return web.json_response(result, headers=headers,
                             status=200 if result['status'] in {'available', 'disabled'} else 503)


async def _product_atlas_current(request: web.Request) -> web.Response:
    from datetime import UTC, datetime
    from .brain_current import SCOPE, project_current_habitus

    headers = {'Cache-Control': 'no-store'}
    if request.query:
        raise web.HTTPBadRequest(headers=headers)
    service = request.app[SERVICE_KEY]
    scope = service.settings.product_atlas_current_scope
    if not SCOPE.fullmatch(scope) or service.settings.ha_lab_inventory_sha256:
        return web.json_response({'status': 'hold', 'reason': 'current_scope_not_enabled'},
                                 status=404, headers=headers)
    # The canonical Habitus reader is the only read path. No lab file or cached
    # world state substitutes for a failed read, and no supplier sees HA IDs.
    async with service._projection_lock:
        profiles = await _saved_habitus_profiles(service)
        status, inventory, _ = await _live_habitus_inventory(service, profiles=profiles)
        result = project_current_habitus(inventory if status == 'current' else None, scope,
                                         now=datetime.now(UTC), saved_profiles=profiles[0])
    return web.json_response(result, status=200 if result['status'] == 'prepared' else 503, headers=headers)


async def _product_atlas_detail(request: web.Request) -> web.Response:
    headers = {'Cache-Control': 'no-store'}
    if (request.headers.getall('X-PilotSuite-Read', []) != ['1']
            or request.headers.get('Sec-Fetch-Site') not in (None, 'same-origin')):
        raise web.HTTPForbidden(headers=headers)
    if request.content_type != 'application/json':
        raise web.HTTPUnsupportedMediaType(headers=headers)
    try:
        payload = await request.json()
        if request.query or type(payload) is not dict or set(payload) != {'reference'} or type(payload['reference']) is not dict:
            raise ValueError()
    except (ValueError, RecursionError):
        raise web.HTTPBadRequest(headers=headers)
    settings = request.app[SERVICE_KEY].settings
    result = await asyncio.to_thread(read_product_atlas_detail, settings.data_dir,
                                     settings.product_atlas_manifest_sha256, reference=payload['reference'])
    status = 200 if result['status'] == 'available' else 404 if result['status'] == 'not_found' else 503
    return web.json_response(result, headers=headers, status=status)


async def _history_javascript(_: web.Request) -> web.FileResponse:
    return web.FileResponse(WEB_DIR / "history.js", headers={"Content-Type": "text/javascript", "Cache-Control": "no-cache"})


async def _stylesheet(_: web.Request) -> web.FileResponse:
    return web.FileResponse(WEB_DIR / "styles.css", headers={"Content-Type": "text/css", "Cache-Control": "no-cache"})


async def _selection_javascript(_: web.Request) -> web.FileResponse:
    return web.FileResponse(WEB_DIR / "selections.js", headers={"Content-Type": "text/javascript", "Cache-Control": "no-cache"})


async def _health(_: web.Request) -> web.Response:
    return web.json_response({"status": "ok", "version": VERSION})


async def _ready(request: web.Request) -> web.Response:
    status = await request.app[SERVICE_KEY].status()
    ready = bool(status["ready"])
    return web.json_response(
        {"status": "ready" if ready else "degraded", **status},
        status=200 if ready else 503,
    )


async def _version(_: web.Request) -> web.Response:
    return web.json_response(
        {"version": VERSION, "architecture": ARCHITECTURE_VERSION}
    )


async def _status(request: web.Request) -> web.Response:
    status = await request.app[SERVICE_KEY].status()
    status['habitus']['recorder_review_configured'] = request.app[HABITUS_RECORDER_REVIEW_KEY]
    return web.json_response(status, headers={'Cache-Control': 'no-store'})


async def _architecture(_: web.Request) -> web.Response:
    return web.json_response(
        {
            "architecture": ARCHITECTURE_VERSION,
            "home_assistant_source_of_truth": True,
            "llm_in_critical_path": False,
            "read_only_release": READ_ONLY_RELEASE,
            "mutation_path": ["plan", "backup", "apply", "verify", "rollback"],
            "golden_zone": None,
        }
    )


async def _areas(request: web.Request) -> web.Response:
    return web.json_response({"items": await request.app[SERVICE_KEY].world.areas()})


async def _world(request: web.Request) -> web.Response:
    return web.json_response(await request.app[SERVICE_KEY].world.summary())


async def _golden_zone(request: web.Request) -> web.Response:
    return web.json_response(await request.app[SERVICE_KEY].golden_zone())


async def _moods(request: web.Request) -> web.Response:
    return web.json_response({"items": request.app[SERVICE_KEY].moods()})


async def _suggestions(request: web.Request) -> web.Response:
    return web.json_response({"items": request.app[SERVICE_KEY].suggestions()})


async def _audit(request: web.Request) -> web.Response:
    try:
        limit = int(request.query.get("limit", "100"))
    except ValueError:
        limit = 100
    return web.json_response(
        {"items": await request.app[SERVICE_KEY].audit.tail(limit)}
    )


async def _refresh(request: web.Request) -> web.Response:
    summary = await request.app[SERVICE_KEY].refresh(reason="api")
    return web.json_response({"status": "refreshed", "world": summary})


async def _create_plan(request: web.Request) -> web.Response:
    payload = await request.json()
    if not isinstance(payload, dict):
        raise InvalidPlan("request body must be an object")
    plan = await request.app[SERVICE_KEY].plans.create(payload)
    return web.json_response(plan, status=201)


async def _apply_plan(request: web.Request) -> web.Response:
    await request.app[SERVICE_KEY].plans.apply(request.match_info["plan_id"])
    raise AssertionError("read-only transaction boundary returned unexpectedly")


def main() -> None:
    settings = Settings.load()
    from pilotsuite.core.lab_run_source import LabRunSource
    source = (LabRunSource(settings.data_dir / 'ha-lab-run.json', settings.ha_lab_run_sha256)
              if settings.local_test_build and settings.ha_lab_run_sha256 else None)
    configure_logging(settings.log_level)
    LOGGER.info(
        "Starting PilotSuite version=%s architecture=%s mode=presence_adoption_review",
        VERSION,
        ARCHITECTURE_VERSION,
    )
    app = create_app(settings, brain_evidence_source=source, lab_scoped_styx=source is not None)
    if settings.canonical_build:
        from .bundled_ollama import bundled_ollama
        app.cleanup_ctx.append(bundled_ollama)
    web.run_app(app, host=settings.host, port=settings.port)


async def _brief_basis(service, zone_id, *, read_only=False):
    inventory = await service.selection_inventory(zone_id, bootstrap=False) if read_only else await service.selection_inventory(zone_id)
    report = await service.context.report(zone_id, read_only=True) if read_only else await service.context.report(zone_id)
    from pilotsuite.core.review import review_brief
    report['reviews'] = [dict(review_brief(pattern, report), zone_id=zone_id,
                              revision=inventory['revision'])
                         for pattern in report.get('patterns', [])]
    report['revision'] = inventory['revision']
    report['enabled'] = inventory['enabled']
    report['eligible'] = zone_id in service._learning_sources
    report['collection_state'] = (
        'off' if not report['config']['learning'] else
        'paused' if not report['enabled'] else
        'disconnected' if not (await service.status())['ready'] else
        'no_source' if not report['eligible'] else 'collecting')
    report['collecting_sources'] = service._learning_sources.get(zone_id, [])
    return inventory, report


async def _daily_brief_get(request):
    service = request.app[SERVICE_KEY]
    zone_id = request.match_info['zone_id']
    no_store = {'Cache-Control': 'no-store'}
    async with service._projection_lock:
        inventory, report = await _brief_basis(service, zone_id, read_only=True)
        brief = build_daily_brief(inventory, report)
    source = request.app.get(DAILY_EVIDENCE_KEY) if inventory['enabled'] else None
    brief['passive'] = await passive_day(source, service.context, zone_id, brief['revision'])
    async with service._projection_lock:
        current = next((zone for zone in await service.zones.list() if zone['zone_id'] == zone_id), None)
        if current is None or current['revision'] != brief['revision']:
            return web.json_response({'error': 'selection_conflict', 'message': 'Zonenstand geändert. Zone erneut öffnen.'},
                                     status=409, headers=no_store)
        draft = await asyncio.to_thread(observation_drafts.read_or_change, service.selections.path, zone_id)
        if draft['revision'] or any('draft_pin' in case for case in brief['passive'].get('cases', ())):
            brief['observation_draft'] = draft
        return web.json_response(brief, headers=no_store)


async def _observation_draft(request):
    service = request.app[SERVICE_KEY]
    zone_id = request.match_info['zone_id']
    no_store = {'Cache-Control': 'no-store'}
    method = request.method
    read = method in ('GET', 'HEAD')
    payload = comparison = None
    if not read:
        if (request.headers.get('X-PilotSuite-Chat') != '1' or
                request.headers.get('Sec-Fetch-Site') not in (None, 'same-origin')):
            raise web.HTTPForbidden(headers=no_store)
        if request.content_type != 'application/json':
            raise web.HTTPUnsupportedMediaType(headers=no_store)
        try:
            raw = await request.json()
        except (ValueError, RecursionError) as exc:
            raise InvalidSelection('Ungültiges JSON') from exc
        payload = observation_drafts.parse_request(raw, withdrawing=method == 'DELETE')

    async def zone():
        return next((entry for entry in await service.zones.list() if entry['zone_id'] == zone_id), None)

    async with service._projection_lock:
        current = await zone()
        if current is None:
            raise web.HTTPNotFound(headers=no_store)
        if method == 'PUT' and payload is not None:
            if not current['enabled'] or current['revision'] != payload['zone_revision']:
                raise SelectionConflict('Zonenbasis geändert oder pausiert. Alltagsbrief erneut lesen.')
            # The injected reader is bounded. Start validation only after entering
            # the projection guard, so a reference cannot age while we queue for it.
            passive = await passive_day(request.app.get(DAILY_EVIDENCE_KEY), service.context, zone_id, current['revision'])
            cases = [case for case in passive.get('cases', ()) if isinstance(case, dict)
                     and case.get('draft_pin') == payload['case_pin']]
            if len(cases) != 1:
                raise SelectionConflict('Belegbasis geändert oder nicht prüfbar. Alltagsbrief erneut lesen.')
            comparison = cases[0]
        result = await finish_thread(observation_drafts.read_or_change, service.selections.path,
                                     zone_id, payload, comparison)
    return web.json_response(result, headers=no_store)


async def _context_payload(service, zone_id, export=False):
    inventory, report = await _brief_basis(service, zone_id)
    if not export:
        report.pop('evidence', None)
        report.pop('context_evidence', None)
        report.pop('coverage_samples', None)
    report['drafts'] = await service.plans.drafts(zone_id, inventory)
    report['draft_target_candidates'] = [i for i in inventory['items'] if i['decision'] == 'relevant'
                                         and i['entity_id'].split('.')[0] in TARGET_DOMAINS]
    report['candidates'] = [i for i in inventory['items'] if i['decision'] == 'relevant']
    # Surface legacy automatic defaults so opening/saving cannot silently clear them.
    roles = dict(report['config']['roles'])
    for kind in ('temperature', 'humidity', 'illuminance', 'daylight_binary', 'light'):
        ids = [i['entity_id'] for i in report['candidates'] if i['suggested_role'] == kind
               and i['entity_id'] not in roles.get('reference_temperature', [])]
        if kind not in roles:
            roles[kind] = ids if kind == 'light' or len(ids) == 1 else []
    report['effective_roles'] = roles
    from pilotsuite.core.organization import binding_view
    report['organization'] = binding_view(report['config'], await service.world.organization_catalog()) if 'organization' in report['config'] else None
    from pilotsuite.core.foundation import build_foundation
    report['foundation'] = build_foundation(inventory, report)
    from pilotsuite.core.provisioning import provisioning_preview
    report['foundation']['provisioning'] = provisioning_preview(inventory, report['foundation'])
    from pilotsuite.core.presence_foundation import presence_contract
    report['foundation']['presence_contract'] = presence_contract(report['foundation'])
    from pilotsuite.core.helper_reconciliation import reconcile_helpers
    report['foundation']['helper_reconciliation'] = reconcile_helpers(report['foundation'], await service.world.catalog())
    from pilotsuite.core.setup_journey import setup_journey
    report['foundation']['setup_journey'] = setup_journey(report['foundation'], config=report['config'], inventory=inventory)
    from pilotsuite.core.capabilities import capability_matrix
    report['foundation']['capability_matrix'] = capability_matrix(report['foundation']['validated_roles'])
    from pilotsuite.core.guide import zone_guide
    zone_result = next((z for z in service._zone_results if z['zone_id'] == zone_id), {})
    report['guide'] = zone_guide(inventory, report, await service.status(), zone_result.get('summary', {}))
    report['daily_brief'] = build_daily_brief(inventory, report)
    report['modules'] = [
        {'id': 'references-v1', 'name': 'Zonenreferenzen', 'kind': 'deterministic',
         'state': 'active' if report['enabled'] else 'paused', 'configurable': 'Sensorrollen'},
        {'id': 'activity-v1', 'name': 'Wiederkehrende Aktivierungen', 'kind': 'learning',
         'state': report['collection_state'], 'configurable': 'Lernfreigabe und Mindestbelege'},
        {'id': 'activation-context-v1', 'name': 'Lichtkontext bei Aktivierungen', 'kind': 'learning',
         'state': report['collection_state'] if report['config'].get('context_learning') else 'off',
         'configurable': 'Zusätzliche Kontextfreigabe; Licht- und Helligkeitsrollen'},
        {'id': 'action-execution', 'name': 'Freigegebene HA-Aktionen', 'kind': 'planned', 'state': 'blocked'},
    ]
    return report


async def _presence_adoption_review(request):
    try: payload=await request.json()
    except ValueError as exc: raise InvalidSelection("invalid JSON") from exc
    return web.json_response(await request.app[SERVICE_KEY].presence_adoption_review(request.match_info["zone_id"],payload),
                             headers={"Cache-Control":"no-store"})


async def _presence_shadow(request):
    service=request.app[SERVICE_KEY]
    zone_id=request.match_info['zone_id']
    if request.method in ('GET','HEAD'):
        result=await service.presence_shadow(zone_id)
    else:
        try: payload=await request.json()
        except ValueError as exc: raise InvalidSelection('Ungültiges JSON') from exc
        result=await service.configure_presence_shadow(zone_id,payload)
    return web.json_response(result,headers={'Cache-Control':'no-store'})


async def _presence_runtime(request):
    service=request.app[SERVICE_KEY];zone_id=request.match_info["zone_id"]
    if request.method in ("GET","HEAD"): return web.json_response(await service.presence_runtime(zone_id))
    try: payload=await request.json()
    except ValueError as exc: raise InvalidSelection("invalid JSON") from exc
    return web.json_response(await service.configure_presence_runtime(zone_id,payload),headers={"Cache-Control":"no-store"})


async def _presence_replay(request):
    try: payload=await request.json()
    except ValueError as exc: raise InvalidSelection("invalid JSON") from exc
    return web.json_response(await request.app[SERVICE_KEY].presence_replay(
        request.match_info["zone_id"],payload),headers={"Cache-Control":"no-store"})


async def _lighting_preview(request):
    try: payload = await request.json()
    except ValueError as exc: raise InvalidSelection("invalid JSON") from exc
    return web.json_response(await request.app[SERVICE_KEY].lighting_preview(
        request.match_info["zone_id"], payload), headers={"Cache-Control": "no-store"})


async def _lighting_decision(request):
    try: payload = await request.json()
    except ValueError as exc: raise InvalidSelection("invalid JSON") from exc
    return web.json_response(await request.app[SERVICE_KEY].lighting_decision(
        request.match_info["zone_id"], payload), headers={"Cache-Control": "no-store"})


async def _helper_provision(request):
    from pilotsuite.ha.client import HomeAssistantError
    try:
        payload = await request.json()
    except ValueError as exc:
        raise InvalidSelection("invalid JSON") from exc
    try:
        result = await request.app[SERVICE_KEY].provision_helper(request.match_info["zone_id"], payload)
    except HomeAssistantError as exc:
        return web.json_response({"error":"helper_provisioning_unavailable","message":str(exc)},
                                 status=503,headers={"Cache-Control":"no-store"})
    return web.json_response(result,headers={"Cache-Control":"no-store"})


async def _context_get(request):
    service = request.app[SERVICE_KEY]
    async with service._projection_lock:
        return web.json_response(await _context_payload(service, request.match_info['zone_id']))


async def _context_export(request):
    service = request.app[SERVICE_KEY]
    async with service._projection_lock:
        return web.json_response(await _context_payload(service, request.match_info['zone_id'], True),
            headers={'Content-Disposition': 'attachment; filename="pilotsuite-learning.json"'})


async def _context_patch(request):
    from pilotsuite.core.context import ROLE_KINDS
    service = request.app[SERVICE_KEY]
    zone_id = request.match_info['zone_id']
    try: payload = await request.json()
    except ValueError as exc: raise InvalidSelection('invalid JSON') from exc
    if (not isinstance(payload, dict) or not {'revision', 'roles', 'learning'} <= set(payload)
            or set(payload) - {'revision', 'roles', 'learning', 'reset', 'detector', 'context_learning'}):
        raise InvalidSelection('revision, roles and learning required; unknown fields rejected')
    if 'context_learning' in payload and type(payload['context_learning']) is not bool:
        raise InvalidSelection('context_learning must be boolean')
    if 'detector' in payload:
        from pilotsuite.core.context import validate_detector
        validate_detector(payload['detector'])
    if not isinstance(payload['roles'], dict): raise InvalidSelection('roles must be a mapping')
    async with service._projection_lock:
        inventory = await service.selection_inventory(zone_id)
        previous = await service.context.get(zone_id)
        candidates = {i['entity_id']: i for i in inventory['items'] if i['decision'] == 'relevant'}
        for role, entities in payload['roles'].items():
            if role not in ROLE_KINDS or not isinstance(entities, list) or len(entities)>20 or any(not isinstance(e, str) for e in entities):
                raise InvalidSelection('Role groups require at most 20 entity IDs')
            for entity in entities:
                if entity in previous['roles'].get(role, []) and not payload['learning']: continue
                if entity not in candidates or candidates[entity]['suggested_role'] not in ROLE_KINDS[role]:
                    raise InvalidSelection('Role source must be a confirmed relevant entity of the matching type')
        await service.context.configure(zone_id, payload['revision'], payload['roles'], payload['learning'], reset=payload.get('reset', False), detector=payload.get('detector'), context_learning=payload.get('context_learning'))
        await service._derive()
        return web.json_response(await _context_payload(service, zone_id))


async def _pattern_feedback(request):
    service = request.app[SERVICE_KEY]
    try: payload = await request.json()
    except ValueError as exc: raise InvalidSelection('invalid JSON') from exc
    if not isinstance(payload, dict) or set(payload) != {'pattern_id', 'decision'} or not isinstance(payload['pattern_id'], str) or not isinstance(payload['decision'], str):
        raise InvalidSelection('pattern_id and decision required')
    async with service._projection_lock:
        await service.selection_inventory(request.match_info['zone_id'])
        await service.context.feedback(request.match_info['zone_id'], payload['pattern_id'], payload['decision'])
        return web.json_response(await _context_payload(service, request.match_info['zone_id']))


async def _draft_javascript(request):
    return web.FileResponse(WEB_DIR / 'drafts.js', headers={'Cache-Control': 'no-cache'})


async def _routine_drafts(request):
    service = request.app[SERVICE_KEY]
    zone_id = request.match_info['zone_id']
    payload = None
    if request.method not in ('GET', 'HEAD'):
        try: payload = await request.json()
        except ValueError as exc: raise InvalidSelection('Invalid JSON') from exc
        if not isinstance(payload, dict): raise InvalidSelection('Object required')
    async with service._projection_lock:
        inventory = await service.selection_inventory(zone_id)
        if request.method in ('GET', 'HEAD'):
            return web.json_response({'items': await service.plans.drafts(zone_id, inventory)})
        if request.method == 'POST':
            if set(payload) != {'pattern_id', 'zone_revision'}:
                raise InvalidSelection('pattern_id and zone_revision required')
            draft = await service.plans.create_draft(zone_id, payload['pattern_id'], payload['zone_revision'], inventory)
            return web.json_response(draft, status=201)
        if request.method == 'PATCH':
            return web.json_response(await service.plans.save_draft(zone_id, request.match_info['draft_id'], payload, inventory))
        if set(payload) not in ({'revision'}, {'revision', 'review_revision'}):
            raise InvalidSelection('revision and optionally review_revision required')
        await service.plans.delete_draft(zone_id, request.match_info['draft_id'], payload['revision'], payload.get('review_revision'))
        return web.json_response({'deleted': True})


async def _automation_review(request):
    from pilotsuite.ha.client import HomeAssistantError
    try: payload = await request.json()
    except ValueError as exc: raise InvalidSelection('Invalid JSON') from exc
    try:
        result = await request.app[SERVICE_KEY].compare_automations(
            request.match_info['zone_id'], request.match_info['draft_id'], payload,
            inspection=request.path.endswith('/automation-inspection'))
    except HomeAssistantError:
        # Do not echo upstream errors, credentials or partial household results.
        return web.json_response({'error': 'automation_review_unavailable',
            'message': 'Automationsvergleich derzeit nicht verfügbar. Erneut versuchen.'}, status=503,
            headers={'Cache-Control': 'no-store'})
    return web.json_response(result, headers={'Cache-Control': 'no-store'})


async def _automation_import(request):
    from pilotsuite.ha.client import HomeAssistantError
    try: payload = await request.json()
    except ValueError as exc: raise InvalidSelection('Invalid JSON') from exc
    if not isinstance(payload,dict) or set(payload) != {'automation_id','zone_revision'}:
        raise InvalidSelection('automation_id and zone_revision required')
    try:
        result=await request.app[SERVICE_KEY].import_existing_automation(
            request.match_info['zone_id'], payload['automation_id'], payload['zone_revision'])
    except HomeAssistantError:
        return web.json_response({'error':'automation_import_unavailable',
          'message':'Automation derzeit nicht lesbar. Keine Übernahme erfolgt.'},status=503,
          headers={'Cache-Control':'no-store'})
    return web.json_response(result,headers={'Cache-Control':'no-store'})


async def _history_request(request, importing=False):
    try: payload = await request.json()
    except ValueError as exc: raise InvalidSelection('invalid JSON') from exc
    return web.json_response(await request.app[SERVICE_KEY].history_view(
        request.match_info['zone_id'],payload,import_learning=importing))


async def _history_view(request):
    return await _history_request(request)


async def _history_import(request):
    return await _history_request(request, True)


if __name__ == "__main__":
    main()
