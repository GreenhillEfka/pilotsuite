# Original Home Assistant update card

PilotSuite separates the running App, the loaded native integration, and the
Supervisor's installed/offered Store versions. The existing diagnostics read
observes the exact registry identity `0d79c5e8_pilotsuite_version_latest` on the
`hassio` platform, regardless of the entity's display name or renamed entity
ID. No Supervisor request is made by this projection.

For the native HA panel only, a separate positive original-card proof requires
one such registry row (not disabled or hidden), the current admin's native
read/control permissions, an idle available update, the existing registered
`update.install` service, and the update entity's real INSTALL capability. The
card-opening action reads the same diagnostics again and requires the same
registry ID, versions, state context, and reported revision to agree with the
current native HA state. Opening uses the existing composed `hass-more-info`
event. It neither invokes an installation service, clicks a confirmation,
creates a backup, nor grants a new capability. A user can deliberately install
in the original HA dialog using HA's own permissions and controls. A different,
revoked, stale or unsupported identity cannot open the PilotSuite shortcut.

The supported original HA path is documented by the pinned primary sources:

- [HA Core 2026.12.2 Supervisor update entity](https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/components/hassio/update.py)
- [HA Core 2026.12.3 Supervisor update entity](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/hassio/update.py)
- [HA frontend 20261125.7 original update dialog](https://github.com/home-assistant/frontend/blob/20261125.7/src/dialogs/more-info/controls/more-info-update.ts)

The original card has its own update button and backup support. Merely opening
it is not installing; its original release-note read is allowed by HA. For an
unconfirmed native identity or the standalone App, the existing official
same-tab installed-apps page remains the fallback. No additional update
channel is introduced.

This shortcut opens only the Supervisor App update card. It neither offers
nor installs the native integration ZIP. In a paired release, verify the native
offer and installation separately against the same tested commit using the
[canonical procedure](RELEASE_RUNBOOK.md#paired-app-and-native-home-assistant-component).
A successful App update does not establish which native build is running.
The diagnostics do not read Marketplace repository ownership, native
installed/offered package versions, pending native restart, or publication.
Use the existing canonical Marketplace repository's information to establish
these separately; the original App update card does not provide them. A missing
native update entity does not mean that Marketplace owns the native package,
that the package is current, or that a native restart is required. An App-only
update never substitutes for a confirmed native package update.

Local validation uses synthetic registry/state and actual native renderer/App
browser fixtures. The additional pinned disposable-Core frontend test seeds
only an inert update registry/state and never connects to Supervisor; it checks
that opening the original modal and closing it do not call `update.install`.
The real-Core test is staged for CI, not a local Core runtime or installation
attestation.
