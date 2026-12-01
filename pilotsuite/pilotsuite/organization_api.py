"""Ingress-protected organization endpoints; explicit operations, no generic proxy."""
import asyncio
from aiohttp import web
from .core import scoped_chat_evidence
from .core.bound_run import supports_binding
from .core.organization_store import NATIVE_LAB_KIND
from .core.selections import InvalidSelection
from .ha.client import HomeAssistantError


def register_organization(app,service_key,web_dir,*,evidence_source=None):
    async def endpoint(request):
        service=request.app[service_key];zid=request.match_info['zone_id']
        if request.method in ('GET','HEAD'):
            if 'plan_id' in request.match_info:
                result=await service.plans.organization_plan_get(zid,request.match_info['plan_id'])
                if result['kind'] == NATIVE_LAB_KIND:
                    raise web.HTTPNotFound(headers={'Cache-Control':'no-store'})
            else: result=await service.organization_overview(zid)
        else:
            try: payload=await request.json()
            except ValueError as exc: raise InvalidSelection('Ungültiges JSON') from exc
            operation=request.match_info.get('operation','bindings')
            methods={'bindings':service.organization_save,'analyze':service.organization_analyze,
                     'names':service.organization_name_preview,'repair-preview':service.organization_repair_preview}
            try:
                if 'plan_id' in request.match_info:
                    fn=service.organization_name_apply if operation=='apply' else service.organization_name_restore_preview
                    result=await fn(zid,request.match_info['plan_id'],payload)
                else: result=await methods[operation](zid,payload)
            except (HomeAssistantError,TimeoutError):
                return web.json_response({'error':'organization_unavailable',
                    'message':'Bestandszugriff nicht bestätigt. Keine automatische Wiederholung; Planstatus prüfen.'},status=503,
                    headers={'Cache-Control':'no-store'})
        return web.json_response(result,headers={'Cache-Control':'no-store'})

    app.router.add_get('/api/v1/zones/{zone_id}/organization',endpoint)
    app.router.add_patch('/api/v1/zones/{zone_id}/organization',endpoint)
    app.router.add_post('/api/v1/zones/{zone_id}/organization/{operation:analyze|names|repair-preview}',endpoint)
    app.router.add_get('/api/v1/zones/{zone_id}/organization/plans/{plan_id}',endpoint)
    app.router.add_post('/api/v1/zones/{zone_id}/organization/plans/{plan_id}/{operation:apply|restore-preview}',endpoint)
    async def asset(request):
        return web.FileResponse(web_dir / 'organization.js',headers={'Cache-Control':'no-cache'})
    app.router.add_get('/assets/organization.js',asset)
    if supports_binding(evidence_source):
        register_run_evidence(app, app[service_key].context, evidence_source)


def register_run_evidence(app, archive, source):
    no_store = {'Cache-Control': 'no-store'}
    lock = asyncio.Lock()

    async def list_runs(request):
        zone = request.match_info['zone_id']
        views = await scoped_chat_evidence.catalog(source, archive, await archive.brain_catalog(), zone_id=zone)
        if not scoped_chat_evidence.source_available(source):
            return web.json_response({'views': [], 'source_status': 'unavailable',
                                      'message': scoped_chat_evidence.SOURCE_UNAVAILABLE},
                                     status=503, headers=no_store)
        return web.json_response({'views': views}, headers=no_store)

    async def selected_run(request):
        if (request.headers.get('X-PilotSuite-Chat') != '1' or
                request.headers.get('Sec-Fetch-Site') not in (None, 'same-origin')):
            raise web.HTTPForbidden(headers=no_store)
        if request.content_type != 'application/json':
            raise web.HTTPUnsupportedMediaType(headers=no_store)
        try:
            raw = await request.json()
            if not isinstance(raw, dict) or set(raw) != {'selection', 'automation_id'}:
                raise ValueError()
            automation = raw['automation_id']
            if not scoped_chat_evidence.identifier(automation) or not automation.startswith('automation.'):
                raise ValueError()
            selection = scoped_chat_evidence.parse_selection(raw['selection'])
        except (ValueError, RecursionError):
            return web.json_response({'error': 'Ungültige Laufwahl.'}, status=400, headers=no_store)
        if lock.locked():
            raise web.HTTPTooManyRequests(headers=no_store)
        async with lock:
            result = await scoped_chat_evidence.answer(source, archive, selection, None,
                inspector=(request.match_info['zone_id'], automation))
        status = 503 if result['evidence_view']['status'] == 'unavailable' else 200
        return web.json_response(result, status=status, headers=no_store)

    path = '/api/v1/zones/{zone_id}/organization/run-evidence'
    app.router.add_get(path, list_runs)
    app.router.add_post(path, selected_run)
