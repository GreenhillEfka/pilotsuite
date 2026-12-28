# Actual method producer prototypes (inert evidence only)

These private source prototypes supplement the independently reviewed
`verify_receipts.py` V2; none of them is wired into the ordinary six CI
gates. The exact entrypoint manifest is unchanged: protected legacy 536,
current 542 (predecessor 540 paths plus two exact current-only Hue support source files; existing Temperature owner re-bound to cumulative Hue source and House current-only owner re-bound to the materialized mobile fixture, preserving all existing declaration sites). Five exact reviewed changed registered entries now require the independently pinned /3 actual old/current transition; the existing collectors are unchanged. Four known imperative whole-file Node entries are now separately classified in the existing /3 verifier (`node-command`); the generic wrapper-only rejection remains strict and `pinsFor` excludes these non-method entries. No full discovery or unit run is launched by these files
automatically. Only the test canaries in this directory execute tiny
synthetic fixtures.

## Python

`produce_unittest.py` provides `pins_for(manifest, source)`,
`SourceScope(root, pins, origin)`, `prepare(scope, entries,
discover_all=...)`, and `execute(scope, rows, expected_cases, assigned,
origin)`. Current and archive roots/explicit origins are distinct. `prepare` returns an opaque handle bound to the exact original scope, root, source pin map, origin and loaded occurrences. Iteration exposes independent case descriptors only; a different physical root, a new scope even at the same root, or a reconstructed list cannot execute that roster. The actual owner module, class, bound method, underlying declaration and their exact source bytes are checked before and after execution. A
qualified caller must materialize exact custody roots and supply explicit
entrypoint/pin/declaration inventory and an externally qualified
interpreter, selected method list, process deadline and cleanup. The Python
baseline path uses actual standard `TestLoader.discover`, subclassing the
module loader to retain actual owning entry path (not just the class module).
Targeted execution imports only selected owner modules, verifies the full
actual method roster of those modules against the already captured baseline
and builds a suite in preserved occurrence order. The actual TestResult
callbacks create start/stop/terminal records; subtests, skips, expected and
unexpected results are not success shortcuts. Setup errors lacking a
selected actual method are unattributed and cannot fabricate a terminal.

Source-path verification uses exact pinned file bytes and actual method
definition/class file, preserving aliases and repeated occurrences. The
standard unittest.skip wrapper is recognised only by its exact stdlib code
object and actual wrapped function; arbitrary/custom wrapper chains or
unlisted declaration paths remain HOLD for later qualified support.
Do not reuse one interpreter's imported current test modules in an archive
context. Actual 3.14.x toolchain and dependency/context isolation remains
required; the canary below runs under local Python 3.12.16 and is explicitly
unqualified.

## Node

`produce_node.cjs` provides `pinsFor`, `SourceScope`, `EntryEvents`,
`planSelection`, and `executeEntry`. It uses actual Node test runner events
from a standalone process-isolated runner, one explicit owner file at a
time. The exported lower-level completion method also requires its exact original scope origin/root, not a caller relabel. In-run testId/parentId are scoped by the real entryFile; a file
wrapper's apparently successful terminal is never a method receipt.
Actual enqueue identity and declared file/line/column are preserved along
with full nested ancestry and occurrence ordinal. Completion can precede
start in the observed event stream; both must occur once, and actual child
and aggregate summaries must agree. Suites provide ancestry but not method
credit; a suite failure/unknown lifecycle remains HOLD. Actual Node 24
queued suites may report type=test on dequeue despite a suite on enqueue,
complete and terminal; only that independently observed deviation is
accepted. TODO-fail/TODO-pass and explicit skip remain expected-failure,
unexpected-success and skip, never PASS. Nonselected siblings are
accounted by the plan's exact `excluded` and `heldExcluded`; observed
selected outcomes must exactly match the baseline-selected occurrence list.
No absent method earns credit.

Node name filtering is constrained to whole **named top-level subtrees**
of one exact owner. Duplicate top-level names require the entire group;
one nested/equal-name occurrence cannot be claimed independently. The
actual observed runner omits nonselected root tests; an unknown event or
unexpected extra case/skip fails closed (future event variants require
qualification). The runner is standalone, not invoked recursively with
node --test or -e, forbids ambient Node runtime overrides for this prototype
and uses the exact root as working directory. A qualified caller must
still pin process environment/runtime/dependencies, external time bounds,
cleanup, source context before/after and actual process exit. Local
Node 24.24.0 is a synthetic canary observation, not the official CI
qualification.

Both collectors return normalized actual cases/outcomes compatible with the
/3 verifier's identity/terminal schema and a private event ledger with
SHA256. They intentionally do **not** create an official trusted context
receipt envelope, infer toolchain qualification, replace raw collector
evidence or generate a release seal. The normal runner/custody must build
the exact envelope/externally trusted seal from actual verified sources,
not arbitrary supplied JSON. For the five changed source entries, the external
qualified bridge must bind both full actual paired baseline outcomes/raw event
logs, exact old/current mapped keys and separate original archived outcomes.
Current selection physically excludes historical-map siblings via the existing
Node producer; the external /3 context plan/receipt partitions those exact keys
as `historicalExcluded` rather than claiming current passes. No separate
producer or scheduler is introduced. Raw test exceptions, stdout/stderr contents
and environment data are not echoed by these event ledgers.

## Focused actual inert canaries

Create an empty private artifact directory and run from this directory:

* `python -B test_produce_unittest.py <absolute-private-artifact-dir>`
* `python -B test_produce_unittest.py scope-canary` (actual cross-root/reconstructed handle and pre/post source identity negatives)
* `env -u NODE_PATH -u NODE_OPTIONS -u NODE_TEST_CONTEXT node test_produce_node.cjs <absolute-private-artifact-dir>`

The synthetic Python fixture actually discovers 24 occurrences including
same-owner repeated aliases and a separate importing owner; it exercises
pass/fail/error/skip/xfail/xpass, subtests and a class-setup HOLD. A separate
fresh archive root and interpreter process selects three methods.
The synthetic Node fixture actually runs 12 method occurrences including
nested/repeated names at identical declarations, a describe suite, skip,
TODO-fail/TODO-pass, fail, and exact scoped selection. Separate synthetic
archive root runs the duplicated root-name group of two; a second
entrypoint with the same display name cannot collide. Actual lower-level runner events are also denied when the current entry is claimed as archive. Every canary output
has `normalGateAuthorized=false`. Actual normalized event-log SHA256s and
case JSON can be read back independently with the Python canonical
case-key function. These are **inert prototype** receipts only; they say
nothing about actual protected536/current542 method counts or runtime completion.
