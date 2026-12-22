"""Exercise code-only upgrade and rollback with synthetic existing HA data."""
import argparse
import asyncio
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile

from homeassistant.components.frontend import async_panel_exists
from homeassistant.components.network import network
from homeassistant.config_entries import SOURCE_USER
from homeassistant.data_entry_flow import FlowResultType

from build_native_marketplace_zip import DOMAIN, PREFIX, git, member_name
from test_native_workspace_install_core import PANEL, boot, no_adapters


OLD = {"0.1.7": "afd13e578dc63600dfbb924596389b6280af3c49", "0.1.9": "af694b0741176de8ff9b4563b5fd2bb0f2b36639"}
SCENE_UID = "pilotsuite_" + "1" * 32


async def phase(config, seed, version, scenes_managed):
    network.async_load_adapters = no_adapters
    hass = await boot(str(config), yaml_owned=True, fixture_scene=True)
    try:
        assert json.loads((config / PREFIX / "manifest.json").read_text())["version"] == version
        assert async_panel_exists(hass, PANEL), "existing native YAML must still register its panel"
        assert hass.states.get("scene.legacy_pilotsuite_scene") is not None, "HA scene must remain visible"
        if not scenes_managed:
            assert not hass.config_entries.async_entries(DOMAIN), "do not enroll anything when upgrading YAML"
            print(f"PilotSuite {version}: existing YAML panel and legacy scene verified", flush=True)
            return
        from custom_components.pilotsuite_single_action.managed_scene_store import ManagedSceneStore

        store = ManagedSceneStore(config / ".storage")
        saved = config / "expected-fixture.json"
        if seed:
            flow = hass.config_entries.flow
            prompt = await flow.async_init(DOMAIN, context={"source": SOURCE_USER})
            if prompt["type"] is FlowResultType.MENU:
                prompt = await flow.async_configure(prompt["flow_id"], {"next_step_id": "managed_scenes"})
            result = await flow.async_configure(prompt["flow_id"], {"confirm": True})
            assert result["type"] is FlowResultType.CREATE_ENTRY, result["type"]
            await hass.async_block_till_done()
            existing = await hass.async_add_executor_job(lambda: store.add(
                "binary_sensor.fixture_zone", "Existing managed scene", {"light.existing": {"state": "off"}},
                {"light.existing": "existing-registry-id"}, uid=SCENE_UID))
            [entry] = hass.config_entries.async_entries(DOMAIN)
            saved.write_text(json.dumps({"entry_id": entry.entry_id, "scene": existing.__dict__}))
        else:
            previous = json.loads(saved.read_text())
            [entry] = hass.config_entries.async_entries(DOMAIN)
            [existing] = await hass.async_add_executor_job(store.list)
            assert entry.entry_id == previous["entry_id"] and entry.data == {"kind": "managed_scenes"}
            assert existing.__dict__ == previous["scene"]
        print(f"PilotSuite {version}: existing config flow identity and saved scene verified", flush=True)
    finally:
        await hass.async_stop()


def copy_old(path, version):
    with tarfile.open(fileobj=io.BytesIO(git("archive", "--format=tar", OLD[version], PREFIX))) as contents:
        for item in contents:
            if item.isfile():
                dest = path / member_name(item.name)
                dest.parent.mkdir(parents=True, exist_ok=True)
                with contents.extractfile(item) as source, dest.open("xb") as output:
                    shutil.copyfileobj(source, output)


def copy_new(path, asset):
    with zipfile.ZipFile(asset) as archive:
        for item in archive.infolist():
            dest = path / member_name(PREFIX + item.filename)
            dest.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(item) as source, dest.open("xb") as output:
                shutil.copyfileobj(source, output)


def run(asset, previous_version):
    with tempfile.TemporaryDirectory(prefix="pilotsuite-marketplace-upgrade-") as temp:
        root = Path(temp)
        config = root / "config"
        component = config / PREFIX
        copy_old(component, previous_version)
        assert (component / "manifest.json").is_file()
        baseline = ("pilotsuite_single_action:\n  native_zones: true\n  native_sidebar: false\n").encode()
        (config / "configuration.yaml").write_bytes(baseline)
        old_component = root / "previous-code"
        with zipfile.ZipFile(asset) as archive:
            new_version = json.loads(archive.read("manifest.json"))["version"]
        if new_version in OLD:
            raise ValueError("the asset must be the new native version")

        def verify(version, *, seed=False):
            subprocess.run([sys.executable, __file__, "--config", str(config), "--version", version,
                            "--previous", previous_version]
                           + (["--seed"] if seed else []), check=True, timeout=100)
            assert (config / "configuration.yaml").read_bytes() == baseline

        verify(previous_version, seed=True)
        component.rename(old_component)
        copy_new(component, asset)
        verify(new_version)
        component.rename(root / "tested-new-code")
        old_component.rename(component)
        verify(previous_version)
    print("Code-only ZIP upgrade and rollback passed without replacing existing HA configuration or scene data")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--asset", type=Path)
    parser.add_argument("--config", type=Path)
    parser.add_argument("--version")
    parser.add_argument("--previous", choices=sorted(OLD), default="0.1.7")
    parser.add_argument("--seed", action="store_true")
    args = parser.parse_args()
    if args.config is not None:
        asyncio.run(phase(args.config, args.seed, args.version, scenes_managed=args.previous == "0.1.9"))
    elif args.asset is not None:
        run(args.asset, args.previous)
    else:
        parser.error("--asset is required")
