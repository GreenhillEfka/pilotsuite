#!/bin/bash
# Replay only versioned synthetic tests, including the historical controls.
set -euo pipefail
source_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
mode=${1:?exact commit or --archive}
: "${PYTHON:?absolute Python 3.14}" "${PILOTSUITE_PLAYWRIGHT:?absolute Playwright module path}" "${PILOTSUITE_CHROMIUM:?absolute Chromium Headless Shell path}"
if [[ $mode == --archive ]]; then
  pin=unavailable
else
  pin=$(git -C "$source_root" rev-parse --verify "$mode^{commit}")
fi
mkdir "${2:?new output directory}"
out=$(cd "$2" && pwd -P)
mkdir "$out/tmp" "$out/home" "$out/motion"
if [[ $mode == --archive ]]; then
  cd "$source_root"
else
  mkdir "$out/source"
  git -C "$source_root" archive "$pin" > "$out/source.tar"
  tar -xf "$out/source.tar" -C "$out/source"
  cd "$out/source"
fi
{
  printf 'mode=%s\ncommit=%s\n' "$mode" "$pin"
  if [[ $mode != --archive ]]; then
    git -C "$source_root" rev-parse "$pin^{tree}" "$pin:pilotsuite"
    shasum -a 256 "$out/source.tar"
  fi
  "$PYTHON" --version
  node --version
  node -p 'require(process.argv[1]+"/package.json").version' "$PILOTSUITE_PLAYWRIGHT"
  "$PILOTSUITE_CHROMIUM" --version
  shasum -a 256 scripts/{test_operator_ingress_browser.cjs,zone_diagnosis_fixture.py,test_zone_diagnosis_browser.cjs,incident-loopback.sb}
} > "$out/identity.log"
network=()
if [[ $(uname) == Darwin ]]; then network=(/usr/bin/sandbox-exec -f "$PWD/scripts/incident-loopback.sb"); fi
replay() {
  "${network[@]}" /usr/bin/env -i PATH="$PATH" HOME="$out/home" TMPDIR="$out/tmp" \
    PYTHON="$PYTHON" PYTHONDONTWRITEBYTECODE=1 PYTHONPATH="$PWD/pilotsuite:$PWD/pilotsuite/tests:$PWD/scripts" \
    PILOTSUITE_PLAYWRIGHT="$PILOTSUITE_PLAYWRIGHT" PILOTSUITE_CHROMIUM="$PILOTSUITE_CHROMIUM" "$@"
}
replay node scripts/test_maintenance_focus_visibility_browser.cjs > "$out/maintenance-focus.log" 2>&1
replay node scripts/test_maintenance_browser.cjs > "$out/maintenance-direct.log" 2>&1
replay env PILOTSUITE_TEST_INGRESS=1 node scripts/test_maintenance_browser.cjs > "$out/maintenance-ingress.log" 2>&1
replay node scripts/test_zone_evidence_browser.cjs 2>&1 | tee "$out/zone-evidence.log"
replay node scripts/test_bound_kitchen_browser.cjs > "$out/ps021.log" 2>&1
replay node scripts/test_zone_diagnosis_browser.cjs "$out/motion" 2>&1 | tee "$out/zone-diagnosis.log"
replay env PILOTSUITE_OPTICAL_EVIDENCE=1 PILOTSUITE_ROOM_EVIDENCE=1 PILOTSUITE_SOUND_INSPECTOR=1 \
  PILOTSUITE_COFFEE_INSPECTOR=1 node scripts/test_operator_ingress_browser.cjs 2>&1 | tee "$out/operator-strict.log"
for test in test_zone_evidence test_scoped_chat_evidence test_operator_ingress; do
  replay "$PYTHON" -B -m unittest discover -s pilotsuite/tests -p "$test.py" -v > "$out/$test.log" 2>&1
done
replay node --test pilotsuite/tests/*.test.cjs > "$out/node.log" 2>&1
printf 'PASS %s\n' "${pin/unavailable/archive}" | tee "$out/result.log"
