#!/usr/bin/env bash
# Public test-only job: unchanged native/projection/Gateway predecessors, then a single isolated N10/393 observation.
# No production HA URL, credentials, product changes or release action.
set -euo pipefail

[[ "${GITHUB_ACTIONS:-}" == true ]]
[[ "${GITHUB_EVENT_NAME:-}" == push ]]
[[ "${GITHUB_REF:-}" == refs/heads/test/ha-groups-app-ui-203 ]]
[[ "${RUNNER_OS:-}" == Linux ]]
: "${RUNNER_TEMP:?}" "${LAB_ROOT:?}"
ui_suite="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
suite="$(cd "$ui_suite/../native-ha-groups-app-read-stage2-203" && pwd -P)"
native_suite="$(cd "$suite/../native-ha-groups-2026123" && pwd -P)"
stage1_suite="$(cd "$suite/../native-ha-groups-app-read-203" && pwd -P)"
[[ "$LAB_ROOT" == "$RUNNER_TEMP"/ha-groups-app-ui-203-* ]]
[[ ! -e "$LAB_ROOT" && ! -L "$LAB_ROOT" ]]
mkdir -m 700 "$LAB_ROOT"
mkdir -m 700 "$LAB_ROOT/provision-home" "$LAB_ROOT/provision-output" "$LAB_ROOT/public"
umask 077
# Keep all shell, subprocess, native/HTTP/browser/error logs and credentials
# within a disposable private runner. The only public artifact is a wholly
# enumerated result (numbers/status names), never a transport/session trace.
exec 3>&1 4>&2
exec >"$LAB_ROOT/private-run.log" 2>&1
native_count=0; stage1_count=0; stage2_count=0; phase=source_guard; audit=not_run
finish() {
  rc=$?
  trap - EXIT
  python -B "$ui_suite/public_summary.py" "$LAB_ROOT" "$native_count" "$stage1_count" "$stage2_count" "$phase" "$audit" "$rc" >&3 2>/dev/null || { echo "N10 BLOCKED: public result unavailable" >&3; rc=2; }
  exit "$rc"
}
trap finish EXIT
python -B "$ui_suite/check_overlay.py" "$ui_suite"
core="$LAB_ROOT/core"
product="$LAB_ROOT/product"
venv="$LAB_ROOT/venv"
app_venv="$LAB_ROOT/app-venv"

# Read exactly the public verified pin from the reviewed manifest.
core_sha="$(python -B -c 'import json,sys; print(json.load(open(sys.argv[1]))["verified_upstream_commit"])' "$native_suite/manifest.json")"
[[ "$core_sha" == 88cf139e2cae5a6b00e7c4ee747b0cf28178b572 ]]
[[ "$(python -B -c 'import sys; print(".".join(map(str,sys.version_info[:3])))')" == 3.14.11 ]]

# Separate logs preserve provenance even if setup is blocked.
phase=provision
echo "Native test-only lab; no household or product write."
# Refuse changed native driver/manifest and verify the Stage 1 fixture bytes
# before provisioning. Actual source is checked again inside each test stage.
python -B - "$stage1_suite" "$native_suite" "$suite" <<'PY_GUARD'
import hashlib,json,sys
from pathlib import Path
s,n,t=map(Path,sys.argv[1:])
m=json.loads((s/"stage1-manifest.json").read_text())
for name,key in (("run_native_group_lab.py","native_driver_sha256"),
                 ("manifest.json","native_manifest_sha256")):
    assert hashlib.sha256((n/name).read_bytes()).hexdigest()==m[key]
for name,digest in m["files"].items():
    assert hashlib.sha256((s/name).read_bytes()).hexdigest()==digest
z=json.loads((t/"stage2-manifest.json").read_text())
assert hashlib.sha256((s/"run_stage1.py").read_bytes()).hexdigest()==z["stage1_driver_sha256"]
assert hashlib.sha256((s/"stage1-manifest.json").read_bytes()).hexdigest()==z["stage1_manifest_sha256"]
for name,digest in z["files"].items():
    assert hashlib.sha256((t/name).read_bytes()).hexdigest()==digest
