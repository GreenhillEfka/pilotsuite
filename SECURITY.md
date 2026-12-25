# Security policy

PilotSuite is an experimental Home Assistant project. Its security model relies
on Home Assistant's authenticated users, current permissions and exact entity
scope. No release guarantees that every installation, integration or deployment
configuration is secure. This policy describes responsible reporting and the
project's intended security boundaries.

## Reporting a vulnerability privately

Please do not publish vulnerability details, proof-of-concept exploits,
credentials, household data, screenshots containing private information, or
private configurations in a public GitHub issue, pull request or discussion.

Use the repository's [Security page](https://github.com/GreenhillEfka/pilotsuite/security)
and, **if private vulnerability reporting is enabled and offered there to you**,
choose **Report a vulnerability** and follow [GitHub's private reporting
instructions](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately).
Availability of that feature is not assumed. If it is unavailable, request a
private reporting channel from a verified repository maintainer through an
existing trusted contact method. If you have no such contact, open a public
issue solely asking how to contact a maintainer privately, with **no vulnerability
details, affected targets, evidence, reproductions or secrets**. Do not send
sensitive material to an unverified address. This policy does not specify a
public security email address, response-time commitment or bug bounty.

A useful private report includes, where available:

- A concise description of the affected boundary, security impact and conditions.
- The affected App and native integration versions, exact source commit/build if
  known, Home Assistant version and relevant installation type (not private host
  names, addresses, tokens or household identifiers).
- Minimal reproducible steps using a synthetic or disposable setup, expected and
  observed behavior, and whether the issue concerns confidentiality, integrity,
  availability or unauthorized control. Clearly separate observed evidence from
  assumptions. Redact logs, request headers and screenshots before sending.
- A safe way for the maintainer to contact you privately, if you wish.

Only test systems you own or are explicitly authorized to test. Prefer a disposable
Home Assistant instance with synthetic data; do not demonstrate a finding by
changing a person's devices, bypassing access controls, or collecting unrelated
records. If a report involves an exposed credential, revoke or rotate it using
its legitimate owner-controlled procedure; do not include the secret in the report.

## Versions and support

Use [the current state](CURRENT_STATE.md), [VERSION](VERSION), and the
[canonical releases](https://github.com/GreenhillEfka/pilotsuite/releases) to
identify source/version and published artifacts. The App and native integration
have separate versions; a Store offer, installation and actually loaded native
build are separate facts. The project is in an experimental pre-release stage;
no long-term maintenance window, backport guarantee or service-level agreement
is promised here. Report an affected version even if it is older or not current;
the exact applicability and safe update path need verification. Do not assume a
newer App alone replaces native Core code or fixes a reported defect.

## Security boundaries

The detailed implementation security contract is [docs/SECURITY.md](docs/SECURITY.md).
Historical implementation notes and staged designs are not evidence that all
protections are active in a released or installed system.

- Use supported Home Assistant authentication and the verified Supervisor/HA
  trust boundary for Ingress and native routes. A supported authenticated session
  or delegated session may be reused without a second login when the current user
  and relevant authority are actually established. Trusted authenticated proxy
  metadata may be used after verifying its origin and binding to the current
  session and role. Arbitrary forwarded headers, names, labels or browser-held
  state do not independently grant rights. Ingress availability or access alone
  does not automatically establish native human authority in every context.
  Respect expiry, actor and registry changes; fail closed on withdrawn or
  unverifiable authority.
- Supported secure service authentication, explicitly owner-approved narrowly
  scoped internal credentials, or supported delegated session mechanisms may be
  used for their intended authorized operation. Use secure transport and
  protected storage appropriate to the credential. Do not extract raw secrets
  from unrelated contexts, indiscriminately transfer tokens/cookies between
  services, expose credentials to frontend code or public documents, or log them.
  Do not expose a generic unauthenticated proxy or bypass role or scope checks.
  A Supervisor runtime token has capabilities; it is not inherently read-only.
- Owner-authorized developer/administrator read-only inspection and discovery may
  include the entire available, authorized HA scope: registries, current states,
  available history and configured automation/scene references. This includes
  untagged or incorrectly tagged entities, without requiring a Habitus label or
  relevance selection first. Discovery may propose missing or corrected zone
  membership, never automatically apply it or operate a device. Use only the
  interfaces and permissions actually authorized; do not infer missing data.
  Such development access is distinct from ordinary product-user permissions and
  does not give other users global access, new privileges or automatic execution.
- Real original entities may be surfaced and controlled by an authenticated
  eligible user through supported native APIs, with current rights, actual device
  capabilities and exact selected scope. Data access, relevance, learning and
  read-only previews are separate from writes. Unknown is not off; no view or
  history request must silently act on a device. Supported intentional writes
  require an explicit action, fresh preconditions, bounded targets and independently
  observed outcomes. An uncertain result is not a reason to retry a write blindly.
- Preserve TLS certificate and peer-identity verification for dedicated secure
  channels and provider connections. Do not silently downgrade transport, accept
  an unverified certificate, user-supplied execution URL or unsafe redirect, or
  treat an App-reported build digest as a standalone trust root. Do not weaken
  host confinement or expose a development endpoint to work around an error.
- Keep data use and retention proportionate to the approved task and available
  authorization; this does not impose a Habitus-label filter on authorized
  development discovery. Preserve actual
  raw values, timestamps, units and unknown states without fabricating evidence.
  Keep secrets out of source, Git history, logs, screenshots, issue attachments,
  public fixtures and AI prompts. Do not send HA data to external providers
  without an independently authorized, supported data path. Redaction, retention
  and local storage do not guarantee protection against a compromised runtime.
- Use supported installation and upgrade paths, exact source/package provenance,
  scope-limited backups and verified recovery arrangements. A CI pass, ZIP digest,
  published tag or a requested confinement profile is not proof of actual system
  enforcement or loaded build. Do not change another application's settings,
  rewrite ownership, restart Home Assistant or perform live switching as an
  incidental part of security testing.

## Triage and remediation

A report should be reviewed privately for affected versions, reproducibility,
impact, scope, and safe mitigations. The maintainer and reporter should coordinate
any disclosure in a way that reduces risk to affected users. When a correction is
prepared, retain the original reproduced failure where possible, add focused
positive and negative regressions, and verify exact candidate/source identity.
Use genuine isolated HA/Core or Supervisor evidence when the boundary depends on
that runtime; do not substitute a synthetic fixture for a live-system claim.

Publish a correction only through the existing
[release runbook](docs/RELEASE_RUNBOOK.md), with applicable tests and exact
artifact verification; installation and target acceptance remain separate.
State known limitations and supported mitigations without exposing private data,
unnecessary exploit details or unverified assurances. If a safe fix or evidence
is not yet available, record the limitation honestly rather than claiming closure.
