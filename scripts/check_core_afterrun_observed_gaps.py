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
            for value in ('on','off','on','off','unknown','on','off'):
                for entity in (anchor,foreign):hass.states.async_set(entity,value,{'device_class':'presence'})
                await hass.async_block_till_done();await asyncio.sleep(.025)
            await recorder.async_block_till_done()
            rows,start,end=await read_significant_zone_window(hass,{anchor},hours=2)
            assert set(rows)=={anchor},set(rows)
            report=recorded_return_gaps(anchor,rows,start,end,baseline=10,grid=(5,30,1),candidate=11)
            # One closed on→off→on interval; unknown interrupts the second,
            # and the last off is open. No synthesized historical seed.
            assert report is not None and report['observed']==1 and report['gaps']>=1,report
            assert all(row['covered']==1 for row in report['variants']) and report['selected']['covered']==1
            assert not report['initial_sample'] and report['source']=='ha_recorder'
            assert 'score' not in report and 'timer' not in report
        finally:await hass.async_stop()
    print(f'PASS genuine Core {expected_core} one-anchor Recorder observed closed gap and unknown exclusion; no timer, recommendation or commands')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--expected-core',choices=('2026.12.2','2026.12.3'),required=True)
    asyncio.run(asyncio.wait_for(run(parser.parse_args().expected_core),30))