PY_GUARD
python -B -m unittest discover -s "$native_suite" -p test_driver.py -v
python -B -m unittest discover -s "$stage1_suite" -p test_stage1_driver.py -v
PYTHONPATH="$stage1_suite:$suite" python -B -m unittest discover -s "$suite" -p test_stage2_worker_guard.py -v

# Public upstream source, never the household or a production service.
env -i HOME="$LAB_ROOT/provision-home" PATH="$PATH" LANG=C.UTF-8 GIT_TERMINAL_PROMPT=0 \
  git -c credential.helper= clone --depth 1 --no-recurse-submodules \
  --branch 2026.12.3 https://github.com/home-assistant/core.git "$core"
[[ "$(git -C "$core" rev-parse HEAD)" == "$core_sha" ]]
[[ "$(git -C "$core" rev-parse 'refs/tags/2026.12.3^{commit}')" == "$core_sha" ]]
[[ -z "$(git -C "$core" status --porcelain --untracked-files=all)" ]]
[[ -z "$(git -C "$core" ls-files --others --ignored --exclude-standard)" ]]

# Separate venv. Install the two authentic, versioned packages editable so
# Python resolves the Core and native pytest bootstrap to the pinned source.
# Pinned direct test dependencies come from Core's package pyproject.
python -B -m venv "$venv"
env -i HOME="$LAB_ROOT/provision-home" PATH="$venv/bin:$PATH" LANG=C.UTF-8 \
  PYTHONDONTWRITEBYTECODE=1 PIP_CONFIG_FILE=/dev/null PIP_DISABLE_PIP_VERSION_CHECK=1 \
  "$venv/bin/python" -B -m pip install --no-input --no-cache-dir \
  --index-url https://pypi.org/simple \
  --constraint "$core/homeassistant/package_constraints.txt" \
  aiohasupervisor==0.11.0 probatio==0.13.0 anyio==4.16.0 websockets==16.0 --editable "$core" --editable "$core/packages/pytest-homeassistant"
"$venv/bin/python" -B -m pip check
# Product aiohttp is deliberately different from native Core's pin.
# Provision an independent app venv; do not install the product distribution
# or import product code until the loopback-only test namespace.
python -B -m venv "$app_venv"
env -i HOME="$LAB_ROOT/provision-home" PATH="$app_venv/bin:$PATH" LANG=C.UTF-8 \
  PYTHONDONTWRITEBYTECODE=1 PIP_CONFIG_FILE=/dev/null PIP_DISABLE_PIP_VERSION_CHECK=1 \
  "$app_venv/bin/python" -B -m pip install --no-input --no-cache-dir \
  --index-url https://pypi.org/simple aiohttp==3.13.5 websockets==16.0
"$app_venv/bin/python" -B -m pip check
"$venv/bin/python" -B -c 'import importlib.metadata as m; assert m.version("aiohttp")=="3.14.5"'
"$app_venv/bin/python" -B -c 'import importlib.metadata as m; assert m.version("aiohttp")=="3.13.5" and m.version("websockets")=="16.0"' 

# PEP 660 build may generate these two exact metadata directories in the
# fresh disposable checkout. Preserve (move, not delete) only these known
# new outputs if present, after proving they contain no tracked originals.
# Unknown files are not cleaned or ignored; the driver blocks on them.
for rel in homeassistant.egg-info packages/pytest-homeassistant/pytest_homeassistant.egg-info; do
  src="$core/$rel"
  if [[ -e "$src" || -L "$src" ]]; then
    [[ -d "$src" && ! -L "$src" ]]
    [[ -z "$(git -C "$core" ls-files -- "$rel")" ]]
    [[ ! -e "$LAB_ROOT/provision-output/$rel" ]]
    mkdir -p "$LAB_ROOT/provision-output/$(dirname "$rel")"
    mv -- "$src" "$LAB_ROOT/provision-output/$rel"
  fi
done

