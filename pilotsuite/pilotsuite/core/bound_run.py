"""Binding guard for the explicitly injected synthetic presence-run slice.

The native organization profile remains the only persisted mapping. The source
supplies a detached, versioned synthetic registry snapshot, never a HA client.
"""
from __future__ import annotations

import asyncio
from contextlib import closing
from dataclasses import asdict, dataclass
import sqlite3

from .organization import ENTITY, fingerprint, same_identity, validate_saved
from ..zone_adoption import RegistrySnapshot


def supports_binding(source):
    """Require a detached binding source; never resolve one from an HTTP request."""
    return callable(getattr(source, 'registry', None))


@dataclass(frozen=True)
class Identity:
    entity_id: str
    platform: str
    unique_id: str

    def valid(self, domain):
        return (isinstance(self.entity_id, str) and len(self.entity_id) <= 128
                and ENTITY.fullmatch(self.entity_id) and self.entity_id.startswith(domain + '.')
                and all(isinstance(s, str) and s.strip() and len(s) <= 512
                        for s in (self.platform, self.unique_id)))


@dataclass(frozen=True)
class Binding:
    ha_instance: str
    registry_revision: str
    profile_hash: str
    signal: Identity
    automation: Identity

    def valid_for(self, view):
        return (all(isinstance(s, str) and s.strip() and len(s) <= 128
                    for s in (self.ha_instance, self.registry_revision, self.profile_hash))
                and isinstance(self.signal, Identity) and self.signal.valid('binary_sensor')
                and isinstance(self.automation, Identity) and self.automation.valid('automation')
                and (view.kind == 'history_30m'
                     or (view.kind == 'why' and view.rule_id == self.automation.unique_id))
                and view.topic in (None, 'whirlpool_start', 'off_request') and view.related_scope is None
                and view.scope.signal == self.signal.entity_id
                and view.scope.room_revision == view.scope.zone_revision
                and len({c.run_id for c in view.candidates}) == len(view.candidates)
                and len({c.event_ref for c in view.candidates}) == len(view.candidates))


def _saved_profile(archive, scope):
    uri = archive.path.resolve().as_uri() + '?mode=ro'
    with closing(sqlite3.connect(uri, uri=True, timeout=1)) as db:
        db.execute('BEGIN')
        # Reuse strict zone/area exclusivity; this doesn't turn simulation into a recording.
        if archive._brain_scope(db, dict(zone_id=scope.zone_id, area_id=scope.area_id,
                                          zone_revision=scope.zone_revision)) != 'supported':
            return None
        return archive.read(db, scope.zone_id).get('organization')


async def binding_reason(source, archive, view):
    """None only for an exact, currently valid native assignment and registry basis."""
    binding = view.binding
    try:
        profile = await asyncio.to_thread(_saved_profile, archive, view.scope)
        if profile is None or fingerprint(profile) != binding.profile_hash:
            return 'stale_context'
        assignments = validate_saved(profile)['assignments']
        raw = source.registry()
        registry = RegistrySnapshot(raw, binding.ha_instance)
        if registry.reason:
            return registry.reason
        if raw['revision'] != binding.registry_revision:
            return 'stale_context'
        for role, expected in (('presence_sources', binding.signal),
                               ('presence_automations', binding.automation)):
            key = asdict(expected)
            matching = [row for row in assignments.get(role, ()) if same_identity(key, row)]
            if matching != [key]:
                return 'saved_role_mismatch'
            result = registry.entity_binding(key, key, None, (view.scope.area_id,))
            if result['reason']:
                return result['reason']
            # A new locator needs a new attested context; do not join on an old ID.
            if result['status'] != 'bound' or result['resolved']['area_id'] != view.scope.area_id:
                return 'binding_scope_changed'
    except (KeyError, OSError, ValueError, sqlite3.Error):
        return 'binding_unavailable'
    return None
