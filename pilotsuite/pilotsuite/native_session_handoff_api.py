"""Verify availability of an explicitly enabled native HA panel.

This never issues a browser credential, calls a user service or installs a panel.
Availability does not authenticate the App or request host navigation.
"""
import asyncio
from aiohttp import web
from . import hermes_catalog_api as authority

PATH="/api/v1/native-session-handoff"


def register_native_session_handoff(app,settings):
    if not settings.canonical_build:return
    gate=asyncio.Lock()

    async def probe(request):
        def result(status,code=200):
            return web.json_response({"status":status},status=code,headers=authority.NO_STORE)
        actor=authority.ingress_actor(request,settings)
        opening=request.headers.getall("X-PilotSuite-Open-Native",[])
        host_actor=request.headers.getall("X-PilotSuite-Host-Actor",[])
        # Availability is diagnostic only. An older already-loaded App may
        # still request permission to navigate its owning HA window. Reject
        # every obsolete opening marker before an admin lookup, including
        # the otherwise matching actor pair; do not renew that redirect path.
        if (actor is None or request.query or request.can_read_body or
                request.headers.getall("X-PilotSuite-Session-Handoff",[])!=["1"] or
                request.headers.get("Sec-Fetch-Site") not in (None,"same-origin") or
                opening or host_actor):
            return result("unavailable",403)
        if gate.locked():return result("unavailable",429)
        async with gate:
            if not await authority.verify_admin(settings.supervisor_token,actor,native_panel=True):
                return result("unavailable",403)
            if (authority.ingress_actor(request,settings)!=actor or request.transport is None or
                    request.transport.is_closing()):return result("unavailable",403)
            return result("available")

    app.router.add_post(PATH,probe)
