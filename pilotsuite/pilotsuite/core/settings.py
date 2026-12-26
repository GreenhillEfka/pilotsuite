"""Runtime settings loaded from Home Assistant's options file."""

from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .evidence_bundle import _token
from .knowledge_query import Scope


@dataclass(frozen=True, slots=True)
class LocalKnowledgeSettings:
    mode: str
    scope: Scope
    policy: str
    token: str = field(repr=False)

    @classmethod
    def load(cls) -> LocalKnowledgeSettings | None:
        mode = os.getenv('PILOTSUITE_LOCAL_KNOWLEDGE_MODE', 'off')
        if mode == 'off':
            return None
        token = os.getenv('PILOTSUITE_LOCAL_KNOWLEDGE_TOKEN', '')
        policy = os.getenv('PILOTSUITE_LOCAL_KNOWLEDGE_POLICY', '')
        try:
            scope = json.loads(os.getenv('PILOTSUITE_LOCAL_KNOWLEDGE_SCOPE', 'null'))
        except (ValueError, RecursionError):
            scope = None
        if (mode not in ('rw', 'ro', 'atlas-ro') or not re.fullmatch(r'[A-Za-z0-9_-]{43,128}', token)
                or not _token(policy) or type(scope) is not list or len(scope) != 4
                or not all(_token(value) for value in scope)):
            raise RuntimeError('Invalid local knowledge settings')
        return cls(mode, Scope(*scope), policy, token)


@dataclass(frozen=True, slots=True)
class Settings:
    data_dir: Path
    options_path: Path
    log_level: str = "info"
    golden_zone_area_ids: tuple[str, ...] = ()
    refresh_interval_seconds: int = 30
    audit_retention: int = 5000
    host: str = "0.0.0.0"
    port: int = 8099
    ha_ws_url: str = "ws://supervisor/core/websocket"
    supervisor_token: str = ""
    ingress_allowed_peers: tuple[str, ...] = ("172.30.32.2",)
    chat_enabled: bool = False
    ollama_port: int = 11434
    ollama_cloud_models: tuple[str, ...] = ()
    ollama_cloud_key: str = field(default="", repr=False)
    local_knowledge: LocalKnowledgeSettings | None = None
    local_test_build: bool = False
    canonical_build: bool = False
    product_atlas_manifest_sha256: str = ''
    product_atlas_current_scope: str = ''
    native_capture_sha256: str = ''
    routine_capture_sha256: str = ''
    routine_review_sha256: str = ''
    follow_on_review_sha256: str = ''
    product_run_catalog_sha256: str = ''
    product_run_instance_id: str = ''
    atlas_editorial_sha256: str = ''
    atlas_editorial_transport: str = ''
    ha_lab_inventory_sha256: str = ''
    ha_lab_run_sha256: str = ''
    ha_lab_audio_sha256: str = ''
    light_dependency_sha256: str = ''
    zone_sonos_favorite_sha256: str = ''
    hermes_catalog_configured: bool = False
    hermes_legacy_cleared: bool = False  # Unknown/malformed options never attest removal.

    @classmethod
    def load(cls) -> "Settings":
        data_dir = Path(os.getenv("PILOTSUITE_DATA_DIR", "/data"))
        options_path = Path(os.getenv("PILOTSUITE_OPTIONS", "/data/options.json"))
        options, options_confirmed = _read_options_snapshot(options_path)
        canonical = os.getenv('PILOTSUITE_CANONICAL_BUILD') == '1'
        # A previous options file must not enable an unapproved source or fixture.
        sources = {} if canonical else options
        atlas_pin = sources.get('atlas_editorial_sha256', '')
        atlas_transport = sources.get('atlas_editorial_transport', '')
        inventory_pin = sources.get('ha_lab_inventory_sha256', '')
        run_pin = sources.get('ha_lab_run_sha256', '')
        audio_pin = sources.get('ha_lab_audio_sha256', '')

        area_ids = options.get("golden_zone_area_ids", [])
        if not isinstance(area_ids, list):
            area_ids = []
        normalized_areas = tuple(
            sorted({item.strip() for item in area_ids if isinstance(item, str) and item.strip()})
        )

        from .hermes_models_contract import catalog_options_status
        hermes_status = catalog_options_status(options) if canonical else 'not_configured'
        return cls(
            data_dir=data_dir,
            options_path=options_path,
            log_level=_log_level(options.get("log_level", "info")),
            golden_zone_area_ids=normalized_areas,
            refresh_interval_seconds=_bounded_int(
                options.get("refresh_interval_seconds"), 30, 10, 3600
            ),
            audit_retention=_bounded_int(
                options.get("audit_retention"), 5000, 100, 50000
            ),
            host=os.getenv("PILOTSUITE_HOST", "0.0.0.0"),
            port=_bounded_int(os.getenv("PILOTSUITE_PORT"), 8099, 1, 65535),
            ha_ws_url=os.getenv(
                "PILOTSUITE_HA_WS_URL", "ws://supervisor/core/websocket"
            ),
            supervisor_token=os.getenv("SUPERVISOR_TOKEN", ""),
            chat_enabled=not canonical and os.getenv("PILOTSUITE_CHAT_ENABLED") == "1",
            ollama_port=11434 if canonical else _bounded_int(os.getenv("PILOTSUITE_OLLAMA_PORT"), 11434, 1, 65535),
            ollama_cloud_models=() if canonical else tuple(part.strip() for part in
                os.getenv("PILOTSUITE_OLLAMA_CLOUD_MODELS", "").split(",")[:12] if part.strip()),
            ollama_cloud_key="" if canonical else os.getenv("PILOTSUITE_OLLAMA_CLOUD_KEY", "").strip(),
            local_knowledge=None if canonical else LocalKnowledgeSettings.load(),
            local_test_build=not canonical and os.getenv('PILOTSUITE_LOCAL_TEST_BUILD') == '1',
            canonical_build=canonical,
            hermes_catalog_configured=hermes_status == 'configured',
            hermes_legacy_cleared=canonical and _legacy_hermes_cleared(options,options_confirmed),
            product_atlas_manifest_sha256=(options.get('product_atlas_manifest_sha256', '')
                if canonical and isinstance(options.get('product_atlas_manifest_sha256', ''), str) else ''),
            product_atlas_current_scope=(options.get('product_atlas_current_scope', '')
                if canonical and isinstance(options.get('product_atlas_current_scope', ''), str) else ''),
            native_capture_sha256=(options.get('native_capture_sha256', '')
                if canonical and isinstance(options.get('native_capture_sha256', ''), str) else ''),
            routine_capture_sha256=(options.get('routine_capture_sha256', '')
                if canonical and isinstance(options.get('routine_capture_sha256', ''), str) else ''),
            routine_review_sha256=(options.get('routine_review_sha256', '')
                if canonical and isinstance(options.get('routine_review_sha256', ''), str) else ''),
            follow_on_review_sha256=(options.get('follow_on_review_sha256', '')
                if canonical and isinstance(options.get('follow_on_review_sha256', ''), str) else ''),
            product_run_catalog_sha256=(options.get('product_run_catalog_sha256', '')
                if canonical and isinstance(options.get('product_run_catalog_sha256', ''), str) else ''),
            product_run_instance_id=(options.get('product_run_instance_id', '')
                if canonical and isinstance(options.get('product_run_instance_id', ''), str) else ''),
            atlas_editorial_sha256=atlas_pin if isinstance(atlas_pin, str) else 'invalid',
            atlas_editorial_transport=atlas_transport if atlas_transport in ('', 'unix') else 'invalid',
            ha_lab_inventory_sha256=inventory_pin if isinstance(inventory_pin, str) else 'invalid',
            ha_lab_run_sha256=run_pin if isinstance(run_pin, str) else 'invalid',
            ha_lab_audio_sha256=audio_pin if isinstance(audio_pin, str) else 'invalid',
            light_dependency_sha256=os.getenv('PILOTSUITE_LIGHT_DEPENDENCY_SHA256', '') if canonical else '',
            zone_sonos_favorite_sha256=os.getenv('PILOTSUITE_ZONE_SONOS_FAVORITE_SHA256', '') if canonical else '',
        )


