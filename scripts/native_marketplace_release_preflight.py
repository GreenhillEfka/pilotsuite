"""Bind a native PilotSuite ZIP and release tag to one tested Git revision."""
import argparse
import json
from pathlib import Path
import re

from build_native_marketplace_zip import verify_candidate, git


def verify(asset: Path, receipt: Path, tag: str, ci_commit: str):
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
    result = verify_candidate(asset, receipt, ci_commit)
    if result["integration_version"] != tag:
        raise ValueError("integration manifest and Marketplace tag do not match")
    return {**result, "version": tag, "verified": True}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--asset", type=Path, required=True)
    parser.add_argument("--receipt", type=Path, required=True)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--tag", help="local release tag, exact native manifest version")
    mode.add_argument("--candidate-only", action="store_true", help="verify the candidate pair before any release tag")
    parser.add_argument("--ci-commit", required=True,
                        help="full candidate SHA; this tool does not check CI status")
    args = parser.parse_args()
    result = (verify_candidate(args.asset, args.receipt, args.ci_commit) if args.candidate_only else
              verify(args.asset, args.receipt, args.tag, args.ci_commit))
    print(json.dumps(result))


if __name__ == "__main__":
    main()
