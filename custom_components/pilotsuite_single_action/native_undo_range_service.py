"""Opt-in WebSocket preview: join recent scoped Recorder actions, never dispatch."""
from .native_undo_range import LiveLeaf,preview_undo_range
from .native_undo_recorder import bind_recent_undo,exact_recorder_proofs
from .decision_revalidation import revalidate_decision


def load_recorder_proofs(hass,probes):
    from homeassistant.helpers.recorder import session_scope
    with session_scope(hass=hass,read_only=True) as session:
        return exact_recorder_proofs(session,probes)


async def preview_recent_range(connection,anchor,selected,*,source,scope_for,read_history,prove,
                               witnesses,resolve,registry,capable,policy_read,policy_control,private_plan=False):
    """IDs express selection only. Retry needs a new authorized read from HA."""
    if (type(selected) not in (list,tuple) or not 2<=len(selected)<=5
        or any(type(key) is not str or not 1<=len(key)<=256 for key in selected)
        or len(set(selected))!=len(selected)):
        return None
    hass=source._hass
    principal=await source._principal(connection)
    session=getattr(connection,"refresh_token_id",None)
    scope=scope_for(principal,anchor) if principal and source._active() and session else None
    if not scope:
        return None

    async def current_principal():
        user=await source._principal(connection)
        if (not user or user.id!=principal.id or getattr(connection,"refresh_token_id",None)!=session
            or not source._active() or scope_for(user,anchor)!=scope):
            return None
        return user

    def current_leaf(entity):
        entry=registry.async_get(entity) if entity in scope else None
        if (not entry or entry.entity_id!=entity or entry.domain!="light" or entry.disabled
            or entry.hidden_by or entry.entity_category is not None
            or entry.platform in ("group","template","switch_as_x")):
            return None
        found=resolve(hass,anchor,entity)
        if not found or found[0].registry_id!=entry.id or not capable(hass,found[1],"turn_off"):
            return None
        return found

    def state(entity):
        found=current_leaf(entity)
        return found[1] if found else None

    try:
        report=await read_history(anchor,scope)
        if not await current_principal():
            return None
        recent=bind_recent_undo(anchor,report,witnesses.server_candidates(connection,anchor),state)
        if not recent or tuple(selected)!=tuple(row.id for row,_ in recent.rows[:len(selected)]):
            return None
        probes=recent.probes()
        if len(probes)<len(selected):
            return None
        verified=await prove(probes)
        rows=recent.materialize(verified)
        if len(rows)<len(selected) or any(row.witness is None for row in rows[:len(selected)]):
            return None
        # The same policy lock prevents a ledger epoch update during the
        # read-only snapshot; local runtime state is checked after final await.
        async with source._guard:
            if not await current_principal():
                return None
            epochs={}
            for row in rows[:len(selected)]:
                found=current_leaf(row.entity)
                if not found:
                    return None
                binding,_=found
                key=source._key(principal.id,binding,"turn_off")
                result=await revalidate_decision(source,key=key,binding=binding,action="turn_off",
                    read_principal=current_principal,allow_parameter_source=lambda *_:False,
                    policy_read=policy_read,policy_control=policy_control)
                if not result:
                    return None
                epochs[row.entity]=(binding,result[0])
            latest=await current_principal()
            if not latest:
                return None

            def resolve_live(row):
                found=current_leaf(row.entity)
                known=epochs.get(row.entity)
                if (not found or not known or found[0]!=known[0] or not latest.permissions.check_entity(row.entity,policy_control)
                    or not latest.permissions.check_entity(row.entity,policy_read)):
                    return None
                binding,reading=found
                return LiveLeaf(binding,reading.last_updated,reading,known[1])

            preview=preview_undo_range(zone=anchor,newest_first=rows,selected=selected,
                resolve_live=resolve_live,
                verify_witness=lambda key,binding,state:witnesses.matches(key,connection,binding,state))
            return preview if private_plan else preview.display() if preview else None
    except (AttributeError,KeyError,ValueError,TypeError,RuntimeError):
        return None
