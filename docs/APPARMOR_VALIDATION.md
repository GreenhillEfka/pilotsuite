# Host protection and the Home Assistant security rating

## Alpha 147 Core grant

The installed admin Ingress application uses the official Core App API for state, registry, history, events, confirmed services and creation of reviewed HA automations. Supervisor management and the Auth API stay disabled. Core credentials stay in the App process and are removed from the environment before launching the local model. The action catalog can have broad effects. Confirmations are limited to the active HA owner and bound to the current Ingress context. AppArmor stays enabled. Deployment and household verification require their own evidence.

## Historical descriptions

## Direct App candidate for Alpha 146

The image starts `pilotsuite_runtime.py` over admin Ingress. The manifest explicitly
disables `homeassistant_api`, `hassio_api` and `auth_api`. The user connects their
HA account separately. The source checks verify the manifest and image command.
Actual confinement and the installed Ingress flow still require an isolated run.
The reference below describes the previous runtime, including its proxy and models.

## Historical host review

**Status: source review only. No custom policy is loaded or shipped.** Reviewed the current next-version source based on `cf173971cebe4fb6e6c2ea588cb07632cad6d7dc`. Existing `apparmor: true` remains enabled, with no `pilotsuite/apparmor.txt`. No household, installed Supervisor configuration, credential, provider, or kernel policy was accessed or changed. The Supervisor's normal read-only `/dev` bind does not establish a need for extra device permissions.

## What the store rating actually means

Home Assistant's [rating reference](https://contributors.home-assistant.io/apps/reference/security-rating/) and Supervisor [2026.12.4 exact implementation](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/apps/utils.py) start from five points. Current PilotSuite source qualifies for the two-point ingress bonus; no custom profile is supplied, so the additional point is not justified. **Expected configuration score: 7/8**, not a new installed measurement or a security certification. A properly loaded and enforcing fitted profile could qualify for 8/8 at installation. The Store can display the lower pre-install score until that profile is loaded. Signature points or experimental/Ingress labels are not interchangeable badges to accumulate. Do not broaden privilege, add unused hardware, or disable protection for appearance.

The Supervisor's [app model](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/apps/model.py) distinguishes default, disabled and installed custom profile; its [Docker implementation](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/docker/app.py) selects custom confinement only when available, and may fall back to unconfined on hosts without AppArmor. A high score is not proof of actual enforcement. Protection mode is a separate Supervisor control; leave it enabled, including for development. It does not convert an HA API credential into a restricted or read-only token. In particular, `homeassistant_api: true` permits Core administrative access through the proxy regardless of `hassio_api`, and is necessary for the current intended API integration. PilotSuite's explicit user permissions/scopes and action restrictions remain the software boundary; AppArmor limits operating-system resources rather than per-entity/API operations. Neither replaces the other.

## What the next candidate needs at runtime

These are code-derived **requirements to verify**, not an observed AppArmor allowance set. Source: `pilotsuite/config.yaml`, `Dockerfile`, `run.sh`, `pilotsuite/core/settings.py`, `pilotsuite/app.py`, `bundled_ollama.py` and the referenced optional transports.

