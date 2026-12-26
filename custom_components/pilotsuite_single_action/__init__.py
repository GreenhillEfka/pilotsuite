"""Core-owned PilotSuite action policy and optional private binding peer."""
import asyncio
from dataclasses import dataclass
import logging
from pathlib import Path
import re
import sqlite3
import time

import probatio as vol
from homeassistant.auth.models import TOKEN_TYPE_NORMAL
from homeassistant.auth.permissions.const import POLICY_CONTROL, POLICY_READ
from homeassistant.components import websocket_api as ws
from homeassistant.components.websocket_api.connection import ActiveConnection
from homeassistant.const import EVENT_HOMEASSISTANT_FINAL_WRITE
from homeassistant.core import CoreState
from homeassistant.helpers import entity_registry as er

from .ledger import Ledger
from .binding_peer import BindingPeer, valid_host
from .decision_revalidation import revalidate_decision
from . import native_workspace_entry as workspace_entry

DOMAIN = 'pilotsuite_single_action'
DATABASE = 'pilotsuite_single_action.sqlite3'
BINDING_RESOLVER = f'{DOMAIN}.binding_resolver'
ACTIONS = ('turn_on', 'turn_off')
DECISIONS = ACTIONS + ('set_minutes', 'set_lux', 'set_percent', 'set_brightness', 'end_zone')
_DOMAINS = ('light', 'switch')
_TEXT = re.compile(r'[A-Za-z0-9._:-]{1,160}')
_MEMBER = re.compile(r'(light|switch|fan|media_player|input_number|input_boolean|script|scene)\.[a-z0-9_]{1,248}')
_LOGGER = logging.getLogger(__name__)


def _peer_host(value):
    if not valid_host(value):
        raise vol.Invalid('expected a private TLS server hostname or IPv4 address')
    return value


def _native_http_origin(value):
    from .http_light_views import valid_origin
    if not valid_origin(value):
        raise vol.Invalid("expected an exact HTTPS Home Assistant origin (HTTP only for loopback)")
    return value


CONFIG_SCHEMA = vol.Schema({vol.Optional(DOMAIN): vol.Any(None, {
    vol.Optional('binding_peer_host'): _peer_host,
    vol.Optional('native_zones'): bool,
    vol.Optional('native_sidebar'): bool,
    vol.Optional('habitus_manual_light_evidence'): bool,
    vol.Optional('native_http_origin'): _native_http_origin,
    vol.Optional('native_undo_range_preview'): bool,
    vol.Optional('native_undo_range_execute'): bool,
    vol.Optional('native_afterrun_cap_preview'): bool,
})}, extra=vol.ALLOW_EXTRA)


@dataclass(frozen=True, slots=True)
class Binding:
    zone_id: str
    registry_id: str
    revision: str
    member_id: str | None = None

    def valid(self):
        return (all(type(value) is str and _TEXT.fullmatch(value) for value in (
            self.zone_id, self.registry_id, self.revision)) and (self.member_id is None or
            type(self.member_id) is str and _MEMBER.fullmatch(self.member_id) is not None))


@dataclass(frozen=True, slots=True)
class _DecisionStamp:
    source: object
    connection: ActiveConnection
    token_id: str
    key: tuple[str, str, str, str, str]
    epoch: int
    binding: Binding


