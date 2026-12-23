"""Genuine workspace config/subentry lifecycle, synthetic provider identity only.

No AI task platform, provider dependency, external request or user credentials.
"""
import asyncio
from importlib.metadata import version
from pathlib import Path
import shutil
import tempfile
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.components.frontend import async_panel_exists
from homeassistant.components.network import network
from test_native_workspace_install_core import DOMAIN,PANEL,ROOT,boot,enroll,no_adapters


async def run():
    runtime=version('homeassistant');assert runtime in ('2026.12.2','2026.12.3'),runtime
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-ai-binding-lifecycle-') as directory:
        shutil.copytree(ROOT/'custom_components'/DOMAIN,Path(directory)/'custom_components'/DOMAIN,
                        ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        hass=await boot(directory)
        try:
            await enroll(hass,'native_workspace')
            entry,=hass.config_entries.async_entries(DOMAIN);ident=entry.entry_id
            actor=await hass.auth.async_create_user('Fixture administrator',group_ids=[GROUP_ID_ADMIN]);actor_id=actor.id
        finally:await hass.async_stop()
        hass=await boot(directory)
        try:
            from custom_components.pilotsuite_single_action import native_ai_task_binding as binding
            from custom_components.pilotsuite_single_action.native_ai_task_catalog import CatalogueCandidate
            from custom_components.pilotsuite_single_action.native_ai_task_contract import ProviderIdentity
            actor=await hass.auth.async_get_user(actor_id);entry=hass.config_entries.async_get_entry(ident)
            assert binding.current_workspace(hass,hass.data[DOMAIN]) is entry
            candidate=CatalogueCandidate(ProviderIdentity('ai_task.fixture','registry-fixture','provider-entry','openai_conversation','a'*64,False),
                                         'Fixture',('generate_data',),'provider-subentry')
            candidates=(candidate,);choices={'generate_data':'ai_task.fixture','generate_image':None,'evaluate':None}
            assert binding.public_binding(entry,actor,candidates)['saved']==binding.empty_choices()
            preview=binding.preview_binding(entry,actor,candidates,choices);preview.pop('persistence_available')
            assert binding.save_binding(hass,entry,actor,candidates,choices,preview|{'confirmed':True})['status']=='configuration_updated'
            assert entry.data=={'kind':'native_workspace'} and not entry.options and len(entry.subentries)==1
            assert async_panel_exists(hass,PANEL) and hass.data[DOMAIN]._serving()
        finally:await hass.async_stop()
        hass=await boot(directory)
        try:
            actor=await hass.auth.async_get_user(actor_id);entry=hass.config_entries.async_get_entry(ident)
            assert binding.current_workspace(hass,hass.data[DOMAIN]) is entry
            assert binding.public_binding(entry,actor,candidates)['saved']==choices
            cleared=binding.empty_choices();preview=binding.preview_binding(entry,actor,candidates,cleared);preview.pop('persistence_available')
            assert binding.save_binding(hass,entry,actor,candidates,cleared,preview|{'confirmed':True})['saved']==cleared
            assert entry.data=={'kind':'native_workspace'} and not entry.options and len(entry.subentries)==1
            assert async_panel_exists(hass,PANEL) and hass.data[DOMAIN]._serving()
        finally:await hass.async_stop()
    print(f'PASS genuine Core {runtime} metadata-only workspace subentry lifecycle/restart; no provider calls')


if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),90))
