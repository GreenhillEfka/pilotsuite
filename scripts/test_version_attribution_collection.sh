#!/usr/bin/env bash
# Verify fail-collect semantics without a browser or external/network activity.
set -euo pipefail
temp=$(mktemp -d "${TMPDIR:-/tmp}/ps-version-attribution-collection.XXXXXXXX")
trap 'rm -rf -- "$temp"' EXIT
mkdir "$temp/bin"
cat > "$temp/bin/node" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
[[ $# == 1 && $1 == scripts/test_legacy_habitus_app_ingress.cjs ]]
printf '%s %s\n' "$PILOTSUITE_TEST_VERSION_ATTESTATION" "$PILOTSUITE_LEGACY_HABITUS_VIEWPORT" >> "$OBSERVED"
if [[ ${FAIL_FIRST:-0} == 1 && $PILOTSUITE_TEST_VERSION_ATTESTATION == modern && $PILOTSUITE_LEGACY_HABITUS_VIEWPORT == 320 ]]; then
  exit 17
fi
STUB
chmod +x "$temp/bin/node"
export PATH="$temp/bin:$PATH"
for mode in modern modern-no-build different legacy unknown version-only protocol-only; do
  for width in 320 1280; do printf '%s %s\n' "$mode" "$width"; done
done > "$temp/expected"
export OBSERVED="$temp/success"
: > "$OBSERVED"
bash scripts/check_version_attribution_browser.sh > "$temp/success.log"
diff -u "$temp/expected" "$OBSERVED"
grep -qF '[ci-summary] completed=14 failed=0' "$temp/success.log"
export OBSERVED="$temp/failure"
: > "$OBSERVED"
if FAIL_FIRST=1 bash scripts/check_version_attribution_browser.sh > "$temp/failure.log"; then
  echo 'Failing case was suppressed' >&2; exit 1
fi
diff -u "$temp/expected" "$OBSERVED"
grep -qF 'Independent check 1 failed with exit 17' "$temp/failure.log"
grep -qF '[ci-summary] completed=14 failed=1' "$temp/failure.log"
echo 'PASS all fourteen version/viewport cases run exactly once; initial exit 17 still fails the step'
