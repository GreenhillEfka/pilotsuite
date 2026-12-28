"""Opt-in stock Hue/scene activation fixture; only a local inert transport.

The real Hue ConfigEntry, HueLight, device/entity registry and state reproduction
run against aiohue 4.9.3's actual controllers. No external bridge or household.
"""
import asyncio
import logging
from importlib.metadata import version
from types import MappingProxyType
from unittest.mock import AsyncMock, Mock, patch

MODE = '--scene-hue-activate'
TARGET = 'light.direct_fixture_hue_leaf'
PEER = 'light.direct_fixture_hue_foreign'
SCENE = 'scene.route_manual_arrival_fixture'
RULE = 'automation.route_manual_existing_fixture'
SCENE_ID = 'fixture_manual_route_arrival'
BRIDGE = '00000000-0000-4000-8000-000000000001'
BRIDGE_DEVICE = '00000000-0000-4000-8000-000000000002'
BRIDGE_ID = '001788FFFE000001'
TARGET_UID = '00000000-0000-4000-8000-000000000011'
PEER_UID = '00000000-0000-4000-8000-000000000012'
TARGET_DEVICE = '00000000-0000-4000-8000-000000000021'
PEER_DEVICE = '00000000-0000-4000-8000-000000000022'
HOST = 'test.invalid'
KEY = 'local-fixture-never-a-real-key'


def require_pinned_hue():
    assert version('homeassistant') == '2026.12.3'
    assert version('aiohue') == '4.9.3'


def scene_config():
    return {'id': SCENE_ID, 'name': 'Route manual arrival fixture',
            'entities': {TARGET: {'state': 'on', 'color_mode': 'onoff'}}}


def resources():
    """Synthetic on/off-only devices in the pinned official test resource shapes."""
    def device(uid, name, model, kind, product, service, service_type, suffix):
        return {'id': uid, 'id_v1': suffix, 'type': 'device',
                'metadata': {'name': name, 'archetype': kind},
                'product_data': {'certified': True, 'manufacturer_name': 'Signify',
                                 'model_id': model, 'product_archetype': kind,
                                 'product_name': product, 'software_version': '1.88.1'},
                'services': [{'rid': service, 'rtype': service_type}]}
    bridge_device = device(BRIDGE_DEVICE, 'Disposable Hue Fixture Bridge', 'BSB002',
                           'bridge_v2', 'Synthetic bridge', BRIDGE, 'bridge', '')
    bridge_device['product_data']['software_version'] = '1.50.1950111030'
    rows = [{'bridge_id': BRIDGE_ID, 'id': BRIDGE, 'id_v1': '',
             'owner': {'rid': BRIDGE_DEVICE, 'rtype': 'device'},
             'time_zone': {'time_zone': 'Etc/UTC'}, 'type': 'bridge'}, bridge_device]
    for index, (uid, dev, name) in enumerate(((TARGET_UID, TARGET_DEVICE, 'Direct Fixture Hue Leaf'),
        (PEER_UID, PEER_DEVICE, 'Direct Fixture Hue Foreign')), 1):
        suffix = f'/lights/{index}'
        rows.extend([device(dev, name, 'SyntheticOnOff', 'unknown_archetype', 'Inert light',
                            uid, 'light', suffix),
                     {'id': uid, 'id_v1': suffix, 'type': 'light', 'mode': 'normal',
                      'owner': {'rid': dev, 'rtype': 'device'}, 'on': {'on': False},
                      'alert': {'action_values': []},
                      'dynamics': {'speed': 0.0, 'speed_valid': False, 'status': 'none',
                                   'status_values': ['none']}}])
    return rows


def exact_put(armed, attempts, method, path, kwargs):
    return (armed is True and not attempts and method == 'put'
            and path == 'clip/v2/resource/light/' + TARGET_UID
            and kwargs == {'json': {'on': {'on': True}}})


