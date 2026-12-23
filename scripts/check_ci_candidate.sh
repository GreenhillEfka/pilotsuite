#!/usr/bin/env bash
# Read-only candidate provenance assertion; call before and after each CI job.
set -euo pipefail
candidate=${1:-}
if [[ ! "$candidate" =~ ^[0-9a-f]{40}$ ]]; then
  echo "CI candidate must be an exact SHA." >&2; exit 1
fi
expected_commit=$(git rev-parse --verify "${candidate}^{commit}")
expected_tree=$(git rev-parse --verify "${candidate}^{tree}")
checkout=$(git rev-parse --verify HEAD)
checkout_tree=$(git rev-parse --verify 'HEAD^{tree}')
if [[ "$expected_commit" != "$candidate" || "$checkout" != "$candidate" || "$checkout_tree" != "$expected_tree" ]]; then
  echo "CI checkout does not match the candidate commit/tree." >&2; exit 1
fi
if ! git diff --quiet HEAD --; then
  echo "Tracked CI checkout bytes changed after candidate checkout." >&2; exit 1
fi
printf 'Verified exact CI candidate: %s tree=%s\n' "$candidate" "$expected_tree"
