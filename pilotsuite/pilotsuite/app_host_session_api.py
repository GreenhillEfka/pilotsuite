"""Current-host actor correlation; no session, token or authority grant."""
import asyncio
from aiohttp import web
from . import hermes_catalog_api as authority

PATH="/api/v1/app-host-session"
EXPECTED_ACTOR="X-PilotSuite-Expected-Actor"
_OLD=("X-PilotSuite-Session-Handoff","X-PilotSuite-Open-Native","X-PilotSuite-Host-Actor")

def register_app_host_session(app,settings):
    if not settings.canonical_build:return
    gate=asyncio.Lock()
    async def probe(request):
        def result(status,code=200):
            return web.json_response({"status":status},status=code,headers=authority.NO_STORE)
        expected=request.headers.getall(EXPECTED_ACTOR,[])
        if (request.method!="POST" or request.path!=PATH or request.query or request.can_read_body
                or len(expected)!=1 or not authority.ACTOR.fullmatch(expected[0])
                or request.headers.getall("Sec-Fetch-Site",[]) not in ([],["same-origin"])
                or any(request.headers.getall(key,[]) for key in _OLD)):
            return result("unavailable",403)
        actor=expected[0]
        def current():
            return (authority.ingress_actor(request,settings)==actor and request.transport is not None
                    and not request.transport.is_closing())
        if not current():return result("unavailable",403)
        if gate.locked():return result("unavailable",429)
        async with gate:
            if not current() or not await authority.verify_admin(settings.supervisor_token,actor,native_panel=False) or not current():
                return result("unavailable",403)
            return result("available")
    app.router.add_post(PATH,probe)
