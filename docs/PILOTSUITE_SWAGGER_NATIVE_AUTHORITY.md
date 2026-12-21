# Why Swagger does not get a substitute zone switch

The current native PilotSuite interaction is a connection-bound Home Assistant WebSocket transaction:

- Use the existing authenticated zone detail, exact authorized entity and explicit directional action, or the exact zone-end preflight.
- Prepare the existing native proof and confirm on that same live authenticated connection.
- The decision provider demands a real Core ActiveConnection, current actor and normal refresh token; the proof binds connection identity, token, observed native state, registry and zone revisions, and the decision ledger epoch. The executor consumes the proof once and rechecks under the ownership fence. Acceptance means submission, not proof of device effect.

Home Assistant Core 2026.12.2 [auth middleware](https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/components/http/auth.py#L113-L139) can authenticate an HTTP Bearer and associate a user and refresh-token ID with that HTTP request. This is equivalent neither to a real ActiveConnection nor to its bound proof, even for an identical actor using an identical token on another transport. Signed-resource authentication and system/Supervisor identities are not an acceptable replacement. A separate aiohttp/Swagger service is not the native authority.

Do not create a faux connection, forward a bearer to an independent host, embed or persist access tokens in Swagger, proxy an arbitrary service/target/action, call generic Home Assistant service endpoints as a PilotSuite fallback, or represent a WebSocket mutation as a functioning Swagger REST action. Documentation may show the native interaction and only independently verified HTTP reads. A same-origin control page could use its already authenticated HA WebSocket and delegate to the existing native control, not use Swagger's REST "Try it out" as the confirmation mechanism.

A future true native REST implementation would first require an explicitly reviewed transport-neutral Companion transaction authority. Use the genuine HA HTTP view and verified current bearer/principal (never client-specified IDs); add transport-bound, single-use short-lived preparation and confirmation with the same exact scope/grant/state/revision checks, no identity substitution, no ACL expansion, and native dispatch with the real actor context. Do not mix WS proofs with HTTP receipts. Use only a separate same-origin browser, no credential persistence. Prove unauthenticated, originally read-only, scoped foreign target, revoked and stale state, wrong transport/session, current permission, one exact fixture action and replay refusal in disposable HA before any executable OpenAPI mutation is described.

The disposable workspace fixture now attempts to confirm an existing inert zone-end proof on a second real Core socket authenticated with the exact same token, verifies refusal and no action, then verifies the original connection still submits the single fixture script. This is a genuine-Core regression to run, not evidence that an HTTP implementation exists.

## Optional Core-owned ordinary light API

When the native zone integration is already configured, administrators may
opt in to the separate HTTP adapter by adding `native_http_origin` below their
existing `pilotsuite_single_action:` and `native_zones: true` settings. It is
off by default. Use the exact browser origin, e.g.
`https://home.example.test` (include a non-default port if applicable),
without a trailing slash. Plain HTTP is accepted only for loopback fixtures.
This does not grant any device or user rights. The route and the native browser
session must be on that Home Assistant origin. Do not copy tokens to a remote
Swagger UI or point the independent Add-on Swagger shell at this API.

The Core-hosted spec lives at
`/api/pilotsuite_single_action/light/openapi.json`. It advertises only the
fixed `inspect` → `preview` → explicit `confirm` flow. Use `inspect`
again to check current state independently: `202` is a submission result,
not a device-effect guarantee. Do not retry an uncertain confirmation.
The native spec is not itself a token provider or a mounted Swagger UI.

On the enrolled native Home Assistant origin, open `/pilotsuite-swagger`
as a Home Assistant administrator. There is no new sidebar entry. The bundled
Swagger reference is read-only; the test controls above it execute the exact
three-step workflow with the existing HA login, not a pasted bearer.
Use **Zustand lesen → Vorschau → Schaltung bestätigen**. The first two steps
never switch the light. The confirmation can be submitted only once; use
**Zustand lesen** again to verify. No Home Assistant credentials are entered
into or stored by the panel.
