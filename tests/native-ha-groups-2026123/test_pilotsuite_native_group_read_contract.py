"""Complement to independent group's seven native lab tests.

Run only by the upstream HA Core 2026.12.3 pytest harness, with its fresh
in-process hass/hass_client/hass_ws_client fixtures. No network target,
credentials, external clients, real entities, or product adapter.
No options commit or reload call: this file qualifies a read/preview path.
Unexecuted until the version-pinned native lab is available.
"""
from copy import deepcopy
from datetime import timedelta
from http import HTTPStatus

import pytest
from pytest_homeassistant.common import MockConfigEntry

from homeassistant.const import __version__, EVENT_CALL_SERVICE, EVENT_STATE_CHANGED
from homeassistant.core import callback
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component

VERSION = "2026.12.3"
pytestmark = pytest.mark.skipif(__version__ != VERSION, reason="Pinned native contract only")

OPTIONS_URL = "/api/config/config_entries/options/flow"
LUX = {"device_class": "illuminance", "unit_of_measurement": "lx",
       "state_class": "measurement"}
HUMIDITY = {"device_class": "humidity", "unit_of_measurement": "%",
            "state_class": "measurement"}
MOTION = {"device_class": "motion"}
ABSENT = object()


@pytest.fixture
async def native_http(hass, hass_client):
    # Real HTTP view, local in-memory fixture, not a server supplied by a user.
    assert await async_setup_component(hass, "config", {})
    return await hass_client()


def make_leaf(hass, registry, *, kind, suffix, value, attributes):
    row = registry.async_get_or_create(
        kind, "ps_native_group_lab", f"fictional-{kind}-{suffix}",
        suggested_object_id=f"ps_lab_{suffix}",
    )
    hass.states.async_set(row.entity_id, value, attributes)
    return row


