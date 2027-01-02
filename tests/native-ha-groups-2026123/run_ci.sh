#!/usr/bin/env bash
# Intended only for the public, synthetic test-only GitHub-hosted CI job.
# No production HA URL, credentials, product code or release action.
set -euo pipefail

[[ "${GITHUB_ACTIONS:-}" == true ]]
[[ "${GITHUB_EVENT_NAME:-}" == push ]]
[[ "${GITHUB_REF:-}" == refs/heads/test/ha-groups-2026123-203 ]]
[[ "${RUNNER_OS:-}" == Linux ]]
: "${RUNNER_TEMP:?}" "${LAB_ROOT:?}"
suite="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
[[ "$LAB_ROOT" == "$RUNNER_TEMP"/ha-groups-2026123-* ]]
[[ ! -e "$LAB_ROOT" && ! -L "$LAB_ROOT" ]]
mkdir -m 700 "$LAB_ROOT"
mkdir -m 700 "$LAB_ROOT/provision-home" "$LAB_ROOT/provision-output"
core="$LAB_ROOT/core"
venv="$LAB_ROOT/venv"

# Read exactly the public verified pin from the reviewed manifest.
core_sha="$(python -B -c 'import json,sys; print(json.load(open(sys.argv[1]))["verified_upstream_commit"])' "$suite/manifest.json")"
[[ "$core_sha" == 88cf139e2cae5a6b00e7c4ee747b0cf28178b572 ]]
[[ "$(python -B -c 'import sys; print(".".join(map(str,sys.version_info[:3])))')" == 3.14.11 ]]

# Separate logs preserve provenance even if setup is blocked.
exec > >(tee "$LAB_ROOT/provision.log") 2>&1
echo "Native test-only lab; no PilotSuite application is imported."
python -B -m unittest discover -s "$suite" -p test_driver.py -v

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
  aiohasupervisor==0.11.0 probatio==0.13.0 anyio==4.16.0 --editable "$core" --editable "$core/packages/pytest-homeassistant"
"$venv/bin/python" -B -m pip check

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

# Runtime namespace: no network interface except loopback. Provisioning
# had public egress, native testing does not. Drop elevated privileges
# before pytest and pass no CI tokens/environment to the driver.
isolated() {
  sudo -n /usr/bin/unshare --net -- /bin/bash -c '
    set -euo pipefail
    uid="$1"; gid="$2"; home="$3"; binpath="$4"; shift 4
    /usr/sbin/ip link set dev lo up
    [[ "$(/usr/sbin/ip -o link show | wc -l)" -eq 1 ]]
    [[ -z "$(/usr/sbin/ip route show default)" ]]
    exec /usr/bin/setpriv --reuid "$uid" --regid "$gid" --init-groups --no-new-privs \
      /usr/bin/env -i HOME="$home" PATH="$binpath" LANG=C.UTF-8 "$@"
  ' bash "$(id -u)" "$(id -g)" "$LAB_ROOT/provision-home" "$venv/bin:/usr/bin:/bin" "$@"
}
driver=( "$venv/bin/python" -B "$suite/run_native_group_lab.py"
  --native-seven "$suite/test_pilotsuite_native_group_contract.py"
  --readpack "$suite"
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
