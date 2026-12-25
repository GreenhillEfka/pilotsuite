"""Disposable-only actual HA integration, exclusively inert local entities."""
DOMAIN = 'pilotsuite_media_fixture'

async def async_setup_entry(hass, entry):
    hass.data[DOMAIN] = {'calls': [], 'entities': {}}
    await hass.config_entries.async_forward_entry_setups(entry, ['media_player'])
    return True

async def async_unload_entry(hass, entry):
    return await hass.config_entries.async_unload_platforms(entry, ['media_player'])
