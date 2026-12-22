"""Bind a native PilotSuite ZIP and release tag to one tested Git revision."""
import argparse
import hashlib
import json
from pathlib import Path
import re

from build_native_marketplace_zip import build, git


def verify(asset: Path, tag: str, ci_commit: str):
    if not re.fullmatch(r"\d+\.\d+\.\d+", tag):
        raise ValueError("Marketplace release tag must equal the integration's manifest version")
    if not re.fullmatch(r"[0-9a-f]{40}", ci_commit):
        raise ValueError("expected one full CI-tested SHA")
    if asset.name != "pilotsuite-native.zip":
        raise ValueError("wrong Marketplace asset filename")
    # An annotated tag is peeled to the commit; a moving branch is not accepted.
    local_tag = git("rev-parse", "--verify", "--end-of-options", f"refs/tags/{tag}^{{commit}}").decode().strip()
    if local_tag != ci_commit:
        raise ValueError("Marketplace tag does not point to the CI-tested commit")
    revision, version, expected = build(ci_commit)
    if revision != ci_commit or version != tag:
        raise ValueError("integration manifest and Marketplace tag do not match")
    if asset.stat().st_size != len(expected) or asset.read_bytes() != expected:
        raise ValueError("Marketplace asset is not byte-identical to the tested source package")
    return {"commit": revision, "version": version, "asset": asset.name,
            "sha256": hashlib.sha256(expected).hexdigest(), "verified": True}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--asset", type=Path, required=True)
    parser.add_argument("--tag", required=True)
    parser.add_argument("--ci-commit", required=True,
                        help="full SHA from the passing CI run; this tool does not check CI status")
    args = parser.parse_args()
    print(json.dumps(verify(args.asset, args.tag, args.ci_commit)))


if __name__ == "__main__":
    main()
