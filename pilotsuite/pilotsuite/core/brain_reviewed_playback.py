"""Model-independent playback for archive rows owned by a currently selected native zone."""
from hashlib import sha256
import json

from .brain_decision_graph import project_decision_graph
from .brain_replay import validate_replay_rows


def _key(scope):
    return sha256(json.dumps(scope, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


async def available_playbacks(archive, binding):
    zone_id, revision, areas, members = binding
    catalog = await archive.brain_catalog()
    zone = next((row for row in catalog if row['enabled'] and row['zone_id'] == zone_id
                 and row['revision'] == revision), None)
    if not zone:
        return {}
    selected = {}
    for scope in zone['signals']:
        if scope['mode'] == 'recording' and scope['area_id'] in areas and scope['signal'] in members:
            selected[_key(scope)] = scope
    return selected


async def playback(archive, scope, trace_reader):
    status, original = await archive.brain_replay_lookup(scope)
    if status != 'supported':
        return None
    rows = [row for row in original if row['kind'] != 'trace']
    trace = await archive.brain_native_trace(scope, original)
    if trace is None and trace_reader is not None:
        verdict, read = await trace_reader.read(scope)
        if verdict == 'available':
            trace = read
    if isinstance(trace, dict) and trace.get('kind') == 'trace':
        # Keep source, branch and separate device receipt distinct.
        candidate = [rows[0], trace, *rows[1:]]
        try:
            rows = validate_replay_rows(scope, candidate)
        except ValueError:
            pass
    if (await archive.brain_replay_lookup(scope)) != (status, original):
        return None
    return project_decision_graph(scope, rows)