def _read_options_snapshot(path: Path) -> tuple[dict[str, Any],bool]:
    duplicate=False;nonstandard=False
    def constant(token):
        nonlocal nonstandard
        nonstandard=True
        return float(token)  # Preserve older options-consumer behavior only.
    def pairs(items):
        nonlocal duplicate
        result={}
        for key,value in items:
            if key in result:duplicate=True
            result[key]=value
        return result
    try:
        raw = path.read_text(encoding="utf-8").strip()
        if not raw:return {},False
        value=json.loads(raw,object_pairs_hook=pairs,parse_constant=constant)
        return (value,not duplicate and not nonstandard and len(raw.encode('utf-8'))<=128*1024) if type(value) is dict else ({},False)
    except (OSError,ValueError,UnicodeError,RecursionError):
        return {},False


def _read_options(path: Path) -> dict[str, Any]:
    # Preserve the existing last-value options consumer semantics. Only the
    # migration attestation below requires a valid, unambiguous snapshot.
    return _read_options_snapshot(path)[0]


def _legacy_hermes_cleared(options,confirmed):
    if confirmed is not True:return False
    if 'styx_hermes_catalog_key' not in options:return True
    key=options['styx_hermes_catalog_key']
    return type(key) is str and key==''


def legacy_hermes_cleared(path: Path) -> bool:
    """Return only whether the old key is confirmed absent/empty, never its value."""
    return _legacy_hermes_cleared(*_read_options_snapshot(path))


def _bounded_int(value: Any, default: int, minimum: int, maximum: int) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return default
    return max(minimum, min(number, maximum))


def _log_level(value: Any) -> str:
    normalized = str(value).lower()
    return normalized if normalized in {"trace", "debug", "info", "warning", "error"} else "info"