# Fetch only the exact independently reviewed PUBLIC product commit, and
# materialize only the eight Stage 1 source files at first. Prefetch the
# eleven additional exact Stage 2 blobs to the very same Git object cache.
# Never import product code during network-enabled provisioning.
product_sha=ee4728bb5260d1be2e6fbc58bc007f4dda0ab049
product_tree=7897bc42bf1ba805d665f4ea9238aa1d332de97e
product_url=https://github.com/GreenhillEfka/pilotsuite.git
product_git() {
  env -i HOME="$LAB_ROOT/provision-home" PATH="$PATH" LANG=C.UTF-8 GIT_TERMINAL_PROMPT=0 \
    git -c credential.helper= -C "$product" "$@"
}
mkdir -m 700 "$product"
product_git init --quiet
product_git remote add origin "$product_url"
product_git config remote.origin.promisor true
product_git config remote.origin.partialclonefilter blob:none
product_git fetch --depth 1 --no-tags --no-recurse-submodules --filter=blob:none origin "$product_sha"
product_git sparse-checkout set --no-cone --stdin <<'FILES'
/pilotsuite/brain_layout.py
/pilotsuite/ha_reference_roles.py
/pilotsuite/ha_rules.py
/pilotsuite/ha_time_policy.py
/pilotsuite/ha_user_data.py
/pilotsuite/ha_zone_helpers.py
/pilotsuite/member_view.py
/pilotsuite/requirements.txt
FILES
product_git checkout --detach "$product_sha"
[[ "$(product_git rev-parse HEAD)" == "$product_sha" ]]
[[ "$(product_git rev-parse 'HEAD^{tree}')" == "$product_tree" ]]
[[ -z "$(product_git status --porcelain --untracked-files=all)" ]]
[[ -z "$(product_git ls-files --others --ignored --exclude-standard)" ]]

# Prefetch and hash the exact additional public blobs only. No product
# imports, second checkout, branch following or network-enabled tests.
env -i HOME="$LAB_ROOT/provision-home" PATH="$PATH" LANG=C.UTF-8 GIT_TERMINAL_PROMPT=0 \
  python -B - "$product" "$suite/product-source-gateway.json" "$stage1_suite/product-source.json" <<'PY_BLOBS'
import hashlib,json,subprocess,sys
from pathlib import Path
repo=Path(sys.argv[1])
m=json.load(open(sys.argv[2])); p=json.load(open(sys.argv[3]))
assert m["product_commit"]==p["product_commit"]=="ee4728bb5260d1be2e6fbc58bc007f4dda0ab049"
assert m["product_tree"]==p["product_tree"]=="7897bc42bf1ba805d665f4ea9238aa1d332de97e"
assert len(m["files"])==19 and len(p["files"])==8
assert all(m["files"][name]==digest for name,digest in p["files"].items())
for name,digest in m["files"].items():
    assert name.startswith("pilotsuite/") and ".." not in name
    raw=subprocess.check_output(["git","-c","credential.helper=","-C",str(repo),"cat-file","blob",
                                 m["product_commit"]+":"+name],timeout=45)
    assert hashlib.sha256(raw).hexdigest()==digest,name
assert {str(x.relative_to(repo)) for x in (repo/"pilotsuite").rglob("*")
        if x.is_file() or x.is_symlink()}==set(p["files"])
print("Exact 19 public blobs cached; only 8 Stage 1 files materialized.")
PY_BLOBS
# Precache the additional exact source blobs, never execute them during egress.
env -i HOME="$LAB_ROOT/provision-home" PATH="$PATH" LANG=C.UTF-8 GIT_TERMINAL_PROMPT=0 PYTHONDONTWRITEBYTECODE=1 PYTHONPATH="$suite" \
  python -B "$ui_suite/expand_sparse_n10.py" prefetch "$product" "$suite/product-source-gateway.json" "$ui_suite/product-source-n10.json"

