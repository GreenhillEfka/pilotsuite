"""Exercise native PilotSuite enrollment through real Core config entries."""
import asyncio
import argparse
from pathlib import Path
import shutil
import socket
import sys
import tempfile
import zipfile

from homeassistant import loader
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.components.frontend import async_panel_exists
from homeassistant.components.network import network
from homeassistant.config_entries import SOURCE_USER
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from build_native_marketplace_zip import PREFIX, member_name


DOMAIN = "pilotsuite_single_action"
PANEL = "pilotsuite-zone"
ROOT = Path(__file__).resolve().parents[1]


async def no_adapters():
    return []


async def boot(directory, *, yaml_owned=False, fixture_scene=False, fixture_scripts=None, port=None, media_dirs=None, fixture_automations=None, fixture_media_players=None):
    hass = HomeAssistant(directory)
    loader.async_setup(hass)
    if port is None:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
    config = {"homeassistant": {"name": "Disposable PilotSuite", "latitude": 0, "longitude": 0,
                                "elevation": 0, "time_zone": "UTC", "unit_system": "metric"},
              "http": {"server_host": "127.0.0.1", "server_port": port},
              "api": {}, "websocket_api": {}, "frontend": {}, "config": {}}
    if media_dirs is not None:
        config["homeassistant"]["media_dirs"] = media_dirs
    if yaml_owned:
        config[DOMAIN] = {"native_zones": True, "native_sidebar": False}
    if fixture_scripts is not None:
        config["script"] = fixture_scripts
    if fixture_automations is not None:
        config["automation"] = fixture_automations
    if fixture_media_players is not None:
        config["media_player"] = fixture_media_players
    if fixture_scene:
        config["scene"] = [{"id": "legacy_pilotsuite_scene", "name": "Legacy PilotSuite Scene",
                            "entities": {"light.existing": "off"}}]
    try:
        assert await async_from_config_dict(config, hass) is hass
        await hass.async_start()
        await hass.async_block_till_done()
    except BaseException:
        await hass.async_stop()
        raise
    return hass


async def choose_workspace(hass, choice="native_workspace"):
    flow = hass.config_entries.flow
    first = await flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    assert first["type"] is FlowResultType.MENU, first["type"]
    return await flow.async_configure(first["flow_id"], {"next_step_id": choice})


async def enroll(hass, choice):
    prompt = await choose_workspace(hass, choice)
    assert prompt["type"] is FlowResultType.FORM
    result = await hass.config_entries.flow.async_configure(prompt["flow_id"], {"confirm": True})
    assert result["type"] is FlowResultType.CREATE_ENTRY, result["type"]
    await hass.async_block_till_done()


def assert_disposable_modules(component_path, *module_names):
    """Opt-in artifact provenance check, not a blanket same-source boot assertion."""
    expected = component_path.resolve()
    for suffix in module_names:
        name = f"custom_components.{DOMAIN}{suffix}"
        module = sys.modules.get(name)
        location = getattr(module, "__file__", None)
        assert location and Path(location).resolve().is_relative_to(expected), (
            "Core imported a non-disposable package module", name, location)


