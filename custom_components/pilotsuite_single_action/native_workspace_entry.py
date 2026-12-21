"""Select an explicit native workspace without adopting legacy YAML."""

DOMAIN = "pilotsuite_single_action"
KIND = "native_workspace"
UNIQUE_ID = "pilotsuite_native_workspace"
ENTRY_VERSION = 1
YAML_OWNER = f"{DOMAIN}.yaml_owner"
RESTART_ISSUE = "native_workspace_restart"


def workspace_payload():
    """Return the only accepted payload for the initial native workspace."""
    return {"kind": KIND}


def is_workspace_entry(entry):
    """Accept only the dedicated entry, never managed scenes or a lookalike."""
    return (entry is not None and entry.domain == DOMAIN and entry.unique_id == UNIQUE_ID
            and entry.version == ENTRY_VERSION and entry.data == workspace_payload()
            and not entry.options and entry.disabled_by is None)


def select_workspace(config, entries):
    """A legacy declaration, even empty, remains the current owner's choice."""
    if DOMAIN in config:
        return None
    candidates = [entry for entry in entries if entry.unique_id == UNIQUE_ID]
    if len(candidates) != 1 or not is_workspace_entry(candidates[0]):
        return None
    return candidates[0]