# Runtime namespace: no network interface except loopback. Provisioning
# had public egress, native testing does not. Drop elevated privileges
# before pytest and pass no CI tokens/environment to the driver.
isolated() {
  sudo -n /usr/bin/unshare --net -- /bin/bash -c '
    set -euo pipefail
    uid="$1"; gid="$2"; home="$3"; binpath="$4"; shift 4
    /usr/sbin/ip link set dev lo up
    [[ "$(/usr/sbin/ip -o link show | wc -l)" -eq 1 ]]
    [[ -z "$(/usr/sbin/ip -4 route show default)" ]]
    [[ -z "$(/usr/sbin/ip -6 route show default)" ]]
    exec /usr/bin/setpriv --reuid "$uid" --regid "$gid" --init-groups --no-new-privs \
      /usr/bin/env -i HOME="$home" PATH="$binpath" LANG=C.UTF-8 "$@"
  ' bash "$(id -u)" "$(id -g)" "$LAB_ROOT/provision-home" "$venv/bin:/usr/bin:/bin" "$@"
}
phase=native24
driver=( "$venv/bin/python" -B "$native_suite/run_native_group_lab.py"
  --native-seven "$native_suite/test_pilotsuite_native_group_contract.py"
  --readpack "$native_suite"
  --core-checkout "$core"
  --core-commit "$core_sha"
  --python "$venv/bin/python" )

# READY_NOT_EXECUTED deliberately returns 2, not a native pass.
set +e
isolated "${driver[@]}" --proof-dir "$LAB_ROOT/preflight"
preflight_rc=$?
set -e
[[ "$preflight_rc" -eq 2 ]]
"$venv/bin/python" -B - "$LAB_ROOT/preflight/result.json" <<'PY'
import json, sys
p=json.load(open(sys.argv[1]))
assert p["status"] == "READY_NOT_EXECUTED", p
assert p["native_expected"] == 24 and not p["app_adapter_qualified"]
PY

# A real native test-run is the only success path. If it blocks or fails,
# the workflow fails; proof files remain readable for diagnosis.
isolated "${driver[@]}" --proof-dir "$LAB_ROOT/native" --run || {
  for log in "$LAB_ROOT/native/translations.log" "$LAB_ROOT/native/collection.log" "$LAB_ROOT/native/native.log"; do
    if [[ -f "$log" ]]; then grep -E "^E +|^_+ ERROR" "$log" | head -40 || true; tail -n 100 "$log"; fi
  done
  exit 2
}
"$venv/bin/python" -B - "$LAB_ROOT/native/result.json" <<'PY'
import json, sys
p=json.load(open(sys.argv[1]))
assert p["status"] == "NATIVE_24_PASSED", p
assert len(p["passed_ids"]) == 24 and len(set(p["passed_ids"])) == 24
assert set(p["passed_ids"]) == set(p["collected_ids"])
assert p["app_variants_not_executed"] == 66 and not p["app_adapter_qualified"]
PY
native_count=24; phase=stage1_7

# Stage 1 only after the native result, bootstrap and exact 24 IDs pass.
# It re-verifies raw logs, JUnit, source identity and reuses the already
# generated English translations from the same isolated disposable lab.
stage=( "$venv/bin/python" -B "$stage1_suite/run_stage1.py"
  --native-package "$native_suite"
  --native-proof "$LAB_ROOT/native"
  --core "$core"
  --product "$product"
  --python "$venv/bin/python"
  --proof "$LAB_ROOT/stage1" --run )
isolated "${stage[@]}" || {
  for log in "$LAB_ROOT/stage1/collection.log" "$LAB_ROOT/stage1/stage.log"; do
    if [[ -f "$log" ]]; then grep -E "^E +|^_+ ERROR" "$log" | head -40 || true; tail -n 100 "$log"; fi
  done
  exit 2
}
"$venv/bin/python" -B - "$LAB_ROOT/stage1/result.json" "$stage1_suite/stage1-manifest.json" <<'PY_STAGE'
import json, sys
p=json.load(open(sys.argv[1])); m=json.load(open(sys.argv[2]))
assert p["status"]=="STAGE1_7_PROJECTION_PASSED",p
assert len(p["passed_ids"])==len(p["collected_ids"])==7
assert set(p["passed_ids"])==set(p["collected_ids"])==set(m["expected_pytest_ids"])
assert p["product_commit"]=="ee4728bb5260d1be2e6fbc58bc007f4dda0ab049"
assert p["product_tree"]=="7897bc42bf1ba805d665f4ea9238aa1d332de97e"
assert p["bootstrap_observed_in_collection"] and p["bootstrap_observed_in_execution"]
assert p["app_variants_not_executed"]==66 and p["app_adapter_qualified"] is False
PY_STAGE
stage1_count=7; phase=stage2_4

