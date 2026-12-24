"""Actual pinned Core bus + real isolated SQLite Recorder finite cohort.

No service calls, real household, fabricated Recorder data, or persisted
learning results. Production adapter remains unregistered after this fixture.
"""
import argparse
import asyncio
from datetime import datetime, timedelta, timezone
from importlib.metadata import version
from pathlib import Path
from types import SimpleNamespace
import tempfile
from unittest.mock import patch

from homeassistant import config_entries, loader, setup
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components.recorder import get_instance
from homeassistant.core import Context, HomeAssistant
from homeassistant.helpers.recorder import async_initialize_recorder
from homeassistant.helpers.storage import Store

from custom_components.pilotsuite_single_action.arrival_observation import Episode, Scope
from custom_components.pilotsuite_single_action.manual_light_witnesses import ManualLightWitnesses
from custom_components.pilotsuite_single_action.finite_learning_sessions import FiniteLearningSessions
from custom_components.pilotsuite_single_action.native_reconciled_arrivals import start_reconciled_arrivals
from custom_components.pilotsuite_single_action import native_reconciled_arrivals as source_module
from custom_components.pilotsuite_single_action.arrival_recorder_reconciliation import (
    reconciled_arrival_window, reconciled_anchor_duration,
)
from presence_reconciled_cut import project_reconciled_fixture_cut


