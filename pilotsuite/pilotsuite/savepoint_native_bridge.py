"""Dormant bounded read contract; not registered with the production App.

The expected actor header is a correlation assertion, not an authority.
Only the existing trusted Supervisor forwarding and fresh Core human-admin
proof may authorize the read. No session creation, cookie access or writes.
"""
from . import hermes_catalog_api as authority
from .core.savepoint_summary import summarize_savepoints
from .core.selections import InvalidSelection

EXPECTED_ACTOR = 'X-PilotSuite-Expected-Actor'


async def actor_bound_summary(request, settings, read_rows):
    """Return only a bounded summary and positive actor-binding receipt."""
    unavailable = {'status': 'unavailable'}
    expected = request.headers.getall(EXPECTED_ACTOR, [])
    if (len(expected) != 1 or not authority.ACTOR.fullmatch(expected[0])
            or request.method != 'GET' or request.path != '/api/v1/maintenance/savepoint-summary'
            or request.query or request.can_read_body
            or request.headers.get('Sec-Fetch-Site') not in (None, 'same-origin')):
        return unavailable
    actor = expected[0]

    def current():
        return (authority.ingress_actor(request, settings) == actor
                and request.transport is not None and not request.transport.is_closing())

    if not current() or not await authority.verify_admin(settings.supervisor_token, actor):
        return unavailable
    if not current():
        return unavailable
    try:
        result = summarize_savepoints(await read_rows())
    except (OSError, InvalidSelection):
        return unavailable
    if (result.get('status') != 'available' or not current()
            or not await authority.verify_admin(settings.supervisor_token, actor) or not current()):
        return unavailable
    return {**result, 'actor_bound': True}