async def make_group(hass, registry, *, kind, title, tokens, minor=2, **fields):
    entry = MockConfigEntry(
        domain="group", title=title, data={}, version=1, minor_version=minor,
        options={"name": title, "group_type": kind, "entities": list(tokens),
                 "hide_members": False, **fields},
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    entries = er.async_entries_for_config_entry(registry, entry.entry_id)
    assert len(entries) == 1
    row = entries[0]
    assert row.platform == "group"
    assert row.config_entry_id == entry.entry_id == row.unique_id
    assert row.entity_id.startswith(f"{kind}.")
    assert hass.states.get(row.entity_id) is not None
    return entry, row


async def open_form(http, entry, kind):
    response = await http.post(OPTIONS_URL, json={"handler": entry.entry_id})
    assert response.status == HTTPStatus.OK
    form = await response.json()
    assert form["type"] == "form"
    assert form["handler"] == entry.entry_id
    assert form["step_id"] == kind
    assert form["preview"] == "group"
    assert not form["errors"]
    fields = form["data_schema"]
    assert isinstance(fields, list)
    assert len(fields) == len({row["name"] for row in fields})
    assert {row["name"] for row in fields} == (
        {"entities", "hide_members", "type", "ignore_non_numeric"}
        if kind == "sensor" else {"entities", "hide_members", "all"}
    )
    assert isinstance(form["flow_id"], str) and form["flow_id"]
    return form


def field(form, name):
    return next(row for row in form["data_schema"] if row["name"] == name)


def suggested(form, name):
    # Core's serialized field description, not its default. Unknown format
    # fails to provide a proof; it must not be healed by reading defaults.
    description = field(form, name).get("description")
    if description is None:
        return ABSENT
    assert isinstance(description, dict)
    return description.get("suggested_value", ABSENT)


async def close_form(http, form):
    path = f"{OPTIONS_URL}/{form['flow_id']}"
    response = await http.delete(path)
    assert response.status == HTTPStatus.OK
    response = await http.get(path)
    assert response.status == HTTPStatus.NOT_FOUND


def options_snapshot(hass):
    # Only for isolated test assertions. Not a product/public payload.
    return {
        entry.entry_id: (entry.domain, entry.title, deepcopy(dict(entry.options)),
                         entry.state, entry.modified_at)
        for entry in hass.config_entries.async_entries("group")
    }


def registry_snapshot(registry):
    return {
        row.id: (row.entity_id, row.platform, row.unique_id, row.config_entry_id,
                 row.device_id, row.area_id, frozenset(row.labels),
                 row.hidden_by, row.disabled_by, row.modified_at)
        for row in registry.entities.values()
    }


def state_snapshot(hass, omit=()):
    return {
        state.entity_id: (state.state, dict(state.attributes), state.last_updated)
        for state in hass.states.async_all() if state.entity_id not in omit
    }


async def ws_request(ws, request):
    await ws.send_json_auto_id(request)
    answer = await ws.receive_json()
    assert answer["type"] == "result"
    assert answer["success"], answer
    return answer


async def meta(ws, entry):
    result = await ws_request(ws, {"type": "config_entries/get_single",
                                   "entry_id": entry.entry_id})
    data = result["result"]["config_entry"]
    assert data["entry_id"] == entry.entry_id
    assert data["domain"] == "group"
    assert "data" not in data and "options" not in data
    assert "modified_at" in data
    return data


async def start_preview(ws, form, inputs):
    # Only the flow returned by our own fixture opening and current resolved
    # member IDs, never a caller-supplied or foreign flow.
    result = await ws_request(ws, {
        "type": "group/start_preview", "flow_id": form["flow_id"],
        "flow_type": "options_flow", "user_input": inputs,
    })
    subscription = result["id"]
    event = await read_preview(ws, subscription)
    return subscription, event


async def read_preview(ws, subscription):
    message = await ws.receive_json()
    assert message["type"] == "event"
    assert message["id"] == subscription
    return message["event"]


async def unsubscribe(ws, subscription):
    await ws_request(ws, {"type": "unsubscribe_events", "subscription": subscription})


async def pong(ws):
    await ws.send_json_auto_id({"type": "ping"})
    assert (await ws.receive_json())["type"] == "pong"


@pytest.mark.parametrize("minor,ignore,expected", [
    pytest.param(1, ABSENT, True, id="historical-migration-to-explicit-true"),
    pytest.param(2, ABSENT, ABSENT, id="current-omitted-is-not-suggested"),
    pytest.param(2, False, False, id="explicit-false"),
    pytest.param(2, True, True, id="explicit-true"),
])
async def test_n01_n03_serialized_schema_same_name_and_optional_provenance(
    hass, entity_registry, native_http, hass_ws_client, minor, ignore, expected
):
    """Two identical titles differ in type/method/roster. Use actual JSON."""
    a = make_leaf(hass, entity_registry, kind="sensor", suffix="a",
                  value="15", attributes=LUX)
    b = make_leaf(hass, entity_registry, kind="sensor", suffix="b",
                  value="45", attributes=LUX)
    extras = {} if ignore is ABSENT else {"ignore_non_numeric": ignore}
    entry, target = await make_group(
        hass, entity_registry, kind="sensor", title="PS LAB same name",
        tokens=[b.id, a.entity_id], minor=minor, type="first_available", **extras,
    )
    rival, other = await make_group(
        hass, entity_registry, kind="sensor", title="PS LAB same name",
        tokens=[a.id, b.entity_id], type="mean", ignore_non_numeric=False,
    )
    assert target.id != other.id and entry.entry_id != rival.entry_id
    assert target.entity_id != other.entity_id
    assert hass.states.get(target.entity_id).attributes["entity_id"] == [b.entity_id, a.entity_id]
    assert float(hass.states.get(target.entity_id).state) == 45
    assert float(hass.states.get(other.entity_id).state) == 30
    ws = await hass_ws_client(hass)
    metadata = await meta(ws, entry)
    assert metadata["state"] == "loaded"
    snapshot = options_snapshot(hass), registry_snapshot(entity_registry), state_snapshot(hass)
    own = await open_form(native_http, entry, "sensor")
    second = await open_form(native_http, rival, "sensor")
    try:
        assert own["flow_id"] != second["flow_id"]
        assert suggested(own, "entities") == [b.id, a.entity_id]
        assert suggested(own, "type") == "first_available"
        assert suggested(own, "hide_members") is False
        assert suggested(own, "ignore_non_numeric") is expected
        if expected is ABSENT:
            assert field(own, "ignore_non_numeric")["default"] is False
            assert "ignore_non_numeric" not in entry.options
        else:
            assert entry.options["ignore_non_numeric"] is expected
        assert suggested(second, "entities") == [a.id, b.entity_id]
        assert suggested(second, "type") == "mean"
    finally:
        await close_form(native_http, own)
        # Exact abort of own flow must not close unrelated open form.
        resp = await native_http.get(f"{OPTIONS_URL}/{second['flow_id']}")
        assert resp.status == HTTPStatus.OK
        assert (await resp.json())["handler"] == rival.entry_id
        await close_form(native_http, second)
    await hass.async_block_till_done()
    assert snapshot == (options_snapshot(hass), registry_snapshot(entity_registry),
                        state_snapshot(hass))
    assert await meta(ws, entry) == metadata


async def test_n02_n07_admin_lost_during_own_options_form(
    hass, entity_registry, native_http, hass_admin_user
):
    """Do not continue or open another flow under lost authorization."""
    a = make_leaf(hass, entity_registry, kind="binary_sensor", suffix="a",
                  value="on", attributes=MOTION)
    b = make_leaf(hass, entity_registry, kind="binary_sensor", suffix="b",
                  value="off", attributes=MOTION)
    entry, _ = await make_group(
        hass, entity_registry, kind="binary_sensor", title="PS LAB admin",
        tokens=[a.id, b.entity_id], all=False,
    )
    snapshot = options_snapshot(hass), registry_snapshot(entity_registry)
    form = await open_form(native_http, entry, "binary_sensor")
    groups = hass_admin_user.groups
    try:
        hass_admin_user.groups = []
        response = await native_http.get(f"{OPTIONS_URL}/{form['flow_id']}")
        assert response.status in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN)
        before = {item["flow_id"] for item in hass.config_entries.options.async_progress()}
        response = await native_http.post(OPTIONS_URL, json={"handler": entry.entry_id})
        assert response.status in (HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN)
        assert before == {item["flow_id"] for item in hass.config_entries.options.async_progress()}
    finally:
        # Act only as the test's restored same fake admin to clean own flow.
        hass_admin_user.groups = groups
        await close_form(native_http, form)
    assert snapshot == (options_snapshot(hass), registry_snapshot(entity_registry))


