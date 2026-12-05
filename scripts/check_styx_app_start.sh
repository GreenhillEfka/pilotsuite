#!/usr/bin/env bash
# Build/start check only. User-facing inference is verified on the existing HA app.
set -euo pipefail
image=${1:?usage: bash scripts/check_styx_app_start.sh IMAGE}
container=$(docker run --detach --platform linux/amd64 --network none "$image")
cleanup() {
  status=$?
  if (( status != 0 )); then docker logs --tail 40 "$container" >&2 || true; fi
  docker rm -f "$container" >/dev/null || true
}
trap cleanup EXIT

docker exec "$container" python -c '
import json
from time import monotonic, sleep
from urllib.request import build_opener, ProxyHandler

http = build_opener(ProxyHandler({}))
deadline = monotonic() + 40
while True:
    try:
        with http.open("http://127.0.0.1:8099/health", timeout=2) as res:
            assert res.status == 200
        with http.open("http://127.0.0.1:11434/api/tags", timeout=2) as res:
            names = {row["name"] for row in json.load(res)["models"]}
        assert names == {"qwen3:0.6b", "qwen2.5:1.5b"}, names
        print("App healthy; packaged Ollama lists both pinned models with no external network.")
        break
    except OSError:
        if monotonic() >= deadline:
            raise
        sleep(0.5)
'
