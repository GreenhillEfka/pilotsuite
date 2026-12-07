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
| `qwen3:4b-instruct-2507-q4_K_M` (preferred for Offline Assist) | `0edcdef34593eac1aa2be9c7d06c432dcf81945adca5eca2f27662c18f168ba0` |

From the exact repository checkout (requires network during build and space
for the approximately 4 GB model bundle plus base and build cache):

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
normal authenticated Ingress: verify the exact 4B model is selectable and save
it as local primary without a fallback. Check a free-form synthetic question in
German through the native Assist agent, cold and warm response time, startup
time and memory pressure on the target. A reply from a smaller bundled model or
an isolated start check is not a substitute for installed 4B acceptance.
