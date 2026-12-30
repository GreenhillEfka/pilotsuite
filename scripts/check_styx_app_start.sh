#!/usr/bin/env bash
# Build/start check only. User-facing inference is verified on the existing HA app.
set -euo pipefail
image=${1:?usage: bash scripts/check_styx_app_start.sh IMAGE}
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
manifests="$repo/pilotsuite/model-bundle/manifests"
container=$(docker run --detach --pull never --platform linux/amd64 --network none --env SUPERVISOR_TOKEN=synthetic-ci-only "$image")
cleanup() {
  status=$?
  if (( status != 0 )); then docker logs --tail 40 "$container" >&2 || true; fi
  docker rm -f "$container" >/dev/null || true
}
trap cleanup EXIT

docker exec "$container" python -c '
import hashlib
import json
from pathlib import Path
import re
import sys
from time import monotonic, sleep
from urllib.request import build_opener, ProxyHandler

http = build_opener(ProxyHandler({}))
deadline = monotonic() + 40
while True:
    try:
        with http.open("http://127.0.0.1:8099/health", timeout=2) as res:
            assert res.status == 200
        with http.open("http://127.0.0.1:11434/api/tags", timeout=2) as res:
            names = [row["name"] for row in json.load(res)["models"]]
        assert names == ["qwen3:4b-instruct-2507-q4_K_M"], names
        break
    except OSError:
        if monotonic() >= deadline:
            raise
        sleep(0.5)

# Tags alone can succeed even if a cached image contains different GGUF bytes.
root = Path("/opt/ollama-models")
verified = {}
for name, expected in zip(("qwen3/4b-instruct-2507-q4_K_M",),
                          sys.argv[1:], strict=True):
    manifest = (root / "manifests/registry.ollama.ai/library" / name).read_bytes()
    if hashlib.sha256(manifest).hexdigest() != expected:
        raise ValueError(f"Packaged manifest does not match source: {name}")
    data = json.loads(manifest)
    for entry in [data["config"], *data["layers"]]:
        digest, size = entry["digest"], entry["size"]
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", digest):
            raise ValueError(f"Invalid packaged blob digest: {digest}")
        if digest not in verified:
            blob = root / "blobs" / digest.replace(":", "-")
            with blob.open("rb") as stream:
                if "sha256:" + hashlib.file_digest(stream, "sha256").hexdigest() != digest:
                    raise ValueError(f"Packaged blob digest mismatch: {name} {digest}")
            verified[digest] = blob.stat().st_size
        if verified[digest] != size:
            raise ValueError(f"Packaged blob size mismatch: {name} {digest}")
assert {p.name for p in (root / "blobs").iterdir()} == {d.replace(":", "-") for d in verified}
assert [p.relative_to(root).as_posix() for p in (root / "manifests").rglob("*") if p.is_file()] == [
    "manifests/registry.ollama.ai/library/qwen3/4b-instruct-2507-q4_K_M"
]
print(f"App healthy. Only Qwen3 4B Instruct and {len(verified)} verified offline blobs are present.")
' "$(sha256sum "$manifests/qwen3/4b-instruct-2507-q4_K_M" | cut -d ' ' -f1)"

# Exercise the packaged s6 entrypoint, not a docker exec environment. The
# isolated synthetic value must reach only the app and must never be logged.
log=$(docker logs "$container" 2>&1)
grep -Fxq 'PilotSuite: HA app environment present' <<< "$log"
if grep -Fq 'synthetic-ci-only' <<< "$log"; then exit 1; fi
echo 'App received the synthetic Supervisor environment through s6.'
