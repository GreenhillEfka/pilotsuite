#!/usr/bin/env bash
# Source in a CI step after its prerequisites have succeeded. Each independent
# test runs even when another fails; the step fails if any test failed.
# Infrastructure, checkout and package-building commands must remain fail-fast.
ci_total=0
ci_failed=0
ci_check() {
  local status=0
  ((++ci_total))
  if "$@"; then status=0; else status=$?; fi
  if (( status != 0 )); then
    ((++ci_failed))
    printf '::error::Independent check %d failed with exit %d\n' "$ci_total" "$status"
  fi
  return 0
}
ci_finish() {
  printf '[ci-summary] completed=%d failed=%d\n' "$ci_total" "$ci_failed"
  (( ci_total > 0 && ci_failed == 0 ))
}
