#!/usr/bin/env bash
# Explicit diagnostic only. This must NEVER satisfy the mobile-webkit release gate.
set -euo pipefail
umask 077
diagnostic_started=$SECONDS
D=$(cd -- "$(dirname -- "$0")" && pwd)
BASE=672665bfe194a06ece0671d2b47ae6c77e5e4cff
PLAN=01b59f0b8d10f67f4ff9526074c406c1dbe038b884106de00e110a82e296f16f
hash() { sha256sum "$1" | cut -d' ' -f1; }
[[ $(hash "$D/plan.json") == "$PLAN" && $(hash "$D/cases.sh") == ef3b06f2305a982260051780d24897d57d786365a47416e663078f7ec8072730 && $(hash "$D/receipts.py") == d0017a0950c10dd4b81ad977393dfa823db5967d07547fe21cf4e6a73155ccf5 ]]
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
if [[ $tranche == a ]]; then "$HA_PROTOCOL_PYTHON" -IBS scripts/current_hue_preview/qualify_lab.py --verify; fi
PYTHONDONTWRITEBYTECODE=1 "$PYTHON" -B scripts/current_hue_preview/verify_source.py
# Source-only check: exact committed plan, old roster and unchanged pinned product/fixture files.
PYTHONDONTWRITEBYTECODE=1 "$PYTHON" "$D/test_static.py" --candidate "$candidate"
report=$(mktemp -d "${TMPDIR:-/tmp}/pilotsuite-current-diagnostic.XXXXXXXX"); chmod 700 "$report"; : > "$report/raw.tsv"; : > "$report/receipts.tsv"; : > "$report/components.tsv"; mkdir "$report/component"
trap 'rm -rf -- "$report"' EXIT
# Runtime commit and new candidate tree, fixed plan and base tree. No raw fixture values.
printf '[diagnostic-identity] commit=%s tree=%s base=%s plan=%s tranche=%s\n' "$candidate" "$(git rev-parse 'HEAD^{tree}')" "$BASE" "$PLAN" "$tranche"
declare -A completed_status=()
record_case() {
 local id=$1 limit=$2 status=0 original digest log; shift 2
 if (( SECONDS-diagnostic_started+limit+5+10 > 890 )); then printf '[current-diagnostic] %s HOLD_BUDGET\n' "$id"; return 1; fi
 log="$report/$id.log"; [[ ! -e $log ]] || return 2
 printf '[current-diagnostic] %s start\n' "$id"
 if timeout --signal=TERM --kill-after=5s "${limit}s" "$@" > "$log" 2>&1; then status=0; else status=$?; fi
 original=$status; digest=$(hash "$log")
 printf '%s\t%s\t%s\n' "$id" "$original" "$digest" >> "$report/raw.tsv"
 if "$PYTHON" -B "$D/receipts.py" check "$D/plan.json" "$id" "$log" "$original" "$tranche"; then status=0; else status=$?; fi
 printf '%s\t%s\t%s\t%s\n' "$id" "$original" "$status" "$digest" >> "$report/receipts.tsv"
 completed_status[$id]=$status
 return "$status"
}
source scripts/ci_collect.sh
source "$D/cases.sh"
if ci_finish; then :; else printf 'One or more exact diagnostic executions RED.\n'; fi
bash scripts/check_ci_candidate.sh "$candidate"
# Always nonzero even if every selected case passed. Raw temporary logs are not published or uploaded.
"$PYTHON" -B "$D/receipts.py" summary "$D/plan.json" "$report" "$candidate" "$tranche"
exit 1