def exact_service(event, domain, service, entity, actor, context=None):
    data = event.data
    return (data['domain'] == domain and data['service'] == service
            and data['service_data'] in ({'entity_id': entity}, {'entity_id': [entity]})
            and event.context.user_id == actor and event.context.parent_id is None
            and isinstance(event.context.id, str) and bool(event.context.id)
            and (context is None or event.context.id == context))


async def prepare(hass, registry, area, tag, owner, stack, *, revocable_actor=None, read_only=False, setup_mark=None):
    mark=setup_mark if setup_mark is not None else lambda value:None
    mark('hue-prepare-imports')
    # This fixture never installs dependencies. Its caller also disables pip.
    require_pinned_hue()
    assert hass.config.skip_pip is True and owner.is_owner and owner.is_admin
    # Setup remains first-owner only. The dedicated revoked-aftercheck fixture
    # explicitly supplies its separate ordinary actor, whose ID alone is used
    # in the activation receipt even after the later real group withdrawal.
    assert not (read_only and revocable_actor is not None)
    actor_id = owner.id
    if revocable_actor is not None:
        assert owner.name == 'isolated-direct-owner' and owner.is_active and not owner.system_generated
        assert revocable_actor.name == 'isolated-direct-admin' and revocable_actor.id != owner.id
        assert revocable_actor.is_active and not revocable_actor.is_owner and revocable_actor.is_admin
        assert not revocable_actor.system_generated
        actor_id = revocable_actor.id
    from homeassistant.components.light import DATA_COMPONENT
    from homeassistant.components.hue.v2.light import HueLight
    from homeassistant.config_entries import ConfigEntry, ConfigEntryState, SOURCE_USER
    from homeassistant.const import Platform
    from homeassistant.core import callback
    from homeassistant.helpers import device_registry
    from aiohue import v2
    from aiohue.util import normalize_bridge_id
    from aiohue.v2.controllers.events import EventType

    # As in Core's pinned official Hue tests: real controller objects, but
    # never construct a network API. A single explicit mock PUT emits the
    # actual resource event, not a manually fabricated HA State.
    mark('hue-controller-create')
    api = Mock(spec=v2.HueBridgeV2)
    api.logger = logging.getLogger(__name__)
    api.initialize = AsyncMock()
    api.close = AsyncMock()
    api.config = v2.ConfigController(api)
    api.events = v2.EventStream(api)
    api.devices = v2.DevicesController(api)
    api.lights = v2.LightsController(api)
    api.sensors = v2.SensorsController(api)
    api.groups = v2.GroupsController(api)
    api.scenes = v2.ScenesController(api)
    attempts, completed, armed = [], [], False

    async def inert_request(method, path, **kwargs):
        valid = exact_put(armed, attempts, method, path, kwargs)
        attempts.append((method, path, kwargs))
        if not valid:
            raise AssertionError('Unexpected fixture Hue transport request')
        assert api.lights[TARGET_UID].on.on is False and api.lights[PEER_UID].on.on is False
        api.events.emit(EventType.RESOURCE_UPDATED,
                        {'id': TARGET_UID, 'type': 'light', 'on': {'on': True}})
        completed.append(TARGET_UID)
        return [{'rid': TARGET_UID, 'rtype': 'light'}]

    api.request = inert_request
    mark('hue-resource-init')
    data = resources()
    await asyncio.gather(*(controller.initialize(data) for controller in
                           (api.config, api.devices, api.lights, api.sensors, api.groups, api.scenes)))
    assert api.config.bridge_id == BRIDGE_ID
    assert {light.id for light in api.lights} == {TARGET_UID, PEER_UID}
    mark('hue-entry-build')
    ctor = stack.enter_context(patch('homeassistant.components.hue.bridge.HueBridgeV2',
                                     return_value=api))
    stack.enter_context(patch('homeassistant.components.hue.bridge.PLATFORMS_v2',
                              [Platform.LIGHT]))
    # The real integration normalizes the bridge identifier and registers a
    # reload listener during initial setup. Seed its already-canonical unique
    # ID, otherwise Core schedules an unintended reload after the first setup.
    bridge_entry_uid = normalize_bridge_id(BRIDGE_ID)
    assert bridge_entry_uid == '001788000001'
    entry = ConfigEntry(domain='hue', title='Disposable Hue activation',
                       data={'host': HOST, 'api_key': KEY, 'api_version': 2},
                       options={}, version=1, minor_version=2, source=SOURCE_USER,
                       unique_id=bridge_entry_uid, discovery_keys=MappingProxyType({}),
                       subentries_data=None)
    mark('hue-entry-load')
    await hass.config_entries.async_add(entry)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED and entry.runtime_data.api is api
    assert entry.unique_id == bridge_entry_uid
    ctor.assert_called_once_with(HOST, KEY)
    assert api.initialize.await_count == 1 and not attempts and not completed
    devices = device_registry.async_get(hass)
    known = {}
    for entity, uid, dev in ((TARGET, TARGET_UID, TARGET_DEVICE), (PEER, PEER_UID, PEER_DEVICE)):
        mark('hue-leaf-registry')
        assert registry.async_get_entity_id('light', 'hue', uid) == entity
        bulb = hass.data[DATA_COMPONENT].get_entity(entity)
        assert type(bulb) is HueLight and bulb.unique_id == uid and bulb.resource is api.lights[uid]
        row = registry.async_get(entity)
        assert row is bulb.registry_entry and row.platform == 'hue' and row.translation_key == 'hue_light'
        assert row.unique_id == uid and row.config_entry_id == entry.entry_id and row.device_id
        mark('hue-device-registry')
        device = devices.async_get(row.device_id)
        # Core 2026.12.3 ordinary devices have singular configuration ownership.
        # Do not call the deprecated multi-entry property from this fixture.
        assert (device.identifiers == {('hue', dev)} and device.config_entry_id == entry.entry_id
                and device.config_subentry_id is None and device.is_composite_device is False)
        assert device.disabled_by is None and device.entry_type is None
        assert row.hidden_by is row.disabled_by is None
        # The target alone is explicitly selected. Peer is genuinely registered
        # but has no Habitus label; no second physical anchored zone is seeded.
        mark('hue-membership-seed')
        if entity == TARGET:
            row = registry.async_update_entity(entity, area_id=area.id, labels={tag})
        else:
            assert not row.labels and row.area_id != area.id
        known[entity] = {'registry': row.id, 'uid': uid, 'device': row.device_id}
        if read_only:known[entity]['configEntry']=entry.entry_id
    mark('hue-membership-seed')
    await hass.async_block_till_done()
    assert known[TARGET]['device'] != known[PEER]['device']

    def arm(anchor, ordinary, temperature):
        nonlocal armed
        assert read_only is False and not armed and not attempts and not completed
        rows = {r.entity_id: r for r in registry.entities.values()}
        device_rows = {r.id: r for r in devices.devices.values()}
        states = {entity: hass.states.get(entity) for entity in (TARGET, PEER, SCENE, RULE, anchor, ordinary, temperature)}
        assert all(states.values()) and states[TARGET].state == states[PEER].state == 'off'
        assert list(states[SCENE].attributes['entity_id']) == [TARGET] and states[SCENE].state == 'unknown'
        assert states[SCENE].attributes['id'] == SCENE_ID and states[RULE].attributes['last_triggered'] is None
        assert all(row.platform == 'hue' and row.translation_key == 'hue_light' and
                   sum(r.device_id == row.device_id for r in rows.values() if r.domain == 'light') == 1
                   for row in (rows[TARGET], rows[PEER]))
        calls, changes = [], []
        @callback
        def call(event):
            calls.append(event)
        @callback
        def changed(event):
            if event.data['entity_id'] in states:
                changes.append(event)
        hass.bus.async_listen('call_service', call)
        hass.bus.async_listen('state_changed', changed)
        armed = True

        async def audit():
            assert armed and attempts == [('put', 'clip/v2/resource/light/' + TARGET_UID, {'json': {'on': {'on': True}}})]
            assert completed == [TARGET_UID] and len(calls) == 2
            assert exact_service(calls[0], 'scene', 'turn_on', SCENE, actor_id)
            ctx = calls[0].context.id
            assert exact_service(calls[1], 'light', 'turn_on', TARGET, actor_id, ctx)
            assert api.lights[TARGET_UID].on.on is True and api.lights[PEER_UID].on.on is False
            latest = hass.states.get(TARGET)
            activated = hass.states.get(SCENE)
            assert latest.state == 'on' and latest.last_changed > states[TARGET].last_changed
            assert list(activated.attributes['entity_id']) == [TARGET] and activated.state != 'unknown'
            assert activated.last_changed > states[SCENE].last_changed
            assert activated.context.id == ctx and activated.context.user_id == actor_id
            assert activated.context.parent_id is None
            # Device reports are real Core events from an inert synthetic bridge;
            # never claim hardware effects or impose an invented report context.
            assert len(changes) == 2 and {c.data['entity_id'] for c in changes} == {SCENE, TARGET}
            for c in changes:
                key = c.data['entity_id']
                assert c.data['old_state'] is states[key] and c.data['new_state'] is hass.states.get(key)
            assert all(hass.states.get(key) is states[key] for key in states if key not in (SCENE, TARGET))
            assert {r.entity_id: r for r in registry.entities.values()} == rows
            assert all(registry.async_get(key) is row for key, row in rows.items())
            assert set(devices.devices) == set(device_rows) and all(devices.async_get(key) is row for key,row in device_rows.items())
            return {'scene_hue': {'context': ctx, 'actor': actor_id, 'scene': SCENE, 'target': TARGET,
                                  'target_state': latest.state, 'peer_unchanged': True,
                                  'registry_unchanged': True, 'inert_transport_puts': len(completed),
                                  'stock_service_calls': len(calls), 'physical_effect_claimed': False}}
        return audit
    def passive_audit(anchor, ordinary, temperature):
        # Device page fixture never arms an actuator. The same real Hue
        # integration and actual physical/registry identities stay intact.
        assert read_only is True and armed is False and not attempts and not completed
        rows={r.entity_id:r for r in registry.entities.values()}
        device_rows={r.id:r for r in devices.devices.values()}
        states={key:hass.states.get(key) for key in (TARGET,PEER,anchor,ordinary,temperature)}
        assert all(states.values()) and states[TARGET].state==states[PEER].state=='off'
        calls,changes,registry_events=[],[],[]
        @callback
        def call(event):calls.append(event)
        @callback
        def changed(event):
            if event.data['entity_id'] in states:changes.append(event)
        @callback
        def registry_changed(event):registry_events.append(event)
        hass.bus.async_listen('call_service',call)
        hass.bus.async_listen('state_changed',changed)
        for event in ('entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated'):
            hass.bus.async_listen(event,registry_changed)
        async def audit():
            assert armed is False and not attempts and not completed and not calls and not changes and not registry_events
            assert entry.state is ConfigEntryState.LOADED and entry.runtime_data.api is api
            assert api.lights[TARGET_UID].on.on is api.lights[PEER_UID].on.on is False
            assert all(registry.async_get(key) is row for key,row in rows.items())
            assert set(registry.entities)==set(rows)
            assert all(devices.async_get(key) is row for key,row in device_rows.items())
            assert set(devices.devices)==set(device_rows)
            assert all(hass.states.get(key) is state for key,state in states.items())
            return {'device_hue':{'target':TARGET,'peer':PEER,'devices_distinct':True,'registry_states_unchanged':True,
                                  'device_registry_unchanged':True,'transport_requests':0,'stock_service_calls':0}}
        return audit
    async def stop():
        if read_only:assert armed is False and not attempts and not completed
        assert await hass.config_entries.async_unload(entry.entry_id)
        await hass.async_block_till_done()
    return known, passive_audit if read_only else arm, stop
