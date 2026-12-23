"""Version/update presentation. Native HA owns installation and full app recovery."""
from __future__ import annotations

import re
from pathlib import Path

from pilotsuite import VERSION
from .store_version_observation import APP_SLUG,VERSION_RE,observe_store_version
APP_PATH = f"/hassio/addon/{APP_SLUG}/info"
LOCAL_APP_PATH = '/hassio/addon/local_pilotsuite/info'
# Supported HA Apps router (minimum 2026.4 and current 2026.12).
# Keep a same-tab UI handoff; the native admin still owns installation.
APPS_DASHBOARD_PATH = '/config/apps/installed'
BACKUP_PATH = "/config/backup/overview"
HELPERS_PATH = "/config/helpers"


def bundled_changelog(limit=128000, *, complete=False):
    """One fixed packaged source; no GitHub request or guessed installation record."""
    bundled = Path(__file__).resolve().parents[1] / "CHANGELOG.md"
    development = Path(__file__).resolve().parents[2] / "CHANGELOG.md"
    source = bundled if bundled.is_file() else development
    try:
        with source.open(encoding="utf-8") as handle:
            text = handle.read(limit + 1)
    except (OSError, UnicodeError):
        return None
    if complete and len(text) > limit:
        return None
    return text[:limit]


def release_history():
    """Bundled release notes, not a fabricated installation history."""
    text = bundled_changelog()
    if text is None:
        return []
    matches = list(re.finditer(r"^## \[([^\]]+)\](?: - ([0-9-]+))?\s*$", text, re.MULTILINE))
    rows = []
    for i, match in enumerate(matches[:3]):
        version = match[1]
        if not VERSION_RE.fullmatch(version):
            continue
        end = matches[i+1].start() if i+1 < len(matches) else len(text)
        rows.append({"version": version, "date": match[2], "running": version == VERSION,
                     "notes": text[match.end():end].strip()[:8000]})
    return rows


def update_view(registry, states, *, fresh, local_test_build=False, canonical_build=False):
    """Authenticate identity with platform + unique ID; never with a display name."""
    if local_test_build:
        return {'state': 'unknown', 'installed_version': VERSION, 'latest_version': None,
                'source': 'local_test_package', 'install_mode': 'local_source_directory',
                'app_path': LOCAL_APP_PATH, 'install_available': False}
    observation=observe_store_version(registry,states,fresh=fresh)
    if canonical_build:
        # The runtime cannot attest its own Supervisor repository/full slug.
        # The exact Store entity is a separate observation, not an identity
        # link, and does not unlock a direct installation or update path.
        return {'state': 'unknown', 'installed_version': VERSION, 'latest_version': None,
                'source': 'home_assistant_apps', 'install_mode': 'native_home_assistant_confirmation',
                'app_path': APPS_DASHBOARD_PATH, 'install_available': False,
                'store_entry':observation}
    result = {"state": "unknown", "installed_version": VERSION, "latest_version": observation['latest_version'],
              "source": "ha_update_entity", "install_mode": "native_home_assistant_confirmation",
              "app_path": APP_PATH, "install_available": False,"store_entry":observation}
    if 'entity_id' not in observation:return result
    result['entity_id']=observation['entity_id']
    if observation['installed_version']!=VERSION:return dict(result,state='version_mismatch')
    return dict(result,state=observation['state'],install_available=observation['state']=='available')
