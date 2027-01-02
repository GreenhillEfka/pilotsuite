# Stage 1: native HA group and product read projection (test only)

Independent test overlay on native test checkpoint
`16461cf1e8147c6bf1c1a586cc44214732396046`. The workflow runs exclusively
on pushes to `test/ha-groups-app-read-203`. It does not publish an application,
open a PR, connect to a household or perform production actions.

The previously completed native checkpoint had 24 passing cases on the
verified HA Core 2026.12.3 commit
`88cf139e2cae5a6b00e7c4ee747b0cf28178b572`, tree
`f8acf2f6ed4339d4d5f0892394c280404efd0252`. This workflow re-executes all 24
unchanged native cases before Stage 1 in the same disposable lab.
Stage 1 fetches the exact separately published source commit
`ee4728bb5260d1be2e6fbc58bc007f4dda0ab049`, tree
`7897bc42bf1ba805d665f4ea9238aa1d332de97e`, and checks the content hashes of
the eight required files. No product files are included or changed by this
overlay. The disposable runner materializes only those eight product files.
All runtime tests execute as an unprivileged user in a loopback-only network
namespace with an empty inherited environment. Public package/source
provisioning is performed separately before test execution.

Seven exact new projection IDs test read-only behavior against actual Core
registry/state WebSocket responses: known native presence roster, three drift
cases, shared presence sources, a numeric area temperature group, and an
outdoor lux group whose observed value cannot prove its configured method.
Native option flows opened for independent truth are aborted without product
writes. Existing fixture options, registry rows, source states, areas and
labels are compared before/after inspection.

A successful `STAGE1_7_PROJECTION_PASSED` certifies only these seven passing
read projections after successful native tests and source checks. It is not
a full product gateway/session/browser test, production integration, group
edit adapter, or completion of the 66 outstanding App+Core qualification
variants. The exact collection/JUnit/terminal summary checks reject skips,
extra cases, xfails and incomplete runs. The proof files and limited
synthetic logs are retained for seven days. Any blocked stage remains
unqualified.
