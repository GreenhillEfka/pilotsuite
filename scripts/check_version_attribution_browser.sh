#!/usr/bin/env bash
# The CI caller must check exact candidate identity and browser readiness first.
# Each independent version/viewport case runs even if another fails.
set -euo pipefail
source scripts/ci_collect.sh
for mode in modern modern-no-build different legacy unknown version-only protocol-only; do
  for width in 320 1280; do
    printf '[version-attribution] mode=%s viewport=%s\n' "$mode" "$width"
    PILOTSUITE_TEST_VERSION_ATTESTATION="$mode" PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" \
      ci_check node scripts/test_legacy_habitus_app_ingress.cjs
  done
done
ci_finish
