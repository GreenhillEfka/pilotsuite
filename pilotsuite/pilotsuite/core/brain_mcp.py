"""Bounded HA-MCP reads for locally reviewed bindings.

The caller supplies a private MCP client; this adapter never dispatches arbitrary
calls and does not grant authority to an HTTP request or to model output.
"""
import hashlib
import json
import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from types import MappingProxyType

from .brain_replay import FIELDS, parse_replay, timestamp
from .chat_archive import bounded


class ScopedRecorder:
    def __init__(self, client, reviewed_bindings):
        self._client = client
        self._bindings = {(zone, area): (revision, eid)
                          for zone, areas in reviewed_bindings.items() for area, (revision, eid) in areas.items()
                          if type(revision) is int and revision >= 0 and isinstance(eid, str)
                          and re.fullmatch(r'binary_sensor\.[a-z0-9_]{1,100}', eid)}

    async def history(self, zone, area, revision, start, end):
        if not isinstance(zone, str) or not isinstance(area, str) or type(revision) is not int:
            return 'denied', []
        bound = self._bindings.get((zone, area))
        if not bound or bound[0] != revision or any(
                not isinstance(t, datetime) or t.tzinfo is None or t.utcoffset() is None for t in (start, end)):
            return 'denied', []
        start, end = start.astimezone(UTC), end.astimezone(UTC)
        if not timedelta(0) < end - start <= timedelta(minutes=15) or end > datetime.now(UTC):
            return 'denied', []
        entity = bound[1]
        try:
            result = await self._client.call_tool('ha_get_history', {
                'entity_ids':[entity], 'source':'history', 'start_time':start.isoformat(), 'end_time':end.isoformat(),
                'minimal_response':True, 'significant_changes_only':False, 'summary':False, 'limit':20,
            }, raise_on_error=False, timeout=10)
            if result.is_error:
                return 'unavailable', []
            data = result.data
            if not isinstance(data, dict):
                return 'unavailable', []
            body = data.get('data', data)
            if not isinstance(body, dict) or body.get('source') != 'history':
                return 'unavailable', []
            series = body.get('entities')
            if not isinstance(series, list):
                return 'unavailable', []
        except Exception:
            # Transport-specific failures and their raw payloads do not cross the boundary.
            return 'unavailable', []
        rows = []
        for item in series:
            if not isinstance(item, dict) or item.get('entity_id') != entity:
                continue
            history = item.get('states')
            if not isinstance(history, list) or len(history) > 20:
                return 'unavailable', []
            for row in history:
                if not isinstance(row, dict) or row.get('state') not in ('on', 'off', 'unknown', 'unavailable'):
                    continue
                try:
                    parsed = datetime.fromisoformat(row['last_changed'])
                    updated = parsed.astimezone(UTC) if parsed.utcoffset() is not None else None
                except (ValueError, TypeError, KeyError, OverflowError):
                    continue
                # Recorder may return a synthetic window-start snapshot.
                if updated and start < updated <= end:
                    rows.append({'state':row['state'], 'timestamp':updated.isoformat()})
        if len(rows) > 20:
            return 'unavailable', []
        return ('available' if rows else 'no_evidence'), sorted(rows, key=lambda row: row['timestamp'])


@dataclass(frozen=True)
class ReviewedRun:
    """Private source attestation, never constructed from HTTP or model input.

    The reviewer must verify the *historical* config and the exact triggering
    event in the source run. HA-MCP's formatted trace does not expose either
    identity. A nearby Recorder row or the current config cannot attest them.
    """

    scope: Mapping
    automation: str
    config_id: str
    run_id: str
    action_path: str
    caption: str


def rule_revision(config):
    canonical = json.dumps(config, sort_keys=True, separators=(',', ':'), allow_nan=False)
    return hashlib.sha256(canonical.encode()).hexdigest()


def _scope_key(scope):
    parse_replay(scope)
    return tuple(scope[key] for key in sorted(FIELDS))


def _instant(value):
    parsed = datetime.fromisoformat(value)
    if parsed.utcoffset() is None:
        raise ValueError('Naive timestamp')
    return parsed.astimezone(UTC)


