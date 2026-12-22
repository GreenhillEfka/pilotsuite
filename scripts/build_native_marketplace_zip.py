"""Build a code-only PilotSuite Marketplace asset from one committed revision."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import zipfile


ROOT = Path(__file__).resolve().parents[1]
DOMAIN = "pilotsuite_single_action"
PREFIX = f"custom_components/{DOMAIN}/"
REQUIRED = {"__init__.py", "config_flow.py", "manifest.json", "zone.js", "shared_brain_scene.js",
            "native_wiki.js", "project_wiki.json", "native_swagger.js", "swagger_native/app-openapi.json"}
EXTENSIONS = {".css", ".js", ".json", ".py", ".txt"}
LICENSE_FILES = {"swagger_native/LICENSE", "swagger_native/NOTICE"}


def git(*args):
    return subprocess.check_output(("git", "-C", str(ROOT), *args))


def member_name(path):
    if not path.startswith(PREFIX):
        raise ValueError(f"outside integration: {path}")
    name = path.removeprefix(PREFIX)
    member = PurePosixPath(name)
    if (str(member) != name or member.is_absolute() or "\\" in name or
            any(part == ".." or part.startswith(".") for part in member.parts) or
            (member.suffix not in EXTENSIONS and name not in LICENSE_FILES)):
        raise ValueError(f"not an installable source asset: {name}")
    return name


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
    if not REQUIRED <= records.keys():
        raise ValueError(f"missing code: {sorted(REQUIRED - records.keys())}")
    manifest = json.loads(git("cat-file", "blob", records["manifest.json"]))
    if manifest.get("domain") != DOMAIN or not re.fullmatch(r"\d+\.\d+\.\d+", manifest.get("version", "")):
        raise ValueError("manifest would change integration domain or has invalid version")
    output = io.BytesIO()
    with zipfile.ZipFile(output, mode="w") as archive:
        for name, oid in sorted(records.items()):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            archive.writestr(info, git("cat-file", "blob", oid), compress_type=zipfile.ZIP_DEFLATED,
                             compresslevel=9)
    return commit, manifest["version"], output.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ref", required=True, help="committed Git revision")
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    commit, version, data = build(args.ref)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    target = args.output_dir / "pilotsuite-native.zip"
    # Never overwrite an earlier candidate asset.
    with target.open("xb") as destination:
        destination.write(data)
    print(json.dumps({"commit": commit, "integration_version": version, "asset": target.name,
                      "sha256": hashlib.sha256(data).hexdigest()}))


if __name__ == "__main__":
    main()
