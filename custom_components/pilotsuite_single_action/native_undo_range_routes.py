"""Opt-in native preview and separately enrolled confirmation, not HTTP."""
import probatio as vol
from homeassistant.auth.permissions.const import POLICY_CONTROL,POLICY_READ
from homeassistant.components import websocket_api as ws
from homeassistant.helpers import entity_registry as er

from . import DOMAIN
from .native_undo_range_receipt import UndoRangeReceipts
from .native_undo_range_runtime import NativeRangeItem
from .native_undo_range_service import load_recorder_proofs,preview_recent_range


def register_native_undo_range(hass,source,executor,witnesses,*,scope_for,read_history,
                               resolve,capable,preview_enabled=False,execute_enabled=False):
    """No executable route unless both explicit product settings are true."""
    if preview_enabled is not True:
        return
    receipts=UndoRangeReceipts(enabled=execute_enabled is True)
    runner=NativeRangeItem(source,executor,witnesses,resolve=resolve,capable=capable)

    async def prove(probes):
        from homeassistant.components.recorder import get_instance
        from sqlalchemy.exc import SQLAlchemyError
        try:
            return await get_instance(hass).async_add_executor_job(load_recorder_proofs,hass,probes)
        except SQLAlchemyError:
            return frozenset()

    async def prepare(connection,anchor,ids):
        return await preview_recent_range(connection,anchor,ids,source=source,
            scope_for=scope_for,read_history=read_history,prove=prove,witnesses=witnesses,
            resolve=resolve,registry=er.async_get(hass),capable=capable,
            policy_read=POLICY_READ,policy_control=POLICY_CONTROL,private_plan=True)

    @ws.websocket_command({'type':DOMAIN+'/zone_undo_range_preview',vol.Required('anchor'):str,
                           vol.Required('ids'):vol.All([str],vol.Length(min=2,max=5))})
    @ws.async_response
    async def preview(_hass,connection,msg):
        plan=await prepare(connection,msg['anchor'],msg['ids'])
        if not plan:
            connection.send_error(msg['id'],'unavailable','No safe range preview');return
        result=plan.display()
        if execute_enabled is True:
            receipt=receipts.issue(connection,msg['anchor'],plan)
            if receipt:
                # The browser receives a short-lived exact selection receipt;
                # no original witness, binding/grant detail or actor credential.
                result.update(status="confirmation_ready",execution_available=True,
                    receipt=receipt.token,fingerprint=receipt.fingerprint)
        connection.send_result(msg['id'],result)
    ws.async_register_command(hass,preview)

    if execute_enabled is not True:
        return

    @ws.websocket_command({'type':DOMAIN+'/zone_undo_range_confirm',vol.Required('anchor'):str,
                           vol.Required('receipt'):vol.All(str,vol.Length(min=32,max=32)),
                           vol.Required('fingerprint'):vol.Match(r'[0-9a-f]{64}$'),
                           vol.Required('confirmed'):vol.In((True,))})
    @ws.async_response
    async def confirm(_hass,connection,msg):
        anchor=msg['anchor']

        async def replan(ids):
            return await prepare(connection,anchor,ids)

        async def recheck(row):
            user=await source._principal(connection)
            scope=scope_for(user,anchor) if user and source._active() else None
            if (not scope or row.entity not in scope or not user.permissions.check_entity(row.entity,POLICY_CONTROL)):
                return None
            found=resolve(hass,anchor,row.entity)
            if (not found or found[0]!=row.binding or found[1].state!='on'
                or found[1].last_updated!=row.reported or found[1].context.id!=row.context):
                return None
            # NativeRangeItem checks epoch, exact witness and permissions again
            # through the original Executor. Do not hold the ledger lock here.
            return row

        async def execute(row):
            return await runner.perform(connection,msg,row)

        result=await receipts.confirm(connection,zone=anchor,token=msg['receipt'],
            fingerprint=msg['fingerprint'],confirmed=msg['confirmed'],
            replan=replan,recheck=recheck,execute_one=execute)
        connection.send_result(msg['id'],result)
    ws.async_register_command(hass,confirm)