class ScopedRuleTrace:
    def __init__(self, client, reviewed_runs, *, source=None):
        self._client = client
        self._source = source
        self._links = {}
        self._by_run = set()
        self._ambiguous = set()
        for link in reviewed_runs:
            scope = dict(link.scope)
            key = _scope_key(scope)
            if (scope['mode'] != 'recording'
                    or not re.fullmatch(r'[0-9a-f]{64}', scope['rule_revision'])
                    or not re.fullmatch(r'automation\.[a-z0-9_]{1,100}', link.automation)
                    or not re.fullmatch(r'[a-zA-Z0-9_-]{1,128}', link.config_id)
                    or not re.fullmatch(r'[0-9a-f]{32}', link.run_id)
                    or not re.fullmatch(r'action/\d+(?:(?:/(?:choose|sequence)/\d+)|(?:/default/\d+))*', link.action_path)
                    or len(link.action_path) > 128 or not bounded(link.caption, 280)):
                raise ValueError('Invalid reviewed rule/run binding')
            run_key = (link.automation, link.run_id)
            if key in self._links:
                self._ambiguous.add(key)
            if run_key in self._by_run:
                self._ambiguous.add(run_key)
            self._by_run.add(run_key)
            self._links[key] = ReviewedRun(MappingProxyType(scope), link.automation, link.config_id,
                                           link.run_id, link.action_path, link.caption)

    async def _data(self, tool, payload):
        result = await self._client.call_tool(tool, payload, raise_on_error=False, timeout=10)
        data = result.data if not result.is_error else None
        return data if isinstance(data, dict) and data.get('success') is True else None

    async def _check_rule(self, link, expected):
        data = await self._data('ha_config_get_automation', {'entity_id':link.automation})
        if data is None:
            return 'unavailable'
        config, entity = data.get('config'), data.get('entity')
        if not isinstance(config, dict) or not isinstance(entity, dict) or data.get('validation'):
            return 'unavailable'
        if (data.get('automation_id') != link.automation or entity.get('entity_id') != link.automation
                or entity.get('unique_id') != link.config_id or config.get('id') != link.config_id):
            return 'identity_mismatch'
        digest = rule_revision(config)
        if digest[:16] != data.get('config_hash'):
            return 'unavailable'
        return 'available' if digest == expected else 'stale_rule'

    async def read(self, scope):
        try:
            key = _scope_key(scope)
        except (ValueError, TypeError, OverflowError):
            return 'denied', None
        link = self._links.get(key)
        if (link is None or key in self._ambiguous
                or (link.automation, link.run_id) in self._ambiguous):
            return 'denied', None
        if self._source is None:
            return 'unavailable', None
        try:
            rule = await self._check_rule(link, scope['rule_revision'])
            if rule != 'available':
                return rule, None
            origin = await self._source.attest(link)
            if origin != 'attested':
                return origin, None
            data = await self._data('ha_get_automation_traces', {
                'automation_id':link.automation, 'run_id':link.run_id, 'limit':1,
                'sections':'trigger,actions,error', 'detailed':False,
            })
            if data is None:
                return 'unavailable', None
            row = self._project(link, scope, data)
            rule = await self._check_rule(link, scope['rule_revision'])
            if rule != 'available':
                return rule, None
            return ('available', row) if row else ('incomplete_trace', None)
        except Exception:
            # Raw exceptions, including MCP error context, must not leave this boundary.
            return 'unavailable', None

    @staticmethod
    def _project(link, scope, data):
        trigger, actions, window = data.get('trigger'), data.get('action_trace'), data.get('timestamp')
        if (data.get('automation_id') != link.automation or data.get('run_id') != link.run_id
                or data.get('state') != 'stopped' or data.get('error') is not None
                or not isinstance(trigger, dict) or trigger.get('error') is not None
                or trigger.get('entity_id') != scope['signal'] or trigger.get('to_state') != 'on'
                or not isinstance(actions, list) or len(actions) > 128 or not isinstance(window, dict)):
            return None
        target = [step for step in actions if isinstance(step, dict) and step.get('path') == link.action_path]
        if len(target) != 1 or any(not isinstance(step, dict) or step.get('error') is not None for step in actions):
            return None
        event = timestamp(scope['timestamp'])
        try:
            start, action = _instant(window.get('start')), _instant(target[0].get('timestamp'))
            end = _instant(window.get('finish'))
        except (ValueError, TypeError, OverflowError):
            return None
        if not event <= start <= action <= end <= event + timedelta(minutes=5):
            return None
        return {'kind':'trace', 'timestamp':action.isoformat(timespec='seconds').replace('+00:00', 'Z'),
                'source':'ha-mcp:trace:' + link.run_id, 'text':link.caption}
