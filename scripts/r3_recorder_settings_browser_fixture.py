"""Canonical workspace fixture with injected, test-only authorized Recorder source."""
import asyncio
from datetime import datetime, timedelta, timezone
import sys
import os

import zone_workspace_browser_fixture as workspace
from pilotsuite.habitus_light_evidence_file import AuthorizedLightScope
from pilotsuite.habitus_recorder_review_source import BoundRecorderReport, ScopedRecorderWindow

real_create_app = workspace.create_app
scope = AuthorizedLightScope('binary_sensor.office_anchor', 'automation.fixture_lighting', 'fixture-r1')
start = datetime(2026, 12, 21, 8, tzinfo=timezone.utc)
lights = frozenset({'light.fixture'})
window = ScopedRecorderWindow(start,start+timedelta(minutes=10),lights, {
    'edges':[dict(entity='light.fixture',at=(start+timedelta(minutes=5)).isoformat(),before='off',
                  after='on',context_id='fixture-context')],
    'incomplete_entities':[],
})
source = BoundRecorderReport(scope,lights,frozenset(),{},(window,))
calls = 0


async def authorize(request):
    if request.remote == '127.0.0.1':
        return scope


async def read(selected):
    global calls
    assert selected == scope
    calls += 1
    # Exercise unavailable then observed-only evidence at each test viewport.
    return None if calls % 2 else source


def factory(*args, **kwargs):
    return real_create_app(*args, **kwargs, habitus_light_authorize=authorize,
                           habitus_light_load_recorder_report=read)


if __name__ == '__main__':
    if os.environ.get("PILOTSUITE_TEST_UNWIRED_RECORDER") != "1":
        workspace.create_app = factory
    asyncio.run(workspace.serve(sys.argv[1], False, False))
