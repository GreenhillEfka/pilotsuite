#!/usr/bin/env bash
# Explicit isolated candidate-image fixture, never a Supervisor upgrade.
set -euo pipefail
image=${1:?usage: bash scripts/check_stable_publisher_image.sh IMAGE}
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
tmp=$(mktemp -d)
volume=""
container=""
next=""
cleanup() {
  status=$?
  if [[ -n "$container" ]]; then docker rm -f "$container" >/dev/null || true; fi
  if [[ -n "$volume" ]]; then docker volume rm "$volume" >/dev/null || true; fi
  if [[ -n "$next" ]]; then docker image rm "$next" >/dev/null || true; fi
  rm -rf -- "$tmp"
  exit "$status"
}
trap cleanup EXIT
id_a=$(docker image inspect --format '{{.Id}}' "$image")
version_a=$(docker image inspect --format '{{index .Config.Labels "io.hass.version"}}' "$image")
[[ "$id_a" =~ ^sha256:[a-f0-9]{64}$ ]]
[[ "$version_a" =~ ^0\.1\.0-alpha\.([1-9][0-9]{0,3})$ ]]
version_b="0.1.0-alpha.$((10#${BASH_REMATCH[1]}+1))"
[[ "$version_b" =~ ^0\.1\.0-alpha\.[1-9][0-9]{0,3}$ ]]
# Docker creates an anonymous disposable named volume. No household mount,
# secret-forwarding environment, exposed port, extra capabilities or network.
volume=$(docker volume create)
test -n "$volume"
docker run --rm -i --pull never --platform linux/amd64 --network none \
  --mount "type=volume,source=$volume,target=/data" --entrypoint python "$id_a" \
  - a "$version_a" "$version_b" < "$repo/scripts/check_stable_publisher_image.py"
# A separate local-only derivative represents a next App image; fixed source
# version/layout changes are fixture metadata, not a released Alpha build.
# No registry pull or new package dependency.
candidate="pilotsuite:ci-presentation-$(basename "$tmp" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9-')"
if docker image inspect "$candidate" >/dev/null 2>&1; then
  echo "Disposable fixture tag collision" >&2; exit 1
fi
next="$candidate"
cat > "$tmp/Dockerfile" <<'DOCKER'
ARG BASE_IMAGE
FROM ${BASE_IMAGE}
ARG NEXT_VERSION
LABEL io.hass.version="${NEXT_VERSION}" org.opencontainers.image.version="${NEXT_VERSION}"
RUN python -c 'import json,os,re; from pathlib import Path; v=os.environ["NEXT_VERSION"]; p=Path("/opt/pilotsuite/pilotsuite/__init__.py"); s=p.read_text(); n,count=re.subn(r"^VERSION = \"[^\"]+\"$",lambda _: "VERSION = "+json.dumps(v),s,flags=re.M); assert count==1; p.write_text(n); p=Path("/opt/pilotsuite/pilotsuite/web/native-presentation-layout.json"); x=json.loads(p.read_text()); x["density"]="standard" if x["density"]=="compact" else "compact"; x["order"]=list(reversed(x["order"])); p.write_text(json.dumps(x))'
DOCKER
# The existing runner has a locally loaded candidate tag. Verify the exact
# ID before and after the derivative build; never use an external base ref.
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$id_a" ]]
docker build --network none --pull=false --platform linux/amd64 \
  --build-arg "BASE_IMAGE=$image" --build-arg "NEXT_VERSION=$version_b" \
  --iidfile "$tmp/image-id" --tag "$next" "$tmp"
[[ $(docker image inspect --format '{{.Id}}' "$image") == "$id_a" ]]
id_b=$(docker image inspect --format '{{.Id}}' "$next")
build_digest=$(cat "$tmp/image-id")
[[ "$id_b" =~ ^sha256:[a-f0-9]{64}$ && "$id_a" != "$id_b" && "$build_digest" =~ ^sha256:[a-f0-9]{64}$ ]]
[[ $(docker image inspect --format '{{index .Config.Labels "io.hass.version"}}' "$id_b") == "$version_b" ]]
printf 'Local candidate image A: %s %s\nLocal fixture derivative B: %s %s\nDocker build result ID: %s\n' "$version_a" "$id_a" "$version_b" "$id_b" "$build_digest"
docker run --rm -i --pull never --platform linux/amd64 --network none \
  --mount "type=volume,source=$volume,target=/data" --entrypoint python "$id_b" \
  - b "$version_b" "$version_a" < "$repo/scripts/check_stable_publisher_image.py"
# Start the unmodified normal CMD of derivative B with valid existing identity.
# The separate gate must remain false, no publisher listener or identity write.
container=$(docker run --detach --pull never --platform linux/amd64 --network none \
  --mount "type=volume,source=$volume,target=/data" "$id_b")
docker exec "$container" python -c '
from time import monotonic,sleep
from urllib.request import build_opener,ProxyHandler
http=build_opener(ProxyHandler({})); deadline=monotonic()+40
while True:
    try:
        with http.open("http://127.0.0.1:8099/health",timeout=2) as response:
            assert response.status==200
        break
    except OSError:
        if monotonic()>=deadline:raise
        sleep(.5)
'
docker exec -i "$container" python - check-default "$version_b" "$version_a" \
  < "$repo/scripts/check_stable_publisher_image.py"
echo "PASS ordinary network-isolated App startup health without starting the staged publisher"