class Decisions:
    """One instance per Core. A stamp is not a proof, permission to dispatch, or wire value."""

    def __init__(self, hass):
        self._hass = hass
        self._ledger = Ledger(Path(hass.config.path('.storage', DATABASE)))
        self._guard = asyncio.Lock()
        self._generation = object()
        self._ready = False
        self._reset_allowed = False
        self.workspace_entry_id = None
        self.workspace_revoked = False
        self.native_workspace_active = False
        self.native_retirement_watch = None
        self.finite_learning_cancel = None
        self.peer: BindingPeer | None = None

    @classmethod
    async def open(cls, hass):
        source = cls(hass)
        try:
            unclean = await hass.async_add_executor_job(source._ledger.begin_session)
        except (OSError, sqlite3.Error):
            _LOGGER.error('PilotSuite decisions unavailable: cannot open local policy')
        else:
            source._ready = not unclean
            source._reset_allowed = unclean
            if unclean:
                _LOGGER.warning('PilotSuite decisions quarantined: explicit reset of all grants required')
        return source

    async def _finish(self, _event):
        async with self._guard:
            clean = self._ready and self._hass.data.get(DOMAIN) is self
            self._ready = self._reset_allowed = False
            if self.finite_learning_cancel is not None:self.finite_learning_cancel()
            if clean:
                try:
                    await self._hass.async_add_executor_job(self._ledger.finish_session)
                except OSError:
                    _LOGGER.error('PilotSuite decisions: could not finalize restart fence')

    async def _principal(self, connection):
        if (not isinstance(connection, ActiveConnection) or connection.hass is not self._hass
                or not self._serving() or not connection.refresh_token_id):
            return None
        attached = connection.user
        if attached is None:
            return None
        user = await self._hass.auth.async_get_user(attached.id)
        token = self._hass.auth.async_get_refresh_token(connection.refresh_token_id)
        if (user is None or not user.is_active or user.system_generated or token is None
                or token.user.id != user.id or token.token_type != TOKEN_TYPE_NORMAL
                or token.expire_at is None or token.expire_at <= time.time()):
            return None
        self._hass.auth.async_validate_refresh_token(token, connection.remote)
        return user

    def _serving(self):
        if self.workspace_entry_id is not None and (self.workspace_revoked or not
                workspace_entry.is_workspace_entry(self._hass.config_entries.async_get_entry(self.workspace_entry_id))):
            return False
        return (self._hass.data.get(DOMAIN) is self and self._hass.state not in
                (CoreState.stopping, CoreState.final_write, CoreState.stopped))

    def _active(self):
        return self._ready and self._serving()

    async def _binding_matches(self, binding):
        if self.peer is not None:
            return await self.peer.matches(binding)
        # Core-local test seam only. Setup does not install a substitute for an
        # unavailable peer, or use this hook to register any action commands.
        resolve = self._hass.data.get(BINDING_RESOLVER)
        if resolve is None:
            return False
        try:
            current = resolve(binding.zone_id, binding.registry_id)
        except Exception:
            return False
        return type(current) is Binding and current == binding

    def _registry_entry(self, registry_id):
        entry = er.async_get(self._hass).async_get(registry_id)
        if entry and entry.id == registry_id and not entry.disabled and entry.domain in getattr(self.peer, 'domains', _DOMAINS):
            return entry
        return None

    @staticmethod
    def _key(user_id, binding, action):
        return user_id, binding.zone_id, binding.registry_id, action, binding.revision

    async def _decision(self, connection, binding, action, stamp=None, *, consume=None):
        if (not self._active() or type(binding) is not Binding or not binding.valid()
                or action not in DECISIONS or not isinstance(connection, ActiveConnection)
                or connection.hass is not self._hass or connection.user is None):
            return None
        if (binding.member_id or '').startswith('script.') != (action == 'end_zone'):return None
        if (binding.member_id or '').startswith('scene.') and action!='turn_on':return None
        key = self._key(connection.user.id, binding, action)
        def parameter_source(user, scope):
            from .parameters import allowed_source
            return allowed_source(self._hass,user,scope)

        async with self._guard:
            verified = await revalidate_decision(
                self, key=key, binding=binding, action=action, stamp=stamp,
                read_principal=lambda: self._principal(connection),
                allow_parameter_source=parameter_source,
                policy_read=POLICY_READ, policy_control=POLICY_CONTROL,
            )
            if verified is None:
                return None
            epoch,entry = verified
            if consume is not None:
                # The policy guard stays held until the native submission enters Core.
                return await consume(entry)
            return _DecisionStamp(self._generation, connection, connection.refresh_token_id, key, epoch, binding)

    async def prepare(self, connection, binding, action):
        """Called in-process by the native prepare handler, with the Core connection."""
        return await self._decision(connection, binding, action)

    async def confirm(self, connection, stamp):
        """Decision-only readback retained for callers that do not submit services."""
        return await self._confirm(connection, stamp) is not None

    async def _confirm(self, connection, stamp, *, consume=None):
        if (type(stamp) is not _DecisionStamp or stamp.source is not self._generation
                or stamp.connection is not connection or stamp.token_id != connection.refresh_token_id):
            return None
        return await self._decision(connection, stamp.binding, stamp.key[3], stamp, consume=consume)

    async def _change(self, connection, operation, subject=None, binding=None, action=None, *, expected_epoch=None, expected_token=None):
        async with self._guard:
            reset = operation == 'reset_after_unclean'
            if not self._serving() or not (self._reset_allowed if reset else self._ready):
                return None
            user = await self._principal(connection)
            if user is None or not user.is_admin:
                return None
            conditional=expected_epoch is not None
            def adoption_authority(admin):
                return (admin is not None and admin.is_admin and admin.id==subject
                        and isinstance(expected_token,str) and bool(expected_token) and connection.refresh_token_id==expected_token
                        and admin.permissions.check_entity(binding.zone_id,POLICY_READ)
                        and all(admin.permissions.check_entity(binding.member_id,p) for p in (POLICY_READ,POLICY_CONTROL)))
            if not conditional and expected_token is not None:return None
            if conditional and (type(expected_epoch) is not int or expected_epoch<0 or operation!='grant'
                    or action!='end_zone' or type(binding) is not Binding or not binding.valid()
                    or not adoption_authority(user)):
                return None
            key = None
            if operation not in ('stop', 'reset_after_unclean'):
                if (type(subject) is not str or not _TEXT.fullmatch(subject)
                        or type(binding) is not Binding or not binding.valid() or action not in DECISIONS):
                    return None
                if (binding.member_id or '').startswith('script.') != (action == 'end_zone'):return None
                if (binding.member_id or '').startswith('scene.') and action!='turn_on':return None
                if operation == 'grant':
                    if action not in ACTIONS:
                        if not getattr(self.peer,'domains',None) or not binding.member_id:return None
                        domain={'set_brightness':'light.','set_minutes':'input_number.','set_lux':'input_number.',
                                'set_percent':'input_number.','end_zone':'script.'}[action]
                        if not binding.member_id.startswith(domain):return None
                    target = await self._hass.auth.async_get_user(subject)
                    if target is None or not target.is_active or target.system_generated:
                        return None
                    if not await self._binding_matches(binding):
                        return None
                    user = await self._principal(connection)
                    if user is None or not user.is_admin or self._registry_entry(binding.registry_id) is None or (conditional and not adoption_authority(user)):
                        return None
                key = self._key(subject, binding, action)
            if not self._serving():
                return None
            try:
                if reset:
                    # The fence stays written. A reset discards every previous grant;
                    # it never resumes an old grant and is never implicit at boot.
                    epoch = await self._hass.async_add_executor_job(self._ledger.change, 'stop', None)
                    self._reset_allowed = False
                    self._ready = True
                    return epoch
                epoch = await self._hass.async_add_executor_job(self._ledger.change, operation, key, expected_epoch) if conditional else await self._hass.async_add_executor_job(self._ledger.change, operation, key)
                if epoch is None:return None
                if operation == 'grant' and binding is not None:
                    matches = self._serving() and await self._binding_matches(binding)
                    admin = await self._principal(connection) if matches else None
                    if admin is None or not admin.is_admin or self._registry_entry(binding.registry_id) is None or (conditional and not adoption_authority(admin)):
                        # The authoritative read or admin changed while SQLite was committing.
                        # Do not let this row escape the decision guard or ACK it.
                        await self._hass.async_add_executor_job(self._ledger.change, 'revoke', key)
                        return None
                return epoch
            except asyncio.CancelledError:
                self._ready = self._reset_allowed = False
                raise
            except Exception:
                # The durable fence was armed before serving. Keep it even if no
                # more writes are possible (or an executor job outlives cancellation).
                self._ready = self._reset_allowed = False
                _LOGGER.error('PilotSuite decisions unavailable: mutation not acknowledged')
                return None


