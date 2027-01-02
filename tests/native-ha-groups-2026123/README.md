# Native Home Assistant group contract, isolated test only

This public package holds 24 entirely synthetic, version-pinned native
Core tests and their standard-library qualification driver. It does not
contain household configuration, history, credentials, or PilotSuite
runtime modifications. It does not install or contact a real Home Assistant
instance or release any add-on. The separate 66 App+Core cases are not run
by this test-only workflow.

The only workflow trigger is a push on test/ha-groups-2026123-203; the
workflow requests contents: read, checks out only this test directory,
and does not retain checkout credentials. No pull request, deployment,
release, schedule or installation workflow is included. Do not merge this
experimental test branch into a product branch merely because the native
fixture checks succeed.

## Verified inputs

- Official Core [release 2026.12.3](https://github.com/home-assistant/core/releases/tag/2026.12.3)
  identifies [commit 88cf139e2cae5a6b00e7c4ee747b0cf28178b572](https://github.com/home-assistant/core/commit/88cf139e2cae5a6b00e7c4ee747b0cf28178b572).
  Both local tag and checkout head must resolve to that exact verified SHA.
- Python 3.14.11 meets the Core release requirement (>=3.14.2).
- The authentic Core and repository-local pytest-homeassistant packages
  are installed in a separate disposable venv from that exact checkout.
  The manifest records verified Core/plugin pins and original test hashes.
  No substituted fixtures or generic full pytest requirements installation
  with unqualified additional plugins. A missing required package or
  unexpected plugin causes a blocked result, not a bypass.
- GitHub Actions are pinned to full official release commit hashes:
  [checkout v7.0.1](https://github.com/actions/checkout/releases/tag/v7.0.1),
  [setup-python v7.1.0](https://github.com/actions/setup-python/releases/tag/v7.1.0),
  [upload-artifact v7.0.2](https://github.com/actions/upload-artifact/releases/tag/v7.0.2).

## Isolation and success conditions

Provisioning is permitted public dependency/source retrieval on a
GitHub-hosted disposable Ubuntu runner, with no supplied service
credentials. The native execution step is in a separate Linux network
namespace with only loopback, and runs unprivileged with a cleared
environment. The original Core fixtures additionally restrict sockets.
The runner never connects to an actual smart-home instance. If namespace
setup, dependencies, source identity or fixture provenance cannot be
verified, the job fails closed. No fallback to a less isolated run.

The package retains the reviewed seven baseline, sixteen read/preview
and one additional retained-visibility fixture tests, byte-identical.
The driver checks exact files and test identities and only adds new
fixture files to the disposable Core test checkout; it cannot overwrite
existing source tests. The staging script preserves only known generated
editable-install metadata outside the clean checkout. Unrecognized
changes remain a failure.

Expected evidence:
- separate local orchestration unit-test output, not a native pass;
- preflight result READY_NOT_EXECUTED (by design this exits 2);
- one subsequent native run with NATIVE_24_PASSED, exact 24 collected
  and passed native case identities, original bootstrap provenance,
  passing process status, 24 clean terminal passes, valid JUnit and
  recorded artifact hashes. Anything else leaves qualification blocked.
- retained proof includes only explicit provisioning/collector/pytest
  logs, JUnit XML and the two result JSON files, not temporary Home
  or full system snapshots.

Even a later 24/24 does not establish a safe PilotSuite member-options
writer, atomic concurrent-change protection, complete consumer graphs,
or any real HA/Store release acceptance. The native hide/reload and
visibility counterexamples are intentional experiments in disposable
in-memory synthetic fixtures only. No configured home is modified.

Local layout, original test digests, pinned manifest and shell/YAML
syntax have been checked. The actual Actions provisioning / upstream
Core execution is not yet demonstrated; the CI run is the requested
qualification experiment. The explicit test-only branch must stay
separate from main.
