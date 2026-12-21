"""One internal policy checkpoint shared by potential authenticated transports.

Not an admission check, proof, capability, REST API or dispatch path. Existing
caller must hold its decision lock and independently enforce its trusted
transport and one-use receipt. The returned local values are not a grant.
"""


async def revalidate_decision(
    source,
    *,
    key,
    binding,
    action,
    read_principal,
    allow_parameter_source,
    policy_read,
    policy_control,
    stamp=None,
):
    """Revalidate the actor, grant epoch, native binding and current ACLs."""
    try:
        if not source._active():
            return None
        epoch = await source._hass.async_add_executor_job(source._ledger.decision, key)
        if epoch is None or (stamp is not None and (stamp.key != key or stamp.epoch != epoch)):
            return None
        user = await read_principal()
        if user is None or user.id != key[0] or not source._active():
            return None
        if not await source._binding_matches(binding):
            return None
        user = await read_principal()
        if user is None or user.id != key[0] or not source._active():
            return None
        if action in ("set_minutes","set_lux","set_percent") and not allow_parameter_source(user,binding):
            return None
        entry = source._registry_entry(binding.registry_id)
        allow = getattr(source.peer, "allows", None)
        if allow is not None and not allow(user,binding):
            return None
        if (entry is None or (getattr(source.peer,"domains",None) and
                not user.permissions.check_entity(binding.zone_id,policy_read))
            or not user.permissions.check_entity(entry.entity_id,policy_read)
            or not user.permissions.check_entity(entry.entity_id,policy_control)):
            return None
    except Exception:  # Source/auth failure must not be interpreted as permission.
        return None
    return epoch,entry