async def main(existing, scenes_first, asset):
    network.async_load_adapters = no_adapters
    with tempfile.TemporaryDirectory(prefix="pilotsuite-single-install-") as temp:
        component_path = Path(temp) / "custom_components" / DOMAIN
        if asset is None:
            shutil.copytree(ROOT / "custom_components" / DOMAIN, component_path,
                            ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
        else:
            with zipfile.ZipFile(asset) as archive:
                for entry in archive.infolist():
                    name = member_name(PREFIX + entry.filename)
                    target = component_path / name
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with archive.open(entry) as source, target.open("xb") as output:
                        shutil.copyfileobj(source, output)
                actual = sorted(path.relative_to(component_path).as_posix() for path in component_path.rglob("*") if path.is_file())
                assert actual == sorted(archive.namelist())
                assert all((component_path / name).read_bytes() == archive.read(name) for name in actual)
        hass = await boot(temp, yaml_owned=existing)
        try:
            if scenes_first:
                await enroll(hass, "managed_scenes")
                from custom_components.pilotsuite_single_action.managed_scene_store import ManagedSceneStore

                if asset is not None:
                    assert_disposable_modules(component_path, "", ".config_flow", ".managed_scene_store")
                scene_store = ManagedSceneStore(Path(hass.config.path(".storage")))
                original_scene = await hass.async_add_executor_job(
                    scene_store.add, "binary_sensor.fixture_zone", "Existing managed scene",
                    {"light.existing": {"state": "off"}}, {"light.existing": "existing-registry-id"})
                [scene_entry] = hass.config_entries.async_entries(DOMAIN)
            step = await choose_workspace(hass)
            if asset is not None:
                assert_disposable_modules(component_path, "", ".config_flow")
            if existing:
                assert step["type"] is FlowResultType.ABORT and step["reason"] == "workspace_owned_by_yaml"
                assert not hass.config_entries.async_entries(DOMAIN)
                print("PilotSuite: existing YAML ownership preserved")
                return
            assert step["type"] is FlowResultType.FORM
            assert not async_panel_exists(hass, PANEL)
            result = await hass.config_entries.flow.async_configure(step["flow_id"], {"confirm": True})
            assert result["type"] is FlowResultType.CREATE_ENTRY, result["type"]
            await hass.async_block_till_done()
            if asset is not None:
                assert_disposable_modules(component_path, "", ".native")
            assert async_panel_exists(hass, PANEL) is not scenes_first, hass.config_entries.async_entries(DOMAIN)
            assert async_panel_exists(hass, "pilotsuite-dokumentation") is not scenes_first
            assert async_panel_exists(hass, "pilotsuite-swagger") is not scenes_first
            if not scenes_first:
                from homeassistant.components.frontend import DATA_PANELS

                assert hass.data[DATA_PANELS]["pilotsuite-swagger"].config["pilotsuite_native_light_http"] is False
            entries = hass.config_entries.async_entries(DOMAIN)
            assert len(entries) == (2 if scenes_first else 1)
            active = next(entry for entry in entries if entry.data == {"kind": "native_workspace"})
            ident = active.entry_id
        finally:
            await hass.async_stop()
        hass = await boot(temp)
        try:
            assert async_panel_exists(hass, PANEL)
            if asset is not None:
                assert_disposable_modules(component_path, "", ".native")
            assert hass.config_entries.async_get_entry(ident) is not None and hass.data[DOMAIN]._serving()
            # Exact checkout only; older historical ZIPs deliberately need
            # not contain newly proven private read routes.
            if asset is None:
                from homeassistant.const import __version__ as core_version
                handlers=hass.data['websocket_api']
                assert (DOMAIN+'/timeline_run_receipt' in handlers)==(core_version in ('2026.12.2','2026.12.3'))
            await hass.config_entries.async_remove(ident)
            assert not hass.data[DOMAIN]._serving(), "revoked workspace must no longer serve requests"
            assert not async_panel_exists(hass, PANEL)
            if scenes_first:
                assert hass.config_entries.async_get_entry(scene_entry.entry_id).data == {"kind": "managed_scenes"}
                assert await hass.async_add_executor_job(scene_store.list) == (original_scene,)
        finally:
            await hass.async_stop()
    print("PilotSuite: native setup, restart and removal preserved the existing scene"
          if scenes_first else "PilotSuite: clean native setup/restart/removal passed")


if __name__ == "__main__":
    options = argparse.ArgumentParser(description=__doc__)
    options.add_argument("--asset", type=Path)
    mode = options.add_mutually_exclusive_group()
    mode.add_argument("--legacy-yaml", action="store_true")
    mode.add_argument("--existing-scenes", action="store_true")
    args = options.parse_args()
    asyncio.run(main(existing=args.legacy_yaml, scenes_first=args.existing_scenes, asset=args.asset))
