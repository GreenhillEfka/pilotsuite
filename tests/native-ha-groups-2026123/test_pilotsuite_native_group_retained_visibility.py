"""One isolated Core 2026.12.3 counterexample: retained hidden members.

Unlike the earlier case with a newly selected manual-hidden member and
removed integration-hidden member, BOTH hidden members below already
belong to the edited group. A second native group still requests hiding.
This is a deliberate native options-submit in a disposable in-memory
fixture ONLY. It is not a product write path, service action or HA client.
"""
from copy import deepcopy

import pytest

from homeassistant import config_entries
from homeassistant.const import __version__
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import entity_registry as er

from .test_pilotsuite_native_group_read_contract import (
    MOTION,
    make_group,
    make_leaf,
)

pytestmark = pytest.mark.skipif(__version__ != "2026.12.3",
                               reason="Exact Core contract only")


async def create_second_native_group(hass, registry, *, tokens):
    """Use actual native creation callback, not hand-setting shared visibility."""
    form = await hass.config_entries.flow.async_init(
        "group", context={"source": config_entries.SOURCE_USER}
    )
    assert form["type"] is FlowResultType.MENU
    form = await hass.config_entries.flow.async_configure(
        form["flow_id"], {"next_step_id": "binary_sensor"}
    )
    assert form["type"] is FlowResultType.FORM
    result = await hass.config_entries.flow.async_configure(form["flow_id"], {
        "name": "PS LAB actively hiding other group", "entities": tokens,
        "hide_members": True, "all": False,
    })
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    entries = [e for e in hass.config_entries.async_entries("group")
               if e.title == "PS LAB actively hiding other group"]
    assert len(entries) == 1
    entry = entries[0]
    rows = er.async_entries_for_config_entry(registry, entry.entry_id)
    assert len(rows) == 1
    row = rows[0]
    assert row.platform == "group"
    assert row.config_entry_id == entry.entry_id == row.unique_id
    return entry, row


def independent_identity_snapshot(registry, tracked):
    """Compare stable IDs separately from the visibility value under test."""
    result = {}
    for original in tracked:
        row = registry.async_get(original.entity_id)
        assert row is not None
        result[row.id] = (row.entity_id, row.platform, row.unique_id,
                          row.config_entry_id, row.device_id, row.area_id,
                          frozenset(row.labels), row.disabled_by)
    return result


def hidden(registry, tracked):
    return {row.id: registry.async_get(row.entity_id).hidden_by for row in tracked}


def group_manifest(hass, registry, entry, group):
    """Capture actual current options, native state roster, and same identity."""
    confirmed = hass.config_entries.async_get_entry(entry.entry_id)
    assert confirmed is not None
    rows = er.async_entries_for_config_entry(registry, entry.entry_id)
    assert len(rows) == 1
    row = rows[0]
    assert row.id == group.id
    assert row.unique_id == entry.entry_id
    assert row.config_entry_id == entry.entry_id
    state = hass.states.get(row.entity_id)
    assert state is not None
    return {
        "entry_id": confirmed.entry_id,
        "registry_id": row.id,
        "entity_id": row.entity_id,
        "options": deepcopy(dict(confirmed.options)),
        "members": list(state.attributes["entity_id"]),
    }


