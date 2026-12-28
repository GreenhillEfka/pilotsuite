"""Build a code-only PilotSuite Marketplace asset from one committed revision."""
from __future__ import annotations

import argparse
import ast
import hashlib
import io
import json
from pathlib import Path
import re
import runpy
import stat
import subprocess
import zipfile


ROOT = Path(__file__).resolve().parents[1]
MEMBERS = runpy.run_path(str(ROOT / "scripts/native_package_members.py"))
DOMAIN, PREFIX, REQUIRED, BINARY_ASSETS, REVIEWED_DATA_SHA256, member_name = (
    MEMBERS[key] for key in ("DOMAIN", "PREFIX", "REQUIRED", "BINARY_ASSETS", "REVIEWED_DATA_SHA256", "member_name")
)


def git(*args):
    return subprocess.check_output(("git", "-C", str(ROOT), *args))


# These are the Brain module/data entrypoints used by the bundled App.
# Keep the independent full worktree mirror check; here we bind the exact
# *committed ref* to the native package even when building another revision.
REVIEWED_APP_MODULES = {
    "zone-v27.js": "zone.js",
    "brain-v7.js": "native_brain.js",
    "brain-scene-v5.js": "shared_brain_scene.js",
    "brain-anatomy-renderer-v1.js": "brain_anatomy_renderer.js",
    "brain-anatomy-slots-v1.js": "brain_anatomy_slots.js",
    "brain-anatomy-preferences-v1.js": "brain_anatomy_preferences.js",
    "brain-anatomy-paint-v1.js": "brain_anatomy_paint.js",
    "brain-motion-routes-v1.js": "brain_motion_routes_view.js",
    "zone-activity-v2.js": "zone_activity_panel.js",
    "zone-media-detail-v1.js": "zone_media_detail.js",
    "zone-camera-detail-v1.js": "zone_camera_detail.js",
    "habitus-native-preview-v1.js": "habitus_native_preview.js",
    "afterrun-review-v1.js": "afterrun_review_view.js",
    "afterrun-guard-review-v1.js": "afterrun_guard_review_view.js",
    "zone-scene-capture-v1.js": "zone_scene_capture_view.js",
    "managed-scene-capture-v1.js": "managed_scene_capture.js",
    "zone_scene_capture_view.js": "zone_scene_capture_view.js",
    "managed_scene_catalog.js": "managed_scene_catalog.js",
    "managed-scene-grant-v1.js": "managed_scene_grant_view.js",
    "managed_scene_save_status.js": "managed_scene_save_status.js",
    "zone-timeline-run-proof-v1.js": "zone_timeline_run_proof.js",
    "styx_native_text_panel.js": "styx_native_text_panel.js",
    "styx_native_text_client.js": "styx_native_text_client.js",
    "styx_conversation_workspace.js": "styx_conversation_workspace.js",
    "styx_provider_disclosure.js": "styx_provider_disclosure.js",
}


def committed_regular(commit, path, error):
    """One exact tracked regular blob, never worktree bytes or a symlink."""
    listing = git("ls-tree", "-z", commit, "--", path)
    match = re.fullmatch(rb"100(?:644|755) blob ([a-f0-9]{40})\t" +
                         re.escape(path.encode()) + rb"\x00", listing)
    if not match:
        raise ValueError(f"{error}: {path}")
    return git("cat-file", "blob", match[1].decode())


def committed_app_panel_records(commit, app, error):
    """Exact committed inputs to the App-owned panel generation.

    This is the complete reviewed panel subtree plus its two other digest
    inputs, not a read of arbitrary worktree or runtime App web assets.
    The separate App-only checker covers the complete App web identity.
    """
    prefix = app + "web/app-panel/"
    required = set(REVIEWED_APP_MODULES) | set(REVIEWED_DATA_SHA256)
    oids = {}
    for row in git("ls-tree", "-r", "-z", commit, "--", prefix).split(b"\0"):
        if not row:
            continue
        match = re.fullmatch(rb"100(?:644|755) blob ([a-f0-9]{40})\t" +
                             re.escape(prefix.encode()) + rb"([A-Za-z0-9_][A-Za-z0-9_.-]*)", row)
        if not match:
            raise ValueError(f"{error}: non-regular or unexpected App panel path")
        name = match[2].decode("ascii")
        if name not in required or name in oids:
            raise ValueError(f"{error}: unlisted or duplicate App panel asset")
        oids[name] = match[1].decode("ascii")
    if set(oids) != required:
        raise ValueError(f"{error}: incomplete App panel inventory")
    web = {"app-panel/" + name: git("cat-file", "blob", oid) for name, oid in oids.items()}
    for name in ("workspace-model.js", "brain-scene.js"):
        web[name] = committed_regular(commit, app + "web/" + name, error)
    return web


