#!/usr/bin/env bash
# Source in a CI step after its prerequisites have succeeded. Each independent
# test runs even when another fails; the step fails if any test failed.
# Infrastructure, checkout and package-building commands must remain fail-fast.
ci_total=0
ci_failed=0
# Report only the fixed local script filename, if present, and the ordinal.
# Never print the command line, parameters or environment values: some cases
# carry private fixture inputs, and repeated modes are distinguished by number.
ci_safe_label() {
  local arg
  for arg in "$@"; do
    if [[ $arg =~ ^scripts/[a-z][a-z0-9_]*\.(cjs|py|sh)$ && -f $arg ]]; then
      printf '%s' "${arg##*/}"
      return
    fi
  done
  printf 'independent-check'
}
ci_check() {
  local status=0 started=$SECONDS label
  ((++ci_total))
  label=$(ci_safe_label "$@")
  printf '[ci-check] index=%d case=%s event=start\n' "$ci_total" "$label"
  if "$@"; then status=0; else status=$?; fi
  printf '[ci-check] index=%d case=%s event=finish elapsed_seconds=%d exit=%d\n' \
    "$ci_total" "$label" "$((SECONDS-started))" "$status"
  if (( status != 0 )); then
    ((++ci_failed))
    printf '::error::Independent check %d failed with exit %d (case %s)\n' "$ci_total" "$status" "$label"
  fi
  return 0
}
ci_finish() {
  printf '[ci-summary] completed=%d failed=%d\n' "$ci_total" "$ci_failed"
  (( ci_total > 0 && ci_failed == 0 ))
}