# Only after both proven test stages, expand the *same* sparse checkout
# within the loopback namespace. Every extra blob was already cached and
# independently bound to SHA256. Unexpected lazy fetch is disabled.
isolated "$venv/bin/python" -B "$suite/expand_sparse_stage2.py" \
  "$product" "$stage1_suite/product-source.json" "$suite/product-source-gateway.json"
stage2=( "$venv/bin/python" -B "$suite/run_stage2.py"
  --native-package "$native_suite" --native-proof "$LAB_ROOT/native"
  --stage1-package "$stage1_suite" --stage1-proof "$LAB_ROOT/stage1"
  --core "$core" --product "$product"
  --core-python "$venv/bin/python" --app-python "$app_venv/bin/python"
  --proof "$LAB_ROOT/stage2" --run )
isolated "${stage2[@]}" || {
  for log in "$LAB_ROOT/stage2/collection.log" "$LAB_ROOT/stage2/stage2.log"; do
    if [[ -f "$log" ]]; then grep -E "^E +|^_+ ERROR" "$log" | head -40 || true; tail -n 100 "$log"; fi
  done
  exit 2
}
"$venv/bin/python" -B - "$LAB_ROOT/stage2/result.json" "$suite/stage2-manifest.json" <<'PY_STAGE2'
import json,sys
p=json.load(open(sys.argv[1])); m=json.load(open(sys.argv[2]))
assert p["status"]=="STAGE2_GATEWAY_4_BACKEND_CASES_PASSED",p
assert len(p["collected_ids"])==len(p["passed_ids"])==4
assert set(p["collected_ids"])==set(p["passed_ids"])=={r["pytest_id"] for r in m["cases"]}
assert p["product_commit"]==m["public_product_commit"]=="ee4728bb5260d1be2e6fbc58bc007f4dda0ab049"
assert p["product_tree"]==m["public_product_tree"]=="7897bc42bf1ba805d665f4ea9238aa1d332de97e"
assert p["core_tree"]==m["core_tree"]=="f8acf2f6ed4339d4d5f0892394c280404efd0252"
assert p["bootstrap_observed_in_collection"] and p["bootstrap_observed_in_execution"]
assert set(p["backend_evidence_sha256"])=={r["evidence_file"] for r in m["cases"]}
assert p["full_app_variants_qualified"]==[] and p["full_app_variants_still_open"]==66
assert p["app_adapter_qualified"] is False
PY_STAGE2

stage2_count=4; phase=ui_provision
# Predecessors' drivers and exact tests completed unmodified. Provision the
# pinned frontend and actual browser separately, with public registry only;
# no live credentials, no product import or launch while egress is present.
# Normal Core bootstrap resolves default MFA plus default integration,
# mandatory/after/discovery dependencies. Earlier source-only pytest tests
# exercise a smaller scope, and the isolated runtime cannot fetch missing
# packages. Verify the exact pinned public source plan; install only absent
# official exact package pins here, never disable default MFA/skip_pip.
"$venv/bin/python" -B "$ui_suite/native_ui_dependencies.py" prepare "$core" \
  "$ui_suite/native-ui-bootstrap-plan.json" "$LAB_ROOT/provision-output/ui-missing-pins.txt"