async def test_n05_member_visibility_revision_differs_from_group_entry_revision(
    hass, entity_registry, native_http, hass_ws_client, freezer
):
    """A visibility edit leaves Optionsform and group config entry unchanged."""
    a = make_leaf(hass, entity_registry, kind="sensor", suffix="a",
                  value="15", attributes=HUMIDITY)
    b = make_leaf(hass, entity_registry, kind="sensor", suffix="b",
                  value="45", attributes=HUMIDITY)
    entry, group = await make_group(
        hass, entity_registry, kind="sensor", title="PS LAB visibility",
        tokens=[a.id, b.entity_id], type="mean", ignore_non_numeric=True,
    )
    ws = await hass_ws_client(hass)
    entry_before = await meta(ws, entry)
    source_before = entity_registry.async_get(a.entity_id)
    form = await open_form(native_http, entry, "sensor")
    try:
        freezer.tick(timedelta(seconds=5))
        entity_registry.async_update_entity(a.entity_id, hidden_by=er.RegistryEntryHider.USER)
        await hass.async_block_till_done()
        source_after = entity_registry.async_get(a.entity_id)
        assert source_after.id == source_before.id
        assert source_after.modified_at > source_before.modified_at
        assert source_after.hidden_by is er.RegistryEntryHider.USER
        assert source_before.hidden_by is None
        assert await meta(ws, entry) == entry_before
        assert hass.states.get(group.entity_id).attributes["entity_id"] == [a.entity_id, b.entity_id]
        assert suggested(form, "entities") == [a.id, b.entity_id]
    finally:
        await close_form(native_http, form)
    # After separate deliberate fixture change, a fresh options-read alone
    # is also insufficient: actual member registry must be separately checked.
    fresh = await open_form(native_http, entry, "sensor")
    try:
        assert suggested(fresh, "entities") == [a.id, b.entity_id]
        assert entity_registry.async_get(a.entity_id).hidden_by is er.RegistryEntryHider.USER
    finally:
        await close_form(native_http, fresh)


