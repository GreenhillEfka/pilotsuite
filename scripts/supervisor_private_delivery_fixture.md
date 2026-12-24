# Private Supervisor delivery diagnostic — not executed

This is an offline input contract and separately generated TEST source artifact,
**not a hosted fixture execution** and not deployment evidence. Run the local contract tests:

```sh
PYTHONPATH=pilotsuite python scripts/test_supervisor_private_delivery_contract.py
```

The existing `check_core_private_maintenance_enrollment.py` proves genuine
isolated Core/Store actor binding, real TLS, and retirement behavior, but its
`deliver()` writes a local options file and its `start()` starts an in-process
listener. Neither is real Supervisor delivery/startup. Never use them in a
hosted real mode or count a passed offline contract as a hosted result.

## Future separately authorized hosted fixture

- Fresh, disposable, isolated hosted runner, pinned Supervisor **2026.12.4**,
  actual Core **2026.12.2 or .3**, exact reviewed source commit and image.
  [Upstream pinned hosted Supervisor test](https://github.com/home-assistant/supervisor/blob/2026.12.4/.github/workflows/builder.yml)
  shows the disposable infrastructure path, not an available local instance.
  Do not point any diagnostic at a user's installation.
- Build a separate **test-only** image/manifest with fixed local app slug
  `ps_pair_fixture` (installed slug `local_ps_pair_fixture` and hostname
  `local-ps-pair-fixture`), only the two public pairing option fields, no
  production config mount/secrets, no broader permissions. A separate
  explicit fixture process must own the temporary certs and listener; the
  canonical production slug/host and disabled startup gates remain unchanged.
  Process-local fixture slug/host substitution may be necessary in native
  and App candidate modules, using actual Supervisor DNS/discovery, not a
  fake resolver or arbitrary host accepted from input.
- Independently observe exact current Supervisor/Core/App versions and
  attached started fixture identity. Extract only the scalar fields in
  `FixtureObservation`. The process generation is a fresh fixture nonce
  per start, independently corroborated by the actual Supervisor restart
  operation and running process lifecycle, not just a changed value in JSON.
- Prepare the existing public certificate offer using the actual Core
  synthetic nonowner human administrator and exact machine binding. Reuse
  the existing fixture's current normal refresh-token/`_principal` check,
  reader/unknown/system/other-session denial and durable enrollment Store.
  Machine permission to deliver options is **not** human authorization.
- Use `prepare_fixture_options()` only for this exact fixture. The trusted
  host controller later performs one supported options save then ordinary
  fixture App restart using the pinned Supervisor API:
  [pinned App options/restart handlers](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/api/apps.py),
  [pinned App lifecycle](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/apps/app.py).
  Check actual operation completion and new process identity; no direct write,
  mock, injection, or replacement of `/data/options.json` in real mode.
- Inside the actual test App, read the bounded **Supervisor-delivered**
  `/data/options.json` once; compare only the two allowed fields in memory
  using `check_fixture_delivery()`. Its return is always an offline
  consistency result, never an attestation of where bytes originated.
  Reuse candidate retirement CAS and exact mTLS read with fresh Core actor
  checks; require old option/context rollback and revoked session denied.
  Do not infer machine binding or human permission just because restart
  delivered a matching public option.
- Do not print/copy raw options responses, certificates, auth data, private
  Store, full Docker inspect output or environment, token/headers, or use
  verbose trace/secret-bearing artifacts. Record only narrow booleans and
  nonsecret test outcome. No production endpoint, manifest, permission,
  startup or release change. Actual missing infrastructure is a blocked
  test, not a simulated pass; do not broaden permissions or contact live HA.

The offline adapter deliberately has no real CLI mode. The production
manifest has neither public pairing option field nor startup listener.
A successful hosted test-only transport would not itself approve adding
those production fields or activating the gates.

## Local source artifact (no Docker build / no Supervisor runtime)

The separate generator now packages only an exact committed source allowlist,
the existing four dormant transport modules, their small dependencies/static
handbook, pinned base and wheel lock, plus the test-only fixed-host entry source
from the same exact committed Git tree. Older sources lacking the fixture hook
are refused rather than supplemented from the working tree.
It does not include the production App manifest/startup, HA configuration, real
option file, weights, credentials or private keys. Example local preparation
(no install/start):

```sh
parent=$(mktemp -d)
python scripts/build_supervisor_private_test_artifact.py \
  --commit <exact-40-hex-reviewed-source> \
  --run-id <new-32-hex-disposable-run-id> \
  --output "$parent/ps_pair_fixture"
PYTHONPATH=pilotsuite python scripts/test_supervisor_private_test_artifact.py
```

The generated JSON-as-YAML manifest declares only the two blank public options,
fixed TEST slug, architecture amd64, manual boot; no exposed host ports, broad
mounts, HA/Supervisor/admin API, ingress or household integration. The receipt
contains exact member hashes and explicit false hosted/human proof. Each
artifact directory is exclusively created under a private temporary parent.
The pinned Supervisor 2026.12.4 `SCHEMA_APP_CONFIG` accepted the generated
manifest offline. The Docker image has **not** been built or started here.

The entry source rejects normal source-tree invocation; it requires the exact
generated image path and fixed fixture hostname (the pinned Supervisor
`apps/model.py:hostname` and `docker/app.py:run` set this), exact public field
roster and a freshly owned test-data marker. It reads actual `/data/options.json`
only; it never creates, overwrites or injects that file. A blank first start in
an empty test data directory may provision a synthetic identity through the
existing factory; otherwise it only loads that exact existing identity.
Changed options alone cannot initialize/admit a retirement record: without a
matching independently admitted record it prepares only the public listener.
A private candidate reads **synthetic** fixture summary rows only, not a real
App data file. This process-local fixture gate override exists only inside the
generated TEST executable, not the normal app source/startup. Startup writes
a bounded process-generation status file in the fixture runtime directory;
it intentionally reports neither real Supervisor nor human-authority proof,
and does not prove a socket successfully bound or served a request.

The actual hosted controller still needs independently observed Supervisor
delivery, DNS/discovery, restart/container generation, current synthetic Core
nonowner human authority and explicit fixture-only retirement CAS. The start
hook deliberately has no action or network enrollment interface and no
automatic admission from the delivered public options. Do not mount real App
data, extract broad options or environment, use Docker socket in App, or
weaken permission if the isolated harness cannot establish genuine delivery.

## Separate startup receipt and local listener consistency

`supervisor_private_fixture_listener.py` is a test-only loopback controller.
Its receipt check requires the exact source/run, one new expected generation
relative to the controller's prior snapshot, owner-private directory and
0600 regular no-follow receipt, exact JSON fields and false hosted/human
proofs. The startup receipt can match even when no listener exists.

A separate bounded HTTPS GET of the existing versioned public
`manifest.json` verifies the fixture hostname and isolated CA, the pinned
actual TLS server leaf, exact reviewed manifest bytes, App instance, version,
protocol and expected cards digest. Neither private options nor client
credentials are read or sent. The result reports `startup_receipt_matches`
and `listener_matches` separately. Even when both match, the public manifest
has no boot nonce, so `process_proof`, `supervisor_proof` and
`human_authority_proof` are all **false**. Actual new container/process and
socket ownership still require an independently observed hosted lifecycle.

Run `PYTHONPATH=pilotsuite:scripts python scripts/test_supervisor_private_fixture_listener.py`
for a real locally created synthetic TLS publisher with absent/stopped socket
negatives, malformed/stale receipt, exact current committed source artifact
and mismatched digest/instance/leaf negatives. This is not a Supervisor run,
image build, deployment or human authorization proof.
