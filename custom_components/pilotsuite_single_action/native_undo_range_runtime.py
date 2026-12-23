"""Private scoped dispatch adapter; no registration or production enablement."""
from asyncio import sleep
from time import monotonic

from homeassistant.auth.permissions.const import POLICY_CONTROL,POLICY_READ
from homeassistant.components.websocket_api.connection import ActiveConnection
from homeassistant.helpers import entity_registry as er

from .native_undo_range import PlannedLeaf
from .native_undo_range_receipt import NativeItemOutcome
from .scene_leaf_identity import single_leaf


class NativeRangeItem:
    """One exact per-item native transaction with a bounded independent readback.

    Only callable after an exact private range or direct-only selection has
    been confirmed. No standalone service or generic dispatch endpoint.
    """
    def __init__(self,source,executor,witnesses,*,resolve,capable,clock=monotonic,direct_only=False):
        self._source=source
        self._executor=executor
        self._witnesses=witnesses
        self._resolve=resolve
        self._capable=capable
        self._clock=clock
        self._direct_only=direct_only is True

    async def perform(self,connection,message,row,*,is_current=None):
        denied=NativeItemOutcome(rejected=True)
        if (type(row) is not PlannedLeaf or not isinstance(connection,ActiveConnection)
            or connection.hass is not self._source._hass or self._executor._source is not self._source
            or self._executor._turn_on_undo is not self._witnesses
            or self._direct_only and (not callable(is_current) or is_current() is not True)
            or not row.entity.startswith('light.') or row.binding.member_id!=row.entity):
            return denied
        hass=self._source._hass
        actor=connection.user.id
        session=connection.refresh_token_id

        async def principal():
            user=await self._source._principal(connection)
            if (not user or user.id!=actor or connection.refresh_token_id!=session
                or self._direct_only and (not user.is_admin or is_current() is not True) or not self._source._active()
                or not user.permissions.check_entity(row.binding.zone_id,POLICY_READ)
                or not all(user.permissions.check_entity(row.entity,p) for p in (POLICY_READ,POLICY_CONTROL))):
                return None
            return user

        registry=er.async_get(hass)
        def bound():
            entry=registry.async_get(row.entity)
            if (not entry or entry.id!=row.binding.registry_id or entry.entity_id!=row.entity
                or entry.domain!='light' or entry.disabled or entry.hidden_by or entry.entity_category is not None
                or entry.platform in ('group','template','switch_as_x')):
                return None
            found=self._resolve(hass,row.binding.zone_id,row.entity)
            return found[1] if found and found[0]==row.binding and (not self._direct_only or single_leaf(hass,entry,found[1])) else None

        if not await principal():
            return denied
        observed=bound()
        if (not observed or observed.last_updated!=row.reported or observed.last_changed!=row.at
            or observed.context.id!=row.context or observed.state!='on'
            or observed.attributes.get('assumed_state') or observed.attributes.get('restored')
            or 'entity_id' in observed.attributes or not self._capable(hass,observed,'turn_off')):
            return denied
        keys=tuple(key for key,witness in self._witnesses.server_candidates(connection,row.binding.zone_id)
            if witness.binding==row.binding and witness.context==row.context
            and (not self._direct_only or witness.origin=='direct' and witness.inverse_epoch==row.grant_epoch)
            and self._witnesses.matches(key,connection,row.binding,observed))
        if len(keys)!=1:
            return denied
        proof=await self._executor.prepare(connection,row.binding,'turn_off',observed=observed,undo=True,
            expected_undo_epoch=row.grant_epoch,**({"direct_undo":True,"direct_guard":is_current} if self._direct_only else {}))
        if not proof:
            return denied
        if (not await principal() or bound() is not observed
            or not self._witnesses.consume(keys[0],connection,row.binding,observed)):
            return denied
        # Core executor requires the precise prepared State object and original
        # decision stamp through native submission. Never dispatch directly.
        result=await self._executor.confirm(connection,proof,message)
        if not isinstance(result,dict):
            return denied
        context=result.get('context')
        if not isinstance(context,str) or not context or result.get('status')!='submitted':
            return NativeItemOutcome(submission_context=context)
        deadline=self._clock()+0.75
        # Observe the same actual leaf; submission alone is not device effect.
        for _ in range(31):
            if not await principal():
                break
            reading=bound()
            if reading is not observed:
                if (reading and reading.state=='off' and reading.context.id==context
                    and reading.last_updated>row.reported and reading.last_changed>row.at
                    and not reading.attributes.get('restored') and not reading.attributes.get('assumed_state')
                    and 'entity_id' not in reading.attributes):
                    return NativeItemOutcome(context,reading.context.id,'off')
                break
            if self._clock()>=deadline:
                break
            await sleep(0.025)
        return NativeItemOutcome(submission_context=context)