async def test_n06_n07_n09_ephemeral_preview_lifecycle_and_indirect_native_consumer(
    hass, entity_registry, native_http, hass_ws_client
):
    """Preview-only source updates never reach the live anchor or downstream rule."""
    a, b, candidate, spare = [
        make_leaf(hass, entity_registry, kind="sensor", suffix=suffix,
                  value=value, attributes=LUX)
        for suffix, value in (("a", "10"), ("b", "30"), ("candidate", "70"), ("spare", "5"))
    ]
    entry, anchor = await make_group(
        hass, entity_registry, kind="sensor", title="PS LAB anchor",
        tokens=[a.id, b.entity_id], type="mean", ignore_non_numeric=True,
    )
    downstream_entry, downstream = await make_group(
        hass, entity_registry, kind="sensor", title="PS LAB downstream",
        tokens=[anchor.id, spare.entity_id], type="max", ignore_non_numeric=True,
    )
    assert float(hass.states.get(anchor.entity_id).state) == 20
    assert float(hass.states.get(downstream.entity_id).state) == 20
    assert await async_setup_component(
        hass, "input_boolean", {"input_boolean": {"ps_lab_consumer": {"initial": False}}}
    )
    sentinel = "input_boolean.ps_lab_consumer"
    assert await async_setup_component(hass, "automation", {"automation": [{
        "alias": "PS Lab consumer",
        "triggers": [{"trigger": "numeric_state", "entity_id": downstream.entity_id,
                      "above": 50}],
        "actions": [{"action": "input_boolean.turn_on", "target": {"entity_id": sentinel}}],
    }]})
    await hass.async_block_till_done()
    ws = await hass_ws_client(hass)
    snapshot = options_snapshot(hass), registry_snapshot(entity_registry)
    stable = state_snapshot(hass, omit={candidate.entity_id})
    events = []
    @callback
    def track(event):
        events.append((event.event_type, event.data.get("entity_id")))
    removers = [hass.bus.async_listen(event, track) for event in
                (EVENT_STATE_CHANGED, EVENT_CALL_SERVICE, "automation_triggered",
                 "entity_registry_updated")]
    form = await open_form(native_http, entry, "sensor")
    subscription = None
    try:
        assert suggested(form, "entities") == [a.id, b.entity_id]
        # Never pass the config UUID tokens to the ephemeral calculator.
        # This is a hypothetical source/order change and hide=true is
        # deliberately included as a no-side-effect check for Preview.
        subscription, result = await start_preview(ws, form, {
            "entities": [candidate.entity_id, b.entity_id], "type": "first_available",
            "hide_members": True, "ignore_non_numeric": True,
        })
        assert float(result["state"]) == 70
        assert result["attributes"]["first_available_entity_id"] == candidate.entity_id
        assert result["attributes"]["entity_id"] == [candidate.entity_id, b.entity_id]
        hass.states.async_set(candidate.entity_id, "80", LUX)
        await hass.async_block_till_done()
        assert float((await read_preview(ws, subscription))["state"]) == 80
        await unsubscribe(ws, subscription)
        subscription = None
        hass.states.async_set(candidate.entity_id, "90", LUX)
        await hass.async_block_till_done()
        # A further source change must not leave a subscribed preview event.
        await pong(ws)
        assert hass.states.get(sentinel).state == "off"
        assert state_snapshot(hass, omit={candidate.entity_id}) == stable
        assert events.count((EVENT_STATE_CHANGED, candidate.entity_id)) == 2
        assert all(kind == EVENT_STATE_CHANGED and target == candidate.entity_id
                   for kind, target in events)
        assert snapshot == (options_snapshot(hass), registry_snapshot(entity_registry))
    finally:
        if subscription is not None:
            await unsubscribe(ws, subscription)
        await close_form(native_http, form)
        for remove in removers:
            remove()
    assert snapshot == (options_snapshot(hass), registry_snapshot(entity_registry))
    assert downstream_entry.options["entities"] == [anchor.id, spare.entity_id]
    # Positive control after read-only window has ended: an actual synthetic
    # value change propagates through the real native dependency.
    hass.states.async_set(a.entity_id, "100", LUX)
    await hass.async_block_till_done()
    assert float(hass.states.get(anchor.entity_id).state) == 65
    assert float(hass.states.get(downstream.entity_id).state) == 65
    assert hass.states.get(sentinel).state == "on"


