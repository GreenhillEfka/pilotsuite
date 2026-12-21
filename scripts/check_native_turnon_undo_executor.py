"""Invoke the actual native Executor using an inert, scoped HA-service double."""
import asyncio
from contextlib import asynccontextmanager
from types import SimpleNamespace as N
from unittest.mock import patch

from custom_components.pilotsuite_single_action import Binding
from custom_components.pilotsuite_single_action import executor as mod
from custom_components.pilotsuite_single_action import native
from custom_components.pilotsuite_single_action.native_turnon_undo import NativeTurnOnUndo


async def run():
    target='light.fixture'
    states={target:N(state='off',last_updated=1,attributes={},context=N(id='before'))}
    calls=[]
    async def dispatch(domain,action,fields,*,blocking,context):
        assert domain=='light' and fields=={'entity_id':target}
        calls.append(action)
        states[target]=N(state='on' if action=='turn_on' else 'off',
                         last_updated=states[target].last_updated+1,attributes={},context=context)
    hass=N(states=states,services=N(async_call=dispatch))
    class Conn:
        user=N(id='actor')
        refresh_token_id='session'
        def __init__(self):self.hass=hass
        def context(self,message):return N(id='receipt'+str(len(calls)))
    conn=Conn()
    row=N(entity_id=target,domain='light',platform='fixture')
    binding=Binding('binary_sensor.fixture','dummy','stable',target)
    grants={'turn_on','turn_off'}
    class Policy:
        _hass=hass
        async def prepare(self,connection,binding,action):
            return N(key=(connection.user.id,None,None,action)) if action in grants else None
        async def _confirm(self,connection,stamp,*,consume):
            return await consume(row) if stamp.key[3] in grants else None
    @asynccontextmanager
    async def fence(_):
        yield lambda:True
    undo=NativeTurnOnUndo()
    service=mod.Executor(Policy(),fence,turn_on_undo=undo)

    with patch.object(mod,'ActiveConnection',Conn),patch.object(native,'capable',return_value=True):
        async def turn_on():
            proof=await service.prepare(conn,binding,'turn_on',observed=states[target].last_updated)
            return (await service.confirm(conn,proof,{}))['undo_candidate']
        async def reverse(key):
            state=states[target]
            assert undo.consume(key,conn,binding,state)
            return await service.prepare(conn,binding,'turn_off',observed=state,undo=True)
        proof=await reverse(await turn_on())
        grants.remove('turn_off')
        assert await service.confirm(conn,proof,{}) is None and calls==['turn_on']
        grants.add('turn_off')
        states[target]=N(state='off',last_updated=4,attributes={},context=N(id='physical'))
        proof=await reverse(await turn_on())
        states[target]=N(**vars(states[target]))
        assert await service.confirm(conn,proof,{}) is None and calls==['turn_on','turn_on']
        states[target]=N(state='off',last_updated=6,attributes={},context=N(id='physical'))
        proof=await reverse(await turn_on())
        assert (await service.confirm(conn,proof,{}))['status']=='submitted'
        assert await service.confirm(conn,proof,{}) is None
        assert calls==['turn_on','turn_on','turn_on','turn_off']
    print('PASS: native Executor denies revoked grant and replaced observation; one inert reverse, no replay')

asyncio.run(run())