def verify_committed_app_brain(commit, records):
    app = "pilotsuite/pilotsuite/"
    error = "stale or missing committed App Brain asset"
    def regular(path):
        return committed_regular(commit, path, error)
    # Read the candidate's declaration as literal data; never execute code from
    # a different Git ref while proving source identity.
    try:
        tree = ast.parse(regular(app + "panel_assets.py"))
        body = tree.body
        if (body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant)
                and type(body[0].value.value) is str):
            body = body[1:]
        names = {"PANEL_ASSETS", "PANEL_DATA_ASSETS", "PANEL_DATA_SHA256"}
        declarations = {}
        # The runtime manifest is data-only. Reject every extra statement,
        # including a later subscript assignment/update of a valid literal.
        for node in body:
            if (not isinstance(node, ast.Assign) or len(node.targets) != 1
                    or not isinstance(node.targets[0], ast.Name) or node.targets[0].id not in names
                    or node.targets[0].id in declarations or not isinstance(node.value, ast.Dict)):
                raise ValueError("ambiguous or executable asset mapping")
            value = ast.literal_eval(node.value)
            if (not isinstance(value, dict) or len(value) != len(node.value.keys)
                    or any(type(k) is not str or type(v) is not str for k,v in value.items())):
                raise ValueError("invalid or duplicate asset mapping")
            declarations[node.targets[0].id] = value
        if set(declarations) != names:
            raise ValueError("incomplete asset mapping")
        modules, data, hashes = (declarations[name] for name in
                                ("PANEL_ASSETS", "PANEL_DATA_ASSETS", "PANEL_DATA_SHA256"))
        if modules != REVIEWED_APP_MODULES or data != {name:name for name in REVIEWED_DATA_SHA256} or hashes != REVIEWED_DATA_SHA256:
            raise ValueError("overlapping or incomplete asset mapping")
    except (SyntaxError, UnicodeError, TypeError, ValueError) as exc:
        raise ValueError(f"{error}: panel_assets.py") from exc
    web = committed_app_panel_records(commit, app, error)
    for target, canonical in REVIEWED_APP_MODULES.items():
        # The App-owned zone has exactly the canonical decorated projection
        # verified below. Every other mirror keeps the literal old contract.
        if target == "zone-v27.js":
            continue
        expected = records[canonical].replace(b"import('/pilotsuite-single-action/", b"import('./")
        if modules.get(target) != canonical or web["app-panel/" + target] != expected:
            raise ValueError(f"{error}: {target}")
    for target, digest in REVIEWED_DATA_SHA256.items():
        if (data.get(target) != target or hashes.get(target) != digest
                or web["app-panel/" + target] != records[target]):
            raise ValueError(f"{error}: {target}")
    export = b"\nexport {BrainScene,brainZoneColors};\n"
    canonical_scene = records["shared_brain_scene.js"]
    if (not canonical_scene.endswith(export) or canonical_scene.count(export) != 1
            or web["brain-scene.js"] != canonical_scene[:-len(export)]):
        raise ValueError(f"{error}: classic brain-scene.js")
    try:
        versions = re.findall(rb'^VERSION = "(0\.1\.0-alpha\.[1-9][0-9]*)"$', regular(app + "__init__.py"), re.M)
        if len(versions) != 1:
            raise ValueError("Missing canonical App package version")
        version = versions[0].decode("ascii")
        helper = runpy.run_path(str(Path(__file__).with_name("app_panel_identity.py")))
        # Current packages must have their own already current generation;
        # removing both App markers cannot downgrade a current ref to legacy.
        if helper["app_panel_generation"](web)["version"] != version:
            raise ValueError("App package and generation version differ")
        model, zone = helper["project_decorated_app_panel"](
            records["zone.js"], web["workspace-model.js"], web["app-panel/zone-v27.js"], web, version)
        if model != web["workspace-model.js"] or zone != web["app-panel/zone-v27.js"]:
            raise ValueError("App-owned canonical presentation differs")
    except (OSError, KeyError, ValueError, UnicodeError, TypeError) as exc:
        raise ValueError(f"{error}: zone-v27.js") from exc


def verify_committed_source_identity(commit, records):
    """Pure committed-source guard, separate from ZIP assembly."""
    historical_commit = commit if commit in MEMBERS["HISTORICAL_INVENTORIES"] else None
    generator = runpy.run_path(str(Path(__file__).with_name("sync_native_build_identity.py")))
    expected_native, stamp = generator['source_stamps'](records, historical_commit=historical_commit)
    replace = generator['replace_once']; pattern = generator['TUPLE']
    zone = records['zone.js']
    error = 'stale committed native source build identity'
    app_model = committed_regular(commit, "pilotsuite/pilotsuite/web/workspace-model.js", error)
    app_zone = committed_regular(commit, "pilotsuite/pilotsuite/web/app-panel/zone-v27.js", error)
    if (records['native.py'] != expected_native or zone != replace(zone, pattern, stamp) or
            app_model != replace(app_model, pattern, stamp)):
        raise ValueError(error)
    if historical_commit is None:
        verify_committed_app_brain(commit, records)
    elif app_zone != zone.replace(b"import('/pilotsuite-single-action/", b"import('./"):
        # Only the exact pinned predecessor reproduces the historical plain
        # mirror. The current App projection does not alter historical bytes.
        raise ValueError(error)


