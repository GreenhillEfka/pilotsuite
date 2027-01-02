# Stage 2: four genuine native+product Gateway read subset tests

Separate test overlay on the previously qualified Stage 1 test commit
`638fbdd041fa435246b3d917cdcc80fe5e68d9df`. Workflow is exclusively
triggered on pushes to `test/ha-groups-app-read-stage2-203`. The branch
contains tests only, not product changes, production access, or releases.

The previous separate run 53312811254 passed 24 native tests and seven
product read projections. These two exact test stages are **re-executed
first** in the same disposable lab; Stage 2 runs only after both passes
have been independently checked. HA Core 2026.12.3 is pinned to
`88cf139e2cae5a6b00e7c4ee747b0cf28178b572`, tree
`f8acf2f6ed4339d4d5f0892394c280404efd0252`. Public product source is pinned
to commit `ee4728bb5260d1be2e6fbc58bc007f4dda0ab049`, tree
`7897bc42bf1ba805d665f4ea9238aa1d332de97e`.

## Independent runtime separation

Core and product have different pinned aiohttp dependencies:
Core 3.14.5, product 3.13.5. Both runtimes use Python 3.14.11; only the
product venv uses the latter package. Stage 1's eight exact source files
and eleven additional Stage 2 Git blobs are verified from the same
public product commit. No product files are included or changed by this
overlay and no second full product checkout is created. Stage 1
materializes eight files. Only after Stage 1 succeeds, offline sparse
checkout expands to precisely 19 cached, SHA256-verified files, using
no Git protocol. Product runtime is the separately provisioned product
venv, not the Core pytest venv.

Public package/source provisioning is separated from execution. The
tests run unprivileged in loopback-only namespaces without a default
route or inherited CI credentials. The product subprocess connects
solely to the genuine in-process native Core fixture WebSocket with
the fixture-created token on stdin. The native auth/owner, registry,
snapshot, and zone-services code is exercised, not substituted with
fake product responses. A forwarding guard permits only read commands
bounded to the synthetic fixture. It refuses write and preview commands
before transmission; the actual observed request/reply trace is retained.
No credential value is emitted in a trace. No options-save capability is
added. No connection to a household or other installation.

## Four exact backend cases and evidence limit

- N06/direct: native literal rule reference is reported from the actual
  product Gateway and is not misrepresented as global completeness.
- N06/same_rule: one native rule appears once in its consumer list even
  if the group's value occurs in trigger and condition.
- N09/read: real snapshot, house reference and presence source inspection
  produce no write plan, native config/state changes or actuation.
- N09/fixture_consumer: identical no-effect read, then an independent
  synthetic input change proves the real native consumer can actuate the
  artificial sentinel. This control is after the protected read window.

Independent native manifests and Core event/dispatcher observations check
that the read changes neither registry, rules, group options nor live
states. The final result requires four exact Collector and JUnit IDs,
the authentic upstream pytest bootstrap, clean terminal result, same
source tree and four separate evidence artifacts. A failure remains
unqualified. Only specific synthetic proof artifacts are retained for
seven days.

A successful `STAGE2_GATEWAY_4_BACKEND_CASES_PASSED` certifies the four
new backend cases only. It does NOT certify native Options read/preview
adapter, browser UI, atomic group membership changes, deployment or any
complete App+Core qualification gate. All 66 full variants remain open.
