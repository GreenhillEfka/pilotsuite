"""Exercise code-only upgrade and rollback with synthetic existing HA data."""
import argparse
import asyncio
import io
import json
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from types import SimpleNamespace

from homeassistant.components.marketplace.exceptions import MarketplaceError
from test_native_marketplace_probe import resolve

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
        import custom_components.pilotsuite_single_action as loaded_component
        assert Path(loaded_component.__file__).resolve().parent == (config / PREFIX).resolve(), (
            "Core imported a non-disposable integration", loaded_component.__file__)
        assert async_panel_exists(hass, PANEL), "existing native YAML must still register its panel"
        assert hass.states.get("scene.legacy_pilotsuite_scene") is not None, "HA scene must remain visible"
        if not scenes_managed:
            assert not hass.config_entries.async_entries(DOMAIN), "do not enroll anything when upgrading YAML"
            print(f"PilotSuite {version}: existing YAML panel and legacy scene verified", flush=True)
            return
        from custom_components.pilotsuite_single_action import managed_scene_store
        from custom_components.pilotsuite_single_action.managed_scene_store import ManagedSceneStore
        assert Path(managed_scene_store.__file__).resolve().parent == (config / PREFIX).resolve(), (
            "Core imported a non-disposable scene store", managed_scene_store.__file__)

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
            # 0.1.9 persisted schema v1 and had no public revision. The new
            # read-only view adds exactly revision=1 without rewriting the DB;
            # an old-code rollback must still produce the exact legacy record.
            expected_scene = previous["scene"]
            if version != "0.1.9":
                assert "revision" not in expected_scene
                expected_scene = {**expected_scene, "revision": 1}
            assert existing.__dict__ == expected_scene
        with sqlite3.connect(store.path) as con:
            assert con.execute("PRAGMA user_version").fetchone() == (1,)
            assert [row[1] for row in con.execute("PRAGMA table_info(scene)")] == ["uid", "zone", "name", "targets"]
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


def tree_bytes(path):
    return {f.relative_to(path).as_posix(): f.read_bytes()
            for f in path.rglob("*") if f.is_file() and "__pycache__" not in f.parts}


async def copy_new(config, asset, version, *, invalid=False):
    payload = asset.read_bytes()
    if invalid:
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            archive.writestr("manifest.json", json.dumps({"domain": "wrong_domain", "name": "Invalid"}))
        payload = buffer.getvalue()

    async def download(url):
        assert str(url) == f"GreenhillEfka/pilotsuite/releases/download/{version}/{asset.name}"
        return payload

    async def save(path, data):
        assert data == payload
        with Path(path).open("xb") as output:
            output.write(data)
        return True

    manager = SimpleNamespace(core=SimpleNamespace(config_path=str(config)),
        configuration=SimpleNamespace(plugin_path="www/community", theme_path="themes"),
        repositories=SimpleNamespace(list_installed=[]),
        hass=SimpleNamespace(async_add_executor_job=lambda fn, *args: asyncio.to_thread(fn, *args)),
        async_dispatch=lambda *args: None, async_download_file=download, async_save_file=save)
    candidate = resolve(str(config), git("rev-parse", "HEAD").decode().strip(), marketplace=manager)
    candidate.ref = "tags/" + version
    candidate.content.path.local = candidate.localpath
    await candidate._async_write_content(lambda: candidate.download_zip_files(candidate.validate))
    with zipfile.ZipFile(asset) as archive:
        assert tree_bytes(config / PREFIX) == {name: archive.read(name) for name in archive.namelist()}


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
        shutil.copytree(component, old_component, ignore=shutil.ignore_patterns("__pycache__"))
        old_bytes = tree_bytes(component)
        try:
            asyncio.run(copy_new(config, asset, new_version, invalid=True))
        except MarketplaceError:
            assert tree_bytes(component) == old_bytes, "Marketplace failure did not restore existing code byte-for-byte"
        else:
            raise AssertionError("wrong-domain archive accepted")
        verify(previous_version)
        asyncio.run(copy_new(config, asset, new_version))
        assert sorted(path.name for path in (config / "custom_components").iterdir()) == [DOMAIN]
        verify(new_version)
        component.rename(root / "tested-new-code")
        old_component.rename(component)
        verify(previous_version)
    print("Actual Core Marketplace writer upgrade, invalid-archive rollback and explicit prior-code restoration passed; local fixture bytes only")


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