def build(ref):
    commit = git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}").decode().strip()
    meta = json.loads(git("show", f"{commit}:hacs.json"))
    if (meta.get("zip_release") is not True or meta.get("hide_default_branch") is not True or
            meta.get("filename") != "pilotsuite-native.zip"):
        raise ValueError("unexpected Marketplace asset metadata")
    records = {}
    for row in git("ls-tree", "-r", "-z", commit, "--", PREFIX).split(b"\0"):
        if not row:
            continue
        description, path = row.decode().split("\t", 1)
        mode, kind, oid = description.split()
        if mode not in {"100644", "100755"} or kind != "blob":
            raise ValueError(f"not a tracked regular file: {path}")
        records[member_name(path)] = oid
    historical_commit = commit if commit in MEMBERS["HISTORICAL_INVENTORIES"] else None
    records = MEMBERS["validate_records"]({name: git("cat-file", "blob", oid) for name, oid in records.items()},
        historical_commit=historical_commit)
    manifest = json.loads(records["manifest.json"])
    if manifest.get("domain") != DOMAIN or not re.fullmatch(r"\d+\.\d+\.\d+", manifest.get("version", "")):
        raise ValueError("manifest would change integration domain or has invalid version")
    # New packages must match the v2 identity. Only the exact documented
    # predecessor can reproduce its old v1 ZIP, not a same-version successor.
    verify_committed_source_identity(commit, records)
    output = io.BytesIO()
    with zipfile.ZipFile(output, mode="w") as archive:
        for name, content in sorted(records.items()):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            archive.writestr(info, content, compress_type=zipfile.ZIP_DEFLATED,
                             compresslevel=9)
    return commit, manifest["version"], output.getvalue()


ASSET_NAME = "pilotsuite-native.zip"
RECEIPT_NAME = "pilotsuite-native-receipt.json"


def candidate_receipt(commit, version, data):
    """Evidence for one committed pair, never CI status or installation proof."""
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("expected one full candidate SHA")
    app_version = git("show", f"{commit}:VERSION").decode().strip()
    if not re.fullmatch(r"0\.1\.0-alpha\.[1-9][0-9]*", app_version):
        raise ValueError("candidate has no canonical App version")
    native_tree = git("rev-parse", f"{commit}:{PREFIX.rstrip('/')}").decode().strip()
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        names = archive.namelist()
        if names != sorted(set(names)) or "manifest.json" not in names or any(member_name(PREFIX + name) != name for name in names):
            raise ValueError("unexpected native Marketplace ZIP root layout")
        manifest = json.loads(archive.read("manifest.json"))
        if manifest.get("domain") != DOMAIN or manifest.get("version") != version:
            raise ValueError("native Marketplace manifest mismatch")
    return {"schema": "pilotsuite/native-candidate-receipt/1", "commit": commit,
            "repository_tree": git("rev-parse", f"{commit}^{{tree}}").decode().strip(),
            "app_tree": git("rev-parse", f"{commit}:pilotsuite").decode().strip(),
            "native_tree": native_tree, "app_version": app_version,
            "integration_version": version, "integration_domain": DOMAIN,
            "channel": "marketplace_repository_release_zip", "asset": ASSET_NAME,
            "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data), "members": len(names),
            "evidence": "committed_source_reproduction_only", "deployment_authorized": False}


def verify_candidate(asset: Path, receipt: Path, ci_commit: str):
    """Reproduce both files from exact source; never trust a supplied receipt."""
    if not re.fullmatch(r"[0-9a-f]{40}", ci_commit):
        raise ValueError("expected one full candidate SHA")
    if asset.name != ASSET_NAME or receipt.name != RECEIPT_NAME:
        raise ValueError("wrong Marketplace candidate filenames")
    revision, version, expected = build(ci_commit)
    if revision != ci_commit or asset.stat().st_size != len(expected) or asset.read_bytes() != expected:
        raise ValueError("Marketplace asset is not byte-identical to the candidate source package")
    result = candidate_receipt(revision, version, expected)
    if receipt.read_bytes() != receipt_bytes(result):
        raise ValueError("Marketplace candidate receipt differs from exact source identity")
    return result


def receipt_bytes(receipt):
    return (json.dumps(receipt, sort_keys=True, indent=2) + "\n").encode("utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ref", required=True, help="committed Git revision")
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    commit, version, data = build(args.ref)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    target = args.output_dir / ASSET_NAME
    receipt = args.output_dir / RECEIPT_NAME
    evidence = candidate_receipt(commit, version, data)
    # Never overwrite either earlier candidate file. The sidecar is generated
    # from the committed source and exact ZIP, not the current worktree.
    if target.exists() or receipt.exists():
        raise FileExistsError("native Marketplace candidate already exists")
    with target.open("xb") as destination:
        destination.write(data)
    with receipt.open("xb") as destination:
        destination.write(receipt_bytes(evidence))
    print(json.dumps(evidence))


if __name__ == "__main__":
    main()