mapfile -t ui_missing < "$LAB_ROOT/provision-output/ui-missing-pins.txt"
if (( ${#ui_missing[@]} )); then
  env -i HOME="$LAB_ROOT/provision-home" PATH="$venv/bin:$PATH" LANG=C.UTF-8 \
    PYTHONDONTWRITEBYTECODE=1 PIP_CONFIG_FILE=/dev/null PIP_DISABLE_PIP_VERSION_CHECK=1 \
    "$venv/bin/python" -B -m pip install --no-input --no-cache-dir --index-url https://pypi.org/simple \
    --constraint "$core/homeassistant/package_constraints.txt" "${ui_missing[@]}"
fi
"$venv/bin/python" -B "$ui_suite/native_ui_dependencies.py" verify "$core" "$ui_suite/native-ui-bootstrap-plan.json"
"$venv/bin/python" -B -m pip check
"$venv/bin/python" -B -c 'from importlib.metadata import version; assert version("homeassistant")=="2026.12.3" and version("home-assistant-frontend")=="20261125.7" and version("aiohttp")=="3.14.5"'
browser_deps="$LAB_ROOT/browser-deps"; mkdir -m700 "$browser_deps"
node_bin="$(command -v node)"; npm_bin="$(command -v npm)"
env -i HOME="$LAB_ROOT/provision-home" PATH="$PATH" LANG=C.UTF-8 npm_config_registry=https://registry.npmjs.org npm_config_userconfig=/dev/null \
  "$npm_bin" install --prefix "$browser_deps" --no-save --package-lock=false --ignore-scripts --no-audit --no-fund playwright@1.62.1
playwright="$browser_deps/node_modules/playwright"
"$node_bin" -e 'if(require(process.argv[1]+"/package.json").version!=="1.62.1")process.exit(1)' "$playwright"
env -i HOME="$LAB_ROOT/provision-home" PATH="$PATH" LANG=C.UTF-8 \
  "$node_bin" "$playwright/cli.js" install-deps webkit
env -i HOME="$LAB_ROOT/provision-home" PATH="$PATH" LANG=C.UTF-8 PLAYWRIGHT_BROWSERS_PATH="$LAB_ROOT/browser-cache" \
  "$node_bin" "$playwright/cli.js" install webkit

phase=source_expand
# All runtime execution remains in an unprivileged loopback-only namespace.
# Git protocols and lazy fetch disabled, existing 19 sources verified first.
isolated /usr/bin/env PYTHONPATH="$suite" GIT_NO_LAZY_FETCH=1 "$venv/bin/python" -B "$ui_suite/expand_sparse_n10.py" expand \
  "$product" "$suite/product-source-gateway.json" "$ui_suite/product-source-n10.json"
phase=boundary_tests
isolated "$node_bin" --test "$ui_suite/test_n10_host_boundary.cjs" "$ui_suite/test_n10_public_outcome.cjs"
isolated "$venv/bin/python" -B -m unittest discover -s "$ui_suite" -p test_public_summary.py -v
phase=n10_393
set +e
isolated /usr/bin/env \
  PS_STAGE3_TEST_IMPORT_PATH="$ui_suite:$suite:$stage1_suite" \
  PS_STAGE3_PRODUCT_REPO="$product" PS_STAGE3_PRODUCT_PYTHON="$app_venv/bin/python" HA_PROTOCOL_PYTHON="$venv/bin/python" \
  PILOTSUITE_PLAYWRIGHT="$playwright" PLAYWRIGHT_BROWSERS_PATH="$LAB_ROOT/browser-cache" GIT_NO_LAZY_FETCH=1 \
  /usr/bin/timeout --signal=TERM --kill-after=15s 12m "$node_bin" "$ui_suite/stage3_n10_393_browser.cjs" "$LAB_ROOT/n10-private"
n10_rc=$?
set -e
if [[ "$n10_rc" -eq 0 && -f "$LAB_ROOT/n10-private/N10-393-observed.json" ]]; then
  phase=trace_audit
  # Private structural audit; its exit 2 is not a pass. No rewriting the
  # 66-case native oracle or filtering additional real protocols to fit it.
  set +e
  isolated "$venv/bin/python" -B "$ui_suite/n10_capture_audit.py" --evidence "$LAB_ROOT/n10-private/N10-393-observed.json" >"$LAB_ROOT/n10-private/audit.log" 2>&1
  audit_rc=$?
  set -e
  if [[ "$audit_rc" -eq 2 ]]; then
    python -B - "$LAB_ROOT/n10-private/audit.log" <<'PY_AUDIT'
import json,sys
r=json.load(open(sys.argv[1]));assert r["status"]=="N10_STRUCTURAL_TRACE_ONLY_NOT_FULLY_QUALIFIED" and r["full_app_gate"] is False
PY_AUDIT
    audit=structural_only
  else audit=rejected; fi
else audit=not_reached; fi
# Explicitly fail closed: observation/structural-only never reduces 66.
exit 2
