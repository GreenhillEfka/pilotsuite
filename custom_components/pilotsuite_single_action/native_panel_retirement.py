"""Staged stock custom-panel retirement, separate from workspace authority.

The retained descriptor is only an inert route until the next Core restart.
It does not represent a working workspace, grant or authentication method.
"""
from pathlib import Path
import logging
from math import isfinite
from time import time

from homeassistant.auth import EVENT_USER_REMOVED, EVENT_USER_UPDATED
from homeassistant.auth.models import TOKEN_TYPE_NORMAL, User
from homeassistant.components import frontend, websocket_api as ws
from homeassistant.components.websocket_api.connection import ActiveConnection
from homeassistant.config_entries import ConfigEntryState, SIGNAL_CONFIG_ENTRY_CHANGED
from homeassistant.components.http import StaticPathConfig
from homeassistant.const import EVENT_HOMEASSISTANT_STOP, __version__ as CORE_VERSION
from homeassistant.core import callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect

# Actual stock comparator .12.3 is green. The installed product's complete
# Native/App withdrawal and next-boot lifecycle must pass before activation.
RETAINED_NATIVE_RETIREMENT_READY = False
PINS = frozenset(("2026.12.2", "2026.12.3"))
WATCH_COMMAND = "pilotsuite_single_action/native_workspace_retirement_watch"
WATCH_FLAG = "pilotsuite_workspace_retirement_watch"
MARKER = "pilotsuite_workspace_retired"
TAG = "ps-native-workspace-retired"
MODULE = "/pilotsuite-single-action/workspace-retired-v1.js"
OWNED = {
    "pilotsuite-zone": ("ps-zone-action", "/pilotsuite-single-action/zone-v27.js"),
    "pilotsuite-dokumentation": ("ps-native-wiki", "/pilotsuite-single-action/wiki-v1.js"),
    "pilotsuite-swagger": ("ps-native-swagger", "/pilotsuite-single-action/swagger/panel-v1.js"),
}
_LOGGER = logging.getLogger(__name__)


def enabled(source):
    return (RETAINED_NATIVE_RETIREMENT_READY is True and CORE_VERSION in PINS
            and source.workspace_entry_id is not None)


class WorkspaceRetirementWatches:
    """One bounded notification-only slot per authenticated Core connection.

    The ACK witnesses installation, never an action grant. Notification delivery
    is asynchronous; stock actions before its receipt are not fenced by this.
    """

    def __init__(self, source, entry, *, cap=16):
        self.source = source
        self.entry = entry
        self.cap = cap
        self.active = {}
        self.pending = {}
        self.removers = []
        self.closed = False

    def add_remover(self, remove):
        if self.closed:
            remove()
        else:
            self.removers.append(remove)

    def can_open(self, connection, subscription):
        return (not self.closed and len(self.active) < self.cap
                and id(connection) not in self.active and subscription not in connection.subscriptions)

    def reserve(self, connection, subscription, actor):
        key = id(connection)
        if (not self.can_open(connection, subscription) or key in self.pending
                or len(self.pending) + len(self.active) >= self.cap):
            return None
        pending = (connection, subscription, actor)
        self.pending[key] = pending
        return pending

    def release(self, pending):
        key = id(pending[0])
        if self.pending.get(key) is pending:
            del self.pending[key]

    def open(self, pending, same_session, authority):
        connection, subscription, actor = pending
        key = id(connection)
        if (self.pending.get(key) is not pending or not self.can_open(connection, subscription)
                or not authority()):
            return False
        self.release(pending)

        @callback
        def unsubscribed():
            # Stock unsubscribe/disconnect owns deletion from its own map.
            if self.active.get(key) is row:
                del self.active[key]

        row = (connection, subscription, actor, unsubscribed, same_session)
        connection.subscriptions[subscription] = unsubscribed
        self.active[key] = row
        try:
            connection.send_result(subscription)
        except Exception:
            self._drop(row, notify=False)
            return False
        return True

    def _drop(self, row, *, notify):
        connection, subscription, _, closed, same_session = row
        key = id(connection)
        if self.active.get(key) is not row:
            return
        del self.active[key]
        if connection.subscriptions.get(subscription) is not closed:
            return
        try:
            if notify and same_session():
                connection.send_event(subscription, {"revoked": True})
        except Exception:
            # Notification failure cannot prevent source revocation/retirement.
            _LOGGER.warning("PilotSuite retirement watch notification unavailable")
        finally:
            if connection.subscriptions.get(subscription) is closed:
                connection.subscriptions.pop(subscription)

    def retire_actor(self, actor):
        if type(actor) is str and actor:
            for pending in tuple(self.pending.values()):
                if pending[2] == actor:
                    self.release(pending)
            for row in tuple(self.active.values()):
                if row[2] == actor:
                    self._drop(row, notify=True)

    def _close(self, *, notify):
        if self.closed:
            return
        self.closed = True
        self.pending.clear()
        for row in tuple(self.active.values()):
            self._drop(row, notify=notify)
        removers, self.removers = self.removers, []
        for remove in removers:
            try:
                remove()
            except Exception:
                _LOGGER.warning("PilotSuite retirement watch listener cleanup unavailable")

    def revoke(self):
        self._close(notify=True)

    def close(self):
        self._close(notify=False)