async def _reply(hass, connection, msg, operation, **scope):
    source = hass.data.get(DOMAIN)
    try:
        epoch = None if type(source) is not Decisions else await source._change(connection, operation, **scope)
    except Exception:
        epoch = None
    if epoch is None:
        connection.send_error(msg['id'], 'decision_unavailable', 'Decision change refused or unconfirmed')
    else:
        connection.send_result(msg['id'], {'grant_epoch': epoch})


@ws.websocket_command({
    'type': f'{DOMAIN}/change',
    vol.Required('operation'): vol.In(('grant', 'revoke')),
    vol.Required('user_id'): str,
    vol.Required('zone_id'): str,
    vol.Required('registry_id'): str,
    vol.Required('binding_revision'): str,
    vol.Optional('member_id'): str,
    vol.Required('action'): vol.In(DECISIONS),
})
@ws.require_admin
@ws.async_response
async def _ws_change(hass, connection, msg):
    await _reply(hass, connection, msg, msg['operation'], subject=msg['user_id'], action=msg['action'],
                 binding=Binding(msg['zone_id'], msg['registry_id'], msg['binding_revision'], msg.get('member_id')))


@ws.websocket_command({'type': f'{DOMAIN}/stop'})
@ws.require_admin
@ws.async_response
async def _ws_stop(hass, connection, msg):
    await _reply(hass, connection, msg, 'stop')


