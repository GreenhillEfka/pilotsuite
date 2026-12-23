"""Disposable, genuine Core cached instance identity contract on exact patch versions.

The .3 product gate remains closed until this fixture passes in genuine Core.
Only the fixture calls Core's normal UUID initializer; the product must never do so.
"""
import asyncio
from importlib.metadata import version
import re
import tempfile
from pathlib import Path
from unittest.mock import patch

from homeassistant import config_entries, loader
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_READ_ONLY
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr
from homeassistant.helpers import instance_id, storage
from custom_components.pilotsuite_single_action import native


async def run():
    runtime=version('homeassistant')
    assert runtime in ('2026.12.2','2026.12.3'),runtime
    assert native.CORE_VERSION==runtime
    assert instance_id.DATA_KEY=='core.uuid'
    with tempfile.TemporaryDirectory(prefix='ps-visual-instance-') as directory:
        hass=HomeAssistant(directory)
        Path(directory,'.storage').mkdir(exist_ok=True)
        loader.async_setup(hass)
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        try:
            admin=await hass.auth.async_create_user('Fixture administrator',group_ids=[GROUP_ID_ADMIN])
            other=await hass.auth.async_create_user('Fixture second administrator',group_ids=[GROUP_ID_ADMIN])
            reader=await hass.auth.async_create_user('Fixture reader',group_ids=[GROUP_ID_READ_ONLY])
            labels=lr.async_get(hass)
            marker=labels.async_create('Habitus Zone').label_id
            tag=labels.async_create('Fixture visual').label_id
            area=ar.async_get(hass).async_create('Fixture visual',labels={tag})
            registry=er.async_get(hass)
            row=registry.async_get_or_create('binary_sensor','fixture','visual_anchor')
            registry.async_update_entity(row.entity_id,area_id=area.id,labels={marker,tag})
            hass.states.async_set(row.entity_id,'off',{'device_class':'occupancy'})
            overview=native.workspace_listing(hass,registry,admin,None)
            selected=native.workspace_listing(hass,registry,admin,row.entity_id)
            assert overview['zones'][0]['visual_id']==selected['visual_id']=='registry:'+row.id
            # Only in disposable setup: reset completed cache if boot initialized it.
            previous=hass.data.pop(instance_id.DATA_KEY,None)
            assert previous is None or type(previous) is str
            assert native.visual_instance_metadata(hass,admin,selected)=={}
            assert instance_id.DATA_KEY not in hass.data
            original=storage.async_migrator
            entering,release=asyncio.Event(),asyncio.Event()
            async def delay(*args,**kwargs):
                entering.set();await release.wait()
                return await original(*args,**kwargs)
            with patch.object(storage,'async_migrator',side_effect=delay):
                task=asyncio.create_task(instance_id.async_get(hass))
                try:
                    await asyncio.wait_for(entering.wait(),5)
                    pending=hass.data[instance_id.DATA_KEY]
                    assert isinstance(pending,asyncio.Future) and not pending.done()
                    assert native.visual_instance_metadata(hass,admin,selected)=={}
                    assert hass.data[instance_id.DATA_KEY] is pending and not pending.done()
                finally:
                    release.set()
                uid=await asyncio.wait_for(task,10)
            assert type(uid) is str and re.fullmatch(r'[0-9a-f]{32}',uid)
            assert hass.data[instance_id.DATA_KEY] is uid
            assert await instance_id.async_get(hass)==uid
            before=dict(hass.data)
            # This tests the real unmodified product gate, not a forged version.
            first=native.visual_instance_metadata(hass,admin,selected)
            if runtime=='2026.12.2':
                assert re.fullmatch(r'[0-9a-f]{64}',first['visual_instance_id'])
                assert first==native.visual_instance_metadata(hass,admin,overview)
                assert first!=native.visual_instance_metadata(hass,other,selected)
                assert uid not in str(first) and admin.id not in str(first)
            else:
                assert first=={},'The .3 production gate must remain neutral in this stage'
            assert native.visual_instance_metadata(hass,reader,selected)=={}
            assert native.visual_instance_metadata(hass,admin,{})=={}
            assert dict(hass.data)==before
        finally:
            await hass.async_stop()
    print(f'PASS genuine Core {runtime}: exact cached identity, pending Future replaced by string, real registry ID and actor, read-only gate')


if __name__=='__main__':
    asyncio.run(asyncio.wait_for(run(),60))
