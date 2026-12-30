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
| `qwen3:4b-instruct-2507-q4_K_M` (only packaged model) | `0edcdef34593eac1aa2be9c7d06c432dcf81945adca5eca2f27662c18f168ba0` |

From the exact repository checkout (requires network during build and space
for the approximately 2.5 GB model bundle plus base and build cache):

```sh
docker buildx build --platform linux/amd64 --load --build-arg BUILD_ARCH=amd64 \
  -t pilotsuite:styx-check pilotsuite
bash scripts/check_styx_app_start.sh pilotsuite:styx-check
```

This is the same context and Dockerfile the Supervisor builds for the existing
App. The check starts the built image with neither network nor model mounts and
checks App health and verifies the single model against the checked-in
manifest, including every blob and the absence of additional weights. The
older 0.6B and 1.5B manifests are retained for historical reference outside
the image build context. Saved choices are left unchanged.

This checks local model availability. Chat, generated answers, startup time
and memory pressure on an installed HA system still require acceptance.
