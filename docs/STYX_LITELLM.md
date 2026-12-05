# PilotSuite Styx as a private Home Assistant LiteLLM conversation agent

This opt-in adapter implements the small OpenAI-compatible subset used by the built-in [Home Assistant LiteLLM integration](https://www.home-assistant.io/integrations/litellm/) ([Core 2026.12.0 source](https://github.com/home-assistant/core/tree/2026.12.0/homeassistant/components/litellm)). It runs on the existing PilotSuite app, not an additional LiteLLM proxy container. It is not the separately installed `styx_assist` Core component and does not change an existing Assist pipeline. No public listener, host port, ingress access, model tools, streaming or speech endpoints are provided by this feature.

## Operator setup (off until explicitly configured)

1. Use only a direct private HA Core → PilotSuite app connection (the existing private app service port; never an Ingress URL or a public forward). Verify the actual Core TCP peer unambiguously; a forwarding header, shared NAT peer or the Ingress proxy is not a suitable identity. Use an operator-trusted private TLS transport if leaving the trusted isolated app network. Do not publish the port, URL or bearer.
2. In the existing app options, set `styx_assist_peer`, the exact enabled stored zone and revision (`styx_assist_zone_id`, `styx_assist_zone_revision`), `styx_assist_provider` and `styx_assist_model`. Use only a zone whose saved name and area identifiers may be seen by every HA user allowed to use the chosen Assist pipeline. LiteLLM authenticates the **Core service**, not the end user to PilotSuite; a client conversation ID is not a user identity. Do not enable this route for data requiring per-user grants. For `ollama_local`, point `styx_assist_ollama_url` to the app's own loopback Ollama `http://127.0.0.1:11434` on builds that ship it, and select one installed model. For `hermes_inference`, use the existing private inference-only broker, its separately provisioned `styx_assist_hermes_url` and `styx_assist_hermes_key`; do not use a Hermes agent/tools endpoint. No provider fallback exists.
3. Set a dedicated `styx_litellm_key` (43–128 URL-safe characters, independently generated). Do not share it with the Core bridge or the broker. `styx_assist_key` can remain unset; it independently enables the separate Core bridge. Restart only the PilotSuite app to load the settings. In Home Assistant add **LiteLLM**, enter `http://<private-app-host>:8099/api/v1/styx/openai` (or its existing trusted private HTTPS equivalent) and supply the dedicated key through the integration's configuration UI. HA appends `/v1` itself. Add only a conversation agent with model `pilotsuite-styx` and explicitly deselect **all AI tools**; this setting may be initially suggested by HA. Do not add a speech/AI-task agent. Do not replace the preferred pipeline or existing satellite assignments. Test with an explicitly selected separate German Assist pipeline.

4. On that separate pipeline, explicitly turn off **Prefer handling commands locally** (`prefer_local_intents: false`) and read it back. HA can otherwise process a native device command before LiteLLM even with all AI tools disabled. HA sentence-trigger automations may still intercept text before it reaches Styx; do not use overlapping utterances or enable the separate pipeline as a read-only test path where HA-side interception cannot be ruled out. Leave automations and existing pipelines unchanged. Use a known non-action test question.

The compatibility layer accepts a bounded, text-only request and sends only the final user utterance to the configured Styx inference path. HA system instructions, conversation ID and earlier turns are not sent to the provider. The response is a PilotSuite-authored read-only explanation of the one preset stored zone, **not** unrestricted generation, a live reading, a conversation history or a claim that HA did anything. Tool fields, multimedia, streaming and arbitrary models are rejected. Validate real input/privacy scope independently of HTTP peer admission before enabling it.

## Rollback and test

Remove `styx_litellm_key` from app options and restart the app. Confirm LiteLLM discovery and requests no longer succeed, then remove the separate Assist pipeline and LiteLLM entry, without changing the existing default. The native Core transport and product chat have separate activation mechanisms.

```sh
PYTHONPATH=pilotsuite python3.14 -m unittest discover -s pilotsuite/tests -p 'test_styx*py'
docker run --rm --network none \
  --mount "type=bind,source=$PWD,target=/candidate,readonly" \
  -e PYTHONPATH=/candidate/pilotsuite --entrypoint python \
  ghcr.io/home-assistant/home-assistant:2026.12.0 /candidate/scripts/test_styx_litellm_core.py
```

This isolated replay uses the genuine Core integration and its normal entry/setup/discovery APIs, a German text Assist run over native WebSocket and a synthetic inference broker. It checks wrong-key denial, discovery and optional model metadata, actual chat completion, no provider tools or HA service calls and an unchanged preferred pipeline. It does not certify external inference credentials, house-network reachability, a production install or audio.
