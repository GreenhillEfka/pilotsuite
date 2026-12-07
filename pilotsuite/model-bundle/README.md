# Bundled Styx runtime (HA App, amd64)

The existing PilotSuite `pilotsuite` App owns this bundle. The Dockerfile
reuses the amd64 child digest of the Ollama image selected by the original
standalone chat packaging. Only the CPU runtime and its library dependencies
are copied into the existing Home Assistant base; NVIDIA/ROCm libraries are
not shipped. The Python App starts and stops the server as an unprivileged
child (`127.0.0.1:11434`, no model port published, `OLLAMA_NO_CLOUD=1`, clean
environment and temporary HOME). Model files are part of the image, not `/data`.

During **build only**, `fetch.py` retrieves public immutable blobs from
`https://registry.ollama.ai` (including its public CDN redirects). It verifies
the checked-in manifest SHA-256 and each blob's SHA-256 and byte count. The
build fails on missing or changed content. It does not resolve a floating model
tag at build or start time, and needs no Ollama account or credentials.

| Model | SHA-256 of packaged manifest |
| --- | --- |
| `qwen3:0.6b` | `6f76d4346c34ba89df6e137fb661b4bb4daf322c1151b6ef0dfda981070a851f` |
| `qwen2.5:1.5b` | `f2b0a490f661d58f20c4b98e5797ecf55e6e96293a88b71e96e7cc389f658f7e` |

From the exact repository checkout (requires network during build and space
for the approximately 1.4 GiB model bundle plus base and build cache):

```sh
docker buildx build --platform linux/amd64 --load --build-arg BUILD_ARCH=amd64 \
  -t pilotsuite:styx-check pilotsuite
bash scripts/check_styx_app_start.sh pilotsuite:styx-check
```

This is the same context and Dockerfile the Supervisor builds for the existing
App. The check starts the built image with neither network nor model mounts and
checks App health, Ollama's inventory, and the packaged manifests and blob
hashes against the source. It does not check generated answers. After updating
the existing App, verify the installed version and open **Mit Styx chatten** via
normal authenticated Ingress: both model options, German recommendations, and a
real answer to a synthetic question such as `Was ist 2+2? Antworte nur mit einer
Ziffer.` Verify that the reply identifies the selected local model. The isolated
start check is not a substitute for this installed-App check.
