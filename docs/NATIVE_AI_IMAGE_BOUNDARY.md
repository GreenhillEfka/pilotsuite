# Native image generation: provider boundary

Checked the pinned official Home Assistant Core 2026.12.2 and 2026.12.3 implementations of AI Task entity, task, services, permissions and ChatSession; the official integration documentation describes the same public action.

* https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/components/ai_task/task.py
* https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/ai_task/task.py
* https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/ai_task/entity.py
* https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/ai_task/permissions.py
* https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/helpers/chat_session.py
* https://www.home-assistant.io/integrations/ai_task/

The public image-generation operation performs caller permission and capability checks, executes the selected entity, uploads its byte result to the native AI Task media source, removes the raw image bytes from the returned object and returns a signed media URL. The native provider hook, however, must supply typed raw image bytes. Delegating the public operation from a second provider hook would require retrieving the stored image and uploading it again; it also leaves an extra intermediate media object on failure. The protected provider hook and Core-internal final dispatch method do not offer a public raw-only invocation boundary with equivalent permissions. The provider hook receives the task and ChatLog, not the invocation-local Context, and explicitly selecting the active conversation ID reuses that session for its owner. Without an ID the pinned Core versions create a separate session, including for the public image operation; this does not supply the missing raw-only invocation boundary. Core also adds system instructions and current date/time metadata to the provider ChatLog. Do not copy credentials, call protected provider implementation directly, invent a raw response from a URL, silently select a system provider, or route a default back to itself.

PilotSuite therefore does not advertise an image-generation capability. The existing admin catalogue can show a verified stock provider capability and save a metadata-only selection; the same UI explains that the actual HA provider can be selected directly in HA's preferred AI Task settings. No model preference or execution is changed from the catalogue. A user explicitly using the original HA image action gets HA's normal media result and provider policy; PilotSuite does not launch that action.

A genuine pinned Core fixture with an inert image entity exercises the actual public image operation, verifies the media result is not raw image bytes and has a signed URL, same-ID session identity, fresh implicit image conversation, owner isolation, unchanged model preference and no PilotSuite image flag; no network provider is used. It is staged for both pins, not claimed executed locally.