async def admit_retirement_watch(hass, source, manager, connection, msg):
    """Snapshot exact source, entry, actor, refresh and stock auth slot before await."""
    from .native_workspace_entry import DOMAIN, is_workspace_entry

    if (manager.source is not source or getattr(source, "native_retirement_watch", None) is not manager
            or not enabled(source) or not source._active() or source.native_workspace_active is not True
            or hass.data.get(DOMAIN) is not source or not isinstance(connection, ActiveConnection)
            or connection.hass is not hass or type(msg) is not dict or set(msg) != {"id", "type"}
            or msg["type"] != WATCH_COMMAND or type(msg["id"]) is not int or msg["id"] <= 0):
        return False
    subscription = msg["id"]
    entry_id = source.workspace_entry_id
    entry = hass.config_entries.async_get_entry(entry_id)
    attached = connection.user
    actor = getattr(attached, "id", None)
    session = connection.refresh_token_id
    auth_close = connection.subscriptions.get("auth")
    remote = connection.remote
    if (entry is not manager.entry or not is_workspace_entry(entry) or entry.state is not ConfigEntryState.LOADED
            or type(attached) is not User or type(actor) is not str or not actor
            or type(session) is not str or not session or not callable(auth_close)):
        return False
    token = hass.auth.async_get_refresh_token(session)
    groups = attached.groups
    group_refs = tuple(groups)
    owner = attached.is_owner
    local_only = attached.local_only

    def same_session():
        # Denial may be delivered after the former actor lost admin. Never
        # address a different actor/connection/auth slot or a replaced token.
        return (connection.hass is hass and connection.user is attached and attached.id == actor
                and connection.refresh_token_id == session and connection.remote == remote
                and connection.subscriptions.get("auth") is auth_close
                and hass.auth.async_get_refresh_token(session) is token and token.user is attached)

    def authority():
        expiry = getattr(token, "expire_at", None)
        return (getattr(source, "native_retirement_watch", None) is manager
                and enabled(source) and not manager.closed and source._active()
                and source.native_workspace_active is True and hass.data.get(DOMAIN) is source
                and source.workspace_entry_id == entry_id and hass.config_entries.async_get_entry(entry_id) is entry
                and is_workspace_entry(entry) and entry.state is ConfigEntryState.LOADED
                and token is not None and same_session() and token.token_type == TOKEN_TYPE_NORMAL
                and type(expiry) in (float, int) and isfinite(expiry) and expiry > time()
                and attached.is_active is True and attached.system_generated is False and attached.is_admin is True
                and attached.is_owner is owner and attached.local_only is local_only and attached.groups is groups
                and len(groups) == len(group_refs) and all(a is b for a,b in zip(groups, group_refs, strict=True)))

    if not authority():
        return False
    pending = manager.reserve(connection, subscription, actor)
    if pending is None:
        return False
    try:
        # Existing stock principal validates the exact normal refresh+remote.
        if await source._principal(connection) is not attached:
            return False
        # No await between the final same-scope check, installation and ACK.
        return manager.open(pending, same_session, authority)
    except Exception:
        return False
    finally:
        manager.release(pending)


