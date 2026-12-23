"""Staged genuine disposable Core .2/.3 private Store/registry proof.

No product handler is registered and the production gate must remain closed.
Only the fixture initializes Core's normal instance UUID and its own test
registry/Store in a temporary directory.
"""
import asyncio
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path
import tempfile

from homeassistant import config_entries, loader
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr, instance_id
from custom_components.pilotsuite_single_action import native
from custom_components.pilotsuite_single_action.shared_anatomy_slots import (
    KEY, RosterProof, _private_store_coordinator, create_native_shared_anatomy_store,
)


async def run():
    runtime=version('homeassistant')
    assert runtime in ('2026.12.2','2026.12.3')
    assert native.CORE_VERSION==runtime
    with tempfile.TemporaryDirectory(prefix='ps-shared-anatomy-') as directory:
        hass=HomeAssistant(directory)
        Path(directory,'.storage').mkdir(exist_ok=True)
        loader.async_setup(hass)
        hass.config_entries=config_entries.ConfigEntries(hass,{})
        assert await async_load_base_functionality(hass)
        hass.auth=await auth_manager_from_config(hass,[],[])
        try:
            admin=await hass.auth.async_create_user('Fixture administrator',group_ids=[GROUP_ID_ADMIN])
            other=await hass.auth.async_create_user('Fixture second administrator',group_ids=[GROUP_ID_ADMIN])
            labels=lr.async_get(hass)
            marker=labels.async_create('Habitus Zone').label_id
            registry=er.async_get(hass)
            areas=ar.async_get(hass)
            def zone(name):
                tag=labels.async_create('Fixture shared '+name).label_id
                area=areas.async_create('Fixture shared '+name,labels={tag})
                entry=registry.async_get_or_create('binary_sensor','fixture','shared_'+name)
                registry.async_update_entity(entry.entity_id,area_id=area.id,labels={marker,tag})
                hass.states.async_set(entry.entity_id,'off',{'device_class':'occupancy'})
                return entry.entity_id, 'registry:'+entry.id
            anchor_a,visual_a=zone('alpha')
            anchor_b,visual_b=zone('beta')
            assert create_native_shared_anatomy_store(hass,runtime) is None
            # Fixture only. Product still uses merely the preloaded identity
            # cache on its separately reviewed version and never initializes it.
            uid=await instance_id.async_get(hass)
            instance=sha256(('pilotsuite.brain-anatomy.shared.v1\0'+uid).encode()).hexdigest()
            def actor_scope(user):
                return sha256(('pilotsuite.brain-anatomy.instance.v1\0'+uid+'\0'+user.id).encode()).hexdigest()
            selected=native.workspace_listing(hass,registry,admin,anchor_a)
            metadata=native.visual_instance_metadata(hass,admin,selected)
            if runtime=='2026.12.2':
                assert metadata['visual_instance_id']==actor_scope(admin)
            else:
                assert metadata=={}, 'the .3 identity gate is not opened by this fixture'
            async def proof(user=admin):
                rows=native.workspace_listing(hass,registry,user,None)['zones']
                ids=tuple(row['visual_id'] for row in rows)
                return RosterProof(instance,actor_scope(user),ids,True)
            async def second():
                return await proof(other)
            coordinator=_private_store_coordinator(hass)
            assert (await coordinator.read(authorize=proof))['revision']=='missing'
            assert not Path(directory,'.storage',KEY).exists()
            # Competing browser requests against the same expected revision
            # create exactly one assignment, the loser gets a conflict.
            first,conflict=await asyncio.gather(
                coordinator.reconcile(expected_revision='missing',authorize=proof,explicitly_requested=True),
                coordinator.reconcile(expected_revision='missing',authorize=second,explicitly_requested=True))
            assert sorted([first['status'],conflict['status']])==['conflict','ready']
            persisted=await coordinator.read(authorize=proof)
            assert set(row[0] for row in persisted['record']['assignments'])=={visual_a,visual_b}
            assert uid not in Path(directory,'.storage',KEY).read_text()
            assert admin.id not in Path(directory,'.storage',KEY).read_text()
            assert other.id not in Path(directory,'.storage',KEY).read_text()
            assert not (Path(directory,'.storage',KEY).stat().st_mode & 0o077), 'private Store file mode'

            # A fresh coordinator reads the actual private atomic Store, not
            # a local Browser record or actor-specific duplicate.
            restored=_private_store_coordinator(hass)
            again=await restored.read(authorize=second)
            assert again['record']==persisted['record'] and again['revision']==persisted['revision']
            assert again['scope']!=persisted['scope']
            # Rename keeps registry ID. Adding a third zone cannot reassign
            # either previously reserved slot even if its ID sorts earlier.
            registry.async_update_entity(anchor_a,new_entity_id='binary_sensor.fixture_shared_renamed')
            renamed='binary_sensor.fixture_shared_renamed'
            hass.states.async_remove(anchor_a)
            hass.states.async_set(renamed,'off',{'device_class':'occupancy'})
            assert native.workspace_listing(hass,registry,admin,renamed)['visual_id']==visual_a
            anchor_c,visual_c=zone('gamma')
            changed=await restored.reconcile(expected_revision=persisted['revision'],authorize=proof,explicitly_requested=True)
            assert changed['status']=='ready'
            assignments=dict(changed['record']['assignments'])
            assert all(assignments[key]==slot for key,slot in persisted['record']['assignments'])
            assert assignments[visual_c]==2
            # Partial visible scope reads only the visible known ID, not
            # tombstones or another zone's identity.
            async def partial():
                return RosterProof(instance,actor_scope(admin),(visual_a,),False)
            projected=await restored.read(authorize=partial)
            assert projected['record']['assignments']==[[visual_a,assignments[visual_a]]]
            assert (await restored.reconcile(expected_revision=changed['revision'],authorize=partial,
                                             explicitly_requested=True))['status']=='incomplete'
            assert (await restored.read(authorize=proof))==changed
            # Real Store with revoked callback between two actual roster
            # reads must not write or return a late shared projection.
            before_bytes=Path(directory,'.storage',KEY).read_bytes()
            checks=0
            async def revoked():
                nonlocal checks
                checks+=1
                return await proof() if checks==1 else None
            assert await restored.reconcile(expected_revision=changed['revision'],authorize=revoked,explicitly_requested=True) is None
            assert Path(directory,'.storage',KEY).read_bytes()==before_bytes

            assert set(row['anchor'] for row in native.workspace_listing(hass,registry,admin,None)['zones'])=={renamed,anchor_b,anchor_c}
            assert create_native_shared_anatomy_store(hass,runtime) is None
        finally:
            await hass.async_stop()
    print(f'PASS genuine Core {runtime}: private atomic shared presentation Store, CAS, actor projection, rename/append, reload; product gate remains closed')


if __name__=='__main__':
    asyncio.run(asyncio.wait_for(run(),60))