| Component | Required resources to confirm in disposable container | Explicitly unnecessary / do not grant merely for a badge |
| --- | --- | --- |
| Base and launcher | Pinned HA Alpine Python base; `/run.sh` launches Python via the base `with-contenv`/Bashio chain (`init: false`). Confirm exact shell, dynamic loader, Python executable, standard library/site-packages, runtime environment, CA/NSS/timezone files, read-only application code `/opt/pilotsuite/**`; logs on stdout/stderr. | Arbitrary exec, unrestricted root filesystem read/write, making S6 directories writable without proving they are used. Standard S6 guide is not an exact measurement of this `init:false` entry point. |
| Python persistent state | App-private `/data` read/write, `/data/options.json` read only as options source, SQLite files and journal/WAL/SHM/locks, atomic replacement of local JSON/preferences, bounded audit logs, migration and restart. `styx-provider-secrets` is excluded from backup; secrets and options must never leave the container merely to qualify a profile. | HA config `/config`, `/homeassistant`, `/share`, backup volume, other apps' data, host filesystem or database mounts. HA Recorder is queried through HA source/authorization, not opened as a host DB file. |
| HTTP, DNS and WebSocket | Ingress/watchdog TCP 8099; normal Supervisor/Core API via `ws://supervisor/core/websocket`; current fixed ingress peer `172.30.32.2` and authenticated read requests. DNS and CA/TLS support. Optional Hermes catalogue (explicit local trusted HTTPS `homeassistant.local:8443`, fixed supervisor `/info` and Core user revalidation). Actual canonical browser fallback auth and reconnection must still work. | No published host port, host network, network admin/raw capability, blanket external provider fallback, or Supervisor manager/admin API role. Profile is not a substitute for application allowlists or an egress firewall. |
| Private Unix APIs | Local publication/atlas optional paths under `/data/atlas-native` and `/data/atlas-product`; AF_UNIX bind/connect and exact socket ownership only where product code enables them. Supervisor 2026.12.4 can mount the app-specific `/run/supervisor/api/supervisor.sock` and `/run/supervisor/core/core.sock` paths read-only; existing product uses TCP proxy and should not gain a new machine identity or extra access by virtue of the mount. Confirm actual mounted paths and need before allowing socket traffic ([pinned constants](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/docker/const.py)). | Any Docker/host socket, other app IPC, blanket `/run/**` write. Noncanonical lab-only sockets do not justify product permissions. |
| Bundled CPU-only Styx/Ollama | `/usr/bin/ollama`, `/lib64/ld-linux-x86-64.so.2`, `/opt/styx/glibc/**`, `/usr/lib/ollama/**` including model runner if packaged, `/opt/ollama-models/**` read-only and memory mapping; sandbox `/tmp/pilotsuite-ollama-*` owned by UID/GID 65534 (parent creates/chowns), local `127.0.0.1:11434`, process group signals TERM/KILL and child reaping, standard `/dev/null`, OS CPU/memory introspection and random source as observed. No inherited Supervisor token, proxy/account variables. | No GPU or extra device/host access, executable writable model directory, unrestricted `/proc/**` or `/sys/**`, no model-process access to `/data/options.json`, `/data/styx-provider-secrets/**`, `/run/secrets/**` or HA/Supervisor sockets. Require a separate child profile with no inherited parent broad I/O rights. |
| Native HA integration | Runs inside Home Assistant **Core**, outside the PilotSuite App container; own native code and HA permission/recorder service checks remain in force. | AppArmor profile for App must not be advertised as protection for the Core custom integration. No separate native installation or host security change in this review. |

`bundled_ollama.py` deliberately sets child identity, environment, offline model path, and no-cloud setting but these application safeguards alone are not kernel enforcement. Profile should retain the child privilege reduction rather than introduce `CAP_SYS_ADMIN`, broad ptrace access or full `file,` on the Python/child profiles. On target AppArmor/kernel combinations ordinary network rules may not express exact endpoint restrictions; do not claim DNS/port confinement from socket-family permissions. Test prohibited child egress separately. If the target kernel cannot constrain child egress to this use case, retain the default profile rather than promise enforcement or request broad privileges. Core proxy rights remain administrative even when host resources are confined.

## Verification gate before adding a custom profile

