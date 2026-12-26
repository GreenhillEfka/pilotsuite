"""Native owner proof and retired Hermes configuration conflict detection."""
from .hermes_transport import hermes_native_contract as gate

DOMAIN='pilotsuite_single_action'
UNIQUE_ID='pilotsuite_native_hermes'
KIND='native_hermes'
VERIFIED_CORE=('2026.12.2','2026.12.3')


def available(hass,source):
    from homeassistant.const import __version__
    return (gate.NATIVE_HERMES_READY is True and __version__ in VERIFIED_CORE and
            source is not None and hass.data.get(DOMAIN) is source and source.native_workspace_active is True and source._active())


def matching_entries(hass):
    # A malformed lookalike is not permission to create a second record.
    return [entry for entry in hass.config_entries.async_entries(DOMAIN)
            if entry.unique_id==UNIQUE_ID or entry.data.get('kind')==KIND]


async def setup_entry(hass,entry):
    # Historical credentials are never activated or copied. A matching entry
    # blocks the sole App-options source until the operator explicitly removes it.
    return False
