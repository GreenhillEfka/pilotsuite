# Styx in the native PilotSuite workspace

**Design candidate only.** `styx_conversation_workspace.js` is presently not
imported, exposed as a browser asset, or wired to a provider. The
deployed panel continues to show its existing Home Assistant evidence answers
only. A provider tested in the separate older App is not evidence that the
native panel can use that provider.

| Path | Expected behavior |
| --- | --- |
| Open Styx with no verified text-only provider | Unchanged Zonenauskunft, no Chat link, disabled teaser, sign-in or request. |
| Open Chat after a provider facet is available | Same panel and same HA session. Focus moves to the heading. Nothing is sent; provider and agent are both initially unselected. |
| Select local or external provider and agent | Scope is visible before sending and announces which recipient receives the entered text. An external provider is not called a local one; changing providers resets the agent. Non-text-only agents are not offered. |
| Draft → Zur Zonenauskunft → Chat | Explicit in-panel return keeps each mode's own text and restores keyboard focus. The draft stays in component memory for this tab, not in history, URL, storage, logs or another login. Browser history stays the shell's responsibility. |
| Send, transport uncertainty, provider failure | Exactly one deliberate submission. Repeated click while pending is disabled. Typed text and selection only; no automatic household context, device capabilities, local history, tool calls, or cloud fallback. Failure keeps draft without retry or implicit provider change. Returned text is displayed as text, never HTML. |
| Change mode or target while awaiting a reply | The original request keeps its busy lock until it settles. A reply received after either change never appears on return, even if the original target is reselected. The draft stays; another send requires a deliberate click. |
| Change account/session, leave/unmount | Host disposes the widget and invalidates outstanding results; later answers cannot populate another user's UI. No automatic replay. |

## Before activating the product

The actual host must establish eligibility and identity from normal Home
Assistant auth. Catalogue metadata must come from the verified native
backend/authorized configuration, not browser claims or forwarded old App
credentials. The backend must enforce an allowlisted **text-only, no-tools**
provider/agent at send time, reject stale authorization, not add house data,
and never switch providers automatically. Neither authentication nor HA
policy grants are part of this design packet. A request/response test must
confirm the provider-side scope, not infer it from the UI notice.

The test script uses inert injected providers only. A second stage must
exercise a genuine isolated HA session and the verified provider adapter
before any normal PilotSuite installation advertises Chat.
