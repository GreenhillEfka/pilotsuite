#!/usr/bin/env bash
# Scheduler unit test only: no browser, network or fixtures.
set -euo pipefail
tmp=$(mktemp -d "${TMPDIR:-/tmp}/pilotsuite-webkit-sharding-test.XXXXXXXX")
live_pid=''
cleanup() {
  : >"$tmp/release-held-case"
  if [[ -n $live_pid ]]; then kill "$live_pid" 2>/dev/null || true; wait "$live_pid" 2>/dev/null || true; fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT
runner=scripts/check_candidate_webkit_acceptance.sh
mkdir "$tmp/bin"
cat >"$tmp/bin/node" <<'STUB'
#!/usr/bin/env bash
# Canary requires unique case fixture root and no inherited telemetry FD.
if [[ ${CHECK_SHARD_TMP:-0} == 1 ]]; then
  [[ $TMPDIR == */fixture-[123] && ! -e /dev/fd/3 && ! ${PILOTSUITE_WEBKIT_SHARD_PROGRESS+x} ]] || exit 18
fi
if [[ $1 == "${SHARD_HOLD_TEST:-}" ]]; then
  deadline=$((SECONDS+12))
  until [[ -e $SHARD_RELEASE_FILE ]]; do (( SECONDS < deadline )) || exit 19; sleep 0.05; done
fi
[[ $1 != "${SHARD_FAIL_TEST:-}" ]] || exit 17
STUB
chmod +x "$tmp/bin/node"
export PATH="$tmp/bin:$PATH"
bash "$runner" --list | LC_ALL=C sort >"$tmp/expected"
test -s "$tmp/expected"
for count in 2 3; do
  for ((index=1;index<=count;index++)); do
    bash "$runner" --list --shard "$index" "$count"
  done | LC_ALL=C sort >"$tmp/union"
  diff -u "$tmp/expected" "$tmp/union"
  CHECK_SHARD_TMP=1 bash "$runner" --parallel "$count" >"$tmp/$count.log"
  sed -n 's/^\[acceptance-duration\] case=\([^ ]*\).*exit=0$/\1/p' "$tmp/$count.log" | LC_ALL=C sort >"$tmp/observed"
  diff -u "$tmp/expected" "$tmp/observed"
  for event in start finish; do
    sed -n "s/^\[acceptance-progress\] shard=[123]\/$count case=\([^ ]*\) event=$event\( .*\)\?$/\1/p" "$tmp/$count.log" | LC_ALL=C sort >"$tmp/observed"
    diff -u "$tmp/expected" "$tmp/observed"
  done
done
bash "$runner" >"$tmp/sequential.log"
sed -n 's/^\[acceptance-duration\] case=\([^ ]*\).*exit=0$/\1/p' "$tmp/sequential.log" | LC_ALL=C sort >"$tmp/observed"
diff -u "$tmp/expected" "$tmp/observed"
if SHARD_FAIL_TEST=scripts/test_native_session_handoff_browser.cjs CHECK_SHARD_TMP=1 bash "$runner" --parallel 3 >"$tmp/failure.log"; then
  echo 'Deliberate failing case was suppressed' >&2; exit 1
fi
grep -q 'case=native-session-handoff .*exit=17' "$tmp/failure.log"
grep -qF '::error::WebKit case native-session-handoff failed (shard 1/3, exit 17)' "$tmp/failure.log"
sed -n 's/^\[acceptance-duration\] case=\([^ ]*\).*exit=[0-9][0-9]*$/\1/p' "$tmp/failure.log" | LC_ALL=C sort >"$tmp/observed"
diff -u "$tmp/expected" "$tmp/observed"
if bash "$runner" --shard 3 2 >/dev/null 2>&1; then echo 'Invalid shard accepted' >&2;exit 1;fi
# Hold the first shard before its first case completes. A later shard's known
# failure must be readable before either buffered terminal log is collected.
SHARD_HOLD_TEST=scripts/test_native_session_handoff_browser.cjs \
SHARD_RELEASE_FILE="$tmp/release-held-case" SHARD_FAIL_TEST=scripts/test_brain_registry_search_browser.cjs \
CHECK_SHARD_TMP=1 bash "$runner" --parallel 2 >"$tmp/live.log" &
live_pid=$!
deadline=$((SECONDS+8))
until grep -q '^\[acceptance-progress\] shard=2/2 case=registry-search event=finish .*exit=17$' "$tmp/live.log" && \
      grep -q '^\[acceptance-progress\] shard=1/2 case=native-session-handoff event=start$' "$tmp/live.log"; do
  kill -0 "$live_pid" && ((SECONDS < deadline)) || { echo 'No early failure record while first shard held' >&2; exit 1; }
  sleep 0.05
done
if grep -q '^\[acceptance-shard\]' "$tmp/live.log"; then echo 'Failure was not reported before terminal log collection' >&2; exit 1; fi
: >"$tmp/release-held-case"
if wait "$live_pid"; then echo 'Live failing case was suppressed' >&2; exit 1; fi
live_pid=''
sed -n 's/^\[acceptance-duration\] case=\([^ ]*\).*exit=[0-9][0-9]*$/\1/p' "$tmp/live.log" | LC_ALL=C sort >"$tmp/observed"
diff -u "$tmp/expected" "$tmp/observed"
printf 'PASS %d cases: sequential, exact two/three shard and live progress unions, isolated temp roots/FD, deliberate exit 17 stays failing; later-shard RED visible before held first shard terminates.\n' "$(wc -l <"$tmp/expected")"
