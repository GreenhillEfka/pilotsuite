"""Build a code-only PilotSuite Marketplace asset from one committed revision."""
from __future__ import annotations

import argparse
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
    generator=runpy.run_path(str(Path(__file__).with_name("sync_native_build_identity.py")))
    expected_native,stamp=generator['source_stamps'](records,
        historical_commit=historical_commit)
    replace=generator['replace_once'];pattern=generator['TUPLE']
    zone=records['zone.js']
    app_model=git("show",f"{commit}:pilotsuite/pilotsuite/web/workspace-model.js")
    app_zone=git("show",f"{commit}:pilotsuite/pilotsuite/web/app-panel/zone-v27.js")
    if (records['native.py']!=expected_native or zone!=replace(zone,pattern,stamp) or
            app_model!=replace(app_model,pattern,stamp) or
            app_zone!=zone.replace(b"import('/pilotsuite-single-action/",b"import('./")):
        raise ValueError('stale committed native source build identity')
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
