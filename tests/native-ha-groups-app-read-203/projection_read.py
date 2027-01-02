"""Test-only, read-only native payload -> current product projection seam.

This is a test adapter, NOT a PilotSuite gateway/HA client. It cannot
send commands: read_view is fed only captured response objects from the
independent in-process fixture. No Options submits, no operator inference.
"""
from copy import deepcopy
from importlib import import_module, metadata
from pathlib import Path
import hashlib
import json
import subprocess
import sys
from types import SimpleNamespace

READS = (
    ("labels", "config/label_registry/list"),
    ("entities", "config/entity_registry/list"),
    ("areas", "config/area_registry/list"),
    ("devices", "config/device_registry/list"),
    ("states", "get_states"),
)


def load_pinned_product(repo, manifest_path):
    """Fail closed against the real candidate checkpoint, not a fake module."""
    manifest = json.loads(Path(manifest_path).read_text())
    repo = Path(repo).resolve()
    assert repo.is_dir(), "provide separately pinned product checkout"
    def git(*args):
        return subprocess.check_output(["git", "-C", str(repo), *args], text=True,
                                       timeout=15).strip()
    assert Path(git("rev-parse", "--show-toplevel")).resolve() == repo
    assert git("rev-parse", "HEAD") == manifest["product_commit"]
    assert git("rev-parse", "HEAD^{tree}") == manifest["product_tree"]
    assert git("remote", "get-url", "origin") == manifest["product_repository"]
    assert not git("status", "--porcelain", "--untracked-files=all")
    assert not git("ls-files", "--others", "--ignored", "--exclude-standard")
    source_files = set(manifest["files"])
    checkout_files = {str(item.relative_to(repo)) for item in (repo/"pilotsuite").rglob("*")
                      if item.is_file() or item.is_symlink()}
    assert checkout_files == source_files, "read-only product checkout contains unexpected files"
    assert set(git("ls-files", "-v", "--", *sorted(source_files)).splitlines()) == {
        "H " + path for path in source_files}
    for f, digest in manifest["files"].items():
        item = repo / f
        assert item.is_file() and not item.is_symlink()
        assert hashlib.sha256(item.read_bytes()).hexdigest() == digest
    for name, version in manifest["product_dependency"].items():
        assert metadata.version(name) == version
    base = repo / "pilotsuite"
    sys.path.insert(0, str(base))
    result = {}
    for name in ("ha_user_data", "ha_reference_roles", "ha_zone_helpers",
                 "ha_rules", "ha_time_policy", "member_view", "brain_layout"):
        module = import_module(name)
        assert Path(module.__file__).resolve() == (base / (name + ".py")).resolve()
        result[name] = module
    assert tuple(result["ha_user_data"].READS) == READS
    return SimpleNamespace(**result)


def replay_raw(product, responses):
    """The actual five read responses, exact keys, no appended fabricated rows."""
    assert set(responses) == {request for _, request in READS}
    seen = []
    def fetch(index, kind, **kwargs):
        assert not kwargs and (index, kind) == (2+len(seen), READS[len(seen)][1])
        seen.append(kind)
        batch = responses[kind]
        assert isinstance(batch, list)
        return deepcopy(batch)
    raw = product.ha_user_data.read_view(fetch, None)
    assert tuple(seen) == tuple(command for _, command in READS)
    assert raw == {key: responses[command] for key, command in READS}
    return raw


def role_projection(product, old, current, marker):
    """Actual reuse inventory and reference-role projection, not full Gateway."""
    view = product.ha_user_data.narrow(current, marker)
    inventory = product.ha_zone_helpers.reuse_inventory(current, view, marker)
    reviews = [dict(zone_id=z, label_id=t, **review)
               for (z,t), review in sorted(inventory.items())]
    roles = product.ha_reference_roles.zone_presence(
        old, current, view, marker, reviews
    )
    return view, roles


def other_zones(product, view, marker, pair):
    ret = {}
    for z, tag, rid, eid in product.member_view.candidates(view, marker):
        if (z, tag) != pair:
            ret.setdefault((rid,eid), set()).add((z,tag))
    return ret


def review(product, role, raw, view, chosen, marker):
    ref = product.ha_reference_roles.ref
    pair = role["zone_id"], role["label_id"]
    picks = [ref(next(x for x in role["candidates"] if x["entity_id"] == eid))
             for eid in chosen]
    result = product.ha_reference_roles.source_selection_review(
        role, raw, ref(role["configured_reference"]), picks,
        other_zones(product, view, marker, pair),
    )
    assert result["status"] == "presence_source_review"
    assert result["mode"] == "draft" and result["effect"] == "none"
    assert result["write_supported"] is False
    assert result["configured_group_operator"] is None
    assert result["dependency_review"] == "required"
    assert "ticket" not in result
    assert result.get("all_consumers_proven") is not True
    return result
