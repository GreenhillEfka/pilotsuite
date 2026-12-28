# WebKit acceptance workload and bounded CI budget

PilotSuite runs the integrated candidate against native, packaged App and actual
synthetic Ingress fixtures. The existing six CI job identities are unchanged.
There is no change to genuine Core coverage, the Chromium job, source checkout
identity, individual test assertions, or permission gates.

## Measured workload (local, not a GitHub runner benchmark)

- Candidate `fa8ee1bc07445c19dd2d05fb185ec42cab9a7894`: all 106 acceptance groups
  completed successfully. The local log started at 07:04:06.7849 and last wrote
  at 07:18:10.6179 CET on 23 December 2026, approximately 843.8 seconds (14m04s).
  The process had no deliberate pauses; there was concurrent local Python and
  version testing for its first ~122 seconds and occasional other browser work.
- An earlier 87-group local run measured approximately 765.6 seconds (12m46s).
- At the next exact candidate `f68026b5a26b6bdc0be37dc8b6d6743c02ac91e6`, the
  manifest contained 112 groups, including distinct desktop/mobile and
  native/packaged/actual App cases. A 10-minute step cap was shorter than the
  observed successful integrated workloads.

The integrated step now has a **25-minute** budget; the overall WebKit job has
**45 minutes** for dependency setup, legacy suites, integrated acceptance,
version attestation, genuine Core and native ZIP checks. These are maximum
budgets rather than delays. Each acceptance invocation retains the existing
90-second process timeout and 5-second kill grace. A failed/timed-out case
still fails the step immediately; no retry or `continue-on-error` is added.
The manifest emits case name, elapsed seconds, exit status, and a final
completion/timing summary, without printing command arguments or environment
values.

## Exact duplicate invocations removed

Each item remains once in the integrated manifest with the same WebKit engine,
fixture and widths. The older WebKit step previously repeated it with no
distinct assertion mode:

| Removed older invocation | Retained acceptance case |
| --- | --- |
| `test_hermes_preset_browser.cjs` | `hermes-preset-gated` |
| `test_native_styx_text_panel_browser.cjs` | `native-styx-text-gated` |
| `test_brain_motion_routes_browser.cjs` | `motion-route-history` |
| `test_native_habitus_settings_recorder_browser.cjs` | `habitus-recorder-status` |
| `test_finite_motion_learning_browser.cjs` | `finite-motion-learning` |

Repeated legacy App fixture calls have distinct explicit environment flags and
are intentionally kept. Native and Chromium/WebKit coverage is also not a
duplicate merely because the same filename appears in different jobs.

No concurrency/sharding change is introduced without a resource and isolation
measurement. The manifest's normal invocation still runs every case, in order,
against the same candidate checkout.

## Optional parallel synthetic acceptance

Run the unchanged sequential gate with
`bash scripts/check_candidate_webkit_acceptance.sh`. On a runner with enough
memory, increase it locally with
`bash scripts/check_candidate_webkit_acceptance.sh --parallel 2` or
`--parallel 3`; CI can opt in via the repository variable
`PILOTSUITE_WEBKIT_ACCEPTANCE_PROCESSES` (unset means sequential). Start with two
processes and compare the actual CI duration and memory, not a local mock run.
The separate genuine Core tests remain unchanged.

`--list` lists public case labels without running a browser. `--shard 2 3`
runs only the second third for local debugging, not full acceptance.
The parallel parent requires every expected case result exactly once and every
return code zero; each worker has its own temporary directory and log. The
current reviewed PR208 roster has 177 labels (59 each in three shards), not
177 duplicate invocations of the same fixture. An early failed case now emits
its public label, shard, elapsed seconds and exit status immediately, without
waiting for a slower sibling's terminal raw log. Raw logs and exact final
receipt checks remain unchanged. The scheduler channel is closed for actual
fixture processes; command arguments and environment values are not copied
into progress records. The version and scheduler canaries run in the existing
source/unit gate, without browser, HA, or network activity.

The repository variable still defaults to one. Use the existing opt-in value
2 for a controlled same-candidate comparison of actual WebKit wall time and
resource peaks, with all 177 exact receipts and teardown verified. Try 3 only
if two workers are resource-safe and the observed improvement warrants it. A
stub scheduler test proves early failure visibility and unchanged coverage,
not browser throughput. Do not claim a speedup or change the default before
an actual runner benchmark. No new top-level jobs or release-gate changes.
