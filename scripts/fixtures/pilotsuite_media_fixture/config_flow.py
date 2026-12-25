"""Register the disposable-only inert fixture's stock ConfigEntry schema."""
from homeassistant import config_entries
from . import DOMAIN


class ConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = 1
    MINOR_VERSION = 1

    async def async_step_user(self, user_input=None):
        # Only the disposable harness creates this fixture's explicit entry.
        return self.async_abort(reason="fixture_only")