@ws.websocket_command({'type': f'{DOMAIN}/reset_after_unclean'})
@ws.require_admin
@ws.async_response
async def _ws_reset(hass, connection, msg):
    await _reply(hass, connection, msg, 'reset_after_unclean')


async def async_setup(hass, config):
    has_yaml = DOMAIN in config
    hass.data[workspace_entry.YAML_OWNER] = has_yaml
    entry = None if has_yaml else workspace_entry.select_workspace(
        config, hass.config_entries.async_entries(DOMAIN))
    native_config = {'native_zones': True, 'native_sidebar': True} if entry else (config.get(DOMAIN) or {})
    native = native_config.get('native_zones') is True
    sidebar = native_config.get('native_sidebar') is True
    http_origin = native_config.get('native_http_origin')
    manual_light_evidence = native_config.get('habitus_manual_light_evidence') is True
    undo_range_preview = native_config.get('native_undo_range_preview') is True
    undo_range_execute = native_config.get('native_undo_range_execute') is True
    cap_preview = native_config.get('native_afterrun_cap_preview') is True
    if undo_range_execute and not undo_range_preview:
        return False
    if (sidebar or http_origin is not None or manual_light_evidence or undo_range_preview or cap_preview) and not native:
        return False
    if native and (config.get(DOMAIN) or {}).get('binding_peer_host'):
        return False
    if DOMAIN in hass.data:
        return False
    source = hass.data[DOMAIN] = await Decisions.open(hass)
    if entry is not None:
        source.workspace_entry_id = entry.entry_id
    hass.bus.async_listen_once(EVENT_HOMEASSISTANT_FINAL_WRITE, source._finish)
    ws.async_register_command(hass, _ws_change)
    ws.async_register_command(hass, _ws_stop)
    ws.async_register_command(hass, _ws_reset)
    host = (config.get(DOMAIN) or {}).get('binding_peer_host')
    if native:
        from .native import register as register_native, CORE_VERSION
        cap_source = None
        if cap_preview:
            from .native_afterrun_cap_reviews import load_cap_preview_source
            cap_source = await load_cap_preview_source(hass)
        await register_native(hass, source, sidebar=sidebar, http_origin=http_origin,
                              manual_light_evidence=manual_light_evidence,undo_range_preview=undo_range_preview,
                              undo_range_execute=undo_range_execute,afterrun_cap_source=cap_source,
                              timeline_run_preview=CORE_VERSION in ('2026.12.2','2026.12.3'))
        source.native_workspace_active = True
    if host is not None:
        try:
            peer = await BindingPeer.open(hass, host)
        except (OSError, ValueError):
            _LOGGER.error('PilotSuite private binding TLS unavailable; action commands not mounted')
        else:
            from .commands import register

            source.peer = peer
            hass.bus.async_listen_once(EVENT_HOMEASSISTANT_FINAL_WRITE, peer.close)
            register(hass, source, peer)
    from .services import async_setup_services
    async_setup_services(hass)
    return True


