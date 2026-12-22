"""Exercise the installed Core Marketplace resolver with a local Git tree only."""
import json
from types import SimpleNamespace

from aiogithubapi.models.git_tree import GitHubGitTreeEntryModel
from homeassistant.components.marketplace.base import MarketplaceManager
from homeassistant.components.marketplace.repositories.base import RepositoryManifest
from homeassistant.components.marketplace.repositories.integration import IntegrationRepository

from build_native_marketplace_zip import DOMAIN, PREFIX, ROOT, git


def main():
    full_name = "GreenhillEfka/pilotsuite"
    MarketplaceManager._refuse_what_is_not_managed(full_name)
    candidate = IntegrationRepository(SimpleNamespace(core=SimpleNamespace(config_path="/isolated")), full_name)
    tree = []
    for row in git("ls-tree", "-r", "-t", "-z", "HEAD").split(b"\0"):
        if row:
            text, path = row.decode().split("\t", 1)
            _, kind, sha = text.split()
            tree.append(GitHubGitTreeEntryModel({"path": path, "type": kind, "sha": sha}))
    candidate.repository_manifest = RepositoryManifest.from_dict(json.loads((ROOT / "hacs.json").read_text()))
    candidate.tree = tree
    candidate.treefiles = [entry.path for entry in tree]
    assert "repository.yaml" in candidate.treefiles, "exercise the actual combined repository"
    assert candidate.try_resolve_content(), "Marketplace did not detect the native integration"
    assert candidate._integration_manifest_path() == PREFIX + "manifest.json"
    candidate._use_integration_manifest(json.loads((ROOT / PREFIX / "manifest.json").read_text()))
    assert candidate.data.domain == DOMAIN and candidate.localpath == f"/isolated/custom_components/{DOMAIN}"
    candidate.data.default_branch = "main"
    candidate.ref = "pilot-package-probe"
    assert candidate.should_try_releases and candidate.repository_manifest.hide_default_branch
    print("Core Marketplace resolved the integration in the canonical mixed Git tree and selected its ZIP asset")


if __name__ == "__main__":
    main()