def register_retirement_watch(hass, source):
    """Register only on supported startup-owned, enabled native workspace."""
    from .native_workspace_entry import is_workspace_entry

    if not enabled(source):
        return None
    if getattr(source, "native_retirement_watch", None) is not None or WATCH_COMMAND in hass.data.get(ws.DOMAIN, {}):
        raise RuntimeError("PilotSuite retirement watch already registered")
    entry_id = source.workspace_entry_id
    entry = hass.config_entries.async_get_entry(entry_id)
    if not is_workspace_entry(entry):
        raise RuntimeError("PilotSuite retirement watch workspace unavailable")
    manager = WorkspaceRetirementWatches(source, entry)
    loaded_seen = entry.state is ConfigEntryState.LOADED

    @callback
    def changed_actor(event):
        manager.retire_actor(event.data.get("user_id"))

    @callback
    def workspace_changed(_change, changed):
        nonlocal loaded_seen
        if changed.entry_id != entry_id:
            return
        if (source.workspace_revoked is True or hass.config_entries.async_get_entry(entry_id) is not entry
                or not is_workspace_entry(entry) or not source._serving()
                or loaded_seen and entry.state not in (ConfigEntryState.LOADED, ConfigEntryState.UNLOAD_IN_PROGRESS)):
            manager.revoke()
        elif entry.state is ConfigEntryState.LOADED:
            loaded_seen = True
        # The actual unload hook sets source.workspace_revoked, then notifies
        # before any descriptor replacement; the transitional state alone
        # neither grants nor claims revocation.

    @callback
    def stopped(_event):
        manager.revoke()

    @ws.require_admin
    @ws.websocket_command({"type": WATCH_COMMAND})
    @ws.async_response
    async def watch(_hass, connection, msg):
        if (_hass is not hass or not await admit_retirement_watch(hass, source, manager, connection, msg)):
            connection.send_error(msg["id"], "unavailable", "Workspace retirement watch unavailable")

    try:
        for event in (EVENT_USER_UPDATED, EVENT_USER_REMOVED):
            manager.add_remover(hass.bus.async_listen(event, changed_actor))
        manager.add_remover(async_dispatcher_connect(hass, SIGNAL_CONFIG_ENTRY_CHANGED, workspace_changed))
        manager.add_remover(hass.bus.async_listen(EVENT_HOMEASSISTANT_STOP, stopped))
        ws.async_register_command(hass, watch)
    except Exception:
        manager.close()
        raise
    source.native_retirement_watch = manager
    if source.workspace_revoked is True or not source._serving():
        manager.revoke()
    return manager


def revoke_retirement_watch(source):
    manager = getattr(source, "native_retirement_watch", None)
    if manager is not None:
        manager.revoke()


async def prepare(hass, source):
    if not enabled(source):
        return
    await hass.http.async_register_static_paths([
        StaticPathConfig(MODULE, str(Path(__file__).with_name("native_workspace_retired.js")), False),
    ])
    source.native_retirement_panels = {}


def _matching(panel, path):
    name, module = OWNED[path]
    return (panel is not None and panel.component_name == "custom"
            and panel.frontend_url_path == path and type(panel.config) is dict
            and type(panel.config.get("_panel_custom")) is dict
            and panel.config["_panel_custom"].get("name") == name
            and panel.config["_panel_custom"].get("module_url") == module)


def remember(hass, source, path):
    """Record only the exact Panel just registered by this startup owner."""
    owned = getattr(source, "native_retirement_panels", None)
    if not enabled(source) or owned is None or path not in OWNED:
        return
    # Stock has no public compare-and-swap/get-base-descriptor API. Only a
    # bounded identity read on the exact supported pins, never a private
    # store/config override read or mutation. All registration uses public API.
    panel = hass.data.get(frontend.DATA_PANELS, {}).get(path)
    if _matching(panel, path):
        owned[path] = panel
        # Setup can resume after an awaited static registration while the
        # workspace entry was revoked. Do not revive a functional old route.
        if source.workspace_revoked is True:
            retire(hass, source)


def retire(hass, source):
    """True means handled by staged guard (including fail-closed skip), not unloaded."""
    if not enabled(source):
        return False
    if source.workspace_revoked is not True or source._serving():
        raise RuntimeError("Native retirement requires prior workspace revocation")
    revoke_retirement_watch(source)
    owned = getattr(source, "native_retirement_panels", None)
    if owned is None:
        # Never fall back to destructive removal on an enabled, ambiguous path.
        _LOGGER.warning("PilotSuite retired workspace panel ownership unavailable")
        return True
    for path in OWNED:
        original = owned.pop(path, None)
        panel = hass.data.get(frontend.DATA_PANELS, {}).get(path)
        if (original is None or not frontend.async_panel_exists(hass, path)
                or panel is not original or not _matching(panel, path)):
            # Missing/foreign/repeated retirement is not an upsert opportunity.
            continue
        try:
            frontend.async_register_built_in_panel(
                hass, component_name="custom", frontend_url_path=path,
                sidebar_title=None, sidebar_icon=None, show_in_sidebar=False,
                require_admin=panel.require_admin, sidebar_default_visible=panel.sidebar_default_visible,
                config_panel_domain=panel.config_panel_domain, update=True,
                config={MARKER: True, "_panel_custom": {"name": TAG, "module_url": MODULE,
                        "embed_iframe": False, "trust_external": False, "handle_safe_area": False}},
            )
        except (ValueError, TypeError, RuntimeError):
            # Keep the startup route instead of retrying destructive removal;
            # workspace authority has already been revoked.
            _LOGGER.error("PilotSuite retired panel could not be replaced: %s", path)
    return True
