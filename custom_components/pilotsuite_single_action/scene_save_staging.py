"""Read-only preflight for scene save; stock native editor is never enabled.

Neither a Stage result nor a Backup status is a write grant. The 2026.12.2
Home Assistant scene config view has no conditional-create/file-CAS endpoint.
"""
from collections.abc import Mapping, Set
from dataclasses import dataclass

from .scene_config_backup import Backup


@dataclass(frozen=True)
class Intent:
    owner: str
    anchor: str
    preview: Mapping[str, Mapping]
    confirmed: bool


@dataclass(frozen=True)
class Current:
    owner: str
    anchor: str
    admin: bool
    scoped_entities: Set[str]
    preview: Mapping[str, Mapping]


def stage_native_scene_save(intent: Intent, now: Current, backup: Backup | None = None) -> str:
    """Explain blockers but never return an executable decision/token.

    `now` must derive from the current authenticated HA user and fresh native
    workspace evidence. No backup is created here; even an already verified
    backup cannot turn separate requests into an atomic conditional create.
    """
    if not intent.owner or not intent.anchor or intent.confirmed is not True:
        return "confirmation_required"
    if now.admin is not True or now.owner != intent.owner or now.anchor != intent.anchor:
        return "unauthorized"
    if not intent.preview or len(intent.preview) > 128 or not set(intent.preview) <= now.scoped_entities:
        return "out_of_scope"
    if any(key not in now.preview or now.preview[key] != value for key, value in intent.preview.items()):
        return "preview_changed"
    if backup is not None and backup.status != "verified":
        return "backup_not_verified"
    return "native_conditional_write_unavailable"