async def async_setup_entry(hass, entry):
    from . import ai_data_inference_entry as ai_entry,ai_decision_inference_entry as decision_entry
    from . import stable_presentation_binding as presentation
    from . import native_hermes_entry as hermes_entry
    if entry.unique_id == hermes_entry.UNIQUE_ID:
        return await hermes_entry.setup_entry(hass,entry)
    if entry.unique_id == presentation.UNIQUE_ID:
        # An enrolled staged machine binding creates no second UI/route.
        return presentation.DISCOVERY_READY is True and presentation.entry_binding(entry) is not None
    if entry.unique_id == ai_entry.UNIQUE_ID:
        return await ai_entry.setup_entry(hass,entry)
    if entry.unique_id == decision_entry.UNIQUE_ID:
        return await decision_entry.setup_entry(hass,entry)
    if entry.unique_id == workspace_entry.UNIQUE_ID:
        if not workspace_entry.is_workspace_entry(entry) or hass.data.get(workspace_entry.YAML_OWNER) is not False:
            return False
        from homeassistant.helpers import issue_registry as ir

        source = hass.data.get(DOMAIN)
        if source is None or source.workspace_revoked:
            return False
        if source.workspace_entry_id == entry.entry_id:
            ir.async_delete_issue(hass, DOMAIN, workspace_entry.RESTART_ISSUE)
            return True
        if source.workspace_entry_id is not None:
            return False
        # Core-wide web routes are startup-owned. Never mount a second set of
        # handlers from config entry setup when a scenes-only instance exists.
        ir.async_create_issue(hass, DOMAIN, workspace_entry.RESTART_ISSUE, is_fixable=False,
                              severity=ir.IssueSeverity.WARNING, translation_key="native_workspace_restart")
        return True
    from .managed_scene_entry import setup_managed_entry
    return await setup_managed_entry(hass, entry)


async def async_unload_entry(hass, entry):
    from . import ai_data_inference_entry as ai_entry,ai_decision_inference_entry as decision_entry
    from . import stable_presentation_binding as presentation
    from . import native_hermes_entry as hermes_entry
    if entry.unique_id == hermes_entry.UNIQUE_ID:
        return True  # State/profile checks withdraw the prompt immediately.
    if entry.unique_id == presentation.UNIQUE_ID:
        return True  # Current-entry checks revoke access immediately.
    if entry.unique_id == ai_entry.UNIQUE_ID:
        return await ai_entry.unload_entry(hass,entry)
    if entry.unique_id == decision_entry.UNIQUE_ID:
        return await decision_entry.unload_entry(hass,entry)
    if entry.unique_id == workspace_entry.UNIQUE_ID:
        from homeassistant.helpers import issue_registry as ir

        source = hass.data.get(DOMAIN)
        if source is None or source.workspace_entry_id != entry.entry_id:
            ir.async_delete_issue(hass, DOMAIN, workspace_entry.RESTART_ISSUE)
            return True
        from . import native_panel_retirement
        source.workspace_revoked = True
        native_panel_retirement.revoke_retirement_watch(source)
        if source.finite_learning_cancel is not None:source.finite_learning_cancel()
        from homeassistant.components import frontend

        if not native_panel_retirement.retire(hass, source):
            for panel in ("pilotsuite-zone", "pilotsuite-dokumentation", "pilotsuite-swagger"):
                frontend.async_remove_panel(hass, panel, warn_if_unknown=False)
        # Routes remain registered but fail closed through the revoked source.
        # Return False so Core doesn't report the startup handlers are unloaded.
        return False
    from .managed_scene_entry import unload_managed_entry
    return await unload_managed_entry(hass, entry)
