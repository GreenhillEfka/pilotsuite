#!/usr/bin/env bash
# Scheduler unit test only: no browser, network or fixtures.
set -euo pipefail
tmp=$(mktemp -d "${TMPDIR:-/tmp}/pilotsuite-webkit-sharding-test.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
runner=scripts/check_candidate_webkit_acceptance.sh
mkdir "$tmp/bin"
cat >"$tmp/bin/node" <<'STUB'
#!/usr/bin/env bash
[[ $1 != "${SHARD_FAIL_TEST:-}" ]] || exit 17
# Canary needs the parent's unique case fixture root, not the global temp directory.
if [[ ${CHECK_SHARD_TMP:-0} == 1 ]]; then [[ $TMPDIR == */fixture-[123] ]]; fi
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
done
bash "$runner" >"$tmp/sequential.log"
sed -n 's/^\[acceptance-duration\] case=\([^ ]*\).*exit=0$/\1/p' "$tmp/sequential.log" | LC_ALL=C sort >"$tmp/observed"
diff -u "$tmp/expected" "$tmp/observed"
if SHARD_FAIL_TEST=scripts/test_native_session_handoff_browser.cjs CHECK_SHARD_TMP=1 bash "$runner" --parallel 3 >"$tmp/failure.log"; then
  echo 'Deliberate failing case was suppressed' >&2; exit 1
fi
grep -q 'case=native-session-handoff .*exit=17' "$tmp/failure.log"
sed -n 's/^\[acceptance-duration\] case=\([^ ]*\).*exit=[0-9][0-9]*$/\1/p' "$tmp/failure.log" | LC_ALL=C sort >"$tmp/observed"
diff -u "$tmp/expected" "$tmp/observed"
if bash "$runner" --shard 3 2 >/dev/null 2>&1; then echo 'Invalid shard accepted' >&2;exit 1;fi
printf 'PASS %d cases: sequential, exact two/three shard unions, isolated temp roots, deliberate exit 17 stays failing while all cases run.\n' "$(wc -l <"$tmp/expected")"
