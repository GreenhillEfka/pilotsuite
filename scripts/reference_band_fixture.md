# Reference band: private test evidence, no production collection

The test-only pure contract is the exact reviewed source from private
`4a182d1b1a7492283303d68e6a1d4f91190bf0fd`, SHA256
`8d30af7fb7a1745a05340339acd0836a516a7bc8a1f4e2d63a642cef902f9374`.
It is intentionally outside the App and native package trees. The pure tests
exercise an independently attested UTC-hour reported-state mean and same
local weekday/weekend hourly reference band over a bounded 28-day scope,
skipping ambiguous DST slots and withholding incomplete/changed identity,
unit, lineage or authority evidence. Every computed expected slot must be
complete; at least seven independent matching days are required. No runtime source, confidence or quality score.

Run only deterministic tests, no Home Assistant runtime:

```sh
python -m unittest discover -s scripts -p test_reference_band_contract.py
```

The separately opt-in genuine short diagnostic from private
`064340cbeef740ef5236cd81fef7666feddb88da` requires the actual pinned Core
2026.12.3 environment and a fresh disposable config/Recorder; never use a
household instance. It reads the exact bounded bundled source bytes once, refuses a hash mismatch
even under Python optimization, executes only those verified bytes and
cleans its temporary module namespace. There is no external source-path
option. It deliberately rejects the 4-second fixture as a complete hour. Earlier isolated execution
observed two changed states and eight unchanged reports, three committed
Recorder rows (baseline + two), exact scope/current run, and denied known
dropout despite a valid state, unit change, unknown, registry relabel/restore,
disconnect, early end or missing opt-in. The 1-second report cadence is a
synthetic fixture property only.

```sh
python scripts/check_core_reference_sensor_interval.py
```

The historical entity-ID reuse witness remains decisive: a current registry
UUID and uninterrupted Recorder run cannot associate each old Recorder row
with that UUID when another entity previously reused the same ID. Current
statistics metadata cannot repair this. No retrospective backfill from the
stock history/statistics API. Before any product observation, explicitly
enroll an original current sensor and independently justify its actual report
cadence, use exact actor/registry/epoch/unit/Recorder boundaries, and review
an additive schema for derived hourly-only summaries in the existing finite
profile Store (no raw history, separate DB or default polling). No consent,
observer, Store migration, package entry, product route or feature gate is
added by these optional tests.
