# Explicit hosted Supervisor 141 TEST fixture (blocked until independently pinned)

**Local draft for independent review, not a workflow launch or product change.** Source base is the already-public Alpha141 `bf82d659de7623ef54629288f684cc0f54d20a85`, tree `42d98a790d6c3b98d8a76dd94945a586f1b071fc`. No private next-only source is transferred. Only these eight new test/controller/doc/workflow files are allowed; canonical App/native product and existing workflows remain byte-identical. The image lock still intentionally contains null digests in this executable-source review. The exact official Linux/amd64 manifests and platform config digests were independently verified through the public read-only GHCR probe; see the pinned digest section below. The local cloud has no Docker/socket. Do not change the lock until this exact source/patch is independently reviewed; after that, review the lock-only successor with the exact source/tree/file hashes separately. The workflow's **unique diagnostic branch push is the deliberate execution trigger**; do not push it as a preview. No default branch/normal release changes.

## Pinned upstream interfaces and resources

* [Supervisor 2026.12.4 builder lines 202–349](https://github.com/home-assistant/supervisor/blob/2026.12.4/.github/workflows/builder.yml#L202-L349) runs on ephemeral Ubuntu with privileged Supervisor and writable host Docker socket, host D-Bus and runtime/machine-ID mounts. Controller accepts only fresh GitHub-hosted amd64 VM, exact repo/diagnostic branch push, local default Docker socket, no pre-existing containers or runtime/config directories, reviewed immutable image lock, minimum 15 GB free, 4 CPU/7 GB RAM. No self-hosted runner, household, external Docker endpoint or persistent credentials. Privilege belongs to the disposable Supervisor bootstrap only; test App remains protected with no API/host config/mount/port authority. Checkout contents-read, no credential persistence, no package publishing, no job artifact, no raw container/log/env/Store upload; VM destroyed at teardown, stop only exact owned Supervisor container if created.
* [Version file](https://github.com/home-assistant/version/blob/master/stable.json) stable currently selects Core2026.12.2, not required `.3`; beta entry listed `.3`. In fresh Supervisor only, pre-pull immutable expected Core digest, verify actual deployed image config hash, and use supported `ha core update --version 2026.12.3` if initial bootstrap differs. Initial disposable Core restart for fixture source/setup happens **before** synthetic actor creation. Exact native workspace and build source are copied from public Git object, independently checked. No household installation/restart. Source `.3` static APIs verified; actual host not yet observed.
* [Core 2026.12.3 hassio/websocket_api.py](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/hassio/websocket_api.py#L102-L144) stock admin `hassio/api`; [Supervisor v1 App endpoints](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/api/__init__.py#L728-L741); [options and restart](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/api/apps.py#L329-L371). No generic endpoint from stdin: only fixed fixture install/start/options/restart/info plus store reload. Synthetic stock owner and separate nonowner admin/reader created via stock onboarding and stock credential/PKCE login, normal access token kept only in the actual disposable Core controller memory. The nonowner actor performs all Supervisor operations and existing native Store/mTLS operations on one actual WS, no relogin. Native zone plus native backend build and Core version checked on that same socket before/after each phase; independent host observes actual Core container ID/image/PID/StartedAt unchanged through the two App-only restarts.
* **Genuine declared discovery without broadening permissions:** [Supervisor DockerApp Unix socket mount/env, lines 230–241 and 434–455](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/docker/app.py#L434-L455) supplies own socket even with hassio_api:false, [security permission rules](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/api/middleware/security.py#L93-L103) allow declared discovery in official API, and [set_discovery](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/api/discovery.py#L81-L100) enforces manifest service. The test-only App helper calls exact `GET /addons/self/info` and `POST /discovery` via `/run/supervisor/api/supervisor.sock` and never copies a token. Manifest unchanged, API permissions false; protected/host/API flags positively checked. Actual official returned UUID is independently read by actual Core `get_supervisor_client().discovery.get`, exact service, slug, UUID, App version/hostname, started/not detached, CA and actual TLS leaf validated. No invented UUID, DNS patch, mocked options or direct write. If official discovery record disappears across restart, stop rather than invent or re-enroll. [DockerApp hostname/DNS](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/docker/app.py#L683-L732) and [Supervisor local Apps path](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/config.py#L36-L43) bind actual runtime, local store `apps/local` in fresh data. Actual Core DNS resolution must match independent App IP; inspect only narrow container scalars, require nonprivileged non-host App, positive AppArmor and no port bindings. No AppArmor relaxation on failure.

## Actual execution phases in source (not run)

`supervisor_hosted_controller.py` uses the existing public test-only source generator, stores original immutable source separate from an explicit staged copy adding `hosted_app_probe.py` and one startup witness hook. All staged file bytes have a separate digest roster. Native source copied from `git show` exact public commit; separate fixture-only custom integration `ps_hosted_pair_probe` registers bounded test commands while production readiness gates stay false. A small certificate fixture function is copied from existing public helper; private keys remain 0600 under disposable Core 0700 directory. App private identity stays 0700/0600. No user secret, ordinary App source, house data or native production listener brought into the test.

1. Genuine blank App install/start via stock Core admin WS. Actual Docker birth/image/host/DNS and startup receipt, no preexisting retirement or effective candidate. App's own official discovery creates UUID; Core independently receives and checks that actual record and server TLS pin. Reader and unpaired private request denied. Prepare offer from actual Core actor and exact fixture-local client cert. No key/token on public path.
2. Three separate witnesses: (a) actual Supervisor options save then `/addons/.../info` exact two public fields checked in memory, digest only returned; (b) actual fixture start reads Supervisor-delivered `/data/options.json` and emits digest from the **already-read** values in its own new process; (c) validated effective candidate revision and separate admitted flag derived by actual parser/retirement logic during that startup. App process/container birth and boot generation must change; instance, CA and leaf remain retained. Same Core actor socket and independently observed Core process unaffected. Existing startup receipt predates socket bind; validate actual DNS, actual TLS leaf and later actual mTLS, not receipt alone. `/run` may be freshly allocated after restart: retain previous generation ledger in host memory, verify current owned process receipt and reject old generation, never synthesize previous files. `wait_app` polls only read-only readiness; actual scope/proof mismatch then stops.
3. Native Store enroll is explicit exact human current-session CAS. Candidate delivery alone cannot admit; after native enroll but before App ledger admit actual private request denied. App ledger `initialize` is a confined fixture-only host subprocess (fixed command, exact snapshot/revision/run ID, captured App container ID, bounded stdin public scalars, before/after exact container birth, no broader enrollment API); user authority remains independent from Supervisor machine permission. Explicit App CAS receipt, second normal App-only restart, compare retained identity and actual effective startup/admission. Native Core checks current discovery and TLS again and same actor. Actual mTLS summary must be exact one **synthetic** row, reader denied. Host independently checks Core process birth unchanged. Actual private listener is the existing dormant factory instantiated only inside this test image.
4. Exact App retirement revoke CAS, actual same-session private read denied, old *still delivered* exact public option revision cannot re-admit (no automatic retry, verify retirement generation remains2), native Store revoke and actual read denied again. No third App restart/actual post-restart replay claimed. Actor-role demotion separately tested in earlier isolated fixture, not this hosted candidate. Full App-origin archives remain separate, because payload synthetic, no claimed product or real home. If any step is unknown or fails, stop and only print fixed stage booleans; never log raw options, certs, tokens, private SQLite, environment or entire Docker inspect. No default release gates or new UI.

## Verification and limitations

Current offline executable guard/staging tests 6/6 PASS, existing offline delivery contract4/4 PASS, existing exact-current pinned App Python3.14 loopback TLS listener3/3 PASS. These are not hosted run results. The historical artifact test on prior checkout has two errors from missing old private historical Git objects; no test weakening or replacement with invented roots. The initial local public GHCR anonymous read failed for both exact tags (URLError); a subsequent separate public GHCR probe independently established the pinned manifests/configs below. The source-review lock still intentionally refuses before any Docker action, even in hosted workflow. The unique push-triggered workflow is only draft; **never send until independent source/security review, exact digest resolution and explicit root authorization**. Expected 25–45 minutes hosted, timeout60, based on upstream job not measured; actual hosted runner privilege and AppArmor availability must be confirmed. No host-specific launch/restart today, no real Core/App lifecycle result, no production activation.

## Independent-review hardening before any hosted transfer

The null lock now also contains `review: null`. A later separately reviewed **lock-only** child must name the exact independently reviewed executable source commit/tree and SHA-256 for every seven non-lock file. Runtime verifies HEAD has exactly that sole parent, only lock path changed in child, source is descended from exact public `bf82d659`, only the eight permitted new paths differ, and every non-lock file's bytes match both reviewed Git object and working tree. Actual local disposable Git object test exercises correct successor, altered tree/file hash, changed checkout and non-lock successor denial. These self-checks do not independently authenticate a reviewer or a workflow that someone has already altered; root must verify exact final commit/tree/lock and authorize the unique diagnostic-branch transfer before the privileged job can run. Environment flags are additional guards only, not authorization.

The immutable App build now copies audit-only original and staged source receipts, manifest and Dockerfile into `source-meta/` alongside the fixed actual runtime source/lock. Host computes the exact 18-member staged hash roster from its independently generated artifact. For every actual App birth, the host uses a read-only fixed in-container hash operation addressed to the exact container ID, rejects extra or symlink files within the fixture-only root, compares every member hash to host roster, verifies the source receipts and actual Docker image config ID, and retains that exact image ID across both ordinary App restarts. It emits only the verified image digest; no private data, keys, options or metadata payload. Native probe checks the actual loaded native module file provenance in the copied Core directory as well as native build/zone read. After TLS/discovery/Store awaits and before every result the actual `_principal` is revalidated to the same current nonowner admin, exact refresh/socket/source and active native workspace. No same-actor claim from stale initial context.

Mount verification uses only four scalar fields per actual mount (type, source, destination, RW), never full inspect. Based on pinned [Supervisor DockerApp mount declaration](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/docker/app.py#L434-L474), [`MOUNT_DEV`](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/docker/const.py#L166-L172), [App path definitions](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/apps/app.py#L905-L945) and [socket folder constant](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/apps/app.py#L154-L158), only `/dev` RO, exact fixture `/data` RW and official own Supervisor socket RO are required, plus optional source-less `/dev/shm` tmpfs. Any other bind/mount, duplicate, host namespaces, capability or device addition is denied. These restrictions are intentionally narrower than general Supervisor App support. If an actual pinned runner has additional unexpected mounts or unsupported protection, stop; no relaxation. Current pure guards **8/8** green, real local Git test included; hosted execution remains blocked before Docker by the unresolved lock. No role, archive, actual runtime or publication claim follows from these local tests.

## Final isolation guard and upstream incompatibility

The strict guard additionally requires private stock PID/IPC/UTS values, exact sole `hassio` network membership, no added capabilities or device grants/requests/cgroup rules, and the expected `docker-default` or exact fixture AppArmor profile. It rejects every unconfined seccomp/AppArmor option and unrecognized security option. Network mode may retain `default` because stock [DockerManager](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/docker/manager.py) attaches hassio and removes the default bridge separately. Crucially, pinned [DockerInterface.security_opt](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/docker/interface.py) explicitly supplies `seccomp=unconfined`, and DockerApp inherits it. Thus the strict default guard is incompatible with the stock fixture. It remains unchanged for any observation outside the completed isolated hosted preflight; do not launch merely to reproduce the known rejection or otherwise disable the guard. The same pinned DockerManager `_run` additionally declares a per-container read-only `/run/cid` file mount. The pinned [config.py](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/config.py) fixes the external folder to `cid_files`; the guard requires exactly the fixture’s own `/tmp/supervisor/data/cid_files/app_local_ps_pair_fixture.cid` → `/run/cid` read-only bind, not a directory or another container file. No altered Supervisor or alternative runtime is assumed. The offline negative tests explicitly include the stock disabled-seccomp option; they establish rejection, not genuine hosted success.

**Explicit isolated-stock selection, awaiting independent exact source and
lock review.** The bounded stock-policy path has been authorized for this
fresh disposable hosted test only. Pure `exact-stock-disposable` validates
exactly the official mandatory `seccomp=unconfined` option, with the expected
confined `docker-default` AppArmor profile and no other security options, or
exact named fixture profile and only its matching official AppArmor option.
It preserves the namespace/network/device/mount/source/birth guards,
including the exact own read-only CID mount. It does not claim seccomp
confinement. The normal `app_snapshot` and `wait_app` defaults remain strict.
Only after the existing complete fresh-runner preflight, exact public source
and reviewed lock-only ancestry, the approved immutable image digests, the
actual current Docker context `default` with local Unix socket, empty
container/runtime inventory and resource checks, does the controller return
its internal stock observer for all three actual App births and the final
retired snapshot. There is no environment, command-line or lock policy
selector. Any other profile/options/mount or failed guard stops the test.
The trust boundary is the new ephemeral GitHub-hosted VM, with no household,
private source, persistent credentials or user data. No change to production,
release or the stock Supervisor source. This document and null-lock source
do not launch a job or prove a running App profile.

## Independently resolved official image pins

Public read-only GHCR [probe run 51581606960](https://github.com/GreenhillEfka/pilotsuite/actions/runs/51581606960),
job 159424753053, established Linux/amd64 manifest and config digests;
no image layers were executed by that probe.

| Official stock image | Manifest digest | Platform config digest |
|---|---|---|
| Supervisor 2026.12.4 | `sha256:500a8ab77152a959dc6288ee651e0993a99a15a58030308ea77e96bba9ba0e28` | `sha256:7aee141ec6403889facb305e8a500d094d773dba051835c45cc7cf2edaf121d0` |
| Core qemux86-64 2026.12.3 | `sha256:5c8c10f319f16418232cb09f2dc2b0c72050a4a2a1dd2c162121598dfbd1fa44` | `sha256:6ef425ef53246e66bbc631247684467693e1fdc7acc7cb637b316c6852cb7ff6` |

The isolated stock observer requires the lock's exact digests above,
not merely valid-looking SHA syntax. Separate lock-only review must name
this exact independently reviewed executable source commit/tree and all
seven non-lock file hashes; the root must verify the exact final
transfer and authorize the unique diagnostic branch. Offline preflight
tests cover the strict default, wrong image digest, local/self-hosted
environment, foreign active Docker context, nonlocal endpoint, existing
containers/runtime, missing review and insufficient resources. These
are unit checks with no Docker execution, not hosted evidence.

## Docker image store identity (hosted correction)

The second actual isolated run `51663705063` passed preflight and the
Supervisor manifest pull, then failed at the classic config-ID comparison,
before Core pull or Supervisor creation. Docker Engine's documented
[containerd image store](https://docs.docker.com/engine/storage/containerd/)
reports `overlayfs` and `driver-type io.containerd.snapshotter.v1`;
[Moby's containerd inspect](https://github.com/moby/moby/blob/master/daemon/containerd/image_inspect.go)
uses the target descriptor digest as its engine image ID. The actual failed
run did not expose the observed ID, so the backend remains unproven until
the next exact execution. Classic `overlay2` still requires the exact locked
config digest. Containerd requires the exact locked single-platform manifest
ID, manifest descriptor (not index), Linux/amd64, and exact immutable
repository digest. The earlier independent raw GHCR proof cryptographically
binds that immutable manifest to the pinned config digest; this correction
adds no registry credential, private containerd socket, daemon
reconfiguration, mount or fallback. Any unknown store or mismatch stops.

Both actual stock Supervisor/Core births must match the attested engine ID
and, on containerd, the exact platform manifest descriptor using Docker's
public [container inspect API](https://github.com/moby/moby/blob/master/api/docs/CHANGELOG.md).
Core restart retains the newly attested birth, and later same-birth checks
remain unchanged. The generated fixture App has no independent public config
pin: its verified 18-file source roster and equal engine ID across ordinary
restarts remain required; its receipt now precisely calls that field
`image_engine_id` rather than `image_config_digest`. No index-based ID or
new image digest is admitted for stock Supervisor/Core.