async def submit_native_options(hass, entry, member_tokens):
    # Synthetic native hazard probe only: never copy into PilotSuite.
    form = await hass.config_entries.options.async_init(entry.entry_id)
    assert form["type"] is FlowResultType.FORM
    assert form["handler"] == entry.entry_id
    assert form["step_id"] == "binary_sensor"
    done = await hass.config_entries.options.async_configure(form["flow_id"], user_input={
        "entities": member_tokens, "hide_members": False, "all": False,
    })
    assert done["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()


async def test_retained_manual_and_other_group_hidden_members_are_exposed_and_roster_revert_does_not_restore(
    hass, entity_registry
):
    """An apparently additive edit can unhide existing unrelated UI contracts."""
    a, b, dummy, other = [
        make_leaf(hass, entity_registry, kind="binary_sensor", suffix=suffix,
                  value="off", attributes=MOTION)
        for suffix in ("retained_manual", "retained_shared", "visible_dummy", "other_group_leaf")
    ]
    edited, edited_row = await make_group(
        hass, entity_registry, kind="binary_sensor", title="PS LAB edited visible group",
        tokens=[a.id, b.entity_id], all=False,
    )
    # This fixture deliberately includes an unrelated group which really
    # configured hide_members=true via the actual native creation callback.
    second, second_row = await create_second_native_group(
        hass, entity_registry, tokens=[b.id, other.entity_id]
    )
    entity_registry.async_update_entity(a.entity_id, hidden_by=er.RegistryEntryHider.USER)
    await hass.async_block_till_done()

    tracked = [a, b, dummy, other, edited_row, second_row]
    identity_before = independent_identity_snapshot(entity_registry, tracked)
    assert len(identity_before) == len(tracked)
    group_ids_before = {e.entry_id for e in hass.config_entries.async_entries("group")}
    assert group_ids_before == {edited.entry_id, second.entry_id}
    edited_before = group_manifest(hass, entity_registry, edited, edited_row)
    second_before = group_manifest(hass, entity_registry, second, second_row)
    visibility_before = hidden(entity_registry, [a, b, dummy, other])
    assert edited_before["options"]["hide_members"] is False
    assert edited_before["options"]["entities"] == [a.id, b.entity_id]
    assert edited_before["members"] == [a.entity_id, b.entity_id]
    assert second_before["options"]["hide_members"] is True
    assert second_before["options"]["entities"] == [b.id, other.entity_id]
    assert second_before["members"] == [b.entity_id, other.entity_id]
    assert visibility_before == {
        a.id: er.RegistryEntryHider.USER, b.id: er.RegistryEntryHider.INTEGRATION,
        dummy.id: None, other.id: er.RegistryEntryHider.INTEGRATION,
    }

    # "Add visible dummy", while retaining both hidden members and same
    # group mode. Native Core performs the hazard during its options finish.
    await submit_native_options(hass, edited, [a.id, b.entity_id, dummy.id])
    assert independent_identity_snapshot(entity_registry, tracked) == identity_before
    assert {e.entry_id for e in hass.config_entries.async_entries("group")} == group_ids_before
    edited_after = group_manifest(hass, entity_registry, edited, edited_row)
    second_after = group_manifest(hass, entity_registry, second, second_row)
    assert edited_after == dict(
        edited_before, options=dict(edited_before["options"], entities=[a.id, b.entity_id, dummy.id]),
        members=[a.entity_id, b.entity_id, dummy.entity_id],
    )
    assert second_after == second_before
    visibility_after = hidden(entity_registry, [a, b, dummy, other])
    # All submitted members, including retained hidden ones, are made
    # visible. The second group still says hide_members=true and still
    # contains b, but its shared source has nevertheless become visible.
    assert visibility_after == {
        a.id: None, b.id: None, dummy.id: None, other.id: er.RegistryEntryHider.INTEGRATION,
    }

    # Merely restoring the original roster is not a visibility undo.
    # This is fixture-only negative evidence, not a recovery recommendation.
    await submit_native_options(hass, edited, [a.id, b.entity_id])
    assert group_manifest(hass, entity_registry, edited, edited_row) == edited_before
    assert group_manifest(hass, entity_registry, second, second_row) == second_before
    assert independent_identity_snapshot(entity_registry, tracked) == identity_before
    assert {e.entry_id for e in hass.config_entries.async_entries("group")} == group_ids_before
    assert hidden(entity_registry, [a, b, dummy, other]) == visibility_after
    assert hidden(entity_registry, [a, b, dummy, other]) != visibility_before