1. Establish an isolated, credential-free HA OS/Supervisor target with AppArmor enabled, same 2026.12.4 Supervisor / Core 2026.12.3, same amd64 pinned image and app source. Record image digest, exact source tree, kernel AppArmor feature ABI, parser version and existing Docker default profile. Also validate a supported lower Core path as appropriate. Do not probe a household device or use a real API/provider key. No kernel changes in this audit environment: `apparmor_parser`, its abstractions and a usable AppArmor security filesystem are unavailable; Docker/Podman are unavailable. No runtime enforcement proof exists here.
2. Inventory startup and normal paths using only the isolated test system. Prepare a tightly scoped top-level profile named `pilotsuite`, preserving attachment/deleted-file mediation and necessary launcher rights. Separate Ollama child profile with explicit transition and narrow model/temp/lib access. The [HA profile format](https://contributors.home-assistant.io/apps/guides/security/#apparmor) expects a single top-level profile; Supervisor [adjust_profile](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/utils/apparmor.py) renames that line to the actual installed slug. Disallow ambiguous top-level names and validate the adjusted bytes. Keep work-in-progress profile outside the app directory so Supervisor cannot load it on upgrade. Never rely on permissive `file,`, arbitrary `/**`, unconfined exec or `complain` in a shipped profile.
3. Run true parser on exact candidate bytes **without loading policy** (`apparmor_parser --skip-kernel-load --skip-cache <isolated-adjusted-profile>`; confirm flags on target parser, matching host abstraction set and ABI). A syntax pass alone proves nothing about confinement. Only within a dedicated, expendable VM/host authorized for policy changes, follow HA's documented development-only complain/audit process and narrow allowed paths based on actual calls. Do not install on a household host, remove Docker protections or disable protection mode to make tests pass.
4. Positive controls in that isolated host with candidate profile **enforcing**: cold startup, health and Ingress; sign-in/reconnect and original HA session; zone/Brain reads, native rule/display, scoped read fixtures and simulated write boundaries; SQLite WAL/lock/migration/atomic preference changes; stop/start and clean cold backup/restore with fixture data, no credential archive; default bundled model load, private context, request/response, shutdown/second start and no orphan processes; successful local fake Hermes catalogue TLS and rejection of invalid trust, AF_UNIX optional publication reads only when enabled. Use actual App and native fixture paths, no fake capability. Record exact parser/model/provider/runtime logs (scrubbed). Repeat after base/Python/Ollama change.
5. Negative controls: from loaded candidate process/child obtain denied harmless synthetic access to unrelated app data, mapped-test forbidden file, model writes, arbitrary/untrusted executable paths, HA/API credential or socket access from child, Docker/raw device/host namespace access, and untrusted external network from child. Ensure host/AppArmor denial is actually due to policy rather than an absent test file or peer; distinguish Docker mount/namespace restriction, kernel AppArmor enforcement, and application policy. No actual household changes. For parent, demonstrate intended Core API is still reachable and no rights were broadened. Keep kernel-specific rules narrow and measurable. Confirm `docker inspect` and target kernel/proc label report the intended app-specific enforce profile, not `unconfined` or complain.
6. In the same disposable Supervisor exercise Store upgrade, startup/watchdog, valid profile failure and rollback to known-good previous protected release. Supervisor [install_apparmor](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/apps/app.py) reads repository policy and treats refused policy as failure; do not ship a syntax-only profile hoping automatic fallback. Confirm both Store/pre-install and installed score via read-only actual Supervisor data; an 8/8 claim only after actual profile presence, enforcing label and functional positive+negative evidence. Document verified exact commit and tested host. Do not create a new live release until this gate passes.

## Mandatory in-place upgrade and recovery proof

Pinned Supervisor 2026.12.4 [app update implementation](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/apps/app.py#L1247-L1304)
updates the candidate image first, stops a running app, persists the new
Store metadata and refreshes Ingress, and cleans old images before installing
the candidate AppArmor profile. The final block attempts to start the
previously running app again. It contains no explicit rollback of the
already-updated metadata/image on a profile failure. Its
[profile installation method](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/apps/app.py#L1391-L1423)
propagates read/load failures rather than intentionally falling back to
unconfined execution. Therefore a parser pass, clean install, or a successful
container creation is not sufficient evidence for an existing installation.
The failure mode might affect availability and must be demonstrated in an
expendable Supervisor target, never on a household system.

Before even considering shipping a custom policy, record the exact baseline
and candidate image digests, app version/tree, adjusted profile hashes,
kernel/ABI and Supervisor/Core version. Use only a disposable Supervisor and
synthetic configuration/options, no copied household data, provider secrets
or real devices. Create an App-only backup/snapshot and verify its scope,
completion and recovery availability before the upgrade; retain independent
access to the baseline image/repository artifact. Establish baseline running
readiness, existing default enforcement and dummy options/readable synthetic
data. Then:

- Upgrade the **already running** baseline to the valid candidate using the
  supported Supervisor Store update on that disposable system. Check the
  update job result, installed version, actual running container digest,
  kernel enforcement label and watchdog/startup state. Verify dummy options
  and data survived, authenticated read-only Core API and Ingress still work,
  unauthenticated access remains denied, and a bounded Styx response using a
  fixture local model/provider still succeeds. Check the other positive and
  negative confinement cases above; never disable protection mode or allow
  additional privilege merely to make startup pass.
- In a separate fresh baseline clone, deliberately introduce a candidate
  that is syntactically valid but rejects an essential harmless fixture
  startup operation, and separately exercise a profile-load refusal. Record
  the update result, actual image/metadata/profile/state, any watchdog
  behavior and recovery time. Do not assume which version is running or
  that Supervisor rolled back. Recover through the supported App-only
  backup/restore or verified previous app artifact without modifying Core
  or other apps; preserve the dummy options/data and recheck actual default
  enforcement, authenticated API/Ingress, readiness and fixture Styx.
- A failed or untested recovery, unavailable parser/enforcement environment,
  protection change, unconfined fallback, missing options/data or failed
  required function leaves the custom profile release gate closed. Evidence
  must identify the actual environment, exact artifacts, positive/negative
  results and recovery outcome; no 8/8 claim follows from a Store rating or
  from this written procedure alone.

## Current regression guard

`scripts/check_app_host_security.py` is a static manifest check in candidate CI: retains default requested confinement/admin ingress/required HA API, prohibits extra host privilege/port/mount/Supervisor role and blocks any custom `apparmor.txt` pending deliberate update after the above runtime gate. It cannot certify the installed host. No security score or extra badge has been implemented in the app. A future profile with real evidence requires revisiting this static guard; do not remove it simply to pass CI.