@pytest.mark.parametrize("kind,values,fields,expected", [
    pytest.param("sensor", ["20", "unknown", "unavailable"],
                 {"type": "mean", "ignore_non_numeric": True}, "20", id="mean-partial"),
    pytest.param("sensor", ["20", "unknown", "unavailable"],
                 {"type": "mean", "ignore_non_numeric": False}, "unknown", id="mean-strict"),
    pytest.param("sensor", ["20", "40", "60"],
                 {"type": "mean", "ignore_non_numeric": True}, "40", id="mean-complete"),
    pytest.param("sensor", ["20", "40", "60"],
                 {"type": "max", "ignore_non_numeric": True}, "60", id="max-not-mean"),
    pytest.param("sensor", ["unavailable", "unavailable", "unavailable"],
                 {"type": "max", "ignore_non_numeric": True}, "unavailable", id="no-measurement"),
    pytest.param("binary_sensor", ["off", "unknown", "unavailable"],
                 {"all": False}, "off", id="any-partial-off-is-not-absence-proof"),
    pytest.param("binary_sensor", ["on", "unknown", "unavailable"],
                 {"all": False}, "on", id="any-one-on"),
    pytest.param("binary_sensor", ["on", "unknown", "unavailable"],
                 {"all": True}, "unknown", id="all-insufficient"),
])
async def test_n08_n11_native_preview_partial_inputs_and_distinct_methods(
    hass, entity_registry, native_http, hass_ws_client, kind, values, fields, expected
):
    """Read actual Core preview event; distinguish the raw result from coverage."""
    attrs = HUMIDITY if kind == "sensor" else MOTION
    stable_value = "20" if kind == "sensor" else "on"
    existing_fields = ({"type": "mean", "ignore_non_numeric": True}
                       if kind == "sensor" else {"all": False})
    old = make_leaf(hass, entity_registry, kind=kind, suffix="existing",
                    value=stable_value, attributes=attrs)
    sources = [make_leaf(hass, entity_registry, kind=kind, suffix=f"preview_{i}",
                         value=value, attributes=attrs) for i, value in enumerate(values)]
    entry, anchor = await make_group(
        hass, entity_registry, kind=kind, title="PS LAB result kind",
        tokens=[old.id], **existing_fields,
    )
    ws = await hass_ws_client(hass)
    baseline = options_snapshot(hass), registry_snapshot(entity_registry), state_snapshot(hass)
    form = await open_form(native_http, entry, kind)
    subscription = None
    try:
        subscription, result = await start_preview(ws, form, {
            "entities": [s.entity_id for s in sources], "hide_members": False, **fields
        })
        if kind == "sensor" and expected not in ("unknown", "unavailable"):
            assert float(result["state"]) == float(expected)
            assert result["attributes"].get("unit_of_measurement") == "%"
        else:
            assert result["state"] == expected
        # A numerical result or OFF does not attest all members. The actual
        # independent state rows remain visible, including unknown sources.
        observed = [hass.states.get(s.entity_id).state for s in sources]
        assert observed == values
        assert anchor.entity_id not in [s.entity_id for s in sources]
    finally:
        if subscription is not None:
            await unsubscribe(ws, subscription)
        await close_form(native_http, form)
    assert baseline == (options_snapshot(hass), registry_snapshot(entity_registry),
                        state_snapshot(hass))


async def test_n02_n05_native_entry_unloaded_is_not_current_live_group(
    hass, entity_registry, native_http, hass_ws_client
):
    """Observe actual native unload/setup in a disposable fixture, no option change."""
    a = make_leaf(hass, entity_registry, kind="sensor", suffix="a",
                  value="15", attributes=LUX)
    b = make_leaf(hass, entity_registry, kind="sensor", suffix="b",
                  value="45", attributes=LUX)
    entry, anchor = await make_group(
        hass, entity_registry, kind="sensor", title="PS LAB unloaded",
        tokens=[a.id, b.entity_id], type="mean", ignore_non_numeric=False,
    )
    ws = await hass_ws_client(hass)
    stored = deepcopy(dict(entry.options))
    original = await meta(ws, entry)
    assert original["state"] == "loaded"
    form = await open_form(native_http, entry, "sensor")
    try:
        # Only the test fixture simulates a concurrent native unload.
        assert await hass.config_entries.async_unload(entry.entry_id)
        await hass.async_block_till_done()
        current = await meta(ws, entry)
        assert current["state"] != "loaded"
        row = entity_registry.async_get(anchor.entity_id)
        assert row.id == anchor.id
        assert row.config_entry_id == entry.entry_id
        state = hass.states.get(anchor.entity_id)
        assert state is None or state.state in ("unknown", "unavailable")
        assert suggested(form, "entities") == stored["entities"]
        assert dict(entry.options) == stored
    finally:
        await close_form(native_http, form)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    current = await meta(ws, entry)
    assert current["state"] == "loaded"
    assert entity_registry.async_get(anchor.entity_id).id == anchor.id
    assert hass.states.get(anchor.entity_id).attributes["entity_id"] == [a.entity_id, b.entity_id]
    assert dict(entry.options) == stored
