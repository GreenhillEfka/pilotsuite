#!/usr/bin/env bash
# Explicit diagnostic only. This must NEVER satisfy the mobile-webkit release gate.
set -euo pipefail
umask 077
diagnostic_started=$SECONDS
D=$(cd -- "$(dirname -- "$0")" && pwd)
BASE=d59ce643c27629b6c24a4977c5818cbdbb953c9b
PLAN=20e274bce9c416ac1487e70cf4bc53bf5c225518ae8891bb7a25ffd0dba7f30f
hash() { sha256sum "$1" | cut -d' ' -f1; }
[[ $(hash "$D/plan.json") == "$PLAN" && $(hash "$D/cases.sh") == c4e2df2096b8c64419925353cc2212f072e06f591f8bd21a195b0f6eb7dd4a65 && $(hash "$D/receipts.py") == 1dab761fe038b947e97f96dbca3e12957b93c80da82320be8f086d485836484c ]]
if [[ $# == 1 && $1 == --list ]]; then cat "$D/cases.sh"; exit 0; fi # inventory only
[[ $# == 3 && $1 == --execute && $2 =~ ^[0-9a-f]{40}$ && $3 =~ ^(a|b)$ ]] || exit 2
candidate=$2; tranche=$3
bash scripts/check_ci_candidate.sh "$candidate"
# No self-referential candidate hash: parent exact reviewed product+fixture tree,
# diagnostic commit exact clean HEAD, and only enumerated adapter paths may differ.
[[ $(git rev-parse 'HEAD^1^{tree}') == "$BASE" ]]
expected=$'M\t.github/workflows/ci.yml\nA\tscripts/current_direct_preview/cases.sh\nA\tscripts/current_direct_preview/plan.json\nA\tscripts/current_direct_preview/receipts.py\nA\tscripts/current_direct_preview/run-opt-in.sh\nA\tscripts/current_direct_preview/test_static.py'
[[ $(git diff --name-status --no-renames HEAD^1 HEAD | LC_ALL=C sort) == $(printf '%s\n' "$expected" | LC_ALL=C sort) ]]
[[ $(bash scripts/check_candidate_webkit_acceptance.sh --list | sha256sum | cut -d' ' -f1) == 7d8f4029d8b4ca4e3aa300cfdab01d8874b3530b251584a8e3713f4ca918de75 ]]
for variable in $(compgen -v); do
 case $variable in PILOTSUITE_TEST_*|PILOTSUITE_EXPECT_*|PILOTSUITE_LEGACY_*|PILOTSUITE_EDITOR_TEST_*|PROBE_WIDTH|PILOTSUITE_QA_WEB_GENERATION|PILOTSUITE_QA_FAILURE_RECEIPT)
  printf 'HOLD: inherited fixture selector must be absent.\n' >&2; exit 1;; esac
done
export PILOTSUITE_BROWSER_ENGINE=webkit
# Both interpreters must be the exact setup action PATH and its dedicated Core venv.
primary_python=$(command -v python)
[[ $(command -v "${PYTHON:-python}") == "$primary_python" ]]
case "${HA_PROTOCOL_PYTHON:-.ha-webkit-env/bin/python}" in
  .ha-webkit-env/bin/python|"$PWD/.ha-webkit-env/bin/python") ;;
  *) printf 'HOLD: unexpected Core interpreter selector.\n' >&2; exit 1;;
esac
export PYTHON="$primary_python"
export HA_PROTOCOL_PYTHON="$PWD/.ha-webkit-env/bin/python"
[[ -x $HA_PROTOCOL_PYTHON ]]
# Normalize resolver to the exact already-installed package the actual fixture imports,
# not the lab's optional PLAYWRIGHT fallback. No package code is executed here.
PILOTSUITE_PLAYWRIGHT=$(node - <<'NODE'
const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
try{
 const local=createRequire(path.join(process.cwd(),'scripts/test_app_direct_stock_cockpit_browser.cjs'));
 const resolved=fs.realpathSync(local.resolve('playwright'));
 for(const name of ['PILOTSUITE_PLAYWRIGHT','PLAYWRIGHT'])if(process.env[name]&&fs.realpathSync(local.resolve(process.env[name]))!==resolved)throw Error('mismatch');
 console.log(resolved);
}catch{console.error('HOLD: Playwright resolver mismatch or unavailable');process.exitCode=1;}
NODE
)
export PILOTSUITE_PLAYWRIGHT; unset PLAYWRIGHT
node scripts/check_app_direct_lab.cjs
# Source-only check: exact committed plan, old roster and unchanged pinned product/fixture files.
PYTHONDONTWRITEBYTECODE=1 "$PYTHON" "$D/test_static.py" --candidate "$candidate"
report=$(mktemp -d "${TMPDIR:-/tmp}/pilotsuite-current-diagnostic.XXXXXXXX"); chmod 700 "$report"; : > "$report/receipts.tsv"; : > "$report/components.tsv"; mkdir "$report/component"
trap 'rm -rf -- "$report"' EXIT
# Runtime commit and new candidate tree, fixed plan and base tree. No raw fixture values.
printf '[diagnostic-identity] commit=%s tree=%s base=%s plan=%s tranche=%s\n' "$candidate" "$(git rev-parse 'HEAD^{tree}')" "$BASE" "$PLAN" "$tranche"
declare -A completed_status=()
record_case() {
 local id=$1 limit=$2 status=0 log; shift 2
 if (( SECONDS-diagnostic_started+limit+5+10 > 890 )); then printf '[current-diagnostic] %s HOLD_BUDGET\n' "$id"; return 1; fi
 log="$report/$id.log"; [[ ! -e $log ]] || return 2
 printf '[current-diagnostic] %s start\n' "$id"
 if timeout --signal=TERM --kill-after=5s "${limit}s" "$@" > "$log" 2>&1; then status=0; else status=$?; fi
 if "$PYTHON" "$D/receipts.py" check "$D/plan.json" "$id" "$log" "$status" "$tranche"; then status=0; else status=$?; fi
 printf '%s\t%s\t%s\n' "$id" "$status" "$(hash "$log")" >> "$report/receipts.tsv"
 completed_status[$id]=$status
 return "$status"
}
source scripts/ci_collect.sh
source "$D/cases.sh"
if ci_finish; then :; else printf 'One or more exact diagnostic executions RED.\n'; fi
bash scripts/check_ci_candidate.sh "$candidate"
# Always nonzero even if every selected case passed. Raw temporary logs are not published or uploaded.
"$PYTHON" "$D/receipts.py" summary "$D/plan.json" "$report" "$candidate" "$tranche"
exit 1
