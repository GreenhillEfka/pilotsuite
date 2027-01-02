#!/usr/bin/env bash
# Intended only for the public, synthetic test-only GitHub-hosted CI job with pinned product Gateway read tests.
# No production HA URL, credentials, product changes or release action.
set -euo pipefail

[[ "${GITHUB_ACTIONS:-}" == true ]]
[[ "${GITHUB_EVENT_NAME:-}" == push ]]
[[ "${GITHUB_REF:-}" == refs/heads/test/ha-groups-app-read-stage2-203 ]]
[[ "${RUNNER_OS:-}" == Linux ]]
: "${RUNNER_TEMP:?}" "${LAB_ROOT:?}"
suite="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
native_suite="$(cd "$suite/../native-ha-groups-2026123" && pwd -P)"
stage1_suite="$(cd "$suite/../native-ha-groups-app-read-203" && pwd -P)"
[[ "$LAB_ROOT" == "$RUNNER_TEMP"/ha-groups-app-read-stage2-203-* ]]
[[ ! -e "$LAB_ROOT" && ! -L "$LAB_ROOT" ]]
mkdir -m 700 "$LAB_ROOT"
mkdir -m 700 "$LAB_ROOT/provision-home" "$LAB_ROOT/provision-output"
core="$LAB_ROOT/core"
product="$LAB_ROOT/product"
venv="$LAB_ROOT/venv"
app_venv="$LAB_ROOT/app-venv"

# Read exactly the public verified pin from the reviewed manifest.
core_sha="$(python -B -c 'import json,sys; print(json.load(open(sys.argv[1]))["verified_upstream_commit"])' "$native_suite/manifest.json")"
[[ "$core_sha" == 88cf139e2cae5a6b00e7c4ee747b0cf28178b572 ]]
[[ "$(python -B -c 'import sys; print(".".join(map(str,sys.version_info[:3])))')" == 3.14.11 ]]

# Separate logs preserve provenance even if setup is blocked.
exec > >(tee "$LAB_ROOT/provision.log") 2>&1
echo "Native and product Gateway read test-only lab; no household or product write."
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