async def run(expected_core):
    assert version("homeassistant")==expected_core
    with tempfile.TemporaryDirectory(prefix="ps-arrival-core-recorder-") as directory:
        Path(directory,".storage").mkdir()
        hass=HomeAssistant(directory)
        loader.async_setup(hass)
        hass.config.skip_pip=True
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        async_initialize_recorder(hass)
        excluded="light.excluded"
        assert await setup.async_setup_component(hass,"recorder",{
            "recorder":{"exclude":{"entities":[excluded]},"commit_interval":0,
                        "auto_purge":False,"auto_repack":False}
        })
        await hass.async_start()
        recorder=get_instance(hass)
        await asyncio.wait_for(recorder.async_recorder_ready.wait(),10)
        anchor,light="binary_sensor.lab","light.desk"
        scope=Scope("actor","session","revision",anchor,(light,))
        witness=ManualLightWitnesses()
        allowed=True
        async def change(key,value,receipt=False):
            context=Context(user_id=scope.actor)
            if receipt:
                witness.record_submitted(actor=scope.actor,zone=anchor,entity=key,context=context,
                                         started=datetime.now(timezone.utc))
            hass.states.async_set(key,value,context=context)
            await hass.async_block_till_done()
        try:
            for key in (anchor,light,excluded):await change(key,"off")
            await recorder.async_block_till_done()
            kwargs={"still_authorized":lambda candidate:allowed and candidate==scope,
                    "witnesses":witness,"seconds":5,"outcome_seconds":1}
            assert start_reconciled_arrivals(hass,scope,opted_in=False,**kwargs) is None
            missing=Scope("actor","session","revision",anchor,(excluded,))
            assert start_reconciled_arrivals(hass,missing,opted_in=True,
                **{**kwargs,"still_authorized":lambda candidate:candidate==missing}) is None
            cohort=start_reconciled_arrivals(hass,scope,opted_in=True,**kwargs)
            assert cohort is not None
            finish,cancel=cohort
            try:
                assert await finish() is None  # too early, does not consume
                await asyncio.sleep(.1)
                await change(anchor,"on");first_on=hass.states.get(anchor).last_updated
                await change(light,"on",receipt=True)
                await asyncio.sleep(1.2)
                await change(anchor,"off");first_off=hass.states.get(anchor).last_updated
                await change(light,"off")
                await change(anchor,"on");second_on=hass.states.get(anchor).last_updated
                await asyncio.sleep(1.2)
                await change(anchor,"off");second_off=hass.states.get(anchor).last_updated
                await asyncio.sleep(2.6)
                # Test-only capture at the existing source's real, current
                # independently compared Recorder+bus seam. Preserve the
                # production boolean and return type; no new query or Store.
                facts=[];civil=[]
                def checked(*args):
                    covered=reconciled_arrival_window(*args)
                    facts.append(reconciled_anchor_duration(*args,anchor=anchor))
                    civil.append(project_reconciled_fixture_cut(*args,scope=scope,opted_in=True,
                        lease=kwargs["still_authorized"],compare_duration=reconciled_anchor_duration,
                        timezone_name="Europe/Berlin"))
                    return covered
                with patch.object(source_module,"reconciled_arrival_window",side_effect=checked):
                    result=await finish()
                assert result==(Episode((light,)),Episode(())),result
                expected_on=((first_off-first_on)+(second_off-second_on))//timedelta(microseconds=1)
                assert len(facts)==1 and facts[0] is not None,facts
                assert facts[0].start_utc==cohort.start and facts[0].end_utc==cohort.end
                assert facts[0].known_microseconds==5_000_000 and facts[0].on_microseconds==expected_on,facts
                assert 0<expected_on<5_000_000
                assert len(civil)==1 and civil[0] is not None,civil
                assert sum(row["present_microseconds"] for row in civil[0]["hours"])==expected_on
                assert sum(row["absent_microseconds"] for row in civil[0]["hours"])==5_000_000-expected_on
                assert sum(row["unknown_microseconds"] for row in civil[0]["hours"])==0
                assert all(key not in repr(civil) for key in (anchor,scope.actor,scope.session,scope.revision))
                print("Private civil-hour projection: same genuine five-second cut, exact present/absent microseconds; no sampled or broader coverage")

                print(f"Private finite anchor duration: known=5s, exact ON={expected_on}us, no weekly/time coverage claim")
                assert await finish() is None
            finally:
                cancel()
            cohort=start_reconciled_arrivals(hass,scope,opted_in=True,**kwargs)
            assert cohort is not None
            finish,cancel=cohort
            try:
                await change(anchor,"on")
                allowed=False
                await change(light,"on",receipt=True)
                assert await finish() is None
            finally:
                cancel()
            assert hass.states.get(light).state=="on"  # only synthetic fixture state
            # Explicit finite-learning enrollment using genuine Core Store and
            # the same real paired recorder source. The UI/native route gate
            # stays closed in the product; this fixture invokes the manager.
            allowed=True
            await change(anchor,"off");await change(light,"off");await recorder.async_block_till_done()
            connection=SimpleNamespace(subscriptions={})
            completion=[]
            async def resolve(conn,zone):return scope if conn is connection and zone==anchor and allowed else None
            def lease(conn,wanted):return conn is connection and wanted==scope and allowed
            def schedule(delay,finish):
                assert delay==5.25
                completion.append(finish)
                return lambda:None
            storage=Store(hass,1,"fixture.finite_learning",private=True,atomic_writes=True)
            manager=FiniteLearningSessions(store=storage,resolve=resolve,allowed=lease,schedule=schedule,seconds=5,
                start_observer=lambda wanted,guard:start_reconciled_arrivals(hass,wanted,opted_in=True,
                    still_authorized=guard,witnesses=witness,seconds=5,outcome_seconds=1))
            try:
                assert await manager.command(connection,anchor,"start",scope.revision) is None
                assert (await manager.command(connection,anchor,"enroll",scope.revision,True))["status"]=="enrolled"
                assert (await manager.command(connection,anchor,"start",scope.revision))["status"]=="observing"
                await asyncio.sleep(.1);await change(anchor,"on");await change(light,"on",receipt=True)
                await asyncio.sleep(1.2);await change(anchor,"off");await change(light,"off")
                await change(anchor,"on");await asyncio.sleep(1.2);await change(anchor,"off");await asyncio.sleep(2.6)
                await completion[0]()
                report=await manager.command(connection,anchor,"status")
                assert report["summary"]["windows"]==1 and report["summary"]["episodes"]==2,report
                assert report["summary"]["per_light"]==[{"entity":light,"attested_manual_arrivals":1}]
                review=report["summary"]["review"]
                assert review["status"]=="unresolved_rule_scope"
                assert review["lights"][0]["qualified_observations"]==2
                assert review["lights"][0]["no_action"]==1 and not review["lights"][0]["recommend"]
                raw=await Store(hass,1,"fixture.finite_learning",private=True,read_only=True).async_load()
                assert raw and len(raw["profiles"])==1 and "session" not in repr(raw)
                assert [row["episodes"] for row in raw["profiles"].values()]==[2]
                # Reload exact derived state; revoke prevents a new collection.
                reloaded=FiniteLearningSessions(store=Store(hass,1,"fixture.finite_learning",private=True,atomic_writes=True),
                    resolve=resolve,allowed=lease,schedule=schedule,seconds=5,start_observer=lambda *_:None)
                assert (await reloaded.command(connection,anchor,"status"))["summary"]==report["summary"]
                assert (await reloaded.command(connection,anchor,"revoke",scope.revision,True))["status"]=="available"
                assert await reloaded.command(connection,anchor,"start",scope.revision) is None
            finally:
                manager.cancel()
        finally:
            await hass.async_stop()
    print(f"Core {expected_core}: paired real Recorder and exact Core stream, complete positive/negative fixture, no opt-in/exclusion/revocation fail closed")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expected-core",choices=("2026.12.2","2026.12.3"),required=True)
    args=parser.parse_args()
    asyncio.run(asyncio.wait_for(run(args.expected_core),45))
