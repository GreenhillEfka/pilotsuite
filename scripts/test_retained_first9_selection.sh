#!/usr/bin/env bash
# Inert source/scheduler canary only. Stub node never imports a fixture/browser.
set -euo pipefail
runner=scripts/check_candidate_webkit_acceptance.sh
tmp=$(mktemp -d "${TMPDIR:-/tmp}/pilotsuite-first9-selection-test.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/bin" "$tmp/calls"
cat >"$tmp/bin/node" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
# The actual pinned WebKit preflight is source-only; in this canary its one
# Node metadata subcommand is stubbed alongside the synthetic fixtures.
if [[ $# == 2 && $1 == -e ]]; then
  [[ $2 == *"require('./scripts/check_app_direct_lab.cjs')"* && $2 == *"process.versions.node!=='24.24.0'"* ]] || exit 21
  printf 'metadata-only-stub\n' >>"$CALLS/meta"
  exit 0
fi
[[ $TMPDIR == */fixture-[12] && ! -e /dev/fd/3 && ! ${PILOTSUITE_WEBKIT_SHARD_PROGRESS+x} ]] || exit 18
case "$*" in
 'scripts/test_context_entity_glyphs_browser.cjs'|'scripts/test_camera_watch_shared_browser.cjs'|'scripts/test_brain_outgoing_groups_browser.cjs'|'scripts/test_brain_semantic_render_gate_browser.cjs'|\
 'scripts/test_native_summary_time_cursor_browser.cjs'|'scripts/test_unknown_numeric_inline_history_browser.cjs'|'scripts/test_unknown_numeric_inline_history_browser.cjs --label-scroll'|\
 'scripts/test_native_zone_media_cards_browser.cjs'|'scripts/test_native_wiki_changelog_browser.cjs') ;;
 *) printf 'unexpected fixture invocation\n' >&2; exit 23 ;;
esac
printf '%s\n' "$*" >>"$CALLS/${TMPDIR##*/}"
printf 'retained-raw-canary\t%s\n' "$*"
printf 'retained-raw-stderr-canary\n' >&2
[[ "$*" != "${FAIL_CASE:-}" ]] || exit 17
STUB
chmod +x "$tmp/bin/node"
export PATH="$tmp/bin:$PATH" CALLS="$tmp/calls"
cat >"$tmp/expected-tdz" <<'EOF'
contextual-device-glyphs
shared-camera-registry-watch
brain-outgoing-target-groups
brain-derived-render-gate
EOF
cat >"$tmp/expected-premises" <<'EOF'
shared-summary-timecursor
unknown-numeric-inline-history
label-invalidation-scroll
media-capability-cards
native-wiki-changelog
EOF
cat >"$tmp/commands-tdz-1" <<'EOF'
scripts/test_context_entity_glyphs_browser.cjs
scripts/test_brain_outgoing_groups_browser.cjs
EOF
cat >"$tmp/commands-tdz-2" <<'EOF'
scripts/test_camera_watch_shared_browser.cjs
scripts/test_brain_semantic_render_gate_browser.cjs
EOF
cat >"$tmp/commands-premises-1" <<'EOF'
scripts/test_native_summary_time_cursor_browser.cjs
scripts/test_unknown_numeric_inline_history_browser.cjs --label-scroll
scripts/test_native_wiki_changelog_browser.cjs
EOF
cat >"$tmp/commands-premises-2" <<'EOF'
scripts/test_unknown_numeric_inline_history_browser.cjs
scripts/test_native_zone_media_cards_browser.cjs
EOF
full=$(bash "$runner" --list | sha256sum | cut -d' ' -f1)
[[ $full == 7d8f4029d8b4ca4e3aa300cfdab01d8874b3530b251584a8e3713f4ca918de75 ]]
for phase in tdz premises; do
  bash "$runner" --list --retained-first9 "$phase" >"$tmp/observed"
  diff -u "$tmp/expected-$phase" "$tmp/observed"
  for index in 1 2; do
    bash "$runner" --list --shard "$index" 2 --retained-first9 "$phase"
  done | LC_ALL=C sort >"$tmp/observed"
  LC_ALL=C sort "$tmp/expected-$phase" >"$tmp/expected"
  diff -u "$tmp/expected" "$tmp/observed"
  rm -f -- "$CALLS/fixture-1" "$CALLS/fixture-2" "$CALLS/meta"
  # Even an all-green component stub must not green the partial normal gate.
  status=0
  bash "$runner" --parallel 2 --retained-first9 "$phase" >"$tmp/$phase.log" 2>&1 || status=$?
  [[ $status == 1 ]]
  grep -q "^\[retained-first9\] phase=$phase component_exit=0 HOLD_PARTIAL_NORMAL_GATE;" "$tmp/$phase.log"
  [[ $(wc -l <"$CALLS/meta") == 1 ]]
  for index in 1 2; do diff -u "$tmp/commands-$phase-$index" "$CALLS/fixture-$index"; done
  for event in start finish; do
    sed -n "s/^\[acceptance-progress\] shard=[12]\/2 case=\([^ ]*\) event=$event\( .*\)\?$/\1/p" "$tmp/$phase.log" | LC_ALL=C sort >"$tmp/observed"
    diff -u "$tmp/expected" "$tmp/observed"
  done
  sed -n 's/^\[acceptance-duration\] case=\([^ ]*\).*exit=0$/\1/p' "$tmp/$phase.log" | LC_ALL=C sort >"$tmp/observed"
  diff -u "$tmp/expected" "$tmp/observed"
  # The exact mixed stdout/stderr bytes are not public. Independently hash
  # the stub's known raw output for every label and verify the parent emits
  # only one finite receipt with its real status and SHA256.
  ! grep -q 'retained-raw-.*canary' "$tmp/$phase.log"
  paste "$tmp/expected-$phase" <(for ((i=1;i<=3;i++)); do for j in 1 2; do sed -n "${i}p" "$tmp/commands-$phase-$j"; done; done) >"$tmp/label-command"
  : >"$tmp/expected-receipts"
  while IFS=$'\t' read -r label command; do
    [[ -n $label && -n $command ]]
    sha=$(printf 'retained-raw-canary\t%s\nretained-raw-stderr-canary\n' "$command" | sha256sum | cut -d' ' -f1)
    printf '[retained-first9-receipt] phase=%s case=%s exit=0 sha256=%s\n' "$phase" "$label" "$sha" >>"$tmp/expected-receipts"
  done <"$tmp/label-command"
  grep '^\[retained-first9-receipt\]' "$tmp/$phase.log" | LC_ALL=C sort >"$tmp/actual-receipts"
  LC_ALL=C sort "$tmp/expected-receipts" >"$tmp/expected-receipts-sorted"
  diff -u "$tmp/expected-receipts-sorted" "$tmp/actual-receipts"
done
# A genuine failure is distinguishable from the deliberate subset HOLD and
# must not skip the other four independents or invoke another legacy case.
rm -f -- "$CALLS/fixture-1" "$CALLS/fixture-2" "$CALLS/meta"
status=0
FAIL_CASE=scripts/test_native_zone_media_cards_browser.cjs bash "$runner" --parallel 2 --retained-first9 premises >"$tmp/failure.log" 2>&1 || status=$?
[[ $status == 1 ]]
grep -q '^\[retained-first9\] phase=premises component_exit=1 HOLD_PARTIAL_NORMAL_GATE' "$tmp/failure.log"
grep -q 'case=media-capability-cards .*exit=17' "$tmp/failure.log"
for index in 1 2; do diff -u "$tmp/commands-premises-$index" "$CALLS/fixture-$index"; done
LC_ALL=C sort "$tmp/expected-premises" >"$tmp/expected"
sed -n 's/^\[acceptance-duration\] case=\([^ ]*\).*exit=[0-9][0-9]*$/\1/p' "$tmp/failure.log" | LC_ALL=C sort >"$tmp/observed"
diff -u "$tmp/expected" "$tmp/observed"
! grep -q 'retained-raw-.*canary' "$tmp/failure.log"
sha=$(printf 'retained-raw-canary\tscripts/test_native_zone_media_cards_browser.cjs\nretained-raw-stderr-canary\n' | sha256sum | cut -d' ' -f1)
grep -Fxq "[retained-first9-receipt] phase=premises case=media-capability-cards exit=17 sha256=$sha" "$tmp/failure.log"
[[ $(grep -c '^\[retained-first9-receipt\]' "$tmp/failure.log") == 5 ]]
# Direct execution and any inherited selector are refused before a browser child.
rm -f -- "$CALLS/fixture-1" "$CALLS/fixture-2" "$CALLS/meta"
for bad in '--retained-first9 premises' '--parallel 3 --retained-first9 tdz' '--parallel 2 --retained-first9 other' '--list --shard 1 3 --retained-first9 tdz' '--shard 1 2 --retained-first9 tdz'; do
  if bash "$runner" $bad >"$tmp/denied.log" 2>&1; then echo 'invalid partial selector accepted' >&2; exit 1; fi
done
if PILOTSUITE_TEST_PROGRESSIVE_SENSOR_HISTORY=1 bash "$runner" --parallel 2 --retained-first9 premises >"$tmp/denied.log" 2>&1; then exit 1; fi
grep -q 'HOLD: retained first9 inherited fixture selector present' "$tmp/denied.log"
[[ ! -e $CALLS/meta && ! -e $CALLS/fixture-1 && ! -e $CALLS/fixture-2 ]]
printf 'PASS inert first9 selection: exact 4+5 identities/8 scripts, 2+2 and 3+2 shard invocations, full 177 inventory unchanged, partial HOLD even 0 component failures, deliberate RED preserved, verified actual raw-byte SHA receipts (no raw replay), no extra/OAuth fixture, invalid selector denied. No browser/runtime.\n'
