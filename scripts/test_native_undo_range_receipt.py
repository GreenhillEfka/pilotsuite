"""Isolated race/receipt tests; no route, Home Assistant services or device writes."""
import asyncio
from dataclasses import replace
from datetime import datetime,timedelta,timezone
from pathlib import Path
import sys
from types import SimpleNamespace as NS

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from custom_components.pilotsuite_single_action import Binding
from custom_components.pilotsuite_single_action.native_undo_range import PlannedLeaf,UndoRangePreview
from custom_components.pilotsuite_single_action.native_undo_range_receipt import NativeItemOutcome,UndoRangeReceipts


async def run():
    t=datetime(2026,12,21,11,0,tzinfo=timezone.utc)
    zone='binary_sensor.demo_zone'
    owner=NS(id='owner')
    ws=NS(user=owner,refresh_token_id='session')
    other=NS(user=owner,refresh_token_id='session')
    rows=tuple(PlannedLeaf(f'event_{i}',f'light.leaf_{i}',t-timedelta(seconds=i),
        Binding(zone,f'registry_{i}',f'rev_{i}',f'light.leaf_{i}'),
        t-timedelta(seconds=i),i,f'context_{i}') for i in range(5))
    p=UndoRangePreview(rows)
    now=[100]
    receipts=UndoRangeReceipts(enabled=True,clock=lambda:now[0])
    assert UndoRangeReceipts().issue(ws,zone,p) is None
    assert receipts.issue(ws,zone,UndoRangePreview((rows[0],rows[0]))) is None
    responses=[]
    checks=[]
    calls=[]

    async def replan(selected):
        assert selected==tuple(row.switch_id for row in rows)
        return p

    async def check(row):
        checks.append(row.entity)
        return row

    async def apply(row):
        calls.append(row.entity)
        return responses.pop(0) if responses else NativeItemOutcome(
            f'new-{row.context}',f'new-{row.context}','off')

    async def confirm(receipt,**overrides):
        kwargs=dict(zone=zone,token=receipt.token,fingerprint=receipt.fingerprint,
            confirmed=True,replan=replan,recheck=check,execute_one=apply)
        target=overrides.pop('connection',ws)
        return await receipts.confirm(target,**{**kwargs,**overrides})

    r=receipts.issue(ws,zone,p)
    assert (await confirm(r,connection=other))['status']=='refused'
    assert (await confirm(r,confirmed=False))['status']=='refused'
    assert (await confirm(r,fingerprint='changed'))['status']=='refused'
    assert not calls
    assert (await confirm(r))['status']=='restored' and len(calls)==5
    assert (await confirm(r))['status']=='refused' and len(calls)==5

    async def stale(_ids):
        return UndoRangePreview((replace(rows[0],grant_epoch=777),*rows[1:]))
    r=receipts.issue(ws,zone,p)
    assert (await confirm(r,replan=stale))['status']=='refused' and len(calls)==5
    assert (await confirm(r))['status']=='refused'

    calls.clear();checks.clear()
    responses.extend([NativeItemOutcome('readback_1','readback_1','off'),
                      NativeItemOutcome('readback_2','wrong_context','off')])
    partial=await confirm(receipts.issue(ws,zone,p))
    assert partial['status']=='stopped' and partial['atomic'] is False
    assert [row['status'] for row in partial['items']]==['restored','unconfirmed',*['not_attempted']*3]
    assert calls==checks==['light.leaf_0','light.leaf_1']

    async def stale_second(row):
        return replace(row,context='manual') if row==rows[1] else row
    calls.clear()
    stopped=await confirm(receipts.issue(ws,zone,p),recheck=stale_second)
    assert [row['status'] for row in stopped['items']]==['restored','changed',*['not_attempted']*3]
    assert calls==['light.leaf_0']

    r=receipts.issue(ws,zone,p)
    entered,release=asyncio.Event(),asyncio.Event()

    async def slow(ids):
        entered.set()
        await release.wait()
        return await replan(ids)

    running=asyncio.create_task(confirm(r,replan=slow))
    await entered.wait()
    assert receipts.issue(ws,zone,p) is None
    assert (await confirm(r))['status']=='refused'
    running.cancel()
    try:await running
    except asyncio.CancelledError:pass
    assert (await confirm(r))['status']=='refused'

    r=receipts.issue(ws,zone,p)
    now[0]+=11
    assert (await confirm(r))['status']=='refused'
    print('PASS dormant native range coordinator: one receipt, ordered exact plan, stale/concurrent/expiry denial, bounded independent outcomes')


if __name__=='__main__':
    asyncio.run(run())
