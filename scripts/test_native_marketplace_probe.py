"""Exercise the installed Core Marketplace resolver with a local Git tree only."""
import argparse
import asyncio
import json
from pathlib import Path
import tempfile
import zipfile
from types import SimpleNamespace

from aiogithubapi.models.git_tree import GitHubGitTreeEntryModel
from homeassistant.components.marketplace.base import MarketplaceManager
from homeassistant.components.marketplace.repositories.base import RepositoryManifest
from homeassistant.components.marketplace.repositories.integration import IntegrationRepository

from build_native_marketplace_zip import DOMAIN, PREFIX, ROOT, git, verify_candidate


def resolve(config_path, commit, *, marketplace=None):
    full_name = "GreenhillEfka/pilotsuite"
    MarketplaceManager._refuse_what_is_not_managed(full_name)
    candidate = IntegrationRepository(marketplace or SimpleNamespace(core=SimpleNamespace(config_path=config_path)), full_name)
    tree = []
    for row in git("ls-tree", "-r", "-t", "-z", commit).split(b"\0"):
        if row:
            text, path = row.decode().split("\t", 1)
            _, kind, sha = text.split()
            tree.append(GitHubGitTreeEntryModel({"path": path, "type": kind, "sha": sha}))
    candidate.repository_manifest = RepositoryManifest.from_dict(json.loads(git("show", f"{commit}:hacs.json")))
    candidate.tree = tree
    candidate.treefiles = [entry.path for entry in tree]
    assert "repository.yaml" in candidate.treefiles, "exercise the actual combined repository"
    assert candidate.try_resolve_content(), "Marketplace did not detect the native integration"
    assert candidate._integration_manifest_path() == PREFIX + "manifest.json"
    candidate._use_integration_manifest(json.loads(git("show", f"{commit}:{PREFIX}manifest.json")))
    assert candidate.data.domain == DOMAIN and candidate.localpath == f"{config_path}/custom_components/{DOMAIN}"
    candidate.data.default_branch = "main"
    candidate.ref = "pilot-package-probe"
    assert candidate.should_try_releases and candidate.repository_manifest.hide_default_branch
    return candidate


async def verify_asset(asset, receipt, commit):
    evidence = verify_candidate(asset, receipt, commit)
    payload = asset.read_bytes()
    downloads = []
    with tempfile.TemporaryDirectory(prefix="ps-marketplace-native-zip-") as temp:
        async def download(url):
            downloads.append(str(url))
            assert str(url) == f"GreenhillEfka/pilotsuite/releases/download/{evidence['integration_version']}/{asset.name}"
            return payload

        async def save(path, data):
            assert data == payload
            with Path(path).open("xb") as output:
                output.write(data)
            return True

        marketplace = SimpleNamespace(core=SimpleNamespace(config_path=temp),
            hass=SimpleNamespace(async_add_executor_job=lambda fn, *args: asyncio.to_thread(fn, *args)),
            async_download_file=download, async_save_file=save)
        candidate = resolve(temp, commit, marketplace=marketplace)
        candidate.ref = "tags/" + evidence["integration_version"]
        # The real catalog resolver assigns this derived path after manifest
        # validation; no different domain or target directory is introduced.
        candidate.content.path.local = candidate.localpath
        config = Path(temp, "configuration.yaml")
        config.write_bytes(b"pilot-fixture: untouched\n")
        # Actual installed Core release ZIP download/extractor, with the
        # already verified local bytes substituted at the download boundary.
        await candidate.download_zip_files(candidate.validate)
        assert not candidate.validate.errors, candidate.validate.errors
        await candidate.async_check_written_content()
        target = Path(candidate.content.path.local)
        with zipfile.ZipFile(asset) as archive:
            actual = sorted(path.relative_to(target).as_posix() for path in target.rglob("*") if path.is_file())
            assert actual == sorted(archive.namelist())
            assert all((target / name).read_bytes() == archive.read(name) for name in actual)
        assert len(downloads) == 1 and config.read_bytes() == b"pilot-fixture: untouched\n"
        assert sorted(path.name for path in Path(temp, "custom_components").iterdir()) == [DOMAIN]
    print("Core Marketplace release ZIP extractor wrote exactly the checked candidate under the existing domain; local bytes only")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--asset", type=Path)
    parser.add_argument("--receipt", type=Path)
    parser.add_argument("--commit", default=git("rev-parse", "HEAD").decode().strip())
    args = parser.parse_args()
    if bool(args.asset) != bool(args.receipt):
        parser.error("--asset and --receipt must be supplied together")
    if args.asset:
        asyncio.run(verify_asset(args.asset, args.receipt, args.commit))
    else:
        resolve("/isolated", args.commit)
        print("Core Marketplace resolved the integration in the canonical mixed Git tree and selected its ZIP asset")


if __name__ == "__main__":
    main()
