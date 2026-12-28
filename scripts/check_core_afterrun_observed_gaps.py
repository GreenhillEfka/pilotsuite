"""Pinned genuine isolated Core Recorder read of one observed presence signal."""
import argparse
import asyncio
from importlib.metadata import version
from pathlib import Path
import tempfile

from homeassistant import config_entries,loader,setup
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components.recorder import get_instance
from homeassistant.core import HomeAssistant
from homeassistant.helpers.recorder import async_initialize_recorder
from custom_components.pilotsuite_single_action.afterrun_return_gaps import recorded_return_gaps
from custom_components.pilotsuite_single_action.zone_recorder_window import read_significant_zone_window


async def run(expected_core):
    assert version('homeassistant')==expected_core
    with tempfile.TemporaryDirectory(prefix='ps-r2-observed-recorder-') as directory:
        Path(directory,'.storage').mkdir()
        hass=HomeAssistant(directory);loader.async_setup(hass);hass.config.skip_pip=True
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        async_initialize_recorder(hass)
        assert await setup.async_setup_component(hass,'recorder',{'recorder':{'commit_interval':0,'auto_purge':False,'auto_repack':False}})
        await hass.async_start();recorder=get_instance(hass)
        await asyncio.wait_for(recorder.async_recorder_ready.wait(),10)
        anchor='binary_sensor.fixture_presence';foreign='binary_sensor.foreign_presence'
        try:
            # The actual StateMachine preserves last_changed for attributes-only
            # updates; force_update creates a new last_changed even on the same
            # text. Test that Recorder returns both facts, not an inferred switch.
            # Stock Recorder excludes the restored attribute. Restored-present
            # rows are covered by the separate synthetic Recorder-return fixtures,
            # not by a claim that the actual database preserves this marker.
            samples=(('on','initial',False),('off','before-attributes',False),
                ('off','attributes-only',False),('on','closed',False),
                ('off','before-force',False),('off','forced-same',True),
                ('on','after-force',False),('off','before-unknown',False),
                ('unknown','unknown',False),('on','after-unknown',False),
                ('off','open-tail',False))
            for value,tag,force in samples:
                for entity in (anchor,foreign):
                    hass.states.async_set(entity,value,{'device_class':'presence','fixture_afterrun_sample':tag},
                        force_update=force)
                await hass.async_block_till_done();await asyncio.sleep(.025)
            await recorder.async_block_till_done()
            rows,start,end=await read_significant_zone_window(hass,{anchor},hours=2)
            assert set(rows)=={anchor},set(rows)
            recorded=rows[anchor]
            assert [(r.state,r.attributes.get('fixture_afterrun_sample')) for r in recorded]==[(v,t) for v,t,_ in samples]
            by_tag={r.attributes['fixture_afterrun_sample']:r for r in recorded}
            before,attrs=by_tag['before-attributes'],by_tag['attributes-only']
            assert before.state==attrs.state=='off' and before.last_changed==attrs.last_changed<attrs.last_updated
            assert before.last_updated<attrs.last_updated
            before,forced=by_tag['before-force'],by_tag['forced-same']
            assert before.state==forced.state=='off' and before.last_changed<forced.last_changed==forced.last_updated
            assert before.last_updated<forced.last_updated
            report=recorded_return_gaps(anchor,rows,start,end,baseline=10,grid=(5,30,1),candidate=11)
            # Exactly one closed continuous interval. Same-state changed
            # last_changed and unknown rows interrupt comparisons; the final
            # off is open. No synthesized historical seed.
            assert report is not None and report['observed']==1 and report['gaps']==2,report
            assert all(row['covered']==1 for row in report['variants']) and report['selected']['covered']==1
            assert not report['initial_sample'] and report['source']=='ha_recorder'
            assert 'score' not in report and 'timer' not in report
        finally:await hass.async_stop()
    print(f'PASS genuine Core {expected_core} one-anchor Recorder observed closed gap, attributes-only repeat, changed-last_changed/unknown/open exclusions; no timer, recommendation or commands')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--expected-core',choices=('2026.12.2','2026.12.3'),required=True)
    asyncio.run(asyncio.wait_for(run(parser.parse_args().expected_core),30))
